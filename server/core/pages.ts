/** Page repository: immutable versions plus a pointer to the published one. */
import { createHash, randomUUID } from 'node:crypto';
import { UniqueConstraintViolationException } from '@mikro-orm/core';
import {
  applyPatch,
  describePatch,
  PageError,
  type PageDocument,
  type PatchOp,
} from '../../shared/page';
import type { PageSnapshot, PageVersionInfo } from '../../shared/protocol';
import { Page, PageVersion } from './entities';
import type { EventBus } from './events';
import { ToolError, type Em, type ToolContext } from './plugin';

/** MySQL reorders JSON keys, so hashes are always taken over sorted keys. */
function hashDocument(value: unknown): string {
  const stable = (input: unknown): unknown =>
    Array.isArray(input)
      ? input.map(stable)
      : input && typeof input === 'object'
        ? Object.fromEntries(
            Object.entries(input)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([key, item]) => [key, stable(item)]),
          )
        : input;
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

export class PageRepository {
  constructor(private readonly events: EventBus) {}

  /** Installs or updates a page shipped by a plugin. Edited pages are never overwritten. */
  async sync(em: Em, pluginId: string, document: PageDocument): Promise<void> {
    const pluginHash = hashDocument(document);
    const page = await em.findOne(Page, { id: document.id });
    if (page?.pluginHash === pluginHash) return;
    const wasPristine = !page || page.currentVersionId === page.pluginVersionId;
    const created = await this.append(em, document, {
      parentId: page?.pluginVersionId ?? null,
      source: 'plugin',
      note: page ? '插件更新' : '初始版本',
    });
    if (!page) {
      em.create(Page, {
        id: document.id,
        pluginId,
        currentVersionId: created.id,
        pluginVersionId: created.id,
        pluginHash,
      });
    } else {
      page.pluginId = pluginId;
      page.pluginVersionId = created.id;
      page.pluginHash = pluginHash;
      if (wasPristine) page.currentVersionId = created.id;
    }
    await em.flush();
  }

  private async append(
    em: Em,
    document: PageDocument,
    meta: { parentId: string | null; source: PageVersionInfo['source']; note: string },
  ) {
    const [last] = await em.find(PageVersion, { pageId: document.id }, {
      orderBy: { version: 'desc' },
      limit: 1,
      fields: ['version'],
    });
    const version = em.create(PageVersion, {
      id: randomUUID(),
      pageId: document.id,
      version: (last?.version ?? 0) + 1,
      document,
      createdAt: new Date(),
      ...meta,
      note: meta.note.slice(0, 500),
    });
    try {
      await em.flush();
    } catch (error) {
      // Two edits claimed the same version number at once.
      if (error instanceof UniqueConstraintViolationException) throw new ToolError('CONFLICT', '页面刚被修改过，请重试');
      throw error;
    }
    return version;
  }

  async list(em: Em): Promise<PageSnapshot[]> {
    const pages = await em.find(Page, {}, { orderBy: { id: 'asc' } });
    const versions = await em.find(PageVersion, { id: { $in: pages.map((page) => page.currentVersionId) } });
    const byId = new Map(versions.map((version) => [version.id, version]));
    return pages.flatMap((page) => {
      const version = byId.get(page.currentVersionId);
      return version ? [toSnapshot(page.pluginId, version)] : [];
    });
  }

  async get(em: Em, pageId: string): Promise<PageSnapshot | undefined> {
    const page = await em.findOne(Page, { id: pageId });
    if (!page) return undefined;
    return toSnapshot(page.pluginId, await em.findOneOrFail(PageVersion, { id: page.currentVersionId }));
  }

  async versions(em: Em, pageId: string, limit = 50): Promise<PageVersionInfo[]> {
    const page = await em.findOne(Page, { id: pageId });
    if (!page) return [];
    const rows = await em.find(PageVersion, { pageId }, {
      orderBy: { version: 'desc' },
      limit,
      fields: ['id', 'version', 'source', 'note', 'createdAt'],
    });
    return rows.map((row) => ({
      id: row.id,
      version: row.version,
      source: row.source,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      current: row.id === page.currentVersionId,
    }));
  }

  async patch(
    ctx: ToolContext,
    pageId: string,
    baseVersion: number,
    ops: PatchOp[],
    source: PageVersionInfo['source'],
  ): Promise<{ version: number; summary: string }> {
    const { em } = ctx;
    const page = await this.editable(em, pageId, source);
    const current = await em.findOneOrFail(PageVersion, { id: page.currentVersionId });
    if (current.version !== baseVersion) {
      throw new ToolError('CONFLICT', `页面已更新到版本 ${current.version}，请基于最新版本重新修改`);
    }
    let next: PageDocument;
    try {
      next = applyPatch(current.document, ops);
    } catch (error) {
      if (error instanceof PageError) throw new ToolError('VALIDATION', error.message);
      throw error;
    }
    const summary = describePatch(ops);
    if (hashDocument(next) === hashDocument(current.document)) return { version: current.version, summary: '没有变化' };
    const created = await this.append(em, next, { parentId: current.id, source, note: summary });
    await this.publish(ctx, pageId, current.id, created.id, created.version);
    return { version: created.version, summary };
  }

  /** `previous` undoes the last change, `plugin` goes back to what the plugin ships. */
  async rollback(
    ctx: ToolContext,
    pageId: string,
    target: 'previous' | 'plugin' | number,
    source: PageVersionInfo['source'],
  ): Promise<{ version: number }> {
    const { em } = ctx;
    const page = await this.editable(em, pageId, source);
    const current = await em.findOneOrFail(PageVersion, { id: page.currentVersionId }, { fields: ['id', 'parentId', 'version'] });
    const where =
      target === 'previous'
        ? current.parentId
          ? { id: current.parentId }
          : undefined
        : target === 'plugin'
          ? { id: page.pluginVersionId }
          : { pageId, version: target };
    const version = where && (await em.findOne(PageVersion, where, { fields: ['id', 'version'] }));
    if (!version) throw new ToolError('NOT_FOUND', target === 'previous' ? '已经是最早的版本' : '没有这个版本');
    if (version.id !== current.id) await this.publish(ctx, pageId, current.id, version.id, version.version);
    return { version: version.version };
  }

  private async editable(em: Em, pageId: string, source: PageVersionInfo['source']) {
    const page = await em.findOne(Page, { id: pageId });
    if (!page) throw new ToolError('NOT_FOUND', `页面不存在：${pageId}`);
    const shipped = await em.findOneOrFail(PageVersion, { id: page.pluginVersionId });
    if (source === 'agent' && shipped.document.locked) throw new ToolError('FORBIDDEN', '这个页面不允许 Agent 修改');
    return page;
  }

  /** Compare-and-set, so two concurrent edits cannot overwrite each other. */
  private async publish(ctx: ToolContext, pageId: string, from: string, to: string, version: number): Promise<void> {
    const changed = await ctx.em.nativeUpdate(Page, { id: pageId, currentVersionId: from }, { currentVersionId: to });
    if (changed === 0) throw new ToolError('CONFLICT', '页面刚被修改过，请重试');
    ctx.afterCommit(() => this.events.emit({ type: 'page.published', pageId, versionId: to, version }));
  }
}

function toSnapshot(pluginId: string, version: { id: string; pageId: string; version: number; document: PageDocument }): PageSnapshot {
  return {
    pageId: version.pageId,
    pluginId,
    versionId: version.id,
    version: version.version,
    document: version.document,
  };
}
