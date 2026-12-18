import { path, type TemplateBuilder } from '../builder';

/** Real-world blocks: login form, pricing card, system status + notifications. */
export function buildBlocks(b: TemplateBuilder): string {
  const header = b.sectionHeader('blocks', {
    eyebrow: 'BLOCKS · 区块',
    title: '真实业务区块，开箱即用。',
    lead: '从登录、定价到系统状态，这些区块同样是 SQLite 里的模板节点，而不是写死在页面组件里的代码。',
  });

  // ---- login ----
  const loginCard = b.card(
    'login_card',
    [
      b.cardHeader('login', {
        title: '登录工作区',
        tag: 'Auth',
        description: '使用工作邮箱登录你的团队工作区。',
      }),
      b.col(
        'login_form',
        [
          b.row(
            'login_social',
            [
              b.button('login_github', 'GitHub', {
                variant: 'outline',
                icon: 'github',
                className: 'flex-1',
              }),
              b.button('login_google', 'Google', {
                variant: 'outline',
                icon: 'globe',
                className: 'flex-1',
              }),
            ],
            { gap: 2, className: 'w-full' },
          ),
          b.separator('login_sep'),
          b.push('Input', 'login_email', {
            label: '邮箱',
            type: 'email',
            placeholder: 'you@company.com',
            icon: 'mail',
            value: path('/ui/demoEmail'),
          }),
          b.push('Input', 'login_password', {
            label: '密码',
            type: 'password',
            placeholder: '••••••••',
            icon: 'lock',
            value: path('/ui/demoPassword'),
          }),
          b.row(
            'login_options',
            [
              b.push('Switch', 'login_remember', {
                checked: path('/ui/remember'),
                label: '记住我',
                ariaLabel: '记住我',
              }),
              b.link('login_forgot', '忘记密码？', '#protocol', {
                variant: 'link',
                className: 'text-xs',
              }),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.button('login_submit', '继续', {
            iconRight: 'arrow-right',
            className: 'w-full',
          }),
          b.row(
            'login_signup',
            [
              b.sub('login_signup_text', '还没有账号？'),
              b.link('login_signup_link', '免费创建', '#components', {
                variant: 'link',
                className: 'text-xs',
              }),
            ],
            { gap: 1, justify: 'center', className: 'w-full' },
          ),
        ],
        { gap: 4, className: 'w-full' },
      ),
    ],
    { className: 'overflow-hidden' },
  );

  // ---- pricing ----
  const pricingFeatureList = [
    ['templates', '无限 A2UI 模板与组件表面'],
    ['sse', '实时 SSE 同步与断线重放'],
    ['optimistic', '乐观更新、回滚与意图日志'],
    ['themes', '主题工坊与 OKLCH 令牌预览'],
    ['sla', '优先支持与 99.9% SLA'],
  ].map(([key, label]) => {
    const iconId = b.icon(`pricing_feature_${key}_icon`, 'circle-check', {
      className: 'size-4 shrink-0 text-emerald-500',
    });
    const textId = b.text(`pricing_feature_${key}_text`, label, 'small', {
      className: 'text-xs leading-relaxed text-foreground/90',
    });
    return b.row(`pricing_feature_${key}`, [iconId, textId], { gap: 3 });
  });

  const pricingCard = b.card(
    'pricing_card',
    [
      b.col(
        'pricing_head',
        [
          b.row(
            'pricing_head_top',
            [
              b.text('pricing_title', '团队版', 'h3', {
                className: 'text-base font-semibold tracking-tight',
              }),
              b.badge('pricing_recommended', '推荐', {
                className: 'rounded-full px-2 py-0 text-[10px]',
              }),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.sub('pricing_sub', '适合快速迭代的产品团队。'),
        ],
        { gap: 1 },
      ),
      b.row(
        'pricing_price',
        [
          b.text('pricing_amount', '¥299', 'h1', {
            className: 'text-4xl font-semibold tracking-tight tabular-nums',
          }),
          b.sub('pricing_unit', '/ 月 · 按席位计费', { className: 'pb-1 text-xs' }),
        ],
        { gap: 2, align: 'end' },
      ),
      b.push('Slider', 'pricing_seats', {
        label: '团队席位',
        value: path('/ui/budget'),
        min: 10,
        max: 100,
        step: 1,
        showValue: true,
        unit: ' 人',
      }),
      b.col('pricing_features', pricingFeatureList, { gap: 3, className: 'w-full' }),
      b.button('pricing_cta', '开始 14 天试用', {
        iconRight: 'arrow-right',
        className: 'w-full',
      }),
      b.sub('pricing_note', '无需信用卡 · 随时取消', { className: 'text-center text-[11px]' }),
    ],
    { className: 'card-glow overflow-hidden border-foreground/15' },
  );

  // ---- system status ----
  const statusEntries: Array<[string, string, string, string, string, string, string]> = [
    ['api', 'API 与 Actions', 'circle-check', 'text-emerald-500', '42ms', '正常', 'success'],
    ['sse', 'SSE 实时通道', 'circle-check', 'text-emerald-500', '18ms', '正常', 'success'],
    ['sqlite', 'SQLite 存储', 'circle-check', 'text-emerald-500', '4ms', '正常', 'success'],
    ['webhook', 'Webhook 投递', 'clock', 'text-amber-500', '排队中', '维护中', 'secondary'],
  ];
  const statusRows = statusEntries.map(([key, label, icon, color, latency, badge, variant]) =>
    b.row(
      `status_row_${key}`,
      [
        b.row(
          `status_row_${key}_left`,
          [
            b.icon(`status_row_${key}_icon`, icon, { className: `size-4 shrink-0 ${color}` }),
            b.text(`status_row_${key}_label`, label, 'small', {
              className: 'text-xs font-medium text-foreground',
            }),
          ],
          { gap: 2 },
        ),
        b.row(
          `status_row_${key}_right`,
          [
            b.text(`status_row_${key}_latency`, latency, 'mono', {
              className: 'text-[11px] text-muted-foreground',
            }),
            b.badge(`status_row_${key}_badge`, badge, {
              variant,
              dot: variant === 'secondary' ? true : false,
              className: 'rounded-full px-2',
            }),
          ],
          { gap: 2 },
        ),
      ],
      { gap: 2, justify: 'between', className: 'w-full' },
    ),
  );

  const statusCard = b.card(
    'status_card',
    [
      b.col(
        'status_head',
        [
          b.row(
            'status_head_top',
            [
              b.text('status_title', '系统状态', 'h3', {
                className: 'text-base font-semibold tracking-tight',
              }),
              b.badge('status_badge', '全部正常', {
                variant: 'success',
                dot: true,
                className: 'rounded-full px-2.5',
              }),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.sub('status_sub', '实时监控与通知设置。'),
        ],
        { gap: 1 },
      ),
      b.col('status_rows', statusRows, { gap: 4, className: 'w-full' }),
      b.separator('status_sep'),
      b.col(
        'status_spark',
        [
          b.row(
            'status_spark_head',
            [
              b.sub('status_spark_label', '过去 24 小时同步趋势'),
              b.text('status_spark_value', '99.8%', 'mono', {
                className: 'text-[11px] text-muted-foreground',
              }),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.push('Sparkline', 'status_spark_chart', {
            data: path('/demo/spark/sync'),
            color: 'chart-3',
            className: 'h-10 w-full',
          }),
        ],
        { gap: 3, className: 'w-full' },
      ),
      b.separator('status_sep2'),
      b.row(
        'status_notifications',
        [
          b.col(
            'status_notifications_text',
            [
              b.text('status_notifications_title', '故障通知', 'small', {
                className: 'text-xs font-medium text-foreground',
              }),
              b.sub('status_notifications_desc', '异常时通过邮件与 Webhook 提醒'),
            ],
            { gap: 1 },
          ),
          b.push('Switch', 'status_notifications_switch', {
            checked: path('/ui/notifications'),
            ariaLabel: '故障通知',
          }),
        ],
        { gap: 3, justify: 'between', className: 'w-full' },
      ),
      b.push('Alert', 'status_alert', {
        variant: 'warning',
        title: 'Webhook 队列略有延迟',
        description: '预计 2 分钟内恢复，不影响页面渲染与实时同步。',
      }),
    ],
    { className: 'overflow-hidden' },
  );

  const grid = b.grid('blocks_grid', [loginCard, pricingCard, statusCard], {
    cols: 1,
    lgCols: 3,
    gap: 4,
    className: 'w-full',
  });

  return b.col('blocks_section', [header, grid], {
    gap: 10,
    anchor: 'blocks',
    className: 'relative mx-auto w-full max-w-7xl border-t border-border/60 px-4 py-20 sm:px-6 lg:py-28',
  });
}
