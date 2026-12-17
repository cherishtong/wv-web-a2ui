/**
 * shadcn catalog — component API (schema-only, shared by client and server).
 *
 * Shapes follow A2UI v1.0:
 *   { id, component: "<Name>", ...props }
 * Dynamic props use { "@path": "/foo" }; children use child ids or
 * { componentId, path } template refs.
 */
import { z } from 'zod';
import {
  CommonSchemas,
  ChildSchema,
  ChildListSchema,
} from '@a2ui/web_core/v1_0';

export const CATALOG_ID = 'shadcn';

const gap = z.number().int().min(0).max(16).optional();
const className = z.string().max(500).optional();

export const ColumnApi = {
  name: 'Column',
  schema: z
    .object({
      children: ChildListSchema,
      gap,
      className,
    })
    .strict(),
};

export const RowApi = {
  name: 'Row',
  schema: z
    .object({
      children: ChildListSchema,
      gap,
      align: z.enum(['start', 'center', 'end', 'stretch']).optional(),
      justify: z.enum(['start', 'center', 'end', 'between']).optional(),
      wrap: z.boolean().optional(),
      className,
    })
    .strict(),
};

export const TextApi = {
  name: 'Text',
  schema: z
    .object({
      text: CommonSchemas.DynamicString,
      variant: z
        .enum(['h1', 'h2', 'h3', 'body', 'small', 'muted', 'lead'])
        .optional(),
      strike: CommonSchemas.DynamicBoolean.optional(),
      muted: CommonSchemas.DynamicBoolean.optional(),
      className,
    })
    .strict(),
};

export const InputApi = {
  name: 'Input',
  schema: z
    .object({
      value: CommonSchemas.DynamicString,
      placeholder: CommonSchemas.DynamicString.optional(),
      label: CommonSchemas.DynamicString.optional(),
      disabled: CommonSchemas.DynamicBoolean.optional(),
      submitAction: CommonSchemas.Action.optional(),
      className,
    })
    .strict(),
};

export const ButtonApi = {
  name: 'Button',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      variant: z
        .enum(['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'])
        .optional(),
      size: z.enum(['default', 'sm', 'lg', 'icon']).optional(),
      icon: z.string().max(40).optional(),
      action: CommonSchemas.Action.optional(),
      loading: CommonSchemas.DynamicBoolean.optional(),
      disabled: CommonSchemas.DynamicBoolean.optional(),
      title: CommonSchemas.DynamicString.optional(),
      className,
    })
    .strict(),
};

export const CardApi = {
  name: 'Card',
  schema: z
    .object({
      children: ChildListSchema,
      className,
    })
    .strict(),
};

export const ListApi = {
  name: 'List',
  schema: z
    .object({
      children: ChildListSchema,
      empty: ChildSchema.optional(),
      className,
      divided: z.boolean().optional(),
    })
    .strict(),
};

export const CheckboxApi = {
  name: 'Checkbox',
  schema: z
    .object({
      checked: CommonSchemas.DynamicBoolean,
      action: CommonSchemas.Action.optional(),
      label: CommonSchemas.DynamicString.optional(),
      disabled: CommonSchemas.DynamicBoolean.optional(),
      className,
    })
    .strict(),
};

export const BadgeApi = {
  name: 'Badge',
  schema: z
    .object({
      text: CommonSchemas.DynamicString,
      variant: z
        .enum(['default', 'secondary', 'outline', 'destructive', 'success'])
        .optional(),
      className,
    })
    .strict(),
};

export const EmptyStateApi = {
  name: 'EmptyState',
  schema: z
    .object({
      icon: z.string().max(40).optional(),
      title: CommonSchemas.DynamicString,
      description: CommonSchemas.DynamicString.optional(),
      className,
    })
    .strict(),
};

export const SpinnerApi = {
  name: 'Spinner',
  schema: z.object({ className }).strict(),
};

/** All component APIs keyed by component type. Server validates templates with these. */
export const catalogApis = {
  Column: ColumnApi,
  Row: RowApi,
  Text: TextApi,
  Input: InputApi,
  Button: ButtonApi,
  Card: CardApi,
  List: ListApi,
  Checkbox: CheckboxApi,
  Badge: BadgeApi,
  EmptyState: EmptyStateApi,
  Spinner: SpinnerApi,
} as const;

export type ComponentType = keyof typeof catalogApis;

export function validateComponentNode(node: {
  id: string;
  component: string;
  [key: string]: unknown;
}): string | null {
  const api = (catalogApis as Record<string, { schema: z.ZodTypeAny }>)[node.component];
  if (!api) return `Unknown component type "${node.component}"`;
  const { id: _id, component: _component, ...props } = node;
  const result = api.schema.safeParse(props);
  if (!result.success) {
    return `${node.component}#${node.id}: ${result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'} ${i.message}`)
      .join('; ')}`;
  }
  return null;
}
