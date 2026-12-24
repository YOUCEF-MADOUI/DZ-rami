import { OnlineError } from "./errors";
export { OnlineError } from "./errors";
// Node-only authoritative room service. Never import this module from a client component.
import {
  hashPassword,
  randomHex,
  randomUnit,
  sha256Hex,
  verifyPassword,
} from "./platform";
import {
  DEFAULT_CONFIG,
  INITIAL_THRESHOLDS,
  getSeatOrder,
  RANKS,
  SUITS,
  type GameCard,
  type FaultType,
  type GameConfig,
  type GameState,
  type JokerPlacement,
} from "../core/types";
import { shuffleDeck, withDeckRandom } from "../core/deck";
import { executeAITurn } from "../ai/ai-player";
import type { AIDifficulty } from "../core/types";
import { TOKEN_PATTERN } from "./protocol";
import {
  diffStore,
  isBot,
  type Member,
  type OnlinePersistence,
  type Room,
  type Spectator,
  type Store,
} from "./store";
import * as engine from "../core/engine";
import { chopMalusTotal, normalizeVariantConfig } from "../core/team-rules";
import { enforceMode, isGameMode } from "../core/variants";
import {
  applyCorrection,
  canCorrectRound,
  correctionChanges,
  correctionRows,
  correctionTitle,
  readCorrection,
} from "../core/round-correction";
import { projectPlayerView, projectSpectatorView } from "../core/public-view";
import { drawVisualEvent } from "../../components/presentation/table-motion";
import { assertDeckIntegrity } from "../core/deck-integrity";
import type { OnlineSnapshot, RoomSummary, RoomView } from "./protocol";
import { startCounts } from "../stats/game-ledger";
/** A member counts as present if the server saw it this recently. */
const PRESENCE_MS = 15000;
/** A never-started table with nobody connected is abandoned after this delay. */
const ABANDONED_LOBBY_MS = 90000;
/** 1.5.0: a table (started or not) whose humans are all away this long is deleted. */
const HUMANS_GONE_MS = 300000;
/** 1.8.1: a table where no player acted for one hour is closed. */
export const IDLE_TABLE_MS = 3600000;
/** 1.8.1: how long the "table closed" notice is shown to its former players. */
const NOTICE_MS = 600000;
const IDLE_NOTICE = "Table fermée : aucune action pendant 1 heure.";
/** 1.5.0: one robot step about every 1.2 s, so humans can follow it. */
export const BOT_TICK_MS = 1200;
/** 1.8.3: time the table has to vote on a reported fault. */
export const FAULT_VOTE_MS = 30000;
/** 1.8.6: time the table has to accept other scores for the last round. */
export const SCORE_VOTE_MS = 60000;
/** 1.8.3: how long the outcome of a vote is sent. */
const FAULT_RESULT_MS = 20000;
/** 1.8.3: wait before asking again after a refusal to show a hand. */
const HAND_RETRY_MS = 30000;
const DIFFICULTIES: readonly AIDifficulty[] = ["easy", "normal", "hard"];
/** 1.5.0: choices of the absent-player timer, in minutes (0 = off). */
const ABSENT_MINUTES = [0, 1, 2, 3, 5];
/** The countdown shows once the current player is offline or idle this long. */
const IDLE_SHOWN_MS = 30000;
/** Session lifetime after the last saved activity. */
const SESSION_MS = 30 * 86400000;
/** A session that never took a name is forgotten after this idle time. */
const ANONYMOUS_SESSION_MS = 3600000;
const fail = (message: string, status = 400, code = ""): never => {
  throw new OnlineError(message, status, code);
};
/** Identity of the browser: same opaque format as a session token. */
function identityFrom(value: unknown): string | undefined {
  if (typeof value !== "string" || !TOKEN_PATTERN.test(value)) return undefined;
  return value;
}
export function text(value: unknown, label: string, max = 80): string {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    fail(`${label} invalide.`);
  return (value as string).trim();
}
function absentMinutes(value: unknown): number {
  if (value === undefined) return 2;
  if (!ABSENT_MINUTES.includes(value as number)) fail("Temps d’absence invalide.");
  return value as number;
}
/** 1.6.0: who decides to replace an absent player (default: the host). */
function absentReplace(value: unknown): "host" | "vote" {
  if (value === undefined) return "host";
  if (value !== "host" && value !== "vote") fail("Remplacement d’un absent invalide : par l’hôte ou par vote.");
  return value as "host" | "vote";
}
/** 1.8.3: who decides a reported fault (default: the game checks). */
function faultDecision(value: unknown): "game" | "vote" {
  if (value === undefined) return "game";
  if (value !== "game" && value !== "vote") fail("Décision des fautes invalide : par le jeu ou par vote.");
  return value as "game" | "vote";
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("Requête invalide.");
  return value as Record<string, unknown>;
}
function ids(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 108)
    fail("Cartes invalides.");
  const list = (value as unknown[]).map((v) => text(v, "Carte", 80));
  if (new Set(list).size !== list.length) fail("Cartes dupliquées.");
  return list;
}
function password(value: unknown): string {
  if (typeof value !== "string" || value.length < 8 || value.length > 128)
    fail("Le mot de passe doit contenir 8 à 128 caractères.");
  return value as string;
}
const sessionKey = (token: string) => sha256Hex(token);
const clone = <T>(value: T): T => structuredClone(value);
/**
 * Server-side rule validation. The browser form is never trusted: every numeric
 * rule has an explicit range and every enum an explicit allowed set, so a crafted
 * request cannot create a table with impossible rules or a mode/config mismatch.
 */
const RULE_RANGES: [keyof GameConfig, number, number][] = [
  ["malusChopOuverture", 0, 200],
  ["malusChopJoueurOuvert", 0, 100],
  ["carreNotRecoveredPenalty", 0, 300],
  ["faultePenalty", 0, 500],
  ["faulteJokerPenalty", 0, 500],
  ["playableDiscardPenalty", 0, 300],
  ["rsScorePerCard", 5, 50],
  ["rjScorePerCard", 10, 100],
  ["rsNonOpenedPenalty", 50, 500],
  ["rjNonOpenedPenalty", 100, 500],
  ["maxCycles", 1, 10],
  ["targetScore", 0, 3000],
];
const RULE_TOGGLES: (keyof GameConfig)[] = [
  "chopObligatoire",
  "malusChopOuvertureActif",
  "malusChopJoueurOuvertActif",
  "chopSeulementOuverture",
  "chopCarteObligatoireAJouer",
  "tierceObligatoire",
];
function configFrom(value: unknown): GameConfig {
  const input = record(value);
  const out = { ...DEFAULT_CONFIG } as GameConfig;
  for (const key of RULE_TOGGLES) {
    const raw = input[key] ?? DEFAULT_CONFIG[key];
    if (typeof raw !== "boolean")
      fail(`Paramètre invalide : ${String(key)} doit être vrai ou faux.`);
    Object.assign(out, { [key]: raw });
  }
  for (const [key, min, max] of RULE_RANGES) {
    const raw = input[key] ?? DEFAULT_CONFIG[key] ?? 0;
    if (
      typeof raw !== "number" ||
      !Number.isInteger(raw) ||
      raw < min ||
      raw > max
    )
      fail(
        `Paramètre invalide : ${String(key)} doit être un entier entre ${min} et ${max}.`,
      );
    Object.assign(out, { [key]: raw });
  }
  const carre = input.carreResponsable ?? DEFAULT_CONFIG.carreResponsable;
  if (carre !== "detenteur" && carre !== "completeur")
    fail("Responsable du carré invalide : choisissez détenteur ou compléteur.");
  out.carreResponsable = carre as GameConfig["carreResponsable"];
  const difficulty = input.aiDifficulty ?? DEFAULT_CONFIG.aiDifficulty;
  if (difficulty !== "easy" && difficulty !== "normal" && difficulty !== "hard")
    fail("Difficulté des robots invalide.");
  out.aiDifficulty = difficulty as GameConfig["aiDifficulty"];
  const count = input.playerCount ?? DEFAULT_CONFIG.playerCount;
  if (![2, 3, 4, 5].includes(count as number))
    fail("Nombre de joueurs invalide (2 à 5).");
  out.playerCount = count as GameConfig["playerCount"];
  if (
    input.variant !== undefined &&
    input.variant !== "classic" &&
    input.variant !== "teams"
  )
    fail("Mode inconnu : choisissez Rami classique ou 2 contre 2.");
  out.variant = input.variant === "teams" ? "teams" : "classic";
  // 1.7.0: online, an insufficient opening is accepted and must be reported.
  out.lenientOpening = true;
  // 1.6.0: mode label, settable thresholds (absent = by player count), new rules.
  if (input.mode !== undefined && !isGameMode(input.mode))
    fail("Mode de jeu inconnu : rami blanc, rami serré ou rami serré CHOP obligatoire.");
  if (input.mode !== undefined) out.mode = input.mode as GameConfig["mode"];
  else delete out.mode;
  for (const key of ["suiteOuverture", "viergeOuverture"] as const) {
    const raw = input[key];
    if (raw === undefined || raw === null) {
      delete out[key];
      continue;
    }
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > 300)
      fail(`Paramètre invalide : ${key} doit être un entier entre 0 et 300.`);
    out[key] = raw as number;
  }
  for (const key of ["ramiDirect", "derniereCarte"] as const) {
    const raw = input[key] ?? false;
    if (typeof raw !== "boolean")
      fail(`Paramètre invalide : ${key} doit être vrai ou faux.`);
    out[key] = raw as boolean;
  }
  const discardOpen = input.defausseVisible ?? true;
  if (typeof discardOpen !== "boolean")
    fail("Paramètre invalide : defausseVisible doit être vrai ou faux.");
  out.defausseVisible = discardOpen as boolean;
  if (out.variant === "teams" && out.playerCount !== 4)
    fail("Le mode 2 contre 2 exige quatre joueurs.");
  // Teams normalisation stays authoritative: a crafted request cannot enable CHOP
  // obligations or malus in 2v2, whatever the browser sent.
  return enforceMode(normalizeVariantConfig(out));
}
function restoreReferences(state: GameState) {
  if (state.turnState) {
    const actions = new Map(
      state.actionHistory.map((a) => [JSON.stringify(a), a]),
    );
    state.turnState.actionsThisTurn = state.turnState.actionsThisTurn.map(
      (a) => actions.get(JSON.stringify(a)) ?? a,
    );
  }
  assertDeckIntegrity(state);
}
/** 1.6.0: robots, players who left and seats a robot plays never hold the next round. */
function countsReadyNext(m: Member): boolean {
  return isBot(m) || !!m.left || !!m.standIn || !!m.readyNext;
}
function nextRoundView(room: Room, viewer: Member | undefined) {
  return {
    readyIds: room.members.filter(countsReadyNext).map((m) => `player-${m.slot}`),
    waiting: room.members.filter((m) => !countsReadyNext(m)).map((m) => m.name),
    meReady: !!viewer && countsReadyNext(viewer),
  };
}
/** Starts the ready phase clock when a round ends. */
function markRoundEnd(room: Room, before: GameState, after: GameState, now: number) {
  if (after.phase === "round_end" && before.phase !== "round_end") room.roundEndSince = now;
}

