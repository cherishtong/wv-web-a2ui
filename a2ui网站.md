# A2UI 数据库驱动网站架构方案（SQLite 闭环版）

## 概述

本方案描述一套以 **A2UI 协议**为核心的网站架构：前端只构建一个固定的 Lit 渲染器壳子，所有页面结构存 SQLite，业务数据通过 MCP 接入，运行时通过 A2UI 消息流驱动界面。**首要目标是跑通“数据库模板 → MCP 取数 → A2UI 消息 → 浏览器渲染 → 用户交互 → 回写数据库”的完整闭环**。

**核心原则**：A2UI 的组件是扁平列表，树结构靠 ID 引用重建；每个 Surface 必须有且只有一个 `id: "root"` 的组件；数据模型通过 JSON Pointer 路径绑定，`updateDataModel` 只更新指定路径，不触碰组件结构。

**技术栈**：Lit + Vite + TypeScript（前端壳子） / Hono + TypeScript（后端编排） / MCP（业务数据接入） / SQLite（模板与业务数据存储） / Tailwind CSS（主题与壳子样式）。


## 一、整体架构

```text
┌─────────────────────────────────────────────────────────────┐
│  浏览器（Lit + Vite 构建的渲染器壳子）                        │
│  · <a2ui-surface> 消费消息流                                │
│  · 只负责渲染，不包含业务逻辑                                 │
└─────────────────────┬───────────────────────────────────────┘
                      │ SSE / WebSocket（A2UI JSON 消息）
┌─────────────────────▼───────────────────────────────────────┐
│  A2UI 编排层（Hono + TypeScript）                            │
│  · 读 SQLite 模板 → 组装 createSurface / updateComponents    │
│  · 按路由配置调 MCP 工具 → 转发 updateDataModel              │
│  · 处理用户交互（action）→ 调 MCP 工具 → 推更新              │
└───────┬─────────────────────────────────────────────────────┘
        │
┌───────▼──────────┐
│  业务 MCP Server  │
│  （示例：待办服务） │
└───────┬──────────┘
        │
┌───────▼──────────┐
│  SQLite（同一文件或分离）│
└──────────────────┘
```

**职责边界**：A2UI 层只存“界面长什么样、绑定哪些数据路径”；MCP 层负责“数据从哪个后端来、怎么取”。切换后端时，A2UI 模板完全不动，只改 MCP 路由配置。

**SQLite 说明**：SQLite 没有原生 `JSONB` 类型，用 `TEXT` 存 JSON 字符串，配合 `json()` 函数和 `json_extract()` 查询。如果后续迁移到 PostgreSQL，把 `TEXT` 换成 `JSONB` 即可。


## 二、SQLite 表结构

### 2.1 建表 SQL

