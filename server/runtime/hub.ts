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

const EVENT_RETENTION = 200;
const MAX_TITLE_LENGTH = 200;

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

  private buildData(todos: Todo[]): Record<string, unknown> {
    return {
      heading: '待办事项',
      // Ephemeral input draft: always empty in canonical snapshots, never
      // overwritten by canonical patches (those only target /todos).
      newTodo: '',
      todos,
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
      data: this.buildData(this.listTodos()),
    };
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
