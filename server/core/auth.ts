/**
 * Web login: one account, a slow password hash, and an HttpOnly cookie that
 * carries a random token. Database rows only ever hold hashes.
 * Losing the cookie logs the browser out; deleting the row logs it out everywhere.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pbkdf2Sync } from 'node:crypto';
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { LoginSession, User } from './entities';
import type { Em } from './plugin';

export const COOKIE = 'butler_session';
const ITERATIONS = 310_000;
const MAX_FAILURES = 10;
const LOCKOUT_MS = 15 * 60 * 1000;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const hashPassword = (password: string, salt: string, iterations: number) =>
  pbkdf2Sync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), iterations, 32, 'sha256').toString('base64');

/** First start: create the account from BUTLER_INIT_PASSWORD so a fresh copy is never open to everyone. */
export async function ensureUser(em: Em): Promise<void> {
  const existing = await em.count(User, {});
  if (existing > 0) return;
  const password = process.env.BUTLER_INIT_PASSWORD;
  if (!password || password.length < 6) {
    throw new Error('首次启动：请在 .env 里设置 BUTLER_INIT_PASSWORD（至少 6 位）作为登录密码，然后重新启动。');
  }
  const salt = randomBytes(16).toString('base64');
  em.create(User, {
    id: 'owner',
    salt,
    iterations: ITERATIONS,
    password: hashPassword(password, salt, ITERATIONS),
    createdAt: new Date(),
  });
  await em.flush();
  console.log('[auth] 已按 BUTLER_INIT_PASSWORD 创建登录账号');
}

export class Auth {
  private failures = new Map<string, { count: number; until: number }>();

  constructor(private readonly em: () => Em) {}

  private get remaining() {
    return 30 * 24 * 60 * 60 * 1000;
  }

  async login(c: Context, rawPassword: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    const failure = this.failures.get(ip);
    if (failure && failure.until > Date.now() && failure.count >= MAX_FAILURES) {
      return { status: 429, body: { ok: false, error: { code: 'RATE_LIMITED', message: '尝试次数太多，请 15 分钟后再试' } } };
    }
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    const user = await this.em().findOne(User, { id: 'owner' });
    const hash = user ? hashPassword(password, user.salt, user.iterations) : '';
    const ok = Boolean(user) && timingSafeEqual(Buffer.from(hash), Buffer.from(user!.password)) && password.length > 0;
    if (!ok) {
      const count = (failure && failure.until > Date.now() ? failure.count : 0) + 1;
      this.failures.set(ip, { count, until: Date.now() + LOCKOUT_MS });
      return { status: 401, body: { ok: false, error: { code: 'INVALID_CREDENTIALS', message: '登录密码不正确' } } };
    }
    this.failures.delete(ip);
    const token = randomBytes(32).toString('base64url');
    const em = this.em();
    em.create(LoginSession, {
      tokenHash: sha256(token),
      master: randomBytes(32).toString('hex'),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + this.remaining),
    });
    await em.flush();
    setCookie(c, COOKIE, token, {
      httpOnly: true,
      sameSite: 'Strict',
      secure: process.env.COOKIE_SECURE === '1',
      path: '/',
      maxAge: this.remaining / 1000,
    });
    return { status: 200, body: { ok: true } };
  }

  async logout(c: Context): Promise<void> {
    const token = getCookie(c, COOKIE);
    if (token) await this.em().nativeDelete(LoginSession, { tokenHash: sha256(token) });
    deleteCookie(c, COOKIE, { path: '/' });
  }

  /** The session behind a request, or undefined. Expired rows are ignored. */
  async session(c: Context): Promise<{ master: string } | undefined> {
    const token = getCookie(c, COOKIE);
    if (!token) return undefined;
    const row = await this.em().findOne(LoginSession, { tokenHash: sha256(token), expiresAt: { $gt: new Date() } });
    return row ? { master: row.master } : undefined;
  }
}
