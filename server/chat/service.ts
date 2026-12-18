/**
 * Chat orchestration: persist messages, build surface context, let the LLM
 * agent call MCP tools (or fall back to the deterministic local planner) and
 * return the canonical assistant message.
 *
 * In LLM mode every MCP `tools/call` applies its operation immediately to
 * SQLite and broadcasts SSE, so the page rerenders while the agent is still
 * running. If the first LLM request fails, operations are planned locally and
 * applied in one batch; any partial agent work is reported as interrupted.
 */
import type {
  AppliedOperation,
  ApiErrorBody,
  ChatHistoryResponse,
  ChatOperation,
  ChatProviderInfo,
  ChatSendResponse,
  ChatToolCallRecord,
} from '../../shared/chat';
import type { SurfaceHub } from '../runtime/hub';
import { buildMcpCatalog } from '../mcp/registry';
import { getPlannerInfo } from './llm';
import { planLocalEdit, runLlmAgent } from './planner';

const MAX_MESSAGE_LENGTH = 4000;

interface EditOutcome {
  reply: string;
  operations: ChatOperation[];
  applied: AppliedOperation[];
  errors: string[];
  revision: number;
  seq: number;
  changed: boolean;
  toolCalls?: ChatToolCallRecord[];
}

export class ChatService {
  constructor(private readonly hub: SurfaceHub) {}

  getHistory(surfaceId: string): ChatHistoryResponse | undefined {
    if (!this.hub.getSurfaceContext(surfaceId)) return undefined;
    return {
      ok: true,
      surfaceId,
      messages: this.hub.getChatMessages(surfaceId),
      planner: getPlannerInfo(),
    };
  }

  clearHistory(surfaceId: string): boolean {
    if (!this.hub.getSurfaceContext(surfaceId)) return false;
    this.hub.clearChatMessages(surfaceId);
    return true;
  }

  private applyLocalPlan(
    surfaceId: string,
    message: string,
    catalog: ReturnType<typeof buildMcpCatalog>,
  ): EditOutcome {
    const plan = planLocalEdit(message, catalog!);
    const apply = this.hub.applyChatOperations(surfaceId, plan.operations, 'chat');
    const errors = [...(plan.validationErrors ?? []), ...apply.errors];
    let reply = plan.reply;
    if (errors.length > 0) {
      if (apply.applied.length > 0) {
        reply = `${reply}\n\n部分操作未执行：${errors.join('；')}`;
      } else if (plan.operations.length > 0) {
        reply = `${reply}\n\n未执行：${errors.join('；')}`;
      }
    }
    return {
      reply,
      operations: plan.operations,
      applied: apply.applied,
      errors,
      revision: apply.revision,
      seq: apply.seq,
      changed: apply.changed,
    };
  }

  async sendMessage(
    surfaceId: string,
    rawMessage: unknown,
  ): Promise<{ status: number; body: ChatSendResponse | ApiErrorBody }> {
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    if (!message) {
      return {
        status: 400,
        body: { ok: false, error: { code: 'VALIDATION', message: '请输入页面修改指令' } },
      };
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return {
        status: 422,
        body: {
          ok: false,
          error: { code: 'VALIDATION', message: `指令不能超过 ${MAX_MESSAGE_LENGTH} 个字符` },
        },
      };
    }
    if (!this.hub.getSurfaceContext(surfaceId)) {
      return {
        status: 404,
        body: { ok: false, error: { code: 'NOT_FOUND', message: '页面不存在或已被删除' } },
      };
    }

    const userMessage = this.hub.appendChatMessage(surfaceId, 'user', message);
    const catalog = buildMcpCatalog(this.hub, surfaceId)!;
    const configuredPlanner = getPlannerInfo();

    let planner: ChatProviderInfo = configuredPlanner;
    let fallbackReason: string | undefined;
    let outcome: EditOutcome;

    if (configuredPlanner.mode === 'llm') {
      try {
        const priorHistory = this.hub
          .getChatMessages(surfaceId)
          .filter((item) => item.id !== userMessage.id);
        const result = await runLlmAgent({
          hub: this.hub,
          surfaceId,
          message,
          catalog,
          history: priorHistory,
        });
        outcome = result;
        if (result.interrupted) fallbackReason = result.interrupted;
      } catch (error) {
        fallbackReason = error instanceof Error ? error.message : String(error);
        planner = {
          mode: 'local',
          configured: true,
          model: 'local-rule-planner',
          ...(configuredPlanner.baseUrl ? { baseUrl: configuredPlanner.baseUrl } : {}),
        };
        outcome = this.applyLocalPlan(surfaceId, message, catalog);
      }
    } else {
      outcome = this.applyLocalPlan(surfaceId, message, catalog);
    }

    const meta = {
      planner,
      operations: outcome.operations,
      applied: outcome.applied,
      errors: outcome.errors,
      revision: outcome.revision,
      seq: outcome.seq,
      ...(fallbackReason ? { fallbackReason } : {}),
      ...(outcome.toolCalls && outcome.toolCalls.length > 0
        ? { toolCalls: outcome.toolCalls }
        : {}),
    };
    const assistantMessage = this.hub.appendChatMessage(
      surfaceId,
      'assistant',
      outcome.reply,
      meta,
    );

    return {
      status: 200,
      body: {
        ok: true,
        surfaceId,
        userMessage,
        assistantMessage,
        applied: outcome.applied,
        errors: outcome.errors,
        revision: outcome.revision,
        seq: outcome.seq,
        changed: outcome.changed,
        planner,
        ...(fallbackReason ? { fallbackReason } : {}),
        ...(outcome.toolCalls && outcome.toolCalls.length > 0
          ? { toolCalls: outcome.toolCalls }
          : {}),
      },
    };
  }
}
