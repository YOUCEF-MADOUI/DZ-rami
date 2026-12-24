/**
 * 1.8.6: the table may correct the last round by a unanimous vote. The host
 * picks a base (the scores as they are, RS / RJ given to a player, or a fault of
 * 100 / 200) and adds or removes points by steps of 10.
 */
import { calculateRoundScores } from './engine';
import { isChopMalus, isTeamMode, scoreEntries, settleTeamScores, TEAM_IDS, teamOf } from './team-rules';
import type { GameState, RoundResult } from './types';

export type CorrectionBase =
  | { kind: 'keep' }
  | { kind: 'win'; playerId: string; endType: 'RS' | 'RJ' }
  | { kind: 'fault'; playerId: string; points: 100 | 200 };
/** `adjust`: score line (player, or team in 2 contre 2) -> points added. */
export interface RoundCorrection { base: CorrectionBase; adjust: Record<string, number> }
export interface CorrectionRow { id: string; name: string; before: number; after: number; total: number }

export const ADJUST_STEP = 10;
export const ADJUST_MAX = 500;

/** Only the round that just ended: its hands are still there to count the cards. */
export function canCorrectRound(state: Pick<GameState, 'phase' | 'roundResults'>): boolean {
  return (state.phase === 'round_end' || state.phase === 'game_end') && state.roundResults.length > 0;
}

/** Checks a correction received from a browser; null when it is not acceptable. */
export function readCorrection(state: GameState, value: unknown): RoundCorrection | null {
  const input = value as { base?: Record<string, unknown>; adjust?: unknown } | null;
  if (!input || typeof input !== 'object' || !input.base || typeof input.base !== 'object') return null;
  const { kind, playerId, endType, points } = input.base;
  const known = state.players.some(p => p.id === playerId);
  let base: CorrectionBase;
  if (kind === 'keep') base = { kind };
  else if (kind === 'win' && known && (endType === 'RS' || endType === 'RJ')) base = { kind, playerId: playerId as string, endType };
  else if (kind === 'fault' && known && (points === 100 || points === 200)) base = { kind, playerId: playerId as string, points };
  else return null;
  const raw = input.adjust ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const ids = scoreEntries(state).map(e => e.id);
  const adjust: Record<string, number> = {};
  for (const [id, delta] of Object.entries(raw as Record<string, unknown>)) {
    if (!ids.includes(id) || typeof delta !== 'number' || !Number.isInteger(delta) || delta % ADJUST_STEP !== 0 || Math.abs(delta) > ADJUST_MAX) return null;
    if (delta !== 0) adjust[id] = delta;
  }
  return { base, adjust };
}

function baseResult(state: GameState, base: CorrectionBase): RoundResult {
  const last = state.roundResults.at(-1)!;
  if (base.kind === 'keep') return last;
  const teams = isTeamMode(state.config);
  const player = state.players.find(p => p.id === base.playerId)!;
  if (base.kind === 'win') {
    const side = state.players.filter(p => p.id === player.id || (teams && teamOf(p) === teamOf(player))).map(p => p.id);
    // Whoever gets RS / RJ scores 0. A round ended by a fault is replaced, its fault with it.
    const faults = state.faults.filter(f => !side.includes(f.playerId) && (last.endType !== 'fault' || isChopMalus(f)));
    return calculateRoundScores({ ...state, faults }, player.id, base.endType);
  }
  const keys: string[] = teams ? [...TEAM_IDS] : state.players.map(p => p.id);
  const guilty = teams ? teamOf(player) : player.id;
  return {
    winnerId: null,
    endType: 'fault',
    scores: Object.fromEntries(keys.map(k => [k, k === guilty ? base.points : 0])),
    scoreBreakdown: Object.fromEntries(keys.map(k => [k, k === guilty ? [{ label: `Faute de ${player.name}`, points: base.points }] : []])),
    ...(teams ? { teamScoreVersion: 2 } : {}),
    faults: [],
  };
}

function correctedResult(state: GameState, correction: RoundCorrection): RoundResult {
  const base = baseResult(state, correction.base);
  const scores = { ...base.scores }, scoreBreakdown = { ...base.scoreBreakdown };
  for (const [id, delta] of Object.entries(correction.adjust)) {
    scores[id] = (scores[id] ?? 0) + delta;
    scoreBreakdown[id] = [...(scoreBreakdown[id] ?? []), { label: 'Ajustement', points: delta }];
  }
  return { ...base, scores, scoreBreakdown, corrected: true };
}

/** What every player reads before voting. */
export function correctionRows(state: GameState, correction: RoundCorrection): CorrectionRow[] {
  const last = state.roundResults.at(-1)!, next = correctedResult(state, correction);
  return scoreEntries(state).map(e => {
    const before = last.scores[e.id] ?? 0, after = next.scores[e.id] ?? 0;
    return { id: e.id, name: e.name, before, after, total: e.score - before + after };
  });
}

/** True when the vote would change something (a score, or who has the RS / RJ). */
export function correctionChanges(state: GameState, correction: RoundCorrection): boolean {
  const last = state.roundResults.at(-1)!, next = correctedResult(state, correction);
  return next.winnerId !== last.winnerId || next.endType !== last.endType || correctionRows(state, correction).some(r => r.before !== r.after);
}

export function correctionTitle(state: Pick<GameState, 'players'>, { base, adjust }: RoundCorrection): string {
  const name = base.kind === 'keep' ? '' : state.players.find(p => p.id === base.playerId)?.name ?? 'Joueur';
  if (base.kind === 'keep') return 'Points modifiés';
  return `${base.kind === 'win' ? base.endType : `Faute ${base.points}`} à ${name}${Object.keys(adjust).length ? ' + points modifiés' : ''}`;
}

/**
 * Replaces the last round. A game that had ended goes on if nobody is at the
 * limit any more; a limit reached by a correction ends the game when the next
 * round would start (same rule as a late fault report).
 */
export function applyCorrection(state: GameState, correction: RoundCorrection): GameState {
  const last = state.roundResults.at(-1)!, result = correctedResult(state, correction);
  const roundResults = [...state.roundResults.slice(0, -1), result];
  let next: GameState = { ...state, roundResults };
  if (isTeamMode(state.config)) next = settleTeamScores(next);
  else next.players = state.players.map(p => ({
    ...p,
    score: p.score - (last.scores[p.id] ?? 0) + (result.scores[p.id] ?? 0),
    roundScores: roundResults.map(r => r.scores[p.id] ?? 0),
  }));
  const target = Math.min(3000, state.config.targetScore ?? 0);
  if (next.phase === 'game_end' && !(target > 0 && next.players.some(p => p.score >= target))) next = { ...next, phase: 'round_end' };
  return next;
}
