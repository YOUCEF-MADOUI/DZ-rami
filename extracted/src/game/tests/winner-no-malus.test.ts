// @vitest-environment node
// 1.8.2: the player who goes out (RS / RJ) scores 0 whatever CHOP malus he had;
// the « Malus CHOP ouverture » can be switched off.
import { describe, expect, it } from 'vitest';
import { calculateRoundScores, chopCard } from '../core/engine';
import { applyMode, chopMalus, updateRule } from '../core/variants';
import { DEFAULT_CONFIG, type Fault, type GameState } from '../core/types';
import { card, playingState } from './engine-fixture';

const malus = (playerId: string): Fault => ({ id: `chop:1:${playerId}:x:0`, playerId, type: 'other_violation', penalty: 50, description: 'Malus CHOP ouverture: +50' });
const opened = (state: GameState): GameState => ({ ...state, players: state.players.map(p => ({ ...p, status: 'opened' as const })) });

describe('winner of RS / RJ (1.8.2)', () => {
  for (const end of ['RS', 'RJ'] as const)
    it(`${end}: 0 for the winner, the others keep their malus`, () => {
      const base = opened(playingState({ playerCount: 3 }, [[], [card('2', 'clubs')], [card('3', 'clubs')]]));
      const result = calculateRoundScores({ ...base, faults: [malus('player-0'), malus('player-2')] }, 'player-0', end);
      const perCard = end === 'RJ' ? 20 : 10;
      expect(result.scores).toEqual({ 'player-0': 0, 'player-1': perCard, 'player-2': perCard + 50 });
      expect(result.scoreBreakdown!['player-0']).toEqual([]);
    });

  it('a real fault of the winner still counts', () => {
    const base = opened(playingState({ playerCount: 2 }, [[], [card('2', 'clubs')]]));
    const fault: Fault = { playerId: 'player-0', type: 'invalid_combination', penalty: 100, description: 'Faute' };
    expect(calculateRoundScores({ ...base, faults: [fault] }, 'player-0', 'RS').scores['player-0']).toBe(100);
  });

  it('exhausted cycles have no winner: every malus counts', () => {
    const base = opened(playingState({ playerCount: 2 }, [[card('3', 'clubs')], [card('2', 'clubs')]]));
    expect(calculateRoundScores({ ...base, faults: [malus('player-0')] }, null, 'cycles').scores['player-0']).toBe(60);
  });

  it('2 contre 2: no CHOP malus at all (1.8.3)', () => {
    const base = opened(playingState({ playerCount: 4, variant: 'teams' }, [[], [card('2', 'clubs')], [card('3', 'clubs')], [card('4', 'clubs')]]));
    const result = calculateRoundScores({ ...base, faults: base.players.map(p => malus(p.id)) }, 'player-0', 'RS');
    expect(Object.values(result.scores).sort((a, b) => a - b)).toEqual([0, 20]);
  });
});

describe('« Malus CHOP ouverture » switch (1.8.2)', () => {
  const chop = (patch: object) =>
    chopCard({ ...playingState({ playerCount: 2, ...patch }, [[card('8', 'clubs')], [card('2', 'clubs')]], 'must_draw'), discardPile: [card('9', 'clubs')] });

  it('off: no malus; on or absent (old tables): malus', () => {
    expect(chop({ malusChopOuvertureActif: false }).faults).toEqual([]);
    expect(chop({ malusChopOuvertureActif: true }).faults).toHaveLength(1);
    expect(chop({}).faults).toHaveLength(1);
  });

  it('2 contre 2: a CHOP never gives a malus, opened or not (1.8.3)', () => {
    expect(chop({ playerCount: 4, variant: 'teams', malusChopOuvertureActif: true }).faults).toEqual([]);
    expect(chopMalus({ ...DEFAULT_CONFIG, variant: 'teams' }, true)).toBe(0);
  });

  it('switching it off leaves the preset (« Personnalisé »)', () => {
    expect(updateRule(applyMode(DEFAULT_CONFIG, 'serre'), 'malusChopOuvertureActif', false).mode).toBeUndefined();
    expect(applyMode(DEFAULT_CONFIG, 'blanc').malusChopOuvertureActif).toBe(false);
  });
});
