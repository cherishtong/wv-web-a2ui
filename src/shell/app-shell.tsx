import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { A2uiSurface } from '@a2ui/react';
import {
  ArrowRight,
  Blocks,
  Boxes,
  Bug,
  ChartLine,
  Code2,
  Command,
  Github,
  Menu,
  MessageSquare,
  Palette,
  RefreshCw,
  Search,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ensureRuntimeStarted, runtime } from '@/a2ui/client';
import type { ConnectionStatus } from '@/a2ui/runtime';
import { ChatPanel } from '@/chat/chat-panel';
import { A2uiDebugger } from '@/debug/a2ui-debugger';
import { Button, buttonVariants } from '@/ui/button';
import { Skeleton } from '@/ui/skeleton';
import { CommandPalette } from './command-palette';
import { ThemeToggle } from './theme-toggle';

const GITHUB_URL = 'https://github.com/cherishtong/wv-web-a2ui';

const navLinks: Array<{ label: string; hash: string }> = [
  { label: '组件', hash: '#components' },
  { label: '区块', hash: '#blocks' },
  { label: '图表', hash: '#charts' },
  { label: '主题', hash: '#themes' },
  { label: '协议', hash: '#protocol' },
];

const mobileNavLinks: Array<{ label: string; hint: string; hash: string; icon: LucideIcon }> = [
  { label: '组件目录', hint: '按钮、表单、标签页与提示', hash: '#components', icon: Blocks },
  { label: '区块模板', hint: '登录、定价与系统状态', hash: '#blocks', icon: Boxes },
  { label: '数据图表', hint: '面积图、柱状图与环形图', hash: '#charts', icon: ChartLine },
  { label: '主题工坊', hint: '实时调整颜色与圆角', hash: '#themes', icon: Palette },
  { label: '协议与源码', hint: 'A2UI v1.0 模板与同步', hash: '#protocol', icon: Code2 },
];

