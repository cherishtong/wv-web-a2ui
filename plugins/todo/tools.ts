import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { defineTool, ToolError, type Em, type ToolDef } from '../../server/core/plugin';
import { Todo } from './entities';

const id = z.string().min(1).max(64).describe('待办 id，用 todo__list 查看');

async function find(em: Em, todoId: string) {
  const todo = await em.findOne(Todo, { id: todoId });
  if (!todo) throw new ToolError('NOT_FOUND', '这条待办已不存在');
  return todo;
}

export const tools: ToolDef[] = [
  defineTool({
    name: 'list',
    title: '列出待办',
    description: '返回全部待办：id、标题、是否完成。',
    input: {},
    readOnly: true,
    handler: async (_args, { em }) =>
      (await em.find(Todo, {}, { orderBy: { position: 'asc', createdAt: 'asc' } })).map((todo) => ({
        id: todo.id,
        title: todo.title,
        done: todo.done,
      })),
  }),
  defineTool({
    name: 'add',
    title: '添加待办',
    description: '添加一条待办。',
    input: {
      title: z.string().trim().min(1, '请输入待办内容').max(200, '待办内容不能超过 200 个字符'),
      id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional().describe('可选，由页面生成；不需要填写'),
    },
    example: '添加待办：给妈妈打电话',
    handler: async (args, { em }) => {
      if (args.id && (await em.findOne(Todo, { id: args.id }))) throw new ToolError('CONFLICT', '这条待办已经存在');
      const [last] = await em.find(Todo, {}, { orderBy: { position: 'desc' }, limit: 1 });
      const now = new Date();
      const todo = em.create(Todo, {
        id: args.id ?? randomUUID(),
        title: args.title,
        done: false,
        position: (last?.position ?? -1) + 1,
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
      return { id: todo.id };
    },
    summary: (_result, args) => `已添加待办「${args.title}」`,
  }),
  defineTool({
    name: 'set_done',
    title: '标记待办',
    description: '把一条待办标记为完成或未完成。',
    input: { id, done: z.boolean() },
    example: '完成待办：给妈妈打电话',
    handler: async (args, { em }) => {
      const todo = await find(em, args.id);
      todo.done = args.done;
      todo.updatedAt = new Date();
      await em.flush();
      return { title: todo.title };
    },
    summary: (result, args) => `已${args.done ? '完成' : '恢复'}待办「${result.title}」`,
  }),
  defineTool({
    name: 'remove',
    title: '删除待办',
    description: '删除一条待办。',
    input: { id },
    destructive: true,
    example: '删除待办：给妈妈打电话',
    handler: async (args, { em }) => {
      const todo = await find(em, args.id);
      em.remove(todo);
      await em.flush();
      return { title: todo.title };
    },
    summary: (result) => `已删除待办「${result.title}」`,
  }),
  defineTool({
    name: 'clear_done',
    title: '清空已完成',
    description: '删除所有已完成的待办。',
    input: {},
    destructive: true,
    example: '清空已完成',
    handler: async (_args, { em }) => ({ count: await em.nativeDelete(Todo, { done: true }) }),
    summary: (result) => `已清空 ${result.count} 条已完成的待办`,
  }),
];
