/**
 * shadcn catalog — component API (schema-only, shared by client and server).
 *
 * Shapes follow A2UI v1.0:
 *   { id, component: "<Name>", ...props }
 * Dynamic props use { "@path": "/foo" }; children use child ids or
 * { componentId, path } template refs.
 *
 * The catalog is intentionally generic: primitives (Button, Tabs, Select,
 * Chart, DataTable, CodeBlock, …) that compose into a full shadcn-style site
 * from templates stored in SQLite.
 */
import { z } from 'zod';
import {
  CommonSchemas,
  ChildSchema,
  ChildListSchema,
} from '@a2ui/web_core/v1_0';

export const CATALOG_ID = 'shadcn';

const gap = z.number().int().min(0).max(16).optional();
const className = z.string().max(4000).optional();
const iconName = z.string().max(40).optional();
const anchor = z.string().max(80).optional();

const dString = CommonSchemas.DynamicString;
const dBool = CommonSchemas.DynamicBoolean;
const dNumber = CommonSchemas.DynamicNumber;
const dValue = CommonSchemas.DynamicValue;

const chartTone = z.enum(['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5']);

export const ColumnApi = {
  name: 'Column',
  schema: z
    .object({
      children: ChildListSchema,
      gap,
      anchor,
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
      anchor,
      className,
    })
    .strict(),
};

export const GridApi = {
  name: 'Grid',
  schema: z
    .object({
      children: ChildListSchema,
      cols: z.number().int().min(1).max(6).optional(),
      smCols: z.number().int().min(1).max(6).optional(),
      mdCols: z.number().int().min(1).max(6).optional(),
      lgCols: z.number().int().min(1).max(6).optional(),
      gap,
      anchor,
      className,
    })
    .strict(),
};

export const TextApi = {
  name: 'Text',
  schema: z
    .object({
      text: dString,
      variant: z
        .enum([
          'display',
          'h1',
          'h2',
          'h3',
          'h4',
          'lead',
          'body',
          'small',
          'muted',
          'mono',
          'eyebrow',
        ])
        .optional(),
      strike: dBool.optional(),
      muted: dBool.optional(),
      className,
    })
    .strict(),
};

export const InputApi = {
  name: 'Input',
  schema: z
    .object({
      value: dString,
      type: z.enum(['text', 'email', 'password', 'search', 'url']).optional(),
      placeholder: dString.optional(),
      label: dString.optional(),
      icon: iconName,
      disabled: dBool.optional(),
      submitAction: CommonSchemas.Action.optional(),
      className,
    })
    .strict(),
};

export const ButtonApi = {
  name: 'Button',
  schema: z
    .object({
      label: dString.optional(),
      variant: z
        .enum(['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'])
        .optional(),
      size: z.enum(['default', 'sm', 'lg', 'icon', 'icon-sm', 'xs']).optional(),
      icon: iconName,
      iconRight: iconName,
      action: CommonSchemas.Action.optional(),
      loading: dBool.optional(),
      disabled: dBool.optional(),
      title: dString.optional(),
      className,
    })
    .strict(),
};

export const CardApi = {
  name: 'Card',
  schema: z
    .object({
      children: ChildListSchema,
      padding: z.enum(['none', 'sm', 'default', 'lg']).optional(),
      anchor,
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
      checked: dBool,
      action: CommonSchemas.Action.optional(),
      label: dString.optional(),
      disabled: dBool.optional(),
      className,
    })
    .strict(),
};

export const BadgeApi = {
  name: 'Badge',
  schema: z
    .object({
      text: dString,
      variant: z
        .enum(['default', 'secondary', 'outline', 'destructive', 'success'])
        .optional(),
      icon: iconName,
      dot: z.boolean().optional(),
      className,
    })
    .strict(),
};

export const EmptyStateApi = {
  name: 'EmptyState',
  schema: z
    .object({
      icon: iconName,
      title: dString,
      description: dString.optional(),
      className,
    })
    .strict(),
};

export const SpinnerApi = {
  name: 'Spinner',
  schema: z.object({ className }).strict(),
};

// ---- new primitives ----

export const SeparatorApi = {
  name: 'Separator',
  schema: z
    .object({
      orientation: z.enum(['horizontal', 'vertical']).optional(),
      className,
    })
    .strict(),
};

export const IconApi = {
  name: 'Icon',
  schema: z
    .object({
      name: z.string().max(40),
      className,
    })
    .strict(),
};

export const KbdApi = {
  name: 'Kbd',
  schema: z
    .object({
      text: dString,
      className,
    })
    .strict(),
};

