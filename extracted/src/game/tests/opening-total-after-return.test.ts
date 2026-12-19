// @vitest-environment node
// 1.8.5: everything the player lays from his hand during his opening turn counts
// in the opening, even when the carré goes back to the base first.
import { describe, expect, it } from 'vitest';
import { addToCombination, confirmOpening, discard, placeCombination, returnCarreToBase, takeBackCombinations } from '../core/engine';
import type { GameState } from '../core/types';
import { card, playingState } from './engine-fixture';

const hand = () => [
  card('K', 'hearts', 'Kh'), card('K', 'diamonds', 'Kd'), card('K', 'spades', 'Ks'), card('K', 'clubs', 'Kc'),
  ...(['8', '9', '10', 'J', 'Q'] as const).map((r) => card(r, 'hearts', `${r}h`)),
  card('10', 'spades', '10s'), card('J', 'spades', 'Js'), card('Q', 'spades', 'Qs'),
  card('2', 'clubs', '2c'), card('3', 'clubs', '3c'),
];
type Step = 'carre' | 'brelan' | 'add' | 't1' | 't2' | 'confirm' | 'return' | 'discard';
function start(lenientOpening: boolean): GameState {
  const base = playingState({ playerCount: 2, lenientOpening }, [hand(), [card('4', 'clubs', '4c')]]);
  return { ...base, players: base.players.map((p) => ({ ...p, isAI: false })) };
}
function play(state: GameState, steps: Step[]): GameState {
  const carreId = (s: GameState) => [...s.tableCombinations, ...s.turnState!.temporaryCombinations].find((c) => c.type === 'carre')!.id;
  for (const step of steps) {
    const before: GameState = state;
    state = step === 'carre' ? placeCombination(state, ['Kh', 'Kd', 'Ks', 'Kc'], 'carre')
      : step === 'brelan' ? placeCombination(state, ['Kh', 'Kd', 'Ks'], 'carre')
      : step === 'add' ? addToCombination(state, 'Kc', carreId(state))
      : step === 't1' ? placeCombination(state, ['8h', '9h', '10h', 'Jh', 'Qh'], 'tierce')
      : step === 't2' ? placeCombination(state, ['10s', 'Js', 'Qs'], 'tierce')
      : step === 'confirm' ? confirmOpening(state)
      : step === 'return' ? returnCarreToBase(state, carreId(state))
      : discard(state, '2c');
    expect(state, step).not.toBe(before);
  }
  return state;
}

describe('opening total with a returned carré (1.8.5)', () => {
  const orders: Step[][] = [
    ['t1', 't2', 'carre', 'return', 'discard'],
    ['carre', 'return', 't1', 't2', 'discard'],
    ['t1', 'carre', 'return', 't2', 'discard'],
    ['t1', 't2', 'confirm', 'carre', 'return', 'discard'],
    ['t1', 'brelan', 'confirm', 'add', 'return', 't2', 'discard'],
  ];
  it.each(orders.map((o) => [o.join(' > '), o] as const))('%s counts 117', (_name, order) => {
    const end = play(start(true), order);
    expect(end.players[0]).toMatchObject({ status: 'opened', openingValue: 117, openingTotal: 117 });
    expect(end.suite).toBe(118);
    expect(end.lastOpeningTotal).toBe(117);
    expect(end.lastCompletedTurnAction).toMatchObject({ openingTotal: 117, openingValue: 117, openingHadNaturalTierce: true });
  });

  it('a really insufficient opening stays insufficient', () => {
    const end = play(start(true), ['carre', 'return', 'discard']);
    expect(end.players[0]).toMatchObject({ openingValue: 40, openingTotal: 40 });
  });

  it('« Reprendre » puts the SUITE back', () => {
    const begin = start(true);
    const back = takeBackCombinations(play(begin, ['carre', 'return', 't1', 't2']));
    expect(back.suite).toBe(begin.suite);
    expect(back.players[0].status).toBe('not_opened');
    expect(back.players[0].hand).toHaveLength(14);
  });
});
