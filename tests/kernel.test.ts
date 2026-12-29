/**
 * Kernel tests against in-memory SQLite, and again on MySQL when TEST_MYSQL_URL is set.
 * The MySQL database is dropped before and after, so its name must end in `_test`.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createConnection } from 'mysql2/promise';
import type { Hono } from 'hono';
import type { ServerEvent } from '../shared/protocol';
import { createApp } from '../server/app';
import { ActionLog, LoginSession, PageVersion } from '../server/core/entities';
import { discoverPlugins, Kernel } from '../server/core/kernel';
import { definePlugin, type PluginDefinition } from '../server/core/plugin';

process.env.A2UI_LLM_API_KEY = '';
process.env.OPENAI_API_KEY = '';
process.env.A2UI_LLM_BASE_URL = '';
process.env.BUTLER_INIT_PASSWORD ||= 'test-password-123';
const LOGIN_PASSWORD = process.env.BUTLER_INIT_PASSWORD;

const mysqlUrl = process.env.TEST_MYSQL_URL;
async function dropMysql() {
  const url = new URL(mysqlUrl!);
  const name = url.pathname.slice(1);
  assert.match(name, /^\w+_test$/, 'TEST_MYSQL_URL 的库名必须以 _test 结尾');
  url.pathname = '/';
  const connection = await createConnection(url.href);
  await connection.query(`drop database if exists \`${name}\``);
  await connection.end();
}

const targets = [
  { name: 'sqlite', url: 'sqlite::memory:', reset: async () => {} },
  ...(mysqlUrl ? [{ name: 'mysql', url: mysqlUrl, reset: dropMysql }] : []),
];

let counter = 0;
const actionId = () => `act_test_${Date.now()}_${(counter += 1)}`;

for (const target of targets) {
  describe(target.name, () => {
    let kernel: Kernel;
    let app: Hono;
    let cookie = '';
    let master = '';
    const events: ServerEvent[] = [];

    const http = (path: string, body?: unknown, headers: Record<string, string> = {}, signedIn = true) =>
      app.request(`http://localhost${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { host: 'localhost', 'content-type': 'application/json', ...(signedIn ? { cookie } : {}), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const todos = async () => ((await (await http('/api/pages/todo.list/data')).json()) as any).values['/todos'];
    const act = async (pageId: string, name: string, context: object, id = actionId()) => {
      const response = await http('/api/actions', { actionId: id, pageId, name, context });
      return { status: response.status, body: (await response.json()) as any };
    };
    const patch = (baseVersion: number, ops: object[], pageId = 'todo.list') =>
      kernel.gateway.call('page__patch', { pageId, baseVersion, ops }, { agent: true });
    const current = async (pageId = 'todo.list') => (await kernel.getPage(pageId))!;

    before(async () => {
      await target.reset();
      kernel = await Kernel.start(target.url);
      kernel.events.subscribe((event) => events.push(event));
      app = createApp(kernel);
      const login = await app.request('http://localhost/api/login', {
        method: 'POST',
        headers: { host: 'localhost', 'content-type': 'application/json', origin: 'http://localhost' },
        body: JSON.stringify({ password: LOGIN_PASSWORD }),
      });
      assert.equal(login.status, 200);
      cookie = login.headers.get('set-cookie')!.split(';')[0];
      master = (await kernel.db.em().findOneOrFail(LoginSession, { tokenHash: { $ne: "" } }))!.master;
    });
    after(async () => {
      await kernel.close();
      await target.reset();
    });

    test('everything except health and login needs the cookie', async () => {
      assert.equal((await http('/api/health', undefined, {}, false)).status, 200);
      for (const path of ['/api/manifest', '/api/page?route=/todo', '/api/pages/todo.list/data', '/api/capabilities?page=todo.list']) {
        const response = await http(path, undefined, {}, false);
        assert.equal(response.status, 401, path);
        assert.equal(((await response.json()) as any).error.code, 'UNAUTHENTICATED');
      }
      const action = await http('/api/actions', { actionId: 'act_unauth_1234', pageId: 'todo.list', name: 'add', context: { title: 'x' } }, {}, false);
      assert.equal(action.status, 401);
      assert.equal((await http('/api/me', undefined, { cookie: 'butler_session=forged' })).status, 401);
      const wrong = await app.request('http://localhost/api/login', {
        method: 'POST',
        headers: { host: 'localhost', 'content-type': 'application/json' },
        body: JSON.stringify({ password: 'nope' }),
      });
      assert.equal(wrong.status, 401);
    });

    test('the password is stored as a slow hash, never as text', async () => {
      const rows = await kernel.db.em().find(LoginSession, {});
      assert.ok(rows.length > 0);
      assert.doesNotMatch(JSON.stringify(rows), new RegExp(cookie.split('=')[1]));
    });

    test('discovers plugins and lists their pages', async () => {
      const manifest = (await (await http('/api/manifest')).json()) as any;
      assert.deepEqual(manifest.pages.map((page: any) => page.route), ['/todo', '/vault', '/demo', '/plugins']);
      assert.deepEqual(manifest.pages.map((page: any) => page.group), ['日常', '日常', '开发', '系统']);
      const page = (await (await http('/api/page?route=/todo')).json()) as any;
      assert.equal(page.page.version, 1);
      assert.deepEqual(page.data, { values: { '/todos': [] }, errors: {} });
      assert.equal((await http('/api/page?route=/nope')).status, 404);
    });

    test('actions run the tool named by the page, once per actionId', async () => {
      events.length = 0;
      const id = actionId();
      assert.equal((await act('todo.list', 'add', { title: ' 买牛奶 🥛 ', id: 'todo_client_1' }, id)).status, 200);
      assert.equal((await act('todo.list', 'add', { title: '买牛奶', id: 'todo_client_1' }, id)).status, 200);
      assert.deepEqual(await todos(), [{ id: 'todo_client_1', title: '买牛奶 🥛', done: false }]);
      assert.deepEqual(events, [{ type: 'data.invalidated', tools: ['todo__list'], causedBy: id }]);
      await act('demo.showcase', 'set_todo_done', { id: 'todo_client_1', done: true });
      assert.equal((await todos())[0].done, true);
    });

    test('rejects bad actions without touching data', async () => {
      assert.equal((await act('todo.list', 'todo__remove', { id: 'todo_client_1' })).status, 422);
      assert.equal((await act('todo.list', 'constructor', {})).status, 422);
      assert.equal((await act('todo.list', 'add', { title: '   ' })).status, 422);
      assert.equal((await act('todo.list', 'add', { title: 'x', extra: 1 })).status, 422);
      const missing = await act('todo.list', 'remove', { id: 'missing' });
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.message, '这条待办已不存在');
      assert.equal((await todos()).length, 1);
    });

    test('action arguments are never stored', async () => {
      await act('todo.list', 'add', { title: '机密内容' });
      const rows = await kernel.db.em().find(ActionLog, {});
      assert.ok(rows.length > 0);
      assert.doesNotMatch(JSON.stringify(rows), /机密内容/);
    });

    test('patching publishes a version; undo and rollback move the pointer', async () => {
      events.length = 0;
      const first = await patch(1, [
        { op: 'set_props', id: 'title', props: { text: '今天' } },
        { op: 'add_component', parentId: 'heading', component: { id: 'note', component: 'Text', text: '早睡' }, after: 'title' },
      ]);
      assert.deepEqual(first.ok && first.result, { version: 2, summary: '把「title」的文案改为「今天」；添加组件「note」' });
      const page = await current();
      assert.deepEqual(page.document.components.find((node) => node.id === 'heading')!.children, ['title', 'note', 'lead']);
      assert.deepEqual(events.map((event) => event.type).sort(), ['data.invalidated', 'page.published']);

      const stale = await patch(1, [{ op: 'set_title', title: '旧' }]);
      assert.equal(!stale.ok && stale.code, 'CONFLICT');

      assert.equal((await http('/api/pages/todo.list/rollback', { to: 'previous' })).status, 200);
      assert.equal((await current()).version, 1);
      assert.equal((await http('/api/pages/todo.list/rollback', { to: 'previous' })).status, 404);
      assert.equal((await http('/api/pages/todo.list/rollback', { to: 2 })).status, 200);
      assert.equal((await current()).version, 2);
      assert.equal((await http('/api/pages/todo.list/rollback', { to: 'plugin' })).status, 200);
      const { versions } = (await (await http('/api/pages/todo.list/versions')).json()) as any;
      assert.deepEqual(versions.map((item: any) => [item.version, item.source, item.current]), [
        [2, 'agent', false],
        [1, 'plugin', true],
      ]);
    });

    test('concurrent patches: exactly one wins', async () => {
      const base = (await current()).version;
      const results = await Promise.all(
        ['甲', '乙', '丙'].map((text) => patch(base, [{ op: 'set_props', id: 'lead', props: { text } }])),
      );
      assert.deepEqual(results.map((result) => (result.ok ? 'ok' : result.code)).sort(), ['CONFLICT', 'CONFLICT', 'ok']);
    });

    test('invalid patches are refused as a whole', async () => {
      const page = await current();
      const before = await kernel.db.em().count(PageVersion, {});
      const refused: object[][] = [
        [{ op: 'set_props', id: 'title', props: { text: '半途' } }, { op: 'remove_component', id: 'nope' }],
        [{ op: 'set_props', id: 'title', props: { bogus: 1 } }],
        [{ op: 'set_props', id: 'card', props: { children: ['missing'] } }],
        [{ op: 'set_props', id: 'card', props: { children: ['root'] } }],
        [{ op: 'add_component', parentId: 'card', component: { id: 'x', component: 'Script', code: '1' } }],
        [{ op: 'add_component', parentId: 'card', component: { id: 'x', component: 'Link', label: 'x', href: 'javascript:alert(1)' } }],
        [{ op: 'set_state', path: '/todos', value: [] }],
        [{ op: 'set_state', path: '/__proto__/polluted', value: true }],
        [{ op: 'set_actions', actions: {} }],
        [{ op: 'remove_component', id: 'root' }],
      ];
      for (const ops of refused) assert.equal((await patch(page.version, ops)).ok, false, JSON.stringify(ops));
      assert.equal((await current()).versionId, page.versionId);
      assert.equal(await kernel.db.em().count(PageVersion, {}), before);
      assert.equal(({} as any).polluted, undefined);
    });

    test('hidden sections return to their place', async () => {
      const root = async () => (await current('demo.showcase')).document.components.find((node) => node.id === 'root')!.children;
      const order = await root();
      let version = (await current('demo.showcase')).version;
      const step = async (ops: object[]) => {
        const result = await patch(version, ops, 'demo.showcase');
        assert.ok(result.ok, JSON.stringify(result));
        version = (result.result as any).version;
      };
      await step([{ op: 'set_visible', id: 'charts_section', visible: false }]);
      assert.ok(!(await root() as string[]).includes('charts_section'));
      await step([{ op: 'set_visible', id: 'charts_section', visible: true }]);
      assert.deepEqual(await root(), order);
    });

    test('locked pages and owner-only tools are closed to agents', async () => {
      const locked = await patch((await current('plugin.list')).version, [{ op: 'set_title', title: 'x' }], 'plugin.list');
      assert.equal(!locked.ok && locked.code, 'FORBIDDEN');
      const denied = await kernel.gateway.call('plugin__set_enabled', { id: 'todo', enabled: false }, { agent: true });
      assert.equal(!denied.ok && denied.code, 'UNKNOWN_TOOL');
      assert.ok(!kernel.gateway.tools({ agentOnly: true }).some((tool) => tool.name.startsWith('plugin__')));
    });

    test('disabling a plugin removes its pages and tools, keeps its data', async () => {
      const count = (await todos()).length;
      events.length = 0;
      assert.equal((await act('plugin.list', 'toggle', { id: 'todo', enabled: false })).status, 200);
      assert.ok(events.some((event) => event.type === 'manifest.changed'));
      assert.equal((await http('/api/page?route=/todo')).status, 404);
      assert.equal((await act('todo.list', 'add', { title: 'x' })).status, 404);
      const demo = (await (await http('/api/page?route=/demo')).json()) as any;
      assert.match(demo.data.errors['/todos'], /不可用/);
      assert.equal((await act('demo.showcase', 'add_todo', { title: 'x' })).body.error.code, 'UNKNOWN_TOOL');
      assert.equal((await act('plugin.list', 'toggle', { id: 'todo', enabled: true })).status, 200);
      assert.equal((await todos()).length, count);
    });

    test('chat edits pages and runs plugin commands without an LLM', async () => {
      const say = async (message: string, pageId = 'todo.list') =>
        ((await (await http('/api/chat', { pageId, message })).json()) as any).assistantMessage;
      await say('把标题改成「待办清单」');
      const title = async () => (await current()).document.components.find((node) => node.id === 'title')!.text;
      assert.equal(await title(), '待办清单');
      await say('把「待办清单」改成「$& 家务」');
      assert.equal(await title(), '$& 家务');
      await say('撤销');
      assert.equal(await title(), '待办清单');
      await say('重置页面');
      assert.equal(await title(), '待办');
      assert.match((await say('添加待办：交水电费')).content, /已添加待办「交水电费」/);
      await say('完成待办：水电费');
      assert.equal((await todos()).find((todo: any) => todo.title === '交水电费').done, true);
      await say('把 /ui/accent 设为 blue', 'demo.showcase');
      assert.equal(((await current('demo.showcase')).document.state.ui as any).accent, 'blue');
      assert.match((await say('今天天气怎么样')).content, /没有听懂/);
      const history = (await (await http('/api/chat?page=todo.list')).json()) as any;
      assert.deepEqual(history.messages.slice(0, 2).map((item: any) => item.role), ['user', 'assistant']);
      assert.equal((await http('/api/chat', { pageId: 'todo.list', message: ' ' })).status, 422);
    });

    test('external MCP clients see the same tools', async () => {
      const client = new Client({ name: 'test', version: '1' });
      await client.connect(
        new StreamableHTTPClientTransport(new URL('http://localhost/api/mcp'), {
          fetch: (async (url: any, init: any) => {
            const headers = new Headers(init?.headers);
            headers.set('host', 'localhost');
            headers.set('cookie', cookie);
            return app.request(String(url), { ...init, headers });
          }) as never,
        }),
      );
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      assert.ok(names.includes('todo__add') && names.includes('page__patch'));
      assert.ok(!names.includes('plugin__set_enabled'));
      const added = await client.callTool({ name: 'todo__add', arguments: { title: '来自外部' } });
      assert.equal(added.isError ?? false, false);
      assert.ok((await todos()).some((todo: any) => todo.title === '来自外部'));
      await client.close();
    });

    test('vault: the server only ever sees ciphertext', async () => {
      // Before set-up there are no unlock parameters; afterwards any logged-in browser can read them.
      const kdf = { t: 3, m: 65536, p: 1, salt: 'c2FsdC1zYWx0LTEyMwo=' };
      assert.deepEqual((await act('vault.list', 'params', {})).body.result, { params: null });
      // First set-up works once; a second attempt is refused.
      const setup = await act('vault.list', 'init', { login: 'x'.repeat(30), loginSalt: 'c2FsdA==', iterations: 10_000, wrappedDk: { iv: 'aaaaaaaaaaaa', ct: 'aaaaaaaaaaaa' }, kdf });
      assert.equal(setup.status, 200);
      const params = (await act('vault.list', 'params', {})).body.result.params;
      assert.deepEqual(params, { kdf, wrappedDk: { iv: 'aaaaaaaaaaaa', ct: 'aaaaaaaaaaaa' }, loginSalt: 'c2FsdA==', iterations: 10_000 });
      assert.equal((await act('vault.list', 'kdf', { kdf: { ...kdf, salt: 'b3RoZXItc2FsdC0xMjM=' } })).body.result.kdf.salt, kdf.salt, 'existing parameters are never replaced');
      const again = await kernel.gateway.call('vault__init', { login: 'x'.repeat(30), loginSalt: 'c2FsdA==', iterations: 10_000, wrappedDk: { iv: 'aaaaaaaaaaaa', ct: 'aaaaaaaaaaaa' }, kdf }, { session: master });
      assert.equal(!again.ok && again.code, 'CONFLICT');
      // Page actions run with the browser's login; the same tool directly without it is refused.
      const direct = await kernel.gateway.call('vault__entries', {});
      assert.equal(!direct.ok && direct.code, 'UNAUTHENTICATED');
      assert.equal((await kernel.runAction({ actionId: actionId(), pageId: 'vault.list', name: 'entries', context: {} })).status, 401);
      const sealed = { iv: 'aaaaaaaabbbb', ct: 'Y2lwaGVydGV4dC1vbmx5' };
      const saved = await act('vault.list', 'save', {
        id: 'v_entry_0001',
        title: 'GitHub',
        category: '开发',
        url: 'https://github.com',
        enc: { account: sealed, password: { iv: 'bbbbbbbbbbbb', ct: 'c2VjcmV0LWNpcGhlcg==' }, note: sealed },
      });
      assert.equal(saved.body.ok, true);
      const listed = await act('vault.list', 'entries', {});
      assert.deepEqual(listed.body.result.entries.map((entry: any) => entry.title), ['GitHub']);
      assert.equal(listed.body.result.entries[0].enc.password.ct, 'c2VjcmV0LWNpcGhlcg==');
      const logged = JSON.stringify(await kernel.db.em().find(ActionLog, {}));
      assert.doesNotMatch(logged, /c2VjcmV0LWNpcGhlcg==/, 'results are not written to the action log');
      // Tools refuse callers that did not log in through the browser.
      const anon = await kernel.gateway.call('vault__entries', {});
      assert.equal(!anon.ok && anon.code, 'UNAUTHENTICATED');
      // Agents cannot see or call vault tools, and cannot edit the page.
      assert.ok(!kernel.gateway.tools({ agentOnly: true }).some((tool) => tool.name.startsWith('vault__')));
      const agent = await kernel.gateway.call('vault__remove', { id: 'v_entry_0001' }, { agent: true, session: master });
      assert.equal(!agent.ok && agent.code, 'UNKNOWN_TOOL');
      const patchPage = await patch((await current('vault.list')).version, [{ op: 'set_title', title: 'x' }], 'vault.list');
      assert.equal(!patchPage.ok && patchPage.code, 'FORBIDDEN');
      assert.equal((await act('vault.list', 'remove', { id: 'v_entry_0001' })).status, 200);
      assert.equal((await act('vault.list', 'remove', { id: 'v_entry_0001' })).status, 404);
    });

    test('blocks foreign hosts and cross-site requests', async () => {
      assert.equal((await http('/api/manifest', undefined, { host: 'evil.example' })).status, 403);
      assert.equal((await http('/api/manifest', undefined, { host: '192.168.1.20:5173' })).status, 200);
      const cross = await http('/api/actions', {}, { origin: 'https://evil.example' });
      assert.equal(cross.status, 403);
      assert.equal((await http('/api/manifest', undefined, { origin: 'http://localhost' })).status, 200);
    });
  });
}

describe('plugin updates', () => {
  const plugin = (text: string): PluginDefinition =>
    definePlugin({
      id: 'note',
      name: 'note',
      description: '',
      version: '1',
      pages: [
        { id: 'note.home', route: '/note', title: 'n', components: [{ id: 'root', component: 'Text', text }] },
      ],
    });
  const textOf = async (kernel: Kernel) => (await kernel.getPage('note.home'))!.document.components[0].text;

  test('untouched pages follow the plugin, edited pages do not', async () => {
    const url = `sqlite:/tmp/butler-test-${process.pid}.db`;
    const run = async (definition: PluginDefinition, work: (kernel: Kernel) => Promise<void>) => {
      const kernel = await Kernel.start(url, [definition]);
      await work(kernel).finally(() => kernel.close());
    };
    await run(plugin('一'), async (kernel) => assert.equal(await textOf(kernel), '一'));
    await run(plugin('二'), async (kernel) => {
      assert.equal(await textOf(kernel), '二');
      const ops = [{ op: 'set_props', id: 'root', props: { text: '我的' } }];
      assert.ok((await kernel.gateway.call('page__patch', { pageId: 'note.home', baseVersion: 2, ops })).ok);
    });
    await run(plugin('三'), async (kernel) => {
      assert.equal(await textOf(kernel), '我的');
      assert.ok((await kernel.gateway.call('page__rollback', { pageId: 'note.home', to: 'plugin' })).ok);
      assert.equal(await textOf(kernel), '三');
    });
  });

  test('the system runs with plugins removed', async () => {
    const all = await discoverPlugins();
    const demoOnly = await Kernel.start('sqlite::memory:', all.filter((item) => item.id !== 'todo'));
    assert.ok(await demoOnly.openRoute('/demo'));
    await demoOnly.close();
    const empty = await Kernel.start('sqlite::memory:', []);
    assert.deepEqual((await empty.manifest()).pages.map((page) => page.route), ['/plugins']);
    await empty.close();
  });

  test('pages may not use undeclared plugins', async () => {
    const bad = plugin('x');
    bad.pages![0].data = { '/x': { tool: 'todo__list' } };
    await assert.rejects(Kernel.start('sqlite::memory:', [bad]), /uses/);
  });
});
