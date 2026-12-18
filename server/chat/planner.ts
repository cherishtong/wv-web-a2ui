/**
 * Natural-language planning for the chat editor.
 *
 * `runLlmAgent` drives an OpenAI-compatible model with real MCP tool calling:
 * MCP `tools/list` is exposed to the model as function tools and each
 * `tool_calls` item is executed through MCP `tools/call`, so every edit is
 * applied to SQLite + broadcast over SSE immediately. `planLocalEdit` is the
 * deterministic fallback used when no LLM is configured or the call fails.
 */
import type {
  AppliedOperation,
  ChatMessageRecord,
  ChatOperation,
  ChatToolCallRecord,
  McpCatalogResponse,
} from '../../shared/chat';
import {
  SECTION_META,
  SECTION_ORDER,
  UI_ACCENT_VALUES,
  UI_BASE_VALUES,
  UI_DEFAULTS,
  type SectionId,
  type UiPrimitive,
} from '../../shared/surface';
import type { SurfaceHub } from '../runtime/hub';
import { getLlmConfig, requestChatCompletion } from './llm';
import { callMcpTool, listMcpTools } from './mcp-client';
import { parseOperations, toolCallToOperation } from './operations';

export interface PlannedEdit {
  reply: string;
  operations: ChatOperation[];
  validationErrors?: string[];
  source: 'local' | 'llm';
}

function truncate(text: string, max = 36): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchingQuote(open: string, close: string): boolean {
  return (
    (open === '「' && close === '」') ||
    (open === '『' && close === '』') ||
    (open === '“' && close === '”') ||
    open === '"' ||
    open === "'" ||
    open === '`'
  );
}

