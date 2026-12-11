// @vitest-environment node
// 1.8.0: two-person chat whose messages are deleted from the server once read.
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryProfileKv, SocialService } from '../online/social';
import { CHAT_DAILY_PER_SENDER, ChatStore } from '../online/chat';
import { cleanText } from '../online/word-filter';
import { OnlineService } from '../online/server';
import { MemoryPersistence } from '../online/store';
import { OnlineHub, type HubSocket } from '../online/hub';
import { PROTOCOL_VERSION, type ServerMessage } from '../online/wire';
import type { ChatMessage, SocialNotice, SocialView } from '../online/social-types';

const DAY = 86_400_000;
let time: number;
let n: number;
let kv: MemoryProfileKv;
let social: SocialService;
let service: OnlineService;
let hub: OnlineHub;
let sockets: FakeSocket[];

class FakeSocket implements HubSocket {
  sent: ServerMessage[] = [];
  token?: string;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
  notices(kind?: string): SocialNotice[] {
    return this.sent
      .filter((m) => m.t === 'social')
      .map((m) => (m as { notice: SocialNotice }).notice)
      .filter((x) => !kind || x.kind === kind);
  }
}

beforeEach(() => {
  time = Date.UTC(2026, 11, 11, 12);
  n = 0;
  sockets = [];
  kv = new MemoryProfileKv();
  social = new SocialService(kv, () => time, () => `p${++n}`);
  service = new OnlineService(new MemoryPersistence(), () => time, { pseudoOf: (i) => social.pseudoOf(i) });
  hub = new OnlineHub(service, () => sockets, undefined, { social });
});

function req(s: FakeSocket, body: Record<string, unknown>) {
  const id = `q${++n}`;
  hub.message(s, JSON.stringify({ t: 'req', id, body }));
  return s.sent.find((m) => m.t === 'res' && (m as { id: string }).id === id) as
    | { ok: true; data: SocialView }
    | { ok: false; error: string; status: number };
}
function player(name: string, tag: string) {
  const s = new FakeSocket();
  sockets.push(s);
  hub.message(s, JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, identity: `identity-${name.toLowerCase().padEnd(16, 'x')}` }));
  expect(req(s, { command: 'setPseudo', pseudo: name, tag }).ok).toBe(true);
  return s;
}
const me = (s: FakeSocket) => (req(s, { command: 'social' }) as { data: SocialView }).data;
const idOf = (s: FakeSocket) => me(s).me!.id;
const error = (r: ReturnType<typeof req>) => (r.ok ? 'ok' : r.error);
const chatRows = () => [...kv.rows.keys()].filter((k) => k.startsWith('chat:'));
function befriend(a: FakeSocket, b: FakeSocket) {
  req(a, { command: 'friendRequestId', id: idOf(b) });
  expect(req(b, { command: 'friendAnswer', id: idOf(a), accept: true }).ok).toBe(true);
}

