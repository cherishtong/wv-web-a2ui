/**
 * Vault state that lives only in this browser: the unlocked data key, the
 * decrypted rows in memory, and what the form is doing. Nothing here is sent
 * to the server; changes are shared between open tabs through a
 * BroadcastChannel and offered to React through `useSyncExternalStore`.
 */
import { useSyncExternalStore } from 'react';
import { runtime } from '@/a2ui/client';
import { uid } from '@/lib/utils';
import {
  DEFAULT_KDF,
  LOGIN_ITERATIONS,
  deriveKek,
  deriveSetup,
  dkAad,
  fieldAad,
  generatePassword,
  newKey,
  newSalt,
  open,
  seal,
  toB64,
  type KdfParams,
  type Sealed,
} from './crypto';

export type VaultPhase = 'setup' | 'locked' | 'unlocked';
export type SecretField = 'account' | 'password' | 'note';
export type DraftField = 'title' | 'category' | 'url' | 'account' | 'password' | 'note';

/**
 * What the page's data model holds for a row: title, category, address and
 * time only. The decrypted account, password and note never leave this module,
 * so the debugger, the chat and every bound component stay blind to them.
 */
export interface VaultRow {
  id: string;
  title: string;
  category: string;
  url: string;
  updatedAt: string;
}

export interface VaultSnapshot {
  phase: VaultPhase;
  busy: boolean;
  /** Shown under the unlock or setup form. */
  error: string | null;
  /** Short status such as 「已复制密码，30 秒后自动清除」. */
  notice: string | null;
  /** False = titles, categories and addresses are replaced by dots on screen. */
  showMeta: boolean;
  query: string;
  category: string;
  formOpen: boolean;
  editingId: string | null;
  draft: Record<DraftField, string>;
  categories: string[];
  total: number;
  entries: VaultRow[];
  reveal: Record<string, boolean>;
  copied: { id: string; field: SecretField } | null;
}

/** The unlock parameters as the server keeps them. None of it is secret without the 二级密码. */
interface UnlockParams {
  kdf: KdfParams | null;
  wrappedDk: Sealed;
  loginSalt: string;
  iterations: number;
}

/** Cached copy of `UnlockParams` so a locked tab can still explain itself without the network. */
type AuthRecord = UnlockParams;

interface ServerEntry {
  id: string;
  title: string;
  category: string;
  url: string;
  enc: Record<SecretField, Sealed>;
  updatedAt: string;
}

const AUTH_KEY = 'butler.vault.v1';
const META_KEY = 'butler.vault.showMeta';
const IDLE_LOCK_MS = 15 * 60 * 1000;
const CLIPBOARD_CLEAR_MS = 30 * 1000;
const EMPTY_DRAFT: Record<DraftField, string> = { title: '', category: '', url: '', account: '', password: '', note: '' };
const FIELD_LABEL: Record<SecretField, string> = { account: '账号', password: '密码', note: '备注' };
const NO_KDF =
  '这个密码库是旧版本设置的，缺少解锁参数。请在当初设置二级密码的那个浏览器里打开一次密码库完成升级，之后任何设备都能解锁。';
const NO_KDF_HINT =
  '这个密码库是旧版本设置的，缺少解锁参数。请在当初设置二级密码的那个浏览器里打开一次密码库完成升级，之后任何设备都能解锁。';

function readAuth(): AuthRecord | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? (JSON.parse(raw) as AuthRecord) : null;
  } catch {
    return null;
  }
}

/** Clipboard on plain http (a LAN address) has no async API; the old copy command still works there. */
export function copyText(text: string): boolean {
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    return true;
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : '出错了，请重试');

class VaultStore {
  private snapshot: VaultSnapshot = {
    phase: 'locked',
    busy: false,
    error: null,
    notice: null,
    showMeta: true,
    query: '',
    category: '',
    formOpen: false,
    editingId: null,
    draft: { ...EMPTY_DRAFT },
    categories: [],
    total: 0,
    entries: [],
    reveal: {},
    copied: null,
  };
  private raw: ServerEntry[] = [];
  private showMeta = true;
  private dk: Uint8Array | null = null;
  private params: UnlockParams | null = null;
  private secrets = new Map<string, Record<SecretField, string>>();
  private ready: Promise<void> | null = null;
  private started = false;
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private clipboardTimer: ReturnType<typeof setTimeout> | undefined;

