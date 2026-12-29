/**
 * End-to-end test without a browser: the real server on in-memory SQLite, the
 * real runtime and shell inside jsdom.
 *
 * Run with: npm run test:e2e
 */
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { serve } from '@hono/node-server';
import { JSDOM } from 'jsdom';
import { createApp } from '../server/app';
import { Kernel } from '../server/core/kernel';

// ---- 1. real backend ----
process.env.OPENAI_API_KEY = '';
process.env.A2UI_LLM_API_KEY = '';
process.env.A2UI_LLM_BASE_URL = '';
process.env.BUTLER_INIT_PASSWORD ||= 'test-password-123';
/** Node's fetch has no cookie jar; this one remembers the login cookie like a browser does. */
let cookie = '';
const rawFetch = globalThis.fetch.bind(globalThis);
const realFetch: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers);
  if (cookie) headers.set('cookie', cookie);
  const response = await rawFetch(input, { ...init, headers });
  const set = response.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return response;
};
const kernel = await Kernel.start('sqlite::memory:');
const PORT = await new Promise<number>((done) => {
  const server = serve({ fetch: createApp(kernel).fetch, port: 0, hostname: '127.0.0.1' }, (info) => done(info.port));
  server.unref();
});
const API = `http://127.0.0.1:${PORT}`;

// ---- 2. jsdom environment (must be installed before importing React) ----
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: `${API}/`,
  pretendToBeVisual: true,
});
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true });
g.HTMLElement = dom.window.HTMLElement;
g.HTMLInputElement = dom.window.HTMLInputElement;
g.HTMLButtonElement = dom.window.HTMLButtonElement;
g.HTMLFormElement = dom.window.HTMLFormElement;
g.HTMLSelectElement = dom.window.HTMLSelectElement;
g.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
g.HTMLLabelElement = dom.window.HTMLLabelElement;
g.HTMLAnchorElement = dom.window.HTMLAnchorElement;
g.HTMLDivElement = dom.window.HTMLDivElement;
g.HTMLSpanElement = dom.window.HTMLSpanElement;
g.HTMLImageElement = dom.window.HTMLImageElement;
g.SVGElement = dom.window.SVGElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.NodeFilter = dom.window.NodeFilter;
g.DocumentFragment = dom.window.DocumentFragment;
g.Text = dom.window.Text;
g.Comment = dom.window.Comment;
g.HTMLTemplateElement = dom.window.HTMLTemplateElement;
g.DOMRect = dom.window.DOMRect;
g.Event = dom.window.Event;
g.CustomEvent = dom.window.CustomEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.MouseEvent = dom.window.MouseEvent;
g.PointerEvent = dom.window.PointerEvent ?? dom.window.MouseEvent;
g.FocusEvent = dom.window.FocusEvent;
g.InputEvent = dom.window.InputEvent;
g.UIEvent = dom.window.UIEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: (time: number) => void) => setTimeout(() => cb(Date.now()), 0) as any;
g.cancelAnimationFrame = (id: any) => clearTimeout(id);
g.IS_REACT_ACT_ENVIRONMENT = true;
g.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
g.matchMedia = (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent() {
    return false;
  },
});
dom.window.matchMedia = g.matchMedia;
for (const method of ['hasPointerCapture', 'setPointerCapture', 'releasePointerCapture', 'scrollIntoView']) {
  if (!(dom.window.Element.prototype as any)[method]) {
    (dom.window.Element.prototype as any)[method] = () => false;
  }
}

// ---- 3. fetch wrapper + SSE bridge (jsdom has no EventSource) ----
let failNextActionPost = false;

g.fetch = (input: any, init?: any) => {
  const url = typeof input === 'string' && input.startsWith('/') ? API + input : input;
  const method = String(init?.method ?? 'GET').toUpperCase();
  if (failNextActionPost && url === `${API}/api/actions` && method === 'POST') {
    failNextActionPost = false;
    // Simulate network latency so the optimistic window is observable.
    return new Promise((resolve) =>
      setTimeout(
        () =>
          resolve(
            new Response(
              JSON.stringify({ ok: false, error: { code: 'INTERNAL', message: '服务器开小差了' } }),
              { status: 500, headers: { 'Content-Type': 'application/json' } },
            ),
          ),
        150,
      ),
    );
  }
  return realFetch(url, init);
};

class BridgeEventSource {
  static instances: BridgeEventSource[] = [];
  url: string;
  onopen: ((event: { type: 'open' }) => void) | null = null;
  onmessage: ((event: { data: string; lastEventId: string; type: 'message' }) => void) | null = null;
  onerror: ((event: { type: 'error' }) => void) | null = null;
  readyState = 0;
  private controller = new AbortController();

  constructor(url: string) {
    this.url = url;
    BridgeEventSource.instances.push(this);
    void this.connect();
  }

  private async connect(): Promise<void> {
    try {
      const res = await g.fetch(this.url, {
        headers: { Accept: 'text/event-stream' },
        signal: this.controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
      this.readyState = 1;
      this.onopen?.({ type: 'open' });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let dataLines: string[] = [];
      let lastEventId = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).replace(/\r$/, '');
          buffer = buffer.slice(newline + 1);
          if (line === '') {
            if (dataLines.length > 0) {
              this.onmessage?.({ data: dataLines.join('\n'), lastEventId, type: 'message' });
            }
            dataLines = [];
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          } else if (line.startsWith('id:')) {
            lastEventId = line.slice(3).trim();
          }
          newline = buffer.indexOf('\n');
        }
      }
    } catch {
      if (!this.controller.signal.aborted) this.onerror?.({ type: 'error' });
    }
  }

  close(): void {
    this.readyState = 2;
    this.controller.abort();
  }
}
g.EventSource = BridgeEventSource;
g.localStorage = dom.window.localStorage;
g.BroadcastChannel = class {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage() {}
  close() {}
};

