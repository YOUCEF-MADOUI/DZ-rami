/**
 * Translates WebSocket messages into OnlineService calls and pushes each
 * connection its own private snapshot. Platform-neutral: the Durable Object
 * (and later the LAN host) only provide the sockets.
 */
import { OnlineError } from "./errors";
import { parseAdReport, type AdLedger } from "./ad-ledger";
import { TOKEN_PATTERN } from "./protocol";
import type { OnlineService } from "./server";
import {
  CLOSE_REPLACED,
  CLOSE_SATURATED,
  CLOSE_UPDATE_REQUIRED,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  type FatalCode,
  type ServerMessage,
} from "./wire";

export interface HubSocket {
  send(data: string): void;
  close(code: number, reason: string): void;
  /** Set after a successful hello. */
  token?: string;
  /** Serial of the last snapshot sent to this socket. */
  lastSerial?: number;
  /** Client address (CF-Connecting-IP), for per-address limits. */
  ip?: string;
}

const MAX_SOCKETS_PER_TOKEN = 4;
/** New sessions per address per minute (generous: many phones share one carrier address). */
const NEW_SESSIONS_PER_IP = 30;
const SATURATED_TEXT = "Serveur saturé, réessaie plus tard.";
/** Ad reports accepted per minute for the whole server (one per device every 5 min: ~600 devices). */
const ADS_PER_MINUTE = 120;
/** Voice signalling messages per session per minute, and their maximum size. */
const RTC_PER_MINUTE = 120;
const MAX_RTC_BYTES = 8192;
const encoder = new TextEncoder();
const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

export class OnlineHub {
  constructor(
    private service: OnlineService,
    private sockets: () => Iterable<HubSocket>,
    /** Where ad reports go (the Durable Object storage); none in pure rule tests. */
    private ledger?: AdLedger,
    /** `afterCommand`: 1.5.0, lets the host schedule robot turns (Durable Object alarm). */
    private options: { adsPerMinute?: number; afterCommand?: () => void } = {},
  ) {}

  /** Last ad batch recorded per session: a resent batch (lost reply) counts once. */
  private adBatches = new Map<string, string>();

