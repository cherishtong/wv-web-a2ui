/** Chat orchestration: LLM agent when configured, rule-based planner otherwise or when the LLM is unreachable. */
import { randomUUID } from 'node:crypto';
import type {
  CapabilityCatalog,
  ChatHistoryResponse,
  ChatMessageMeta,
  ChatMessageRecord,
  ChatSendResponse,
  ChatToolCallRecord,
} from '../../shared/chat';
import type { ApiErrorBody, PageSnapshot } from '../../shared/protocol';
import { ChatMessage } from '../core/entities';
import type { Kernel } from '../core/kernel';
import { runAgent, type AgentResult } from './agent';
import { getPlannerInfo } from './llm';
import { planLocally } from './planner';
import { editableTexts } from './texts';

const MAX_MESSAGE_LENGTH = 4000;

export class ChatService {
  private lastTime = 0;

  constructor(private readonly kernel: Kernel) {}

  async history(pageId: string): Promise<ChatHistoryResponse> {
    return { ok: true, pageId, messages: await this.messages(pageId), planner: getPlannerInfo() };
  }

  async clear(pageId: string): Promise<void> {
    await this.kernel.db.em().nativeDelete(ChatMessage, { pageId });
  }

  async catalog(page: PageSnapshot): Promise<CapabilityCatalog> {
    return {
      ok: true,
      pageId: page.pageId,
      version: page.version,
      locked: Boolean(page.document.locked),
      suggestions: this.kernel.activePlugins().flatMap((plugin) => plugin.suggestions ?? []).slice(0, 5),
      dataSources: Object.entries(page.document.data).map(([path, source]) => ({ path, tool: source.tool })),
      tools: this.kernel.gateway.tools({ agentOnly: true }),
      editableTexts: page.document.locked ? [] : editableTexts(page.document),
      versions: await this.kernel.pages.versions(this.kernel.db.em(), page.pageId),
    };
  }

  private async messages(pageId: string): Promise<ChatMessageRecord[]> {
    const rows = await this.kernel.db.em().find(ChatMessage, { pageId }, {
      orderBy: { createdAt: 'desc' },
      limit: 200,
    });
    return rows.reverse().map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      createdAt: row.createdAt.toISOString(),
      ...(row.meta ? { meta: row.meta } : {}),
    }));
  }

  private async append(
    pageId: string,
    role: ChatMessageRecord['role'],
    content: string,
    meta?: ChatMessageMeta,
  ): Promise<ChatMessageRecord> {
    const id = randomUUID();
    // Messages are ordered by time, so two in the same millisecond must not tie.
    this.lastTime = Math.max(Date.now(), this.lastTime + 1);
    const createdAt = new Date(this.lastTime);
    await this.kernel.db.em().insert(ChatMessage, { id, pageId, role, content, meta: meta ?? null, createdAt });
    return { id, role, content, createdAt: createdAt.toISOString(), ...(meta ? { meta } : {}) };
  }

  async send(page: PageSnapshot, raw: unknown): Promise<{ status: number; body: ChatSendResponse | ApiErrorBody }> {
    const message = typeof raw === 'string' ? raw.trim() : '';
    if (!message || message.length > MAX_MESSAGE_LENGTH) {
      const text = message ? `消息不能超过 ${MAX_MESSAGE_LENGTH} 个字符` : '请输入内容';
      return { status: 422, body: { ok: false, error: { code: 'VALIDATION', message: text } } };
    }
    const { pageId } = page;
    const history = await this.messages(pageId);
    const userMessage = await this.append(pageId, 'user', message);

    let planner = getPlannerInfo();
    let result: AgentResult;
    let fallbackReason: string | undefined;
    if (planner.mode === 'llm') {
      try {
        result = await runAgent({ gateway: this.kernel.gateway, page, message, history });
        fallbackReason = result.interrupted;
      } catch (error) {
        fallbackReason = (error as Error).message;
        planner = { mode: 'local', configured: true, model: 'local-rule-planner' };
        result = await this.runLocally(page, message);
      }
    } else {
      result = await this.runLocally(page, message);
    }

    const assistantMessage = await this.append(pageId, 'assistant', result.reply, {
      planner,
      ...(result.toolCalls.length > 0 ? { toolCalls: result.toolCalls } : {}),
      ...(fallbackReason ? { fallbackReason } : {}),
    });
    return { status: 200, body: { ok: true, pageId, userMessage, assistantMessage, planner } };
  }

  private async runLocally(page: PageSnapshot, message: string): Promise<AgentResult> {
    const { gateway } = this.kernel;
    const plan = await planLocally(message, page, this.kernel.activePlugins(), async (tool) => {
      const outcome = await gateway.call(tool, {}, { agent: true });
      return outcome.ok ? outcome.result : undefined;
    });
    if ('reply' in plan) return { reply: plan.reply, toolCalls: [] };
    const toolCalls: ChatToolCallRecord[] = [];
    for (const call of plan.calls) {
      const outcome = await gateway.call(call.tool, call.args, { agent: true });
      toolCalls.push({
        name: call.tool,
        arguments: call.args,
        ok: outcome.ok,
        ...(outcome.ok ? { summary: outcome.summary } : { error: outcome.message }),
      });
    }
    const done = toolCalls.filter((call) => call.ok).map((call) => call.summary);
    const failed = toolCalls.filter((call) => !call.ok).map((call) => call.error);
    return {
      reply: [done.length > 0 ? `${done.join('；')}。` : '', failed.length > 0 ? `未完成：${failed.join('；')}` : '']
        .filter(Boolean)
        .join('\n'),
      toolCalls,
    };
  }
}
