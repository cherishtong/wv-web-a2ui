import { path, type TemplateBuilder } from '../builder';

/** Theme studio: live /ui/* bindings drive the ThemePreview mockup. */
export function buildThemes(b: TemplateBuilder): string {
  const header = b.sectionHeader('themes', {
    eyebrow: 'THEMES · 主题工坊',
    title: '调一下令牌，整站随之而变。',
    lead: '基础色、强调色与圆角都绑定在 /ui/* 数据模型上，右侧预览通过 GenericBinder 实时响应。',
  });

  const controls = b.col(
    'themes_controls_body',
    [
      b.push('Select', 'themes_base_select', {
        label: '基础中性色',
        value: path('/ui/base'),
        options: path('/demo/baseOptions'),
        placeholder: '选择基础色',
      }),
      b.col(
        'themes_accent',
        [
          b.row(
            'themes_accent_head',
            [
              b.text('themes_accent_label', '强调色', 'small', {
                className: 'text-xs font-medium text-muted-foreground',
              }),
              b.text('themes_accent_value', path('/ui/accent'), 'mono', {
                className: 'text-[11px] text-muted-foreground',
              }),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.push('ColorSwatches', 'themes_accent_swatches', {
            options: path('/demo/accentOptions'),
            value: path('/ui/accent'),
          }),
        ],
        { gap: 3, className: 'w-full' },
      ),
      b.push('Slider', 'themes_radius_slider', {
        label: '圆角半径',
        value: path('/ui/radius'),
        min: 0,
        max: 1.5,
        step: 0.125,
        showValue: true,
        unit: 'rem',
      }),
      b.separator('themes_controls_sep'),
      b.push('Alert', 'themes_controls_alert', {
        variant: 'info',
        title: '实时绑定',
        description:
          '所有控件通过 { "@path": "/ui/..." } 绑定到数据模型，ThemePreview 读取同一路径重新计算令牌。',
      }),
    ],
    { gap: 5, className: 'w-full' },
  );

  const controlsCard = b.card(
    'themes_controls',
    [
      b.row(
        'themes_controls_head',
        [
          b.col(
            'themes_controls_head_text',
            [
              b.text('themes_controls_title', '设计令牌', 'h3', {
                className: 'text-base font-semibold tracking-tight',
              }),
              b.sub('themes_controls_sub', '调整后所有绑定 /ui/* 的组件都会同步更新。'),
            ],
            { gap: 1, className: 'min-w-0 flex-1' },
          ),
          b.badge('themes_controls_tag', 'Theme Studio', {
            variant: 'outline',
            className: 'rounded-full px-2 py-0 font-mono text-[10px] font-normal',
          }),
        ],
        { gap: 2, wrap: true, align: 'start', justify: 'between', className: 'w-full' },
      ),
      controls,
    ],
    { className: 'h-fit overflow-hidden' },
  );

  const preview = b.push('ThemePreview', 'theme_preview', {
    base: path('/ui/base'),
    accent: path('/ui/accent'),
    radius: path('/ui/radius'),
    className: 'w-full',
  });

  const previewHints = b.row(
    'themes_preview_hints',
    [
      b.row(
        'themes_preview_keys',
        [b.kbd('themes_kbd_alt', 'Alt'), b.kbd('themes_kbd_d', 'D')],
        { gap: 1 },
      ),
      b.sub('themes_preview_hint_text', '按快捷键打开调试器，在「数据」面板查看 /ui 的实时写入。'),
    ],
    { gap: 3, wrap: true },
  );

  const explainCard = b.card(
    'themes_explain_card',
    [
      b.row(
        'themes_explain_row',
        [
          b.tile(
            'themes_explain_tile',
            'sparkles',
            'flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400',
          ),
          b.col(
            'themes_explain_text',
            [
              b.text('themes_explain_title', '为什么能实时响应？', 'small', {
                className: 'text-xs font-medium text-foreground',
              }),
              b.sub(
                'themes_explain_desc',
                'ThemePreview 订阅 /ui/base、/ui/accent 与 /ui/radius。任一控件写回数据模型后，预览会立即以新的 OKLCH 令牌重新渲染。',
              ),
            ],
            { gap: 1 },
          ),
        ],
        { gap: 3, align: 'start', className: 'w-full' },
      ),
    ],
    { padding: 'sm', className: 'w-full bg-muted/30 shadow-none' },
  );

  const previewColumn = b.col(
    'themes_preview_column',
    [preview, previewHints, explainCard],
    { gap: 4, className: 'min-w-0' },
  );

  const grid = b.grid('themes_grid', [controlsCard, previewColumn], {
    cols: 1,
    lgCols: 2,
    gap: 6,
    className: 'w-full items-start',
  });

  return b.col('themes_section', [header, grid], {
    gap: 10,
    anchor: 'themes',
    className: 'relative mx-auto w-full max-w-7xl border-t border-border/60 px-4 py-20 sm:px-6 lg:py-28',
  });
}
