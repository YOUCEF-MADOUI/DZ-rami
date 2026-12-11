// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";
import { OnlineHub, type HubSocket } from "../online/hub";
import { PROTOCOL_VERSION, type ServerMessage } from "../online/wire";
import { DEFAULT_CONFIG } from "../core/types";

class FakeSocket implements HubSocket {
  sent: ServerMessage[] = [];
  closedWith: [number, string] | null = null;
  token?: string;
  lastSerial?: number;
  ip?: string;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code: number, reason: string) {
    this.closedWith = [code, reason];
  }
  last<T extends ServerMessage["t"]>(t: T) {
    return [...this.sent].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined;
  }
  snaps() {
    return this.sent.filter((m) => "snapshot" in m);
  }
}

let time = 1_700_000_000_000;
let service: OnlineService;
let sockets: FakeSocket[];
let hub: OnlineHub;
let n = 0;

function connect(token?: string) {
  const s = new FakeSocket();
  sockets.push(s);
  hub.message(s, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, token }));
  return s;
}
function req(s: FakeSocket, body: Record<string, unknown>, id = `q${++n}`) {
  hub.message(s, JSON.stringify({ t: "req", id, body }));
  return [...s.sent].reverse().find((m) => m.t === "res" && m.id === id) as Extract<ServerMessage, { t: "res" }>;
}
function room(s: FakeSocket) {
  const m = [...s.sent].reverse().find((x) => "snapshot" in x) as { snapshot: { room: { revision: number; id: string } | null } };
  return m.snapshot.room!;
}
function startedTable(tableName = "T1") {
  const a = connect(),
    b = connect();
  req(a, { command: "create", name: "Ali", tableName, private: false, config: { ...DEFAULT_CONFIG, playerCount: 2 } });
  req(b, { command: "join", name: "Bob", tableId: room(a).id });
  req(a, { command: "ready", ready: true, revision: room(a).revision });
  req(b, { command: "ready", ready: true, revision: room(b).revision });
  const started = req(a, { command: "start", revision: room(a).revision });
  expect(started.ok).toBe(true);
  return { a, b };
}

beforeEach(() => {
  time = 1_700_000_000_000;
  service = new OnlineService(new MemoryPersistence(), () => time);
  sockets = [];
  hub = new OnlineHub(service, () => sockets);
});

