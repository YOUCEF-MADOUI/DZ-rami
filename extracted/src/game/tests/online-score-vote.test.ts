// @vitest-environment node
// 1.8.6: the host proposes other scores for the last round; everybody must agree.
import { describe, expect, it } from "vitest";
import { OnlineService, SCORE_VOTE_MS } from "../online/server";
import { MemoryPersistence } from "../online/store";
import { applyCorrection, correctionRows, readCorrection, type RoundCorrection } from "../core/round-correction";
import type { GameState } from "../core/types";

function table(humans: number, bots = 0, config: Record<string, unknown> = {}) {
  let now = 1_700_000_000_000, n = 0;
  const svc = new OnlineService(new MemoryPersistence(), () => now);
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  const tokens = [svc.session().token];
  cmd(tokens[0], { command: "create", name: "P0", tableName: "T", private: false, config: { playerCount: humans + bots, ...config }, absentMinutes: 1, faultDecision: "vote" });
  const id = svc.snapshot(tokens[0]).room!.id;
  for (let i = 1; i < humans; i++) { tokens.push(svc.session().token); cmd(tokens[i], { command: "join", name: `P${i}`, tableId: id }); }
  for (let i = 0; i < bots; i++) cmd(tokens[0], { command: "addBot", slot: humans + i, difficulty: "easy" });
  for (const t of tokens) cmd(t, { command: "ready", ready: true });
  cmd(tokens[0], { command: "start" });
  const room = (t = tokens[0]) => svc.snapshot(t).room!;
  const raw = () => (svc as unknown as { data: { rooms: Record<string, { state: GameState }> } }).data.rooms[id];
  /** The first human who completes a turn is found guilty by the table: the round ends 100 / 0 / 0. */
  const endRound = () => {
    for (let guard = 0; guard < 20; guard++) {
      const pid = room().game!.currentPlayerId, t = tokens[Number(pid.slice(7))];
      if (!t) { svc.tick(); continue; }
      if (room(t).game!.actions?.canDraw) cmd(t, { command: "action", action: { type: "draw" } });
      cmd(t, { command: "action", action: { type: "discard", cardId: room(t).game!.localHand.find((c) => !c.isJoker)!.id } });
      const others = tokens.filter((x) => x !== t);
      cmd(others[0], { command: "action", action: { type: "report", accusedId: pid, fault: "playable_discard" } });
      for (const o of others.slice(1)) if (room(o).faultVote?.canVote) cmd(o, { command: "voteFault", voteId: room(o).faultVote!.id, yes: true });
      if (room(t).faultVote?.canVote) cmd(t, { command: "voteFault", voteId: room(t).faultVote!.id, yes: true });
      if (room().faultVote) { now += 31000; svc.tick(); }
      if (!["round_end", "game_end"].includes(room().game!.phase)) throw new Error(room().game!.phase);
      return pid;
    }
    throw new Error("nobody played");
  };
  const propose = (correction: unknown, t = tokens[0]) => cmd(t, { command: "proposeScore", correction });
  const vote = (t: string, yes: boolean) => cmd(t, { command: "voteScore", voteId: room(t).scoreVote!.id, yes });
  const wait = (ms: number) => { for (let k = 0; k < ms; k += 5000) { now += 5000; for (const t of tokens) svc.touch(t); } svc.tick(); };
  return { svc, cmd, tokens, room, raw, endRound, propose, vote, wait };
}
const keep = (adjust: Record<string, number>): RoundCorrection => ({ base: { kind: "keep" }, adjust });

