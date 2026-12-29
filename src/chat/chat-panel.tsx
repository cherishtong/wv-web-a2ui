import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Database,
  History,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CapabilityCatalog,
  ChatMessageRecord,
  ChatProviderInfo,
  ChatSendResponse,
  EditableText,
  ToolInfo,
} from '@shared/chat';
import type { PageVersionInfo } from '@shared/protocol';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/ui/button';

export interface ChatPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageId: string;
  /** Published version of the open page; the catalog is read again when it changes. */
  version: number;
}

type ChatTab = 'chat' | 'versions' | 'mcp';

function schemaType(schema: Record<string, unknown>): string {
  if (Array.isArray(schema.enum)) {
    const values = schema.enum.slice(0, 4).map(String);
    return values.join(' | ') + (schema.enum.length > 4 ? ' | …' : '');
  }
  if (Array.isArray(schema.type)) return schema.type.join(' | ');
  return typeof schema.type === 'string' ? schema.type : 'value';
}

function MessageBubble({ message }: { message: ChatMessageRecord }) {
  const isUser = message.role === 'user';
  const meta = message.meta;
  return (
    <div
      data-role={message.role}
      className={cn(
        'flex max-w-[94%] flex-col gap-1',
        isUser ? 'ml-auto items-end' : 'mr-auto items-start',
      )}
    >
      <span className="px-1 font-mono text-[10px] text-muted-foreground">
        {isUser
          ? '你'
          : meta?.planner?.mode === 'llm'
            ? `管家 · ${meta.planner.model}`
            : '管家 · 内置规则'}
      </span>
      <div
        className={cn(
          'rounded-xl px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap',
          isUser
            ? 'rounded-br-sm bg-primary text-primary-foreground'
            : 'rounded-bl-sm border bg-muted/35',
        )}
      >
        {message.content}
      </div>
      {meta?.toolCalls?.length ? (
        <ul aria-label="MCP 工具调用" className="flex flex-wrap gap-1">
          {meta.toolCalls.map((call, index) => (
            <li
              key={`${call.name}-${index}`}
              title={
                call.error
                  ? call.error
                  : `arguments: ${JSON.stringify(call.arguments)}`
              }
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]',
                call.ok
                  ? 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                  : 'border-destructive/30 bg-destructive/10 text-destructive',
              )}
            >
              <Wrench aria-hidden="true" className="size-2.5" />
              {call.name}
              {call.ok ? ' ✓' : ` ✗ ${call.error ?? ''}`}
            </li>
          ))}
        </ul>
      ) : null}
      {meta?.fallbackReason ? (
        <p className="text-[10px] text-amber-600 dark:text-amber-400">
          {meta?.planner?.mode === 'llm'
            ? `大模型中途断开，已完成的操作保留：${meta.fallbackReason}`
            : `大模型不可用，改用内置规则：${meta.fallbackReason}`}
        </p>
      ) : null}
    </div>
  );
}

