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
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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
    A2UI_LLM_API_KEY: '',
    OPENAI_API_KEY: '',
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
  const { ChatPanel } = await import('@/chat/chat-panel');

  const runtime = new SurfaceRuntime();

  function Harness() {
    const surfaces = React.useSyncExternalStore(runtime.subscribe, runtime.getSurfaces);
    const status = React.useSyncExternalStore(runtime.subscribeStatus, runtime.getStatus);
    const [debugOpen, setDebugOpen] = React.useState(false);
    const [chatOpen, setChatOpen] = React.useState(false);
    g.__setDebugOpen = setDebugOpen;
    g.__setChatOpen = setChatOpen;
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
      React.createElement(ChatPanel as any, {
        open: chatOpen,
        onOpenChange: setChatOpen,
        surfaceId: runtime.surfaceId,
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

  // ============================================================
  // Chat editing panel + MCP capability catalog
  // ============================================================
  const originalSnap = (await (await realFetch(`${API}/api/pages/todos`)).json()) as any;
  const fetchSnapshot = async () =>
    (await (await realFetch(`${API}/api/pages/todos`)).json()) as any;
  const rootOf = (snap: any) =>
    snap.components.find((component: any) => component.id === 'root') as { children: string[] };
  const previewNow = () =>
    container.querySelector(
      '[data-a2ui-id="theme_preview"] [data-slot="theme-preview"]',
    ) as HTMLElement | null;

  // GET /api/mcp returns the full capability + data catalog for the surface.
  const mcpRes = await realFetch(`${API}/api/mcp?surface=todo_list`);
  assert.equal(mcpRes.status, 200);
  const mcp = (await mcpRes.json()) as any;
  assert.equal(mcp.ok, true);
  assert.equal(mcp.server.name, 'a2ui-surface-hub');
  assert.equal(mcp.server.protocolVersion, '2024-11-05');
  assert.equal(mcp.server.rpcEndpoint, '/api/mcp');
  assert.equal(mcp.surface.surfaceId, 'todo_list');
  assert.equal(mcp.surface.route, '/todos');
  assert.equal(mcp.planner.mode, 'local');
  assert.equal(mcp.planner.configured, false);
  assert.deepEqual(
    mcp.dataSources.map((source: any) => source.id),
    ['todos', 'ui_state', 'template_layout', 'template_texts', 'demo_charts', 'demo_content'],
  );
  assert.deepEqual(
    mcp.tools.map((tool: any) => tool.name),
    [
      'edit_text',
      'set_ui_state',
      'set_section_visible',
      'move_section',
      'add_todo',
      'set_todo_done',
      'delete_todo',
      'reset_template',
    ],
  );
  for (const tool of mcp.tools) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.ok(typeof tool.samplePrompt === 'string' && tool.samplePrompt.length > 0);
  }
  const todosResource = mcp.dataSources
    .flatMap((source: any) => source.resources)
    .find((resource: any) => resource.path === '/todos');
  assert.equal(todosResource.uri, 'a2ui://surfaces/todo_list/todos');
  assert.equal(todosResource.editable, true);
  assert.deepEqual(todosResource.editableVia, ['add_todo', 'set_todo_done', 'delete_todo']);
  assert.equal(todosResource.value.length, 3);
  const uiSource = mcp.dataSources.find((source: any) => source.id === 'ui_state');
  assert.equal(uiSource.resources.length, 17);
  const accentResource = uiSource.resources.find((resource: any) => resource.path === '/ui/accent');
  assert.equal(accentResource.value, 'violet');
  assert.match(accentResource.schemaNote, /zinc \| violet \| blue \| emerald \| rose \| orange/);
  const editableResource = mcp.dataSources
    .flatMap((source: any) => source.resources)
    .find((resource: any) => resource.path === '/@template/editable-texts');
  assert.ok(editableResource.value.length > 200, 'all static text nodes exposed');
  assert.ok(
    editableResource.value.some(
      (item: any) => item.nodeId === 'hero_title' && item.text.includes('把设计系统'),
    ),
  );
  assert.ok(mcp.editableTexts.some((item: any) => item.nodeId === 'hero_lead' && item.field === 'text'));
  assert.equal((await realFetch(`${API}/api/mcp?surface=missing`)).status, 404);

  // Open the chat drawer from the harness.
  await React.act(async () => {
    g.__setChatOpen(true);
  });
  const chatEl = () => document.querySelector('[data-slot="a2ui-chat-panel"]') as HTMLElement | null;
  const chatTextarea = () =>
    document.querySelector('textarea[aria-label="输入页面修改指令"]') as HTMLTextAreaElement | null;
  const nativeTextareaSetter = Object.getOwnPropertyDescriptor(
    dom.window.HTMLTextAreaElement.prototype,
    'value',
  )!.set!;
  await waitFor('chat panel opens', () => (chatEl()?.textContent ?? '').includes('对话编辑页面'));
  await waitFor('chat history + planner loaded', () =>
    (chatEl()?.textContent ?? '').includes('用自然语言实时修改当前页面'),
  );
  assert.match(chatEl()!.textContent ?? '', /todo_list · 本地规划器/);
  assert.ok(chatTextarea(), 'chat textarea rendered');
  assert.equal(
    (document.querySelector('#a2ui-chat-tab-chat') as HTMLElement).getAttribute('aria-selected'),
    'true',
  );

  const setChatDraft = async (value: string) => {
    const textarea = chatTextarea();
    assert.ok(textarea, 'chat textarea should exist');
    await React.act(async () => {
      nativeTextareaSetter.call(textarea, value);
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    assert.equal(chatTextarea()!.value, value);
  };
  const assistantMessages = () =>
    Array.from(chatEl()?.querySelectorAll('[data-role="assistant"]') ?? []) as HTMLElement[];
  const sendChat = async (message: string, via: 'enter' | 'click' = 'click') => {
    const beforeAssistants = assistantMessages().length;
    const beforeUsers = chatEl()?.querySelectorAll('[data-role="user"]').length ?? 0;
    await setChatDraft(message);
    await React.act(async () => {
      if (via === 'enter') {
        chatTextarea()!.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      } else {
        (document.querySelector('button[aria-label="发送修改指令"]') as HTMLButtonElement).click();
      }
    });
    await waitFor(`assistant reply for ${message}`, () => {
      const el = chatEl();
      return (
        (el?.querySelectorAll('[data-role="assistant"]').length ?? 0) === beforeAssistants + 1 &&
        (el?.querySelectorAll('[data-role="user"]').length ?? 0) === beforeUsers + 1
      );
    });
  };

  // Shift+Enter must not submit.
  await setChatDraft('未发送的草稿');
  await React.act(async () => {
    chatTextarea()!.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await sleep(30);
  });
  assert.equal(chatEl()!.querySelectorAll('[data-role="user"]').length, 0, 'Shift+Enter does not send');
  assert.equal(chatTextarea()!.value, '未发送的草稿');
  await setChatDraft('');

  // ---- 1. edit copy via Enter: SSE updateComponents rerenders live ----
  await sendChat('把 hero_title 的文案改成「把想法装进数据库。」', 'enter');
  await waitFor(
    'hero title rerendered from chat edit',
    () => container.querySelector('[data-a2ui-id="hero_title"]')?.textContent === '把想法装进数据库。',
  );
  const firstAssistant = assistantMessages()[0];
  assert.match(
    firstAssistant.textContent ?? '',
    /已把「hero_title」的文案改为「把想法装进数据库。」/,
  );
  assert.equal(
    firstAssistant.querySelectorAll('ul[aria-label="已应用的修改"] li').length,
    1,
    'applied operation chip shown',
  );
  assert.equal(
    chatEl()!.querySelector('[data-role="user"]')?.textContent?.includes(
      '把 hero_title 的文案改成「把想法装进数据库。」',
    ),
    true,
  );
  const snapAfterText = await fetchSnapshot();
  assert.equal(
    snapAfterText.components.find((component: any) => component.id === 'hero_title').text,
    '把想法装进数据库。',
  );
  assert.ok(snapAfterText.revision > originalSnap.revision, 'server revision bumped');
  await waitFor('runtime converged after text edit', () => runtime.lastSeq === snapAfterText.seq && runtime.revision === snapAfterText.revision);

  // ---- 2. theme token via chat: updateDataModel /ui/accent rerenders bindings ----
  await sendChat('把强调色换成 blue');
  await waitFor('accent blue applied via SSR/SSE', () => dataValue('/ui/accent') === 'blue');
  assert.equal(
    container.querySelector('[data-a2ui-id="themes_accent_value"]')?.textContent,
    'blue',
  );
  const blueSwatch = Array.from(
    container.querySelectorAll('[data-a2ui-id="themes_accent_swatches"] button'),
  ).find((button) => button.textContent?.includes('Blue'));
  assert.ok(blueSwatch, 'Blue swatch exists');
  assert.equal(blueSwatch.getAttribute('aria-pressed'), 'true');
  assert.equal(
    previewNow()?.style.getPropertyValue('--tp-primary'),
    'oklch(0.546 0.245 262.881)',
    'ThemePreview accent token follows chat edit',
  );
  const snapAfterAccent = await fetchSnapshot();
  assert.equal(snapAfterAccent.data.ui.accent, 'blue');

  // ---- 3. direct /ui path + radius ----
  await sendChat('把 /ui/radius 设为 0.5');
  await waitFor('radius updated via chat', () => dataValue('/ui/radius') === 0.5);
  assert.equal(previewNow()?.style.getPropertyValue('--tp-radius'), '0.5rem');
  assert.equal(
    container
      .querySelector('[data-a2ui-id="themes_radius_slider"] [role="slider"]')
      ?.getAttribute('aria-valuenow'),
    '0.5',
  );
  assert.equal((await fetchSnapshot()).data.ui.radius, 0.5);

  // ---- 4. invalid operation is reported, previous state stays intact ----
  await sendChat('把 /ui/accent 设为 magenta');
  const invalidReply = assistantMessages().at(-1)!;
  assert.match(invalidReply.textContent ?? '', /未执行/);
  assert.match(invalidReply.textContent ?? '', /accent 必须是/);
  assert.ok(invalidReply.querySelector('[role="alert"]'), 'validation error listed in bubble');
  assert.equal(dataValue('/ui/accent'), 'blue');
  assert.equal((await fetchSnapshot()).data.ui.accent, 'blue');

  // ---- 5. section hide/show/move edits root.children ----
  await sendChat('隐藏图表区块');
  await waitFor(
    'charts section hidden from render tree',
    () => container.querySelector('[data-a2ui-id="charts_section"]') === null,
  );
  const hiddenSnap = await fetchSnapshot();
  assert.ok(!rootOf(hiddenSnap).children.includes('charts_section'));
  assert.ok(hiddenSnap.components.some((component: any) => component.id === 'charts_section'));
  assert.ok(
    hiddenSnap.components.some((component: any) => component.id === 'charts_bar_chart'),
    'hidden section nodes remain in SQLite template',
  );
  await sendChat('显示图表区块');
  await waitFor(
    'charts section shown again',
    () => container.querySelector('[data-a2ui-id="charts_section"]') !== null,
  );
  const shownOrder = rootOf(await fetchSnapshot()).children;
  assert.ok(
    shownOrder.indexOf('charts_section') < shownOrder.indexOf('themes_section'),
    'canonical order preserved on re-show',
  );
  await sendChat('把主题工坊移到图表前面');
  await waitFor('themes moved before charts in DOM', () => {
    const themesEl = container.querySelector('[data-a2ui-id="themes_section"]');
    const chartsEl = container.querySelector('[data-a2ui-id="charts_section"]');
    return Boolean(
      themesEl &&
        chartsEl &&
        themesEl.compareDocumentPosition(chartsEl) &
          dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
  const movedOrder = rootOf(await fetchSnapshot()).children;
  assert.equal(movedOrder.indexOf('themes_section'), movedOrder.indexOf('charts_section') - 1);

  // ---- 6. todo operations from chat apply to SQLite + SSE /todos ----
  await sendChat('添加待办：验证对话编辑');
  await waitFor(
    'todo added through chat',
    () => rows().length === 4 && (rowFor('验证对话编辑')?.textContent ?? '').includes('验证对话编辑'),
  );
  assert.ok((await serverTodos()).some((todo) => todo.title === '验证对话编辑'));
  await sendChat('完成待办：验证对话编辑');
  await waitFor('todo completed through chat', () => {
    const checkbox = rowFor('验证对话编辑')?.querySelector('[role="checkbox"]') as HTMLElement | null;
    return checkbox?.getAttribute('data-state') === 'checked';
  });
  assert.equal(
    (await serverTodos()).find((todo) => todo.title === '验证对话编辑')?.done,
    true,
  );
  await sendChat('删除待办：验证对话编辑');
  await waitFor('todo deleted through chat', () => rows().length === 3 && !rowFor('验证对话编辑'));
  assert.ok(!(await serverTodos()).some((todo) => todo.title === '验证对话编辑'));

  // ---- 7. API validation + batch todo ops (clear completed) ----
  const postChat = (body: unknown) =>
    realFetch(`${API}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const blankMessage = await postChat({ surfaceId: 'todo_list', message: '   ' });
  assert.equal(blankMessage.status, 400);
  const blankBody = (await blankMessage.json()) as any;
  assert.equal(blankBody.ok, false);
  assert.equal(blankBody.error.code, 'VALIDATION');
  const missingSurface = await postChat({ surfaceId: 'does_not_exist', message: '添加待办：x' });
  assert.equal(missingSurface.status, 404);
  assert.equal(((await missingSurface.json()) as any).error.code, 'NOT_FOUND');
  assert.equal((await realFetch(`${API}/api/chat?surface=does_not_exist`)).status, 404);

  const addDone = (await (
    await postChat({ surfaceId: 'todo_list', message: '添加待办：已完成测试项' })
  ).json()) as any;
  assert.equal(addDone.ok, true);
  assert.equal(addDone.applied[0].type, 'add_todo');
  await waitFor('API-added todo synced', () => rows().length === 4 && !!rowFor('已完成测试项'));
  const markDone = (await (
    await postChat({ surfaceId: 'todo_list', message: '完成待办：已完成测试项' })
  ).json()) as any;
  assert.equal(markDone.applied[0].type, 'set_todo_done');
  await sleep(30);
  const addStay = (await (
    await postChat({ surfaceId: 'todo_list', message: '添加待办：保持未完成项' })
  ).json()) as any;
  assert.equal(addStay.ok, true);
  await waitFor('two API todos synced', () => rows().length === 5);
  const clearDone = (await (
    await postChat({ surfaceId: 'todo_list', message: '清空已完成' })
  ).json()) as any;
  assert.equal(clearDone.ok, true);
  assert.equal(clearDone.applied.length, 2);
  assert.ok(clearDone.applied.every((item: any) => item.type === 'delete_todo'));
  assert.equal(
    (await serverTodos()).some((todo) => todo.title === '已完成测试项'),
    false,
  );
  assert.equal(
    (await serverTodos()).some((todo) => todo.title === '阅读 A2UI v1.0 协议与消息格式'),
    false,
  );
  assert.equal(
    (await serverTodos()).some((todo) => todo.title === '保持未完成项'),
    true,
  );
  await waitFor(
    'clear completed synced',
    () =>
      rows().length === 3 &&
      !rowFor('已完成测试项') &&
      !rowFor('阅读 A2UI v1.0 协议与消息格式') &&
      !!rowFor('保持未完成项'),
  );
  const cleanup = (await (
    await postChat({ surfaceId: 'todo_list', message: '删除待办：保持未完成项' })
  ).json()) as any;
  assert.equal(cleanup.ok, true);
  await waitFor('cleanup todo synced', () => rows().length === 2);

  // ---- 8. MCP JSON-RPC 2.0 endpoint ----
  const rpc = (payload: unknown) =>
    realFetch(`${API}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  const initBody = (await (
    await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } },
    })
  ).json()) as any;
  assert.equal(initBody.jsonrpc, '2.0');
  assert.equal(initBody.id, 1);
  assert.equal(initBody.result.protocolVersion, '2024-11-05');
  assert.equal(initBody.result.serverInfo.name, 'a2ui-surface-hub');
  assert.ok(initBody.result.capabilities.tools);
  assert.ok(initBody.result.capabilities.resources);

  const notification = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notification.status, 202);
  assert.equal(await notification.text(), '');

  const toolsBody = (await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()) as any;
  assert.deepEqual(
    toolsBody.result.tools.map((tool: any) => tool.name),
    mcp.tools.map((tool: any) => tool.name),
  );
  assert.deepEqual(toolsBody.result.tools[0].inputSchema.required, ['nodeId', 'text']);
  assert.equal(toolsBody.result.tools[0].inputSchema.additionalProperties, false);

  const resListBody = (await (
    await rpc({ jsonrpc: '2.0', id: 3, method: 'resources/list' })
  ).json()) as any;
  const uris = resListBody.result.resources.map((resource: any) => resource.uri);
  assert.ok(uris.includes('a2ui://surfaces/todo_list/todos'), 'resources/list has /todos');
  assert.ok(uris.includes('a2ui://surfaces/todo_list/ui/accent'), 'resources/list has /ui/accent');
  assert.ok(
    uris.includes('a2ui://surfaces/todo_list/template/editable-texts'),
    'resources/list has editable-texts',
  );
  assert.ok(
    uris.includes('a2ui://surfaces/todo_list/demo/charts/traffic'),
    'resources/list has charts traffic',
  );
  assert.equal(uris.length, 38);

  const readRadius = (await (
    await rpc({
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'a2ui://surfaces/todo_list/ui/radius' },
    })
  ).json()) as any;
  assert.equal(JSON.parse(readRadius.result.contents[0].text), 0.5);
  const readTexts = (await (
    await rpc({
      jsonrpc: '2.0',
      id: 5,
      method: 'resources/read',
      params: { uri: 'a2ui://surfaces/todo_list/template/editable-texts' },
    })
  ).json()) as any;
  const editableTextsValue = JSON.parse(readTexts.result.contents[0].text) as any[];
  assert.ok(
    editableTextsValue.some(
      (item) => item.nodeId === 'hero_title' && item.text === '把想法装进数据库。',
    ),
  );
  assert.equal(
    ((await (
      await rpc({
        jsonrpc: '2.0',
        id: 6,
        method: 'resources/read',
        params: { uri: 'a2ui://surfaces/todo_list/nope' },
      })
    ).json()) as any).error.code,
    -32602,
  );
  assert.equal(
    ((await (await rpc({ jsonrpc: '2.0', id: 7, method: 'foo/bar' })).json()) as any).error.code,
    -32601,
  );
  assert.equal(
    ((await (
      await rpc({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'edit_text', arguments: { nodeId: 'cta_title' } },
      })
    ).json()) as any).error.code,
    -32602,
  );
  assert.equal(
    ((await (
      await rpc({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { surfaceId: 'todo_list', name: 'delete_page', arguments: {} },
      })
    ).json()) as any).error.code,
    -32602,
  );

  const mcpEdit = (await (
    await rpc({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        surfaceId: 'todo_list',
        name: 'edit_text',
        arguments: { nodeId: 'cta_title', text: '现在就开始构建' },
      },
    })
  ).json()) as any;
  assert.equal(mcpEdit.result.isError, false);
  assert.equal(mcpEdit.result.structuredContent.surfaceId, 'todo_list');
  assert.equal(mcpEdit.result.structuredContent.changed, true);
  assert.equal(mcpEdit.result.structuredContent.applied[0].type, 'edit_text');
  assert.match(mcpEdit.result.content[0].text, /cta_title/);
  await waitFor(
    'MCP tools/call edit rerendered via SSE',
    () => (container.querySelector('[data-a2ui-id="cta_title"]')?.textContent ?? '') === '现在就开始构建',
  );

  // ---- 9. MCP capability panel tab: catalog, search, sample prompts ----
  const clickChatTab = async (tabId: string) => {
    await React.act(async () => {
      (document.querySelector(`#${tabId}`) as HTMLButtonElement).click();
      await sleep(0);
    });
  };
  await clickChatTab('a2ui-chat-tab-mcp');
  const mcpPanel = () => document.querySelector('#a2ui-chat-panel-mcp') as HTMLElement | null;
  await waitFor(
    'MCP tab renders catalog',
    () => (mcpPanel()?.textContent ?? '').includes('MCP 工具能力（8）'),
  );
  const mcpPanelText = mcpPanel()?.textContent ?? '';
  assert.match(mcpPanelText, /a2ui-surface-hub/);
  assert.match(mcpPanelText, /MCP 2024-11-05/);
  assert.match(mcpPanelText, /POST \/api\/mcp/);
  assert.match(mcpPanelText, /MCP 数据（38）/);
  assert.match(mcpPanelText, /待办事项 \/todos/);
  assert.match(mcpPanelText, /UI 状态与主题令牌/);
  assert.match(mcpPanelText, /页面模板布局/);
  assert.match(mcpPanelText, /可编辑文案节点/);
  assert.match(mcpPanelText, /a2ui:\/\/surfaces\/todo_list\/todos/);
  assert.match(mcpPanelText, /可编辑/);
  assert.match(mcpPanelText, /只读/);
  for (const toolName of mcp.tools.map((tool: any) => tool.name)) {
    assert.ok(mcpPanelText.includes(toolName), `MCP panel lists tool ${toolName}`);
  }

  const searchInput = mcpPanel()!.querySelector(
    'input[aria-label="搜索可编辑文案节点"]',
  ) as HTMLInputElement | null;
  assert.ok(searchInput, 'editable text search rendered');
  await React.act(async () => {
    nativeValueSetter.call(searchInput, 'hero_title');
    searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await waitFor(
    'editable text filter applies',
    () =>
      !!mcpPanel()?.querySelector('button[aria-label="引用节点 hero_title"]') &&
      !mcpPanel()?.querySelector('button[aria-label="引用节点 cta_title"]'),
  );
  await React.act(async () => {
    (mcpPanel()!.querySelector('button[aria-label="引用节点 hero_title"]') as HTMLButtonElement).click();
    await sleep(0);
  });
  await waitFor('text node sample fills draft', () => chatTextarea()?.value === '把 hero_title 改成 ');
  assert.equal(
    (document.querySelector('#a2ui-chat-tab-chat') as HTMLElement).getAttribute('aria-selected'),
    'true',
  );

  await clickChatTab('a2ui-chat-tab-mcp');
  const sampleTool = document.querySelector(
    'button[aria-label="使用示例：set_ui_state"]',
  ) as HTMLButtonElement | null;
  assert.ok(sampleTool, 'tool sample button rendered');
  await React.act(async () => {
    sampleTool.click();
    await sleep(0);
  });
  await waitFor('tool sample fills draft', () => chatTextarea()?.value === '把强调色换成 emerald');
  await setChatDraft('');

  // ---- 10. reset template restores components, order and /ui/* defaults ----
  await sendChat('重置页面模板');
  await waitFor(
    'reset restored hero text',
    () => (container.querySelector('[data-a2ui-id="hero_title"]')?.textContent ?? '').includes('把设计系统'),
  );
  await waitFor(
    'reset restored UI defaults via updateDataModel',
    () =>
      dataValue('/ui/accent') === 'violet' &&
      dataValue('/ui/base') === 'zinc' &&
      dataValue('/ui/radius') === 0.625 &&
      dataValue('/ui/role') === 'engineer' &&
      dataValue('/ui/notifications') === true &&
      dataValue('/ui/tabDemo') === 'overview' &&
      dataValue('/ui/codeTab') === 'template',
  );
  assert.ok(container.querySelector('[data-a2ui-id="charts_section"]'), 'charts visible after reset');
  await waitFor('reset restored canonical section order', () => {
    const chartsEl = container.querySelector('[data-a2ui-id="charts_section"]');
    const themesEl = container.querySelector('[data-a2ui-id="themes_section"]');
    return Boolean(
      chartsEl &&
        themesEl &&
        chartsEl.compareDocumentPosition(themesEl) &
          dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
  assert.equal(previewNow()?.style.getPropertyValue('--tp-primary'), 'oklch(0.541 0.281 293.009)');
  assert.equal(previewNow()?.style.getPropertyValue('--tp-radius'), '0.625rem');
  assert.match(assistantMessages().at(-1)?.textContent ?? '', /重置页面模板/);
  const resetSnap = await fetchSnapshot();
  assert.deepEqual(
    resetSnap.components,
    originalSnap.components,
    'reset template equals original SQLite template',
  );
  assert.deepEqual(rootOf(resetSnap).children, [
    'hero_section',
    'dashboard_section',
    'components_section',
    'blocks_section',
    'charts_section',
    'themes_section',
    'protocol_section',
    'cta_section',
    'site_footer',
  ]);
  assert.deepEqual(resetSnap.data.ui, originalSnap.data.ui, 'UI overrides cleared in SQLite');
  await waitFor(
    'runtime converged after reset',
    () => runtime.lastSeq === resetSnap.seq && runtime.revision === resetSnap.revision,
  );
  const mcpAfterReset = (await (await realFetch(`${API}/api/mcp?surface=todo_list`)).json()) as any;
  assert.equal(
    mcpAfterReset.dataSources
      .find((source: any) => source.id === 'ui_state')
      .resources.find((resource: any) => resource.path === '/ui/accent').value,
    'violet',
  );

  // ---- 11. persisted chat history + clear ----
  const history = (await (await realFetch(`${API}/api/chat?surface=todo_list`)).json()) as any;
  assert.equal(history.ok, true);
  assert.equal(history.surfaceId, 'todo_list');
  assert.equal(history.planner.mode, 'local');
  assert.equal(history.planner.configured, false);
  assert.ok(history.messages.length >= 18, 'user + assistant messages persisted');
  assert.equal(history.messages[0].role, 'user');
  assert.equal(history.messages[0].content, '把 hero_title 的文案改成「把想法装进数据库。」');
  for (let index = 0; index < history.messages.length; index += 2) {
    assert.equal(history.messages[index].role, 'user');
    assert.equal(history.messages[index + 1].role, 'assistant');
  }
  const resetHistoryEntry = history.messages.find(
    (message: any) =>
      message.role === 'assistant' &&
      message.meta?.applied?.some((item: any) => item.type === 'reset_template'),
  );
  assert.ok(resetHistoryEntry, 'reset assistant message stored with meta');
  assert.equal(resetHistoryEntry.meta.operations[0].type, 'reset_template');
  assert.equal(typeof resetHistoryEntry.meta.revision, 'number');
  assert.equal(typeof resetHistoryEntry.meta.seq, 'number');
  const clearHistoryRes = await realFetch(`${API}/api/chat?surface=todo_list`, { method: 'DELETE' });
  assert.equal(clearHistoryRes.status, 200);
  const clearedHistory = (await (
    await realFetch(`${API}/api/chat?surface=todo_list`)
  ).json()) as any;
  assert.deepEqual(clearedHistory.messages, []);
  assert.equal(
    (await realFetch(`${API}/api/chat?surface=does_not_exist`, { method: 'DELETE' })).status,
    404,
  );

  await React.act(async () => {
    root.unmount();
  });
  runtime.dispose();

  // ---- 12. configured LLM falls back to local planner on failure ----
  const llmPort = PORT + 1;
  const LLM_API = `http://127.0.0.1:${llmPort}`;
  const llmDb = `/tmp/opencode/a2ui-e2e-llm-${process.pid}.db`;
  for (const suffix of ['', '-wal', '-shm']) rmSync(llmDb + suffix, { force: true });
  const llmServer: ChildProcess = spawn(tsxBin, ['server/index.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(llmPort),
      A2UI_DB_PATH: llmDb,
      A2UI_LLM_API_KEY: 'test-key',
      A2UI_LLM_BASE_URL: 'http://127.0.0.1:9/v1',
      A2UI_LLM_MODEL: 'test-fallback-model',
      A2UI_LLM_TIMEOUT_MS: '800',
      OPENAI_API_KEY: '',
      PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ''}`,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let llmStderr = '';
  llmServer.stderr?.on('data', (chunk) => {
    llmStderr += String(chunk);
  });
  try {
    let llmUp = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const res = await realFetch(`${LLM_API}/api/health`);
        if (res.ok) {
          llmUp = true;
          break;
        }
      } catch {
        /* not up yet */
      }
      await sleep(100);
    }
    assert.ok(llmUp, `LLM fallback server did not start: ${llmStderr}`);
    const llmCatalog = (await (await realFetch(`${LLM_API}/api/mcp?surface=todo_list`)).json()) as any;
    assert.equal(llmCatalog.planner.mode, 'llm');
    assert.equal(llmCatalog.planner.configured, true);
    assert.equal(llmCatalog.planner.model, 'test-fallback-model');
    const fallback = (await (
      await realFetch(`${LLM_API}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surfaceId: 'todo_list',
          message: '把 hero_title 的文案改成「回退规划器生效」',
        }),
      })
    ).json()) as any;
    assert.equal(fallback.ok, true);
    assert.equal(fallback.planner.mode, 'local');
    assert.equal(fallback.planner.configured, true);
    assert.equal(fallback.planner.model, 'local-rule-planner');
    assert.ok(
      typeof fallback.fallbackReason === 'string' && fallback.fallbackReason.length > 0,
      'fallback reason reported',
    );
    assert.equal(fallback.applied[0].type, 'edit_text');
    assert.equal(fallback.changed, true);
    const llmSnap = (await (await realFetch(`${LLM_API}/api/pages/todos`)).json()) as any;
    assert.equal(
      llmSnap.components.find((component: any) => component.id === 'hero_title').text,
      '回退规划器生效',
    );
    const llmHistory = (await (
      await realFetch(`${LLM_API}/api/chat?surface=todo_list`)
    ).json()) as any;
    const lastLlmAssistant = llmHistory.messages.at(-1);
    assert.equal(lastLlmAssistant.meta.planner.mode, 'local');
    assert.ok(lastLlmAssistant.meta.fallbackReason);
  } finally {
    llmServer.kill('SIGTERM');
    await sleep(150);
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        rmSync(llmDb + suffix, { force: true });
      } catch {
        /* ignore */
      }
    }
  }

  // ---- 13. LLM agent exposes MCP tools and edits the page live mid-loop ----
  const agentPort = PORT + 2;
  const AGENT_API = `http://127.0.0.1:${agentPort}`;
  const agentDb = `/tmp/opencode/a2ui-e2e-agent-${process.pid}.db`;
  for (const suffix of ['', '-wal', '-shm']) rmSync(agentDb + suffix, { force: true });

  const agentRequests: Array<{ headers: Record<string, any>; payload: any }> = [];
  let releaseFinalReply!: () => void;
  const finalReplyGate = new Promise<void>((resolveGate) => {
    releaseFinalReply = resolveGate;
  });
  let secondRequestArrived = false;
  let midLoopSnapshot: any = null;
  const mockLlm = createHttpServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const payload = JSON.parse(raw);
    agentRequests.push({ headers: req.headers, payload });
    res.setHeader('Content-Type', 'application/json');
    if (agentRequests.length === 1) {
      res.end(
        JSON.stringify({
          id: 'chatcmpl-mock-1',
          object: 'chat.completion',
          choices: [
            {
              index: 0,
              finish_reason: 'tool_calls',
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_edit_ok',
                    type: 'function',
                    function: {
                      name: 'edit_text',
                      arguments: JSON.stringify({ nodeId: 'hero_title', text: 'LLM 通过 MCP 实时生成' }),
                    },
                  },
                  {
                    id: 'call_edit_bad',
                    type: 'function',
                    function: {
                      name: 'edit_text',
                      arguments: JSON.stringify({ nodeId: 'cta_missing_node', text: '不存在' }),
                    },
                  },
                  {
                    id: 'call_theme_ok',
                    type: 'function',
                    function: {
                      name: 'set_ui_state',
                      arguments: JSON.stringify({ path: '/ui/accent', value: 'emerald' }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      );
      return;
    }
    secondRequestArrived = true;
    // Pause the final LLM reply so the test can verify the page already
    // changed via SSE while the agent loop is still awaiting the model.
    midLoopSnapshot = await (await realFetch(`${AGENT_API}/api/pages/todos`)).json();
    await finalReplyGate;
    res.end(
      JSON.stringify({
        id: 'chatcmpl-mock-2',
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content: '已完成页面与主题更新。' },
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolveListen) => mockLlm.listen(0, '127.0.0.1', resolveListen));
  const mockLlmPort = (mockLlm.address() as AddressInfo).port;

  const agentServer: ChildProcess = spawn(tsxBin, ['server/index.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(agentPort),
      A2UI_DB_PATH: agentDb,
      A2UI_LLM_API_KEY: 'test-key',
      OPENAI_API_KEY: '',
      A2UI_LLM_BASE_URL: `http://127.0.0.1:${mockLlmPort}/v1`,
      A2UI_LLM_MODEL: 'mock-mcp-agent',
      A2UI_LLM_TIMEOUT_MS: '5000',
      PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ''}`,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let agentStderr = '';
  agentServer.stderr?.on('data', (chunk) => {
    agentStderr += String(chunk);
  });
  const sseAbort = new AbortController();
  try {
    let agentUp = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        if ((await realFetch(`${AGENT_API}/api/health`)).ok) {
          agentUp = true;
          break;
        }
      } catch {
        /* not up yet */
      }
      await sleep(100);
    }
    assert.ok(agentUp, `LLM agent server did not start: ${agentStderr}`);

    const agentCatalog = (await (
      await realFetch(`${AGENT_API}/api/mcp?surface=todo_list`)
    ).json()) as any;
    assert.equal(agentCatalog.planner.mode, 'llm');
    assert.equal(agentCatalog.planner.configured, true);
    assert.equal(agentCatalog.planner.model, 'mock-mcp-agent');
    const mcpToolNames = agentCatalog.tools.map((tool: any) => tool.name);

    // Subscribe to SSE before sending the chat message.
    const sseEvents: any[] = [];
    const sseRes = await realFetch(`${AGENT_API}/api/stream?surface=todo_list&since=0`, {
      headers: { Accept: 'text/event-stream' },
      signal: sseAbort.signal,
    });
    assert.equal(sseRes.status, 200);
    const sseReader = sseRes.body!.getReader();
    const sseDecoder = new TextDecoder();
    const pumpSse = (async () => {
      let buffer = '';
      let dataLines: string[] = [];
      try {
        for (;;) {
          const { done, value } = await sseReader.read();
          if (done) break;
          buffer += sseDecoder.decode(value, { stream: true });
          let newline = buffer.indexOf('\n');
          while (newline >= 0) {
            const line = buffer.slice(0, newline).replace(/\r$/, '');
            buffer = buffer.slice(newline + 1);
            if (line === '') {
              if (dataLines.length > 0) sseEvents.push(JSON.parse(dataLines.join('\n')));
              dataLines = [];
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trimStart());
            }
            newline = buffer.indexOf('\n');
          }
        }
      } catch {
        /* aborted at cleanup */
      }
    })();

    let agentChatSettled = false;
    const agentChatPromise = realFetch(`${AGENT_API}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        surfaceId: 'todo_list',
        message: '把主标题改成「LLM 通过 MCP 实时生成」并换成 emerald 主题',
      }),
    }).then(async (res) => ({ res, body: (await res.json()) as any }));
    const settledChat = agentChatPromise.finally(() => {
      agentChatSettled = true;
    });

    // The first two MCP tool calls broadcast SSE before the LLM returns.
    await waitFor('two live MCP tool SSE envelopes', () => sseEvents.length >= 2, 5000);
    assert.equal(agentChatSettled, false, 'page updates over SSE before the LLM final reply');
    await waitFor(
      'LLM second round awaited after tool results',
      () => secondRequestArrived && midLoopSnapshot !== null,
      5000,
    );
    assert.equal(
      midLoopSnapshot.components.find((component: any) => component.id === 'hero_title').text,
      'LLM 通过 MCP 实时生成',
      'SQLite already updated while the LLM loop is still running',
    );
    assert.equal(midLoopSnapshot.data.ui.accent, 'emerald');
    assert.equal(midLoopSnapshot.revision, 2);
    assert.equal(midLoopSnapshot.seq, 2);
    assert.equal(sseEvents[0].seq, 1);
    assert.equal(sseEvents[0].revision, 1);
    assert.equal(sseEvents[0].causedBy, 'chat');
    assert.equal(sseEvents[0].messages[0].version, '1.0');
    assert.equal(sseEvents[0].messages[0].updateComponents.surfaceId, 'todo_list');
    assert.equal(
      sseEvents[0].messages[0].updateComponents.components.find(
        (node: any) => node.id === 'hero_title',
      ).text,
      'LLM 通过 MCP 实时生成',
    );
    assert.equal(sseEvents[1].seq, 2);
    assert.equal(sseEvents[1].revision, 2);
    assert.equal(sseEvents[1].messages[0].updateDataModel.path, '/ui/accent');
    assert.equal(sseEvents[1].messages[0].updateDataModel.value, 'emerald');

    releaseFinalReply();
    const { res: agentChatRes, body: agentChat } = await settledChat;
    assert.equal(agentChatRes.status, 200);
    assert.equal(agentChat.ok, true);
    assert.equal(agentChat.planner.mode, 'llm');
    assert.equal(agentChat.planner.configured, true);
    assert.equal(agentChat.planner.model, 'mock-mcp-agent');
    assert.equal(agentChat.fallbackReason, undefined);
    assert.equal(agentChat.assistantMessage.content, '已完成页面与主题更新。');
    assert.equal(agentChat.changed, true);
    assert.equal(agentChat.revision, 2);
    assert.equal(agentChat.seq, 2);
    assert.deepEqual(
      agentChat.toolCalls.map((call: any) => [call.name, call.ok]),
      [
        ['edit_text', true],
        ['edit_text', false],
        ['set_ui_state', true],
      ],
    );
    assert.match(agentChat.toolCalls[1].error, /cta_missing_node/);
    assert.deepEqual(
      agentChat.applied.map((item: any) => item.type),
      ['edit_text', 'set_ui_state'],
    );
    assert.equal(agentChat.errors.length, 1);
    assert.match(agentChat.errors[0], /未找到组件节点「cta_missing_node」/);
    assert.equal(agentChat.assistantMessage.meta.planner.mode, 'llm');
    assert.equal(agentChat.assistantMessage.meta.toolCalls.length, 3);
    assert.equal(agentChat.assistantMessage.meta.applied.length, 2);
    assert.equal(agentChat.assistantMessage.meta.errors.length, 1);
    assert.equal(agentChat.assistantMessage.meta.revision, 2);
    assert.equal(agentChat.assistantMessage.meta.seq, 2);

    // The first LLM request carried the MCP tools/list schemas as function tools.
    assert.equal(agentRequests.length, 2);
    assert.equal(agentRequests[0].headers.authorization, 'Bearer test-key');
    assert.equal(agentRequests[0].payload.model, 'mock-mcp-agent');
    assert.equal(agentRequests[0].payload.tool_choice, 'auto');
    assert.deepEqual(
      agentRequests[0].payload.tools.map((tool: any) => tool.function.name),
      mcpToolNames,
    );
    for (const tool of agentRequests[0].payload.tools) {
      assert.equal(tool.type, 'function');
      assert.equal(tool.function.parameters.type, 'object');
      assert.equal(tool.function.parameters.additionalProperties, false);
    }
    const systemPrompt = agentRequests[0].payload.messages[0];
    assert.equal(systemPrompt.role, 'system');
    assert.match(systemPrompt.content, /页面编辑代理/);
    assert.match(systemPrompt.content, /MCP 工具/);
    assert.match(systemPrompt.content, /hero_title/);
    assert.equal(
      agentRequests[0].payload.messages.at(-1).content,
      '把主标题改成「LLM 通过 MCP 实时生成」并换成 emerald 主题',
    );

    // The second LLM round received each MCP tools/call result.
    const secondMessages = agentRequests[1].payload.messages;
    const assistantToolMessage = secondMessages.find(
      (item: any) => item.role === 'assistant' && Array.isArray(item.tool_calls),
    );
    assert.equal(assistantToolMessage.tool_calls.length, 3);
    const toolMessages = secondMessages.filter((item: any) => item.role === 'tool');
    assert.equal(toolMessages.length, 3);
    assert.deepEqual(
      toolMessages.map((item: any) => item.tool_call_id),
      ['call_edit_ok', 'call_edit_bad', 'call_theme_ok'],
    );
    assert.match(toolMessages[0].content, /"changed":true/);
    assert.match(toolMessages[0].content, /hero_title/);
    assert.match(toolMessages[1].content, /cta_missing_node/);
    assert.match(toolMessages[2].content, /emerald/);

    // Persisted history keeps planner + MCP tool call metadata.
    const agentHistory = (await (
      await realFetch(`${AGENT_API}/api/chat?surface=todo_list`)
    ).json()) as any;
    assert.equal(agentHistory.messages.length, 2);
    assert.equal(agentHistory.messages[1].meta.planner.mode, 'llm');
    assert.equal(agentHistory.messages[1].meta.toolCalls.length, 3);
    assert.equal(agentHistory.messages[1].meta.errors.length, 1);

    sseAbort.abort();
    await pumpSse;
  } finally {
    releaseFinalReply?.();
    sseAbort.abort();
    agentServer.kill('SIGTERM');
    await new Promise<void>((resolveClose) => mockLlm.close(() => resolveClose()));
    await sleep(150);
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        rmSync(agentDb + suffix, { force: true });
      } catch {
        /* ignore */
      }
    }
  }

  assert.deepEqual(consoleErrors, [], `unexpected console errors:\n${consoleErrors.join('\n')}`);
  console.log(
    '\n✓ E2E passed: bootstrap, SSE, optimistic add/toggle/delete, rollback, IME guard, empty-title guard, gap resync, multi-tab sync, live debugger, showcase sections/tabs/charts/controls, chat LLM/local edits (text/theme/sections/todos/reset), persisted history, MCP catalog JSON-RPC + panel, LLM agent MCP tool-calling live SSE, LLM fallback',
  );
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
