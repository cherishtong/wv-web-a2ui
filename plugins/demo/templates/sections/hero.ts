import { path, type TemplateBuilder } from '../builder';

/** Hero: announcement pill, display headline, CTAs, package-manager tabs, trust row. */
export function buildHero(b: TemplateBuilder): string {
  const pill = b.link('hero_pill', 'A2UI v1.0 模板协议已上线 · 阅读文档', '#protocol', {
    variant: 'outline',
    size: 'sm',
    icon: 'sparkles',
    iconRight: 'arrow-right',
    className:
      'h-8 rounded-full border-border/80 bg-muted/40 px-3.5 text-xs font-medium shadow-xs backdrop-blur',
  });

  const title = b.text('hero_title', '把设计系统，\n装进数据库。', 'display', {
    className:
      'mx-auto max-w-4xl whitespace-pre-line bg-gradient-to-b from-foreground via-foreground to-foreground/50 bg-clip-text pb-2 text-4xl leading-[1.08] font-semibold tracking-tighter text-transparent sm:text-6xl lg:text-7xl',
  });

  const lead = b.text(
    'hero_lead',
    'a2ui/ui 是一套由 SQLite 模板驱动的 A2UI 组件站。组合、布局与内容都存进数据库，客户端只负责解析协议、绑定数据、渲染组件。',
    'lead',
    { className: 'mx-auto max-w-2xl text-balance text-base sm:text-lg' },
  );

  const ctas = b.row(
    'hero_ctas',
    [
      b.link('hero_cta_primary', '浏览组件', '#components', {
        variant: 'default',
        size: 'lg',
        iconRight: 'arrow-right',
        className: 'rounded-xl shadow-sm',
      }),
      b.link('hero_cta_secondary', '查看模板源码', '#protocol', {
        variant: 'outline',
        size: 'lg',
        icon: 'code-2',
        className: 'rounded-xl bg-background/70',
      }),
      b.link('hero_cta_theme', '主题工坊', '#themes', {
        variant: 'ghost',
        size: 'lg',
        icon: 'palette',
        className: 'rounded-xl',
      }),
    ],
    { gap: 3, wrap: true, justify: 'center' },
  );

  const commands = b.push('CommandTabs', 'hero_commands', {
    commands: [
      { id: 'pnpm', label: 'pnpm', command: 'pnpm add @a2ui/react @a2ui/web_core' },
      { id: 'npm', label: 'npm', command: 'npm install @a2ui/react @a2ui/web_core' },
      { id: 'yarn', label: 'yarn', command: 'yarn add @a2ui/react @a2ui/web_core' },
      { id: 'bun', label: 'bun', command: 'bun add @a2ui/react @a2ui/web_core' },
    ],
    value: path('/ui/pm'),
    className: 'mx-auto max-w-xl',
  });

  const avatars = b.row(
    'hero_avatars',
    [
      b.avatar('hero_avatar_1', '林晚', { size: 'sm' }),
      b.avatar('hero_avatar_2', '陈屿', { size: 'sm' }),
      b.avatar('hero_avatar_3', '苏禾', { size: 'sm' }),
      b.avatar('hero_avatar_4', '周野', { size: 'sm' }),
    ],
    { gap: 0, className: '-space-x-2' },
  );

  const meta = b.row(
    'hero_meta',
    [
      avatars,
      b.text('hero_meta_text', '已有 12,400+ 团队用它构建内部工具', 'small', {
        className: 'text-muted-foreground',
      }),
    ],
    { gap: 3, wrap: true, justify: 'center' },
  );

  const techBadges = [
    ['hero_badge_sqlite', 'SQLite 驱动', 'database'],
    ['hero_badge_a2ui', 'A2UI v1.0', 'blocks'],
    ['hero_badge_sse', 'SSE 实时同步', 'radio'],
    ['hero_badge_optimistic', '乐观更新与回滚', 'rotate-cw'],
    ['hero_badge_tailwind', 'Tailwind v4', 'palette'],
  ].map(([id, text, icon]) =>
    b.badge(id, text, {
      variant: 'outline',
      icon,
      className:
        'rounded-full border-border/70 bg-background/60 px-2.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground',
    }),
  );

  const badges = b.row('hero_badges', techBadges, {
    gap: 2,
    wrap: true,
    justify: 'center',
    className: 'pt-1',
  });

  return b.col('hero_section', [pill, title, lead, ctas, commands, meta, badges], {
    gap: 7,
    className:
      'relative mx-auto flex w-full max-w-5xl flex-col items-center px-4 pt-16 pb-12 text-center sm:px-6 sm:pt-24 lg:pt-28 lg:pb-16',
  });
}