export const LinkApi = {
  name: 'Link',
  schema: z
    .object({
      label: dString,
      href: dString,
      variant: z
        .enum(['default', 'secondary', 'outline', 'ghost', 'link', 'muted', 'footer'])
        .optional(),
      size: z.enum(['default', 'sm', 'lg']).optional(),
      icon: iconName,
      iconRight: iconName,
      external: z.boolean().optional(),
      title: dString.optional(),
      className,
    })
    .strict(),
};

export const SwitchApi = {
  name: 'Switch',
  schema: z
    .object({
      checked: dBool,
      action: CommonSchemas.Action.optional(),
      disabled: dBool.optional(),
      label: dString.optional(),
      ariaLabel: z.string().max(120).optional(),
      className,
    })
    .strict(),
};

export const SelectApi = {
  name: 'Select',
  schema: z
    .object({
      value: dString,
      options: dValue,
      placeholder: dString.optional(),
      label: dString.optional(),
      disabled: dBool.optional(),
      className,
    })
    .strict(),
};

export const SliderApi = {
  name: 'Slider',
  schema: z
    .object({
      value: dNumber,
      min: z.number().optional(),
      max: z.number().optional(),
      step: z.number().positive().optional(),
      disabled: dBool.optional(),
      label: dString.optional(),
      showValue: z.boolean().optional(),
      unit: z.string().max(12).optional(),
      className,
    })
    .strict(),
};

export const ProgressApi = {
  name: 'Progress',
  schema: z
    .object({
      value: dNumber,
      className,
      indicatorClassName: z.string().max(120).optional(),
    })
    .strict(),
};

export const AvatarApi = {
  name: 'Avatar',
  schema: z
    .object({
      name: dString,
      src: dString.optional(),
      size: z.enum(['sm', 'default', 'lg']).optional(),
      status: dString.optional(),
      className,
    })
    .strict(),
};

export const AccordionApi = {
  name: 'Accordion',
  schema: z
    .object({
      items: dValue,
      defaultValue: z.string().optional(),
      className,
    })
    .strict(),
};

export const AlertApi = {
  name: 'Alert',
  schema: z
    .object({
      title: dString,
      description: dString.optional(),
      icon: iconName,
      variant: z.enum(['default', 'info', 'success', 'warning', 'destructive']).optional(),
      className,
    })
    .strict(),
};

export const StatCardApi = {
  name: 'StatCard',
  schema: z
    .object({
      label: dString,
      value: dString,
      delta: dString.optional(),
      trend: z.enum(['up', 'down']).optional(),
      hint: dString.optional(),
      icon: iconName,
      tone: z.enum(['default', 'violet', 'sky', 'emerald', 'amber', 'rose']).optional(),
      spark: dValue.optional(),
      className,
    })
    .strict(),
};

// ---- tabs (context family; the active value lives in the A2UI data model) ----

export const TabsApi = {
  name: 'Tabs',
  schema: z
    .object({
      value: dString,
      group: z.string().max(40).optional(),
      variant: z.enum(['pill', 'line']).optional(),
      children: ChildListSchema,
      className,
    })
    .strict(),
};

export const TabsListApi = {
  name: 'TabsList',
  schema: z
    .object({
      group: z.string().max(40).optional(),
      variant: z.enum(['pill', 'line']).optional(),
      ariaLabel: z.string().max(120).optional(),
      children: ChildListSchema,
      className,
    })
    .strict(),
};

export const TabsTriggerApi = {
  name: 'TabsTrigger',
  schema: z
    .object({
      group: z.string().max(40).optional(),
      variant: z.enum(['pill', 'line']).optional(),
      value: z.string().min(1).max(120),
      label: dString.optional(),
      icon: iconName,
      badge: dString.optional(),
      disabled: z.boolean().optional(),
      children: ChildListSchema.optional(),
      className,
    })
    .strict(),
};

export const TabsContentApi = {
  name: 'TabsContent',
  schema: z
    .object({
      group: z.string().max(40).optional(),
      value: z.string().min(1).max(120),
      children: ChildListSchema,
      className,
    })
    .strict(),
};

// ---- data display ----

export const DataTableApi = {
  name: 'DataTable',
  schema: z
    .object({
      columns: dValue,
      rows: dValue,
      caption: dString.optional(),
      emptyText: dString.optional(),
      className,
    })
    .strict(),
};

export const CodeBlockApi = {
  name: 'CodeBlock',
  schema: z
    .object({
      code: dString,
      language: dString.optional(),
      filename: dString.optional(),
      lineNumbers: z.boolean().optional(),
      maxHeight: z.number().min(80).max(900).optional(),
      className,
    })
    .strict(),
};

