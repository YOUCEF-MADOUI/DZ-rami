// @vitest-environment node
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";
import { OnlineHub, type HubSocket } from "../online/hub";
import { PROTOCOL_VERSION, type ServerMessage } from "../online/wire";
import { DEFAULT_CONFIG } from "../core/types";

class FakeSocket implements HubSocket {
  sent: ServerMessage[] = [];
  token?: string;
  lastSerial?: number;
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() {}
}

function setup() {
  const sockets: FakeSocket[] = [];
  const games: Record<string, number>[] = [];
  const online: number[] = [];
  const service = new OnlineService(new MemoryPersistence(), () => Date.UTC(2026, 11, 5, 12), { onGame: (c) => games.push(c) });
  const hub = new OnlineHub(service, () => sockets, undefined, { games: (c) => games.push(c), onOnline: (n) => online.push(n) });
  let n = 0;
  const connect = () => {
    const s = new FakeSocket();
    sockets.push(s);
    hub.message(s, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION }));
    return s;
  };
  const req = (s: FakeSocket, body: Record<string, unknown>) => {
    const id = `q${++n}`;
    hub.message(s, JSON.stringify({ t: "req", id, body }));
    return [...s.sent].reverse().find((m) => m.t === "res" && m.id === id) as Extract<ServerMessage, { t: "res" }> & { snapshot: { room: { id: string; revision: number } } };
  };
  return { games, online, connect, req };
}

describe("stats through the hub (1.7.0)", () => {
  it("counts connections, accepts a tally once per batch, refuses unknown counters", () => {
    const { games, online, connect, req } = setup();
    const a = connect();
    connect();
    expect(online).toEqual([1, 2]);
    expect(req(a, { command: "tally", counts: { "game:solo": 1, "round:hard:human": 2 }, batch: "b1" }).ok).toBe(true);
    expect(req(a, { command: "tally", counts: { "game:solo": 1 }, batch: "b1" }).ok).toBe(true);
    expect(games).toEqual([{ "game:solo": 1, "round:hard:human": 2 }]);
    expect(req(a, { command: "tally", counts: { evil: 1 } }).ok).toBe(false);
  });

  it("an online game start is counted by mode and variant", () => {
    const { games, connect, req } = setup();
    const a = connect(), b = connect();
    const created = req(a, { command: "create", name: "Ali", tableName: "T", private: false, config: { ...DEFAULT_CONFIG, playerCount: 2, mode: "serre" } });
    req(b, { command: "join", name: "Bob", tableId: created.snapshot.room.id });
    for (const s of [a, b]) {
      const r = req(s, { command: "heartbeat" });
      req(s, { command: "ready", ready: true, revision: r.snapshot.room.revision });
    }
    const r = req(a, { command: "heartbeat" });
    expect(req(a, { command: "start", revision: r.snapshot.room.revision }).ok).toBe(true);
    expect(games).toEqual([{ "game:online": 1, "mode:serre": 1, "variant:classic": 1 }]);
  });
});