/** Fisher-Yates with the command's scoped random (seedable through withDeckRandom). */
function shuffleSlots(slots: number[]): number[] {
  return shuffleDeck(slots.map((slot) => ({ id: String(slot) }) as GameCard)).map((c) => Number(c.id));
}

/** 1.7.0: what the social layer tells the multiplayer service. */
export interface ServiceHooks {
  /** Pseudo of this device: used as the player name at a table. */
  pseudoOf?: (identity: string | undefined) => string | undefined;
  /** An accepted invitation lets this device sit at this table without its password. */
  invited?: (identity: string | undefined, roomId: string) => boolean;
  /** 1.7.0 stats: an online game started / a round with robots ended. */
  onGame?: (counts: Record<string, number>) => void;
  /** 1.8.0: public profile id of a device (the « + » next to a name at the table). */
  profileIdOf?: (identity: string) => string | undefined;
}

/** 1.7.0 stats: round won by a human or a robot (tables with robots only). */
function roundCounts(room: Room, after: GameState): Record<string, number> | null {
  const bots = room.members.filter((m) => m.bot);
  if (!bots.length) return null;
  const winnerId = after.roundResults.at(-1)?.winnerId;
  if (!winnerId) return null;
  const winner = room.members.find((m) => `player-${m.slot}` === winnerId);
  const difficulty = winner?.bot?.difficulty ?? bots[0].bot!.difficulty;
  return { [`round:${difficulty}:${winner?.bot ? "bot" : "human"}`]: 1 };
}

/**
 * 1.8.3: this session is no longer at `roomId`. A player who left a started game
 * keeps a reserved seat there while he plays elsewhere: his new table is untouched.
 */
function release(store: Store, session: string, roomId: string) {
  if (store.sessions[session]?.roomId === roomId) delete store.sessions[session].roomId;
}

