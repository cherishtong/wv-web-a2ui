import { defineEntity, p } from '@mikro-orm/core';
import type { ChatMessageMeta } from '../../shared/chat';
import type { PageDocument } from '../../shared/page';
import type { ActionResponse, PageVersionInfo } from '../../shared/protocol';

export const Plugin = defineEntity({
  name: 'Plugin',
  tableName: 'core_plugins',
  properties: {
    id: p.string().length(60).primary(),
    enabled: p.boolean().default(true),
    installedAt: p.datetime(3),
  },
});

export const Page = defineEntity({
  name: 'Page',
  tableName: 'core_pages',
  properties: {
    id: p.string().length(120).primary(),
    pluginId: p.string().length(60).index(),
    /** The published version. Undo and rollback only move this pointer. */
    currentVersionId: p.string().length(36),
    /** The newest version shipped by the plugin, published or not. */
    pluginVersionId: p.string().length(36),
    pluginHash: p.string().length(64),
  },
});

export const PageVersion = defineEntity({
  name: 'PageVersion',
  tableName: 'core_page_versions',
  uniques: [{ properties: ['pageId', 'version'] }],
  properties: {
    id: p.string().length(36).primary(),
    pageId: p.string().length(120),
    version: p.integer(),
    parentId: p.string().length(36).nullable(),
    source: p.string().length(20).$type<PageVersionInfo['source']>(),
    note: p.string().length(500),
    document: p.json<PageDocument>(),
    createdAt: p.datetime(3),
  },
});

export const ActionLog = defineEntity({
  name: 'ActionLog',
  tableName: 'core_action_log',
  properties: {
    id: p.string().length(80).primary(),
    pageId: p.string().length(120),
    name: p.string().length(120),
    /** Null while running. The arguments are never stored: they may be sensitive. */
    response: p.json<ActionResponse>().nullable(),
    createdAt: p.datetime(3).index(),
  },
});

export const ChatMessage = defineEntity({
  name: 'ChatMessage',
  tableName: 'core_chat_messages',
  indexes: [{ properties: ['pageId', 'createdAt'] }],
  properties: {
    id: p.string().length(36).primary(),
    pageId: p.string().length(120),
    role: p.string().length(20).$type<'user' | 'assistant'>(),
    content: p.text(),
    meta: p.json<ChatMessageMeta>().nullable(),
    createdAt: p.datetime(3),
  },
});

/** The owner's account: one row. `password` is a slow hash of the web login password. */
export const User = defineEntity({
  name: 'User',
  tableName: 'core_users',
  properties: {
    id: p.string().length(36).primary(),
    password: p.string().length(200),
    salt: p.string().length(64),
    iterations: p.integer(),
    createdAt: p.datetime(3),
  },
});

/** A logged-in browser. The cookie carries a random token; only its hash is stored. */
export const LoginSession = defineEntity({
  name: 'LoginSession',
  tableName: 'core_login_sessions',
  properties: {
    tokenHash: p.string().length(64).primary(),
    /** Handed to tools that confirm the person is logged in, without exposing the cookie. */
    master: p.string().length(64),
    expiresAt: p.datetime(3),
    createdAt: p.datetime(3),
  },
});

export const coreEntities = [Plugin, Page, PageVersion, ActionLog, ChatMessage, User, LoginSession];
