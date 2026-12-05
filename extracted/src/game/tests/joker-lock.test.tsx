// 1.7.0: a Joker placed between or next to cards that make a combination with it
// gets the same lock proposal as a natural group.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { GameCard, Rank, Suit } from '../core/types';
import { detectJokerGroups, detectHandGroupsWithJokers } from '../core/hand-groups';
import PlayerHand from '@/components/PlayerHand';

const c = (rank: Rank, suit: Suit, id = `${rank}${suit[0]}`): GameCard => ({ id, rank, suit, pack: 1, isJoker: false });
const joker: GameCard = { id: 'joker-1', isJoker: true, jokerIndex: 1 };
const ids = (groups: { cardIds: string[] }[]) => groups.map(g => g.cardIds);

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('joker lock proposal (1.7.0)', () => {
  it('K♦ joker J♦ is proposed', () => {
    const hand = [c('2', 'clubs'), c('K', 'diamonds'), joker, c('J', 'diamonds'), c('5', 'spades')];
    expect(ids(detectJokerGroups(hand))).toEqual([['Kd', 'joker-1', 'Jd']]);
  });

  it('K♥ Q♥ joker is proposed', () => {
    const hand = [c('K', 'hearts'), c('Q', 'hearts'), joker, c('4', 'clubs')];
    expect(ids(detectJokerGroups(hand))).toEqual([['Kh', 'Qh', 'joker-1']]);
  });

  it('7♠ 7♥ 7♦ joker (carré) is proposed', () => {
    const hand = [c('7', 'spades'), c('7', 'hearts'), c('7', 'diamonds'), joker];
    // The three naturals are a natural group first; the Joker alone stays out.
    expect(detectJokerGroups(hand)).toHaveLength(1);
    expect(detectHandGroupsWithJokers(hand).map(g => g.cardIds)).toEqual([['7s', '7h', '7d']]);
  });

  it('joker with unrelated cards is not', () => {
    expect(detectJokerGroups([c('K', 'hearts'), joker, c('4', 'clubs'), c('9', 'spades')])).toEqual([]);
    // Joker in a slot that breaks the run (K J joker would need the joker as Q, between them).
    expect(detectJokerGroups([c('K', 'diamonds'), c('J', 'diamonds'), joker])).toEqual([]);
  });

  it('natural groups keep priority and joker groups are merged in hand order', () => {
    const hand = [c('K', 'hearts'), c('Q', 'hearts'), joker, c('5', 'clubs'), c('6', 'clubs'), c('7', 'clubs')];
    const groups = detectHandGroupsWithJokers(hand);
    expect(ids(groups)).toEqual([['Kh', 'Qh', 'joker-1'], ['5c', '6c', '7c']]);
    expect(groups.map(g => g.startIndex)).toEqual([0, 3]);
  });

  it('tap locks the three cards', () => {
    const hand = [c('2', 'clubs'), c('K', 'diamonds'), joker, c('J', 'diamonds')];
    const onLockGroup = vi.fn();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(
      <PlayerHand cards={hand} selectedCards={[]} groups={detectHandGroupsWithJokers(hand)} onLockGroup={onLockGroup}
        onSelectCard={() => {}} onSelectGroup={() => {}} sortMode="manual" onSortChange={() => {}} onReorder={() => {}} />,
    ));
    const lock = host.querySelector('[data-hand-group="Kd|joker-1|Jd"] .hand-lock-control') as HTMLButtonElement | null;
    expect(lock).not.toBeNull();
    act(() => lock!.click());
    expect(onLockGroup).toHaveBeenCalledWith(['Kd', 'joker-1', 'Jd']);
  });
});