// ---- 4. helpers ----
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(label: string, predicate: () => boolean | Promise<boolean>, timeout = 5000) {
  const started = Date.now();
  for (;;) {
    if (await predicate()) return;
    if (Date.now() - started > timeout) throw new Error(`Timed out waiting for: ${label}`);
    await sleep(25);
  }
}

async function serverTodos(): Promise<Array<{ id: string; title: string; done: boolean }>> {
  const res = await realFetch(`${API}/api/pages/todo.list/data`);
  return ((await res.json()) as any).values['/todos'];
}

async function main(): Promise<void> {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { default: App } = await import('@/App');
  const { runtime, navigate } = await import('@/a2ui/client');
  (dom.window as any).scrollTo = () => {};

  const container = document.getElementById('root')!;
  const root = createRoot(container);
  const act = async (work: () => unknown) => {
    await React.act(async () => {
      await work();
      await sleep(0);
    });
  };
  /** Polls inside act, so updates arriving from the network are flushed. */
  const until = async (label: string, predicate: () => boolean | Promise<boolean>) => {
    const started = Date.now();
    while (!(await predicate())) {
      if (Date.now() - started > 5000) throw new Error(`Timed out waiting for: ${label}`);
      await React.act(async () => sleep(20));
    }
  };
  const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
    act(() => {
      const type = el.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement : dom.window.HTMLInputElement;
      Object.getOwnPropertyDescriptor(type.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
  const press = (el: Element, init: object) =>
    act(() => el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
  const click = (el: Element | null | undefined, label: string) => {
    assert.ok(el, `${label} should exist`);
    return act(() => (el as HTMLElement).click());
  };
  const node = (id: string) => container.querySelector(`[data-a2ui-id="${id}"]`);
  const dataValue = (path: string) => runtime.processor.model.getSurface(runtime.surfaceId)?.dataModel.get(path);
  const post = (path: string, body: unknown) =>
    realFetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  // ---- web login comes first ----
  await act(() => root.render(React.createElement(App)));
  const loginPassword = () => container.querySelector('input[aria-label="登录密码"]') as HTMLInputElement | null;
  await until('login screen', () => !!loginPassword());
  assert.equal(node('new_title'), null, 'nothing of the app is shown before login');
  await setValue(loginPassword()!, 'wrong-password');
  await click(container.querySelector('button[type="submit"]'), 'login button');
  await until('login refused', () => (container.textContent ?? '').includes('登录密码不正确'));
  assert.equal(cookie, '');
  await setValue(loginPassword()!, process.env.BUTLER_INIT_PASSWORD!);
  await click(container.querySelector('button[type="submit"]'), 'login button');
  // ---- "/" opens the first page of the navigation ----
  await until('home redirects', () => dom.window.location.pathname === '/todo' && !!node('new_title'));
  await until('connected', () => runtime.status === 'connected');
  assert.deepEqual(
    Array.from(container.querySelectorAll('nav[aria-label="主导航"] a')).map((a) => a.textContent),
    ['待办', '密码库', '组件示例', '插件'],
  );

  // ---- navigation keeps the app loaded ----
  await click(container.querySelector('nav[aria-label="主导航"] a[href="/demo"]'), 'demo nav link');
  await until('demo page shown', () => !!node('hero_section'));
  await click(container.querySelector('nav[aria-label="主导航"] a[href="/todo"]'), 'todo nav link');
  await until('todo page shown', () => !!node('new_title'));
  assert.equal(dom.window.location.pathname, '/todo');
  assert.equal(node('hero_section'), null);
  assert.equal(document.title, '待办 · 无为管家');
  assert.match(node('empty')?.textContent ?? '', /还没有待办/);

  const input = () => node('new_title')!.querySelector('input') as HTMLInputElement ?? (node('new_title') as HTMLInputElement);
  const rows = () => Array.from(container.querySelectorAll('[data-a2ui-id="item"]'));
  const rowFor = (title: string) => rows().find((row) => row.textContent?.includes(title));
  const settled = () => until('actions settled', () => runtime.getPendingActions().length === 0);

  // ---- adding shows at once and converges to exactly one row ----
  await setValue(input(), '写测试');
  await press(input(), { key: 'Enter' });
  assert.equal(rows().length, 1, 'row appears before the server answers');
  assert.equal(input().value, '', 'draft cleared');
  await settled();
  assert.deepEqual((await serverTodos()).map((todo) => todo.title), ['写测试']);
  assert.equal(rows().length, 1);

  // ---- a burst of actions stays in order without flicker or duplicates ----
  for (const title of ['一', '二', '三']) {
    await setValue(input(), title);
    await press(input(), { key: 'Enter' });
  }
  assert.equal(rows().length, 4);
  await settled();
  assert.deepEqual((await serverTodos()).map((todo) => todo.title), ['写测试', '一', '二', '三']);
  assert.equal(rows().length, 4);

  // ---- toggle ----
  await click(rowFor('写测试')!.querySelector('[role="checkbox"]'), 'checkbox');
  assert.equal(rowFor('写测试')!.querySelector('[role="checkbox"]')!.getAttribute('data-state'), 'checked');
  await settled();
  assert.equal((await serverTodos())[0].done, true);

  // ---- failures put things back ----
  failNextActionPost = true;
  await click(rowFor('一')!.querySelector('button[title="删除待办"]'), 'delete button');
  assert.equal(rows().length, 3, 'removed at once');
  await until('row restored', () => rows().length === 4);
  await until('toast', () => (document.body.textContent ?? '').includes('服务器开小差了'));
  failNextActionPost = true;
  await click(rowFor('一')!.querySelector('[role="checkbox"]'), 'checkbox');
  await until('checkbox restored', () =>
    runtime.getPendingActions().length === 0 &&
    rowFor('一')!.querySelector('[role="checkbox"]')!.getAttribute('data-state') === 'unchecked');
  failNextActionPost = true;
  await setValue(input(), '会失败');
  await press(input(), { key: 'Enter' });
  await until('draft given back', () => input().value === '会失败' && rows().length === 4);

  // ---- blank text and IME confirmation do not submit ----
  await setValue(input(), '   ');
  await press(input(), { key: 'Enter' });
  assert.equal(input().value, '   ');
  await setValue(input(), 'pinyin');
  await press(input(), { key: 'Enter', isComposing: true });
  assert.equal(rows().length, 4);

  // ---- changes from elsewhere arrive without touching the draft ----
  await setValue(input(), '正在输入');
  await kernel.gateway.call('todo__add', { title: '来自别处' });
  await until('external add shown', () => !!rowFor('来自别处'));
  assert.equal(input().value, '正在输入');

  const patched = await kernel.gateway.call('page__patch', {
    pageId: 'todo.list',
    baseVersion: 1,
    ops: [
      { op: 'set_props', id: 'title', props: { text: '今天' } },
      { op: 'add_component', parentId: 'heading', component: { id: 'tip', component: 'Text', text: '慢慢来' } },
    ],
  });
  assert.ok(patched.ok);
  await until('page edit shown live', () => node('title')?.textContent === '今天' && node('tip')?.textContent === '慢慢来');
  assert.equal(input().value, '正在输入', 'draft survives a page update');

  // ---- missed events are caught up on reconnect ----
  const stream = BridgeEventSource.instances.at(-1)!;
  const deliver = stream.onmessage;
  stream.onmessage = null;
  await kernel.gateway.call('todo__add', { title: '断线期间' });
  await kernel.gateway.call('page__patch', { pageId: 'todo.list', baseVersion: 2, ops: [{ op: 'set_props', id: 'title', props: { text: '断线后' } }] });
  await sleep(50);
  assert.ok(!rowFor('断线期间'));
  stream.onmessage = deliver;
  await act(() => stream.onopen?.({ type: 'open' }));
  await until('caught up', () => !!rowFor('断线期间') && node('title')?.textContent === '断线后');

  // ---- chat: edit, see it live, undo ----
  await click(document.querySelector('button[aria-label="管家对话"]'), 'chat button');
  const panel = () => document.querySelector('[data-slot="a2ui-chat-panel"]') as HTMLElement;
  const textarea = () => panel().querySelector('textarea') as HTMLTextAreaElement;
  await until('chat ready', () => (panel()?.textContent ?? '').includes('内置规则'));
  const say = async (text: string) => {
    const count = panel().querySelectorAll('[data-role="assistant"]').length;
    await setValue(textarea(), text);
    await press(textarea(), { key: 'Enter' });
    await until(`reply to ${text}`, () => panel().querySelectorAll('[data-role="assistant"]').length === count + 1);
  };
  await setValue(textarea(), '草稿');
  await press(textarea(), { key: 'Enter', shiftKey: true });
  assert.equal(panel().querySelectorAll('[data-role="user"]').length, 0);
  await say('把标题改成「我的清单」');
  await until('chat edit shown', () => node('title')?.textContent === '我的清单');
  await say('撤销');
  await until('undo shown', () => node('title')?.textContent === '断线后');
  await say('添加待办：对话添加');
  await until('chat todo shown', () => !!rowFor('对话添加'));

  await click(document.querySelector('#a2ui-chat-tab-versions'), 'versions tab');
  await until('versions listed', () => panel().querySelectorAll('ol li').length === 4);
  await click(panel().querySelector('button[aria-label="恢复到版本 1"]'), 'restore version 1');
  await until('version 1 restored', () => node('title')?.textContent === '待办' && !node('tip'));
  await click(document.querySelector('#a2ui-chat-tab-mcp'), 'tools tab');
  assert.match(panel().textContent ?? '', /todo__add/);
  assert.doesNotMatch(panel().textContent ?? '', /plugin__set_enabled/);
  await click(panel().querySelector('button[aria-label="使用示例：todo__add"]'), 'tool example');
  assert.equal(textarea().value, '添加待办：给妈妈打电话');
  await click(panel().querySelector('button[aria-label="关闭对话"]'), 'close chat');

  // ---- debugger ----
  await click(document.querySelector('button[aria-label="A2UI 调试器"]'), 'debugger button');
  const debug = () => document.querySelector('[data-slot="a2ui-debugger"]') as HTMLElement;
  assert.equal(debug().querySelectorAll('[data-debug-node="item"]').length, rows().length);
  await click(debug().querySelector('[data-debug-node="item_title"][data-debug-path="/todos/0"] button'), 'tree node');
  await until('highlight', () => !!document.querySelector('[data-debug-highlight="item_title"]'));
  await click(document.querySelector('#a2ui-debug-tab-events'), 'events tab');
  for (const kind of ['snapshot', 'action', 'local', 'sse', 'error', 'rollback']) {
    assert.ok(debug().querySelector(`[data-debug-event="${kind}"]`), `event kind ${kind} recorded`);
  }
  await click(debug().querySelector('[aria-label="关闭调试器"]'), 'close debugger');

  // ---- plugins page: switching a feature off removes it everywhere ----
  await act(() => navigate('/plugins'));
  await until('plugins listed', () => container.querySelectorAll('[data-a2ui-id="row"]').length === 3);
  assert.match(container.textContent ?? '', /密码库/);
  const todoSwitch = () =>
    Array.from(container.querySelectorAll('[data-a2ui-id="row"]'))
      .find((row) => row.textContent?.includes('待办'))!
      .querySelector('[role="switch"]');
  const navText = () => container.querySelector('nav[aria-label="主导航"]')!.textContent ?? '';
  await click(todoSwitch(), 'todo switch');
  await until('todo left the nav', () => !navText().includes('待办'));
  await act(() => navigate('/todo'));
  await until('missing notice', () => (container.textContent ?? '').includes('没有这个页面'));
  await act(() => navigate('/plugins'));
  await until('plugins listed again', () => !!todoSwitch());
  await click(todoSwitch(), 'todo switch');
  await until('todo back in the nav', () => navText().includes('待办'));

  // ---- back button ----
  await act(() => navigate('/demo'));
  await until('demo shown', () => !!node('hero_section'));
  await act(() => dom.window.history.back());
  await until('back to plugins', () => runtime.route === '/plugins' && !!node('list'));
  await act(() => navigate('/demo'));
  await until('demo shown', () => !!node('hero_section'));

  // ---- showcase template: rich sections, charts, table, tabs, controls ----
  const clickEl = async (el: Element | null, label: string) => {
    assert.ok(el, `${label} should exist`);
    await React.act(async () => {
      (el as HTMLElement).click();
      await sleep(0);
    });
  };
  const pointerEvent = (type: 'pointerdown' | 'pointerup', el: Element) => {
    const event = new dom.window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'isPrimary', { value: true });
    el.dispatchEvent(event);
  };
  const openSelect = async (trigger: Element | null, label: string) => {
    assert.ok(trigger, `${label} trigger should exist`);
    await React.act(async () => {
      pointerEvent('pointerdown', trigger);
      await sleep(20);
    });
  };
  const chooseOption = async (option: Element | null, label: string) => {
    assert.ok(option, `${label} option should exist`);
    await React.act(async () => {
      option.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await sleep(20);
    });
  };

  for (const sectionId of [
    'hero_section',
    'dashboard_section',
    'components_section',
    'blocks_section',
    'charts_section',
    'themes_section',
    'protocol_section',
    'cta_section',
    'site_footer',
  ]) {
    assert.ok(
      container.querySelector(`[data-a2ui-id="${sectionId}"]`),
      `section ${sectionId} rendered from template`,
    );
  }

  // DataTable: columns, project rows, status badges, avatars and bound progress cells.
  const dashTable = container.querySelector('[data-a2ui-id="dash_projects_table"]')!;
  assert.ok(dashTable, 'DataTable rendered');
  assert.equal(dashTable.querySelectorAll('thead th').length, 5, 'DataTable renders 5 columns');
  assert.equal(dashTable.querySelectorAll('tbody tr').length, 5, 'DataTable renders 5 project rows');
  assert.match(dashTable.textContent ?? '', /A2UI Surface Runtime/);
  assert.match(dashTable.textContent ?? '', /Theme Studio 主题工坊/);
  assert.equal(
    dashTable.querySelectorAll('tbody [role="progressbar"]').length,
    5,
    'DataTable renders progress cells',
  );
  assert.equal(
    dashTable.querySelector('tbody [role="progressbar"]')?.getAttribute('aria-valuenow'),
    '86',
  );

  // Charts: SVG primitives rendered from bound datasets.
  assert.ok(
    container.querySelector('[data-a2ui-id="dash_traffic_chart"] svg[role="img"][aria-label="面积图"]'),
    'area chart svg rendered',
  );
  assert.ok(
    container.querySelector('[data-a2ui-id="dash_sources_chart"] svg[role="img"][aria-label="环形图"]'),
    'donut chart svg rendered',
  );
  assert.ok(
    container.querySelector('[data-a2ui-id="charts_bar_chart"] svg[role="img"][aria-label="柱状图"]'),
    'bar chart svg rendered',
  );
  assert.equal(
    container.querySelectorAll('[data-slot="a2ui-sparkline"] svg').length,
    4,
    'sparklines render',
  );
  assert.equal(
    container
      .querySelector('[data-a2ui-id="charts_spark_rating_progress"] [role="progressbar"]')
      ?.getAttribute('aria-valuenow'),
    '98',
  );
  assert.equal(
    container
      .querySelector('[data-a2ui-id="charts_spark_cache_progress"] [role="progressbar"]')
      ?.getAttribute('aria-valuenow'),
    '86',
  );
  assert.equal(
    container
      .querySelector('[data-a2ui-id="dash_region_0_progress"] [role="progressbar"]')
      ?.getAttribute('aria-valuenow'),
    '38',
    'region progress bound to /demo/regions/0/share',
  );

  // Component Tabs: coordinated triggers write /ui/tabDemo and swap the active panel.
  assert.equal(dataValue('/ui/tabDemo'), 'overview');
  assert.equal(container.querySelectorAll('[role="tab"]').length, 6, '3 demo + 3 protocol triggers');
  assert.equal(container.querySelectorAll('[role="tabpanel"]').length, 2, 'one active panel per tab group');
  assert.ok(container.querySelector('[data-a2ui-id="tabs_demo_overview"]'));
  assert.equal(container.querySelector('[data-a2ui-id="tabs_demo_analytics"]'), null);
  assert.equal(
    container.querySelector('[data-a2ui-id="tabs_overview_live_value"]')?.textContent,
    'overview',
  );
  await clickEl(
    container.querySelector('[data-a2ui-id="tabs_demo_trigger_analytics"]'),
    'analytics tab trigger',
  );
  assert.equal(dataValue('/ui/tabDemo'), 'analytics');
  assert.equal(
    container.querySelector('[data-a2ui-id="tabs_demo_trigger_analytics"]')?.getAttribute('aria-selected'),
    'true',
  );
  assert.equal(
    container.querySelector('[data-a2ui-id="tabs_demo_trigger_overview"]')?.getAttribute('aria-selected'),
    'false',
  );
  assert.equal(container.querySelector('[data-a2ui-id="tabs_demo_overview"]'), null);
  assert.ok(
    container.querySelector(
      '[data-a2ui-id="tabs_demo_analytics"] [data-a2ui-id="tabs_analytics_chart"] svg[role="img"]',
    ),
    'analytics tab mounts its chart',
  );
  assert.equal(container.querySelectorAll('[role="tabpanel"]').length, 2);

  await clickEl(
    container.querySelector('[data-a2ui-id="tabs_demo_trigger_settings"]'),
    'settings tab trigger',
  );
  assert.equal(dataValue('/ui/tabDemo'), 'settings');
  const settingsPanel = container.querySelector('[data-a2ui-id="tabs_demo_settings"]')!;
  assert.ok(settingsPanel, 'settings panel mounted');
  const twoFactor = settingsPanel.querySelector(
    '[data-a2ui-id="tabs_two_factor_switch"] [role="switch"]',
  ) as HTMLButtonElement | null;
  assert.equal(twoFactor?.getAttribute('aria-checked'), 'true');
  await clickEl(twoFactor, 'two-factor switch');
  assert.equal(twoFactor?.getAttribute('aria-checked'), 'false');
  assert.equal(dataValue('/ui/twoFactor'), false, 'switch writes /ui/twoFactor');
  // Public profile switch lives in the same panel and starts false.
  const publicProfile = settingsPanel.querySelector(
    '[data-a2ui-id="tabs_public_profile_switch"] [role="switch"]',
  ) as HTMLButtonElement | null;
  assert.equal(publicProfile?.getAttribute('aria-checked'), 'false');
  await clickEl(publicProfile, 'public profile switch');
  assert.equal(dataValue('/ui/publicProfile'), true);
  assert.equal(container.querySelectorAll('[role="tabpanel"]').length, 2);

  // Protocol tabs: line variant switching replaces CodeBlock content.
  assert.equal(dataValue('/ui/codeTab'), 'template');
  assert.ok(container.querySelector('[data-a2ui-id="protocol_code_template"]'));
  assert.equal(container.querySelector('[data-a2ui-id="protocol_code_action"]'), null);
  assert.match(
    container.querySelector('[data-a2ui-id="protocol_tab_template"]')?.textContent ?? '',
    /todos_list/,
  );
  await clickEl(
    container.querySelector('[data-a2ui-id="protocol_tab_trigger_action"]'),
    'action code tab',
  );
  assert.equal(dataValue('/ui/codeTab'), 'action');
  assert.equal(container.querySelector('[data-a2ui-id="protocol_code_template"]'), null);
  const actionPanel = container.querySelector('[data-a2ui-id="protocol_tab_action"]');
  assert.ok(actionPanel, 'action code panel mounted');
  assert.match(actionPanel?.textContent ?? '', /set_todo_done/);
  assert.equal(container.querySelectorAll('[role="tabpanel"]').length, 2);
  await clickEl(
    container.querySelector('[data-a2ui-id="protocol_tab_trigger_stream"]'),
    'stream code tab',
  );
  assert.equal(dataValue('/ui/codeTab'), 'stream');
  assert.match(
    container.querySelector('[data-a2ui-id="protocol_tab_stream"]')?.textContent ?? '',
    /lastSeq/,
  );

  // FAQ Accordion: single-open behavior driven by item buttons.
  const faq = container.querySelector('[data-a2ui-id="protocol_faq"]')!;
  const faqTriggers = Array.from(faq.querySelectorAll('button[aria-expanded]'));
  assert.equal(faqTriggers.length, 4, 'FAQ renders 4 accordion items');
  const faqRegions = Array.from(faq.querySelectorAll('[role="region"]'));
  assert.equal(faqRegions.length, 4);
  assert.equal(faqTriggers[0].getAttribute('aria-expanded'), 'true');
  assert.equal(faqRegions[0].hasAttribute('hidden'), false);
  assert.equal(faqTriggers[1].getAttribute('aria-expanded'), 'false');
  assert.equal(faqRegions[1].hasAttribute('hidden'), true);
  await React.act(async () => {
    (faqTriggers[1] as HTMLButtonElement).click();
    await sleep(0);
  });
  assert.equal(faqTriggers[1].getAttribute('aria-expanded'), 'true');
  assert.equal(faqRegions[1].hasAttribute('hidden'), false);
  assert.equal(faqTriggers[0].getAttribute('aria-expanded'), 'false', 'previous item collapses');
  assert.equal(faqRegions[0].hasAttribute('hidden'), true);

  // Showcase Switch: shared /ui/notifications binding updates every bound switch.
  const notifications = container.querySelector(
    '[data-a2ui-id="form_notifications_switch"] [role="switch"]',
  ) as HTMLButtonElement | null;
  const statusNotifications = container.querySelector(
    '[data-a2ui-id="status_notifications_switch"] [role="switch"]',
  ) as HTMLButtonElement | null;
  assert.equal(notifications?.getAttribute('aria-checked'), 'true');
  assert.equal(statusNotifications?.getAttribute('aria-checked'), 'true');
  await clickEl(notifications, 'notifications switch');
  assert.equal(dataValue('/ui/notifications'), false);
  assert.equal(statusNotifications?.getAttribute('aria-checked'), 'false', 'status switch stays bound');

  // Theme studio: ColorSwatches and Slider drive ThemePreview tokens.
  assert.equal(dataValue('/ui/base'), 'zinc');
  assert.equal(dataValue('/ui/accent'), 'violet');
  assert.equal(dataValue('/ui/radius'), 0.625);
  const preview = container.querySelector(
    '[data-a2ui-id="theme_preview"] [data-slot="theme-preview"]',
  ) as HTMLElement | null;
  assert.ok(preview, 'ThemePreview rendered');
  assert.equal(preview?.getAttribute('data-appearance'), 'light');
  assert.equal(preview?.style.getPropertyValue('--tp-primary'), 'oklch(0.541 0.281 293.009)');
  assert.equal(preview?.style.getPropertyValue('--tp-radius'), '0.625rem');

  const swatches = Array.from(
    container.querySelectorAll('[data-a2ui-id="themes_accent_swatches"] button'),
  ) as HTMLButtonElement[];
  assert.equal(swatches.length, 6, '6 accent swatches rendered');
  const emeraldSwatch = swatches.find((button) => button.textContent?.includes('Emerald'))!;
  assert.ok(emeraldSwatch, 'Emerald swatch exists');
  await clickEl(emeraldSwatch, 'Emerald swatch');
  assert.equal(dataValue('/ui/accent'), 'emerald');
  assert.equal(emeraldSwatch.getAttribute('aria-pressed'), 'true');
  assert.equal(
    container.querySelector('[data-a2ui-id="themes_accent_value"]')?.textContent,
    'emerald',
  );
  assert.equal(
    preview?.style.getPropertyValue('--tp-primary'),
    'oklch(0.508 0.118 165.612)',
    'ThemePreview accent token updated',
  );

  const radiusThumb = container.querySelector(
    '[data-a2ui-id="themes_radius_slider"] [role="slider"]',
  ) as HTMLElement | null;
  assert.ok(radiusThumb, 'radius slider thumb rendered');
  assert.equal(radiusThumb?.getAttribute('aria-valuenow'), '0.625');
  await React.act(async () => {
    radiusThumb?.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    );
    await sleep(0);
  });
  assert.equal(dataValue('/ui/radius'), 0.75, 'slider keyboard step writes /ui/radius');
  assert.equal(radiusThumb?.getAttribute('aria-valuenow'), '0.75');
  assert.equal(
    preview?.style.getPropertyValue('--tp-radius'),
    '0.75rem',
    'ThemePreview radius token updated',
  );
  assert.match(
    container.querySelector('[data-a2ui-id="themes_radius_slider"]')?.textContent ?? '',
    /0\.75rem/,
  );

  // Select: displays the bound label and writes the chosen option back to /ui/role.
  const roleSelect = container.querySelector('[data-a2ui-id="form_role"]')!;
  assert.match(roleSelect.textContent ?? '', /前端工程师/);
  const roleTrigger = roleSelect.querySelector('button[role="combobox"]') as HTMLButtonElement | null;
  assert.ok(roleTrigger, 'role select trigger rendered');
  await openSelect(roleTrigger, 'role select');
  assert.equal(roleTrigger?.getAttribute('aria-expanded'), 'true', 'role select opens');
  const options = Array.from(document.querySelectorAll('[role="option"]')) as HTMLElement[];
  assert.ok(options.length > 0, 'role select opens a listbox in a portal');
  const designerOption = options.find((option) => option.textContent?.includes('产品设计师'));
  await chooseOption(designerOption ?? null, 'designer');
  assert.equal(dataValue('/ui/role'), 'designer');
  assert.match(roleSelect.textContent ?? '', /产品设计师/);

  // Themes Select: picking a neutral base re-computes ThemePreview surface tokens.
  const baseSelect = container.querySelector('[data-a2ui-id="themes_base_select"]')!;
  assert.match(baseSelect.textContent ?? '', /Zinc/);
  const baseTrigger = baseSelect.querySelector('button[role="combobox"]') as HTMLButtonElement | null;
  assert.ok(baseTrigger, 'base select trigger rendered');
  await openSelect(baseTrigger, 'base select');
  const baseOptions = Array.from(document.querySelectorAll('[role="option"]')) as HTMLElement[];
  const slateOption = baseOptions.find((option) => option.textContent?.includes('Slate'));
  await chooseOption(slateOption ?? null, 'Slate');
  assert.equal(dataValue('/ui/base'), 'slate');
  assert.match(baseSelect.textContent ?? '', /Slate/);
  assert.equal(
    preview?.style.getPropertyValue('--tp-bg'),
    'oklch(0.984 0.003 247.858)',
    'ThemePreview base surface updated',
  );

  // ---- vault: web login is not enough; the 二级密码 lives only in this browser ----
  g.document.execCommand = () => true;
  await click(container.querySelector('nav[aria-label="主导航"] a[href="/vault"]'), 'vault nav link');
  const q = (selector: string) => document.querySelector(selector) as HTMLElement | null;
  const inputBy = (label: string) =>
    q(`input[aria-label="${label}"], textarea[aria-label="${label}"]`) as HTMLInputElement | null;
  const buttonWithText = (text: string) =>
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.trim() === text) ?? null;
  const rowsVault = () => Array.from(container.querySelectorAll('[data-a2ui-id="row"]'));
  await until('first visit asks for the 二级密码', () => !!q('[data-slot="vault-setup"]'));
  assert.equal(rowsVault().length, 0);
  await setValue(inputBy('二级密码')!, '123456');
  await setValue(inputBy('再输一次')!, '654321');
  await click(buttonWithText('设置并进入'), 'set up');
  await until('mismatch reported', () => (q('[data-slot="vault-setup"]')?.textContent ?? '').includes('两次输入不一致'));
  await setValue(inputBy('二级密码')!, 'my-vault-密码-1');
  await setValue(inputBy('再输一次')!, 'my-vault-密码-1');
  await click(buttonWithText('设置并进入'), 'set up');
  await until('vault unlocked', () => (q('[data-slot="vault-status"]')?.textContent ?? '').includes('共 0 条'));
  assert.match(container.textContent ?? '', /还没有记录/);
  // The server holds a login proof and a wrapped key, neither of which is the password.
  const settingRow = JSON.stringify(await kernel.db.em().find('VaultSetting' as never, {}));
  assert.doesNotMatch(settingRow, /my-vault-密码-1/);

  // add
  await click(q('button[aria-label="新增记录"]'), 'new entry');
  await setValue(inputBy('标题')!, 'GitHub');
  await setValue(inputBy('分类')!, '开发');
  await setValue(inputBy('网址')!, 'https://github.com');
  await setValue(inputBy('账号')!, 'wuwei-account');
  await click(q('button[aria-label="生成密码"]'), 'generate');
  const generated = inputBy('密码')!.value;
  assert.equal(generated.length, 20);
  await setValue(inputBy('密码')!, 's3cret-密码-1');
  await setValue(inputBy('备注')!, '个人账号');
  await click(buttonWithText('保存'), 'save');
  await until('row shown', () => rowsVault().length === 1 && !!q('[data-a2ui-id="row_title"]'));
  assert.match(container.textContent ?? '', /GitHub/);
  assert.match(container.textContent ?? '', /开发/);
  assert.match(q('[data-slot="vault-status"]')?.textContent ?? '', /共 1 条/);

  // nothing secret in the page's data model, the DOM or the stored rows
  const surfaceModel = () => runtime.processor.model.getSurface(runtime.surfaceId)?.dataModel.get('/');
  const showModel = JSON.stringify(surfaceModel());
  assert.doesNotMatch(showModel, /s3cret|wuwei-account|个人账号/);
  assert.match(showModel, /GitHub/);
  // Account and note read in plain text; only the password is covered.
  assert.match(container.textContent ?? '', /wuwei-account/);
  assert.match(container.textContent ?? '', /个人账号/);
  assert.ok(!(container.textContent ?? '').includes('s3cret-密码-1'), 'password hidden on screen');
  assert.ok(!(document.body.textContent ?? '').includes('s3cret-密码-1'));
  assert.equal(q('[data-a2ui-id="row_account"]')?.getAttribute('data-masked'), 'false');
  assert.equal(q('[data-a2ui-id="row_note"]')?.getAttribute('data-masked'), 'false');
  assert.equal(q('[data-a2ui-id="row_password"]')?.getAttribute('data-masked'), 'true');
  assert.equal(q('[data-a2ui-id="row_account"] button'), null, 'account has no eye button');
  assert.equal(q('[data-a2ui-id="row_note"] button'), null, 'note has no eye button');
  assert.ok(q('[data-a2ui-id="row_password"] button'), 'password keeps its eye button');
  const storedRows = JSON.stringify(await kernel.db.em().find('VaultEntry' as never, {}));
  for (const secret of ['s3cret-密码-1', 'wuwei-account', '个人账号', generated]) {
    assert.ok(!storedRows.includes(secret), `not stored in the clear: ${secret}`);
  }

  // eye: one value at a time
  await click(q('button[aria-label="显示密码"]'), 'reveal password');
  await until('password revealed', () => (container.textContent ?? '').includes('s3cret-密码-1'));
  await click(q('button[aria-label="隐藏密码"]'), 'hide password');
  await until('password hidden again', () => !(container.textContent ?? '').includes('s3cret-密码-1'));
  assert.doesNotMatch(JSON.stringify(surfaceModel()), /s3cret/, 'revealing does not write into the data model');

  // copy
  await click(q('button[aria-label="复制密码"]'), 'copy password');
  await until('copied', () => !!q('button[aria-label="密码已复制"]') && (q('[data-slot="vault-status"]')?.textContent ?? '').includes('已复制密码'));

  // hide titles, categories and addresses on screen
  assert.equal(q('button[aria-label="遮挡标题和网址"]')?.getAttribute('aria-pressed'), 'false');
  await click(q('button[aria-label="遮挡标题和网址"]'), 'hide meta');
  await until('title hidden', () => !(container.textContent ?? '').includes('GitHub'));
  assert.ok(!(container.textContent ?? '').includes('https://github.com'));
  assert.equal(q('button[aria-label="显示标题和网址"]')?.getAttribute('aria-pressed'), 'true');
  assert.match(surfaceModel() && JSON.stringify(surfaceModel()), /GitHub/, 'only the screen is masked');
  await click(q('button[aria-label="显示标题和网址"]'), 'show meta');
  await until('title visible again', () => (container.textContent ?? '').includes('GitHub'));

  // a second entry, then search and category filter
  await click(q('button[aria-label="新增记录"]'), 'new entry');
  await setValue(inputBy('标题')!, '阿里云');
  await setValue(inputBy('分类')!, '服务器');
  await setValue(inputBy('网址')!, 'https://aliyun.com');
  await setValue(inputBy('账号')!, 'root');
  await setValue(inputBy('密码')!, 'ali-password-2');
  await click(buttonWithText('保存'), 'save');
  await until('two rows', () => rowsVault().length === 2);
  const chips = () => Array.from(container.querySelectorAll('[data-slot="vault-categories"] button'));
  assert.deepEqual(chips().map((chip) => chip.textContent), ['全部', '开发', '服务器']);
  await click(chips().find((chip) => chip.textContent === '服务器'), 'server chip');
  await until('filtered by category', () => rowsVault().length === 1 && (container.textContent ?? '').includes('阿里云'));
  await click(chips().find((chip) => chip.textContent === '全部'), 'all chip');
  await until('all shown', () => rowsVault().length === 2);
  await setValue(inputBy('搜索密码库')!, 'wuwei-account');
  await until('search by account finds the row', () => rowsVault().length === 1 && (container.textContent ?? '').includes('GitHub'));
  await setValue(inputBy('搜索密码库')!, 'zzz-nothing');
  await until('no match shows empty state', () => rowsVault().length === 0 && (container.textContent ?? '').includes('还没有记录'));
  await setValue(inputBy('搜索密码库')!, '');
  await until('cleared', () => rowsVault().length === 2);

  // edit: the form opens pre-filled
  await rowsVault().find((row) => row.textContent?.includes('阿里云'))!.querySelector('button[aria-label="编辑"]')!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await until('edit form', () => inputBy('标题')?.value === '阿里云' && inputBy('密码')?.value === 'ali-password-2');
  await setValue(inputBy('标题')!, '阿里云 ECS');
  await click(buttonWithText('保存'), 'save edit');
  await until('edited', () => (container.textContent ?? '').includes('阿里云 ECS') && !q('[data-slot="vault-form"]'));

  // delete asks for a second click
  const other = () => rowsVault().find((row) => row.textContent?.includes('阿里云 ECS'))!;
  other().querySelector('button[aria-label="删除"]')!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await until('asks to confirm', () => !!other().querySelector('button[aria-label="确认删除"]'));
  assert.equal(rowsVault().length, 2, 'first click does not delete');
  other().querySelector('button[aria-label="确认删除"]')!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await until('deleted', () => rowsVault().length === 1);

  // lock and unlock
  await click(q('button[aria-label="立即锁定"]'), 'lock');
  await until('locked', () => !!q('[data-slot="vault-unlock"]') && rowsVault().length === 0);
  assert.ok(!(container.textContent ?? '').includes('GitHub'), 'locked page shows nothing');
  await setValue(inputBy('输入二级密码')!, 'wrong-pass');
  await click(buttonWithText('解锁'), 'unlock');
  await until('wrong password refused', () => (q('[data-slot="vault-unlock"]')?.textContent ?? '').includes('二级密码不正确'));
  assert.equal(rowsVault().length, 0);
  await setValue(inputBy('输入二级密码')!, 'my-vault-密码-1');
  await click(buttonWithText('解锁'), 'unlock');
  await until('unlocked again', () => rowsVault().length === 1 && (container.textContent ?? '').includes('GitHub'));

  // another browser (no localStorage from before) unlocks the same vault with the 二级密码
  const unlockCard = () => q('[data-slot="vault-unlock"]');
  await click(q('button[aria-label="立即锁定"]'), 'lock');
  await until('locked', () => !!unlockCard());
  g.localStorage.clear();
  await act(() => navigate('/todo'));
  await until('left the vault', () => !!node('new_title'));
  await act(() => navigate('/vault'));
  await until('asks for the 二级密码, not set-up', () => !!unlockCard() && !q('[data-slot="vault-setup"]'));
  await setValue(inputBy('输入二级密码')!, 'my-vault-密码-1');
  await click(buttonWithText('解锁'), 'unlock');
  await until('unlocked on the new browser', () => rowsVault().length === 1 && (container.textContent ?? '').includes('GitHub'));
  await click(q('button[aria-label="显示密码"]'), 'reveal');
  await until('secret readable after a fresh unlock', () => (container.textContent ?? '').includes('s3cret-密码-1'));
  assert.equal(g.localStorage.getItem('butler.vault.v1') !== null, true, 'unlock caches the parameters for this browser again');

  // the chat assistant may look but not edit the vault page
  const vaultChat = (await (await post('/api/chat', { pageId: 'vault.list', message: '把标题改成「随便改」' })).json()) as any;
  assert.match(vaultChat.assistantMessage.content, /不允许/);
  assert.equal(q('[data-a2ui-id="title"]')?.textContent, '密码库');
  const vaultTools = (await (await realFetch(`${API}/api/capabilities?page=vault.list`)).json()) as any;
  assert.equal(vaultTools.locked, true);
  assert.ok(!vaultTools.tools.some((tool: any) => tool.name.startsWith('vault__')));
  await act(() => navigate('/todo'));
  await until('back on todo', () => !!node('new_title'));
  await act(() => navigate('/demo'));
  await until('demo shown again', () => !!node('hero_section'));

  // ---- LLM agent: tools take effect while the model is still working ----
  const requests: any[] = [];
  let finish!: () => void;
  const gate = new Promise<void>((done) => (finish = done));
  const llm = createHttpServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push({ auth: req.headers.authorization, payload: JSON.parse(raw) });
    const call = (id: string, name: string, args: unknown) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
    if (requests.length > 1) await gate;
    const message =
      requests.length > 1
        ? { role: 'assistant', content: '改好了。' }
        : {
            role: 'assistant',
            content: null,
            tool_calls: [
              call('a', 'page__patch', {
                pageId: 'demo.showcase',
                baseVersion: runtime.page!.version,
                ops: [{ op: 'set_props', id: 'hero_title', props: { text: '实时修改' } }],
              }),
              call('b', 'page__patch', { pageId: 'demo.showcase', baseVersion: 999, ops: [{ op: 'set_title', title: 'x' }] }),
              call('c', 'plugin__set_enabled', { id: 'todo', enabled: false }),
            ],
          };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
  await new Promise<void>((done) => llm.listen(0, '127.0.0.1', done));
  process.env.A2UI_LLM_API_KEY = 'test-key';
  process.env.A2UI_LLM_BASE_URL = `http://127.0.0.1:${(llm.address() as AddressInfo).port}/v1`;
  const reply = post('/api/chat', { pageId: 'demo.showcase', message: '改一下标题' });
  await until('agent edit shown before it finished', () => node('hero_title')?.textContent === '实时修改' && requests.length === 2);
  finish();
  const { assistantMessage } = (await (await reply).json()) as any;
  assert.equal(assistantMessage.content, '改好了。');
  assert.deepEqual(assistantMessage.meta.toolCalls.map((item: any) => item.ok), [true, false, false]);
  assert.equal(requests[0].auth, 'Bearer test-key');
  assert.ok(!JSON.stringify(requests[0].payload.tools).includes('plugin__'));
  llm.close();
  llm.closeAllConnections();

  // ---- an unreachable LLM falls back to the built-in rules ----
  process.env.A2UI_LLM_BASE_URL = 'http://127.0.0.1:9/v1';
  const fallback = (await (await post('/api/chat', { pageId: 'demo.showcase', message: '撤销' })).json()) as any;
  assert.ok(fallback.assistantMessage.meta.fallbackReason);
  await until('fallback undo shown', () => node('hero_title')?.textContent !== '实时修改');

  await act(() => root.unmount());
  runtime.dispose();
  await kernel.close();
}

const problems: string[] = [];
const originalError = console.error;
console.error = (...args: unknown[]) => {
  const text = args.map(String).join(' ');
  // Noise from the test environment: Node's own localStorage notice, and network events landing between act() calls.
  if (/ExperimentalWarning: localStorage|not wrapped in act/.test(text)) return;
  problems.push(text);
  originalError(...args);
};
main()
  .then(() => {
    assert.deepEqual(problems, [], 'no console errors');
    console.log('E2E 全部通过');
    process.exit(0);
  })
  .catch((error) => {
    originalError(error);
    process.exit(1);
  });
