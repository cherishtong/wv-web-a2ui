/**
 * The `todo_list` surface template, stored as JSON in SQLite by `seed.ts`.
 *
 * The whole shadcn/ui-style showcase page — hero, live dashboard, component
 * bento, blocks, charts, theme studio, protocol docs, CTA and footer — is a
 * flat list of A2UI v1.0 components assembled from the section builders under
 * `server/templates/sections/`. Nothing on the page is hand-written in a
 * React page component: the renderer composes these nodes from the snapshot.
 *
 * Components speak A2UI v1.0: flat objects with `component` (not
 * `component_type`), dynamic props as `{ "@path": "/..." }`, and actions as
 * `{ event: { name, context } }`.
 */
import { validateComponentNode } from '../../shared/catalog';
import { TemplateBuilder, type WireComponent } from './builder';
import { buildHero } from './sections/hero';
import { buildDashboard } from './sections/dashboard';
import { buildComponents } from './sections/components';
import { buildBlocks } from './sections/blocks';
import { buildCharts } from './sections/charts';
import { buildThemes } from './sections/themes';
import { buildProtocol } from './sections/protocol';
import { buildCtaFooter } from './sections/cta-footer';

export const TODO_SURFACE_ID = 'todo_list';
export const TODO_ROUTE = '/todos';

export type { WireComponent };

export function buildTodoTemplate(): WireComponent[] {
  const b = new TemplateBuilder();

  const hero = buildHero(b);
  const dashboard = buildDashboard(b);
  const components = buildComponents(b);
  const blocks = buildBlocks(b);
  const charts = buildCharts(b);
  const themes = buildThemes(b);
  const protocol = buildProtocol(b);
  const { cta, footer } = buildCtaFooter(b);

  b.col(
    'root',
    [hero, dashboard, components, blocks, charts, themes, protocol, cta, footer],
    { gap: 0, className: 'flex w-full flex-col' },
  );

  const nodes = b.all();
  const problems = nodes
    .map((component) => validateComponentNode(component))
    .filter((problem): problem is string => Boolean(problem));
  if (problems.length > 0) {
    throw new Error(`Invalid todo template:\n${problems.join('\n')}`);
  }
  return nodes;
}

export const TODO_SEED_TODOS: Array<{ id: string; title: string; done: boolean }> = [
  { id: 'seed-1', title: '阅读 A2UI v1.0 协议与消息格式', done: true },
  { id: 'seed-2', title: '把页面模板存进 SQLite，并由 Hono 提供快照与 SSE', done: false },
  { id: 'seed-3', title: '体验乐观更新：点击后立即生效，无需等待网络', done: false },
];
