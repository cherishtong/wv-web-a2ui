# A2UI × shadcn/ui 级体验架构优化方案

> 目标：数据库驱动的 A2UI 页面，在视觉与操作感上做到和手写 shadcn/ui 应用“用户感觉不出来差别”。
>
> 结论：**A2UI 消息协议、SQLite 模板模型、Hono + MCP 编排都保留**；真正要补的是四层——**渲染组件层（shadcn Catalog）、客户端状态层（本地优先 + 乐观更新）、传输层（快照 + 增量 + 版本号）、编排层（动作注册表 + 细粒度变更）**。协议只是传输格式，绝不能把“协议粒度”变成“交互粒度”。

---

## 0. 差距诊断：为什么现在的方案会“露馅”

| 现状 | 用户感受到的问题 | 优化动作 |
|---|---|---|
| `basicCatalog` 是默认 Material 风样式 | 一眼不像 shadcn：圆角、间距、阴影、focus ring、暗色模式都不同 | 引入 `catalogId: "shadcn"`，所有组件用 shadcn 原版 token 与 CVA 变体 |
| 点击 → POST → MCP → SSE → 更新 | 按钮“顿一下”、列表晚半拍才变 | 乐观更新：同帧改本地数据模型，服务端确认后对账，失败回滚 |
| SSE 推送整个 `/todos` 数组 | 列表整块重绘、输入框失焦、滚动跳动 | 细粒度订阅 + keyed 复用 DOM + rAF 批处理 + 稳定主键 |
| 输入框值走服务端往返 | 光标跳到末尾、中文输入法拼音被打断 | 输入本地优先，脏路径保护，`compositionstart/end` 期间不回写 |
| 弹窗/菜单/Tab 的打开状态想放服务端 | 点开有延迟、动画不跟手 | 客户端临时状态 `/_ui/*`，不发网络 |
| 首屏等 SSE 才有内容 | 白屏 / 骨架闪一下又换布局 | HTML 内嵌 bootstrap 快照，首帧直接渲染真实内容 |
| 壳子跟着 surface 一起重建 | 切页侧栏闪、滚动位置丢 | 原生壳子（侧栏/顶栏/命令面板/主题）+ 内容 surface，View Transitions 切换 |
| 没有 pending/empty/error 状态契约 | 点了没反应、空了很空、错了很丑 | 每个 catalog 组件内置状态，action 统一 pending/Toast/错误回滚 |
| 浮层行为自己写 | 看起来像但键盘、焦点、滚动锁不对 | 用 Radix/shadcn 原版行为层；Lit 路线必须补齐等价行为 |

---

## 1. 体验与性能预算（验收硬指标）

| 指标 | 目标 | 说明 / 测量 |
|---|---|---|
| 点击 / 输入回显 | ≤ 16ms（同帧） | 乐观层 + 本地 ViewStore，不等网络 |
| action → 服务端确认（不含外部 MCP 慢调用） | p95 < 150ms | 服务端提交 + SSE 广播 |
| 收到 patch → 可见更新 | p95 < 50ms | rAF 合帧、避免整页重渲染 |
| INP | p75 < 100ms | Web Vitals |
| LCP | < 1.5s | 首屏内嵌 bootstrap + 关键 CSS |
| CLS | < 0.02 | 骨架与最终布局同尺寸、字体预加载 |
| 交互动画 | 60fps | 只动 `transform/opacity`，遵守 `prefers-reduced-motion` |
| 断线重连恢复 | < 1s | `Last-Event-ID` 补发，缺口直接 snapshot |
| 视觉还原 | 与 shadcn 参考页人工 review 通过 | 明/暗 × 桌面/平板/移动截图对比 |
| 键盘可达 | 100% | Tab/Shift+Tab/Enter/Space/Esc/方向键/typeahead |

---

## 2. 优化后总体架构

```text
┌──────────────────────────────────────────────────────────────────────┐
│ 浏览器                                                                │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ 原生壳子（代码，不进数据库）                                    │  │
│  │ Sidebar / Topbar / Breadcrumb / Command(⌘K) / Theme / Toaster   │  │
│  └────────────────────────────┬───────────────────────────────────┘  │
│                               │ 路由切换、预取、View Transitions       │
│  ┌────────────────────────────▼───────────────────────────────────┐  │
│  │ Surface Runtime                                                │  │
│  │  MessageProcessor ──► ServerModel（/…，服务端权威）             │  │
│  │  ViewStore（/_ui/…，纯本地：open/tab/draft/hover）              │  │
│  │  OptimisticLayer（pending action 的本地叠加）                   │  │
│  │  ActionQueue（幂等、串行、失败回滚、Toast）                     │  │
│  │  Transport（bootstrap + SSE + POST，seq/revision 去重）         │  │
│  └────────────────────────────┬───────────────────────────────────┘  │
│                               │ shadcn Catalog（React 组件映射）       │
│  ┌────────────────────────────▼───────────────────────────────────┐  │
│  │ shadcn/ui 原版组件 + Radix + Tailwind v4 + Motion + Lucide      │  │
│  └────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ HTML 内嵌 bootstrap；SSE 增量；POST action
┌───────────────────────────────▼──────────────────────────────────────┐
│ Hono 编排层                                                          │
│  Bootstrap Builder（路由 → surface 快照，带 seq/revision）            │
│  SurfaceHub（每 surface：数据模型、revision、seq、订阅者、事件环）     │
│  ActionRouter（注册表 → 参数映射 → MCP → 校验 → diff → 广播）          │
│  Catalog Validator（zod：组件类型/属性/action context 全部校验）       │
│  MCP Client（超时、重试、缓存、single-flight、结果校验）               │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────────┐
│ MCP Server（业务数据） ──► 业务数据库（可独立于 A2UI 库）              │
└──────────────────────────────────────────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────────┐
│ SQLite：surfaces / components / routes / actions / bindings / state   │
└──────────────────────────────────────────────────────────────────────┘
```

**两条边界必须守住：**

