/** The plugin contract. A feature is one folder under `plugins/` whose `plugin.ts` default-exports this. */
import type { AnyEntity, EntitySchema } from '@mikro-orm/core';
import type { SqlEntityManager } from '@mikro-orm/mysql';
import type { z } from 'zod';
import type { PageDocumentInput } from '../../shared/page';

/** Works on both drivers; only the shared SQL surface is used. */
export type Em = SqlEntityManager;

export interface ToolContext {
  /** Runs inside one transaction per call; throwing rolls everything back. */
  em: Em;
  /** Set when the request came from a logged-in browser session. */
  session?: string;
  /** For side effects that must not happen if the transaction rolls back. */
  afterCommit: (run: () => void) => void;
}

export interface ToolDef<S extends z.ZodRawShape = z.ZodRawShape, R = unknown> {
  /** Without the plugin prefix. Published as `<plugin>__<name>`. */
  name: string;
  title: string;
  description: string;
  input: S;
  /** Read tools feed pages; every other tool marks this plugin's read tools as stale. */
  readOnly?: boolean;
  destructive?: boolean;
  /** Set to false to keep a tool away from agents and external MCP clients. */
  agent?: boolean;
  /** Sample phrase shown in the chat panel. */
  example?: string;
  handler: (args: z.objectOutputType<S, z.ZodTypeAny>, ctx: ToolContext) => Promise<R> | R;
  /** One human-readable line about what happened. */
  summary?: (result: R, args: z.objectOutputType<S, z.ZodTypeAny>) => string;
}

/** Infers handler argument types from the tool's input shape. */
export function defineTool<S extends z.ZodRawShape, R>(tool: ToolDef<S, R>): ToolDef {
  return tool as unknown as ToolDef;
}

export interface ChatCommand {
  pattern: RegExp;
  /** Returns the calls to make, or a string to answer without doing anything. */
  run: (
    match: RegExpMatchArray,
    ctx: { read: (tool: string) => Promise<unknown> },
  ) => Promise<PlannedCall[] | string> | PlannedCall[] | string;
}

export interface PlannedCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface PluginDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  /** Position in the navigation; lower comes first, default 0. The first page is the home page. */
  order?: number;
  /** Heading this plugin's pages appear under in the sidebar. Defaults to the plugin name. */
  navGroup?: string;
  /** Other plugins whose tools this plugin's pages may use. */
  uses?: string[];
  entities?: Array<EntitySchema<any> | (new () => AnyEntity)>;
  tools?: ToolDef[];
  pages?: PageDocumentInput[];
  /** Phrases the rule-based chat planner understands when no LLM is configured. */
  commands?: ChatCommand[];
  suggestions?: string[];
  /** Runs once, right after the plugin is first installed. */
  onInstall?: (ctx: ToolContext) => Promise<void>;
}

export function definePlugin(plugin: PluginDefinition): PluginDefinition {
  return plugin;
}

/** A failure the person should read, as opposed to a bug. */
export class ToolError extends Error {
  constructor(
    readonly code: 'NOT_FOUND' | 'VALIDATION' | 'CONFLICT' | 'FORBIDDEN' | 'UNAUTHENTICATED',
    message: string,
  ) {
    super(message);
  }
}
