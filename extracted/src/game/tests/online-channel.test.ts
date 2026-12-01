import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { OnlineChannel, OnlineRequestError, type ChannelStatus } from "../online/channel";
import { PROTOCOL_VERSION } from "../online/wire";
import type { OnlineSnapshot } from "../online/protocol";

class FakeSocket {
  static all: FakeSocket[] = [];
  sent: Record<string, unknown>[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000) {
    this.drop(code);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop(code = 1006) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code });
  }
  reqs() {
    return this.sent.filter((m) => m.t === "req") as { t: "req"; id: string; body: Record<string, unknown> }[];
  }
}
const latest = () => FakeSocket.all[FakeSocket.all.length - 1];
const tick = () => new Promise((r) => setTimeout(r, 5));
const snap = (serial: number): OnlineSnapshot =>
  ({ serial, name: "Ali", room: null, tables: [], retentionMinutes: 1440 }) as OnlineSnapshot;

let saved: string | null;
let statuses: ChannelStatus[];
let snaps: number[];
let channel: OnlineChannel;

function make(extra: Partial<ConstructorParameters<typeof OnlineChannel>[1]> = {}) {
  channel = new OnlineChannel("wss://rami.example.com/ws", {
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
    backoffMs: () => 0,
    heartbeatMs: 60_000,
    token: () => saved ?? undefined,
    saveToken: (t) => (saved = t),
    identity: () => "i".repeat(64),
    ...extra,
  });
  channel.onStatus((s) => statuses.push(s));
  channel.onSnapshot((s) => snaps.push(s.serial));
  channel.start();
  return channel;
}
function welcome(socket = latest(), serial = 1) {
  socket.open();
  socket.receive({ t: "welcome", token: "t".repeat(64), snapshot: snap(serial) });
}

beforeEach(() => {
  FakeSocket.all = [];
  saved = "s".repeat(64);
  statuses = [];
  snaps = [];
});
afterEach(() => channel?.close());

