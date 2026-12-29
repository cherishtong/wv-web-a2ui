/** Sample data and initial control values for the showcase page. */
export const demoState = {
  heading: '待办事项',
  newTodo: '',
  todos: [],
  ui: {
    pm: 'pnpm',
    role: 'engineer',
    notifications: true,
    budget: 68,
    demoName: '',
    demoEmail: '',
    demoPassword: '',
    remember: true,
    twoFactor: true,
    publicProfile: false,
    autoPublish: false,
    tabDemo: 'overview',
    codeTab: 'template',
    base: 'zinc',
    accent: 'violet',
    radius: 0.625,
    newsletter: '',
  },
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
