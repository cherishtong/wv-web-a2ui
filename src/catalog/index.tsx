/**
 * shadcn catalog — React implementations for every component declared in
 * `shared/catalog.ts`. The official A2UI `createComponentImplementation`
 * generic binder resolves `{ "@path": "..." }` bindings and template scopes,
 * so these components only deal with plain resolved props.
 */
import * as React from 'react';
import { createComponentImplementation } from '@a2ui/react';
import { Catalog } from '@a2ui/web_core';
import {
  Check,
  CircleCheck,
  ListTodo,
  Plus,
  RotateCw,
  Sparkles,
  SquareCheckBig,
  Trash2,
  Wifi,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { catalogApis, CATALOG_ID } from '@shared/catalog';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Checkbox } from '@/ui/checkbox';
import { Badge } from '@/ui/badge';
import { Card, CardContent } from '@/ui/card';
import { Spinner } from '@/ui/spinner';

type BuildChild = (id: string, basePath?: string) => React.ReactNode;
type ChildToken = string | { id: string; basePath?: string };

/** Renders a resolved child token: component id, or template ref {id, basePath}. */
function renderToken(token: unknown, buildChild: BuildChild): React.ReactNode {
  if (typeof token === 'string') return buildChild(token);
  if (token && typeof token === 'object' && typeof (token as { id?: string }).id === 'string') {
    const ref = token as { id: string; basePath?: string };
    return buildChild(ref.id, ref.basePath);
  }
  return null;
}

function childKey(token: unknown, index: number): string {
  if (typeof token === 'string') return `${token}:${index}`;
  if (token && typeof token === 'object') {
    const ref = token as { id?: string; basePath?: string };
    return `${ref.id ?? 'item'}:${ref.basePath ?? index}`;
  }
  return `child:${index}`;
}

function renderChildren(children: unknown, buildChild: BuildChild): React.ReactNode {
  const list = Array.isArray(children) ? children : children == null ? [] : [children];
  return list.map((child, index) => (
    <React.Fragment key={childKey(child, index)}>{renderToken(child, buildChild)}</React.Fragment>
  ));
}

type DebugAttrs = { 'data-a2ui-id'?: string; 'data-a2ui-path'?: string };

/**
 * Inert DOM markers on every component root so the live debugger can locate
 * the element rendered for a component instance (including template rows).
 */
function nodeAttrs(context: any): DebugAttrs {
  const id = context?.componentModel?.id;
  if (typeof id !== 'string' || !id) return {};
  const path = context?.dataContext?.path;
  return typeof path === 'string' && path
    ? { 'data-a2ui-id': id, 'data-a2ui-path': path }
    : { 'data-a2ui-id': id };
}

// ---- layout utilities (static maps keep Tailwind's scanner happy) ----
const gapMap: Record<number, string> = {
  0: 'gap-0',
  1: 'gap-1',
  2: 'gap-2',
  3: 'gap-3',
  4: 'gap-4',
  5: 'gap-5',
  6: 'gap-6',
  7: 'gap-7',
  8: 'gap-8',
  9: 'gap-9',
  10: 'gap-10',
  11: 'gap-11',
  12: 'gap-12',
  13: 'gap-13',
  14: 'gap-14',
  15: 'gap-15',
  16: 'gap-16',
};

const alignMap: Record<string, string> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
};

const justifyMap: Record<string, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
};

const iconMap: Record<string, LucideIcon> = {
  check: Check,
  'trash-2': Trash2,
  plus: Plus,
  'circle-check': CircleCheck,
  'square-check-big': SquareCheckBig,
  'list-todo': ListTodo,
  'rotate-cw': RotateCw,
  'refresh-cw': RotateCw,
  sparkles: Sparkles,
  wifi: Wifi,
  'wifi-off': WifiOff,
  x: X,
};

function CatalogIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = name ? iconMap[name] : undefined;
  if (!Icon) return null;
  return <Icon aria-hidden="true" className={className} />;
}

// ---- component implementations ----

function ColumnImpl({ props, buildChild, context }: any) {
  return (
    <div
      data-slot="a2ui-column"
      {...nodeAttrs(context)}
      className={cn('flex min-w-0 flex-col', gapMap[props.gap ?? 4] ?? 'gap-4', props.className)}
    >
      {renderChildren(props.children, buildChild)}
    </div>
  );
}

function RowImpl({ props, buildChild, context }: any) {
  return (
    <div
      data-slot="a2ui-row"
      {...nodeAttrs(context)}
      className={cn(
        'flex min-w-0 flex-row',
        gapMap[props.gap ?? 2] ?? 'gap-2',
        props.align ? alignMap[props.align] : 'items-center',
        props.justify ? justifyMap[props.justify] : undefined,
        props.wrap && 'flex-wrap',
        props.className,
      )}
    >
      {renderChildren(props.children, buildChild)}
    </div>
  );
}

const textVariants: Record<string, { tag: 'h1' | 'h2' | 'h3' | 'p'; className: string }> = {
  h1: { tag: 'h1', className: 'scroll-m-20 text-3xl font-semibold tracking-tight text-balance' },
  h2: { tag: 'h2', className: 'scroll-m-20 text-2xl font-semibold tracking-tight' },
  h3: { tag: 'h3', className: 'scroll-m-20 text-lg font-semibold tracking-tight' },
  lead: { tag: 'p', className: 'text-base leading-relaxed text-muted-foreground' },
  muted: { tag: 'p', className: 'text-sm leading-relaxed text-muted-foreground' },
  small: { tag: 'p', className: 'text-xs leading-relaxed' },
  body: { tag: 'p', className: 'text-sm leading-relaxed' },
};

