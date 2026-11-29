/**
 * Which sounds a game transition plays, worked out by comparing two frames of
 * the public table. The engine is untouched; local and online games share it.
 */
import type { SoundName } from './sounds';

export interface SoundFrame {
  roundNumber: number;
  phase: string;
  currentPlayerId: string | null;
  discardCount: number;
  handCounts: Record<string, number>;
  /** Winners of the last finished round, partner included in 2 contre 2. */
  roundWinnerIds: string[];
  /** No action played yet this round (a brand-new game). */
  pristine: boolean;
}

export interface SoundEvent {
  name: SoundName;
  volume: number;
  delayMs?: number;
}

/** Other players' cards are heard softer than mine. */
export const OTHERS_VOLUME = 0.4;
/** The shuffle starts once the round jingle has begun. */
const DEAL_DELAY_MS = 900;
const ENDED = new Set(['round_end', 'game_end']);

const opening = (): SoundEvent[] => [
  { name: 'round', volume: 1 },
  { name: 'deal', volume: 1, delayMs: DEAL_DELAY_MS },
];

export function soundEvents(prev: SoundFrame | null, next: SoundFrame, mine: (playerId: string) => boolean): SoundEvent[] {
  if (!prev) return next.pristine && next.phase === 'playing' ? opening() : [];
  if (next.roundNumber > prev.roundNumber) return opening();
  if (next.roundNumber !== prev.roundNumber) return [];
  const out: SoundEvent[] = [];
  const volumeOf = (id: string | null) => (id && mine(id) ? 1 : OTHERS_VOLUME);

  if (!ENDED.has(next.phase)) {
    const actor = prev.currentPlayerId;
    if (actor && (next.handCounts[actor] ?? 0) > (prev.handCounts[actor] ?? 0)) out.push({ name: 'draw', volume: volumeOf(actor) });
  }
  if (next.discardCount > prev.discardCount) out.push({ name: 'discard', volume: volumeOf(prev.currentPlayerId) });
  if (!ENDED.has(next.phase) && next.currentPlayerId && next.currentPlayerId !== prev.currentPlayerId && mine(next.currentPlayerId))
    out.push({ name: 'turn', volume: 1 });
  if (ENDED.has(next.phase) && !ENDED.has(prev.phase) && next.roundWinnerIds.some(mine)) out.push({ name: 'victory', volume: 1 });
  return out;
}

/** Shape shared by the local public view and the online game view. */
interface ViewLike {
  config: { variant?: string };
  phase: string;
  currentPlayerId: string;
  discardPile: unknown[];
  players: { id: string; seat: string; handCount: number }[];
  roundResults: { winnerId?: string | null }[];
}

const teamOfSeat = (seat: string) => (seat === 'south' || seat === 'north' ? 1 : 2);

export function frameFromView(view: ViewLike, roundNumber: number, pristine: boolean): SoundFrame {
  const winnerId = ENDED.has(view.phase) ? view.roundResults[view.roundResults.length - 1]?.winnerId ?? null : null;
  const winner = view.players.find(p => p.id === winnerId);
  const roundWinnerIds = !winner
    ? []
    : view.config.variant === 'teams'
      ? view.players.filter(p => teamOfSeat(p.seat) === teamOfSeat(winner.seat)).map(p => p.id)
      : [winner.id];
  return {
    roundNumber,
    phase: view.phase,
    currentPlayerId: view.currentPlayerId ?? null,
    discardCount: view.discardPile.length,
    handCounts: Object.fromEntries(view.players.map(p => [p.id, p.handCount])),
    roundWinnerIds,
    pristine,
  };
}
