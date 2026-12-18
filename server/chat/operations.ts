/**
 * Strict schemas for chat / MCP surface edit operations.
 *
 * The same operation vocabulary is used by:
 *  - the local rule-based planner and the optional LLM planner,
 *  - `SurfaceHub.applyChatOperations`,
 *  - MCP `tools/list` + `tools/call`.
 */
import { z } from 'zod';
import type { ChatOperation, ChatOperationType } from '../../shared/chat';
import { SECTION_ORDER, type SectionId } from '../../shared/surface';

const sectionIdSchema = z.enum(
  [...SECTION_ORDER] as [SectionId, ...SectionId[]],
);

const EditTextOp = z
  .object({
    type: z.literal('edit_text'),
    nodeId: z.string().min(1).max(120),
    text: z.string().min(1).max(4000),
  })
  .strict();

const SetUiStateOp = z
  .object({
    type: z.literal('set_ui_state'),
    path: z.string().min(1).max(80),
    value: z.union([z.string().max(500), z.number().finite(), z.boolean()]),
  })
  .strict();

const SetSectionVisibleOp = z
  .object({
    type: z.literal('set_section_visible'),
    sectionId: sectionIdSchema,
    visible: z.boolean(),
  })
  .strict();

const MoveSectionOp = z
  .object({
    type: z.literal('move_section'),
    sectionId: sectionIdSchema,
    before: sectionIdSchema.optional(),
    after: sectionIdSchema.optional(),
  })
  .strict();

const AddTodoOp = z
  .object({
    type: z.literal('add_todo'),
    title: z.string().min(1).max(200),
  })
  .strict();

const SetTodoDoneOp = z
  .object({
    type: z.literal('set_todo_done'),
    id: z.string().min(1).max(120).optional(),
    title: z.string().min(1).max(200).optional(),
    done: z.boolean(),
  })
  .strict();

const DeleteTodoOp = z
  .object({
    type: z.literal('delete_todo'),
    id: z.string().min(1).max(120).optional(),
    title: z.string().min(1).max(200).optional(),
  })
  .strict();

const ResetTemplateOp = z
  .object({
    type: z.literal('reset_template'),
  })
  .strict();

export const OperationSchema = z.discriminatedUnion('type', [
  EditTextOp,
  SetUiStateOp,
  SetSectionVisibleOp,
  MoveSectionOp,
  AddTodoOp,
  SetTodoDoneOp,
  DeleteTodoOp,
  ResetTemplateOp,
]);

export const TOOL_ARG_SCHEMAS: Record<ChatOperationType, z.ZodTypeAny> = {
  edit_text: EditTextOp.omit({ type: true }),
  set_ui_state: SetUiStateOp.omit({ type: true }),
  set_section_visible: SetSectionVisibleOp.omit({ type: true }),
  move_section: MoveSectionOp.omit({ type: true }),
  add_todo: AddTodoOp.omit({ type: true }),
  set_todo_done: SetTodoDoneOp.omit({ type: true }),
  delete_todo: DeleteTodoOp.omit({ type: true }),
  reset_template: ResetTemplateOp.omit({ type: true }),
};

export const TOOL_NAMES = Object.keys(TOOL_ARG_SCHEMAS) as ChatOperationType[];

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

export function parseOperation(
  raw: unknown,
): { ok: true; operation: ChatOperation } | { ok: false; error: string } {
  const result = OperationSchema.safeParse(raw);
  if (!result.success) return { ok: false, error: formatZodError(result.error) };
  return { ok: true, operation: result.data as ChatOperation };
}

export function parseOperations(raw: unknown): { operations: ChatOperation[]; errors: string[] } {
  if (!Array.isArray(raw)) {
    return { operations: [], errors: raw === undefined ? [] : ['operations 必须是数组'] };
  }
  const operations: ChatOperation[] = [];
  const errors: string[] = [];
  raw.forEach((item, index) => {
    const parsed = parseOperation(item);
    if (parsed.ok) operations.push(parsed.operation);
    else errors.push(`第 ${index + 1} 项操作无效：${parsed.error}`);
  });
  return { operations, errors };
}

export function toolCallToOperation(
  name: string,
  args: unknown,
): { ok: true; operation: ChatOperation } | { ok: false; error: string } {
  if (!(TOOL_NAMES as string[]).includes(name)) {
    return { ok: false, error: `未知的 MCP 工具：${name}` };
  }
  const schema = TOOL_ARG_SCHEMAS[name as ChatOperationType];
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const result = schema.safeParse(input);
  if (!result.success) {
    return { ok: false, error: formatZodError(result.error) };
  }
  return parseOperation({ ...(result.data as Record<string, unknown>), type: name });
}
