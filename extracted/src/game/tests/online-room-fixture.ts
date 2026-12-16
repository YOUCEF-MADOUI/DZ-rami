// Shared fixture: a started 3-player online room (viewer = player 0).
import { DEFAULT_CONFIG, type Combination, type GameCard, type Rank, type Suit } from '@/game/core/types';
import { createInitialGameState, performDrawing, startNewRound } from '@/game/core/engine';
import { projectPlayerView } from '@/game/core/public-view';
import type { RoomView } from '@/game/online/protocol';

let serial = 0;
const card = (rank: Rank, suit: Suit): GameCard => ({
  id: `online-${rank}-${suit}-${++serial}`,
  rank,
  suit,
  pack: 1,
  isJoker: false,
});

const tierce = (ownerId: string, rank: Rank, suit: Suit): Combination => ({
  id: `combo-${ownerId}-${rank}-${suit}`,
  type: 'tierce',
  ownerId,
  cards: [card(rank, suit), card(rank, suit), card(rank, suit)],
});

/** A started 3-player online room whose table already holds three melds. */
export function roomWithTable(): RoomView {
  const config = { ...DEFAULT_CONFIG, playerCount: 3 as const };
  const names = ['Yacine', 'Amine', 'Karim'];
  let state = startNewRound(performDrawing(createInitialGameState(config, names)));

  // Take cards out of the stock so the deck stays a valid 108-card deck.
  const stock = [...state.deck];
  const pick = (rank: Rank, suit: Suit) => stock.splice(stock.findIndex(c => !c.isJoker && c.rank === rank && c.suit === suit), 1)[0];
  const meld = (ownerIdx: number, ranks: Rank[], suit: Suit): Combination => ({
    id: `online-meld-${ownerIdx}-${ranks[0]}-${suit}`,
    type: 'tierce',
    ownerId: state.players[ownerIdx].id,
    cards: ranks.map(rank => pick(rank, suit)),
  });
  state = {
    ...state,
    deck: stock,
    tableCombinations: [
      meld(1, ['3', '4', '5'], 'hearts'),
      meld(0, ['9', '10', 'J'], 'spades'),
      meld(2, ['Q', 'K', 'A'], 'clubs'),
      meld(1, ['6', '7', '8'], 'diamonds'),
    ],
  };

  const view = projectPlayerView(state, state.players[0].id);
  const ids = state.players.map(p => p.id);
  return {
    id: 'room-1',
    name: 'Table groupée',
    variant: 'classic',
    count: 3,
    capacity: 3,
    status: 'playing',
    spectatorCount: 0,
    viewerRole: 'player',
    allowReplacement: false,
    spectators: [],
    leftSeats: [],
    absentMinutes: 0,
    absentReplace: "host",
    faultDecision: "game",
    canReplace: false,
    private: false,
    revision: 1,
    hostPlayerId: ids[0],
    viewerId: ids[0],
    config,
    members: state.players.map((p, i) => ({
      playerId: p.id,
      name: p.name,
      ready: true,
      connected: true,
      seat: p.seat,
    })),
    game: {
      ...view,
      draw: null,
      pristine: false,
      viewerId: ids[0],
      roundNumber: 1,
      suite: state.suite,
      lastOpeningTotal: 0,
      vierge: state.initialThreshold,
      turnPhase: state.turnState?.phase ?? null,
      myDraft: [],
      actions: null,
      chopPending: false,
      chopMustOpen: false,
      phase: 'playing',
    },
  } as RoomView;
}


/** The same room right after a rami: the round is over, the viewer still has cards. */
export function roundEndRoom(): RoomView {
  const room = roomWithTable();
  return { ...room, game: { ...room.game!, phase: 'round_end', turnPhase: null, actions: null } } as RoomView;
}
