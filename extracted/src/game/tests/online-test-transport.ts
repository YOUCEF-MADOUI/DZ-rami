/**
 * Test transport: replays the historical `post(body)` API of the removed
 * Next.js route on top of the real WebSocket hub, so the rule and seat
 * scenarios keep running unchanged. One fake socket per session token.
 */
import { OnlineService } from "../online/server";
import { MemoryPersistence } from "../online/store";
import { OnlineHub, type HubSocket } from "../online/hub";
import { PROTOCOL_VERSION, type ServerMessage } from "../online/wire";

class TestSocket implements HubSocket {
  sent: ServerMessage[] = [];
  token?: string;
  lastSerial?: number;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
}

export interface TestResponse {
  status: number;
  json(): Promise<Record<string, unknown>>;
}

// The clock reads Date.now() at call time so tests may move time forward.
const service = new OnlineService(new MemoryPersistence(), () => Date.now());
const sockets: TestSocket[] = [];
const byToken = new Map<string, TestSocket>();
const hub = new OnlineHub(service, () => sockets);
let n = 0;

const reply = (status: number, body: Record<string, unknown>): TestResponse => ({
  status,
  json: async () => body,
});

function hello(token?: string, identity?: string): TestSocket {
  const socket = new TestSocket();
  sockets.push(socket);
  hub.message(socket, JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, token, identity }));
  if (socket.token) byToken.set(socket.token, socket);
  return socket;
}

export async function post(body: Record<string, unknown>): Promise<TestResponse> {
  const { sessionToken, tokenTransport: _transport, ...command } = body;
  void _transport;
  const token = typeof sessionToken === "string" ? sessionToken : undefined;
  const identity = typeof body.playerIdentity === "string" ? body.playerIdentity : undefined;
  if (command.command === "session") {
    const socket = hello(token, identity);
    const welcome = socket.sent.find((m) => m.t === "welcome");
    if (!welcome || welcome.t !== "welcome") return reply(503, { error: "Serveur occupé." });
    return reply(200, { snapshot: welcome.snapshot, message: "", token: welcome.token });
  }
  let socket = token ? byToken.get(token) : undefined;
  if (!socket && token) {
    socket = hello(token, identity);
    if (socket.token !== token) socket = undefined;
  }
  if (!socket) return reply(401, { error: "Session expirée. Rechargez le menu.", code: "" });
  const id = `t${++n}`;
  hub.message(socket, JSON.stringify({ t: "req", id, body: command }));
  const res = socket.sent.find((m) => m.t === "res" && m.id === id);
  if (!res || res.t !== "res") return reply(500, { error: "Pas de réponse." });
  return res.ok
    ? reply(200, { snapshot: res.snapshot, message: res.message })
    : reply(res.status, { error: res.error, code: res.code });
}