describe("OnlineChannel", () => {
  it("sends hello with stored token and identity", () => {
    make();
    latest().open();
    expect(latest().sent[0]).toEqual({ t: "hello", v: PROTOCOL_VERSION, token: "s".repeat(64), identity: "i".repeat(64) });
  });

  it("welcome stores the token, opens and emits the snapshot", () => {
    make();
    welcome();
    expect(saved).toBe("t".repeat(64));
    expect(statuses.at(-1)).toBe("open");
    expect(snaps).toEqual([1]);
  });

  it("resolves request on matching res and emits its snapshot", async () => {
    make();
    welcome();
    const p = channel.request({ command: "ready", ready: true });
    const id = latest().reqs()[0].id;
    latest().receive({ t: "res", id, ok: true, snapshot: snap(2), message: "ok" });
    await expect(p).resolves.toMatchObject({ message: "ok", snapshot: { serial: 2 } });
    expect(snaps).toEqual([1, 2]);
  });

  it("rejects ok:false as OnlineRequestError with status and code", async () => {
    make();
    welcome();
    const p = channel.request({ command: "start" });
    const id = latest().reqs()[0].id;
    latest().receive({ t: "res", id, ok: false, status: 409, code: "stale_revision", error: "Table modifiée." });
    const error = await p.catch((e) => e);
    expect(error).toBeInstanceOf(OnlineRequestError);
    expect(error.status).toBe(409);
    expect(error.code).toBe("stale_revision");
    expect(error.message).toContain("Table modifiée.");
  });

  it("uses the body requestId as the message id", () => {
    make();
    welcome();
    void channel.request({ command: "ready", requestId: "abc" }).catch(() => {});
    expect(latest().reqs()[0].id).toBe("abc");
  });

  it("reconnects and replays nothing", async () => {
    make();
    welcome();
    let resolved = 0;
    const p = channel.request({ command: "action", requestId: "r1" }).then((r) => {
      resolved++;
      return r;
    });
    const first = latest();
    expect(first.reqs()).toHaveLength(1);
    first.drop(1006);
    expect(statuses.at(-1)).toBe("reconnecting");
    await tick();
    const second = latest();
    expect(second).not.toBe(first);
    welcome(second, 3);
    expect(second.sent[0]).toMatchObject({ t: "hello", token: "t".repeat(64) });
    expect(second.reqs().map((r) => r.id)).toEqual(["r1"]);
    second.receive({ t: "res", id: "r1", ok: true, snapshot: snap(4), message: "Action déjà reçue." });
    second.receive({ t: "res", id: "r1", ok: true, snapshot: snap(4), message: "Action déjà reçue." });
    await p;
    await tick();
    expect(resolved).toBe(1);
  });

  it("maps 429/503 close codes to saturated", async () => {
    make();
    welcome();
    latest().drop(1013);
    expect(statuses.at(-1)).toBe("saturated");
    await tick();
    welcome(latest(), 2);
    expect(statuses.at(-1)).toBe("open");
    latest().drop(4290);
    expect(statuses.at(-1)).toBe("saturated");
  });

  it("repeated failed openings while online become saturated", async () => {
    make();
    for (let i = 0; i < 5; i++) {
      latest().drop(1006);
      await tick();
    }
    expect(statuses).toContain("saturated");
  });

  it("update_required stops reconnecting", async () => {
    make();
    latest().open();
    latest().receive({ t: "fatal", code: "update_required", error: "Mets à jour l'application." });
    latest().drop(4001);
    await tick();
    expect(statuses.at(-1)).toBe("update_required");
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("unauthorized forgets the token and reconnects fresh", async () => {
    make();
    welcome();
    latest().receive({ t: "fatal", code: "unauthorized", error: "Session expirée." });
    latest().drop(1008);
    await tick();
    expect(saved).toBeNull();
    latest().open();
    expect(latest().sent[0]).toMatchObject({ t: "hello" });
    expect((latest().sent[0] as { token?: string }).token).toBeUndefined();
  });

  it("times out a request with the historic message", async () => {
    make({ timeoutMs: 10 });
    welcome();
    const error = await channel.request({ command: "start" }).catch((e) => e);
    expect(error).toBeInstanceOf(OnlineRequestError);
    expect(error.message).toContain("Le serveur ne répond pas");
  });

  it("a timed-out request forces a reconnection (half-open socket)", async () => {
    make({ timeoutMs: 10 });
    welcome();
    const first = latest();
    await channel.request({ command: "start" }).catch(() => {});
    await tick();
    expect(first.readyState).toBe(3);
    expect(latest()).not.toBe(first);
    expect(statuses).toContain("reconnecting");
  });

  it("the device coming back online reconnects at once", () => {
    make({ backoffMs: () => 60_000 });
    welcome();
    latest().drop(1006);
    const count = FakeSocket.all.length;
    window.dispatchEvent(new Event("online"));
    expect(FakeSocket.all.length).toBe(count + 1);
  });

  it("a socket replaced by a newer one stops reconnecting", async () => {
    make();
    welcome();
    latest().drop(4000);
    await tick();
    expect(statuses.at(-1)).toBe("replaced");
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("close rejects pending requests and stops", async () => {
    make();
    welcome();
    const p = channel.request({ command: "start" });
    channel.close();
    await expect(p).rejects.toBeInstanceOf(OnlineRequestError);
    expect(statuses.at(-1)).toBe("closed");
    await tick();
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe("connection texts", () => {
  it("shows the saturated and update messages on screen", async () => {
    const { STATUS_TEXT } = await import("../hooks/useOnlineConnection");
    expect(STATUS_TEXT.saturated.error).toBe("Serveur saturé, réessaie plus tard.");
    expect(STATUS_TEXT.update_required.error).toBe("Mets à jour l'application.");
    expect(STATUS_TEXT.open.connected).toBe(true);
    expect(STATUS_TEXT.replaced.connected).toBe(false);
  });
});

describe("voice signalling over the channel", () => {
  it("delivers rtc messages to listeners and sends rtc requests", () => {
    make();
    welcome();
    const got: [string, unknown][] = [];
    const off = channel.onRtc((from, data) => got.push([from, data]));
    latest().receive({ t: "rtc", from: "player-2", data: { sdp: { type: "offer", sdp: "x" } } });
    expect(got).toEqual([["player-2", { sdp: { type: "offer", sdp: "x" } }]]);
    off();
    latest().receive({ t: "rtc", from: "player-2", data: {} });
    expect(got).toHaveLength(1);
    channel.sendRtc("player-2", { candidate: { candidate: "c" } });
    const sent = latest().reqs().at(-1)!;
    expect(sent.body).toMatchObject({ command: "rtc", to: "player-2", data: { candidate: { candidate: "c" } } });
  });
});

