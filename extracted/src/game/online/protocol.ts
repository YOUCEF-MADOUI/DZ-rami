import type { DrawVisualEvent } from "../../components/presentation/table-motion";
import type {
  GameConfig,
  Combination,
  JokerPlacement,
  FaultType,
} from "../core/types";
import type { projectPlayerView } from "../core/public-view";
import type { CorrectionRow, RoundCorrection } from "../core/round-correction";
import type { AvailableActions } from "../core/engine";
export type OnlineAction =
  | {
      type:
        | "draw"
        | "chop"
        | "cancelChop"
        | "confirmOpening"
        | "takeBack";
    }
  | { type: "discard"; cardId: string; faceDown?: boolean }
  | {
      type: "place";
      cardIds: string[];
      kind: "tierce" | "carre";
      jokerPlacement?: JokerPlacement;
    }
  | { type: "add"; cardId: string; comboId: string; side?: "higher" | "lower" }
  | { type: "recover"; comboId: string; cardIds: string[] }
  | { type: "returnCarre"; comboId: string }
  | { type: "report"; accusedId: string; fault: FaultType }
  | { type: "stopWatching" }
  /** 1.5.0: an absent player replaced by a robot takes his seat back. */
  | { type: "resume" }
  /** 1.6.0: ready for the next round (top-level command readyNext). */
  | { type: "readyNext" }
  /** 1.6.0: absent player decision (top-level commands). */
  | { type: "replaceAbsent"; playerId: string }
  | { type: "voteAbsent"; playerId: string }
  /** 1.8.3: vote on a reported fault (top-level command). */
  | { type: "voteFault"; voteId: string; yes: boolean }
  /** 1.8.6: the host proposes other scores for the last round, the table votes (top-level commands). */
  | { type: "proposeScore"; correction: RoundCorrection }
  | { type: "voteScore"; voteId: string; yes: boolean }
  /** 1.8.3: a spectator asks to see a hand, its player answers, either one stops (top-level commands). */
  | { type: "askHand"; playerId: string }
  | { type: "answerHand"; spectatorId: string; accept: boolean }
  | { type: "stopHand"; spectatorId?: string }
  | { type: "replace"; slot?: number };
/** `watching`: the player whose hand this spectator sees, with his agreement (told to the whole table). */
export interface RoomSpectator { name: string; connected: boolean; watching?: string }
export interface RoomSummary {
  id: string;
  name: string;
  variant: "classic" | "teams";
  capacity: number;
  count: number;
  status: "waiting" | "full" | "playing" | "finished";
  /** Number of watchers (detail is in RoomView). */
  spectatorCount: number;
}
export interface OnlineGame extends ReturnType<typeof projectPlayerView> {
  draw: DrawVisualEvent | null;
  pristine: boolean;
  viewerId: string;
  roundNumber: number;
  suite: number;
  lastOpeningTotal: number;
  vierge: number;
  turnPhase: string | null;
  myDraft: Combination[];
  actions: AvailableActions | null;
  chopPending: boolean;
  /** 1.8.1: « Reprendre » may still undo the opening validated this turn. */
  canUndoOpening?: boolean;
  /** 1.8.1: carrés this player may return to the base now, even off turn. */
  returnableCarreIds?: string[];
  /** 1.8.5: CHOP malus waiting on this player this round, for him only. */
  myChopMalus?: number;
  /** Same condition the local screen uses to explain a CHOP that must open. */
  chopMustOpen: boolean;
}
/** 1.8.6: scores each RS / RJ would give, by player id then score line. */
export type CorrectionOptions = Record<"RS" | "RJ", Record<string, Record<string, number>>>;
export interface RoomView extends RoomSummary {
  /** "player" when this client holds a seat, "spectator" when it only watches. */
  viewerRole: "player" | "spectator";
  /** Table option: a spectator may take the seat of a player who left. */
  allowReplacement: boolean;
  spectators: RoomSpectator[];
  /** Seats whose owner explicitly left a started game, with their position. */
  /** Seats a spectator may take; `standIn`: a robot plays it on timeout, the player may still be there. */
  leftSeats: { slot: number; name: string; standIn?: boolean }[];
  /** True when this spectator may take a seat right now. */
  canReplace: boolean;
  canReplaceSlot?: number;
  private: boolean;
  revision: number;
  hostPlayerId: string;
  viewerId: string;
  config: GameConfig;
  members: {
    playerId: string;
    name: string;
    ready: boolean;
    connected: boolean;
    seat: string;
    /** 1.5.0: robot seat and its difficulty. */
    bot?: { difficulty: "easy" | "normal" | "hard" };
    /** 1.5.0: a robot plays this absent player's seat. */
    standIn?: boolean;
    /** 1.8.0: public profile id of a human player (never for a robot). */
    profileId?: string;
  }[];
  /** 1.5.0: absent-player timer of this table, in minutes (0 = off). */
  absentMinutes: number;
  /** 1.6.0: who decides to replace an absent player. */
  absentReplace: "host" | "vote";
  /** 1.8.3: who decides a reported fault. */
  faultDecision: "game" | "vote";
  /** 1.8.3: the vote in progress (the game is paused). */
  faultVote?: { id: string; accuserId: string; accusedId: string; fault: FaultType; yes: number; no: number; voters: number; leftMs: number; canVote: boolean; voted?: boolean };
  /** 1.8.3: outcome of the last vote, for a few seconds. */
  faultResult?: { id: string; text: string; confirmed: boolean; yes: number; no: number };
  /** 1.8.6, host only: the last round can be corrected now. */
  correction?: CorrectionOptions;
  /** 1.8.6: proposed scores of the last round; everybody must say yes. */
  scoreVote?: { id: string; title: string; proposer: string; rows: CorrectionRow[]; yes: number; voters: number; leftMs: number; canVote: boolean; voted?: boolean };
  /** 1.8.6: outcome of that vote, for a few seconds. */
  scoreResult?: { id: string; text: string; accepted: boolean };
  /** 1.8.3, player: spectators asking to see his hand, and those who see it. */
  handRequests?: { id: string; name: string }[];
  handViewers?: { id: string; name: string }[];
  /** 1.8.3, spectator: his own request. */
  handView?: { playerId: string; status: "asked" | "granted" | "refused" };
  /** 1.6.0: between rounds, who is ready for the next one. */
  nextRound?: { readyIds: string[]; waiting: string[]; meReady: boolean };
  /** 1.6.0: players whose absent countdown ended, waiting for the host or a vote. */
  absentDue?: { playerId: string; name: string; votes: number; needed: number; canDecide: boolean; voted: boolean }[];
  /** 1.5.0: countdown of the current player, shown while he is offline or idle. */
  absent?: { playerId: string; leftMs: number };
  game: OnlineGame | null;
}
export interface OnlineSnapshot {
  serial: number;
  name: string;
  room: RoomView | null;
  tables: RoomSummary[];
  retentionMinutes: number;
  /** 1.8.1: why this player's table was closed (shown for a few minutes). */
  notice?: { text: string; at: number };
}

/** Opaque session token / device identity format. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,200}$/;
