import type { TemplateBuilder } from '../builder';

/** Dark CTA banner and the site footer (all template nodes). */
export function buildCtaFooter(b: TemplateBuilder): { cta: string; footer: string } {
  const cta = b.col(
    'cta_section',
    [
      b.col(
        'cta_banner',
        [
          b.badge('cta_badge', 'GET STARTED · 立即开始', {
            variant: 'outline',
            icon: 'rocket',
            className:
              'rounded-full border-white/20 bg-white/5 px-3 py-1 font-mono text-[11px] font-normal text-white/70',
          }),
          b.text(
            'cta_title',
            '准备好用数据库描述你的界面了吗？',
            'display',
            {
              className:
                'max-w-2xl bg-gradient-to-b from-white via-white to-white/55 bg-clip-text pb-1 text-3xl font-semibold tracking-tighter text-transparent text-balance sm:text-5xl',
            },
          ),
          b.text(
            'cta_lead',
            '克隆仓库，运行 npm run seed，把这份存进 SQLite 的页面模板换成你自己的产品。',
            'lead',
            { className: 'max-w-xl text-base text-white/65' },
          ),
          b.row(
            'cta_actions',
            [
              b.link('cta_action_theme', '打开主题工坊', '#themes', {
                variant: 'ghost',
                size: 'lg',
                icon: 'palette',
                className:
                  'rounded-xl bg-white px-6 text-zinc-950 shadow-sm hover:bg-white/90 hover:text-zinc-950',
              }),
              b.link('cta_action_protocol', '查看协议示例', '#protocol', {
                variant: 'ghost',
                size: 'lg',
                icon: 'code-2',
                className:
                  'rounded-xl border border-white/20 text-white hover:bg-white/10 hover:text-white',
              }),
            ],
            { gap: 3, wrap: true, justify: 'center' },
          ),
          b.row(
            'cta_meta',
            [
              b.row(
                'cta_command',
                [
                  b.icon('cta_command_icon', 'terminal', {
                    className: 'size-3.5 text-white/50',
                  }),
                  b.text('cta_command_text', 'npx create-a2ui-app@latest', 'mono', {
                    className: 'text-xs text-white/70',
                  }),
                ],
                {
                  gap: 2,
                  className:
                    'rounded-lg border border-white/15 bg-white/5 px-3 py-1.5',
                },
              ),
              b.row(
                'cta_license',
                [
                  b.icon('cta_license_icon', 'shield-check', {
                    className: 'size-3.5 text-emerald-400',
                  }),
                  b.text('cta_license_text', 'MIT License · 可自托管', 'small', {
                    className: 'text-xs text-white/50',
                  }),
                ],
                { gap: 2 },
              ),
            ],
            { gap: 3, wrap: true, justify: 'center', className: 'pt-2' },
          ),
        ],
        {
          gap: 6,
          className:
            'surface-grid-dark relative w-full items-center overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 px-6 py-14 text-center text-white shadow-2xl sm:px-12 sm:py-20 dark:border-white/10 dark:bg-zinc-900/70',
        },
      ),
    ],
    {
      gap: 0,
      className: 'relative mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6 lg:pb-28',
    },
  );

  // ---- footer ----
  const logo = b.tile(
    'footer_logo',
    'blocks',
    'flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs',
  );
  const brand = b.col(
    'footer_brand',
    [
      b.row(
        'footer_brand_row',
        [
          logo,
          b.col(
            'footer_brand_text',
            [
              b.text('footer_brand_name', 'a2ui/ui', 'h4', {
                className: 'text-base leading-none font-semibold tracking-tight',
              }),
              b.sub('footer_brand_tag', 'SQLite × A2UI × React'),
            ],
            { gap: 1 },
          ),
        ],
        { gap: 3 },
      ),
      b.text(
        'footer_brand_desc',
        '由 SQLite 中的 A2UI 模板驱动的界面运行时。让设计系统可查询、可版本化、可实时同步。',
        'muted',
        { className: 'max-w-xs text-sm leading-relaxed' },
      ),
      b.row(
        'footer_social',
        [
          b.link('footer_social_github', 'GitHub', 'https://github.com/cherishtong/wv-web-a2ui', {
            variant: 'muted',
            icon: 'github',
            external: true,
            className: 'text-xs',
          }),
          b.link('footer_social_docs', '协议文档', '#protocol', {
            variant: 'muted',
            icon: 'book-open',
            className: 'text-xs',
          }),
          b.link('footer_social_mail', '邮件联系', 'mailto:hello@a2ui.dev', {
            variant: 'muted',
            icon: 'mail',
            className: 'text-xs',
          }),
        ],
        { gap: 4, wrap: true, className: 'pt-1' },
      ),
    ],
    { gap: 3, className: 'col-span-2 min-w-0' },
  );

  type FooterLink = [label: string, href: string, props?: Record<string, unknown>];
  const footerColumns: Array<[string, string, FooterLink[]]> = [
    [
      'product',
      '产品',
      [
        ['组件目录', '#components'],
        ['区块模板', '#blocks'],
        ['数据图表', '#charts'],
        ['主题工坊', '#themes'],
      ],
    ],
    [
      'protocol',
      '协议',
      [
        ['协议概览', '#protocol'],
        ['模板格式', '#protocol'],
        ['动作与意图', '#protocol'],
        ['实时同步', '#protocol'],
      ],
    ],
    [
      'resources',
      '资源',
      [
        ['快速开始', '#themes'],
        ['调试器指南', '#components'],
        ['GitHub 仓库', 'https://github.com/cherishtong/wv-web-a2ui', { external: true }],
        ['更新日志', '#protocol'],
      ],
    ],
    [
      'company',
      '公司',
      [
        ['设计原则', '#components'],
        ['开源许可', 'https://github.com/cherishtong/wv-web-a2ui', { external: true }],
        ['联系我们', 'mailto:hello@a2ui.dev'],
        ['状态页', '#blocks'],
      ],
    ],
  ];
  const linkColumns = footerColumns.map(([key, title, links]) => {
    const heading = b.text(`footer_col_${key}_title`, title, 'small', {
      className: 'text-xs font-semibold tracking-wider text-foreground/80 uppercase',
    });
    const items = links.map(([label, href, props], index) =>
      b.link(`footer_col_${key}_link_${index}`, label, href, {
        variant: 'footer',
        className: 'text-[13px]',
        ...(props ?? {}),
      }),
    );
    return b.col(`footer_col_${key}`, [heading, b.col(`footer_col_${key}_links`, items, { gap: 3 })], {
      gap: 3,
      className: 'min-w-0',
    });
  });

  const footerGrid = b.grid('footer_grid', [brand, ...linkColumns], {
    cols: 2,
    mdCols: 6,
    gap: 8,
    className: 'w-full',
  });

  const footerBottom = b.row(
    'footer_bottom',
    [
      b.text('footer_copyright', '© 2026 a2ui/ui · 用 A2UI v1.0 与 SQLite 构建', 'small', {
        className: 'text-xs text-muted-foreground',
      }),
      b.row(
        'footer_bottom_links',
        [
          b.link('footer_license_link', 'MIT License', 'https://github.com/cherishtong/wv-web-a2ui', {
            variant: 'footer',
            external: true,
            className: 'text-xs',
          }),
          b.link('footer_privacy_link', '隐私政策', '#protocol', {
            variant: 'footer',
            className: 'text-xs',
          }),
          b.badge('footer_status', 'all systems operational', {
            variant: 'success',
            dot: true,
            className: 'rounded-full px-2.5 py-0.5 font-mono text-[10px] font-normal',
          }),
        ],
        { gap: 4, wrap: true },
      ),
    ],
    { gap: 3, wrap: true, justify: 'between', className: 'w-full' },
  );

  const footer = b.col(
    'site_footer',
    [
      b.col('footer_main', [footerGrid, b.separator('footer_sep'), footerBottom], {
        gap: 8,
        className: 'mx-auto w-full max-w-7xl px-4 py-14 sm:px-6',
      }),
    ],
    { gap: 0, className: 'border-t border-border/60 bg-muted/25' },
  );

  return { cta, footer };
}
