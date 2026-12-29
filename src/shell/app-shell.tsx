import { useCallback, useEffect, useState, useSyncExternalStore, type MouseEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { A2uiSurface } from '@a2ui/react';
import {
  Bug,
  ChevronRight,
  Command,
  File,
  FileQuestion,
  Menu,
  MessageSquare,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import type { NavPage } from '@shared/protocol';
import { cn } from '@/lib/utils';
import { ensureRuntimeStarted, navigate, runtime } from '@/a2ui/client';
import type { ConnectionStatus } from '@/a2ui/runtime';
import { iconMap } from '@/catalog/icons';
import { ChatPanel } from '@/chat/chat-panel';
import { A2uiDebugger } from '@/debug/a2ui-debugger';
import { Button, buttonVariants } from '@/ui/button';
import { Skeleton } from '@/ui/skeleton';
import { CommandPalette } from './command-palette';
import { ThemeToggle } from './theme-toggle';
import { LoginScreen } from './login-screen';
import { Brand } from './brand';

const statusMeta: Record<
  ConnectionStatus,
  { label: string; dot: string; pulse?: boolean; text?: string }
> = {
  connecting: { label: '连接中', dot: 'bg-amber-500', pulse: true },
  connected: { label: '实时同步', dot: 'bg-emerald-500' },
  reconnecting: { label: '重连中', dot: 'bg-amber-500', pulse: true },
  error: { label: '连接失败', dot: 'bg-destructive', text: 'text-destructive' },
  missing: { label: '页面不存在', dot: 'bg-muted-foreground' },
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
          <span className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-60', meta.dot)} />
        ) : null}
        <span className={cn('relative inline-flex size-2 rounded-full', meta.dot)} />
      </span>
      <span className={cn('hidden xl:inline', meta.text)}>{meta.label}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <div role="status" aria-label="正在加载页面" className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-6">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-64 w-full rounded-xl" />
      <span className="sr-only">正在加载…</span>
    </div>
  );
}

function Notice({ missing }: { missing: boolean }) {
  const Icon = missing ? FileQuestion : WifiOff;
  return (
    <div
      role="alert"
      className="mx-auto my-20 flex w-[calc(100%-2rem)] max-w-md flex-col items-center gap-4 rounded-2xl border border-dashed bg-card px-6 py-14 text-center"
    >
      <Icon aria-hidden="true" className="size-6 text-muted-foreground" />
      <div className="flex flex-col gap-1.5">
        <p className="font-medium">{missing ? '没有这个页面' : '无法加载页面'}</p>
        <p className="text-sm text-muted-foreground">
          {missing ? '它可能已被停用，可以在「插件」里重新启用。' : '连接服务器失败，请确认服务已启动。'}
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={() => void (missing ? navigate('/plugins') : runtime.start(runtime.route))}>
        {missing ? '查看插件' : '重新连接'}
      </Button>
    </div>
  );
}

function NavIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = iconMap[name ?? ''] ?? File;
  return <Icon aria-hidden="true" className={cn('size-4 shrink-0', className)} />;
}

/** Pages in sidebar order, one bucket per heading. Headings appear in the order of their first page. */
function groupPages(pages: NavPage[]): Array<{ group: string; pages: NavPage[] }> {
  const groups: Array<{ group: string; pages: NavPage[] }> = [];
  for (const page of pages) {
    const group = page.group || '其他';
    const found = groups.find((item) => item.group === group);
    if (found) found.pages.push(page);
    else groups.push({ group, pages: [page] });
  }
  return groups;
}

