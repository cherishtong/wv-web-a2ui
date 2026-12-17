import { useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  ChevronDown,
  Radio,
  Send,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
  Unplug,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DebugEvent, DebugEventKind } from '@/a2ui/runtime';
import { JsonView } from './json-view';

const kindMeta: Record<
  DebugEventKind,
  { label: string; icon: LucideIcon; chip: string }
> = {
  snapshot: {
    label: '快照',
    icon: Camera,
    chip: 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  action: {
    label: '动作',
    icon: Send,
    chip: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  local: {
    label: '乐观',
    icon: Sparkles,
    chip: 'border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
  sse: {
    label: 'SSE',
    icon: Radio,
    chip: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  rollback: {
    label: '回滚',
    icon: Undo2,
    chip: 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  error: {
    label: '错误',
    icon: TriangleAlert,
    chip: 'border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300',
  },
  gap: {
    label: '缺口',
    icon: Unplug,
    chip: 'border-orange-500/25 bg-orange-500/10 text-orange-700 dark:text-orange-300',
  },
};

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

export function EventLog({
  events,
  onClear,
}: {
  events: DebugEvent[];
  onClear: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const ordered = useMemo(() => [...events].reverse(), [events]);

  const toggle = (id: number) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-3.5 py-2">
        <div className="min-w-0">
          <div className="text-xs font-medium">事件时间线</div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">
            {events.length} 条事件 · 最新在上 · 点击展开载荷
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          disabled={events.length === 0}
          title="清空事件记录"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40"
        >
          <Trash2 className="size-3.5" />
          清空
        </button>
      </div>

      {ordered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
          <Activity className="size-5 opacity-60" />
          <p className="text-xs">还没有事件</p>
          <p className="text-[11px] text-muted-foreground/80">
            快照、乐观更新、动作请求与 SSE 消息都会实时记录在这里。
          </p>
        </div>
      ) : (
        <ol className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-auto p-2.5">
          {ordered.map((event) => {
            const meta = kindMeta[event.kind] ?? kindMeta.action;
            const Icon = meta.icon;
            const isOpen = expanded.has(event.id);
            const hasDetail = event.detail !== undefined;
            return (
              <li
                key={event.id}
                data-debug-event={event.kind}
                className="shrink-0 overflow-hidden rounded-lg border bg-card/70 shadow-xs"
              >
                <button
                  type="button"
                  aria-expanded={hasDetail ? isOpen : undefined}
                  onClick={() => hasDetail && toggle(event.id)}
                  disabled={!hasDetail}
                  className="flex w-full items-start gap-2 px-2.5 py-2 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/40 disabled:cursor-default"
                >
                  <span
                    className={cn(
                      'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-md border',
                      meta.chip,
                    )}
                  >
                    <Icon className="size-3" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs leading-snug font-medium break-words">
                      {event.title}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground tabular-nums">
                        #{event.id}
                      </span>
                      <span>{meta.label}</span>
                      <span className="font-mono tabular-nums">{formatTime(event.at)}</span>
                    </span>
                  </span>
                  {hasDetail ? (
                    <ChevronDown
                      className={cn(
                        'mt-1 size-3.5 shrink-0 text-muted-foreground transition-transform',
                        isOpen && 'rotate-180',
                      )}
                    />
                  ) : null}
                </button>
                {isOpen && hasDetail ? (
                  <div className="max-h-64 overflow-auto border-t bg-muted/30 p-2">
                    <JsonView value={event.detail} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
