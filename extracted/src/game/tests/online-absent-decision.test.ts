// @vitest-environment node
// 1.6.0: when the absent countdown ends, the host (or a unanimous vote of the
// players still at the table) decides that a robot plays the seat.
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

const SEC = 1000;
const MIN = 60 * SEC;
type Seat = { slot: number; standIn?: boolean; readyNext?: boolean };
type R = { members: Seat[]; absentVotes?: Record<string, string[]>; state: { phase: string; roundNumber: number } | null };
const roomOf = (svc: OnlineService) => Object.values((svc as unknown as { data: { rooms: Record<string, R> } }).data.rooms)[0];

function table(humans: number, extra: Record<string, unknown> = {}) {
  let now = 1_700_000_000_000;
  const clock = { now: () => now, advance: (ms: number) => { now += ms; } };
  const svc = new OnlineService(new MemoryPersistence(), clock.now);
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  const tokens = [svc.session().token];
  cmd(tokens[0], { command: "create", name: "P0", tableName: "T", private: false, config: { playerCount: humans }, absentMinutes: 1, ...extra });
  const id = svc.snapshot(tokens[0]).room!.id;
  for (let i = 1; i < humans; i++) {
    tokens.push(svc.session().token);
    cmd(tokens[i], { command: "join", name: `P${i}`, tableId: id });
  }
  for (const t of tokens) cmd(t, { command: "ready", ready: true });
  cmd(tokens[0], { command: "start" });
  const tokenOf = (playerId: string) => tokens[Number(playerId.slice(7))];
  const current = () => svc.snapshot(tokens[0]).room!.game!.currentPlayerId;
  /** Everybody but `except` stays present while `ms` pass. */
  const wait = (ms: number, except: string[] = []) => {
    for (let t = 0; t < ms; t += 10 * SEC) {
      clock.advance(Math.min(10 * SEC, ms - t));
      for (const tk of tokens) if (!except.includes(tk)) svc.touch(tk);
    }
  };
  const seat = (playerId: string) => roomOf(svc).members.find((m) => `player-${m.slot}` === playerId)!;
  return { svc, cmd, tokens, tokenOf, current, wait, seat, clock };
}