1. **数据库驱动“页面怎么组合、绑定什么数据、触发什么动作”，不驱动“像素和交互行为”。** 组件外观与键盘行为由代码里的 shadcn Catalog 决定，模板只组合语义组件。
2. **服务端拥有业务数据，客户端拥有瞬时交互状态。** 弹窗开合、Tab 选中、输入草稿、hover 这些永远不要等服务端。

---

## 3. 六个核心决策

### 3.1 渲染层：把 shadcn/ui 原版组件作为 A2UI Catalog

**推荐：React 渲染层。** 原因不是 React 更好，而是 shadcn/ui 的“视觉 + 操作感”有一半来自 Radix 行为层（焦点陷阱、typeahead、滚动锁、浮层碰撞、`data-state` 动画）。用 Lit 复刻 CSS 容易，复刻行为很难，最后就会变成“看起来像、用起来不像”。

- 保留 `@a2ui/web_core`（消息处理、数据模型、Surface）不动。
- 用官方 React 渲染器（按锁定的 A2UI 版本核验 API）或一层很薄的 React 绑定。
- UI 直接用 `shadcn/ui` 源码 + Radix + Tailwind v4 + `tw-animate-css` + Lucide + Sonner。
- 自定义 catalog：`catalogId: "shadcn"`，组件名与 props 由 zod schema 定义，服务端保存/发布/运行时都校验。

**兼容迁移**：不要一次重写所有模板。先给 `basicCatalog` 的 18 个类型套 shadcn 皮肤（`Text` → 排版、`Button` → shadcn Button、`TextField` → Input+Label、`Row/Column` → flex、`Card` → shadcn Card、`List` → keyed list），老模板立即变好看；再逐步把页面升级到扩展 catalog（Dialog、DataTable、Command 等）。

**扩展 catalog 建议清单：**

| 类别 | 组件 |
|---|---|
| 基础 | Button、IconButton、Input、Textarea、Label、Checkbox、Switch、RadioGroup、Select、Slider、Badge、Avatar、Separator、Skeleton、Progress |
| 布局 | Card、Tabs、Accordion、Collapsible、Resizable、ScrollArea、Sidebar、Breadcrumb、Pagination |
| 数据 | Table、DataTable（TanStack Table）、List、EmptyState、Chart（Recharts + shadcn Chart） |
| 浮层 | Dialog、AlertDialog、Sheet、DropdownMenu、ContextMenu、Popover、Tooltip、HoverCard、Command（cmdk） |
| 反馈 | Toast（Sonner）、Alert、Spinner、LoadingOverlay |
| 表单 | Form（schema 驱动）、Combobox、DatePicker/Calendar、InputOTP（按需） |

**如果必须留在 Lit：**

- 视觉层照搬 shadcn token/CVA 类名，问题不大。
- 行为层需要自研 `shadcn-lit`：`@floating-ui/dom` 定位、Popover API + `<dialog>` 顶层渲染、`inert` + 焦点陷阱、`scrollbar-gutter: stable`、typeahead、嵌套浮层管理、`data-state` 动画。
- 这是可行但昂贵的路线，Select/DropdownMenu/Dialog/Command 的键盘与焦点细节最容易“露馅”，必须用同一套 Playwright 交互用例验收。**不建议 Lit 壳 + React 浮层混搭**，两套状态与生命周期会互相拖累。

### 3.2 双状态模型：ServerModel + ViewStore + OptimisticLayer

| 层 | 路径 | 归属 | 典型内容 |
|---|---|---|---|
| ServerModel | `/…` | 服务端权威，SSE 更新 | 列表、表单已提交值、统计数 |
| ViewStore | `/_ui/…` | 纯客户端，永不上传 | Dialog 开合、Tab、折叠、hover、命令面板、输入草稿 |
| OptimisticLayer | 叠加在 `/…` 上 | 客户端临时，随 action 生命周期 | 新增的临时行、已切换的 checkbox、已清空的输入 |

读取规则：`值 = OptimisticLayer(ServerModel, pending)`。pending 清除后自动落回服务端权威值，不需要手动“刷新一下”。

**输入处理（最容易露馅的地方）：**

1. `input` 事件同帧写入本地模型并标记该路径为 dirty，不发请求。
2. 提交/失焦时才发 action；搜索类输入 debounce 150–250ms，并带请求序号，只应用最后一次响应。
3. `compositionstart` 到 `compositionend` 期间不回写 `value`，否则中文拼音会被打断。
4. 服务端回显到达时：若该路径有未确认的 dirty 值，先保留本地值；收到对应 action 的 canonical 更新后再采用服务端值。
5. 输入框 DOM 必须 keyed 复用，禁止因为数据更新替换节点；光标位置、选区、焦点都要保住。

**冲突策略：** 业务数据服务端权威，客户端 action 带 `baseRevision`。服务端版本不匹配时返回 409 + 当前快照（或让客户端 resync）；开关类操作传“目标值/操作语义”而不是盲目取反，避免多标签丢更新。

### 3.3 通道与版本：bootstrap 快照 + SSE 增量 + POST action

```ts
// 服务端 → 客户端（SSE data，事件 id = seq）
type StreamEnvelope = {
  seq: number;              // 每 surface 单调递增，断线重放用
  revision: number;         // 数据模型版本，数据变更才 +1
  causedBy?: string;        // 触发它的 actionId，用于清 pending
  messages?: A2UIMessage[]; // 仍然是标准 A2UI 消息
  snapshot?: SurfaceSnapshot; // 缺口过大时整包重发
};

// 客户端 → 服务端
type ActionEnvelope = {
  actionId: string;         // crypto.randomUUID()，幂等键
  surfaceId: string;
  name: string;
  context: Record<string, unknown>;
  baseRevision: number;
  clientTime: number;
};
```

