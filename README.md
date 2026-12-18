# a2ui/ui · 把设计系统装进数据库

一套「数据库驱动界面」的 A2UI 示例应用：整站页面——从 Hero、实时仪表盘、组件 bento、区块模板、
图表、主题工坊到协议说明与页脚——都保存为 A2UI v1.0 模板并存在 SQLite 里。Hono 提供引导快照与
SSE，浏览器端的官方 A2UI React 运行时把消息渲染成 shadcn/ui 风格的界面。

页面里同时包含一个真实可用的**实时待办应用**：输入框回车乐观新增、勾选完成、删除、失败回滚、
多标签页 SSE 同步，全部沿用两层数据模型（`/todos` 服务端权威数据 + `/newTodo` 等客户端草稿）。

设计文档见 [`A2UI-shadcn级体验架构优化.md`](./A2UI-shadcn级体验架构优化.md)。

## 页面亮点

- **A2UI 模板驱动**：所有内容、布局、文案、示例数据都来自 `surfaces` 表中的模板快照；React 端
  只有通用 catalog 组件，没有硬编码的内容区块。
- **shadcn/ui 风格设计**：React 19 + Vite + Tailwind v4 + Radix 原语，自定义 `@theme` OKLCH
  令牌、Geist / Geist Mono 字体、浅色与深色主题（`html.dark`），支持跨标签页同步。
- **实时仪表盘**：浏览器窗口外壳（侧边栏、顶栏、4 个 StatCard、面积图、环形图、实时待办组件、
  活动流、DataTable、地区占比进度条）。待办组件里的 Checkbox / Input 与原型根组件共用同一份
  数据模型和 `todo_*` 模板。
- **组件目录**：按钮变体与尺寸/令牌、表单控件（Input、Textarea、Select、Switch、Slider）、
  标签页演示、Alert、Avatar / Badge / Kbd、链接排版、EmptyState。
- **区块与图表**：登录、定价、系统状态卡；面积图、环形图、柱状图、迷你趋势线、进度条。
- **主题工坊**：基础中性色 Select、强调色 ColorSwatches、圆角 Slider 全部绑定 `/ui/*`，
  右侧 `ThemePreview` 使用同一数据模型重算 OKLCH 令牌并随站点深浅色切换。
- **协议与源码**：功能卡、代码标签页（模板 JSON / 动作意图 / SSE 同步，带行号与复制）、
  FAQ Accordion。
- **原生外壳**：品牌顶栏、锚点导航、移动端导航抽屉、⌘K 命令面板、连接状态徽标、
  浅色/深色/跟随系统切换、调试器入口；页脚与 CTA 使用固定深色面板（深色模式下也保持可读）。
- **实时调试器**：`Alt+D`、页面右上角「调试器」按钮或 `?debug=1` 打开非模态面板，查看组件树、
  数据模型、事件时间线与 DOM 高亮。
- **对话编辑页面**：`Alt+C`、顶栏「对话」按钮或 ⌘K 命令面板打开非模态对话抽屉，用自然语言实时修改
  当前页面（文案、主题令牌、区块顺序/显隐、待办、重置模板），修改写入 SQLite 并经 SSE 重新渲染。
  配置 LLM 后对话代理把 MCP `tools/list` 通过 function calling 暴露给模型，每个 `tool_calls`
  都经 MCP `tools/call` 立即落库并广播 SSE，模型调用尚未结束页面就已实时更新；未配置 LLM 时使用
  内置确定性中文/英文指令规划器，LLM 请求失败时自动回退。
- **MCP 数据与能力**：`GET /api/mcp` 列出当前 surface 的 `todos` / `ui/*` / 模板布局与可编辑文案节点 /
  图表示例等数据资源，以及 8 个编辑工具的 JSON Schema 与示例指令；对话面板「MCP 数据与能力」标签可
  搜索节点、一键填入示例，助手消息会展示每次 MCP 工具调用及其成功/失败状态。`POST /api/mcp` 提供
  JSON-RPC 2.0（MCP）`initialize`、`tools/list`、`tools/call`、`resources/list`、`resources/read`。

