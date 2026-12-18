/**
 * Pure helpers behind the live debugger: turn the runtime's surface models
 * (components + data model) into inspectable trees without touching React.
 */
import type { DataModel, SurfaceModel } from '@a2ui/web_core';

export type JsonRecord = Record<string, unknown>;

export interface ComponentTreeNode {
  /** Stable-enough React key and selection key. */
  key: string;
  id: string;
  type: string;
  /** Data context path this instance renders against (e.g. `/todos/0`). */
  basePath: string;
  instanceIndex?: number;
  /** Template preview rendered when the bound list is empty. */
  ghost?: boolean;
  slot?: 'empty';
  /** Whether a matching DOM element exists right now. */
  active: boolean;
  missing?: boolean;
  props: JsonRecord;
  children: ComponentTreeNode[];
  /** Number of template items not rendered in the tree because of the cap. */
  truncated?: number;
}

const MAX_TEMPLATE_INSTANCES = 40;

export function isPlainRecord(value: unknown): value is JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isPathBinding(value: unknown): value is { '@path': string } {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    typeof (value as JsonRecord)['@path'] === 'string'
  );
}

/** Resolve a possibly-relative JSON pointer against a template scope path. */
export function resolveDataPath(basePath: string, path: string): string {
  if (!path) return basePath || '/';
  if (path.startsWith('/')) return path;
  if (!basePath || basePath === '/') return `/${path}`;
  return `${basePath.replace(/\/$/, '')}/${path}`;
}

/** Replace every `{ "@path": ... }` binding with its resolved value. */
export function resolveBindings(value: unknown, basePath: string, data: DataModel): unknown {
  if (isPathBinding(value)) {
    return data.get(resolveDataPath(basePath, value['@path']));
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveBindings(item, basePath, data));
  }
  if (isPlainRecord(value)) {
    const out: JsonRecord = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = resolveBindings(inner, basePath, data);
    }
    return out;
  }
  return value;
}

type ChildSource =
  | { kind: 'id'; id: string }
  | { kind: 'template'; componentId: string; path: string };

interface ChildEntry {
  source: ChildSource;
  slot?: 'empty';
}

function parseToken(token: unknown, basePath: string): ChildSource | null {
  if (typeof token === 'string') return { kind: 'id', id: token };
  if (!token || typeof token !== 'object' || Array.isArray(token)) return null;
  const record = token as JsonRecord;
  const componentId =
    typeof record.componentId === 'string'
      ? record.componentId
      : typeof record.id === 'string'
        ? record.id
        : undefined;
  if (!componentId) return null;
  const rawPath =
    typeof record.path === 'string'
      ? record.path
      : typeof record.basePath === 'string'
        ? record.basePath
        : undefined;
  if (rawPath !== undefined) {
    return { kind: 'template', componentId, path: resolveDataPath(basePath, rawPath) };
  }
  return { kind: 'id', id: componentId };
}

function childEntriesOf(props: JsonRecord, basePath: string): ChildEntry[] {
  const entries: ChildEntry[] = [];
  const { children, empty } = props;
  const rawChildren = Array.isArray(children) ? children : children == null ? [] : [children];
  for (const token of rawChildren) {
    const source = parseToken(token, basePath);
    if (source) entries.push({ source });
  }
  if (empty != null) {
    const source = parseToken(empty, basePath);
    if (source) entries.push({ source, slot: 'empty' });
  }
  return entries;
}

function listItemCount(props: JsonRecord, basePath: string, data: DataModel): number {
  const raw = props.children;
  if (typeof raw === 'string') return 1;
  if (Array.isArray(raw)) return raw.length;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as JsonRecord;
    const rawPath =
      typeof record.path === 'string'
        ? record.path
        : typeof record.basePath === 'string'
          ? record.basePath
          : undefined;
    if (rawPath !== undefined) {
      const list = data.get(resolveDataPath(basePath, rawPath));
      return Array.isArray(list) ? list.length : 0;
    }
    return 1;
  }
  return 0;
}

/** Build the live component tree (template lists expanded into instances). */
export function buildComponentTree(surface: SurfaceModel<any>): ComponentTreeNode | null {
  const components = surface.componentsModel.componentsMap;
  const data = surface.dataModel;
  if (!components.has(surface.rootId)) return null;

  function build(id: string, key: string, basePath: string, stack: Set<string>): ComponentTreeNode {
    const model = components.get(id);
    if (!model) {
      return {
        key,
        id,
        type: '未找到',
        basePath,
        active: false,
        missing: true,
        props: {},
        children: [],
      };
    }
    const props = (model.properties ?? {}) as JsonRecord;
    const node: ComponentTreeNode = {
      key,
      id,
      type: model.type,
      basePath,
      active: true,
      props,
      children: [],
    };
    if (stack.has(id)) return node;
    const nextStack = new Set(stack);
    nextStack.add(id);

    const itemCount = listItemCount(props, basePath, data);
    const entries = childEntriesOf(props, basePath);
    entries.forEach((entry, index) => {
      if (entry.source.kind === 'id') {
        const child = build(entry.source.id, `${key}/${entry.source.id}#${index}`, basePath, nextStack);
        if (entry.slot === 'empty') {
          child.slot = 'empty';
          child.active = itemCount === 0;
        }
        node.children.push(child);
        return;
      }

      const { componentId, path: templatePath } = entry.source;
      const value = data.get(templatePath);
      const count = Array.isArray(value) ? value.length : 0;
      const shown = Math.min(count, MAX_TEMPLATE_INSTANCES);
      const templateBase = templatePath.replace(/\/$/, '');
      for (let i = 0; i < shown; i += 1) {
        const instancePath = `${templateBase}/${i}`;
        const child = build(
          componentId,
          `${key}/${componentId}@${templatePath}[${i}]`,
          instancePath,
          nextStack,
        );
        child.instanceIndex = i;
        node.children.push(child);
      }
      if (count === 0) {
        const ghost = build(
          componentId,
          `${key}/${componentId}@${templatePath}[ghost]`,
          `${templateBase}/0`,
          nextStack,
        );
        ghost.ghost = true;
        ghost.active = false;
        node.children.push(ghost);
      }
      if (count > shown) node.truncated = (node.truncated ?? 0) + (count - shown);
    });
    return node;
  }

  return build(surface.rootId, surface.rootId, '', new Set());
}

