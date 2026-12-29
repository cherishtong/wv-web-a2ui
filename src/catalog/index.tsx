/**
 * shadcn catalog — React implementations for every component declared in
 * `shared/catalog.ts`. The official A2UI `createComponentImplementation`
 * generic binder resolves `{ "@path": "..." }` bindings and template scopes,
 * so these components only deal with plain resolved props.
 */
import * as React from 'react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createComponentImplementation } from '@a2ui/react';
import { Catalog } from '@a2ui/web_core';
import { Check, Copy, TrendingDown, TrendingUp } from 'lucide-react';
import { catalogApis, CATALOG_ID } from '@shared/catalog';
import { cn } from '@/lib/utils';
import { Button, buttonVariants } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Checkbox } from '@/ui/checkbox';
import { Badge, type BadgeProps } from '@/ui/badge';
import { Card, CardContent } from '@/ui/card';
import { Spinner } from '@/ui/spinner';
import { Switch } from '@/ui/switch';
import { Slider } from '@/ui/slider';
import { Progress } from '@/ui/progress';
import { Avatar } from '@/ui/avatar';
import { Separator } from '@/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Alert } from '@/ui/alert';
import { Accordion } from '@/ui/accordion';
import { CodeBlock } from '@/ui/code-block';
import { ThemePreview } from '@/ui/theme-preview';
import { useTheme } from '@/shell/theme-provider';
import { AreaChart, BarChart, DonutChart, Sparkline } from '@/ui/charts';
import { iconMap } from './icons';
import { MetaTextImpl, SecretFormImpl, SecretTextImpl, VaultImpl } from '@/vault/components';

type BuildChild = (id: string, basePath?: string) => React.ReactNode;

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

const gridColsMap: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
};

const smColsMap: Record<number, string> = {
  1: 'sm:grid-cols-1',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
  5: 'sm:grid-cols-5',
  6: 'sm:grid-cols-6',
};

const mdColsMap: Record<number, string> = {
  1: 'md:grid-cols-1',
  2: 'md:grid-cols-2',
  3: 'md:grid-cols-3',
  4: 'md:grid-cols-4',
  5: 'md:grid-cols-5',
  6: 'md:grid-cols-6',
};

const lgColsMap: Record<number, string> = {
  1: 'lg:grid-cols-1',
  2: 'lg:grid-cols-2',
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'lg:grid-cols-6',
};

function CatalogIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = name ? iconMap[name] : undefined;
  if (!Icon) return null;
  return <Icon aria-hidden="true" className={className} />;
}

// ---- layout ----

