import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ActionRequest, ServerEnvelope } from '../shared/protocol';
import { ChatService } from './chat/service';
import { getDatabase } from './db';
import { buildMcpCatalog, handleMcpRpc } from './mcp/registry';
import { seedDatabase } from './seed';
import { SurfaceHub } from './runtime/hub';

/** Load optional `.env` without overriding variables already present in the environment. */
function loadDotEnv(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) return;
  try {
    for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!match) continue;
      const [, key, rawValue] = match;
      if (process.env[key] !== undefined) continue;
      let value = rawValue.trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    /* malformed .env should not prevent startup */
  }
}
loadDotEnv();

const db = getDatabase();
seedDatabase(db, { preserveTemplate: true });
const hub = new SurfaceHub(db);
const chat = new ChatService(hub);

const app = new Hono();

app.get('/api/health', (c) => c.json({ ok: true, now: new Date().toISOString() }));

/** Bootstrap snapshot for a page route, e.g. GET /api/pages/todos. */
app.get('/api/pages/:route', (c) => {
  const snapshot = hub.getSnapshotByRoute(c.req.param('route'));
  if (!snapshot) {
    return c.json({ ok: false, error: { code: 'NOT_FOUND', message: '页面不存在' } }, 404);
  }
  return c.json(snapshot);
});

/** Full snapshot for resync after a sequence gap or a failed optimistic action. */
app.get('/api/surfaces/:surfaceId/snapshot', (c) => {
  const snapshot = hub.getSnapshot(c.req.param('surfaceId'));
  if (!snapshot) {
    return c.json({ ok: false, error: { code: 'NOT_FOUND', message: '页面不存在' } }, 404);
  }
  return c.json(snapshot);
});

/** Action endpoint. Idempotent on `actionId`; canonical result arrives via SSE. */
app.post('/api/actions', async (c) => {
  let payload: ActionRequest;
  try {
    payload = (await c.req.json()) as ActionRequest;
  } catch {
    return c.json(
      { ok: false, error: { code: 'BAD_JSON', message: '请求格式不正确' } },
      400,
    );
  }
  const { httpStatus, body } = hub.applyAction(payload);
  return c.json(body, httpStatus as 200);
});

// ---- chat editing (LLM or deterministic local planner) ----

app.get('/api/chat', (c) => {
  const surfaceId = c.req.query('surface') ?? 'todo_list';
  const history = chat.getHistory(surfaceId);
  if (!history) {
    return c.json(
      { ok: false, error: { code: 'NOT_FOUND', message: '页面不存在或已被删除' } },
      404,
    );
  }
  return c.json(history);
});

app.post('/api/chat', async (c) => {
  let payload: any;
  try {
    payload = await c.req.json();
  } catch {
    return c.json(
      { ok: false, error: { code: 'BAD_JSON', message: '请求格式不正确' } },
      400,
    );
  }
  const surfaceId = typeof payload?.surfaceId === 'string' && payload.surfaceId
    ? payload.surfaceId
    : 'todo_list';
  const { status, body } = await chat.sendMessage(surfaceId, payload?.message);
  return c.json(body, status as 200);
});

app.delete('/api/chat', (c) => {
  const surfaceId = c.req.query('surface') ?? 'todo_list';
  if (!chat.clearHistory(surfaceId)) {
    return c.json(
      { ok: false, error: { code: 'NOT_FOUND', message: '页面不存在或已被删除' } },
      404,
    );
  }
  return c.json({ ok: true, surfaceId });
});

// ---- MCP capability catalog + minimal JSON-RPC 2.0 endpoint ----

app.get('/api/mcp', (c) => {
  const surfaceId = c.req.query('surface') ?? 'todo_list';
  const catalog = buildMcpCatalog(hub, surfaceId);
  if (!catalog) {
    return c.json(
      { ok: false, error: { code: 'NOT_FOUND', message: '页面不存在或已被删除' } },
      404,
    );
  }
  return c.json(catalog);
});

app.post('/api/mcp', async (c) => {
  let payload: unknown;
  try {
    payload = await c.req.json();
  } catch {
    return c.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
      400,
    );
  }
  const { status, body } = handleMcpRpc(hub, payload, c.req.query('surface'));
  if (body === null) return new Response(null, { status });
  return c.json(body, status as 200);
});

/** Server-Sent Events: canonical envelopes with per-surface monotonic `seq`. */
app.get('/api/stream', (c) => {
  const surfaceId = c.req.query('surface') ?? '';
  if (!hub.getSnapshot(surfaceId)) {
    return c.json({ ok: false, error: { code: 'NOT_FOUND', message: '页面不存在' } }, 404);
  }

  const rawSince = c.req.header('last-event-id') ?? c.req.query('since') ?? '0';
  const parsedSince = Number(rawSince);
  const since = Number.isFinite(parsedSince) && parsedSince > 0 ? Math.floor(parsedSince) : 0;

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        c.req.raw.signal.removeEventListener('abort', close);
        try {
          controller.close();
        } catch {
          /* stream already closed */
        }
      };

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };

      const send = (envelope: ServerEnvelope) => {
        write(`id: ${envelope.seq}\ndata: ${JSON.stringify(envelope)}\n\n`);
      };

      // Subscribe before replaying: Node is single-threaded, so nothing can be
      // missed or duplicated between the replay query and live broadcasts.
      const unsubscribe = hub.subscribe(surfaceId, send);
      const heartbeat = setInterval(() => write(`: heartbeat\n\n`), 15_000);
      heartbeat.unref?.();
      cleanup = close;
      c.req.raw.signal.addEventListener('abort', close);

      // `retry` tells EventSource how quickly to reconnect; the comment flushes
      // headers through proxies that buffer responses.
      write(`retry: 1500\n\n`);
      hub.openStream(surfaceId, since, send);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
});

// ---- Production static hosting (after `npm run build`) ----
const distDir = resolve(process.cwd(), 'dist');
if (existsSync(resolve(distDir, 'index.html'))) {
  app.use('/assets/*', serveStatic({ root: './dist' }));
  app.get('/favicon.svg', serveStatic({ path: './dist/favicon.svg' }));
  app.get('/', serveStatic({ path: './dist/index.html' }));
  app.get('*', serveStatic({ path: './dist/index.html' }));
}

const port = Number(process.env.PORT ?? 3000);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[server] A2UI hub listening on http://localhost:${info.port}`);
});
