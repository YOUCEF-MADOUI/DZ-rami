// @vitest-environment node
// 1.8.1: « Reprendre » after a validated opening undoes the whole opening, until the discard.
import { describe, expect, it } from 'vitest';
import { addToCombination, canTakeBackOpening, confirmOpening, discard, placeCombination, returnCarreToBase, takeBackCombinations } from '../core/engine';
import type { Combination, GameState } from '../core/types';
import { card, playingState } from './engine-fixture';

const opponentRun: Combination = {
  id: 'opp-run', type: 'tierce', ownerId: 'player-1',
  cards: [card('9', 'clubs', '9c'), card('10', 'clubs', '10c'), card('J', 'clubs', 'Jc')],
};
const oppCarre: Combination = {
  id: 'opp-carre', type: 'carre', ownerId: 'player-1',
  cards: [card('5', 'hearts', '5h'), card('5', 'diamonds', '5d'), card('5', 'spades', '5s'), card('5', 'clubs', '5c')],
};

function opening(): { before: GameState; opened: GameState } {
  const hand = [
    card('K', 'hearts', 'Kh'), card('K', 'diamonds', 'Kd'), card('K', 'spades', 'Ks'), card('K', 'clubs', 'Kc'),
    card('8', 'hearts', '8h'), card('9', 'hearts', '9h'), card('10', 'hearts', '10h'), card('J', 'hearts', 'Jh'), card('Q', 'hearts', 'Qh'),
    card('10', 'spades', '10s'), card('J', 'spades', 'Js'), card('Q', 'spades', 'Qs'),
    card('Q', 'clubs', 'Qc'), card('2', 'clubs', '2c'), card('3', 'clubs', '3c'),
  ];
  let s = playingState({ playerCount: 2 }, [hand, [card('4', 'clubs', '4c')]]);
  s = {
    ...s,
    players: s.players.map((p, i) => (i === 1 ? { ...p, status: 'opened' as const } : p)),
    tableCombinations: [opponentRun, oppCarre],
  };
  const before = s;
  s = placeCombination(s, ['8h', '9h', '10h', 'Jh', 'Qh'], 'tierce');
  s = placeCombination(s, ['10s', 'Js', 'Qs'], 'tierce');
  s = placeCombination(s, ['Kh', 'Kd', 'Ks', 'Kc'], 'carre');
  const opened = confirmOpening(s);
  expect(opened.players[0].status).toBe('opened');
  return { before, opened };
}
const ids = (s: GameState) => s.players[0].hand.map((c) => c.id).sort();

describe('Reprendre after a validated opening (1.8.1)', () => {
  it('undoes the opening and the cards added to other combinations', () => {
    const { before, opened } = opening();
    expect(canTakeBackOpening(opened)).toBe(true);
    const added = addToCombination(opened, 'Qc', 'opp-run');
    expect(added.tableCombinations.find((c) => c.id === 'opp-run')!.cards).toHaveLength(4);
    const undone = takeBackCombinations(added);
    expect(undone.players[0].status).toBe('not_opened');
    expect(ids(undone)).toEqual(ids(before));
    expect(undone.tableCombinations.map((c) => c.id).sort()).toEqual(['opp-carre', 'opp-run']);
    expect(undone.tableCombinations.find((c) => c.id === 'opp-run')!.cards).toHaveLength(3);
    expect(undone.suite).toBe(before.suite);
    expect(undone.currentPlayerIndex).toBe(0);
    expect(canTakeBackOpening(undone)).toBe(false);
  });

  it('a carré returned to the base from the opening comes back to the hand', () => {
    const { before, opened } = opening();
    const carreId = opened.tableCombinations.find((c) => c.type === 'carre' && c.ownerId === 'player-0')!.id;
    const returned = returnCarreToBase(opened, carreId);
    expect(returned.basePile.length).toBe(before.basePile.length + 4);
    const undone = takeBackCombinations(returned);
    expect(ids(undone)).toEqual(ids(before));
    expect(undone.basePile).toHaveLength(before.basePile.length);
  });

  it('a carré another player returned meanwhile stays in the base', () => {
    const { before, opened } = opening();
    const other = returnCarreToBase(opened, 'opp-carre', 'player-1');
    const undone = takeBackCombinations(other);
    expect(ids(undone)).toEqual(ids(before));
    expect(undone.tableCombinations.some((c) => c.id === 'opp-carre')).toBe(false);
    expect(undone.basePile.map((c) => c.id)).toEqual(expect.arrayContaining(['5h', '5d', '5s', '5c']));
  });

  it('no more Reprendre after the discard', () => {
    const { opened } = opening();
    const ended = discard(opened, '2c');
    expect(ended.currentPlayerIndex).toBe(1);
    expect(canTakeBackOpening(ended)).toBe(false);
  });
});