function ColumnImpl({ props, buildChild, context }: any) {
  return (
    <div
      id={props.anchor || undefined}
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
      id={props.anchor || undefined}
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

function GridImpl({ props, buildChild, context }: any) {
  return (
    <div
      id={props.anchor || undefined}
      data-slot="a2ui-grid"
      {...nodeAttrs(context)}
      className={cn(
        'grid min-w-0',
        gridColsMap[props.cols ?? 1] ?? 'grid-cols-1',
        props.smCols ? smColsMap[props.smCols] : undefined,
        props.mdCols ? mdColsMap[props.mdCols] : undefined,
        props.lgCols ? lgColsMap[props.lgCols] : undefined,
        gapMap[props.gap ?? 4] ?? 'gap-4',
        props.className,
      )}
    >
      {renderChildren(props.children, buildChild)}
    </div>
  );
}

// ---- typography ----

const textVariants: Record<
  string,
  { tag: 'h1' | 'h2' | 'h3' | 'h4' | 'p'; className: string }
> = {
  display: {
    tag: 'h1',
    className: 'text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl',
  },
  h1: {
    tag: 'h1',
    className: 'scroll-m-20 text-3xl font-semibold tracking-tight text-balance',
  },
  h2: {
    tag: 'h2',
    className: 'scroll-m-20 text-2xl font-semibold tracking-tight text-balance sm:text-3xl',
  },
  h3: {
    tag: 'h3',
    className: 'scroll-m-20 text-lg font-semibold tracking-tight',
  },
  h4: {
    tag: 'h4',
    className: 'scroll-m-20 text-base font-semibold tracking-tight',
  },
  lead: {
    tag: 'p',
    className: 'text-base leading-relaxed text-muted-foreground sm:text-lg sm:leading-relaxed',
  },
  body: { tag: 'p', className: 'text-sm leading-relaxed' },
  muted: { tag: 'p', className: 'text-sm leading-relaxed text-muted-foreground' },
  small: { tag: 'p', className: 'text-xs leading-relaxed' },
  mono: { tag: 'p', className: 'font-mono text-xs leading-relaxed' },
  eyebrow: {
    tag: 'p',
    className: 'font-mono text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase',
  },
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

// ---- actions & inputs ----

function InputImpl({ props, context }: any) {
  const id = useId();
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
    <div className="relative w-full min-w-0">
      {props.icon ? (
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-muted-foreground">
          <CatalogIcon name={props.icon} className="size-4" />
        </span>
      ) : null}
      <Input
        id={id}
        type={props.type ?? 'text'}
        value={props.value ?? ''}
        placeholder={props.placeholder ?? ''}
        disabled={Boolean(props.disabled)}
        aria-label={props.label || props.placeholder || '输入'}
        className={cn(props.icon && 'pl-9')}
        onChange={(event) => {
          if (typeof props.setValue === 'function') props.setValue(event.target.value);
        }}
        onKeyDown={handleKeyDown}
      />
    </div>
  );

  return (
    <div
      data-slot="a2ui-input"
      {...nodeAttrs(context)}
      className={cn(
        'flex min-w-0 flex-1 flex-col',
        props.label ? 'gap-1.5' : undefined,
        props.className,
      )}
    >
      {props.label ? (
        <>
          <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
            {props.label}
          </Label>
          {input}
        </>
      ) : (
        input
      )}
    </div>
  );
}

function ButtonImpl({ props, context }: any) {
  const loading = Boolean(props.loading);
  const iconOnly = props.size === 'icon' || props.size === 'icon-sm';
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
      <CatalogIcon name={props.iconRight} />
    </Button>
  );
}

function CardImpl({ props, buildChild, context }: any) {
  const padding = props.padding ?? 'default';
  const paddingClass = {
    none: 'p-0',
    sm: 'p-3.5',
    default: 'p-4 sm:p-5',
    lg: 'p-6 sm:p-8',
  }[padding as 'none' | 'sm' | 'default' | 'lg'];
  return (
    <Card
      id={props.anchor || undefined}
      data-slot="a2ui-card"
      {...nodeAttrs(context)}
      className={cn('gap-0 py-0', props.className)}
    >
      <CardContent
        className={cn('flex min-w-0 flex-col', padding === 'none' ? 'gap-0' : 'gap-4', paddingClass)}
      >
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
      {hasItems
        ? items.map((token: unknown, index: number) => (
            <React.Fragment key={childKey(token, index)}>
              {renderToken(token, buildChild)}
            </React.Fragment>
          ))
        : props.empty
          ? renderToken(props.empty, buildChild)
          : null}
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
      {props.dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {props.icon ? <CatalogIcon name={props.icon} className="size-3" /> : null}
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
        'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-6 py-10 text-center',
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

// ---- primitives ----

function SeparatorImpl({ props, context }: any) {
  return (
    <Separator
      {...nodeAttrs(context)}
      orientation={props.orientation ?? 'horizontal'}
      className={cn(
        props.orientation === 'vertical' && 'mx-1 self-stretch data-[orientation=vertical]:h-auto',
        props.className,
      )}
    />
  );
}

function IconImpl({ props, context }: any) {
  return (
    <span
      data-slot="a2ui-icon"
      {...nodeAttrs(context)}
      className={cn('inline-flex size-4 shrink-0 items-center justify-center', props.className)}
    >
      <CatalogIcon name={props.name} className="size-full" />
    </span>
  );
}

function KbdImpl({ props, context }: any) {
  return (
    <kbd
      data-slot="a2ui-kbd"
      {...nodeAttrs(context)}
      className={cn(
        'pointer-events-none inline-flex h-5 max-w-full items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground select-none',
        props.className,
      )}
    >
      {props.text}
    </kbd>
  );
}

function LinkImpl({ props, context }: any) {
  const variant = (props.variant ?? 'muted') as
    | 'default'
    | 'secondary'
    | 'outline'
    | 'ghost'
    | 'link'
    | 'muted'
    | 'footer';
  const size = (props.size ?? 'default') as 'default' | 'sm' | 'lg';
  const href = typeof props.href === 'string' ? props.href : '#';
  const isHash = href.startsWith('#');
  const external = props.external ?? /^https?:\/\//.test(href);

  const textStyle =
    variant === 'muted'
      ? 'inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground'
      : variant === 'footer'
        ? 'inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground'
        : variant === 'link'
          ? 'inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline'
          : buttonVariants({ variant, size });

  return (
    <a
      href={href}
      {...nodeAttrs(context)}
      title={props.title}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer noopener' : undefined}
      className={cn('outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', textStyle, props.className)}
      onClick={(event) => {
        if (!isHash || external) return;
        const target = href.slice(1);
        const el = target ? document.getElementById(target) : null;
        if (!el) return;
        event.preventDefault();
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch {
          el.scrollIntoView();
        }
        try {
          history.replaceState(null, '', href);
        } catch {
          /* ignore */
        }
      }}
    >
      {props.icon ? <CatalogIcon name={props.icon} className="size-3.5 shrink-0" /> : null}
      <span>{props.label}</span>
      {props.iconRight ? (
        <CatalogIcon name={props.iconRight} className="size-3.5 shrink-0" />
      ) : external ? (
        <CatalogIcon name="arrow-up-right" className="size-3 shrink-0 opacity-70" />
      ) : null}
    </a>
  );
}

function SwitchImpl({ props, context }: any) {
  return (
    <label
      data-slot="a2ui-switch"
      {...nodeAttrs(context)}
      className={cn(
        'inline-flex items-center gap-2.5 select-none',
        props.disabled && 'cursor-not-allowed opacity-60',
        props.className,
      )}
    >
      <Switch
        checked={Boolean(props.checked)}
        disabled={Boolean(props.disabled)}
        aria-label={props.ariaLabel || props.label || '开关'}
        onCheckedChange={(checked) => {
          if (typeof props.setChecked === 'function') props.setChecked(checked);
          if (typeof props.action === 'function') void props.action();
        }}
      />
      {props.label ? (
        <span className="text-sm leading-none text-foreground/90">{props.label}</span>
      ) : null}
    </label>
  );
}

function normalizeOptions(raw: unknown): Array<{ value: string; label: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string' || typeof item === 'number') {
        return { value: String(item), label: String(item) };
      }
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        const value = String(record.value ?? record.id ?? '');
        return { value, label: String(record.label ?? value) };
      }
      return null;
    })
    .filter((item): item is { value: string; label: string } => Boolean(item && item.value));
}

