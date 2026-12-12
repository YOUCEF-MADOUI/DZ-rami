// @vitest-environment node
// 1.8.1: when each fault can be reported.
// - Playable discard: only before the next player draws or chops.
// - Invalid combination, carré not recovered, insufficient opening: any time
//   until the next round starts, even after the accused played again.
import { describe, expect, it } from 'vitest';
import { reportFault, startNewRound } from '../core/engine';
import type { CompletedTurnActionSnapshot, GameState } from '../core/types';
import { card, playingState, turnState } from './engine-fixture';

function snap(id: string, playerId: string, over: Partial<CompletedTurnActionSnapshot> = {}): CompletedTurnActionSnapshot {
  return {
    id, roundNumber: 1, playerId,
    discardedCardId: 'Kd', discardedCard: card('K', 'diamonds', 'Kd'),
    wasOpenedBeforeDiscard: true, wasDiscardPlayable: false,
    openingHadNaturalTierce: true, invalidCombinationIds: [], unrecoveredCarreResponsibleIds: [],
    ...over,
  };
}

/** 3 players; P1 just finished his turn, P2 is to play. */
function afterP1(last: CompletedTurnActionSnapshot, history: CompletedTurnActionSnapshot[] = [], drawn = false): GameState {
  const base = playingState({ playerCount: 3 }, [[card('5', 'hearts', 'a5')], [card('6', 'hearts', 'b6'), card('7', 'clubs', 'b7')], [card('8', 'hearts', 'c8')]]);
  const [, b, c] = base.players;
  return {
    ...base,
    players: base.players.map((p) => ({ ...p, status: 'opened' as const })),
    currentPlayerIndex: 2,
    turnState: turnState(c.id, drawn ? 'playing' : 'must_draw', { hasDrawn: drawn }),
    lastCompletedTurnAction: last,
    lastCompletedTurnActionsByPlayer: { [b.id]: last },
    faultHistoryByPlayer: { [b.id]: history },
  };
}

describe('report windows (1.8.1)', () => {
  it('a playable discard is reported before the next player draws: the round ends', () => {
    const state = afterP1(snap('t2', 'player-1', { wasDiscardPlayable: true }));
    const [a, b] = state.players;
    const result = reportFault(state, a.id, b.id, 'playable_discard');
    expect(result.valid).toBe(true);
    expect(result.state.faults.some((f) => f.playerId === b.id)).toBe(true);
  });

  it('once the next player has drawn or chopped, the playable discard can no longer be reported', () => {
    const state = afterP1(snap('t2', 'player-1', { wasDiscardPlayable: true }), [], true);
    const [a, b] = state.players;
    const result = reportFault(state, a.id, b.id, 'playable_discard');
    expect(result.valid).toBe(false);
    expect(result.message).toContain('trop tard');
    expect(result.state.faults).toHaveLength(state.faults.length);
  });

  it('an invalid combination from an earlier turn is still reportable after the accused played again', () => {
    const earlier = snap('t1', 'player-1', { invalidCombinationIds: ['bad'] });
    const state = afterP1(snap('t2', 'player-1'), [earlier], true);
    const [a, b] = state.players;
    const result = reportFault(state, a.id, b.id, 'invalid_combination');
    expect(result.valid).toBe(true);
  });

  it('an insufficient opening from an earlier turn is still reportable', () => {
    const opening = snap('t1', 'player-1', { openedThisTurn: true, openingValue: 20, openingThreshold: 51, openingTotal: 20, openingSuiteThreshold: 71 });
    const state = afterP1(snap('t2', 'player-1'), [opening], true);
    const [a, b] = state.players;
    expect(reportFault(state, a.id, b.id, 'insufficient_vierge').valid).toBe(true);
  });

  it('a carré not recovered on an earlier turn is still reportable', () => {
    const earlier = snap('t1', 'player-1', { unrecoveredCarreResponsibleIds: ['player-1'] });
    const state = afterP1(snap('t2', 'player-1'), [earlier], true);
    const [a, b] = state.players;
    expect(reportFault(state, a.id, b.id, 'carre_not_recovered').valid).toBe(true);
  });

  it('the history starts empty with each new round', () => {
    const earlier = snap('t1', 'player-1', { invalidCombinationIds: ['bad'] });
    const state = afterP1(snap('t2', 'player-1'), [earlier], true);
    const next = startNewRound({ ...state, phase: 'round_end', turnState: null });
    expect(next.faultHistoryByPlayer ?? {}).toEqual({});
  });
});
