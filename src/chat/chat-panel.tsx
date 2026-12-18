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
  Check,
  Database,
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
  ChatMessageRecord,
  ChatProviderInfo,
  ChatSendResponse,
  McpCatalogResponse,
  McpDataResource,
  McpEditableText,
  McpToolDescriptor,
} from '@shared/chat';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/ui/button';

export interface ChatPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  surfaceId: string;
}

type ChatTab = 'chat' | 'mcp';

const SUGGESTIONS = [
  '把主标题改成「把想法装进数据库」',
  '把强调色换成 emerald',
  '隐藏图表区块',
  '添加待办：检查 MCP 能力面板',
];

function previewJson(value: unknown, max = 900): string {
  let json: string;
  try {
    json = JSON.stringify(value, null, 2) ?? 'undefined';
  } catch {
    json = String(value);
  }
  return json.length > max
    ? `${json.slice(0, max)}\n…（共 ${json.length} 字符，完整内容可通过 MCP resources/read 读取）`
    : json;
}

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
            ? `A2UI 助手 · ${meta.planner.model}`
            : 'A2UI 助手 · 本地规划器'}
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
              {call.ok ? ' ✓' : ' ✗'}
            </li>
          ))}
        </ul>
      ) : null}
      {meta?.applied?.length ? (
        <ul aria-label="已应用的修改" className="flex flex-wrap gap-1">
          {meta.applied.map((item, index) => (
            <li
              key={`${item.type}-${index}`}
              className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300"
            >
              <Check aria-hidden="true" className="size-2.5" />
              {item.summary}
            </li>
          ))}
        </ul>
      ) : null}
      {meta?.errors?.length ? (
        <ul role="alert" className="flex flex-col gap-0.5 text-[11px] text-destructive">
          {meta.errors.map((error, index) => (
            <li key={index}>• {error}</li>
          ))}
        </ul>
      ) : null}
      {meta?.fallbackReason ? (
        <p className="text-[10px] text-amber-600 dark:text-amber-400">
          {meta?.planner?.mode === 'llm'
            ? `LLM 后续调用中断，已应用的 MCP 工具修改仍保留：${meta.fallbackReason}`
            : `LLM 调用失败，已回退到本地规划器：${meta.fallbackReason}`}
        </p>
      ) : null}
    </div>
  );
}

function EditableTextsBlock({
  resource,
  search,
  onSearchChange,
  onPick,
}: {
  resource: McpDataResource;
  search: string;
  onSearchChange: (value: string) => void;
  onPick: (prompt: string) => void;
}) {
  const texts = Array.isArray(resource.value) ? (resource.value as McpEditableText[]) : [];
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return texts;
    return texts.filter((item) =>
      `${item.nodeId} ${item.text} ${item.section ?? ''} ${item.component}`
        .toLowerCase()
        .includes(query),
    );
  }, [texts, search]);
  const visible = filtered.slice(0, 80);

  return (
    <div className="rounded-lg border border-border/70 bg-muted/15 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium">{resource.title}</p>
          <p className="font-mono text-[10px] text-muted-foreground">/@template/editable-texts</p>
        </div>
        <span className="rounded-full border bg-background/70 px-1.5 py-px font-mono text-[9px] text-muted-foreground">
          {texts.length} 个节点 · 点击填入指令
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
          placeholder="搜索节点 ID、文案或区块…"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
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
              title={`把 ${item.nodeId} 改成 `}
              onClick={() => onPick(`把 ${item.nodeId} 改成 `)}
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

function ToolCard({ tool, onPick }: { tool: McpToolDescriptor; onPick: () => void }) {
  const entries = Object.entries(tool.inputSchema.properties ?? {});
  const required = new Set(tool.inputSchema.required ?? []);
  return (
    <div className="rounded-xl border bg-card p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold">{tool.title}</p>
          <p className="mt-0.5 font-mono text-[10px] text-primary">{tool.name}</p>
        </div>
        <button
          type="button"
          aria-label={`使用示例：${tool.name}`}
          onClick={onPick}
          className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'shrink-0')}
        >
          填入示例
        </button>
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
      <p className="mt-1.5 text-[10px] text-muted-foreground">示例：{tool.samplePrompt}</p>
    </div>
  );
}

