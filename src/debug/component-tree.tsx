import { useId, useState } from 'react';
import type { DataModel } from '@a2ui/web_core';
import {
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Crosshair,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { JsonView } from './json-view';
import {
  collectCollapsibleKeys,
  countTreeNodes,
  findTreeNode,
  formatPreviewValue,
  nodePreview,
  resolveBindings,
  type ComponentTreeNode,
} from './trees';

const typeTone: Record<string, string> = {
  Column: 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  Row: 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  Card: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  List: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  Text: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  Badge: 'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300',
  Input: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  Checkbox: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  Button: 'border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  EmptyState: 'border-slate-500/25 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  Spinner: 'border-slate-500/25 bg-slate-500/10 text-slate-700 dark:text-slate-300',
};

function typeChipClass(type: string): string {
  return typeTone[type] ?? 'border-border bg-muted text-muted-foreground';
}

function previewTone(value: unknown): string {
  if (typeof value === 'string') return 'text-emerald-700 dark:text-emerald-400';
  if (typeof value === 'number') return 'text-amber-700 dark:text-amber-400';
  if (typeof value === 'boolean') return 'text-violet-700 dark:text-violet-400';
  return 'text-muted-foreground italic';
}

interface NodeRowProps {
  node: ComponentTreeNode;
  depth: number;
  collapsed: Set<string>;
  onToggle: (key: string) => void;
  selectedKey: string | null;
  onSelect: (node: ComponentTreeNode | null) => void;
  data: DataModel | undefined;
}

function NodeRow({ node, depth, collapsed, onToggle, selectedKey, onSelect, data }: NodeRowProps) {
  const hasChildren = node.children.length > 0;
  const isCollapsed = collapsed.has(node.key);
  const selected = selectedKey === node.key;
  const preview = nodePreview(node, data);

  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={hasChildren ? !isCollapsed : undefined}
      data-debug-node={node.id}
      data-debug-path={node.basePath || undefined}
    >
      <div
        className={cn(
          'group flex h-7 items-center gap-1 rounded-md pr-1.5 text-xs transition-colors',
          selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50',
        )}
        style={{ paddingLeft: `${depth * 12 + 4}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={isCollapsed ? '展开子节点' : '折叠子节点'}
            onClick={() => onToggle(node.key)}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none transition-colors hover:bg-background/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <ChevronRight
              className={cn('size-3 transition-transform', !isCollapsed && 'rotate-90')}
            />
          </button>
        ) : (
          <span className="size-5 shrink-0" />
        )}

        <button
          type="button"
          onClick={() => onSelect(node)}
          title={node.basePath ? `${node.id} @ ${node.basePath}` : node.id}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span
            className={cn(
              'inline-flex h-5 shrink-0 items-center rounded border px-1 font-mono text-[10px] leading-none font-medium',
              typeChipClass(node.type),
            )}
          >
            {node.type}
          </span>
          <span
            className={cn(
              'truncate font-mono text-[11px]',
              node.ghost ? 'text-muted-foreground/70 italic' : 'text-foreground/90',
            )}
          >
            {node.id}
          </span>
          {node.instanceIndex !== undefined ? (
            <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground tabular-nums">
              #{node.instanceIndex + 1}
            </span>
          ) : null}
          {node.slot === 'empty' ? (
            <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">
              空态
            </span>
          ) : null}
          {node.ghost ? (
            <span className="shrink-0 text-[10px] text-muted-foreground">空列表</span>
          ) : null}
          {preview ? (
            <span className="ml-0.5 flex min-w-0 flex-1 items-center gap-1 truncate text-[11px]">
              {preview.bound ? (
                <span className="shrink-0 text-[10px] text-muted-foreground/80" title={preview.path}>
                  @
                </span>
              ) : null}
              <span className={cn('truncate', previewTone(preview.value))}>
                {formatPreviewValue(preview.value)}
              </span>
            </span>
          ) : null}
        </button>
      </div>

      {hasChildren && !isCollapsed ? (
        <div role="group">
          {node.children.map((child) => (
            <NodeRow
              key={child.key}
              node={child}
              depth={depth + 1}
              collapsed={collapsed}
              onToggle={onToggle}
              selectedKey={selectedKey}
              onSelect={onSelect}
              data={data}
            />
          ))}
          {node.truncated ? (
            <div
              className="py-1 font-mono text-[10px] text-muted-foreground"
              style={{ paddingLeft: `${(depth + 1) * 12 + 29}px` }}
            >
              … 还有 {node.truncated} 项未在树中展开
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SelectionDetail({
  node,
  data,
  onSelect,
}: {
  node: ComponentTreeNode;
  data: DataModel | undefined;
  onSelect: (node: ComponentTreeNode | null) => void;
}) {
  const rawId = useId();
  const resolvedId = useId();
  const resolved = data ? resolveBindings(node.props, node.basePath, data) : undefined;
  const hasProps = Object.keys(node.props).length > 0;
  const statusNote = node.missing
    ? '模板引用了不存在的组件。'
    : node.slot === 'empty'
      ? '列表当前非空，空状态组件不会渲染。'
      : node.ghost
        ? '绑定的列表为空：这是模板在空列表时的结构预览。'
        : null;

  return (
    <div className="shrink-0 border-t bg-muted/25 px-3.5 py-2.5">
      <div className="flex items-center gap-1.5">
        <span
          className={cn(
            'inline-flex h-5 shrink-0 items-center rounded border px-1 font-mono text-[10px] leading-none font-medium',
            typeChipClass(node.type),
          )}
        >
          {node.type}
        </span>
        <span className="min-w-0 truncate font-mono text-xs font-medium">{node.id}</span>
        {node.basePath ? (
          <span className="min-w-0 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {node.basePath}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => onSelect(node)}
          disabled={!node.active}
          title={node.active ? '在页面中滚动并高亮此元素' : '该节点当前未渲染'}
          className="ml-auto inline-flex h-6 shrink-0 items-center gap-1 rounded-md border bg-background px-1.5 text-[11px] font-medium shadow-xs outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-45"
        >
          <Crosshair className="size-3" />
          定位
        </button>
        <button
          type="button"
          title="取消选中"
          aria-label="取消选中"
          onClick={() => onSelect(null)}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {statusNote ? (
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{statusNote}</p>
      ) : null}

      {hasProps ? (
        <div className="mt-2 grid gap-2">
          <div>
            <div className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              原始属性 · @path 绑定
            </div>
            <div
              id={rawId}
              className="max-h-32 overflow-auto rounded-md border bg-background/80 p-2"
            >
              <JsonView value={node.props} />
            </div>
          </div>
          {resolved !== undefined ? (
            <div>
              <div className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                解析后的属性
              </div>
              <div
                id={resolvedId}
                className="max-h-32 overflow-auto rounded-md border bg-background/80 p-2"
              >
                <JsonView value={resolved} />
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-muted-foreground">该组件没有模板属性。</p>
      )}
    </div>
  );
}

export interface ComponentTreePanelProps {
  tree: ComponentTreeNode | null;
  data: DataModel | undefined;
  componentCount: number;
  selectedKey: string | null;
  onSelect: (node: ComponentTreeNode | null) => void;
}

export function ComponentTreePanel({
  tree,
  data,
  componentCount,
  selectedKey,
  onSelect,
}: ComponentTreePanelProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggle = (key: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => {
    if (!tree) return;
    // Keep the root open so its direct children stay visible as an overview.
    setCollapsed(new Set(collectCollapsibleKeys(tree, [], tree.key)));
  };

  const selectedNode = selectedKey && tree ? findTreeNode(tree, selectedKey) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-3.5 py-2">
        <div className="min-w-0">
          <div className="text-xs font-medium">实时组件树</div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">
            {componentCount} 个组件 · {countTreeNodes(tree)} 个节点 · 点击节点在页面中定位
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title="全部展开"
            aria-label="全部展开"
            onClick={expandAll}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronsUp className="size-3.5" />
          </button>
          <button
            type="button"
            title="全部折叠"
            aria-label="全部折叠"
            onClick={collapseAll}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronsDown className="size-3.5" />
          </button>
        </div>
      </div>

      {tree ? (
        <>
          <div
            role="tree"
            aria-label="A2UI 组件树"
            className="min-h-0 flex-1 overflow-auto px-1 py-2"
          >
            <NodeRow
              node={tree}
              depth={0}
              collapsed={collapsed}
              onToggle={toggle}
              selectedKey={selectedKey}
              onSelect={onSelect}
              data={data}
            />
          </div>
          {selectedNode ? (
            <SelectionDetail node={selectedNode} data={data} onSelect={onSelect} />
          ) : null}
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-muted-foreground">
          暂无组件模板，等待快照…
        </div>
      )}
    </div>
  );
}
