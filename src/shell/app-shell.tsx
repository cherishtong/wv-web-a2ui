import { useEffect, useState, useSyncExternalStore } from 'react';
import { A2uiSurface } from '@a2ui/react';
import { Bug, RefreshCw, SquareCheckBig, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ensureRuntimeStarted, runtime } from '@/a2ui/client';
import type { ConnectionStatus } from '@/a2ui/runtime';
import { A2uiDebugger } from '@/debug/a2ui-debugger';
import { Button } from '@/ui/button';
import { Skeleton } from '@/ui/skeleton';
import { ThemeToggle } from './theme-toggle';

const statusMeta: Record<
  ConnectionStatus,
  { label: string; dot: string; pulse?: boolean; text?: string }
> = {
  connecting: { label: '连接中', dot: 'bg-amber-500', pulse: true },
  connected: { label: '实时同步', dot: 'bg-emerald-500' },
  reconnecting: { label: '重连中', dot: 'bg-amber-500', pulse: true },
  error: { label: '连接失败', dot: 'bg-destructive', text: 'text-destructive' },
};

function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const meta = statusMeta[status];
  return (
    <div
      role="status"
      aria-live="polite"
      title={`与服务器的实时连接：${meta.label}`}
      className="inline-flex h-9 items-center gap-2 rounded-lg border bg-background/60 px-2.5 text-xs font-medium text-muted-foreground shadow-xs"
    >
      <span className="relative flex size-2">
        {meta.pulse ? (
          <span
            className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-60', meta.dot)}
          />
        ) : null}
        <span className={cn('relative inline-flex size-2 rounded-full', meta.dot)} />
      </span>
      <span className={cn('hidden sm:inline', meta.text)}>{meta.label}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="正在加载页面">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        <Skeleton className="h-5 w-24 rounded-full" />
      </div>
      <div className="rounded-xl border bg-card p-4 shadow-sm sm:p-5">
        <div className="flex gap-2">
          <Skeleton className="h-9 flex-1" />
          <Skeleton className="h-9 w-21" />
        </div>
      </div>
      <div className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-5">
          {[0, 1, 2].map((item) => (
            <div key={item} className="flex items-center gap-3">
              <Skeleton className="size-4 rounded-[4px]" />
              <Skeleton className={cn('h-4', item === 1 ? 'w-1/2' : 'w-2/3')} />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">正在加载…</span>
    </div>
  );
}

function ErrorState() {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed bg-card px-6 py-14 text-center shadow-sm"
    >
      <div className="flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <WifiOff aria-hidden="true" className="size-5" />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="font-medium">无法加载页面</p>
        <p className="max-w-xs text-sm leading-relaxed text-muted-foreground text-balance">
          连接服务器失败，请确认后端服务已启动后重试。
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={() => void runtime.start('/todos')}>
        <RefreshCw aria-hidden="true" />
        重新连接
      </Button>
    </div>
  );
}

export function AppShell() {
  const [debuggerOpen, setDebuggerOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  });

  useEffect(() => {
    ensureRuntimeStarted('/todos');
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setDebuggerOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const surfaces = useSyncExternalStore(runtime.subscribe, runtime.getSurfaces, runtime.getSurfaces);
  const status = useSyncExternalStore(
    runtime.subscribeStatus,
    runtime.getStatus,
    runtime.getStatus,
  );

  const surface = surfaces.find((candidate) => candidate.id === runtime.surfaceId) ?? surfaces[0];

  return (
    <div className="relative flex min-h-svh flex-col">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--primary)_7%,transparent),transparent_65%)]"
      />

      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/75 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-3 px-4 sm:px-6">
          <a
            href="/"
            className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            onClick={(event) => event.preventDefault()}
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <SquareCheckBig aria-hidden="true" className="size-4.5" />
            </span>
            <span className="flex items-baseline gap-2">
              <span className="text-[15px] font-semibold tracking-tight">轻待办</span>
              <span className="hidden text-xs text-muted-foreground sm:inline">A2UI × SQLite</span>
            </span>
          </a>
          <div className="flex items-center gap-2">
            <button
              type="button"
              title="A2UI 调试器 (Alt+D)"
              aria-label="A2UI 调试器"
              aria-pressed={debuggerOpen}
              onClick={() => setDebuggerOpen((open) => !open)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background/60 px-2.5 text-xs font-medium shadow-xs outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                debuggerOpen
                  ? 'border-primary/40 bg-accent text-accent-foreground'
                  : 'text-muted-foreground',
              )}
            >
              <Bug aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">调试器</span>
            </button>
            <ConnectionBadge status={status} />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 pt-10 pb-16 sm:px-6 sm:pt-14">
        {surface ? (
          <A2uiSurface surface={surface as any} />
        ) : status === 'error' ? (
          <ErrorState />
        ) : (
          <LoadingState />
        )}
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-between gap-1 px-4 py-5 text-center text-xs text-muted-foreground sm:flex-row sm:gap-3 sm:px-6 sm:text-left">
          <span>界面由 SQLite 中的 A2UI 模板描述，React 运行时渲染。</span>
          <span className="tabular-nums">乐观更新 · 实时同步</span>
        </div>
      </footer>

      <A2uiDebugger open={debuggerOpen} onOpenChange={setDebuggerOpen} />
    </div>
  );
}
