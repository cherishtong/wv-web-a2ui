/** Built-in tools and pages: editing pages and switching plugins, exposed like any other plugin. */
import { z } from 'zod';
import { patchOpSchema, type PageDocumentInput } from '../../shared/page';
import type { PageSnapshot } from '../../shared/protocol';
import type { PageRepository } from './pages';
import { defineTool, type ToolContext, type ToolDef } from './plugin';

const pageId = z.string().describe('页面 id，例如 todo.list；用 page__list 查看');

export function pageTools(pages: PageRepository, isLive: (page: PageSnapshot) => boolean): ToolDef[] {
  return [
    defineTool({
      name: 'list',
      title: '列出页面',
      description: '列出所有页面的 id、路由、标题和当前版本号。',
      input: {},
      readOnly: true,
      handler: async (_args, { em }) =>
        (await pages.list(em))
          .filter(isLive)
          .map((page) => ({
            id: page.pageId,
            route: page.document.route,
            title: page.document.title,
            version: page.version,
            locked: Boolean(page.document.locked),
          })),
    }),
    defineTool({
      name: 'get',
      title: '读取页面',
      description: '读取一个页面当前版本的完整 JSON：组件、初始状态、数据来源与动作。',
      input: { pageId },
      readOnly: true,
      handler: async (args, { em }) => (await pages.get(em, args.pageId)) ?? null,
    }),
    defineTool({
      name: 'versions',
      title: '查看页面版本',
      description: '列出页面最近的版本，用于撤销或回滚。',
      input: { pageId },
      readOnly: true,
      handler: (args, { em }) => pages.versions(em, args.pageId),
    }),
    defineTool({
      name: 'patch',
      title: '修改页面',
      description: [
        '修改页面并立即发布为新版本，打开着的浏览器会实时更新。',
        'baseVersion 必须是当前版本号，过期会被拒绝；同一次修改的多个步骤请放进同一个 ops 数组，要么全部生效，要么全部不生效。',
        '只能使用已有的组件类型；className 只能使用页面里已经出现过的 Tailwind 类名，新类名需要重新构建前端才有样式。',
        '不能修改数据来源和动作。',
      ].join(''),
      input: {
        pageId,
        baseVersion: z.number().int().positive().describe('修改所基于的版本号'),
        ops: z.array(patchOpSchema).min(1).max(100),
      },
      example: '把标题改成「今天要做的事」',
      handler: (args, ctx) => pages.patch(ctx, args.pageId, args.baseVersion, args.ops, 'agent'),
      summary: (result) => result.summary,
    }),
    defineTool({
      name: 'rollback',
      title: '回滚页面',
      description: 'previous 撤销最近一次修改；plugin 恢复为插件自带的版本；也可以给出具体版本号。',
      input: { pageId, to: z.union([z.enum(['previous', 'plugin']), z.number().int().positive()]) },
      example: '撤销',
      handler: (args, ctx) => pages.rollback(ctx, args.pageId, args.to, 'agent'),
      summary: (result) => `已切换到版本 ${result.version}`,
    }),
  ];
}

export interface PluginStatus {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
}

/** Not offered to agents: turning features off is the owner's call. */
export function pluginTools(control: {
  list: () => PluginStatus[];
  setEnabled: (id: string, enabled: boolean, ctx: ToolContext) => Promise<void>;
}): ToolDef[] {
  return [
    defineTool({
      name: 'list',
      title: '列出插件',
      description: '列出已安装的插件及其启用状态。',
      input: {},
      readOnly: true,
      agent: false,
      handler: () => control.list(),
    }),
    defineTool({
      name: 'set_enabled',
      title: '启用或停用插件',
      description: '停用后，插件的页面、导航和工具一起消失，数据保留。',
      input: { id: z.string(), enabled: z.boolean() },
      agent: false,
      handler: async (args, ctx) => {
        await control.setEnabled(args.id, args.enabled, ctx);
        return null;
      },
      summary: (_result, args) => `已${args.enabled ? '启用' : '停用'}插件 ${args.id}`,
    }),
  ];
}

export const pluginPage: PageDocumentInput = {
  id: 'plugin.list',
  route: '/plugins',
  title: '插件',
  icon: 'blocks',
  locked: true,
  state: { plugins: [] },
  data: { '/plugins': { tool: 'plugin__list', cache: 'memory' } },
  actions: {
    toggle: {
      tool: 'plugin__set_enabled',
      optimistic: [
        { op: 'update', path: '/plugins', match: { id: { $ctx: 'id' } }, set: { enabled: { $ctx: 'enabled' } } },
      ],
    },
  },
  components: [
    {
      id: 'root',
      component: 'Column',
      gap: 6,
      className: 'mx-auto w-full max-w-3xl px-4 py-10 sm:px-6',
      children: ['heading', 'list'],
    },
    { id: 'heading', component: 'Column', gap: 1, children: ['title', 'lead'] },
    { id: 'title', component: 'Text', text: '插件', variant: 'h1', className: 'text-2xl font-semibold tracking-tight' },
    { id: 'lead', component: 'Text', text: '停用后，页面和工具会一起消失，数据保留。', variant: 'muted' },
    {
      id: 'list',
      component: 'List',
      className: 'flex flex-col gap-3',
      children: { componentId: 'row', path: '/plugins' },
      empty: 'empty',
    },
    { id: 'row', component: 'Card', padding: 'default', children: ['row_body'] },
    {
      id: 'row_body',
      component: 'Row',
      gap: 4,
      align: 'center',
      justify: 'between',
      className: 'w-full',
      children: ['row_text', 'row_switch'],
    },
    { id: 'row_text', component: 'Column', gap: 1, className: 'min-w-0 flex-1', children: ['row_head', 'row_desc'] },
    { id: 'row_head', component: 'Row', gap: 2, align: 'center', children: ['row_name', 'row_version'] },
    { id: 'row_name', component: 'Text', text: { '@path': 'name' }, variant: 'body', className: 'font-medium' },
    { id: 'row_version', component: 'Badge', text: { '@path': 'version' }, variant: 'outline' },
    { id: 'row_desc', component: 'Text', text: { '@path': 'description' }, variant: 'muted' },
    {
      id: 'row_switch',
      component: 'Switch',
      checked: { '@path': 'enabled' },
      ariaLabel: '启用插件',
      action: { event: { name: 'toggle', context: { id: { '@path': 'id' }, enabled: { '@path': 'enabled' } } } },
    },
    {
      id: 'empty',
      component: 'EmptyState',
      icon: 'blocks',
      title: '还没有插件',
      description: '把插件目录放进 plugins/ 后重启服务。',
    },
  ],
};