```sql
-- 1. Surface 定义（页面/功能单元）
CREATE TABLE IF NOT EXISTS a2ui_surfaces (
  surface_id   TEXT PRIMARY KEY,
  catalog_id   TEXT NOT NULL DEFAULT 'basic',
  version      INTEGER NOT NULL DEFAULT 1,
  ttl_ms       INTEGER NOT NULL DEFAULT 300000,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. 扁平组件表
CREATE TABLE IF NOT EXISTS a2ui_components (
  surface_id     TEXT NOT NULL,
  component_id   TEXT NOT NULL,
  component_type TEXT NOT NULL,
  props_json     TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (surface_id, component_id),
  FOREIGN KEY (surface_id) REFERENCES a2ui_surfaces(surface_id) ON DELETE CASCADE
);

-- 3. MCP 数据源注册
CREATE TABLE IF NOT EXISTS mcp_servers (
  server_id    TEXT PRIMARY KEY,
  endpoint     TEXT NOT NULL,
  auth_config  TEXT NOT NULL DEFAULT '{}',
  tool_mapping TEXT NOT NULL DEFAULT '{}'
);

-- 4. Surface 与 MCP 路由
CREATE TABLE IF NOT EXISTS surface_mcp_bindings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  surface_id    TEXT NOT NULL,
  mcp_server_id TEXT NOT NULL,
  trigger_tool  TEXT NOT NULL,
  target_path   TEXT NOT NULL,
  refresh_on    TEXT NOT NULL DEFAULT 'load',
  FOREIGN KEY (surface_id) REFERENCES a2ui_surfaces(surface_id) ON DELETE CASCADE,
  FOREIGN KEY (mcp_server_id) REFERENCES mcp_servers(server_id)
);

-- 5. 初始数据模型（可选）
CREATE TABLE IF NOT EXISTS a2ui_data_models (
  surface_id TEXT PRIMARY KEY,
  data_json  TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (surface_id) REFERENCES a2ui_surfaces(surface_id) ON DELETE CASCADE
);

-- 业务表：待办（示例）
CREATE TABLE IF NOT EXISTS todos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

### 2.2 表说明

| 表 | 作用 | 关键约束 |
|---|---|---|
| `a2ui_surfaces` | 每个页面/功能区域一行 | `surface_id` 全局唯一 |
| `a2ui_components` | 扁平组件清单 | 每个 `surface_id` 必须有 `component_id = 'root'` 的行 |
| `mcp_servers` | 后端数据源注册 | `endpoint` 指向 MCP Server |
| `surface_mcp_bindings` | Surface 与 MCP 工具的路由 | `target_path` 与组件 `@path` 对齐 |
| `a2ui_data_models` | 静态初始数据 | 动态数据由 MCP 注入 |
| `todos` | 业务数据示例 | 独立于 A2UI 模板 |

> SQLite 的外键约束默认关闭，连接时需要执行 `PRAGMA foreign_keys = ON;`。


## 三、闭环示例：待办列表（Todo List）

### 3.1 初始化数据

```sql
-- Surface
INSERT INTO a2ui_surfaces (surface_id, catalog_id, version, ttl_ms)
VALUES ('todo_list', 'basic', 1, 300000);

-- 组件（扁平，含 root）
INSERT INTO a2ui_components (surface_id, component_id, component_type, props_json) VALUES
('todo_list', 'root', 'Column', '{"children":["title","input_row","todo_list_view"]}'),
('todo_list', 'title', 'Text', '{"text":{"@path":"/heading"},"usageHint":"h1"}'),
('todo_list', 'input_row', 'Row', '{"children":["new_todo_input","add_btn"]}'),
('todo_list', 'new_todo_input', 'TextField', '{"value":{"@path":"/newTodo"},"label":"新待办"}'),
('todo_list', 'add_btn', 'Button', '{"child":"add_btn_label","action":{"name":"add_todo","context":[{"key":"title","value":{"@path":"/newTodo"}}]}}'),
('todo_list', 'add_btn_label', 'Text', '{"text":"添加"}'),
('todo_list', 'todo_list_view', 'List', '{"path":"/todos","template":{"componentId":"todo_row"}}'),
('todo_list', 'todo_row', 'Row', '{"children":["todo_text","toggle_btn"]}'),
('todo_list', 'todo_text', 'Text', '{"text":{"@path":"title"}}'),
('todo_list', 'toggle_btn', 'Button', '{"child":"toggle_btn_label","action":{"name":"toggle_todo","context":[{"key":"id","value":{"@path":"id"}}]}}'),
('todo_list', 'toggle_btn_label', 'Text', '{"text":{"@path":"doneLabel"}}');

-- 初始数据
INSERT INTO a2ui_data_models (surface_id, data_json)
VALUES ('todo_list', '{"heading":"待办清单","newTodo":"","todos":[]}');

-- MCP 数据源
INSERT INTO mcp_servers (server_id, endpoint, auth_config, tool_mapping)
VALUES ('todo_service', 'http://localhost:3001/mcp', '{}', '{"list_todos":"/todos","create_todo":"/todos","toggle_todo":"/todos"}');

-- 路由绑定
INSERT INTO surface_mcp_bindings (surface_id, mcp_server_id, trigger_tool, target_path, refresh_on)
VALUES ('todo_list', 'todo_service', 'list_todos', '/todos', 'load');

