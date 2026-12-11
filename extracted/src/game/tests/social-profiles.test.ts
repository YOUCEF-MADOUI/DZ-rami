import { describe, expect, it } from 'vitest';
import { MemoryProfileKv, SocialService, normalizePseudo } from '../online/social';

const A = 'identity-aaaaaaaaaaaaaaaa';
const B = 'identity-bbbbbbbbbbbbbbbb';
const C = 'identity-cccccccccccccccc';
const DAY = 86_400_000;

function setup(start = Date.UTC(2026, 11, 5, 12)) {
  let now = start;
  let n = 0;
  const kv = new MemoryProfileKv();
  const make = () => new SocialService(kv, () => now, () => `p${++n}`);
  return { kv, social: make(), make, advance: (ms: number) => { now += ms; } };
}

function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected a refusal');
}

describe('profiles and pseudo (1.7.0)', () => {
  it('claims a pseudo once, whatever the case or accents', () => {
    const { social } = setup();
    expect(social.claimPseudo(A, '  Yécine ', undefined, '0001').pseudo).toBe('Yécine');
    expect(refusal(() => social.claimPseudo(B, 'yecine', undefined, '0001'))).toBe('Ce nom#indicatif est déjà pris.');
    expect(refusal(() => social.claimPseudo(B, 'YÉCINE', undefined, '0001'))).toBe('Ce nom#indicatif est déjà pris.');
    expect(normalizePseudo(' Ya   Cine ')).toBe('ya cine');
  });

  it('rejects invalid pseudos', () => {
    const { social } = setup();
    for (const bad of ['ab', 'x'.repeat(21), 'Robot 1', '<b>', '', 42])
      expect(refusal(() => social.claimPseudo(A, bad as string))).toMatch(/pseudo/i);
  });

  it('renaming frees the old pseudo', () => {
    const { social } = setup();
    const first = social.claimPseudo(A, 'Amine', undefined, '0001');
    expect(social.claimPseudo(A, 'Amine2', undefined, '0001').id).toBe(first.id);
    expect(social.claimPseudo(B, 'amine', undefined, '0001').pseudo).toBe('amine');
    expect(social.pseudoOf(A)).toBe('Amine2');
  });

  it('friend request then accept makes both friends, with notifications', () => {
    const { social } = setup();
    const a = social.claimPseudo(A, 'Amine', undefined, '0001');
    const b = social.claimPseudo(B, 'Sofiane', undefined, '0001');
    const sent = social.requestFriend(A, 'sofiane#0001');
    expect(sent).toEqual([expect.objectContaining({ to: b.id, kind: 'friendRequest', from: 'Amine', push: true })]);
    expect(social.profileOf(B)!.requestsIn).toEqual([a.id]);
    const answered = social.answerRequest(B, a.id, true);
    expect(answered).toEqual([expect.objectContaining({ to: a.id, kind: 'friendAccepted', from: 'Sofiane', push: true })]);
    expect(social.profileOf(A)!.friends).toEqual([b.id]);
    expect(social.profileOf(B)!.friends).toEqual([a.id]);
    expect(social.profileOf(A)!.requestsOut).toEqual([]);
  });

  it('crossed requests become a friendship', () => {
    const { social } = setup();
    social.claimPseudo(A, 'Amine', undefined, '0001');
    const b = social.claimPseudo(B, 'Sofiane', undefined, '0001');
    social.requestFriend(B, 'Amine#0001');
    social.requestFriend(A, 'Sofiane#0001');
    expect(social.profileOf(A)!.friends).toEqual([b.id]);
  });

  it('refuses a request to self, to a friend, to nobody, or without a pseudo', () => {
    const { social } = setup();
    social.claimPseudo(A, 'Amine', undefined, '0001');
    social.claimPseudo(B, 'Sofiane', undefined, '0001');
    expect(refusal(() => social.requestFriend(A, 'amine#0001'))).toMatch(/toi-même/);
    expect(refusal(() => social.requestFriend(A, 'Personne#0001'))).toBe('Aucun joueur avec ce nom#indicatif.');
    expect(refusal(() => social.requestFriend(C, 'Amine#0001'))).toMatch(/pseudo/);
    const b = social.profileOf(B)!;
    social.requestFriend(A, 'Sofiane#0001');
    social.answerRequest(B, social.profileOf(A)!.id, true);
    expect(refusal(() => social.requestFriend(A, 'Sofiane#0001'))).toMatch(/déjà ami/);
    expect(b.id).toBeTruthy();
  });

  it('refusing, cancelling and removing clean both sides', () => {
    const { social } = setup();
    const a = social.claimPseudo(A, 'Amine', undefined, '0001');
    const b = social.claimPseudo(B, 'Sofiane', undefined, '0001');
    social.requestFriend(A, 'Sofiane#0001');
    expect(social.answerRequest(B, a.id, false)).toEqual([]);
    expect(social.profileOf(A)!.requestsOut).toEqual([]);
    social.requestFriend(A, 'Sofiane#0001');
    social.cancelRequest(A, b.id);
    expect(social.profileOf(B)!.requestsIn).toEqual([]);
    social.requestFriend(A, 'Sofiane#0001');
    social.answerRequest(B, a.id, true);
    social.removeFriend(B, a.id);
    expect(social.profileOf(A)!.friends).toEqual([]);
    expect(social.profileOf(B)!.friends).toEqual([]);
  });

  it('limits friend requests to 20 a day per sender', () => {
    const { social } = setup();
    social.claimPseudo(A, 'Amine', undefined, '0001');
    for (let i = 0; i < 21; i++) social.claimPseudo(`identity-x${String(i).padStart(14, '0')}`, `Joueur${i}`, undefined, '0001');
    for (let i = 0; i < 20; i++) social.requestFriend(A, `Joueur${i}#0001`);
    expect(refusal(() => social.requestFriend(A, 'Joueur20#0001'))).toMatch(/demain/);
  });

  it('profiles survive a reload from the KV', () => {
    const { social, make } = setup();
    const a = social.claimPseudo(A, 'Amine', undefined, '0001');
    social.claimPseudo(B, 'Sofiane', undefined, '0001');
    social.requestFriend(A, 'Sofiane#0001');
    const again = make();
    expect(again.profileOf(A)!.id).toBe(a.id);
    expect(again.profileOf(B)!.requestsIn).toEqual([a.id]);
    expect(refusal(() => again.claimPseudo(C, 'AMINE', undefined, '0001'))).toBe('Ce nom#indicatif est déjà pris.');
  });

  it('seen writes at most once a day', () => {
    const { social, kv, advance } = setup();
    social.claimPseudo(A, 'Amine', undefined, '0001');
    const writes = kv.writes;
    social.seen(A);
    social.seen(A);
    expect(kv.writes).toBe(writes);
    advance(DAY);
    social.seen(A);
    expect(kv.writes).toBe(writes + 1);
  });

  it('prune forgets a profile idle 180 days, its pseudo and its links', () => {
    const { social, advance } = setup();
    const a = social.claimPseudo(A, 'Amine', undefined, '0001');
    social.claimPseudo(B, 'Sofiane', undefined, '0001');
    social.requestFriend(A, 'Sofiane#0001');
    social.answerRequest(B, a.id, true);
    advance(181 * DAY);
    social.seen(B);
    social.prune();
    expect(social.profileOf(A)).toBeUndefined();
    expect(social.profileOf(B)!.friends).toEqual([]);
    expect(social.claimPseudo(C, 'Amine', undefined, '0001').pseudo).toBe('Amine');
  });

  it("review: web push endpoints must be a real push service", () => {
    const keys = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
    const svc = new SocialService(new MemoryProfileKv(), () => 0, () => "px");
    svc.claimPseudo("identity-push-check-xxxx", "Pousse");
    expect(() => svc.registerPush("identity-push-check-xxxx", "web", { endpoint: "https://victim.example/hook/123456", keys })).toThrow();
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc123",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
      "https://web.push.apple.com/QGabc",
    ]) expect(() => svc.registerPush("identity-push-check-xxxx", "web", { endpoint, keys })).not.toThrow();
  });
});