export function ChatPanel({ open, onOpenChange, surfaceId }: ChatPanelProps) {
  const [tab, setTab] = useState<ChatTab>('chat');
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [planner, setPlanner] = useState<ChatProviderInfo | null>(null);
  const [catalog, setCatalog] = useState<McpCatalogResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [mcpSearch, setMcpSearch] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const focusChatRef = useRef(false);

  const loadHistory = useCallback(async () => {
    if (!surfaceId) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch(`/api/chat?surface=${encodeURIComponent(surfaceId)}`);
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
  }, [surfaceId]);

  const loadCatalog = useCallback(async () => {
    if (!surfaceId) return;
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const res = await fetch(`/api/mcp?surface=${encodeURIComponent(surfaceId)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.message ?? `加载 MCP 能力失败 (${res.status})`);
      }
      const payload = json as McpCatalogResponse;
      setCatalog(payload);
      setPlanner((current) => current ?? payload.planner);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : '加载 MCP 能力失败');
    } finally {
      setCatalogLoading(false);
    }
  }, [surfaceId]);

  useEffect(() => {
    if (!open || !surfaceId) return;
    void loadHistory();
    void loadCatalog();
  }, [open, surfaceId, loadHistory, loadCatalog]);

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
    if (!content || sending || !surfaceId) return;
    setSending(true);
    setSendError(null);
    setPendingUser(content);
    setDraft('');
    setTab('chat');
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ surfaceId, message: content }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.message ?? `发送失败 (${res.status})`);
      }
      const payload = json as ChatSendResponse;
      setMessages((current) => [...current, payload.userMessage, payload.assistantMessage]);
      setPlanner(payload.planner ?? null);
      setPendingUser(null);
      void loadCatalog();
    } catch (error) {
      setPendingUser(null);
      setSendError(error instanceof Error ? error.message : '发送失败，请重试');
      setDraft((current) => current || content);
    } finally {
      setSending(false);
    }
  }, [draft, sending, surfaceId, loadCatalog]);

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
        ? '本地规划器（LLM 回退）'
        : '本地规划器'
    : '加载中…';

  const resourceCount = catalog
    ? catalog.dataSources.reduce((total, source) => total + source.resources.length, 0)
    : 0;

  const renderMcpResource = (resource: McpDataResource) => {
    if (resource.path === '/@template/editable-texts') {
      return (
        <EditableTextsBlock
          key={resource.uri}
          resource={resource}
          search={mcpSearch}
          onSearchChange={setMcpSearch}
          onPick={useSample}
        />
      );
    }
    return (
      <details
        key={resource.uri}
        className="rounded-lg border border-border/70 bg-muted/15 open:bg-muted/25"
      >
        <summary className="flex cursor-pointer list-none items-center gap-2 px-2 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <span className="min-w-0 flex-1">
            <span className="font-medium">{resource.title}</span>
            <span className="ml-1.5 font-mono text-[10px] break-all text-muted-foreground">
              {resource.path}
            </span>
          </span>
          <span className="shrink-0 rounded border bg-background/70 px-1.5 py-px font-mono text-[9px] text-muted-foreground">
            {resource.valueType}
          </span>
          {resource.editable ? (
            <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-px text-[9px] text-primary">
              可编辑
            </span>
          ) : (
            <span className="shrink-0 rounded-full border bg-background/70 px-1.5 py-px text-[9px] text-muted-foreground">
              只读
            </span>
          )}
        </summary>
        <div className="border-t border-border/60 px-2 py-1.5">
          <p className="font-mono text-[10px] break-all text-muted-foreground">{resource.uri}</p>
          {resource.description ? (
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {resource.description}
            </p>
          ) : null}
          {resource.schemaNote ? (
            <p className="mt-1 font-mono text-[10px] text-muted-foreground">
              类型：{resource.schemaNote}
            </p>
          ) : null}
          {resource.editableVia.length > 0 ? (
            <p className="mt-1 text-[10px] text-muted-foreground">
              可编辑工具：{resource.editableVia.join(' / ')}
            </p>
          ) : null}
          <pre className="mt-1.5 max-h-32 overflow-auto rounded-md border border-border/50 bg-background/80 p-2 font-mono text-[10px] leading-relaxed break-all whitespace-pre-wrap">
            {previewJson(resource.value)}
          </pre>
        </div>
      </details>
    );
  };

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
                  对话编辑页面
                </DialogPrimitive.Title>
                <p className="mt-1 truncate font-mono text-[10px] leading-none text-muted-foreground">
                  {surfaceId || '—'} · {providerLabel}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                aria-label="刷新对话与 MCP 数据"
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
                aria-label="关闭对话编辑"
                onClick={() => onOpenChange(false)}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="对话编辑面板"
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
              MCP 数据与能力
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
                      用自然语言实时修改当前页面
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      描述你想改的文案、主题、区块顺序或待办；修改会写入 SQLite，并通过 SSE
                      立即重新渲染页面。对话代理会把 MCP 工具暴露给 LLM，模型通过 MCP
                      tools/call 实时修改页面；未配置 LLM 时使用内置本地规划器。
                    </p>
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        试试这些指令
                      </span>
                      {SUGGESTIONS.map((prompt) => (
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
                      ? 'LLM 正在通过 MCP 工具生成并实时应用修改…'
                      : '正在规划并应用修改…'}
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
                    aria-label="输入页面修改指令"
                    placeholder="例如：把主标题改成「把想法装进数据库」"
                    rows={2}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={handleTextareaKeyDown}
                    disabled={sending}
                    className="max-h-32 min-h-[44px] flex-1 resize-none bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    aria-label="发送修改指令"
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
                  <span aria-hidden="true">·</span>
                  修改经 SSE 实时渲染
                </p>
              </form>
            </div>
          ) : (
            <div
              id="a2ui-chat-panel-mcp"
              role="tabpanel"
              aria-labelledby="a2ui-chat-tab-mcp"
              aria-label="MCP 能力列表"
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
            >
              {catalogError ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <span>加载失败：{catalogError}</span>
                  <button
                    type="button"
                    onClick={() => void loadCatalog()}
                    className="shrink-0 underline underline-offset-2"
                  >
                    重试
                  </button>
                </div>
              ) : null}
              {catalogLoading && !catalog ? (
                <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                  <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                  正在读取 MCP 数据与能力…
                </div>
              ) : null}
              {catalog ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-muted/25 p-2.5 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-mono text-foreground">
                      <Database aria-hidden="true" className="size-3" />
                      {catalog.server.name}
                    </span>
                    <span className="rounded-full border bg-background/70 px-2 py-0.5 font-mono text-[10px]">
                      MCP {catalog.server.protocolVersion}
                    </span>
                    <span className="rounded-full border bg-background/70 px-2 py-0.5 font-mono text-[10px]">
                      POST {catalog.server.rpcEndpoint}
                    </span>
                    <span className="ml-auto font-mono text-[10px]">
                      rev {catalog.surface.revision} · seq #{catalog.surface.seq}
                    </span>
                  </div>

                  <section aria-label="MCP 数据资源" className="flex flex-col gap-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-widest text-muted-foreground uppercase">
                        <Database aria-hidden="true" className="size-3.5" />
                        MCP 数据（{resourceCount}）
                      </h3>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {catalog.editableTexts.length} 个可编辑文案
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      这些是当前页面模板与数据模型中的可用数据源，展开可查看 JSON Schema
                      提示与实时值；外部 MCP 客户端可用 resources/list 与 resources/read 读取同一份数据。
                    </p>
                    {catalog.dataSources.map((source) => (
                      <div key={source.id} className="rounded-xl border bg-card p-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold">{source.title}</p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                              {source.description}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {source.resources.length}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-col gap-1.5">
                          {source.resources.map((resource) => renderMcpResource(resource))}
                        </div>
                      </div>
                    ))}
                  </section>

                  <section aria-label="MCP 工具能力" className="mt-1 flex flex-col gap-2">
                    <h3 className="flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-widest text-muted-foreground uppercase">
                      <Wrench aria-hidden="true" className="size-3.5" />
                      MCP 工具能力（{catalog.tools.length}）
                    </h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      对话代理通过 function calling 把 MCP tools/list 暴露给 LLM；模型每次调用
                      MCP tools/call 都会立即写入 SQLite 并经 SSE 渲染页面。点击「填入示例」可把示例指令放进对话框再修改或发送。
                    </p>
                    {catalog.tools.map((tool) => (
                      <ToolCard key={tool.name} tool={tool} onPick={() => useSample(tool.samplePrompt)} />
                    ))}
                  </section>
                </>
              ) : null}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
