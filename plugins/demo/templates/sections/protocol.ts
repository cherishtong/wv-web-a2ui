import { path, type TemplateBuilder } from '../builder';

/** Open protocol section: feature list, code tabs and FAQ accordion. */
export function buildProtocol(b: TemplateBuilder): string {
  const featureEntries: Array<[string, string, string, string]> = [
    [
      'templates',
      '模板即数据',
      '整棵组件树以 JSON 存入 SQLite，seed 阶段逐个节点做严格 Zod 校验。',
      'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    ],
    [
      'sse',
      'SSE 实时同步',
      '单调递增 seq + 断线重放，发现序号缺口时自动重新拉取快照。',
      'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    ],
    [
      'optimistic',
      '乐观更新与回滚',
      '动作先在本地生效，失败时逆序回放补丁并弹出 toast 提示。',
      'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    ],
    [
      'catalog',
      '渐进增强的组件目录',
      '从 Button 到 BarChart，全部是可替换、可扩展的通用原语。',
      'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    ],
  ];
  const features = featureEntries.map(([key, title, desc, tileClass]) => {
    const tileId = b.tile(
      `protocol_feature_${key}_tile`,
      key === 'templates'
        ? 'database'
        : key === 'sse'
          ? 'radio'
          : key === 'optimistic'
            ? 'rotate-cw'
            : 'blocks',
      `flex size-8 shrink-0 items-center justify-center rounded-lg ${tileClass}`,
    );
    const textCol = b.col(
      `protocol_feature_${key}_text`,
      [
        b.text(`protocol_feature_${key}_title`, title, 'small', {
          className: 'text-xs font-medium text-foreground',
        }),
        b.sub(`protocol_feature_${key}_desc`, desc),
      ],
      { gap: 1, className: 'min-w-0 flex-1' },
    );
    return b.row(`protocol_feature_${key}`, [tileId, textCol], {
      gap: 3,
      align: 'start',
      className: 'w-full',
    });
  });

  const leftColumn = b.col(
    'protocol_left',
    [
      b.eyebrow('protocol_eyebrow', 'PROTOCOL · 开放协议', { className: 'text-primary/70' }),
      b.text('protocol_title', 'Open Source.\nOpen Code.', 'h2', {
        className:
          'whitespace-pre-line bg-gradient-to-b from-foreground to-foreground/55 bg-clip-text text-3xl font-semibold tracking-tighter text-transparent text-balance sm:text-4xl lg:text-5xl',
      }),
      b.text(
        'protocol_lead',
        '开放，也开放每一行代码。A2UI v1.0 用极简的消息格式描述界面：组件树、数据模型与动作意图。没有私有运行时，也没有黑盒 DSL。',
        'lead',
        { className: 'max-w-xl text-base' },
      ),
      b.col('protocol_features', features, { gap: 4, className: 'w-full pt-1' }),
      b.row(
        'protocol_links',
        [
          b.link('protocol_link_docs', '阅读协议文档', '#protocol', {
            variant: 'outline',
            icon: 'book-open',
            className: 'rounded-xl bg-background/70',
          }),
          b.link('protocol_link_github', 'GitHub 仓库', 'https://github.com/cherishtong/wv-web-a2ui', {
            variant: 'ghost',
            icon: 'github',
            external: true,
            className: 'rounded-xl',
          }),
        ],
        { gap: 2, wrap: true, className: 'w-full' },
      ),
      b.push('Alert', 'protocol_alert', {
        variant: 'success',
        title: '可验证的模板契约',
        description:
          'validateComponentNode 会校验每个模板节点，任何未知属性都会在启动阶段被拒绝。',
      }),
    ],
    { gap: 5, className: 'min-w-0' },
  );

  const codeTabs = b.push('Tabs', 'protocol_tabs', {
    group: 'code',
    value: path('/ui/codeTab'),
    variant: 'line',
    className: 'w-full',
    children: [
      'protocol_tab_list',
      'protocol_tab_template',
      'protocol_tab_action',
      'protocol_tab_stream',
    ],
  });
  const tabList = b.push('TabsList', 'protocol_tab_list', {
    group: 'code',
    variant: 'line',
    ariaLabel: '协议示例',
    className: 'w-full justify-start',
    children: [
      'protocol_tab_trigger_template',
      'protocol_tab_trigger_action',
      'protocol_tab_trigger_stream',
    ],
  });
  const triggerTemplate = b.push('TabsTrigger', 'protocol_tab_trigger_template', {
    group: 'code',
    variant: 'line',
    value: 'template',
    label: 'template.ts',
    icon: 'file-code-2',
  });
  const triggerAction = b.push('TabsTrigger', 'protocol_tab_trigger_action', {
    group: 'code',
    variant: 'line',
    value: 'action',
    label: 'action.ts',
    icon: 'zap',
  });
  const triggerStream = b.push('TabsTrigger', 'protocol_tab_trigger_stream', {
    group: 'code',
    variant: 'line',
    value: 'stream',
    label: 'stream.ts',
    icon: 'radio',
  });
  const contentTemplate = b.push('TabsContent', 'protocol_tab_template', {
    group: 'code',
    value: 'template',
    children: ['protocol_code_template'],
  });
  const contentAction = b.push('TabsContent', 'protocol_tab_action', {
    group: 'code',
    value: 'action',
    children: ['protocol_code_action'],
  });
  const contentStream = b.push('TabsContent', 'protocol_tab_stream', {
    group: 'code',
    value: 'stream',
    children: ['protocol_code_stream'],
  });
  b.push('CodeBlock', 'protocol_code_template', {
    code: path('/demo/code/template'),
    filename: 'server/templates/todo.ts',
    language: 'json',
    lineNumbers: true,
    maxHeight: 420,
  });
  b.push('CodeBlock', 'protocol_code_action', {
    code: path('/demo/code/action'),
    filename: 'src/a2ui/intents.ts',
    language: 'ts',
    lineNumbers: true,
    maxHeight: 420,
  });
  b.push('CodeBlock', 'protocol_code_stream', {
    code: path('/demo/code/stream'),
    filename: 'server/runtime/hub.ts',
    language: 'ts',
    lineNumbers: true,
    maxHeight: 420,
  });

  const codeCard = b.card(
    'protocol_code_card',
    [
      b.row(
        'protocol_code_head',
        [
          b.col(
            'protocol_code_head_text',
            [
              b.text('protocol_code_title', '协议在行动', 'h3', {
                className: 'text-base font-semibold tracking-tight',
              }),
              b.sub('protocol_code_sub', '同一份模板，三种视角：结构、意图与同步。'),
            ],
            { gap: 1 },
          ),
          b.badge('protocol_code_tag', 'a2ui v1.0', {
            variant: 'outline',
            className: 'rounded-full px-2 py-0 font-mono text-[10px] font-normal',
          }),
        ],
        { gap: 2, wrap: true, align: 'start', justify: 'between', className: 'w-full' },
      ),
      codeTabs,
    ],
    { className: 'overflow-hidden' },
  );
  // Register tab internals after the root/card nodes for readability.
  void [tabList, triggerTemplate, triggerAction, triggerStream];
  void [contentTemplate, contentAction, contentStream];

  const faqCard = b.card(
    'protocol_faq_card',
    [
      b.col(
        'protocol_faq_head',
        [
          b.text('protocol_faq_title', '常见问题', 'h3', {
            className: 'text-base font-semibold tracking-tight',
          }),
          b.sub('protocol_faq_sub', '关于模板、同步与主题的四个问题。'),
        ],
        { gap: 1 },
      ),
      b.push('Accordion', 'protocol_faq', {
        items: path('/demo/faq'),
        defaultValue: '0',
      }),
    ],
    { className: 'overflow-hidden' },
  );

  const rightColumn = b.col('protocol_right', [codeCard, faqCard], {
    gap: 5,
    className: 'min-w-0',
  });

  const grid = b.grid('protocol_grid', [leftColumn, rightColumn], {
    cols: 1,
    lgCols: 2,
    gap: 10,
    className: 'w-full items-start',
  });

  return b.col('protocol_section', [grid], {
    gap: 10,
    anchor: 'protocol',
    className: 'relative mx-auto w-full max-w-7xl border-t border-border/60 px-4 py-20 sm:px-6 lg:py-28',
  });
}