export const CommandTabsApi = {
  name: 'CommandTabs',
  schema: z
    .object({
      commands: dValue,
      value: dString,
      className,
    })
    .strict(),
};

export const ColorSwatchesApi = {
  name: 'ColorSwatches',
  schema: z
    .object({
      options: dValue,
      value: dString,
      className,
    })
    .strict(),
};

export const ThemePreviewApi = {
  name: 'ThemePreview',
  schema: z
    .object({
      base: dString,
      accent: dString,
      radius: dNumber,
      className,
    })
    .strict(),
};

// ---- charts ----

export const AreaChartApi = {
  name: 'AreaChart',
  schema: z
    .object({
      data: dValue,
      series: dValue,
      height: z.number().min(120).max(460).optional(),
      showGrid: z.boolean().optional(),
      showXAxis: z.boolean().optional(),
      showYAxis: z.boolean().optional(),
      showLegend: z.boolean().optional(),
      className,
    })
    .strict(),
};

export const BarChartApi = {
  name: 'BarChart',
  schema: z
    .object({
      data: dValue,
      series: dValue,
      height: z.number().min(120).max(460).optional(),
      showGrid: z.boolean().optional(),
      showXAxis: z.boolean().optional(),
      showYAxis: z.boolean().optional(),
      showLegend: z.boolean().optional(),
      className,
    })
    .strict(),
};

export const DonutChartApi = {
  name: 'DonutChart',
  schema: z
    .object({
      data: dValue,
      centerLabel: dString.optional(),
      centerValue: dString.optional(),
      size: z.number().min(100).max(320).optional(),
      className,
    })
    .strict(),
};

export const SparklineApi = {
  name: 'Sparkline',
  schema: z
    .object({
      data: dValue,
      color: chartTone.optional(),
      fill: z.boolean().optional(),
      strokeWidth: z.number().min(1).max(4).optional(),
      className,
    })
    .strict(),
};

// ---- vault: secrets stay inside these components and never enter the data model ----

export const SecretTextApi = {
  name: 'SecretText',
  schema: z
    .object({
      /** Row id inside a list template; the secret itself is read by the component, never bound. */
      rowId: dString.optional(),
      field: z.enum(['account', 'password', 'note']).optional(),
      name: z.string().max(20).optional(),
      masked: z.boolean().optional(),
      eye: z.boolean().optional(),
      icon: z.boolean().optional(),
      className,
    })
    .strict(),
};

export const MetaTextApi = {
  name: 'MetaText',
  schema: z.object({ value: z.unknown(), className }).strict(),
};

export const SecretFormApi = {
  name: 'SecretForm',
  schema: z.object({ className }).strict(),
};

export const VaultApi = {
  name: 'Vault',
  schema: z
    .object({
      kind: z.enum([
        'setup',
        'unlock',
        'unlocked',
        'status',
        'meta',
        'search',
        'new',
        'lock',
        'categories',
        'copy',
        'edit',
        'remove',
      ]),
      field: z.enum(['account', 'password', 'note']).optional(),
      rowId: dString.optional(),
      children: ChildListSchema.optional(),
      className,
    })
    .strict(),
};

/** All component APIs keyed by component type. Server validates templates with these. */
export const catalogApis = {
  Column: ColumnApi,
  Row: RowApi,
  Grid: GridApi,
  Text: TextApi,
  Input: InputApi,
  Button: ButtonApi,
  Card: CardApi,
  List: ListApi,
  Checkbox: CheckboxApi,
  Badge: BadgeApi,
  EmptyState: EmptyStateApi,
  Spinner: SpinnerApi,
  Separator: SeparatorApi,
  Icon: IconApi,
  Kbd: KbdApi,
  Link: LinkApi,
  Switch: SwitchApi,
  Select: SelectApi,
  Slider: SliderApi,
  Progress: ProgressApi,
  Avatar: AvatarApi,
  Accordion: AccordionApi,
  Alert: AlertApi,
  StatCard: StatCardApi,
  Tabs: TabsApi,
  TabsList: TabsListApi,
  TabsTrigger: TabsTriggerApi,
  TabsContent: TabsContentApi,
  DataTable: DataTableApi,
  CodeBlock: CodeBlockApi,
  CommandTabs: CommandTabsApi,
  ColorSwatches: ColorSwatchesApi,
  ThemePreview: ThemePreviewApi,
  AreaChart: AreaChartApi,
  BarChart: BarChartApi,
  DonutChart: DonutChartApi,
  Sparkline: SparklineApi,
  SecretText: SecretTextApi,
  MetaText: MetaTextApi,
  SecretForm: SecretFormApi,
  Vault: VaultApi,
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
