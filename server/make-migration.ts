/**
 * Writes the SQL that brings the database in DATABASE_URL up to the entity definitions:
 *   npm run db:migration -- todo add_due_date
 * Review the file before committing it; it runs at the next start.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase } from './core/db';
import { discoverPlugins, entitiesOf, migrationSources } from './core/kernel';
import { databaseUrl, loadEnv } from './env';

loadEnv();
const [owner, rawLabel = 'change'] = process.argv.slice(2);
const label = rawLabel.replace(/^\d+_/, '').replace(/[^a-z0-9_]/gi, '_') || 'change';
const plugins = await discoverPlugins();
const sources = migrationSources(plugins);
const target = sources.find((source) => source.owner === owner);
if (!target) {
  console.error(`用法：npm run db:migration -- <${sources.map((source) => source.owner).join('|')}> <说明>`);
  process.exit(1);
}
// Existing migrations run first, so only the owner's new changes remain in the diff.
const entities = owner === 'core' ? entitiesOf([]) : (plugins.find((plugin) => plugin.id === owner)!.entities ?? []);
if (entities.length === 0) {
  console.log(`${owner} 没有自己的表`);
  process.exit(0);
}
const db = await openDatabase(databaseUrl(), entities, sources);
const sql = (await db.schemaDiff()).trim();
await db.close();
if (!sql) {
  console.log('没有需要迁移的改动');
} else {
  mkdirSync(target.dir, { recursive: true });
  const number = String(readdirSync(target.dir).filter((name) => name.endsWith('.sql')).length + 1).padStart(4, '0');
  const file = join(target.dir, `${number}_${label}.sql`);
  writeFileSync(file, `${sql}\n`);
  console.log(`已生成 ${file}`);
}
