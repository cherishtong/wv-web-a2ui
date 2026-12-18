/** Shared types for the chat editing API and the MCP capability catalog. */
import type { SectionId } from './surface';

export type ChatOperation =
  | { type: 'edit_text'; nodeId: string; text: string }
  | { type: 'set_ui_state'; path: string; value: string | number | boolean }
  | { type: 'set_section_visible'; sectionId: SectionId; visible: boolean }
  | { type: 'move_section'; sectionId: SectionId; before?: SectionId; after?: SectionId }
  | { type: 'add_todo'; title: string }
  | { type: 'set_todo_done'; id?: string; title?: string; done: boolean }
  | { type: 'delete_todo'; id?: string; title?: string }
  | { type: 'reset_template' };

export type ChatOperationType = ChatOperation['type'];

export interface ChatProviderInfo {
  mode: 'llm' | 'local';
  configured: boolean;
  model: string;
  baseUrl?: string;
}

export interface AppliedOperation {
  type: ChatOperationType;
  summary: string;
  nodeId?: string;
  path?: string;
  value?: unknown;
}

export interface ChatToolCallRecord {
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  error?: string;
}

export interface ChatMessageMeta {
  planner?: ChatProviderInfo;
  operations?: ChatOperation[];
  applied?: AppliedOperation[];
  errors?: string[];
  revision?: number;
  seq?: number;
  fallbackReason?: string;
  toolCalls?: ChatToolCallRecord[];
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
  surfaceId: string;
  messages: ChatMessageRecord[];
  planner: ChatProviderInfo;
}

export interface ChatSendRequest {
  surfaceId: string;
  message: string;
}

export interface ChatSendResponse {
  ok: true;
  surfaceId: string;
  userMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
  applied: AppliedOperation[];
  errors: string[];
  revision: number;
  seq: number;
  changed: boolean;
  planner: ChatProviderInfo;
  fallbackReason?: string;
  toolCalls?: ChatToolCallRecord[];
}

export interface ApiErrorBody {
  ok: false;
  error: { code: string; message: string };
}

export interface McpDataResource {
  uri: string;
  path: string;
  title: string;
  description?: string;
  mimeType: 'application/json';
  valueType: string;
  schemaNote?: string;
  value: unknown;
  editable: boolean;
  editableVia: ChatOperationType[];
}

export interface McpDataSource {
  id: string;
  title: string;
  description: string;
  resources: McpDataResource[];
}

export interface McpToolDescriptor {
  name: ChatOperationType;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
    additionalProperties: false;
  };
  samplePrompt: string;
  destructive?: boolean;
}

export interface McpEditableText {
  nodeId: string;
  component: string;
  field: 'text' | 'label';
  text: string;
  section?: string;
}

export interface McpCatalogResponse {
  ok: true;
  server: {
    name: string;
    version: string;
    protocolVersion: string;
    transport: string;
    rpcEndpoint: string;
  };
  surface: {
    surfaceId: string;
    route: string;
    revision: number;
    seq: number;
  };
  planner: ChatProviderInfo;
  dataSources: McpDataSource[];
  tools: McpToolDescriptor[];
  editableTexts: McpEditableText[];
}
