// 1.8.2: the hand stays as the player arranges it; the sort button sorts it once.
import { RANK_ORDER, type Card, type GameCard } from '../core/types';

const SUIT_ORDER: Record<Card['suit'], number> = { spades: 0, hearts: 1, diamonds: 2, clubs: 3 };

/**
 * Jokers first, then A down to 2. Inside one value the suits alternate, so the
 * two identical cards (two packs) are never side by side: 8♠ 8♦ 8♠. A value
 * starts with the suit the previous one ended on (8♠ … then 7♠).
 */
export function sortByRank(cards: GameCard[]): GameCard[] {
  const jokers = cards.filter(card => card.isJoker);
  const natural = cards.filter((card): card is Card => !card.isJoker);
  const rankValue = (card: Card) => (card.rank === 'A' ? 14 : RANK_ORDER[card.rank]);
  const result: GameCard[] = [...jokers];
  let previousSuit: Card['suit'] | undefined;
  for (let rank = 14; rank >= 2; rank--) {
    const bucket = natural.filter(card => rankValue(card) === rank);
    if (!bucket.length) continue;
    const suits = [...new Set(bucket.map(card => card.suit))].sort(
      (a, b) => Number(b === previousSuit) - Number(a === previousSuit) || SUIT_ORDER[a] - SUIT_ORDER[b],
    );
    const bySuit = suits.map(suit => bucket.filter(card => card.suit === suit).sort((a, b) => a.pack - b.pack));
    // Round robin over the suits: one card of each suit in turn.
    for (let round = 0; bySuit.some(list => list.length > round); round++)
      for (const list of bySuit) if (list[round]) result.push(list[round]);
    previousSuit = (result.at(-1) as Card).suit;
  }
  return result;
}

/** The hand to show: the player's own order; cards he never placed (drawn, chopped) at the end. */
export function orderHand(hand: GameCard[], order: string[]): GameCard[] {
  const byId = new Map(hand.map(card => [card.id, card]));
  const placed = order.filter(id => byId.has(id));
  const known = new Set(placed);
  return [...placed.map(id => byId.get(id)!), ...hand.filter(card => !known.has(card.id))];
}

/**
 * One tap on the sort button: the locked combinations first, untouched and in
 * the order they have in the hand, then the free Jokers, then A down to 2.
 */
export function sortHand(cards: GameCard[], locks: string[][]): GameCard[] {
  const position = new Map(cards.map((card, index) => [card.id, index]));
  const first = (ids: string[]) => Math.min(...ids.map(id => position.get(id) ?? Infinity));
  const locked = [...locks].sort((a, b) => first(a) - first(b)).flat();
  const frozen = new Set(locked);
  return [
    ...cards.filter(card => frozen.has(card.id)).sort((a, b) => locked.indexOf(a.id) - locked.indexOf(b.id)),
    ...sortByRank(cards.filter(card => !frozen.has(card.id))),
  ];
}
