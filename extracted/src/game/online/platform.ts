/**
 * Platform-neutral primitives for the online server: they run the same in
 * Node (tests, dev), in Cloudflare Workers and in a WebView. No `node:*`.
 */
import { scrypt } from "@noble/hashes/scrypt";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

// Same parameters as Node's `scryptSync(password, salt, 32)` defaults, so
// hashes written by the previous Node server keep verifying.
const SCRYPT = { N: 16384, r: 8, p: 1, dkLen: 32 } as const;

export function randomHex(bytes: number): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function randomUnit(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000;
}

export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

export function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function derive(password: string, salt: string): Uint8Array {
  // The salt is used as its hex *string*, exactly like the Node version did.
  return scrypt(utf8ToBytes(password), utf8ToBytes(salt), SCRYPT);
}

export function hashPassword(password: string): string {
  const salt = randomHex(16);
  return `${salt}:${bytesToHex(derive(password, salt))}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key || !/^[0-9a-f]{64}$/.test(key)) return false;
  return safeEqual(hexToBytes(key), derive(password, salt));
}
