// @vitest-environment node
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence, diffStore, storeFromEntries } from "../online/store";

const clock = () => 1_700_000_000_000;
const create = (svc: OnlineService, token: string, extra: Record<string, unknown> = {}) =>
  svc.command(token, {
    command: "create",
    requestId: "r1",
    name: "Ali",
    tableName: "T1",
    private: false,
    config: { playerCount: 2 },
    ...extra,
  });

describe("online persistence", () => {
  it("writes only changed entries", () => {
    const p = new MemoryPersistence();
    const svc = new OnlineService(p, clock);
    const a = svc.session().token;
    svc.session(); // a second player whose session must not be rewritten
    create(svc, a);
    const before = p.writes;
    svc.command(a, {
      command: "ready",
      requestId: "r2",
      ready: true,
      revision: svc.snapshot(a).room!.revision,
    });
    const changes = p.lastChanges!;
    expect(Object.keys(changes.put).filter((k) => k.startsWith("room:"))).toHaveLength(1);
    expect(Object.keys(changes.put).filter((k) => k.startsWith("session:"))).toHaveLength(1);
    expect(changes.remove).toEqual([]);
    expect(p.writes).toBe(before + 1);
  });

  it("reloads an identical service from entries", () => {
    const p = new MemoryPersistence();
    const svc = new OnlineService(p, clock);
    const a = svc.session().token;
    create(svc, a, { private: true, password: "motdepasse1" });
    const before = svc.snapshot(a);
    const again = new OnlineService(new MemoryPersistence(p.entries), clock);
    again.touch(a);
    expect(again.snapshot(a).room?.name).toBe("T1");
    expect(again.snapshot(a).room?.id).toBe(before.room?.id);
  });

  it("deleting a table removes its key", () => {
    const p = new MemoryPersistence();
    const svc = new OnlineService(p, clock);
    const a = svc.session().token;
    create(svc, a);
    const id = svc.snapshot(a).room!.id;
    expect(p.entries.has(`room:${id}`)).toBe(true);
    svc.command(a, { command: "close", requestId: "r3", revision: svc.snapshot(a).room!.revision });
    expect(p.lastChanges!.remove).toContain(`room:${id}`);
    expect(p.entries.has(`room:${id}`)).toBe(false);
  });

  it("diffStore and storeFromEntries round-trip", () => {
    const empty = { version: 1 as const, sequence: 0, sessions: {}, rooms: {} };
    const next = {
      version: 1 as const,
      sequence: 1,
      sessions: { abc: { name: "", expires: 5, requests: [] } },
      rooms: {},
    };
    const changes = diffStore(empty, next);
    expect(Object.keys(changes.put).sort()).toEqual(["meta", "session:abc"]);
    expect(storeFromEntries(Object.entries(changes.put))).toEqual(next);
    expect(storeFromEntries([])).toBeNull();
  });
});

describe("session cleanup", () => {
  it("forgets anonymous sessions idle for more than an hour", () => {
    let now = 1_700_000_000_000;
    const p = new MemoryPersistence();
    const svc = new OnlineService(p, () => now);
    for (let i = 0; i < 5; i++) svc.session();
    const kept = svc.session().token;
    svc.command(kept, { command: "create", requestId: "k", name: "Ali", tableName: "Reste", private: false, config: { playerCount: 2 } });
    now += 2 * 3600_000;
    svc.touch(kept);
    svc.session();
    const sessions = [...p.entries.keys()].filter((k) => k.startsWith("session:"));
    expect(sessions).toHaveLength(2); // the named player + the new one
  });
});