function EditableTextsBlock({ texts, onPick }: { texts: EditableText[]; onPick: (prompt: string) => void }) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return texts;
    return texts.filter((item) =>
      `${item.nodeId} ${item.text} ${item.component}`.toLowerCase().includes(query),
    );
  }, [texts, search]);
  const visible = filtered.slice(0, 80);

  return (
    <div className="rounded-lg border border-border/70 bg-muted/15 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium">可以直接修改的文案</p>
        </div>
        <span className="rounded-full border bg-background/70 px-1.5 py-px font-mono text-[9px] text-muted-foreground">
          {texts.length} 处 · 点击填入
        </span>
      </div>
      <div className="relative mt-2">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          aria-label="搜索可编辑文案节点"
          placeholder="搜索文案或组件 id…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="h-8 w-full rounded-lg border bg-background pr-2 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
        />
      </div>
      <div className="mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
        {visible.length === 0 ? (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">没有匹配的文案节点。</p>
        ) : (
          visible.map((item) => (
            <button
              key={item.nodeId}
              type="button"
              aria-label={`引用节点 ${item.nodeId}`}
              title={`把 ${item.nodeId} 改成`}
              onClick={() => onPick(`把 ${item.nodeId} 改成`)}
              className="flex w-full items-start gap-2 rounded-md border border-border/60 bg-background/70 px-2 py-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span className="mt-px shrink-0 rounded border bg-muted/40 px-1 py-px font-mono text-[9px] text-muted-foreground">
                {item.component}.{item.field}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[10px] text-primary">{item.nodeId}</span>
                <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-muted-foreground">
                  {item.text}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
      {filtered.length > visible.length ? (
        <p className="mt-1.5 px-1 text-[10px] text-muted-foreground">
          匹配 {filtered.length} 个节点，仅显示前 {visible.length} 个；输入搜索缩小范围。
        </p>
      ) : null}
    </div>
  );
}

function ToolCard({ tool, onPick }: { tool: ToolInfo; onPick: () => void }) {
  const entries = Object.entries(tool.inputSchema.properties ?? {});
  const required = new Set(tool.inputSchema.required ?? []);
  return (
    <div className="rounded-xl border bg-card p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold">{tool.title}</p>
          <p className="mt-0.5 font-mono text-[10px] text-primary">{tool.name}</p>
        </div>
        {tool.example ? (
          <button
            type="button"
            aria-label={`使用示例：${tool.name}`}
            onClick={onPick}
            className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'shrink-0')}
          >
            填入示例
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{tool.description}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        {entries.length === 0 ? (
          <span className="rounded border bg-muted/30 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            无参数
          </span>
        ) : (
          entries.map(([name, schema]) => (
            <span
              key={name}
              title={typeof schema.description === 'string' ? schema.description : undefined}
              className="inline-flex items-center gap-1 rounded-md border bg-muted/25 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
            >
              {name}
              {required.has(name) ? <span className="text-destructive">*</span> : null}
              <span className="text-foreground/60">{schemaType(schema)}</span>
            </span>
          ))
        )}
      </div>
      {tool.example ? <p className="mt-1.5 text-[10px] text-muted-foreground">示例：{tool.example}</p> : null}
    </div>
  );
}

const SOURCE_LABEL: Record<PageVersionInfo['source'], string> = { plugin: '插件', user: '你', agent: '管家' };

function VersionList({
  versions,
  busy,
  onRestore,
}: {
  versions: PageVersionInfo[];
  busy: boolean;
  onRestore: (version: number) => void;
}) {
  return (
    <ol className="flex flex-col gap-1.5">
      {versions.map((item) => (
        <li key={item.id} className="flex items-center gap-3 rounded-lg border bg-card px-2.5 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium" title={item.note}>
              {item.note}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              版本 {item.version} · {SOURCE_LABEL[item.source]} · {new Date(item.createdAt).toLocaleString('zh-CN')}
            </p>
          </div>
          {item.current ? (
            <span className="shrink-0 text-[11px] text-muted-foreground">当前</span>
          ) : (
            <button
              type="button"
              disabled={busy}
              aria-label={`恢复到版本 ${item.version}`}
              onClick={() => onRestore(item.version)}
              className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'shrink-0')}
            >
              恢复
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

export function ChatPanel({ open, onOpenChange, pageId, version }: ChatPanelProps) {
  const [tab, setTab] = useState<ChatTab>('chat');
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [planner, setPlanner] = useState<ChatProviderInfo | null>(null);
  const [catalog, setCatalog] = useState<CapabilityCatalog | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const focusChatRef = useRef(false);

  const loadHistory = useCallback(async () => {
    if (!pageId) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch(`/api/chat?page=${encodeURIComponent(pageId)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.message ?? `加载对话失败 (${res.status})`);
      }
      setMessages((json.messages ?? []) as ChatMessageRecord[]);
      setPlanner((json.planner ?? null) as ChatProviderInfo | null);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : '加载对话失败');
    } finally {
      setHistoryLoading(false);
    }
  }, [pageId]);

  const loadCatalog = useCallback(async () => {
    if (!pageId) return;
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const res = await fetch(`/api/capabilities?page=${encodeURIComponent(pageId)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.message ?? `加载能力列表失败 (${res.status})`);
      }
      setCatalog(json as CapabilityCatalog);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : '加载能力列表失败');
    } finally {
      setCatalogLoading(false);
    }
  }, [pageId]);

  useEffect(() => {
    if (open && pageId) void loadHistory();
  }, [open, pageId, loadHistory]);

  useEffect(() => {
    if (open && pageId) void loadCatalog();
  }, [open, pageId, version, loadCatalog]);

  useEffect(() => {
    if (!open) return;
    if (tab === 'chat' && focusChatRef.current) {
      focusChatRef.current = false;
      textareaRef.current?.focus();
    }
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== 'chat') return;
    try {
      messagesEndRef.current?.scrollIntoView({ block: 'end' });
    } catch {
      /* jsdom or older browsers */
    }
  }, [open, tab, messages, pendingUser, sending]);

  const useSample = useCallback((prompt: string) => {
    setDraft(prompt);
    focusChatRef.current = true;
    setTab('chat');
  }, []);

  const sendMessage = useCallback(async () => {
    const content = draft.trim();
    if (!content || sending || !pageId) return;
    setSending(true);
    setSendError(null);
    setPendingUser(content);
    setDraft('');
    setTab('chat');
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageId, message: content }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.message ?? `发送失败 (${res.status})`);
      }
      const payload = json as ChatSendResponse;
      setMessages((current) => [...current, payload.userMessage, payload.assistantMessage]);
      setPlanner(payload.planner ?? null);
      setPendingUser(null);
    } catch (error) {
      setPendingUser(null);
      setSendError(error instanceof Error ? error.message : '发送失败，请重试');
      setDraft((current) => current || content);
    } finally {
      setSending(false);
    }
  }, [draft, sending, pageId]);

  const restore = useCallback(
    async (to: 'previous' | number) => {
      setRestoring(true);
      setCatalogError(null);
      try {
        const res = await fetch(`/api/pages/${encodeURIComponent(pageId)}/rollback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error?.message ?? '恢复失败');
      } catch (error) {
        setCatalogError(error instanceof Error ? error.message : '恢复失败');
      } finally {
        setRestoring(false);
      }
    },
    [pageId],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage();
  };

  const handleTextareaKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    void sendMessage();
  };

  const providerLabel = planner
    ? planner.mode === 'llm'
      ? planner.model
      : planner.configured
        ? '内置规则（大模型不可用）'
        : '内置规则'
    : '加载中…';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          data-slot="a2ui-chat-panel"
          // Non-modal editor: keep the page behind interactive while the panel is open.
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed top-3 right-3 bottom-3 z-50 flex w-[min(460px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border bg-background text-foreground shadow-2xl outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-4 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-right-4 duration-200"
        >
          <div className="flex items-start justify-between gap-3 border-b px-3.5 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Sparkles aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <DialogPrimitive.Title className="text-sm leading-tight font-semibold">
                  管家对话
                </DialogPrimitive.Title>
                <p className="mt-1 truncate font-mono text-[10px] leading-none text-muted-foreground">
                  {pageId || '—'} · {providerLabel}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                aria-label="刷新"
                title="刷新"
                disabled={historyLoading || catalogLoading}
                onClick={() => {
                  void loadHistory();
                  void loadCatalog();
                }}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn('size-4', (historyLoading || catalogLoading) && 'animate-spin')}
                />
              </button>
              <button
                type="button"
                aria-label="关闭对话"
                onClick={() => onOpenChange(false)}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="对话面板"
            className="flex shrink-0 items-center gap-1 border-b px-3 py-2"
          >
            <button
              type="button"
              role="tab"
              id="a2ui-chat-tab-chat"
              aria-selected={tab === 'chat'}
              aria-controls="a2ui-chat-panel-chat"
              onClick={() => setTab('chat')}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                tab === 'chat'
                  ? 'border-border/70 bg-accent text-accent-foreground shadow-xs'
                  : 'border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
            >
              <MessageSquare aria-hidden="true" className="size-3.5" />
              对话
              {messages.length > 0 ? (
                <span className="rounded-full bg-background/70 px-1.5 py-px font-mono text-[9px] text-muted-foreground">
                  {messages.length}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              role="tab"
              id="a2ui-chat-tab-versions"
              aria-selected={tab === 'versions'}
              aria-controls="a2ui-chat-panel-versions"
              onClick={() => setTab('versions')}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                tab === 'versions'
                  ? 'border-border/70 bg-accent text-accent-foreground shadow-xs'
                  : 'border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
            >
              <History aria-hidden="true" className="size-3.5" />
              版本
            </button>
            <button
              type="button"
              role="tab"
              id="a2ui-chat-tab-mcp"
              aria-selected={tab === 'mcp'}
              aria-controls="a2ui-chat-panel-mcp"
              onClick={() => setTab('mcp')}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                tab === 'mcp'
                  ? 'border-border/70 bg-accent text-accent-foreground shadow-xs'
                  : 'border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
            >
              <Database aria-hidden="true" className="size-3.5" />
              能力
              {catalog ? (
                <span className="rounded-full bg-background/70 px-1.5 py-px font-mono text-[9px] text-muted-foreground">
                  {catalog.tools.length}
                </span>
              ) : null}
            </button>
          </div>

          {tab === 'chat' ? (
            <div
              id="a2ui-chat-panel-chat"
              role="tabpanel"
              aria-labelledby="a2ui-chat-tab-chat"
              className="flex min-h-0 flex-1 flex-col"
            >
              <div
                role="log"
                aria-label="对话消息"
                aria-live="polite"
                className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
              >
                {historyError ? (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    <span>加载失败：{historyError}</span>
                    <button
                      type="button"
                      onClick={() => void loadHistory()}
                      className="shrink-0 underline underline-offset-2"
                    >
                      重试
                    </button>
                  </div>
                ) : null}
                {historyLoading && messages.length === 0 ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    正在加载对话记录…
                  </p>
                ) : null}
                {!historyLoading &&
                !historyError &&
                messages.length === 0 &&
                !pendingUser &&
                !sending ? (
                  <div className="flex flex-col gap-3 rounded-xl border border-dashed bg-muted/20 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <Sparkles aria-hidden="true" className="size-3.5 text-primary" />
                      我能处理事务，也能修改这个页面
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        试试这些指令
                      </span>
                      {(catalog?.suggestions ?? []).concat('把标题改成「今天」', '撤销').map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => useSample(prompt)}
                          className="rounded-lg border bg-background/80 px-2.5 py-2 text-left text-xs transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {messages.map((message) => (
                  <MessageBubble key={message.id} message={message} />
                ))}
                {pendingUser ? (
                  <MessageBubble
                    message={{
                      id: 'pending-user',
                      role: 'user',
                      content: pendingUser,
                      createdAt: '',
                    }}
                  />
                ) : null}
                {sending ? (
                  <div
                    role="status"
                    className="mr-auto flex items-center gap-2 rounded-xl rounded-bl-sm border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
                  >
                    <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                    {planner?.mode === 'llm'
                      ? '正在思考和处理…'
                      : '正在处理…'}
                  </div>
                ) : null}
                {sendError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    发送失败：{sendError}
                  </div>
                ) : null}
                <div ref={messagesEndRef} />
              </div>

              <form onSubmit={handleSubmit} className="shrink-0 border-t bg-background p-3">
                <div className="flex items-end gap-1 rounded-xl border bg-background p-1 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30">
                  <textarea
                    ref={textareaRef}
                    aria-label="输入消息"
                    placeholder="想做什么？"
                    rows={2}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={handleTextareaKeyDown}
                    disabled={sending}
                    className="max-h-32 min-h-[44px] flex-1 resize-none bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    aria-label="发送"
                    disabled={sending || !draft.trim()}
                    className={cn(buttonVariants({ size: 'icon', variant: 'default' }), 'size-9 shrink-0 rounded-lg')}
                  >
                    <Send aria-hidden="true" className="size-4" />
                  </button>
                </div>
                <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] text-muted-foreground">
                  <kbd className="rounded border bg-muted/40 px-1 font-mono">Enter</kbd>
                  发送
                  <span aria-hidden="true">·</span>
                  <kbd className="rounded border bg-muted/40 px-1 font-mono">Shift+Enter</kbd>
                  换行
                </p>
              </form>
            </div>
          ) : (
            <div
              id={`a2ui-chat-panel-${tab}`}
              role="tabpanel"
              aria-labelledby={`a2ui-chat-tab-${tab}`}
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
            >
              {catalogError ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <span>{catalogError}</span>
                  <button
                    type="button"
                    onClick={() => void loadCatalog()}
                    className="shrink-0 underline underline-offset-2"
                  >
                    刷新
                  </button>
                </div>
              ) : null}
              {!catalog ? (
                <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                  <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                  正在加载…
                </div>
              ) : tab === 'versions' ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">每次修改都会留下一个版本。</p>
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => void restore('previous')}
                      className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'shrink-0')}
                    >
                      撤销上次修改
                    </button>
                  </div>
                  <VersionList versions={catalog.versions} busy={restoring} onRestore={(to) => void restore(to)} />
                </>
              ) : (
                <>
                  {catalog.locked ? (
                    <p className="text-xs text-muted-foreground">这个页面已锁定，管家不能修改。</p>
                  ) : (
                    <EditableTextsBlock texts={catalog.editableTexts} onPick={useSample} />
                  )}
                  <section aria-label="工具" className="flex flex-col gap-2">
                    <p className="text-xs font-medium">管家可以使用的工具（{catalog.tools.length}）</p>
                    {catalog.tools.map((tool) => (
                      <ToolCard key={tool.name} tool={tool} onPick={() => useSample(tool.example ?? '')} />
                    ))}
                  </section>
                </>
              )}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