- **首屏**：`GET /app/:route` 返回 HTML，内嵌 `window.__A2UI_BOOT__ = { surfaceId, catalogId, revision, seq, components, data }`；客户端首帧直接渲染，不等 SSE。
- **增量**：`GET /api/stream?surface=…&since=seq`，SSE 自带 `Last-Event-ID` 重连；Hub 保留最近 N 条事件环，能补就补，补不了发 snapshot。
- **动作**：`POST /api/actions` 返回 `{ ok, actionId, error? }`；成功后的 canonical 变更由 SSE 广播（带 `causedBy`），actor 和旁观者走同一条有序通道，避免“POST 响应 + SSE”双通道乱序。
- **为什么不做每组件一条流**：连接数爆炸、顺序难保证；一个页面一个 surface 一条流足够。多 surface 页面用一条复用连接 + surface 过滤，或直接合并成一个页面 surface。
- **升级路径**：需要双向低延迟/多人光标时再换 WebSocket；本阶段 SSE + POST 更简单、过代理更稳。
- **多实例**：单机 SQLite 阶段用进程内 Hub；将来多实例时把 Hub 的广播换成 Redis Pub/Sub，seq/revision 仍由单写者分配。

### 3.4 零延迟交互：乐观更新 + 声明式 Action 注册表

把 `index.ts` 里的 `if (name === "add_todo")` 全部挪进数据库注册表：

```json
{
  "action_name": "toggle_todo",
  "mcp_server_id": "todo_service",
  "tool_name": "toggle_todo",
  "arg_map_json": { "id": "context.id", "done": "context.done" },
  "optimistic_key": "toggle_todo",
  "refresh_json": ["/todos"],
  "debounce_ms": 0
}
```

- **乐观 intent**：客户端保留一个小注册表（`add_todo`、`toggle_todo`、`delete_todo`…），点击同帧改本地模型；服务端 canonical 到达后清除 pending。新增冷门 action 没有 intent 也能用，只是显示 pending 而不是立即变。
- **回滚**：每个 pending 记录 `before` 补丁；POST 失败或超时回滚，并弹 Sonner toast（带重试）。
- **幂等**：`actionId` 唯一，服务端 `a2ui_action_log` 去重；双击、重试、网络抖动都不会重复插入。
- **列表主键建议用客户端可生成的 UUIDv7**（业务表主键从自增整数改为 TEXT）。这样乐观新增的行 key 从一开始就是最终 key，服务端确认后不需要换 key，不会闪一下或重放入场动画。
- **慢 MCP**：超过 150ms 显示行内 pending（禁用按钮/半透明/小 spinner），超过 3s 给“仍在处理”提示；不要让整页转圈。

### 3.5 细粒度渲染与批处理

- **模板编译一次**：`surfaceId + version` → 组件索引/父子关系/列表模板缓存；数据更新不重新解析组件表。
- **按路径订阅**：每个组件只订阅自己绑定的 path（`/todos/3/title`、`/form/email`），一个字段变化只重渲染对应组件，不重渲染整个 surface。
- **keyed 复用**：List 用业务 id 作 key；数组整体替换也可以，但 DOM 必须按 key 复用，避免输入框重建、动画重放。
- **rAF 合帧**：一个 tick 内收到的多条 A2UI 消息先入队，下一帧一次性提交，避免连续 layout/paint。
- **长列表**：超过 ~100 行用虚拟滚动（TanStack Virtual）；表格分页/筛选优先服务端分页（keyset），不要一次拉一万行。
- **消息合并**：服务端把同一 action 产生的多个 `updateDataModel` 合并成一个 envelope；同一路径连续变更做 conflation，只发最后值。

### 3.6 壳子原生、内容 A2UI：导航要像 SPA

- **Sidebar / Topbar / Breadcrumb / Command / Theme / Toaster 全部用代码写**，不要用 surface 渲染。它们是跨页面稳定存在的，重建就会闪。
- **内容 surface 只负责页面主区域**。切页时壳子不动，只换内容；用 `document.startViewTransition`（不支持则淡入）过渡，保留滚动位置。
- **路由预取**：侧栏 hover/focus/进入视口时预取目标路由快照（组件 + 数据 + revision），点击时直接渲染；未命中时显示与最终布局同尺寸的骨架，避免 CLS。
- **主题防闪**：`<html>` 上内联脚本在首帧前根据 localStorage/cookie 加 `dark` class；`color-scheme` 同步设置。
- **字体**：自托管 variable 字体（Geist/Inter），`font-display: swap` + preload；表格数字用 `tabular-nums`。
- **滚动**：`scrollbar-gutter: stable` 防止弹窗锁滚动时页面横移；弹窗用 Radix 的 scroll lock，不要 `overflow: hidden` 硬切。

---

## 4. 后端编排层优化（Hono）

### 4.1 SurfaceHub：每个页面一个内存权威源

```ts
// server/runtime/surface-hub.ts
type Subscriber = { id: string; write: (env: StreamEnvelope) => void };

export class SurfaceHub {
  revision = 0;
  seq = 0;
  data: Record<string, unknown> = {};
  private subscribers = new Map<string, Subscriber>();
  private ring: StreamEnvelope[] = [];      // 最近 512 条，供 Last-Event-ID 重放
  private actionLog = new Map<string, ActionResult>(); // 生产环境落 SQLite
  private refreshing = new Map<string, Promise<void>>(); // single-flight

  subscribe(sub: Subscriber, since = 0) {
    this.subscribers.set(sub.id, sub);
    if (since >= this.seq) return;
    const missed = this.ring.filter(e => e.seq > since);
    if (missed.length && missed[0].seq === since + 1) {
      for (const env of missed) sub.write(env);
    } else {
      sub.write(this.snapshot()); // 缺口太大，整包
    }
  }

  async handleAction(env: ActionEnvelope): Promise<ActionResult> {
    const cached = this.actionLog.get(env.actionId);
    if (cached) return cached;                       // 幂等：重试直接回放

    const action = getAction(env.surfaceId, env.name); // a2ui_actions
    if (!action) return { ok: false, error: { code: "UNKNOWN_ACTION" } };
    if (env.baseRevision < this.revision) {
      return { ok: false, error: { code: "STALE_REVISION" }, snapshot: this.snapshot() };
    }

    const args = mapContext(env.context, action.arg_map_json);
    const result = await mcpRouter.callTool(action.mcp_server_id, action.tool_name, args);
    const next = applyToolResult(this.data, result);   // 纯函数：旧模型 → 新模型
    const messages = diffToMessages(this.data, next);  // 只发变化路径

    this.data = next;
    this.revision++;
    const out = this.commit({ messages, causedBy: env.actionId });
    const ack: ActionResult = { ok: true, actionId: env.actionId, revision: out.revision, seq: out.seq };
    this.actionLog.set(env.actionId, ack);
    return ack;
  }

  private commit(input: { messages: A2UIMessage[]; causedBy?: string }): StreamEnvelope {
    const env: StreamEnvelope = {
      seq: ++this.seq,
      revision: this.revision,
      causedBy: input.causedBy,
      messages: input.messages,
    };
    this.ring.push(env);
    if (this.ring.length > 512) this.ring.shift();
    for (const sub of this.subscribers.values()) sub.write(env);
    return env;
  }
}
```