function jumpToHash(hash: string) {
  const target = document.getElementById(hash.replace(/^#/, ''));
  if (target) {
    try {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      target.scrollIntoView();
    }
  }
  try {
    window.history.replaceState(null, '', hash);
  } catch {
    /* ignore */
  }
}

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
            className={cn(
              'absolute inline-flex size-full animate-ping rounded-full opacity-60',
              meta.dot,
            )}
          />
        ) : null}
        <span className={cn('relative inline-flex size-2 rounded-full', meta.dot)} />
      </span>
      <span className={cn('hidden md:inline', meta.text)}>{meta.label}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <div
      className="mx-auto flex w-full max-w-7xl flex-col items-center gap-10 px-4 py-16 sm:px-6 sm:py-24"
      role="status"
      aria-label="正在加载页面"
    >
      <div className="flex w-full max-w-3xl flex-col items-center gap-4">
        <Skeleton className="h-8 w-56 rounded-full" />
        <Skeleton className="h-14 w-full max-w-2xl" />
        <Skeleton className="h-14 w-3/4 max-w-xl" />
        <Skeleton className="mt-2 h-5 w-full max-w-lg" />
        <div className="mt-4 flex items-center gap-3">
          <Skeleton className="h-10 w-32 rounded-xl" />
          <Skeleton className="h-10 w-36 rounded-xl" />
        </div>
        <Skeleton className="mt-2 h-11 w-full max-w-xl rounded-xl" />
      </div>
      <div className="flex w-full max-w-6xl flex-col gap-4 rounded-2xl border bg-card p-4 shadow-xl sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-7 w-52" />
          </div>
          <Skeleton className="h-8 w-28 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="size-8 rounded-lg" />
              </div>
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-8 w-full rounded-md" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 rounded-xl lg:col-span-2" />
          <Skeleton className="h-64 rounded-xl" />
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
      className="mx-auto my-20 flex w-[calc(100%-2rem)] max-w-md flex-col items-center justify-center gap-4 rounded-2xl border border-dashed bg-card px-6 py-14 text-center shadow-sm"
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
  const [chatOpen, setChatOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('chat') === '1';
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    ensureRuntimeStarted('/todos');
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setDebuggerOpen((open) => {
          const next = !open;
          if (next) setChatOpen(false);
          return next;
        });
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        setChatOpen((open) => {
          const next = !open;
          if (next) setDebuggerOpen(false);
          return next;
        });
        return;
      }
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openDebuggerFromPalette = useCallback(() => {
    setChatOpen(false);
    setDebuggerOpen(true);
  }, []);

  const openChatFromPalette = useCallback(() => {
    setDebuggerOpen(false);
    setChatOpen(true);
  }, []);

  const surfaces = useSyncExternalStore(runtime.subscribe, runtime.getSurfaces, runtime.getSurfaces);
  const status = useSyncExternalStore(
    runtime.subscribeStatus,
    runtime.getStatus,
    runtime.getStatus,
  );

  const surface = surfaces.find((candidate) => candidate.id === runtime.surfaceId) ?? surfaces[0];

  const goTo = (hash: string) => {
    setMobileOpen(false);
    setPaletteOpen(false);
    jumpToHash(hash);
  };

  return (
    <div className="relative flex min-h-svh flex-col">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="bg-grid-fade absolute inset-x-0 top-0 h-[760px]" />
        <div className="page-glow absolute top-[-260px] left-1/2 h-[620px] w-[min(1100px,92vw)] -translate-x-1/2 rounded-full blur-2xl" />
      </div>

      <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/75 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 lg:gap-6">
            <a
              href="/"
              aria-label="a2ui/ui 首页"
              className="flex shrink-0 items-center gap-2 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              onClick={(event) => {
                event.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                <Blocks aria-hidden="true" className="size-4" />
              </span>
              <span className="flex items-baseline gap-1">
                <span className="text-[15px] font-semibold tracking-tight">a2ui</span>
                <span className="font-mono text-[15px] font-medium text-muted-foreground">/ui</span>
              </span>
              <span className="hidden rounded-full border border-border/80 px-1.5 py-px font-mono text-[10px] leading-4 text-muted-foreground sm:inline">
                v1.0
              </span>
            </a>

            <nav aria-label="主导航" className="hidden items-center gap-0.5 lg:flex">
              {navLinks.map((link) => (
                <a
                  key={link.hash}
                  href={link.hash}
                  onClick={(event) => {
                    event.preventDefault();
                    goTo(link.hash);
                  }}
                  className="inline-flex h-8 items-center rounded-md px-3 text-sm text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="打开命令面板"
              className="hidden h-9 w-48 items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 text-sm text-muted-foreground shadow-xs transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 md:inline-flex xl:w-56"
            >
              <span className="inline-flex items-center gap-2">
                <Search aria-hidden="true" className="size-3.5" />
                搜索文档…
              </span>
              <span className="inline-flex items-center gap-0.5">
                <kbd className="inline-flex h-5 items-center rounded border bg-background px-1.5 font-mono text-[10px] text-muted-foreground">
                  ⌘
                </kbd>
                <kbd className="inline-flex h-5 items-center rounded border bg-background px-1.5 font-mono text-[10px] text-muted-foreground">
                  K
                </kbd>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="打开命令面板"
              className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'md:hidden')}
            >
              <Search aria-hidden="true" className="size-4" />
            </button>

            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer noopener"
              aria-label="GitHub 仓库"
              title="GitHub 仓库"
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
                'hidden sm:inline-flex',
              )}
            >
              <Github aria-hidden="true" className="size-4" />
            </a>

            <ConnectionBadge status={status} />
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>

            <button
              type="button"
              title="对话编辑页面 (Alt+C)"
              aria-label="对话编辑页面"
              aria-pressed={chatOpen}
              onClick={() =>
                setChatOpen((open) => {
                  const next = !open;
                  if (next) setDebuggerOpen(false);
                  return next;
                })
              }
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background/60 px-2.5 text-xs font-medium shadow-xs outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                chatOpen
                  ? 'border-primary/40 bg-accent text-accent-foreground'
                  : 'text-muted-foreground',
              )}
            >
              <MessageSquare aria-hidden="true" className="size-3.5" />
              <span className="hidden lg:inline">对话</span>
            </button>

            <button
              type="button"
              title="A2UI 调试器 (Alt+D)"
              aria-label="A2UI 调试器"
              aria-pressed={debuggerOpen}
              onClick={() =>
                setDebuggerOpen((open) => {
                  const next = !open;
                  if (next) setChatOpen(false);
                  return next;
                })
              }
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background/60 px-2.5 text-xs font-medium shadow-xs outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                debuggerOpen
                  ? 'border-primary/40 bg-accent text-accent-foreground'
                  : 'text-muted-foreground',
              )}
            >
              <Bug aria-hidden="true" className="size-3.5" />
              <span className="hidden lg:inline">调试器</span>
            </button>

            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileOpen(true)}
              className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'lg:hidden')}
            >
              <Menu aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative flex w-full flex-1 flex-col">
        {surface ? (
          <A2uiSurface surface={surface as any} />
        ) : status === 'error' ? (
          <ErrorState />
        ) : (
          <LoadingState />
        )}
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenDebugger={openDebuggerFromPalette}
        onOpenChat={openChatFromPalette}
      />

      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-x-3 top-[4.25rem] z-50 overflow-hidden rounded-2xl border border-border/80 bg-popover p-3 text-popover-foreground shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2"
          >
            <DialogPrimitive.Title className="sr-only">导航菜单</DialogPrimitive.Title>
            <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-2">
              <span className="font-mono text-[11px] font-medium tracking-widest text-muted-foreground uppercase">
                导航
              </span>
              <button
                type="button"
                aria-label="关闭导航菜单"
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
            <nav aria-label="移动端导航" className="flex flex-col gap-0.5">
              {mobileNavLinks.map((link) => {
                const Icon = link.icon;
                return (
                  <button
                    key={link.hash}
                    type="button"
                    onClick={() => goTo(link.hash)}
                    className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/40 text-muted-foreground">
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-medium">{link.label}</span>
                      <span className="truncate text-xs text-muted-foreground">{link.hint}</span>
                    </span>
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                );
              })}
            </nav>
            <div className="mt-2 flex flex-col gap-0.5 border-t border-border/70 pt-2">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setPaletteOpen(true);
                }}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Command aria-hidden="true" className="size-4 text-muted-foreground" />
                打开命令面板
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setDebuggerOpen(false);
                  setChatOpen(true);
                }}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <MessageSquare aria-hidden="true" className="size-4 text-muted-foreground" />
                对话编辑页面
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setChatOpen(false);
                  setDebuggerOpen(true);
                }}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Bug aria-hidden="true" className="size-4 text-muted-foreground" />
                打开 A2UI 调试器
              </button>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Github aria-hidden="true" className="size-4 text-muted-foreground" />
                GitHub 仓库
              </a>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/35 px-3 py-2 sm:hidden">
              <span className="text-xs font-medium text-muted-foreground">主题</span>
              <ThemeToggle />
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <ChatPanel
        open={chatOpen}
        onOpenChange={(next) => {
          setChatOpen(next);
          if (next) setDebuggerOpen(false);
        }}
        surfaceId={surface?.id ?? runtime.surfaceId}
      />
      <A2uiDebugger open={debuggerOpen} onOpenChange={setDebuggerOpen} />
    </div>
  );
}
