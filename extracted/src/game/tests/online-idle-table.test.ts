// @vitest-environment node
// 1.8.1: a table where nobody acts for one hour is closed, even if its players
// keep the app open; they get a notice saying why.
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";

const MIN = 60_000;

function setup() {
  let now = 1_700_000_000_000;
  const clock = { now: () => now, advance: (ms: number) => { now += ms; } };
  const svc = new OnlineService(new MemoryPersistence(), clock.now);
  const host = svc.session().token;
  const guest = svc.session().token;
  let n = 0;
  const cmd = (token: string, body: Record<string, unknown>) =>
    svc.command(token, { requestId: `r${++n}`, revision: svc.snapshot(token).room?.revision, ...body });
  cmd(host, { command: "create", name: "Ali", tableName: "T", private: false, config: { playerCount: 3 } });
  cmd(guest, { command: "join", name: "Bob", tableId: svc.snapshot(host).room!.id });
  /** Both players keep the app open (heartbeat every 5 minutes) for `minutes`. */
  const idle = (minutes: number) => {
    for (let m = 0; m < minutes; m += 5) {
      clock.advance(5 * MIN);
      svc.touch(host);
      svc.touch(guest);
    }
  };
  return { svc, host, guest, cmd, idle };
}

describe("idle tables (1.8.1)", () => {
  it("closes a table after one hour without any action, with a notice", () => {
    const { svc, host, guest, idle } = setup();
    idle(55);
    expect(svc.snapshot(host).room).not.toBeNull();
    idle(10);
    const snap = svc.snapshot(host);
    expect(snap.room).toBeNull();
    expect(snap.tables).toHaveLength(0);
    expect(snap.notice?.text).toMatch(/1 heure/);
    expect(svc.snapshot(guest).notice?.text).toMatch(/1 heure/);
  });

  it("an action restarts the hour", () => {
    const { svc, host, guest, cmd, idle } = setup();
    idle(50);
    cmd(guest, { command: "ready", ready: true });
    idle(30);
    expect(svc.snapshot(host).room).not.toBeNull();
    expect(svc.snapshot(host).notice).toBeUndefined();
  });
});
