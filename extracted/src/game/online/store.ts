/**
 * Shape of the online server's state and how it is persisted. Platform-neutral:
 * the Durable Object, the Node file store and the tests all plug in here.
 */
import type { RoundCorrection } from "../core/round-correction";
import type { AIDifficulty, FaultType, GameConfig, GameState } from "../core/types";

export interface Session {
  name: string;
  expires: number;
  roomId?: string;
  requests: string[];
  /** Stable bearer identity of the browser/device, independent of the session. */
  identity?: string;
  /** 1.8.1: why the player's table disappeared (shown for a few minutes). */
  notice?: { text: string; at: number };
}
export interface Member {
  session: string;
  slot: number;
  name: string;
  ready: boolean;
  /** Identity that owns this seat, so the same player can always come back. */
  identity?: string;
  /** True after an explicit leave during a started game (seat can be replaced). */
  left?: boolean;
  leftAt?: number;
  /** 1.5.0: robot seat added by the host (always connected and ready, played by the server). */
  bot?: { difficulty: AIDifficulty };
  /** 1.5.0: the absent-player timer ran out; a robot plays this seat until the player resumes. */
  standIn?: boolean;
  /** 1.6.0: pressed "Prêt pour la manche suivante" at the end of the round. */
  readyNext?: boolean;
}
/** A robot seat: never counts as a present human. */
export const isBot = (member: Pick<Member, "bot">): boolean => Boolean(member.bot);
export interface Spectator {
  session: string;
  name: string;
  identity?: string;
  /** 1.8.3: the hand this watcher asked to see. Only the player who holds `session` can grant it. */
  hand?: { id: string; playerId: string; session: string; status: "asked" | "granted" | "refused"; at: number };
}
/** 1.8.3: a reported fault the table is voting on; the game is paused meanwhile. */
export interface FaultVote {
  id: string;
  accuserId: string;
  accusedId: string;
  fault: FaultType;
  at: number;
  /** player id -> yes / no. */
  votes: Record<string, boolean>;
}
/** 1.8.6: other scores proposed by the host for the last round. */
export interface ScoreVote {
  id: string;
  proposer: string;
  correction: RoundCorrection;
  at: number;
  /** player id -> yes / no. */
  votes: Record<string, boolean>;
}
export interface Room {
  id: string;
  name: string;
  private: boolean;
  passwordHash?: string;
  config: GameConfig;
  host: string;
  members: Member[];
  /** Watchers: public information only, plus the one hand its player agreed to show. */
  spectators: Spectator[];
  /** Table option: a spectator may take the seat of a player who left. */
  allowReplacement: boolean;
  state: GameState | null;
  revision: number;
  updated: number;
  /** 1.5.0: minutes an absent player has to play before a robot takes the seat (0 = off). */
  absentMinutes?: number;
  /** 1.5.0: start of the current turn, or the current player's last action. */
  turnSince?: number;
  /** 1.5.0: player id whose current turn the robot finishes (he resumed during it). */
  robotTurn?: string;
  /** 1.6.0: who decides to replace an absent player once his countdown ends (absent = host). */
  absentReplace?: "host" | "vote";
  /** 1.8.3: who decides a reported fault (absent = the game checks). */
  faultDecision?: "game" | "vote";
  faultVote?: FaultVote;
  /** 1.8.3: outcome of the last vote, announced to the table. */
  faultResult?: { id: string; text: string; confirmed: boolean; yes: number; no: number; at: number };
  scoreVote?: ScoreVote;
  scoreResult?: { id: string; text: string; accepted: boolean; at: number };
  /** 1.6.0: when the current round ended (start of the ready phase). */
  roundEndSince?: number;
  /** 1.6.0: absent player id -> sessions that voted to replace him. */
  absentVotes?: Record<string, string[]>;
  /** 1.6.0: due players already announced (one push when a countdown ends). */
  absentDueKey?: string;
  /** 1.8.1: last command of a player on this table (robot moves excluded). */
  actedAt?: number;
}
export interface Store {
  sequence?: number;
  version: 1;
  sessions: Record<string, Session>;
  rooms: Record<string, Room>;
}

/**
 * Entry-level changes. Keys: `meta`, `room:<id>`, `session:<sha256>`; values
 * are JSON. Only modified entries are listed, so a write touches a few rows.
 */
export interface StoreChanges {
  sequence: number;
  put: Record<string, string>;
  remove: string[];
}

export interface OnlinePersistence {
  load(): Store | null;
  write(changes: StoreChanges): void;
}

function entries(store: Store): Map<string, string> {
  const out = new Map<string, string>();
  out.set("meta", JSON.stringify({ version: store.version, sequence: store.sequence ?? 0 }));
  for (const [key, session] of Object.entries(store.sessions))
    out.set(`session:${key}`, JSON.stringify(session));
  for (const [id, room] of Object.entries(store.rooms))
    out.set(`room:${id}`, JSON.stringify(room));
  return out;
}

export function diffStore(prev: Store, next: Store): StoreChanges {
  const before = entries(prev),
    after = entries(next);
  const put: Record<string, string> = {};
  for (const [key, value] of after) if (before.get(key) !== value) put[key] = value;
  const remove = [...before.keys()].filter((key) => !after.has(key));
  return { sequence: next.sequence ?? 0, put, remove };
}

export function storeFromEntries(source: Iterable<[string, string]>): Store | null {
  let meta: { version: 1; sequence?: number } | null = null;
  const sessions: Store["sessions"] = {},
    rooms: Store["rooms"] = {};
  for (const [key, value] of source) {
    if (key === "meta") meta = JSON.parse(value);
    else if (key.startsWith("session:")) sessions[key.slice(8)] = JSON.parse(value);
    else if (key.startsWith("room:")) rooms[key.slice(5)] = JSON.parse(value);
  }
  if (!meta) return null;
  return { version: meta.version, sequence: meta.sequence, sessions, rooms };
}

/** In-memory persistence: tests, and the future LAN host. */
export class MemoryPersistence implements OnlinePersistence {
  writes = 0;
  lastChanges: StoreChanges | null = null;
  constructor(readonly entries: Map<string, string> = new Map()) {}
  load(): Store | null {
    return storeFromEntries(this.entries);
  }
  write(changes: StoreChanges): void {
    for (const [key, value] of Object.entries(changes.put)) this.entries.set(key, value);
    for (const key of changes.remove) this.entries.delete(key);
    this.writes++;
    this.lastChanges = changes;
  }
}
