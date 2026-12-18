/**
 * OpenAI-compatible Chat Completions client used by the LLM agent loop.
 *
 * The chat editor can talk to any OpenAI-compatible endpoint (OpenAI, Azure
 * OpenAI compatible gateways, Ollama, vLLM, llama.cpp server, ...):
 *  - `A2UI_LLM_API_KEY` (or `OPENAI_API_KEY`) + optional `A2UI_LLM_BASE_URL`
 *  - or a local endpoint via `A2UI_LLM_BASE_URL` without an API key.
 *
 * When no LLM is configured, the chat service uses the deterministic local
 * planner instead. Any network / HTTP error also falls back to local planning
 * so editing always works.
 */
import type { ChatProviderInfo } from '../../shared/chat';

export interface LlmConfig {
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxRounds: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number, max: number): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.floor(value), max);
}

export function getLlmConfig(): LlmConfig {
  const apiKey = (process.env.A2UI_LLM_API_KEY || process.env.OPENAI_API_KEY || '').trim();
  const explicitBase = (process.env.A2UI_LLM_BASE_URL || '').trim();
  const explicitModel = (process.env.A2UI_LLM_MODEL || '').trim();
  const forceEnable = /^(?:1|true|yes|on)$/i.test((process.env.A2UI_LLM_ENABLED || '').trim());
  return {
    enabled: Boolean(apiKey || explicitBase || forceEnable),
    apiKey,
    baseUrl: (explicitBase || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: explicitModel || 'gpt-4o-mini',
    timeoutMs: parsePositiveInt(process.env.A2UI_LLM_TIMEOUT_MS, 20_000, 120_000),
    maxRounds: parsePositiveInt(process.env.A2UI_LLM_MAX_ROUNDS, 8, 24),
  };
}

export function getPlannerInfo(): ChatProviderInfo {
  const config = getLlmConfig();
  if (config.enabled) {
    return {
      mode: 'llm',
      configured: true,
      model: config.model,
      baseUrl: config.baseUrl,
    };
  }
  return {
    mode: 'local',
    configured: false,
    model: 'local-rule-planner',
  };
}

export interface ChatCompletionRequest {
  messages: Array<Record<string, unknown>>;
  tools?: Array<Record<string, unknown>>;
  tool_choice?: 'auto' | 'none' | { type: 'function'; function: { name: string } };
  temperature?: number;
}

/**
 * POST `<base>/chat/completions` and return the parsed payload. The HTTP
 * client only speaks the OpenAI protocol; tool execution lives in the MCP
 * bridge used by the planner.
 */
export async function requestChatCompletion(
  input: ChatCompletionRequest,
): Promise<any> {
  const config = getLlmConfig();
  if (!config.enabled) throw new Error('未配置 LLM');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  timer.unref?.();

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        temperature: input.temperature ?? 0.2,
        messages: input.messages,
        ...(input.tools && input.tools.length > 0 ? { tools: input.tools } : {}),
        ...(input.tool_choice ? { tool_choice: input.tool_choice } : {}),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `LLM 请求失败 (${response.status})${detail ? `: ${detail.slice(0, 300)}` : ''}`,
      );
    }

    return await response.json();
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`LLM 请求超时（${config.timeoutMs}ms）`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
