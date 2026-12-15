// @vitest-environment node
// 1.8.2: the sort button sorts once (locked combinations first), then the hand
// is manual again. 1.8.1: inside a value the two packs' cards alternate.
import { describe, expect, it } from 'vitest';
import { orderHand, sortByRank, sortHand } from '../ui/hand-layout';
import type { Card, GameCard } from '../core/types';

const c = (rank: Card['rank'], suit: Card['suit'], pack: 1 | 2 = 1): Card => ({ id: `${rank}${suit[0]}${pack}`, rank, suit, pack, isJoker: false });
const joker = (n: number) => ({ id: `jk${n}`, isJoker: true, jokerIndex: n }) as GameCard;
const label = (cards: GameCard[]) => cards.map((x) => (x.isJoker ? 'JK' : `${x.rank}${{ spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' }[x.suit]}`)).join(' ');
const ids = (cards: GameCard[]) => cards.map((x) => x.id);

describe('sortByRank', () => {
  it('never puts the two identical cards side by side: 8♠ 8♦ 8♠ 7♠ 7♣', () => {
    const hand = [c('7', 'clubs'), c('8', 'spades', 1), c('8', 'diamonds'), c('7', 'spades'), c('8', 'spades', 2)];
    expect(label(sortByRank(hand))).toBe('8♠ 8♦ 8♠ 7♠ 7♣');
  });

  it('jokers first, then from A down to 2', () => {
    expect(label(sortByRank([c('2', 'hearts'), joker(1), c('A', 'clubs'), c('K', 'clubs')]))).toBe('JK A♣ K♣ 2♥');
  });
});

describe('sortHand (1.8.2)', () => {
  const run1 = [c('3', 'hearts'), c('4', 'hearts'), c('5', 'hearts')];
  const run2 = [c('9', 'spades'), joker(1), c('J', 'spades')];

  it('combi 1, combi 2, free Jokers, then the biggest card to the smallest', () => {
    const hand = [c('2', 'clubs'), ...run1, c('K', 'clubs'), ...run2, joker(2), c('A', 'diamonds')];
    expect(label(sortHand(hand, [ids(run2), ids(run1)]))).toBe('3♥ 4♥ 5♥ 9♠ JK J♠ JK A♦ K♣ 2♣');
  });

  it('a second tap changes nothing', () => {
    const hand = [c('2', 'clubs'), ...run1, c('K', 'clubs'), ...run2];
    const once = sortHand(hand, [ids(run1), ids(run2)]);
    expect(ids(sortHand(once, [ids(run1), ids(run2)]))).toEqual(ids(once));
  });

  it('without locks: the whole hand', () => {
    expect(label(sortHand([c('9', 'hearts'), c('K', 'clubs')], []))).toBe('K♣ 9♥');
  });
});

describe('orderHand (1.8.2)', () => {
  const hand = [c('9', 'hearts'), c('5', 'spades'), c('K', 'clubs')];
  it('keeps the order of the player; a drawn card goes to the end, unsorted', () => {
    expect(label(orderHand([...hand, c('A', 'hearts')], ['5s1', 'Kc1', '9h1']))).toBe('5♠ K♣ 9♥ A♥');
  });
  it('no order yet: the hand as dealt; a card that left is forgotten', () => {
    expect(label(orderHand(hand, []))).toBe('9♥ 5♠ K♣');
    expect(label(orderHand(hand, ['Kc1', 'gone', '9h1', '5s1']))).toBe('K♣ 9♥ 5♠');
  });
});
