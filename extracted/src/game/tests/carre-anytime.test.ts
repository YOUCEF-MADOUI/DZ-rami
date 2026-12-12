// @vitest-environment node
// 1.8.1: the player responsible for a true carré may return it to the base at
// any moment of the round, and while opening (before the discard).
import { describe, expect, it } from 'vitest';
import { discard, getAvailableActions, placeCombination, returnCarreToBase } from '../core/engine';
import type { Combination, GameState } from '../core/types';
import { card, playingState, turnState } from './engine-fixture';

const carre = (owner: string): Combination => ({
  id: 'carre-k',
  type: 'carre',
  ownerId: owner,
  cards: [card('K', 'hearts', 'Kh'), card('K', 'diamonds', 'Kd'), card('K', 'spades', 'Ks'), card('K', 'clubs', 'Kc')],
});

/** P0 is to play (before drawing); P1 owns a true carré on the table. */
function othersTurn(): GameState {
  const base = playingState({ playerCount: 2 }, [[card('2', 'clubs', '2c'), card('3', 'clubs', '3c')], [card('4', 'clubs', '4c')]], 'must_draw');
  return {
    ...base,
    players: base.players.map((p) => ({ ...p, status: 'opened' as const })),
    tableCombinations: [carre('player-1')],
    turnState: turnState('player-0', 'must_draw', { hasDrawn: false }),
  };
}

describe('carré returned at any moment (1.8.1)', () => {
  it('the responsible player returns his carré during another player’s turn', () => {
    const state = othersTurn();
    expect(getAvailableActions(state, 'player-1').returnableCarreIds).toEqual(['carre-k']);
    const next = returnCarreToBase(state, 'carre-k', 'player-1');
    expect(next.tableCombinations).toHaveLength(0);
    expect(next.basePile.map((c) => c.id)).toEqual(expect.arrayContaining(['Kh', 'Kd', 'Ks', 'Kc']));
    expect(next.currentPlayerIndex).toBe(state.currentPlayerIndex);
    expect(next.turnState?.playerId).toBe('player-0');
  });

  it('another player cannot return someone else’s carré', () => {
    const state = othersTurn();
    expect(getAvailableActions(state, 'player-0').returnableCarreIds).toEqual([]);
    expect(returnCarreToBase(state, 'carre-k', 'player-0')).toBe(state);
  });

  it('a player who is opening returns the carré of his opening before discarding', () => {
    const hand = [
      card('K', 'hearts', 'Kh'), card('K', 'diamonds', 'Kd'), card('K', 'spades', 'Ks'), card('K', 'clubs', 'Kc'),
      card('10', 'hearts', '10h'), card('J', 'hearts', 'Jh'), card('Q', 'hearts', 'Qh'), card('9', 'hearts', '9h'), card('8', 'hearts', '8h'),
      card('10', 'spades', '10s'), card('J', 'spades', 'Js'), card('Q', 'spades', 'Qs'),
      card('2', 'clubs', '2c'), card('3', 'clubs', '3c'),
    ];
    let state = playingState({ playerCount: 2 }, [hand, [card('4', 'clubs', '4c')]]);
    state = placeCombination(state, ['8h', '9h', '10h', 'Jh', 'Qh'], 'tierce');
    state = placeCombination(state, ['10s', 'Js', 'Qs'], 'tierce');
    state = placeCombination(state, ['Kh', 'Kd', 'Ks', 'Kc'], 'carre');
    const draftCarre = state.turnState!.temporaryCombinations.find((c) => c.type === 'carre')!;
    expect(draftCarre).toBeDefined();
    expect(getAvailableActions(state, 'player-0').returnableCarreIds).toContain(draftCarre.id);

    const returned = returnCarreToBase(state, draftCarre.id);
    expect(returned).not.toBe(state);
    expect(returned.players[0].status).toBe('opened');
    expect(returned.tableCombinations.some((c) => c.id === draftCarre.id)).toBe(false);
    expect(returned.basePile.map((c) => c.id)).toEqual(expect.arrayContaining(['Kh', 'Kd', 'Ks', 'Kc']));

    const ended = discard(returned, '2c');
    expect(ended.currentPlayerIndex).toBe(1);
  });
});
