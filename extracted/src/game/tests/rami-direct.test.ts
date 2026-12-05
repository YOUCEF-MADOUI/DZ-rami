// @vitest-environment node
// 1.6.0: rami direct (an opening must go out in the same turn) and dernière carte
// (one card left: no CHOP of the previous player's discard).
import { describe, it, expect } from 'vitest';
import { canChop, chopCard, confirmOpening, discard, getAvailableActions, ramiDirectBlocks, takeBackCombinations } from '../core/engine';
import { card, lay, playingState } from './engine-fixture';

const OPEN = [{ ids: ['2h', '3h', '4h'], type: 'tierce' as const }];
const loose = () => [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts'), card('9', 'clubs'), card('7', 'diamonds'), card('5', 'spades')];
const rules = { playerCount: 2 as const, suiteOuverture: 0, viergeOuverture: 0 };

describe('rami direct', () => {
  it('refuses an opening that leaves cards in hand', () => {
    let state = playingState({ ...rules, ramiDirect: true }, [loose(), [card('K', 'spades')]]);
    state = lay(state, OPEN);
    expect(ramiDirectBlocks(state, '9c')).toBe(true);
    expect(discard(state, '9c')).toBe(state);
    const back = takeBackCombinations(state);
    expect(back.players[0].hand).toHaveLength(6);
  });

  it('accepts an opening that goes out', () => {
    const hand = [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts'), card('9', 'clubs')];
    let state = playingState({ ...rules, ramiDirect: true }, [hand, [card('K', 'spades')]]);
    state = lay(state, OPEN);
    expect(ramiDirectBlocks(state, '9c')).toBe(false);
    const ended = discard(state, '9c');
    expect(ended.phase === 'round_end' || ended.phase === 'game_end').toBe(true);
    expect(ended.roundResults.at(-1)?.endType).toBe('RS');
  });

  it('off: the 1.5.0 opening with cards left still works', () => {
    let state = playingState(rules, [loose(), [card('K', 'spades')]]);
    state = lay(state, OPEN);
    expect(ramiDirectBlocks(state, '9c')).toBe(false);
    const next = discard(state, '9c');
    expect(next).not.toBe(state);
    expect(next.players[0].status).toBe('opened');
  });
});

describe('dernière carte', () => {
  const drawState = (hand: number, derniereCarte: boolean) => {
    const cards = [card('9', 'clubs'), card('7', 'diamonds')].slice(0, hand);
    const state = playingState({ ...rules, derniereCarte }, [cards, [card('K', 'spades')]], 'must_draw');
    return { ...state, discardPile: [card('Q', 'hearts', 'top')] };
  };

  it('forbids the CHOP with one card', () => {
    const state = drawState(1, true);
    expect(canChop(state)).toBe(false);
    expect(chopCard(state)).toBe(state);
    expect(getAvailableActions(state).canChop).toBe(false);
  });

  it('allows it with two cards, or when the rule is off', () => {
    expect(canChop(drawState(2, true))).toBe(true);
    expect(canChop(drawState(1, false))).toBe(true);
  });
});

describe('2 contre 2 follows the CHOP settings (1.6.0)', () => {
  const teams = { playerCount: 4 as const, variant: 'teams' as const, suiteOuverture: 0, viergeOuverture: 0 };
  const others = [[card('K', 'spades')], [card('K', 'clubs')], [card('K', 'diamonds')]];

  it('the CHOP malus applies in 2 contre 2', () => {
    const base = playingState({ ...teams, malusChopOuverture: 50 }, [[card('9', 'clubs'), card('7', 'diamonds')], ...others], 'must_draw');
    const chopped = chopCard({ ...base, discardPile: [card('Q', 'hearts', 'top')] });
    expect(chopped.faults.map(f => f.penalty)).toEqual([50]);
  });

  it('CHOP obligatoire applies in 2 contre 2', () => {
    const hand = [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts'), card('9', 'clubs'), card('7', 'diamonds')];
    let state = playingState({ ...teams, chopObligatoire: true }, [hand, ...others]);
    state = { ...state, turnState: { ...state.turnState!, drawSource: 'deck', chopWasAvailableAtTurnStart: true } };
    state = lay(state, OPEN);
    expect(discard(state, '9c').players[0].status).toBe('not_opened');
  });
});

describe('rami direct through Valider l’ouverture (review 1.6.0)', () => {
  it('confirming an opening that leaves cards in hand is refused', () => {
    let state = playingState({ ...rules, ramiDirect: true }, [loose(), [card('K', 'spades')]]);
    state = lay(state, OPEN);
    expect(confirmOpening(state)).toBe(state);
    expect(discard(state, '9c')).toBe(state);
  });

  it('confirming then discarding the last card still goes out', () => {
    const hand = [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts'), card('9', 'clubs')];
    let state = playingState({ ...rules, ramiDirect: true }, [hand, [card('K', 'spades')]]);
    state = confirmOpening(lay(state, OPEN));
    expect(state.players[0].status).toBe('opened');
    const ended = discard(state, '9c');
    expect(ended.phase === 'round_end' || ended.phase === 'game_end').toBe(true);
  });

  it('a SUITE starting at 0 stays 0 after a confirmed opening', () => {
    let state = playingState(rules, [loose(), [card('K', 'spades')]]);
    state = confirmOpening(lay(state, OPEN));
    expect(state.players[0].status).toBe('opened');
    expect(state.suite).toBe(0);
  });
});