**关键点：**

- **单写者**：一个 surface 的所有变更都经过 Hub，revision/seq 单调递增，客户端才能可靠去重与重放。
- **动作日志**：`a2ui_action_log` 存 `actionId → result`，网络抖动重试不会重复写业务数据；结果里带 canonical messages/seq，可直接回放。
- **single-flight**：多个组件同时触发同一个读取 binding（如刷新列表）时，合并成一次 MCP 调用。
- **缓存**：读工具按 `cache_ttl_ms` 缓存，页面加载走 stale-while-revalidate；写工具不缓存，但可短时去重。
- **超时与重试**：MCP 调用设 3s 超时；只对幂等读工具自动重试，写工具交给客户端重试（同一 `actionId`）。
- **持久化**：`a2ui_data_models` 存 canonical 快照（带 revision），进程重启后恢复；高频写入可先内存、定时落盘，避免每 action 一次 fsync。

### 4.2 Action 处理流水线

```text
POST /api/actions
  → zod 校验 ActionEnvelope
  → 查 action 注册表（surface + name）
  → 幂等检查（actionId）
  → baseRevision 检查
  → context → MCP 参数映射（严格类型）
  → 调 MCP（超时 / 缓存 / 重试策略）
  → MCP 返回值 zod 校验（不可信输入）
  → 纯函数应用到数据模型
  → diff → 标准 updateDataModel 消息（合并 + conflation）
  → Hub 提交：revision++、seq++、广播 SSE
  → POST 返回 ack（不重复携带数据，避免双通道乱序）
```

失败时：返回 `{ ok: false, error }`，不广播；客户端回滚乐观层并 toast。服务端日志带 `actionId`，便于排查。

### 4.3 变更粒度：少发、发准

- 用结构化 diff 比较旧/新数据模型，只对变化路径生成 `updateDataModel`。
- 同一路径在一个 action 内多次变化，只发最终值（conflation）。
- 数组默认发整组 `/todos`，靠客户端 key 复用 DOM；列表很大时按页/按项拆路径（若 MessageProcessor 支持），或改用虚拟列表 + 分页。
- 禁止在每次心跳/重连时重发全部组件；模板只在版本变化或 snapshot 时下发。

---

## 5. 数据模型升级（SQLite）

在原有表上做增量迁移，不推翻已有数据：

```sql
-- 1. 页面路由：原生壳子按 path 挂载对应 surface
CREATE TABLE IF NOT EXISTS a2ui_routes (
  path        TEXT PRIMARY KEY,
  surface_id  TEXT NOT NULL,
  title       TEXT,
  layout      TEXT NOT NULL DEFAULT 'app',
  FOREIGN KEY (surface_id) REFERENCES a2ui_surfaces(surface_id) ON DELETE CASCADE
);

-- 2. 组件排序（同层渲染顺序稳定）
ALTER TABLE a2ui_components ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

-- 3. 数据模型加版本号（canonical 快照）
ALTER TABLE a2ui_data_models ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE a2ui_data_models ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'));

-- 4. 交互动作注册表：替代硬编码 if/else
CREATE TABLE IF NOT EXISTS a2ui_actions (
  surface_id      TEXT NOT NULL,
  action_name     TEXT NOT NULL,
  mcp_server_id   TEXT,
  tool_name       TEXT,
  arg_map_json    TEXT NOT NULL DEFAULT '{}',
  optimistic_key  TEXT,                        -- 客户端乐观 intent 名，可空
  refresh_json    TEXT NOT NULL DEFAULT '[]',  -- 成功后需要重拉的 target_path
  debounce_ms     INTEGER NOT NULL DEFAULT 0,
  confirm_json    TEXT,                        -- 可选：二次确认弹窗文案
  PRIMARY KEY (surface_id, action_name),
  FOREIGN KEY (surface_id) REFERENCES a2ui_surfaces(surface_id) ON DELETE CASCADE,
  FOREIGN KEY (mcp_server_id) REFERENCES mcp_servers(server_id)
);

-- 5. Binding 扩展：加载 / 动作后刷新 / 订阅
ALTER TABLE surface_mcp_bindings ADD COLUMN mode TEXT NOT NULL DEFAULT 'load';
ALTER TABLE surface_mcp_bindings ADD COLUMN cache_ttl_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE surface_mcp_bindings ADD COLUMN param_map_json TEXT NOT NULL DEFAULT '{}';

-- 6. 幂等日志（定时清理 24h 前记录）
CREATE TABLE IF NOT EXISTS a2ui_action_log (
  action_id   TEXT PRIMARY KEY,
  surface_id  TEXT NOT NULL,
  status      TEXT NOT NULL,          -- done | failed
  result_json TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_action_log_created ON a2ui_action_log(created_at);

-- 7. 模板版本（可选，推荐用于“编辑中不影响线上”）
CREATE TABLE IF NOT EXISTS a2ui_surface_versions (
  surface_id      TEXT NOT NULL,
  version         INTEGER NOT NULL,
  catalog_id      TEXT NOT NULL DEFAULT 'shadcn',
  components_json TEXT NOT NULL,
  initial_data_json TEXT NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'draft', -- draft | published
  published_at    TEXT,
  PRIMARY KEY (surface_id, version)
);
```

**发布流程（可选但强烈建议）**：后台编辑先写 draft，发布时在一个事务里校验 catalog schema、生成 `components_json` 快照、把 `status` 置为 published，并让 Hub 失效缓存。这样改模板不会把线上页面改成半成品，也天然支持回滚。

