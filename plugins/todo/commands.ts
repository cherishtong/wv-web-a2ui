import type { ChatCommand, PlannedCall } from '../../server/core/plugin';

type Item = { id: string; title: string; done: boolean };
type Reader = { read: (tool: string) => Promise<unknown> };

const strip = (raw: string) => raw.trim().replace(/^[「『“"'`]+|[」』”"'`]+$/gu, '').trim();

async function onItem(raw: string, { read }: Reader, call: (id: string) => PlannedCall): Promise<PlannedCall[] | string> {
  const title = strip(raw);
  const items = ((await read('todo__list')) as Item[] | undefined) ?? [];
  const exact = items.find((item) => item.title === title);
  const partial = items.filter((item) => item.title.toLowerCase().includes(title.toLowerCase()));
  if (exact) return [call(exact.id)];
  if (partial.length === 1) return [call(partial[0].id)];
  return partial.length === 0
    ? `没找到待办「${title}」。`
    : `有 ${partial.length} 条待办都包含「${title}」，请说完整标题。`;
}

export const commands: ChatCommand[] = [
  {
    pattern: /^(?:请|帮我)?\s*(?:添加|新增|新建)\s*(?:一条|一个)?\s*待办\s*[：:，,]?\s*([\s\S]+)$/,
    run: (match) => [{ tool: 'todo__add', args: { title: strip(match[1]) } }],
  },
  {
    pattern: /^(?:请|帮我)?\s*(?:清空|清理|删除)\s*(?:所有)?\s*已完成(?:的)?(?:待办)?$/,
    run: () => [{ tool: 'todo__clear_done', args: {} }],
  },
  {
    pattern: /^(?:请|帮我)?\s*(?:取消完成|恢复)\s*待办\s*[：:]?\s*([\s\S]+)$/,
    run: (match, ctx) => onItem(match[1], ctx, (id) => ({ tool: 'todo__set_done', args: { id, done: false } })),
  },
  {
    pattern: /^(?:请|帮我)?\s*完成\s*待办\s*[：:]?\s*([\s\S]+)$/,
    run: (match, ctx) => onItem(match[1], ctx, (id) => ({ tool: 'todo__set_done', args: { id, done: true } })),
  },
  {
    pattern: /^(?:请|帮我)?\s*(?:删除|删掉)\s*待办\s*[：:]?\s*([\s\S]+)$/,
    run: (match, ctx) => onItem(match[1], ctx, (id) => ({ tool: 'todo__remove', args: { id } })),
  },
];
