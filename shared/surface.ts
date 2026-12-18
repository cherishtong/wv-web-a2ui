/**
 * Shared surface metadata: UI state defaults, editable sections and the accent /
 * base palettes used by chat edits and the MCP capability catalog.
 */

export type UiPrimitive = string | number | boolean;

/** Canonical default values for `/ui/*` (merged with persisted overrides). */
export const UI_DEFAULTS: Record<string, UiPrimitive> = {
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
};

export const UI_BASE_VALUES = ['zinc', 'slate', 'stone', 'neutral'] as const;
export const UI_ACCENT_VALUES = ['zinc', 'violet', 'blue', 'emerald', 'rose', 'orange'] as const;
export type UiBase = (typeof UI_BASE_VALUES)[number];
export type UiAccent = (typeof UI_ACCENT_VALUES)[number];

/** Top-level page sections, in their canonical default order. */
export const SECTION_ORDER = [
  'hero_section',
  'dashboard_section',
  'components_section',
  'blocks_section',
  'charts_section',
  'themes_section',
  'protocol_section',
  'cta_section',
  'site_footer',
] as const;

export type SectionId = (typeof SECTION_ORDER)[number];

export interface SectionMeta {
  id: SectionId;
  title: string;
  description: string;
  /** Phrases the local planner (and UI hints) accept for this section. */
  aliases: string[];
}

export const SECTION_META: SectionMeta[] = [
  {
    id: 'hero_section',
    title: '首屏 Hero',
    description: '公告胶囊、主标题、副标题、CTA 与包管理器命令',
    aliases: ['hero', 'hero区', '首屏', '首屏区', '英雄区', '英雄', '主视觉'],
  },
  {
    id: 'dashboard_section',
    title: '实时仪表盘',
    description: '浏览器外壳、侧边栏、统计卡、图表、实时待办与数据表格',
    aliases: ['dashboard', '仪表盘', '实时仪表盘', '待办预览', '数据面板'],
  },
  {
    id: 'components_section',
    title: '组件目录',
    description: '表单控件、标签页、提示与基础组件的 bento 展示',
    aliases: ['components', '组件目录', '组件区', '组件展示', '组件模板', '组件', 'bento'],
  },
  {
    id: 'blocks_section',
    title: '区块模板',
    description: '登录、定价与系统状态等业务区块',
    aliases: ['blocks', '区块模板', '区块区', '业务区块', '区块'],
  },
  {
    id: 'charts_section',
    title: '数据图表',
    description: '面积图、柱状图、环形图与迷你趋势图',
    aliases: ['charts', '数据图表', '图表区', '图表'],
  },
  {
    id: 'themes_section',
    title: '主题工坊',
    description: '基础色、强调色与圆角控件，驱动实时 ThemePreview',
    aliases: ['themes', '主题工坊', '主题区', '主题'],
  },
  {
    id: 'protocol_section',
    title: '协议与源码',
    description: 'A2UI 协议卡、代码标签页与 FAQ',
    aliases: ['protocol', '协议文档', '协议区', '协议'],
  },
  {
    id: 'cta_section',
    title: '行动号召 CTA',
    description: '底部深色行动横幅',
    aliases: ['cta', '行动号召', '行动区', '号召区', '行动横幅'],
  },
  {
    id: 'site_footer',
    title: '页脚',
    description: '站点链接、社交入口与版权状态',
    aliases: ['footer', '页脚', '页尾', '底部'],
  },
];

export function isSectionId(value: string): value is SectionId {
  return (SECTION_ORDER as readonly string[]).includes(value);
}

export function sectionMeta(id: string): SectionMeta | undefined {
  return SECTION_META.find((section) => section.id === id);
}
