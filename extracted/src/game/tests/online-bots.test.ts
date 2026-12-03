// @vitest-environment node
// 1.5.0: robots at the seats the host picks, each with its own difficulty.
import { describe, it, expect, vi } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";
import * as ai from "../ai/ai-player";

const MIN = 60_000;

function setup(config: Record<string, unknown> = { playerCount: 2 }) {
  let now = 1_700_000_000_000;
  const clock = { now: () => now, advance: (ms: number) => { now += ms; } };
  const svc = new OnlineService(new MemoryPersistence(), clock.now);
  const host = svc.session().token;
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  cmd(host, { command: "create", name: "Ali", tableName: `T${n}`, private: false, config });
  return { svc, host, cmd, clock };
}
const data = (svc: OnlineService) => (svc as unknown as { data: { rooms: Record<string, { members: { slot: number; bot?: { difficulty: string }; ready: boolean; session: string }[]; state: { currentPlayerIndex: number; players: { id: string; isAI: boolean }[]; config: { aiDifficulty: string } } | null; config: { aiDifficulty: string } }> } }).data;
const roomOf = (svc: OnlineService) => Object.values(data(svc).rooms)[0];

describe("robots in online tables", () => {
  it("only the host adds or removes a robot, before the start, on a free seat", () => {
    const { svc, host, cmd } = setup({ playerCount: 3 });
    const guest = svc.session().token;
    cmd(guest, { command: "join", name: "Bob", tableId: roomOf(svc).members.length && Object.keys(data(svc).rooms)[0] });
    expect(() => cmd(guest, { command: "addBot", slot: 2, difficulty: "hard" })).toThrow(/hôte/);
    expect(() => cmd(host, { command: "addBot", slot: 1, difficulty: "hard" })).toThrow(/occupée/);
    expect(() => cmd(host, { command: "addBot", slot: 3, difficulty: "hard" })).toThrow();
    expect(() => cmd(host, { command: "addBot", slot: 2, difficulty: "insane" })).toThrow();
    cmd(host, { command: "addBot", slot: 2, difficulty: "hard" });
    const bot = roomOf(svc).members.find((m) => m.slot === 2)!;
    expect(bot).toMatchObject({ session: "bot:2", ready: true, bot: { difficulty: "hard" } });
    const view = svc.snapshot(host).room!.members.find((m) => m.playerId === "player-2")!;
    expect(view).toMatchObject({ connected: true, ready: true, bot: { difficulty: "hard" } });
    expect(view.name).toMatch(/^Robot/);
    expect(() => cmd(guest, { command: "removeBot", slot: 2 })).toThrow(/hôte/);
    cmd(host, { command: "removeBot", slot: 2 });
    expect(roomOf(svc).members.some((m) => m.slot === 2)).toBe(false);
    expect(() => cmd(host, { command: "removeBot", slot: 1 })).toThrow();
  });

  it("starts 2 humans + 2 robots in 2 contre 2, robots marked as AI", () => {
    const { svc, host, cmd } = setup({ playerCount: 4, variant: "teams" });
    const guest = svc.session().token;
    cmd(guest, { command: "join", name: "Bob", tableId: Object.keys(data(svc).rooms)[0] });
    cmd(host, { command: "addBot", slot: 2, difficulty: "easy" });
    cmd(host, { command: "addBot", slot: 3, difficulty: "hard" });
    expect(() => cmd(host, { command: "start" })).toThrow(); // humans not ready yet
    cmd(host, { command: "ready", ready: true });
    cmd(guest, { command: "ready", ready: true });
    cmd(host, { command: "start" });
    const state = roomOf(svc).state!;
    expect(state.players.map((p) => p.isAI)).toEqual([false, false, true, true]);
    expect(() => cmd(host, { command: "addBot", slot: 1, difficulty: "easy" })).toThrow();
  });

  it("tick() plays robot turns until a human must play, with each robot's difficulty", () => {
    const { svc, host, cmd } = setup({ playerCount: 3, aiDifficulty: "normal" });
    cmd(host, { command: "addBot", slot: 1, difficulty: "easy" });
    cmd(host, { command: "addBot", slot: 2, difficulty: "hard" });
    cmd(host, { command: "ready", ready: true });
    expect(svc.nextTick()).toBeNull(); // not started
    cmd(host, { command: "start" });
    const seen: string[] = [];
    const spy = vi.spyOn(ai, "executeAITurn").mockImplementation((s) => {
      seen.push(`${s.players[s.currentPlayerIndex].id}:${s.config.aiDifficulty}`);
      return { ...s, currentPlayerIndex: (s.currentPlayerIndex + 1) % s.players.length, turnState: s.turnState ? { ...s.turnState, playerId: s.players[(s.currentPlayerIndex + 1) % s.players.length].id } : s.turnState };
    });
    try {
      const room = roomOf(svc);
      room.state!.currentPlayerIndex = 1;
      let guard = 0;
      while (svc.nextTick() === 1200 && guard++ < 10) svc.tick();
      expect(seen).toEqual(["player-1:easy", "player-2:hard"]);
      expect(roomOf(svc).state!.currentPlayerIndex).toBe(0);
      expect(roomOf(svc).state!.config.aiDifficulty).toBe("normal");
      // Now only the human's absent-player countdown (2 minutes by default) is pending.
      expect(svc.nextTick()).toBe(120_000);
      expect(svc.tick()).toBe(120_000);
      expect(seen).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("a robot turn that throws stops only its own table, never the others (review 1.5.0)", () => {
    const { svc, host, cmd } = setup({ playerCount: 2 });
    cmd(host, { command: "addBot", slot: 1, difficulty: "normal" });
    cmd(host, { command: "ready", ready: true });
    cmd(host, { command: "start" });
    const host2 = svc.session().token;
    cmd(host2, { command: "create", name: "Zed", tableName: "Other", private: false, config: { playerCount: 2 } });
    cmd(host2, { command: "addBot", slot: 1, difficulty: "normal" });
    cmd(host2, { command: "ready", ready: true });
    cmd(host2, { command: "start" });
    for (const token of [host, host2]) {
      // Hand the turn to the robot: the human discards if he starts.
      const game = svc.snapshot(token).room!.game!;
      if (game.currentPlayerId === game.viewerId) cmd(token, { command: "action", action: { type: "discard", cardId: game.localHand[0].id } });
    }
    expect(Object.values(data(svc).rooms).every((r) => r.state!.currentPlayerIndex === 1)).toBe(true);
    const spy = vi.spyOn(ai, "executeAITurn").mockImplementationOnce(() => {
      throw new Error("boom");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => svc.tick()).not.toThrow();
      const after = Object.values(data(svc).rooms);
      expect(after.filter((r) => r.state!.currentPlayerIndex === 1)).toHaveLength(1);
      // The failing table is not retried at the same revision: no hot loop.
      expect(svc.nextTick()).not.toBe(1200);
    } finally {
      spy.mockRestore();
      error.mockRestore();
    }
  });

  it("really plays a robot turn with the solo AI", () => {
    const { svc, host, cmd } = setup({ playerCount: 2 });
    cmd(host, { command: "addBot", slot: 1, difficulty: "normal" });
    cmd(host, { command: "ready", ready: true });
    cmd(host, { command: "start" });
    if (roomOf(svc).state!.currentPlayerIndex === 0) {
      // The human starts (15 dealt cards): discard to hand the turn to the robot.
      const card = svc.snapshot(host).room!.game!.localHand[0];
      cmd(host, { command: "action", action: { type: "discard", cardId: card.id } });
    }
    expect(roomOf(svc).state!.currentPlayerIndex).toBe(1);
    const before = svc.serial;
    expect(svc.nextTick()).toBe(1200);
    svc.tick();
    expect(svc.serial).toBeGreaterThan(before);
    const after = roomOf(svc).state! as unknown as { currentPlayerIndex: number; phase: string };
    expect(after.currentPlayerIndex === 0 || after.phase !== "playing").toBe(true);
  });

  it("a table with only robots left is deleted after 5 minutes", () => {
    const { svc, host, cmd, clock } = setup({ playerCount: 2 });
    cmd(host, { command: "addBot", slot: 1, difficulty: "normal" });
    cmd(host, { command: "ready", ready: true });
    cmd(host, { command: "start" });
    const watcher = svc.session().token;
    clock.advance(5 * MIN + 1);
    svc.snapshot(watcher);
    expect(Object.keys(data(svc).rooms)).toHaveLength(0);
  });

  it("leaving a waiting table with only robots left deletes it", () => {
    const { svc, host, cmd } = setup({ playerCount: 3 });
    cmd(host, { command: "addBot", slot: 1, difficulty: "normal" });
    cmd(host, { command: "leave" });
    expect(Object.keys(data(svc).rooms)).toHaveLength(0);
  });
});