function TextImpl({ props, context }: any) {
  const variant = textVariants[props.variant ?? 'body'] ?? textVariants.body;
  const Tag = variant.tag;
  return (
    <Tag
      data-slot="a2ui-text"
      {...nodeAttrs(context)}
      className={cn(
        variant.className,
        'min-w-0 transition-colors duration-200',
        props.muted && 'text-muted-foreground',
        props.strike && 'text-muted-foreground line-through decoration-muted-foreground/70',
        props.className,
      )}
    >
      {props.text}
    </Tag>
  );
}

function InputImpl({ props, context }: any) {
  const id = React.useId();
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    // Never submit while an IME composition session (e.g. Chinese pinyin) is open.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (typeof props.submitAction === 'function') {
      event.preventDefault();
      void props.submitAction();
    }
  };

  const input = (
    <Input
      id={id}
      value={props.value ?? ''}
      placeholder={props.placeholder ?? ''}
      disabled={Boolean(props.disabled)}
      aria-label={props.placeholder || '输入'}
      onChange={(event) => {
        if (typeof props.setValue === 'function') props.setValue(event.target.value);
      }}
      onKeyDown={handleKeyDown}
    />
  );

  return (
    <div
      data-slot="a2ui-input"
      {...nodeAttrs(context)}
      className={cn('relative min-w-0 flex-1', props.className)}
    >
      {props.label ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>{props.label}</Label>
          {input}
        </div>
      ) : (
        input
      )}
    </div>
  );
}

function ButtonImpl({ props, context }: any) {
  const loading = Boolean(props.loading);
  const iconOnly = props.size === 'icon';
  const hasLabel = Boolean(props.label);
  return (
    <Button
      type="button"
      {...nodeAttrs(context)}
      variant={props.variant ?? 'default'}
      size={props.size ?? 'default'}
      disabled={Boolean(props.disabled) || loading}
      aria-label={iconOnly || !hasLabel ? props.title || props.label || '按钮' : undefined}
      title={props.title}
      className={props.className}
      onClick={() => {
        if (typeof props.action === 'function') void props.action();
      }}
    >
      {loading ? <Spinner /> : <CatalogIcon name={props.icon} />}
      {hasLabel ? <span>{props.label}</span> : null}
    </Button>
  );
}

function CardImpl({ props, buildChild, context }: any) {
  return (
    <Card
      data-slot="a2ui-card"
      {...nodeAttrs(context)}
      className={cn('gap-0 py-0', props.className)}
    >
      <CardContent className="flex flex-col gap-2 p-4 sm:p-5">
        {renderChildren(props.children, buildChild)}
      </CardContent>
    </Card>
  );
}

function ListImpl({ props, buildChild, context }: any) {
  const items = Array.isArray(props.children) ? props.children : [];
  const hasItems = items.length > 0;
  return (
    <div
      data-slot="a2ui-list"
      {...nodeAttrs(context)}
      role="list"
      className={cn('flex min-w-0 flex-col', props.divided && 'divide-y divide-border', props.className)}
    >
      {hasItems ? (
        items.map((token: unknown, index: number) => (
          <React.Fragment key={childKey(token, index)}>{renderToken(token, buildChild)}</React.Fragment>
        ))
      ) : props.empty ? (
        renderToken(props.empty, buildChild)
      ) : null}
    </div>
  );
}

function CheckboxImpl({ props, context }: any) {
  return (
    <Checkbox
      {...nodeAttrs(context)}
      checked={Boolean(props.checked)}
      disabled={Boolean(props.disabled)}
      aria-label={props.label || '切换完成状态'}
      className={cn(
        'transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-90',
        props.className,
      )}
      onCheckedChange={(next) => {
        const checked = next === true;
        if (typeof props.setChecked === 'function') props.setChecked(checked);
        if (typeof props.action === 'function') void props.action();
      }}
    />
  );
}

function BadgeImpl({ props, context }: any) {
  return (
    <Badge
      data-slot="a2ui-badge"
      {...nodeAttrs(context)}
      variant={props.variant ?? 'default'}
      className={props.className}
    >
      {props.text}
    </Badge>
  );
}

function EmptyStateImpl({ props, context }: any) {
  return (
    <div
      data-slot="a2ui-empty-state"
      {...nodeAttrs(context)}
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-6 py-12 text-center',
        props.className,
      )}
    >
      <div className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <CatalogIcon name={props.icon} className="size-5" />
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-foreground">{props.title}</p>
        {props.description ? (
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground text-balance">
            {props.description}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SpinnerImpl({ props, context }: any) {
  return (
    <span data-slot="a2ui-spinner" {...nodeAttrs(context)} className={cn('inline-flex', props.className)}>
      <Spinner className="size-5 text-muted-foreground" />
    </span>
  );
}

/**
 * The catalog singleton handed to both `MessageProcessor` and `A2uiSurface`.
 */
const implementations = [
  createComponentImplementation(catalogApis.Column as any, ColumnImpl as any),
  createComponentImplementation(catalogApis.Row as any, RowImpl as any),
  createComponentImplementation(catalogApis.Text as any, TextImpl as any),
  createComponentImplementation(catalogApis.Input as any, InputImpl as any),
  createComponentImplementation(catalogApis.Button as any, ButtonImpl as any),
  createComponentImplementation(catalogApis.Card as any, CardImpl as any),
  createComponentImplementation(catalogApis.List as any, ListImpl as any),
  createComponentImplementation(catalogApis.Checkbox as any, CheckboxImpl as any),
  createComponentImplementation(catalogApis.Badge as any, BadgeImpl as any),
  createComponentImplementation(catalogApis.EmptyState as any, EmptyStateImpl as any),
  createComponentImplementation(catalogApis.Spinner as any, SpinnerImpl as any),
];

export const shadcnCatalog = new Catalog(CATALOG_ID, '1.0', implementations as any, []);
