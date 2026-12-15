/**
 * Translates WebSocket messages into OnlineService calls and pushes each
 * connection its own private snapshot. Platform-neutral: the Durable Object
 * (and later the LAN host) only provide the sockets.
 */
import { OnlineError } from "./errors";
import { parseAdReport, type AdLedger } from "./ad-ledger";
import type { VisitPlatform } from "../stats/visits";
import { parseGameCounts, type GameCounts } from "../stats/game-ledger";
import { TOKEN_PATTERN } from "./protocol";
import type { OnlineService } from "./server";
import type { Profile, SocialEvent, SocialService } from "./social";
import type { Activity, PresenceState, SocialNotice } from "./social-types";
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
  /** 1.8.2: ISO country (Cloudflare) and app or site (from the Origin), for the owner's player list. */
  country?: string;
  platform?: VisitPlatform;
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
/** 1.7.0: social commands per session per minute, and invitations per minute. */
const SOCIAL_PER_MINUTE = 40;
const SOCIAL_READS_PER_MINUTE = 30;
const INVITES_PER_MINUTE = 10;
/** 1.8.0: photo reads per session per minute (friends list thumbnails). */
const PHOTOS_PER_MINUTE = 60;
/** 1.8.0: chat messages per session per minute. */
const CHAT_PER_MINUTE = 10;
const SOCIAL_COMMANDS = new Set([
  "social",
  "setPseudo",
  "setAcceptsInvites",
  "friendRequest",
  "friendRequestId",
  "suggestTag",
  "setAvatar",
  "setPhoto",
  "clearPhoto",
  "photo",
  "chatSend",
  "chatRead",
  "block",
  "unblock",
  "report",
  "friendAnswer",
  "friendCancel",
  "friendRemove",
  "invite",
  "inviteAnswer",
  "pushRegister",
  "pushUnregister",
]);
const ACTIVITIES: readonly Activity[] = ["menu", "solo", "local"];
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
    private options: {
      adsPerMinute?: number;
      afterCommand?: () => void;
      /** 1.7.0: pseudo, friends, invitations. */
      social?: SocialService;
      /** 1.7.0: notification for a player with no open connection (Durable Object sender). */
      notify?: (profile: Profile, event: SocialEvent) => void;
      /** 1.7.0 stats: players connected after each new connection. */
      onOnline?: (count: number) => void;
      /** 1.7.0 stats: game counters sent by the apps (solo, same device). */
      games?: (counts: GameCounts) => void;
    } = {},
  ) {}

  /** 1.7.0: what each session's app is doing (heartbeat), memory only. */
  private activity = new Map<string, Activity>();

  /** Profile id -> sockets, and the best presence state of each profile. */
  private presence(): { sockets: Map<string, HubSocket[]>; states: Map<string, PresenceState> } {
    const sockets = new Map<string, HubSocket[]>();
    const states = new Map<string, PresenceState>();
    const social = this.options.social;
    if (!social) return { sockets, states };
    const rank: Record<PresenceState, number> = { offline: 0, online: 1, solo: 2, lobby: 3, game: 4 };
    for (const socket of this.sockets()) {
      const token = socket.token;
      if (!token) continue;
      const profile = social.profileOf(this.service.identityOf(token));
      if (!profile) continue;
      const list = sockets.get(profile.id) ?? [];
      list.push(socket);
      sockets.set(profile.id, list);
      const room = this.service.roomOf(token);
      const state: PresenceState =
        room?.seated ? (room.started ? "game" : "lobby")
        // Review 1.7.0: a same-device game counts as a game (not invitable: accepting would lose it).
        : this.activity.get(token) === "local" ? "game"
        : this.activity.get(token) === "solo" ? "solo" : "online";
      const known = states.get(profile.id);
      if (!known || rank[state] > rank[known]) states.set(profile.id, state);
    }
    return { sockets, states };
  }

  /** Sends each event to the receiver's open connections, or as a notification. */
  private deliver(events: SocialEvent[], known?: Map<string, HubSocket[]>) {
    if (!events.length) return;
    const sockets = known ?? this.presence().sockets;
    for (const event of events) {
      const open = sockets.get(event.to) ?? [];
      const notice: SocialNotice = {
        kind: event.kind,
        from: event.from,
        ...(event.inviteId ? { inviteId: event.inviteId } : {}),
        ...(event.roomName ? { roomName: event.roomName } : {}),
        ...(event.accepted !== undefined ? { accepted: event.accepted } : {}),
        ...(event.fromId ? { fromId: event.fromId } : {}),
        ...(event.fromTag ? { fromTag: event.fromTag } : {}),
        ...(event.fromAvatar !== undefined ? { fromAvatar: event.fromAvatar } : {}),
        ...(event.message ? { message: event.message } : {}),
        ...(event.readIds ? { readIds: event.readIds } : {}),
      };
      for (const socket of open) this.send(socket, { t: "social", notice });
      const profile = this.options.social?.get(event.to);
      if (!open.length && event.push && profile) this.options.notify?.(profile, event);
    }
  }

  /** 1.7.0 social commands: answered with the caller's social view in `data`. */
  private socialCommand(token: string, body: Record<string, unknown>, from: HubSocket): unknown {
    const social = this.options.social;
    if (!social) throw new OnlineError("Fonction indisponible.", 503);
    const command = body.command as string;
    // Review 1.7.0: the read is limited too (the client polls every 10 s).
    if (command === "social") this.service.rate(`social-read:${token}`, SOCIAL_READS_PER_MINUTE);
    else if (command === "photo") this.service.rate(`photo:${token}`, PHOTOS_PER_MINUTE);
    else this.service.rate(`social:${token}`, SOCIAL_PER_MINUTE);
    const identity = this.service.identityOf(token);
    const { sockets: presentSockets, states } = this.presence();
    const presence = (id: string): PresenceState => states.get(id) ?? "offline";
    let events: SocialEvent[] = [];
    let extra: Record<string, unknown> = {};
    switch (command) {
      case "setPseudo":
        social.claimPseudo(identity, body.pseudo, from.ip ?? `session:${token}`, body.tag);
        break;
      case "setAvatar":
        social.setAvatar(identity, body.index);
        break;
      case "setPhoto":
        social.setPhoto(identity, body.data);
        break;
      case "clearPhoto":
        social.clearPhoto(identity);
        break;
      case "photo":
        extra = { photo: social.photo(identity, body.id) };
        break;
      case "chatSend":
        // Review 1.8.0: per profile (a new session does not reset it).
        this.service.rate(`chat:${social.profileOf(identity)?.id ?? token}`, CHAT_PER_MINUTE);
        events = social.sendMessage(identity, body.to, body.text, presence);
        extra = { sent: events[0]?.message };
        break;
      case "chatRead":
        events = social.readMessages(identity, body.ids);
        break;
      case "block":
        social.block(identity, body.id);
        break;
      case "unblock":
        social.unblock(identity, body.id);
        break;
      case "report":
        social.report(identity, body.id, body.text);
        break;
      case "suggestTag":
        extra = { tag: social.freeTag(typeof body.pseudo === "string" && body.pseudo.trim() ? body.pseudo : "joueur") };
        break;
      case "setAcceptsInvites":
        social.setAcceptsInvites(identity, body.on);
        break;
      case "friendRequest":
        events = social.requestFriend(identity, body.pseudo);
        break;
      case "friendRequestId":
        events = social.requestFriendById(identity, body.id);
        break;
      case "friendAnswer":
        events = social.answerRequest(identity, body.id, body.accept);
        break;
      case "friendCancel":
        social.cancelRequest(identity, body.id);
        break;
      case "friendRemove":
        social.removeFriend(identity, body.id);
        break;
      case "invite":
        this.service.rate(`invite:${token}`, INVITES_PER_MINUTE);
        events = social.invite(identity, body.id, this.service.roomOf(token), presence);
        break;
      case "inviteAnswer": {
        const answer = social.answerInvite(identity, body.id, body.accept);
        events = answer.events;
        if (answer.roomId) extra = { roomId: answer.roomId };
        break;
      }
      case "pushRegister":
        social.registerPush(identity, body.kind, body.kind === "web" ? body.subscription : body.token);
        break;
      case "pushUnregister":
        social.unregisterPush(identity, body.kind, body.kind === "web" ? body.endpoint : body.token);
        break;
    }
    social.seen(identity, from);
    this.deliver(events, presentSockets);
    return { ...social.view(identity, presence, states.keys()), ...extra };
  }

  /** Last ad batch recorded per session: a resent batch (lost reply) counts once. */
  private adBatches = new Map<string, string>();
  private tallyBatches = new Map<string, string>();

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

  /** 1.8.2: every registered player, for the owner (the caller checks the password). */
  registered() {
    return this.options.social?.registered(new Set(this.presence().sockets.keys())) ?? [];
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
      this.options.social?.seen(this.service.identityOf(session.token), socket);
      this.options.onOnline?.(this.online());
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
        if (ACTIVITIES.includes(body.activity as Activity)) this.activity.set(token, body.activity as Activity);
        reply = { snapshot: this.service.snapshot(token), message: "" };
      } else if (typeof body.command === "string" && SOCIAL_COMMANDS.has(body.command)) {
        const data = this.socialCommand(token, body, socket);
        socket.lastSerial = this.service.serial;
        this.send(socket, { t: "res", id, ok: true, snapshot: this.service.snapshot(token), message: "", data });
        return;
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
      } else if (body.command === "tally") {
        // 1.7.0 game counters: outside the rules, never changes the serial.
        this.service.rate(`tally:${token}`, 2);
        this.service.rate("tally-global", this.options.adsPerMinute ?? ADS_PER_MINUTE);
        const counts = parseGameCounts(body.counts);
        if (!counts) throw new OnlineError("Rapport invalide.", 400);
        const replay = typeof body.batch === "string" && this.tallyBatches.get(token) === body.batch;
        if (!replay) {
          this.options.games?.(counts);
          if (typeof body.batch === "string") {
            if (this.tallyBatches.size > 10000) this.tallyBatches.clear();
            this.tallyBatches.set(token, body.batch);
          }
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
    if (socket.token && ![...this.sockets()].some((other) => other !== socket && other.token === socket.token))
      this.activity.delete(socket.token);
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
