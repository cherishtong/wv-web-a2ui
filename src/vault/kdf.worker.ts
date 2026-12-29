/// <reference lib="webworker" />
/**
 * Key derivation runs here, off the page's main thread, so the unlock form and
 * its spinner keep moving while Argon2id works.
 */
import { argon2id } from '@noble/hashes/argon2.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

const encoder = new TextEncoder();
const fromB64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
const toB64 = (bytes: Uint8Array) => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

interface Request {
  password: string;
  kdf: { t: number; m: number; p: number; salt: string };
  login?: { salt: string; iterations: number };
  needKey?: boolean;
}

self.onmessage = (event: MessageEvent<Request>) => {
  const { password, kdf, login, needKey = true } = event.data;
  try {
    const passwordBytes = encoder.encode(password.normalize('NFKC'));
    const key = needKey
      ? argon2id(passwordBytes, fromB64(kdf.salt), {
          t: kdf.t,
          m: kdf.m,
          p: kdf.p,
          dkLen: 32,
          maxmem: 256 * 1024 * 1024,
        })
      : undefined;
    const proof = login
      ? toB64(pbkdf2(sha256, passwordBytes, fromB64(login.salt), { c: login.iterations, dkLen: 32 }))
      : undefined;
    (self as unknown as Worker).postMessage({ ok: true, key, proof }, key ? [key.buffer] : []);
  } catch (error) {
    (self as unknown as Worker).postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
