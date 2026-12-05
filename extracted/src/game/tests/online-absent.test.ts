// @vitest-environment node
// 1.5.0: absent-player countdown. At zero a robot plays the seat until the
// player comes back; a spectator may take it when replacement is allowed.
// 1.6.0: at zero the host (or a vote) decides first — decide() below.
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

const SEC = 1000;
const MIN = 60 * SEC;

function table(extra: Record<string, unknown> = {}) {
  let now = 1_700_000_000_000;
  const clock = { now: () => now, advance: (ms: number) => { now += ms; } };
  const svc = new OnlineService(new MemoryPersistence(), clock.now);
  const a = svc.session().token;
  const b = svc.session().token;
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  cmd(a, { command: "create", name: "Ali", tableName: `T${n}`, private: false, config: { playerCount: 2 }, ...extra });
  const id = svc.snapshot(a).room!.id;
  cmd(b, { command: "join", name: "Bob", tableId: id });
  cmd(a, { command: "ready", ready: true });
  cmd(b, { command: "ready", ready: true });
  cmd(a, { command: "start" });
  const tokens = { "player-0": a, "player-1": b } as Record<string, string>;
  const current = () => svc.snapshot(a).room!.game!.currentPlayerId;
  const other = (id: string) => (id === "player-0" ? "player-1" : "player-0");
  /** The current human plays a whole turn (draw if needed, then discard). */
  const play = () => {
    const token = tokens[current()];
    let game = svc.snapshot(token).room!.game!;
    if (game.actions?.canDraw) {
      cmd(token, { command: "action", action: { type: "draw" } });
      game = svc.snapshot(token).room!.game!;
    }
    cmd(token, { command: "action", action: { type: "discard", cardId: game.localHand[0].id } });
  };
  /** 1.6.0: the host replaces the absent player; if the host is the absent one, the other votes. */
  const decide = (absent: string) =>
    absent === "player-0"
      ? cmd(tokens["player-1"], { command: "voteAbsent", playerId: absent })
      : cmd(a, { command: "replaceAbsent", playerId: absent });
  return { svc, a, b, id, cmd, clock, tokens, current, other, play, decide };
}
const roomData = (svc: OnlineService) => Object.values((svc as unknown as { data: { rooms: Record<string, { members: { slot: number; standIn?: boolean; session: string }[]; absentMinutes?: number }> } }).data.rooms)[0];

