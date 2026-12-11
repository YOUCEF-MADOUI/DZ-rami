// @vitest-environment node
// 1.8.0: an invitation carries the table's mode and rules; seated humans carry their public profile id.
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryProfileKv, SocialService } from '../online/social';
import { OnlineService } from '../online/server';
import { MemoryPersistence } from '../online/store';
import { OnlineHub, type HubSocket } from '../online/hub';
import { PROTOCOL_VERSION, type ServerMessage } from '../online/wire';
import { DEFAULT_CONFIG } from '../core/types';
import type { SocialView } from '../online/social-types';

let n = 0;
let social: SocialService;
let hub: OnlineHub;
let sockets: FakeSocket[];

class FakeSocket implements HubSocket {
  sent: ServerMessage[] = [];
  token?: string;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
}

beforeEach(() => {
  sockets = [];
  social = new SocialService(new MemoryProfileKv(), () => Date.UTC(2026, 11, 11, 12), () => `p${++n}`);
  const service = new OnlineService(new MemoryPersistence(), () => Date.UTC(2026, 11, 11, 12), {
    pseudoOf: (i) => social.pseudoOf(i),
    invited: (i, room) => social.invited(i, room),
    profileIdOf: (i) => social.profileOf(i)?.id,
  });
  hub = new OnlineHub(service, () => sockets, undefined, { social });
});

type Res = { ok: boolean; data?: SocialView; snapshot?: { room?: { id: string; members: { playerId: string; profileId?: string; bot?: unknown }[] } } };
function req(s: FakeSocket, body: Record<string, unknown>): Res {
  const id = `q${++n}`;
  hub.message(s, JSON.stringify({ t: 'req', id, body }));
  return s.sent.find((m) => m.t === 'res' && (m as { id: string }).id === id) as unknown as Res;
}
function player(name: string, tag: string) {
  const s = new FakeSocket();
  sockets.push(s);
  hub.message(s, JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, identity: `identity-${name.toLowerCase().padEnd(16, 'x')}` }));
  expect(req(s, { command: 'setPseudo', pseudo: name, tag }).ok).toBe(true);
  return s;
}

describe('invitations with the table rules (1.8.0)', () => {
  it('the invited player sees mode, seats and rules of the table', () => {
    const a = player('Amine', '1111');
    const b = player('Karim', '2222');
    const config = { ...DEFAULT_CONFIG, playerCount: 4 as const, variant: 'teams' as const, chopObligatoire: true };
    expect(req(a, { command: 'create', name: 'x', tableName: 'Les cousins', private: false, config }).ok).toBe(true);
    const bId = req(b, { command: 'social' }).data!.me!.id;
    expect(req(a, { command: 'invite', id: bId }).ok).toBe(true);
    const [invite] = req(b, { command: 'social' }).data!.invites;
    expect(invite.roomName).toBe('Les cousins');
    expect(invite.fromTag).toBe('1111');
    expect(invite.count).toBe(1);
    expect(invite.capacity).toBe(4);
    expect(invite.config.variant).toBe('teams');
    expect(invite.config.chopObligatoire).toBe(true);
  });

  it('seated humans carry their profile id, robots do not', () => {
    const a = player('Amine', '1111');
    const aId = req(a, { command: 'social' }).data!.me!.id;
    const created = req(a, { command: 'create', name: 'x', tableName: 'T', private: false, config: { ...DEFAULT_CONFIG, playerCount: 3 } });
    expect(created.ok).toBe(true);
    const revision = (created.snapshot!.room as unknown as { revision: number }).revision;
    const r = req(a, { command: 'addBot', slot: 1, difficulty: 'easy', revision });
    expect(r.ok).toBe(true);
    const members = r.snapshot!.room!.members;
    expect(members.find((m) => !m.bot)?.profileId).toBe(aId);
    expect(members.find((m) => m.bot)?.profileId).toBeUndefined();
  });
});