## 快速开始

环境要求：Node.js 20+（开发环境使用 22.14）。

```bash
npm install
npm run dev          # 同时启动 Hono (3000) 与 Vite (5173)，打开 http://localhost:5173
```

接入真实 LLM：复制 `.env.example` 为 `.env`，填入 `A2UI_LLM_API_KEY`（OpenAI 或任意
OpenAI 兼容服务，修改 `A2UI_LLM_BASE_URL` / `A2UI_LLM_MODEL` 即可），重新 `npm run dev`。
服务端启动时会自动读取 `.env`（不覆盖已存在的环境变量）。不配置时对话编辑使用内置本地规划器。

生产模式：

```bash
npm run build        # tsc --noEmit && vite build
npm start            # http://localhost:3000，由 Hono 同时托管 dist/ 与 /api
```

其他命令：

```bash
npm run seed -- --reset   # 重新写入页面模板并把待办恢复为 3 条示例数据
npm run test:e2e          # jsdom + 真实 Hono/SQLite 的端到端集成测试
```

环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | Hono 监听端口 |
| `A2UI_DB_PATH` | `data/a2ui.db` | SQLite 文件路径 |
| `A2UI_API_TARGET` | `http://localhost:3000` | Vite 开发代理指向的后端地址 |
| `A2UI_LLM_API_KEY` | —（也读取 `OPENAI_API_KEY`） | 可选；配置后启用 LLM 对话代理，调用失败时自动回退本地规划器；本地无鉴权端点可留空 |
| `A2UI_LLM_BASE_URL` | `https://api.openai.com/v1` | OpenAI 兼容 Chat Completions 接口地址（请求 `<base>/chat/completions`）；只配置它也会启用 LLM 模式（如 Ollama / vLLM） |
| `A2UI_LLM_ENABLED` | — | 设为 `true` / `1` 强制启用 LLM（仍使用默认地址和模型） |
| `A2UI_LLM_MODEL` | `gpt-4o-mini` | LLM 模型名，需支持 OpenAI function calling（tools） |
| `A2UI_LLM_TIMEOUT_MS` | `20000` | 单次 LLM 请求超时（毫秒） |
| `A2UI_LLM_MAX_ROUNDS` | `8` | LLM 最多工具调用轮次，每轮可返回多个 `tool_calls` |

首次启动会自动建表并写入示例数据（幂等）。服务重启时会保留 `surfaces.components_json` 中经对话
修改过的模板；`npm run seed` 仍会用代码模板覆盖（`--reset` 同时重置待办）。

## 目录结构

```
shared/
  catalog.ts            # 37 个 shadcn catalog 组件的严格 Zod API 定义 + 模板校验（前后端共用）
  protocol.ts           # 快照 / 动作请求 / SSE 信封类型
  surface.ts            # UI 默认状态、顶层区块顺序与别名、主题枚举
  chat.ts               # 对话操作 / 消息 / MCP 能力目录类型
server/
  db.ts                 # better-sqlite3 连接与建表迁移（surfaces/actions/todos/events/ui/chat）
  templates/builder.ts  # TemplateBuilder：声明组件节点、严格去重、组装模板
  templates/todo.ts     # 组装 Hero ~ Footer 全部区块并逐节点 Zod 校验
  templates/sections/   # hero/dashboard/components/blocks/charts/themes/protocol/cta-footer
  seed.ts               # 幂等种子脚本（启动保留已编辑模板；npm run seed 重写模板）
  runtime/hub.ts        # SurfaceHub：快照、动作事务、幂等日志、事件回放、SSE 分发、对话操作应用
  chat/operations.ts    # 8 个编辑操作的 Zod 校验（对话/MCP 共用）
  chat/planner.ts       # 本地确定性指令规划器 + LLM/MCP agent loop（function calling + 多轮）
  chat/llm.ts           # OpenAI 兼容 Chat Completions 客户端与 LLM 配置
  chat/mcp-client.ts    # 进程内 MCP JSON-RPC 客户端（tools/list、tools/call）
  chat/service.ts       # 对话历史、LLM agent / 本地回退编排与回复落库
  mcp/registry.ts       # MCP 数据/工具目录 + JSON-RPC 2.0 处理器
  index.ts              # Hono 路由（含 /api/chat、/api/mcp）+ 可选 .env 加载 + 静态托管
src/
  catalog/index.tsx     # catalog 组件的 React 实现（createComponentImplementation）
  catalog/icons.ts      # kebab-case Lucide 图标名映射（约 150 个）
  a2ui/runtime.ts       # SurfaceRuntime：快照/SSE 连接、乐观意图、回滚、重同步、调试事件
  a2ui/client.ts        # 单例运行时（StrictMode 安全的幂等启动）
  chat/chat-panel.tsx   # 非模态对话抽屉 + MCP 数据/能力浏览
  debug/                # 实时调试器：组件树、数据模型、事件时间线、DOM 高亮
  shell/                # 应用外壳：顶栏、移动导航、⌘K 命令面板、主题切换、调试器/对话入口
  ui/                   # shadcn 风格基础组件（Button/Input/Checkbox/Switch/Slider/Select…
                        #   以及 CodeBlock、Charts、ThemePreview、Accordion、Alert 等）
  styles/index.css      # Tailwind v4 + shadcn 设计令牌（OKLCH，浅色/深色）
tests/e2e.tsx           # 端到端测试
```

