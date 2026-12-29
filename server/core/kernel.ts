/** Puts the pieces together: discovers plugins, installs their pages, routes page actions to tools. */
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validatePage, type PageDocument } from '../../shared/page';
import type {
  ActionRequest,
  ActionResponse,
  Manifest,
  PageData,
  PageResponse,
  PageSnapshot,
} from '../../shared/protocol';
import { openDatabase, type Database, type MigrationSource } from './db';
import { Auth, ensureUser } from './auth';
import { ActionLog, coreEntities, Plugin } from './entities';
import { EventBus } from './events';
import { inTransaction, McpGateway } from './gateway';
import { PageRepository } from './pages';
import { definePlugin, ToolError, type ToolContext, type ToolDef, type PluginDefinition } from './plugin';
import { pageTools, pluginPage, pluginTools } from './system';

const ROOT = resolve(import.meta.dirname, '../..');
const RESERVED = new Set(['page', 'plugin', 'core']);
const ACTION_LOG_DAYS = 7;

export async function discoverPlugins(dir = join(ROOT, 'plugins')): Promise<PluginDefinition[]> {
  if (!existsSync(dir)) return [];
  const found: PluginDefinition[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const file = join(dir, entry.name, 'plugin.ts');
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const plugin = ((await import(pathToFileURL(file).href)) as { default: PluginDefinition }).default;
    if (!/^[a-z][a-z0-9-]*$/.test(plugin?.id ?? '')) throw new Error(`${file} 没有导出有效的插件`);
    if (plugin.id !== entry.name || RESERVED.has(plugin.id)) throw new Error(`插件 id 与目录名不符或被保留：${plugin.id}`);
    found.push(plugin);
  }
  return found.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export function migrationSources(plugins: PluginDefinition[]): MigrationSource[] {
  return [
    { owner: 'core', dir: join(ROOT, 'server/migrations') },
    ...plugins.map((plugin) => ({ owner: plugin.id, dir: join(ROOT, 'plugins', plugin.id, 'migrations') })),
  ];
}

export function entitiesOf(plugins: PluginDefinition[]) {
  return [...coreEntities, ...plugins.flatMap((plugin) => plugin.entities ?? [])];
}

export class Kernel {
  readonly events = new EventBus();
  readonly pages = new PageRepository(this.events);
  readonly gateway: McpGateway;
  private readonly documents = new Map<string, PageDocument[]>();
  private readonly enabled = new Set<string>();
  readonly auth: Auth;
  private toggling: Promise<unknown> = Promise.resolve();

  private constructor(
    readonly db: Database,
    private readonly plugins: PluginDefinition[],
  ) {
    this.gateway = new McpGateway(db, this.events);
    this.auth = new Auth(() => this.db.em());
  }

  static async start(databaseUrl: string, plugins?: PluginDefinition[]): Promise<Kernel> {
    const installed = plugins ?? (await discoverPlugins());
    const db = await openDatabase(databaseUrl, entitiesOf(installed), migrationSources(installed));
    const kernel = new Kernel(db, installed);
    try {
      await kernel.install();
      await ensureUser(kernel.db.em());
    } catch (error) {
      await kernel.close();
      throw error;
    }
    return kernel;
  }

  private async install(): Promise<void> {
    const system: Array<[PluginDefinition, ToolDef[]]> = [
      [definePlugin({ id: 'page', name: '页面', description: '', version: '1.0.0' }), pageTools(this.pages, (page) => this.isLive(page))],
      [
        definePlugin({ id: 'plugin', name: '插件', description: '', version: '1.0.0', pages: [pluginPage] }),
        pluginTools({ list: () => this.pluginStatus(), setEnabled: (id, value, ctx) => this.setEnabled(id, value, ctx) }),
      ],
    ];
    for (const [plugin, tools] of system) {
      await this.installPages(plugin);
      this.enabled.add(plugin.id);
      await this.gateway.connect(plugin.id, plugin.version, tools);
    }
    for (const plugin of this.plugins) {
      await this.installPages(plugin);
      const isEnabled = await this.transaction(async (ctx) => {
        const row = await ctx.em.findOne(Plugin, { id: plugin.id });
        if (row) return row.enabled;
        ctx.em.create(Plugin, { id: plugin.id, enabled: true, installedAt: new Date() });
        await ctx.em.flush();
        await plugin.onInstall?.(ctx);
        return true;
      });
      if (isEnabled) await this.activate(plugin);
    }
    await this.db
      .em()
      .nativeDelete(ActionLog, { createdAt: { $lt: new Date(Date.now() - ACTION_LOG_DAYS * 86_400_000) } });
  }

  private async transaction<T>(run: (ctx: ToolContext) => Promise<T>): Promise<T> {
    const { result, committed } = await inTransaction(this.db, run);
    committed();
    return result;
  }

  private async installPages(plugin: PluginDefinition): Promise<void> {
    const allowed = new Set([plugin.id, ...(plugin.uses ?? [])]);
    const documents = (plugin.pages ?? []).map((input) => {
      const document = validatePage(input);
      if (!document.id.startsWith(`${plugin.id}.`)) throw new Error(`页面 ${document.id} 的 id 必须以 ${plugin.id}. 开头`);
      for (const spec of [...Object.values(document.data), ...Object.values(document.actions)]) {
        if (!allowed.has(spec.tool.split('__')[0])) {
          throw new Error(`页面 ${document.id} 使用了 ${spec.tool}，但插件没有在 uses 里声明`);
        }
      }
      return document;
    });
    const routes = [...this.documents.values(), documents].flat().map((document) => document.route);
    const clash = routes.find((route, index) => routes.indexOf(route) !== index);
    if (clash) throw new Error(`路由 ${clash} 被多个页面使用`);
    this.documents.set(plugin.id, documents);
    await this.transaction(async ({ em }) => {
      for (const document of documents) await this.pages.sync(em, plugin.id, document);
    });
  }

  private async activate(plugin: PluginDefinition): Promise<void> {
    await this.gateway.connect(plugin.id, plugin.version, plugin.tools ?? []);
    this.enabled.add(plugin.id);
  }

  pluginStatus() {
    return this.plugins.map(({ id, name, description, version }) => ({
      id,
      name,
      description,
      version,
      enabled: this.enabled.has(id),
    }));
  }

  activePlugins(): PluginDefinition[] {
    return this.plugins.filter((plugin) => this.enabled.has(plugin.id));
  }

  setEnabled(id: string, enabled: boolean, { em, afterCommit }: ToolContext): Promise<void> {
    const run = async () => {
      const plugin = this.plugins.find((item) => item.id === id);
      if (!plugin) throw new ToolError('NOT_FOUND', `没有这个插件：${id}`);
      if (this.enabled.has(id) === enabled) return;
      await em.nativeUpdate(Plugin, { id }, { enabled });
      if (enabled) await this.activate(plugin);
      else {
        this.enabled.delete(id);
        await this.gateway.disconnect(id);
      }
      afterCommit(() => this.events.emit({ type: 'manifest.changed' }));
    };
    const next = this.toggling.then(run, run);
    this.toggling = next.catch(() => undefined);
    return next;
  }

  // ---- pages ----

  /** Only pages whose plugin is installed and enabled exist for browsers. */
  private isLive(page: PageSnapshot): boolean {
    return (
      this.enabled.has(page.pluginId) &&
      Boolean(this.documents.get(page.pluginId)?.some((document) => document.id === page.pageId))
    );
  }

  async manifest(): Promise<Manifest> {
    const order = [...this.plugins.map((plugin) => plugin.id), 'plugin'];
    const groups = new Map<string, string>([
      ...this.plugins.map((plugin) => [plugin.id, plugin.navGroup ?? plugin.name] as [string, string]),
      ['plugin', '系统'],
    ]);
    const live = (await this.pages.list(this.db.em())).filter((page) => this.isLive(page));
    live.sort((a, b) => order.indexOf(a.pluginId) - order.indexOf(b.pluginId));
    return {
      ok: true,
      pages: live
        .filter((page) => page.document.nav !== false)
        .map((page) => ({
          id: page.pageId,
          route: page.document.route,
          title: page.document.title,
          group: groups.get(page.pluginId) ?? page.pluginId,
          ...(page.document.icon ? { icon: page.document.icon } : {}),
          pluginId: page.pluginId,
        })),
    };
  }

  async getPage(pageId: string): Promise<PageSnapshot | undefined> {
    const page = await this.pages.get(this.db.em(), pageId);
    return page && this.isLive(page) ? page : undefined;
  }

  async openRoute(route: string): Promise<PageResponse | undefined> {
    for (const pluginId of this.enabled) {
      const document = this.documents.get(pluginId)?.find((item) => item.route === route);
      if (!document) continue;
      const page = await this.getPage(document.id);
      return page && { ok: true, page, data: await this.loadData(page) };
    }
    return undefined;
  }

  async loadData(page: PageSnapshot): Promise<PageData> {
    const data: PageData = { values: {}, errors: {} };
    await Promise.all(
      Object.entries(page.document.data).map(async ([path, source]) => {
        const outcome = this.gateway.isReadOnly(source.tool)
          ? await this.gateway.call(source.tool, source.args ?? {})
          : { ok: false as const, message: `数据来源不可用：${source.tool}` };
        if (outcome.ok) data.values[path] = outcome.result;
        else data.errors[path] = outcome.message;
      }),
    );
    return data;
  }

  // ---- actions ----

  /** Runs a page action once per actionId. The tool comes from the published page, never from the client. */
  async runAction(
    request: ActionRequest,
    options: { session?: string } = {},
  ): Promise<{ status: number; body: ActionResponse }> {
    const { actionId, pageId, name, context } = request;
    const fail = (status: number, code: string, message: string) => ({
      status,
      body: { ok: false as const, actionId, error: { code, message } },
    });
    const page = await this.getPage(pageId);
    if (!page) return fail(404, 'NOT_FOUND', '页面不存在或已停用');
    const spec = Object.hasOwn(page.document.actions, name) ? page.document.actions[name] : undefined;
    if (!spec) return fail(422, 'UNKNOWN_ACTION', `页面没有这个动作：${name}`);

    const em = this.db.em();
    const seen = await em.findOne(ActionLog, { id: actionId });
    if (seen) return seen.response ? toHttp(seen.response) : fail(409, 'IN_PROGRESS', '操作正在处理中');
    try {
      await em.insert(ActionLog, { id: actionId, pageId, name, response: null, createdAt: new Date() });
    } catch {
      return fail(409, 'IN_PROGRESS', '操作正在处理中');
    }

    const outcome = await this.gateway.call(spec.tool, context, {
      causedBy: actionId,
      session: options.session,
    });
    const body: ActionResponse = outcome.ok
      ? { ok: true, actionId, result: outcome.result }
      : { ok: false, actionId, error: { code: outcome.code, message: outcome.message } };
    // The result is for this response only: it may be ciphertext or personal data.
    const logged: ActionResponse = body.ok ? { ok: true, actionId } : body;
    await em.nativeUpdate(ActionLog, { id: actionId }, { response: logged });
    return toHttp(body);
  }

  async close(): Promise<void> {
    await this.gateway.close();
    await this.db.close();
  }
}

const STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  CONFLICT: 409,
  FORBIDDEN: 403,
  UNAUTHENTICATED: 401,
  INTERNAL: 500,
};

function toHttp(body: ActionResponse) {
  return { status: body.ok ? 200 : (STATUS[body.error.code] ?? 422), body };
}