**待办示例（shadcn catalog）：**

```sql
INSERT INTO a2ui_surfaces (surface_id, catalog_id, version, ttl_ms)
VALUES ('todo_list', 'shadcn', 1, 300000);

INSERT INTO a2ui_actions
  (surface_id, action_name, mcp_server_id, tool_name, arg_map_json, optimistic_key, refresh_json)
VALUES
  ('todo_list', 'add_todo',    'todo_service', 'create_todo', '{"title":"context.title","clientId":"context.clientId"}', 'add_todo',    '["/todos"]'),
  ('todo_list', 'toggle_todo', 'todo_service', 'toggle_todo', '{"id":"context.id","done":"context.done"}',               'toggle_todo', '["/todos"]');

INSERT INTO a2ui_components (surface_id, component_id, component_type, sort_order, props_json) VALUES
('todo_list','root','Column',0,'{"gap":6,"children":["page_title","input_row","todos_card"]}'),
('todo_list','page_title','PageHeader',1,'{"title":{"@path":"/heading"},"description":{"@path":"/subheading"}}'),
('todo_list','input_row','Row',2,'{"gap":2,"children":["new_todo_input","add_btn"]}'),
('todo_list','new_todo_input','Input',3,'{"value":{"@path":"/newTodo"},"placeholder":"新待办…","submitAction":"add_todo","submitContext":[{"key":"title","value":{"@path":"/newTodo"}}]}'),
('todo_list','add_btn','Button',4,'{"variant":"default","size":"default","text":"添加","icon":"plus","action":{"name":"add_todo","context":[{"key":"title","value":{"@path":"/newTodo"}}]}}'),
('todo_list','todos_card','Card',5,'{"padding":"none","child":"todo_list_view"}'),
('todo_list','todo_list_view','List',6,'{"path":"/todos","keyField":"id","template":{"componentId":"todo_row"},"empty":{"componentId":"todos_empty"}}'),
('todo_list','todo_row','Row',7,'{"align":"center","gap":3,"padding":"row","children":["todo_checkbox","todo_text"]}'),
('todo_list','todo_checkbox','Checkbox',8,'{"checked":{"@path":"done"},"action":{"name":"toggle_todo","context":[{"key":"id","value":{"@path":"id"}},{"key":"done","value":{"@path":"done"}}]}}'),
('todo_list','todo_text','Text',9,'{"text":{"@path":"title"},"variant":"body-sm","mutedWhen":{"@path":"done"}}'),
('todo_list','todos_empty','EmptyState',10,'{"icon":"list-checks","title":"还没有待办","description":"在上方输入框添加第一条"}');
```

> 注意：`className` 这类任意样式只允许在“可信模板模式”开放；如果模板可能来自外部 Agent，只允许 catalog 定义的语义属性（variant/size/gap/…），避免注入任意样式与视觉走样。

---

## 6. 前端工程结构与关键代码

### 6.1 目录结构

```text
apps/
  web/                         # React + Vite + shadcn
    index.html                 # 内联主题脚本 + 首屏骨架 + bootstrap 占位
    src/
      main.tsx
      router.tsx               # TanStack Router / React Router：loader + 预取
      shell/                   # 原生壳子
        app-shell.tsx
        sidebar.tsx
        topbar.tsx
        command-menu.tsx
        theme-provider.tsx
      a2ui/
        processor.ts           # MessageProcessor 封装 + revision 守卫
        server-model.ts        # 数据模型 + 按路径订阅
        view-store.ts          # /_ui/* 临时状态
        optimistic.ts          # intent 注册表 + pending + 回滚
        action-queue.ts        # 幂等、串行、超时、Toast
        transport.ts           # bootstrap + SSE + POST + 重连
        surface.tsx            # surface 渲染入口 + ErrorBoundary
        binding.tsx            # @path 求值 / Slot / 列表模板
      catalog/
        index.ts               # catalogId -> 组件映射
        basic-skin/            # 老 basicCatalog 类型的 shadcn 皮肤
        shadcn/                # 扩展组件（Button/Card/Dialog/DataTable…）
        schema.ts              # 与 server 共享的 zod props schema
      ui/                      # shadcn 原版组件（不要魔改）
      styles/theme.css
  server/
    src/
      index.ts
      routes/{bootstrap,stream,actions}.ts
      runtime/{surface-hub,action-pipeline,diff,revision}.ts
      services/{surface-compiler,mcp-router,catalog-validator}.ts
      db/{index,schema.sql}
packages/
  protocol/                    # A2UI envelope + action 类型 + zod
  catalog-schema/              # 组件 props schema（前后端共享）
```

### 6.2 主题：直接使用 shadcn 的 token，不另起一套

```css
/* apps/web/src/styles/theme.css */
@import "tailwindcss";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

:root {
  --radius: 0.625rem;
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.145 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.97 0 0);
  --secondary-foreground: oklch(0.205 0 0);
  --muted: oklch(0.97 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --accent: oklch(0.97 0 0);
  --accent-foreground: oklch(0.205 0 0);
  --destructive: oklch(0.577 0.245 27.325);
  --border: oklch(0.922 0 0);
  --input: oklch(0.922 0 0);
  --ring: oklch(0.708 0 0);
  --sidebar: oklch(0.985 0 0);
  --sidebar-foreground: oklch(0.145 0 0);
  --sidebar-primary: oklch(0.205 0 0);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.97 0 0);
  --sidebar-accent-foreground: oklch(0.205 0 0);
  --sidebar-border: oklch(0.922 0 0);
  --sidebar-ring: oklch(0.708 0 0);
}

.dark {
  --background: oklch(0.145 0 0);
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.205 0 0);
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.205 0 0);
  --popover-foreground: oklch(0.985 0 0);
  --primary: oklch(0.922 0 0);
  --primary-foreground: oklch(0.205 0 0);
  --secondary: oklch(0.269 0 0);
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.269 0 0);
  --muted-foreground: oklch(0.708 0 0);
  --accent: oklch(0.269 0 0);
  --accent-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.704 0.191 22.216);
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.556 0 0);
  --sidebar: oklch(0.205 0 0);
  --sidebar-foreground: oklch(0.985 0 0);
  --sidebar-primary: oklch(0.488 0.243 264.376);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.269 0 0);
  --sidebar-accent-foreground: oklch(0.985 0 0);
  --sidebar-border: oklch(1 0 0 / 10%);
  --sidebar-ring: oklch(0.556 0 0);
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}

@layer base {
  * { @apply border-border outline-ring/50; }
  html { @apply scroll-smooth; }
  body { @apply bg-background text-foreground antialiased; }
  /* 弹窗锁滚动时页面不横移 */
  html { scrollbar-gutter: stable; }
}
```

