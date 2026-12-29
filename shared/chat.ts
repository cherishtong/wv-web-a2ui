/** Shared types for the chat API and the capability catalog shown in the chat panel. */
import type { PageVersionInfo } from './protocol';

export interface ChatProviderInfo {
  mode: 'llm' | 'local';
  configured: boolean;
  model: string;
}

export interface ChatToolCallRecord {
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  summary?: string;
  error?: string;
}

export interface ChatMessageMeta {
  planner?: ChatProviderInfo;
  toolCalls?: ChatToolCallRecord[];
  fallbackReason?: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  meta?: ChatMessageMeta;
}

export interface ChatHistoryResponse {
  ok: true;
  pageId: string;
  messages: ChatMessageRecord[];
  planner: ChatProviderInfo;
}

export interface ChatSendResponse {
  ok: true;
  pageId: string;
  userMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
  planner: ChatProviderInfo;
}

export interface ToolInfo {
  name: string;
  title: string;
  description: string;
  inputSchema: { properties?: Record<string, Record<string, unknown>>; required?: string[]; [key: string]: unknown };
  readOnly: boolean;
  destructive: boolean;
  example?: string;
}

export interface EditableText {
  nodeId: string;
  component: string;
  field: 'text' | 'label';
  text: string;
}

export interface CapabilityCatalog {
  ok: true;
  pageId: string;
  version: number;
  locked: boolean;
  suggestions: string[];
  dataSources: Array<{ path: string; tool: string }>;
  tools: ToolInfo[];
  editableTexts: EditableText[];
  versions: PageVersionInfo[];
}
