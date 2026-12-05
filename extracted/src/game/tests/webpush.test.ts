// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { encryptPayload, vapidAuthorization, b64url, fromB64url } from '../online/push/webpush';

const subtle = crypto.subtle;
const enc = new TextEncoder();

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}
const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};

/** Receiver side of RFC 8291, written independently from the sender. */
async function decrypt(body: Uint8Array<ArrayBuffer>, uaKeys: CryptoKeyPair, auth: Uint8Array<ArrayBuffer>) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);
  const uaPublic = new Uint8Array(await subtle.exportKey('raw', uaKeys.publicKey));
  const asKey = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, uaKeys.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const padded = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext));
  expect(padded.at(-1)).toBe(2);
  return { text: new TextDecoder().decode(padded.slice(0, -1)), rs: new DataView(body.buffer, body.byteOffset).getUint32(16) };
}

describe('Web Push (RFC 8291 / 8292)', () => {
  it('encrypts a payload the subscriber can decrypt', async () => {
    const ua = (await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const p256dh = b64url(new Uint8Array(await subtle.exportKey('raw', ua.publicKey)));
    const body = await encryptPayload('{"title":"DZ Rami","body":"Amine t\'invite"}', { p256dh, auth: b64url(auth) });
    const { text, rs } = await decrypt(body, ua, auth);
    expect(text).toBe('{"title":"DZ Rami","body":"Amine t\'invite"}');
    expect(rs).toBe(4096);
  });

  it('VAPID token verifies with the public key, for the endpoint origin, valid under 24 h', async () => {
    const keys = (await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = await subtle.exportKey('jwk', keys.privateKey);
    const publicRaw = new Uint8Array(await subtle.exportKey('raw', keys.publicKey));
    const now = Date.UTC(2026, 11, 5, 12);
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', { publicKey: b64url(publicRaw), privateKey: jwk.d! }, 'https://rami.livereon.com', now);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(match[2]).toBe(b64url(publicRaw));
    const [h, c, s] = match[1].split('.');
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.publicKey, fromB64url(s), enc.encode(`${h}.${c}`));
    expect(ok).toBe(true);
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(c)));
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.sub).toBe('https://rami.livereon.com');
    expect(claims.exp * 1000 - now).toBeLessThanOrEqual(24 * 3600 * 1000);
    expect(claims.exp * 1000).toBeGreaterThan(now);
  });
});
