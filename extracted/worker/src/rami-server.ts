import { DurableObject } from "cloudflare:workers";
import { OnlineService } from "../../src/game/online/server";
import { OnlineHub, type HubSocket } from "../../src/game/online/hub";
import { DoPersistence } from "./do-persistence";
import { AdBuffer, addDays, utcDay, type AdDay, type AdLedger } from "../../src/game/online/ad-ledger";
import { isDevice, playerStats, recordOnline, recordVisit, type VisitPlatform } from "../../src/game/stats/visits";
import { addGameCounts, gameStats, mergeCounts, type GameCounts } from "../../src/game/stats/game-ledger";
import { SocialService } from "../../src/game/online/social";
import { randomHex, sha256Hex } from "../../src/game/online/platform";
import { createPushSender, vapidFromEnv } from "../../src/game/online/push/sender";
import type { Env } from "./index";

/** TURN credential requests per session per minute (one per connection attempt is plenty). */
const TURN_PER_MINUTE = 5;
/** Daily « hello » posts per address per minute (one per device per day is normal). */
const HELLO_PER_MINUTE = 10;
/** /api/stats reads per address per minute (the page loads it once). */
const STATS_PER_MINUTE = 20;
/** 1.8.2: password tries for the player list, per address per minute, and the shortest password accepted. */
const PASSWORD_TRIES_PER_MINUTE = 5;
const MIN_STATS_PASSWORD = 12;

interface Attachment {
  token?: string;
  lastSerial?: number;
  ip?: string;
  country?: string;
  platform?: VisitPlatform;
}

/**
 * The whole online multiplayer in one Durable Object. Sockets use the
 * hibernation API: their token and last pushed serial live in the socket
 * attachment, so they survive the object being evicted from memory.
 */
