// @vitest-environment node
// 1.6.0: robots play rami blanc (rami direct) and respect dernière carte.
import { describe, it, expect } from 'vitest';
import { executeAITurn } from '../ai/ai-player';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';
import { assertDeckIntegrity } from '../core/deck-integrity';
import { DEFAULT_CONFIG, type GameConfig, type GameState } from '../core/types';
import { applyMode } from '../core/variants';
import { card, playingState } from './engine-fixture';

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plays a whole all-robot round; calls `beforeTurn` before each robot turn. */
function playRound(config: GameConfig, seed: number, beforeTurn?: (s: GameState) => void, after?: (before: GameState, s: GameState) => void) {
  const original = Math.random;
  Math.random = mulberry32(seed);
  try {
    const names = Array.from({ length: config.playerCount }, (_, i) => `AI-${i}`);
    const drawn = performDrawing(createInitialGameState(config, names));
    let state = startNewRound({ ...drawn, players: drawn.players.map(p => ({ ...p, isAI: true })) });
    for (let turn = 0; turn < 2000 && state.phase === 'playing'; turn++) {
      const before = state;
      beforeTurn?.(state);
      state = executeAITurn(state);
      after?.(before, state);
      if (state.phase === 'playing' && state.currentPlayerIndex === before.currentPlayerIndex)
        throw new Error(`seed ${seed}: robot turn stuck on ${before.players[before.currentPlayerIndex].id}`);
      assertDeckIntegrity(state);
    }
    return state;
  } finally {
    Math.random = original;
  }
}

describe('robots and the 1.6.0 rules', () => {
  it('play rami blanc rounds to the end, and go out when their hand allows it', () => {
    let wins = 0;
    let unfinished = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const playerCount = (2 + (seed % 4)) as GameConfig['playerCount'];
      const state = playRound(applyMode({ ...DEFAULT_CONFIG, playerCount }, 'blanc'), seed);
      if (state.phase === 'playing') unfinished++;
      const end = state.roundResults.at(-1)?.endType;
      if (state.phase !== 'playing' && (end === 'RS' || end === 'RJ')) wins++;
    }
    // Measured: 1 rami in 40 rounds with the greedy planner, 9 with the exhaustive one.
    expect(wins).toBeGreaterThanOrEqual(5);
    // Robots chopping every discard (no malus in rami blanc) never drew from the
    // stock, so the 3-cycle end never came: every round must end on its own.
    expect(unfinished).toBe(0);
  }, 120_000);

  it('a robot with one card never takes the discard under dernière carte', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const playerCount = (2 + (seed % 4)) as GameConfig['playerCount'];
      playRound(applyMode({ ...DEFAULT_CONFIG, playerCount }, 'serre'), 100 + seed, undefined, (before, after) => {
        const me = before.players[before.currentPlayerIndex];
        if (before.turnState?.phase !== 'must_draw' || me.hand.length !== 1) return;
        const first = after.actionHistory.slice(before.actionHistory.length).find(a => a.playerId === me.id);
        expect(first?.type).not.toBe('chop');
      });
    }
  }, 60_000);

  it('a robot opens in rami blanc only when it goes out', () => {
    const hand = [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts'), card('9', 'clubs'), card('7', 'diamonds'), card('K', 'spades')];
    const config = applyMode({ ...DEFAULT_CONFIG, playerCount: 2 }, 'blanc');
    const state = playingState(config, [hand, [card('5', 'clubs'), card('6', 'clubs')]], 'must_draw');
    const after = executeAITurn(state);
    expect(after.players[0].status).toBe('not_opened');
    expect(after.tableCombinations.filter(c => c.ownerId === 'player-0')).toHaveLength(0);
    expect(after.currentPlayerIndex).toBe(1);
  });
});