describe("absent-player countdown", () => {
  it("rejects an invalid delay and defaults to 2 minutes", () => {
    const svc = new OnlineService(new MemoryPersistence(), () => 1_700_000_000_000);
    const t = svc.session().token;
    expect(() => svc.command(t, { command: "create", requestId: "x", name: "A", tableName: "Bad", private: false, config: { playerCount: 2 }, absentMinutes: 4 })).toThrow();
    svc.command(t, { command: "create", requestId: "y", name: "A", tableName: "Good", private: false, config: { playerCount: 2 } });
    expect(roomData(svc).absentMinutes).toBe(2);
    expect(svc.snapshot(t).room!.absentMinutes).toBe(2);
  });

  it("shows the countdown only for an offline or idle human", () => {
    const { svc, a, b, clock, tokens, current, other } = table();
    expect(svc.snapshot(a).room!.absent).toBeUndefined();
    clock.advance(20 * SEC);
    svc.touch(a);
    svc.touch(b);
    expect(svc.snapshot(a).room!.absent).toBeUndefined(); // online, 20 s
    clock.advance(11 * SEC);
    svc.touch(a);
    svc.touch(b);
    const idle = svc.snapshot(a).room!.absent!;
    expect(idle.playerId).toBe(current());
    expect(idle.leftMs).toBe(2 * MIN - 31 * SEC);
    // Offline: shown before 30 s of idleness.
    const t = table();
    t.clock.advance(16 * SEC);
    t.svc.touch(t.tokens[t.other(t.current())]);
    expect(t.svc.snapshot(t.tokens[t.other(t.current())]).room!.absent?.playerId).toBe(t.current());
    expect(tokens).toBeTruthy();
    expect(other).toBeTruthy();
  });

  it("at zero a robot plays the seat once decided; the player resumes and plays his next turn himself", () => {
    const { svc, clock, tokens, current, other, cmd, play, decide } = table();
    const absent = current();
    const present = tokens[other(absent)];
    clock.advance(30 * SEC);
    svc.touch(present);
    expect(svc.nextTick()).toBe(2 * MIN - 30 * SEC);
    clock.advance(90 * SEC);
    svc.touch(present);
    expect(svc.nextTick()).toBeNull(); // 1.6.0: waits for the decision, no alarm loop
    svc.tick();
    expect(roomData(svc).members.find((m) => `player-${m.slot}` === absent)!.standIn).toBeFalsy();
    decide(absent);
    svc.tick();
    const seat = roomData(svc).members.find((m) => `player-${m.slot}` === absent)!;
    expect(seat.standIn).toBe(true);
    expect(current()).toBe(other(absent)); // the robot played his turn
    expect(svc.snapshot(present).room!.members.find((m) => m.playerId === absent)!.standIn).toBe(true);
    // The present player plays: the robot plays the absent seat again.
    play();
    expect(current()).toBe(absent);
    expect(svc.nextTick()).toBe(1200);
    // He comes back during that robot turn: the robot finishes it first.
    cmd(tokens[absent], { command: "resume" });
    expect(roomData(svc).members.find((m) => `player-${m.slot}` === absent)!.standIn).toBeFalsy();
    expect(() => cmd(tokens[absent], { command: "action", action: { type: "draw" } })).toThrow(/robot/i);
    svc.tick();
    expect(current()).toBe(other(absent));
    play();
    expect(current()).toBe(absent);
    expect(svc.nextTick()).not.toBe(1200); // his turn, played by him
    play();
    expect(current()).toBe(other(absent));
  });

  it("a player who quits is played by the robot when his time runs out (review 1.5.0)", () => {
    const { svc, clock, tokens, current, other, cmd } = table({ absentMinutes: 1 });
    const gone = current();
    const present = tokens[other(gone)];
    cmd(tokens[gone], { command: "leave" });
    clock.advance(61 * SEC);
    svc.touch(present);
    expect(svc.nextTick()).toBeNull();
    // The one who stayed is the host now: he decides.
    cmd(present, { command: "replaceAbsent", playerId: gone });
    svc.tick();
    // Read the table as the player who stayed (the one who quit has no table any more).
    expect(svc.snapshot(present).room!.game!.currentPlayerId).toBe(other(gone));
  });

  it("a stand-in seat stays in the voice: leftSeats says it was taken over, not left (review 1.5.0)", () => {
    const { svc, clock, tokens, current, other, decide } = table({ absentMinutes: 1 });
    const absent = current();
    const present = tokens[other(absent)];
    clock.advance(61 * SEC);
    svc.touch(present);
    svc.touch(tokens[absent]);
    decide(absent);
    svc.tick();
    const seat = svc.snapshot(present).room!.leftSeats.find((s) => `player-${s.slot}` === absent)!;
    expect(seat.standIn).toBe(true);
  });

  it("never expires when the timer is off", () => {
    const { svc, clock, tokens, current, other } = table({ absentMinutes: 0 });
    const present = tokens[other(current())];
    for (let i = 0; i < 4; i++) {
      clock.advance(MIN);
      svc.touch(present);
    }
    expect(svc.snapshot(present).room!.absent).toBeUndefined();
    expect(svc.nextTick()).toBeNull();
    svc.tick();
    expect(roomData(svc).members.some((m) => m.standIn)).toBe(false);
  });

  it("a spectator can take a stand-in seat when replacement is allowed", () => {
    const { svc, id, clock, tokens, current, other, cmd, decide } = table({ allowReplacement: true });
    const absent = current();
    const present = tokens[other(absent)];
    const watcher = svc.session().token;
    cmd(watcher, { command: "join", name: "Zed", tableId: id, asSpectator: true });
    clock.advance(2 * MIN + 1);
    svc.touch(present);
    svc.touch(watcher);
    decide(absent);
    svc.tick();
    const view = svc.snapshot(watcher).room!;
    expect(view.canReplace).toBe(true);
    expect(view.canReplaceSlot).toBe(Number(absent.slice(7)));
    cmd(watcher, { command: "replace" });
    const seat = roomData(svc).members.find((m) => `player-${m.slot}` === absent)!;
    expect(seat.standIn).toBeFalsy();
    expect(svc.snapshot(watcher).room!.viewerId).toBe(absent);
  });
});