describe('chat (1.8.0)', () => {
  it('a message reaches the connected receiver and waits in his unread list', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    expect(req(a, { command: 'chatSend', to: idOf(b), text: '  Salam ! ' }).ok).toBe(true);
    const [notice] = b.notices('chat');
    expect(notice.message).toEqual(expect.objectContaining({ from: idOf(a), to: idOf(b), text: 'Salam !' }));
    expect(notice.fromId).toBe(idOf(a));
    expect(me(b).unread.map((m: ChatMessage) => m.text)).toEqual(['Salam !']);
    expect(chatRows()).toHaveLength(1);
  });

  it('reading deletes the message from the server and tells the sender', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    req(a, { command: 'chatSend', to: idOf(b), text: 'Salam' });
    const id = b.notices('chat')[0].message!.id;
    expect(req(b, { command: 'chatRead', ids: [id] }).ok).toBe(true);
    expect(chatRows()).toEqual([]);
    expect(me(b).unread).toEqual([]);
    expect(a.notices('chatRead')).toEqual([expect.objectContaining({ readIds: [id], fromId: idOf(b) })]);
  });

  it('review: a read receipt for somebody else’s message deletes nothing', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    const c = player('Lyes', '3333');
    req(a, { command: 'chatSend', to: idOf(b), text: 'Salam' });
    const id = b.notices('chat')[0].message!.id;
    req(c, { command: 'chatRead', ids: [id] });
    expect(chatRows()).toHaveLength(1);
    expect(a.notices('chatRead')).toEqual([]);
  });

  it('a message never read is deleted after 7 days', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    befriend(a, b);
    req(a, { command: 'chatSend', to: idOf(b), text: 'Salam' });
    time += 7 * DAY - 1000;
    social.prune();
    expect(chatRows()).toHaveLength(1);
    time += 2000;
    social.prune();
    expect(chatRows()).toEqual([]);
  });

  it('messages survive a restart of the server until read', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    req(a, { command: 'chatSend', to: idOf(b), text: 'Salam' });
    const again = new SocialService(kv, () => time, () => `x${++n}`);
    expect(again.chat.unread(idOf(b)).map((m) => m.text)).toEqual(['Salam']);
  });

  it('insults are masked', () => {
    expect(cleanText('espèce de CONNARD va')).toBe('espèce de *** va');
    expect(cleanText('fuck you')).toBe('*** you');
    expect(cleanText('Bonjour la famille')).toBe('Bonjour la famille');
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    req(a, { command: 'chatSend', to: idOf(b), text: 'connard' });
    expect(b.notices('chat')[0].message!.text).toBe('***');
  });

  it('refuses empty, too long, to self, to an unknown or offline stranger', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    expect(error(req(a, { command: 'chatSend', to: idOf(b), text: '   ' }))).toBe('Message vide.');
    expect(error(req(a, { command: 'chatSend', to: idOf(b), text: 'x'.repeat(501) }))).toBe('Message trop long (500 caractères au plus).');
    expect(error(req(a, { command: 'chatSend', to: idOf(a), text: 'moi' }))).toBe('Message impossible.');
    expect(error(req(a, { command: 'chatSend', to: 'nobody', text: 'hé' }))).toBe('Joueur introuvable.');
    b.token = undefined;
    expect(error(req(a, { command: 'chatSend', to: social.view(`identity-${'karim'.padEnd(16, 'x')}`, () => 'online', []).me!.id, text: 'hé' }))).toBe("Ce joueur n'est plus en ligne.");
  });

  it('an offline friend gets the message later', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    befriend(a, b);
    const bId = idOf(b);
    b.token = undefined;
    expect(req(a, { command: 'chatSend', to: bId, text: 'tu es là ?' }).ok).toBe(true);
    expect(social.chat.unread(bId)).toHaveLength(1);
  });

  it('10 messages a minute, 50 unread per sender', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    for (let i = 0; i < 10; i++) expect(req(a, { command: 'chatSend', to: idOf(b), text: `m${i}` }).ok).toBe(true);
    const r = req(a, { command: 'chatSend', to: idOf(b), text: 'm10' });
    expect(r.ok).toBe(false);
    expect((r as { status: number }).status).toBe(429);
    for (let minute = 1; minute < 5; minute++) {
      time += 61_000;
      for (let i = 0; i < 10; i++) req(a, { command: 'chatSend', to: idOf(b), text: `m${minute}-${i}` });
    }
    time += 61_000;
    expect(social.chat.unread(idOf(b))).toHaveLength(50);
    expect(error(req(a, { command: 'chatSend', to: idOf(b), text: 'encore' }))).toBe('Trop de messages non lus : attends une réponse.');
  });
});

