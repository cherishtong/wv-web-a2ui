import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Loads `.env` without overriding variables that are already set. */
export function loadEnv(): void {
  const file = resolve(process.cwd(), '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('缺少 DATABASE_URL。复制 .env.example 为 .env，填入数据库地址。');
  return url;
}

export function serverPort(): number {
  return Number(process.env.PORT ?? 3100);
}