/** The console navigation: headings by module group, one row per page. Shared by the sidebar and the mobile sheet. */
function NavList({
  groups,
  route,
  onPick,
}: {
  groups: Array<{ group: string; pages: NavPage[] }>;
  route: string;
  onPick: (page: NavPage) => void;
}) {
  return (
    <nav aria-label="主导航" className="flex flex-col gap-4">
      {groups.map(({ group, pages }) => (
        <div key={group} role="group" aria-label={group} className="flex flex-col gap-0.5">
          <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground">{group}</div>
          {pages.map((page) => {
            const active = route === page.route;
            return (
              <a
                key={page.id}
                href={page.route}
                aria-current={active ? 'page' : undefined}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                  event.preventDefault();
                  onPick(page);
                }}
                className={cn(
                  'group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  active
                    ? 'bg-accent font-medium text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                <NavIcon name={page.icon} className={cn(active ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground')} />
                <span className="min-w-0 flex-1 truncate">{page.title}</span>
                {active ? <span aria-hidden="true" className="h-4 w-0.5 rounded-full bg-primary" /> : null}
              </a>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function AppShell() {
  const [auth, setAuth] = useState<'checking' | 'in' | 'out'>('checking');

  useEffect(() => {
    fetch('/api/me')
      .then((response) => setAuth(response.ok ? 'in' : 'out'))
      .catch(() => setAuth('out'));
    const onUnauthorized = () => setAuth('out');
    window.addEventListener('butler:unauthorized', onUnauthorized);
    return () => window.removeEventListener('butler:unauthorized', onUnauthorized);
  }, []);

  if (auth === 'checking') return <LoadingState />;
  if (auth === 'out') return <LoginScreen onLoggedIn={() => setAuth('in')} />;
  return <Shell />;
}

function Shell() {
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
    ensureRuntimeStarted();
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
  const status = useSyncExternalStore(runtime.subscribeStatus, runtime.getStatus, runtime.getStatus);
  const nav = useSyncExternalStore(runtime.subscribe, runtime.getNav, runtime.getNav);
  const surface = surfaces.find((candidate) => candidate.id === runtime.surfaceId);
  const pageDocument = runtime.page?.document;
  const groups = groupPages(nav);
  const current = nav.find((page) => page.route === runtime.route);

  useEffect(() => {
    document.title = pageDocument ? `${pageDocument.title} · 无为管家` : '无为管家';
  }, [pageDocument]);

  const goTo = (route: string) => {
    setMobileOpen(false);
    void navigate(route);
  };

  /** Links inside pages are plain anchors; keep same-site ones from reloading the app. */
  const onPageClick = (event: MouseEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const href = (event.target as Element).closest('a[href^="/"]:not([target])')?.getAttribute('href');
    if (!href) return;
    event.preventDefault();
    void navigate(href);
  };

  const toolButton = (open: boolean) =>
    cn(
      'inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background/60 px-2.5 text-xs font-medium shadow-xs outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
      open ? 'border-primary/40 bg-accent text-accent-foreground' : 'text-muted-foreground',
    );

  return (
    <div className="relative flex min-h-svh">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="bg-grid-fade absolute inset-x-0 top-0 h-[760px]" />
      </div>

      {/* Left navigation, like a cloud console: one heading per module group */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-border/60 bg-background/80 backdrop-blur-xl lg:flex">
        <div className="flex h-14 shrink-0 items-center border-b border-border/60 px-4">
          <a
            href="/"
            aria-label="无为管家首页"
            onClick={(event) => {
              event.preventDefault();
              const first = nav[0];
              if (first) goTo(first.route);
            }}
            className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Brand />
          </a>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
          <NavList groups={groups} route={runtime.route} onPick={(page) => goTo(page.route)} />
        </div>
        <div className="shrink-0 border-t border-border/60 px-4 py-2.5 text-[11px] text-muted-foreground">
          共 {nav.length} 个页面
        </div>
      </aside>

      <div className="flex min-h-svh min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-30 flex h-14 w-full shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-background/75 px-3 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileOpen(true)}
              className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'lg:hidden')}
            >
              <Menu aria-hidden="true" className="size-4" />
            </button>
            <span className="lg:hidden">
              <Brand />
            </span>
            {/* Console breadcrumb: module group › current page */}
            <nav aria-label="当前位置" className="hidden min-w-0 items-center gap-1.5 text-sm lg:flex">
              <span className="text-muted-foreground">{current?.group ?? '无为管家'}</span>
              {current ? (
                <>
                  <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{current.title}</span>
                </>
              ) : null}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="打开命令面板"
              className="hidden h-9 w-52 items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 text-sm text-muted-foreground shadow-xs transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 md:inline-flex xl:w-64"
            >
              <span className="inline-flex items-center gap-2">
                <Search aria-hidden="true" className="size-3.5" />
                搜索页面与操作…
              </span>
              <span className="inline-flex items-center gap-0.5">
                <kbd className="inline-flex h-5 items-center rounded border bg-background px-1.5 font-mono text-[10px] text-muted-foreground">⌘</kbd>
                <kbd className="inline-flex h-5 items-center rounded border bg-background px-1.5 font-mono text-[10px] text-muted-foreground">K</kbd>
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

            <ConnectionBadge status={status} />
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>

            <button
              type="button"
              title="管家对话 (Alt+C)"
              aria-label="管家对话"
              aria-pressed={chatOpen}
              onClick={() =>
                setChatOpen((open) => {
                  const next = !open;
                  if (next) setDebuggerOpen(false);
                  return next;
                })
              }
              className={toolButton(chatOpen)}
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
              className={toolButton(debuggerOpen)}
            >
              <Bug aria-hidden="true" className="size-3.5" />
              <span className="hidden lg:inline">调试器</span>
            </button>
          </div>
        </header>

        <main className="relative flex w-full min-w-0 flex-1 flex-col" onClick={onPageClick}>
          {surface ? (
            <A2uiSurface key={surface.id} surface={surface as any} />
          ) : status === 'error' || status === 'missing' ? (
            <Notice missing={status === 'missing'} />
          ) : (
            <LoadingState />
          )}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenDebugger={openDebuggerFromPalette}
        onOpenChat={openChatFromPalette}
        pages={nav}
        anchors={pageDocument?.anchors ?? []}
      />

      {/* Small screens: the same navigation as a sheet */}
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 flex w-[min(300px,85vw)] flex-col overflow-hidden border-r border-border/80 bg-background shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-left-4"
          >
            <DialogPrimitive.Title className="sr-only">导航菜单</DialogPrimitive.Title>
            <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4">
              <Brand />
              <button
                type="button"
                aria-label="关闭导航菜单"
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
              <NavList groups={groups} route={runtime.route} onPick={(page) => goTo(page.route)} />
            </div>
            <div className="flex shrink-0 flex-col gap-0.5 border-t border-border/60 p-2">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setPaletteOpen(true);
                }}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Command aria-hidden="true" className="size-4 text-muted-foreground" />
                命令面板
              </button>
              <div className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 sm:hidden">
                <span className="text-xs font-medium text-muted-foreground">主题</span>
                <ThemeToggle />
              </div>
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
        pageId={surface?.id ?? ''}
        version={runtime.page?.version ?? 0}
      />
      <A2uiDebugger open={debuggerOpen} onOpenChange={setDebuggerOpen} />
    </div>
  );
}
