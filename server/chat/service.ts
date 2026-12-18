/**
 * Chat orchestration: persist messages, build surface context, ask the LLM
 * (falling back to the local planner), apply operations transactionally and
 * return the canonical assistant message.
 */
import type {
  ApiErrorBody,
  ChatHistoryResponse,
  ChatProviderInfo,
  ChatSendResponse,
} from '../../shared/chat';
import type { SurfaceHub } from '../runtime/hub';
import { buildMcpCatalog } from '../mcp/registry';
import { getPlannerInfo } from './llm';
import { planLocalEdit, planWithLlm, type PlannedEdit } from './planner';

const MAX_MESSAGE_LENGTH = 4000;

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

    let plan: PlannedEdit;
    let planner: ChatProviderInfo = configuredPlanner;
    let fallbackReason: string | undefined;

    if (configuredPlanner.mode === 'llm') {
      try {
        const priorHistory = this.hub
          .getChatMessages(surfaceId)
          .filter((item) => item.id !== userMessage.id);
        plan = await planWithLlm(message, catalog, priorHistory);
      } catch (error) {
        fallbackReason = error instanceof Error ? error.message : String(error);
        plan = planLocalEdit(message, catalog);
        planner = {
          mode: 'local',
          configured: true,
          model: 'local-rule-planner',
          ...(configuredPlanner.baseUrl ? { baseUrl: configuredPlanner.baseUrl } : {}),
        };
      }
    } else {
      plan = planLocalEdit(message, catalog);
    }

    const apply = this.hub.applyChatOperations(surfaceId, plan.operations, 'chat');
    const errors = [...(plan.validationErrors ?? []), ...apply.errors];
    let reply = plan.reply;
    if (errors.length > 0) {
      if (apply.applied.length > 0) {
        reply = `${reply}\n\n部分操作未执行：${errors.join('；')}`;
      } else if (plan.operations.length > 0 || plan.source === 'llm') {
        reply = `${reply}\n\n未执行：${errors.join('；')}`;
      }
    }
    const meta = {
      planner,
      operations: plan.operations,
      applied: apply.applied,
      errors,
      revision: apply.revision,
      seq: apply.seq,
      ...(fallbackReason ? { fallbackReason } : {}),
    };
    const assistantMessage = this.hub.appendChatMessage(
      surfaceId,
      'assistant',
      reply,
      meta,
    );

    return {
      status: 200,
      body: {
        ok: true,
        surfaceId,
        userMessage,
        assistantMessage,
        applied: apply.applied,
        errors,
        revision: apply.revision,
        seq: apply.seq,
        changed: apply.changed,
        planner,
        ...(fallbackReason ? { fallbackReason } : {}),
      },
    };
  }
}