## 数据流

```
首次加载                         点击 / 回车
GET /api/pages/todos            1. 本地即时更新（同一帧，乐观）
  -> 快照(模板+数据+rev/seq)     2. POST /api/actions { actionId, name, context, baseRevision }
  -> 渲染                       3. 服务端在事务内改 SQLite、revision+1、seq+1
EventSource /api/stream?since=N 4. SSE 广播 { seq, revision, causedBy, messages:[updateDataModel /todos] }
  -> 追平积压事件或回退到快照     5. 客户端应用规范数据；causedBy 命中则清除 pending
                                6. 失败：回滚乐观补丁 + Sonner toast；若带 snapshot 则直接对齐
```

- **两层状态**：`/todos` 等服务端权威数据走 `updateDataModel`；输入框草稿 `/newTodo` 由客户端
  绑定写入，规范事件只 patch `/todos`，因此勾选/删除其他条目不会清空正在输入的文字。
- **客户端 UI 状态**：`/ui/*`（`tabDemo`、`codeTab`、`base`、`accent`、`radius`、`role`、
  `notifications`、`twoFactor`、`publicProfile` 等）只存在于本地数据模型，通过组件 props 上的
  `setValue` / `setChecked` 写回并驱动同路径绑定的其他组件实时联动；运行时内部的 pending 标记
  写在 `/_ui/...` 下。
- **序号与缺口**：`seq` 按 surface 单调递增；SSE 断线重连会带 `Last-Event-ID`，服务端回放积压事件
  （每个 surface 保留最近 200 条）。无法连续回放或客户端超前时，直接下发快照信封强制收敛。
- **幂等**：`action_log` 以 `actionId` 为主键；同一动作重试只会得到首次结果，不会重复写入。
- **失败回滚**：动作请求返回 `ok:false` 或网络异常时，运行时按意图记录的 `rollback` 还原并 toast 提示；
  “待办不存在”这类冲突会附带最新快照直接对齐。

## 协议与动作

消息遵循 A2UI v1.0：`{ version: "1.0", createSurface | updateComponents | updateDataModel }`，
组件是扁平对象 `{ id, component, ...props }`，动态属性为 `{ "@path": "/..." }`，动作为
`{ event: { name, context } }`。模板在写入数据库前会用 `shared/catalog.ts` 里的 Zod schema 校验。

