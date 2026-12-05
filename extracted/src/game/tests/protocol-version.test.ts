// @vitest-environment node
// 1.6.0: 1.5.x clients cannot press "Prêt" between rounds; the protocol goes up
// so they are sent to the update screen at the handshake (join and reconnect).
import { describe, it, expect } from "vitest";
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";
import { OnlineHub, type HubSocket } from "../online/hub";
import { PROTOCOL_VERSION, type ServerMessage } from "../online/wire";

describe("protocol version (1.6.0)", () => {
  it("a client on protocol 1 is told to update", () => {
    expect(PROTOCOL_VERSION).toBe(2);
    const sent: ServerMessage[] = [];
    let closed: number | null = null;
    const socket: HubSocket = { send: (d: string) => void sent.push(JSON.parse(d)), close: (code: number) => { closed = code; } };
    const hub = new OnlineHub(new OnlineService(new MemoryPersistence(), () => 1_700_000_000_000), () => [socket]);
    hub.message(socket, JSON.stringify({ t: "hello", v: 1 }));
    expect(sent.find((m) => m.t === "fatal")).toMatchObject({ code: "update_required" });
    expect(closed).toBe(4001);
  });
});
