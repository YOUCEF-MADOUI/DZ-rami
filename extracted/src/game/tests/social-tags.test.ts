// 1.8.0: Nom#indicatif — the name is no longer unique, the name#tag pair is.
import { describe, expect, it } from 'vitest';
import { MemoryProfileKv, SocialService, handleKey } from '../online/social';

const A = 'identity-aaaaaaaaaaaaaaaa';
const B = 'identity-bbbbbbbbbbbbbbbb';
const C = 'identity-cccccccccccccccc';

function setup(start = Date.UTC(2026, 11, 11, 12)) {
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

const legacy = (id: string, pseudo: string, friends: string[]) =>
  JSON.stringify({ id, idh: `h-${id}`, pseudo, friends, requestsIn: [], requestsOut: [], acceptsInvites: true, push: { web: [], fcm: [] }, lastSeen: 0 });

describe('name#tag (1.8.0)', () => {
  it('two players may share a name, not a name#tag', () => {
    const { social } = setup();
    const a = social.claimPseudo(A, 'Amine', undefined, '1234');
    const b = social.claimPseudo(B, 'amine');
    expect(a.tag).toBe('1234');
    expect(b.tag).toMatch(/^\d{4}$/);
    expect(b.tag).not.toBe('1234');
    expect(refusal(() => social.claimPseudo(C, 'AMINE', undefined, '1234'))).toBe('Ce nom#indicatif est déjà pris.');
    expect(refusal(() => social.claimPseudo(C, 'Karim', undefined, '0000'))).toBe('Indicatif invalide : 4 chiffres.');
    expect(refusal(() => social.claimPseudo(C, 'Karim', undefined, '12a4'))).toBe('Indicatif invalide : 4 chiffres.');
  });

  it('changing only the name keeps the tag when it is still free', () => {
    const { social } = setup();
    social.claimPseudo(A, 'Amine', undefined, '1234');
    expect(social.claimPseudo(A, 'Yacine').tag).toBe('1234');
    expect(social.claimPseudo(A, 'Yacine', undefined, '4321').tag).toBe('4321');
  });

  it('suggests a free tag for a name', () => {
    const { social } = setup();
    social.claimPseudo(A, 'Amine', undefined, '1234');
    for (let i = 0; i < 20; i++) expect(social.freeTag('amine')).not.toBe('1234');
    expect(social.freeTag('amine')).toMatch(/^(?!0000)\d{4}$/);
  });

  it('a 1.7.0 profile without tag gets a free one at load and keeps its friends', () => {
    const { kv, make } = setup();
    kv.put('profile:p1', legacy('p1', 'Amine', ['p2']));
    kv.put('profile:p2', legacy('p2', 'amine', ['p1']));
    const social = make();
    const [p1, p2] = [social.get('p1')!, social.get('p2')!];
    expect(p1.tag).toMatch(/^\d{4}$/);
    expect(p2.tag).toMatch(/^\d{4}$/);
    expect(p2.tag).not.toBe(p1.tag);
    expect(p1.friends).toEqual(['p2']);
    expect(JSON.parse(kv.get('profile:p1') as string).tag).toBe(p1.tag);
    expect(handleKey('Amine', p1.tag)).toBe(`amine#${p1.tag}`);
  });

  it('friend request by name#tag, and by id', () => {
    const { social } = setup();
    social.claimPseudo(A, 'Amine', undefined, '1111');
    const b = social.claimPseudo(B, 'Karim', undefined, '2222');
    expect(refusal(() => social.requestFriend(A, 'Karim'))).toBe("Indique le nom et l'#indicatif.");
    expect(refusal(() => social.requestFriend(A, 'Karim#9999'))).toBe('Aucun joueur avec ce nom#indicatif.');
    expect(social.requestFriend(A, ' karim # 2222')[0].kind).toBe('friendRequest');
    social.cancelRequest(A, b.id);
    expect(social.requestFriendById(A, b.id)[0].kind).toBe('friendRequest');
    expect(refusal(() => social.requestFriendById(A, 'nobody'))).toBe('Joueur introuvable.');
  });

  it('the view carries the tags', () => {
    const { social } = setup();
    social.claimPseudo(A, 'Amine', undefined, '1111');
    social.claimPseudo(B, 'Karim', undefined, '2222');
    social.requestFriend(A, 'Karim#2222');
    const view = social.view(A, () => 'online', ['p2']);
    expect(view.me?.tag).toBe('1111');
    expect(view.requestsOut).toEqual([{ id: 'p2', pseudo: 'Karim', tag: '2222' }]);
    expect(view.online[0].tag).toBe('2222');
  });
});
