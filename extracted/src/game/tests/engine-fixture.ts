// Shared engine helpers for 1.6.0 rule tests: forced hands, a playing state
// built through the engine (thresholds come from the config), combo laying.
import { createInitialGameState, placeCombination } from '../core/engine';
import { DEFAULT_CONFIG, type Card, type GameCard, type GameConfig, type GameState, type Player, type Rank, type Suit, type TurnState } from '../core/types';

export function card(rank: Rank, suit: Suit, id = `${rank}${suit[0]}`): Card {
  return { id, rank, suit, pack: 1, isJoker: false };
}

export function turnState(playerId: string, phase: TurnState['phase'] = 'playing', overrides: Partial<TurnState> = {}): TurnState {
  return {
    playerId,
    phase,
    hasDrawn: phase === 'playing',
    hasDiscarded: false,
    isInitialDealTurn: false,
    chopWasAvailableAtTurnStart: false,
    chopRejectedThisTurn: false,
    actionsThisTurn: [],
    recoveredJokers: [],
    reusedJokers: [],
    temporaryCombinations: [],
    ...overrides,
  };
}

/** Player 0 to play, with the given hands; thresholds as the engine computes them. */
export function playingState(config: Partial<GameConfig>, hands: GameCard[][], phase: TurnState['phase'] = 'playing'): GameState {
  const full: GameConfig = { ...DEFAULT_CONFIG, ...config };
  const names = Array.from({ length: full.playerCount }, (_, i) => `P${i}`);
  const base = createInitialGameState(full, names, { humans: 'all' });
  const players: Player[] = base.players.map((p, i) => ({ ...p, hand: hands[i] ?? [] }));
  return {
    ...base,
    phase: 'playing',
    players,
    deck: [card('9', 'spades', 'deck-1'), card('8', 'spades', 'deck-2')],
    discardPile: [],
    tableCombinations: [],
    currentPlayerIndex: 0,
    firstPlayerIndex: 0,
    turnState: turnState(players[0].id, phase),
    roundNumber: 1,
  };
}

/** Places each group of card ids as a combination; throws when the engine refuses one. */
export function lay(state: GameState, groups: { ids: string[]; type: 'tierce' | 'carre' }[]): GameState {
  let current = state;
  for (const group of groups) {
    const next = placeCombination(current, group.ids, group.type);
    if (next === current) throw new Error(`engine refused ${group.ids.join(',')}`);
    current = next;
  }
  return current;
}
