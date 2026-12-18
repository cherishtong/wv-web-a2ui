import { pathToFileURL } from 'node:url';
import { closeDatabase, getDatabase, openDatabase, resolveDbPath, type Db } from './db';
import { buildTodoTemplate, TODO_ROUTE, TODO_SEED_TODOS, TODO_SURFACE_ID } from './templates/todo';
import { CATALOG_ID } from '../shared/catalog';

/**
 * Idempotent seeding:
 *  - upserts the surface template (keeps revision/last_seq and existing data),
 *  - inserts starter todos only on a brand-new database.
 */
export function seedDatabase(
  db: Db = getDatabase(),
  options: { resetTodos?: boolean; preserveTemplate?: boolean } = {},
): void {
  const now = new Date().toISOString();
  const components = JSON.stringify(buildTodoTemplate());

  const existing = db
    .prepare('SELECT surface_id FROM surfaces WHERE surface_id = ?')
    .get(TODO_SURFACE_ID) as { surface_id: string } | undefined;

  if (existing) {
    if (options.preserveTemplate) {
      // Keep chat-edited templates across server restarts; only ensure the
      // route/catalog metadata is current.
      db.prepare(
        `UPDATE surfaces
            SET route = ?, catalog_id = ?, updated_at = ?
          WHERE surface_id = ?`,
      ).run(TODO_ROUTE, CATALOG_ID, now, TODO_SURFACE_ID);
    } else {
      db.prepare(
        `UPDATE surfaces
            SET route = ?, catalog_id = ?, components_json = ?, updated_at = ?
          WHERE surface_id = ?`,
      ).run(TODO_ROUTE, CATALOG_ID, components, now, TODO_SURFACE_ID);
    }
  } else {
    db.prepare(
      `INSERT INTO surfaces (surface_id, route, catalog_id, revision, last_seq, components_json, updated_at)
       VALUES (?, ?, ?, 0, 0, ?, ?)`,
    ).run(TODO_SURFACE_ID, TODO_ROUTE, CATALOG_ID, components, now);
  }

  const count = (db.prepare('SELECT COUNT(*) AS n FROM todos').get() as { n: number }).n;
  if (count === 0 || options.resetTodos) {
    const insert = db.prepare(
      `INSERT OR REPLACE INTO todos (id, title, done, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const tx = db.transaction(() => {
      if (options.resetTodos) db.prepare('DELETE FROM todos').run();
      TODO_SEED_TODOS.forEach((todo, index) => {
        insert.run(todo.id, todo.title, todo.done ? 1 : 0, index, now, now);
      });
    });
    tx();
  }
}

function main(): void {
  const reset = process.argv.includes('--reset');
  const path = resolveDbPath();
  const db = openDatabase(path);
  seedDatabase(db, { resetTodos: reset });
  db.close();
  closeDatabase();
  console.log(`[seed] ${TODO_SURFACE_ID} ready at ${path}${reset ? ' (todos reset)' : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
