/**
 * Real-time WebSocket channel to the online server: hello/welcome handshake,
 * automatic reconnection, requests correlated by id and pushed snapshots.
 * A request is resent with the SAME id after a reconnection; the server
 * dedupes it, so an action is never applied twice.
 */
import type { OnlineSnapshot } from "./protocol";
import type { SocialNotice } from "./social-types";
import {
  CLOSE_REPLACED,
  CLOSE_SATURATED,
  CLOSE_UPDATE_REQUIRED,
  PROTOCOL_VERSION,
  type ServerMessage,
} from "./wire";

export class OnlineRequestError extends Error {
  constructor(
    message: string,
    public status = 0,
    /** Exact request that failed — shown in the on-screen diagnostic. */
    public method = "WS",
    public path = "/ws",
    /** Server-provided reason code (e.g. stale_revision, table_full). */
    public code = "",
  ) {
    super(message);
  }
}

export interface OnlineReply {
  snapshot: OnlineSnapshot;
  message?: string;
  /** 1.7.0: social replies carry the player's social view. */
  data?: unknown;
}

export type ChannelStatus =
  | "connecting"
  | "open"
  | "reconnecting"
  | "saturated"
  | "update_required"
  /** Another tab or device with the same session took over. */
  | "replaced"
  | "closed";

export interface ChannelOptions {
  WebSocketImpl?: typeof WebSocket;
  backoffMs?: (attempt: number) => number;
  timeoutMs?: number;
  heartbeatMs?: number;
  token?: () => string | undefined;
  saveToken?: (token: string | null) => void;
  identity?: () => string | undefined;
  /** 1.7.0: what the app is doing, sent with each heartbeat (presence for friends). */
  activity?: () => string | undefined;
}

interface Pending {
  id: string;
  body: Record<string, unknown>;
  resolve: (reply: OnlineReply) => void;
  reject: (error: OnlineRequestError) => void;
  timer: ReturnType<typeof setTimeout>;
}

const TIMEOUT_MESSAGE =
  "Le serveur ne répond pas dans le délai de 10 secondes. Réessayez la connexion.";
