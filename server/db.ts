import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type Db = Database.Database;

let singleton: Db | null = null;

export function resolveDbPath(): string {
  return process.env.A2UI_DB_PATH || resolve(process.cwd(), 'data', 'a2ui.db');
}

export function openDatabase(path: string = resolveDbPath()): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

export function getDatabase(): Db {
  if (!singleton) singleton = openDatabase();
  return singleton;
}

/** Test helper: forget the singleton so a fresh database file can be opened. */
export function closeDatabase(): void {
  singleton?.close();
  singleton = null;
}

export function migrate(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS surfaces (
      surface_id      TEXT PRIMARY KEY,
      route           TEXT NOT NULL UNIQUE,
      catalog_id      TEXT NOT NULL,
      revision        INTEGER NOT NULL DEFAULT 0,
      last_seq        INTEGER NOT NULL DEFAULT 0,
      components_json TEXT NOT NULL,
      updated_at      TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS todos (
      id         TEXT PRIMARY KEY,
      title      TEXT NOT NULL,
      done       INTEGER NOT NULL DEFAULT 0,
      position   INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_todos_position ON todos (position, created_at);

    CREATE TABLE IF NOT EXISTS action_log (
      action_id     TEXT PRIMARY KEY,
      surface_id    TEXT NOT NULL,
      name          TEXT NOT NULL,
      context_json  TEXT NOT NULL,
      status        TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at    TEXT NOT NULL,
      completed_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      surface_id    TEXT NOT NULL,
      seq           INTEGER NOT NULL,
      revision      INTEGER NOT NULL,
      caused_by     TEXT,
      envelope_json TEXT NOT NULL,
      created_at    TEXT NOT NULL,
      PRIMARY KEY (surface_id, seq)
    );

    CREATE INDEX IF NOT EXISTS idx_events_surface_seq ON events (surface_id, seq);

    CREATE TABLE IF NOT EXISTS surface_ui_state (
      surface_id TEXT NOT NULL,
      path       TEXT NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (surface_id, path)
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id         TEXT PRIMARY KEY,
      surface_id TEXT NOT NULL,
      role       TEXT NOT NULL,
      content    TEXT NOT NULL,
      meta_json  TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_surface_created
      ON chat_messages (surface_id, created_at);
  `);
}