export class OnlineService {
  private data: Store = { version: 1, sessions: {}, rooms: {} };
  private readonly bootedAt: number;
  private seen = new Map<string, number>();
  private streams = new Map<string, number>();
  private limits = new Map<string, { at: number; count: number }>();
  readonly retentionMinutes: number;
  private hooks: ServiceHooks;
  constructor(
    private persistence: OnlinePersistence,
    private now = () => Date.now(),
    options: { retentionMinutes?: number } & ServiceHooks = {},
  ) {
    this.hooks = options;
    // Presence lives in memory: after a restart everybody gets the full delay to come back.
    this.bootedAt = now();
    this.retentionMinutes = Math.max(
      5,
      Math.min(10080, options.retentionMinutes || 1440),
    );
    const loaded = persistence.load();
    if (loaded) {
      if (loaded.version !== 1)
        throw new Error("Unsupported multiplayer store");
      for (const room of Object.values(loaded.rooms)) {
        if (room.state) restoreReferences(room.state);
        // Older stores predate spectators and the replacement option.
        room.spectators ??= [];
        room.allowReplacement ??= false;
      }
      this.data = loaded;
    }
  }
  private save(next: Store) {
    next.sequence = (this.data.sequence ?? 0) + 1;
    const changes = diffStore(this.data, next);
    if (Object.keys(changes.put).length || changes.remove.length)
      this.persistence.write(changes);
    this.data = next;
  }
  private seenAt(session: string) {
    return this.seen.get(session) ?? 0;
  }
  /** At least one member was active within the presence window. */
  private present(room: Room) {
    return room.members.some(
      (m) => !isBot(m) && this.now() - this.seenAt(m.session) < PRESENCE_MS,
    );
  }
  /**
   * A table only exists while it is useful:
   *  - empty tables are removed immediately (nobody left to play with);
   *  - a never-started table with nobody connected is a ghost from an abandoned
   *    tab or a test run: removed after a short grace period instead of lingering
   *    for the whole retention window;
   *  - a started game keeps its seats until the retention window expires.
   */
  /** Serial of the latest saved change (the snapshot `serial`). */
  get serial(): number {
    return this.data.sequence ?? 0;
  }
  /** Empty, abandoned or expired: the table must be removed. */
  private stale(room: Room): boolean {
    const last = Math.max(
      room.updated,
      ...room.members.map((m) => this.seenAt(m.session)),
    );
    const empty = room.members.length === 0;
    const abandoned =
      !room.state &&
      !this.present(room) &&
      this.now() - last > ABANDONED_LOBBY_MS;
    const expired = this.now() - last > this.retentionMinutes * 60000;
    // Robots (1.5.0) never count as seen: only humans keep a table alive.
    const humansLast = Math.max(
      this.bootedAt,
      ...room.members.filter((m) => !isBot(m)).map((m) => this.seenAt(m.session)),
    );
    const humansGone = this.now() - humansLast > HUMANS_GONE_MS;
    return empty || abandoned || expired || humansGone || this.idle(room);
  }
  /** 1.8.1: nobody acted (a command from a player) for one hour. Robots don't count. */
  private idle(room: Room): boolean {
    return this.now() - (room.actedAt ?? room.updated) > IDLE_TABLE_MS;
  }
  private prune(next: Store) {
    for (const room of Object.values(next.rooms)) {
      if (this.stale(room)) {
        if (this.idle(room) && room.members.length > 0) {
          const notice = { text: IDLE_NOTICE, at: this.now() };
          for (const s of [...room.members, ...(room.spectators ?? [])])
            if (next.sessions[s.session]?.roomId === room.id) next.sessions[s.session].notice = notice;
        }
        delete next.rooms[room.id];
        for (const s of [...room.members, ...(room.spectators ?? [])]) release(next, s.session, room.id);
      }
    }
    for (const [key, s] of Object.entries(next.sessions)) {
      if (s.roomId) continue;
      // `expires` is last activity + 30 days.
      // Heartbeats only refresh presence (in memory): a solo player who keeps
      // the app open is active even though nothing was written for an hour.
      const idle = this.now() - Math.max(s.expires - SESSION_MS, this.seenAt(key));
      // Sessions that never took a name are forgotten after an hour, so
      // anonymous connections cannot fill the session cap for a month.
      if (s.expires < this.now() || (!s.name && idle > ANONYMOUS_SESSION_MS))
        delete next.sessions[key];
    }
  }
  rate(key: string, max = 100) {
    const old = this.limits.get(key);
    if (!old || this.now() - old.at > 60000) {
      this.limits.set(key, { at: this.now(), count: 1 });
    } else if (++old.count > max)
      fail("Trop de requêtes. Réessayez dans une minute.", 429);
    if (this.limits.size > 10000)
      for (const [k, v] of this.limits)
        if (this.now() - v.at > 60000) this.limits.delete(k);
  }
  session(
    token?: string,
    identity?: string,
  ): { token: string; created: boolean } {
    const known = token ? sessionKey(token) : undefined;
    if (known && this.data.sessions[known]?.expires > this.now()) {
      // A reconnect may teach an older session its identity.
      if (identity && this.data.sessions[known].identity !== identity) {
        const next = clone(this.data);
        next.sessions[known].identity = identity;
        next.sessions[known].expires = this.now() + 30 * 86400000;
        this.save(next);
      }
      return { token: token!, created: false };
    }
    this.rate("new-sessions", 120);
    const next = clone(this.data);
    this.prune(next);
    if (Object.keys(next.sessions).length >= 5000) fail("Serveur occupé.", 503);
    token = randomHex(32);
    next.sessions[sessionKey(token)] = {
      name: "",
      expires: this.now() + 30 * 86400000,
      requests: [],
      ...(identity ? { identity } : {}),
    };
    this.save(next);
    return { token, created: true };
  }
  private identity(key: string) {
    return this.data.sessions[key].identity;
  }
  private auth(token: string) {
    const key = sessionKey(token),
      session = this.data.sessions[key];
    if (!session || session.expires < this.now())
      fail("Session expirée. Rechargez le menu.", 401);
    return { key, session };
  }
  /**
   * Read-only: the seat of this session at an online table (voice signalling).
   * Spectators and players who left have no seat. Never changes the store.
   */
  seatOf(token: string): { roomId: string; playerId: string; started: boolean; players: string[] } | null {
    const key = sessionKey(token),
      session = this.data.sessions[key];
    if (!session || session.expires < this.now() || !session.roomId) return null;
    const room = this.data.rooms[session.roomId];
    const member = room?.members.find((m) => m.session === key && !m.left);
    if (!room || !member) return null;
    return {
      roomId: room.id,
      playerId: `player-${member.slot}`,
      started: !!room.state,
      players: room.members.filter((m) => !m.left && !isBot(m)).map((m) => `player-${m.slot}`),
    };
  }
  /** 1.7.0 stats: counts a round that just ended. */
  private countRound(room: Room, before: GameState, after: GameState) {
    if (before.phase === after.phase || (after.phase !== "round_end" && after.phase !== "game_end")) return;
    const counts = roundCounts(room, after);
    if (counts) this.hooks.onGame?.(counts);
  }
  /** 1.7.0: device identity behind a session (never sent to other players). */
  identityOf(token: string): string | undefined {
    const session = this.data.sessions[sessionKey(token)];
    return session && session.expires >= this.now() ? session.identity : undefined;
  }
  /** 1.7.0: the table of this session, for invitations and presence. */
  roomOf(token: string): { id: string; name: string; capacity: number; count: number; started: boolean; seated: boolean; config: GameConfig } | null {
    const key = sessionKey(token),
      session = this.data.sessions[key];
    if (!session || session.expires < this.now() || !session.roomId) return null;
    const room = this.data.rooms[session.roomId];
    if (!room) return null;
    return {
      id: room.id,
      name: room.name,
      capacity: room.config.playerCount,
      count: room.members.length,
      started: !!room.state && room.state.phase !== "game_end",
      seated: room.members.some((m) => m.session === key && !m.left),
      config: clone(room.config),
    };
  }
  stream(token: string) {
    const { key } = this.auth(token);
    const count = this.streams.get(key) ?? 0;
    if (
      count >= 4 ||
      [...this.streams.values()].reduce((a, b) => a + b, 0) >= 500
    )
      fail("Trop de connexions simultanées.", 429);
    this.streams.set(key, count + 1);
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      const n = (this.streams.get(key) ?? 1) - 1;
      if (n) this.streams.set(key, n);
      else this.streams.delete(key);
    };
  }
  touch(token: string) {
    const { key, session } = this.auth(token);
    const room = session.roomId ? this.data.rooms[session.roomId] : undefined;
    if (
      room &&
      this.now() -
        Math.max(
          room.updated,
          ...room.members.map((m) => this.seen.get(m.session) ?? 0),
        ) >
        this.retentionMinutes * 60000
    ) {
      const next = clone(this.data);
      this.prune(next);
      this.save(next);
      return;
    }
    this.seen.set(key, this.now());
    // Checkpoint active rooms so a process restart preserves the retention window.
    if (room && this.now() - room.updated > 60000) {
      const next = clone(this.data);
      next.rooms[room.id].updated = this.now();
      next.sessions[key].expires = this.now() + 30 * 86400000;
      this.save(next);
    }
  }
  private summary(room: Room): RoomSummary {
    return {
      id: room.id,
      name: room.name,
      variant: room.config.variant ?? "classic",
      capacity: room.config.playerCount,
      count: room.members.length,
      status: room.state
        ? room.state.phase === "game_end"
          ? "finished"
          : "playing"
        : room.members.length === room.config.playerCount
          ? "full"
          : "waiting",
      spectatorCount: (room.spectators ?? []).length,
    };
  }
  snapshot(token: string): OnlineSnapshot {
    const { key } = this.auth(token);
    // Opportunistic sweep: expired/ghost tables never reach the lobby list.
    // Cheap check first: the store is only cloned when a table must go.
    if (Object.values(this.data.rooms).some((r) => this.stale(r))) {
      const next = clone(this.data);
      this.prune(next);
      this.save(next);
    }
    // Read after the sweep: it may have just left a notice on this session.
    const session = this.data.sessions[key];
    const room = session.roomId ? this.data.rooms[session.roomId] : undefined;
    const active = (r: Room) =>
      this.now() -
        Math.max(
          r.updated,
          ...r.members.map((m) => this.seen.get(m.session) ?? 0),
        ) <=
      this.retentionMinutes * 60000;
    let view: RoomView | null = null;
    if (room && active(room)) {
      const member = room.members.find((m) => m.session === key);
      const watcher = room.spectators?.find((sp) => sp.session === key);
      const state = room.state;
      const asked = watcher ? this.handOf(room, watcher) : undefined;
      /** 1.8.3: the hand a player agreed to show to this spectator. */
      const shown = !member && asked?.status === "granted" ? asked.playerId : "";
      const viewerId = member ? `player-${member.slot}` : "";
      const eyes = viewerId || shown;
      const leftSeats = room.members
        .filter((m) => m.left || m.standIn)
        .map((m) => ({ slot: m.slot, name: m.name, ...(m.standIn && !m.left ? { standIn: true } : {}) }));
      const canReplace = Boolean(
        !member && watcher && room.allowReplacement && leftSeats.length > 0,
      );
      view = {
        ...this.summary(room),
        viewerRole: member ? "player" : "spectator",
        allowReplacement: room.allowReplacement,
        spectators: (room.spectators ?? []).map((sp) => {
          const hand = this.handOf(room, sp);
          return {
            name: sp.name,
            connected: this.now() - (this.seen.get(sp.session) ?? 0) < PRESENCE_MS,
            ...(hand?.status === "granted" ? { watching: hand.playerId } : {}),
          };
        }),
        ...this.handViews(room, member, watcher),
        faultDecision: room.faultDecision ?? "game",
        ...this.faultVoteView(room, member),
        ...this.scoreVoteView(room, member),
        leftSeats,
        canReplace,
        ...(canReplace ? { canReplaceSlot: leftSeats[0].slot } : {}),
        private: room.private,
        revision: room.revision,
        hostPlayerId: room.members.length
          ? `player-${room.members.find((m) => m.session === room.host)?.slot ?? 0}`
          : "",
        viewerId,
        config: clone(room.config),
        members: room.members.map((m) => ({
          playerId: `player-${m.slot}`,
          name: m.name,
          ready: m.ready,
          connected: isBot(m) || this.now() - (this.seen.get(m.session) ?? 0) < 15000,
          seat: getSeatOrder(room.config.playerCount)[m.slot],
          ...(m.bot ? { bot: { difficulty: m.bot.difficulty } } : {}),
          ...(m.standIn ? { standIn: true } : {}),
          ...(!m.bot && m.identity && this.hooks.profileIdOf?.(m.identity) ? { profileId: this.hooks.profileIdOf(m.identity) } : {}),
        })),
        absentMinutes: room.absentMinutes ?? 0,
        absentReplace: room.absentReplace ?? "host",
        ...this.absentView(room),
        ...(state?.phase === "round_end" ? { nextRound: nextRoundView(room, member) } : {}),
        ...this.absentDueView(room, member),
        game: state
          ? {
              ...(eyes
                ? projectPlayerView(state, eyes)
                : projectSpectatorView(state)),
              viewerId: eyes,
              draw: drawVisualEvent(state, eyes),
              pristine: state.actionHistory.length === 0,
              roundNumber: state.roundNumber,
              suite: state.suite,
              lastOpeningTotal: state.lastOpeningTotal ?? 0,
              vierge: state.initialThreshold,
              turnPhase: state.turnState?.phase ?? null,
              myDraft:
                eyes && state.turnState?.playerId === eyes
                  ? clone(state.turnState.temporaryCombinations)
                  : [],
              canUndoOpening:
                !!member && state.turnState?.playerId === viewerId && engine.canTakeBackOpening(state),
              myChopMalus: member && viewerId ? chopMalusTotal(state, viewerId) : 0,
              // 1.8.1: the carrés this viewer may return now (table only off turn: no hand data).
              returnableCarreIds:
                member && state.phase === "playing"
                  ? [
                      ...state.tableCombinations,
                      ...(state.turnState?.playerId === viewerId ? state.turnState.temporaryCombinations : []),
                    ]
                      .filter((c) => engine.canReturnCarreToBase(state, c.id, viewerId))
                      .map((c) => c.id)
                  : [],
              // getAvailableActions examines the active hand: NEVER call/send it for a non-active viewer.
              actions:
                member && state.players[state.currentPlayerIndex].id === viewerId
                  ? engine.getAvailableActions(state, viewerId)
                  : null,
              chopMustOpen:
                state.turnState?.playerId === viewerId &&
                state.config.chopSeulementOuverture &&
                state.turnState.drawSource === "chop" &&
                state.players[state.currentPlayerIndex].status !== "opened",
              chopPending:
                state.turnState?.playerId === viewerId &&
                !!state.turnState.mandatoryChopCardId &&
                !engine.hasPlayedMandatoryChopCard(state),
            }
          : null,
      };
    }
    return {
      serial: this.data.sequence ?? 0,
      name: session.name,
      room: view,
      tables: Object.values(this.data.rooms)
        .filter((r) => !r.private && active(r) && this.present(r))
        .map((r) => this.summary(r)),
      retentionMinutes: this.retentionMinutes,
      ...(session.notice && this.now() - session.notice.at < NOTICE_MS
        ? { notice: session.notice }
        : {}),
    };
  }
  /**
   * 1.5.0: the seat whose turn it is, when the server must play it (a robot).
   * Rounds that ended wait for the host's "nextRound" as before.
   */
  private botTurn(room: Room): { difficulty: AIDifficulty } | null {
    const state = room.state;
    if (!state || state.phase !== "playing" || !state.turnState || room.faultVote) return null;
    const id = state.players[state.currentPlayerIndex]?.id;
    const member = room.members.find((m) => `player-${m.slot}` === id);
    if (!member) return null;
    const robot = member.bot ?? (member.standIn || room.robotTurn === id ? { difficulty: "normal" as const } : null);
    if (!robot) return null;
    if (this.stuck.get(room.id) === room.revision) return null;
    return robot;
  }
  /** 1.5.0: when the current human player's time runs out (null: timer off or not a human's turn). */
  private absentDeadline(room: Room): number | null {
    const state = room.state;
    if (!room.absentMinutes || !state || state.phase !== "playing" || !state.turnState || room.faultVote) return null;
    const id = state.players[state.currentPlayerIndex]?.id;
    const member = room.members.find((m) => `player-${m.slot}` === id);
    // A player who quit counts as absent too: without it his turn would wait forever.
    if (!member || member.bot || member.standIn || room.robotTurn === id) return null;
    return (room.turnSince ?? room.updated) + room.absentMinutes * 60000;
  }
  private absentView(room: Room): { absent?: { playerId: string; leftMs: number } } {
    const deadline = this.absentDeadline(room);
    if (deadline === null) return {};
    const state = room.state!;
    const member = room.members.find((m) => `player-${m.slot}` === state.players[state.currentPlayerIndex].id)!;
    const offline = this.now() - this.seenAt(member.session) >= PRESENCE_MS;
    const idle = this.now() - (room.turnSince ?? room.updated) >= IDLE_SHOWN_MS;
    if (!offline && !idle) return {};
    return { absent: { playerId: `player-${member.slot}`, leftMs: Math.max(0, deadline - this.now()) } };
  }
  /** A new turn (or an action of the current player) restarts the countdown. */
  private markTurn(room: Room, before: NonNullable<Room["state"]>, after: NonNullable<Room["state"]>) {
    room.turnSince = this.now();
    if (
      before.currentPlayerIndex !== after.currentPlayerIndex ||
      before.roundNumber !== after.roundNumber ||
      before.phase !== after.phase
    ) {
      delete room.robotTurn;
      delete room.absentVotes;
    }
  }
  /**
   * 1.6.0: players whose countdown ended. In play: the current player once
   * his deadline passed. Between rounds: every human who is not ready.
   */
  private dueMembers(room: Room): Member[] {
    const state = room.state;
    if (!room.absentMinutes || !state || room.faultVote || room.scoreVote) return [];
    if (state.phase === "playing") {
      const deadline = this.absentDeadline(room);
      if (deadline === null || deadline > this.now()) return [];
      const id = state.players[state.currentPlayerIndex].id;
      return room.members.filter((m) => `player-${m.slot}` === id);
    }
    if (state.phase === "round_end" && room.roundEndSince !== undefined &&
        room.roundEndSince + room.absentMinutes * 60000 <= this.now())
      return room.members.filter((m) => !countsReadyNext(m));
    return [];
  }
  /** The next deadline still running (null when none). Due players wait for a command. */
  private pendingDeadline(room: Room): number | null {
    const state = room.state;
    if (room.faultVote) return room.faultVote.at + FAULT_VOTE_MS;
    if (room.scoreVote) return room.scoreVote.at + SCORE_VOTE_MS;
    if (!room.absentMinutes || !state) return null;
    if (state.phase === "playing") {
      const deadline = this.absentDeadline(room);
      return deadline !== null && deadline > this.now() ? deadline : null;
    }
    if (state.phase === "round_end" && room.roundEndSince !== undefined && room.members.some((m) => !countsReadyNext(m))) {
      const deadline = room.roundEndSince + room.absentMinutes * 60000;
      return deadline > this.now() ? deadline : null;
    }
    return null;
  }
  /** Humans who vote on a replacement: present at the table, not the absent one. */
  private electorate(room: Room, due: Member): Member[] {
    return room.members.filter(
      (m) => m !== due && !isBot(m) && !m.left && !m.standIn && this.now() - this.seenAt(m.session) < PRESENCE_MS,
    );
  }
  /** Host mode, unless the absent player is the host himself (then the others vote). */
  private decidedByHost(room: Room, due: Member): boolean {
    return (room.absentReplace ?? "host") === "host" && room.host !== due.session;
  }
  /** A robot plays the seat (and a spectator may take it when replacement is on). */
  private replaceAbsent(room: Room, due: Member): string {
    const id = `player-${due.slot}`;
    due.standIn = true;
    if (room.robotTurn === id) delete room.robotTurn;
    if (room.absentVotes) delete room.absentVotes[id];
    return this.startIfAllReady(room) ?? `Un robot joue à la place de ${due.name}.`;
  }
  /**
   * Review 1.6.0: what the table can settle without a new click — the next
   * round when every seat counts as ready (someone left), or a vote that became
   * unanimous because a non-voter left or went offline.
   */
  private pendingSettle(room: Room): { start: true } | { due: Member } | null {
    if (room.faultVote || room.scoreVote) return null;
    if (room.state?.phase === "round_end" && room.members.every(countsReadyNext)) return { start: true };
    for (const due of this.dueMembers(room)) {
      if (this.decidedByHost(room, due)) continue;
      const electors = this.electorate(room, due);
      const votes = room.absentVotes?.[`player-${due.slot}`] ?? [];
      if (votes.length && electors.length && electors.every((m) => votes.includes(m.session))) return { due };
    }
    return null;
  }
  private settle(room: Room): string | null {
    let message: string | null = null;
    for (let guard = 0; guard < room.members.length + 1; guard++) {
      const pending = this.pendingSettle(room);
      if (!pending) break;
      message = "start" in pending ? this.startIfAllReady(room) : this.replaceAbsent(room, pending.due);
    }
    return message;
  }
  /** Between rounds: starts the next round once every seat counts as ready. */
  private startIfAllReady(room: Room): string | null {
    if (room.faultVote || room.scoreVote || room.state?.phase !== "round_end" || !room.members.every(countsReadyNext)) return null;
    const state = engine.startNewRound(room.state);
    assertDeckIntegrity(state);
    room.state = state;
    room.turnSince = this.now();
    delete room.roundEndSince;
    delete room.robotTurn;
    delete room.absentVotes;
    for (const m of room.members) delete m.readyNext;
    return state.phase === "game_end" ? "Partie terminée." : "Nouvelle manche.";
  }
  private absentDueView(room: Room, viewer: Member | undefined): { absentDue?: RoomView["absentDue"] } {
    const due = this.dueMembers(room);
    if (!due.length) return {};
    return {
      absentDue: due.map((m) => {
        const id = `player-${m.slot}`;
        const electors = this.electorate(room, m);
        const votes = (room.absentVotes?.[id] ?? []).filter((s) => electors.some((e) => e.session === s));
        const byHost = this.decidedByHost(room, m);
        return {
          playerId: id,
          name: m.name,
          votes: votes.length,
          needed: electors.length,
          canDecide: !!viewer && (byHost ? room.host === viewer.session : electors.includes(viewer)),
          voted: !!viewer && votes.includes(viewer.session),
        };
      }),
    };
  }
  /** 1.8.3: humans who can still vote: not a robot, not gone, no robot in their seat. */
  private awaitedVoters(room: Room, votes = room.faultVote?.votes ?? {}): Member[] {
    return room.members.filter((m) => !isBot(m) && !m.left && !m.standIn && !(`player-${m.slot}` in votes));
  }
  private faultVoteOver(room: Room): boolean {
    return !!room.faultVote && (this.now() >= room.faultVote.at + FAULT_VOTE_MS || !this.awaitedVoters(room).length);
  }
  /**
   * 1.8.3: opens the vote, or returns null when nobody else can vote (robots,
   * absent players): the game then checks as usual.
   */
  private openFaultVote(room: Room, accuserId: string, accusedId: string, fault: FaultType): string | null {
    const others = this.awaitedVoters(room).filter(
      (m) => `player-${m.slot}` !== accuserId && this.now() - this.seenAt(m.session) < PRESENCE_MS,
    );
    if (!others.length) return null;
    // Same refusals as a normal report (too late, turn already reported…).
    const trial = engine.reportFaultByVote(room.state!, accuserId, accusedId, fault, true);
    if (trial.state === room.state) return trial.message;
    room.faultVote = { id: randomHex(6), accuserId, accusedId, fault, at: this.now(), votes: { [accuserId]: true } };
    delete room.faultResult;
    return ""; // The vote card opens for everybody: no message over it.
  }
  /** Applies the votes received: more yes than no is a fault, a tie is not. */
  private closeFaultVote(room: Room): string {
    const vote = room.faultVote!, before = room.state!;
    delete room.faultVote;
    const votes = Object.values(vote.votes), yes = votes.filter(Boolean).length, no = votes.length - yes;
    const result = engine.reportFaultByVote(before, vote.accuserId, vote.accusedId, vote.fault, yes > no);
    assertDeckIntegrity(result.state);
    // The table was paused: the clocks start again where they stopped.
    const paused = Math.min(this.now() - vote.at, FAULT_VOTE_MS);
    if (room.turnSince !== undefined) room.turnSince += paused;
    if (room.roundEndSince !== undefined) room.roundEndSince += paused;
    markRoundEnd(room, before, result.state, this.now());
    this.countRound(room, before, result.state);
    room.state = result.state;
    room.faultResult = { id: vote.id, text: result.message, confirmed: result.valid, yes, no, at: this.now() };
    this.settle(room);
    return result.message;
  }
  private faultVoteView(room: Room, viewer: Member | undefined): Pick<RoomView, "faultVote" | "faultResult"> {
    const vote = room.faultVote, result = room.faultResult;
    if (vote) {
      const votes = Object.values(vote.votes), yes = votes.filter(Boolean).length;
      const awaited = this.awaitedVoters(room);
      const mine = viewer ? vote.votes[`player-${viewer.slot}`] : undefined;
      return {
        faultVote: {
          id: vote.id, accuserId: vote.accuserId, accusedId: vote.accusedId, fault: vote.fault,
          yes, no: votes.length - yes, voters: votes.length + awaited.length,
          leftMs: Math.max(0, vote.at + FAULT_VOTE_MS - this.now()),
          canVote: !!viewer && awaited.includes(viewer),
          ...(mine !== undefined ? { voted: mine } : {}),
        },
      };
    }
    if (!result || this.now() - result.at >= FAULT_RESULT_MS) return {};
    return { faultResult: { id: result.id, text: result.text, confirmed: result.confirmed, yes: result.yes, no: result.no } };
  }
  private scoreVoteOver(room: Room): boolean {
    const vote = room.scoreVote;
    return !!vote && (this.now() >= vote.at + SCORE_VOTE_MS || Object.values(vote.votes).includes(false) || !this.awaitedVoters(room, vote.votes).length);
  }
  /** 1.8.6: the new scores need the yes of every human at the table; anything else changes nothing. */
  private closeScoreVote(room: Room): string {
    const vote = room.scoreVote!, before = room.state!;
    const refused = Object.values(vote.votes).includes(false);
    const accepted = !refused && !this.awaitedVoters(room, vote.votes).length;
    delete room.scoreVote;
    if (room.roundEndSince !== undefined) room.roundEndSince += Math.min(this.now() - vote.at, SCORE_VOTE_MS);
    if (accepted) {
      room.state = applyCorrection(before, vote.correction);
      markRoundEnd(room, before, room.state, this.now());
    }
    const text = accepted
      ? `Scores de la manche modifiés : ${correctionTitle(before, vote.correction)}.`
      : refused ? "Modification refusée : il faut l’accord de tous." : "Modification annulée : tout le monde n’a pas voté.";
    room.scoreResult = { id: vote.id, text, accepted, at: this.now() };
    this.settle(room);
    return text;
  }
  private scoreVoteView(room: Room, viewer: Member | undefined): Pick<RoomView, "correction" | "scoreVote" | "scoreResult"> {
    const state = room.state, vote = room.scoreVote, result = room.scoreResult;
    if (!state) return {};
    if (vote) {
      const awaited = this.awaitedVoters(room, vote.votes);
      const mine = viewer ? vote.votes[`player-${viewer.slot}`] : undefined;
      const yes = Object.values(vote.votes).filter(Boolean).length;
      return {
        scoreVote: {
          id: vote.id, title: correctionTitle(state, vote.correction), proposer: vote.proposer,
          rows: correctionRows(state, vote.correction),
          yes, voters: Object.keys(vote.votes).length + awaited.length,
          leftMs: Math.max(0, vote.at + SCORE_VOTE_MS - this.now()),
          canVote: !!viewer && awaited.includes(viewer),
          ...(mine !== undefined ? { voted: mine } : {}),
        },
      };
    }
    const scoresOf = (endType: "RS" | "RJ") => Object.fromEntries(state.players.map((p) => [
      p.id,
      Object.fromEntries(correctionRows(state, { base: { kind: "win", playerId: p.id, endType }, adjust: {} }).map((r) => [r.id, r.after])),
    ]));
    return {
      ...(viewer && viewer.session === room.host && !room.faultVote && canCorrectRound(state) ? { correction: { RS: scoresOf("RS"), RJ: scoresOf("RJ") } } : {}),
      ...(result && this.now() - result.at < FAULT_RESULT_MS ? { scoreResult: { id: result.id, text: result.text, accepted: result.accepted } } : {}),
    };
  }
  /** 1.8.3: the request of this spectator, while the player who received it still holds the seat. */
  private handOf(room: Room, sp: Spectator): Spectator["hand"] {
    const hand = sp.hand;
    if (!hand) return undefined;
    if (hand.status === "refused" && this.now() - hand.at >= HAND_RETRY_MS) return undefined;
    const owner = room.members.find((m) => `player-${m.slot}` === hand.playerId);
    return owner && !owner.left && owner.session === hand.session ? hand : undefined;
  }
  private handViews(room: Room, member: Member | undefined, watcher: Spectator | undefined): Pick<RoomView, "handRequests" | "handViewers" | "handView"> {
    if (member) {
      const list = (status: "asked" | "granted") =>
        (room.spectators ?? []).flatMap((sp) => {
          const hand = this.handOf(room, sp);
          return hand?.status === status && hand.session === member.session ? [{ id: hand.id, name: sp.name }] : [];
        });
      const asked = list("asked"), granted = list("granted");
      return { ...(asked.length ? { handRequests: asked } : {}), ...(granted.length ? { handViewers: granted } : {}) };
    }
    const hand = watcher && this.handOf(room, watcher);
    return hand ? { handView: { playerId: hand.playerId, status: hand.status } } : {};
  }
  private dueKey(room: Room): string {
    return this.dueMembers(room).map((m) => m.slot).join(",");
  }
  /** Rooms whose robot turn changed nothing (never retried at the same revision). */
  private stuck = new Map<string, number>();
  /** Delay before the next robot step, or null when no robot has to play. */
  nextTick(): number | null {
    const rooms = Object.values(this.data.rooms);
    if (rooms.some((r) => this.botTurn(r))) return BOT_TICK_MS;
    let soonest: number | null = null;
    for (const room of rooms) {
      const deadline = this.pendingDeadline(room);
      if (deadline !== null) soonest = Math.min(soonest ?? Infinity, deadline - this.now());
    }
    return soonest;
  }
  /**
   * Plays one robot turn at every table where a robot must play (solo AI,
   * with that robot's difficulty), saves, and returns the delay before the
   * next step (null when no robot has to play any more).
   */
  tick(): number | null {
    const rooms = Object.values(this.data.rooms);
    if (
      this.nextTick() === null &&
      !rooms.some((r) => this.dueKey(r) !== (r.absentDueKey ?? "") || this.pendingSettle(r) || this.faultVoteOver(r) || this.scoreVoteOver(r))
    )
      return null;
    withDeckRandom(randomUnit, () => {
      const next = clone(this.data);
      this.prune(next);
      let changed = Object.keys(next.rooms).length !== Object.keys(this.data.rooms).length;
      for (const room of Object.values(next.rooms)) {
        if (this.faultVoteOver(room)) {
          this.closeFaultVote(room);
          room.revision++;
          room.updated = this.now();
          changed = true;
        }
        if (this.scoreVoteOver(room)) {
          this.closeScoreVote(room);
          room.revision++;
          room.updated = this.now();
          changed = true;
        }
        if (this.settle(room)) {
          room.revision++;
          room.updated = this.now();
          changed = true;
        }
        // 1.6.0: time is up -> announce it once (the host or the table decides).
        const dueKey = this.dueKey(room);
        if (dueKey !== (room.absentDueKey ?? "")) {
          if (dueKey) room.absentDueKey = dueKey;
          else delete room.absentDueKey;
          room.revision++;
          room.updated = this.now();
          changed = true;
        }
        const bot = this.botTurn(room);
        if (!bot) continue;
        const state = room.state!;
        let updated: NonNullable<Room["state"]>;
        try {
          const played = executeAITurn({ ...state, config: { ...state.config, aiDifficulty: bot.difficulty } });
          if (played === state || played.actionHistory === state.actionHistory && played.currentPlayerIndex === state.currentPlayerIndex) {
            this.stuck.set(room.id, room.revision);
            continue;
          }
          updated = { ...played, config: state.config };
          assertDeckIntegrity(updated);
        } catch (error) {
          // One broken table must not stop the robots and countdowns of all the others.
          console.error("robot turn failed", room.id, error);
          this.stuck.set(room.id, room.revision);
          continue;
        }
        this.markTurn(room, state, updated);
        markRoundEnd(room, state, updated, this.now());
        this.countRound(room, state, updated);
        room.state = updated;
        room.revision++;
        room.updated = this.now();
        changed = true;
      }
      if (changed) this.save(next);
    });
    return this.nextTick();
  }
  command(
    token: string,
    raw: unknown,
  ): { snapshot: OnlineSnapshot; message: string } {
    return withDeckRandom(
      randomUnit,
      () => this.applyCommand(token, raw),
    );
  }
  private applyCommand(
    token: string,
    raw: unknown,
  ): { snapshot: OnlineSnapshot; message: string } {
    const { key } = this.auth(token);
    this.rate(key);
    const input = record(raw),
      requestId = text(input.requestId, "Identifiant de requête", 100);
    if (this.data.sessions[key].requests.includes(requestId))
      return { snapshot: this.snapshot(token), message: "Action déjà reçue." };
    const next = clone(this.data);
    this.prune(next);
    const session = next.sessions[key];
    let room = session.roomId ? next.rooms[session.roomId] : undefined;
    let message = "";
    let leaving = false;
    const cmd = text(input.command, "Commande", 30);
    const myIdentity =
      identityFrom(input.playerIdentity) ??
      this.identity(key) ??
      session.identity;
    if (myIdentity) {
      session.identity = myIdentity;
      // A seated player teaches the server which browser identity owns the seat, so
      // the seat can always be reclaimed later (even after a full session loss).
      const own = room?.members.find((m) => m.session === key);
      if (own && !own.identity) own.identity = myIdentity;
    }
    if (cmd === "create" || cmd === "join" || cmd === "watch") {
      if (room) {
        // Already seated (possibly as a spectator): keep the seat, never duplicate it.
        if (cmd === "watch")
          return { snapshot: this.snapshot(token), message: "" };
        fail(
          "Vous avez déjà une place à cette table. Quittez-la avant de continuer.",
          409,
          "already_seated",
        );
      }
      session.name = this.hooks.pseudoOf?.(myIdentity) ?? text(input.name, "Votre nom", 30);
      if (cmd === "create") {
        if (Object.keys(next.rooms).length >= 250)
          fail("Nombre maximal de tables atteint.", 503);
        const name = text(input.tableName, "Nom de table", 60),
          config = configFrom(input.config);
        if (
          Object.values(next.rooms).some(
            (r) => r.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
          )
        )
          fail("Ce nom de table est déjà utilisé.", 409);
        if (typeof input.private !== "boolean") fail("Visibilité invalide.");
        const replacement =
          input.allowReplacement === undefined
            ? false
            : input.allowReplacement === true;
        const id = randomHex(6);
        room = {
          id,
          name,
          private: input.private as boolean,
          ...(input.private
            ? { passwordHash: hashPassword(password(input.password)) }
            : {}),
          config,
          host: key,
          members: [],
          spectators: [],
          allowReplacement: replacement as boolean,
          absentMinutes: absentMinutes(input.absentMinutes),
          absentReplace: absentReplace(input.absentReplace),
          faultDecision: faultDecision(input.faultDecision),
          state: null,
          revision: 0,
          updated: this.now(),
        };
        next.rooms[id] = room;
      } else {
        this.rate(`join:${key}`, 12);
        this.rate("password-attempts", 120);
        const query = text(
          input.tableId,
          "Identifiant ou nom de table",
          80,
        ).toLocaleLowerCase();
        room = Object.values(next.rooms).find(
          (r) => r.id === query || r.name.toLocaleLowerCase() === query,
        );
        if (!room) fail("Table inexistante ou expirée.", 404);
        if (
          room!.private &&
          !this.hooks.invited?.(myIdentity, room!.id) &&
          !verifyPassword(password(input.password), room!.passwordHash!)
        )
          fail("Mot de passe incorrect.", 403);
        // Same player coming back: reclaim the seat that belongs to this identity,
        // even if the table is full or the game already started.
        const mine = myIdentity
          ? room!.members.find((m) => m.identity && m.identity === myIdentity)
          : undefined;
        if (mine) {
          const previous = mine.session;
          mine.session = key;
          mine.left = false;
          mine.leftAt = undefined;
          release(next, previous, room!.id);
          session.roomId = room!.id;
          message = "Vous avez retrouvé votre place à cette table.";
          if (room!.spectators.some((sp) => sp.session === key))
            room!.spectators = room!.spectators.filter(
              (sp) => sp.session !== key,
            );
          if (room) {
            room.revision += 1;
            room.updated = this.now();
          }
          session.requests.push(requestId);
          session.requests = session.requests.slice(-128);
          session.expires = this.now() + 30 * 86400000;
          this.save(next);
          this.seen.set(key, this.now());
          return { snapshot: this.snapshot(token), message };
        }
        const wantsSpectator = input.asSpectator === true;
        if (wantsSpectator) {
          if (room!.spectators.length >= 20)
            fail("Trop de spectateurs pour cette table.", 409);
          if (
            room!.spectators.some(
              (sp) => sp.identity && sp.identity === myIdentity,
            )
          )
            fail("Vous suivez déjà cette table.", 409);
          room!.spectators.push({
            session: key,
            name: session.name,
            ...(myIdentity ? { identity: myIdentity } : {}),
          });
          session.roomId = room!.id;
          message = "Vous suivez la table en spectateur.";
          room!.revision += 1;
          room!.updated = this.now();
          session.requests.push(requestId);
          session.requests = session.requests.slice(-128);
          session.expires = this.now() + 30 * 86400000;
          this.save(next);
          this.seen.set(key, this.now());
          return { snapshot: this.snapshot(token), message };
        }
        if (room!.state)
          fail(
            "La partie a déjà commencé : entrez en spectateur ou attendez la fin de la manche.",
            409,
            "table_started",
          );
        if (room!.members.length >= room!.config.playerCount)
          fail("Table complète.", 409, "table_full");
      }
      const joined = room!;
      let slot = 0;
      while (joined.members.some((m) => m.slot === slot)) slot++;
      joined.members.push({
        session: key,
        slot,
        name: session.name,
        ready: false,
        ...(myIdentity ? { identity: myIdentity } : {}),
      });
      session.roomId = joined.id;
      room = joined;
    } else if (cmd === "setOptions") {
      if (!room) fail("Vous ne faites partie d’aucune table.", 404);
      const r = room!;
      if (r.host !== key)
        fail("Seul l’hôte peut modifier les options de la table.", 403);
      if (r.state)
        fail(
          "Les options ne se modifient plus après le démarrage.",
          409,
          "table_started",
        );
      if (typeof input.allowReplacement !== "boolean")
        fail("Option de remplacement invalide.");
      r.allowReplacement = input.allowReplacement as boolean;
      message = r.allowReplacement
        ? "Remplacement des joueurs ayant quitté la partie : activé."
        : "Remplacement des joueurs ayant quitté la partie : désactivé.";
    } else if (cmd === "replace") {
      if (!room) fail("Vous ne faites partie d’aucune table.", 404);
      const r = room!;
      const watcher = r.spectators.find((sp) => sp.session === key);
      if (!watcher) fail("Seul un spectateur peut remplacer un joueur.", 403);
      const me = watcher!;
      if (!r.allowReplacement)
        fail(
          "Le remplacement des joueurs ayant quitté la partie est désactivé pour cette table.",
          409,
          "replacement_disabled",
        );
      const target =
        input.slot === undefined
          ? r.members.find((m) => m.left || m.standIn)
          : r.members.find((m) => m.slot === input.slot);
      if (!target || !(target.left || target.standIn))
        fail(
          "Aucun siège libéré à reprendre pour le moment.",
          409,
          "no_free_seat",
        );
      const seat = target!;
      // Release the session of the player who left: it no longer holds that seat.
      release(next, seat.session, r.id);
      seat.session = key;
      seat.name = me.name;
      seat.left = false;
      seat.leftAt = undefined;
      seat.standIn = false;
      if (r.robotTurn === `player-${seat.slot}`) delete r.robotTurn;
      if (myIdentity) seat.identity = myIdentity;
      r.spectators = r.spectators.filter((sp) => sp.session !== key);
      session.roomId = r.id;
      // The hand is inherited as-is: no card is ever redistributed.
      message = "Vous avez repris ce siège.";
    } else {
      if (!room) fail("Vous ne faites partie d’aucune table.", 404);
      const r = room!;
      const member = r.members.find((m) => m.session === key);
      const watcher = r.spectators.find((sp) => sp.session === key);
      if (!member && !watcher)
        fail("Vous ne faites partie d’aucune table.", 404);
      // Optimistic revision only guards commands that mutate shared state. Leaving
      // or deleting one's own table must answer on authorisation, not staleness.
      if (
        ["ready", "start", "action", "claimHost", "addBot", "removeBot", "moveSeat", "shuffleSeats", "readyNext", "replaceAbsent", "voteAbsent", "proposeScore"].includes(cmd) &&
        input.revision !== r.revision
      )
        fail(
          "La table a changé. Actualisez puis réessayez.",
          409,
          "stale_revision",
        );
      if (cmd === "close") {
        if (r.host !== key) fail("Seul l’hôte peut supprimer la table.", 403);
        if (r.state && r.state.phase !== "game_end")
          fail(
            "Une partie commencée ne peut pas être supprimée.",
            409,
            "table_started",
          );
        for (const s of [...r.members, ...r.spectators]) release(next, s.session, r.id);
        delete next.rooms[r.id];
        room = undefined;
        message = "Table supprimée.";
      } else if (cmd === "stopWatching") {
        if (!watcher) fail("Vous n’êtes pas spectateur de cette table.", 404);
        r.spectators = r.spectators.filter((sp) => sp.session !== key);
        delete session.roomId;
        message = "Vous ne suivez plus cette table.";
      } else if (cmd === "askHand") {
        // 1.8.3: one player at a time; asking another one drops the first.
        if (!watcher) fail("Seul un spectateur peut demander à voir une main.", 403);
        const owner = r.members.find((m) => `player-${m.slot}` === input.playerId);
        if (!r.state || !owner || isBot(owner) || owner.left || owner.standIn)
          fail("Ce joueur ne peut pas montrer sa main.", 409);
        const last = this.handOf(r, watcher!);
        if (last?.status === "refused" && last.playerId === input.playerId)
          fail("Ce joueur a refusé. Réessayez dans 30 secondes.", 429);
        watcher!.hand = { id: randomHex(6), playerId: `player-${owner!.slot}`, session: owner!.session, status: "asked", at: this.now() };
        message = `Demande envoyée à ${owner!.name}.`;
      } else if (cmd === "stopHand" && watcher) {
        delete watcher.hand;
        message = "Vous ne regardez plus cette main.";
      } else if (!member) {
        fail(
          "Vous êtes spectateur : cette action est réservée aux joueurs.",
          403,
        );
      } else if (cmd === "answerHand" || cmd === "stopHand") {
        const asked = cmd === "answerHand" ? "asked" : "granted";
        const sp = r.spectators.find((s) => {
          const hand = this.handOf(r, s);
          return hand?.id === input.spectatorId && hand?.session === key && hand.status === asked;
        });
        if (!sp) fail("Cette demande n’existe plus.", 409);
        if (cmd === "answerHand" && typeof input.accept !== "boolean") fail("Réponse invalide.");
        const accepted = cmd === "answerHand" && input.accept === true;
        sp!.hand = { ...sp!.hand!, status: accepted ? "granted" : "refused", at: this.now() };
        message = accepted ? `${sp!.name} voit maintenant votre main.` : `${sp!.name} ne voit pas votre main.`;
      } else if (cmd === "voteFault") {
        const vote = r.faultVote;
        if (!vote || vote.id !== input.voteId) fail("Ce vote est terminé.", 409);
        if (typeof input.yes !== "boolean") fail("Vote invalide.");
        if (!this.awaitedVoters(r).includes(member)) fail("Vous ne pouvez pas voter.", 403);
        vote!.votes[`player-${member.slot}`] = input.yes as boolean;
      } else if (cmd === "proposeScore") {
        if (r.host !== key) fail("Seul l’hôte peut proposer un autre score.", 403);
        if (!r.state || !canCorrectRound(r.state)) fail("On modifie une manche avant le début de la suivante.", 409);
        if (r.faultVote || r.scoreVote) fail("Un vote est déjà en cours.", 409);
        const correction = readCorrection(r.state!, input.correction);
        if (!correction) fail("Modification du score invalide.");
        if (!correctionChanges(r.state!, correction!)) fail("Ces scores sont déjà ceux de la manche.");
        r.scoreVote = { id: randomHex(6), proposer: member.name, correction: correction!, at: this.now(), votes: { [`player-${member.slot}`]: true } };
        delete r.scoreResult;
      } else if (cmd === "voteScore") {
        const vote = r.scoreVote;
        if (!vote || vote.id !== input.voteId) fail("Ce vote est terminé.", 409);
        if (typeof input.yes !== "boolean") fail("Vote invalide.");
        if (!this.awaitedVoters(r, vote!.votes).includes(member)) fail("Vous ne pouvez pas voter.", 403);
        vote!.votes[`player-${member.slot}`] = input.yes as boolean;
      } else if (cmd === "resume") {
        if (!member.standIn) fail("Vous jouez déjà à votre place.", 409);
        member.standIn = false;
        // The robot finishes a turn it has started; he plays from his next turn.
        if (r.state && r.state.players[r.state.currentPlayerIndex]?.id === `player-${member.slot}`)
          r.robotTurn = `player-${member.slot}`;
        message = "Vous reprenez votre place au prochain tour.";
      } else if (cmd === "leave") {
        if (r.state && r.state.phase !== "game_end") {
          // Keep the seat and the hand for the owner, mark it replaceable, and
          // release this session: the same browser comes back through its
          // identity (which reclaims the seat as long as nobody took it).
          member.left = true;
          member.leftAt = this.now();
          leaving = true;
          // 1.8.3: his agreement to show his hand ends with his departure.
          for (const sp of r.spectators) if (sp.hand?.playerId === `player-${member.slot}`) delete sp.hand;
          this.settle(r);
          delete session.roomId;
          message = r.allowReplacement
            ? "Vous avez quitté la partie. Votre siège peut être repris par un spectateur."
            : "Vous avez quitté la partie. Votre siège reste réservé.";
          if (r.host === key)
            r.host = r.members.find((m) => m.session !== key && !isBot(m) && !m.left)?.session ?? key;
        } else {
          r.members = r.members.filter((m) => m.session !== key);
          delete session.roomId;
          // Robots alone at a table are no game: it goes with the last human.
          if (!r.members.some((m) => !isBot(m))) {
            delete next.rooms[r.id];
            room = undefined;
          } else if (r.host === key) r.host = r.members.find((m) => !isBot(m))!.session;
        }
      } else if (cmd === "addBot" || cmd === "removeBot") {
        if (r.host !== key) fail("Seul l’hôte peut ajouter ou retirer un robot.", 403);
        if (r.state) fail("La partie a déjà commencé.", 409, "table_started");
        const slot = input.slot;
        if (!Number.isInteger(slot) || (slot as number) < 0 || (slot as number) >= r.config.playerCount)
          fail("Place invalide.");
        const taken = r.members.find((m) => m.slot === slot);
        if (cmd === "addBot") {
          const difficulty = input.difficulty as AIDifficulty;
          if (!DIFFICULTIES.includes(difficulty)) fail("Difficulté invalide.");
          if (taken) fail("Cette place est déjà occupée.", 409);
          r.members.push({
            session: `bot:${slot}`,
            slot: slot as number,
            name: `Robot ${(slot as number) + 1}`,
            ready: true,
            bot: { difficulty },
          });
          r.members.sort((a, b) => a.slot - b.slot);
          message = "Robot ajouté.";
        } else {
          if (!taken || !isBot(taken)) fail("Aucun robot à cette place.", 404);
          r.members = r.members.filter((m) => m !== taken);
          message = "Robot retiré.";
        }
      } else if (cmd === "moveSeat") {
        // 1.6.0: any seated human picks a free seat before the start (in 2 contre
        // 2 that also picks the team). Ready flag and host role are kept.
        if (r.state) fail("La partie a déjà commencé.", 409, "table_started");
        const slot = input.slot;
        if (!Number.isInteger(slot) || (slot as number) < 0 || (slot as number) >= r.config.playerCount)
          fail("Place invalide.");
        if (r.members.some((m) => m.slot === slot)) fail("Place occupée.", 409);
        member.slot = slot as number;
        r.members.sort((a, b) => a.slot - b.slot);
        message = "Vous avez changé de place.";
      } else if (cmd === "shuffleSeats") {
        // 1.6.0: the host deals the seats at random (humans and robots).
        if (r.host !== key) fail("Seul l’hôte peut tirer les places au hasard.", 403);
        if (r.state) fail("La partie a déjà commencé.", 409, "table_started");
        const slots = shuffleSlots(r.members.map((m) => m.slot));
        r.members.forEach((m, i) => {
          m.slot = slots[i];
          if (isBot(m)) m.session = `bot:${m.slot}`;
        });
        r.members.sort((a, b) => a.slot - b.slot);
        message = "Places tirées au hasard.";
      } else if (cmd === "readyNext") {
        // 1.6.0: the next round starts when every human at the table is ready.
        if (r.state?.phase !== "round_end") fail("La manche n’est pas terminée.", 409);
        member.readyNext = true;
        if (r.absentVotes) delete r.absentVotes[`player-${member.slot}`];
        message = this.startIfAllReady(r) ?? "Prêt pour la manche suivante.";
      } else if (cmd === "replaceAbsent" || cmd === "voteAbsent") {
        // 1.6.0: nothing happens at zero any more; the host or the table decides.
        const due = this.dueMembers(r).find((m) => `player-${m.slot}` === input.playerId);
        if (!due) fail("Ce joueur n’attend pas de décision.", 409);
        const byHost = this.decidedByHost(r, due!);
        if (cmd === "replaceAbsent") {
          if (!byHost) fail("Le remplacement se décide par vote.", 409);
          if (r.host !== key) fail("Seul l’hôte peut remplacer un joueur absent.", 403);
          message = this.replaceAbsent(r, due!);
        } else {
          if (byHost) fail("Le remplacement est décidé par l’hôte.", 409);
          const electors = this.electorate(r, due!);
          if (!electors.includes(member)) fail("Vous ne votez pas pour ce remplacement.", 403);
          const id = `player-${due!.slot}`;
          const votes = (r.absentVotes ??= {});
          votes[id] = [...new Set([...(votes[id] ?? []), key])];
          message = electors.every((m) => votes[id].includes(m.session))
            ? this.replaceAbsent(r, due!)
            : "Vote enregistré.";
        }
      } else if (cmd === "ready") {
        if (r.state) fail("La partie a déjà commencé.");
        if (typeof input.ready !== "boolean") fail("Statut invalide.");
        member.ready = input.ready as boolean;
      } else if (cmd === "claimHost") {
        if (this.now() - (this.seen.get(r.host) ?? 0) < 30000)
          fail("L’hôte est encore connecté.");
        r.host = key;
        message = "Vous êtes maintenant l’hôte.";
      } else if (cmd === "start") {
        if (r.host !== key) fail("Seul l’hôte peut démarrer.", 403);
        if (
          r.state ||
          r.members.length !== r.config.playerCount ||
          r.members.some(
            (m) =>
              m.left ||
              !m.ready ||
              (!isBot(m) && this.now() - (this.seen.get(m.session) ?? 0) >= PRESENCE_MS),
          )
        )
          fail(
            "Toutes les places doivent être occupées par des joueurs connectés et prêts.",
          );
        const seated = [...r.members].sort((a, b) => a.slot - b.slot);
        let state = engine.createInitialGameState(
          r.config,
          seated.map((m) => m.name),
        );
        state = {
          ...state,
          players: state.players.map((p, i) => ({ ...p, isAI: isBot(seated[i]) })),
        };
        state = engine.performDrawing(state);
        state = engine.startNewRound(state);
        assertDeckIntegrity(state);
        r.state = state;
        this.hooks.onGame?.(startCounts("online", r.config));
        r.config = state.config;
        r.turnSince = this.now();
      } else if (cmd === "action") {
        const state = r.state;
        if (!state) fail("La partie n’a pas commencé.");
        const action = record(input.action),
          type = text(action.type, "Action", 40),
          viewerId = `player-${member.slot}`;
        if (r.faultVote) fail("Vote en cours sur une faute : la partie est en pause.", 409, "fault_vote");
        if (r.scoreVote) fail("Vote en cours sur le score de la manche.", 409, "score_vote");
        // 1.8.1: a carré is returned to the base at any moment by its owner.
        const anyTurn = type === "report" || type === "returnCarre";
        if (
          !anyTurn &&
          state!.players[state!.currentPlayerIndex].id !== viewerId
        )
          fail("Ce n’est pas votre tour.", 403);
        if (
          type !== "report" &&
          (member.standIn || r.robotTurn === viewerId)
        )
          fail(
            member.standIn
              ? "Un robot joue à votre place : touchez « Reprendre ma place »."
              : "Le robot termine ce tour : vous rejouez au prochain tour.",
            409,
            "stand_in",
          );
        let updated = state!;
        switch (type) {
          case "draw":
            updated = engine.drawCard(state!);
            break;
          case "chop":
            updated = engine.chopCard(state!);
            break;
          case "cancelChop":
            updated = engine.rejectChop(state!);
            break;
          case "takeBack":
            updated = engine.takeBackCombinations(state!);
            break;
          case "confirmOpening":
            updated = engine.confirmOpening(state!);
            break;
          case "discard":
            if (
              action.faceDown !== undefined &&
              typeof action.faceDown !== "boolean"
            )
              fail("Défausse invalide.");
            updated = engine.discard(
              state!,
              text(action.cardId, "Carte"),
              action.faceDown === true,
            );
            break;
          case "place": {
            if (action.kind !== "tierce" && action.kind !== "carre")
              fail("Combinaison invalide.");
            let placement: JokerPlacement | undefined;
            if (action.jokerPlacement) {
              const p = record(action.jokerPlacement),
                rep = record(p.represents);
              if (
                !Number.isInteger(p.position) ||
                Number(p.position) < 0 ||
                Number(p.position) > 107 ||
                !RANKS.includes(rep.rank as never) ||
                !SUITS.includes(rep.suit as never)
              )
                fail("Position du Joker invalide.");
              placement = {
                jokerId: text(p.jokerId, "Joker"),
                position: Number(p.position),
                represents: {
                  rank: rep.rank as JokerPlacement["represents"]["rank"],
                  suit: rep.suit as JokerPlacement["represents"]["suit"],
                },
              };
            }
            updated = engine.placeCombination(
              state!,
              ids(action.cardIds),
              action.kind as "tierce" | "carre",
              placement,
            );
            break;
          }
          case "add":
            if (
              action.side !== undefined &&
              action.side !== "higher" &&
              action.side !== "lower"
            )
              fail("Côté du Joker invalide.");
            updated = engine.addToCombination(
              state!,
              text(action.cardId, "Carte"),
              text(action.comboId, "Combinaison"),
              action.side as "higher" | "lower" | undefined,
            );
            break;
          case "recover":
            updated = engine.recoverJoker(
              state!,
              text(action.comboId, "Combinaison"),
              ids(action.cardIds),
            );
            break;
          case "returnCarre":
            updated = engine.returnCarreToBase(
              state!,
              text(action.comboId, "Combinaison"),
              viewerId,
            );
            break;
          case "report": {
            const fault = engine.REPORTABLE_FAULTS.find(
              (f) => f.type === action.fault,
            );
            if (!fault) fail("Faute inconnue.");
            const voting = r.faultDecision === "vote"
              ? this.openFaultVote(r, viewerId, text(action.accusedId, "Joueur"), fault!.type)
              : null;
            if (voting !== null) {
              message = voting;
              break;
            }
            const result = engine.reportFault(
              state!,
              viewerId,
              text(action.accusedId, "Joueur"),
              fault!.type,
            );
            updated = result.state;
            message = result.message;
            break;
          }
          default:
            fail("Action inconnue.");
        }
        if (updated === state && type === "discard")
          fail(engine.ruleRefusal(state!, String(action.cardId)) ?? "Défausse refusée par les règles du jeu.", 422);
        if (updated === state && type !== "report")
          fail(
            "Action refusée par les règles du jeu. Vérifiez l’ouverture, la carte CHOP et la sélection.",
            422,
          );
        assertDeckIntegrity(updated);
        if (type !== "report") {
          // An out-of-turn carré return does not restart the current player's clock.
          if (state!.players[state!.currentPlayerIndex].id === viewerId)
            this.markTurn(r, state!, updated);
          if (r.absentVotes) delete r.absentVotes[viewerId];
        }
        markRoundEnd(r, state!, updated, this.now());
        this.countRound(r, state!, updated);
        r.state = updated;
      } else fail("Commande inconnue.");
    }
    if (room && this.faultVoteOver(room)) this.closeFaultVote(room);
    if (room && this.scoreVoteOver(room)) this.closeScoreVote(room);
    if (room) {
      room.revision++;
      room.updated = this.now();
      room.actedAt = this.now();
    }
    session.requests.push(requestId);
    session.requests = session.requests.slice(-128);
    session.expires = this.now() + 30 * 86400000;
    this.save(next);
    if (leaving) this.seen.delete(key);
    else this.seen.set(key, this.now());
    return { snapshot: this.snapshot(token), message };
  }
}