export function findTreeNode(node: ComponentTreeNode | null, key: string): ComponentTreeNode | null {
  if (!node) return null;
  if (node.key === key) return node;
  for (const child of node.children) {
    const found = findTreeNode(child, key);
    if (found) return found;
  }
  return null;
}

export function countTreeNodes(node: ComponentTreeNode | null): number {
  if (!node) return 0;
  return 1 + node.children.reduce((sum, child) => sum + countTreeNodes(child), 0);
}

/** Keys of every node that has children, optionally skipping one key (the root). */
export function collectCollapsibleKeys(
  node: ComponentTreeNode,
  out: string[] = [],
  skipKey?: string,
): string[] {
  if (node.children.length > 0) {
    if (node.key !== skipKey) out.push(node.key);
    for (const child of node.children) collectCollapsibleKeys(child, out, skipKey);
  }
  return out;
}

export interface NodePreview {
  prop: string;
  bound: boolean;
  path?: string;
  value: unknown;
}

const previewProps: Record<string, string[]> = {
  Text: ['text'],
  Button: ['label', 'title'],
  Link: ['label', 'href'],
  Badge: ['text'],
  Input: ['value', 'placeholder'],
  Checkbox: ['checked'],
  Switch: ['checked', 'ariaLabel'],
  Select: ['value', 'label'],
  Slider: ['value', 'label'],
  Progress: ['value'],
  EmptyState: ['title', 'description'],
  Alert: ['title', 'description'],
  StatCard: ['value', 'label'],
  Avatar: ['name'],
  Icon: ['name'],
  Kbd: ['text'],
  Accordion: ['items'],
  Tabs: ['value'],
  TabsTrigger: ['label', 'value'],
  TabsContent: ['value'],
  DataTable: ['rows', 'columns'],
  CodeBlock: ['filename', 'code'],
  CommandTabs: ['value'],
  ColorSwatches: ['value'],
  ThemePreview: ['accent', 'base'],
  AreaChart: ['data', 'series'],
  BarChart: ['data', 'series'],
  DonutChart: ['data'],
  Sparkline: ['data'],
};

/** A short inline preview of the most meaningful prop of a node. */
export function nodePreview(node: ComponentTreeNode, data: DataModel | undefined): NodePreview | null {
  const keys = previewProps[node.type];
  if (!keys) return null;
  for (const prop of keys) {
    const raw = node.props[prop];
    if (raw === undefined) continue;
    if (isPathBinding(raw)) {
      const path = resolveDataPath(node.basePath, raw['@path']);
      return { prop, bound: true, path, value: data?.get(path) };
    }
    return { prop, bound: false, value: raw };
  }
  return null;
}

export function formatPreviewValue(value: unknown, maxLength = 42): string {
  let text: string;
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') text = JSON.stringify(value);
  else if (typeof value === 'object' && value !== null) text = JSON.stringify(value);
  else text = String(value);
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/** Data-model paths whose primitive value changed between two snapshots. */
export function diffDataPaths(prev: unknown, next: unknown, path = '', out: string[] = []): string[] {
  if (Object.is(prev, next)) return out;

  if (Array.isArray(prev) && Array.isArray(next)) {
    const max = Math.max(prev.length, next.length);
    for (let i = 0; i < max; i += 1) {
      const childPath = `${path}/${i}`;
      if (i >= next.length || i >= prev.length) out.push(childPath);
      else diffDataPaths(prev[i], next[i], childPath, out);
    }
    return out;
  }

  if (isPlainRecord(prev) && isPlainRecord(next)) {
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    for (const key of keys) {
      const childPath = `${path}/${key}`;
      if (!(key in next) || !(key in prev)) out.push(childPath);
      else diffDataPaths(prev[key], next[key], childPath, out);
    }
    return out;
  }

  out.push(path || '/');
  return out;
}

/** Every container path in a JSON value (used by expand/collapse all). */
export function collectContainerPaths(value: unknown, path = '', out: string[] = []): string[] {
  if (Array.isArray(value)) {
    out.push(path);
    value.forEach((item, index) => collectContainerPaths(item, `${path}/${index}`, out));
  } else if (isPlainRecord(value)) {
    out.push(path);
    for (const [key, inner] of Object.entries(value)) {
      collectContainerPaths(inner, `${path}/${key}`, out);
    }
  }
  return out;
}

export function countLeafValues(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + countLeafValues(item), 0);
  if (isPlainRecord(value)) {
    return Object.values(value).reduce((sum: number, inner) => sum + countLeafValues(inner), 0);
  }
  return 1;
}

/** JSON-safe deep clone used to get immutable data-model snapshots for diffing. */
export function cloneJson<T>(value: T): T {
  if (value === undefined) return value;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}