describe("scores of the last round changed by vote (1.8.6)", () => {
  it("applies the points when everybody says yes, and marks the round", () => {
    const t = table(3);
    expect(t.room().correction).toBeUndefined();
    expect(() => t.propose(keep({ "player-1": 10 }))).toThrow(/avant le début/);
    const guilty = t.endRound(), other = ["player-0", "player-1", "player-2"].find((p) => p !== guilty)!;
    expect(t.room().correction).toBeDefined();
    expect(t.room(t.tokens[1]).correction).toBeUndefined();
    t.propose(keep({ [guilty]: -100, [other]: 20 }));
    const view = t.room(t.tokens[1]).scoreVote!;
    expect(view).toMatchObject({ yes: 1, voters: 3, canVote: true });
    expect(view.rows.find((r) => r.id === guilty)).toMatchObject({ before: 100, after: 0, total: 0 });
    t.vote(t.tokens[1], true);
    expect(t.room().game!.roundResults[0].corrected).toBeUndefined();
    t.vote(t.tokens[2], true);
    const game = t.room().game!;
    expect(t.room().scoreVote).toBeUndefined();
    expect(t.room().scoreResult!.accepted).toBe(true);
    expect(game.roundResults[0].corrected).toBe(true);
    expect(game.players.find((p) => p.id === guilty)!.score).toBe(0);
    expect(game.players.find((p) => p.id === other)!.score).toBe(20);
  });

  it("one no, or a missing vote after the delay, changes nothing", () => {
    const t = table(3), guilty = t.endRound();
    const before = JSON.stringify(t.raw().state);
    t.propose(keep({ [guilty]: -100 }));
    t.vote(t.tokens[1], false);
    expect(t.room().scoreResult!.accepted).toBe(false);
    t.propose(keep({ [guilty]: -100 }));
    t.vote(t.tokens[1], true);
    expect(() => t.vote(t.tokens[1], false)).toThrow(/pas voter/);
    t.wait(SCORE_VOTE_MS);
    expect(t.room().scoreVote).toBeUndefined();
    expect(t.room().scoreResult!.text).toMatch(/pas voté/);
    expect(JSON.stringify(t.raw().state)).toBe(before);
  });

  it("only the host proposes, with valid values", () => {
    const t = table(2), guilty = t.endRound();
    expect(() => t.propose(keep({ [guilty]: 10 }), t.tokens[1])).toThrow(/hôte/);
    for (const bad of [keep({ [guilty]: 5 }), keep({ [guilty]: 510 }), keep({ "player-9": 10 }), null, { base: { kind: "fault", playerId: guilty, points: 300 } }, { base: { kind: "win", playerId: "x", endType: "RS" } }])
      expect(() => t.propose(bad)).toThrow(/invalide/);
    expect(() => t.propose(keep({}))).toThrow(/déjà/);
  });

  it("holds the next round and reports until the vote ends", () => {
    const t = table(2), guilty = t.endRound();
    t.propose(keep({ [guilty]: 10 }));
    expect(() => t.propose(keep({ [guilty]: 20 }))).toThrow(/déjà en cours/);
    expect(() => t.cmd(t.tokens[0], { command: "action", action: { type: "report", accusedId: "player-1", fault: "playable_discard" } })).toThrow(/Vote en cours/);
    for (const k of t.tokens) t.cmd(k, { command: "readyNext" });
    expect(t.room().game!.phase).toBe("round_end");
    t.vote(t.tokens[1], true);
    expect(t.room().game!.phase).toBe("playing");
    expect(t.room().game!.players.find((p) => p.id === guilty)!.score).toBe(110);
  });

  it("robots do not vote, and a player who leaves no longer blocks", () => {
    const t = table(2, 1), guilty = t.endRound();
    t.propose(keep({ [guilty]: 10 }));
    expect(t.room().scoreVote!.voters).toBe(2);
    t.cmd(t.tokens[1], { command: "leave" });
    expect(t.room().scoreVote).toBeUndefined();
    expect(t.room().scoreResult!.accepted).toBe(true);
  });

  it("RS / RJ counts the cards left; the fault that ended the round goes away", () => {
    const t = table(3), guilty = t.endRound(), state = t.raw().state;
    const winner = guilty;
    const rows = correctionRows(state, { base: { kind: "win", playerId: winner, endType: "RJ" }, adjust: {} });
    for (const r of rows) expect(r.after).toBe(r.id === winner ? 0 : state.config.rjNonOpenedPenalty);
    expect(t.room().correction!.RJ[winner][winner]).toBe(0);
    t.propose({ base: { kind: "win", playerId: winner, endType: "RJ" }, adjust: {} });
    t.vote(t.tokens[1], true); t.vote(t.tokens[2], true);
    expect(t.room().game!.roundResults.at(-1)).toMatchObject({ winnerId: winner, endType: "RJ", corrected: true });
  });

  it("fault 200 costs its author only; in 2 contre 2 the team pays", () => {
    const t = table(3), guilty = t.endRound(), other = guilty === "player-0" ? "player-1" : "player-0";
    const rows = correctionRows(t.raw().state, { base: { kind: "fault", playerId: other, points: 200 }, adjust: {} });
    expect(rows.map((r) => [r.id, r.after])).toEqual(["player-0", "player-1", "player-2"].map((p) => [p, p === other ? 200 : 0]));
    const teams = table(4, 0, { variant: "teams" });
    teams.endRound();
    const next = applyCorrection(teams.raw().state, { base: { kind: "fault", playerId: "player-0", points: 200 }, adjust: { "team-2": 10 } });
    const team = teams.raw().state.players[0].seat;
    expect(team).toBe("south");
    expect(next.players.filter((p) => p.seat === "south" || p.seat === "north").map((p) => p.score)).toEqual([200, 200]);
    expect(next.players.filter((p) => p.seat === "east" || p.seat === "west").map((p) => p.score)).toEqual([10, 10]);
  });

  it("a finished game goes on when nobody is at the limit any more", () => {
    const t = table(2, 0, { targetScore: 100 }), guilty = t.endRound();
    expect(t.room().game!.phase).toBe("game_end");
    t.propose(keep({ [guilty]: -50 }));
    t.vote(t.tokens[1], true);
    expect(t.room().game!.phase).toBe("round_end");
    for (const k of t.tokens) t.cmd(k, { command: "readyNext" });
    expect(t.room().game!.phase).toBe("playing");
    expect(readCorrection(t.raw().state, keep({ [guilty]: 10 }))).not.toBeNull();
  });
});
