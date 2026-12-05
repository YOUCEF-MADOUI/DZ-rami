import { describe, expect, it } from 'vitest';
import { addToCombination, discard, getAvailableActions, recoverJoker, reportFault } from '../core/engine';
import { applyJokerPlacement, resolveJokerPlacement } from '../core/validation';
import type { GameCard } from '../core/types';
import type { Combination } from '../core/types';
import { card, lay, playingState } from './engine-fixture';

// P0: 10♥ J♥ Q♥ (30) + K♠ K♥ K♦ (30) = 60, plus 8♣ and a card to discard.
const hand = () => [
  card('10', 'hearts'), card('J', 'hearts'), card('Q', 'hearts'),
  card('K', 'spades'), card('K', 'hearts'), card('K', 'diamonds'),
  card('8', 'clubs'), card('2', 'spades'), card('3', 'diamonds'),
];
const opponentRun: Combination = {
  id: 'combo-p1', type: 'tierce', ownerId: 'x',
  cards: [card('5', 'clubs', '5c-t'), card('6', 'clubs', '6c-t'), card('7', 'clubs', '7c-t')],
};
const OPEN51 = { suiteOuverture: 51, viergeOuverture: 31 };
const TIERCE = { ids: ['10h', 'Jh', 'Qh'], type: 'tierce' as const };
const CARRE = { ids: ['Ks', 'Kh', 'Kd'], type: 'carre' as const };

describe('opening at the discard (1.7.0)', () => {
  it('discarding with a valid draft opens with the full draft total', () => {
    const state = lay(playingState({ playerCount: 2, ...OPEN51 }, [hand(), [card('4', 'spades', 'x4')]]), [TIERCE, CARRE]);
    const after = discard(state, '2s');
    expect(after).not.toBe(state);
    const p0 = after.players[0];
    expect(p0.status).toBe('opened');
    expect(p0.openingTotal).toBe(60);
    expect(after.tableCombinations).toHaveLength(2);
  });

  it('solo: an insufficient draft at the discard is refused, the draft stays', () => {
    const state = lay(playingState({ playerCount: 2, ...OPEN51 }, [hand(), [card('4', 'spades', 'x4')]]), [TIERCE]);
    expect(discard(state, '2s')).toBe(state);
    expect(state.turnState!.temporaryCombinations).toHaveLength(1);
  });

  it('multiplayer: an insufficient opening is accepted, then reported and confirmed', () => {
    const base = playingState({ playerCount: 2, ...OPEN51, lenientOpening: true }, [hand(), [card('4', 'spades', 'x4')]]);
    const suiteBefore = base.suite;
    const state = lay(base, [TIERCE]);
    const after = discard(state, '2s');
    expect(after.players[0].status).toBe('opened');
    expect(after.players[0].openingTotal).toBe(30);
    expect(after.tableCombinations).toHaveLength(1);
    // The SUITE never goes down because of a faulty opening.
    expect(after.suite).toBeGreaterThanOrEqual(suiteBefore);
    const report = reportFault(after, after.players[1].id, after.players[0].id, 'below_suite');
    expect(report.valid).toBe(true);
    expect(report.state.faults.at(-1)).toMatchObject({ type: 'below_suite' });
  });

  it('multiplayer: a sufficient opening reported as below the SUITE is not a fault', () => {
    const state = lay(playingState({ playerCount: 2, ...OPEN51, lenientOpening: true }, [hand(), [card('4', 'spades', 'x4')]]), [TIERCE, CARRE]);
    const after = discard(state, '2s');
    expect(reportFault(after, after.players[1].id, after.players[0].id, 'below_suite').valid).toBe(false);
  });

  it('adding to a table combination first opens with the draft', () => {
    const base = playingState({ playerCount: 2, ...OPEN51 }, [hand(), [card('4', 'spades', 'x4')]]);
    const withTable = { ...base, players: base.players.map((p, i) => (i === 1 ? { ...p, status: 'opened' as const } : p)), tableCombinations: [{ ...opponentRun, ownerId: base.players[1].id }] };
    const state = lay(withTable, [TIERCE, CARRE]);
    const after = addToCombination(state, '8c', 'combo-p1');
    expect(after).not.toBe(state);
    expect(after.players[0].status).toBe('opened');
    expect(after.tableCombinations.find((c) => c.id === 'combo-p1')!.cards).toHaveLength(4);
  });

  it('solo: adding to the table with an insufficient draft is refused', () => {
    const base = playingState({ playerCount: 2, ...OPEN51 }, [hand(), [card('4', 'spades', 'x4')]]);
    const withTable = { ...base, players: base.players.map((p, i) => (i === 1 ? { ...p, status: 'opened' as const } : p)), tableCombinations: [{ ...opponentRun, ownerId: base.players[1].id }] };
    const state = lay(withTable, [TIERCE]);
    expect(addToCombination(state, '8c', 'combo-p1')).toBe(state);
  });

  it('with a draft, the opponent table is offered: additions and Joker recovery, opening first', () => {
    const joker: GameCard = { id: 'jk', isJoker: true, jokerIndex: 1 };
    const cards = [card('9', 'diamonds', '9d-t'), joker, card('J', 'diamonds', 'Jd-t')];
    const jokerRun = applyJokerPlacement({ id: 'combo-jk', type: 'tierce', ownerId: 'x', cards, jokerPlacement: resolveJokerPlacement(cards, 'tierce') ?? undefined });
    const base = playingState({ playerCount: 2, ...OPEN51 }, [[...hand(), card('10', 'diamonds')], [card('4', 'spades', 'x4')]]);
    const p1 = base.players[1].id;
    const withTable = { ...base, players: base.players.map((p, i) => (i === 1 ? { ...p, status: 'opened' as const } : p)),
      tableCombinations: [{ ...opponentRun, ownerId: p1 }, { ...jokerRun, ownerId: p1 }] };
    const state = lay(withTable, [TIERCE, CARRE]);
    const actions = getAvailableActions(state, base.players[0].id)!;
    expect(actions.possibleAdditions).toContainEqual({ cardId: '8c', combinationId: 'combo-p1' });
    expect(actions.possibleJokerRecoveries.map(r => r.combinationId)).toContain('combo-jk');
    const after = recoverJoker(state, 'combo-jk', '10d');
    expect(after.players[0].status).toBe('opened');
    expect(after.players[0].hand.some(c => c.isJoker)).toBe(true);
  });

  it('review: online against robots only, an insufficient opening is refused (no one would report it)', () => {
    const base = playingState({ playerCount: 2, ...OPEN51, lenientOpening: true }, [hand(), [card('4', 'spades', 'x4')]]);
    const vsRobot = { ...base, players: base.players.map((p, i) => (i === 1 ? { ...p, isAI: true } : p)) };
    const state = lay(vsRobot, [TIERCE]);
    expect(discard(state, '2s')).toBe(state);
    // A sufficient opening still opens.
    const ok = discard(lay(vsRobot, [TIERCE, CARRE]), '2s');
    expect(ok.players[0].status).toBe('opened');
  });
});