| 动作 | 触发位置 | 上下文 | 说明 |
| --- | --- | --- | --- |
| `add_todo` | 输入框回车 / 「添加」按钮 | `{ title }` + 运行时注入 `clientId` | 服务端校验 1–200 字符；`clientId` 作为行 id，保证乐观行与规范行一致 |
| `set_todo_done` | 行内复选框 | `{ id, done }` | 复选框先把新值写回 `checked` 绑定，动作上下文随之解析为同一目标值，服务端显式写入 |
| `toggle_todo` | API / 测试可用 | `{ id }` | 服务端与客户端意图都支持的直接取反动作 |
| `delete_todo` | 行内删除按钮 | `{ id }` | 删除不存在的条目会返回 404 + 最新快照 |

HTTP 接口：

- `GET /api/health`
- `GET /api/pages/:route` — 路由引导快照，如 `/api/pages/todos`
- `GET /api/surfaces/:surfaceId/snapshot` — 重同步快照
- `GET /api/stream?surface=...&since=N` — SSE（`id:` 为 `seq`，`data:` 为信封 JSON）
- `POST /api/actions` — 动作提交
- `GET /api/chat?surface=...` — 对话历史与当前规划器信息
- `POST /api/chat` `{ surfaceId, message }` — 规划并应用修改，返回用户/助手消息、已应用操作、`toolCalls`、错误与 `revision/seq`
- `DELETE /api/chat?surface=...` — 清空该 surface 的对话历史
- `GET /api/mcp?surface=...` — MCP 数据资源、工具 Schema 与可编辑文案节点目录
- `POST /api/mcp` — MCP JSON-RPC 2.0：`initialize`、`tools/list`、`tools/call`、`resources/list`、`resources/read`

## 对话编辑页面与 MCP 能力

对话抽屉（顶栏「对话」、`Alt+C` 或 ⌘K「对话编辑页面」）展示历史消息、每次 MCP 工具调用、
已应用的修改与校验错误。发送消息后服务端按顺序：

1. 把用户消息写入 `chat_messages`，读取当前页面的 MCP 目录（数据资源、可编辑文案节点、工具 Schema）；
2. 进入 **LLM agent 模式**（配置了 LLM）或 **本地规划器模式**：
   - **LLM agent**：服务端通过进程内 MCP JSON-RPC 客户端调用 `tools/list`，把 8 个 MCP 工具转成
     OpenAI function calling `tools`，连同系统提示（当前区块状态、`/ui/*` 值、待办、全部可编辑节点、
     MCP 资源 URI）与历史消息发给 `<base>/chat/completions`。模型返回 `tool_calls` 时，逐个经 MCP
     `tools/call` 执行（与服务端 `POST /api/mcp` 共用同一处理器与校验）并立即提交：每次工具调用
     独立递增 `revision/seq`、写 `events` 并广播 SSE，因此**页面在模型继续思考时就已经实时重渲染**；
     工具结果（`applied` / `errors`）回填给模型，模型可修正参数后重试或继续调用，直到返回最终回复
     （最多 `A2UI_LLM_MAX_ROUNDS` 轮）。同时兼容返回 `{reply, operations}` JSON 的传统模型。
   - **本地规划器**：未配置 LLM 或 LLM 首次请求失败时，用确定性规则规划操作并在一个事务里应用；
     若 LLM 在已执行部分 MCP 工具后后续请求失败，已应用的修改会保留并在回复中说明中断原因。
3. 操作应用：修改模板时写 `surfaces.components_json` 并广播 `updateComponents`（完整变更节点），
   主题/UI 状态写入 `surface_ui_state` 并广播 `updateDataModel`（`/ui/*`），待办变更广播
   `updateDataModel`（`/todos`）。失败的操作不会提交，错误会返回给 LLM 或写入回复；
4. 把助手回复与 `meta`（规划器、操作、应用结果、`toolCalls`、错误、`revision/seq`、回退/中断原因）
   写入 `chat_messages`；响应同时返回 `toolCalls`，面板在助手消息下展示每次 MCP 调用及状态。

支持的操作（也是 MCP 工具）：

