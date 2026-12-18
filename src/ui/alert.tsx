import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const alertVariants = cva(
  'relative flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-sm has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr]',
  {
    variants: {
      variant: {
        default: 'bg-card text-card-foreground',
        info: 'border-sky-500/25 bg-sky-500/[0.06] text-foreground dark:border-sky-400/20 dark:bg-sky-400/[0.06]',
        success:
          'border-emerald-500/25 bg-emerald-500/[0.07] text-foreground dark:border-emerald-400/20 dark:bg-emerald-400/[0.06]',
        warning:
          'border-amber-500/30 bg-amber-500/[0.08] text-foreground dark:border-amber-400/25 dark:bg-amber-400/[0.07]',
        destructive:
          'border-destructive/30 bg-destructive/[0.06] text-destructive dark:border-destructive/40 dark:bg-destructive/[0.12]',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export function Alert({
  className,
  variant,
  ...props
}: HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>) {
  return (
    <div
      role="alert"
      data-slot="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}
