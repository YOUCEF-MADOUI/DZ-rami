// @vitest-environment node
// 1.8.3: option « faute par vote »: a report opens a vote of the humans at the table.
import { describe, expect, it } from "vitest";
import { OnlineService, FAULT_VOTE_MS } from "../online/server";
import { MemoryPersistence } from "../online/store";

const SEC = 1000;
function table(humans: number, bots = 0, extra: Record<string, unknown> = { faultDecision: "vote" }) {
  let now = 1_700_000_000_000;
  const svc = new OnlineService(new MemoryPersistence(), () => now);
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  const tokens = [svc.session().token];
  cmd(tokens[0], { command: "create", name: "P0", tableName: "T", private: false, config: { playerCount: humans + bots }, absentMinutes: 1, ...extra });
  const id = svc.snapshot(tokens[0]).room!.id;
  for (let i = 1; i < humans; i++) {
    tokens.push(svc.session().token);
    cmd(tokens[i], { command: "join", name: `P${i}`, tableId: id });
  }
  for (let i = 0; i < bots; i++) cmd(tokens[0], { command: "addBot", slot: humans + i, difficulty: "easy" });
  for (const t of tokens) cmd(t, { command: "ready", ready: true });
  cmd(tokens[0], { command: "start" });
  const room = (t = tokens[0]) => svc.snapshot(t).room!;
  const wait = (ms: number) => {
    for (let t = 0; t < ms; t += 5 * SEC) { now += Math.min(5 * SEC, ms - t); for (const tk of tokens) svc.touch(tk); }
  };
  /** The current human plays (draw if needed, discard), until a human has completed a turn. */
  const playTurn = () => {
    let guard = 0;
    while (guard++ < 12) {
      const id = room().game!.currentPlayerId, t = tokens[Number(id.slice(7))];
      if (!t) { svc.tick(); continue; }
      if (room(t).game!.actions?.canDraw) cmd(t, { command: "action", action: { type: "draw" } });
      cmd(t, { command: "action", action: { type: "discard", cardId: room(t).game!.localHand.find((c) => !c.isJoker)!.id } });
      return id;
    }
    throw new Error("nobody played");
  };
  const report = (t: string, accusedId: string) => cmd(t, { command: "action", action: { type: "report", accusedId, fault: "playable_discard" } });
  const vote = (t: string, yes: boolean) => cmd(t, { command: "voteFault", voteId: room(t).faultVote!.id, yes });
  return { svc, cmd, tokens, room, wait, playTurn, report, vote, others: (p: string) => tokens.filter((_, i) => `player-${i}` !== p), tokenOf: (p: string) => tokens[Number(p.slice(7))] };
}

describe("fault decided by vote (1.8.3)", () => {
  it("the option is stored, defaults to the game, and is validated", () => {
    expect(table(2).room().faultDecision).toBe("vote");
    expect(table(2, 0, {}).room().faultDecision).toBe("game");
    expect(() => table(2, 0, { faultDecision: "x" })).toThrow(/faute/i);
  });

  it("without the option the game still checks by itself", () => {
    const t = table(3, 0, {});
    const accused = t.playTurn();
    t.report(t.others(accused)[0], accused);
    expect(t.room().faultVote).toBeUndefined();
    expect(t.room().game!.phase).toBe("playing");
  });

  it("a majority of yes ends the round with the penalty; the accuser's yes is counted at once", () => {
    const t = table(3);
    const accused = t.playTurn(), [a, b] = t.others(accused);
    t.report(a, accused);
    expect(t.room(b).faultVote).toMatchObject({ accusedId: accused, yes: 1, no: 0, voters: 3, canVote: true });
    expect(t.room(a).faultVote).toMatchObject({ canVote: false });
    expect(() => t.vote(a, false)).toThrow();
    t.vote(t.tokenOf(accused), false);
    expect(t.room().game!.phase).toBe("playing");
    t.vote(b, true);
    const after = t.room();
    expect(after.faultVote).toBeUndefined();
    expect(after.faultResult).toMatchObject({ confirmed: true, yes: 2, no: 1 });
    expect(after.game!.phase).toBe("round_end");
    expect(after.game!.roundResults[0].faults).toHaveLength(1);
  });

  it("a tie is no fault", () => {
    const t = table(2);
    const accused = t.playTurn(), [a] = t.others(accused);
    t.report(a, accused);
    t.vote(t.tokenOf(accused), false);
    expect(t.room().faultResult).toMatchObject({ confirmed: false, yes: 1, no: 1 });
    expect(t.room().game!.phase).toBe("playing");
    expect(() => t.vote(a, true)).toThrow();
  });

  it("the game is paused while the table votes, robots and countdown included", () => {
    const t = table(2, 1);
    const accused = t.playTurn(), [a] = t.others(accused);
    const before = t.room().game!;
    t.report(a, accused);
    expect(t.svc.nextTick()).toBe(FAULT_VOTE_MS);
    t.wait(10 * SEC);
    t.svc.tick();
    expect(t.room().game!.currentPlayerId).toBe(before.currentPlayerId);
    const current = t.tokenOf(before.currentPlayerId) ?? a;
    expect(() => t.cmd(current, { command: "action", action: { type: "draw" } })).toThrow(/vote/i);
    expect(() => t.report(t.tokenOf(accused), `player-${t.tokens.indexOf(a)}`)).toThrow(/vote/i);
  });

  it("after the delay the votes received decide, and the turn clock did not run", () => {
    const t = table(3);
    const accused = t.playTurn(), [a, b] = t.others(accused);
    t.wait(40 * SEC);
    const left = t.room().absent!.leftMs;
    t.report(a, accused);
    t.vote(b, false);
    t.wait(FAULT_VOTE_MS);
    t.svc.tick();
    expect(t.room().faultVote).toBeUndefined();
    expect(t.room().faultResult).toMatchObject({ confirmed: false, yes: 1, no: 1 });
    expect(t.room().absent!.leftMs).toBe(left);
  });

  it("a voter who leaves is not waited for", () => {
    const t = table(3);
    const accused = t.playTurn(), [a, b] = t.others(accused);
    t.report(a, accused);
    t.vote(t.tokenOf(accused), false);
    t.cmd(b, { command: "leave" });
    expect(t.room(a).faultResult).toMatchObject({ confirmed: false });
  });

  it("one human alone with robots: the game checks, no vote", () => {
    const t = table(1, 2);
    t.playTurn();
    t.svc.tick();
    t.report(t.tokens[0], "player-1");
    expect(t.room().faultVote).toBeUndefined();
  });

  it("after the round: the next round waits for the end of the vote", () => {
    const t = table(3);
    const accused = t.playTurn(), [a, b] = t.others(accused);
    t.report(a, accused);
    t.vote(b, true);
    t.vote(t.tokenOf(accused), true);
    expect(t.room().game!.phase).toBe("round_end");
    // A second vote, on the round that just ended.
    t.cmd(b, { command: "action", action: { type: "report", accusedId: accused, fault: "invalid_combination" } });
    for (const tk of t.tokens) t.cmd(tk, { command: "readyNext" });
    expect(t.room().game!.roundNumber).toBe(1);
    t.vote(a, false);
    t.vote(t.tokenOf(accused), false);
    expect(t.room().game!.roundNumber).toBe(2);
  });
});