describe("absent player: decision (1.6.0)", () => {
  it("at zero nothing happens until the host decides", () => {
    const { svc, cmd, tokens, tokenOf, current, wait, seat } = table(3);
    let absent = current();
    if (absent === "player-0") {
      // Make a guest the absent one: the host plays his turn first.
      const g = svc.snapshot(tokens[0]).room!.game!;
      if (g.actions?.canDraw) cmd(tokens[0], { command: "action", action: { type: "draw" } });
      cmd(tokens[0], { command: "action", action: { type: "discard", cardId: svc.snapshot(tokens[0]).room!.game!.localHand[0].id } });
      absent = current();
    }
    wait(61 * SEC, [tokenOf(absent)]);
    svc.tick();
    expect(seat(absent).standIn).toBeFalsy();
    const due = svc.snapshot(tokens[0]).room!.absentDue!;
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ playerId: absent, canDecide: true });
    const guest = tokens.find((t, i) => i !== 0 && `player-${i}` !== absent)!;
    expect(svc.snapshot(guest).room!.absentDue![0].canDecide).toBe(false);
    expect(() => cmd(guest, { command: "replaceAbsent", playerId: absent })).toThrow();
    expect(svc.nextTick()).toBeNull(); // no alarm loop while waiting for the decision
    cmd(tokens[0], { command: "replaceAbsent", playerId: absent });
    expect(seat(absent).standIn).toBe(true);
    svc.tick();
    expect(current()).not.toBe(absent); // the robot played
  });

  it("by vote: everybody must vote", () => {
    const { svc, cmd, tokens, current, wait, seat, tokenOf } = table(3, { absentReplace: "vote" });
    const absent = current();
    const voters = tokens.filter((t) => t !== tokenOf(absent));
    wait(61 * SEC, [tokenOf(absent)]);
    expect(svc.snapshot(voters[0]).room!.absentDue![0]).toMatchObject({ votes: 0, needed: 2, canDecide: true, voted: false });
    expect(() => cmd(voters[0], { command: "replaceAbsent", playerId: absent })).toThrow();
    cmd(voters[0], { command: "voteAbsent", playerId: absent });
    expect(seat(absent).standIn).toBeFalsy();
    expect(svc.snapshot(voters[1]).room!.absentDue![0]).toMatchObject({ votes: 1, needed: 2, voted: false });
    cmd(voters[1], { command: "voteAbsent", playerId: absent });
    expect(seat(absent).standIn).toBe(true);
  });

  it("the vote falls back when the absent player is the host", () => {
    const { svc, cmd, tokens, current, wait, seat, clock } = table(3);
    // Play until it is the host's turn.
    let guard = 0;
    while (current() !== "player-0" && guard++ < 5) {
      const t = tokens[Number(current().slice(7))];
      if (svc.snapshot(t).room!.game!.actions?.canDraw) cmd(t, { command: "action", action: { type: "draw" } });
      cmd(t, { command: "action", action: { type: "discard", cardId: svc.snapshot(t).room!.game!.localHand[0].id } });
    }
    expect(current()).toBe("player-0");
    expect(clock).toBeTruthy();
    wait(61 * SEC, [tokens[0]]);
    expect(svc.snapshot(tokens[1]).room!.absentDue![0]).toMatchObject({ playerId: "player-0", needed: 2, canDecide: true });
    cmd(tokens[1], { command: "voteAbsent", playerId: "player-0" });
    cmd(tokens[2], { command: "voteAbsent", playerId: "player-0" });
    expect(seat("player-0").standIn).toBe(true);
  });

  it("a voter who leaves no longer counts", () => {
    const { svc, cmd, tokens, current, wait, seat, tokenOf } = table(3, { absentReplace: "vote" });
    const absent = current();
    const [first, second] = tokens.filter((t) => t !== tokenOf(absent));
    wait(61 * SEC, [tokenOf(absent)]);
    cmd(first, { command: "voteAbsent", playerId: absent });
    cmd(first, { command: "leave" });
    expect(seat(absent).standIn).toBeFalsy();
    expect(svc.snapshot(second).room!.absentDue![0]).toMatchObject({ votes: 0, needed: 1 });
    cmd(second, { command: "voteAbsent", playerId: absent });
    expect(seat(absent).standIn).toBe(true);
  });

  it("the absent player comes back before the decision", () => {
    const { svc, cmd, tokens, current, wait, tokenOf } = table(3, { absentReplace: "vote" });
    const absent = current();
    const voter = tokens.find((t) => t !== tokenOf(absent))!;
    wait(61 * SEC, [tokenOf(absent)]);
    cmd(voter, { command: "voteAbsent", playerId: absent });
    expect(roomOf(svc).absentVotes?.[absent]).toHaveLength(1);
    const me = tokenOf(absent);
    svc.touch(me);
    const game = svc.snapshot(me).room!.game!;
    if (game.actions?.canDraw) cmd(me, { command: "action", action: { type: "draw" } });
    else cmd(me, { command: "action", action: { type: "discard", cardId: game.localHand[0].id } });
    expect(roomOf(svc).absentVotes?.[absent] ?? []).toHaveLength(0);
    expect(svc.snapshot(voter).room!.absentDue ?? []).toHaveLength(0);
  });

  it("between rounds the countdown also runs, and a replaced player counts as ready", () => {
    const { svc, cmd, tokens, wait, seat } = table(3);
    const round = roomOf(svc).state!.roundNumber;
    roomOf(svc).state!.phase = "round_end";
    (roomOf(svc) as unknown as { roundEndSince: number }).roundEndSince = (svc as unknown as { now: () => number }).now();
    cmd(tokens[0], { command: "readyNext" });
    expect(svc.nextTick()).toBe(MIN);
    wait(61 * SEC, [tokens[2]]);
    // Both players who are not ready are due (one is away, the other just did not press).
    expect(svc.snapshot(tokens[0]).room!.absentDue!.map((d) => d.playerId)).toEqual(["player-1", "player-2"]);
    cmd(tokens[0], { command: "replaceAbsent", playerId: "player-2" });
    expect(seat("player-2").standIn).toBe(true);
    expect(roomOf(svc).state!.phase).toBe("round_end");
    cmd(tokens[1], { command: "readyNext" });
    expect(roomOf(svc).state!.phase).toBe("playing");
    expect(roomOf(svc).state!.roundNumber).toBe(round + 1);
    expect(seat("player-2").standIn).toBe(true);
  });

  it("a non-voter leaves after the other voted: the vote is applied (review 1.6.0)", () => {
    const { svc, cmd, tokens, current, wait, seat, tokenOf } = table(3, { absentReplace: "vote" });
    const absent = current();
    const [voter, other] = tokens.filter((t) => t !== tokenOf(absent));
    wait(61 * SEC, [tokenOf(absent)]);
    cmd(voter, { command: "voteAbsent", playerId: absent });
    cmd(other, { command: "leave" });
    expect(seat(absent).standIn).toBe(true);
  });

  it("a non-voter goes offline: the next tick applies the vote (review 1.6.0)", () => {
    const { svc, cmd, tokens, current, wait, seat, tokenOf } = table(3, { absentReplace: "vote" });
    const absent = current();
    const [voter, other] = tokens.filter((t) => t !== tokenOf(absent));
    wait(61 * SEC, [tokenOf(absent)]);
    cmd(voter, { command: "voteAbsent", playerId: absent });
    wait(20 * SEC, [tokenOf(absent), other]);
    svc.tick();
    expect(seat(absent).standIn).toBe(true);
  });
});
