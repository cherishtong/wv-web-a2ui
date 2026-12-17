import { useMemo, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TOKEN_RE = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

function highlightJson(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    if (match[1] !== undefined) {
      if (match[2] !== undefined) {
        nodes.push(
          <span key={key++} className="text-sky-700 dark:text-sky-300">
            {match[1]}
          </span>,
          <span key={key++} className="text-muted-foreground">
            {match[2]}
          </span>,
        );
      } else {
        nodes.push(
          <span key={key++} className="text-emerald-700 dark:text-emerald-400">
            {match[1]}
          </span>,
        );
      }
    } else if (match[3] !== undefined) {
      nodes.push(
        <span key={key++} className="text-violet-700 dark:text-violet-400">
          {match[3]}
        </span>,
      );
    } else if (match[0] === 'null') {
      nodes.push(
        <span key={key++} className="text-muted-foreground italic">
          null
        </span>,
      );
    } else {
      nodes.push(
        <span key={key++} className="text-amber-700 dark:text-amber-400">
          {match[0]}
        </span>,
      );
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export function JsonView({ value, className }: { value: unknown; className?: string }) {
  const text = useMemo(() => {
    if (value === undefined) return 'undefined';
    try {
      return JSON.stringify(value, null, 2) ?? String(value);
    } catch {
      return String(value);
    }
  }, [value]);
  const nodes = useMemo(() => highlightJson(text), [text]);
  return (
    <pre
      className={cn(
        'font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-foreground/90',
        className,
      )}
    >
      {nodes}
    </pre>
  );
}
