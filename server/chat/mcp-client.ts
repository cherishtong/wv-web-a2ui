/**
 * In-process MCP client used by the LLM agent loop.
 *
 * Instead of calling business logic directly, the LLM agent discovers tools
 * via JSON-RPC `tools/list` and executes them via `tools/call` against the
 * same MCP handler that powers `POST /api/mcp`. This keeps the MCP surface as
 * the single source of truth for what the LLM can do.
 */
import type { SurfaceHub } from '../runtime/hub';
import { handleMcpRpc } from '../mcp/registry';

export interface McpRpcClientResult {
  ok: boolean;
  result?: any;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpToolListEntry {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
  };
}

let rpcId = 0;

export function mcpRpc(
  hub: SurfaceHub,
  surfaceId: string,
  method: string,
  params: Record<string, unknown> = {},
  options: { source?: string } = {},
): McpRpcClientResult {
  rpcId += 1;
  const { body } = handleMcpRpc(
    hub,
    {
      jsonrpc: '2.0',
      id: `chat_${rpcId}`,
      method,
      params: { surfaceId, ...params },
    },
    surfaceId,
    options,
  );
  if (!body) {
    return { ok: false, error: { code: -32603, message: `MCP ${method} 未返回响应` } };
  }
  if (body.error) return { ok: false, error: body.error };
  return { ok: true, result: body.result };
}

export function listMcpTools(
  hub: SurfaceHub,
  surfaceId: string,
): McpToolListEntry[] {
  const response = mcpRpc(hub, surfaceId, 'tools/list');
  if (!response.ok) {
    throw new Error(`MCP tools/list 失败：${response.error?.message ?? '未知错误'}`);
  }
  const tools = response.result?.tools;
  if (!Array.isArray(tools)) throw new Error('MCP tools/list 缺少 tools 数组');
  return tools as McpToolListEntry[];
}

export function callMcpTool(
  hub: SurfaceHub,
  surfaceId: string,
  name: string,
  args: unknown,
): McpRpcClientResult {
  return mcpRpc(hub, surfaceId, 'tools/call', { name, arguments: args }, { source: 'chat' });
}
