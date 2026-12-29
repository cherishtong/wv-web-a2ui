import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import * as Dialog from '@radix-ui/react-dialog';
import type { SurfaceModel } from '@a2ui/web_core';
import {
  Activity,
  Braces,
  Bug,
  ListTree,
  LoaderCircle,
  RefreshCw,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { runtime as defaultRuntime } from '@/a2ui/client';
import type { ConnectionStatus, SurfaceRuntime } from '@/a2ui/runtime';
import { ComponentTreePanel } from './component-tree';
import { DataTree } from './data-tree';
import { EventLog } from './event-log';
import { buildComponentTree, cloneJson, countLeafValues, type ComponentTreeNode } from './trees';

type DebugTab = 'tree' | 'data' | 'events';

interface Selection {
  key: string;
  id: string;
  basePath: string;
  active: boolean;
  nonce: number;
}

const statusMeta: Record<
  ConnectionStatus,
  { label: string; dot: string; pulse?: boolean; text?: string }
> = {
  connecting: { label: '连接中', dot: 'bg-amber-500', pulse: true },
  connected: { label: '实时同步', dot: 'bg-emerald-500' },
  reconnecting: { label: '重连中', dot: 'bg-amber-500', pulse: true },
  error: { label: '连接失败', dot: 'bg-destructive', text: 'text-destructive' },
  missing: { label: '页面不存在', dot: 'bg-destructive', text: 'text-destructive' },
};

/** Immutable deep clone on every data-model notification so diffs are reliable. */
function useDataRoot(surface: SurfaceModel<any> | undefined): unknown {
  const [root, setRoot] = useState<unknown>(() => cloneJson(surface?.dataModel.get('/')));
  useEffect(() => {
    if (!surface) {
      setRoot(undefined);
      return;
    }
    setRoot(cloneJson(surface.dataModel.get('/')));
    const subscription = surface.dataModel.subscribe('/', (value) => {
      setRoot(cloneJson(value ?? surface.dataModel.get('/')));
    });
    return () => subscription.unsubscribe();
  }, [surface]);
  return root;
}

function escapeAttr(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function findComponentElement(id: string, basePath: string): Element | null {
  if (typeof document === 'undefined') return null;
  const selector = basePath
    ? `[data-a2ui-id="${escapeAttr(id)}"][data-a2ui-path="${escapeAttr(basePath)}"]`
    : `[data-a2ui-id="${escapeAttr(id)}"]`;
  return document.querySelector(selector);
}

function shortActionId(actionId: string): string {
  return actionId.length > 10 ? `…${actionId.slice(-6)}` : actionId;
}

function StatBox({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="rounded-lg border bg-card/60 px-2 py-1.5">
      <div className="text-[10px] leading-none text-muted-foreground">{label}</div>
      <div className={cn('mt-1.5 flex items-center text-xs leading-none font-medium', className)}>
        {children}
      </div>
    </div>
  );
}

/** Fixed-position outline that follows the selected component on the page. */
function HighlightOverlay({ open, selection }: { open: boolean; selection: Selection | null }) {
  const [rect, setRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (!open || !selection || !selection.active) {
      setRect(null);
      return;
    }
    const element = findComponentElement(selection.id, selection.basePath);
    if (!element) {
      setRect(null);
      return;
    }
    const update = () => {
      const box = element.getBoundingClientRect();
      setRect({ top: box.top, left: box.left, width: box.width, height: box.height });
    };
    try {
      element.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    } catch {
      element.scrollIntoView?.();
    }
    update();
    // Keep the outline glued while smooth scrolling settles and fonts/layout shift.
    const interval = window.setInterval(update, 80);
    const stopTimer = window.setTimeout(() => window.clearInterval(interval), 800);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(stopTimer);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open, selection]);

  if (!open || !selection || !rect) return null;

  return createPortal(
    <div
      aria-hidden="true"
      data-debug-highlight={selection.id}
      data-debug-highlight-path={selection.basePath || undefined}
      className="pointer-events-none fixed z-40 rounded-md bg-primary/10 ring-2 ring-primary ring-offset-2 ring-offset-background transition-[top,left,width,height] duration-100 ease-out"
      style={{
        top: rect.top - 4,
        left: rect.left - 4,
        width: rect.width + 8,
        height: rect.height + 8,
      }}
    >
      <span className="absolute -top-5 left-0 rounded bg-primary px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap text-primary-foreground shadow-sm">
        {selection.id}
        {selection.basePath ? ` @ ${selection.basePath}` : ''}
      </span>
    </div>,
    document.body,
  );
}

export function A2uiDebugger({
  open,
  onOpenChange,
  runtime: rt = defaultRuntime,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Defaults to the app-wide singleton runtime; injectable for tests. */
  runtime?: SurfaceRuntime;
}) {
  const [tab, setTab] = useState<DebugTab>('tree');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [syncing, setSyncing] = useState(false);

  const surfaces = useSyncExternalStore(rt.subscribe, rt.getSurfaces, rt.getSurfaces);
  const status = useSyncExternalStore(
    rt.subscribeStatus,
    rt.getStatus,
    rt.getStatus,
  );
  const events = useSyncExternalStore(
    rt.subscribeDebug,
    rt.getDebugEvents,
    rt.getDebugEvents,
  );
  const pending = useSyncExternalStore(
    rt.subscribeDebug,
    rt.getPendingActions,
    rt.getPendingActions,
  );

  const surface = surfaces.find((candidate) => candidate.id === rt.surfaceId) ?? surfaces[0];
  const dataRoot = useDataRoot(surface);
  const tree = surface ? buildComponentTree(surface) : null;
  const componentCount = surface?.componentsModel.size ?? 0;
  const meta = statusMeta[status];

  const handleSelect = useCallback((node: ComponentTreeNode | null) => {
    if (!node) {
      setSelection(null);
      return;
    }
    setSelection((current) => ({
      key: node.key,
      id: node.id,
      basePath: node.basePath,
      active: node.active,
      nonce: (current?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleResync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await rt.resync();
    } finally {
      setSyncing(false);
    }
  };

  const tabs: { id: DebugTab; label: string; icon: LucideIcon; count: number }[] = [
    { id: 'tree', label: '结构', icon: ListTree, count: componentCount },
    { id: 'data', label: '数据', icon: Braces, count: countLeafValues(dataRoot) },
    { id: 'events', label: '事件', icon: Activity, count: events.length },
  ];

  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
        <Dialog.Portal>
          <Dialog.Content
            aria-describedby={undefined}
            data-slot="a2ui-debugger"
            // Non-modal inspector: clicking/typing in the page behind must not dismiss the panel.
            onInteractOutside={(event) => event.preventDefault()}
            className="fixed top-3 right-3 bottom-3 z-50 flex w-[min(460px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border bg-background text-foreground shadow-2xl outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-4 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-right-4 duration-200"
          >
            {/* header */}
            <div className="flex items-start justify-between gap-3 border-b px-3.5 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Bug aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0">
                  <Dialog.Title className="text-sm leading-tight font-semibold">
                    A2UI 调试器
                  </Dialog.Title>
                  <p className="mt-1 truncate font-mono text-[10px] leading-none text-muted-foreground">
                    {rt.surfaceId || '—'} · {rt.route}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  title="重新同步快照"
                  aria-label="重新同步快照"
                  onClick={() => void handleResync()}
                  disabled={!surface || syncing}
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40"
                >
                  <RefreshCw className={cn('size-3.5', syncing && 'animate-spin')} />
                </button>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    title="关闭调试器 (Esc)"
                    aria-label="关闭调试器"
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <X className="size-4" />
                  </button>
                </Dialog.Close>
              </div>
            </div>

            {/* live metrics */}
            <div className="grid grid-cols-4 gap-1.5 border-b px-3.5 py-2.5">
              <StatBox label="连接" className={meta.text}>
                <span
                  className={cn(
                    'mr-1.5 inline-flex size-1.5 shrink-0 rounded-full',
                    meta.dot,
                    meta.pulse && 'animate-pulse',
                  )}
                />
                <span className="truncate">{meta.label}</span>
              </StatBox>
              <StatBox label="版本">
                <span className="font-mono tabular-nums">{rt.page?.version ?? '—'}</span>
              </StatBox>
              <StatBox label="待确认">
                <span className="font-mono tabular-nums">{pending.length}</span>
              </StatBox>
              <StatBox label="组件">
                <span className="font-mono tabular-nums">{componentCount}</span>
              </StatBox>
            </div>

            {/* pending optimistic actions */}
            {pending.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 border-b bg-amber-500/[0.06] px-3.5 py-2 text-[11px]">
                <LoaderCircle className="size-3 shrink-0 animate-spin text-amber-600 dark:text-amber-400" />
                <span className="text-muted-foreground">进行中的动作</span>
                {pending.map((item) => (
                  <span
                    key={item.actionId}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300"
                  >
                    {item.name}
                    <span className="opacity-70">{shortActionId(item.actionId)}</span>
                  </span>
                ))}
              </div>
            ) : null}

            {/* tabs */}
            <div
              role="tablist"
              aria-label="调试器视图"
              className="grid grid-cols-3 gap-1 border-b px-3.5 py-2"
            >
              {tabs.map(({ id, label, icon: Icon, count }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`a2ui-debug-tab-${id}`}
                    aria-selected={active}
                    aria-controls={`a2ui-debug-panel-${id}`}
                    onClick={() => setTab(id)}
                    className={cn(
                      'inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      active
                        ? 'bg-accent text-accent-foreground shadow-xs'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                    )}
                  >
                    <Icon aria-hidden="true" className="size-3.5" />
                    {label}
                    <span
                      className={cn(
                        'rounded px-1 font-mono text-[10px] tabular-nums',
                        active ? 'bg-background/80 text-muted-foreground' : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* panels */}
            <div
              role="tabpanel"
              id={`a2ui-debug-panel-${tab}`}
              aria-labelledby={`a2ui-debug-tab-${tab}`}
              className="flex min-h-0 flex-1 flex-col"
            >
              {tab === 'tree' ? (
                <ComponentTreePanel
                  tree={tree}
                  data={surface?.dataModel}
                  componentCount={componentCount}
                  selectedKey={selection?.key ?? null}
                  onSelect={handleSelect}
                />
              ) : tab === 'data' ? (
                <DataTree value={dataRoot} />
              ) : (
                <EventLog events={events} onClear={rt.clearDebugEvents} />
              )}
            </div>

            {/* footer hint */}
            <div className="flex items-center justify-between gap-2 border-t px-3.5 py-1.5 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border bg-muted px-1 py-px font-mono text-[9px]">Alt</kbd>
                <span>+</span>
                <kbd className="rounded border bg-muted px-1 py-px font-mono text-[9px]">D</kbd>
                <span className="ml-0.5">开关面板</span>
              </span>
              <span className="truncate">Esc 关闭 · 非模态，页面仍可操作</span>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <HighlightOverlay open={open} selection={selection} />
    </>
  );
}
