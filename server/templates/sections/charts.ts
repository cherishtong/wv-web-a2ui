import { path, type TemplateBuilder } from '../builder';

/** Charts gallery: area, donut, multi-series bar and sparklines. */
export function buildCharts(b: TemplateBuilder): string {
  const header = b.sectionHeader('charts', {
    eyebrow: 'CHARTS · 图表',
    title: '数据可视化，不止于静态图片。',
    lead: '所有图表都是纯 SVG + 响应式容器，悬停可查看精确数值、日期与多序列对比。',
  });

  const areaCard = b.card(
    'charts_area_card',
    [
      b.row(
        'charts_area_head',
        [
          b.col(
            'charts_area_head_text',
            [
              b.row(
                'charts_area_title_row',
                [
                  b.text('charts_area_title', '延迟分布', 'h3', {
                    className: 'text-base font-semibold tracking-tight',
                  }),
                  b.badge('charts_area_tag', 'P50 / P95', {
                    variant: 'outline',
                    className: 'rounded-full px-2 py-0 font-mono text-[10px] font-normal',
                  }),
                ],
                { gap: 2 },
              ),
              b.sub('charts_area_sub', '按小时统计的接口响应延迟（ms）'),
            ],
            { gap: 1 },
          ),
          b.badge('charts_area_range', '最近 12 小时', {
            variant: 'secondary',
            className: 'rounded-full px-2.5',
          }),
        ],
        { gap: 2, wrap: true, align: 'start', justify: 'between', className: 'w-full' },
      ),
      b.push('AreaChart', 'charts_area_chart', {
        data: path('/demo/charts/latency'),
        series: path('/demo/charts/latencySeries'),
        height: 260,
      }),
    ],
    { className: 'overflow-hidden lg:col-span-2' },
  );

  const donutCard = b.card(
    'charts_donut_card',
    [
      b.col(
        'charts_donut_head',
        [
          b.text('charts_donut_title', '组件使用占比', 'h3', {
            className: 'text-base font-semibold tracking-tight',
          }),
          b.sub('charts_donut_sub', '按模板节点类型统计'),
        ],
        { gap: 1 },
      ),
      b.push('DonutChart', 'charts_donut_chart', {
        data: path('/demo/charts/components'),
        centerLabel: '节点总数',
        centerValue: '2,520',
        size: 168,
      }),
    ],
    { className: 'overflow-hidden' },
  );

  const barCard = b.card(
    'charts_bar_card',
    [
      b.row(
        'charts_bar_head',
        [
          b.col(
            'charts_bar_head_text',
            [
              b.text('charts_bar_title', '终端访问趋势', 'h3', {
                className: 'text-base font-semibold tracking-tight',
              }),
              b.sub('charts_bar_sub', '桌面端、移动端与平板端的月度访问量'),
            ],
            { gap: 1 },
          ),
          b.badge('charts_bar_year', '2026', {
            variant: 'secondary',
            className: 'rounded-full px-2.5 font-mono text-[10px]',
          }),
        ],
        { gap: 2, justify: 'between', className: 'w-full' },
      ),
      b.push('BarChart', 'charts_bar_chart', {
        data: path('/demo/charts/months'),
        series: path('/demo/charts/monthSeries'),
        height: 250,
      }),
    ],
    { className: 'overflow-hidden lg:col-span-2' },
  );

  const pulseEntries: Array<[string, string, string, string, string]> = [
    ['users', '在线用户', '12,480', '/demo/spark/users', 'chart-2'],
    ['connections', '同步队列', '3,214', '/demo/spark/connections', 'chart-3'],
    ['rules', '规则命中', '128', '/demo/spark/rules', 'chart-4'],
  ];
  const pulseRows = pulseEntries.map(([key, label, value, data, color]) => {
    const sparkId = b.push('Sparkline', `charts_pulse_${key}_spark`, {
      data: path(data),
      color,
      className: 'h-8 w-full',
    });
    const sparkCol = b.col(`charts_pulse_${key}_spark_col`, [sparkId], {
      gap: 0,
      className: 'w-24 shrink-0',
    });
    return b.row(
      `charts_pulse_${key}`,
      [
        b.col(
          `charts_pulse_${key}_text`,
          [
            b.text(`charts_pulse_${key}_label`, label, 'small', {
              className: 'text-xs font-medium text-foreground',
            }),
            b.text(`charts_pulse_${key}_value`, value, 'mono', {
              className: 'text-[11px] text-muted-foreground',
            }),
          ],
          { gap: 1 },
        ),
        sparkCol,
      ],
      { gap: 3, justify: 'between', className: 'w-full' },
    );
  });

  const sparkCard = b.card(
    'charts_spark_card',
    [
      b.col(
        'charts_spark_head',
        [
          b.text('charts_spark_title', '实时脉冲', 'h3', {
            className: 'text-base font-semibold tracking-tight',
          }),
          b.sub('charts_spark_sub', '关键指标最近 12 个采样点'),
        ],
        { gap: 1 },
      ),
      b.col('charts_pulse_list', pulseRows, { gap: 3, className: 'w-full' }),
      b.separator('charts_spark_sep'),
      b.col(
        'charts_spark_meters',
        [
          b.col(
            'charts_spark_rating',
            [
              b.row(
                'charts_spark_rating_row',
                [
                  b.sub('charts_spark_rating_label', '渲染性能评分'),
                  b.text('charts_spark_rating_value', '98 / 100', 'mono', {
                    className: 'text-[11px] text-muted-foreground',
                  }),
                ],
                { gap: 2, justify: 'between', className: 'w-full' },
              ),
              b.push('Progress', 'charts_spark_rating_progress', {
                value: 98,
                className: 'h-1.5',
              }),
            ],
            { gap: 2, className: 'w-full' },
          ),
          b.col(
            'charts_spark_cache',
            [
              b.row(
                'charts_spark_cache_row',
                [
                  b.sub('charts_spark_cache_label', '模板缓存命中率'),
                  b.text('charts_spark_cache_value', '86%', 'mono', {
                    className: 'text-[11px] text-muted-foreground',
                  }),
                ],
                { gap: 2, justify: 'between', className: 'w-full' },
              ),
              b.push('Progress', 'charts_spark_cache_progress', {
                value: 86,
                className: 'h-1.5',
                indicatorClassName: 'bg-emerald-500',
              }),
            ],
            { gap: 2, className: 'w-full' },
          ),
        ],
        { gap: 4, className: 'w-full' },
      ),
    ],
    { className: 'overflow-hidden' },
  );

  const grid = b.grid('charts_grid', [areaCard, donutCard, barCard, sparkCard], {
    cols: 1,
    lgCols: 3,
    gap: 4,
    className: 'w-full',
  });

  return b.col('charts_section', [header, grid], {
    gap: 10,
    anchor: 'charts',
    className: 'relative mx-auto w-full max-w-7xl border-t border-border/60 px-4 py-20 sm:px-6 lg:py-28',
  });
}
