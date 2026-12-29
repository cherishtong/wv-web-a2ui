/**
 * Page documents: the self-describing JSON behind every screen.
 *
 * A document carries the A2UI component tree, its initial client state, which
 * MCP tools feed which data paths, and which MCP tool each action calls. The
 * kernel and the browser runtime only understand this format, never a specific
 * feature.
 */
import { z } from 'zod';
import { validateComponentNode } from './catalog';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const id = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/, '只能包含字母、数字、_ 和 -');
const pointer = z.string().regex(/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/, '必须是形如 /todos 的路径');
const toolName = z.string().regex(/^[a-z][a-z0-9_-]*__[a-z][a-z0-9_]*$/, '必须形如 plugin__tool');

const componentSchema = z.object({ id, component: z.string().min(1) }).passthrough();

/** `{ "$ctx": "title" }` inside an optimistic rule resolves to the action context. */
const matchSchema = z.record(z.unknown());
const optimisticSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('append'), path: pointer, value: z.record(z.unknown()) }).strict(),
  z.object({ op: z.literal('update'), path: pointer, match: matchSchema, set: z.record(z.unknown()) }).strict(),
  z.object({ op: z.literal('remove'), path: pointer, match: matchSchema }).strict(),
  z.object({ op: z.literal('set'), path: pointer, value: z.unknown() }).strict(),
]);

const actionSchema = z
  .object({
    tool: toolName,
    /** Context keys the browser fills with a fresh id, so optimistic and stored rows match. */
    generate: z.array(z.string()).optional(),
    /** Checked in the browser before anything is applied or sent. */
    validate: z
      .record(z.object({ required: z.string().optional(), maxLength: z.number().int().positive().optional() }).strict())
      .optional(),
    optimistic: z.array(optimisticSchema).optional(),
  })
  .strict();

export const pageDocumentSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_-]*\.[a-z0-9_-]+$/, '必须形如 plugin.page'),
    route: z.string().regex(/^\/[a-z0-9/_-]*$/),
    title: z.string().min(1).max(120),
    icon: z.string().max(40).optional(),
    /** Hidden from the navigation when false. */
    nav: z.boolean().optional(),
    /** Locked pages can never be changed by an agent. */
    locked: z.boolean().optional(),
    components: z.array(componentSchema).min(1).max(3000),
    /** Nodes detached from their parent but kept, so they can be shown again. */
    hidden: z.record(z.object({ parentId: id, after: id.nullable() }).strict()).optional(),
    state: z.record(z.unknown()).default({}),
    data: z
      .record(
        pointer,
        z
          .object({
            tool: toolName,
            args: z.record(z.unknown()).optional(),
            /** Used by the offline cache (phase 3). */
            cache: z.enum(['persist', 'memory', 'never']).optional(),
          })
          .strict(),
      )
      .default({}),
    actions: z.record(actionSchema).default({}),
    /** In-page sections offered by the command palette. */
    anchors: z.array(z.object({ label: z.string(), hint: z.string().optional(), hash: z.string() }).strict()).optional(),
    /** Spoken names for nodes, used by the rule-based chat planner. */
    aliases: z.record(z.array(z.string())).optional(),
  })
  .strict();

export type PageDocument = z.infer<typeof pageDocumentSchema>;
export type PageDocumentInput = z.input<typeof pageDocumentSchema>;
export type PageComponent = z.infer<typeof componentSchema>;
export type ActionSpec = z.infer<typeof actionSchema>;
export type OptimisticRule = z.infer<typeof optimisticSchema>;

export function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}

export class PageError extends Error {}

/** Child ids referenced by a node, in any of the shapes the catalog allows. */
export function childIds(node: PageComponent): string[] {
  const found: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === 'string') found.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit((value as { componentId?: unknown }).componentId);
  };
  visit(node.children);
  visit(node.empty);
  return found;
}

