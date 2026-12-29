/**
 * MCP gateway: every plugin is an MCP server, reached through an MCP client
 * over the in-memory transport. Pages, the chat agent and external MCP clients
 * all go through `call`, so there is one path for validation and for telling
 * browsers which data went stale.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import type { ToolInfo } from '../../shared/chat';
import type { Database } from './db';
import type { EventBus } from './events';
import { ToolError, type ToolContext, type ToolDef } from './plugin';

export type ToolOutcome =
  | { ok: true; result: unknown; summary: string }
  | { ok: false; code: string; message: string };

interface Connection {
  client: Client;
  server: McpServer;
  tools: Map<string, { info: ToolInfo; wire: Tool; agent: boolean }>;
}

export async function inTransaction<T>(
  db: Database,
  run: (ctx: ToolContext) => Promise<T>,
  extra: Pick<ToolContext, 'session'> = {},
): Promise<{ result: T; committed: () => void }> {
  const after: Array<() => void> = [];
  const result = await db
    .em()
    .transactional((em) =>
      run({ ...extra, em: em as unknown as ToolContext['em'], afterCommit: (task) => after.push(task) }),
    );
  return { result, committed: () => after.forEach((task) => task()) };
}

export class McpGateway {
  private readonly connections = new Map<string, Connection>();
  /** Who is calling: the MCP client only passes tool arguments, so the caller's session rides alongside. */
  private readonly scope = new AsyncLocalStorage<{ session?: string }>();

  constructor(
    private readonly db: Database,
    private readonly events: EventBus,
  ) {}

  async connect(pluginId: string, version: string, tools: ToolDef[]): Promise<void> {
    await this.disconnect(pluginId);
    const server = new McpServer({ name: pluginId, version });
    for (const tool of tools) {
      server.registerTool(
        tool.name,
        {
          title: tool.title,
          description: tool.description,
          inputSchema: z.object(tool.input).strict(),
          annotations: {
            title: tool.title,
            readOnlyHint: Boolean(tool.readOnly),
            destructiveHint: Boolean(tool.destructive),
          },
        },
        (args: any) => this.run(pluginId, tool, args),
      );
    }
    const client = new Client({ name: 'butler', version: '1.0.0' });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    const listed = tools.length > 0 ? (await client.listTools()).tools : [];
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    this.connections.set(pluginId, {
      client,
      server,
      tools: new Map(
        listed.map((wire) => {
          const def = byName.get(wire.name)!;
          const name = `${pluginId}__${wire.name}`;
          const info: ToolInfo = {
            name,
            title: def.title,
            description: def.description,
            inputSchema: wire.inputSchema as ToolInfo['inputSchema'],
            readOnly: Boolean(def.readOnly),
            destructive: Boolean(def.destructive),
            ...(def.example ? { example: def.example } : {}),
          };
          return [name, { info, wire: { ...wire, name }, agent: def.agent !== false }];
        }),
      ),
    });
  }

  async disconnect(pluginId: string): Promise<void> {
    const connection = this.connections.get(pluginId);
    if (!connection) return;
    this.connections.delete(pluginId);
    await connection.client.close();
    await connection.server.close();
  }

  private async run(pluginId: string, tool: ToolDef, args: any): Promise<CallToolResult> {
    try {
      const { result, committed } = await inTransaction(
        this.db,
        async (ctx) => tool.handler(args, ctx),
        this.scope.getStore() ?? {},
      );
      committed();
      const summary = tool.summary?.(result, args) ?? tool.title;
      return { content: [{ type: 'text', text: summary }], structuredContent: { result: result ?? null } };
    } catch (error) {
      if (error instanceof ToolError) {
        return {
          isError: true,
          content: [{ type: 'text', text: error.message }],
          structuredContent: { code: error.code, message: error.message },
        };
      }
      // The message may quote SQL parameters, so it stays in the server log without them.
      console.error(`[tool] ${pluginId}__${tool.name} failed: ${(error as { code?: string }).code ?? ''} ${(error as Error).name}`);
      if (process.env.BUTLER_DEBUG) console.error(error);
      return {
        isError: true,
        content: [{ type: 'text', text: '操作失败，请稍后重试' }],
        structuredContent: { code: 'INTERNAL', message: '操作失败，请稍后重试' },
      };
    }
  }

  private find(name: string) {
    const [pluginId] = name.split('__');
    const connection = this.connections.get(pluginId);
    const tool = connection?.tools.get(name);
    return connection && tool ? { connection, tool, pluginId } : undefined;
  }

  has(name: string): boolean {
    return Boolean(this.find(name));
  }

  isReadOnly(name: string): boolean {
    return Boolean(this.find(name)?.tool.info.readOnly);
  }

  tools(options: { agentOnly?: boolean } = {}): ToolInfo[] {
    return [...this.connections.values()].flatMap((connection) =>
      [...connection.tools.values()].filter((tool) => !options.agentOnly || tool.agent).map((tool) => tool.info),
    );
  }

  async call(
    name: string,
    args: Record<string, unknown>,
    options: { causedBy?: string; agent?: boolean; session?: string } = {},
  ): Promise<ToolOutcome> {
    const found = this.find(name);
    if (!found || (options.agent && !found.tool.agent)) {
      return { ok: false, code: 'UNKNOWN_TOOL', message: `没有可用的工具：${name}` };
    }
    let raw: CallToolResult;
    try {
      raw = await this.scope.run({ session: options.session }, () =>
        found.connection.client.callTool({
          name: name.slice(found.pluginId.length + 2),
          arguments: args,
        }),
      ) as CallToolResult;
    } catch (error) {
      return { ok: false, code: 'VALIDATION', message: (error as Error).message };
    }
    const text = raw.content.map((part) => (part.type === 'text' ? part.text : '')).join('');
    const structured = raw.structuredContent as { result?: unknown; code?: string; message?: string } | undefined;
    if (raw.isError) {
      return { ok: false, code: structured?.code ?? 'VALIDATION', message: structured?.message ?? text };
    }
    if (!found.tool.info.readOnly) {
      const stale = [...found.connection.tools.values()].filter((tool) => tool.info.readOnly).map((tool) => tool.info.name);
      if (stale.length > 0) {
        this.events.emit({
          type: 'data.invalidated',
          tools: stale,
          ...(options.causedBy ? { causedBy: options.causedBy } : {}),
        });
      }
    }
    return { ok: true, result: structured?.result, summary: text };
  }

  /** One MCP server exposing every plugin's agent tools, for external MCP clients. */
  createPublicServer(): Server {
    const server = new Server({ name: 'butler', version: '1.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [...this.connections.values()].flatMap((connection) =>
        [...connection.tools.values()].filter((tool) => tool.agent).map((tool) => tool.wire),
      ),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const outcome = await this.call(request.params.name, request.params.arguments ?? {}, { agent: true });
      return outcome.ok
        ? { content: [{ type: 'text', text: outcome.summary }], structuredContent: { result: outcome.result } }
        : { isError: true, content: [{ type: 'text', text: outcome.message }] };
    });
    return server;
  }

  async close(): Promise<void> {
    for (const pluginId of [...this.connections.keys()]) await this.disconnect(pluginId);
  }
}
