/**
 * MCP capability catalog for the live A2UI surface.
 *
 * `GET /api/mcp` returns this catalog for the chat panel, while `POST /api/mcp`
 * speaks a small JSON-RPC 2.0 subset (initialize / tools/list / tools/call /
 * resources/list / resources/read) so external MCP-style clients can discover
 * the same data and edit tools.
 */
import type { SurfaceHub } from '../runtime/hub';
import type { WireComponent } from '../templates/builder';
import type {
  ChatOperationType,
  McpCatalogResponse,
  McpDataResource,
  McpDataSource,
  McpEditableText,
  McpToolDescriptor,
} from '../../shared/chat';
import {
  SECTION_META,
  SECTION_ORDER,
  UI_ACCENT_VALUES,
  UI_BASE_VALUES,
  UI_DEFAULTS,
  type SectionId,
} from '../../shared/surface';
import { getPlannerInfo } from '../chat/llm';
import { toolCallToOperation } from '../chat/operations';

export const MCP_SERVER_INFO = {
  name: 'a2ui-surface-hub',
  version: '1.0.0',
  protocolVersion: '2024-11-05',
  transport: 'http+jsonrpc',
  rpcEndpoint: '/api/mcp',
} as const;

function valueType(value: unknown): string {
  if (Array.isArray(value)) return `array[${value.length}]`;
  if (value === null) return 'null';
  return typeof value;
}

function getAtPath(data: unknown, path: string): unknown {
  if (!path || path === '/') return data;
  let current: any = data;
  for (const segment of path.replace(/^\/+/, '').split('/')) {
    if (current == null) return undefined;
    current = current[segment];
  }
  return current;
}

function buildParentMap(components: WireComponent[]): Map<string, string> {
  const parents = new Map<string, string>();
  const visit = (ownerId: string, token: unknown) => {
    if (typeof token === 'string') {
      if (!parents.has(token)) parents.set(token, ownerId);
      return;
    }
    if (Array.isArray(token)) {
      for (const item of token) visit(ownerId, item);
      return;
    }
    if (token && typeof token === 'object') {
      const componentId = (token as { componentId?: unknown }).componentId;
      if (typeof componentId === 'string') visit(ownerId, componentId);
    }
  };
  for (const node of components) {
    if (node.id === 'root') continue;
    if (node.children !== undefined) visit(node.id, node.children);
    if (node.empty !== undefined) visit(node.id, node.empty);
  }
  return parents;
}

export function collectEditableTexts(components: WireComponent[]): McpEditableText[] {
  const parents = buildParentMap(components);
  const byId = new Map(components.map((node) => [node.id, node]));
  const sectionTitleCache = new Map<string, string | undefined>();
  const sectionTitleFor = (nodeId: string): string | undefined => {
    if (sectionTitleCache.has(nodeId)) return sectionTitleCache.get(nodeId);
    let current: string | undefined = nodeId;
    let sectionId: string | undefined;
    const guard = new Set<string>();
    while (current && !guard.has(current)) {
      guard.add(current);
      const parent = parents.get(current);
      if (!parent) break;
      if (parent === 'root') {
        sectionId = current;
        break;
      }
      current = parent;
    }
    const meta = SECTION_META.find((item) => item.id === sectionId);
    const title = meta?.title ?? sectionId;
    sectionTitleCache.set(nodeId, title);
    return title;
  };

  const result: McpEditableText[] = [];
  for (const node of components) {
    if (!byId.has(node.id)) continue;
    if (node.id === 'root') continue;
    let field: 'text' | 'label' | null = null;
    if (typeof node.text === 'string') field = 'text';
    else if (typeof node.label === 'string') field = 'label';
    if (!field) continue;
    const text = node[field] as string;
    if (!text.trim()) continue;
    result.push({
      nodeId: node.id,
      component: node.component,
      field,
      text,
      section: sectionTitleFor(node.id),
    });
  }
  return result;
}