| 工具 | 参数 | 说明 |
| --- | --- | --- |
| `edit_text` | `{ nodeId, text }` | 修改节点的静态 `text` 或 `label`（如 `hero_title`、`cta_title`） |
| `set_ui_state` | `{ path, value }` | 写 `/ui/*`，校验枚举/数值/布尔类型（如 accent、base、radius、role） |
| `set_section_visible` | `{ sectionId, visible }` | 在 `root.children` 中显示/隐藏顶层区块，节点仍保留在模板里 |
| `move_section` | `{ sectionId, before? , after? }` | 调整已显示区块顺序 |
| `add_todo` | `{ title }` | 添加待办并广播 `/todos` |
| `set_todo_done` | `{ id?, title?, done }` | 按 id 或标题/片段匹配并设置完成状态 |
| `delete_todo` | `{ id?, title? }` | 按 id 或标题/片段匹配并删除 |
| `reset_template` | `{}` | 用代码模板重写 `components_json`，清空 `/ui/*` 覆盖并恢复默认顺序/文案/主题 |

MCP 资源 URI 形如 `a2ui://surfaces/<surfaceId>/<path>`（例如 `.../todos`、`.../ui/accent`、
`.../template/editable-texts`、`.../template/sections`、`.../demo/charts/traffic`）。
`GET /api/mcp` 是面板使用的同一份目录：数据分组（`todos`、`ui_state`、`template_layout`、
`template_texts`、`demo_charts`、`demo_content`）、工具 JSON Schema、`editableTexts`，以及当前
规划器信息与 `revision/seq`。

本地规划器（无需任何 Key）识别常见中英文指令：`把 hero_title 的文案改成「…」`、
`把主标题改成「…」`、`把「旧文案」改为「新文案」`、`把强调色换成 emerald`、`把基础色改为 slate`、
`把圆角改为 0.75rem`、`把 /ui/radius 设为 0.5`、`隐藏图表区块` / `显示图表区块`、
`把主题工坊移到图表前面`、`添加待办：…`、`完成待办：…`、`取消完成待办：…`、`删除待办：…`、
`清空已完成`、`重置页面模板`（也支持对应英文关键词）。无法识别时回复帮助提示。LLM 模式使用
OpenAI 兼容 `/chat/completions` + function calling；模型无工具调用但输出 `{ "reply", "operations" }`
JSON 时作为兼容路径解析。网络错误/超时/响应格式错误时回退本地规划器，并在响应 `fallbackReason` 与
消息 `meta` 中标注；若已有 MCP 工具修改成功，会保留这些修改并标注为 LLM 后续调用中断。

## 渲染层

- 渲染器：`@a2ui/react` 0.17 + `@a2ui/web_core` 0.18，自定义 `shadcn` catalog（`CATALOG_ID = "shadcn"`）。
- 每个 catalog 组件用 `createComponentImplementation` 定义：泛型绑定器自动解析 `@path` 绑定与模板作用域，
  组件只接收已解析的普通 props，因此与手写 shadcn 组件几乎没有差别。
- **37 个 catalog 组件**：
  - 布局与排版：`Column`、`Row`、`Grid`、`Text`、`Separator`、`Icon`、`Kbd`、`Link`
  - 控件与反馈：`Button`、`Input`、`Checkbox`、`Switch`、`Select`、`Slider`、`Badge`、`Alert`、
    `Avatar`、`Progress`、`Spinner`、`EmptyState`、`Card`
  - 组合展示：`StatCard`、`List`、`DataTable`、`CodeBlock`、`CommandTabs`、`Tabs` + `TabsList` /
    `TabsTrigger` / `TabsContent`、`Accordion`、`ColorSwatches`、`ThemePreview`
  - 数据可视化：`AreaChart`、`BarChart`、`DonutChart`、`Sparkline`（自绘 SVG，不依赖图表库）
- 列表通过 `{ componentId: "todo_row", path: "/todos" }` 模板渲染；空数组时渲染 `empty` 指定的 `EmptyState`。
- 多组 Tabs 通过 `group` 区分（`demo` / `code`），触发器与内容共享模块级组状态并写回绑定的 `/ui/*`；
  `TabsContent` 只挂载当前激活面板。
