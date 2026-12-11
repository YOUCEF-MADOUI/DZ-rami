// @vitest-environment node
// 1.8.0: drawn avatar for everyone, photo for the owner and the friends only.
import { describe, expect, it } from 'vitest';
import { MemoryProfileKv, SocialService } from '../online/social';
import { OnlineService } from '../online/server';
import { MemoryPersistence } from '../online/store';
import { OnlineHub, type HubSocket } from '../online/hub';
import { PROTOCOL_VERSION, type ServerMessage } from '../online/wire';

const A = 'identity-aaaaaaaaaaaaaaaa';
const B = 'identity-bbbbbbbbbbbbbbbb';
const C = 'identity-cccccccccccccccc';
const photo = (chars: number, type = 'webp') => {
  const head = `data:image/${type};base64,`;
  return head + 'A'.repeat(chars - head.length);
};

function setup() {
  let n = 0;
  const kv = new MemoryProfileKv();
  const social = new SocialService(kv, () => Date.UTC(2026, 11, 11, 12), () => `p${++n}`);
  const a = social.claimPseudo(A, 'Amine', undefined, '1111');
  const b = social.claimPseudo(B, 'Karim', undefined, '2222');
  const c = social.claimPseudo(C, 'Lyes', undefined, '3333');
  social.requestFriendById(A, b.id);
  social.answerRequest(B, a.id, true);
  return { kv, social, a, b, c };
}

function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected a refusal');
}

describe('avatar and photo (1.8.0)', () => {
  it('avatar: 12 choices, a default for everyone', () => {
    const { social, a } = setup();
    expect(a.avatar).toBeGreaterThanOrEqual(0);
    expect(a.avatar).toBeLessThan(12);
    social.setAvatar(A, 5);
    expect(social.get(a.id)!.avatar).toBe(5);
    expect(refusal(() => social.setAvatar(A, 12))).toBe('Avatar invalide.');
    expect(refusal(() => social.setAvatar(A, '3'))).toBe('Avatar invalide.');
    expect(social.view(C, () => 'online', [a.id]).online[0].avatar).toBe(5);
  });

  it('photo: JPEG or WebP, 24 000 characters at most', () => {
    const { social } = setup();
    expect(refusal(() => social.setPhoto(A, photo(100, 'png')))).toBe('Photo invalide : JPEG ou WebP.');
    expect(refusal(() => social.setPhoto(A, 'hello'))).toBe('Photo invalide : JPEG ou WebP.');
    expect(refusal(() => social.setPhoto(A, photo(24_001)))).toBe('Photo trop lourde.');
    social.setPhoto(A, photo(24_000, 'jpeg'));
  });

  it('photo: owner and friends only', () => {
    const { kv, social, a } = setup();
    social.setPhoto(A, photo(500));
    expect(social.get(a.id)!.photoRev).toBe(1);
    social.setPhoto(A, photo(600));
    expect(social.get(a.id)!.photoRev).toBe(2);
    expect(social.photo(A, a.id)).toEqual({ id: a.id, rev: 2, data: photo(600) });
    expect(social.photo(B, a.id).data).toBe(photo(600));
    expect(refusal(() => social.photo(C, a.id))).toBe('Photo réservée aux amis.');
    expect(social.view(B, () => 'online', [a.id]).friends[0].photoRev).toBe(2);
    expect(social.view(C, () => 'online', [a.id]).online[0].photoRev).toBeUndefined();
    expect(social.view(A, () => 'online', []).me?.photoRev).toBe(2);
    social.clearPhoto(A);
    expect(kv.get(`photo:${a.id}`)).toBeUndefined();
    expect(social.get(a.id)!.photoRev).toBeUndefined();
    expect(refusal(() => social.photo(B, a.id))).toBe('Pas de photo.');
  });
});

class FakeSocket implements HubSocket {
  sent: ServerMessage[] = [];
  token?: string;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
}

describe('photo over the socket (1.8.0)', () => {
  it('a 30 kB setPhoto is answered, not closed as too large', () => {
    const kv = new MemoryProfileKv();
    let n = 0;
    const social = new SocialService(kv, () => Date.now(), () => `p${++n}`);
    const service = new OnlineService(new MemoryPersistence(), () => Date.now(), { pseudoOf: (i) => social.pseudoOf(i) });
    const sockets: FakeSocket[] = [];
    const hub = new OnlineHub(service, () => sockets, undefined, { social });
    const s = new FakeSocket();
    sockets.push(s);
    hub.message(s, JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, identity: A }));
    hub.message(s, JSON.stringify({ t: 'req', id: 'q1', body: { command: 'setPseudo', pseudo: 'Amine' } }));
    hub.message(s, JSON.stringify({ t: 'req', id: 'q2', body: { command: 'setPhoto', data: photo(24_000) } }));
    expect(s.sent.some((m) => m.t === 'fatal')).toBe(false);
    const reply = s.sent.find((m) => m.t === 'res' && (m as { id: string }).id === 'q2') as { ok: boolean } | undefined;
    expect(reply?.ok).toBe(true);
  });
});