-- 示例业务数据
INSERT INTO todos (title, done) VALUES ('买牛奶', 0), ('写周报', 1);
```

### 3.2 页面加载流程

1. 浏览器请求 `/todo_list`，编排层查 `a2ui_surfaces` + `a2ui_components`，组装 `createSurface` + `updateComponents` 通过 SSE 下发。
2. 编排层查 `a2ui_data_models`，推送初始 `updateDataModel`（`path: /`，`value: {heading, newTodo, todos: []}`）。
3. 编排层查 `surface_mcp_bindings`，发现 `refresh_on = 'load'` 的 `list_todos`，调用 `todo_service` MCP 工具。
4. MCP 工具查 `todos` 表，返回 `updateDataModel`（`path: /todos`，`value: [...]`）。
5. 渲染器收到消息，标题、输入框、按钮、待办列表依次渲染。

### 3.3 用户交互流程（“添加”按钮）

1. 用户输入内容，点击“添加”。按钮的 `action` 触发，携带 `context: { title: "/newTodo" 当前值 }`。
2. 编排层收到 action，根据 `action.name = add_todo` 路由到 `todo_service` 的 `create_todo` 工具。
3. MCP 工具写 `todos` 表，返回两条消息：
   - `updateDataModel`（`path: /todos`，新数组）
   - `updateDataModel`（`path: /newTodo`，`""` 清空输入框）
4. 渲染器收到后，`List` 自动多渲染一行，输入框清空。
5. **闭环完成**：数据库模板没动，只有数据模型在流动。

### 3.4 “切换完成”按钮

1. 点击某行的 `toggle_btn`，`action.name = toggle_todo`，携带 `id`。
2. 编排层调 `todo_service` 的 `toggle_todo` 工具。
3. MCP 工具更新 `todos` 表中该行的 `done` 字段，返回 `updateDataModel`（`path: /todos`，更新后的数组）。
4. 渲染器局部更新对应行，其他行不动。


## 四、SQLite 访问层（TypeScript）

### 4.1 推荐驱动

使用 `better-sqlite3`（同步 API，简单可靠）或 `@libsql/client`（异步，兼容 Turso）。闭环阶段用 `better-sqlite3` 最省事。

```bash
npm install better-sqlite3
npm install -D @types/better-sqlite3
```

### 4.2 数据库封装

```typescript
// db/index.ts
import Database from 'better-sqlite3';

export const db = new Database('data/a2ui.db');
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// 初始化表（执行上文建表 SQL）
export function initSchema() {
  db.exec(/* 建表 SQL */);
}

// 读 Surface
export function getSurface(surfaceId: string) {
  return db.prepare('SELECT * FROM a2ui_surfaces WHERE surface_id = ?').get(surfaceId);
}

// 读组件（扁平列表）
export function getComponents(surfaceId: string) {
  return db.prepare(
    'SELECT component_id, component_type, props_json FROM a2ui_components WHERE surface_id = ?'
  ).all(surfaceId).map((row: any) => ({
    id: row.component_id,
    component: row.component_type,
    ...JSON.parse(row.props_json),
  }));
}

// 读初始数据
export function getInitialData(surfaceId: string) {
  const row = db.prepare('SELECT data_json FROM a2ui_data_models WHERE surface_id = ?').get(surfaceId);
  return row ? JSON.parse(row.data_json) : null;
}

// 读绑定
export function getBindings(surfaceId: string) {
  return db.prepare(
    'SELECT * FROM surface_mcp_bindings WHERE surface_id = ?'
  ).all(surfaceId);
}
```

### 4.3 模板消息组装

```typescript
// services/template.ts
import { getSurface, getComponents, getInitialData, getBindings } from '../db';
import { mcpRouter } from './mcp-router';