- 主题：`<html class="dark">` + OKLCH 令牌；首屏前内联脚本读取 `localStorage['a2ui-theme']` 避免闪烁，
  可选浅色 / 深色 / 跟随系统，并跨标签页同步。`ThemePreview` 随站点深浅色选择对应的中性色面板。
- 顶栏「⌘K 搜索文档…」打开命令面板：支持过滤、方向键导航、Enter 跳转区块、切换主题与打开调试器。
- 输入框回车做了 IME 保护（`isComposing` / `keyCode === 229`），中文拼音选词时不会误提交。
- 对话抽屉与调试器互斥打开（避免右侧面板重叠），对话面板打开时页面仍可交互；工具栏按钮支持
  `aria-pressed`，抽屉标签 `对话` / `MCP 数据与能力` 分别用 `role="tab"` 与 `role="tabpanel"`。

## 主题工坊与交互

- `/ui/base` → Select 切换基础中性色；`/ui/accent` → ColorSwatches 切换强调色；
  `/ui/radius` → Slider（支持键盘方向键调整）控制圆角。三者同时驱动 `ThemePreview` 的
  `--tp-*` 令牌与展示值。
- 组件 Tabs 切换写入 `/ui/tabDemo`（`overview` / `analytics` / `settings`），协议代码 Tabs
  切换写入 `/ui/codeTab`（`template` / `action` / `stream`）；面板内文案也直接绑定同一路径。
- Switch 组件由 `setChecked` 写入 `/ui/*`：例如表单卡与状态卡的开关共享 `/ui/notifications`，
  拨动其中一个会立即同步另一个。

## 实时调试器

页面右上角的「调试器」按钮（或快捷键 `Alt+D`，或在地址后加 `?debug=1`）会在右侧打开一个
**非模态**检查面板：不遮挡操作、不需要关闭，页面上继续输入/勾选/删除，面板内容会实时变化。

- **结构**：从 `surface.componentsModel` 实时构建的组件树，模板列表会按当前数据展开为实例
  （如 `todo_row` #1–#3，带 `data-a2ui-path` 作用域路径），空列表展示空态预览。每个节点内联显示
  解析后的关键属性；点击节点在页面中滚动并高亮对应元素（`data-a2ui-id` / `data-a2ui-path` 标记），
  底部详情同时给出模板里的原始 `@path` 绑定与解析后的属性 JSON。
- **数据**：`dataModel` 的实时 JSON 树，服务端数据 `/todos`、输入框草稿 `/newTodo`、`/ui/*`
  等任意路径的变化都会闪烁高亮；支持展开/折叠全部、悬停查看 JSON 路径、复制 JSON。
- **事件**：运行时调试事件时间线（最新在上，最多保留 300 条），覆盖引导/重同步快照、
  本地乐观补丁、动作提交与确认、SSE 信封（含 `seq`/`revision`/`causedBy`）、失败回滚、错误与
  `seq` 缺口；点击可展开完整载荷，可一键清空。

面板顶部实时显示连接状态、`revision`、`seq`、组件数，并在乐观动作进行中列出 pending 动作；
右上角可手动触发一次快照重同步。调试状态只存在于 `SurfaceRuntime`（`subscribeDebug` /
`getDebugEvents` / `getPendingActions` / `clearDebugEvents`），不会污染 surface 的协议数据或模板 schema。

## 扩展指南

1. **新增 catalog 组件**：在 `shared/catalog.ts` 定义 API schema（`z.object(...).strict()`）→
   在 `src/catalog/index.tsx` 用 `createComponentImplementation` 实现并加入 `implementations` 数组，
   同时更新 `src/debug/trees.ts` 的属性预览与 `tests/e2e.tsx`。
2. **新增页面或区块**：在 `server/templates/sections/` 用 `TemplateBuilder` 组合节点 →
   在 `server/templates/todo.ts` 组装并通过 `validateComponentNode` 校验 → 在 `seed.ts` 中
   插入 `surfaces` 行（`route` 唯一）→ 前端 `ensureRuntimeStarted('/新路由')` 或按路径挂载即可。
