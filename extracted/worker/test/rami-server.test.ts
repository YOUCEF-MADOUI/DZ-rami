import { SELF, env, evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { OnlineService } from "../../src/game/online/server";
import { DoPersistence } from "../src/do-persistence";
import { PROTOCOL_VERSION } from "../../src/game/online/wire";

type Msg = { t: string; id?: string; ok?: boolean; token?: string; snapshot?: Snap; status?: number };
type Snap = {
  serial: number;
  room: {
    id: string;
    revision: number;
    count: number;
    game: {
      currentPlayerId: string;
      viewerId: string;
      localHand: { id: string }[];
      actions: { canDraw: boolean; canDiscard: boolean } | null;
    } | null;
  } | null;
};

class Client {
  messages: Msg[] = [];
  private waiters: (() => void)[] = [];
  private n = 0;
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => {
      this.messages.push(JSON.parse(e.data as string));
      for (const w of this.waiters.splice(0)) w();
    });
  }
  static async open(origin = "https://rami.example.com", token?: string, identity?: string) {
    const res = await SELF.fetch("https://rami.example.com/ws", { headers: { Upgrade: "websocket", Origin: origin } });
    expect(res.status).toBe(101);
    const client = new Client(res.webSocket!);
    client.ws.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, token, identity }));
    await client.until((m) => m.t === "welcome");
    return client;
  }
  async until(match: (m: Msg) => boolean, timeout = 3000): Promise<Msg> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const found = [...this.messages].reverse().find(match);
      if (found) return found;
      if (Date.now() > deadline) throw new Error("timeout waiting for message");
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 50);
      });
    }
  }
  async req(body: Record<string, unknown>) {
    const id = `q${++this.n}`;
    this.ws.send(JSON.stringify({ t: "req", id, body }));
    return this.until((m) => m.t === "res" && m.id === id);
  }
  snap(): Snap {
    return [...this.messages].reverse().find((m) => m.snapshot)!.snapshot!;
  }
  token() {
    return this.messages.find((m) => m.t === "welcome")!.token!;
  }
}

let tables = 0;
async function startedTable() {
  const a = await Client.open(),
    b = await Client.open();
  const created = await a.req({ command: "create", name: "Ali", tableName: `T${++tables}`, private: false, config: { playerCount: 2 } });
  expect(created).toMatchObject({ ok: true });
  await b.req({ command: "join", name: "Bob", tableId: a.snap().room!.id });
  await a.until((m) => !!m.snapshot && m.snapshot.serial >= b.snap().serial);
  await a.req({ command: "ready", ready: true, revision: a.snap().room!.revision });
  await b.until((m) => !!m.snapshot && m.snapshot.serial >= a.snap().serial);
  await b.req({ command: "ready", ready: true, revision: b.snap().room!.revision });
  // Wait for the push caused by B before acting on A's view.
  await a.until((m) => !!m.snapshot && m.snapshot.serial >= b.snap().serial);
  const started = await a.req({ command: "start", revision: a.snap().room!.revision });
  expect(started).toMatchObject({ ok: true });
  await b.until((m) => !!m.snapshot && m.snapshot.serial >= a.snap().serial);
  return { a, b };
}

