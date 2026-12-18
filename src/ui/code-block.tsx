import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

const TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:const|let|var|function|return|if|else|for|while|async|await|import|export|from|default|new|true|false|null|undefined|type|interface|extends|select|from|where|insert|into|values)\b)|(\b\d+(?:\.\d+)?\b)/g;

function highlightLine(line: string): ReactNode[] {
  if (!line) return [' '];
  const out: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(line)) !== null) {
    if (match.index > cursor) out.push(line.slice(cursor, match.index));
    const [full, comment, str, keyword, num] = match;
    if (comment !== undefined) {
      out.push(
        <span key={key++} className="text-zinc-500 italic">
          {comment}
        </span>,
      );
    } else if (str !== undefined) {
      const isKey = /^\s*:/.test(line.slice(match.index + full.length));
      out.push(
        <span
          key={key++}
          className={isKey ? 'text-sky-300' : 'text-emerald-300'}
        >
          {str}
        </span>,
      );
    } else if (keyword !== undefined) {
      out.push(
        <span key={key++} className="text-violet-300">
          {keyword}
        </span>,
      );
    } else if (num !== undefined) {
      out.push(
        <span key={key++} className="text-amber-300">
          {num}
        </span>,
      );
    } else {
      out.push(full);
    }
    cursor = match.index + full.length;
  }
  if (cursor < line.length) out.push(line.slice(cursor));
  return out;
}

export function CodeBlock({
  code,
  language = 'text',
  filename,
  lineNumbers = true,
  maxHeight,
  className,
}: {
  code: string;
  language?: string;
  filename?: string;
  lineNumbers?: boolean;
  maxHeight?: number;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );
  const lines = useMemo(() => String(code ?? '').replace(/\n$/, '').split('\n'), [code]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(String(code ?? ''));
      setCopied(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div
      data-slot="code-block"
      className={cn(
        'overflow-hidden rounded-xl border border-white/10 bg-[#09090b] text-zinc-100 shadow-lg',
        className,
      )}
    >
      <div className="flex h-10 items-center gap-2 border-b border-white/10 bg-white/[0.025] px-3.5">
        <span className="flex items-center gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-[#ff5f57]/80" />
          <span className="size-2.5 rounded-full bg-[#febc2e]/80" />
          <span className="size-2.5 rounded-full bg-[#28c840]/80" />
        </span>
        <span className="ml-1.5 min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-400">
          {filename || language}
        </span>
        {filename && language ? (
          <span className="hidden rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline">
            {language}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void copy()}
          title="复制代码"
          aria-label="复制代码"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/30"
        >
          {copied ? (
            <Check className="size-3.5 text-emerald-400" />
          ) : (
            <Copy className="size-3.5" />
          )}
        </button>
      </div>
      <div
        className="overflow-auto p-4"
        style={maxHeight ? { maxHeight } : undefined}
      >
        <pre className="font-mono text-[11.5px] leading-6 sm:text-xs">
          {lines.map((line, index) => (
            <div key={index} className="flex min-w-max">
              {lineNumbers ? (
                <span
                  aria-hidden="true"
                  className="w-7 shrink-0 pr-4 text-right text-zinc-600 select-none"
                >
                  {index + 1}
                </span>
              ) : null}
              <span className="whitespace-pre">{highlightLine(line)}</span>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}