3. **新增动作**：在 `server/runtime/hub.ts` 的 `handlers` 注册事务内领域逻辑 → 在
   `src/a2ui/runtime.ts` 的 `intents` 写乐观补丁与回滚（纯本地计算）→ 模板中绑定 `action`。

## 测试覆盖

`npm run test:e2e` 会启动真实 Hono + SQLite（临时库、随机端口），在 jsdom 中渲染真实
`A2uiSurface` 与 `SurfaceRuntime`，验证：

- 引导快照渲染、SSE 建连，页面标题与待办控件由模板渲染；
- 输入 `@path` 绑定与回车**同步**乐观新增（在请求返回前 DOM 已出现新行）；
- 复选框乐观切换并收敛到服务端；
- 删除失败时立即乐观移除、随后回滚并弹出 toast；
- 删除成功的乐观更新与服务端收敛；
- 空白标题不提交、IME 组合期间的 Enter 不触发提交；
- 人工制造 `seq` 缺口后触发快照重同步并与服务端 `revision/seq` 对齐；
- 其他标签页/客户端直接写入后的改动通过 SSE 自动反映到当前页面；
- 实时调试器：组件树展开模板实例、选中节点后的 DOM 高亮与属性详情、数据模型随输入实时刷新并闪烁高亮、
  事件时间线包含快照/乐观/动作/SSE/错误/回滚/缺口各类事件且可展开载荷、关闭后高亮层移除；
- 展示页模板：9 个区块全部渲染、DataTable 5 行与进度/头像/徽标、面积图/环形图/柱状图/迷你趋势线 SVG、
  组件 Tabs 与协议代码 Tabs 的切换写回 `/ui/tabDemo` 与 `/ui/codeTab` 且只挂载当前面板、
  Accordion 单开行为、共享 `/ui/notifications` 绑定的 Switch、ColorSwatches / Slider / Select
  写入并驱动 `ThemePreview` 令牌更新（Select 通过键盘选择选项）；
- 对话编辑：打开抽屉加载历史与规划器信息、Shift+Enter 不发送、Enter 发送文案修改并经 SSE
  `updateComponents` 重渲染、强调色（`updateDataModel /ui/accent`）与直接 `/ui/radius` 修改驱动
  `ThemePreview`、非法操作返回校验错误且不改变状态、区块隐藏/显示/移动修改 `root.children`
  且隐藏区块节点保留在模板中、待办新增/完成/删除与「清空已完成」批量操作、对话 API 校验
  （空消息 400 / 不存在页面 404）、`reset_template` 恢复原始组件与 `/ui/*` 默认值、对话历史落库与清空；
- MCP：`GET /api/mcp` 目录（38 个资源、8 个工具、可编辑节点）、JSON-RPC `initialize` /
  `tools/list` / `resources/list` / `resources/read` / `tools/call` 修改页面与参数错误处理、
  对话面板 MCP 标签展示目录、搜索可编辑节点、点击「填入示例」回填对话框；
- LLM agent + MCP：使用本地 mock OpenAI 服务断言请求携带 MCP `tools/list` 的 8 个工具 schema 与
  Bearer Key；模型返回多个 `tool_calls`（含一个不存在的节点）时逐个执行 MCP `tools/call`，
  在前两轮 SSE 事件中实时看到 `updateComponents`（`hero_title`）与 `updateDataModel`（`/ui/accent`），
  此时页面与 SQLite 已更新且 LLM 最终回复尚未返回；第二轮请求收到每个工具结果（含错误信息），
  最终响应/历史 `meta` 保留 `toolCalls`、部分成功与校验错误；
- LLM 回退：配置了 `A2UI_LLM_API_KEY` 但接口不可达时自动使用本地规划器完成编辑并返回 `fallbackReason`。

> 说明：`tests/e2e.tsx` 用轻量 `fetch` 流读取 + 桥接类模拟浏览器的 `EventSource`，
> 因为 jsdom 本身不提供 EventSource。真实浏览器中的 SSE 行为由 `server/index.ts` 的原生实现保证。
