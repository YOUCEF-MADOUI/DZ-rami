// @vitest-environment node
// 1.8.1: two packs — a card of the same value and suit (or any Joker) counts as
// the chopped card, or as the recovered Joker.
import { describe, expect, it } from 'vitest';
import { chopCard, discard, placeCombination, recoverJoker } from '../core/engine';
import { determineJokerRepresentation } from '../core/validation';
import type { Combination, GameCard, GameState, JokerCard } from '../core/types';
import { card, playingState, turnState } from './engine-fixture';

const joker = (id: string, jokerIndex: 1 | 2 | 3 | 4 = 1): JokerCard => ({ id, isJoker: true, jokerIndex });
function combo(id: string, cards: GameCard[], ownerId = 'player-0'): Combination {
  const result: Combination = { id, type: 'tierce', cards, ownerId };
  const representation = determineJokerRepresentation(result);
  if (representation) result.jokerRepresents = representation;
  return result;
}
const opened = (s: GameState): GameState => ({ ...s, players: s.players.map((p) => ({ ...p, status: 'opened' as const })) });

describe('equivalent cards (1.8.1)', () => {
  it('the other 8♦ played instead of the chopped 8♦ fulfils the CHOP obligation', () => {
    const top = { ...card('8', 'diamonds', '8d-pack1'), pack: 1 as const };
    const twin = { ...card('8', 'diamonds', '8d-pack2'), pack: 2 as const };
    const seven = card('7', 'diamonds', '7d');
    const nine = card('9', 'diamonds', '9d');
    const toDiscard = card('2', 'clubs', '2c');
    const reserve = card('3', 'clubs', '3c');
    let s = opened(playingState({ playerCount: 2, chopCarteObligatoireAJouer: true }, [[twin, seven, nine, toDiscard, reserve], []]));
    s = { ...s, discardPile: [top], turnState: turnState('player-0', 'must_draw') };
    const chopped = chopCard(s);
    expect(chopped.turnState?.mandatoryChopCardId).toBe(top.id);
    const laid = placeCombination(chopped, [seven.id, twin.id, nine.id], 'tierce');
    expect(laid).not.toBe(chopped);
    const ended = discard(laid, toDiscard.id);
    expect(ended.currentPlayerIndex).not.toBe(laid.currentPlayerIndex);
  });

  it('a card of the same value but another suit does not count', () => {
    const top = card('8', 'diamonds', '8d');
    const other = card('8', 'hearts', '8h');
    const seven = card('7', 'hearts', '7h');
    const nine = card('9', 'hearts', '9h');
    const toDiscard = card('2', 'clubs', '2c');
    const reserve = card('3', 'clubs', '3c');
    let s = opened(playingState({ playerCount: 2, chopCarteObligatoireAJouer: true }, [[other, seven, nine, toDiscard, reserve], []]));
    s = { ...s, discardPile: [top], turnState: turnState('player-0', 'must_draw') };
    const laid = placeCombination(chopCard(s), [seven.id, other.id, nine.id], 'tierce');
    expect(discard(laid, toDiscard.id)).toBe(laid);
  });

  it('an 8♦ already on the table before this turn does not count', () => {
    const top = { ...card('8', 'diamonds', '8d-pack1'), pack: 1 as const };
    const twin = { ...card('8', 'diamonds', '8d-pack2'), pack: 2 as const };
    const toDiscard = card('2', 'clubs', '2c');
    const reserve = card('3', 'clubs', '3c');
    let s = opened(playingState({ playerCount: 2, chopCarteObligatoireAJouer: true }, [[toDiscard, reserve], []]));
    s = {
      ...s,
      discardPile: [top],
      tableCombinations: [combo('old', [card('7', 'diamonds', 'o7'), twin, card('9', 'diamonds', 'o9')], 'player-1')],
      turnState: turnState('player-0', 'must_draw'),
    };
    const chopped = chopCard(s);
    expect(discard(chopped, toDiscard.id)).toBe(chopped);
  });

  it('another Joker used instead of the recovered one is accepted', () => {
    const wild = joker('joker-1', 1);
    const other = joker('joker-2', 2);
    const replacement = card('8', 'hearts', 'r8h');
    const ace = card('A', 'spades', 'As');
    const king = card('K', 'spades', 'Ks');
    const toDiscard = card('2', 'clubs', '2c');
    const reserve = card('3', 'clubs', '3c');
    let s = opened(playingState({ playerCount: 2 }, [[replacement, other, ace, king, toDiscard, reserve], []]));
    s = { ...s, tableCombinations: [combo('mine', [card('7', 'hearts', '7h'), wild, card('9', 'hearts', '9h')])] };
    const recovered = recoverJoker(s, 'mine', replacement.id);
    expect(recovered.players[0].hand.some((c) => c.id === wild.id)).toBe(true);
    const reused = placeCombination(recovered, [ace.id, king.id, other.id], 'tierce');
    expect(reused).not.toBe(recovered);
    const ended = discard(reused, toDiscard.id);
    expect(ended.currentPlayerIndex).not.toBe(reused.currentPlayerIndex);
  });

  it('a recovered Joker kept in hand with no Joker played is still refused', () => {
    const wild = joker('joker-1', 1);
    const replacement = card('8', 'hearts', 'r8h');
    const toDiscard = card('2', 'clubs', '2c');
    const reserve = card('3', 'clubs', '3c');
    let s = opened(playingState({ playerCount: 2 }, [[replacement, toDiscard, reserve], []]));
    s = { ...s, tableCombinations: [combo('mine', [card('7', 'hearts', '7h'), wild, card('9', 'hearts', '9h')])] };
    const recovered = recoverJoker(s, 'mine', replacement.id);
    expect(discard(recovered, toDiscard.id)).toBe(recovered);
  });
});