describe('block and report (1.8.0)', () => {
  it('review: blocking refuses messages both ways, drops the unread, ends the friendship', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    befriend(a, b);
    req(b, { command: 'chatSend', to: idOf(a), text: 'salut' });
    expect(req(a, { command: 'block', id: idOf(b) }).ok).toBe(true);
    expect(chatRows()).toEqual([]);
    expect(error(req(b, { command: 'chatSend', to: idOf(a), text: 'hé' }))).toBe('Message impossible.');
    expect(error(req(a, { command: 'chatSend', to: idOf(b), text: 'hé' }))).toBe('Message impossible.');
    const view = me(a);
    expect(view.friends).toEqual([]);
    expect(view.online.map((e) => e.id)).not.toContain(idOf(b));
    expect(view.blocked).toEqual([expect.objectContaining({ pseudo: 'Karim', tag: '2222' })]);
    expect(me(b).friends).toEqual([]);
    expect(error(req(b, { command: 'friendRequestId', id: idOf(a) }))).toBe('Demande impossible.');
    expect(req(a, { command: 'unblock', id: idOf(b) }).ok).toBe(true);
    expect(me(a).blocked).toEqual([]);
    expect(req(b, { command: 'chatSend', to: idOf(a), text: 'pardon' }).ok).toBe(true);
  });

  it('three reporters in 24 h: no messages to strangers for 24 h, friends still allowed', () => {
    const bad = player('Bad', '6666');
    const friend = player('Ami', '7777');
    befriend(bad, friend);
    const victims = [player('Uno', '1111'), player('Deux', '2222'), player('Trois', '3333')];
    const stranger = player('Quatre', '4444');
    for (const v of victims) expect(req(v, { command: 'report', id: idOf(bad), text: 'insulte' }).ok).toBe(true);
    expect(error(req(bad, { command: 'chatSend', to: idOf(stranger), text: 'hé' }))).toBe('Tu ne peux plus écrire aux inconnus pour le moment.');
    expect(req(bad, { command: 'chatSend', to: idOf(friend), text: 'hé' }).ok).toBe(true);
    expect([...kv.rows.keys()].filter((k) => k.startsWith('report:'))).toHaveLength(3);
    time += DAY + 1000;
    expect(req(bad, { command: 'chatSend', to: idOf(stranger), text: 'hé' }).ok).toBe(true);
  });

  it('reports are kept 30 days, and one reporter counts once', () => {
    const bad = player('Bad', '6666');
    const v = player('Uno', '1111');
    const stranger = player('Quatre', '4444');
    for (let i = 0; i < 3; i++) req(v, { command: 'report', id: idOf(bad), text: 'insulte' });
    expect(req(bad, { command: 'chatSend', to: idOf(stranger), text: 'hé' }).ok).toBe(true);
    time += 30 * DAY + 1000;
    social.prune();
    expect([...kv.rows.keys()].filter((k) => k.startsWith('report:'))).toEqual([]);
  });

  it('review: the rate limit follows the profile, not the session', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    for (let i = 0; i < 10; i++) req(a, { command: 'chatSend', to: idOf(b), text: `m${i}` });
    // Same identity, new session: still 10 a minute for this profile.
    const again = new FakeSocket();
    sockets.push(again);
    hub.message(again, JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, identity: 'identity-aminexxxxxxxxxxx' }));
    expect((req(again, { command: 'chatSend', to: idOf(b), text: 'encore' }) as { status: number }).status).toBe(429);
  });

  it('review: a daily chat budget per sender and for the whole server (free write quota)', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    const aId = idOf(a), bId = idOf(b);
    for (let i = 0; i < CHAT_DAILY_PER_SENDER; i++) {
      social.chat.send(aId, bId, `m${i}`);
      social.chat.read(bId, social.chat.unread(bId).map((m) => m.id));
    }
    expect(() => social.chat.send(aId, bId, 'de trop')).toThrow("Tu as envoyé beaucoup de messages aujourd'hui");
    time += DAY;
    expect(social.chat.send(aId, bId, 'nouveau jour').text).toBe('nouveau jour');
    const store = new ChatStore(new MemoryProfileKv(), () => time, (() => { let k = 0; return () => `m${++k}`; })(), 3);
    store.send('x', 'y', '1');
    store.send('z', 'y', '2');
    store.send('w', 'y', '3');
    expect(() => store.send('v', 'y', '4')).toThrow("Le chat est saturé pour aujourd'hui");
  });

  it("review: the sender's name, tag and avatar travel with the message and the unread list", () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    req(a, { command: 'setAvatar', index: 7 });
    req(a, { command: 'chatSend', to: idOf(b), text: 'Salam' });
    expect(b.notices('chat')[0]).toMatchObject({ from: 'Amine', fromTag: '1111', fromAvatar: 7 });
    expect(me(b).senders).toEqual([{ id: idOf(a), pseudo: 'Amine', tag: '1111', avatar: 7 }]);
  });

  it('review: choosing the same avatar again writes nothing', () => {
    const a = player('Amine', '1111');
    req(a, { command: 'setAvatar', index: 4 });
    const before = kv.writes;
    req(a, { command: 'setAvatar', index: 4 });
    expect(kv.writes).toBe(before);
  });
});
