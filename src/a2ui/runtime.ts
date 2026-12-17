import { MessageProcessor } from '@a2ui/web_core';
import type { SurfaceModel } from '@a2ui/web_core';
import { toast } from 'sonner';
import { shadcnCatalog } from '@/catalog';
import { uid } from '@/lib/utils';
import type {
  ActionRequest,
  ActionResponse,
  A2uiWireMessage,
  ServerEnvelope,
  SurfaceSnapshot,
} from '@shared/protocol';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

export type DebugEventKind =
  | 'snapshot'
  | 'action'
  | 'local'
  | 'sse'
  | 'rollback'
  | 'error'
  | 'gap';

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

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
}

function describeMessage(message: A2uiWireMessage): string {
  if (message.updateDataModel) return `updateDataModel ${message.updateDataModel.path ?? '/'}`;
  if (message.updateComponents) {
    return `updateComponents ×${message.updateComponents.components?.length ?? 0}`;
  }
  if (message.createSurface) return `createSurface ${message.createSurface.surfaceId ?? ''}`.trim();
  if (message.deleteSurface) return `deleteSurface ${message.deleteSurface.surfaceId ?? ''}`.trim();
  const keys = Object.keys(message).filter((key) => key !== 'version');
  return keys.join('+') || 'message';
}

type LocalPatch = { path: string; value: unknown };
type IntentPlan = { patches: LocalPatch[]; rollback: LocalPatch[] } | { error: string };
type Intent = (
  context: Record<string, any>,
  get: <T>(path: string) => T | undefined,
) => IntentPlan;

interface Todo {
  id: string;
  title: string;
  done: boolean;
}

type PendingAction = { name: string; rollback: LocalPatch[] };

/**
 * Action intents: pure local plans applied in the same frame as the click.
 * They never talk to the network. Server canonical updates reconcile later.
 */
const intents: Record<string, Intent> = {
  add_todo(context, get) {
    const title = String(context.title ?? '').trim();
    if (!title) return { error: '请输入待办内容' };
    if (title.length > 200) return { error: '待办内容不能超过 200 个字符' };
    const todos = get<Todo[]>('/todos') ?? [];
    const row: Todo = { id: String(context.clientId), title, done: false };
    return {
      patches: [
        { path: '/todos', value: [...todos, row] },
        { path: '/newTodo', value: '' },
      ],
      rollback: [
        { path: '/todos', value: todos },
        { path: '/newTodo', value: get<string>('/newTodo') ?? '' },
      ],
    };
  },
  set_todo_done(context, get) {
    const todos = get<Todo[]>('/todos') ?? [];
    const id = String(context.id ?? '');
    const done = context.done === true || context.done === 'true';
    if (!todos.some((t) => t.id === id)) return { error: '待办不存在' };
    return {
      patches: [
        {
          path: '/todos',
          value: todos.map((t) => (t.id === id ? { ...t, done } : t)),
        },
      ],
      rollback: [{ path: '/todos', value: todos }],
    };
  },
  toggle_todo(context, get) {
    const todos = get<Todo[]>('/todos') ?? [];
    const id = String(context.id ?? '');
    const target = todos.find((t) => t.id === id);
    if (!target) return { error: '待办不存在' };
    return {
      patches: [
        { path: '/todos', value: todos.map((t) => (t.id === id ? { ...t, done: !target.done } : t)) },
      ],
      rollback: [{ path: '/todos', value: todos }],
    };
  },
  delete_todo(context, get) {
    const todos = get<Todo[]>('/todos') ?? [];
    const id = String(context.id ?? '');
    return {
      patches: [{ path: '/todos', value: todos.filter((t) => t.id !== id) }],
      rollback: [{ path: '/todos', value: todos }],
    };
  },
  clear_completed(_context, get) {
    const todos = get<Todo[]>('/todos') ?? [];
    return {
      patches: [{ path: '/todos', value: todos.filter((t) => !t.done) }],
      rollback: [{ path: '/todos', value: todos }],
    };
  },
};

export class SurfaceRuntime {
  readonly processor: MessageProcessor<any>;

