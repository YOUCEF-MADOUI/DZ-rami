// @vitest-environment node
// 1.8.5: a CHOP by an opened player costs the one who threw the card only when
// that card is played on a combination that was already on the table.
import { describe, expect, it } from 'vitest';
import { addToCombination, chopCard, placeCombination, recoverJoker, rejectChop } from '../core/engine';
import { chopMalusTotal } from '../core/team-rules';
import type { Combination, GameCard, GameConfig, GameState } from '../core/types';
import { card, playingState, turnState } from './engine-fixture';

const run: Combination = { id: 'run', type: 'tierce', ownerId: 'player-1', cards: [card('5', 'hearts', '5h'), card('6', 'hearts', '6h'), card('7', 'hearts', '7h')] };
function table(hand: GameCard[], thrown: GameCard, config: Partial<GameConfig> = {}, combos: Combination[] = [run]): GameState {
  const base = playingState({ playerCount: 2, chopSeulementOuverture: false, malusChopJoueurOuvertActif: true, malusChopJoueurOuvert: 10, ...config }, [hand, [card('4', 'clubs', '4c')]], 'must_draw');
  return {
    ...base,
    players: base.players.map((p) => ({ ...p, status: 'opened' as const })),
    tableCombinations: combos, discardPile: [thrown],
    turnState: turnState('player-0', 'must_draw', { hasDrawn: false }),
  };
}
const spare = [card('2', 'clubs', '2c'), card('3', 'clubs', '3c')];

describe('CHOP malus of an opened player (1.8.5)', () => {
  it('nothing at the CHOP itself, the malus when the card goes on a combination of the table', () => {
    const chopped = chopCard(table(spare, card('8', 'hearts', '8h')));
    expect(chopped.faults).toHaveLength(0);
    const played = addToCombination(chopped, '8h', 'run');
    expect(chopMalusTotal(played, 'player-1')).toBe(10);
    expect(chopMalusTotal(played, 'player-0')).toBe(0);
  });

  it('no malus when the card makes a new combination, even extended the same turn', () => {
    const hand = [card('9', 'spades', '9s'), card('10', 'spades', '10s'), card('J', 'spades', 'Js'), ...spare];
    const made = placeCombination(chopCard(table(hand, card('8', 'spades', '8s'))), ['8s', '9s', '10s'], 'tierce');
    expect(made.tableCombinations).toHaveLength(2);
    expect(made.faults).toHaveLength(0);
    const first = placeCombination(chopCard(table(hand, card('8', 'spades', '8s'))), ['9s', '10s', 'Js'], 'tierce');
    const own = first.tableCombinations.find((c) => c.id !== 'run')!;
    expect(addToCombination(first, '8s', own.id).faults).toHaveLength(0);
  });

  it('another card played on the table gives no malus', () => {
    const chopped = chopCard(table([card('8', 'hearts', '8h'), ...spare], card('K', 'clubs', 'Kc')));
    const played = addToCombination(chopped, '8h', 'run');
    expect(played).not.toBe(chopped);
    expect(played.faults).toHaveLength(0);
  });

  it('the identical card of the other pack counts, once', () => {
    const chopped = chopCard(table([card('8', 'hearts', 'twin'), card('9', 'hearts', '9h'), ...spare], card('8', 'hearts', '8h')));
    const played = addToCombination(addToCombination(chopped, 'twin', 'run'), '9h', 'run');
    expect(chopMalusTotal(played, 'player-1')).toBe(10);
  });

  it('replacing a Joker of the table counts too', () => {
    const joker = { id: 'jk', isJoker: true, jokerIndex: 1 } as GameCard;
    const withJoker: Combination = { ...run, cards: [run.cards[0], run.cards[1], joker], jokerPlacement: { jokerId: 'jk', position: 2, represents: { rank: '7', suit: 'hearts' } }, jokerPosition: 2, jokerRepresents: { rank: '7', suit: 'hearts' } };
    const chopped = chopCard(table(spare, card('7', 'hearts', '7h'), {}, [withJoker]));
    const played = recoverJoker(chopped, 'run', ['7h']);
    expect(played).not.toBe(chopped);
    expect(chopMalusTotal(played, 'player-1')).toBe(10);
  });

  it('switched off: never', () => {
    const played = addToCombination(chopCard(table(spare, card('8', 'hearts', '8h'), { malusChopJoueurOuvertActif: false })), '8h', 'run');
    expect(played.faults).toHaveLength(0);
  });

  it('the opening malus still comes with the CHOP, and leaves when it is cancelled', () => {
    const base = table(spare, card('8', 'hearts', '8h'), { malusChopOuverture: 50 });
    const chopped = chopCard({ ...base, players: base.players.map((p) => p.id === 'player-0' ? { ...p, status: 'not_opened' as const } : p) });
    expect(chopMalusTotal(chopped, 'player-1')).toBe(50);
    expect(chopMalusTotal(rejectChop(chopped), 'player-1')).toBe(0);
  });
});