  // ---- React binding ----

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  private set(patch: Partial<VaultSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    // Tell React right away. Deferring to the next frame let a controlled input
    // re-render with a value older than what was just typed, losing or repeating characters.
    for (const listener of this.listeners) listener();
  }

  private broadcast(message: 'refresh' | 'meta' | 'locked' | 'login') {
    try {
      this.channel?.postMessage(message);
    } catch {
      /* channel closed */
    }
  }

  // ---- lifecycle ----

  /** Called once when the vault page opens. */
  start(): Promise<void> {
    if (this.started) return this.ready ?? Promise.resolve();
    this.started = true;
    this.showMeta = localStorage.getItem(META_KEY) !== '0';
    try {
      this.channel = new BroadcastChannel('butler-vault');
      this.channel.onmessage = (event) => this.fromOtherTab(event.data);
    } catch {
      this.channel = null;
    }
    for (const type of ['pointerdown', 'keydown'] as const) {
      window.addEventListener(type, () => this.touched(), { passive: true, capture: true });
    }
    this.ready = this.boot();
    return this.ready;
  }

  private async boot() {
    const reply = await callTool('params', {});
    if (!reply.ok) {
      const expired = reply.code === 'UNAUTHENTICATED';
      return this.set({ phase: 'locked', error: expired ? '登录已过期，请刷新页面重新登录。' : reply.message });
    }
    const params = reply.result?.params as UnlockParams | null;
    if (!params) {
      // Never set up on this server: choose the first 二级密码.
      localStorage.removeItem(AUTH_KEY);
      return this.set({ phase: 'setup', error: null });
    }
    this.params = params;
    if (!params.kdf) {
      // A vault from before the parameters lived on the server: the one browser that still has them hands them over.
      const local = readAuth();
      if (local?.kdf) {
        const saved = await callTool('kdf', { kdf: local.kdf });
        if (saved.ok) params.kdf = local.kdf;
      }
    }
    this.set({ phase: 'locked', error: params.kdf ? null : NO_KDF_HINT });
  }

  private fromOtherTab(message: string) {
    if (message === 'locked') this.lock(false);
    else if (message === 'meta') this.set({ showMeta: localStorage.getItem(META_KEY) !== '0' });
    else if (message === 'refresh') void this.refresh();
    else if (message === 'login') return void this.boot();
  }