**首帧防闪（`index.html`）：**

```html
<script>
  (() => {
    const theme = localStorage.getItem("theme");
    const dark = theme === "dark" ||
      (!theme && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  })();
</script>
```

字体预加载、`<meta name="color-scheme">`、首屏壳子骨架都放在 HTML 里；React 挂载后接管，骨架与真实布局同尺寸。

### 6.3 传输与状态：按路径订阅，rAF 合帧

```ts
// a2ui/transport.ts
export class SurfaceTransport {
  private lastSeq = 0;
  private queue: StreamEnvelope[] = [];
  private frame = 0;

  constructor(
    private surfaceId: string,
    private apply: (env: StreamEnvelope) => void,
  ) {}

  start(boot: SurfaceSnapshot) {
    this.apply({ seq: boot.seq, revision: boot.revision, snapshot: boot });
    const es = new EventSource(
      `/api/stream?surface=${encodeURIComponent(this.surfaceId)}&since=${boot.seq}`,
    );
    es.onmessage = (e) => this.enqueue(JSON.parse(e.data));
  }

  private enqueue(env: StreamEnvelope) {
    if (env.seq <= this.lastSeq) return;      // 去重
    this.queue.push(env);
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        const batch = this.queue.splice(0);
        for (const e of batch) {
          this.lastSeq = e.seq;               // 顺序应用
          this.apply(e);
        }
      });
    }
  }
}
```

```ts
// a2ui/server-model.ts（思路）
// - set(path, value)：来自标准 updateDataModel
// - subscribe(path, cb)：组件只订阅自己的路径
// - 读值时叠加 optimistic 层
// - dirtyPaths：本地已编辑、等待确认的路径，服务端回显不覆盖
```

- 组件用 `useSyncExternalStore`（React）或 Lit 的细粒度 controller 订阅路径，避免整页 `setState`。
- `apply` 里处理 snapshot / messages / revision 缺口：发现 `revision > 本地 + 1` 时请求 snapshot，不要盲目应用。
- 断线时保留当前 UI；重连先补事件，补不齐就整包快照，期间不要清空页面。

### 6.4 ActionQueue：同帧乐观、失败回滚、幂等重试

```ts
// a2ui/optimistic.ts
type Intent = {
  apply: (store: Store, ctx: Record<string, unknown>, rollback: Patch[]) => void;
};

const intents: Record<string, Intent> = {
  add_todo: {
    apply(store, ctx, rollback) {
      const id = ctx.clientId as string;          // UUIDv7，最终主键
      rollback.push(store.snapshotPath("/todos"));
      store.update("/todos", (list: Todo[]) => [
        ...list,
        { id, title: String(ctx.title), done: false, _pending: true },
      ]);
      rollback.push(store.snapshotPath("/newTodo"));
      store.set("/newTodo", "");
    },
  },
  toggle_todo: {
    apply(store, ctx, rollback) {
      rollback.push(store.snapshotPath("/todos"));
      store.update("/todos", (list: Todo[]) =>
        list.map(t => t.id === ctx.id ? { ...t, done: Boolean(ctx.done), _pending: true } : t),
      );
    },
  },
};

export async function runAction(env: ActionEnvelope, store: Store) {
  const rollback: Patch[] = [];
  const intent = intents[env.name];
  intent?.apply(store, env.context, rollback);
  store.addPending(env.actionId, env.name, rollback);

  try {
    const res = await postAction(env);           // 超时 10s，可取消
    if (!res.ok) throw new ActionError(res.error);
    // 成功：等 SSE 的 causedBy 到达后清 pending；
    // 若服务端返回 snapshot（版本落后），直接应用并清 pending。
  } catch (err) {
    store.rollback(env.actionId);
    toast.error("操作失败，请重试", { action: { label: "重试", onClick: () => runAction(env, store) } });
  }
}
```

- 同一实体的写操作串行（`surfaceId + entityId` 为队列键），避免连点导致乱序；不同实体可并发。
- 按钮不需要“点击后立刻 disabled”来防重复，`actionId` 幂等 + 队列去重即可；需要时用 pending 只做视觉提示。
- 失败回滚后，如果 SSE 已经带来 canonical 状态，以 canonical 为准，不要回滚覆盖服务端。
- 页面卸载/切路由时，未完成 action 继续在后台完成（全局 queue），Toast 仍能提示。

### 6.5 Catalog 组件映射：语义 props，不暴露任意样式

```tsx
// catalog/shadcn/button.tsx
import { Button } from "@/ui/button";
import { Spinner } from "@/ui/spinner";
import { useA2UIAction } from "@/a2ui/action-queue";
import { usePath } from "@/a2ui/server-model";
import { Slot } from "@/a2ui/binding";

export function A2UIButton({ node, ctx }: RenderProps) {
  const run = useA2UIAction(node.props.action, ctx);
  const loading = usePath<boolean>(node.props.loadingPath, false);
  const disabled = usePath<boolean>(node.props.disabledPath, false);

  return (
    <Button
      variant={node.props.variant ?? "default"}
      size={node.props.size ?? "default"}
      disabled={disabled || loading}
      onClick={run}
    >
      {loading ? <Spinner className="size-4" /> : <Icon name={node.props.icon} />}
      {node.props.text}
      <Slot id={node.props.child} ctx={ctx} />
    </Button>
  );
}
```

