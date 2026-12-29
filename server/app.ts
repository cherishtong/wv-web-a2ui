/** HTTP surface: pages, actions, chat, MCP and the change stream. */
import { serveStatic } from '@hono/node-server/serve-static';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { existsSync } from 'node:fs';
import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { z } from 'zod';
import type { ServerEvent } from '../shared/protocol';
import { ChatService } from './chat/service';
import type { Kernel } from './core/kernel';
import { ToolError } from './core/plugin';
import { inTransaction } from './core/gateway';

const actionSchema = z.object({
  actionId: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  pageId: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  context: z.record(z.unknown()).default({}),
});
const rollbackSchema = z.object({ to: z.union([z.enum(['previous', 'plugin']), z.number().int().positive()]) });

const failure = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 422 | 500, code: string, message: string) =>
  c.json({ ok: false, error: { code, message } }, status);

function hostName(host: string): string {
  return host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
}

export function createApp(kernel: Kernel): Hono {
  const app = new Hono();
  const chat = new ChatService(kernel);
  const allowedHosts = new Set([
    'localhost',
    '127.0.0.1',
    '::1',
    ...(process.env.ALLOWED_HOSTS ?? '').split(',').map((host) => host.trim()).filter(Boolean),
  ]);

  // Together with the HttpOnly SameSite cookie and the origin check, other websites cannot act as the logged-in owner.
  app.use('/api/*', async (c, next) => {
    const host = c.req.header('host') ?? '';
    // A raw IP address is fine: tricking a browser into sending one here takes a domain name.
    if (!allowedHosts.has(hostName(host)) && !isIP(hostName(host))) return failure(c, 403, 'FORBIDDEN', '不允许的访问地址');
    const origin = c.req.header('origin');
    if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) {
      return failure(c, 403, 'FORBIDDEN', '不允许跨站请求');
    }
    await next();
  });
  app.use('/api/*', bodyLimit({ maxSize: 1024 * 1024 }));
  app.onError((error, c) => {
    console.error(`[http] ${c.req.method} ${c.req.path}`, error.name, process.env.BUTLER_DEBUG ? error : '');
    return failure(c, 500, 'INTERNAL', '服务器出错了');
  });

  const json = async (c: Context) => c.req.json().catch(() => undefined);
  const page = async (id: string | undefined) => (id ? kernel.getPage(id) : undefined);
  const missing = (c: Context) => failure(c, 404, 'NOT_FOUND', '页面不存在或已停用');

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.post('/api/login', async (c) => {
    const body = await json(c);
    const result = await kernel.auth.login(c, body?.password);
    return c.json(result.body, result.status as 200);
  });
  app.post('/api/logout', async (c) => {
    await kernel.auth.logout(c);
    return c.json({ ok: true });
  });

  // Everything else needs the login cookie.
  app.use('/api/*', async (c, next) => {
    const session = await kernel.auth.session(c);
    if (!session) return failure(c, 401, 'UNAUTHENTICATED', '请先登录');
    c.set('sessionMaster' as never, session.master as never);
    await next();
  });
  app.get('/api/me', (c) => c.json({ ok: true }));
  app.get('/api/manifest', async (c) => c.json(await kernel.manifest()));

  app.get('/api/page', async (c) => {
    const response = await kernel.openRoute(c.req.query('route') ?? '/');
    return response ? c.json(response) : missing(c);
  });
  app.get('/api/pages/:id/data', async (c) => {
    const found = await page(c.req.param('id'));
    return found ? c.json(await kernel.loadData(found)) : missing(c);
  });
  app.get('/api/pages/:id/versions', async (c) => {
    const found = await page(c.req.param('id'));
    return found
      ? c.json({ ok: true, versions: await kernel.pages.versions(kernel.db.em(), found.pageId) })
      : missing(c);
  });
  app.post('/api/pages/:id/rollback', async (c) => {
    const parsed = rollbackSchema.safeParse(await json(c));
    if (!parsed.success) return failure(c, 400, 'VALIDATION', '请求格式不正确');
    const found = await page(c.req.param('id'));
    if (!found) return missing(c);
    try {
      const { result, committed } = await inTransaction(kernel.db, (ctx) =>
        kernel.pages.rollback(ctx, found.pageId, parsed.data.to, 'user'),
      );
      committed();
      return c.json({ ok: true, ...result });
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      return failure(c, error.code === 'NOT_FOUND' ? 404 : 409, error.code, error.message);
    }
  });

  app.post('/api/actions', async (c) => {
    const parsed = actionSchema.safeParse(await json(c));
    if (!parsed.success) return failure(c, 400, 'VALIDATION', '请求格式不正确');
    const { status, body } = await kernel.runAction(parsed.data, {
      session: c.get('sessionMaster' as never) as unknown as string,
    });
    return c.json(body, status as 200);
  });

  // ---- chat ----

  app.get('/api/capabilities', async (c) => {
    const found = await page(c.req.query('page'));
    return found ? c.json(await chat.catalog(found)) : missing(c);
  });
  app.get('/api/chat', async (c) => {
    const found = await page(c.req.query('page'));
    return found ? c.json(await chat.history(found.pageId)) : missing(c);
  });
  app.post('/api/chat', async (c) => {
    const body = await json(c);
    const found = await page(typeof body?.pageId === 'string' ? body.pageId : undefined);
    if (!found) return missing(c);
    const { status, body: reply } = await chat.send(found, body.message);
    return c.json(reply, status as 200);
  });
  app.delete('/api/chat', async (c) => {
    const found = await page(c.req.query('page'));
    if (!found) return missing(c);
    await chat.clear(found.pageId);
    return c.json({ ok: true });
  });

  // ---- MCP for external clients (stateless Streamable HTTP) ----

  app.all('/api/mcp', async (c) => {
    if (c.req.method !== 'POST') return c.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed' } }, 405);
    const server = kernel.gateway.createPublicServer();
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      await server.close();
    }
  });

  // ---- change stream ----

  app.get('/api/events', (c) => {
    const encoder = new TextEncoder();
    let close = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const write = (chunk: string) => {
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            close();
          }
        };
        const unsubscribe = kernel.events.subscribe((event: ServerEvent) => write(`data: ${JSON.stringify(event)}\n\n`));
        const heartbeat = setInterval(() => write(': heartbeat\n\n'), 15_000);
        heartbeat.unref?.();
        close = () => {
          clearInterval(heartbeat);
          unsubscribe();
          c.req.raw.signal.removeEventListener('abort', close);
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        };
        c.req.raw.signal.addEventListener('abort', close);
        write('retry: 1500\n\n');
      },
      cancel: () => close(),
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  app.all('/api/*', (c) => failure(c, 404, 'NOT_FOUND', '接口不存在'));

  // ---- built frontend ----
  if (existsSync(resolve(process.cwd(), 'dist/index.html'))) {
    app.use('/assets/*', serveStatic({ root: './dist' }));
    app.get('/favicon.svg', serveStatic({ path: './dist/favicon.svg' }));
    app.get('*', serveStatic({ path: './dist/index.html' }));
  }
  return app;
}
