// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";
import { OnlineHub, type HubSocket } from "../online/hub";
import { MemoryProfileKv, SocialService, type Profile, type SocialEvent } from "../online/social";
import { PROTOCOL_VERSION, type ServerMessage } from "../online/wire";
import { DEFAULT_CONFIG } from "../core/types";
import type { SocialView } from "../online/social-types";

class FakeSocket implements HubSocket {
  sent: ServerMessage[] = [];
  token?: string;
  lastSerial?: number;
  ip?: string;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
  notices() {
    return this.sent.filter((m) => m.t === "social");
  }
}

let time = Date.UTC(2026, 11, 5, 12);
let sockets: FakeSocket[];
let hub: OnlineHub;
let service: OnlineService;
let social: SocialService;
let persistence: MemoryPersistence;
let kv: MemoryProfileKv;
let notified: { profile: Profile; event: SocialEvent }[];
let n = 0;

beforeEach(() => {
  time = Date.UTC(2026, 11, 5, 12);
  sockets = [];
  notified = [];
  persistence = new MemoryPersistence();
  kv = new MemoryProfileKv();
  social = new SocialService(kv, () => time, () => `p${++n}`);
  service = new OnlineService(persistence, () => time, {
    pseudoOf: (identity) => social.pseudoOf(identity),
    invited: (identity, roomId) => social.invited(identity, roomId),
  });
  hub = new OnlineHub(service, () => sockets, undefined, {
    social,
    notify: (profile, event) => notified.push({ profile, event }),
  });
});

function connect(identity: string) {
  const s = new FakeSocket();
  sockets.push(s);
  hub.message(s, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, identity }));
  return s;
}
function req(s: FakeSocket, body: Record<string, unknown>) {
  const id = `q${++n}`;
  hub.message(s, JSON.stringify({ t: "req", id, body }));
  return [...s.sent].reverse().find((m) => m.t === "res" && m.id === id) as Extract<ServerMessage, { t: "res" }>;
}
const view = (s: FakeSocket) => {
  const r = req(s, { command: "social" });
  expect(r.ok).toBe(true);
  return (r as { data?: SocialView }).data!;
};
const idOf = (s: FakeSocket) => view(s).me!.id;
function player(pseudo: string) {
  const s = connect(`identity-${pseudo.toLowerCase().padEnd(16, "x")}`);
  expect(req(s, { command: "setPseudo", pseudo, tag: "0001" }).ok).toBe(true);
  return s;
}
function friends(a: FakeSocket, b: FakeSocket) {
  req(a, { command: "friendRequest", pseudo: `${view(b).me!.pseudo}#${view(b).me!.tag}` });
  expect(req(b, { command: "friendAnswer", id: idOf(a), accept: true }).ok).toBe(true);
}
function table(host: FakeSocket, extra: Record<string, unknown> = {}) {
  const r = req(host, { command: "create", name: "ignored", tableName: `T${++n}`, private: false, config: { ...DEFAULT_CONFIG, playerCount: 2 }, ...extra });
  expect(r.ok).toBe(true);
  return (r as { snapshot: { room: { id: string; name: string } } }).snapshot.room;
}