  route = '';
  surfaceId = '';
  catalogId = '';
  revision = 0;
  lastSeq = 0;
  status: ConnectionStatus = 'connecting';

  private es: EventSource | null = null;
  private disposed = false;
  private surfacesCache: SurfaceModel<any>[] = [];
  private storeListeners = new Set<() => void>();
  private statusListeners = new Set<() => void>();
  private resyncing: Promise<void> | null = null;
  private resyncBuffer: ServerEnvelope[] = [];
  private localSeq = 0;

  // ---- debugger instrumentation ----
  private debugEvents: DebugEvent[] = [];
  private debugSeq = 0;
  private debugListeners = new Set<() => void>();
  private pendingCache: PendingActionInfo[] = [];
  private pendingActions = new Map<string, PendingAction>();

  constructor() {
    this.processor = new MessageProcessor(
      [shadcnCatalog],
      (action: { name: string; surfaceId: string; context: Record<string, unknown> }) => {
        void this.dispatchAction(action);
      },
      {
        version: '1.0',
        errorHandler: (error: any) => console.error('[a2ui] renderer error', error),
      },
    );
    this.processor.onSurfaceCreated(() => this.refreshSurfaces());
    this.processor.onSurfaceDeleted(() => this.refreshSurfaces());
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
    this.pendingCache = Array.from(this.pendingActions.entries()).map(([actionId, action]) => ({
      actionId,
      name: action.name,
    }));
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
  async start(route = '/todos') {
    this.route = route;
    this.setStatus('connecting');
    try {
      const boot = await this.fetchSnapshot(route);
      this.applySnapshot(boot, true, 'bootstrap');
      this.connect();
    } catch (err) {
      console.error('[a2ui] bootstrap failed', err);
      this.pushDebug('error', '引导快照加载失败', { route, error: String(err) });
      this.setStatus('error');
    }
  }

  async fetchSnapshot(route: string): Promise<SurfaceSnapshot> {
    const res = await fetch(`/api/pages/${encodeURIComponent(route.replace(/^\//, ''))}`);
    if (!res.ok) throw new Error(`bootstrap ${res.status}`);
    return (await res.json()) as SurfaceSnapshot;
  }

  resync = async () => {
    if (this.resyncing) return this.resyncing;
    this.resyncBuffer = [];
    this.resyncing = (async () => {
      let recovered = false;
      try {
        const res = await fetch(`/api/surfaces/${encodeURIComponent(this.surfaceId)}/snapshot`);
        if (!res.ok) throw new Error(`snapshot ${res.status}`);
        const snap = (await res.json()) as SurfaceSnapshot;
        this.applySnapshot(snap, true, 'resync');
        recovered = true;
      } catch (err) {
        console.error('[a2ui] resync failed', err);
        this.pushDebug('error', '重新同步快照失败', { error: String(err) });
        this.setStatus('reconnecting');
      } finally {
        this.resyncing = null;
        const buffered = this.resyncBuffer.splice(0).sort((a, b) => a.seq - b.seq);
        // Envelopes received while the snapshot was in flight were not
        // reflected in it. Replay them in order; envelopes already covered by
        // the snapshot are dropped by the usual `seq <= lastSeq` check.
        if (recovered) {
          for (const env of buffered) this.handleEnvelope(env);
        }
      }
    })();
    return this.resyncing;
  };

  dispose() {
    this.disposed = true;
    this.es?.close();
    this.es = null;
    this.processor.dispose();
    this.storeListeners.clear();
    this.statusListeners.clear();
    this.debugListeners.clear();
  }

  // ---- snapshot + SSE ----
  applySnapshot(
    snapshot: SurfaceSnapshot,
    clearPending = true,
    origin: 'bootstrap' | 'resync' | 'envelope' = 'resync',
  ) {
    if (this.disposed) return;
    this.surfaceId = snapshot.surfaceId;
    this.catalogId = snapshot.catalogId;
    this.revision = snapshot.revision;
    this.lastSeq = snapshot.seq;
    const surfaceId = snapshot.surfaceId;
    const existing = this.processor.model.getSurface(surfaceId);
    const messages: A2uiWireMessage[] = [];
    if (!existing) {
      messages.push({
        version: '1.0',
        createSurface: { surfaceId, catalogId: snapshot.catalogId },
      });
    }
    messages.push({
      version: '1.0',
      updateComponents: { surfaceId, components: snapshot.components },
    });
    messages.push({
      version: '1.0',
      updateDataModel: { surfaceId, path: '/', value: snapshot.data },
    });
    if (clearPending) this.pendingActions.clear();
    try {
      this.processor.processMessages(messages as any);
    } catch (err) {
      console.error('[a2ui] applySnapshot failed', err);
      this.pushDebug('error', '应用快照失败', { origin, error: String(err) });
    }
    this.refreshSurfaces();
    this.refreshPendingCache();
    const label = origin === 'bootstrap' ? '引导快照' : origin === 'envelope' ? '快照信封' : '重同步快照';
    this.pushDebug('snapshot', `${label} · rev ${snapshot.revision} · seq #${snapshot.seq}`, {
      origin,
      surfaceId: snapshot.surfaceId,
      catalogId: snapshot.catalogId,
      revision: snapshot.revision,
      seq: snapshot.seq,
      components: snapshot.components.length,
      data: snapshot.data,
    });
  }

  private connect() {
    this.es?.close();
    const url = `/api/stream?surface=${encodeURIComponent(this.surfaceId)}&since=${this.lastSeq}`;
    const es = new EventSource(url);
    this.es = es;
    es.onopen = () => {
      if (this.disposed) return;
      this.setStatus('connected');
    };
    es.onmessage = (event) => {
      try {
        this.handleEnvelope(JSON.parse(event.data) as ServerEnvelope);
      } catch (err) {
        console.error('[a2ui] bad envelope', err);
      }
    };
    es.onerror = () => {
      if (this.disposed) return;
      // EventSource reconnects on its own and sends Last-Event-ID.
      this.setStatus('reconnecting');
    };
  }

  handleEnvelope(env: ServerEnvelope) {
    if (this.disposed) return;
    // While a snapshot resync is in flight, hold live envelopes and replay them
    // after the snapshot lands, so nothing that happened after the snapshot
    // was generated gets lost.
    if (this.resyncing) {
      this.resyncBuffer.push(env);
      return;
    }
    if (env.snapshot) {
      this.applySnapshot(env.snapshot, true, 'envelope');
      this.setStatus('connected');
      return;
    }
    if (env.seq <= this.lastSeq) return; // duplicate
    if (env.seq > this.lastSeq + 1) {
      // Gap: immediately fetch a fresh snapshot rather than applying out-of-order patches.
      this.pushDebug(
        'gap',
        `序号缺口：期望 #${this.lastSeq + 1}，收到 #${env.seq}，重新拉取快照`,
        { expected: this.lastSeq + 1, received: env.seq },
      );
      void this.resync();
      return;
    }
    this.lastSeq = env.seq;
    if (env.revision >= this.revision) this.revision = env.revision;

    if (env.messages?.length) {
      try {
        this.processor.processMessages(env.messages as any);
      } catch (err) {
        console.error('[a2ui] message apply failed', err);
        this.pushDebug('error', '应用服务端消息失败，重新同步', { seq: env.seq, error: String(err) });
        void this.resync();
        return;
      }
    }
    if (env.causedBy) {
      const pending = this.pendingActions.get(env.causedBy);
      if (pending) {
        this.pendingActions.delete(env.causedBy);
        this.syncPendingFlag(pending.name);
        this.refreshPendingCache();
      }
    }
    const summary = (env.messages ?? []).map(describeMessage).join(', ');
    this.pushDebug(
      'sse',
      `SSE #${env.seq} · rev ${env.revision}${env.causedBy ? ` · ${shortId(env.causedBy)}` : ''}${summary ? ` · ${summary}` : ''}`,
      env,
    );
  }

  // ---- local-first data updates ----
  private currentSurface() {
    return this.surfaceId ? this.processor.model.getSurface(this.surfaceId) : undefined;
  }

  localSet(path: string, value: unknown) {
    const surface = this.currentSurface();
    if (!surface) return;
    try {
      this.processor.processMessages([
        {
          version: '1.0',
          updateDataModel: { surfaceId: this.surfaceId, path, value },
        },
      ] as any);
    } catch (err) {
      console.error('[a2ui] localSet failed', path, err);
    }
  }

  /** `/_ui/pending/<action>` stays true while any action of that name is in flight. */
  private syncPendingFlag(name: string) {
    const active = Array.from(this.pendingActions.values()).some((pending) => pending.name === name);
    this.localSet(`/_ui/pending/${name}`, active);
  }

  private rollbackAction(actionId: string) {
    const pending = this.pendingActions.get(actionId);
    if (!pending) return;
    this.pendingActions.delete(actionId);
    this.refreshPendingCache();
    for (const patch of [...pending.rollback].reverse()) {
      this.localSet(patch.path, patch.value);
    }
    this.pushDebug('rollback', `回滚 ${pending.name} 的乐观更新`, {
      actionId,
      rollback: pending.rollback,
    });
  }

  // ---- actions ----
  private async dispatchAction(action: {
    name: string;
    surfaceId: string;
    context: Record<string, unknown>;
  }) {
    if (!this.surfaceId || action.surfaceId !== this.surfaceId) return;
    const name = action.name;
    const context: Record<string, unknown> = { ...action.context };
    if (name === 'add_todo') {
      context.clientId = uid('todo');
    }

    const surface = this.currentSurface();
    const get = <T,>(path: string): T | undefined => surface?.dataModel.get<T>(path) as T | undefined;

    const actionId = uid('act');
    const intent = intents[name];
    if (intent) {
      const plan = intent(context, get);
      if ('error' in plan) {
        this.pushDebug('error', `动作 ${name} 被本地校验拦截：${plan.error}`, { name, context });
        toast.error(plan.error);
        return;
      }
      this.pendingActions.set(actionId, { name, rollback: plan.rollback });
      this.syncPendingFlag(name);
      this.refreshPendingCache();
      for (const patch of plan.patches) this.localSet(patch.path, patch.value);
      this.pushDebug('local', `乐观应用 ${name}`, { actionId, context, patches: plan.patches });
    } else {
      this.pendingActions.set(actionId, { name, rollback: [] });
      this.syncPendingFlag(name);
      this.refreshPendingCache();
    }

    const request: ActionRequest = {
      actionId,
      surfaceId: this.surfaceId,
      name,
      context,
      baseRevision: this.revision,
      clientTime: Date.now(),
    };
    this.pushDebug('action', `提交动作 ${name}`, request);

    try {
      const res = await fetch('/api/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      const json = (await res.json()) as ActionResponse;
      if (!json.ok) {
        // A canonical envelope may have already arrived and cleared pending; then keep it.
        if (!this.pendingActions.has(actionId)) return;
        this.pushDebug('error', `动作 ${name} 失败：${json.error?.message ?? '未知错误'}`, {
          request,
          response: json,
        });
        if (json.snapshot) {
          this.applySnapshot(json.snapshot, true, 'resync');
        } else {
          this.rollbackAction(actionId);
        }
        this.syncPendingFlag(name);
        toast.error(json.error?.message || '操作失败，请重试');
      } else {
        this.pushDebug(
          'action',
          `动作已确认 ${name} · rev ${json.revision} · seq #${json.seq}`,
          { request, response: json },
        );
      }
      // ok: wait for the SSE envelope causedBy=actionId to clear pending.
    } catch (err) {
      if (!this.pendingActions.has(actionId)) return;
      this.pushDebug('error', `网络异常：${name} 提交失败`, { request, error: String(err) });
      this.rollbackAction(actionId);
      this.syncPendingFlag(name);
      toast.error('网络异常，请重试');
    }
  }

  /** used by tests / debugging */
  get currentLocalSeq() {
    return ++this.localSeq;
  }
}