/** Strip one layer of wrapping quotes (and trailing instruction punctuation). */
function cleanText(raw: string): string {
  let s = raw.trim();
  const outer = s.match(/^([「『“"'`])([\s\S]*)([」』”"'`])[。.!！]?$/u);
  if (outer && matchingQuote(outer[1], outer[3])) return outer[2].trim();
  if (/^[「『“"'`]/u.test(s)) {
    s = s.replace(/^[「『“"'`]+\s*/u, '').replace(/\s*[」』”"'`]+$/u, '');
  }
  return s.trim();
}

function stripWrappingQuotes(raw: string): string {
  const s = raw.trim();
  const outer = s.match(/^([「『“"'`])([\s\S]*)([」』”"'`])[。.!！]?$/u);
  if (outer && matchingQuote(outer[1], outer[3])) return outer[2].trim();
  return s.replace(/^[「『“"'`]+\s*/u, '').replace(/\s*[」』”"'`]+$/u, '').trim();
}

const ACCENT_WORDS: Array<[RegExp, string]> = [
  [/(?:violet|紫罗兰|紫色|紫)/i, 'violet'],
  [/(?:emerald|祖母绿|翠绿|绿色|绿)/i, 'emerald'],
  [/(?:rose|玫瑰|玫红|粉红|粉色|红)/i, 'rose'],
  [/(?:orange|橙色|橘色|橘|橙)/i, 'orange'],
  [/(?:blue|蓝色|蓝)/i, 'blue'],
  [/(?:zinc|锌|灰色|灰)/i, 'zinc'],
];

const BASE_WORDS: Array<[RegExp, string]> = [
  [/(?:zinc|锌|灰色|灰)/i, 'zinc'],
  [/(?:slate|石板|板岩)/i, 'slate'],
  [/(?:stone|石头|岩石|石)/i, 'stone'],
  [/(?:neutral|中性)/i, 'neutral'],
];

function matchWord(words: Array<[RegExp, string]>, raw: string): string | undefined {
  for (const [pattern, value] of words) {
    if (pattern.test(raw)) return value;
  }
  return undefined;
}

const TEXT_ID_ALIASES: Array<{ aliases: string[]; nodeId: string }> = [
  {
    aliases: ['页面主标题', '主标题', '大标题', '首屏标题', '页面标题', 'hero标题', 'hero title', '标题'],
    nodeId: 'hero_title',
  },
  {
    aliases: ['首屏描述', '首屏副标题', '副标题', '首屏文案', 'hero描述', 'hero subtitle', 'hero lead'],
    nodeId: 'hero_lead',
  },
  {
    aliases: ['cta标题', '行动标题', '号召标题', 'cta title'],
    nodeId: 'cta_title',
  },
  {
    aliases: ['cta描述', '行动描述', '号召描述', 'cta lead'],
    nodeId: 'cta_lead',
  },
];

const ALIAS_TO_SECTION = new Map<string, SectionId>();
for (const meta of SECTION_META) {
  for (const alias of meta.aliases) {
    ALIAS_TO_SECTION.set(alias.toLowerCase(), meta.id);
  }
}
const SECTION_ALIAS_PATTERN = [...ALIAS_TO_SECTION.keys()]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');

function sectionFromAlias(alias: string | undefined): SectionId | undefined {
  if (!alias) return undefined;
  return ALIAS_TO_SECTION.get(alias.toLowerCase());
}

function findTodoByTitle(
  todos: Array<{ id: string; title: string; done: boolean }>,
  rawTitle: string,
) {
  const title = stripWrappingQuotes(rawTitle);
  if (!title) return undefined;
  const lower = title.toLowerCase();
  return (
    todos.find((todo) => todo.title === title) ??
    todos.find((todo) => todo.title.includes(title)) ??
    todos.find((todo) => todo.title.toLowerCase().includes(lower)) ??
    todos.find((todo) => todo.id === title)
  );
}

function localHelpReply(): string {
  return [
    '我可以直接修改当前页面，但还没识别出这条指令。可以试试：',
    '• 「把 hero_title 的文案改成『把想法装进数据库。』」',
    '• 「把强调色换成 emerald」或「把圆角改为 0.75rem」',
    '• 「隐藏图表区块」或「把主题工坊移到图表前面」',
    '• 「添加待办：检查 MCP 能力」或「完成待办：写测试」',
    '也可以切到「MCP 数据与能力」标签查看所有可编辑节点、数据路径和工具示例。',
  ].join('\n');
}

export function describeOperationsForReply(operations: ChatOperation[]): string {
  const summaries = operations.map((op) => {
    switch (op.type) {
      case 'edit_text':
        return `修改「${op.nodeId}」的文案为「${truncate(op.text)}」`;
      case 'set_ui_state':
        return `把 ${op.path} 设为 ${JSON.stringify(op.value)}`;
      case 'set_section_visible':
        return `${op.visible ? '显示' : '隐藏'}区块「${op.sectionId}」`;
      case 'move_section':
        return `把区块「${op.sectionId}」移到「${op.before ?? op.after}」${op.before ? '之前' : '之后'}`;
      case 'add_todo':
        return `添加待办「${truncate(op.title)}」`;
      case 'set_todo_done':
        return `${op.done ? '完成' : '恢复'}待办「${truncate(op.title ?? op.id ?? '')}」`;
      case 'delete_todo':
        return `删除待办「${truncate(op.title ?? op.id ?? '')}」`;
      case 'reset_template':
        return '重置页面模板';
    }
  });
  return `已${summaries.join('；')}。`;
}

/** Deterministic Chinese/English instruction parser used when no LLM is available. */
export function planLocalEdit(message: string, catalog: McpCatalogResponse): PlannedEdit {
  const text = message.trim();
  const editableById = new Map(catalog.editableTexts.map((item) => [item.nodeId, item]));
  const data = (catalog.dataSources.find((source) => source.id === 'todos')?.resources[0]
    ?.value ?? []) as Array<{ id: string; title: string; done: boolean }>;
  const todos = Array.isArray(data) ? data : [];
  const fail = (reply: string): PlannedEdit => ({ reply, operations: [], source: 'local' });

  if (!text) return fail('请输入要如何修改页面。');

  // ---- reset template ----
  if (
    /^(?:请|帮我)?\s*(?:重置|恢复默认|还原|reset|restore)(?:\s*(?:整个)?(?:页面|模板|页面模板|template|page))*\s*$/i.test(
      text,
    ) &&
    /(?:重置|恢复|还原|reset|restore)/i.test(text)
  ) {
    return {
      reply: '已重置页面模板为默认版本（文案、区块顺序与主题/UI 状态）。',
      operations: [{ type: 'reset_template' }],
      source: 'local',
    };
  }

  // ---- edit text by explicit node id ----
  const idPatterns: RegExp[] = [
    /^(?:请|帮我)?\s*(?:把|将)?\s*(?:节点|组件|文案|文本)?\s*[`"'「]?([a-z][a-z0-9_]{2,})[`"'」]?\s*(?:的)?\s*(?:文案|文本|内容|标题|文字)?\s*(?:改为|改成|换成|设为|变成|更新为|替换为|->|=>)\s*([\s\S]+)$/i,
    /^(?:please\s+)?(?:change|set|update|edit)\s+(?:the\s+)?(?:text\s+)?(?:of\s+)?([a-z][a-z0-9_]{2,})\s+(?:to|=|as)\s+([\s\S]+)$/i,
  ];
  for (const pattern of idPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const nodeId = match[1];
    const editable = editableById.get(nodeId);
    if (!editable) continue;
    const nextText = cleanText(match[2]);
    if (!nextText) return fail(`「${nodeId}」的新文案不能为空。`);
    if (nextText.length > 2000) return fail('文案不能超过 2000 个字符。');
    return {
      reply: `已把「${nodeId}」的${editable.field === 'label' ? '标签' : '文案'}改为「${truncate(nextText)}」。`,
      operations: [{ type: 'edit_text', nodeId, text: nextText }],
      source: 'local',
    };
  }

  // ---- edit text by Chinese alias ----
  const aliasPattern = TEXT_ID_ALIASES.flatMap((entry) => entry.aliases)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  const aliasRe = new RegExp(
    `^(?:请|帮我)?\\s*(?:把|将)?\\s*(${aliasPattern})\\s*(?:的)?\\s*(?:文案|文本|内容|标题|文字)?\\s*(?:改为|改成|换成|设为|变成|更新为|替换为)\\s*([\\s\\S]+)$`,
    'i',
  );
  const aliasMatch = text.match(aliasRe);
  if (aliasMatch) {
    const alias = aliasMatch[1].toLowerCase();
    const entry = TEXT_ID_ALIASES.find((item) =>
      item.aliases.some((candidate) => candidate.toLowerCase() === alias),
    );
    if (entry) {
      const editable = editableById.get(entry.nodeId);
      if (!editable) return fail(`节点「${entry.nodeId}」没有可编辑的静态文案。`);
      const nextText = cleanText(aliasMatch[2]);
      if (!nextText) return fail(`「${entry.nodeId}」的新文案不能为空。`);
      if (nextText.length > 2000) return fail('文案不能超过 2000 个字符。');
      return {
        reply: `已把「${aliasMatch[1]}」（${entry.nodeId}）的文案改为「${truncate(nextText)}」。`,
        operations: [{ type: 'edit_text', nodeId: entry.nodeId, text: nextText }],
        source: 'local',
      };
    }
  }

  // ---- edit text by replacing a quoted snippet ----
  const replaceMatch = text.match(
    /^(?:请|帮我)?\s*(?:把|将)?\s*(?:页面(?:上|里)?(?:的)?)?\s*[「『“"'`]([\s\S]+?)[」』”"'`]\s*(?:这(?:段|些)?(?:文案|文字|内容|标题)?\s*)?(?:改为|改成|换成|替换为|变成)\s*[「『“"'`]([\s\S]*?)[」』”"'`]\s*[。.!！]?$/u,
  );
  if (replaceMatch) {
    const find = replaceMatch[1];
    const replacement = replaceMatch[2];
    const target =
      catalog.editableTexts.find((item) => item.text === find) ??
      catalog.editableTexts.find((item) => item.text.includes(find));
    if (!target) return fail(`没找到包含「${find}」的静态文案节点。`);
    if (!replacement.trim()) return fail('替换后的文案不能为空。');
    const nextText = target.text.replace(find, replacement);
    return {
      reply: `已把「${target.nodeId}」中的「${truncate(find, 20)}」替换为「${truncate(replacement, 20)}」。`,
      operations: [{ type: 'edit_text', nodeId: target.nodeId, text: nextText }],
      source: 'local',
    };
  }

  // ---- reset template earlier, then section move / visibility ----
  const moveRe = new RegExp(
    `^(?:请|帮我)?\\s*(?:把|将)?\\s*(${SECTION_ALIAS_PATTERN})\\s*(?:区块|区域|部分|section)?\\s*(?:移到|移动到|挪到|放到|移至|move(?:d)?\\s+to)\\s*(${SECTION_ALIAS_PATTERN})\\s*(?:的)?\\s*(前面|之前|上面|before|后面|之后|下面|after)\\s*$`,
    'i',
  );
  const moveMatch = text.match(moveRe);
  if (moveMatch) {
    const from = sectionFromAlias(moveMatch[1]);
    const to = sectionFromAlias(moveMatch[2]);
    const position = moveMatch[3];
    if (!from || !to) return fail(localHelpReply());
    if (from === to) return fail('不能把区块移动到它自己旁边。');
    const before = /before|前|上/i.test(position);
    return {
      reply: before
        ? `已把区块「${from}」移到「${to}」之前。`
        : `已把区块「${from}」移到「${to}」之后。`,
      operations: [
        {
          type: 'move_section',
          sectionId: from,
          ...(before ? { before: to } : { after: to }),
        },
      ],
      source: 'local',
    };
  }

  const hidePatterns = [
    new RegExp(
      `^(?:请|帮我)?\\s*(?:隐藏|收起|关闭|移除|删掉|不显示|hide|collapse|remove)\\s*(?:掉)?\\s*(?:页面(?:上|里)?(?:的)?)?\\s*(${SECTION_ALIAS_PATTERN})\\s*(?:区块|区域|部分|section)?\\s*$`,
      'i',
    ),
    new RegExp(
      `^(?:请|帮我)?\\s*(?:把|将)\\s*(${SECTION_ALIAS_PATTERN})\\s*(?:区块|区域|部分|section)?\\s*(?:隐藏|收起|关闭|移除|删掉|hide|collapse|remove)(?:掉)?\\s*$`,
      'i',
    ),
  ];
  for (const pattern of hidePatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const section = sectionFromAlias(match[1]);
    if (!section) return fail(localHelpReply());
    return {
      reply: `已隐藏区块「${section}」。`,
      operations: [{ type: 'set_section_visible', sectionId: section, visible: false }],
      source: 'local',
    };
  }
  const showPatterns = [
    new RegExp(
      `^(?:请|帮我)?\\s*(?:显示|展示|恢复|展开|取消隐藏|show|restore|unhide)\\s*(?:页面(?:上|里)?(?:的)?)?\\s*(${SECTION_ALIAS_PATTERN})\\s*(?:区块|区域|部分|section)?\\s*$`,
      'i',
    ),
    new RegExp(
      `^(?:请|帮我)?\\s*(?:把|将)\\s*(${SECTION_ALIAS_PATTERN})\\s*(?:区块|区域|部分|section)?\\s*(?:显示|展示|恢复|展开|show|restore|unhide|取消隐藏)\\s*$`,
      'i',
    ),
  ];
  for (const pattern of showPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const section = sectionFromAlias(match[1]);
    if (!section) return fail(localHelpReply());
    return {
      reply: `已显示区块「${section}」。`,
      operations: [{ type: 'set_section_visible', sectionId: section, visible: true }],
      source: 'local',
    };
  }

  // ---- theme tokens / UI state ----
  const setUi = (path: string, value: UiPrimitive, reply: string): PlannedEdit => ({
    reply,
    operations: [{ type: 'set_ui_state', path, value }],
    source: 'local',
  });

  const baseMatch = text.match(
    /^(?:请|帮我)?\s*(?:把|将)?\s*(?:基础色|中性色|底色|base)\s*(?:改为|改成|换成|设为|变成|换为|switch\s+to|to)?\s*([\s\S]+)$/i,
  );
  if (baseMatch) {
    const value = matchWord(BASE_WORDS, baseMatch[1]);
    if (value) return setUi('/ui/base', value, `已把基础色（/ui/base）切换为 ${value}。`);
    return fail(`未知的基础色「${baseMatch[1].trim()}」，可选：${UI_BASE_VALUES.join(' / ')}。`);
  }

  const accentMatch = text.match(
    /^(?:请|帮我)?\s*(?:把|将)?\s*(?:强调色|强调|主色|主题色|accent)\s*(?:的)?\s*(?:颜色)?\s*(?:改为|改成|换成|设为|变成|换为|切换为|调为|调成|switch\s+to|to)?\s*([\s\S]+)$/i,
  );
  if (accentMatch) {
    const value = matchWord(ACCENT_WORDS, accentMatch[1]);
    if (value) return setUi('/ui/accent', value, `已把强调色（/ui/accent）切换为 ${value}。`);
    return fail(`未知的强调色「${accentMatch[1].trim()}」，可选：${UI_ACCENT_VALUES.join(' / ')}。`);
  }

  const themeMatch = text.match(
    /^(?:请|帮我)?\s*(?:把|将)?\s*(?:页面)?\s*主题\s*(?:颜色|配色)?\s*(?:改为|改成|换成|设为|变成|换为|切换为|switch\s+to|to)\s*([\s\S]+)$/i,
  );
  if (themeMatch) {
    const target = themeMatch[1];
    const accentWord = matchWord(
      ACCENT_WORDS.filter(([, value]) => value !== 'zinc'),
      target,
    );
    if (accentWord && !/slate|stone|neutral/i.test(target)) {
      return setUi('/ui/accent', accentWord, `已把主题强调色（/ui/accent）切换为 ${accentWord}。`);
    }
    const baseWord = matchWord(BASE_WORDS, target);
    if (baseWord) return setUi('/ui/base', baseWord, `已把主题基础色（/ui/base）切换为 ${baseWord}。`);
    return fail(`未知的主题色「${target.trim()}」。`);
  }

  const radiusMatch = text.match(
    /(?:圆角|圆角半径|radius)\s*(?:改为|改成|换成|设为|变成|调为|调成|设置成|=|to)?\s*([0-9]+(?:\.[0-9]+)?)\s*(rem|px|像素)?/i,
  );
  if (radiusMatch) {
    let value = Number(radiusMatch[1]);
    const unit = (radiusMatch[2] ?? '').toLowerCase();
    if (unit === 'px' || unit === '像素' || (!unit && value > 1.5)) value = value / 16;
    if (!Number.isFinite(value) || value < 0 || value > 1.5) {
      return fail('圆角半径必须在 0 到 1.5rem 之间（例如 0.75rem 或 12px）。');
    }
    value = Math.round(value * 1000) / 1000;
    return setUi('/ui/radius', value, `已把圆角半径（/ui/radius）设为 ${value}rem。`);
  }

  const uiPathMatch = text.match(
    /^(?:请|帮我)?\s*(?:把|将)?\s*\/?ui\/([A-Za-z][A-Za-z0-9]*)\s*(?:改为|改成|换成|设为|变成|=|to)\s*([\s\S]+)$/i,
  );
  if (uiPathMatch) {
    const key = uiPathMatch[1];
    if (!(key in UI_DEFAULTS)) return fail(`未知的 UI 状态路径「/ui/${key}」。`);
    const rawValue = uiPathMatch[2].trim();
    const cleaned = cleanText(rawValue);
    let value: UiPrimitive;
    if (/^(?:true|开|开启|是)$/i.test(cleaned)) value = true;
    else if (/^(?:false|关|关闭|否)$/i.test(cleaned)) value = false;
    else if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) value = Number(cleaned);
    else value = cleaned;
    return setUi(
      `/ui/${key}`,
      value,
      `已把 /ui/${key} 设为 ${JSON.stringify(value)}。`,
    );
  }

  // ---- todos ----
  const clearDone = text.match(
    /^(?:请|帮我)?\s*(?:清空|删除|移除|清理)\s*(?:所有)?\s*(?:已完成|完成)(?:的)?\s*(?:待办事项|待办|todo|任务)?\s*$/i,
  );
  if (clearDone) {
    const doneTodos = todos.filter((todo) => todo.done);
    if (doneTodos.length === 0) return fail('当前没有已完成的待办。');
    return {
      reply: `已删除 ${doneTodos.length} 条已完成的待办。`,
      operations: doneTodos.map((todo) => ({ type: 'delete_todo', id: todo.id })),
      source: 'local',
    };
  }

  const addTodoPatterns: RegExp[] = [
    /^(?:请|帮我)?\s*(?:添加|新增|新建|加|add|create)\s*(?:一条|一个|一项)?\s*(?:待办事项|待办|todo|任务)\s*[：:，,]?\s*([\s\S]+)$/i,
    /^(?:请|帮我)?\s*(?:把|将)\s*([\s\S]+?)\s*(?:添加|加|放|记)\s*(?:到|进|入)\s*(?:待办事项|待办|todo|任务)(?:里|中)?\s*$/i,
  ];
  for (const pattern of addTodoPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const title = cleanText(match[1]);
    if (!title) return fail('待办内容不能为空。');
    if (title.length > 200) return fail('待办内容不能超过 200 个字符。');
    return {
      reply: `已添加待办「${truncate(title)}」。`,
      operations: [{ type: 'add_todo', title }],
      source: 'local',
    };
  }

  const uncompletePatterns: RegExp[] = [
    /^(?:请|帮我)?\s*(?:取消完成|标记为未完成|恢复为未完成|重新打开|uncomplete|reopen|undo|mark\s+(?:as\s+)?incomplete|mark\s+(?:as\s+)?not\s+done)\s*(?:待办事项|待办|todo|任务)?\s*[：:]?\s*([\s\S]+)$/i,
    /^(?:请|帮我)?\s*(?:把|将)?\s*(?:待办事项|待办|todo|任务)\s*[：:]?\s*([\s\S]+?)\s*(?:标记为|设为|标为|改为|设置成)\s*(?:未完成|未做|待办|todo)\s*$/i,
  ];
  for (const pattern of uncompletePatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const target = findTodoByTitle(todos, match[1]);
    if (!target) return fail(`未找到待办「${stripWrappingQuotes(match[1])}」。`);
    return {
      reply: `已恢复待办「${truncate(target.title)}」为未完成。`,
      operations: [{ type: 'set_todo_done', id: target.id, done: false }],
      source: 'local',
    };
  }

  const donePatterns: RegExp[] = [
    /^(?:请|帮我)?\s*(?:完成|勾选|标记完成|mark\s+(?:as\s+)?done|complete)\s*(?:待办事项|待办|todo|任务)?\s*[：:]?\s*([\s\S]+)$/i,
    /^(?:请|帮我)?\s*(?:把|将)?\s*(?:待办事项|待办|todo|任务)\s*[：:]?\s*([\s\S]+?)\s*(?:标记为|设为|标为|改为|设置成)\s*(?:已完成|完成|done)\s*$/i,
    /^(?:请|帮我)?\s*(?:把|将)\s*([\s\S]+?)\s*(?:标记为|设为|标为|设置成)\s*(?:已完成|完成|done)\s*$/i,
  ];
  for (const pattern of donePatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const target = findTodoByTitle(todos, match[1]);
    if (!target) return fail(`未找到待办「${stripWrappingQuotes(match[1])}」。`);
    return {
      reply: `已完成待办「${truncate(target.title)}」。`,
      operations: [{ type: 'set_todo_done', id: target.id, done: true }],
      source: 'local',
    };
  }

  const deleteMatch = text.match(
    /^(?:请|帮我)?\s*(?:删除|删掉|移除|移除掉|delete|remove)\s*(?:待办事项|待办|todo|任务)?\s*[：:]?\s*([\s\S]+)$/i,
  );
  if (deleteMatch) {
    const target = findTodoByTitle(todos, deleteMatch[1]);
    if (!target) return fail(`未找到待办「${stripWrappingQuotes(deleteMatch[1])}」。`);
    return {
      reply: `已删除待办「${truncate(target.title)}」。`,
      operations: [{ type: 'delete_todo', id: target.id }],
      source: 'local',
    };
  }

  return fail(localHelpReply());
}

function compactNodeText(text: string): string {
  return text.replace(/\s+/g, '\\n').slice(0, 120);
}

export function buildLlmSystemPrompt(catalog: McpCatalogResponse): string {
  const layoutResource = catalog.dataSources.find((source) => source.id === 'template_layout')
    ?.resources[0]?.value as
    | Array<{ sectionId: string; title: string; visible: boolean; order: number | null }>
    | undefined;
  const sections = (layoutResource ?? []).map(
    (section) =>
      `${section.sectionId} (${section.title}) ${section.visible ? `显示 · 第 ${(section.order ?? 0) + 1} 位` : '隐藏'}`,
  );

  const editable = catalog.editableTexts
    .map((item) => {
      const field = item.field === 'label' ? 'label' : 'text';
      return `- ${item.nodeId} [${item.component}.${field}]${item.section ? ` (${item.section})` : ''}: ${compactNodeText(item.text)}`;
    })
    .join('\n');

  const tools = catalog.tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
  }));
  const sectionIds = [...SECTION_ORDER];
  const uiCurrent = catalog.dataSources
    .find((source) => source.id === 'ui_state')
    ?.resources.map((resource) => `${resource.path}=${JSON.stringify(resource.value)}`)
    .join(', ');
  const todosValue = catalog.dataSources.find((source) => source.id === 'todos')?.resources[0]
    ?.value as Array<{ id: string; title: string; done: boolean }> | undefined;
  const todos = (todosValue ?? [])
    .map((todo) => `- ${todo.id}: ${todo.title}${todo.done ? ' (已完成)' : ''}`)
    .join('\n');
  const resourceUris = catalog.dataSources
    .flatMap((source) => source.resources)
    .map((resource) => resource.uri)
    .slice(0, 12)
    .join(', ');

  return [
    '你是 a2ui/ui 的页面编辑代理。当前页面是一棵保存在 SQLite 中的 A2UI v1.0 模板，浏览器通过 SSE 实时渲染。',
    '你可以直接调用通过 function calling 提供的 MCP 工具；每次工具调用都会立即写入 SQLite、递增 revision/seq 并通过 SSE 广播，因此页面会实时重渲染。',
    '工作方式：先理解用户想生成或修改什么；需要改动页面时必须调用一个或多个 MCP 工具；根据 tool 返回的 applied / errors 判断是否成功；如果参数有误可以修正后重试；全部完成后用简短中文总结做了哪些修改。',
    '不要编造 nodeId、sectionId、待办或字段；工具返回错误且无法修正时，如实向用户说明。',
    '当前页面的 MCP 数据与工具概览（实际工具 Schema 由请求的 tools 参数提供，工具名与这里一致）：',
    JSON.stringify(tools, null, 2),
    `区块顺序与可见性（sectionId 必须是这些值之一）：${sectionIds.join(', ')}`,
    `当前区块状态：${sections.join('；') || '（默认全部显示）'}`,
    `UI 状态路径：${uiCurrent}`,
    `可用枚举：base=${UI_BASE_VALUES.join('/')}，accent=${UI_ACCENT_VALUES.join('/')}，radius 为 0–1.5 的小数（rem）`,
    `当前待办：\n${todos || '（空）'}`,
    `可编辑的静态文案节点（edit_text 只能使用这里出现的 nodeId）：\n${editable}`,
    `MCP 资源 URI 示例（由服务端 resources/read 读取）：${resourceUris}`,
    '规则：',
    '1. edit_text 必须给出完整的 text 新文案，不要只给替换片段；找不到节点时不要编造。',
    '2. 一次可以调用多个 MCP 工具；同一轮返回的多个 tool_calls 会按顺序逐个执行，每个都会立即生效并触发 SSE 重渲染。',
    '3. set_section_visible / move_section 只调整 root.children 中的顶层区块；隐藏区块的组件节点仍保留在模板中。',
    '4. reset_template 会恢复默认模板、区块顺序并重置 /ui/* 状态，仅在用户明确要求重置时使用。',
    '5. 用户只是询问页面信息时，可以读取下面的上下文直接回答，不要无意义地调用工具。',
  ].join('\n\n');
}

export interface LlmAgentResult {
  reply: string;
  operations: ChatOperation[];
  applied: AppliedOperation[];
  errors: string[];
  changed: boolean;
  revision: number;
  seq: number;
  toolCalls: ChatToolCallRecord[];
  /** Set when the model failed after some MCP tool calls already ran. */
  interrupted?: string;
}

function extractAssistantText(message: any): string {
  const content = message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part: any) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

function parseLegacyContent(content: string): Record<string, unknown> | null {
  const trimmed = content.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('```')) return null;
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  const body = (fenced ? fenced[1] : trimmed).trim();
  if (!body.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(body);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      ('operations' in parsed || 'reply' in parsed)
    ) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* not a legacy JSON plan */
  }
  return null;
}

/**
 * Agent loop: exposes MCP `tools/list` to the LLM as OpenAI function tools,
 * executes every tool call via MCP `tools/call` (live SQLite + SSE) and feeds
 * the MCP result back to the model until it returns a final answer.
 */
export async function runLlmAgent(input: {
  hub: SurfaceHub;
  surfaceId: string;
  message: string;
  catalog: McpCatalogResponse;
  history: ChatMessageRecord[];
}): Promise<LlmAgentResult> {
  const { hub, surfaceId, message, catalog, history } = input;
  const config = getLlmConfig();
  if (!config.enabled) throw new Error('未配置 LLM');

  const mcpTools = listMcpTools(hub, surfaceId);
  const openAiTools = mcpTools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: [tool.annotations?.title, tool.description]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
        .join('：'),
      parameters: tool.inputSchema,
    },
  }));

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: buildLlmSystemPrompt(catalog) },
    ...history.slice(-10).map((item) => ({ role: item.role, content: item.content })),
    { role: 'user', content: message },
  ];

  const initial = hub.getSurfaceContext(surfaceId);
  let revision = initial?.revision ?? 0;
  let seq = initial?.seq ?? 0;
  let changed = false;
  const operations: ChatOperation[] = [];
  const applied: AppliedOperation[] = [];
  const errors: string[] = [];
  const toolCalls: ChatToolCallRecord[] = [];
  let executedToolCalls = 0;
  let rounds = 0;

  while (rounds < config.maxRounds) {
    rounds += 1;
    let payload: any;
    try {
      payload = await requestChatCompletion({
        messages,
        tools: openAiTools,
        tool_choice: 'auto',
        temperature: 0.2,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (executedToolCalls > 0) {
        return {
          reply: [
            applied.length > 0
              ? `已通过 MCP 工具应用部分修改：${applied.map((item) => item.summary).join('；')}。`
              : 'LLM 已开始调用 MCP 工具，但尚未产生页面变更。',
            `后续 LLM 请求失败：${reason}`,
          ].join('\n\n'),
          operations,
          applied,
          errors,
          changed,
          revision,
          seq,
          toolCalls,
          interrupted: reason,
        };
      }
      throw error;
    }

    const assistantMessage = payload?.choices?.[0]?.message;
    if (!assistantMessage || typeof assistantMessage !== 'object') {
      throw new Error('LLM 响应缺少 choices[0].message');
    }
    const content = extractAssistantText(assistantMessage);
    const rawToolCalls = Array.isArray(assistantMessage.tool_calls)
      ? assistantMessage.tool_calls
      : [];

    if (rawToolCalls.length > 0) {
      const normalizedCalls = rawToolCalls.map((call: any, index: number) => {
        const rawName = call?.function?.name ?? call?.name;
        const rawArgs = call?.function?.arguments ?? call?.arguments;
        return {
          id:
            typeof call?.id === 'string' && call.id.trim()
              ? call.id
              : `call_${rounds}_${index}`,
          type: 'function',
          function: {
            name: typeof rawName === 'string' ? rawName : '',
            arguments:
              typeof rawArgs === 'string'
                ? rawArgs
                : JSON.stringify(rawArgs && typeof rawArgs === 'object' ? rawArgs : {}),
          },
        };
      });
      messages.push({
        role: 'assistant',
        content: content || null,
        tool_calls: normalizedCalls,
      });

      for (const call of normalizedCalls) {
        executedToolCalls += 1;
        const name = call.function.name;
        let args: Record<string, unknown> = {};
        let parseError: string | null = null;
        try {
          const raw = call.function.arguments.trim();
          const parsed = raw ? JSON.parse(raw) : {};
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            parseError = '工具参数必须是 JSON 对象';
          } else {
            args = parsed as Record<string, unknown>;
          }
        } catch (error) {
          parseError = `工具参数不是合法 JSON：${error instanceof Error ? error.message : String(error)}`;
        }

        const record: ChatToolCallRecord = { name, arguments: args, ok: false };
        let toolContent: string;

        if (parseError) {
          record.error = parseError;
          errors.push(`${name || '未知工具'}：${parseError}`);
          toolContent = JSON.stringify({ ok: false, error: parseError });
        } else {
          const parsedOperation = toolCallToOperation(name, args);
          if (parsedOperation.ok) operations.push(parsedOperation.operation);
          const rpc = callMcpTool(hub, surfaceId, name, args);
          if (!rpc.ok) {
            const messageText = rpc.error?.message ?? 'MCP tools/call 失败';
            record.error = messageText;
            errors.push(`${name || '未知工具'}：${messageText}`);
            toolContent = JSON.stringify({
              ok: false,
              error: {
                code: rpc.error?.code ?? -32603,
                message: messageText,
              },
            });
          } else {
            const result = rpc.result as any;
            const structured = result?.structuredContent;
            const structuredErrors = Array.isArray(structured?.errors)
              ? (structured.errors as unknown[]).map(String)
              : [];
            const appliedCount = Array.isArray(structured?.applied)
              ? structured.applied.length
              : 0;
            const isError =
              Boolean(result?.isError) || (structuredErrors.length > 0 && appliedCount === 0);
            record.ok = !isError;
            if (typeof structured?.revision === 'number') revision = structured.revision;
            if (typeof structured?.seq === 'number') seq = structured.seq;
            if (structured?.changed) changed = true;
            if (Array.isArray(structured?.applied)) {
              applied.push(...(structured.applied as AppliedOperation[]));
            }
            if (structuredErrors.length > 0) {
              record.error = structuredErrors.join('；');
              errors.push(`${name}：${record.error}`);
            }
            if (!record.ok && !record.error) record.error = '工具执行失败';
            const text = Array.isArray(result?.content)
              ? result.content
                  .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
                  .join('')
              : '';
            toolContent = JSON.stringify({
              ok: !isError,
              summary: text,
              applied: structured?.applied ?? [],
              errors: structuredErrors,
              changed: Boolean(structured?.changed),
              revision: structured?.revision,
              seq: structured?.seq,
            });
          }
        }

        toolCalls.push(record);
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: toolContent,
        });
      }
      continue;
    }

    if (content) {
      // Compatibility path for models/providers that answer with the legacy
      // JSON contract `{ reply, operations }` instead of tool_calls.
      const legacy = parseLegacyContent(content);
      if (legacy) {
        const parsed = parseOperations(legacy.operations ?? []);
        let legacyReply =
          typeof legacy.reply === 'string' && legacy.reply.trim()
            ? legacy.reply.trim()
            : '已为你规划页面修改。';
        const legacyErrors = [...parsed.errors];
        operations.push(...parsed.operations);
        if (parsed.operations.length > 0) {
          const apply = hub.applyChatOperations(surfaceId, parsed.operations, 'chat');
          applied.push(...apply.applied);
          legacyErrors.push(...apply.errors);
          revision = apply.revision;
          seq = apply.seq;
          changed = changed || apply.changed;
          if (legacyErrors.length > 0) {
            legacyReply =
              apply.applied.length > 0
                ? `${legacyReply}\n\n部分操作未执行：${legacyErrors.join('；')}`
                : `${legacyReply}\n\n未执行：${legacyErrors.join('；')}`;
          }
        } else if (legacyErrors.length > 0) {
          legacyReply = `${legacyReply}\n\n未执行：${legacyErrors.join('；')}`;
        }
        errors.push(...legacyErrors);
        return {
          reply: legacyReply,
          operations,
          applied,
          errors,
          changed,
          revision,
          seq,
          toolCalls,
        };
      }
      return {
        reply: content,
        operations,
        applied,
        errors,
        changed,
        revision,
        seq,
        toolCalls,
      };
    }

    if (executedToolCalls > 0) {
      return {
        reply:
          applied.length > 0
            ? `已通过 MCP 工具完成修改：${applied.map((item) => item.summary).join('；')}。`
            : '已处理完成，但未产生页面变更。',
        operations,
        applied,
        errors,
        changed,
        revision,
        seq,
        toolCalls,
      };
    }
    throw new Error('LLM 返回了空消息');
  }

  if (executedToolCalls > 0) {
    return {
      reply:
        applied.length > 0
          ? `已达到最大工具调用轮次，已应用：${applied.map((item) => item.summary).join('；')}。`
          : '已达到最大工具调用轮次，未产生页面变更。',
      operations,
      applied,
      errors,
      changed,
      revision,
      seq,
      toolCalls,
    };
  }
  throw new Error(`LLM 超过最大工具调用轮次（${config.maxRounds}）`);
}
