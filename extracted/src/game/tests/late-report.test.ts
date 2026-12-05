import { describe, expect, it } from 'vitest';
import { reportFault, startNewRound } from '../core/engine';
import type { CompletedTurnActionSnapshot, GameConfig, GameState } from '../core/types';
import { card, playingState } from './engine-fixture';

/** Round just won by P0 (RS); P1's last turn was a playable discard after opening. */
function afterRami(config: Partial<GameConfig> = {}): GameState {
  const base = playingState({ playerCount: 2, ...config }, [[], [card('5', 'hearts'), card('9', 'clubs')]]);
  const snapshot: CompletedTurnActionSnapshot = {
    id: 'snap-p1', roundNumber: 1, playerId: base.players[1].id,
    discardedCardId: 'Kd', discardedCard: card('K', 'diamonds', 'Kd'),
    wasOpenedBeforeDiscard: true, wasDiscardPlayable: true,
    openingHadNaturalTierce: true, invalidCombinationIds: [], unrecoveredCarreResponsibleIds: [],
  };
  const scores = { [base.players[0].id]: 0, [base.players[1].id]: 20 };
  return {
    ...base,
    phase: 'round_end',
    turnState: null,
    players: base.players.map((p, i) => ({ ...p, status: 'opened', score: scores[p.id] + (i === 1 ? 100 : 0), roundScores: [scores[p.id]] })),
    roundResults: [{ winnerId: base.players[0].id, endType: 'RS', scores, scoreBreakdown: { [base.players[1].id]: [{ label: '2 cartes restantes × 10', points: 20 }] }, faults: [] }],
    lastCompletedTurnActionsByPlayer: { [base.players[1].id]: snapshot },
  };
}

describe('late reports (1.6.0)', () => {
  it('a fault can be reported after a rami and counts in the round', () => {
    const state = afterRami();
    const [a, b] = state.players;
    const result = reportFault(state, a.id, b.id, 'playable_discard');
    expect(result.valid).toBe(true);
    const penalty = state.config.playableDiscardPenalty;
    expect(result.state.phase).toBe('round_end');
    expect(result.state.roundResults).toHaveLength(1);
    expect(result.state.roundResults[0].scores[b.id]).toBe(20 + penalty);
    expect(result.state.roundResults[0].scoreBreakdown?.[b.id]?.some(item => item.points === penalty)).toBe(true);
    const after = result.state.players.find(p => p.id === b.id)!;
    expect(after.score).toBe(120 + penalty);
    expect(after.roundScores).toEqual([20 + penalty]);
    expect(reportFault(result.state, a.id, b.id, 'playable_discard').valid).toBe(false);
  });

  it('a late report that reaches the target score ends the game', () => {
    const state = afterRami({ targetScore: 200, playableDiscardPenalty: 100 });
    const [a, b] = state.players;
    const result = reportFault(state, a.id, b.id, 'playable_discard');
    expect(result.valid).toBe(true);
    expect(result.state.players.find(p => p.id === b.id)!.score).toBeGreaterThanOrEqual(200);
    expect(startNewRound(result.state).phase).toBe('game_end');
  });

  it('the same fault is counted once, whoever reports it (review 1.6.0)', () => {
    const base = afterRami({ playerCount: 3 });
    const [a, b, c] = base.players;
    const first = reportFault(base, a.id, b.id, 'playable_discard');
    expect(first.valid).toBe(true);
    const second = reportFault(first.state, c.id, b.id, 'playable_discard');
    expect(second.valid).toBe(false);
    expect(second.state.players.find(p => p.id === b.id)!.score).toBe(first.state.players.find(p => p.id === b.id)!.score);
    expect(second.state.faults).toHaveLength(1);
  });
});