describe("social hub (1.7.0)", () => {
  it("social view before a pseudo has no profile, and setPseudo answers with the view", () => {
    const s = connect("identity-nopseudo0000000");
    expect(view(s).me).toBeNull();
    const r = req(s, { command: "setPseudo", pseudo: "Amine" });
    expect((r as { data?: SocialView }).data!.me!.pseudo).toBe("Amine");
  });

  it("tables use the pseudo as the player name", () => {
    const a = player("Amine");
    const r = req(a, { command: "create", name: "Autre", tableName: "Salle", private: false, config: { ...DEFAULT_CONFIG, playerCount: 2 } });
    expect((r as { snapshot: { room: { members: { name: string }[] } } }).snapshot.room.members[0].name).toBe("Amine");
  });

  it("online list shows connected players who accept invites, not me", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    const c = player("Lyes");
    req(c, { command: "setAcceptsInvites", on: false });
    const list = view(a).online;
    expect(list.map((e) => e.pseudo)).toEqual(["Sofiane"]);
    expect(list[0]).toMatchObject({ state: "online", friend: false, invitable: true });
    b.token = undefined; // socket closed
    expect(view(a).online).toEqual([]);
  });

  it("states: solo from the heartbeat, lobby when seated, game once started", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    req(b, { command: "heartbeat", activity: "solo" });
    expect(view(a).online[0].state).toBe("solo");
    const room = table(b);
    expect(view(a).online[0].state).toBe("lobby");
    req(a, { command: "join", name: "x", tableId: room.id });
    for (const s of [a, b]) {
      const snap = (req(s, { command: "heartbeat" }) as { snapshot: { room: { revision: number } } }).snapshot;
      req(s, { command: "ready", ready: true, revision: snap.room.revision });
    }
    const snap = (req(b, { command: "heartbeat" }) as { snapshot: { room: { revision: number } } }).snapshot;
    expect(req(b, { command: "start", revision: snap.room.revision }).ok).toBe(true);
    const c = player("Lyes");
    expect(view(c).online.find((e) => e.pseudo === "Sofiane")).toMatchObject({ state: "game", invitable: false });
  });

  it("an invite needs a waiting table with a free seat", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    const r = req(a, { command: "invite", id: idOf(b) });
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/table/);
  });

  it("an invite reaches the target sockets only, once per 2 minutes", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    const c = player("Lyes");
    table(a);
    expect(req(a, { command: "invite", id: idOf(b) }).ok).toBe(true);
    expect(b.notices()).toEqual([{ t: "social", notice: expect.objectContaining({ kind: "invite", from: "Amine" }) }]);
    expect(c.notices()).toEqual([]);
    expect(view(b).invites).toEqual([expect.objectContaining({ from: "Amine", expiresIn: 300000 })]);
    const again = req(a, { command: "invite", id: idOf(b) });
    expect(again.ok).toBe(false);
    time += 121000;
    req(a, { command: "heartbeat" }); // the app beats every 5 s: the table is not abandoned
    expect(req(a, { command: "invite", id: idOf(b) }).ok).toBe(true);
  });

  it("accepting lets the invitee join a private table without the password", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    const room = table(a, { private: true, password: "secret-123" });
    req(a, { command: "invite", id: idOf(b) });
    const inviteId = view(b).invites[0].id;
    const answer = req(b, { command: "inviteAnswer", id: inviteId, accept: true });
    expect(answer.ok).toBe(true);
    expect((answer as { data?: { roomId?: string } }).data).toMatchObject({ roomId: room.id });
    expect(a.notices().at(-1)).toEqual({ t: "social", notice: expect.objectContaining({ kind: "inviteAnswered", accepted: true, from: "Sofiane" }) });
    const join = req(b, { command: "join", name: "x", tableId: room.id });
    expect(join.ok).toBe(true);
    const c = player("Lyes");
    expect(req(c, { command: "join", name: "x", tableId: room.id }).ok).toBe(false);
  });

  it("joining after the invited table filled is refused, already seated is refused", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    const c = player("Lyes");
    const room = table(a);
    req(a, { command: "invite", id: idOf(b) });
    req(b, { command: "inviteAnswer", id: view(b).invites[0].id, accept: true });
    expect(req(c, { command: "join", name: "x", tableId: room.id }).ok).toBe(true);
    const full = req(b, { command: "join", name: "x", tableId: room.id });
    expect((full as { code: string }).code).toBe("table_full");
    const d = player("Karim");
    table(d);
    const e = player("Nadia");
    req(d, { command: "invite", id: idOf(e) });
    req(e, { command: "create", name: "x", tableName: "Ailleurs", private: false, config: { ...DEFAULT_CONFIG, playerCount: 2 } });
    const answer = req(e, { command: "inviteAnswer", id: view(e).invites[0].id, accept: true });
    const seated = req(e, { command: "join", name: "x", tableId: (answer as { data: { roomId: string } }).data.roomId });
    expect((seated as { code: string }).code).toBe("already_seated");
  });

  it("an invite expires after 5 minutes", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    table(a);
    req(a, { command: "invite", id: idOf(b) });
    const inviteId = view(b).invites[0].id;
    time += 300001;
    expect(view(b).invites).toEqual([]);
    const r = req(b, { command: "inviteAnswer", id: inviteId, accept: true });
    expect((r as { error: string }).error).toMatch(/expirée/);
  });

  it("refusing tells the inviter", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    table(a);
    req(a, { command: "invite", id: idOf(b) });
    req(b, { command: "inviteAnswer", id: view(b).invites[0].id, accept: false });
    expect(a.notices().at(-1)).toEqual({ t: "social", notice: expect.objectContaining({ kind: "inviteAnswered", accepted: false }) });
    expect(view(b).invites).toEqual([]);
  });

  it("an offline friend with notifications is invitable and notified; an offline stranger is not listed", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    const c = player("Lyes");
    friends(a, b);
    req(b, { command: "pushRegister", kind: "fcm", token: "fcm-token-1" });
    const cId = idOf(c);
    b.token = undefined;
    c.token = undefined;
    const v = view(a);
    expect(v.friends).toEqual([expect.objectContaining({ pseudo: "Sofiane", state: "offline", invitable: true })]);
    expect(v.online.map((e) => e.pseudo)).toEqual(["Sofiane"]);
    table(a);
    expect(req(a, { command: "invite", id: v.friends[0].id }).ok).toBe(true);
    expect(notified).toEqual([expect.objectContaining({ event: expect.objectContaining({ kind: "invite", from: "Amine", push: true }) })]);
    expect(notified[0].profile.push.fcm).toEqual(["fcm-token-1"]);
    expect(req(a, { command: "invite", id: cId }).ok).toBe(false);
  });

  it("a friend request to someone offline is notified, an online one gets a notice", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    req(a, { command: "friendRequest", pseudo: "Sofiane#0001" });
    expect(b.notices()).toEqual([{ t: "social", notice: expect.objectContaining({ kind: "friendRequest", from: "Amine" }) }]);
    expect(notified).toEqual([]);
    const c = player("Lyes");
    c.token = undefined;
    req(a, { command: "friendRequest", pseudo: "Lyes#0001" });
    expect(notified.map((x) => x.event.kind)).toEqual(["friendRequest"]);
  });

  it("heartbeats with activity write nothing and push nothing", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    const writes = persistence.writes + kv.writes;
    const before = b.sent.length;
    req(a, { command: "heartbeat", activity: "solo" });
    req(a, { command: "heartbeat", activity: "menu" });
    expect(persistence.writes + kv.writes).toBe(writes);
    expect(b.sent.length).toBe(before);
  });

  it("refuses social commands without a pseudo", () => {
    const s = connect("identity-nopseudo1111111");
    const r = req(s, { command: "friendRequest", pseudo: "Amine" });
    expect(r.ok).toBe(false);
    expect((r as { code: string }).code).toBe("no_pseudo");
  });

  it("review: a same-device game is shown in game and not invitable", () => {
    const a = player("Amine");
    const b = player("Sofiane");
    req(b, { command: "heartbeat", activity: "local" });
    table(a);
    expect(view(a).online.find((e) => e.pseudo === "Sofiane")).toMatchObject({ state: "game", invitable: false });
  });

  it("review: the social read command is rate limited", () => {
    const a = player("Amine");
    let refused = 0;
    for (let i = 0; i < 40; i++) if (!req(a, { command: "social" }).ok) refused++;
    expect(refused).toBeGreaterThan(0);
    time += 61_000;
    expect(req(a, { command: "social" }).ok).toBe(true);
  });

  it("review: new profiles are capped per address and per day", () => {
    const made: boolean[] = [];
    for (let i = 0; i < 8; i++) {
      const s = new FakeSocket();
      s.ip = "203.0.113.7";
      sockets.push(s);
      hub.message(s, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, identity: `squat-${i}`.padEnd(24, "x") }));
      made.push(req(s, { command: "setPseudo", pseudo: `Squat${i}` }).ok);
    }
    expect(made.filter(Boolean)).toHaveLength(5);
    // Renaming an existing profile is not a creation.
    const first = sockets.find((s) => s.ip === "203.0.113.7")!;
    expect(req(first, { command: "setPseudo", pseudo: "Renamed" }).ok).toBe(true);
    time += 86_400_000;
    const s = new FakeSocket();
    s.ip = "203.0.113.7";
    sockets.push(s);
    hub.message(s, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, identity: "squat-next".padEnd(24, "x") }));
    expect(req(s, { command: "setPseudo", pseudo: "Lendemain" }).ok).toBe(true);
  });
});