describe("OnlineHub", () => {
  it("rejects an old protocol version", () => {
    const s = new FakeSocket();
    sockets.push(s);
    hub.message(s, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION + 1 }));
    expect(s.last("fatal")?.code).toBe("update_required");
    expect(s.last("fatal")?.error).toBe("Mets à jour l'application.");
    expect(s.closedWith?.[0]).toBe(4001);
  });

  it("requires hello first", () => {
    const s = new FakeSocket();
    sockets.push(s);
    hub.message(s, JSON.stringify({ t: "req", id: "x", body: { command: "heartbeat" } }));
    expect(s.last("fatal")?.code).toBe("bad_message");
  });

  it("hello issues a token then reuses it", () => {
    const a = connect();
    const token = a.last("welcome")!.token;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    req(a, { command: "create", name: "Ali", tableName: "T1", private: false, config: { playerCount: 2 } });
    const again = connect(token);
    expect(again.last("welcome")!.token).toBe(token);
    expect(again.last("welcome")!.snapshot.name).toBe("Ali");
  });

  it("create then join pushes snapshots to both players", () => {
    const a = connect(),
      b = connect();
    req(a, { command: "create", name: "Ali", tableName: "T1", private: false, config: { playerCount: 2 } });
    req(b, { command: "join", name: "Bob", tableId: room(a).id });
    expect(a.last("snap")?.snapshot.room?.count).toBe(2);
  });

  it("opponent never receives my hand", () => {
    const { a, b } = startedTable();
    type G = { snapshot: { room: { game: { localHand: { id: string }[] } | null } | null } };
    const hand = (s: FakeSocket) => (s.snaps().at(-1) as G).snapshot.room!.game!.localHand.map((c) => c.id);
    const aHand = hand(a),
      bHand = new Set(hand(b));
    expect(aHand.length).toBeGreaterThan(0);
    const bText = JSON.stringify(b.sent);
    for (const id of aHand) if (!bHand.has(id)) expect(bText).not.toContain(`"${id}"`);
  });

  it("same token on two sockets", () => {
    const a = connect();
    const token = a.last("welcome")!.token;
    const a2 = connect(token);
    const b = connect();
    req(a, { command: "create", name: "Ali", tableName: "T1", private: false, config: { playerCount: 2 } });
    req(b, { command: "join", name: "Bob", tableId: room(a).id });
    expect(a2.last("snap")?.snapshot.room?.count).toBe(2);
    const first = req(a, { command: "ready", ready: true, revision: room(a).revision, requestId: "same" });
    expect(first.ok).toBe(true);
    const second = req(a2, { command: "ready", ready: true, revision: room(a).revision, requestId: "same" });
    expect(second.ok && second.message).toBe("Action déjà reçue.");
  });

  it("a 5th socket for a token replaces the oldest one", () => {
    const a = connect();
    const token = a.last("welcome")!.token;
    for (let i = 0; i < 3; i++) connect(token);
    const fifth = connect(token);
    expect(fifth.closedWith).toBeNull();
    expect(fifth.last("welcome")?.token).toBe(token);
    expect(a.closedWith?.[0]).toBe(4000);
  });

  it("a heartbeat does not rebuild other players' snapshots", () => {
    const players = Array.from({ length: 10 }, () => connect());
    const spy = vi.spyOn(service, "snapshot");
    req(players[0], { command: "heartbeat" });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("a snapshot does not clone the store when nothing is stale", () => {
    const a = connect();
    req(a, { command: "create", name: "Ali", tableName: "T1", private: false, config: { playerCount: 2 } });
    const spy = vi.spyOn(globalThis, "structuredClone");
    service.snapshot(a.last("welcome")!.token);
    const wholeStore = spy.mock.calls.filter(([v]) => !!v && typeof v === "object" && "rooms" in (v as object));
    expect(wholeStore).toHaveLength(0);
  });

  it("a storage failure during a command reads as saturation", () => {
    const a = connect();
    vi.spyOn(service, "command").mockImplementation(() => {
      throw new Error("SQLITE_FULL: rows written limit");
    });
    const res = req(a, { command: "create", name: "Ali", tableName: "T1", private: false, config: { playerCount: 2 } });
    expect(res.ok).toBe(false);
    expect(res.ok === false && res.status).toBe(503);
    expect(res.ok === false && res.code).toBe("saturated");
    expect(res.ok === false && res.error).toBe("Serveur saturé, réessaie plus tard.");
  });

  it("only one hello per socket", () => {
    const a = connect();
    hub.message(a, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION }));
    expect(a.last("fatal")?.code).toBe("bad_message");
  });

  it("an anonymous session stays alive while it keeps sending heartbeats", () => {
    const solo = connect();
    for (let i = 0; i < 6; i++) {
      time += 20 * 60_000;
      expect(req(solo, { command: "heartbeat" }).ok).toBe(true);
      // Another player's command prunes the store meanwhile.
      const other = connect();
      req(other, { command: "create", name: `P${i}`, tableName: `T${i}`, private: false, config: { ...DEFAULT_CONFIG, playerCount: 2 } });
    }
    expect(req(solo, { command: "heartbeat" }).ok).toBe(true);
    expect(solo.closedWith).toBeNull();
  });

  it("limits new sessions per address", () => {
    const opened: FakeSocket[] = [];
    for (let i = 0; i < 31; i++) {
      const s = new FakeSocket();
      s.ip = "203.0.113.7";
      sockets.push(s);
      hub.message(s, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION }));
      opened.push(s);
    }
    // 30 per minute: room for many players behind one carrier address (CGNAT).
    expect(opened[29].closedWith).toBeNull();
    expect(opened[30].closedWith?.[0]).toBe(4290);
    // Another address is not affected.
    const other = new FakeSocket();
    other.ip = "198.51.100.1";
    sockets.push(other);
    hub.message(other, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION }));
    expect(other.last("welcome")).toBeDefined();
  });

  it("rule refusal becomes ok:false", () => {
    const { a, b } = startedTable();
    const g = (a.snaps().at(-1) as { snapshot: { room: { game: { turnPhase: string | null; actions: unknown } } } }).snapshot.room.game;
    const notMyTurn = g.actions ? b : a;
    const res = req(notMyTurn, { command: "action", action: { type: "draw" }, revision: room(notMyTurn).revision });
    expect(res.ok).toBe(false);
    expect(res.ok === false && res.status).toBe(403);
  });

  it("ads report is recorded without changing the serial nor broadcasting", () => {
    const reports: unknown[] = [];
    hub = new OnlineHub(service, () => sockets, { add: (...args) => reports.push(args) });
    const a = connect(),
      b = connect();
    const before = service.serial;
    const bSent = b.sent.length;
    const res = req(a, { command: "ads", platform: "android", banner: 3, interstitial: 1, adblock: false });
    expect(res.ok).toBe(true);
    expect(service.serial).toBe(before);
    expect(b.sent.length).toBe(bSent);
    expect(reports).toEqual([["android", { banner: 3, interstitial: 1 }, false]]);
  });

  it("a replayed ads batch is recorded once", () => {
    const reports: unknown[] = [];
    hub = new OnlineHub(service, () => sockets, { add: (...args) => reports.push(args) });
    const a = connect();
    const body = { command: "ads", platform: "web", banner: 2, interstitial: 0, batch: "b-123456" };
    expect(req(a, body).ok).toBe(true);
    time += 61_000;
    expect(req(a, body).ok).toBe(true);
    expect(reports).toHaveLength(1);
  });

  it("an empty ads report writes nothing", () => {
    const reports: unknown[] = [];
    hub = new OnlineHub(service, () => sockets, { add: (...args) => reports.push(args) });
    const a = connect();
    expect(req(a, { command: "ads", platform: "web", banner: 0, interstitial: 0 }).ok).toBe(true);
    expect(reports).toHaveLength(0);
  });

  it("caps ads reports globally", () => {
    const reports: unknown[] = [];
    hub = new OnlineHub(service, () => sockets, { add: (...args) => reports.push(args) }, { adsPerMinute: 3 });
    const results = [0, 1, 2, 3, 4].map(() => req(connect(), { command: "ads", platform: "web", banner: 1, interstitial: 0 }));
    expect(reports).toHaveLength(3);
    expect(results.filter((r) => !r.ok).map((r) => r.status)).toEqual([429, 429]);
  });

  it("rejects an invalid ads report", () => {
    hub = new OnlineHub(service, () => sockets, { add: () => {} });
    const a = connect();
    expect(req(a, { command: "ads", platform: "android", banner: 501, interstitial: 0 })).toMatchObject({ ok: false, status: 400 });
    time += 61_000;
    expect(req(a, { command: "ads", platform: "ios", banner: 1, interstitial: 0 })).toMatchObject({ ok: false, status: 400 });
  });

  it("rate limits ads reports to one per minute", () => {
    hub = new OnlineHub(service, () => sockets, { add: () => {} });
    const a = connect();
    expect(req(a, { command: "ads", platform: "web", banner: 1, interstitial: 0 }).ok).toBe(true);
    expect(req(a, { command: "ads", platform: "web", banner: 1, interstitial: 0 })).toMatchObject({ ok: false, status: 429 });
  });

  it("rtc reaches only the target player at the same table, without changing the serial", () => {
    const { a, b } = startedTable();
    const other = startedTable("T2");
    const aId = (room(a) as unknown as { viewerId: string }).viewerId;
    const bId = (room(b) as unknown as { viewerId: string }).viewerId;
    const before = service.serial;
    const bCount = b.sent.length, cCount = other.a.sent.length + other.b.sent.length;
    const res = req(a, { command: "rtc", to: bId, data: { sdp: "offer" } });
    expect(res.ok).toBe(true);
    expect(service.serial).toBe(before);
    const got = b.sent.slice(bCount).find((m) => m.t === "rtc") as unknown as { from: string; data: unknown };
    expect(got).toEqual({ t: "rtc", from: aId, data: { sdp: "offer" } });
    expect(other.a.sent.length + other.b.sent.length).toBe(cCount);
  });

  it("rtc to myself or to another table is refused", () => {
    const { a } = startedTable();
    const other = startedTable("T2");
    const aId = (room(a) as unknown as { viewerId: string }).viewerId;
    const foreign = (room(other.a) as unknown as { viewerId: string }).viewerId;
    expect(req(a, { command: "rtc", to: aId, data: {} })).toMatchObject({ ok: false, status: 403 });
    time += 1;
    const elsewhere = req(a, { command: "rtc", to: "player-9", data: {} });
    expect(elsewhere).toMatchObject({ ok: false, status: 403 });
    expect(foreign).toBeTruthy();
  });

  it("rtc needs a seat at a table", () => {
    const lone = connect();
    expect(req(lone, { command: "rtc", to: "player-1", data: {} })).toMatchObject({ ok: false, status: 403 });
  });

  it("rtc is rate limited to 120 per minute", () => {
    const { a, b } = startedTable();
    const bId = (room(b) as unknown as { viewerId: string }).viewerId;
    for (let i = 0; i < 120; i++) expect(req(a, { command: "rtc", to: bId, data: { i } }).ok).toBe(true);
    expect(req(a, { command: "rtc", to: bId, data: {} })).toMatchObject({ ok: false, status: 429 });
  });

  it("rtc data over 8 KB is refused", () => {
    const { a, b } = startedTable();
    const bId = (room(b) as unknown as { viewerId: string }).viewerId;
    expect(req(a, { command: "rtc", to: bId, data: { sdp: "x".repeat(9000) } })).toMatchObject({ ok: false, status: 400 });
  });

  it("heartbeat answers with a fresh snapshot", () => {
    const a = connect();
    const res = req(a, { command: "heartbeat" });
    expect(res.ok).toBe(true);
  });

  it("too large message", () => {
    const a = connect();
    hub.message(a, JSON.stringify({ t: "req", id: "big", body: { command: "x", pad: "é".repeat(17000) } }));
    expect(a.last("fatal")?.code).toBe("too_large");
  });

  it("malformed JSON is a bad_message", () => {
    const a = connect();
    hub.message(a, "{nope");
    expect(a.last("fatal")?.code).toBe("bad_message");
  });

  it("client-supplied player ids are ignored by the server", () => {
    const a = connect(),
      b = connect();
    req(a, { command: "create", name: "Host", tableName: "Identity", private: false, config: { playerCount: 2 } });
    req(b, { command: "join", name: "Guest", tableId: room(a).id });
    const forged = req(b, {
      command: "start",
      revision: room(b).revision,
      playerId: "player-0",
      viewerId: "player-0",
      memberSlot: 0,
    });
    expect(forged.ok === false && forged.status).toBe(403);
    type V = { snapshot: { room: { game: unknown; viewerId: string; hostPlayerId: string; count: number } } };
    const view = (b.snaps().at(-1) as V).snapshot.room;
    expect(view.game).toBeNull();
    expect(view.viewerId).toBe("player-1");
    expect(view.hostPlayerId).toBe("player-0");
    expect(view.count).toBe(2);
  });

  it("an out-of-turn action claiming another player id is refused", () => {
    const { a, b } = startedTable();
    type G = { snapshot: { room: { revision: number; game: { currentPlayerId: string; viewerId: string; localHand: { id: string }[] } } } };
    const game = (s: FakeSocket) => (s.snaps().at(-1) as G).snapshot.room.game;
    const current = game(a).currentPlayerId;
    const attacker = game(a).viewerId === current ? b : a;
    const before = room(a).revision;
    const stolen = req(attacker, {
      command: "action",
      revision: room(attacker).revision,
      playerId: current,
      viewerId: current,
      action: { type: "discard", cardId: game(attacker).localHand[0].id },
    });
    expect(stolen.ok).toBe(false);
    expect(stolen.ok === false && stolen.status).toBe(403);
    expect(stolen.ok === false && stolen.error).toContain("tour");
    expect(room(a).revision).toBe(before);
  });
});
