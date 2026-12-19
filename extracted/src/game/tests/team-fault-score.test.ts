// @vitest-environment node
// 1.8.3: in 2 contre 2 a reported fault costs the team its penalty only, and a
// fault may be confirmed or refused by the vote of the table.
import { describe, expect, it } from 'vitest';
import { calculateRoundScores, reportFault, reportFaultByVote } from '../core/engine';
import { scoreEntries } from '../core/team-rules';
import type { CompletedTurnActionSnapshot, Fault, GameState } from '../core/types';
import { card, playingState } from './engine-fixture';

/** 4 opened players; P1 just discarded (playable or not). */
function afterDiscard(playable: boolean, variant: 'teams' | 'classic' = 'teams'): GameState {
  const hands = [[card('2', 'clubs')], [card('3', 'clubs'), card('4', 'clubs')], [card('5', 'clubs')], [card('6', 'clubs')]];
  const base = playingState({ playerCount: 4, variant }, hands, 'must_draw');
  const snapshot: CompletedTurnActionSnapshot = {
    id: 'snap-p1', roundNumber: 1, playerId: 'player-1',
    discardedCardId: 'Kd', discardedCard: card('K', 'diamonds', 'Kd'),
    wasOpenedBeforeDiscard: true, wasDiscardPlayable: playable,
    openingHadNaturalTierce: true, invalidCombinationIds: [], unrecoveredCarreResponsibleIds: [],
  };
  return { ...base, players: base.players.map(p => ({ ...p, status: 'opened' as const })), lastCompletedTurnAction: snapshot, lastCompletedTurnActionsByPlayer: { 'player-1': snapshot } };
}
const teams = (state: GameState) => scoreEntries(state).map(e => e.score);

describe('2 contre 2: score of a fault (1.8.3)', () => {
  it('the team takes 100, not its cards on top', () => {
    const { state, valid } = reportFault(afterDiscard(true), 'player-0', 'player-1', 'playable_discard');
    expect(valid).toBe(true);
    expect(teams(state)).toEqual([0, 100]);
    expect(state.roundResults[0].scoreBreakdown!['team-2']).toHaveLength(1);
    expect(state.players.map(p => p.score)).toEqual([0, 100, 0, 100]);
  });

  it('reported by the partner: the same team pays', () => {
    const { state } = reportFault(afterDiscard(true), 'player-3', 'player-1', 'playable_discard');
    expect(teams(state)).toEqual([0, 100]);
  });

  it('nobody wins a round ended by a fault (1.8.4)', () => {
    for (const variant of ['teams', 'classic'] as const) {
      const { state } = reportFault(afterDiscard(true, variant), 'player-0', 'player-1', 'playable_discard');
      expect(state.roundResults[0]).toMatchObject({ winnerId: null, endType: 'fault' });
    }
  });

  it('a CHOP malus never counts in 2 contre 2', () => {
    const malus: Fault = { id: 'chop:1:player-1:x:0', playerId: 'player-1', type: 'other_violation', penalty: 50, description: 'Malus CHOP' };
    const base = { ...afterDiscard(true), faults: [malus] };
    expect(teams(reportFault(base, 'player-0', 'player-1', 'playable_discard').state)).toEqual([0, 100]);
    expect(calculateRoundScores(base, 'player-0', 'RS').scores['team-2']).toBe(30);
    expect(calculateRoundScores(base, null, 'cycles').scores['team-2']).toBe(30);
  });
});

describe('fault decided by vote (1.8.3)', () => {
  it('voted yes: a fault, even when the game saw none', () => {
    const result = reportFaultByVote(afterDiscard(false), 'player-0', 'player-1', 'playable_discard', true);
    expect(result.valid).toBe(true);
    expect(result.state.phase).toBe('round_end');
    expect(teams(result.state)).toEqual([0, 100]);
  });

  it('voted no: no fault, even when the game saw one; the same turn is not reported twice', () => {
    const result = reportFaultByVote(afterDiscard(true), 'player-0', 'player-1', 'playable_discard', false);
    expect(result.valid).toBe(false);
    expect(result.state.phase).toBe('playing');
    expect(result.state.faults).toEqual([]);
    expect(reportFaultByVote(result.state, 'player-0', 'player-1', 'playable_discard', true).state).toBe(result.state);
  });

  it('a playable discard is still reported before the next draw', () => {
    const base = afterDiscard(false);
    const drawn = { ...base, turnState: { ...base.turnState!, hasDrawn: true } };
    expect(reportFaultByVote(drawn, 'player-0', 'player-1', 'playable_discard', true).state).toBe(drawn);
  });
});

describe('every player for himself: score of a fault (1.8.4)', () => {
  const classic = (playable: boolean, status: 'opened' | 'not_opened' = 'opened'): GameState => {
    const base = afterDiscard(playable, 'classic');
    const malus: Fault = { id: 'chop:1:player-2:x:0', playerId: 'player-2', type: 'other_violation', penalty: 50, description: 'Malus CHOP' };
    return { ...base, faults: [malus], players: base.players.map(p => (p.id === 'player-1' ? p : { ...p, status })) };
  };
  const scores = (state: GameState) => state.players.map(p => p.score);

  it.each(['opened', 'not_opened'] as const)('only the player at fault pays, 100, whatever is left in hand (others %s)', status => {
    expect(scores(reportFaultByVote(classic(false, status), 'player-0', 'player-1', 'playable_discard', true).state)).toEqual([0, 100, 0, 0]);
    const checked = reportFault(classic(true, status), 'player-0', 'player-1', 'playable_discard').state;
    expect(scores(checked)).toEqual([0, 100, 0, 0]);
    expect(checked.roundResults[0].scoreBreakdown!['player-1']).toHaveLength(1);
    expect(checked.roundResults[0].scoreBreakdown!['player-2']).toEqual([]);
  });

  it('a fault worth 200 costs 200', () => {
    const base = classic(false);
    const double = { ...base, config: { ...base.config, faultePenalty: 200 } };
    const { state } = reportFaultByVote(double, 'player-0', 'player-1', 'invalid_combination', true);
    expect(scores(state)).toEqual([0, 200, 0, 0]);
  });
});