/** Opening failures in a row, while the device says it is online, that mean "saturated". */
const SATURATION_ATTEMPTS = 5;
const defaultBackoff = (attempt: number) => Math.min(10000, 1000 * 2 ** (attempt - 1));

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export class OnlineChannel {
  private socket: WebSocket | null = null;
  private pending = new Map<string, Pending>();
  private snapshotListeners = new Set<(s: OnlineSnapshot) => void>();
  private rtcListeners = new Set<(from: string, data: unknown) => void>();
  private socialListeners = new Set<(notice: SocialNotice) => void>();
  private statusListeners = new Set<(s: ChannelStatus) => void>();
  private status: ChannelStatus = "connecting";
  private latest: OnlineSnapshot | null = null;
  private attempt = 0;
  private welcomed = false;
  private stopped = false;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private url: string,
    private opts: ChannelOptions = {},
  ) {}

  start(): void {
    this.stopped = false;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
      document.addEventListener("visibilitychange", this.onVisible);
    }
    this.connect();
  }

  /** Network is back: do not wait for the back-off. */
  private onOnline = () => {
    if (this.stopped || this.socket) return;
    clearTimeout(this.retry);
    this.connect();
  };

  /** Back from background: prove the socket is alive (a timeout reconnects). */
  private onVisible = () => {
    if (document.visibilityState === "visible" && this.welcomed)
      this.request(this.beat()).catch(() => {});
  };

  private beat(): Record<string, unknown> {
    const activity = this.opts.activity?.();
    return activity ? { command: "heartbeat", activity } : { command: "heartbeat" };
  }

  private removeListeners() {
    if (typeof window === "undefined") return;
    window.removeEventListener("online", this.onOnline);
    document.removeEventListener("visibilitychange", this.onVisible);
  }

  /**
   * No answer in time on an open socket: the connection is probably half-open
   * (mobile network lost without a close). Drop it and reconnect.
   */
  private forceReconnect() {
    const socket = this.socket;
    if (!socket || !this.welcomed || this.stopped) return;
    this.socket = null;
    this.welcomed = false;
    this.stopHeartbeat();
    try {
      socket.close();
    } catch {
      // already gone
    }
    this.scheduleReconnect(1006);
  }

  currentStatus(): ChannelStatus {
    return this.status;
  }

  /** Latest snapshot received, so a screen that subscribes late starts filled. */
  lastSnapshot(): OnlineSnapshot | null {
    return this.latest;
  }

  /** Voice signalling relayed by the server from a player of the same table. */
  /** 1.7.0: friend requests, invitations… addressed to this player. */
  onSocial(cb: (notice: SocialNotice) => void): () => void {
    this.socialListeners.add(cb);
    return () => this.socialListeners.delete(cb);
  }

  onRtc(cb: (from: string, data: unknown) => void): () => void {
    this.rtcListeners.add(cb);
    return () => this.rtcListeners.delete(cb);
  }

  /** Sends voice signalling to one player of the same table (never stored). */
  sendRtc(to: string, data: unknown): void {
    this.request({ command: "rtc", to, data }).catch(() => {});
  }

  onSnapshot(cb: (s: OnlineSnapshot) => void): () => void {
    this.snapshotListeners.add(cb);
    return () => this.snapshotListeners.delete(cb);
  }

  onStatus(cb: (s: ChannelStatus) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  request(body: Record<string, unknown>): Promise<OnlineReply> {
    if (this.stopped)
      return Promise.reject(new OnlineRequestError("Connexion au serveur fermée."));
    const id = typeof body.requestId === "string" && body.requestId ? body.requestId : randomId();
    return new Promise<OnlineReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new OnlineRequestError(TIMEOUT_MESSAGE));
        this.forceReconnect();
      }, this.opts.timeoutMs ?? 12000);
      this.pending.set(id, { id, body, resolve, reject, timer });
      if (this.welcomed) this.sendReq(id, body);
    });
  }

  close(): void {
    this.stopped = true;
    this.removeListeners();
    clearTimeout(this.retry);
    this.stopHeartbeat();
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new OnlineRequestError("Connexion au serveur fermée."));
    }
    this.pending.clear();
    const socket = this.socket;
    this.socket = null;
    try {
      socket?.close(1000, "closed");
    } catch {
      // already closed
    }
    this.setStatus("closed");
  }

  private setStatus(status: ChannelStatus) {
    this.status = status;
    for (const cb of this.statusListeners) cb(status);
  }

  private emit(snapshot: OnlineSnapshot) {
    this.latest = snapshot;
    for (const cb of this.snapshotListeners) cb(snapshot);
  }

  private sendReq(id: string, body: Record<string, unknown>) {
    try {
      this.socket?.send(JSON.stringify({ t: "req", id, body }));
    } catch {
      // Resent after the next welcome.
    }
  }

  private stopHeartbeat() {
    clearInterval(this.heartbeat);
    this.heartbeat = undefined;
  }

  private connect() {
    if (this.stopped) return;
    const Impl = this.opts.WebSocketImpl ?? WebSocket;
    let socket: WebSocket;
    try {
      socket = new Impl(this.url);
    } catch {
      this.scheduleReconnect(1006);
      return;
    }
    this.socket = socket;
    this.welcomed = false;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      socket.send(
        JSON.stringify({
          t: "hello",
          v: PROTOCOL_VERSION,
          token: this.opts.token?.(),
          identity: this.opts.identity?.(),
        }),
      );
    };
    socket.onmessage = (event: MessageEvent) => {
      if (this.socket !== socket) return;
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      this.handle(message);
    };
    socket.onclose = (event: CloseEvent) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.welcomed = false;
      this.stopHeartbeat();
      this.scheduleReconnect(event.code);
    };
    socket.onerror = () => {
      // A close event always follows.
    };
  }

  private handle(message: ServerMessage) {
    if (message.t === "welcome") {
      this.opts.saveToken?.(message.token);
      this.welcomed = true;
      this.attempt = 0;
      this.setStatus("open");
      this.emit(message.snapshot);
      for (const p of this.pending.values()) this.sendReq(p.id, p.body);
      this.stopHeartbeat();
      this.heartbeat = setInterval(() => {
        this.request(this.beat()).catch(() => {});
      }, this.opts.heartbeatMs ?? 5000);
    } else if (message.t === "res") {
      const p = this.pending.get(message.id);
      if (!p) return;
      this.pending.delete(message.id);
      clearTimeout(p.timer);
      if (message.ok) {
        this.emit(message.snapshot);
        p.resolve({ snapshot: message.snapshot, message: message.message, ...(message.data !== undefined ? { data: message.data } : {}) });
      } else {
        p.reject(new OnlineRequestError(message.error, message.status, "WS", "/ws", message.code));
      }
    } else if (message.t === "social") {
      for (const cb of this.socialListeners) cb(message.notice);
    } else if (message.t === "rtc") {
      for (const cb of this.rtcListeners) cb(message.from, message.data);
    } else if (message.t === "snap") {
      this.emit(message.snapshot);
    } else if (message.t === "fatal") {
      if (message.code === "update_required") {
        this.stopped = true;
        this.setStatus("update_required");
      } else if (message.code === "unauthorized") {
        // Expired session: start over with a fresh one.
        this.opts.saveToken?.(null);
      }
    }
  }

  private scheduleReconnect(code: number) {
    if (this.stopped) return;
    if (code === CLOSE_UPDATE_REQUIRED) {
      this.stopped = true;
      this.setStatus("update_required");
      return;
    }
    if (code === CLOSE_REPLACED) {
      // Reconnecting would in turn kick the newer connection: stop here.
      this.stopped = true;
      this.removeListeners();
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new OnlineRequestError("Session ouverte sur un autre onglet ou appareil."));
      }
      this.pending.clear();
      this.setStatus("replaced");
      return;
    }
    this.attempt++;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const saturated =
      code === 1013 || code === CLOSE_SATURATED || (!offline && this.attempt >= SATURATION_ATTEMPTS);
    this.setStatus(saturated ? "saturated" : "reconnecting");
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), (this.opts.backoffMs ?? defaultBackoff)(this.attempt));
  }
}

let active: OnlineChannel | null = null;
export function activeChannel(): OnlineChannel | null {
  return active;
}
export function setActiveChannel(channel: OnlineChannel | null): void {
  active = channel;
}
