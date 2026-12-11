// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createPushSender, pushText } from '../online/push/sender';
import { b64url, fromB64url } from '../online/push/webpush';
import type { Profile, SocialEvent } from '../online/social';

const subtle = crypto.subtle;

async function rsaAccount() {
  const keys = (await subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await subtle.exportKey('pkcs8', keys.privateKey));
  const b64 = btoa(String.fromCharCode(...pkcs8)).replace(/(.{64})/g, '$1\n');
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`;
  return { keys, account: JSON.stringify({ project_id: 'dz-rami-test', client_email: 'push@dz-rami-test.iam.gserviceaccount.com', private_key: pem }) };
}
async function vapidKeys() {
  const keys = (await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair;
  return { publicKey: b64url(new Uint8Array(await subtle.exportKey('raw', keys.publicKey))), privateKey: (await subtle.exportKey('jwk', keys.privateKey)).d! };
}
async function webSub() {
  const ua = (await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  return { endpoint: 'https://push.example.com/send/xyz', keys: { p256dh: b64url(new Uint8Array(await subtle.exportKey('raw', ua.publicKey))), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) } };
}
const profile = (push: Profile['push']): Profile => ({ id: 'p2', idh: 'h', pseudo: 'Sofiane', tag: '2222', avatar: 0, friends: [], requestsIn: [], requestsOut: [], acceptsInvites: true, push, lastSeen: 0 });
const invite: SocialEvent = { to: 'p2', kind: 'invite', from: 'Amine', push: true, inviteId: 'i1', roomName: 'Les cousins' };
const ok = (body: unknown = {}) => new Response(JSON.stringify(body), { status: 200 });

describe('push sender (1.7.0)', () => {
  it('texts', () => {
    expect(pushText(invite)).toEqual({ title: 'Invitation DZ Rami', body: 'Amine t’invite à sa table « Les cousins ».' });
    expect(pushText({ ...invite, kind: 'friendRequest' }).body).toBe('Amine veut t’ajouter en ami.');
    expect(pushText({ ...invite, kind: 'friendAccepted' }).body).toBe('Amine a accepté ta demande d’ami.');
  });

  it('does nothing without keys', async () => {
    const fetchFn = vi.fn();
    const send = createPushSender({}, fetchFn as unknown as typeof fetch, () => {});
    await send(profile({ web: [await webSub()], fcm: ['token-123456789'] }), invite);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('FCM: signs the assertion, caches the token, sends the invitation with its id', async () => {
    const { keys, account } = await rsaAccount();
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return url.includes('oauth2') ? ok({ access_token: 'ya29.token', expires_in: 3600 }) : ok({ name: 'm1' });
    });
    let now = Date.UTC(2026, 11, 5, 12);
    const send = createPushSender({ fcmAccount: account }, fetchFn as unknown as typeof fetch, () => {}, () => now);
    await send(profile({ web: [], fcm: ['token-123456789'] }), invite);
    now += 10 * 60_000;
    await send(profile({ web: [], fcm: ['token-123456789'] }), invite);
    const oauth = calls.filter((c) => c.url === 'https://oauth2.googleapis.com/token');
    expect(oauth).toHaveLength(1);
    const assertion = new URLSearchParams(String(oauth[0].init.body)).get('assertion')!;
    const [h, c, s] = assertion.split('.');
    expect(await subtle.verify('RSASSA-PKCS1-v1_5', keys.publicKey, fromB64url(s), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(c)));
    expect(claims).toMatchObject({ iss: 'push@dz-rami-test.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token' });
    const sends = calls.filter((x) => x.url === 'https://fcm.googleapis.com/v1/projects/dz-rami-test/messages:send');
    expect(sends).toHaveLength(2);
    expect((sends[0].init.headers as Record<string, string>).Authorization).toBe('Bearer ya29.token');
    const message = JSON.parse(String(sends[0].init.body)).message;
    expect(message).toMatchObject({ token: 'token-123456789', notification: { title: 'Invitation DZ Rami' }, data: { kind: 'invite', inviteId: 'i1' } });
  });

  it('a rejected subscription is dropped: 410 for the web, UNREGISTERED for FCM', async () => {
    const { account } = await rsaAccount();
    const sub = await webSub();
    const fetchFn = vi.fn(async (url: string, _init?: RequestInit) => {
      void _init;
      if (url.includes('oauth2')) return ok({ access_token: 't', expires_in: 3600 });
      if (url.startsWith('https://push.example.com')) return new Response('', { status: 410 });
      return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 });
    });
    const dropped: [string, string, string][] = [];
    const send = createPushSender({ fcmAccount: account, vapid: await vapidKeys(), subject: 'https://rami.livereon.com' }, fetchFn as unknown as typeof fetch, (id, kind, value) => dropped.push([id, kind, value]));
    await send(profile({ web: [sub], fcm: ['token-123456789'] }), invite);
    expect(dropped).toEqual(expect.arrayContaining([['p2', 'web', sub.endpoint], ['p2', 'fcm', 'token-123456789']]));
    const web = fetchFn.mock.calls.find(([url]) => String(url).startsWith('https://push.example.com'))!;
    const headers = (web[1] as unknown as RequestInit).headers as Record<string, string>;
    expect(headers['Content-Encoding']).toBe('aes128gcm');
    expect(headers.Authorization).toMatch(/^vapid t=.+, k=.+$/);
  });

  it('a network failure never throws', async () => {
    const fetchFn = vi.fn(async () => { throw new Error('offline'); });
    const send = createPushSender({ vapid: await vapidKeys(), subject: 'https://rami.livereon.com' }, fetchFn as unknown as typeof fetch, () => {});
    await expect(send(profile({ web: [await webSub()], fcm: [] }), invite)).resolves.toBeUndefined();
  });
});