function SelectImpl({ props, context }: any) {
  const id = useId();
  const options = normalizeOptions(props.options);
  const current = props.value == null || props.value === '' ? undefined : String(props.value);
  return (
    <div
      data-slot="a2ui-select"
      {...nodeAttrs(context)}
      className={cn('flex min-w-0 flex-col gap-1.5', props.className)}
    >
      {props.label ? (
        <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
          {props.label}
        </Label>
      ) : null}
      <Select
        value={current}
        disabled={Boolean(props.disabled)}
        onValueChange={(next) => {
          if (typeof props.setValue === 'function') props.setValue(next);
        }}
      >
        <SelectTrigger id={id} aria-label={props.label || props.placeholder || '选择'}>
          <SelectValue placeholder={props.placeholder ?? '请选择'} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function SliderImpl({ props, context }: any) {
  const min = typeof props.min === 'number' ? props.min : 0;
  const max = typeof props.max === 'number' ? props.max : 100;
  const step = typeof props.step === 'number' && props.step > 0 ? props.step : 1;
  const raw = Number(props.value);
  const value = Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : min;
  const formatted = Number(value.toFixed(3)).toString();
  const showValue = props.showValue === true || Boolean(props.label);
  return (
    <div
      data-slot="a2ui-slider"
      {...nodeAttrs(context)}
      className={cn('flex w-full min-w-0 flex-col gap-2.5', props.className)}
    >
      {showValue ? (
        <div className="flex items-center justify-between gap-2">
          {props.label ? (
            <span className="text-xs font-medium text-muted-foreground">{props.label}</span>
          ) : (
            <span />
          )}
          {props.showValue ? (
            <span className="font-mono text-xs font-medium text-foreground/80 tabular-nums">
              {formatted}
              {props.unit ?? ''}
            </span>
          ) : null}
        </div>
      ) : null}
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={Boolean(props.disabled)}
        aria-label={props.label || '滑块'}
        onValueChange={(next) => {
          if (typeof props.setValue === 'function' && typeof next[0] === 'number') {
            props.setValue(next[0]);
          }
        }}
      />
    </div>
  );
}

function ProgressImpl({ props, context }: any) {
  const value = Number(props.value);
  return (
    <div
      data-slot="a2ui-progress"
      {...nodeAttrs(context)}
      className={cn('w-full min-w-0', props.className)}
    >
      <Progress
        value={Number.isFinite(value) ? value : 0}
        indicatorClassName={props.indicatorClassName}
      />
    </div>
  );
}

function AvatarImpl({ props, context }: any) {
  return (
    <span
      data-slot="a2ui-avatar"
      {...nodeAttrs(context)}
      className={cn('inline-flex shrink-0', props.className)}
    >
      <Avatar
        name={String(props.name ?? '?')}
        src={props.src ? String(props.src) : undefined}
        size={props.size ?? 'default'}
        status={
          props.status === 'online' || props.status === 'away' || props.status === 'busy'
            ? props.status
            : undefined
        }
      />
    </span>
  );
}

function AccordionImpl({ props, context }: any) {
  const items = Array.isArray(props.items)
    ? (props.items as Array<Record<string, unknown>>)
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({
          title: String(item.title ?? ''),
          content: String(item.content ?? ''),
        }))
    : [];
  return (
    <div
      data-slot="a2ui-accordion"
      {...nodeAttrs(context)}
      className={cn('w-full min-w-0', props.className)}
    >
      <Accordion items={items} defaultValue={props.defaultValue} />
    </div>
  );
}

function AlertImpl({ props, context }: any) {
  const variant = (props.variant ?? 'default') as
    | 'default'
    | 'info'
    | 'success'
    | 'warning'
    | 'destructive';
  const icons: Record<string, string> = {
    default: 'info',
    info: 'info',
    success: 'circle-check',
    warning: 'triangle-alert',
    destructive: 'circle-alert',
  };
  const iconColors: Record<string, string> = {
    default: 'text-muted-foreground',
    info: 'text-sky-600 dark:text-sky-400',
    success: 'text-emerald-600 dark:text-emerald-400',
    warning: 'text-amber-600 dark:text-amber-400',
    destructive: 'text-destructive',
  };
  return (
    <Alert
      {...nodeAttrs(context)}
      variant={variant}
      className={cn('items-start gap-3', props.className)}
    >
      <CatalogIcon
        name={props.icon || icons[variant]}
        className={cn('mt-0.5 size-4 shrink-0', iconColors[variant])}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm leading-none font-medium">{props.title}</p>
        {props.description ? (
          <p className="text-xs leading-relaxed text-muted-foreground">{props.description}</p>
        ) : null}
      </div>
    </Alert>
  );
}

const statToneIcon: Record<string, string> = {
  default: 'bg-muted text-foreground',
  violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
};

const statToneSpark: Record<string, string> = {
  default: 'var(--chart-1)',
  violet: '#8b5cf6',
  sky: '#0ea5e9',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
};

function StatCardImpl({ props, context }: any) {
  const tone = props.tone ?? 'default';
  const trend = props.trend === 'down' ? 'down' : props.trend === 'up' ? 'up' : null;
  return (
    <div
      data-slot="a2ui-stat-card"
      {...nodeAttrs(context)}
      className={cn(
        'relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl border bg-card p-4 text-card-foreground shadow-xs transition-all duration-200 hover:border-foreground/15 hover:shadow-md sm:p-5',
        props.className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{props.label}</p>
        {props.icon ? (
          <span
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-lg',
              statToneIcon[tone] ?? statToneIcon.default,
            )}
          >
            <CatalogIcon name={props.icon} className="size-4" />
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{props.value}</span>
        {props.delta ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 text-xs font-medium',
              trend === 'down' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400',
            )}
          >
            {trend === 'down' ? (
              <TrendingDown aria-hidden="true" className="size-3.5" />
            ) : trend === 'up' ? (
              <TrendingUp aria-hidden="true" className="size-3.5" />
            ) : null}
            {props.delta}
          </span>
        ) : null}
      </div>
      {props.hint ? <p className="-mt-1 text-xs text-muted-foreground">{props.hint}</p> : null}
      {Array.isArray(props.spark) && props.spark.length > 0 ? (
        <div className="-mb-1 mt-auto pt-1">
          <Sparkline
            data={props.spark}
            color={statToneSpark[tone] ?? statToneSpark.default}
            fill
            strokeWidth={1.5}
          />
        </div>
      ) : null}
    </div>
  );
}

