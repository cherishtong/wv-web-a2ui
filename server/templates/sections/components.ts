import { path, type TemplateBuilder } from '../builder';

/** Component bento grid: buttons, forms, tabs, feedback, avatars, links, empty state. */
export function buildComponents(b: TemplateBuilder): string {
  const header = b.sectionHeader('components', {
    eyebrow: 'COMPONENTS · 组件',
    title: '从原语到复杂界面，一应俱全。',
    lead: '每一块界面都对应 shared/catalog.ts 里的严格 Schema。把下面的任意组合写进 SQLite 模板，即可实时渲染。',
  });

  // ---- buttons ----
  const buttonVariants = b.row(
    'buttons_variants',
    [
      b.button('buttons_default', '默认按钮'),
      b.button('buttons_secondary', '次要按钮', { variant: 'secondary' }),
      b.button('buttons_outline', '轮廓按钮', { variant: 'outline' }),
      b.button('buttons_ghost', '幽灵按钮', { variant: 'ghost' }),
      b.button('buttons_destructive', '危险操作', { variant: 'destructive', icon: 'trash-2' }),
      b.button('buttons_link', '文字链接', { variant: 'link', iconRight: 'arrow-right' }),
    ],
    { gap: 2, wrap: true },
  );
  const buttonSizes = b.row(
    'buttons_sizes',
    [
      b.button('buttons_size_xs', '迷你', { size: 'xs' }),
      b.button('buttons_size_sm', '小尺寸', { size: 'sm' }),
      b.button('buttons_size_default', '默认尺寸'),
      b.button('buttons_size_lg', '大尺寸', { size: 'lg' }),
      b.button('buttons_size_icon', undefined, { size: 'icon', icon: 'plus', title: '新建' }),
      b.button('buttons_size_icon_sm', undefined, {
        size: 'icon-sm',
        icon: 'settings',
        title: '设置',
      }),
    ],
    { gap: 2, wrap: true },
  );
  const buttonStates = b.row(
    'buttons_states',
    [
      b.button('buttons_loading', '处理中', { loading: true }),
      b.button('buttons_disabled', '已禁用', { disabled: true }),
      b.button('buttons_icon_label', '分享', { icon: 'send', variant: 'outline' }),
      b.button('buttons_icon_right', '下一步', { iconRight: 'arrow-right', variant: 'secondary' }),
    ],
    { gap: 2, wrap: true },
  );
  const tokenChip = (id: string, label: string) =>
    b.badge(id, label, {
      variant: 'outline',
      className: 'rounded-md px-1.5 py-0 font-mono text-[10px] font-normal text-muted-foreground',
    });
  const buttonVariantTokens = b.row(
    'buttons_token_variants',
    [
      b.text('buttons_token_variants_label', 'variant', 'mono', {
        className: 'w-12 shrink-0 text-[10px] font-medium tracking-wider text-muted-foreground uppercase',
      }),
      b.row(
        'buttons_token_variants_values',
        [
          tokenChip('buttons_token_variant_default', 'default'),
          tokenChip('buttons_token_variant_secondary', 'secondary'),
          tokenChip('buttons_token_variant_outline', 'outline'),
          tokenChip('buttons_token_variant_ghost', 'ghost'),
          tokenChip('buttons_token_variant_destructive', 'destructive'),
          tokenChip('buttons_token_variant_link', 'link'),
        ],
        { gap: 1, wrap: true },
      ),
    ],
    { gap: 2, align: 'start', className: 'w-full' },
  );
  const buttonSizeTokens = b.row(
    'buttons_token_sizes',
    [
      b.text('buttons_token_sizes_label', 'size', 'mono', {
        className: 'w-12 shrink-0 text-[10px] font-medium tracking-wider text-muted-foreground uppercase',
      }),
      b.row(
        'buttons_token_sizes_values',
        [
          tokenChip('buttons_token_size_xs', 'xs'),
          tokenChip('buttons_token_size_sm', 'sm'),
          tokenChip('buttons_token_size_default', 'default'),
          tokenChip('buttons_token_size_lg', 'lg'),
          tokenChip('buttons_token_size_icon', 'icon'),
          tokenChip('buttons_token_size_icon_sm', 'icon-sm'),
        ],
        { gap: 1, wrap: true },
      ),
    ],
    { gap: 2, align: 'start', className: 'w-full' },
  );
  const buttonTokens = b.col('buttons_tokens', [buttonVariantTokens, buttonSizeTokens], {
    gap: 2,
    className: 'w-full',
  });
  const buttonSegment = b.row(
    'buttons_segment',
    [
      b.sub('buttons_segment_label', '分段按钮'),
      b.row(
        'buttons_segment_group',
        [
          b.button('buttons_segment_day', '日', {
            variant: 'secondary',
            size: 'sm',
            className: 'h-7 rounded-md px-3 text-xs shadow-xs',
          }),
          b.button('buttons_segment_week', '周', {
            variant: 'ghost',
            size: 'sm',
            className: 'h-7 rounded-md px-3 text-xs',
          }),
          b.button('buttons_segment_month', '月', {
            variant: 'ghost',
            size: 'sm',
            className: 'h-7 rounded-md px-3 text-xs',
          }),
        ],
        { gap: 1, className: 'inline-flex w-fit items-center rounded-lg border bg-muted/40 p-1' },
      ),
    ],
    { gap: 3, wrap: true, className: 'w-full' },
  );
  const buttonsCard = b.card(
    'buttons_card',
    [
      b.cardHeader('buttons', {
        title: '按钮与操作',
        tag: 'Button',
        description: '六种变体、五种尺寸，支持图标、加载与禁用状态。',
      }),
      b.col(
        'buttons_demo',
        [
          buttonVariants,
          buttonSizes,
          buttonStates,
          b.separator('buttons_sep'),
          buttonSegment,
          buttonTokens,
        ],
        { gap: 3, className: 'w-full' },
      ),
    ],
    { className: 'overflow-hidden md:col-span-2 lg:col-span-2' },
  );

  // ---- form controls ----
  const formEmail = b.push('Input', 'form_email', {
    label: '工作邮箱',
    type: 'email',
    placeholder: 'you@company.com',
    icon: 'mail',
    value: path('/ui/demoEmail'),
    className: 'w-full',
  });
  const formNotifications = b.row(
    'form_notifications',
    [
      b.col(
        'form_notifications_text',
        [
          b.text('form_notifications_title', '产品更新通知', 'small', {
            className: 'text-xs font-medium text-foreground',
          }),
          b.sub('form_notifications_desc', '每周一封，随时退订'),
        ],
        { gap: 1 },
      ),
      b.push('Switch', 'form_notifications_switch', {
        checked: path('/ui/notifications'),
        ariaLabel: '产品更新通知',
      }),
    ],
    { gap: 3, justify: 'between', className: 'w-full' },
  );
  const formAutoPublish = b.row(
    'form_auto_publish',
    [
      b.col(
        'form_auto_publish_text',
        [
          b.text('form_auto_publish_title', '自动发布模板', 'small', {
            className: 'text-xs font-medium text-foreground',
          }),
          b.sub('form_auto_publish_desc', '校验通过后直接推送到生产'),
        ],
        { gap: 1 },
      ),
      b.push('Switch', 'form_auto_publish_switch', {
        checked: path('/ui/autoPublish'),
        ariaLabel: '自动发布模板',
      }),
    ],
    { gap: 3, justify: 'between', className: 'w-full' },
  );
  const formRole = b.push('Select', 'form_role', {
    label: '你的角色',
    value: path('/ui/role'),
    options: path('/demo/roleOptions'),
    placeholder: '选择角色',
  });
  const formSeats = b.push('Slider', 'form_seats', {
    label: '团队规模',
    value: path('/ui/budget'),
    min: 10,
    max: 100,
    step: 1,
    showValue: true,
    unit: ' 人',
  });
  const formCard = b.card(
    'form_card',
    [
      b.cardHeader('form', {
        title: '表单控件',
        tag: 'Input · Switch · Select',
        description: '所有值都绑定到 /ui/*，改动会出现在实时调试器中。',
      }),
      b.col('form_demo', [formEmail, formNotifications, formAutoPublish], {
        gap: 4,
        className: 'w-full',
      }),
      b.separator('form_sep'),
      formRole,
      formSeats,
    ],
    { className: 'overflow-hidden md:col-span-2 lg:col-span-1' },
  );

  // ---- tabs ----
  const tabsOverviewLive = b.row(
    'tabs_overview_live',
    [
      b.col(
        'tabs_overview_live_text',
        [
          b.sub('tabs_overview_live_label', '当前数据模型值'),
          b.text('tabs_overview_live_value', path('/ui/tabDemo'), 'mono', {
            className: 'text-sm font-medium text-foreground',
          }),
        ],
        { gap: 1 },
      ),
      b.badge('tabs_overview_live_chip', 'setValue → writeData', {
        variant: 'outline',
        className: 'rounded-full px-2.5 py-0 font-mono text-[10px] font-normal text-muted-foreground',
      }),
    ],
    { gap: 3, wrap: true, justify: 'between', className: 'w-full rounded-lg border border-dashed px-3.5 py-2.5' },
  );
  const tabsOverview = b.col(
    'tabs_overview_body',
    [
      b.row(
        'tabs_overview_badges',
        [
          b.badge('tabs_badge_default', 'A2UI v1.0', {
            className: 'rounded-full px-2.5 font-mono text-[10px]',
          }),
          b.badge('tabs_badge_secondary', 'SSE 实时同步', {
            variant: 'secondary',
            className: 'rounded-full px-2.5 font-mono text-[10px]',
          }),
          b.badge('tabs_badge_success', '在线', {
            variant: 'success',
            dot: true,
            className: 'rounded-full px-2.5',
          }),
          b.badge('tabs_badge_outline', 'SQLite 模板', {
            variant: 'outline',
            className: 'rounded-full px-2.5 font-mono text-[10px]',
          }),
        ],
        { gap: 2, wrap: true },
      ),
      b.card(
        'tabs_overview_panel',
        [
          b.col(
            'tabs_overview_panel_inner',
            [
              b.text('tabs_overview_panel_title', '概览面板', 'small', {
                className: 'text-xs font-medium text-foreground',
              }),
              b.sub(
                'tabs_overview_panel_desc',
                '切换标签会通过 setValue 写回 /ui/tabDemo，在调试器的数据面板里可以实时看到改动。',
              ),
              b.col(
                'tabs_overview_meter',
                [
                  b.row(
                    'tabs_overview_meter_row',
                    [
                      b.sub('tabs_overview_meter_label', '模板校验覆盖率'),
                      b.text('tabs_overview_meter_value', '72%', 'mono', {
                        className: 'text-[11px] text-muted-foreground',
                      }),
                    ],
                    { gap: 2, justify: 'between', className: 'w-full' },
                  ),
                  b.push('Progress', 'tabs_overview_progress', {
                    value: 72,
                    className: 'h-1.5',
                  }),
                ],
                { gap: 2 },
              ),
            ],
            { gap: 3 },
          ),
        ],
        { padding: 'sm', className: 'w-full border-dashed bg-muted/30 shadow-none' },
      ),
      tabsOverviewLive,
    ],
    { gap: 3, className: 'w-full' },
  );
  const tabsAnalytics = b.col(
    'tabs_analytics_body',
    [
      b.push('AreaChart', 'tabs_analytics_chart', {
        data: path('/demo/charts/latency'),
        series: path('/demo/charts/latencySeries'),
        height: 190,
        showLegend: false,
      }),
      b.row(
        'tabs_analytics_stats',
        [
          b.badge('tabs_analytics_p50', 'P50 36ms', {
            variant: 'outline',
            className: 'rounded-full px-2.5 font-mono text-[10px] font-normal',
          }),
          b.badge('tabs_analytics_p95', 'P95 84ms', {
            variant: 'outline',
            className: 'rounded-full px-2.5 font-mono text-[10px] font-normal',
          }),
          b.badge('tabs_analytics_range', '最近 12 小时', {
            variant: 'secondary',
            className: 'rounded-full px-2.5 font-mono text-[10px] font-normal',
          }),
        ],
        { gap: 2, wrap: true },
      ),
    ],
    { gap: 3, className: 'w-full' },
  );
  const tabsSettings = b.col(
    'tabs_settings_body',
    [
      b.row(
        'tabs_two_factor',
        [
          b.col(
            'tabs_two_factor_text',
            [
              b.text('tabs_two_factor_title', '双因素认证', 'small', {
                className: 'text-xs font-medium text-foreground',
              }),
              b.sub('tabs_two_factor_desc', '登录时要求输入动态验证码'),
            ],
            { gap: 1 },
          ),
          b.push('Switch', 'tabs_two_factor_switch', {
            checked: path('/ui/twoFactor'),
            ariaLabel: '双因素认证',
          }),
        ],
        { gap: 3, justify: 'between', className: 'w-full' },
      ),
      b.row(
        'tabs_public_profile',
        [
          b.col(
            'tabs_public_profile_text',
            [
              b.text('tabs_public_profile_title', '公开个人主页', 'small', {
                className: 'text-xs font-medium text-foreground',
              }),
              b.sub('tabs_public_profile_desc', '在组件社区展示你的主题与模板'),
            ],
            { gap: 1 },
          ),
          b.push('Switch', 'tabs_public_profile_switch', {
            checked: path('/ui/publicProfile'),
            ariaLabel: '公开个人主页',
          }),
        ],
        { gap: 3, justify: 'between', className: 'w-full' },
      ),
      b.separator('tabs_settings_sep'),
      b.sub(
        'tabs_settings_hint',
        '两个开关分别绑定 /ui/twoFactor 与 /ui/publicProfile。',
      ),
    ],
    { gap: 4, className: 'w-full' },
  );
  const tabsDemo = b.push('Tabs', 'tabs_demo', {
    group: 'demo',
    value: path('/ui/tabDemo'),
    variant: 'pill',
    className: 'w-full',
    children: [
      'tabs_demo_list',
      'tabs_demo_overview',
      'tabs_demo_analytics',
      'tabs_demo_settings',
    ],
  });
  b.push('TabsList', 'tabs_demo_list', {
    group: 'demo',
    ariaLabel: '组件预览',
    className: 'h-auto w-full flex-wrap justify-start sm:w-fit',
    children: [
      'tabs_demo_trigger_overview',
      'tabs_demo_trigger_analytics',
      'tabs_demo_trigger_settings',
    ],
  });
  b.push('TabsTrigger', 'tabs_demo_trigger_overview', {
    group: 'demo',
    value: 'overview',
    label: '概览',
    icon: 'layout-dashboard',
  });
  b.push('TabsTrigger', 'tabs_demo_trigger_analytics', {
    group: 'demo',
    value: 'analytics',
    label: '分析',
    icon: 'chart-line',
  });
  b.push('TabsTrigger', 'tabs_demo_trigger_settings', {
    group: 'demo',
    value: 'settings',
    label: '设置',
    icon: 'settings',
  });
  b.push('TabsContent', 'tabs_demo_overview', {
    group: 'demo',
    value: 'overview',
    children: [tabsOverview],
  });
  b.push('TabsContent', 'tabs_demo_analytics', {
    group: 'demo',
    value: 'analytics',
    children: [tabsAnalytics],
  });
  b.push('TabsContent', 'tabs_demo_settings', {
    group: 'demo',
    value: 'settings',
    children: [tabsSettings],
  });
  const tabsCard = b.card(
    'tabs_card',
    [
      b.cardHeader('tabs', {
        title: '标签页',
        tag: 'Tabs',
        description: '当前标签页保存在 /ui/tabDemo，三个面板按需渲染。',
      }),
      tabsDemo,
    ],
    { className: 'overflow-hidden md:col-span-2 lg:col-span-2' },
  );

  // ---- feedback ----
  const feedbackCard = b.card(
    'feedback_card',
    [
      b.cardHeader('feedback', {
        title: '反馈提示',
        tag: 'Alert',
        description: '四种语义的提示条，自带图标与无障碍 role。',
      }),
      b.col(
        'feedback_alerts',
        [
          b.push('Alert', 'feedback_alert_info', {
            variant: 'info',
            title: 'A2UI 模板已热更新',
            description: '修订版本 r128 已在所有客户端生效，无需刷新页面。',
          }),
          b.push('Alert', 'feedback_alert_success', {
            variant: 'success',
            title: '动作已提交',
            description: 'add_todo 已写入 SQLite，并通过 SSE 广播到所有会话。',
          }),
          b.push('Alert', 'feedback_alert_warning', {
            variant: 'warning',
            title: '检测到未保存的草稿',
            description: '输入框中的待办内容尚未同步到服务器。',
          }),
          b.push('Alert', 'feedback_alert_destructive', {
            variant: 'destructive',
            title: '同步失败',
            description: '服务器开小差了，本地乐观更新已自动回滚。',
          }),
        ],
        { gap: 3, className: 'w-full' },
      ),
    ],
    { className: 'overflow-hidden md:col-span-1 lg:col-span-1' },
  );

  // ---- avatars, badges, kbd ----
  const socialCard = b.card(
    'social_card',
    [
      b.cardHeader('social', {
        title: '头像、徽章与快捷键',
        tag: 'Avatar · Badge · Kbd',
        description: '团队协作用到的轻量信息元素。',
      }),
      b.row(
        'social_avatars',
        [
          b.avatar('social_avatar_1', '林晚', { size: 'lg', status: 'online' }),
          b.avatar('social_avatar_2', '陈屿', { size: 'default', status: 'online' }),
          b.avatar('social_avatar_3', '苏禾', { size: 'sm', status: 'away' }),
          b.avatar('social_avatar_4', '周野', { size: 'sm', status: 'busy' }),
          b.avatar('social_avatar_5', '吴未', { size: 'sm' }),
        ],
        { gap: 3, className: 'pt-1' },
      ),
      b.row(
        'social_badges',
        [
          b.badge('social_badge_default', '新功能', {
            className: 'rounded-full px-2.5 font-mono text-[10px]',
          }),
          b.badge('social_badge_secondary', 'Beta', {
            variant: 'secondary',
            className: 'rounded-full px-2.5 font-mono text-[10px]',
          }),
          b.badge('social_badge_outline', 'v1.0.0', {
            variant: 'outline',
            className: 'rounded-full px-2.5 font-mono text-[10px]',
          }),
          b.badge('social_badge_success', '运行中', {
            variant: 'success',
            dot: true,
            className: 'rounded-full px-2.5',
          }),
          b.badge('social_badge_destructive', '已弃用', {
            variant: 'destructive',
            className: 'rounded-full px-2.5',
          }),
        ],
        { gap: 2, wrap: true },
      ),
      b.row(
        'social_presence',
        [
          b.sub('social_presence_lead', '状态点'),
          b.row(
            'social_presence_items',
            [
              b.row(
                'social_presence_online',
                [
                  b.dot('social_presence_online_dot', 'size-2 rounded-full bg-emerald-500'),
                  b.sub('social_presence_online_label', '在线'),
                ],
                { gap: 2 },
              ),
              b.row(
                'social_presence_away',
                [
                  b.dot('social_presence_away_dot', 'size-2 rounded-full bg-amber-500'),
                  b.sub('social_presence_away_label', '离开'),
                ],
                { gap: 2 },
              ),
              b.row(
                'social_presence_busy',
                [
                  b.dot('social_presence_busy_dot', 'size-2 rounded-full bg-rose-500'),
                  b.sub('social_presence_busy_label', '忙碌'),
                ],
                { gap: 2 },
              ),
            ],
            { gap: 3, wrap: true },
          ),
        ],
        { gap: 2, wrap: true, className: 'w-full' },
      ),
      b.separator('social_sep'),
      b.col(
        'social_shortcuts',
        [
          b.row(
            'social_shortcut_palette',
            [
              b.sub('social_shortcut_palette_label', '打开命令面板'),
              b.row(
                'social_shortcut_palette_keys',
                [b.kbd('social_kbd_cmd', '⌘'), b.kbd('social_kbd_k', 'K')],
                { gap: 1 },
              ),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.row(
            'social_shortcut_debug',
            [
              b.sub('social_shortcut_debug_label', '打开实时调试器'),
              b.row(
                'social_shortcut_debug_keys',
                [b.kbd('social_kbd_alt', 'Alt'), b.kbd('social_kbd_d', 'D')],
                { gap: 1 },
              ),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.row(
            'social_shortcut_esc',
            [
              b.sub('social_shortcut_esc_label', '关闭弹层与面板'),
              b.row(
                'social_shortcut_esc_keys',
                [b.kbd('social_kbd_esc', 'Esc')],
                { gap: 1 },
              ),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
        ],
        { gap: 3, className: 'w-full' },
      ),
      b.row(
        'social_note',
        [
          b.icon('social_note_icon', 'info', {
            className: 'mt-0.5 size-3.5 shrink-0 text-muted-foreground',
          }),
          b.sub(
            'social_note_text',
            '头像由姓名确定性生成渐变，状态支持 online / away / busy，可绑定实时数据。',
            { className: 'text-[11px] leading-relaxed' },
          ),
        ],
        { gap: 2, align: 'start', className: 'w-full rounded-lg border border-dashed bg-muted/25 px-3 py-2.5' },
      ),
    ],
    { className: 'overflow-hidden md:col-span-1 lg:col-span-1' },
  );

  // ---- links & typography ----
  const linksCard = b.card(
    'links_card',
    [
      b.cardHeader('links', {
        title: '链接与排版',
        tag: 'Link · Text',
        description: '文字层级与行内链接的默认节奏。',
      }),
      b.col(
        'links_list',
        [
          b.link('links_link_doc', '阅读 A2UI 协议文档', '#protocol', {
            variant: 'link',
            iconRight: 'arrow-right',
          }),
          b.link('links_link_github', '查看 GitHub 仓库', 'https://github.com/cherishtong/wv-web-a2ui', {
            variant: 'muted',
            icon: 'github',
            external: true,
          }),
          b.link('links_link_blocks', '查看区块模板', '#blocks', {
            variant: 'footer',
            icon: 'blocks',
          }),
        ],
        { gap: 3 },
      ),
      b.separator('links_sep'),
      b.col(
        'links_type',
        [
          b.eyebrow('links_type_eyebrow', 'EYEBROW · 标签'),
          b.text('links_type_h4', '四级标题 Heading 4', 'h4'),
          b.text('links_type_body', '正文：组件目录由严格 Zod Schema 约束，每个属性都有明确类型。'),
          b.text(
            'links_type_muted',
            '辅助文字：模板在 seed 阶段完成校验，任何未知属性都会拒绝启动。',
            'muted',
          ),
          b.text('links_type_mono', 'mono · /api/pages/todos', 'mono', {
            className: 'text-muted-foreground',
          }),
        ],
        { gap: 2 },
      ),
    ],
    { className: 'overflow-hidden md:col-span-1 lg:col-span-1' },
  );

  // ---- empty state ----
  const emptyCard = b.card(
    'empty_card',
    [
      b.cardHeader('empty', {
        title: '空状态与加载',
        tag: 'EmptyState',
        description: '列表为空时的占位提示与加载指示器。',
      }),
      b.push('EmptyState', 'empty_demo', {
        icon: 'bell',
        title: '暂无新通知',
        description: '当有新的模板版本或协作邀请时，会出现在这里。',
      }),
      b.row(
        'empty_actions',
        [
          b.button('empty_refresh', '刷新', { variant: 'outline', size: 'sm', icon: 'refresh-cw' }),
          b.button('empty_view_all', '查看全部', {
            variant: 'ghost',
            size: 'sm',
            iconRight: 'arrow-right',
          }),
        ],
        { gap: 2, justify: 'center' },
      ),
      b.row(
        'empty_loading',
        [
          b.push('Spinner', 'empty_spinner', { className: 'size-4' }),
          b.sub('empty_loading_text', '正在同步模板快照…'),
        ],
        { gap: 2, justify: 'center' },
      ),
    ],
    { className: 'overflow-hidden md:col-span-1 lg:col-span-1' },
  );

  const bento = b.grid(
    'components_bento',
    [buttonsCard, formCard, tabsCard, feedbackCard, socialCard, linksCard, emptyCard],
    {
      cols: 1,
      mdCols: 2,
      lgCols: 3,
      gap: 4,
      className: 'w-full',
    },
  );

  return b.col('components_section', [header, bento], {
    gap: 10,
    anchor: 'components',
    className: 'relative mx-auto w-full max-w-7xl border-t border-border/60 px-4 py-20 sm:px-6 lg:py-28',
  });
}