  private touched() {
    if (!this.dk) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.lock(), IDLE_LOCK_MS);
  }

  // ---- setup / unlock / lock ----

  async setup(password: string, confirm: string) {
    if (this.snapshot.busy) return;
    if (password.length < 6) return this.set({ error: '二级密码至少 6 位' });
    if (password !== confirm) return this.set({ error: '两次输入不一致' });
    this.set({ busy: true, error: null });
    try {
      const kdf: KdfParams = { ...DEFAULT_KDF, salt: newSalt() };
      const loginSalt = newSalt();
      const dk = newKey();
      const { key: kek, proof: login } = await deriveSetup(password, kdf, { salt: loginSalt, iterations: LOGIN_ITERATIONS });
      const wrappedDk = seal(kek, toB64(dk), dkAad());
      const result = await callTool('init', {
        login,
        loginSalt,
        iterations: LOGIN_ITERATIONS,
        wrappedDk,
        kdf,
      });
      if (!result.ok) throw new Error(result.message);
      this.params = { loginSalt, iterations: LOGIN_ITERATIONS, kdf, wrappedDk };
      localStorage.setItem(AUTH_KEY, JSON.stringify(this.params));
      this.dk = dk;
      this.touched();
      this.set({ busy: false, phase: 'unlocked', showMeta: true, notice: null });
      this.broadcast('login');
      await this.refresh();
    } catch (error) {
      this.set({ busy: false, error: errorText(error) });
    }
  }

  async unlock(password: string) {
    if (this.snapshot.busy || !this.params) return;
    if (!this.params.kdf) return this.set({ error: NO_KDF });
    if (!password) return this.set({ error: '请输入二级密码' });
    this.set({ busy: true, error: null });
    try {
      const kek = await deriveKek(password, this.params.kdf);
      const opened = open(kek, this.params.wrappedDk, dkAad());
      if (!opened) return this.set({ busy: false, error: '二级密码不正确' });
      localStorage.setItem(AUTH_KEY, JSON.stringify(this.params));
      const session = await callTool('ping', {});
      if (!session.ok) return this.set({ busy: false, error: session.message });
      this.dk = fromB64Key(opened);
      this.touched();
      this.set({ busy: false, phase: 'unlocked', notice: null });
      const loaded = await this.refresh();
      if (!loaded && this.raw.length > 0) this.lock();
    } catch (error) {
      this.set({ busy: false, error: errorText(error) });
    }
  }

  lock(announce = true) {
    clearTimeout(this.idleTimer);
    this.dk?.fill(0);
    this.dk = null;
    this.raw = [];
    this.secrets = new Map();
    this.clearClipboard();
    this.set({
      phase: this.params ? 'locked' : 'setup',
      entries: [],
      total: 0,
      categories: [],
      formOpen: false,
      editingId: null,
      draft: { ...EMPTY_DRAFT },
      reveal: {},
      copied: null,
      query: '',
      category: '',
      notice: null,
      error: null,
    });
    runtime.setLocalData('/entries', []);
    if (announce) this.broadcast('locked');
  }

  // ---- entries ----

  private async refresh(): Promise<boolean> {
    if (!this.dk) return false;
    const result = await callTool('entries', {});
    if (!result.ok) {
      this.set({ error: result.message });
      return false;
    }
    const raw = result.result.entries as ServerEntry[];
    this.raw = raw;
    if (raw.length > 0 && raw.every((entry) => open(this.dk!, entry.enc.password, fieldAad(entry.id, 'password')) === null)) {
      return false;
    }
    this.rebuild();
    return true;
  }

  private decrypt(entry: ServerEntry, field: SecretField): string {
    if (!this.dk) return '';
    return open(this.dk, entry.enc[field], fieldAad(entry.id, field)) ?? '';
  }

  /** The decrypted value behind one row, for the secret components only. */
  secret(id: string, field: SecretField): string {
    return this.secrets.get(id)?.[field] ?? '';
  }

  private rebuild() {
    this.secrets = new Map(
      this.raw.map((entry) => [
        entry.id,
        { account: this.decrypt(entry, 'account'), password: this.decrypt(entry, 'password'), note: this.decrypt(entry, 'note') },
      ]),
    );
    const all: VaultRow[] = this.raw
      .map(({ id, title, category, url, updatedAt }) => ({ id, title, category, url, updatedAt }))
      .sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
    const categories = [...new Set(all.map((row) => row.category).filter(Boolean))].sort();
    const { query, category } = this.snapshot;
    const needle = query.trim().toLowerCase();
    const entries = all.filter((row) => {
      const secret = this.secrets.get(row.id)!;
      return (
        (!category || row.category === category) &&
        (!needle || `${row.title} ${row.category} ${row.url} ${secret.account}`.toLowerCase().includes(needle))
      );
    });
    this.set({ entries, total: all.length, categories });
    runtime.setLocalData('/entries', entries);
  }

  setQuery(query: string) {
    this.set({ query });
    if (this.dk) this.rebuild();
  }

  setCategory(category: string) {
    this.set({ category });
    if (this.dk) this.rebuild();
  }

  toggleMeta() {
    this.showMeta = !this.showMeta;
    localStorage.setItem(META_KEY, this.showMeta ? '1' : '0');
    this.set({ showMeta: this.showMeta });
    this.broadcast('meta');
  }

  // ---- clipboard ----

  copy(id: string, field: SecretField) {
    const value = this.secret(id, field);
    if (!value) return this.set({ notice: `这条记录没有${FIELD_LABEL[field]}` });
    if (!copyText(value)) return this.set({ notice: '浏览器不允许复制，请手动选中' });
    clearTimeout(this.clipboardTimer);
    // Scheduling the clear only works if the clipboard has a time-limited write on this browser;
    // elsewhere the label tells the person to expect it, and clearing still happens on lock.
    this.clipboardTimer = setTimeout(() => this.clearClipboard(), CLIPBOARD_CLEAR_MS);
    this.set({ copied: { id, field }, notice: `已复制${FIELD_LABEL[field]}，30 秒后自动清除` });
  }

  clearClipboard() {
    clearTimeout(this.clipboardTimer);
    if (this.snapshot.copied) {
      try {
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText('').catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
    if (this.snapshot.copied) this.set({ copied: null });
  }

  // ---- form ----

  openCreate() {
    this.set({ formOpen: true, editingId: null, draft: { ...EMPTY_DRAFT, category: this.snapshot.category }, error: null });
  }

  openEdit(id: string) {
    const row = this.raw.find((item) => item.id === id);
    const secret = this.secrets.get(id);
    if (!row || !secret) return;
    this.set({
      formOpen: true,
      editingId: id,
      draft: { title: row.title, category: row.category, url: row.url, ...secret },
      error: null,
    });
  }

  closeForm() {
    this.set({ formOpen: false, editingId: null, draft: { ...EMPTY_DRAFT }, error: null });
  }

  setDraft(field: DraftField, value: string) {
    this.set({ draft: { ...this.snapshot.draft, [field]: value } });
  }

  generate() {
    this.setDraft('password', generatePassword(20));
  }

  toggleReveal(key: string) {
    this.set({ reveal: { ...this.snapshot.reveal, [key]: !this.snapshot.reveal[key] } });
  }

  async save() {
    if (this.snapshot.busy || !this.dk) return;
    const draft = this.snapshot.draft;
    const title = draft.title.trim();
    if (!title) return this.set({ error: '请填写标题' });
    if (title.length > 200) return this.set({ error: '标题不能超过 200 个字符' });
    for (const field of ['category', 'url', 'note'] as const) {
      if (draft[field].length > (field === 'note' ? 5000 : 300)) return this.set({ error: `${field} 太长了` });
    }
    this.set({ busy: true, error: null });
    const id = this.snapshot.editingId ?? uid('v');
    const enc = {
      account: seal(this.dk, draft.account, fieldAad(id, 'account')),
      password: seal(this.dk, draft.password, fieldAad(id, 'password')),
      note: seal(this.dk, draft.note, fieldAad(id, 'note')),
    };
    const result = await callTool('save', {
      id,
      title,
      category: draft.category.trim(),
      url: draft.url.trim(),
      enc,
    });
    if (!result.ok) return this.set({ busy: false, error: result.message });
    await this.refresh();
    this.set({ busy: false, formOpen: false, editingId: null, draft: { ...EMPTY_DRAFT } });
    this.broadcast('refresh');
  }

  async remove(id: string) {
    const result = await callTool('remove', { id });
    if (!result.ok) return this.set({ notice: result.message });
    if (this.snapshot.editingId === id) this.closeForm();
    await this.refresh();
    this.broadcast('refresh');
  }
}

function fromB64Key(text: string): Uint8Array {
  const bytes = new Uint8Array(32);
  const raw = atob(text);
  for (let index = 0; index < raw.length && index < 32; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

// ---- talking to the kernel through the vault plugin's own tools ----

type ToolReply = { ok: true; result: any } | { ok: false; code: string; message: string };

/** The vault page declares each of these as an action; the kernel maps it to the matching vault tool. */
async function callTool(name: string, context: Record<string, unknown>): Promise<ToolReply> {
  try {
    const response = await fetch('/api/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionId: uid('act'), pageId: 'vault.list', name, context }),
    });
    const body = (await response.json().catch(() => null)) as
      | { ok: true; result?: unknown }
      | { ok: false; error: { code: string; message: string } }
      | null;
    if (!body) return { ok: false, code: 'HTTP', message: `服务暂时不可用（${response.status}）` };
    if (!body.ok) return { ok: false, code: body.error.code, message: body.error.message };
    return { ok: true, result: body.result };
  } catch {
    return { ok: false, code: 'NETWORK', message: '网络异常，请重试' };
  }
}

export const vault = new VaultStore();

export function useVault(): VaultSnapshot {
  return useSyncExternalStore(vault.subscribe, vault.getSnapshot, vault.getSnapshot);
}