// ---- tabs (shared store keeps sibling A2UI nodes in sync) ----
// A2UI renders each component node through its own host, so React context does
// not cross component boundaries reliably. Tabs therefore coordinate through a
// tiny module-level store keyed by `group`, while the selected value itself
// still lives in the A2UI data model and is written back via `setValue`.

interface TabGroupState {
  value: string;
  variant: 'pill' | 'line';
  setValue?: (next: string) => void;
  listeners: Set<() => void>;
  snapshot: { value: string; variant: 'pill' | 'line' };
}

const tabGroups = new Map<string, TabGroupState>();

function tabGroup(name: string): TabGroupState {
  let state = tabGroups.get(name);
  if (!state) {
    state = {
      value: '',
      variant: 'pill',
      listeners: new Set(),
      snapshot: { value: '', variant: 'pill' },
    };
    tabGroups.set(name, state);
  }
  return state;
}

function updateTabGroup(
  name: string,
  patch: Partial<Pick<TabGroupState, 'value' | 'variant' | 'setValue'>>,
) {
  const state = tabGroup(name);
  if (patch.setValue !== undefined) state.setValue = patch.setValue;
  const nextValue = patch.value ?? state.value;
  const nextVariant = patch.variant ?? state.variant;
  if (nextValue === state.value && nextVariant === state.variant) return;
  state.value = nextValue;
  state.variant = nextVariant;
  state.snapshot = { value: nextValue, variant: nextVariant };
  state.listeners.forEach((listener) => listener());
}