const SAFE_HREF = /^(?:https?:\/\/|mailto:|\/(?!\/)|#)/i;

/** Structural checks beyond the schema: ids, references, cycles, component props. */
export function validatePage(input: unknown): PageDocument {
  const parsed = pageDocumentSchema.safeParse(input);
  if (!parsed.success) throw new PageError(formatZodError(parsed.error));
  const doc = parsed.data;
  const byId = new Map<string, PageComponent>();
  const problems: string[] = [];
  for (const node of doc.components) {
    if (byId.has(node.id)) problems.push(`组件 id 重复：${node.id}`);
    byId.set(node.id, node);
    const problem = validateComponentNode(node as never);
    if (problem) problems.push(problem);
    if (typeof node.href === 'string' && !SAFE_HREF.test(node.href)) {
      problems.push(`${node.id}: 不允许的链接地址`);
    }
  }
  if (!byId.has('root')) problems.push('缺少 id 为 root 的组件');
  for (const node of doc.components) {
    for (const child of childIds(node)) {
      if (!byId.has(child)) problems.push(`${node.id} 引用了不存在的组件 ${child}`);
    }
  }
  if (problems.length === 0) {
    const state = new Map<string, 'open' | 'done'>();
    const walk = (nodeId: string) => {
      if (state.get(nodeId) === 'done') return;
      if (state.get(nodeId) === 'open') throw new PageError(`组件循环引用：${nodeId}`);
      state.set(nodeId, 'open');
      childIds(byId.get(nodeId)!).forEach(walk);
      state.set(nodeId, 'done');
    };
    doc.components.forEach((node) => walk(node.id));
  }
  if (problems.length > 0) throw new PageError(problems.slice(0, 8).join('；'));
  return doc;
}

// ---- patches ----

const anchor = { before: id.optional(), after: id.optional() };

export const patchOpSchema = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('set_props'),
      id,
      props: z.record(z.unknown()).describe('要修改的属性；值为 null 表示删除该属性'),
    })
    .strict(),
  z
    .object({
      op: z.literal('add_component'),
      parentId: id,
      component: componentSchema.describe('完整组件节点 { id, component, ...props }'),
      ...anchor,
    })
    .strict(),
  z.object({ op: z.literal('remove_component'), id }).strict(),
  z.object({ op: z.literal('move_component'), id, parentId: id.optional(), ...anchor }).strict(),
  z.object({ op: z.literal('set_visible'), id, visible: z.boolean() }).strict(),
  z.object({ op: z.literal('set_state'), path: pointer, value: z.unknown() }).strict(),
  z.object({ op: z.literal('set_title'), title: z.string().min(1).max(120) }).strict(),
]);

export type PatchOp = z.infer<typeof patchOpSchema>;

/**
 * Applies patch operations to a copy of the document. All or nothing: any
 * problem throws and the original stays untouched. Data sources and actions are
 * deliberately not patchable, so an agent cannot point a button at another tool.
 */
