/**
 * Database access. `DATABASE_URL` picks the driver; the entities are shared:
 *   mysql://user:password@host:3306/butler   development and production
 *   sqlite::memory: or sqlite:/path/file.db  tests, tables built from entities
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MikroORM as MySqlOrm } from '@mikro-orm/mysql';
import type { Em } from './plugin';

export interface Database {
  readonly dialect: 'mysql' | 'sqlite';
  em(): Em;
  schemaDiff(): Promise<string>;
  close(): Promise<void>;
}

export interface MigrationSource {
  owner: string;
  dir: string;
}

export async function openDatabase(
  url: string,
  entities: any[],
  migrations: MigrationSource[],
): Promise<Database> {
  if (url.startsWith('sqlite:')) {
    // Loaded only here: the production server runs MySQL and never needs the native SQLite driver.
    const { MikroORM: SqliteOrm } = await import('@mikro-orm/sqlite');
    const orm = await SqliteOrm.init({ entities, dbName: url.slice('sqlite:'.length) });
    await orm.schema.update({ safe: true });
    return {
      dialect: 'sqlite',
      em: () => orm.em.fork() as unknown as Em,
      schemaDiff: () => orm.schema.getUpdateSchemaSQL({ safe: true }),
      close: () => orm.close(),
    };
  }
  if (!url.startsWith('mysql:')) throw new Error('DATABASE_URL 必须以 mysql:// 或 sqlite: 开头');
  const orm = await MySqlOrm.init({ entities, clientUrl: url, charset: 'utf8mb4', timezone: 'Z' });
  await orm.schema.ensureDatabase();
  await migrate(orm.em.fork() as unknown as Em, migrations);
  return {
    dialect: 'mysql',
    em: () => orm.em.fork() as unknown as Em,
    schemaDiff: () => orm.schema.getUpdateSchemaSQL({ safe: true }),
    close: () => orm.close(),
  };
}

/** Applies each owner's `*.sql` files in name order, once. MySQL cannot roll DDL back, so files stay small. */
async function migrate(em: Em, sources: MigrationSource[]): Promise<void> {
  const connection = em.getConnection();
  await connection.execute(
    `create table if not exists core_migrations (
       name varchar(200) not null primary key,
       checksum varchar(64) not null,
       applied_at datetime(3) not null
     ) default character set utf8mb4`,
  );
  const rows = (await connection.execute('select name, checksum from core_migrations')) as Array<{
    name: string;
    checksum: string;
  }>;
  const applied = new Map(rows.map((row) => [row.name, row.checksum]));
  for (const { owner, dir } of sources) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
      const name = `${owner}/${file}`;
      const sql = readFileSync(join(dir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const known = applied.get(name);
      if (known === checksum) continue;
      if (known) throw new Error(`迁移 ${name} 已执行过，但内容被改动。请新增迁移文件，不要修改旧文件。`);
      for (const statement of sql.split(/;\s*(?:\n|$)/).map((part) => part.trim()).filter(Boolean)) {
        await connection.execute(statement);
      }
      await connection.execute('insert into core_migrations (name, checksum, applied_at) values (?, ?, ?)', [
        name,
        checksum,
        new Date(),
      ]);
      console.log(`[db] 已执行迁移 ${name}`);
    }
  }
}
