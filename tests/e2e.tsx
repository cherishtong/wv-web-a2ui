/**
 * End-to-end integration test (no browser required).
 *
 * Boots a real Hono + SQLite server on a throwaway database, renders the real
 * A2UI React surface inside jsdom, and drives the actual SurfaceRuntime:
 * bootstrap -> SSE -> optimistic add / toggle / delete -> rollback on failure.
 *
 * Run with: npm run test:e2e
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const PORT = Number(process.env.A2UI_TEST_PORT ?? 3123);
const API = `http://127.0.0.1:${PORT}`;

// ---- 1. real backend on a throwaway DB ----
const dbFile = `/tmp/opencode/a2ui-e2e-${process.pid}.db`;
for (const suffix of ['', '-wal', '-shm']) rmSync(dbFile + suffix, { force: true });

const tsxBin = resolve(process.cwd(), 'node_modules/.bin/tsx');
const server: ChildProcess = spawn(tsxBin, ['server/index.ts'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(PORT),
    A2UI_DB_PATH: dbFile,
    PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ''}`,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout?.on('data', (chunk) => process.stdout.write(`[server] ${chunk}`));
server.stderr?.on('data', (chunk) => process.stderr.write(`[server:err] ${chunk}`));

const realFetch = globalThis.fetch.bind(globalThis);

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const res = await realFetch(`${API}/api/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start in time');
}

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
  const res = await realFetch(`${API}/api/pages/todos`);
  const snapshot = (await res.json()) as any;
  return snapshot.data.todos;
}

let consoleErrors: string[] = [];

async function main(): Promise<void> {
  await waitForServer();

  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { A2uiSurface } = await import('@a2ui/react');
  const { Toaster } = await import('@/ui/sonner');
  const { ThemeProvider } = await import('@/shell/theme-provider');
  const { SurfaceRuntime } = await import('@/a2ui/runtime');
  const { A2uiDebugger } = await import('@/debug/a2ui-debugger');

  const runtime = new SurfaceRuntime();

  function Harness() {
    const surfaces = React.useSyncExternalStore(runtime.subscribe, runtime.getSurfaces);
    const status = React.useSyncExternalStore(runtime.subscribeStatus, runtime.getStatus);
    const [debugOpen, setDebugOpen] = React.useState(false);
    g.__setDebugOpen = setDebugOpen;
    const surface = surfaces.find((s: any) => s.id === runtime.surfaceId) ?? surfaces[0];
    return React.createElement(
      ThemeProvider,
      null,
      React.createElement(
        'div',
        { 'data-status': status },
        surface ? React.createElement(A2uiSurface as any, { surface }) : React.createElement('p', null, 'loading'),
      ),
      React.createElement(Toaster, null),
      React.createElement(A2uiDebugger as any, {
        open: debugOpen,
        onOpenChange: setDebugOpen,
        runtime,
      }),
    );
  }

  const container = document.getElementById('root')!;
  const root = createRoot(container);

  // ---- bootstrap + SSE ----
  await runtime.start('/todos');
  await React.act(async () => {
    root.render(React.createElement(Harness));
    await sleep(30);
  });
  await waitFor('SSE connected', () => runtime.status === 'connected');
  const initialTodos = await serverTodos();
  assert.equal(initialTodos.length, 3, 'fresh database should seed 3 todos');

  const input = container.querySelector('input[placeholder="添加一条待办事项…"]') as HTMLInputElement;
  assert.ok(input, 'A2UI Input should render');
  assert.equal(container.querySelectorAll('[role="checkbox"]').length, 3, '3 checkbox rows rendered');
  assert.match(container.textContent ?? '', /待办事项/, 'heading from bound data rendered');
  assert.ok(container.querySelector('h1'), 'h1 text variant rendered');

  // ---- typing updates the data model ----
  const nativeValueSetter = Object.getOwnPropertyDescriptor(
    dom.window.HTMLInputElement.prototype,
    'value',
  )!.set!;
  await React.act(async () => {
    nativeValueSetter.call(input, '写一条 E2E 测试');
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  assert.equal(
    runtime.processor.model.getSurface(runtime.surfaceId)?.dataModel.get('/newTodo'),
    '写一条 E2E 测试',
  );

  // ---- Enter adds optimistically BEFORE the network responds ----
  await React.act(async () => {
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  // Optimistic: row is visible synchronously, while POST /api/actions is still in flight.
  await React.act(async () => {
    await sleep(0);
  });
  assert.equal(container.querySelectorAll('[role="checkbox"]').length, 4, 'optimistic row added');
  assert.match(container.textContent ?? '', /写一条 E2E 测试/);
  assert.equal((container.querySelector('input[placeholder="添加一条待办事项…"]') as HTMLInputElement).value, '', 'input cleared optimistically');

  await waitFor('server persisted new todo', async () => (await serverTodos()).some((t) => t.title === '写一条 E2E 测试'));
  await waitFor('SSE cleared pending', () => (runtime as any).pendingActions.size === 0);
  const afterAdd = await serverTodos();
  assert.equal(afterAdd.length, 4);
  assert.equal(container.querySelectorAll('[role="checkbox"]').length, 4);

  // ---- toggle is optimistic and converges ----
  const rows = () => Array.from(container.querySelectorAll('[data-a2ui-id="todos_list"] > *'));
  const targetTitle = '写一条 E2E 测试';
  const rowFor = (title: string) => rows().find((row) => row.textContent?.includes(title));
  const targetRow = rowFor(targetTitle)!;
  assert.ok(targetRow, 'row for new todo exists');
  const checkbox = targetRow.querySelector('[role="checkbox"]') as HTMLButtonElement;
  await React.act(async () => {
    checkbox.click();
  });
  await React.act(async () => {
    await sleep(0);
  });
  const currentCheckbox = rowFor(targetTitle)?.querySelector('[role="checkbox"]') as HTMLButtonElement | null;
  assert.equal(currentCheckbox?.getAttribute('data-state'), 'checked', 'checkbox toggled optimistically');
  const newTodoAfterToggle = afterAdd.find((t) => t.title === targetTitle)!;
  await waitFor('server toggled todo', async () => {
    const todos = await serverTodos();
    return todos.find((t) => t.id === newTodoAfterToggle.id)?.done === true;
  });
  await waitFor('pending cleared after toggle', () => (runtime as any).pendingActions.size === 0);

  // ---- failure rollback: deleted row reappears and a toast is shown ----
  failNextActionPost = true;
  const countBeforeFail = rows().length;
  const failTargetRow = rowFor('阅读 A2UI v1.0 协议与消息格式')!;
  const deleteButton = failTargetRow.querySelector('button[title="删除待办"]') as HTMLButtonElement;
  assert.ok(deleteButton, 'delete button rendered');
  await React.act(async () => {
    deleteButton.click();
  });
  // Optimistic removal happens before the server responds / SSE arrives.
  assert.equal(rows().length, countBeforeFail - 1, 'optimistic delete removes the row immediately');
  await React.act(async () => {
    await sleep(80);
  });
  await waitFor('rollback restores row', () => rows().length === countBeforeFail);
  await waitFor('error toast shown', () => (document.body.textContent ?? '').includes('服务器开小差了'));
  await waitFor('pending cleared after failure', () => (runtime as any).pendingActions.size === 0);
  assert.equal((await serverTodos()).length, 4, 'failed delete did not change server state');

  // ---- delete succeeds and converges ----
  const successTarget = rowFor(targetTitle)!;
  (successTarget.querySelector('button[title="删除待办"]') as HTMLButtonElement).click();
  await React.act(async () => {
    await sleep(0);
  });
  assert.equal(rows().length, 3, 'optimistic delete hides row');
  await waitFor('server deleted todo', async () => (await serverTodos()).length === 3);
  await waitFor('pending cleared after delete', () => (runtime as any).pendingActions.size === 0);
  assert.equal(container.querySelectorAll('[role="checkbox"]').length, 3);

  // ---- empty input does not send anything and keeps the input ----
  const input2 = container.querySelector('input[placeholder="添加一条待办事项…"]') as HTMLInputElement;
  await React.act(async () => {
    nativeValueSetter.call(input2, '   ');
    input2.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await React.act(async () => {
    input2.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await React.act(async () => {
    await sleep(40);
  });
  assert.equal(rows().length, 3, 'blank title not added');
  assert.equal(input2.value, '   ', 'blank draft is preserved');

  // ---- IME composition Enter is ignored ----
  await React.act(async () => {
    const composing = new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    Object.defineProperty(composing, 'isComposing', { value: true });
    input2.dispatchEvent(composing);
  });
  await React.act(async () => {
    await sleep(40);
  });
  assert.equal(rows().length, 3, 'Enter during IME composition must not submit');

  // ---- sequence gap triggers a snapshot resync and converges ----
  const externalId = 'todo_gap_' + Math.random().toString(36).slice(2, 10);
  await realFetch(`${API}/api/actions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actionId: 'act_gap_add_' + Date.now(),
      surfaceId: 'todo_list',
      name: 'add_todo',
      context: { title: '重同步验证', clientId: externalId },
      baseRevision: 0,
      clientTime: Date.now(),
    }),
  });
  await waitFor('SSE delivered external add', () =>
    rows().some((row) => row.textContent?.includes('重同步验证')),
  );
  assert.equal(rows().length, 4, 'external change arrived over SSE');

  // Pretend an envelope was missed: a far-ahead seq must trigger a snapshot resync.
  (runtime as any).handleEnvelope({
    seq: runtime.lastSeq + 50,
    revision: runtime.revision,
    messages: [],
  });
  await waitFor('resync finished', () => (runtime as any).resyncing === null);
  await waitFor('DOM still shows resynced data', () =>
    rows().some((row) => row.textContent?.includes('重同步验证')),
  );
  const serverSnap = (await (await realFetch(`${API}/api/pages/todos`)).json()) as any;
  assert.equal(runtime.lastSeq, serverSnap.seq, 'lastSeq converged after resync');
  assert.equal(runtime.revision, serverSnap.revision, 'revision converged after resync');

  // External delete (another tab) is applied by SSE without any local intent.
  await realFetch(`${API}/api/actions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actionId: 'act_gap_del_' + Date.now(),
      surfaceId: 'todo_list',
      name: 'delete_todo',
      context: { id: externalId },
      baseRevision: runtime.revision,
      clientTime: Date.now(),
    }),
  });
  await waitFor('external delete reflected', () => rows().length === 3);

  // ---- live debugger: structure tree, data model, event timeline, DOM highlight ----
  assert.equal(container.querySelectorAll('[data-a2ui-id="todo_row"]').length, 3, 'template rows carry debug markers');
  assert.equal(container.querySelectorAll('[data-a2ui-id="todo_title"][data-a2ui-path="/todos/0"]').length, 1);
  const treeTitles = Array.from(container.querySelectorAll('[data-a2ui-id]')).filter(
    (el) => el.getAttribute('data-a2ui-id') === 'todo_title',
  );
  assert.equal(treeTitles.length, 3, 'one DOM marker per rendered template instance');

  await React.act(async () => {
    g.__setDebugOpen(true);
  });
  const debuggerEl = () => document.querySelector('[data-slot="a2ui-debugger"]') as HTMLElement | null;
  await waitFor('debugger panel opens', () => debuggerEl()?.textContent?.includes('A2UI 调试器') ?? false);
  assert.equal(debuggerEl()!.querySelectorAll('[data-debug-node="todo_row"]').length, 3, 'component tree expands 3 template rows');
  assert.equal(debuggerEl()!.querySelector('[data-debug-node="todo_title"][data-debug-path="/todos/0"]')?.getAttribute('data-debug-path'), '/todos/0');
  assert.match(debuggerEl()!.textContent ?? '', /待办事项/, 'resolved binding preview shown in tree');

  // Data tab reflects edits immediately and flashes changed paths.
  await React.act(async () => {
    (document.querySelector('#a2ui-debug-tab-data') as HTMLButtonElement).click();
  });
  await waitFor('data tab lists data model', () => (debuggerEl()?.textContent ?? '').includes('实时数据模型'));
  assert.match(debuggerEl()!.textContent ?? '', /newTodo/);
  assert.match(debuggerEl()!.textContent ?? '', /把页面模板存进 SQLite/);
  const input3 = container.querySelector('input[placeholder="添加一条待办事项…"]') as HTMLInputElement;
  await React.act(async () => {
    nativeValueSetter.call(input3, '实时数据联动');
    input3.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await waitFor('data tab shows live draft', () => (debuggerEl()?.textContent ?? '').includes('实时数据联动'));
  assert.ok(debuggerEl()!.querySelector('.animate-debug-flash'), 'changed data path flashes');
  await React.act(async () => {
    nativeValueSetter.call(input3, '');
    input3.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });

  // Events tab contains the timeline of snapshot/optimistic/action/SSE/error/rollback/gap.
  await React.act(async () => {
    (document.querySelector('#a2ui-debug-tab-events') as HTMLButtonElement).click();
  });
  await waitFor('events tab lists events', () => (debuggerEl()?.querySelectorAll('[data-debug-event]').length ?? 0) > 0);
  for (const kind of ['snapshot', 'action', 'local', 'sse', 'error', 'rollback', 'gap']) {
    assert.ok(debuggerEl()!.querySelectorAll(`[data-debug-event="${kind}"]`).length >= 1, `event kind ${kind} recorded`);
  }
  const firstEventButton = debuggerEl()!.querySelector('[data-debug-event] button') as HTMLButtonElement;
  await React.act(async () => {
    firstEventButton.click();
  });
  await waitFor('event payload expands', () => firstEventButton.getAttribute('aria-expanded') === 'true');
  assert.ok(debuggerEl()!.querySelector('[data-debug-event] pre'), 'event detail JSON rendered');

  // Structure tab: selecting a template instance locates the element and shows props.
  await React.act(async () => {
    (document.querySelector('#a2ui-debug-tab-tree') as HTMLButtonElement).click();
  });
  const nodeButton = debuggerEl()!.querySelector(
    '[data-debug-node="todo_title"][data-debug-path="/todos/0"] button',
  ) as HTMLButtonElement;
  await React.act(async () => {
    nodeButton.click();
  });
  await waitFor('component selection shows detail', () => (debuggerEl()?.textContent ?? '').includes('原始属性'));
  await waitFor('highlight overlay rendered', () => !!document.querySelector('[data-debug-highlight="todo_title"][data-debug-highlight-path="/todos/0"]'));
  assert.match(debuggerEl()!.textContent ?? '', /解析后的属性/);
  assert.equal(runtime.revision >= 0, true);

  // Close via the panel's close button.
  await React.act(async () => {
    (debuggerEl()!.querySelector('[aria-label="关闭调试器"]') as HTMLButtonElement).click();
  });
  await waitFor('debugger panel closes', () => !debuggerEl());
  assert.equal(document.querySelector('[data-debug-highlight]'), null, 'highlight overlay removed on close');

  // ---- showcase template: rich sections, charts, table, tabs, controls ----
  const dataValue = (path: string) =>
    runtime.processor.model.getSurface(runtime.surfaceId)?.dataModel.get(path);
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

  await React.act(async () => {
    root.unmount();
  });
  runtime.dispose();

  assert.deepEqual(consoleErrors, [], `unexpected console errors:\n${consoleErrors.join('\n')}`);
  console.log('\n✓ E2E passed: bootstrap, SSE, optimistic add/toggle/delete, rollback, IME guard, empty-title guard, gap resync, multi-tab sync, live debugger, showcase sections/tabs/charts/controls');
}

const originalError = console.error;
console.error = (...args: unknown[]) => {
  const text = args.map(String).join(' ');
  // Ignore React act warnings triggered by the SSE bridge outside act().
  if (!text.includes('not wrapped in act')) consoleErrors.push(text);
  originalError(...args);
};

main()
  .catch((error) => {
    console.error('\n✗ E2E failed:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    server.kill('SIGTERM');
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        rmSync(dbFile + suffix, { force: true });
      } catch {
        /* ignore */
      }
    }
    setTimeout(() => process.exit(process.exitCode ?? 0), 100);
  });
