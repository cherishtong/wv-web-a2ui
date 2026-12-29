import { cn } from '@/lib/utils';

/**
 * The rotating taiji used as the site logo, after cherishtong.github.io:
 * ink and paper turning inside a ring, in the current text colour so it
 * follows light and dark themes.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      role="img"
      aria-label="无为管家"
      className={cn('size-8 shrink-0', className)}
    >
      <circle cx="50" cy="50" r="47" fill="none" stroke="currentColor" strokeWidth="3" />
      <g className="origin-center motion-safe:animate-[spin_24s_linear_infinite]">
        <path d="M50 3a47 47 0 0 1 0 94 23.5 23.5 0 0 1 0-47 23.5 23.5 0 0 0 0-47Z" fill="currentColor" />
        <circle cx="50" cy="26.5" r="5.875" fill="currentColor" />
        <circle cx="50" cy="73.5" r="5.875" style={{ fill: 'var(--background)' }} />
      </g>
    </svg>
  );
}

export function Brand() {
  return (
    <span className="flex shrink-0 items-center gap-2 text-foreground">
      <BrandMark />
      <span className="text-[15px] font-semibold tracking-tight">无为管家</span>
    </span>
  );
}
