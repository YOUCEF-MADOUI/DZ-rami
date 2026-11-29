import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ChannelStatus, OnlineChannel } from "../online/channel";
import type { OnlineSnapshot } from "../online/protocol";
import { getAppChannel, resetAppChannel, setAppChannelFactory } from "../online/app-channel";
import { useOnlineGate } from "../hooks/useOnlineGate";
import { useOnlineConnection } from "../hooks/useOnlineConnection";

/** Minimal stand-in for OnlineChannel: records lifecycle calls, lets the test drive status. */
class StubChannel {
  starts = 0;
  closes = 0;
  status: ChannelStatus = "connecting";
  snapshot: OnlineSnapshot | null = null;
  private statusCbs = new Set<(s: ChannelStatus) => void>();
  private snapCbs = new Set<(s: OnlineSnapshot) => void>();
  start() {
    this.starts++;
  }
  close() {
    this.closes++;
    this.setStatus("closed");
  }
  currentStatus() {
    return this.status;
  }
  lastSnapshot() {
    return this.snapshot;
  }
  onStatus(cb: (s: ChannelStatus) => void) {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }
  onSnapshot(cb: (s: OnlineSnapshot) => void) {
    this.snapCbs.add(cb);
    return () => this.snapCbs.delete(cb);
  }
  emit(s: OnlineSnapshot) {
    this.snapshot = s;
    for (const cb of this.snapCbs) cb(s);
  }
  setStatus(s: ChannelStatus) {
    this.status = s;
    for (const cb of this.statusCbs) cb(s);
  }
}

let made: StubChannel[];
let root: Root | null = null;
let host: HTMLElement;

beforeEach(() => {
  made = [];
  setAppChannelFactory(() => {
    const c = new StubChannel();
    made.push(c);
    return c as unknown as OnlineChannel;
  });
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  setAppChannelFactory(null);
});

describe("app channel", () => {
  it("getAppChannel returns the same started channel", () => {
    const a = getAppChannel();
    const b = getAppChannel();
    expect(b).toBe(a);
    expect(made).toHaveLength(1);
    expect(made[0].starts).toBe(1);
  });

  it("retry replaces the channel", () => {
    const old = getAppChannel();
    const fresh = resetAppChannel();
    expect(fresh).not.toBe(old);
    expect(getAppChannel()).toBe(fresh);
    expect(made[0].closes).toBe(1);
    expect(made[1].starts).toBe(1);
  });
});

describe("useOnlineGate", () => {
  it("reflects status changes", () => {
    const seen: boolean[] = [];
    function Probe() {
      const gate = useOnlineGate();
      seen.push(gate.online);
      return null;
    }
    act(() => {
      root = createRoot(host);
      root.render(createElement(Probe));
    });
    expect(seen.at(-1)).toBe(false);
    act(() => made[0].setStatus("open"));
    expect(seen.at(-1)).toBe(true);
  });
});

describe("useOnlineConnection on the shared channel", () => {
  it("replays the last snapshot and does not close the channel on unmount", () => {
    getAppChannel();
    made[0].status = "open";
    made[0].snapshot = { serial: 7, name: "Ali", room: null, tables: [], retentionMinutes: 1440 } as unknown as OnlineSnapshot;
    const accepted: number[] = [];
    const names: string[] = [];
    function Probe() {
      const c = useOnlineConnection(
        (s) => accepted.push(s.serial),
        (n) => names.push(n),
      );
      return createElement("span", null, c.connected ? "on" : "off");
    }
    act(() => {
      root = createRoot(host);
      root.render(createElement(Probe));
    });
    expect(accepted).toEqual([7]);
    expect(names).toEqual(["Ali"]);
    expect(host.textContent).toBe("on");
    act(() => root!.unmount());
    root = null;
    expect(made[0].closes).toBe(0);
  });
});

describe('useOnlineConnection after a channel reset', () => {
  it('follows the new channel created by "Réessayer"', () => {
    getAppChannel();
    const accepted: number[] = [];
    function Probe() {
      useOnlineConnection(s => accepted.push(s.serial), () => {});
      return null;
    }
    act(() => {
      root = createRoot(host);
      root.render(createElement(Probe));
    });
    act(() => { resetAppChannel(); });
    act(() => made[1].emit({ serial: 9, name: 'Ali', room: null, tables: [], retentionMinutes: 1440 } as unknown as OnlineSnapshot));
    expect(accepted).toContain(9);
  });
});
