/**
 * The `todo_list` surface template, stored as JSON in SQLite by `seed.ts`.
 * Components speak A2UI v1.0: flat objects with `component` (not
 * `component_type`), dynamic props as `{ "@path": "/..." }`, and actions as
 * `{ event: { name, context } }`.
 */
import { validateComponentNode } from '../../shared/catalog';

export const TODO_SURFACE_ID = 'todo_list';
export const TODO_ROUTE = '/todos';

export type WireComponent = {
  id: string;
  component: string;
  [key: string]: unknown;
};

const addTodoAction = {
  event: {
    name: 'add_todo',
    context: { title: { '@path': '/newTodo' } },
  },
};

const components: WireComponent[] = [
  {
    id: 'root',
    component: 'Column',
    gap: 6,
    children: ['header', 'composer', 'list_card'],
  },
  {
    id: 'header',
    component: 'Column',
    gap: 2,
    children: ['title_row', 'subtitle'],
  },
  {
    id: 'title_row',
    component: 'Row',
    gap: 3,
    align: 'center',
    justify: 'between',
    children: ['title', 'sync_badge'],
  },
  {
    id: 'title',
    component: 'Text',
    text: { '@path': '/heading' },
    variant: 'h1',
  },
  {
    id: 'sync_badge',
    component: 'Badge',
    text: 'A2UI · 实时同步',
    variant: 'secondary',
    className: 'rounded-full px-2.5',
  },
  {
    id: 'subtitle',
    component: 'Text',
    text: '输入待办后按回车添加；点击复选框标记完成，所有改动都会实时保存。',
    variant: 'muted',
  },
  {
    id: 'composer',
    component: 'Card',
    children: ['composer_row'],
  },
  {
    id: 'composer_row',
    component: 'Row',
    gap: 2,
    align: 'stretch',
    children: ['todo_input', 'add_button'],
  },
  {
    id: 'todo_input',
    component: 'Input',
    className: 'flex-1',
    value: { '@path': '/newTodo' },
    placeholder: '添加一条待办事项…',
    submitAction: addTodoAction,
  },
  {
    id: 'add_button',
    component: 'Button',
    label: '添加',
    icon: 'plus',
    action: addTodoAction,
    title: '添加待办',
    className: 'shrink-0',
  },
  {
    id: 'list_card',
    component: 'Card',
    children: ['todos_list'],
  },
  {
    id: 'todos_list',
    component: 'List',
    className: 'gap-0.5 py-0.5',
    children: { componentId: 'todo_row', path: '/todos' },
    empty: 'empty_state',
  },
  {
    id: 'todo_row',
    component: 'Row',
    gap: 3,
    className:
      'group -mx-2 rounded-lg px-2 py-2.5 transition-colors duration-150 hover:bg-accent/60',
    children: ['todo_check', 'todo_title', 'delete_button'],
  },
  {
    id: 'todo_check',
    component: 'Checkbox',
    checked: { '@path': 'done' },
    label: '切换待办完成状态',
    action: {
      event: {
        name: 'set_todo_done',
        // Checkbox writes the new value to its `checked` binding first, so
        // `done` already resolves to the target state when the action fires.
        context: { id: { '@path': 'id' }, done: { '@path': 'done' } },
      },
    },
  },
  {
    id: 'todo_title',
    component: 'Text',
    text: { '@path': 'title' },
    strike: { '@path': 'done' },
    className: 'flex-1 break-words',
  },
  {
    id: 'delete_button',
    component: 'Button',
    variant: 'ghost',
    size: 'icon',
    icon: 'trash-2',
    title: '删除待办',
    action: {
      event: {
        name: 'delete_todo',
        context: { id: { '@path': 'id' } },
      },
    },
    className:
      'shrink-0 text-muted-foreground opacity-100 transition-[opacity,color,background-color] duration-150 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 dark:hover:bg-destructive/20',
  },
  {
    id: 'empty_state',
    component: 'EmptyState',
    icon: 'list-todo',
    title: '还没有待办',
    description: '在上方输入框写下第一件要做的事，按回车即可添加。',
  },
];

export function buildTodoTemplate(): WireComponent[] {
  const problems = components
    .map((component) => validateComponentNode(component))
    .filter((problem): problem is string => Boolean(problem));
  if (problems.length > 0) {
    throw new Error(`Invalid todo template:\n${problems.join('\n')}`);
  }
  return components;
}

export const TODO_SEED_TODOS: Array<{ id: string; title: string; done: boolean }> = [
  { id: 'seed-1', title: '阅读 A2UI v1.0 协议与消息格式', done: true },
  { id: 'seed-2', title: '把页面模板存进 SQLite，并由 Hono 提供快照与 SSE', done: false },
  { id: 'seed-3', title: '体验乐观更新：点击后立即生效，无需等待网络', done: false },
];
