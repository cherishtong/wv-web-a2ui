/** The component showcase, assembled from the section builders under `templates/`. */
import type { PageDocumentInput } from '../../shared/page';
import { demoState } from './state';
import { TemplateBuilder } from './templates/builder';
import { buildBlocks } from './templates/sections/blocks';
import { buildCharts } from './templates/sections/charts';
import { buildComponents } from './templates/sections/components';
import { buildCtaFooter } from './templates/sections/cta-footer';
import { buildDashboard } from './templates/sections/dashboard';
import { buildHero } from './templates/sections/hero';
import { buildProtocol } from './templates/sections/protocol';
import { buildThemes } from './templates/sections/themes';

function buildComponentsTree() {
  const b = new TemplateBuilder();
  const sections = [
    buildHero(b),
    buildDashboard(b),
    buildComponents(b),
    buildBlocks(b),
    buildCharts(b),
    buildThemes(b),
    buildProtocol(b),
  ];
  const { cta, footer } = buildCtaFooter(b);
  b.col('root', [...sections, cta, footer], { gap: 0, className: 'flex w-full flex-col' });
  return b.all();
}

export const demoPage: PageDocumentInput = {
  id: 'demo.showcase',
  route: '/demo',
  title: '组件示例',
  icon: 'layout-dashboard',
  components: buildComponentsTree(),
  state: demoState,
  data: { '/todos': { tool: 'todo__list' } },
  actions: {
    add_todo: {
      tool: 'todo__add',
      generate: ['id'],
      validate: { title: { required: '请输入待办内容', maxLength: 200 } },
      optimistic: [
        { op: 'append', path: '/todos', value: { id: { $ctx: 'id' }, title: { $ctx: 'title' }, done: false } },
        { op: 'set', path: '/newTodo', value: '' },
      ],
    },
    set_todo_done: {
      tool: 'todo__set_done',
      optimistic: [{ op: 'update', path: '/todos', match: { id: { $ctx: 'id' } }, set: { done: { $ctx: 'done' } } }],
    },
    delete_todo: {
      tool: 'todo__remove',
      optimistic: [{ op: 'remove', path: '/todos', match: { id: { $ctx: 'id' } } }],
    },
  },
  anchors: [
    { label: '组件目录', hint: '按钮、表单、标签页与提示', hash: '#components' },
    { label: '区块模板', hint: '登录、定价与系统状态', hash: '#blocks' },
    { label: '数据图表', hint: '面积图、柱状图与环形图', hash: '#charts' },
    { label: '主题工坊', hint: '实时调整颜色与圆角', hash: '#themes' },
    { label: '协议与源码', hint: '页面模板与同步', hash: '#protocol' },
  ],
  aliases: {
    hero_title: ['主标题', '标题', '首屏标题'],
    hero_lead: ['副标题', '首屏描述'],
    hero_section: ['首屏', 'hero'],
    dashboard_section: ['仪表盘', '实时仪表盘'],
    components_section: ['组件目录', '组件'],
    blocks_section: ['区块模板'],
    charts_section: ['数据图表', '图表'],
    themes_section: ['主题工坊', '主题'],
    protocol_section: ['协议与源码', '协议'],
    cta_section: ['行动号召', 'cta'],
    site_footer: ['页脚'],
  },
};