  private send(socket: HubSocket, message: ServerMessage) {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // The socket is gone; its close event will follow.
    }
  }

  private fatal(socket: HubSocket, code: FatalCode, error: string, close = 1008) {
    this.send(socket, { t: "fatal", code, error });
    socket.close(close, code);
  }

  message(socket: HubSocket, raw: string): void {
    if (raw.length > MAX_MESSAGE_BYTES || encoder.encode(raw).length > MAX_MESSAGE_BYTES)
      return this.fatal(socket, "too_large", "Message trop volumineux.", 1009);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return this.fatal(socket, "bad_message", "Message invalide.");
    }
    if (!isRecord(parsed)) return this.fatal(socket, "bad_message", "Message invalide.");
    if (parsed.t === "hello") {
      if (socket.token) return this.fatal(socket, "bad_message", "Message invalide.");
      return this.hello(socket, parsed);
    }
    if (parsed.t !== "req" || !socket.token || typeof parsed.id !== "string" || parsed.id.length > 100 || !isRecord(parsed.body))
      return this.fatal(socket, "bad_message", "Message invalide.");
    const before = this.service.serial;
    this.request(socket, socket.token, parsed.id, parsed.body);
    // Heartbeats and refused commands change nothing: no push at all.
    if (this.service.serial !== before) this.broadcast();
  }

  private hello(socket: HubSocket, input: Record<string, unknown>) {
    if (input.v !== PROTOCOL_VERSION)
      return this.fatal(socket, "update_required", "Mets à jour l'application.", CLOSE_UPDATE_REQUIRED);
    const token = typeof input.token === "string" && TOKEN_PATTERN.test(input.token) ? input.token : undefined;
    const identity =
      typeof input.identity === "string" && TOKEN_PATTERN.test(input.identity) ? input.identity : undefined;
    const before = this.service.serial;
    try {
      if (!token && socket.ip) this.service.rate(`new-session-ip:${socket.ip}`, NEW_SESSIONS_PER_IP);
      const session = this.service.session(token, identity);
      // Newest wins: sockets left behind by a dropped network must never lock
      // their owner out, so the oldest ones make room.
      const same = [...this.sockets()].filter((other) => other !== socket && other.token === session.token);
      for (const old of same.slice(0, Math.max(0, same.length - (MAX_SOCKETS_PER_TOKEN - 1)))) {
        old.token = undefined;
        old.close(CLOSE_REPLACED, "replaced");
      }
      this.service.touch(session.token);
      const snapshot = this.service.snapshot(session.token);
      socket.token = session.token;
      socket.lastSerial = snapshot.serial;
      this.send(socket, { t: "welcome", token: session.token, snapshot });
    } catch (error) {
      // Rate limit or full server: the client shows "Serveur saturé".
      socket.close(CLOSE_SATURATED, error instanceof OnlineError ? error.message : "Serveur indisponible.");
      return;
    }
    if (this.service.serial !== before) this.broadcast();
  }

  private request(socket: HubSocket, token: string, id: string, body: Record<string, unknown>) {
    try {
      let reply: { snapshot: ReturnType<OnlineService["snapshot"]>; message: string };
      if (body.command === "heartbeat") {
        this.service.rate(`heartbeat:${token}`, 60);
        this.service.touch(token);
        reply = { snapshot: this.service.snapshot(token), message: "" };
      } else if (body.command === "rtc") {
        // Voice signalling: relayed to one player of the same table only;
        // nothing stored, the serial never changes.
        this.service.rate(`rtc:${token}`, RTC_PER_MINUTE);
        const seat = this.service.seatOf(token);
        const to = typeof body.to === "string" ? body.to : "";
        if (!seat || to === seat.playerId || !seat.players.includes(to))
          throw new OnlineError("Voix réservée aux joueurs de la même table.", 403);
        if (JSON.stringify(body.data ?? null).length > MAX_RTC_BYTES) throw new OnlineError("Message vocal trop volumineux.", 400);
        for (const other of this.sockets()) {
          if (!other.token || other === socket) continue;
          const target = this.service.seatOf(other.token);
          if (target && target.roomId === seat.roomId && target.playerId === to)
            this.send(other, { t: "rtc", from: seat.playerId, data: body.data ?? null });
        }
        reply = { snapshot: this.service.snapshot(token), message: "" };
      } else if (body.command === "ads") {
        // Ad counter: outside the game rules, never changes the serial.
        this.service.rate(`ads:${token}`, 1);
        this.service.rate("ads-global", this.options.adsPerMinute ?? ADS_PER_MINUTE);
        const report = parseAdReport(body);
        if (!report) throw new OnlineError("Rapport invalide.", 400);
        const empty = !report.counts.banner && !report.counts.interstitial && report.adblock === undefined;
        const replay = report.batch !== undefined && this.adBatches.get(token) === report.batch;
        if (!empty && !replay) {
          this.ledger?.add(report.platform, report.counts, report.adblock);
          if (report.batch !== undefined) {
            if (this.adBatches.size > 10000) this.adBatches.clear();
            this.adBatches.set(token, report.batch);
          }
        }
        reply = { snapshot: this.service.snapshot(token), message: "" };
      } else {
        reply = this.service.command(token, {
          ...body,
          requestId: typeof body.requestId === "string" ? body.requestId : id,
        });
      }
      socket.lastSerial = reply.snapshot.serial;
      this.send(socket, { t: "res", id, ok: true, snapshot: reply.snapshot, message: reply.message });
      this.options.afterCommand?.();
    } catch (error) {
      if (error instanceof OnlineError) {
        this.send(socket, { t: "res", id, ok: false, status: error.status, code: error.code, error: error.message });
        if (error.status === 401) this.fatal(socket, "unauthorized", error.message);
      } else {
        // Not a rule refusal: the storage refused the write (daily quota) or
        // the platform failed. State was not changed (save throws first).
        this.send(socket, { t: "res", id, ok: false, status: 503, code: "saturated", error: SATURATED_TEXT });
      }
    }
  }

  closed(socket: HubSocket): void {
    // Nothing to persist: presence simply expires like with the HTTP heartbeat.
    socket.token = undefined;
  }

  /** 1.5.0 stats: open connections that joined with a session. */
  online(): number {
    let n = 0;
    for (const socket of this.sockets()) if (socket.token) n++;
    return n;
  }

  /** Sends every authenticated socket its own snapshot when something changed. */
  broadcast(): void {
    const serial = this.service.serial;
    for (const socket of this.sockets()) {
      if (!socket.token || serial <= (socket.lastSerial ?? -1)) continue;
      try {
        const snapshot = this.service.snapshot(socket.token);
        if (snapshot.serial <= (socket.lastSerial ?? -1)) continue;
        socket.lastSerial = snapshot.serial;
        this.send(socket, { t: "snap", snapshot });
      } catch (error) {
        if (error instanceof OnlineError && error.status === 401)
          this.fatal(socket, "unauthorized", error.message);
      }
    }
  }
}
