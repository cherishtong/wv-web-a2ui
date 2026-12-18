import {
  addTodoAction,
  deleteTodoAction,
  path,
  setTodoDoneAction,
  type TemplateBuilder,
} from '../builder';

/** Live dashboard preview: browser chrome, sidebar, stats, charts, live todos, table. */
export function buildDashboard(b: TemplateBuilder): string {
  // ---- window chrome ----
  const dots = b.row(
    'dash_dots',
    [
      b.dot('dash_dot_r', 'size-2.5 rounded-full bg-rose-400/90'),
      b.dot('dash_dot_y', 'size-2.5 rounded-full bg-amber-400/90'),
      b.dot('dash_dot_g', 'size-2.5 rounded-full bg-emerald-400/90'),
    ],
    { gap: 2, className: 'flex items-center' },
  );
  const url = b.row(
    'dash_url',
    [
      b.icon('dash_url_lock', 'lock', { className: 'size-3 text-muted-foreground' }),
      b.text('dash_url_text', 'app.a2ui.dev/todos', 'mono', {
        className: 'text-[11px] text-muted-foreground',
      }),
    ],
    {
      gap: 2,
      className:
        'mx-auto hidden h-6 items-center rounded-md border border-border/60 bg-background/70 px-2.5 sm:flex',
    },
  );
  const chrome = b.row(
    'dash_chrome',
    [dots, url, b.kbd('dash_chrome_kbd', '⌘ K', { className: 'hidden sm:inline-flex' })],
    {
      gap: 2,
      justify: 'between',
      className: 'h-10 w-full shrink-0 border-b border-border/70 bg-muted/50 px-4',
    },
  );

  // ---- sidebar ----
  const logo = b.tile(
    'dash_logo',
    'layout-dashboard',
    'flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs',
  );
  const brand = b.row(
    'dash_brand',
    [
      logo,
      b.col(
        'dash_brand_text',
        [
          b.text('dash_brand_name', 'a2ui/ui', 'h4', {
            className: 'text-sm leading-none font-semibold tracking-tight',
          }),
          b.sub('dash_brand_env', '工作区 · 生产环境', { className: 'text-[11px]' }),
        ],
        { gap: 1 },
      ),
    ],
    { gap: 3 },
  );

  const workspace = b.row(
    'dash_workspace',
    [
      b.icon('dash_workspace_icon', 'layers', {
        className: 'size-4 shrink-0 text-muted-foreground',
      }),
      b.col(
        'dash_workspace_text',
        [
          b.text('dash_workspace_name', 'Acme Studio', 'small', {
            className: 'text-xs leading-none font-medium',
          }),
          b.sub('dash_workspace_plan', 'Pro 方案', { className: 'text-[10px]' }),
        ],
        { gap: 1, className: 'min-w-0 flex-1' },
      ),
      b.icon('dash_workspace_chevron', 'chevron-down', {
        className: 'size-3.5 shrink-0 text-muted-foreground',
      }),
    ],
    {
      gap: 2,
      className:
        'w-full rounded-lg border border-border/70 bg-background/70 px-2.5 py-2 shadow-xs',
    },
  );

  const navEntries: Array<[string, string, string, boolean]> = [
    ['dashboard', '仪表盘', 'layout-dashboard', true],
    ['todos', '待办事项', 'list-todo', false],
    ['components', '组件目录', 'blocks', false],
    ['tables', '数据表格', 'table-2', false],
    ['charts', '图表分析', 'chart-line', false],
    ['themes', '主题工坊', 'palette', false],
    ['settings', '设置', 'settings', false],
  ];
  const navItems = navEntries.map(([key, label, icon, active]) => {
    const iconId = b.icon(`dash_nav_${key}_icon`, icon, {
      className: active ? 'size-4 shrink-0 text-foreground' : 'size-4 shrink-0 text-muted-foreground',
    });
    const labelId = b.text(`dash_nav_${key}_label`, label, 'body', {
      className: 'text-sm leading-none',
    });
    return b.row(`dash_nav_${key}`, [iconId, labelId], {
      gap: 3,
      className: active
        ? 'w-full rounded-lg bg-accent px-2.5 py-2 font-medium text-accent-foreground shadow-xs'
        : 'w-full rounded-lg px-2.5 py-2 text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground',
    });
  });

  const recentEntries: Array<[string, string, string]> = [
    ['runtime', 'A2UI Surface Runtime', 'bg-violet-500'],
    ['theme', 'Theme Studio 主题工坊', 'bg-sky-500'],
    ['table', 'Data Table 数据表格', 'bg-emerald-500'],
  ];
  const recents = recentEntries.map(([key, label, color]) => {
    const dotId = b.dot(`dash_recent_${key}_dot`, `size-2 shrink-0 rounded-full ${color}`);
    const textId = b.text(`dash_recent_${key}_text`, label, 'small', {
      className: 'truncate text-xs text-muted-foreground',
    });
    return b.row(`dash_recent_${key}`, [dotId, textId], { gap: 3, className: 'px-2.5 py-1.5' });
  });

  const usageCard = b.card(
    'dash_usage',
    [
      b.row(
        'dash_usage_head',
        [
          b.text('dash_usage_title', '本月用量', 'small', {
            className: 'text-xs font-medium text-foreground',
          }),
          b.badge('dash_usage_plan', 'Pro', {
            variant: 'secondary',
            className: 'rounded-full px-2 py-0 text-[10px]',
          }),
        ],
        { gap: 2, justify: 'between', className: 'w-full' },
      ),
      b.col(
        'dash_usage_meter',
        [
          b.row(
            'dash_usage_meter_row',
            [
              b.sub('dash_usage_meter_label', '模板消息'),
              b.text('dash_usage_meter_value', '7,240 / 10,000', 'mono', {
                className: 'text-[11px] text-muted-foreground',
              }),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.push('Progress', 'dash_usage_progress', { value: 72, className: 'h-1.5' }),
        ],
        { gap: 2 },
      ),
      b.link('dash_usage_upgrade', '升级套餐', '#blocks', {
        variant: 'muted',
        iconRight: 'arrow-right',
        className: 'text-xs font-medium text-foreground',
      }),
    ],
    { padding: 'sm', className: 'mt-auto border-border/70 bg-background/70 shadow-xs' },
  );

  const sidebar = b.col(
    'dash_sidebar',
    [
      brand,
      b.separator('dash_sidebar_sep1'),
      workspace,
      b.eyebrow('dash_nav_label', '工作台', { className: 'px-2 text-[10px]' }),
      b.col('dash_nav', navItems, { gap: 1, className: 'w-full' }),
      b.separator('dash_sidebar_sep2'),
      b.eyebrow('dash_recent_label', '最近项目', { className: 'px-2 text-[10px]' }),
      b.col('dash_recent', recents, { gap: 1, className: 'w-full' }),
      usageCard,
    ],
    {
      gap: 4,
      className: 'hidden border-r border-border/60 bg-muted/25 p-4 lg:flex',
    },
  );

  // ---- main: top bar ----
  const topbar = b.row(
    'dash_topbar',
    [
      b.col(
        'dash_topbar_title',
        [
          b.eyebrow('dash_topbar_eyebrow', 'OVERVIEW · 实时总览'),
          b.text('dash_topbar_heading', '待办与模板运行状态', 'h2', {
            className: 'text-xl font-semibold tracking-tight sm:text-2xl',
          }),
        ],
        { gap: 1 },
      ),
      b.row(
        'dash_topbar_actions',
        [
          b.badge('dash_topbar_live', '实时同步', {
            variant: 'success',
            dot: true,
            className: 'rounded-full px-2.5 py-1',
          }),
          b.button('dash_topbar_range', '近 14 天', {
            variant: 'outline',
            size: 'sm',
            icon: 'calendar',
          }),
          b.button('dash_topbar_new', '新建项目', { size: 'sm', icon: 'plus' }),
        ],
        { gap: 2, wrap: true },
      ),
    ],
    { gap: 3, wrap: true, justify: 'between', className: 'w-full' },
  );

  // ---- stats ----
  const stats = [
    {
      id: 'users',
      label: '活跃用户',
      value: '12,480',
      delta: '+18.2%',
      trend: 'up',
      hint: '较上周同期',
      icon: 'users',
      tone: 'violet',
      spark: '/demo/spark/users',
    },
    {
      id: 'connections',
      label: '实时连接',
      value: '3,214',
      delta: '+6.4%',
      trend: 'up',
      hint: '当前在线会话',
      icon: 'wifi',
      tone: 'sky',
      spark: '/demo/spark/connections',
    },
    {
      id: 'sync',
      label: '同步成功率',
      value: '99.8%',
      delta: '+0.3%',
      trend: 'up',
      hint: '过去 24 小时',
      icon: 'shield-check',
      tone: 'emerald',
      spark: '/demo/spark/sync',
    },
    {
      id: 'rules',
      label: '模板规则',
      value: '128',
      delta: '+12.1%',
      trend: 'up',
      hint: '本周新增 12 条规则',
      icon: 'workflow',
      tone: 'amber',
      spark: '/demo/spark/rules',
    },
  ].map((card) =>
    b.push('StatCard', `dash_stat_${card.id}`, {
      label: card.label,
      value: card.value,
      delta: card.delta,
      trend: card.trend,
      hint: card.hint,
      icon: card.icon,
      tone: card.tone,
      spark: path(card.spark),
    }),
  );
  const statsGrid = b.grid('dash_stats', stats, {
    cols: 1,
    smCols: 2,
    lgCols: 4,
    gap: 4,
    className: 'w-full',
  });

  // ---- charts row ----
  const trafficCard = b.card(
    'dash_traffic_card',
    [
      b.row(
        'dash_traffic_head',
        [
          b.col(
            'dash_traffic_head_text',
            [
              b.row(
                'dash_traffic_title_row',
                [
                  b.text('dash_traffic_title', '流量趋势', 'h3', {
                    className: 'text-base font-semibold tracking-tight',
                  }),
                  b.badge('dash_traffic_range', '14 天', {
                    variant: 'secondary',
                    className: 'rounded-full px-2 py-0 text-[10px]',
                  }),
                ],
                { gap: 2 },
              ),
              b.sub('dash_traffic_sub', '页面浏览与交互事件的每日走势'),
            ],
            { gap: 1 },
          ),
          b.row(
            'dash_traffic_actions',
            [
              b.badge('dash_traffic_live', '实时', {
                variant: 'success',
                dot: true,
                className: 'rounded-full',
              }),
              b.button('dash_traffic_more', undefined, {
                variant: 'ghost',
                size: 'icon-sm',
                icon: 'more-horizontal',
                title: '更多操作',
              }),
            ],
            { gap: 2 },
          ),
        ],
        { gap: 2, wrap: true, align: 'start', justify: 'between', className: 'w-full' },
      ),
      b.push('AreaChart', 'dash_traffic_chart', {
        data: path('/demo/charts/traffic'),
        series: path('/demo/charts/trafficSeries'),
        height: 260,
      }),
    ],
    { className: 'overflow-hidden lg:col-span-2' },
  );

  const sourcesCard = b.card(
    'dash_sources_card',
    [
      b.col(
        'dash_sources_head',
        [
          b.text('dash_sources_title', '流量来源', 'h3', {
            className: 'text-base font-semibold tracking-tight',
          }),
          b.sub('dash_sources_sub', '按渠道划分的访问占比'),
        ],
        { gap: 1 },
      ),
      b.push('DonutChart', 'dash_sources_chart', {
        data: path('/demo/charts/sources'),
        centerLabel: '总访问',
        centerValue: '24.8k',
        size: 164,
      }),
    ],
    { className: 'overflow-hidden' },
  );

  const chartsRow = b.grid('dash_charts_row', [trafficCard, sourcesCard], {
    cols: 1,
    lgCols: 3,
    gap: 4,
    className: 'w-full',
  });

  // ---- ops row: live todos + activity feed ----
  const todoCard = b.card(
    'dash_todo_card',
    [
      b.row(
        'dash_todo_head',
        [
          b.col(
            'dash_todo_head_text',
            [
              b.row(
                'dash_todo_title_row',
                [
                  b.text('dash_todo_heading', path('/heading'), 'h3', {
                    className: 'text-base font-semibold tracking-tight',
                  }),
                  b.badge('dash_todo_live', 'A2UI Live', {
                    variant: 'secondary',
                    className: 'rounded-full px-2 py-0 font-mono text-[10px]',
                  }),
                ],
                { gap: 2 },
              ),
              b.sub('dash_todo_sub', '由 SQLite 模板实时驱动 · 乐观更新，失败自动回滚'),
            ],
            { gap: 1 },
          ),
          b.row(
            'dash_todo_keys',
            [b.kbd('dash_todo_kbd_alt', 'Alt'), b.kbd('dash_todo_kbd_d', 'D')],
            { gap: 1 },
          ),
        ],
        { gap: 2, wrap: true, justify: 'between', className: 'w-full' },
      ),
      b.row('composer_row', ['todo_input', 'add_button'], {
        gap: 2,
        align: 'stretch',
        className: 'w-full',
      }),
      b.push('List', 'todos_list', {
        className: 'gap-0.5 py-0.5',
        children: { componentId: 'todo_row', path: '/todos' },
        empty: 'empty_state',
      }),
      b.row(
        'dash_todo_footer',
        [
          b.sub('dash_todo_footer_hint', '回车快速添加 · 点击复选框切换完成'),
          b.row(
            'dash_todo_footer_keys',
            [b.kbd('dash_todo_footer_kbd', 'Enter'), b.sub('dash_todo_footer_key_label', '添加')],
            { gap: 2 },
          ),
        ],
        { gap: 2, wrap: true, justify: 'between', className: 'w-full pt-1' },
      ),
    ],
    { className: 'overflow-hidden lg:col-span-2' },
  );

  // Todo templates (ids kept stable for the live debugger + E2E tests).
  b.push('Input', 'todo_input', {
    className: 'flex-1',
    value: path('/newTodo'),
    placeholder: '添加一条待办事项…',
    submitAction: addTodoAction,
  });
  b.push('Button', 'add_button', {
    label: '添加',
    icon: 'plus',
    action: addTodoAction,
    title: '添加待办',
    className: 'shrink-0',
  });
  b.row(
    'todo_row',
    ['todo_check', 'todo_title', 'delete_button'],
    {
      gap: 3,
      className:
        'group -mx-2 rounded-lg px-2 py-2.5 transition-colors duration-150 hover:bg-accent/60',
    },
  );
  b.push('Checkbox', 'todo_check', {
    checked: path('done'),
    label: '切换待办完成状态',
    action: setTodoDoneAction,
  });
  b.text('todo_title', path('title'), 'body', {
    strike: path('done'),
    className: 'flex-1 break-words',
  });
  b.button('delete_button', undefined, {
    variant: 'ghost',
    size: 'icon',
    icon: 'trash-2',
    title: '删除待办',
    action: deleteTodoAction,
    className:
      'shrink-0 text-muted-foreground opacity-100 transition-[opacity,color,background-color] duration-150 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 dark:hover:bg-destructive/20',
  });
  b.push('EmptyState', 'empty_state', {
    icon: 'list-todo',
    title: '还没有待办',
    description: '在上方输入框写下第一件要做的事，按回车即可添加。',
  });

  const activityEntries: Array<[string, string, string, string, 'online' | 'away' | 'busy' | undefined]> =
    [
      ['lin', '林晚', '更新了「主题工坊」的配色令牌', '2 分钟前', 'online'],
      ['chen', '陈屿', '提交了 12 个组件模板到 SQLite', '18 分钟前', 'online'],
      ['su', '苏禾', '调整了流量趋势图表的数据范围', '1 小时前', 'away'],
      ['zhou', '周野', '通过了 A2UI Schema 严格校验', '3 小时前', 'busy'],
      ['wu', '吴未', '创建了新的页面路由 /todos', '昨天', undefined],
    ];
  const activityItems = activityEntries.map(([key, name, action, time, status]) => {
    const avatar = b.avatar(`dash_activity_${key}_avatar`, name, {
      size: 'sm',
      ...(status ? { status } : {}),
    });
    const meta = b.row(
      `dash_activity_${key}_meta`,
      [
        b.text(`dash_activity_${key}_name`, name, 'small', {
          className: 'text-xs font-medium text-foreground',
        }),
        b.sub(`dash_activity_${key}_time`, time, { className: 'text-[11px]' }),
      ],
      { gap: 2 },
    );
    const body = b.text(`dash_activity_${key}_action`, action, 'small', {
      className: 'text-xs leading-relaxed text-muted-foreground',
    });
    return b.row(
      `dash_activity_${key}`,
      [
        avatar,
        b.col(`dash_activity_${key}_content`, [meta, body], {
          gap: 1,
          className: 'min-w-0 flex-1',
        }),
      ],
      {
        gap: 3,
        align: 'start',
        className: 'w-full rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/50',
      },
    );
  });

  const activityCard = b.card(
    'dash_activity_card',
    [
      b.col(
        'dash_activity_head',
        [
          b.row(
            'dash_activity_title_row',
            [
              b.text('dash_activity_title', '团队动态', 'h3', {
                className: 'text-base font-semibold tracking-tight',
              }),
              b.badge('dash_activity_live', 'Live', {
                variant: 'outline',
                dot: true,
                className: 'rounded-full px-2 py-0 font-mono text-[10px] font-normal',
              }),
            ],
            { gap: 2, justify: 'between', className: 'w-full' },
          ),
          b.sub('dash_activity_sub', '实时协作与模板变更'),
        ],
        { gap: 1 },
      ),
      b.col('dash_activity_feed', activityItems, { gap: 0, className: 'w-full' }),
      b.separator('dash_activity_sep'),
      b.row(
        'dash_activity_footer',
        [
          b.sub('dash_activity_footer_text', '共 4 位成员在线'),
          b.link('dash_activity_footer_link', '查看全部动态', '#protocol', {
            variant: 'muted',
            iconRight: 'arrow-right',
            className: 'text-xs',
          }),
        ],
        { gap: 2, justify: 'between', className: 'w-full' },
      ),
    ],
    { className: 'overflow-hidden' },
  );

  const opsRow = b.grid('dash_ops_row', [todoCard, activityCard], {
    cols: 1,
    lgCols: 3,
    gap: 4,
    className: 'w-full',
  });

  // ---- bottom row: projects table + regions ----
  const projectsCard = b.card(
    'dash_projects_card',
    [
      b.row(
        'dash_projects_head',
        [
          b.col(
            'dash_projects_head_text',
            [
              b.text('dash_projects_title', '活跃项目', 'h3', {
                className: 'text-base font-semibold tracking-tight',
              }),
              b.sub('dash_projects_sub', '最近更新的模板与运行任务'),
            ],
            { gap: 1 },
          ),
          b.row(
            'dash_projects_actions',
            [
              b.button('dash_projects_filter', '筛选', {
                variant: 'outline',
                size: 'sm',
                icon: 'filter',
                title: '筛选项目',
              }),
              b.button('dash_projects_more', undefined, {
                variant: 'ghost',
                size: 'icon-sm',
                icon: 'more-horizontal',
                title: '更多操作',
              }),
            ],
            { gap: 2 },
          ),
        ],
        { gap: 2, wrap: true, justify: 'between', className: 'w-full' },
      ),
      b.push('DataTable', 'dash_projects_table', {
        columns: path('/demo/tableColumns'),
        rows: path('/demo/tableRows'),
        emptyText: '暂无项目',
      }),
    ],
    { className: 'overflow-hidden lg:col-span-2' },
  );

  const regionEntries: Array<[string, string, string, string, string]> = [
    ['0', '华东', '4,742', '38', 'bg-violet-500'],
    ['1', '华南', '3,245', '26', 'bg-sky-500'],
    ['2', '华北', '2,621', '21', 'bg-emerald-500'],
    ['3', '西南', '1,872', '15', 'bg-amber-500'],
  ];
  const regions = regionEntries.map(([key, name, value, share, color]) =>
    b.col(
      `dash_region_${key}`,
      [
        b.row(
          `dash_region_${key}_row`,
          [
            b.row(
              `dash_region_${key}_name_row`,
              [
                b.dot(`dash_region_${key}_dot`, `size-2 shrink-0 rounded-full ${color}`),
                b.text(`dash_region_${key}_name`, name, 'small', {
                  className: 'text-xs font-medium text-foreground',
                }),
              ],
              { gap: 2 },
            ),
            b.text(`dash_region_${key}_value`, value, 'mono', {
              className: 'text-[11px] text-muted-foreground',
            }),
          ],
          { gap: 2, justify: 'between', className: 'w-full' },
        ),
        b.push('Progress', `dash_region_${key}_progress`, {
          value: path(`/demo/regions/${key}/share`),
          className: 'h-1.5',
          indicatorClassName: color,
        }),
      ],
      { gap: 2, className: 'w-full' },
    ),
  );

  const regionsCard = b.card(
    'dash_regions_card',
    [
      b.col(
        'dash_regions_head',
        [
          b.text('dash_regions_title', '地区分布', 'h3', {
            className: 'text-base font-semibold tracking-tight',
          }),
          b.sub('dash_regions_sub', '按近 14 天访问量计算'),
        ],
        { gap: 1 },
      ),
      b.col('dash_regions_list', regions, { gap: 3, className: 'w-full' }),
      b.separator('dash_regions_sep'),
      b.row(
        'dash_regions_footer',
        [
          b.sub('dash_regions_footer_label', '平均会话时长'),
          b.text('dash_regions_footer_value', '4 分 32 秒', 'small', {
            className: 'text-xs font-medium text-foreground',
          }),
        ],
        { gap: 2, justify: 'between', className: 'w-full' },
      ),
    ],
    { className: 'overflow-hidden' },
  );

  const bottomRow = b.grid('dash_bottom_row', [projectsCard, regionsCard], {
    cols: 1,
    lgCols: 3,
    gap: 4,
    className: 'w-full',
  });

  const main = b.col(
    'dash_main',
    [topbar, statsGrid, chartsRow, opsRow, bottomRow],
    { gap: 5, className: 'min-w-0 p-4 sm:p-6 lg:col-span-4' },
  );

  const body = b.grid('dash_body', [sidebar, main], {
    cols: 1,
    lgCols: 5,
    gap: 0,
    className: 'w-full bg-background',
  });

  const frame = b.card('dash_frame', [chrome, body], {
    padding: 'none',
    className:
      'mx-auto w-full max-w-6xl overflow-hidden rounded-2xl border-border/70 shadow-2xl shadow-black/[0.07] dark:shadow-black/40',
  });

  return b.col('dashboard_section', [frame], {
    gap: 0,
    className: 'relative mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6 lg:pb-28',
  });
}