```tsx
// catalog/shadcn/dialog.tsx
// 开合默认是本地 ViewStore（/_ui/...），除非显式绑定服务端路径
export function A2UIDialog({ node, ctx }: RenderProps) {
  const [open, setOpen] = useViewState(
    node.props.openPath ?? `${ctx.viewPrefix}/dialog/${node.id}`,
    false,
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Slot id={node.props.trigger} ctx={ctx} /></DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{node.props.title}</DialogTitle>
          {node.props.description && (
            <DialogDescription>{node.props.description}</DialogDescription>
          )}
        </DialogHeader>
        <Slot id={node.props.content} ctx={ctx} />
        <DialogFooter><Slot id={node.props.footer} ctx={ctx} /></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

**Catalog 契约：**

- 每个组件声明 `propsSchema`（zod），服务端保存时校验；客户端用同一份 schema 推导 TS 类型。
- 组件必须支持 `loading / disabled / empty / error` 四种状态（不需要的显式声明 N/A）。
- 浮层组件统一使用 shadcn/Radix 原版，不重写 `Dialog`、`Select`、`DropdownMenu`、`Command` 的行为。
- 未注册类型渲染 `UnknownComponent`（开发环境红色提示），并用 ErrorBoundary 隔离，单组件崩不拖垮整页。

### 6.6 动效规范：短、轻、只动 transform/opacity

| 场景 | 时长 | 曲线 / 实现 |
|---|---|---|
| hover / press | 100–150ms | `transition-colors` / `active:translate-y-px` |
| 下拉、Popover、Tooltip | 150–200ms | Radix `data-[state=open]:animate-in fade-in-0 zoom-in-95`，`origin` 跟随触发器 |
| Dialog / Sheet | 200–250ms | fade + scale 0.96→1 / slide-in，`ease-[cubic-bezier(0.16,1,0.3,1)]` |
| 列表增删 | 180–220ms | keyed + `motion` 的 `layout`/`AnimatePresence`，或 View Transitions；虚拟列表关闭位移动画 |
| 路由切换 | 200–300ms | `document.startViewTransition` + 淡入/轻微上移；保留壳子与滚动 |
| Toast | 200ms | Sonner 默认，不自定义花哨动画 |
| 骨架 | 1.5s 循环 | `animate-pulse` / shimmer，仅用 opacity/transform |

`prefers-reduced-motion: reduce` 时全部降级为无位移、仅淡入（或直接切换）。

### 6.7 表单与中文输入

```tsx
// 输入本地优先 + IME 安全
function A2UIInput({ node }: RenderProps) {
  const value = usePath<string>(node.props.value, "");
  const setLocal = useLocalPath(node.props.value); // 只改本地，不联网
  const composing = useRef(false);

  return (
    <Input
      value={value}
      placeholder={node.props.placeholder}
      onCompositionStart={() => (composing.current = true)}
      onCompositionEnd={(e) => {
        composing.current = false;
        setLocal(e.currentTarget.value);
      }}
      onChange={(e) => {
        if (!composing.current) setLocal(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing && node.props.submitAction) {
          runAction(node.props.submitAction, node.props.submitContext);
        }
      }}
    />
  );
}
```

- 表单校验 schema 与 catalog 共用（zod），错误信息绑定 `/form/errors/xxx`，错误出现用 `animate-in fade-in slide-in-from-top-1`。
- 提交按钮用 pending 状态，但表单内容保持可编辑；失败不清空用户输入。
- 搜索/筛选输入：本地即时过滤（若有全量数据）+ 服务端防抖请求；用请求序号丢弃过期响应，结果区 `aria-busy`，不遮挡输入框。

---

## 7. 交互体验契约（做没做到，按这张表验收）

| 场景 | 必须表现 |
|---|---|
| 首屏 | 无白屏、无“骨架闪一下变布局”；内嵌快照首帧就是真实内容；主题不闪 |
| 路由切换 | 侧栏/顶栏不重建；内容 200ms 内出现；滚动位置恢复；目标页 hover 预取 |
| 点击按钮 | 同帧视觉反馈（按压/状态变化）；150ms 内出现 pending 或结果；不出现“点了没反应” |
| 输入 | 每个字符同帧上屏；光标不跳；中文拼音不被打断；提交失败保留内容 |
| 搜索 | 输入不卡；只应用最后一次请求；加载中不遮挡输入；结果更新不丢焦点 |
| 列表增删改 | 只动对应行；其他行 DOM 不重建；有稳定的入场/退场动画；滚动不跳 |
| 打开弹窗/菜单 | 0 网络等待；动画从触发器方向展开；焦点进入并锁定；Esc/点外部关闭；关闭后焦点回到触发器；页面不横移 |
| 键盘 | Tab 顺序合理；Select/Command 支持方向键 + typeahead；Enter/Space 可触发；焦点环清晰 |
| 异步失败 | 乐观状态回滚；Toast 说明 + 可重试；页面不白屏、不卡死 |
| 断线/弱网 | 当前内容保留；重连自动补数据或整包快照；不重复插入、不丢操作 |
| 多标签页 | 一个标签的操作，另一个标签同步；不互相覆盖输入中的草稿 |
| 移动端 | 侧栏变 Sheet；触控目标 ≥ 44px；浮层不超出视口；软键盘不遮输入 |
| 空状态 | 有图标、标题、说明、主操作按钮；不是一片空白 |
| 暗色模式 | 所有 token 正确；图表/边框/浮层/滚动条一致；切换不闪 |
| 减少动态效果 | 系统开启 `prefers-reduced-motion` 后无位移动画 |

**shadcn 细节清单**：`focus-visible:ring-[3px] ring-ring/50`、`data-[state]` 动画、`border-border`、`rounded-lg`、Lucide 图标、`tabular-nums`、Sonner toast、`scrollbar-gutter: stable`、`disabled:opacity-50`、`aria-invalid` 红色边框、`sr-only` 文本。这些不是“锦上添花”，是“像不像”的主要来源。

---

## 8. 验收与测试

### 8.1 视觉回归

- 用 Playwright 对每个 catalog 组件和关键页面截图：light/dark × 1440/1024/390。
- 与 shadcn 官方示例页（同 token、同组件）做像素 diff；阈值建议单页 < 0.5%，重点看圆角、间距、边框、阴影、focus ring。
- 组件 story（Storybook 或自建 playground）覆盖 default/hover/focus/disabled/loading/error/empty。

### 8.2 交互回归（比截图更重要）

- 键盘全流程：Tab 遍历、Dialog 焦点陷阱、Esc 关闭、Select typeahead、Command 搜索、焦点归还。
- 乐观更新：成功、失败、超时、重复点击、乱序响应、SSE 迟到、断线重连。
- 输入：中文 IME、光标位置、选区、粘贴、撤销、提交失败保留。
- 多标签：A 标签改数据，B 标签同步；B 正在输入时不被覆盖。
- 弱网：Slow 3G / 离线 / 切后台再回来；不白屏、不重复写入。
- 减少动态效果与 200% 缩放。

### 8.3 性能与体积

- Web Vitals：INP p75 < 100ms、LCP < 1.5s、CLS < 0.02。
- 自定义埋点：action 点击到本地反馈、patch 到 paint、SSE 重连耗时。
- 包体：按路由拆分；重组件（Chart、Command、DataTable、DatePicker）懒加载；Radix 按需引入；图标 tree-shaking。
- 服务端：模板编译缓存命中率、MCP p95、SSE 广播耗时、diff 大小、事件环内存。

### 8.4 安全验收

- 组件类型/属性/action context 全部 zod 校验；未知类型拒绝。
- 富文本只允许白名单 Markdown/HTML，URL 协议白名单；CSP nonce。
- MCP 返回值视为不可信，校验后再写入数据模型。
- 动作鉴权：surface/action 与当前用户权限绑定，不能靠客户端隐藏按钮。
- 限流：每用户/每 surface 的 action 速率限制；`actionId` 长度与格式校验。
- 模板发布权限与审计；外部 Agent 模板默认走“受限 catalog”（无语义 className、无外链脚本）。

---

## 9. 实施路线

### Phase 0：设计系统基线（先让静态页“像”）

- 接入 Tailwind v4 + shadcn token + 字体 + Lucide + Sonner + `tw-animate-css`。
- 搭一个静态 playground：Button/Input/Card/Dialog/Select/Table/Toast/Tabs/Sidebar。
- 产出：明暗主题截图、组件状态矩阵、键盘行为基线。

**退出标准**：静态页与 shadcn 示例肉眼无差；键盘/焦点行为通过。

### Phase 1：shadcn Catalog 替换 basicCatalog

- 为 18 个 basic 类型写 shadcn 皮肤；老模板不改数据即可换肤。
- 建立 `catalogId: "shadcn"` 与 zod props schema；服务端保存时校验。
- 待办示例先跑通：输入、添加、切换、空状态、Toast。

**退出标准**：原 md 的 6 步闭环全部通过，且视觉已是 shadcn 风。

### Phase 2：状态与传输（让交互“丝滑”）

- ServerModel/ViewStore/OptimisticLayer/ActionQueue。
- bootstrap 内嵌快照、SSE seq/revision、`Last-Event-ID` 重放、幂等日志。
- action 注册表替代硬编码；diff 只发变化路径；rAF 合帧。

**退出标准**：点击同帧反馈；弱网/断线不丢状态；重复点击不重复写。

### Phase 3：壳子与导航（让整体“像 SPA”）

- 原生 Sidebar/Topbar/Breadcrumb/Command/Theme；内容 surface。
- 路由预取、View Transitions、滚动恢复、同尺寸骨架。
- 表单/DataTable/Dialog/Sheet/Combobox 等扩展组件。

**退出标准**：切页无闪烁、无布局跳动；⌘K、主题切换、移动端抽屉可用。

### Phase 4：工程化与硬化

- 视觉/交互回归、Web Vitals 埋点、错误上报、限流、CSP、模板发布与回滚。
- MCP 超时/缓存/single-flight；多实例时 Redis Pub/Sub。
- 文档化“新增一个 catalog 组件”的流程（schema → 组件 → story → 测试 → 发布）。

**退出标准**：体验预算达标，回归用例稳定，新增组件有章可循。

---

## 10. 风险与边界

| 风险 | 应对 |
|---|---|
| React/Lit 选型反复 | 先定渲染层再开工；shadcn 的行为层是核心资产，不建议在 Lit 里重造 |
| 数据库模板被当成“万能低代码” | 复杂交互（拖拽画布、富文本、图表联动）做成 catalog 组件，不进模板 DSL |
| 模板/外部 Agent 注入 | 受限 catalog + zod + CSP + 发布审核；不信任任何客户端/外部 UI 定义 |
| SSE 代理缓冲 | 反代关闭缓冲（`X-Accel-Buffering: no`），心跳保活，压缩按需 |
| 事件环内存 | 限制条数/字节数，定期清理；大 surface 直接快照而非无限重放 |
| 多实例顺序 | 单写者分配 seq/revision；广播走 Redis，客户端仍按 surface 去重 |
| 版本升级 | A2UI 版本锁定；catalog schema 版本化；协议 envelope 带 `v`，向后兼容 |
| 动画拖慢交互 | 只动 transform/opacity；不阻塞输入；减少动态效果；列表动画限小数据量 |

### 与原方案的关系

- **保留**：A2UI 消息（`createSurface/updateComponents/updateDataModel/deleteSurface`）、扁平组件 + `root`、`@path` 绑定、SQLite 模板、Hono、MCP、SSE 思路。
- **新增**：shadcn catalog、ViewStore、乐观层、action 注册表、revision/seq、bootstrap 快照、事件环、幂等日志、路由表。
- **替换**：`basicCatalog` 默认皮肤 → shadcn 皮肤；硬编码 action → 数据库注册表；整包推送 → diff/合并；首屏等 SSE → 内嵌快照；整页 surface → 原生壳 + 内容 surface。
- **不改**：数据库仍是唯一模板源；MCP 仍是业务数据边界；A2UI 仍是声明式消息，不引入 RPC 信封。

---

## 附：一句话原则

> **视觉交给 shadcn，手感交给本地状态与乐观更新，正确性交给 revision + 幂等，性能交给细粒度订阅与合帧；数据库只负责“页面怎么组合”，不负责“像素和交互”。**
