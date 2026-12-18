/**
 * Optional OpenAI-compatible chat completion client.
 *
 * When `A2UI_LLM_API_KEY` (or `OPENAI_API_KEY`) is not configured, the chat
 * service uses the deterministic local planner instead. Any network / parse
 * error also falls back to the local planner so editing always works.
 */
import type { ChatProviderInfo } from '../../shared/chat';

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export function getLlmConfig(): LlmConfig {
  return {
    apiKey: process.env.A2UI_LLM_API_KEY || process.env.OPENAI_API_KEY || '',
    baseUrl: (process.env.A2UI_LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: process.env.A2UI_LLM_MODEL || 'gpt-4o-mini',
    timeoutMs: Number(process.env.A2UI_LLM_TIMEOUT_MS || 20_000),
  };
}

export function getPlannerInfo(): ChatProviderInfo {
  const config = getLlmConfig();
  if (config.apiKey) {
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

export interface LlmPromptInput {
  message: string;
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}

function extractContent(payload: any): string {
  const message = payload?.choices?.[0]?.message;
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
      .join('');
  }
  throw new Error('LLM 响应缺少 choices[0].message.content');
}

function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  const body = (fenced ? fenced[1] : trimmed).trim();
  const parsed = JSON.parse(body);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LLM 响应不是 JSON 对象');
  }
  return parsed as Record<string, unknown>;
}

export async function requestLlmPlan(input: LlmPromptInput): Promise<Record<string, unknown>> {
  const config = getLlmConfig();
  if (!config.apiKey) throw new Error('未配置 LLM API Key');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, config.timeoutMs));
  timer.unref?.();

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: input.systemPrompt },
          ...input.history.slice(-10).map((item) => ({ role: item.role, content: item.content })),
          { role: 'user', content: input.message },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`LLM 请求失败 (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }

    const payload = await response.json();
    return parseJsonObject(extractContent(payload));
  } finally {
    clearTimeout(timer);
  }
}
