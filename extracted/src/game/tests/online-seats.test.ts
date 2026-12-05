// @vitest-environment node
// 1.6.0: players choose their seat in the waiting room; the host can shuffle.
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

function setup(config: Record<string, unknown> = { playerCount: 4 }) {
  const now = 1_700_000_000_000;
  const svc = new OnlineService(new MemoryPersistence(), () => now);
  const host = svc.session().token;
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  cmd(host, { command: "create", name: "Ali", tableName: "T", private: false, config });
  return { svc, host, cmd };
}
type M = { slot: number; session: string; ready: boolean; bot?: unknown };
const roomOf = (svc: OnlineService) =>
  Object.values((svc as unknown as { data: { rooms: Record<string, { host: string; members: M[]; state: unknown }> } }).data.rooms)[0];

describe("seat choice (1.6.0)", () => {
  it("a human moves to a free seat and keeps his ready flag", () => {
    const { svc, host, cmd } = setup();
    cmd(host, { command: "ready", ready: true });
    cmd(host, { command: "moveSeat", slot: 2 });
    const hostKey = roomOf(svc).host;
    const me = roomOf(svc).members.find((m) => m.session === hostKey)!;
    expect(me).toMatchObject({ slot: 2, ready: true });
    expect(svc.snapshot(host).room!.hostPlayerId).toBe("player-2");
    expect(svc.snapshot(host).room!.viewerId).toBe("player-2");
    cmd(host, { command: "addBot", slot: 1, difficulty: "easy" });
    expect(() => cmd(host, { command: "moveSeat", slot: 1 })).toThrow(/occupée/);
    expect(() => cmd(host, { command: "moveSeat", slot: 4 })).toThrow();
    cmd(host, { command: "addBot", slot: 0, difficulty: "easy" });
    cmd(host, { command: "addBot", slot: 3, difficulty: "easy" });
    cmd(host, { command: "start" });
    expect(() => cmd(host, { command: "moveSeat", slot: 0 })).toThrow();
  });

  it("shuffle moves everybody, robots keep a matching session", () => {
    const { svc, host, cmd } = setup();
    const guest = svc.session().token;
    cmd(guest, { command: "join", name: "Bob", tableId: Object.keys((svc as unknown as { data: { rooms: object } }).data.rooms)[0] });
    cmd(host, { command: "addBot", slot: 2, difficulty: "hard" });
    cmd(host, { command: "addBot", slot: 3, difficulty: "easy" });
    expect(() => cmd(guest, { command: "shuffleSeats" })).toThrow(/hôte/);
    const hostKey = roomOf(svc).host;
    const humans = roomOf(svc).members.filter((m) => !m.bot).map((m) => m.session).sort();
    for (let i = 0; i < 6; i++) {
      cmd(host, { command: "shuffleSeats" });
      const members = roomOf(svc).members;
      expect(members.map((m) => m.slot).sort()).toEqual([0, 1, 2, 3]);
      for (const m of members.filter((x) => x.bot)) expect(m.session).toBe(`bot:${m.slot}`);
      expect(members.filter((m) => !m.bot).map((m) => m.session).sort()).toEqual(humans);
      expect(roomOf(svc).host).toBe(hostKey);
      expect(svc.snapshot(host).room!.hostPlayerId).toBe(svc.snapshot(host).room!.viewerId);
    }
  });

  it("after a shuffle robots can still be removed and play", () => {
    const { svc, host, cmd } = setup({ playerCount: 3 });
    cmd(host, { command: "addBot", slot: 1, difficulty: "easy" });
    cmd(host, { command: "addBot", slot: 2, difficulty: "easy" });
    cmd(host, { command: "shuffleSeats" });
    const bot = roomOf(svc).members.find((m) => m.bot)!;
    cmd(host, { command: "removeBot", slot: bot.slot });
    cmd(host, { command: "addBot", slot: bot.slot, difficulty: "normal" });
    cmd(host, { command: "ready", ready: true });
    cmd(host, { command: "start" });
    const state = roomOf(svc).state as { players: { id: string; isAI: boolean }[] };
    const humanSlot = roomOf(svc).members.find((m) => !m.bot)!.slot;
    expect(state.players.map((p) => p.isAI)).toEqual([0, 1, 2].map((s) => s !== humanSlot));
  });
});
