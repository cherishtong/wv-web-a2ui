/**
 * Browser side of a page: loads it, renders it, keeps it current and sends its
 * actions. It knows the page format only; every feature is described by the
 * page document.
 *
 * Shown data = latest server data + pending actions replayed on top. That one
 * rule covers instant feedback, rollback and changes arriving from elsewhere.
 */
import { MessageProcessor } from '@a2ui/web_core';
import type { SurfaceModel } from '@a2ui/web_core';
import { toast } from 'sonner';
import { shadcnCatalog } from '@/catalog';
import { uid } from '@/lib/utils';
import { CATALOG_ID } from '@shared/catalog';
import type { ActionSpec } from '@shared/page';
import type {
  ActionResponse,
  A2uiWireMessage,
  Manifest,
  NavPage,
  PageData,
  PageResponse,
  PageSnapshot,
  ServerEvent,
} from '@shared/protocol';
import { applyRule, checkContext } from './optimistic';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error' | 'missing';

export type DebugEventKind = 'snapshot' | 'action' | 'local' | 'sse' | 'rollback' | 'error';

export interface DebugEvent {
  id: number;
  at: number;
  kind: DebugEventKind;
  title: string;
  detail?: unknown;
}

export interface PendingActionInfo {
  actionId: string;
  name: string;
}

