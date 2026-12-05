// @vitest-environment node
// 1.6.0: the next round starts when every human at the table is ready.
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

type State = { phase: string; roundNumber: number };
type R = { members: { slot: number; left?: boolean; standIn?: boolean; readyNext?: boolean }[]; state: State | null };
const roomOf = (svc: OnlineService) =>
  Object.values((svc as unknown as { data: { rooms: Record<string, R> } }).data.rooms)[0];

function table(humans: number, bots = 0) {
  const now = 1_700_000_000_000;
  const svc = new OnlineService(new MemoryPersistence(), () => now);
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  const tokens = [svc.session().token];
  cmd(tokens[0], { command: "create", name: "P0", tableName: "T", private: false, config: { playerCount: humans + bots } });
  const id = Object.keys((svc as unknown as { data: { rooms: object } }).data.rooms)[0];
  for (let i = 1; i < humans; i++) {
    tokens.push(svc.session().token);
    cmd(tokens[i], { command: "join", name: `P${i}`, tableId: id });
  }
  for (let s = humans; s < humans + bots; s++) cmd(tokens[0], { command: "addBot", slot: s, difficulty: "easy" });
  for (const t of tokens) cmd(t, { command: "ready", ready: true });
  cmd(tokens[0], { command: "start" });
  const endRound = () => { roomOf(svc).state!.phase = "round_end"; };
  return { svc, cmd, tokens, endRound };
}

describe("next round when everybody is ready (1.6.0)", () => {
  it("the round starts only when every human is ready", () => {
    const { svc, cmd, tokens, endRound } = table(3);
    const round = roomOf(svc).state!.roundNumber;
    endRound();
    expect(svc.snapshot(tokens[0]).room!.nextRound).toMatchObject({ meReady: false, waiting: ["P0", "P1", "P2"] });
    cmd(tokens[0], { command: "readyNext" });
    cmd(tokens[1], { command: "readyNext" });
    expect(roomOf(svc).state!.phase).toBe("round_end");
    expect(svc.snapshot(tokens[0]).room!.nextRound).toMatchObject({ meReady: true, waiting: ["P2"] });
    cmd(tokens[2], { command: "readyNext" });
    expect(roomOf(svc).state!.phase).toBe("playing");
    expect(roomOf(svc).state!.roundNumber).toBe(round + 1);
    expect(roomOf(svc).members.some((m) => m.readyNext)).toBe(false);
    expect(() => cmd(tokens[0], { command: "readyNext" })).toThrow();
  });

  it("robots, players who left and stand-in seats count as ready", () => {
    const { svc, cmd, tokens, endRound } = table(3, 1);
    cmd(tokens[1], { command: "leave" });
    roomOf(svc).members.find((m) => m.slot === 2)!.standIn = true;
    endRound();
    expect(svc.snapshot(tokens[0]).room!.nextRound!.waiting).toEqual(["P0"]);
    cmd(tokens[0], { command: "readyNext" });
    expect(roomOf(svc).state!.phase).toBe("playing");
  });

  it("the old host-only nextRound action is refused", () => {
    const { svc, cmd, tokens, endRound } = table(2);
    endRound();
    expect(() => cmd(tokens[0], { command: "action", action: { type: "nextRound" } })).toThrow();
    expect(roomOf(svc).state!.phase).toBe("round_end");
  });

  it("the last player not ready leaves: the round starts (review 1.6.0)", () => {
    const { svc, cmd, tokens, endRound } = table(3);
    endRound();
    cmd(tokens[0], { command: "readyNext" });
    cmd(tokens[1], { command: "readyNext" });
    cmd(tokens[2], { command: "leave" });
    expect(roomOf(svc).state!.phase).toBe("playing");
  });
});
