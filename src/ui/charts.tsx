import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { cn } from '@/lib/utils';

const PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

export function chartColor(value: unknown, index: number): string {
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim();
    if (/^chart-[1-5]$/.test(text)) return `var(--${text})`;
    return text;
  }
  return PALETTE[index % PALETTE.length];
}

function useSafeId(prefix: string): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatCompact(value: number): string {
  if (Math.abs(value) >= 1000) {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  }
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
}

function formatFull(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
}

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const fraction = raw / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}

function scaleTicks(maxValue: number, targetTicks = 4): { yMax: number; ticks: number[] } {
  const max = Math.max(maxValue, 1);
  let step = niceStep(max / targetTicks);
  let count = Math.ceil(max / step);
  if (count > 5) {
    step = niceStep(step * 2);
    count = Math.ceil(max / step);
  }
  const yMax = Math.max(step * Math.max(count, 1), step);
  const ticks: number[] = [];
  for (let value = 0; value <= yMax + step * 0.001; value += step) {
    ticks.push(Number(value.toFixed(6)));
  }
  return { yMax, ticks };
}

function smoothPath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]}`;
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d;
}

export interface ChartRow {
  label: string;
  [key: string]: unknown;
}

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export function normalizeSeries(raw: unknown): ChartSeries[] {
  if (Array.isArray(raw)) {
    const parsed = raw
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item, index) => ({
        key: typeof item.key === 'string' ? item.key : `value${index}`,
        label: typeof item.label === 'string' ? item.label : `系列 ${index + 1}`,
        color: chartColor(item.color, index),
      }));
    if (parsed.length > 0) return parsed;
  }
  return [{ key: 'value', label: '数值', color: PALETTE[0] }];
}

export function normalizeRows(raw: unknown): ChartRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, index) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const row = item as Record<string, unknown>;
      return { ...row, label: String(row.label ?? index + 1) };
    }
    return { label: String(index + 1), value: num(item) };
  });
}

function useMeasuredWidth(fallback = 640): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = Math.round(el.getBoundingClientRect().width || 0);
      if (next > 0) setWidth(Math.max(240, next));
      else setWidth((current) => (current > 0 ? current : fallback));
    };
    update();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update);
      observer.observe(el);
    }
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [fallback]);
  return [ref, width];
}

function ChartLegend({ series }: { series: ChartSeries[] }) {
  if (series.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {series.map((item) => (
        <span key={item.key} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2 rounded-full"
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function ChartTooltip({
  leftPct,
  label,
  rows,
}: {
  leftPct: number;
  label: string;
  rows: Array<{ label: string; value: number; color: string }>;
}) {
  return (
    <div
      className="pointer-events-none absolute top-1 z-10 min-w-[128px] -translate-x-1/2 rounded-lg border bg-popover/95 px-2.5 py-2 text-xs text-popover-foreground shadow-lg backdrop-blur-sm"
      style={{ left: `${Math.min(88, Math.max(12, leftPct))}%` }}
    >
      <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">{label}</div>
      <div className="flex flex-col gap-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full"
                style={{ backgroundColor: row.color }}
              />
              {row.label}
            </span>
            <span className="font-mono text-[11px] font-medium tabular-nums">
              {formatFull(row.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AreaChart({
  data: rawData,
  series: rawSeries,
  height = 240,
  showGrid = true,
  showXAxis = true,
  showYAxis = true,
  showLegend = true,
  className,
}: {
  data: unknown;
  series: unknown;
  height?: number;
  showGrid?: boolean;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showLegend?: boolean;
  className?: string;
}) {
  const [wrapperRef, width] = useMeasuredWidth(640);
  const [hover, setHover] = useState<number | null>(null);
  const gradientBase = useSafeId('area');
  const rows = useMemo(() => normalizeRows(rawData), [rawData]);
  const series = useMemo(() => normalizeSeries(rawSeries), [rawSeries]);

  const margin = {
    top: 14,
    right: 12,
    bottom: showXAxis ? 28 : 10,
    left: showYAxis ? 46 : 10,
  };
  const plotW = Math.max(10, width - margin.left - margin.right);
  const plotH = Math.max(10, height - margin.top - margin.bottom);
  const maxValue = Math.max(
    0,
    ...rows.flatMap((row) => series.map((item) => num(row[item.key]))),
  );
  const { yMax, ticks } = scaleTicks(maxValue, 4);
  const xAt = (index: number) =>
    margin.left + (rows.length <= 1 ? plotW / 2 : (index / (rows.length - 1)) * plotW);
  const yAt = (value: number) => margin.top + plotH - (Math.max(0, value) / yMax) * plotH;

  const pointSets = series.map((item) =>
    rows.map((row, index) => [xAt(index), yAt(num(row[item.key]))] as [number, number]),
  );

  const xLabelIndices = useMemo(() => {
    const n = rows.length;
    if (n === 0) return [] as number[];
    const maxLabels = Math.max(2, Math.floor(plotW / 54));
    const step = Math.max(1, Math.ceil(n / maxLabels));
    const out: number[] = [];
    for (let i = 0; i < n; i += step) out.push(i);
    if (out[out.length - 1] !== n - 1) {
      // Keep the final tick from crowding the previous one on narrow charts.
      if (out.length > 1 && n - 1 - out[out.length - 1] < step) out.pop();
      out.push(n - 1);
    }
    return out;
  }, [rows.length, plotW]);

  const handleMove = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (rows.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const x = ((event.clientX - rect.left) / rect.width) * width;
    const ratio = Math.min(1, Math.max(0, (x - margin.left) / plotW));
    setHover(Math.round(ratio * (rows.length - 1 || 1)));
  };

  if (rows.length === 0) {
    return (
      <div
        className={cn('flex items-center justify-center text-xs text-muted-foreground', className)}
        style={{ height }}
      >
        暂无图表数据
      </div>
    );
  }

  const hoverRow = hover !== null ? rows[hover] : null;

  return (
    <div className={cn('flex w-full flex-col gap-3', className)}>
      {showLegend && series.length > 1 ? <ChartLegend series={series} /> : null}
      <div ref={wrapperRef} className="relative w-full">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="面积图"
          className="block touch-none select-none"
          onMouseMove={handleMove}
          onMouseLeave={() => setHover(null)}
        >
          <defs>
            {series.map((item, index) => (
              <linearGradient
                key={item.key}
                id={`${gradientBase}-${index}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={item.color} stopOpacity={0.26} />
                <stop offset="70%" stopColor={item.color} stopOpacity={0.05} />
                <stop offset="100%" stopColor={item.color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>

          {showGrid
            ? ticks.map((tick) => (
                <line
                  key={tick}
                  x1={margin.left}
                  x2={width - margin.right}
                  y1={yAt(tick)}
                  y2={yAt(tick)}
                  stroke="var(--border)"
                  strokeDasharray={tick === 0 ? undefined : '3 4'}
                  strokeOpacity={tick === 0 ? 0.9 : 0.65}
                  strokeWidth={1}
                />
              ))
            : null}

          {showYAxis
            ? ticks.map((tick) => (
                <text
                  key={`label-${tick}`}
                  x={margin.left - 10}
                  y={yAt(tick) + 3.5}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px] tabular-nums"
                >
                  {formatCompact(tick)}
                </text>
              ))
            : null}

          {pointSets.map((points, index) => {
            const item = series[index];
            const line = smoothPath(points);
            const bottom = margin.top + plotH;
            const area =
              points.length > 1
                ? `${line} L ${points[points.length - 1][0]} ${bottom} L ${points[0][0]} ${bottom} Z`
                : '';
            return (
              <g key={item.key}>
                {area ? <path d={area} fill={`url(#${gradientBase}-${index})`} /> : null}
                <path
                  d={line}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {hover !== null && hoverRow ? (
            <g>
              <line
                x1={xAt(hover)}
                x2={xAt(hover)}
                y1={margin.top}
                y2={margin.top + plotH}
                stroke="var(--border)"
                strokeWidth={1}
              />
              {series.map((item, index) => (
                <circle
                  key={item.key}
                  cx={xAt(hover)}
                  cy={yAt(num(hoverRow[item.key]))}
                  r={4}
                  fill={item.color}
                  stroke="var(--background)"
                  strokeWidth={2}
                />
              ))}
            </g>
          ) : null}

          {showXAxis
            ? xLabelIndices.map((index) => (
                <text
                  key={`x-${index}`}
                  x={xAt(index)}
                  y={height - 8}
                  textAnchor={index === 0 ? 'start' : index === rows.length - 1 ? 'end' : 'middle'}
                  className="fill-muted-foreground text-[10px]"
                >
                  {rows[index].label}
                </text>
              ))
            : null}
        </svg>

        {hover !== null && hoverRow ? (
          <ChartTooltip
            leftPct={(xAt(hover) / width) * 100}
            label={hoverRow.label}
            rows={series.map((item) => ({
              label: item.label,
              value: num(hoverRow[item.key]),
              color: item.color,
            }))}
          />
        ) : null}
      </div>
    </div>
  );
}

export function BarChart({
  data: rawData,
  series: rawSeries,
  height = 240,
  showGrid = true,
  showXAxis = true,
  showYAxis = true,
  showLegend = true,
  className,
}: {
  data: unknown;
  series: unknown;
  height?: number;
  showGrid?: boolean;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showLegend?: boolean;
  className?: string;
}) {
  const [wrapperRef, width] = useMeasuredWidth(640);
  const [hover, setHover] = useState<number | null>(null);
  const rows = useMemo(() => normalizeRows(rawData), [rawData]);
  const series = useMemo(() => normalizeSeries(rawSeries), [rawSeries]);

  const margin = {
    top: 14,
    right: 12,
    bottom: showXAxis ? 28 : 10,
    left: showYAxis ? 46 : 10,
  };
  const plotW = Math.max(10, width - margin.left - margin.right);
  const plotH = Math.max(10, height - margin.top - margin.bottom);
  const maxValue = Math.max(
    0,
    ...rows.flatMap((row) => series.map((item) => num(row[item.key]))),
  );
  const { yMax, ticks } = scaleTicks(maxValue, 4);
  const band = plotW / Math.max(rows.length, 1);
  const groupWidth = Math.min(band * 0.62, series.length > 1 ? 34 * series.length : 44);
  const gap = series.length > 1 ? 3 : 0;
  const barWidth = Math.max(4, (groupWidth - gap * (series.length - 1)) / series.length);
  const yAt = (value: number) => margin.top + plotH - (Math.max(0, value) / yMax) * plotH;
  const bandLeft = (index: number) => margin.left + index * band;
  const groupLeft = (index: number) => bandLeft(index) + (band - groupWidth) / 2;

  const xLabelIndices = useMemo(() => {
    const n = rows.length;
    if (n === 0) return [] as number[];
    const maxLabels = Math.max(2, Math.floor(plotW / 34));
    const step = Math.max(1, Math.ceil(n / maxLabels));
    const out: number[] = [];
    for (let i = 0; i < n; i += step) out.push(i);
    return out;
  }, [rows.length, plotW]);

  const handleMove = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (rows.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const x = ((event.clientX - rect.left) / rect.width) * width;
    const index = Math.floor((x - margin.left) / band);
    setHover(index >= 0 && index < rows.length ? index : null);
  };

  if (rows.length === 0) {
    return (
      <div
        className={cn('flex items-center justify-center text-xs text-muted-foreground', className)}
        style={{ height }}
      >
        暂无图表数据
      </div>
    );
  }

  const hoverRow = hover !== null ? rows[hover] : null;

  return (
    <div className={cn('flex w-full flex-col gap-3', className)}>
      {showLegend && series.length > 1 ? <ChartLegend series={series} /> : null}
      <div ref={wrapperRef} className="relative w-full">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="柱状图"
          className="block touch-none select-none"
          onMouseMove={handleMove}
          onMouseLeave={() => setHover(null)}
        >
          {hover !== null ? (
            <rect
              x={bandLeft(hover) + 2}
              y={margin.top}
              width={Math.max(0, band - 4)}
              height={plotH}
              rx={6}
              fill="var(--muted)"
              fillOpacity={0.55}
            />
          ) : null}

          {showGrid
            ? ticks.map((tick) => (
                <line
                  key={tick}
                  x1={margin.left}
                  x2={width - margin.right}
                  y1={yAt(tick)}
                  y2={yAt(tick)}
                  stroke="var(--border)"
                  strokeDasharray={tick === 0 ? undefined : '3 4'}
                  strokeOpacity={tick === 0 ? 0.9 : 0.65}
                  strokeWidth={1}
                />
              ))
            : null}

          {showYAxis
            ? ticks.map((tick) => (
                <text
                  key={`label-${tick}`}
                  x={margin.left - 10}
                  y={yAt(tick) + 3.5}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px] tabular-nums"
                >
                  {formatCompact(tick)}
                </text>
              ))
            : null}

          {rows.map((row, rowIndex) => (
            <g key={`${row.label}-${rowIndex}`}>
              {series.map((item, seriesIndex) => {
                const value = num(row[item.key]);
                const x = groupLeft(rowIndex) + seriesIndex * (barWidth + gap);
                const y = yAt(value);
                const barHeight = Math.max(0, margin.top + plotH - y);
                const dimmed = hover !== null && hover !== rowIndex;
                return (
                  <rect
                    key={item.key}
                    x={x}
                    y={y}
                    width={barWidth}
                    height={barHeight}
                    rx={Math.min(5, barWidth / 2)}
                    fill={item.color}
                    opacity={dimmed ? 0.4 : 1}
                    className="transition-opacity duration-150"
                  />
                );
              })}
            </g>
          ))}

          {showXAxis
            ? xLabelIndices.map((index) => (
                <text
                  key={`x-${rows[index].label}-${index}`}
                  x={bandLeft(index) + band / 2}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[10px]"
                >
                  {rows[index].label}
                </text>
              ))
            : null}
        </svg>

        {hover !== null && hoverRow ? (
          <ChartTooltip
            leftPct={((bandLeft(hover) + band / 2) / width) * 100}
            label={hoverRow.label}
            rows={series.map((item) => ({
              label: item.label,
              value: num(hoverRow[item.key]),
              color: item.color,
            }))}
          />
        ) : null}
      </div>
    </div>
  );
}

export function DonutChart({
  data: rawData,
  centerLabel,
  centerValue,
  size = 168,
  className,
}: {
  data: unknown;
  centerLabel?: string;
  centerValue?: string;
  size?: number;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const items = useMemo(() => {
    if (!Array.isArray(rawData)) return [] as Array<{ label: string; value: number; color: string }>;
    return rawData
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item, index) => ({
        label: String(item.label ?? `分项 ${index + 1}`),
        value: Math.max(0, num(item.value)),
        color: chartColor(item.color, index),
      }));
  }, [rawData]);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const stroke = Math.max(12, Math.round(size * 0.1));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const hovered = hover !== null ? items[hover] : null;

  return (
    <div className={cn('flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-6', className)}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="环形图">
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--muted)"
              strokeWidth={stroke}
            />
            {items.map((item, index) => {
              const fraction = total > 0 ? item.value / total : 0;
              const segment = Math.max(0, fraction * circumference - 2.5);
              const dashOffset = -offset;
              offset += fraction * circumference;
              return (
                <circle
                  key={item.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={hover === index ? stroke + 4 : stroke}
                  strokeDasharray={`${segment} ${circumference - segment}`}
                  strokeDashoffset={dashOffset}
                  className="cursor-pointer transition-[stroke-width,opacity] duration-150"
                  opacity={hover !== null && hover !== index ? 0.45 : 1}
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover(null)}
                />
              );
            })}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="max-w-[70%] truncate text-[11px] text-muted-foreground">
            {hovered ? hovered.label : centerLabel || '总计'}
          </span>
          <span className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">
            {hovered ? formatCompact(hovered.value) : centerValue || formatCompact(total)}
          </span>
        </div>
      </div>
      <ul className="flex w-full min-w-0 flex-1 flex-col gap-2.5">
        {items.map((item, index) => (
          <li
            key={item.label}
            onMouseEnter={() => setHover(index)}
            onMouseLeave={() => setHover(null)}
            className={cn(
              'flex items-center justify-between gap-3 rounded-md px-1.5 py-0.5 text-xs transition-colors',
              hover === index && 'bg-muted/60',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: item.color }}
              />
              <span className="truncate text-foreground/90">{item.label}</span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2">
              <span className="font-mono text-[11px] tabular-nums">{formatFull(item.value)}</span>
              <span className="w-9 text-right font-mono text-[10px] text-muted-foreground tabular-nums">
                {total > 0 ? `${Math.round((item.value / total) * 100)}%` : '0%'}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Sparkline({
  data: rawData,
  color = 'chart-1',
  fill = true,
  strokeWidth = 1.75,
  className,
}: {
  data: unknown;
  color?: string;
  fill?: boolean;
  strokeWidth?: number;
  className?: string;
}) {
  const gradientId = useSafeId('spark');
  const values = useMemo(() => {
    if (!Array.isArray(rawData)) return [0] as number[];
    const parsed = rawData.map(num);
    return parsed.length > 0 ? parsed : [0];
  }, [rawData]);
  const W = 120;
  const H = 40;
  const pad = 4;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points: Array<[number, number]> = values.map((value, index) => [
    values.length === 1 ? W / 2 : pad + (index / (values.length - 1)) * (W - pad * 2),
    pad + (1 - (value - min) / range) * (H - pad * 2),
  ]);
  const line = smoothPath(points);
  const stroke = chartColor(color, 0);
  const area =
    points.length > 1
      ? `${line} L ${points[points.length - 1][0]} ${H} L ${points[0][0]} ${H} Z`
      : '';
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn('block h-10 w-full overflow-visible', className)}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={0.24} />
          <stop offset="100%" stopColor={stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      {fill && area ? <path d={area} fill={`url(#${gradientId})`} /> : null}
      <path
        d={line}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {points.length === 1 ? <circle cx={points[0][0]} cy={points[0][1]} r={2.5} fill={stroke} /> : null}
    </svg>
  );
}
