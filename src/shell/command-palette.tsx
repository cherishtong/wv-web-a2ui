import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  ArrowUp,
  Blocks,
  Boxes,
  Bug,
  ChartLine,
  Code2,
  Command,
  CornerDownLeft,
  Github,
  ListTodo,
  MessageSquare,
  Moon,
  Palette,
  Search,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTheme } from './theme-provider';

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenDebugger: () => void;
  onOpenChat: () => void;
}

interface PaletteItem {
  id: string;
  group: '导航' | '外观' | '操作';
  label: string;
  hint: string;
  keywords: string;
  icon: LucideIcon;
  run: () => void;
}

function scrollToHash(hash: string) {
  const id = hash.replace(/^#/, '');
  const el = id ? document.getElementById(id) : null;
  if (el) {
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      el.scrollIntoView();
    }
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  try {
    window.history.replaceState(null, '', hash);
  } catch {
    /* ignore */
  }
}

function scrollToA2uiId(id: string) {
  const el = document.querySelector(`[data-a2ui-id="${id}"]`);
  if (el) {
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      el.scrollIntoView();
    }
  }
}

function PaletteKbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border bg-background px-1.5 font-mono text-[10px] font-medium text-muted-foreground shadow-xs">
      {children}
    </kbd>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  onOpenDebugger,
  onOpenChat,
}: CommandPaletteProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);

  const items = React.useMemo<PaletteItem[]>(() => {
    const nextLabel = resolvedTheme === 'dark' ? '切换为浅色主题' : '切换为深色主题';
    const nextHint = resolvedTheme === 'dark' ? '当前：深色 · 经典 shadcn 暗色令牌' : '当前：浅色 · 干净的单色界面';
    const nextIcon = resolvedTheme === 'dark' ? Sun : Moon;
    return [
      {
        id: 'components',
        group: '导航',
        label: '组件目录',
        hint: '按钮、表单、标签页、提示与折叠面板',
        keywords: 'components bento button input switch select tabs accordion alert',
        icon: Blocks,
        run: () => scrollToHash('#components'),
      },
      {
        id: 'blocks',
        group: '导航',
        label: '区块模板',
        hint: '登录、定价与系统状态',
        keywords: 'blocks login pricing status auth',
        icon: Boxes,
        run: () => scrollToHash('#blocks'),
      },
      {
        id: 'charts',
        group: '导航',
        label: '数据图表',
        hint: '面积图、柱状图、环形图与迷你趋势图',
        keywords: 'charts area bar donut sparkline svg',
        icon: ChartLine,
        run: () => scrollToHash('#charts'),
      },
      {
        id: 'themes',
        group: '导航',
        label: '主题工坊',
        hint: '实时调整基础色、强调色与圆角',
        keywords: 'themes theme studio accent radius color oklch',
        icon: Palette,
        run: () => scrollToHash('#themes'),
      },
      {
        id: 'protocol',
        group: '导航',
        label: '协议与源码',
        hint: 'A2UI v1.0 模板、动作意图与 SSE 同步',
        keywords: 'protocol source code template action stream sse',
        icon: Code2,
        run: () => scrollToHash('#protocol'),
      },
      {
        id: 'todos',
        group: '导航',
        label: '实时待办面板',
        hint: '在仪表盘中添加、勾选与删除待办',
        keywords: 'todo todos live dashboard sqlite',
        icon: ListTodo,
        run: () => scrollToA2uiId('dash_todo_card'),
      },
      {
        id: 'top',
        group: '导航',
        label: '回到顶部',
        hint: '返回首屏与英雄区',
        keywords: 'top home hero scroll',
        icon: ArrowUp,
        run: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
      },
      {
        id: 'theme',
        group: '外观',
        label: nextLabel,
        hint: nextHint,
        keywords: 'theme dark light mode toggle appearance',
        icon: nextIcon,
        run: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'chat',
        group: '操作',
        label: '对话编辑页面',
        hint: '用自然语言实时修改页面，并查看 MCP 数据与能力',
        keywords: 'chat ai llm mcp edit prompt 对话 修改 页面 助手',
        icon: MessageSquare,
        run: onOpenChat,
      },
      {
        id: 'debugger',
        group: '操作',
        label: '打开 A2UI 调试器',
        hint: '查看组件树、数据模型与事件时间线',
        keywords: 'debug debugger inspector tree data events alt d',
        icon: Bug,
        run: onOpenDebugger,
      },
      {
        id: 'github',
        group: '操作',
        label: '查看 GitHub 仓库',
        hint: 'cherishtong/wv-web-a2ui',
        keywords: 'github repo source external',
        icon: Github,
        run: () =>
          window.open('https://github.com/cherishtong/wv-web-a2ui', '_blank', 'noopener,noreferrer'),
      },
    ];
  }, [onOpenChat, onOpenDebugger, resolvedTheme, setTheme]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      `${item.label} ${item.hint} ${item.keywords}`.toLowerCase().includes(q),
    );
  }, [items, query]);

  React.useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  React.useEffect(() => {
    if (!open) return;
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const execute = (item: PaletteItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    item.run();
  };

  const groups: Array<{ name: PaletteItem['group']; items: Array<{ item: PaletteItem; index: number }> }> =
    [];
  filtered.forEach((item, index) => {
    const existing = groups.find((group) => group.name === item.group);
    if (existing) existing.items.push({ item, index });
    else groups.push({ name: item.group, items: [{ item, index }] });
  });

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length === 0) return;
      setActiveIndex((index) => (index + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length === 0) return;
      setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      execute(filtered[activeIndex]);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      if (filtered.length > 0) setActiveIndex(filtered.length - 1);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const content = event.currentTarget as HTMLElement | null;
            content?.querySelector('input')?.focus();
          }}
          className="fixed top-[12vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border/80 bg-popover text-popover-foreground shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
        >
          <DialogPrimitive.Title className="sr-only">命令面板</DialogPrimitive.Title>
          <div className="flex items-center gap-2.5 border-b border-border/70 px-3.5">
            <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <input
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-palette-list"
              aria-autocomplete="list"
              spellCheck={false}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="搜索区块、组件与操作…"
              className="h-12 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <span className="hidden items-center gap-0.5 sm:inline-flex">
              <PaletteKbd>
                <Command className="size-3" />
              </PaletteKbd>
              <PaletteKbd>K</PaletteKbd>
            </span>
            <button
              type="button"
              aria-label="关闭命令面板"
              onClick={() => onOpenChange(false)}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div
            ref={listRef}
            id="command-palette-list"
            role="listbox"
            aria-label="命令"
            className="max-h-[min(60vh,420px)] overflow-y-auto p-2"
          >
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 px-4 py-10 text-center">
                <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <Search aria-hidden="true" className="size-4" />
                </div>
                <p className="text-sm font-medium">没有找到匹配项</p>
                <p className="text-xs text-muted-foreground">
                  试试搜索「组件」「主题」或「调试器」。
                </p>
              </div>
            ) : (
              groups.map((group) => (
                <div key={group.name} className="mb-1 last:mb-0">
                  <div className="px-2.5 pt-2 pb-1.5 font-mono text-[10px] font-medium tracking-widest text-muted-foreground uppercase">
                    {group.name}
                  </div>
                  <div role="group" aria-label={group.name} className="flex flex-col gap-0.5">
                    {group.items.map(({ item, index }) => {
                      const Icon = item.icon;
                      const active = index === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          data-active={active ? 'true' : 'false'}
                          onMouseMove={() => setActiveIndex(index)}
                          onClick={() => execute(item)}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none transition-colors',
                            active ? 'bg-accent text-accent-foreground' : 'text-foreground/85',
                          )}
                        >
                          <span
                            className={cn(
                              'flex size-8 shrink-0 items-center justify-center rounded-lg border',
                              active
                                ? 'border-foreground/15 bg-background text-foreground shadow-xs'
                                : 'border-border/70 bg-muted/40 text-muted-foreground',
                            )}
                          >
                            <Icon aria-hidden="true" className="size-4" />
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="truncate text-sm font-medium">{item.label}</span>
                            <span className="truncate text-xs text-muted-foreground">
                              {item.hint}
                            </span>
                          </span>
                          {active ? (
                            <CornerDownLeft
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-muted-foreground"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-muted/35 px-3.5 py-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <PaletteKbd>↑</PaletteKbd>
              <PaletteKbd>↓</PaletteKbd>
              <span className="mx-0.5">选择</span>
              <PaletteKbd>↵</PaletteKbd>
              <span>打开</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <PaletteKbd>Esc</PaletteKbd>
              <span>关闭</span>
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
