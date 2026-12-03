// @vitest-environment node
// 1.5.0: a table whose human players are all gone for 5 minutes is deleted.
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

const MIN = 60_000;

function startedTable() {
  let now = 1_700_000_000_000;
  const clock = { now: () => now, advance: (ms: number) => { now += ms; } };
  const persistence = new MemoryPersistence();
  const svc = new OnlineService(persistence, clock.now);
  const a = svc.session().token;
  const b = svc.session().token;
  const watcher = svc.session().token;
  svc.command(a, { command: "create", requestId: "c", name: "Ali", tableName: "Dead", private: false, config: { playerCount: 2 } });
  const id = svc.snapshot(a).room!.id;
  svc.command(b, { command: "join", requestId: "j", name: "Bob", tableId: id });
  svc.command(a, { command: "ready", requestId: "ra", ready: true, revision: svc.snapshot(a).room!.revision });
  svc.command(b, { command: "ready", requestId: "rb", ready: true, revision: svc.snapshot(b).room!.revision });
  svc.command(a, { command: "start", requestId: "s", revision: svc.snapshot(a).room!.revision });
  expect(svc.snapshot(a).room!.game).toBeTruthy();
  return { svc, a, b, watcher, id, clock, persistence };
}

// The watcher's snapshot runs the sweep; the lobby list hides idle tables, so read the store.
const listed = (svc: OnlineService, token: string, id: string) => {
  svc.snapshot(token);
  return id in (svc as unknown as { data: { rooms: Record<string, unknown> } }).data.rooms;
};

describe("dead tables", () => {
  it("keeps a started table whose players were seen less than 5 minutes ago", () => {
    const { svc, watcher, id, clock } = startedTable();
    clock.advance(5 * MIN - 1000);
    expect(listed(svc, watcher, id)).toBe(true);
  });

  it("deletes a started table once every human has been away for 5 minutes", () => {
    const { svc, a, watcher, id, clock } = startedTable();
    clock.advance(5 * MIN + 1);
    expect(listed(svc, watcher, id)).toBe(false);
    expect(svc.snapshot(a).room).toBeNull();
  });

  it("keeps the table while one human is still there", () => {
    const { svc, a, watcher, id, clock } = startedTable();
    clock.advance(3 * MIN);
    svc.touch(a); // heartbeat
    clock.advance(3 * MIN);
    expect(listed(svc, watcher, id)).toBe(true);
  });

  it("gives players 5 minutes to come back after a server restart", () => {
    const { a, id, clock, persistence } = startedTable();
    clock.advance(10_000);
    // A fresh process: nobody has been seen yet in memory.
    const restarted = new OnlineService(persistence, clock.now);
    expect(restarted.snapshot(a).room?.id).toBe(id);
  });
});
