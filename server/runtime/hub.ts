/**
 * SurfaceHub — the authoritative, SQLite-backed state for A2UI surfaces.
 *
 * Responsibilities:
 *  - build bootstrap snapshots (components + data + revision/seq),
 *  - apply actions transactionally with idempotency (action_log),
 *  - append canonical events and fan them out over SSE,
 *  - replay retained events after a disconnect, falling back to a snapshot.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from '../db';
import type {
  ActionRequest,
  ActionResponse,
  A2uiWireMessage,
  ServerEnvelope,
  SurfaceSnapshot,
} from '../../shared/protocol';
import type {
  AppliedOperation,
  ChatMessageMeta,
  ChatMessageRecord,
  ChatOperation,
} from '../../shared/chat';
import {
  SECTION_ORDER,
  UI_ACCENT_VALUES,
  UI_BASE_VALUES,
  UI_DEFAULTS,
  type SectionId,
  type UiPrimitive,
} from '../../shared/surface';
import { validateComponentNode } from '../../shared/catalog';
import type { WireComponent } from '../templates/builder';
import { buildTodoTemplate } from '../templates/todo';

const EVENT_RETENTION = 200;
const MAX_TITLE_LENGTH = 200;

function truncateText(text: string, max = 28): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  return singleLine.length > max ? `${singleLine.slice(0, max)}…` : singleLine;
}

function formatTodoRef(ref: { id?: string; title?: string }): string {
  return ref.id ?? ref.title ?? '未命名待办';
}

interface SurfaceRow {
  surface_id: string;
  route: string;
  catalog_id: string;
  revision: number;
  last_seq: number;
  components_json: string;
}

interface TodoRow {
  id: string;
  title: string;
  done: number;
}

export interface Todo {
  id: string;
  title: string;
  done: boolean;
}

export interface SurfaceContext {
  surfaceId: string;
  route: string;
  revision: number;
  seq: number;
  components: WireComponent[];
  data: Record<string, unknown>;
}

export interface ChatApplyResult {
  changed: boolean;
  applied: AppliedOperation[];
  errors: string[];
  revision: number;
  seq: number;
  surfaceId: string;
}

type Subscriber = (envelope: ServerEnvelope) => void;

type HandlerOutcome =
  | { ok: true }
  | { ok: false; status: number; code: string; message: string; withSnapshot?: boolean };

type ActionHandler = (context: Record<string, unknown>, now: string) => HandlerOutcome;

const fail = (
  status: number,
  code: string,
  message: string,
  withSnapshot = false,
): HandlerOutcome => ({ ok: false, status, code, message, withSnapshot });

function normalizeRoute(route: string): string {
  const trimmed = route.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return `/${trimmed}`;
}

export class SurfaceHub {
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private readonly handlers: Record<string, ActionHandler>;

  constructor(private readonly db: Db) {
    this.handlers = {
      add_todo: (context, now) => this.addTodo(context, now),
      set_todo_done: (context, now) => this.setTodoDone(context, now),
      toggle_todo: (context, now) => this.toggleTodo(context, now),
      delete_todo: (context, now) => this.deleteTodo(context, now),
    };
  }

  // ---- reads ----

  private surfaceById(surfaceId: string): SurfaceRow | undefined {
    return this.db.prepare('SELECT * FROM surfaces WHERE surface_id = ?').get(surfaceId) as
      | SurfaceRow
      | undefined;
  }

  private surfaceByRoute(route: string): SurfaceRow | undefined {
    return this.db.prepare('SELECT * FROM surfaces WHERE route = ?').get(normalizeRoute(route)) as
      | SurfaceRow
      | undefined;
  }

  listTodos(): Todo[] {
    const rows = this.db
      .prepare('SELECT id, title, done FROM todos ORDER BY position ASC, created_at ASC')
      .all() as TodoRow[];
    return rows.map((row) => ({ id: row.id, title: row.title, done: row.done === 1 }));
  }

  private buildData(
    todos: Todo[],
    uiOverrides: Record<string, UiPrimitive>,
  ): Record<string, unknown> {
    return {
      heading: '待办事项',
      // Ephemeral input draft: always empty in canonical snapshots, never
      // overwritten by canonical patches (those only target /todos).
      newTodo: '',
      todos,
      // Client-only UI state: templates bind to these paths and write back
      // through `setValue` / `setChecked`; chat edits can also persist
      // canonical overrides in `surface_ui_state`.
      ui: { ...UI_DEFAULTS, ...uiOverrides },
      demo: {
        spark: {
          users: [32, 38, 35, 46, 52, 49, 61, 68, 64, 78, 85, 92],
          connections: [40, 44, 42, 50, 47, 56, 60, 58, 66, 72, 70, 78],
          sync: [88, 90, 91, 93, 92, 94, 95, 95, 97, 98, 99, 99.8],
          rules: [12, 16, 15, 20, 24, 22, 28, 32, 35, 38, 44, 52],
        },
        charts: {
          trafficSeries: [
            { key: 'pageviews', label: '页面浏览', color: 'chart-1' },
            { key: 'events', label: '交互事件', color: 'chart-2' },
          ],
          traffic: [
            { label: '12/05', pageviews: 3200, events: 1900 },
            { label: '12/06', pageviews: 3800, events: 2300 },
            { label: '12/07', pageviews: 3500, events: 2100 },
            { label: '12/08', pageviews: 4600, events: 2900 },
            { label: '12/09', pageviews: 5200, events: 3300 },
            { label: '12/10', pageviews: 4900, events: 3100 },
            { label: '12/11', pageviews: 5800, events: 3700 },
            { label: '12/12', pageviews: 5400, events: 3500 },
            { label: '12/13', pageviews: 6100, events: 4100 },
            { label: '12/14', pageviews: 5900, events: 3800 },
            { label: '12/15', pageviews: 6800, events: 4400 },
            { label: '12/16', pageviews: 7300, events: 4800 },
            { label: '12/17', pageviews: 6900, events: 4500 },
            { label: '12/18', pageviews: 7800, events: 5200 },
          ],
          sources: [
            { label: '自然搜索', value: 9800, color: 'chart-1' },
            { label: '直接访问', value: 7200, color: 'chart-2' },
            { label: '推荐链接', value: 4600, color: 'chart-3' },
            { label: '社交媒体', value: 3200, color: 'chart-4' },
          ],
          monthSeries: [
            { key: 'desktop', label: '桌面端', color: 'chart-1' },
            { key: 'mobile', label: '移动端', color: 'chart-2' },
            { key: 'tablet', label: '平板', color: 'chart-3' },
          ],
          months: [
            { label: '1月', desktop: 420, mobile: 280, tablet: 120 },
            { label: '2月', desktop: 460, mobile: 310, tablet: 140 },
            { label: '3月', desktop: 440, mobile: 340, tablet: 150 },
            { label: '4月', desktop: 520, mobile: 390, tablet: 170 },
            { label: '5月', desktop: 580, mobile: 430, tablet: 180 },
            { label: '6月', desktop: 610, mobile: 460, tablet: 210 },
            { label: '7月', desktop: 570, mobile: 500, tablet: 220 },
            { label: '8月', desktop: 640, mobile: 540, tablet: 240 },
            { label: '9月', desktop: 690, mobile: 560, tablet: 260 },
            { label: '10月', desktop: 720, mobile: 590, tablet: 280 },
            { label: '11月', desktop: 760, mobile: 620, tablet: 300 },
            { label: '12月', desktop: 810, mobile: 660, tablet: 320 },
          ],
          components: [
            { label: '按钮与操作', value: 820, color: 'chart-1' },
            { label: '表单控件', value: 610, color: 'chart-2' },
            { label: '图表可视化', value: 460, color: 'chart-3' },
            { label: '数据展示', value: 350, color: 'chart-4' },
            { label: '反馈提示', value: 280, color: 'chart-5' },
          ],
          latencySeries: [
            { key: 'p50', label: 'P50 延迟', color: 'chart-2' },
            { key: 'p95', label: 'P95 延迟', color: 'chart-1' },
          ],
          latency: [
            { label: '10:00', p50: 24, p95: 58 },
            { label: '11:00', p50: 28, p95: 66 },
            { label: '12:00', p50: 32, p95: 74 },
            { label: '13:00', p50: 30, p95: 70 },
            { label: '14:00', p50: 35, p95: 82 },
            { label: '15:00', p50: 38, p95: 88 },
            { label: '16:00', p50: 34, p95: 79 },
            { label: '17:00', p50: 41, p95: 96 },
            { label: '18:00', p50: 45, p95: 104 },
            { label: '19:00', p50: 39, p95: 92 },
            { label: '20:00', p50: 36, p95: 84 },
            { label: '21:00', p50: 31, p95: 72 },
          ],
        },
        regions: [
          { id: 'r1', name: '华东', share: 38, value: '4,742' },
          { id: 'r2', name: '华南', share: 26, value: '3,245' },
          { id: 'r3', name: '华北', share: 21, value: '2,621' },
          { id: 'r4', name: '西南', share: 15, value: '1,872' },
        ],
        tableColumns: [
          { key: 'project', label: '项目', kind: 'project', subtitleKey: 'subtitle' },
          { key: 'owner', label: '负责人', kind: 'avatar' },
          { key: 'status', label: '状态', kind: 'badge' },
          { key: 'progress', label: '进度', kind: 'progress', align: 'right' },
          { key: 'updated', label: '更新于', kind: 'mono', align: 'right' },
        ],
        tableRows: [
          {
            id: 'p1',
            project: 'A2UI Surface Runtime',
            subtitle: '模板 · 数据 · 意图',
            owner: '吴未',
            status: '进行中',
            progress: 86,
            updated: '2 分钟前',
          },
          {
            id: 'p2',
            project: 'Theme Studio 主题工坊',
            subtitle: 'OKLCH 令牌与圆角',
            owner: '林晚',
            status: '已完成',
            progress: 100,
            updated: '1 小时前',
          },
          {
            id: 'p3',
            project: 'Data Table 数据表格',
            subtitle: '排序与虚拟滚动',
            owner: '陈屿',
            status: '待审核',
            progress: 64,
            updated: '昨天',
          },
          {
            id: 'p4',
            project: 'Chart Primitives 图表原语',
            subtitle: 'SVG 渐变与提示框',
            owner: '苏禾',
            status: '进行中',
            progress: 52,
            updated: '3 天前',
          },
          {
            id: 'p5',
            project: 'Realtime Sync 实时同步',
            subtitle: 'SSE 序号与重同步',
            owner: '周野',
            status: '已暂停',
            progress: 38,
            updated: '上周',
          },
        ],
        activities: [
          {
            id: 'a1',
            name: '林晚',
            action: '更新了「主题工坊」的配色令牌',
            time: '2 分钟前',
            status: 'online',
          },
          {
            id: 'a2',
            name: '陈屿',
            action: '提交了 12 个组件模板到 SQLite',
            time: '18 分钟前',
            status: 'online',
          },
          {
            id: 'a3',
            name: '苏禾',
            action: '调整了流量趋势图表的数据范围',
            time: '1 小时前',
            status: 'away',
          },
          {
            id: 'a4',
            name: '周野',
            action: '通过了 A2UI Schema 严格校验',
            time: '3 小时前',
            status: 'busy',
          },
        ],
        faq: [
          {
            title: 'A2UI 模板究竟存在哪里？',
            content:
              '整页的组件树以 A2UI v1.0 消息格式序列化后存入 SQLite 的 surfaces 表。客户端启动时只拉取一份快照，后续增量通过 SSE 送达。',
          },
          {
            title: '乐观更新是如何回滚的？',
            content:
              '每次动作在客户端先按 intent 计划写入本地数据模型，同时记录回滚补丁。服务端返回失败或网络异常时，补丁会逆序写回，并弹出 toast 提示。',
          },
          {
            title: '为什么动态数据绑定能驱动主题？',
            content:
              '滑杆、开关和标签页都通过 { "@path": "/ui/..." } 把值写回数据模型，ThemePreview 再读取同一路径重新计算 OKLCH 令牌与圆角。',
          },
          {
            title: '如何把这份模板替换成自己的页面？',
            content:
              '修改 server/templates/todo.ts 并重新运行 npm run seed，启动时会对每个节点做 Zod 严格校验。样式与组合全部由模板里的组件树描述。',
          },
        ],
        code: {
          template: `[
  {
    "id": "todos_list",
    "component": "List",
    "children": { "componentId": "todo_row", "path": "/todos" },
    "empty": "empty_state"
  },
  {
    "id": "todo_title",
    "component": "Text",
    "text": { "@path": "title" },
    "strike": { "@path": "done" }
  }
]`,
          action: `// 模板里的动作描述
{
  event: {
    name: "set_todo_done",
    context: { id: { "@path": "id" }, done: { "@path": "done" } },
  },
}

// 客户端：先乐观更新，再提交并等待 SSE 对账
const plan = intents.set_todo_done(context, get);
for (const patch of plan.patches) localSet(patch.path, patch.value);
await fetch("/api/actions", { method: "POST", body: JSON.stringify(request) });`,
          stream: `// 服务端 Hono：按 surface 单调递增 seq 广播
const envelope = { seq: ++lastSeq, revision, causedBy: actionId, messages };
this.broadcast(surfaceId, envelope);

// 客户端：发现序号缺口时重新拉取快照
if (env.seq > this.lastSeq + 1) {
  void this.resync();
  return;
}`,
        },
        baseOptions: [
          { value: 'zinc', label: 'Zinc' },
          { value: 'slate', label: 'Slate' },
          { value: 'stone', label: 'Stone' },
          { value: 'neutral', label: 'Neutral' },
        ],
        accentOptions: [
          { value: 'zinc', label: 'Zinc', colors: ['#18181b', '#a1a1aa', '#f4f4f5'] },
          { value: 'violet', label: 'Violet', colors: ['#7c3aed', '#a78bfa', '#ede9fe'] },
          { value: 'blue', label: 'Blue', colors: ['#2563eb', '#60a5fa', '#dbeafe'] },
          { value: 'emerald', label: 'Emerald', colors: ['#059669', '#34d399', '#d1fae5'] },
          { value: 'rose', label: 'Rose', colors: ['#e11d48', '#fb7185', '#ffe4e6'] },
          { value: 'orange', label: 'Orange', colors: ['#ea580c', '#fb923c', '#ffedd5'] },
        ],
        roleOptions: [
          { value: 'designer', label: '产品设计师' },
          { value: 'engineer', label: '前端工程师' },
          { value: 'founder', label: '独立开发者' },
          { value: 'pm', label: '产品经理' },
        ],
      },
    };
  }

  snapshotForSurface(row: SurfaceRow): SurfaceSnapshot {
    return {
      surfaceId: row.surface_id,
      catalogId: row.catalog_id,
      version: 1,
      revision: row.revision,
      seq: row.last_seq,
      components: JSON.parse(row.components_json) as A2uiWireMessage[],
      data: this.buildData(this.listTodos(), this.listUiState(row.surface_id)),
    };
  }

  private listUiState(surfaceId: string): Record<string, UiPrimitive> {
    const rows = this.db
      .prepare('SELECT path, value_json FROM surface_ui_state WHERE surface_id = ?')
      .all(surfaceId) as Array<{ path: string; value_json: string }>;
    const state: Record<string, UiPrimitive> = {};
    for (const row of rows) {
      const match = /^\/ui\/([A-Za-z][A-Za-z0-9]*)$/.exec(row.path);
      if (!match) continue;
      if (!(match[1] in UI_DEFAULTS)) continue;
      try {
        state[match[1]] = JSON.parse(row.value_json) as UiPrimitive;
      } catch {
        /* ignore corrupt override */
      }
    }
    return state;
  }

  getSurfaceContext(surfaceId: string): SurfaceContext | undefined {
    const row = this.surfaceById(surfaceId);
    if (!row) return undefined;
    return {
      surfaceId: row.surface_id,
      route: row.route,
      revision: row.revision,
      seq: row.last_seq,
      components: JSON.parse(row.components_json) as WireComponent[],
      data: this.buildData(this.listTodos(), this.listUiState(row.surface_id)),
    };
  }

  // ---- chat history ----

  getChatMessages(surfaceId: string): ChatMessageRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, role, content, meta_json, created_at
           FROM chat_messages
          WHERE surface_id = ?
          ORDER BY created_at ASC, rowid ASC
          LIMIT 200`,
      )
      .all(surfaceId) as Array<{
      id: string;
      role: 'user' | 'assistant';
      content: string;
      meta_json: string | null;
      created_at: string;
    }>;
    return rows.map((row) => {
      let meta: ChatMessageMeta | undefined;
      if (row.meta_json) {
        try {
          meta = JSON.parse(row.meta_json) as ChatMessageMeta;
        } catch {
          meta = undefined;
        }
      }
      return {
        id: row.id,
        role: row.role,
        content: row.content,
        createdAt: row.created_at,
        ...(meta ? { meta } : {}),
      };
    });
  }

  appendChatMessage(
    surfaceId: string,
    role: 'user' | 'assistant',
    content: string,
    meta?: ChatMessageMeta,
  ): ChatMessageRecord {
    const id = `msg_${randomUUID()}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO chat_messages (id, surface_id, role, content, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, surfaceId, role, content, meta ? JSON.stringify(meta) : null, createdAt);
    return { id, role, content, createdAt, ...(meta ? { meta } : {}) };
  }

  clearChatMessages(surfaceId: string): void {
    this.db.prepare('DELETE FROM chat_messages WHERE surface_id = ?').run(surfaceId);
  }

  getSnapshotByRoute(route: string): SurfaceSnapshot | undefined {
    const row = this.surfaceByRoute(route);
    return row ? this.snapshotForSurface(row) : undefined;
  }

  getSnapshot(surfaceId: string): SurfaceSnapshot | undefined {
    const row = this.surfaceById(surfaceId);
    return row ? this.snapshotForSurface(row) : undefined;
  }

  // ---- SSE fan-out ----

  subscribe(surfaceId: string, listener: Subscriber): () => void {
    let set = this.subscribers.get(surfaceId);
    if (!set) {
      set = new Set();
      this.subscribers.set(surfaceId, set);
    }
    set.add(listener);
    const boundSet = set;
    return () => {
      boundSet.delete(listener);
      if (boundSet.size === 0) this.subscribers.delete(surfaceId);
    };
  }

  private broadcast(surfaceId: string, envelope: ServerEnvelope): void {
    const set = this.subscribers.get(surfaceId);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(envelope);
      } catch (error) {
        console.error('[hub] subscriber failed', error);
      }
    }
  }

  /**
   * Replays the backlog after `since`. If it is no longer contiguous (trimmed
   * by retention, or the client is ahead of the server), sends one snapshot
   * envelope instead so the client always converges.
   */
  openStream(surfaceId: string, since: number, send: Subscriber): boolean {
    const row = this.surfaceById(surfaceId);
    if (!row) return false;
    const lastSeq = row.last_seq;

    if (since === lastSeq) return true;

    if (since > lastSeq) {
      send({ seq: lastSeq, revision: row.revision, snapshot: this.snapshotForSurface(row) });
      return true;
    }

    const rows = this.db
      .prepare('SELECT seq, envelope_json FROM events WHERE surface_id = ? AND seq > ? ORDER BY seq ASC')
      .all(surfaceId, since) as Array<{ seq: number; envelope_json: string }>;

    let contiguous = rows.length === lastSeq - since;
    if (contiguous) {
      let expected = since + 1;
      for (const event of rows) {
        if (event.seq !== expected) {
          contiguous = false;
          break;
        }
        expected += 1;
      }
    }

    if (!contiguous) {
      send({ seq: lastSeq, revision: row.revision, snapshot: this.snapshotForSurface(row) });
      return true;
    }

    for (const event of rows) send(JSON.parse(event.envelope_json) as ServerEnvelope);
    return true;
  }

  // ---- actions ----

  applyAction(raw: ActionRequest): { httpStatus: number; body: ActionResponse } {
    if (!raw || typeof raw !== 'object') {
      return {
        httpStatus: 400,
        body: { ok: false, error: { code: 'BAD_REQUEST', message: '请求格式不正确' } },
      };
    }

    const actionId = typeof raw.actionId === 'string' ? raw.actionId.trim() : '';
    if (!actionId) {
      return {
        httpStatus: 400,
        body: { ok: false, error: { code: 'BAD_REQUEST', message: '缺少 actionId' } },
      };
    }

    // Idempotent replay: the same actionId always returns the first outcome.
    const logged = this.db
      .prepare('SELECT response_json FROM action_log WHERE action_id = ?')
      .get(actionId) as { response_json: string } | undefined;
    if (logged) {
      const stored = JSON.parse(logged.response_json) as ActionResponse;
      return { httpStatus: stored.ok ? 200 : 409, body: stored };
    }

    const surfaceId = typeof raw.surfaceId === 'string' ? raw.surfaceId : '';
    const name = typeof raw.name === 'string' ? raw.name : '';
    const context =
      raw.context && typeof raw.context === 'object' && !Array.isArray(raw.context)
        ? (raw.context as Record<string, unknown>)
        : {};

    const surface = this.surfaceById(surfaceId);
    if (!surface) {
      return {
        httpStatus: 404,
        body: {
          ok: false,
          actionId,
          error: { code: 'SURFACE_NOT_FOUND', message: '页面不存在或已被删除' },
        },
      };
    }

    const handler = this.handlers[name];
    if (!handler) {
      return {
        httpStatus: 422,
        body: {
          ok: false,
          actionId,
          error: { code: 'UNKNOWN_ACTION', message: `未注册的操作：${name}` },
          snapshot: this.snapshotForSurface(surface),
        },
      };
    }

    const now = new Date().toISOString();

    const run = this.db.transaction(() => {
      const outcome = handler(context, now);

      if (!outcome.ok) {
        const body: ActionResponse = {
          ok: false,
          actionId,
          error: { code: outcome.code, message: outcome.message },
        };
        this.logAction(actionId, surfaceId, name, context, 'failed', body, now);
        return {
          httpStatus: outcome.status,
          body,
          envelope: undefined as ServerEnvelope | undefined,
          attachSnapshot: Boolean(outcome.withSnapshot),
        };
      }

      const revision = surface.revision + 1;
      const seq = surface.last_seq + 1;
      const todos = this.listTodos();
      const messages: A2uiWireMessage[] = [
        {
          version: '1.0',
          updateDataModel: { surfaceId, path: '/todos', value: todos },
        },
      ];
      const envelope: ServerEnvelope = { seq, revision, causedBy: actionId, messages };
      const body: ActionResponse = { ok: true, actionId, revision, seq };

      this.db
        .prepare('UPDATE surfaces SET revision = ?, last_seq = ?, updated_at = ? WHERE surface_id = ?')
        .run(revision, seq, now, surfaceId);
      this.db
        .prepare(
          `INSERT INTO events (surface_id, seq, revision, caused_by, envelope_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(surfaceId, seq, revision, actionId, JSON.stringify(envelope), now);
      this.db
        .prepare('DELETE FROM events WHERE surface_id = ? AND seq <= ?')
        .run(surfaceId, seq - EVENT_RETENTION);
      this.logAction(actionId, surfaceId, name, context, 'done', body, now);

      return {
        httpStatus: 200,
        body,
        envelope: envelope as ServerEnvelope | undefined,
        attachSnapshot: false,
      };
    });

    const outcome = run();

    if (outcome.envelope) {
      // Fan out only after the transaction commits, so replay and live
      // subscribers observe the exact same state.
      this.broadcast(surfaceId, outcome.envelope);
    }

    let body = outcome.body;
    if (!body.ok && outcome.attachSnapshot) {
      body = { ...body, snapshot: this.getSnapshot(surfaceId) };
    }

    return { httpStatus: outcome.httpStatus, body };
  }

  private logAction(
    actionId: string,
    surfaceId: string,
    name: string,
    context: Record<string, unknown>,
    status: 'done' | 'failed',
    body: ActionResponse,
    now: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO action_log (action_id, surface_id, name, context_json, status, response_json, created_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(actionId, surfaceId, name, JSON.stringify(context), status, JSON.stringify(body), now, now);
  }

  // ---- chat / MCP edits ----

  private resolveTodo(ref: { id?: string; title?: string }): Todo | undefined {
    const todos = this.listTodos();
    if (ref.id) return todos.find((todo) => todo.id === ref.id);
    const raw = (ref.title ?? '').trim();
    const title = raw.replace(/^[「『"'“`]+|[」』"'”`]+$/g, '').trim();
    if (!title) return undefined;
    const lower = title.toLowerCase();
    return (
      todos.find((todo) => todo.title === title) ??
      todos.find((todo) => todo.title.includes(title)) ??
      todos.find((todo) => todo.title.toLowerCase().includes(lower)) ??
      todos.find((todo) => todo.id === title)
    );
  }

  /**
   * Applies a batch of validated chat / MCP edit operations transactionally,
   * persists the template + UI overrides, appends one canonical event and
   * broadcasts it to SSE subscribers after commit.
   */
  applyChatOperations(
    surfaceId: string,
    operations: ChatOperation[],
    source = 'chat',
  ): ChatApplyResult {
    type TxOutcome = ChatApplyResult & { envelope?: ServerEnvelope };
    const run = this.db.transaction((): TxOutcome => {
      const row = this.surfaceById(surfaceId);
      if (!row) {
        return {
          changed: false,
          applied: [],
          errors: ['页面不存在或已被删除'],
          revision: 0,
          seq: 0,
          surfaceId,
        };
      }

      const now = new Date().toISOString();
      const originalComponents = JSON.parse(row.components_json) as WireComponent[];
      const originalMap = new Map(originalComponents.map((node) => [node.id, node]));
      const components = originalComponents.map(
        (node) => JSON.parse(JSON.stringify(node)) as WireComponent,
      );
      const byId = new Map(components.map((node) => [node.id, node]));
      const changedNodes = new Map<string, WireComponent>();
      const uiChanges = new Map<string, UiPrimitive>();
      let todosChanged = false;
      const applied: AppliedOperation[] = [];
      const errors: string[] = [];

      const replaceNode = (next: WireComponent) => {
        const index = components.findIndex((node) => node.id === next.id);
        if (index >= 0) components[index] = next;
        else components.push(next);
        byId.set(next.id, next);
        changedNodes.set(next.id, next);
      };

      for (const op of operations) {
        switch (op.type) {
          case 'edit_text': {
            const node = byId.get(op.nodeId);
            if (!node) {
              errors.push(`未找到组件节点「${op.nodeId}」`);
              break;
            }
            const field =
              typeof node.text === 'string'
                ? 'text'
                : typeof node.label === 'string'
                  ? 'label'
                  : null;
            if (!field) {
              errors.push(`节点「${op.nodeId}」没有可编辑的静态文本或标签`);
              break;
            }
            const text = op.text.trim();
            if (!text) {
              errors.push(`节点「${op.nodeId}」的新文案不能为空`);
              break;
            }
            if (text.length > 2000) {
              errors.push(`节点「${op.nodeId}」的文案不能超过 2000 个字符`);
              break;
            }
            const next: WireComponent = { ...node, [field]: text };
            const problem = validateComponentNode(next);
            if (problem) {
              errors.push(problem);
              break;
            }
            if (node[field] === text) {
              applied.push({
                type: 'edit_text',
                nodeId: op.nodeId,
                value: text,
                summary: `节点「${op.nodeId}」的文案已是「${truncateText(text)}」`,
              });
              break;
            }
            replaceNode(next);
            applied.push({
              type: 'edit_text',
              nodeId: op.nodeId,
              value: text,
              summary: `把「${op.nodeId}」的文案改为「${truncateText(text)}」`,
            });
            break;
          }

          case 'set_ui_state': {
            const normalizedPath = op.path.startsWith('/') ? op.path : `/${op.path}`;
            const match = /^\/ui\/([A-Za-z][A-Za-z0-9]*)$/.exec(normalizedPath);
            if (!match) {
              errors.push(`UI 状态路径必须形如 /ui/<key>，收到「${op.path}」`);
              break;
            }
            const key = match[1];
            if (!(key in UI_DEFAULTS)) {
              errors.push(`未知的 UI 状态路径「${normalizedPath}」`);
              break;
            }
            const value = op.value;
            const defaultValue = UI_DEFAULTS[key];
            let invalid: string | null = null;
            if (key === 'accent') {
              if (
                typeof value !== 'string' ||
                !(UI_ACCENT_VALUES as readonly string[]).includes(value)
              ) {
                invalid = `accent 必须是 ${UI_ACCENT_VALUES.join(' / ')} 之一`;
              }
            } else if (key === 'base') {
              if (
                typeof value !== 'string' ||
                !(UI_BASE_VALUES as readonly string[]).includes(value)
              ) {
                invalid = `base 必须是 ${UI_BASE_VALUES.join(' / ')} 之一`;
              }
            } else if (key === 'radius') {
              if (
                typeof value !== 'number' ||
                !Number.isFinite(value) ||
                value < 0 ||
                value > 1.5
              ) {
                invalid = 'radius 必须是 0 到 1.5 之间的数字（单位 rem）';
              }
            } else if (typeof defaultValue === 'boolean') {
              if (typeof value !== 'boolean') invalid = `${normalizedPath} 必须是布尔值`;
            } else if (typeof defaultValue === 'number') {
              if (typeof value !== 'number' || !Number.isFinite(value)) {
                invalid = `${normalizedPath} 必须是数字`;
              }
            } else if (typeof value !== 'string' || value.length > 500) {
              invalid = `${normalizedPath} 必须是不超过 500 字符的字符串`;
            }
            if (invalid) {
              errors.push(invalid);
              break;
            }
            this.db
              .prepare(
                `INSERT INTO surface_ui_state (surface_id, path, value_json, updated_at)
                 VALUES (?, ?, ?, ?)
                 ON CONFLICT(surface_id, path) DO UPDATE SET
                   value_json = excluded.value_json,
                   updated_at = excluded.updated_at`,
              )
              .run(surfaceId, normalizedPath, JSON.stringify(value), now);
            uiChanges.set(normalizedPath, value);
            applied.push({
              type: 'set_ui_state',
              path: normalizedPath,
              value,
              summary: `把 ${normalizedPath} 设为 ${JSON.stringify(value)}`,
            });
            break;
          }

          case 'set_section_visible': {
            const root = byId.get('root');
            if (!root) {
              errors.push('模板缺少 root 节点');
              break;
            }
            const section = op.sectionId as SectionId;
            if (!byId.has(section)) {
              errors.push(`模板中不存在区块「${section}」`);
              break;
            }
            const rootChildren = Array.isArray(root.children)
              ? [...(root.children as unknown[])]
              : [];
            const present = rootChildren.includes(section);
            if (op.visible === present) {
              applied.push({
                type: 'set_section_visible',
                value: op.visible,
                summary: `区块「${section}」${op.visible ? '已显示' : '已隐藏'}（无变化）`,
              });
              break;
            }
            if (op.visible) {
              const canonicalIndex = SECTION_ORDER.indexOf(section);
              const before = SECTION_ORDER.slice(0, canonicalIndex)
                .reverse()
                .find((id) => rootChildren.includes(id));
              const after = SECTION_ORDER.slice(canonicalIndex + 1).find((id) =>
                rootChildren.includes(id),
              );
              let insertAt = rootChildren.length;
              if (before) insertAt = rootChildren.indexOf(before) + 1;
              else if (after) insertAt = rootChildren.indexOf(after);
              rootChildren.splice(insertAt, 0, section);
            } else {
              const filtered = rootChildren.filter((child) => child !== section);
              rootChildren.length = 0;
              rootChildren.push(...filtered);
            }
            const nextRoot: WireComponent = { ...root, children: rootChildren };
            const problem = validateComponentNode(nextRoot);
            if (problem) {
              errors.push(problem);
              break;
            }
            replaceNode(nextRoot);
            applied.push({
              type: 'set_section_visible',
              value: op.visible,
              summary: `${op.visible ? '显示' : '隐藏'}区块「${section}」`,
            });
            break;
          }

          case 'move_section': {
            const root = byId.get('root');
            if (!root) {
              errors.push('模板缺少 root 节点');
              break;
            }
            const rootChildren = Array.isArray(root.children)
              ? [...(root.children as unknown[])]
              : [];
            if (!rootChildren.includes(op.sectionId)) {
              errors.push(`区块「${op.sectionId}」当前未显示，无法移动`);
              break;
            }
            if (op.before && op.after) {
              errors.push('before 与 after 只能指定一个');
              break;
            }
            const target = op.before ?? op.after;
            if (!target) {
              errors.push('移动区块需要提供 before 或 after');
              break;
            }
            if (target === op.sectionId) {
              errors.push('不能把区块移动到它自己旁边');
              break;
            }
            if (!rootChildren.includes(target)) {
              errors.push(`目标区块「${target}」当前未显示`);
              break;
            }
            const without = rootChildren.filter((child) => child !== op.sectionId);
            const targetIndex = without.indexOf(target);
            without.splice(op.before ? targetIndex : targetIndex + 1, 0, op.sectionId);
            if (without.every((child, index) => child === rootChildren[index])) {
              applied.push({
                type: 'move_section',
                summary: `区块「${op.sectionId}」已经在「${target}」${op.before ? '之前' : '之后'}（无变化）`,
              });
              break;
            }
            const nextRoot: WireComponent = { ...root, children: without };
            const problem = validateComponentNode(nextRoot);
            if (problem) {
              errors.push(problem);
              break;
            }
            replaceNode(nextRoot);
            applied.push({
              type: 'move_section',
              summary: `把区块「${op.sectionId}」移到「${target}」${op.before ? '之前' : '之后'}`,
            });
            break;
          }

          case 'reset_template': {
            this.db
              .prepare('DELETE FROM surface_ui_state WHERE surface_id = ?')
              .run(surfaceId);
            for (const [key, value] of Object.entries(UI_DEFAULTS)) {
              uiChanges.set(`/ui/${key}`, value);
            }
            const fresh = buildTodoTemplate();
            components.splice(
              0,
              components.length,
              ...fresh.map((node) => JSON.parse(JSON.stringify(node)) as WireComponent),
            );
            byId.clear();
            for (const node of components) byId.set(node.id, node);
            changedNodes.clear();
            for (const node of components) {
              const old = originalMap.get(node.id);
              if (!old || JSON.stringify(old) !== JSON.stringify(node)) {
                changedNodes.set(node.id, node);
              }
            }
            applied.push({
              type: 'reset_template',
              summary: '重置页面模板为默认版本（文案、区块顺序与 UI 状态）',
            });
            break;
          }

          case 'add_todo': {
            const title = op.title.trim();
            if (!title) {
              errors.push('待办内容不能为空');
              break;
            }
            const outcome = this.addTodo({ title }, now);
            if (!outcome.ok) {
              errors.push(outcome.message);
              break;
            }
            todosChanged = true;
            applied.push({
              type: 'add_todo',
              summary: `添加待办「${truncateText(title)}」`,
            });
            break;
          }

          case 'set_todo_done': {
            if (!op.id && !op.title) {
              errors.push('需要提供待办 id 或 title');
              break;
            }
            const target = this.resolveTodo(op);
            if (!target) {
              errors.push(`未找到待办「${formatTodoRef(op)}」`);
              break;
            }
            const outcome = this.setTodoDone({ id: target.id, done: op.done }, now);
            if (!outcome.ok) {
              errors.push(outcome.message);
              break;
            }
            todosChanged = true;
            applied.push({
              type: 'set_todo_done',
              value: op.done,
              summary: `${op.done ? '完成' : '恢复'}待办「${truncateText(target.title)}」`,
            });
            break;
          }

          case 'delete_todo': {
            if (!op.id && !op.title) {
              errors.push('需要提供待办 id 或 title');
              break;
            }
            const target = this.resolveTodo(op);
            if (!target) {
              errors.push(`未找到待办「${formatTodoRef(op)}」`);
              break;
            }
            const outcome = this.deleteTodo({ id: target.id }, now);
            if (!outcome.ok) {
              errors.push(outcome.message);
              break;
            }
            todosChanged = true;
            applied.push({
              type: 'delete_todo',
              summary: `删除待办「${truncateText(target.title)}」`,
            });
            break;
          }
        }
      }

      const componentsChanged = changedNodes.size > 0;
      if (!componentsChanged && uiChanges.size === 0 && !todosChanged) {
        return {
          changed: false,
          applied,
          errors,
          revision: row.revision,
          seq: row.last_seq,
          surfaceId,
        };
      }

      const messages: A2uiWireMessage[] = [];
      if (componentsChanged) {
        messages.push({
          version: '1.0',
          updateComponents: { surfaceId, components: [...changedNodes.values()] },
        });
      }
      for (const [path, value] of uiChanges) {
        messages.push({
          version: '1.0',
          updateDataModel: { surfaceId, path, value },
        });
      }
      if (todosChanged) {
        messages.push({
          version: '1.0',
          updateDataModel: { surfaceId, path: '/todos', value: this.listTodos() },
        });
      }

      const revision = row.revision + 1;
      const seq = row.last_seq + 1;
      const envelope: ServerEnvelope = { seq, revision, causedBy: source, messages };
      this.db
        .prepare(
          `UPDATE surfaces
              SET revision = ?, last_seq = ?, components_json = ?, updated_at = ?
            WHERE surface_id = ?`,
        )
        .run(revision, seq, JSON.stringify(components), now, surfaceId);
      this.db
        .prepare(
          `INSERT INTO events (surface_id, seq, revision, caused_by, envelope_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(surfaceId, seq, revision, source, JSON.stringify(envelope), now);
      this.db
        .prepare('DELETE FROM events WHERE surface_id = ? AND seq <= ?')
        .run(surfaceId, seq - EVENT_RETENTION);

      return {
        changed: true,
        applied,
        errors,
        revision,
        seq,
        surfaceId,
        envelope,
      };
    });

    const outcome = run();
    if (outcome.envelope) {
      // Fan out only after the transaction commits.
      this.broadcast(surfaceId, outcome.envelope);
    }
    const { envelope: _envelope, ...result } = outcome;
    return result;
  }

  // ---- domain handlers (synchronous, executed inside the action transaction) ----

  private addTodo(context: Record<string, unknown>, now: string): HandlerOutcome {
    const title = typeof context.title === 'string' ? context.title.trim() : '';
    if (!title) return fail(422, 'VALIDATION', '请输入待办内容');
    if (title.length > MAX_TITLE_LENGTH) {
      return fail(422, 'VALIDATION', `待办内容不能超过 ${MAX_TITLE_LENGTH} 个字符`);
    }

    // The client mints the id so its optimistic row and the canonical row match.
    const clientId =
      typeof context.clientId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(context.clientId)
        ? context.clientId
        : `todo_${randomUUID()}`;

    const duplicate = this.db.prepare('SELECT 1 FROM todos WHERE id = ?').get(clientId);
    if (duplicate) return fail(409, 'DUPLICATE', '这条待办已经存在', true);

    const next = (
      this.db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM todos').get() as {
        next: number;
      }
    ).next;

    this.db
      .prepare(
        'INSERT INTO todos (id, title, done, position, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)',
      )
      .run(clientId, title, next, now, now);
    return { ok: true };
  }

  private setTodoDone(context: Record<string, unknown>, now: string): HandlerOutcome {
    const id = typeof context.id === 'string' ? context.id : '';
    if (!id) return fail(422, 'VALIDATION', '缺少待办 ID');
    if (typeof context.done !== 'boolean') return fail(422, 'VALIDATION', '缺少完成状态');

    const result = this.db
      .prepare('UPDATE todos SET done = ?, updated_at = ? WHERE id = ?')
      .run(context.done ? 1 : 0, now, id);
    if (result.changes === 0) return fail(404, 'NOT_FOUND', '这条待办已不存在', true);
    return { ok: true };
  }

  private toggleTodo(context: Record<string, unknown>, now: string): HandlerOutcome {
    const id = typeof context.id === 'string' ? context.id : '';
    if (!id) return fail(422, 'VALIDATION', '缺少待办 ID');

    const result = this.db
      .prepare(
        'UPDATE todos SET done = CASE done WHEN 1 THEN 0 ELSE 1 END, updated_at = ? WHERE id = ?',
      )
      .run(now, id);
    if (result.changes === 0) return fail(404, 'NOT_FOUND', '这条待办已不存在', true);
    return { ok: true };
  }

  private deleteTodo(context: Record<string, unknown>, _now: string): HandlerOutcome {
    const id = typeof context.id === 'string' ? context.id : '';
    if (!id) return fail(422, 'VALIDATION', '缺少待办 ID');

    const result = this.db.prepare('DELETE FROM todos WHERE id = ?').run(id);
    if (result.changes === 0) return fail(404, 'NOT_FOUND', '这条待办已不存在', true);
    return { ok: true };
  }
}
