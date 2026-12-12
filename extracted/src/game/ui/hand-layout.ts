// 1.8.1: the hand is always sorted A→K; the cards the player moved (a card or
// a locked combination) keep the place he gave them, the others stay sorted.
import { moveBlock } from '../core/hand-groups';
import { RANK_ORDER, type Card, type GameCard } from '../core/types';

const SUIT_ORDER: Record<Card['suit'], number> = { spades: 0, hearts: 1, diamonds: 2, clubs: 3 };

export interface HandLayout {
  /** The hand order right after the last move. */
  order: string[];
  /** Cards the player moved: they keep their place. */
  pinned: string[];
}
export const EMPTY_LAYOUT: HandLayout = { order: [], pinned: [] };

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

/** The hand to show: moved cards at their place, the others sorted A→K around them. */
export function arrangeHand(hand: GameCard[], layout: HandLayout): GameCard[] {
  const present = new Set(hand.map(card => card.id));
  const pinned = new Set(layout.pinned.filter(id => present.has(id)));
  const previous = layout.order.filter(id => present.has(id));
  const free = sortByRank(hand.filter(card => !pinned.has(card.id)));
  const byId = new Map(hand.map(card => [card.id, card]));
  const slots: (GameCard | undefined)[] = new Array(hand.length);
  const pinnedInOrder = previous.filter(id => pinned.has(id));
  for (const id of pinnedInOrder) {
    let index = Math.min(previous.indexOf(id), hand.length - 1);
    while (slots[index] && index < hand.length - 1) index++;
    while (slots[index]) index--;
    slots[index] = byId.get(id);
  }
  let next = 0;
  for (let i = 0; i < slots.length; i++) if (!slots[i]) slots[i] = free[next++];
  return slots as GameCard[];
}

/** A card or a block is moved: it is pinned where it lands. */
export function moveInLayout(currentIds: string[], layout: HandLayout, block: string[], toIndex: number): HandLayout {
  const order = moveBlock(currentIds, block, toIndex);
  const present = new Set(currentIds);
  return { order, pinned: [...new Set([...layout.pinned.filter(id => present.has(id)), ...block])] };
}
