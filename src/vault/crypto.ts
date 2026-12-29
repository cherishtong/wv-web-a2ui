/**
 * Everything secret is encrypted here, in the browser, before it is sent.
 * The server only ever sees ciphertext.
 *
 *   二级密码 ──Argon2id(盐)──▶ KEK ──AES-256-GCM 解开──▶ 数据密钥 ──AES-256-GCM──▶ 账号、密码、备注
 *   二级密码 ──PBKDF2(另一个盐)──▶ 登录口令（发给服务端，用来以后校验登录，不等于也不会暴露二级密码）
 */
import { gcm } from '@noble/ciphers/aes.js';
import { argon2id } from '@noble/hashes/argon2.js';
import { pbkdf2, pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';

export interface Sealed {
  iv: string;
  ct: string;
}

export interface KdfParams {
  t: number;
  m: number;
  p: number;
  salt: string;
}

/** Argon2id cost: 46 MiB, 2 passes — the OWASP minimum, and quick enough to type a password for. */
export const DEFAULT_KDF = { t: 2, m: 47104, p: 1 } as const;
export const LOGIN_ITERATIONS = 210_000;
/** Changing this breaks every stored entry, so it is fixed and written into each ciphertext's context. */
const VERSION = 'v1';

export function toB64(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function fromB64(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function seal(key: Uint8Array, plaintext: string, aad: string): Sealed {
  const iv = randomBytes(12);
  const ct = gcm(key, iv, encoder.encode(aad)).encrypt(encoder.encode(plaintext));
  return { iv: toB64(iv), ct: toB64(ct) };
}

/** Returns null when the key is wrong or the data was altered. */
export function open(key: Uint8Array, sealed: Sealed, aad: string): string | null {
  try {
    const plain = gcm(key, fromB64(sealed.iv), encoder.encode(aad)).decrypt(fromB64(sealed.ct));
    return decoder.decode(plain);
  } catch {
    return null;
  }
}

/**
 * Derives the key (and optionally the login proof) in a worker so the page
 * stays responsive. Falls back to computing inline where there are no workers
 * (tests, very old browsers).
 */
function derive(
  password: string,
  kdf: KdfParams,
  options: { needKey: boolean },
  login?: { salt: string; iterations: number },
): Promise<{ key?: Uint8Array; proof?: string }> {
  if (typeof Worker === 'undefined') {
    const passwordBytes = encoder.encode(password.normalize('NFKC'));
    const key = options.needKey
      ? argon2id(passwordBytes, fromB64(kdf.salt), { t: kdf.t, m: kdf.m, p: kdf.p, dkLen: 32, maxmem: 256 * 1024 * 1024 })
      : undefined;
    const proof = login
      ? toB64(pbkdf2(sha256, encoder.encode(password.normalize('NFKC')), fromB64(login.salt), { c: login.iterations, dkLen: 32 }))
      : undefined;
    return Promise.resolve({ key, proof });
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./kdf.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => worker.terminate();
    worker.onmessage = (event: MessageEvent<{ ok: boolean; key?: Uint8Array; proof?: string; error?: string }>) => {
      finish();
      if (event.data.ok) resolve({ key: event.data.key, proof: event.data.proof });
      else reject(new Error(event.data.error ?? '密钥计算失败'));
    };
    worker.onerror = (error) => {
      finish();
      reject(new Error(error.message || '密钥计算失败'));
    };
    worker.postMessage({ password, kdf, login, needKey: options.needKey });
  });
}

export async function deriveKek(password: string, kdf: KdfParams): Promise<Uint8Array> {
  return (await derive(password, kdf, { needKey: true })).key!;
}

/** One worker round for set-up: the key and the login proof come from the same password. */
export async function deriveSetup(
  password: string,
  kdf: KdfParams,
  login: { salt: string; iterations: number },
): Promise<{ key: Uint8Array; proof: string }> {
  return (await derive(password, kdf, { needKey: true }, login)) as { key: Uint8Array; proof: string };
}

export async function loginProof(password: string, salt: string, iterations: number): Promise<string> {
  const hash = await pbkdf2Async(sha256, encoder.encode(password.normalize('NFKC')), fromB64(salt), {
    c: iterations,
    dkLen: 32,
  });
  return toB64(hash);
}

export function newKey(): Uint8Array {
  return randomBytes(32);
}

export function newSalt(): string {
  return toB64(randomBytes(16));
}

export const dkAad = () => `vault:${VERSION}:dk`;
export const fieldAad = (entryId: string, field: string) => `vault:${VERSION}:entry:${entryId}:${field}`;
export const loginAad = () => `vault:${VERSION}:login`;

const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+';

/** Random password, with the same character classes as the old desktop tool. */
export function generatePassword(length = 20): string {
  const bytes = randomBytes(length * 2);
  let out = '';
  for (let index = 0; out.length < length; index += 1) {
    // Rejection sampling keeps every character equally likely.
    if (bytes[index] < 256 - (256 % PASSWORD_CHARS.length)) out += PASSWORD_CHARS[bytes[index] % PASSWORD_CHARS.length];
  }
  return out;
}