function useTabGroup(name: string) {
  const subscribe = React.useCallback(
    (listener: () => void) => {
      const state = tabGroup(name);
      state.listeners.add(listener);
      return () => {
        state.listeners.delete(listener);
      };
    },
    [name],
  );
  const getSnapshot = React.useCallback(() => tabGroup(name).snapshot, [name]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function selectTab(name: string, value: string) {
  const state = tabGroup(name);
  if (state.value === value) return;
  updateTabGroup(name, { value });
  state.setValue?.(value);
}

function TabsImpl({ props, buildChild, context }: any) {
  const group = String(props.group ?? 'default');
  const boundValue = typeof props.value === 'string' ? props.value : '';
  const variant = props.variant === 'line' ? 'line' : 'pill';

  React.useEffect(() => {
    const state = tabGroup(group);
    const setter =
      typeof props.setValue === 'function'
        ? (next: string) => props.setValue(next)
        : undefined;
    state.setValue = setter;
    updateTabGroup(group, { value: boundValue, variant });
    return () => {
      if (state.setValue === setter) state.setValue = undefined;
    };
  }, [boundValue, group, props.setValue, variant]);

  return (
    <div
      data-slot="a2ui-tabs"
      {...nodeAttrs(context)}
      className={cn('min-w-0', props.className)}
    >
      {renderChildren(props.children, buildChild)}
    </div>
  );
}

function TabsListImpl({ props, buildChild, context }: any) {
  const variant = props.variant === 'line' ? 'line' : 'pill';
  return (
    <div
      role="tablist"
      aria-label={props.ariaLabel}
      data-slot="a2ui-tabs-list"
      {...nodeAttrs(context)}
      className={cn(
        'inline-flex items-center text-muted-foreground',
        variant === 'line'
          ? 'h-9 gap-1 border-b border-border bg-transparent p-0'
          : 'h-9 w-fit justify-center gap-1 rounded-lg bg-muted p-1',
        props.className,
      )}
    >
      {renderChildren(props.children, buildChild)}
    </div>
  );
}

const tabTriggerPill =
  'inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-all outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm disabled:pointer-events-none disabled:opacity-50';

const tabTriggerLine =
  'relative inline-flex h-9 items-center justify-center gap-1.5 rounded-none border-0 bg-transparent px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground after:opacity-0 after:transition-opacity hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=active]:text-foreground data-[state=active]:after:opacity-100 disabled:pointer-events-none disabled:opacity-50';

function TabsTriggerImpl({ props, buildChild, context }: any) {
  const group = String(props.group ?? 'default');
  const state = useTabGroup(group);
  const variant = props.variant === 'line' ? 'line' : 'pill';
  const active = state.value === props.value;
  const hasChildren = Array.isArray(props.children) && props.children.length > 0;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-state={active ? 'active' : 'inactive'}
      data-slot="a2ui-tabs-trigger"
      {...nodeAttrs(context)}
      disabled={Boolean(props.disabled)}
      onClick={() => {
        if (!props.disabled) selectTab(group, String(props.value));
      }}
      className={cn(
        variant === 'line' ? tabTriggerLine : tabTriggerPill,
        '[&_svg]:size-3.5 [&_svg]:shrink-0',
        props.className,
      )}
    >
      {props.icon ? <CatalogIcon name={props.icon} /> : null}
      {hasChildren ? (
        renderChildren(props.children, buildChild)
      ) : props.label ? (
        <span>{props.label}</span>
      ) : null}
      {props.badge ? (
        <span className="rounded-full bg-muted px-1.5 py-px font-mono text-[10px] leading-4 text-muted-foreground">
          {props.badge}
        </span>
      ) : null}
    </button>
  );
}

function TabsContentImpl({ props, buildChild, context }: any) {
  const group = String(props.group ?? 'default');
  const state = useTabGroup(group);
  const active = state.value === props.value;
  if (!active) return null;
  return (
    <div
      role="tabpanel"
      data-state="active"
      data-slot="a2ui-tabs-content"
      {...nodeAttrs(context)}
      className={cn('mt-4 min-w-0 outline-none focus-visible:outline-none', props.className)}
    >
      {renderChildren(props.children, buildChild)}
    </div>
  );
}

// ---- data display ----

interface TableColumn {
  key: string;
  label: string;
  kind?: string;
  align?: 'left' | 'right' | 'center';
  subtitleKey?: string;
  className?: string;
}

function badgeVariantForStatus(text: string): BadgeProps['variant'] {
  if (/完成|通过|在线|成功|已发布/.test(text)) return 'success';
  if (/阻塞|失败|异常|紧急/.test(text)) return 'destructive';
  if (/审核|等待|计划|暂停/.test(text)) return 'secondary';
  if (/进行|开发|活跃|运行/.test(text)) return 'default';
  return 'outline';
}

function renderTableCell(row: Record<string, unknown>, col: TableColumn) {
  const raw = row[col.key];
  if (col.kind === 'badge') {
    const text = String(raw ?? '');
    return (
      <Badge variant={badgeVariantForStatus(text)} className="rounded-full px-2 font-medium">
        {text}
      </Badge>
    );
  }
  if (col.kind === 'avatar') {
    const name = String(raw ?? '?');
    return (
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        <Avatar name={name} size="sm" />
        <span className="text-sm font-medium">{name}</span>
      </span>
    );
  }
  if (col.kind === 'progress') {
    const value = Number(raw);
    const pct = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
    return (
      <span className="inline-flex items-center justify-end gap-2.5">
        <Progress value={pct} className="h-1.5 w-16 sm:w-20" />
        <span className="w-9 text-right font-mono text-xs text-muted-foreground tabular-nums">
          {Math.round(pct)}%
        </span>
      </span>
    );
  }
  if (col.kind === 'project') {
    const subtitle = col.subtitleKey ? row[col.subtitleKey] : row.subtitle;
    return (
      <span className="flex min-w-[160px] flex-col gap-0.5">
        <span className="font-medium text-foreground">{String(raw ?? '')}</span>
        {subtitle ? (
          <span className="text-xs text-muted-foreground">{String(subtitle)}</span>
        ) : null}
      </span>
    );
  }
  if (col.kind === 'mono') {
    return (
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        {String(raw ?? '')}
      </span>
    );
  }
  return (
    <span className={cn('text-sm', col.kind === 'muted' && 'text-muted-foreground')}>
      {String(raw ?? '')}
    </span>
  );
}

function DataTableImpl({ props, context }: any) {
  const rawColumns = Array.isArray(props.columns) ? props.columns : [];
  let columns: TableColumn[] = rawColumns
    .filter((item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item: Record<string, unknown>, index: number) => ({
      key: String(item.key ?? `col${index}`),
      label: String(item.label ?? item.key ?? ''),
      kind: typeof item.kind === 'string' ? item.kind : undefined,
      align: item.align === 'right' || item.align === 'center' ? item.align : undefined,
      subtitleKey: typeof item.subtitleKey === 'string' ? item.subtitleKey : undefined,
      className: typeof item.className === 'string' ? item.className : undefined,
    }));
  const rows = (Array.isArray(props.rows) ? props.rows : []).filter(
    (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object',
  );
  if (columns.length === 0 && rows.length > 0) {
    columns = Object.keys(rows[0]).map((key) => ({ key, label: key }));
  }
  return (
    <div
      data-slot="a2ui-datatable"
      {...nodeAttrs(context)}
      className={cn('w-full min-w-0', props.className)}
    >
      <div className="w-full overflow-x-auto">
        <table className="w-full caption-bottom text-sm">
          {props.caption ? (
            <caption className="mt-3 text-xs text-muted-foreground">{props.caption}</caption>
          ) : null}
          <thead>
            <tr className="border-b border-border">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    'h-9 px-3 text-left align-middle text-xs font-medium whitespace-nowrap text-muted-foreground',
                    col.align === 'right' && 'text-right',
                    col.align === 'center' && 'text-center',
                    col.kind === 'project' && 'pl-0',
                    col.className,
                  )}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(columns.length, 1)}
                  className="h-24 text-center text-sm text-muted-foreground"
                >
                  {props.emptyText || '暂无数据'}
                </td>
              </tr>
            ) : (
              rows.map((row: Record<string, unknown>, rowIndex: number) => (
                <tr
                  key={String(row.id ?? rowIndex)}
                  className="border-b border-border/70 transition-colors last:border-0 hover:bg-muted/40"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        'px-3 py-2.5 align-middle',
                        col.align === 'right' && 'text-right',
                        col.align === 'center' && 'text-center',
                        col.kind === 'project' && 'pl-0',
                        col.className,
                      )}
                    >
                      {renderTableCell(row, col)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CodeBlockImpl({ props, context }: any) {
  return (
    <div
      data-slot="a2ui-code-block"
      {...nodeAttrs(context)}
      className={cn('w-full min-w-0', props.className)}
    >
      <CodeBlock
        code={String(props.code ?? '')}
        language={props.language ? String(props.language) : undefined}
        filename={props.filename ? String(props.filename) : undefined}
        lineNumbers={props.lineNumbers !== false}
        maxHeight={typeof props.maxHeight === 'number' ? props.maxHeight : undefined}
      />
    </div>
  );
}

function CommandTabsImpl({ props, context }: any) {
  const commands = (Array.isArray(props.commands) ? props.commands : [])
    .filter((item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item: Record<string, unknown>, index: number) => ({
      id: String(item.id ?? item.label ?? index),
      label: String(item.label ?? item.id ?? `命令 ${index + 1}`),
      command: String(item.command ?? ''),
    }));
  const current = typeof props.value === 'string' ? props.value : '';
  const active = commands.find((item: (typeof commands)[number]) => item.id === current) ?? commands[0];
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    if (!active?.command) return;
    try {
      await navigator.clipboard.writeText(active.command);
      setCopied(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <div
      data-slot="a2ui-command-tabs"
      {...nodeAttrs(context)}
      className={cn('w-full overflow-hidden rounded-xl border bg-card shadow-xs', props.className)}
    >
      <div className="flex items-center gap-1 border-b border-border bg-muted/40 px-2 pt-1.5">
        {commands.map((item: (typeof commands)[number]) => {
          const selected = item.id === (active?.id ?? '');
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (typeof props.setValue === 'function') props.setValue(item.id);
              }}
              className={cn(
                'relative -mb-px rounded-t-md border border-b-0 px-2.5 py-1.5 font-mono text-[11px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                selected
                  ? 'border-border bg-background text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
        <span aria-hidden="true" className="font-mono text-xs text-muted-foreground select-none">
          $
        </span>
        <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap text-foreground sm:text-[13px]">
          {active?.command ?? ''}
        </code>
        <button
          type="button"
          title="复制命令"
          aria-label="复制命令"
          onClick={() => void copy()}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
        </button>
      </div>
    </div>
  );
}

function ColorSwatchesImpl({ props, context }: any) {
  const options = (Array.isArray(props.options) ? props.options : [])
    .filter((item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item: Record<string, unknown>) => ({
      value: String(item.value ?? ''),
      label: String(item.label ?? item.value ?? ''),
      colors: Array.isArray(item.colors) ? item.colors.map((color) => String(color)) : [],
    }))
    .filter((item: { value: string }) => Boolean(item.value));
  return (
    <div
      data-slot="a2ui-colorswatches"
      {...nodeAttrs(context)}
      className={cn('grid w-full grid-cols-2 gap-2', props.className)}
    >
      {options.map((option: { value: string; label: string; colors: string[] }) => {
        const active = option.value === props.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              if (typeof props.setValue === 'function') props.setValue(option.value);
            }}
            className={cn(
              'flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
              active
                ? 'border-foreground/35 bg-accent/70 shadow-xs'
                : 'border-border hover:border-foreground/20 hover:bg-muted/50',
            )}
          >
            <span className="flex shrink-0 -space-x-1.5">
              {option.colors.slice(0, 3).map((color, index) => (
                <span
                  key={index}
                  className="size-4 rounded-full border-2 border-background shadow-xs"
                  style={{ backgroundColor: color }}
                />
              ))}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{option.label}</span>
            {active ? <Check className="size-3.5 shrink-0 text-foreground" /> : null}
          </button>
        );
      })}
    </div>
  );
}

function ThemePreviewImpl({ props, context }: any) {
  const { resolvedTheme } = useTheme();
  const radius = Number(props.radius);
  return (
    <div
      data-slot="a2ui-themepreview"
      {...nodeAttrs(context)}
      className={cn('min-w-0', props.className)}
    >
      <ThemePreview
        base={String(props.base ?? 'zinc')}
        accent={String(props.accent ?? 'violet')}
        radius={Number.isFinite(radius) ? radius : 0.625}
        appearance={resolvedTheme}
      />
    </div>
  );
}

// ---- charts ----

function AreaChartImpl({ props, context }: any) {
  return (
    <div
      data-slot="a2ui-area-chart"
      {...nodeAttrs(context)}
      className={cn('w-full min-w-0', props.className)}
    >
      <AreaChart
        data={props.data}
        series={props.series}
        height={props.height ?? 240}
        showGrid={props.showGrid !== false}
        showXAxis={props.showXAxis !== false}
        showYAxis={props.showYAxis !== false}
        showLegend={props.showLegend !== false}
      />
    </div>
  );
}

function BarChartImpl({ props, context }: any) {
  return (
    <div
      data-slot="a2ui-bar-chart"
      {...nodeAttrs(context)}
      className={cn('w-full min-w-0', props.className)}
    >
      <BarChart
        data={props.data}
        series={props.series}
        height={props.height ?? 240}
        showGrid={props.showGrid !== false}
        showXAxis={props.showXAxis !== false}
        showYAxis={props.showYAxis !== false}
        showLegend={props.showLegend !== false}
      />
    </div>
  );
}

function DonutChartImpl({ props, context }: any) {
  return (
    <div
      data-slot="a2ui-donut-chart"
      {...nodeAttrs(context)}
      className={cn('w-full min-w-0', props.className)}
    >
      <DonutChart
        data={props.data}
        centerLabel={props.centerLabel ? String(props.centerLabel) : undefined}
        centerValue={props.centerValue ? String(props.centerValue) : undefined}
        size={props.size ?? 168}
      />
    </div>
  );
}

function SparklineImpl({ props, context }: any) {
  return (
    <span
      data-slot="a2ui-sparkline"
      {...nodeAttrs(context)}
      className={cn('block w-full min-w-0', props.className)}
    >
      <Sparkline
        data={props.data}
        color={props.color ?? 'chart-1'}
        fill={props.fill !== false}
        strokeWidth={props.strokeWidth ?? 1.75}
      />
    </span>
  );
}

/**
 * The catalog singleton handed to both `MessageProcessor` and `A2uiSurface`.
 */
const implementations = [
  createComponentImplementation(catalogApis.Column as any, ColumnImpl as any),
  createComponentImplementation(catalogApis.Row as any, RowImpl as any),
  createComponentImplementation(catalogApis.Grid as any, GridImpl as any),
  createComponentImplementation(catalogApis.Text as any, TextImpl as any),
  createComponentImplementation(catalogApis.Input as any, InputImpl as any),
  createComponentImplementation(catalogApis.Button as any, ButtonImpl as any),
  createComponentImplementation(catalogApis.Card as any, CardImpl as any),
  createComponentImplementation(catalogApis.List as any, ListImpl as any),
  createComponentImplementation(catalogApis.Checkbox as any, CheckboxImpl as any),
  createComponentImplementation(catalogApis.Badge as any, BadgeImpl as any),
  createComponentImplementation(catalogApis.EmptyState as any, EmptyStateImpl as any),
  createComponentImplementation(catalogApis.Spinner as any, SpinnerImpl as any),
  createComponentImplementation(catalogApis.Separator as any, SeparatorImpl as any),
  createComponentImplementation(catalogApis.Icon as any, IconImpl as any),
  createComponentImplementation(catalogApis.Kbd as any, KbdImpl as any),
  createComponentImplementation(catalogApis.Link as any, LinkImpl as any),
  createComponentImplementation(catalogApis.Switch as any, SwitchImpl as any),
  createComponentImplementation(catalogApis.Select as any, SelectImpl as any),
  createComponentImplementation(catalogApis.Slider as any, SliderImpl as any),
  createComponentImplementation(catalogApis.Progress as any, ProgressImpl as any),
  createComponentImplementation(catalogApis.Avatar as any, AvatarImpl as any),
  createComponentImplementation(catalogApis.Accordion as any, AccordionImpl as any),
  createComponentImplementation(catalogApis.Alert as any, AlertImpl as any),
  createComponentImplementation(catalogApis.StatCard as any, StatCardImpl as any),
  createComponentImplementation(catalogApis.Tabs as any, TabsImpl as any),
  createComponentImplementation(catalogApis.TabsList as any, TabsListImpl as any),
  createComponentImplementation(catalogApis.TabsTrigger as any, TabsTriggerImpl as any),
  createComponentImplementation(catalogApis.TabsContent as any, TabsContentImpl as any),
  createComponentImplementation(catalogApis.DataTable as any, DataTableImpl as any),
  createComponentImplementation(catalogApis.CodeBlock as any, CodeBlockImpl as any),
  createComponentImplementation(catalogApis.CommandTabs as any, CommandTabsImpl as any),
  createComponentImplementation(catalogApis.ColorSwatches as any, ColorSwatchesImpl as any),
  createComponentImplementation(catalogApis.ThemePreview as any, ThemePreviewImpl as any),
  createComponentImplementation(catalogApis.AreaChart as any, AreaChartImpl as any),
  createComponentImplementation(catalogApis.BarChart as any, BarChartImpl as any),
  createComponentImplementation(catalogApis.DonutChart as any, DonutChartImpl as any),
  createComponentImplementation(catalogApis.Sparkline as any, SparklineImpl as any),
  createComponentImplementation(catalogApis.SecretText as any, SecretTextImpl as any),
  createComponentImplementation(catalogApis.MetaText as any, MetaTextImpl as any),
  createComponentImplementation(catalogApis.SecretForm as any, SecretFormImpl as any),
  createComponentImplementation(catalogApis.Vault as any, VaultImpl as any),
];

export const shadcnCatalog = new Catalog(CATALOG_ID, '1.0', implementations as any, []);
