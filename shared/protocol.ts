import type { PageDocument } from './page';

export type A2uiWireMessage = Record<string, any>;

/** The published version of a page. */
export interface PageSnapshot {
  pageId: string;
  pluginId: string;
  versionId: string;
  version: number;
  document: PageDocument;
}

export interface PageResponse {
  ok: true;
  page: PageSnapshot;
  data: PageData;
}

/** Values by data path. A path that failed to load is listed in `errors` instead. */
export interface PageData {
  values: Record<string, unknown>;
  errors: Record<string, string>;
}

export interface LoginResponse {
  ok: true;
}

export interface NavPage {
  id: string;
  route: string;
  title: string;
  /** Sidebar heading, usually the plugin's navGroup. */
  group: string;
  icon?: string;
  pluginId: string;
}

export interface Manifest {
  ok: true;
  pages: NavPage[];
}

/** SSE only says what changed; clients fetch the new state themselves. */
export type ServerEvent =
  | { type: 'page.published'; pageId: string; versionId: string; version: number }
  | { type: 'data.invalidated'; tools: string[]; causedBy?: string }
  | { type: 'manifest.changed' };

export interface ActionRequest {
  actionId: string;
  pageId: string;
  name: string;
  context: Record<string, unknown>;
}

export type ActionResponse =
  | { ok: true; actionId: string; result?: unknown }
  | { ok: false; actionId?: string; error: { code: string; message: string } };

export interface PageVersionInfo {
  id: string;
  version: number;
  source: 'plugin' | 'user' | 'agent';
  note: string;
  createdAt: string;
  current: boolean;
}

export interface ApiErrorBody {
  ok: false;
  error: { code: string; message: string };
}