describe("worker", () => {
  it("serves the static site and healthz", async () => {
    expect((await SELF.fetch("https://rami.example.com/")).status).toBe(200);
    const health = await SELF.fetch("https://rami.example.com/healthz");
    expect(await health.text()).toBe("ok");
  });

  it("serves version.json to the app's origin (CORS) and never from cache", async () => {
    const res = await SELF.fetch("https://rami.example.com/version.json", { headers: { Origin: "https://localhost" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    // Present: the JSON manifest. Absent (between releases): a 404, never the
    // SPA page that would make the app fail open silently.
    if (res.status === 200) {
      expect(res.headers.get("Content-Type")).toContain("json");
      expect(((await res.json()) as { versionCode: number }).versionCode).toBeGreaterThan(0);
    } else {
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain("<html");
    }
  });

  it("stores an ads report and serves it on /api/stats", async () => {
    const a = await Client.open();
    const res = await a.req({ command: "ads", platform: "android", banner: 4, interstitial: 2, adblock: true });
    expect(res).toMatchObject({ ok: true });
    const stats = await SELF.fetch("https://rami.example.com/api/stats");
    expect(stats.status).toBe(200);
    expect(stats.headers.get("Cache-Control")).toBe("no-store");
    const body = (await stats.json()) as { days: { date: string; android?: Record<string, number> }[] };
    const today = new Date().toISOString().slice(0, 10);
    const day = body.days.find((d) => d.date === today);
    expect(day?.android).toEqual({ banner: 4, interstitial: 2, devices: 1, adblock: 1 });
  });

  it("/api/hello records a device once and /api/stats counts players", async () => {
    const hello = (body: unknown) =>
      SELF.fetch("https://rami.example.com/api/hello", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://localhost" }, body: JSON.stringify(body) });
    expect((await hello({ device: "nope" })).status).toBe(400);
    expect((await hello({})).status).toBe(400);
    const device = "a".repeat(32);
    const first = await hello({ device });
    expect(first.status).toBe(200);
    expect(first.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect((await hello({ device })).status).toBe(200);
    expect((await hello({ device: "b".repeat(32) })).status).toBe(200);
    const live = await Client.open();
    expect(live.token()).toBeTruthy();
    const body = (await (await SELF.fetch("https://rami.example.com/api/stats")).json()) as { players: { today: number; month: number; online: number; countries: { today: Record<string, number> } } };
    expect(body.players.today).toBe(2);
    expect(body.players.month).toBe(2);
    expect(body.players.online).toBeGreaterThanOrEqual(1);
    expect(Object.values(body.players.countries.today).reduce((a, b) => a + b, 0)).toBe(2);
  });

  it("/api/stats/players lists pseudo, country and platform, with the password only (1.8.2)", async () => {
    const identity = "c".repeat(64);
    const phone = await Client.open("https://localhost", undefined, identity);
    await phone.req({ command: "setPseudo", pseudo: "Magnum", tag: "1234" });
    await Client.open("https://rami.example.com", undefined, identity);
    const ask = (password?: string) =>
      SELF.fetch("https://rami.example.com/api/stats/players", { headers: password ? { Authorization: `Bearer ${encodeURIComponent(password)}` } : {} });
    expect((await ask()).status).toBe(401);
    expect((await ask("mauvais")).status).toBe(401);
    const res = await ask("mot-de-passe-de-test");
    expect(res.status).toBe(200);
    const { players } = (await res.json()) as { players: { name: string; platforms: string[]; online: boolean }[] };
    expect(players.find((p) => p.name === "Magnum#1234")).toMatchObject({ platforms: ["android", "web"], online: true });
    // The public numbers never carry a name.
    expect(await (await SELF.fetch("https://rami.example.com/api/stats")).text()).not.toContain("Magnum");
    await ask("x1");
    await ask("x2");
    expect((await ask("mot-de-passe-de-test")).status).toBe(429);
  });

  it("/api/stats gives ad days older than 90 days (1.8.2)", async () => {
    await runInDurableObject(env.RAMI.get(env.RAMI.idFromName("main")), (_, state) => {
      state.storage.kv.put("ads:2025-01-02", { web: { banner: 9, interstitial: 1, devices: 0, adblock: 0 } });
    });
    const body = (await (await SELF.fetch("https://rami.example.com/api/stats")).json()) as { days: { date: string }[] };
    expect(body.days.at(-1)).toMatchObject({ date: "2025-01-02", web: { banner: 9 } });
  });

  it("/api/turn refuses a session that is not seated at a started table", async () => {
    const lone = await Client.open();
    const res = await SELF.fetch("https://rami.example.com/api/turn", { headers: { Authorization: `Bearer ${lone.token()}`, Origin: "https://localhost" } });
    expect(res.status).toBe(401);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const none = await SELF.fetch("https://rami.example.com/api/turn");
    expect(none.status).toBe(401);
  });

  it("/api/turn answers the CORS preflight of the app", async () => {
    const res = await SELF.fetch("https://rami.example.com/api/turn", {
      method: "OPTIONS",
      headers: { Origin: "https://localhost", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect((res.headers.get("Access-Control-Allow-Headers") ?? "").toLowerCase()).toContain("authorization");
  });

  it("/api/turn gives STUN only when no TURN key is configured", async () => {
    const { a } = await startedTable();
    const res = await SELF.fetch("https://rami.example.com/api/turn", { headers: { Authorization: `Bearer ${a.token()}` } });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
  });

  it("/api/turn is rate limited per session", async () => {
    const { a } = await startedTable();
    const ask = () => SELF.fetch("https://rami.example.com/api/turn", { headers: { Authorization: `Bearer ${a.token()}` } });
    for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(200);
    const sixth = await ask();
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("refuses a foreign origin", async () => {
    const res = await SELF.fetch("https://rami.example.com/ws", {
      headers: { Upgrade: "websocket", Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });

  it("accepts the capacitor origin", async () => {
    const client = await Client.open("https://localhost");
    expect(client.token()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("two clients play a turn", async () => {
    const { a, b } = await startedTable();
    const clients = [a, b];
    const game = a.snap().room!.game!;
    const current = clients.find((c) => c.snap().room!.game!.viewerId === game.currentPlayerId)!;
    const other = clients.find((c) => c !== current)!;
    let actions = current.snap().room!.game!.actions!;
    if (actions.canDraw) {
      expect((await current.req({ command: "action", action: { type: "draw" }, revision: current.snap().room!.revision })).ok).toBe(true);
      actions = current.snap().room!.game!.actions!;
    }
    expect(actions.canDiscard).toBe(true);
    const card = current.snap().room!.game!.localHand[0].id;
    const res = await current.req({ command: "action", action: { type: "discard", cardId: card }, revision: current.snap().room!.revision });
    expect(res.ok).toBe(true);
    const pushed = await other.until(
      (m) => {
        const g = m.snapshot?.room?.game;
        return m.t === "snap" && !!g && g.currentPlayerId === g.viewerId;
      },
    );
    expect(pushed.snapshot!.room!.game!.actions).not.toBeNull();
  });

  it("reloads rooms after eviction", async () => {
    const { a } = await startedTable();
    const roomId = a.snap().room!.id;
    const token = a.token();
    const stub = env.RAMI.get(env.RAMI.idFromName("main"));
    await runInDurableObject(stub, (_instance, state) => {
      const fresh = new OnlineService(new DoPersistence(state.storage), () => Date.now());
      fresh.touch(token);
      const room = fresh.snapshot(token).room!;
      expect(room.id).toBe(roomId);
      expect(room.game?.localHand.length).toBeGreaterThan(0);
    });
    await evictDurableObject(stub);
    const back = await Client.open("https://rami.example.com", token);
    expect(back.snap().room?.id).toBe(roomId);
    expect(back.snap().room?.game?.localHand.length).toBeGreaterThan(0);
  });
  it("a robot's turn sets the alarm, and the alarm plays it and pushes the table", async () => {
    const a = await Client.open();
    await a.req({ command: "create", name: "Ali", tableName: `Bots${++tables}`, private: false, config: { playerCount: 2 } });
    expect(await a.req({ command: "addBot", slot: 1, difficulty: "easy", revision: a.snap().room!.revision })).toMatchObject({ ok: true });
    await a.req({ command: "ready", ready: true, revision: a.snap().room!.revision });
    expect(await a.req({ command: "start", revision: a.snap().room!.revision })).toMatchObject({ ok: true });
    let game = a.snap().room!.game!;
    if (game.currentPlayerId === game.viewerId) {
      const res = await a.req({ command: "action", action: { type: "discard", cardId: game.localHand[0].id }, revision: a.snap().room!.revision });
      expect(res).toMatchObject({ ok: true });
      game = a.snap().room!.game!;
    }
    expect(game.currentPlayerId).toBe("player-1");
    const stub = env.RAMI.get(env.RAMI.idFromName("main"));
    const alarm = await runInDurableObject(stub, (_i, state) => state.storage.getAlarm());
    expect(alarm).not.toBeNull();
    const serial = a.snap().serial;
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const pushed = await a.until((m) => m.t === "snap" && !!m.snapshot && m.snapshot.serial > serial);
    expect(pushed.snapshot!.room!.game!.currentPlayerId === "player-0" || pushed.snapshot!.room!.game!.actions === null).toBe(true);
  });
});
