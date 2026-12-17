import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Copy,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { collectContainerPaths, diffDataPaths, isPlainRecord } from './trees';

interface DataNodeProps {
  name: string;
  path: string;
  value: unknown;
  depth: number;
  collapsed: Set<string>;
  onToggle: (path: string) => void;
  changed: Record<string, number>;
}

function leafClass(value: unknown): string {
  if (typeof value === 'string') return 'text-emerald-700 dark:text-emerald-400';
  if (typeof value === 'number') return 'text-amber-700 dark:text-amber-400';
  if (typeof value === 'boolean') return 'text-violet-700 dark:text-violet-400';
  return 'text-muted-foreground italic';
}

function formatLeaf(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return JSON.stringify(value);
  return String(value);
}

function compactPreview(value: unknown): string {
  try {
    const text = JSON.stringify(value);
    if (!text) return '';
    return text.length > 48 ? `${text.slice(0, 47)}…` : text;
  } catch {
    return String(value);
  }
}

function DataNode({ name, path, value, depth, collapsed, onToggle, changed }: DataNodeProps) {
  const isArray = Array.isArray(value);
  const isContainer = isArray || isPlainRecord(value);
  const flashClass = changed[path] ? 'animate-debug-flash' : undefined;
  const rowTitle = path || '/';
  const indent = { paddingLeft: `${depth * 14 + 6}px` };

  if (!isContainer) {
    return (
      <div
        className={cn(
          'group flex items-start gap-1 rounded-sm px-1 py-[2px] font-mono text-xs',
          flashClass,
        )}
        style={indent}
        title={rowTitle}
      >
        <span className="w-3 shrink-0" />
        <span className="shrink-0 text-sky-700 dark:text-sky-300">{name}</span>
        <span className="shrink-0 text-muted-foreground">:</span>
        <span className={cn('min-w-0 break-all whitespace-pre-wrap', leafClass(value))}>
          {formatLeaf(value)}
        </span>
        <span className="ml-auto hidden shrink-0 pl-2 text-[10px] text-muted-foreground/70 group-hover:inline">
          {rowTitle}
        </span>
      </div>
    );
  }

  const entries: [string, unknown][] = isArray
    ? value.map((item, index) => [String(index), item] as [string, unknown])
    : Object.entries(value);
  const expanded = !collapsed.has(path);

  return (
    <div>
      <div
        className={cn(
          'group flex items-start rounded-sm px-1 py-[2px] font-mono text-xs',
          flashClass,
        )}
        style={indent}
        title={rowTitle}
      >
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => onToggle(path)}
          className="flex min-w-0 flex-1 items-start gap-1 rounded-sm text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRight
            className={cn(
              'mt-0.5 size-3 shrink-0 text-muted-foreground transition-transform',
              expanded && 'rotate-90',
            )}
          />
          <span className="shrink-0 text-sky-700 dark:text-sky-300">{name}</span>
          <span className="shrink-0 text-muted-foreground">:</span>
          {expanded ? (
            <span className="text-muted-foreground">
              {isArray ? `[ ${entries.length} 项 ]` : `{ ${entries.length} 个键 }`}
            </span>
          ) : (
            <span className="truncate text-muted-foreground">{compactPreview(value)}</span>
          )}
        </button>
        <span className="ml-auto hidden shrink-0 pl-2 text-[10px] text-muted-foreground/70 group-hover:inline">
          {rowTitle}
        </span>
      </div>
      {expanded ? (
        <div>
          {entries.map(([childName, childValue]) => {
            const childPath = `${path}/${childName}`;
            return (
              <DataNode
                key={`${childPath}:${changed[childPath] ?? 0}`}
                name={childName}
                path={childPath}
                value={childValue}
                depth={depth + 1}
                collapsed={collapsed}
                onToggle={onToggle}
                changed={changed}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function DataTree({ value }: { value: unknown }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [changed, setChanged] = useState<Record<string, number>>({});
  const [copied, setCopied] = useState(false);
  const prevRef = useRef<unknown>(value);
  const cleanupTimer = useRef<number | null>(null);
  const copiedTimer = useRef<number | null>(null);

  // Diff immutable snapshots so every changed path flashes in real time.
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = value;
    if (Object.is(prev, value)) return;
    const paths = diffDataPaths(prev, value);
    if (paths.length === 0) return;
    const stamp = Date.now();
    setChanged((current) => {
      const next = { ...current };
      for (const path of paths) next[path] = stamp;
      return next;
    });
    if (cleanupTimer.current) window.clearTimeout(cleanupTimer.current);
    cleanupTimer.current = window.setTimeout(() => {
      setChanged((current) => {
        const next: Record<string, number> = {};
        for (const [path, at] of Object.entries(current)) {
          if (Date.now() - at < 1300) next[path] = at;
        }
        return next;
      });
    }, 1400);
  }, [value]);

  useEffect(
    () => () => {
      if (cleanupTimer.current) window.clearTimeout(cleanupTimer.current);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const containerPaths = useMemo(() => collectContainerPaths(value), [value]);

  const toggle = (path: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
      setCopied(true);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-3.5 py-2">
        <div className="min-w-0">
          <div className="text-xs font-medium">实时数据模型</div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">
            变更路径闪烁高亮 · 悬停查看 JSON 路径 · {containerPaths.length} 个容器
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title="全部展开"
            aria-label="全部展开"
            onClick={() => setCollapsed(new Set())}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronsUp className="size-3.5" />
          </button>
          <button
            type="button"
            title="全部折叠"
            aria-label="全部折叠"
            onClick={() => setCollapsed(new Set(containerPaths))}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronsDown className="size-3.5" />
          </button>
          <button
            type="button"
            title="复制 JSON"
            aria-label="复制 JSON"
            onClick={() => void copyJson()}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </button>
        </div>
      </div>

      {value === undefined ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-muted-foreground">
          暂无数据模型，等待快照…
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-1 py-2">
          <DataNode
            name="/"
            path=""
            value={value}
            depth={0}
            collapsed={collapsed}
            onToggle={toggle}
            changed={changed}
          />
        </div>
      )}
    </div>
  );
}
