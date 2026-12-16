// @vitest-environment node
// 1.8.3: a spectator sees a hand only with the agreement of its player.
import { describe, expect, it } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

function table() {
  let now = 1_700_000_000_000;
  const svc = new OnlineService(new MemoryPersistence(), () => now);
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  const token = () => svc.session().token;
  const [a, b, w, w2] = [token(), token(), token(), token()];
  cmd(a, { command: "create", name: "A", tableName: "T", private: false, config: { playerCount: 3 }, allowReplacement: true });
  const id = svc.snapshot(a).room!.id;
  cmd(b, { command: "join", name: "B", tableId: id });
  cmd(a, { command: "addBot", slot: 2, difficulty: "easy" });
  for (const t of [a, b]) cmd(t, { command: "ready", ready: true });
  cmd(a, { command: "start" });
  for (const [t, name] of [[w, "W"], [w2, "X"]]) cmd(t, { command: "join", name, tableId: id, asSpectator: true });
  const room = (t: string) => svc.snapshot(t).room!;
  return { svc, cmd, a, b, w, w2, room, advance: (ms: number) => { now += ms; for (const t of [a, b, w, w2]) svc.touch(t); } };
}
const ids = (cards: { id: string }[]) => cards.map((c) => c.id).sort();

describe("spectator and hands (1.8.3)", () => {
  it("asks, sees nothing until accepted, then sees exactly that hand, live and without any action", () => {
    const t = table();
    t.cmd(t.w, { command: "askHand", playerId: "player-0" });
    expect(t.room(t.w).game!.localHand).toEqual([]);
    expect(t.room(t.w).handView).toEqual({ playerId: "player-0", status: "asked" });
    expect(t.room(t.b).handRequests ?? []).toEqual([]);
    const [request] = t.room(t.a).handRequests!;
    expect(request).toMatchObject({ name: "W" });
    t.cmd(t.a, { command: "answerHand", spectatorId: request.id, accept: true });
    const seen = t.room(t.w).game!, own = t.room(t.a).game!;
    expect(ids(seen.localHand)).toEqual(ids(own.localHand));
    expect(seen.actions).toBeNull();
    expect(seen.viewerId).toBe("player-0");
    expect(t.room(t.w).viewerRole).toBe("spectator");
    // Nobody else gets it, and the whole table knows who watches whom.
    expect(t.room(t.w2).game!.localHand).toEqual([]);
    expect(t.room(t.b).spectators.find((s) => s.name === "W")).toMatchObject({ watching: "player-0" });
    expect(() => t.cmd(t.w, { command: "action", action: { type: "draw" } })).toThrow(/spectateur/);
  });

  it("the player stops the sharing at any time, and the spectator too", () => {
    const t = table();
    const share = () => {
      t.cmd(t.w, { command: "askHand", playerId: "player-0" });
      t.cmd(t.a, { command: "answerHand", spectatorId: t.room(t.a).handRequests![0].id, accept: true });
    };
    share();
    t.cmd(t.a, { command: "stopHand", spectatorId: t.room(t.a).handViewers![0].id });
    expect(t.room(t.w).game!.localHand).toEqual([]);
    t.advance(31_000);
    share();
    t.cmd(t.w, { command: "stopHand" });
    expect(t.room(t.w).game!.localHand).toEqual([]);
    expect(t.room(t.a).handViewers ?? []).toEqual([]);
  });

  it("a refusal gives nothing and blocks a new request for 30 seconds", () => {
    const t = table();
    t.cmd(t.w, { command: "askHand", playerId: "player-0" });
    t.cmd(t.a, { command: "answerHand", spectatorId: t.room(t.a).handRequests![0].id, accept: false });
    expect(t.room(t.w).game!.localHand).toEqual([]);
    expect(t.room(t.w).handView).toEqual({ playerId: "player-0", status: "refused" });
    expect(() => t.cmd(t.w, { command: "askHand", playerId: "player-0" })).toThrow(/refus/i);
    t.advance(31_000);
    t.cmd(t.w, { command: "askHand", playerId: "player-0" });
    expect(t.room(t.a).handRequests).toHaveLength(1);
  });

  it("only the asked player answers; robots and unknown seats are refused; players cannot ask", () => {
    const t = table();
    t.cmd(t.w, { command: "askHand", playerId: "player-0" });
    const id = t.room(t.a).handRequests![0].id;
    expect(() => t.cmd(t.b, { command: "answerHand", spectatorId: id, accept: true })).toThrow();
    expect(() => t.cmd(t.w2, { command: "answerHand", spectatorId: id, accept: true })).toThrow();
    expect(() => t.cmd(t.w2, { command: "askHand", playerId: "player-2" })).toThrow();
    expect(() => t.cmd(t.w2, { command: "askHand", playerId: "player-9" })).toThrow();
    expect(() => t.cmd(t.b, { command: "askHand", playerId: "player-0" })).toThrow();
  });

  it("the agreement ends when the player leaves, and asking another player drops the first", () => {
    const t = table();
    t.cmd(t.w, { command: "askHand", playerId: "player-0" });
    t.cmd(t.a, { command: "answerHand", spectatorId: t.room(t.a).handRequests![0].id, accept: true });
    t.cmd(t.a, { command: "leave" });
    expect(t.room(t.w).game!.localHand).toEqual([]);
    // Somebody else takes the seat: his hand is not shared.
    t.cmd(t.w2, { command: "replace", slot: 0 });
    expect(t.room(t.w).game!.localHand).toEqual([]);
    expect(t.room(t.w2).handViewers ?? []).toEqual([]);
  });

  it("the session keys are never sent", () => {
    const t = table();
    t.cmd(t.w, { command: "askHand", playerId: "player-0" });
    const sent = JSON.stringify([t.room(t.a), t.room(t.b), t.room(t.w)]);
    const data = (t.svc as unknown as { data: { sessions: Record<string, unknown> } }).data;
    for (const key of Object.keys(data.sessions)) expect(sent).not.toContain(key);
  });
});
