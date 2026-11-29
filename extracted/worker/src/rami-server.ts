import { DurableObject } from "cloudflare:workers";
import { OnlineService } from "../../src/game/online/server";
import { OnlineHub, type HubSocket } from "../../src/game/online/hub";
import { DoPersistence } from "./do-persistence";
import { AdBuffer, addDays, utcDay, type AdDay, type AdLedger } from "../../src/game/online/ad-ledger";
import type { Env } from "./index";

interface Attachment {
  token?: string;
  lastSerial?: number;
  ip?: string;
}

/**
 * The whole online multiplayer in one Durable Object. Sockets use the
 * hibernation API: their token and last pushed serial live in the socket
 * attachment, so they survive the object being evicted from memory.
 */
export class RamiServer extends DurableObject<Env> {
  private service!: OnlineService;
  private hub!: OnlineHub;
  private wrappers = new WeakMap<WebSocket, HubSocket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.service = new OnlineService(new DoPersistence(ctx.storage), () => Date.now());
      this.hub = new OnlineHub(this.service, () => ctx.getWebSockets().map((ws) => this.wrap(ws)), this.ledger);
    });
  }

  /**
   * Ad counter: one storage row per UTC day (`ads:YYYY-MM-DD`). Reports are
   * buffered in memory and written at most once a minute (a minute of counts
   * may be lost if the object is evicted meanwhile; acceptable for estimates).
   */
  private adBuffer = new AdBuffer(60_000);
  private ledger: AdLedger = {
    add: (platform, counts, adblock) => {
      this.adBuffer.add({ platform, counts, ...(adblock === undefined ? {} : { adblock }) }, Date.now());
      this.writeAds(false);
    },
  };

  private writeAds(force: boolean) {
    const due = this.adBuffer.takeIfDue(force ? Infinity : Date.now());
    if (!due) return;
    for (const [date, delta] of due) {
      const key = `ads:${date}`;
      this.ctx.storage.kv.put(key, addDays((this.ctx.storage.kv.get(key) as AdDay | undefined) ?? {}, delta));
    }
  }

  /** Last 90 days of the ad counter, newest first (buffered counts included). */
  private stats(): Response {
    const days: ({ date: string } & AdDay)[] = [];
    for (let i = 0; i < 90; i++) {
      const date = utcDay(Date.now() - i * 86_400_000);
      const stored = this.ctx.storage.kv.get(`ads:${date}`) as AdDay | undefined;
      const pending = this.adBuffer.pending(date);
      const day = stored && pending ? addDays(stored, pending) : stored ?? pending;
      if (day) days.push({ date, ...day });
    }
    return Response.json({ days }, { headers: { "Cache-Control": "no-store" } });
  }

  private wrap(ws: WebSocket): HubSocket {
    let wrapper = this.wrappers.get(ws);
    if (wrapper) return wrapper;
    const read = (): Attachment => (ws.deserializeAttachment() as Attachment | null) ?? {};
    const write = (patch: Attachment) => {
      try {
        ws.serializeAttachment({ ...read(), ...patch });
      } catch {
        // Socket already closed: nothing left to remember.
      }
    };
    wrapper = {
      send: (data) => ws.send(data),
      close: (code, reason) => ws.close(code, reason),
      get token() {
        return read().token;
      },
      set token(token) {
        write({ token });
      },
      get lastSerial() {
        return read().lastSerial;
      },
      set lastSerial(lastSerial) {
        write({ lastSerial });
      },
      get ip() {
        return read().ip;
      },
    };
    this.wrappers.set(ws, wrapper);
    return wrapper;
  }

  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === "/api/stats") return this.stats();
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    // Address of the client, for the per-address new-session limit.
    pair[1].serializeAttachment({ ip: request.headers.get("CF-Connecting-IP") ?? undefined });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") {
      ws.close(1003, "bad_message");
      return;
    }
    this.hub.message(this.wrap(ws), message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.hub.closed(this.wrap(ws));
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.hub.closed(this.wrap(ws));
  }
}
