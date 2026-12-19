// @vitest-environment node
// 1.8.5: the server tells the player who threw the chopped card, and only him.
import { describe, expect, it } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

describe("CHOP malus shown to its player (1.8.5)", () => {
  it("appears for the thrower after an opening CHOP, for nobody else, and leaves if it is cancelled", () => {
    const svc = new OnlineService(new MemoryPersistence(), () => 1_700_000_000_000);
    let n = 0;
    const tokens = [svc.session().token, svc.session().token, svc.session().token];
    const room = (t: string) => svc.snapshot(t).room!;
    const cmd = (t: string, body: Record<string, unknown>) => svc.command(t, { requestId: `r${++n}`, revision: svc.snapshot(t).room?.revision, ...body });
    cmd(tokens[0], { command: "create", name: "A", tableName: "T", private: false, config: { playerCount: 2, malusChopOuverture: 50 }, allowReplacement: true });
    const id = room(tokens[0]).id;
    cmd(tokens[1], { command: "join", name: "B", tableId: id });
    for (const t of tokens.slice(0, 2)) cmd(t, { command: "ready", ready: true });
    cmd(tokens[0], { command: "start" });
    cmd(tokens[2], { command: "join", name: "W", tableId: id, asSpectator: true });
    const starter = tokens.slice(0, 2).find((t) => room(t).viewerId === room(t).game!.currentPlayerId)!;
    const other = tokens.slice(0, 2).find((t) => t !== starter)!;
    const malus = () => [starter, other, tokens[2]].map((t) => room(t).game!.myChopMalus);
    cmd(starter, { command: "action", action: { type: "discard", cardId: room(starter).game!.localHand.find((c) => !c.isJoker)!.id, faceDown: false } });
    expect(malus()).toEqual([0, 0, 0]);
    cmd(other, { command: "action", action: { type: "chop" } });
    expect(malus()).toEqual([50, 0, 0]);
    cmd(other, { command: "action", action: { type: "cancelChop" } });
    expect(malus()).toEqual([0, 0, 0]);
  });
});