interface PendingAction {
  id: string;
  name: string;
  spec: ActionSpec;
  context: Record<string, unknown>;
  /** The server has finished; drop this once data fetched afterwards arrives. */
  confirmed: boolean;
  /** Local-only values this action replaced, e.g. the cleared input. */
  drafts: Array<{ path: string; before: unknown; after: unknown }>;
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (response.status === 401) window.dispatchEvent(new Event('butler:unauthorized'));
  if (!response.ok) throw new HttpError(response.status);
  return (await response.json()) as T;
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export class SurfaceRuntime {
  readonly processor: MessageProcessor<any>;

  route = '';
  page: PageSnapshot | undefined;
  status: ConnectionStatus = 'connecting';

  private events: EventSource | null = null;
  private disposed = false;
  private online = false;
  private surfacesCache: SurfaceModel<any>[] = [];
  private navCache: NavPage[] = [];
  private storeListeners = new Set<() => void>();
  private statusListeners = new Set<() => void>();
  private serverData: Record<string, unknown> = {};
  private pendingActions = new Map<string, PendingAction>();
  /** Actions reach the server in the order they were made. */
  private outbox: Promise<unknown> = Promise.resolve();
  /** Bumped on navigation, so late answers for a page that is gone are ignored. */
  private visit = 0;
  private refreshing: Promise<void> | null = null;
  private refreshAgain = false;

  // ---- debugger instrumentation ----
  private debugEvents: DebugEvent[] = [];
  private debugSeq = 0;
  private debugListeners = new Set<() => void>();
  private pendingCache: PendingActionInfo[] = [];

  constructor() {
    this.processor = new MessageProcessor(
      [shadcnCatalog],
      (action: { name: string; surfaceId: string; context: Record<string, unknown> }) => {
        this.dispatchAction(action);
      },
      {
        version: '1.0',
        errorHandler: (error: any) => console.error('[a2ui] renderer error', error),
      },
    );
    this.processor.onSurfaceCreated(() => this.refreshSurfaces());
    this.processor.onSurfaceDeleted(() => this.refreshSurfaces());
  }

  get surfaceId() {
    return this.page?.pageId ?? '';
  }

  // ---- external store for React ----
  subscribe = (cb: () => void) => {
    this.storeListeners.add(cb);
    return () => this.storeListeners.delete(cb);
  };
  getSurfaces = () => this.surfacesCache;
  subscribeStatus = (cb: () => void) => {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  };
  getStatus = () => this.status;
  getNav = () => this.navCache;

  subscribeDebug = (cb: () => void) => {
    this.debugListeners.add(cb);
    return () => this.debugListeners.delete(cb);
  };
  getDebugEvents = () => this.debugEvents;
  getPendingActions = () => this.pendingCache;

  clearDebugEvents = () => {
    this.debugEvents = [];
    this.emitDebug();
  };

  private emitDebug() {
    for (const cb of this.debugListeners) cb();
  }

  private pushDebug(kind: DebugEventKind, title: string, detail?: unknown) {
    if (this.disposed) return;
    const event: DebugEvent = {
      id: ++this.debugSeq,
      at: Date.now(),
      kind,
      title,
      ...(detail !== undefined ? { detail } : {}),
    };
    const next = [...this.debugEvents, event];
    this.debugEvents = next.length > 300 ? next.slice(next.length - 300) : next;
    this.emitDebug();
  }

  private refreshPendingCache() {
    this.pendingCache = [...this.pendingActions.values()].map(({ id, name }) => ({ actionId: id, name }));
    this.emitDebug();
  }

  private refreshSurfaces() {
    this.surfacesCache = Array.from(this.processor.model.surfacesMap.values());
    for (const cb of this.storeListeners) cb();
  }

  private setStatus(next: ConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    for (const cb of this.statusListeners) cb();
  }

  // ---- lifecycle ----

  async start(route: string) {
    if (!this.events) this.connect();
    await Promise.all([this.loadNav(), this.open(route)]);
  }

  async open(route: string) {
    const visit = (this.visit += 1);
    this.route = route;
    if (!this.page) this.setStatus('connecting');
    try {
      const { page, data } = await getJson<PageResponse>(`/api/page?route=${encodeURIComponent(route)}`);
      if (visit !== this.visit || this.disposed) return;
      this.show(page, data);
      this.setStatus(this.online ? 'connected' : 'connecting');
    } catch (error) {
      if (visit !== this.visit || this.disposed) return;
      this.pushDebug('error', '页面加载失败', { route, error: String(error) });
        this.close();
      if (error instanceof HttpError && error.status === 401) return;
      this.setStatus(error instanceof HttpError && error.status === 404 ? 'missing' : 'error');
    }
  }

  async loadNav() {
    try {
      this.navCache = (await getJson<Manifest>('/api/manifest')).pages;
      for (const cb of this.storeListeners) cb();
    } catch (error) {
      this.pushDebug('error', '导航加载失败', { error: String(error) });
    }
  }

  dispose() {
    this.disposed = true;
    this.visit += 1;
    this.events?.close();
    this.events = null;
    this.processor.dispose();
    this.storeListeners.clear();
    this.statusListeners.clear();
    this.debugListeners.clear();
  }

  private connect() {
    const events = new EventSource('/api/events');
    this.events = events;
    events.onopen = () => {
      if (this.disposed) return;
      this.online = true;
      // Whatever happened while disconnected is caught up by reading again.
      if (this.page) {
        this.setStatus('connected');
        void this.resync();
      }
    };
    events.onmessage = (message) => {
      if (!this.disposed) this.handleEvent(JSON.parse(message.data) as ServerEvent);
    };
    events.onerror = () => {
      if (this.disposed) return;
      this.online = false;
      if (this.page) this.setStatus('reconnecting');
    };
  }

  private handleEvent(event: ServerEvent) {
    this.pushDebug('sse', `SSE ${event.type}`, event);
    if (event.type === 'manifest.changed') {
      void this.loadNav();
      void this.open(this.route);
    } else if (event.type === 'page.published') {
      if (event.pageId === this.page?.pageId && event.versionId !== this.page.versionId) void this.resync();
    } else if (!(event.causedBy && this.pendingActions.has(event.causedBy))) {
      const sources = Object.values(this.page?.document.data ?? {});
      if (sources.some((source) => event.tools.includes(source.tool))) void this.refreshData();
    }
  }

  // ---- showing a page ----

  private send(messages: A2uiWireMessage[]) {
    try {
      this.processor.processMessages(messages.map((message) => ({ version: '1.0', ...message })) as any);
    } catch (error) {
      console.error('[a2ui] update failed', error);
      this.pushDebug('error', '页面更新失败', { error: String(error) });
    }
  }

  private close() {
    if (!this.page) return;
    const surfaceId = this.page.pageId;
    this.page = undefined;
    this.pendingActions.clear();
    this.refreshPendingCache();
    this.send([{ deleteSurface: { surfaceId } }]);
  }

  private show(page: PageSnapshot, data: PageData) {
    const { document } = page;
    const surfaceId = page.pageId;
    if (this.page?.pageId === surfaceId) {
      this.update(page);
    } else {
      this.close();
      this.page = page;
      this.serverData = {};
      this.send([
        { createSurface: { surfaceId, catalogId: CATALOG_ID } },
        { updateComponents: { surfaceId, components: document.components } },
        { updateDataModel: { surfaceId, path: '/', value: structuredClone(document.state) } },
      ]);
    }
    this.receive(data);
    this.refreshSurfaces();
    this.pushDebug('snapshot', `页面 ${surfaceId} · 版本 ${page.version}`, {
      versionId: page.versionId,
      components: document.components.length,
      data,
    });
  }

  /** Applies a new version of the open page without disturbing what the person typed or toggled. */
  private update(next: PageSnapshot) {
    const previous = this.page!;
    this.page = next;
    if (previous.versionId === next.versionId) return;
    const surfaceId = next.pageId;
    const before = new Map(previous.document.components.map((node) => [node.id, node]));
    const changed = next.document.components.filter((node) => !same(before.get(node.id), node));
    if (changed.length > 0) this.send([{ updateComponents: { surfaceId, components: changed } }]);
    const walk = (from: any, to: any, path: string) => {
      if (same(from, to)) return;
      const nested = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value);
      if (nested(from) && nested(to)) {
        for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) walk(from[key], to[key], `${path}/${key}`);
      } else if (!(path in next.document.data)) {
        this.localSet(path, to);
      }
    };
    walk(previous.document.state, next.document.state, '');
  }

  /** Reads the page and its data again. */
  resync = async () => {
    const { visit, route } = this;
    try {
      const { page } = await getJson<PageResponse>(`/api/page?route=${encodeURIComponent(route)}`);
      if (visit !== this.visit || this.disposed || !this.page) return;
      this.update(page);
      this.refreshSurfaces();
      this.pushDebug('snapshot', `同步页面 · 版本 ${page.version}`, { versionId: page.versionId });
      await this.refreshData();
    } catch (error) {
      if (visit !== this.visit || this.disposed) return;
      this.pushDebug('error', '同步失败', { error: String(error) });
      if (error instanceof HttpError && error.status === 404) {
        this.close();
        this.setStatus('missing');
      }
    }
  };

  // ---- data ----

  /** One request at a time; asking again meanwhile queues exactly one more, so answers never arrive out of order. */
  private refreshData(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false;
        const { visit, page } = this;
        if (!page || Object.keys(page.document.data).length === 0) {
          this.settle([...this.pendingActions.values()].filter((action) => action.confirmed));
          return;
        }
        const settled = [...this.pendingActions.values()].filter((action) => action.confirmed);
        try {
          const data = await getJson<PageData>(`/api/pages/${encodeURIComponent(page.pageId)}/data`);
          if (visit === this.visit && !this.disposed) this.receive(data, settled);
        } catch (error) {
          if (visit === this.visit && !this.disposed) {
            this.pushDebug('error', '数据刷新失败', { error: String(error) });
          }
        }
      } while (this.refreshAgain && !this.disposed);
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private receive(data: PageData, settled: PendingAction[] = []) {
    Object.assign(this.serverData, data.values);
    for (const [path, message] of Object.entries(data.errors)) {
      this.pushDebug('error', `数据 ${path} 加载失败：${message}`);
    }
    this.settle(settled);
  }

  private settle(actions: PendingAction[]) {
    for (const action of actions) this.pendingActions.delete(action.id);
    this.render();
    this.refreshPendingCache();
  }

  private render() {
    if (!this.page) return;
    for (const path of Object.keys(this.page.document.data)) {
      if (!(path in this.serverData)) continue;
      let value = this.serverData[path];
      for (const action of this.pendingActions.values()) {
        for (const rule of action.spec.optimistic ?? []) {
          if (rule.path === path) value = applyRule(value, rule, action.context);
        }
      }
      if (!same(this.localGet(path), value)) this.localSet(path, value);
    }
    const running = new Set([...this.pendingActions.values()].map((action) => action.name));
    for (const name of Object.keys(this.page.document.actions)) {
      const path = `/_ui/pending/${name}`;
      if (Boolean(this.localGet(path)) !== running.has(name)) this.localSet(path, running.has(name));
    }
  }

  /** For data a page's own components manage (declared in the document's `state`, not in `data`). */
  setLocalData(path: string, value: unknown) {
    if (this.page) this.localSet(path, value);
  }

  private localGet(path: string): unknown {
    return this.page && this.processor.model.getSurface(this.page.pageId)?.dataModel.get(path);
  }

  private localSet(path: string, value: unknown) {
    // Controls write into the model in place, so it must never share objects with `serverData`.
    if (this.page) {
      this.send([{ updateDataModel: { surfaceId: this.page.pageId, path, value: structuredClone(value) } }]);
    }
  }

  // ---- actions ----

  private dispatchAction(request: { name: string; surfaceId: string; context: Record<string, unknown> }) {
    const { page, visit } = this;
    if (!page || request.surfaceId !== page.pageId) return;
    const { name } = request;
    const spec = page.document.actions[name];
    if (!spec) {
      this.pushDebug('error', `页面没有动作 ${name}`);
      return;
    }
    const context = { ...request.context };
    const problem = checkContext(spec, context);
    if (problem) {
      this.pushDebug('error', `动作 ${name} 未提交：${problem}`);
      toast.error(problem);
      this.render();
      return;
    }
    for (const key of spec.generate ?? []) context[key] = uid('id');

    const action: PendingAction = { id: uid('act'), name, spec, context, confirmed: false, drafts: [] };
    for (const rule of spec.optimistic ?? []) {
      if (rule.path in page.document.data) continue;
      const before = this.localGet(rule.path);
      const after = applyRule(before, rule, context);
      action.drafts.push({ path: rule.path, before, after });
      this.localSet(rule.path, after);
    }
    this.pendingActions.set(action.id, action);
    this.render();
    this.refreshPendingCache();
    if (spec.optimistic) this.pushDebug('local', `立即显示 ${name}`, { actionId: action.id });
    this.outbox = this.outbox.then(() => this.submit(action, page.pageId, visit));
  }

  private async submit(action: PendingAction, pageId: string, visit: number) {
    this.pushDebug('action', `提交动作 ${action.name}`, { actionId: action.id });
    let problem: string | undefined;
    try {
      const response = await fetch('/api/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId: action.id, pageId, name: action.name, context: action.context }),
      });
      const body = (await response.json()) as ActionResponse;
      if (!body.ok) problem = body.error?.message || '操作失败，请重试';
    } catch {
      problem = '网络异常，请重试';
    }
    if (this.disposed) return;
    if (problem) toast.error(problem);
    if (visit !== this.visit || !this.pendingActions.has(action.id)) return;
    if (problem) {
      this.pushDebug('error', `动作 ${action.name} 失败：${problem}`, { actionId: action.id });
      for (const draft of action.drafts) {
        // Give the text back, unless something new was typed meanwhile.
        if (same(this.localGet(draft.path), draft.after)) this.localSet(draft.path, draft.before);
      }
      this.settle([action]);
      this.pushDebug('rollback', `撤回 ${action.name} 的即时显示`, { actionId: action.id });
    } else {
      action.confirmed = true;
      this.pushDebug('action', `动作已完成 ${action.name}`, { actionId: action.id });
    }
    // Also after a failure: the row may be gone on the server.
    void this.refreshData();
  }
}
