// @vitest-environment node
// 1.6.0: game modes (presets), settable SUITE / VIERGE, 2 contre 2 follows the modes.
import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG } from '../core/types';
import { applyMode, initialSuite, updateRule, viergeThreshold } from '../core/variants';
import { normalizeVariantConfig } from '../core/team-rules';
import { discard } from '../core/engine';
import { card, lay, playingState } from './engine-fixture';

describe('game modes', () => {
  it('applyMode writes the preset and keeps the other settings', () => {
    const blanc = applyMode({ ...DEFAULT_CONFIG, faultePenalty: 150 }, 'blanc');
    expect(blanc).toMatchObject({
      mode: 'blanc', chopObligatoire: false, malusChopOuverture: 0, malusChopJoueurOuvertActif: false,
      chopSeulementOuverture: false, chopCarteObligatoireAJouer: false, tierceObligatoire: true,
      suiteOuverture: 0, viergeOuverture: 0, ramiDirect: true, derniereCarte: false, faultePenalty: 150,
    });
    const chop = applyMode(DEFAULT_CONFIG, 'serre-chop');
    expect(chop).toMatchObject({
      mode: 'serre-chop', chopObligatoire: true, malusChopOuverture: 50, malusChopJoueurOuvertActif: false,
      chopSeulementOuverture: true, chopCarteObligatoireAJouer: true, tierceObligatoire: true,
      ramiDirect: false, derniereCarte: true,
    });
    expect(chop.suiteOuverture).toBeUndefined();
    expect(chop.viergeOuverture).toBeUndefined();
    expect(applyMode(DEFAULT_CONFIG, 'serre')).toMatchObject({ chopObligatoire: false, malusChopOuverture: 50, derniereCarte: true });
  });

  it('thresholds follow the setting or the player count', () => {
    expect(viergeThreshold({ ...DEFAULT_CONFIG, playerCount: 3 })).toBe(101);
    expect(viergeThreshold({ ...DEFAULT_CONFIG, playerCount: 3, viergeOuverture: 40 })).toBe(40);
    expect(initialSuite({ ...DEFAULT_CONFIG, playerCount: 2 })).toBe(111);
    expect(initialSuite({ ...DEFAULT_CONFIG, suiteOuverture: 0 })).toBe(0);
  });

  it('editing a preset field drops the mode; rami blanc keeps rami direct', () => {
    const serre = applyMode(DEFAULT_CONFIG, 'serre');
    expect(updateRule(serre, 'malusChopOuverture', 30).mode).toBeUndefined();
    expect(updateRule(serre, 'faultePenalty', 150).mode).toBe('serre');
    expect(updateRule(serre, 'malusChopOuverture', 50).mode).toBe('serre');
    const blanc = applyMode(DEFAULT_CONFIG, 'blanc');
    expect(updateRule(blanc, 'ramiDirect', false).ramiDirect).toBe(true);
  });

  it('a SUITE at 0 stays 0 after an opening', () => {
    const hand = [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts'), card('9', 'clubs'), card('7', 'diamonds')];
    let state = playingState({ playerCount: 2, suiteOuverture: 0, viergeOuverture: 0 }, [hand, [card('5', 'spades')]]);
    expect(state.suite).toBe(0);
    expect(state.initialThreshold).toBe(0);
    state = lay(state, [{ ids: ['2h', '3h', '4h'], type: 'tierce' }]);
    state = discard(state, '9c');
    expect(state.players[0].status).toBe('opened');
    expect(state.suite).toBe(0);
  });

  it('a SUITE that does not start at 0 still rises to the opening total + 1', () => {
    const hand = [card('J', 'hearts'), card('Q', 'hearts'), card('K', 'hearts'), card('9', 'clubs'), card('7', 'diamonds')];
    let state = playingState({ playerCount: 2, suiteOuverture: 20, viergeOuverture: 0 }, [hand, [card('5', 'spades')]]);
    expect(state.suite).toBe(20);
    state = lay(state, [{ ids: ['Jh', 'Qh', 'Kh'], type: 'tierce' }]);
    state = discard(state, '9c');
    expect(state.players[0].status).toBe('opened');
    expect(state.suite).toBe(31);
  });

  it('2 contre 2 keeps the chosen CHOP settings', () => {
    const teams = normalizeVariantConfig({ ...applyMode(DEFAULT_CONFIG, 'serre-chop'), variant: 'teams', playerCount: 4 });
    expect(teams).toMatchObject({ chopObligatoire: true, malusChopOuverture: 50, rsScorePerCard: 10, rjScorePerCard: 20 });
  });
});