export class RamiServer extends DurableObject<Env> {
  private service!: OnlineService;
  /** 1.7.0: pseudo, friends, invitations (rows `profile:<id>` in the same storage). */
  private social!: SocialService;
  private hub!: OnlineHub;
  private wrappers = new WeakMap<WebSocket, HubSocket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.social = new SocialService(ctx.storage.kv, () => Date.now(), () => randomHex(8));
      this.social.prune();
      this.service = new OnlineService(new DoPersistence(ctx.storage), () => Date.now(), {
        pseudoOf: (identity) => this.social.pseudoOf(identity),
        invited: (identity, roomId) => this.social.invited(identity, roomId),
        profileIdOf: (identity) => this.social.profileOf(identity)?.id,
        onGame: (counts) => this.addGames(counts),
      });
      this.hub = new OnlineHub(this.service, () => ctx.getWebSockets().map((ws) => this.wrap(ws)), this.ledger, {
        afterCommand: () => void this.scheduleBots().catch((error) => console.error("alarm scheduling failed", error)),
        social: this.social,
        games: (counts) => this.addGames(counts),
        onOnline: (count) => recordOnline(this.ctx.storage.kv, count, Date.now()),
        notify: (profile, event) => {
          // Best effort, after the reply: the object stays alive until it is sent.
          ctx.waitUntil(this.push(profile, event));
        },
      });
    });
  }

  /** 1.7.0: notifications to players with no open connection (no-op without keys). */
  private push = createPushSender(
    {
      vapid: vapidFromEnv(this.env.VAPID_PUBLIC_KEY, this.env.VAPID_PRIVATE_KEY),
      subject: `https://${this.env.PUBLIC_HOST || "rami.livereon.com"}`,
      fcmAccount: this.env.FCM_SERVICE_ACCOUNT,
    },
    (input, init) => fetch(input, init),
    (profileId, kind, value) => this.social.dropPush(profileId, kind, value),
  );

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

  /** 1.7.0: game counters, buffered and written at most once a minute (like the ads). */
  private gamesPending: GameCounts = {};
  private gamesWrittenAt = 0;
  private addGames(counts: GameCounts) {
    this.gamesPending = mergeCounts(this.gamesPending, counts);
    if (Date.now() - this.gamesWrittenAt < 60_000) return;
    addGameCounts(this.ctx.storage.kv, this.gamesPending, Date.now());
    this.gamesPending = {};
    this.gamesWrittenAt = Date.now();
  }

  /** 1.7.0: APK downloads on GitHub (public API, read at most once an hour). */
  private async githubDownloads(): Promise<number | null> {
    const cached = this.ctx.storage.kv.get("gh-downloads") as { at: number; count: number } | undefined;
    if (cached && Date.now() - cached.at < 3_600_000) return cached.count;
    try {
      const res = await fetch("https://api.github.com/repos/YOUCEF-MADOUI/DZ-rami/releases?per_page=100", {
        headers: { "User-Agent": "dz-rami-stats", Accept: "application/vnd.github+json" },
      });
      if (!res.ok) throw new Error(`GitHub ${res.status}`);
      const releases = (await res.json()) as { assets?: { name?: string; download_count?: number }[] }[];
      let count = 0;
      for (const release of releases) for (const asset of release.assets ?? []) if (asset.name?.endsWith(".apk")) count += asset.download_count ?? 0;
      this.ctx.storage.kv.put("gh-downloads", { at: Date.now(), count });
      return count;
    } catch {
      return cached?.count ?? null;
    }
  }

  /** 1.8.2: pseudo, country and platform of every player, only with the owner's password. */
  private registered(request: Request): Response {
    const headers = { "Cache-Control": "no-store" };
    const refuse = (status: number, error: string) => Response.json({ error }, { status, headers });
    try {
      this.service.rate(`stats-password:${request.headers.get("CF-Connecting-IP") ?? "?"}`, PASSWORD_TRIES_PER_MINUTE);
    } catch {
      return refuse(429, "Trop d'essais. Réessaie dans une minute.");
    }
    const expected = this.env.STATS_PASSWORD ?? "";
    if (expected.length < MIN_STATS_PASSWORD) return refuse(503, "Le mot de passe de cette liste n'est pas encore défini sur le serveur.");
    const header = request.headers.get("Authorization") ?? "";
    let given = "";
    try {
      // Percent-encoded by the page: a header only carries ASCII.
      given = header.startsWith("Bearer ") ? decodeURIComponent(header.slice(7)) : "";
    } catch {
      // Malformed: refused below.
    }
    // Hashes are compared, so the time taken says nothing about the password.
    if (sha256Hex(given) !== sha256Hex(expected)) return refuse(401, "Mot de passe incorrect.");
    return Response.json({ players: this.hub.registered() }, { headers });
  }

  /** The whole ad counter, newest day first (buffered counts included). */
  private async stats(): Promise<Response> {
    const byDate = new Map<string, AdDay>();
    for (const [key, value] of this.ctx.storage.kv.list<AdDay>({ prefix: "ads:" })) byDate.set(key.slice(4), value);
    // The buffer only holds recent counts: today, or yesterday around midnight.
    for (const date of [utcDay(Date.now()), utcDay(Date.now() - 86_400_000)]) {
      const pending = this.adBuffer.pending(date);
      if (pending) byDate.set(date, addDays(byDate.get(date) ?? {}, pending));
    }
    const days = [...byDate].map(([date, day]) => ({ date, ...day })).sort((a, b) => b.date.localeCompare(a.date));
    const players = playerStats(this.ctx.storage.kv, Date.now(), this.hub.online());
    const games = gameStats(this.ctx.storage.kv, Date.now(), this.gamesPending);
    const downloads = await this.githubDownloads();
    return Response.json({ days, players, games, downloads }, { headers: { "Cache-Control": "no-store" } });
  }

  /**
   * 1.5.0: wakes the object for the next robot step or absent-player deadline.
   * An earlier need always replaces a later alarm (several tables share it).
   */
  private async scheduleBots(): Promise<void> {
    const delay = this.service.nextTick();
    if (delay === null) return;
    const at = Date.now() + Math.max(delay, 50);
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  /** Robot step / deadline: play, push the new table to everybody, come back if more is pending. */
  async alarm(): Promise<void> {
    const delay = this.service.tick();
    this.hub.broadcast();
    if (delay !== null) await this.ctx.storage.setAlarm(Date.now() + Math.max(delay, 50));
  }

  /** 1.5.0: one visit per device and day, with the country Cloudflare gives (no IP stored). */
  private async hello(request: Request): Promise<Response> {
    const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
    try {
      this.service.rate(`hello:${request.headers.get("CF-Connecting-IP") ?? "?"}`, HELLO_PER_MINUTE);
    } catch {
      return Response.json({ error: "Trop de demandes." }, { status: 429, headers });
    }
    let device: unknown, platform: unknown;
    try {
      const body = (await request.json()) as { device?: unknown; platform?: unknown } | null;
      device = body?.device;
      platform = body?.platform;
    } catch {
      device = undefined;
    }
    if (!isDevice(device)) return Response.json({ error: "Appareil invalide." }, { status: 400, headers });
    const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
    recordVisit(this.ctx.storage.kv, device, typeof country === "string" ? country : "XX", Date.now(), platform === "android" ? "android" : "web");
    return Response.json({ ok: true }, { headers });
  }

  /**
   * ICE servers for voice, only for a player seated at a started online table.
   * Without a TURN key, STUN only (direct connections). TURN credentials are
   * short-lived (1 h) and come from Cloudflare Realtime.
   */
  private async turn(request: Request): Promise<Response> {
    const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
    const auth = request.headers.get("Authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    const seat = token ? this.service.seatOf(token) : null;
    if (!seat || !seat.started) return Response.json({ error: "Voix réservée aux joueurs d'une table en ligne." }, { status: 401, headers });
    // Each call costs a Worker + Durable Object request and a Cloudflare API call.
    try {
      this.service.rate(`turn:${token}`, TURN_PER_MINUTE);
    } catch {
      return Response.json({ error: "Trop de demandes. Réessaie dans une minute." }, { status: 429, headers });
    }
    const stun = [{ urls: "stun:stun.cloudflare.com:3478" }];
    if (!this.env.TURN_KEY_ID || !this.env.TURN_KEY_API_TOKEN) return Response.json({ iceServers: stun }, { headers });
    try {
      const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${this.env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: 3600 }),
      });
      if (!res.ok) throw new Error(`TURN ${res.status}`);
      const body = (await res.json()) as { iceServers?: unknown };
      const servers = Array.isArray(body.iceServers) ? body.iceServers : body.iceServers ? [body.iceServers] : [];
      return Response.json({ iceServers: [...stun, ...servers] }, { headers });
    } catch {
      return Response.json({ iceServers: stun }, { headers });
    }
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
      get country() {
        return read().country;
      },
      get platform() {
        return read().platform;
      },
    };
    this.wrappers.set(ws, wrapper);
    return wrapper;
  }

  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === "/api/stats") {
      try {
        this.service.rate(`stats:${request.headers.get("CF-Connecting-IP") ?? "?"}`, STATS_PER_MINUTE);
      } catch {
        return Response.json({ error: "Trop de demandes." }, { status: 429, headers: { "Cache-Control": "no-store" } });
      }
      return await this.stats();
    }
    if (new URL(request.url).pathname === "/api/stats/players") return this.registered(request);
    if (new URL(request.url).pathname === "/api/turn") return this.turn(request);
    if (new URL(request.url).pathname === "/api/hello") return this.hello(request);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    // Address of the client, for the per-address new-session limit.
    // 1.8.2: country and platform (the app's WebView runs at localhost), for the owner's player list.
    const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
    const origin = request.headers.get("Origin") ?? "";
    pair[1].serializeAttachment({
      ip: request.headers.get("CF-Connecting-IP") ?? undefined,
      country: typeof country === "string" ? country : undefined,
      platform: origin === "https://localhost" || origin === "capacitor://localhost" ? "android" : "web",
    } satisfies Attachment);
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