export async function buildSurfaceMessages(surfaceId: string) {
  const surface = getSurface(surfaceId);
  const components = getComponents(surfaceId);
  const messages: any[] = [
    { createSurface: { surfaceId, catalogId: surface.catalog_id } },
    { updateComponents: { surfaceId, components } },
  ];

  const initData = getInitialData(surfaceId);
  if (initData) {
    messages.push({ updateDataModel: { surfaceId, path: '/', value: initData } });
  }

  for (const b of getBindings(surfaceId).filter((x: any) => x.refresh_on === 'load')) {
    const data = await mcpRouter.callTool(b.mcp_server_id, b.trigger_tool, {});
    messages.push({ updateDataModel: { surfaceId, path: b.target_path, value: data } });
  }

  return messages;
}
```


## 五、前端（Lit + Vite）

### 5.1 项目结构

```text
src/
  main.ts              # 入口：初始化 MessageProcessor，挂载 <a2ui-surface>
  theme.css            # Tailwind @theme + CSS 变量
index.html             # 唯一挂载点
vite.config.ts         # 标准 Vite 配置
```

### 5.2 核心代码骨架

```typescript
// main.ts
import { LitElement, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { MessageProcessor } from '@a2ui/web_core';
import { A2uiSurface, basicCatalog } from '@a2ui/lit';

@customElement('app-shell')
export class AppShell extends LitElement {
  private processor = new MessageProcessor([basicCatalog]);
  @state() private surfaces: Map<string, any> = new Map();

  connectedCallback() {
    super.connectedCallback();
    this.processor.onSurfaceCreated(s => {
      this.surfaces.set(s.id, s);
      this.requestUpdate();
    });
    const es = new EventSource('/api/stream');
    es.onmessage = (e) => {
      this.processor.processMessages([JSON.parse(e.data)]);
    };
  }

  handleAction = (action: any) => {
    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action),
    });
  };

  render() {
    return html`
      ${[...this.surfaces.values()].map(s =>
        html`<a2ui-surface .surface=${s} .onAction=${this.handleAction}></a2ui-surface>`
      )}
    `;
  }
}
```

### 5.3 Vite 配置

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [tailwindcss()],
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
```

### 5.4 组件库

`@a2ui/lit/v0_9` 的 `basicCatalog` 覆盖 18 个标准组件（布局、内容、输入三类）。导入路径必须从 `@a2ui/lit/v0_9` 导入，而非包根路径。组件默认渲染到 Light DOM，Tailwind 工具类可直接作用。


## 六、后端（Hono + TypeScript）

### 6.1 项目结构

```text
server/
  index.ts             # Hono 应用入口
  routes/
    stream.ts          # SSE 端点
    action.ts          # 用户交互 → MCP
  services/
    template.ts        # 读 SQLite 模板 → A2UI 消息
    mcp-router.ts      # 调 MCP 工具
  db/
    index.ts           # SQLite 封装
    schema.sql         # 建表 SQL
```

### 6.2 SSE 与 Action 路由

```typescript
// index.ts
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { buildSurfaceMessages } from './services/template';
import { db } from './db';

const app = new Hono();
const clients = new Set<{ write: (msg: any) => void }>();

app.get('/api/stream', (c) => {
  return streamSSE(c, async (stream) => {
    const client = {
      write: (msg: any) => stream.writeSSE({ data: JSON.stringify(msg) }),
    };
    clients.add(client);

    // 页面加载时推送模板 + 初始数据 + MCP 取数
    const messages = await buildSurfaceMessages('todo_list');
    for (const m of messages) client.write(m);

    stream.onAbort(() => clients.delete(client));
    await stream.sleep(1000 * 60 * 60); // 保持连接
  });
});

app.post('/api/action', async (c) => {
  const { name, context } = await c.req.json();

  if (name === 'add_todo') {
    db.prepare('INSERT INTO todos (title) VALUES (?)').run(context.title);
    const rows = db.prepare('SELECT * FROM todos').all();
    const todos = rows.map((r: any) => ({
      id: r.id, title: r.title, doneLabel: r.done ? '已完成' : '未完成',
    }));
    broadcast({ updateDataModel: { surfaceId: 'todo_list', path: '/todos', value: todos } });
    broadcast({ updateDataModel: { surfaceId: 'todo_list', path: '/newTodo', value: '' } });
  }

  if (name === 'toggle_todo') {
    db.prepare('UPDATE todos SET done = 1 - done WHERE id = ?').run(context.id);
    const rows = db.prepare('SELECT * FROM todos').all();
    const todos = rows.map((r: any) => ({
      id: r.id, title: r.title, doneLabel: r.done ? '已完成' : '未完成',
    }));
    broadcast({ updateDataModel: { surfaceId: 'todo_list', path: '/todos', value: todos } });
  }

  return c.json({ ok: true });
});

function broadcast(msg: any) {
  for (const c of clients) c.write(msg);
}

export default app;
```