function buildSections(components: WireComponent[]) {
  const root = components.find((node) => node.id === 'root');
  const visible = new Set(
    Array.isArray(root?.children)
      ? (root.children as unknown[]).filter((child): child is string => typeof child === 'string')
      : [],
  );
  return SECTION_ORDER.map((sectionId, canonicalIndex) => ({
    sectionId,
    title: SECTION_META.find((item) => item.id === sectionId)?.title ?? sectionId,
    visible: visible.has(sectionId),
    order: visible.has(sectionId) ? [...visible].indexOf(sectionId) : null,
    canonicalIndex,
  }));
}

function dataResource(
  surfaceId: string,
  path: string,
  title: string,
  value: unknown,
  options: {
    description?: string;
    schemaNote?: string;
    editable?: boolean;
    editableVia?: ChatOperationType[];
  } = {},
): McpDataResource {
  return {
    uri: `a2ui://surfaces/${surfaceId}/${path.replace(/^\/+/, '').replace(/^@/, '')}`,
    path,
    title,
    ...(options.description ? { description: options.description } : {}),
    mimeType: 'application/json',
    valueType: valueType(value),
    ...(options.schemaNote ? { schemaNote: options.schemaNote } : {}),
    value,
    editable: options.editable ?? false,
    editableVia: options.editableVia ?? [],
  };
}

export function buildMcpTools(): McpToolDescriptor[] {
  const sectionIds = [...SECTION_ORDER];
  return [
    {
      name: 'edit_text',
      title: '修改页面文案',
      description:
        '修改模板中某个节点的静态文本（Text.text）或标签（Button/Link/Badge.label）。nodeId 可在「可编辑文案节点」或 /@template/editable-texts 资源中查找。',
      inputSchema: {
        type: 'object',
        properties: {
          nodeId: { type: 'string', description: '模板组件节点 ID，例如 hero_title' },
          text: { type: 'string', description: '新的完整文案（1–2000 字）' },
        },
        required: ['nodeId', 'text'],
        additionalProperties: false,
      },
      samplePrompt: '把 hero_title 的文案改成「把想法装进数据库。」',
    },
    {
      name: 'set_ui_state',
      title: '设置 UI 状态 / 主题令牌',
      description: `写入 /ui/* 状态并实时重新渲染绑定组件。/ui/accent 可选 ${UI_ACCENT_VALUES.join(' / ')}；/ui/base 可选 ${UI_BASE_VALUES.join(' / ')}；/ui/radius 为 0–1.5 的 rem 数值；也支持其他 UI 状态键（role、tabDemo、notifications 等）。`,
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '状态路径，例如 /ui/accent、/ui/base、/ui/radius' },
          value: {
            type: ['string', 'number', 'boolean'],
            description: '新值，必须符合该路径的类型与枚举约束',
          },
        },
        required: ['path', 'value'],
        additionalProperties: false,
      },
      samplePrompt: '把强调色换成 emerald',
    },
    {
      name: 'set_section_visible',
      title: '显示 / 隐藏区块',
      description: '在页面根节点 root.children 中显示或隐藏一个顶层区块，保持模板节点数据不丢失。',
      inputSchema: {
        type: 'object',
        properties: {
          sectionId: { type: 'string', enum: sectionIds, description: '顶层区块 ID' },
          visible: { type: 'boolean', description: 'true 显示，false 隐藏' },
        },
        required: ['sectionId', 'visible'],
        additionalProperties: false,
      },
      samplePrompt: '隐藏图表区块',
    },
    {
      name: 'move_section',
      title: '调整区块顺序',
      description: '把一个已显示的顶层区块移动到另一个区块之前或之后。',
      inputSchema: {
        type: 'object',
        properties: {
          sectionId: { type: 'string', enum: sectionIds, description: '要移动的区块 ID' },
          before: { type: 'string', enum: sectionIds, description: '移动到该区块之前' },
          after: { type: 'string', enum: sectionIds, description: '移动到该区块之后' },
        },
        required: ['sectionId'],
        additionalProperties: false,
      },
      samplePrompt: '把主题工坊移到图表前面',
    },
    {
      name: 'add_todo',
      title: '添加待办',
      description: '向 SQLite 待办表插入一条待办，并通过 SSE 更新 /todos 与页面中的实时待办列表。',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '待办内容（1–200 字）' },
        },
        required: ['title'],
        additionalProperties: false,
      },
      samplePrompt: '添加待办：验证 MCP 能力面板',
    },
    {
      name: 'set_todo_done',
      title: '设置待办完成状态',
      description: '按待办 id 或标题匹配一条待办，并设置其完成状态。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '待办 ID（与 title 二选一）' },
          title: { type: 'string', description: '待办标题或标题片段（与 id 二选一）' },
          done: { type: 'boolean', description: 'true 完成，false 恢复未完成' },
        },
        required: ['done'],
        additionalProperties: false,
      },
      samplePrompt: '把待办「阅读 A2UI v1.0 协议与消息格式」标记为未完成',
    },
    {
      name: 'delete_todo',
      title: '删除待办',
      description: '按待办 id 或标题匹配并删除一条待办。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '待办 ID（与 title 二选一）' },
          title: { type: 'string', description: '待办标题或标题片段（与 id 二选一）' },
        },
        additionalProperties: false,
      },
      samplePrompt: '删除待办：清理临时任务',
      destructive: true,
    },
    {
      name: 'reset_template',
      title: '重置页面模板',
      description: '用代码中的原始模板重新写入 SQLite，恢复默认文案、区块可见性、顺序与 /ui/* 状态（主题令牌、表单状态）。',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      samplePrompt: '重置页面模板',
      destructive: true,
    },
  ];
}

