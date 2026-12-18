import type { CSSProperties } from 'react';
import { ArrowUpRight, Check, Search, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BasePalette {
  bg: string;
  card: string;
  fg: string;
  muted: string;
  mutedFg: string;
  border: string;
  input: string;
}

const BASE_PALETTES: Record<string, BasePalette> = {
  zinc: {
    bg: 'oklch(1 0 0)',
    card: 'oklch(1 0 0)',
    fg: 'oklch(0.145 0 0)',
    muted: 'oklch(0.967 0 0)',
    mutedFg: 'oklch(0.556 0 0)',
    border: 'oklch(0.922 0 0)',
    input: 'oklch(0.922 0 0)',
  },
  slate: {
    bg: 'oklch(0.984 0.003 247.858)',
    card: 'oklch(1 0 0)',
    fg: 'oklch(0.129 0.042 264.695)',
    muted: 'oklch(0.968 0.007 247.896)',
    mutedFg: 'oklch(0.554 0.046 257.417)',
    border: 'oklch(0.929 0.013 255.508)',
    input: 'oklch(0.929 0.013 255.508)',
  },
  stone: {
    bg: 'oklch(0.985 0.001 106.423)',
    card: 'oklch(1 0 0)',
    fg: 'oklch(0.147 0.004 49.25)',
    muted: 'oklch(0.97 0.001 106.424)',
    mutedFg: 'oklch(0.553 0.013 58.071)',
    border: 'oklch(0.923 0.003 48.717)',
    input: 'oklch(0.923 0.003 48.717)',
  },
  neutral: {
    bg: 'oklch(1 0 0)',
    card: 'oklch(1 0 0)',
    fg: 'oklch(0.145 0 0)',
    muted: 'oklch(0.97 0 0)',
    mutedFg: 'oklch(0.556 0 0)',
    border: 'oklch(0.922 0 0)',
    input: 'oklch(0.922 0 0)',
  },
};

/** Dark surfaces paired with each neutral base, used when the site is dark. */
const DARK_BASE_PALETTES: Record<string, BasePalette> = {
  zinc: {
    bg: 'oklch(0.141 0.005 285.823)',
    card: 'oklch(0.21 0.006 285.885)',
    fg: 'oklch(0.985 0 0)',
    muted: 'oklch(0.274 0.006 286.033)',
    mutedFg: 'oklch(0.705 0.015 286.067)',
    border: 'oklch(1 0 0 / 10%)',
    input: 'oklch(1 0 0 / 15%)',
  },
  slate: {
    bg: 'oklch(0.129 0.042 264.695)',
    card: 'oklch(0.208 0.042 265.755)',
    fg: 'oklch(0.984 0.003 247.858)',
    muted: 'oklch(0.279 0.041 260.031)',
    mutedFg: 'oklch(0.704 0.04 256.788)',
    border: 'oklch(1 0 0 / 10%)',
    input: 'oklch(1 0 0 / 15%)',
  },
  stone: {
    bg: 'oklch(0.147 0.004 49.25)',
    card: 'oklch(0.216 0.006 56.043)',
    fg: 'oklch(0.985 0.001 106.423)',
    muted: 'oklch(0.268 0.007 34.298)',
    mutedFg: 'oklch(0.709 0.01 56.259)',
    border: 'oklch(1 0 0 / 10%)',
    input: 'oklch(1 0 0 / 15%)',
  },
  neutral: {
    bg: 'oklch(0.145 0 0)',
    card: 'oklch(0.205 0 0)',
    fg: 'oklch(0.985 0 0)',
    muted: 'oklch(0.269 0 0)',
    mutedFg: 'oklch(0.708 0 0)',
    border: 'oklch(1 0 0 / 10%)',
    input: 'oklch(1 0 0 / 15%)',
  },
};

interface AccentPalette {
  primary: string;
  primaryFg: string;
  chart2: string;
  chart3: string;
}

const ACCENT_PALETTES: Record<string, AccentPalette> = {
  zinc: {
    primary: 'oklch(0.205 0 0)',
    primaryFg: 'oklch(0.985 0 0)',
    chart2: 'oklch(0.6 0.118 184.704)',
    chart3: 'oklch(0.769 0.188 70.08)',
  },
  violet: {
    primary: 'oklch(0.541 0.281 293.009)',
    primaryFg: 'oklch(0.985 0 0)',
    chart2: 'oklch(0.606 0.25 292.717)',
    chart3: 'oklch(0.769 0.188 70.08)',
  },
  blue: {
    primary: 'oklch(0.546 0.245 262.881)',
    primaryFg: 'oklch(0.985 0 0)',
    chart2: 'oklch(0.623 0.214 259.815)',
    chart3: 'oklch(0.6 0.118 184.704)',
  },
  emerald: {
    primary: 'oklch(0.508 0.118 165.612)',
    primaryFg: 'oklch(0.985 0 0)',
    chart2: 'oklch(0.696 0.17 162.48)',
    chart3: 'oklch(0.769 0.188 70.08)',
  },
  rose: {
    primary: 'oklch(0.586 0.253 17.585)',
    primaryFg: 'oklch(0.985 0 0)',
    chart2: 'oklch(0.645 0.246 16.439)',
    chart3: 'oklch(0.769 0.188 70.08)',
  },
  orange: {
    primary: 'oklch(0.553 0.195 38.402)',
    primaryFg: 'oklch(0.985 0 0)',
    chart2: 'oklch(0.705 0.213 47.604)',
    chart3: 'oklch(0.6 0.118 184.704)',
  },
};

export function ThemePreview({
  base = 'zinc',
  accent = 'violet',
  radius = 0.625,
  appearance = 'light',
  className,
}: {
  base?: string;
  accent?: string;
  radius?: number;
  appearance?: 'light' | 'dark';
  className?: string;
}) {
  const isDark = appearance === 'dark';
  const palettes = isDark ? DARK_BASE_PALETTES : BASE_PALETTES;
  const palette = palettes[base] ?? palettes.zinc;
  const tone = ACCENT_PALETTES[accent] ?? ACCENT_PALETTES.violet;
  const r = Math.max(0, Math.min(2, Number.isFinite(radius) ? Number(radius) : 0.625));
  const styleVars = {
    '--tp-bg': palette.bg,
    '--tp-card': palette.card,
    '--tp-fg': palette.fg,
    '--tp-muted': palette.muted,
    '--tp-muted-fg': palette.mutedFg,
    '--tp-border': palette.border,
    '--tp-input': palette.input,
    '--tp-primary': tone.primary,
    '--tp-primary-fg': tone.primaryFg,
    '--tp-primary-soft': `color-mix(in oklab, ${tone.primary} 11%, transparent)`,
    '--tp-chart2': tone.chart2,
    '--tp-chart3': tone.chart3,
    '--tp-radius': `${r}rem`,
    '--tp-radius-sm': `${Math.max(0, r - 0.25)}rem`,
  } as CSSProperties;

  return (
    <div
      data-slot="theme-preview"
      data-appearance={appearance}
      style={{
        ...styleVars,
        backgroundColor: 'var(--tp-bg)',
        color: 'var(--tp-fg)',
        borderColor: 'var(--tp-border)',
        borderRadius: 'calc(var(--tp-radius) + 0.45rem)',
      }}
      className={cn(
        'w-full border p-5 shadow-xl transition-colors duration-200',
        isDark ? 'ring-1 ring-white/10' : 'ring-1 ring-black/5',
        className,
      )}
    >
      {/* window header */}
      <div className="flex items-center gap-3">
        <span
          className="flex size-9 shrink-0 items-center justify-center"
          style={{
            backgroundColor: 'var(--tp-primary)',
            color: 'var(--tp-primary-fg)',
            borderRadius: 'var(--tp-radius)',
          }}
        >
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm leading-tight font-semibold">Acme Studio</div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--tp-muted-fg)' }}>
            design@acme.dev
          </div>
        </div>
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--tp-primary-soft)',
            color: 'var(--tp-primary)',
            borderRadius: '9999px',
          }}
        >
          <span className="size-1.5 rounded-full" style={{ backgroundColor: 'var(--tp-primary)' }} />
          Pro 方案
        </span>
      </div>

      <div className="my-4 h-px w-full" style={{ backgroundColor: 'var(--tp-border)' }} />

      <h3 className="text-lg leading-tight font-semibold tracking-tight">
        让界面随主题呼吸
      </h3>
      <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: 'var(--tp-muted-fg)' }}>
        所有令牌都来自数据模型绑定：调整颜色或圆角，预览会在同一帧内更新。
      </p>

      {/* input mock */}
      <div
        className="mt-4 flex items-center gap-2 border px-3 text-[13px] shadow-xs"
        style={{
          height: '2.25rem',
          borderColor: 'var(--tp-input)',
          backgroundColor: 'var(--tp-card)',
          borderRadius: 'var(--tp-radius-sm)',
          color: 'var(--tp-muted-fg)',
        }}
      >
        <Search className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">搜索组件、区块或文档…</span>
        <kbd
          className="border px-1.5 py-0.5 font-mono text-[10px]"
          style={{
            borderColor: 'var(--tp-border)',
            backgroundColor: 'var(--tp-muted)',
            borderRadius: 'max(0px, calc(var(--tp-radius-sm) - 0.15rem))',
          }}
        >
          ⌘K
        </kbd>
      </div>

      {/* buttons */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span
          className="inline-flex h-9 items-center gap-1.5 px-4 text-[13px] font-medium shadow-xs"
          style={{
            backgroundColor: 'var(--tp-primary)',
            color: 'var(--tp-primary-fg)',
            borderRadius: 'var(--tp-radius-sm)',
          }}
        >
          发布更新
          <ArrowUpRight className="size-3.5" />
        </span>
        <span
          className="inline-flex h-9 items-center border px-4 text-[13px] font-medium"
          style={{
            borderColor: 'var(--tp-border)',
            backgroundColor: 'var(--tp-card)',
            borderRadius: 'var(--tp-radius-sm)',
          }}
        >
          预览
        </span>
        <span
          className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium"
          style={{ color: 'var(--tp-primary)' }}
        >
          <Check className="size-3.5" />
          已保存
        </span>
      </div>

      {/* mini stats */}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <div
          className="border p-3"
          style={{
            backgroundColor: 'var(--tp-card)',
            borderColor: 'var(--tp-border)',
            borderRadius: 'var(--tp-radius)',
          }}
        >
          <div className="text-[11px]" style={{ color: 'var(--tp-muted-fg)' }}>
            本周活跃
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tracking-tight tabular-nums">8,642</span>
            <span className="text-[11px] font-medium" style={{ color: 'var(--tp-primary)' }}>
              +8.2%
            </span>
          </div>
          <div className="mt-2.5 flex h-8 items-end gap-1" aria-hidden="true">
            {[38, 52, 45, 64, 58, 76, 92].map((height, index) => (
              <span
                key={index}
                className="flex-1"
                style={{
                  height: `${height}%`,
                  backgroundColor:
                    index === 5 || index === 6 ? 'var(--tp-primary)' : 'var(--tp-primary-soft)',
                  borderRadius: 'max(0px, calc(var(--tp-radius-sm) - 0.35rem))',
                }}
              />
            ))}
          </div>
        </div>
        <div
          className="flex flex-col justify-between border p-3"
          style={{
            backgroundColor: 'var(--tp-card)',
            borderColor: 'var(--tp-border)',
            borderRadius: 'var(--tp-radius)',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px]" style={{ color: 'var(--tp-muted-fg)' }}>
              组件覆盖率
            </span>
            <span
              className="inline-flex size-5 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--tp-primary-soft)', color: 'var(--tp-primary)' }}
            >
              <Check className="size-3" />
            </span>
          </div>
          <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums">86%</div>
          <div
            className="mt-3 h-1.5 w-full overflow-hidden"
            style={{
              backgroundColor: 'var(--tp-muted)',
              borderRadius: '9999px',
            }}
          >
            <div
              className="h-full"
              style={{
                width: '86%',
                backgroundColor: 'var(--tp-primary)',
                borderRadius: '9999px',
              }}
            />
          </div>
          <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: 'var(--tp-primary)' }}
            />
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: 'var(--tp-chart2)' }}
            />
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: 'var(--tp-chart3)' }}
            />
            <span
              className="ml-auto h-1.5 w-10"
              style={{
                backgroundColor: 'var(--tp-muted)',
                borderRadius: '9999px',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