> 闭环阶段为简化，action 直接操作 SQLite。跑通后可把 `db.prepare(...)` 替换为 `mcpRouter.callTool(...)`，把业务逻辑迁到独立 MCP Server。

### 6.3 最小 MCP Server（可选，闭环跑通后引入）

```typescript
// mcp/todo-server.ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { db } from '../db';

const server = new McpServer({ name: 'todo_service', version: '1.0.0' });

server.tool('list_todos', {}, async () => {
  const rows = db.prepare('SELECT * FROM todos').all();
  return {
    content: [{
      type: 'resource',
      resource: {
        mimeType: 'application/a2ui+json',
        text: JSON.stringify({
          updateDataModel: {
            surfaceId: 'todo_list',
            path: '/todos',
            value: rows.map((r: any) => ({
              id: r.id, title: r.title, doneLabel: r.done ? '已完成' : '未完成',
            })),
          },
        }),
      },
    }],
  };
});

server.tool('create_todo', { title: z.string() }, async ({ title }) => {
  db.prepare('INSERT INTO todos (title) VALUES (?)').run(title);
  return listTodos();
});
```

> MCP 工具返回的 A2UI 载荷必须用 `application/a2ui+json` MIME 类型标识。


## 七、跑通闭环的最小步骤

1. **建库建表**：执行 `db/schema.sql`，插入 3.1 节的初始化数据。
2. **启动后端**：Hono 监听 3000，SSE 端点推送 `todo_list` 的模板 + 初始数据 + 待办列表。
3. **启动前端**：Vite 监听 5173，代理 `/api` 到 3000，浏览器打开看到待办页面。
4. **验证添加**：输入内容点“添加”，SSE 收到两条 `updateDataModel`，列表多一行、输入框清空。
5. **验证切换**：点某行按钮，`doneLabel` 变化，其他行不动。
6. **验证模板未动**：`a2ui_components` 表的行数在交互前后不变。

跑通后，把 action 里的直接 SQLite 操作替换为 MCP 工具调用，即完成“MCP 数据接入”的闭环。


## 八、关键约束与注意事项

**`root` 必须存在**：每个 Surface 的 `a2ui_components` 必须有 `component_id = 'root'` 的行。在 `root` 到达之前，渲染器缓冲其他组件更新，不产生可见效果。

**`updateDataModel` 路径要对齐**：MCP 工具返回的 `path` 必须和组件 `props_json` 里的 `{"@path": "/xxx"}` 一致，否则数据到了但组件不更新。

**`surfaceId` 创建后不可更改**：要换 ID 必须先 `deleteSurface` 再重建。

**SQLite 注意事项**：外键约束需 `PRAGMA foreign_keys = ON`；JSON 字段用 `TEXT` 存，查询用 `json_extract()`；并发写入用 WAL 模式。

**模板中不要包含 RPC 信封**：`a2ui://` 资源只能包含声明式消息（`createSurface`、`updateComponents`、`updateDataModel`、`deleteSurface`），不能包含 `callRendererFunction` 等。

**安全**：来自外部 Agent 的 UI 定义和数据流应视为不可信输入，需做输入清洗、CSP、沙箱隔离。编排层是唯一可信源，但 MCP 工具返回的数据仍需校验后再注入。


## 九、参考起点

A2UI 官方仓库有 **Restaurant finder（Python + Lit）** 示例，前端就是 Vite + Lit + A2UI 渲染器。先把它的 Lit 客户端跑起来，把消息生成逻辑替换成“从 SQLite 读模板 + 调 MCP 取数”，就是本架构的雏形。

**版本说明**：A2UI 当前最新稳定版本是 **1.0**（2026 年 11 月发布），官方 SDK 支持 v0.8、v0.9.1、v1.0。不存在官方定义的“A2UI 2”。