export function buildMcpCatalog(
  hub: SurfaceHub,
  surfaceId: string,
): McpCatalogResponse | undefined {
  const context = hub.getSurfaceContext(surfaceId);
  if (!context) return undefined;
  const { data, components } = context;
  const editableTexts = collectEditableTexts(components);
  const sections = buildSections(components);
  const ui = ((data.ui as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>;

  const uiResources: McpDataResource[] = Object.entries(UI_DEFAULTS).map(([key, fallback]) => {
    const value = ui[key] ?? fallback;
    let schemaNote: string | undefined;
    if (key === 'accent') schemaNote = `enum: ${UI_ACCENT_VALUES.join(' | ')}`;
    else if (key === 'base') schemaNote = `enum: ${UI_BASE_VALUES.join(' | ')}`;
    else if (key === 'radius') schemaNote = 'number 0–1.5（单位 rem）';
    else schemaNote = typeof fallback;
    return dataResource(surfaceId, `/ui/${key}`, `ui.${key}`, value, {
      description:
        key === 'accent'
          ? '强调色令牌，驱动 ColorSwatches 与 ThemePreview --tp-primary'
          : key === 'base'
            ? '基础中性色令牌，驱动基础色 Select 与 ThemePreview --tp-bg/--tp-fg'
            : key === 'radius'
              ? '全局圆角半径（rem），驱动 Slider 与 ThemePreview --tp-radius'
              : `客户端 UI 状态 /ui/${key}`,
      schemaNote,
      editable: true,
      editableVia: ['set_ui_state'],
    });
  });

  const demoData = (data.demo as Record<string, unknown> | undefined) ?? {};
  const charts = (demoData.charts as Record<string, unknown> | undefined) ?? {};
  const demoChartResources: McpDataResource[] = [
    ['/demo/charts/traffic', '流量趋势 traffic', charts.traffic],
    ['/demo/charts/trafficSeries', '流量趋势系列 trafficSeries', charts.trafficSeries],
    ['/demo/charts/sources', '流量来源 sources', charts.sources],
    ['/demo/charts/months', '设备月度数据 months', charts.months],
    ['/demo/charts/monthSeries', '设备月度系列 monthSeries', charts.monthSeries],
    ['/demo/charts/components', '组件使用分布 components', charts.components],
    ['/demo/charts/latency', '延迟趋势 latency', charts.latency],
    ['/demo/charts/latencySeries', '延迟趋势系列 latencySeries', charts.latencySeries],
    ['/demo/spark', '迷你趋势 spark', demoData.spark],
  ].map(([path, title, value]) =>
    dataResource(surfaceId, path as string, title as string, value, {
      description: '图表组件的示例数据，可用于组合新的 AreaChart / BarChart / DonutChart / Sparkline',
    }),
  );

  const demoContentResources: McpDataResource[] = [
    ['/demo/regions', '地区占比 regions', demoData.regions],
    ['/demo/tableColumns', '表格列定义 tableColumns', demoData.tableColumns],
    ['/demo/tableRows', '表格行 tableRows', demoData.tableRows],
    ['/demo/activities', '团队动态 activities', demoData.activities],
    ['/demo/faq', '常见问题 faq', demoData.faq],
    ['/demo/code', '协议代码示例 code', demoData.code],
    ['/demo/baseOptions', '基础色选项 baseOptions', demoData.baseOptions],
    ['/demo/accentOptions', '强调色选项 accentOptions', demoData.accentOptions],
    ['/demo/roleOptions', '角色选项 roleOptions', demoData.roleOptions],
  ].map(([path, title, value]) =>
    dataResource(surfaceId, path as string, title as string, value, {
      description: '页面中由模板绑定的演示数据，可用于组合表格、列表、问答与选择控件',
    }),
  );

  const dataSources: McpDataSource[] = [
    {
      id: 'todos',
      title: '待办事项 /todos',
      description: '服务端权威数据；支持通过 add_todo / set_todo_done / delete_todo 修改，并经 SSE updateDataModel 推送。',
      resources: [
        dataResource(surfaceId, '/todos', '待办列表', data.todos, {
          description: '实时待办列表，与仪表盘中的 todo_row 模板列表绑定',
          schemaNote: 'Array<{ id: string; title: string; done: boolean }>',
          editable: true,
          editableVia: ['add_todo', 'set_todo_done', 'delete_todo'],
        }),
      ],
    },
    {
      id: 'ui_state',
      title: 'UI 状态与主题令牌 /ui/*',
      description: '通过 set_ui_state 写入，SSE updateDataModel 实时驱动 ThemePreview、Tabs、Switch、表单与圆角。',
      resources: uiResources,
    },
    {
      id: 'template_layout',
      title: '页面模板布局',
      description: '顶层区块顺序与可见性，通过 set_section_visible / move_section 修改。',
      resources: [
        dataResource(surfaceId, '/@template/sections', '页面区块列表', sections, {
          description: 'root.children 中的顶层区块及显示顺序',
          schemaNote: 'Array<{ sectionId, title, visible, order, canonicalIndex }>',
          editable: true,
          editableVia: ['set_section_visible', 'move_section'],
        }),
      ],
    },
    {
      id: 'template_texts',
      title: '可编辑文案节点',
      description: '模板中所有静态 Text.text 与 Button/Link/Badge.label，可通过 edit_text 修改。',
      resources: [
        dataResource(surfaceId, '/@template/editable-texts', '可编辑文案节点', editableTexts, {
          description: '节点 ID、所属区块与当前文案',
          schemaNote: 'Array<{ nodeId, component, field, text, section }>',
          editable: true,
          editableVia: ['edit_text'],
        }),
      ],
    },
    {
      id: 'demo_charts',
      title: '图表示例数据 /demo/charts & /demo/spark',
      description: '只读示例数据，可用于组装新的图表组件。',
      resources: demoChartResources,
    },
    {
      id: 'demo_content',
      title: '内容与选项数据 /demo/*',
      description: '只读演示数据：表格、地区、动态、FAQ、代码与表单选项。',
      resources: demoContentResources,
    },
  ];

  return {
    ok: true,
    server: { ...MCP_SERVER_INFO },
    surface: {
      surfaceId: context.surfaceId,
      route: context.route,
      revision: context.revision,
      seq: context.seq,
    },
    planner: getPlannerInfo(),
    dataSources,
    tools: buildMcpTools(),
    editableTexts,
  };
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

function rpcResult(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

/** Minimal JSON-RPC 2.0 MCP handler (tools + resources). */
export function handleMcpRpc(
  hub: SurfaceHub,
  payload: unknown,
  querySurface?: string,
  options: { source?: string } = {},
): { status: number; body: JsonRpcResponse | null } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { status: 400, body: rpcError(null, -32600, 'Invalid Request') };
  }
  const request = payload as Record<string, any>;
  const id = typeof request.id === 'string' || typeof request.id === 'number' ? request.id : null;
  const method = typeof request.method === 'string' ? request.method : '';
  if (!method) return { status: 400, body: rpcError(id, -32600, 'Invalid Request: missing method') };
  const params =
    request.params && typeof request.params === 'object' && !Array.isArray(request.params)
      ? (request.params as Record<string, any>)
      : {};

  if (method === 'notifications/initialized') {
    return { status: 202, body: null };
  }

  if (method === 'initialize') {
    return {
      status: 200,
      body: rpcResult(id, {
        protocolVersion:
          typeof params.protocolVersion === 'string'
            ? params.protocolVersion
            : MCP_SERVER_INFO.protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: { name: MCP_SERVER_INFO.name, version: MCP_SERVER_INFO.version },
      }),
    };
  }

  if (method === 'ping') {
    return { status: 200, body: rpcResult(id, {}) };
  }

  const surfaceId =
    typeof params.surfaceId === 'string'
      ? params.surfaceId
      : querySurface || 'todo_list';

  if (method === 'tools/call') {
    if (!hub.getSurfaceContext(surfaceId)) {
      return { status: 404, body: rpcError(id, -32004, `页面不存在：${surfaceId}`) };
    }
    const name = typeof params.name === 'string' ? params.name : '';
    let args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    if (args && typeof args === 'object' && 'surfaceId' in args) {
      const copy = { ...args };
      delete copy.surfaceId;
      args = copy;
    }
    const parsed = toolCallToOperation(name, args);
    if (!parsed.ok) return { status: 200, body: rpcError(id, -32602, parsed.error) };
    const result = hub.applyChatOperations(surfaceId, [parsed.operation], options.source ?? 'mcp');
    const changedText = result.applied.map((item) => item.summary).join('；');
    const errorText = result.errors.join('；');
    const text = errorText
      ? changedText
        ? `${changedText}；未执行：${errorText}`
        : errorText
      : changedText || '未产生变更';
    return {
      status: 200,
      body: rpcResult(id, {
        content: [{ type: 'text', text }],
        structuredContent: {
          surfaceId,
          applied: result.applied,
          errors: result.errors,
          revision: result.revision,
          seq: result.seq,
          changed: result.changed,
        },
        isError: result.applied.length === 0 && result.errors.length > 0,
      }),
    };
  }

  const catalog = buildMcpCatalog(hub, surfaceId);
  if (!catalog) {
    return { status: 404, body: rpcError(id, -32004, `页面不存在：${surfaceId}`) };
  }

  if (method === 'tools/list') {
    return {
      status: 200,
      body: rpcResult(id, {
        tools: catalog.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: {
            title: tool.title,
            readOnlyHint: false,
            destructiveHint: Boolean(tool.destructive),
          },
        })),
      }),
    };
  }

  if (method === 'resources/list') {
    return {
      status: 200,
      body: rpcResult(id, {
        resources: catalog.dataSources.flatMap((source) =>
          source.resources.map((resource) => ({
            uri: resource.uri,
            name: resource.title,
            description: resource.description ?? source.description,
            mimeType: resource.mimeType,
          })),
        ),
      }),
    };
  }

  if (method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri : '';
    const resource = catalog.dataSources
      .flatMap((source) => source.resources)
      .find((item) => item.uri === uri);
    if (!resource) {
      return { status: 200, body: rpcError(id, -32602, `未知的资源 URI：${uri || '(空)'}`) };
    }
    return {
      status: 200,
      body: rpcResult(id, {
        contents: [
          {
            uri: resource.uri,
            mimeType: resource.mimeType,
            text: JSON.stringify(resource.value),
          },
        ],
      }),
    };
  }

  return { status: 200, body: rpcError(id, -32601, `Method not found: ${method}`) };
}