export function applyPatch(source: PageDocument, ops: PatchOp[]): PageDocument {
  const doc = structuredClone(source);
  const get = (nodeId: string) => {
    const node = doc.components.find((item) => item.id === nodeId);
    if (!node) throw new PageError(`找不到组件「${nodeId}」`);
    return node;
  };
  const listOf = (nodeId: string): string[] => {
    const node = get(nodeId);
    if (node.children === undefined) node.children = [];
    if (!Array.isArray(node.children)) throw new PageError(`「${nodeId}」的子组件由数据生成，不能直接增删`);
    return node.children as string[];
  };
  const parentOf = (nodeId: string) =>
    doc.components.find((node) => Array.isArray(node.children) && (node.children as unknown[]).includes(nodeId));
  const insert = (parentId: string, nodeId: string, where: { before?: string; after?: string }) => {
    if (where.before && where.after) throw new PageError('before 与 after 只能指定一个');
    const list = listOf(parentId);
    const target = where.before ?? where.after;
    if (!target) {
      list.push(nodeId);
      return;
    }
    const index = list.indexOf(target);
    if (index < 0) throw new PageError(`「${target}」不在「${parentId}」里`);
    list.splice(where.before ? index : index + 1, 0, nodeId);
  };
  const detach = (nodeId: string) => {
    const parent = parentOf(nodeId);
    if (!parent) return undefined;
    const list = parent.children as string[];
    const index = list.indexOf(nodeId);
    list.splice(index, 1);
    return { parentId: parent.id, after: list[index - 1] ?? null };
  };

  for (const op of ops) {
    switch (op.op) {
      case 'set_props': {
        const node = get(op.id) as Record<string, unknown>;
        for (const [key, value] of Object.entries(op.props)) {
          if (key === 'id' || key === 'component') throw new PageError('不能修改组件的 id 或类型');
          if (value === null) delete node[key];
          else node[key] = value;
        }
        break;
      }
      case 'add_component':
        if (doc.components.some((node) => node.id === op.component.id)) {
          throw new PageError(`组件 id 已存在：${op.component.id}`);
        }
        doc.components.push(op.component);
        insert(op.parentId, op.component.id, op);
        break;
      case 'remove_component': {
        if (op.id === 'root') throw new PageError('不能删除 root');
        get(op.id);
        if (!detach(op.id) && !doc.hidden?.[op.id]) throw new PageError(`「${op.id}」由模板引用，不能删除`);
        // Drop the node and every descendant nothing else refers to.
        const queue = [op.id];
        while (queue.length > 0) {
          const current = queue.shift()!;
          if (doc.components.some((node) => childIds(node).includes(current))) continue;
          const node = doc.components.find((item) => item.id === current);
          if (!node) continue;
          queue.push(...childIds(node));
          doc.components = doc.components.filter((item) => item.id !== current);
          if (doc.hidden) delete doc.hidden[current];
        }
        break;
      }
      case 'move_component': {
        get(op.id);
        const target = op.before ?? op.after;
        if (target === op.id) throw new PageError('不能移动到自己旁边');
        const parentId = op.parentId ?? (target ? parentOf(target)?.id : undefined);
        if (!parentId) throw new PageError('移动组件需要 before、after 或 parentId');
        if (!detach(op.id)) throw new PageError(`「${op.id}」当前未显示，无法移动`);
        insert(parentId, op.id, op);
        break;
      }
      case 'set_visible': {
        get(op.id);
        doc.hidden ??= {};
        if (!op.visible) {
          if (doc.hidden[op.id]) break;
          const place = detach(op.id);
          if (!place) throw new PageError(`「${op.id}」不能隐藏`);
          doc.hidden[op.id] = place;
        } else if (doc.hidden[op.id]) {
          const place = doc.hidden[op.id];
          const list = listOf(place.parentId);
          const index = place.after === null ? 0 : list.indexOf(place.after) + 1;
          list.splice(place.after !== null && index === 0 ? list.length : index, 0, op.id);
          delete doc.hidden[op.id];
        }
        break;
      }
      case 'set_state': {
        const [head] = op.path.slice(1).split('/');
        if (Object.keys(doc.data).some((path) => path.slice(1).split('/')[0] === head)) {
          throw new PageError(`${op.path} 是业务数据，请调用对应的工具修改`);
        }
        if (/(?:^|\/)(?:__proto__|constructor|prototype)(?:\/|$)/.test(op.path)) throw new PageError('非法路径');
        const keys = op.path.slice(1).split('/');
        let target = doc.state as Record<string, unknown>;
        for (const key of keys.slice(0, -1)) {
          if (!target[key] || typeof target[key] !== 'object') target[key] = {};
          target = target[key] as Record<string, unknown>;
        }
        const last = keys.at(-1)!;
        const old = target[last];
        if (old !== undefined && old !== null && op.value !== null && typeof old !== typeof op.value) {
          throw new PageError(`${op.path} 的类型应为 ${typeof old}`);
        }
        target[last] = op.value;
        break;
      }
      case 'set_title':
        doc.title = op.title;
        break;
    }
  }
  if (doc.hidden && Object.keys(doc.hidden).length === 0) delete doc.hidden;
  return validatePage(doc);
}

export function describePatch(ops: PatchOp[]): string {
  const short = (value: unknown) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return text.length > 40 ? `${text.slice(0, 40)}…` : text;
  };
  return ops
    .map((op) => {
      switch (op.op) {
        case 'set_props': {
          const text = op.props.text ?? op.props.label;
          return typeof text === 'string'
            ? `把「${op.id}」的文案改为「${short(text)}」`
            : `修改「${op.id}」的 ${Object.keys(op.props).join('、')}`;
        }
        case 'add_component':
          return `添加组件「${op.component.id}」`;
        case 'remove_component':
          return `删除组件「${op.id}」`;
        case 'move_component':
          return `移动「${op.id}」`;
        case 'set_visible':
          return `${op.visible ? '显示' : '隐藏'}「${op.id}」`;
        case 'set_state':
          return `把 ${op.path} 设为 ${short(op.value)}`;
        case 'set_title':
          return `把页面标题改为「${short(op.title)}」`;
      }
    })
    .join('；');
}
