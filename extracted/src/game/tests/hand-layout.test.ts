// @vitest-environment node
// 1.8.1: A→K sort that alternates the two packs' cards, always on; cards the
// player moved keep their place.
import { describe, expect, it } from 'vitest';
import { arrangeHand, sortByRank, moveInLayout, EMPTY_LAYOUT } from '../ui/hand-layout';
import type { Card, GameCard } from '../core/types';

const c = (rank: Card['rank'], suit: Card['suit'], pack: 1 | 2 = 1): Card => ({ id: `${rank}${suit[0]}${pack}`, rank, suit, pack, isJoker: false });
const label = (cards: GameCard[]) => cards.map((x) => (x.isJoker ? 'JK' : `${x.rank}${{ spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' }[x.suit]}`)).join(' ');

describe('sortByRank (1.8.1)', () => {
  it('never puts the two identical cards side by side: 8♠ 8♦ 8♠ 7♠ 7♣', () => {
    const hand = [c('7', 'clubs'), c('8', 'spades', 1), c('8', 'diamonds'), c('7', 'spades'), c('8', 'spades', 2)];
    expect(label(sortByRank(hand))).toBe('8♠ 8♦ 8♠ 7♠ 7♣');
  });

  it('jokers first, then from A down to 2', () => {
    const hand = [c('2', 'hearts'), { id: 'jk', isJoker: true, jokerIndex: 1 } as GameCard, c('A', 'clubs'), c('K', 'clubs')];
    expect(label(sortByRank(hand))).toBe('JK A♣ K♣ 2♥');
  });
});

describe('arrangeHand (1.8.1)', () => {
  const hand = [c('9', 'hearts'), c('5', 'spades'), c('K', 'clubs'), c('2', 'diamonds')];

  it('without moves, the hand is sorted A→K', () => {
    expect(label(arrangeHand(hand, EMPTY_LAYOUT))).toBe('K♣ 9♥ 5♠ 2♦');
  });

  it('a moved card keeps its place; the others stay sorted, a drawn card is sorted in', () => {
    const moved = moveInLayout(arrangeHand(hand, EMPTY_LAYOUT).map((x) => x.id), EMPTY_LAYOUT, ['2d1'], 0);
    expect(label(arrangeHand(hand, moved))).toBe('2♦ K♣ 9♥ 5♠');
    const drawn = [...hand, c('Q', 'hearts')];
    expect(label(arrangeHand(drawn, moved))).toBe('2♦ K♣ Q♥ 9♥ 5♠');
  });

  it('a moved block (locked combination) stays together where it was put', () => {
    const cards = [...hand, c('3', 'diamonds'), c('4', 'diamonds')];
    const ids = arrangeHand(cards, EMPTY_LAYOUT).map((x) => x.id);
    const moved = moveInLayout(ids, EMPTY_LAYOUT, ['2d1', '3d1', '4d1'], 0);
    expect(label(arrangeHand(cards, moved))).toBe('2♦ 3♦ 4♦ K♣ 9♥ 5♠');
  });

  it('a pinned card that left the hand is forgotten', () => {
    const moved = moveInLayout(arrangeHand(hand, EMPTY_LAYOUT).map((x) => x.id), EMPTY_LAYOUT, ['2d1'], 0);
    expect(label(arrangeHand(hand.filter((x) => x.id !== '2d1'), moved))).toBe('K♣ 9♥ 5♠');
  });
});
