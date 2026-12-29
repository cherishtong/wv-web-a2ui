import { serve } from '@hono/node-server';
import { createApp } from './app';
import { Kernel } from './core/kernel';
import { databaseUrl, loadEnv, serverPort } from './env';

loadEnv();
const kernel = await Kernel.start(databaseUrl());
const port = serverPort();
// There is no login yet, so the server only listens on this machine unless told otherwise.
const hostname = process.env.HOST ?? '127.0.0.1';
const server = serve({ fetch: createApp(kernel).fetch, port, hostname }, () => {
  const plugins = kernel.pluginStatus().map((plugin) => `${plugin.id}${plugin.enabled ? '' : '(停用)'}`);
  console.log(`[server] http://${hostname}:${port}  数据库 ${kernel.db.dialect}  插件 ${plugins.join(', ') || '无'}`);
});

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `端口 ${port} 已被占用，请在 .env 里设置 PORT。` : error);
  process.exit(1);
});

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) process.exit(1);
    stopping = true;
    if ('closeAllConnections' in server) server.closeAllConnections();
    server.close(() => void kernel.close().finally(() => process.exit(0)));
  });
}
