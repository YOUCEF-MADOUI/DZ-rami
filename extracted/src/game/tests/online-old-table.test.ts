// @vitest-environment node
// 1.8.3: a player who left a started game keeps a reserved seat there. What
// happens to that old table must never throw him out of the table he is at now.
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

const MIN = 60_000;

function setup() {
  let now = 1_700_000_000_000;
  let n = 0;
  const svc = new OnlineService(new MemoryPersistence(), () => now);
  const ali = svc.session(undefined, "a".repeat(64)).token;
  const bob = svc.session(undefined, "b".repeat(64)).token;
  const watcher = svc.session(undefined, "c".repeat(64)).token;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  const room = (token: string) => svc.snapshot(token).room;
  /** Ali creates a table, Bob joins, the game starts. */
  const open = (tableName: string) => {
    cmd(ali, { command: "create", name: "Ali", tableName, private: false, allowReplacement: true, config: { playerCount: 2 } });
    const id = room(ali)!.id;
    cmd(bob, { command: "join", name: "Bob", tableId: id });
    cmd(ali, { command: "ready", ready: true });
    cmd(bob, { command: "ready", ready: true });
    cmd(ali, { command: "start" });
    return id;
  };
  /** The apps stay open; whoever has the turn draws when he can, which keeps his table active. */
  const wait = (minutes: number, act: () => void = () => {}) => {
    for (let m = 0; m < minutes; m += 5) {
      now += 5 * MIN;
      for (const t of [ali, bob, watcher]) svc.touch(t);
      act();
    }
  };
  return { svc, ali, bob, watcher, cmd, room, open, wait };
}

describe("an old table never touches players who moved on (1.8.3)", () => {
  it("closing the old table after one hour leaves them at the new one, without a notice", () => {
    const { svc, ali, bob, watcher, cmd, room, open, wait } = setup();
    const first = open("Ancienne");
    cmd(watcher, { command: "join", name: "Wis", tableId: first, asSpectator: true });
    cmd(ali, { command: "leave" });
    cmd(bob, { command: "leave" });
    wait(10);
    const second = open("Nouvelle");
    // A spectator coming and going is an action at the new table.
    const visitor = svc.session(undefined, "d".repeat(64)).token;
    let inside = false;
    // A notice is only sent for ten minutes: collect them along the way.
    const told = new Set<string>();
    wait(80, () => {
      cmd(visitor, inside ? { command: "stopWatching" } : { command: "join", name: "Zed", tableId: second, asSpectator: true });
      inside = !inside;
      for (const [name, t] of Object.entries({ ali, bob, watcher })) if (svc.snapshot(t).notice) told.add(name);
    });
    expect(svc.snapshot(ali).tables.some((t) => t.id === first)).toBe(false);
    expect(room(ali)?.id).toBe(second);
    expect(room(bob)?.id).toBe(second);
    // Whoever was still at the old table is released and told why.
    expect(room(watcher)).toBeNull();
    expect([...told]).toEqual(["watcher"]);
  });

  it("a spectator taking the old seat leaves its former owner at his new table", () => {
    const { ali, bob, watcher, cmd, room, open } = setup();
    const first = open("Ancienne");
    cmd(ali, { command: "leave" });
    cmd(bob, { command: "leave" });
    const second = open("Nouvelle");
    cmd(watcher, { command: "join", name: "Wis", tableId: first, asSpectator: true });
    cmd(watcher, { command: "replace", slot: 0 });
    cmd(watcher, { command: "leave" });
    cmd(watcher, { command: "join", name: "Wis", tableId: first });
    expect(room(watcher)?.id).toBe(first);
    expect(room(ali)?.id).toBe(second);
    expect(room(bob)?.id).toBe(second);
  });
});
