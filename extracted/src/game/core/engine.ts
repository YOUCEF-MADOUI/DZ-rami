import { chopMalus, enforceMode, initialSuite, viergeThreshold, RAMI_DIRECT_REFUSAL } from './variants';
import { normalizeVariantConfig, isTeamMode, isChopMalus, openingRequirements, isDiscardPlayable, calculateTeamScores, settleTeamScores, teamOf, TEAM_IDS } from './team-rules';
// =====================================================
// GAME ENGINE - Core game loop and state management
// =====================================================
import {
  GameState, GameConfig, GameCard, Player, Combination,
  TurnState, TurnAction, RoundResult, Fault, FaultType, CompletedTurnActionSnapshot,
  DEFAULT_CONFIG, INITIAL_THRESHOLDS, GamePhase,
  getCardDisplayName, RoundEndType, ReportRecord, TablePosition,
  getSeatOrder, JokerPlacement, OpeningUndo,
} from './types';
import { getJokerExtensionChoices, JokerExtensionSide } from './validation';
import { createDeck, shuffleDeck, dealCards, performTirage } from './deck';
import {
  validateCombination, validateFirstPose, canAddToCombination,
  canRecoverJoker, isCardPlayableOnTable,
  getJokerCount, createFault,
  resolveJokerPlacement, applyJokerPlacement,
  getStableJokerPlacement, isTrueCarre, insertCardAtLogicalPosition,
  isExplicitPlacementValid, calculateCombinationValue, canonicalizeCombination, refreshJokerMetadata, getJokerRepresentation,
} from './validation';

/**
 * Player indices ordered by the seats they occupy around the table. This is
 * the single source of truth for turn order, dealing order and the round
 * starter rotation — never an array index or an id.
 */
export function getPlayOrder(state: GameState): number[] {
  const seats = getSeatOrder(state.config.playerCount);
  return state.players
    .map((player, index) => ({ index, position: seats.indexOf(player.seat) }))
    .filter(entry => entry.position >= 0)
    .sort((a, b) => a.position - b.position)
    .map(entry => entry.index);
}

/** Index of the player who occupies the next seat after `fromIndex`. */
export function getNextSeatIndex(state: GameState, fromIndex: number): number {
  const order = getPlayOrder(state);
  if (order.length === 0) return fromIndex;
  const at = order.indexOf(fromIndex);
  if (at < 0) return order[0];
  return order[(at + 1) % order.length];
}

/** Index of the player who occupies the previous seat before `fromIndex`. */
export function getPreviousSeatIndex(state: GameState, fromIndex: number): number {
  const order = getPlayOrder(state);
  if (order.length === 0) return fromIndex;
  const at = order.indexOf(fromIndex);
  if (at < 0) return order[0];
  return order[(at - 1 + order.length) % order.length];
}

/** Round starter of the next round: the next seat after the current starter. */
export function getNextRoundStarterIndex(state: GameState): number {
  return getNextSeatIndex(state, state.firstPlayerIndex);
}

/** Seat label of a player, useful for the interface and for debugging. */
export function getPlayerSeat(state: GameState, playerIndex: number): TablePosition {
  return state.players[playerIndex]?.seat ?? 'south';
}

/** Detached recursive evidence cannot be changed by later turn mutations. */
function frozenSnapshot<T>(value: T): T {
  const copy = structuredClone(value);
  function freeze(item: unknown): void {
    if (item && typeof item === 'object') {
      Object.values(item).forEach(freeze);
      Object.freeze(item);
    }
  }
  freeze(copy);
  return copy;
}

function nextCombinationId(state: GameState): string {
  const base = `combo-r${state.roundNumber}-p${state.currentPlayerIndex}-a${state.actionHistory.length}`;
  const existingIds = new Set([
    ...state.tableCombinations.map(combo => combo.id),
    ...(state.turnState?.temporaryCombinations ?? []).map(combo => combo.id),
  ]);
  let suffix = 0;
  let candidate = base;
  while (existingIds.has(candidate)) candidate = `${base}-${++suffix}`;
  return candidate;
}

const OPENING_DRAFT_ACTION_TYPES = new Set<TurnAction['type']>([
  'place_combination', 'add_to_combination', 'recover_joker', 'reuse_joker',
]);

function getPlayerTurnCombinations(state: GameState, playerId: string): Combination[] {
  const committed = state.tableCombinations.filter(combo => combo.ownerId === playerId);
  const pending = state.turnState?.playerId === playerId
    ? state.turnState.temporaryCombinations.filter(combo => combo.ownerId === playerId)
    : [];
  return [...committed, ...pending];
}

function removeOpeningDraftActions(history: TurnAction[], turn: TurnState): TurnAction[] {
  const reversible = new Set(turn.actionsThisTurn.filter(action => OPENING_DRAFT_ACTION_TYPES.has(action.type)));
  return history.filter(action => !reversible.has(action));
}

function rollbackOpeningDraft(state: GameState, playerId: string): GameState {
  const turn = state.turnState;
  if (!turn) return state;
  const draft = turn.temporaryCombinations.filter(combo => combo.ownerId === playerId);
  if (draft.length === 0) return state;
  const returnedCards = draft.flatMap(combo => combo.cards);
  return {
    ...state,
    actionHistory: removeOpeningDraftActions(state.actionHistory, turn),
    players: state.players.map(player => player.id === playerId
      ? { ...player, hand: [...player.hand, ...returnedCards] }
      : player),
    turnState: {
      ...turn,
      temporaryCombinations: turn.temporaryCombinations.filter(combo => combo.ownerId !== playerId),
      actionsThisTurn: turn.actionsThisTurn.filter(action => !OPENING_DRAFT_ACTION_TYPES.has(action.type)),
      recoveredJokers: [],
      reusedJokers: [],
    },
  };
}

/**
 * Which players are controlled by a human.
 *  - default (solo): only the first player, the others are robots;
 *  - `all`: local pass-and-play, every seat is human;
 *  - explicit indices: any mix (used by tests and future modes).
 */
export interface HumansOption {
  humans?: "first" | "all" | readonly number[];
}

/** Pure helper so the human/AI split is testable without building a game. */
export function isHumanSeat(
  humans: HumansOption["humans"],
  index: number,
  playerCount: number,
): boolean {
  if (humans === "all") return true;
  if (Array.isArray(humans)) return humans.includes(index);
  return index === 0 || playerCount <= 0;
}

export function createInitialGameState(
  config: GameConfig,
  playerNames: string[],
  options: HumansOption = {},
): GameState {
  config=enforceMode(normalizeVariantConfig(config));
  if(isTeamMode(config)&&playerNames.length!==4)throw new Error('Quatre noms requis en 2 contre 2.');
  const playerCount = config.playerCount;
  const initialThreshold = viergeThreshold(config);

  const seats = getSeatOrder(playerCount);
  const players: Player[] = playerNames.map((name, i) => ({
    id: `player-${i}`,
    name,
    hand: [],
    status: 'not_opened',
    isAI: !isHumanSeat(options.humans, i, playerNames.length),
    seat: seats[i], // SUD, EST, NORD-EST, NORD-OUEST, OUEST in rotation order
    score: 0,
    roundScores: [],
    hasChoppedThisRound: false,
    usedInitialThreshold: false,
  }));

  return {
    config,
    phase: 'setup',
    players,
    deck: [],
    discardPile: [],
    basePile: [],
    discardHistory: [],
    tableCombinations: [],
    currentPlayerIndex: 0,
    firstPlayerIndex: 0,
    turnState: null,
    lastOpeningTotal: undefined,
    suite: initialSuite(config),
    suiteLocked: false,
    initialThreshold,
    lastDiscardFaceDown: false,
    roundNumber: 0,
    cycleCount: 0,
    lastOpeningPlayerIndex: null,
    roundResults: [],
    actionHistory: [],
    lastCompletedTurnAction: null,
    lastCompletedTurnActionsByPlayer: {},
    faultHistoryByPlayer: {},
    reports: [],
    faults: [],
  };
}

/**
 * The tirage only decides WHO starts. Seats are physical and never move: the
 * local player stays SUD and every opponent keeps its own place at the table.
 */
export function performDrawing(state: GameState): GameState {
  const order = performTirage(state.config.playerCount);
  const firstPlayerIndex = order[0] ?? 0;

  return {
    ...state,
    phase: 'drawing',
    firstPlayerIndex,
    currentPlayerIndex: firstPlayerIndex,
  };
}

function startNewRoundImpl(state: GameState): GameState {
  if(state.phase==='game_end')return state;
  // 1.6.0: a report filed after the rami may have pushed a total to the target.
  const ended=finalizeScoreLimit(state);
  if(ended.phase==='game_end')return ended;
  const deck = shuffleDeck(createDeck());
  const roundStarterIndex = state.roundNumber === 0
    ? state.firstPlayerIndex
    : getNextRoundStarterIndex(state);
  const { hands, remainingDeck } = dealCards(
    deck,
    getPlayOrder(state),
    roundStarterIndex
  );

  const players = state.players.map((p, i) => ({
    ...p,
    hand: hands[i],
    status: 'not_opened' as const,
    openingValue: undefined,
    openingTotal: undefined,
    openingSuiteThreshold: undefined,
    openingThreshold: undefined,
    hasChoppedThisRound: false,
    usedInitialThreshold: false,
  }));

  const initialThreshold = viergeThreshold(state.config);

  return {
    ...state,
    phase: 'playing',
    players,
    deck: remainingDeck,
    discardPile: [],
    basePile: [],
    discardHistory: [],
    tableCombinations: [],
    currentPlayerIndex: roundStarterIndex,
    firstPlayerIndex: roundStarterIndex,
    // The starter already received 15 cards. Begin directly in the play phase;
    // drawCard is therefore unable to give them a forbidden 16th card.
    turnState: createTurnState(players[roundStarterIndex].id, true),
    lastOpeningTotal: undefined,
    suite: initialSuite(state.config),
    suiteLocked: false,
    initialThreshold,
    lastDiscardFaceDown: false,
    roundNumber: state.roundNumber + 1,
    cycleCount: 0,
    lastOpeningPlayerIndex: null,
    faults: [],
    actionHistory: [],
    lastCompletedTurnAction: null,
    lastCompletedTurnActionsByPlayer: {},
    faultHistoryByPlayer: {},
    reports: [],
  };
}

function createTurnState(playerId: string, isInitialDealTurn = false): TurnState {
  return {
    playerId,
    phase: isInitialDealTurn ? 'playing' : 'must_draw',
    hasDrawn: false,
    hasDiscarded: false,
    isInitialDealTurn,
    chopWasAvailableAtTurnStart: false,
    chopRejectedThisTurn: false,
    actionsThisTurn: [],
    recoveredJokers: [],
    reusedJokers: [],
    temporaryCombinations: [],
  };
}

/** Single engine entry point for validating a first opening candidate. */
export function validateOpening(
  state: GameState,
  playerId: string,
  combinations: Combination[],
  remainingHand?: GameCard[],
): ReturnType<typeof validateFirstPose> {
  const player = state.players.find(candidate => candidate.id === playerId);
  if (!player) {
    return { valid: false, vierge: 0, total: 0, requiredThreshold: state.initialThreshold, errors: ['Player not found'] };
  }
  // Retained for compatibility with AI planning callers; hand Jokers do not alter VIERGE.
  void remainingHand;
  // Independent thresholds: natural points >= VIERGE and total >= SUITE.
  return validateFirstPose(
    combinations,
    openingRequirements(state,playerId).natural,
    openingRequirements(state,playerId).waived ? {...state.config,tierceObligatoire:false} : state.config,
    openingRequirements(state,playerId).total,
  );
}

/**
 * 1.7.0: in multiplayer (lenientOpening) a draft of valid combinations opens even
 * below the SUITE, the VIERGE or without a natural tierce; the other players must
 * report the fault. Solo, and a table where every other seat is a robot, keep the refusal.
 */
function acceptsOpening(state: GameState, combinations: Combination[], validation: ReturnType<typeof validateFirstPose>): boolean {
  if (validation.valid) return true;
  // Review 1.7.0: only when another human can report it (robots never report).
  const current = state.players[state.currentPlayerIndex];
  const anotherHuman = state.players.some(player => player.id !== current?.id && !player.isAI);
  return Boolean(state.config.lenientOpening) && anotherHuman && combinations.length > 0 &&
    combinations.every(combo => validateCombination(combo).valid);
}

// ---- DRAW ----

function drawCardImpl(state: GameState): GameState {
  if (
    state.phase !== 'playing' ||
    !state.turnState ||
    state.turnState.phase !== 'must_draw' ||
    state.turnState.playerId !== state.players[state.currentPlayerIndex]?.id ||
    state.turnState.isInitialDealTurn
  ) {
    return state;
  }

  if (state.deck.length === 0) {
    // Need to reshuffle the discard pile back into the deck.
    const reshuffled = handleEmptyDeck(state);
    // If the round ended (null round) or still no deck available, stop here.
    if (reshuffled.phase !== 'playing' || reshuffled.deck.length === 0) return reshuffled;
    // Otherwise continue drawing from the freshly reshuffled deck.
    return drawCard(reshuffled);
  }

  const card = state.deck[0];
  const remainingDeck = state.deck.slice(1);
  const currentPlayer = state.players[state.currentPlayerIndex];

  const updatedPlayers = state.players.map(p =>
    p.id === currentPlayer.id
      ? { ...p, hand: [...p.hand, card] }
      : p
  );

  const action: TurnAction = {
    type: 'draw',
    playerId: currentPlayer.id,
    data: { cardId: card.id },
    timestamp: Date.now(),
  };

  return {
    ...state,
    deck: remainingDeck,
    players: updatedPlayers,
    turnState: {
      ...state.turnState,
      phase: 'playing',
      hasDrawn: true,
      drawnCard: card,
      drawSource: 'deck',
      chopWasAvailableAtTurnStart: state.turnState.chopWasAvailableAtTurnStart || canChop(state),
      actionsThisTurn: [...state.turnState.actionsThisTurn, action],
    },
    actionHistory: [...state.actionHistory, action],
  };
}

// ---- CHOP ----

/**
 * 1.6.0 rami direct: ending this turn with an opening is refused while cards
 * would stay in hand (the player takes them back with "Annuler").
 */
export function ramiDirectBlocks(state: GameState, cardId: string): boolean {
  if (!state.config.ramiDirect || state.phase !== 'playing' || state.turnState?.phase !== 'playing') return false;
  const player = state.players[state.currentPlayerIndex];
  const discardCard = player?.hand.find(handCard => handCard.id === cardId);
  if (!player || !discardCard || player.hand.length <= 1) return false;
  return validateTurnEnd(state, player, discardCard).isOpening;
}

/** Review 1.6.0: why the engine would refuse this discard (null: not a new-rule refusal). */
export function ruleRefusal(state: GameState, cardId: string): string | null {
  return ramiDirectBlocks(state, cardId) ? RAMI_DIRECT_REFUSAL : null;
}

export function canChop(state: GameState): boolean {
  if (
    state.phase !== 'playing' ||
    !state.turnState ||
    state.turnState.phase !== 'must_draw' ||
    state.turnState.playerId !== state.players[state.currentPlayerIndex]?.id
  ) return false;
  if (state.turnState.chopRejectedThisTurn || state.discardPile.length === 0) return false;
  // 1.6.0 dernière carte: with a single card left, no CHOP of the previous discard.
  if (state.config.derniereCarte && state.players[state.currentPlayerIndex].hand.length === 1) return false;
  return true;
}

function chopCardImpl(state: GameState): GameState {
  if (!canChop(state)) return state;

  const card = state.discardPile[state.discardPile.length - 1];
  const currentPlayer = state.players[state.currentPlayerIndex];
  const updatedPlayers = state.players.map(p =>
    p.id === currentPlayer.id
      ? { ...p, hand: [...p.hand, card], hasChoppedThisRound: true }
      : p
  );

  const prevPlayerIndex = getPreviousSeatIndex(state, state.currentPlayerIndex);
  // 1.8.5: the malus of an opened player waits until the card is played on the table.
  const malus = currentPlayer.status === 'not_opened' ? chopMalus(state.config, false) : 0;
  const chopFaultId = malus > 0
    ? `chop:${state.roundNumber}:${currentPlayer.id}:${card.id}:${state.actionHistory.length}`
    : undefined;
  const faults: Fault[] = malus > 0 ? [{
    id: chopFaultId,
    playerId: state.players[prevPlayerIndex].id,
    type: 'other_violation',
    penalty: malus,
    description: `Malus CHOP ouverture: +${malus}`,
  }] : [];
  const action: TurnAction = {
    type: 'chop',
    playerId: currentPlayer.id,
    data: { cardId: card.id },
    timestamp: Date.now(),
  };

  return {
    ...state,
    players: updatedPlayers,
    discardPile: state.discardPile.slice(0, -1),
    faults: [...state.faults, ...faults],
    turnState: {
      ...state.turnState!,
      phase: 'playing',
      hasDrawn: true,
      drawnCard: card,
      drawSource: 'chop',
      mandatoryChopCardId: state.config.chopCarteObligatoireAJouer ? card.id : undefined,
      chopWasAvailableAtTurnStart: true,
      previousHasChoppedThisRound: currentPlayer.hasChoppedThisRound,
      chopPenaltyFaultId: chopFaultId,
      actionsThisTurn: [...state.turnState!.actionsThisTurn, action],
    },
    actionHistory: [...state.actionHistory, action],
  };
}

/**
 * 1.8.5: an opened player chopped and now plays that card on a combination that
 * was already on the table before his turn: the player who threw it gets the
 * malus. A new combination (even extended the same turn) gives none. The same
 * card of the other pack stands for the chopped one while that one is in hand.
 */
function chargeOpenedChop(before: GameState, after: GameState, combinationId: string, cardIds: string[]): GameState {
  const turn = before.turnState;
  if (after === before || !turn || !after.turnState || turn.drawSource !== 'chop' || !turn.drawnCard) return after;
  if (turn.openedThisTurn || turn.chopPenaltyFaultId) return after;
  const player = before.players[before.currentPlayerIndex];
  if (player.status !== 'opened') return after;
  const malus = chopMalus(before.config, true);
  if (malus <= 0) return after;
  if (turn.actionsThisTurn.some(action => action.type === 'place_combination' && action.data.comboId === combinationId)) return after;
  const chopped = turn.drawnCard;
  const inHand = player.hand.some(card => card.id === chopped.id);
  if (!player.hand.some(card => cardIds.includes(card.id) && (card.id === chopped.id || (inHand && sameCardFace(card, chopped))))) return after;
  const id = `chop:${before.roundNumber}:${player.id}:${chopped.id}:${before.actionHistory.length}`;
  return {
    ...after,
    faults: [...after.faults, {
      id,
      playerId: before.players[getPreviousSeatIndex(before, before.currentPlayerIndex)].id,
      type: 'other_violation',
      penalty: malus,
      description: `Malus CHOP joueur ouvert: +${malus}`,
    }],
    turnState: { ...after.turnState, chopPenaltyFaultId: id },
  };
}

/** Undo only the untouched CHOP transaction; once a card is played onto the
 * table, the action is committed and the chopped card can no longer be returned. */
function rejectChopImpl(state: GameState): GameState {
  const turn = state.turnState;
  if (
    state.phase !== 'playing' ||
    !turn?.drawnCard ||
    turn.phase !== 'playing' ||
    turn.playerId !== state.players[state.currentPlayerIndex]?.id ||
    turn.drawSource !== 'chop'
  ) return state;

  const currentPlayer = state.players[state.currentPlayerIndex];
  const canUndoOpeningDraft = currentPlayer.status === 'not_opened';
  if (turn.actionsThisTurn.some(action =>
    action.type !== 'chop' && !(canUndoOpeningDraft && OPENING_DRAFT_ACTION_TYPES.has(action.type))
  )) return state;

  const card = turn.drawnCard;
  // First-pose combinations are still an uncommitted draft. Undoing CHOP also
  // returns those cards, so the single physical chopped ID is removed exactly once.
  if (state.tableCombinations.some(combo => combo.cards.some(tableCard => tableCard.id === card.id))) return state;
  const handAfterDraftRollback = [
    ...currentPlayer.hand,
    ...turn.temporaryCombinations.flatMap(combo => combo.cards),
  ];
  const choppedCopies = handAfterDraftRollback.filter(handCard => handCard.id === card.id).length;
  if (choppedCopies !== 1) return state;
  const restoredHand = handAfterDraftRollback.filter(handCard => handCard.id !== card.id);

  const updatedPlayers = state.players.map(player =>
    player.id === currentPlayer.id
      ? {
          ...player,
          hand: restoredHand,
          hasChoppedThisRound: turn.previousHasChoppedThisRound ?? false,
        }
      : player
  );

  return {
    ...state,
    actionHistory: canUndoOpeningDraft ? removeOpeningDraftActions(state.actionHistory, turn) : state.actionHistory,
    players: updatedPlayers,
    discardPile: [...state.discardPile, card],
    lastDiscardFaceDown: false,
    faults: turn.chopPenaltyFaultId
      ? state.faults.filter(fault => fault.id !== turn.chopPenaltyFaultId)
      : state.faults,
    turnState: {
      ...turn,
      phase: 'must_draw',
      hasDrawn: false,
      drawnCard: undefined,
      drawSource: undefined,
      mandatoryChopCardId: undefined,
      previousHasChoppedThisRound: undefined,
      chopPenaltyFaultId: undefined,
      chopRejectedThisTurn: true,
      temporaryCombinations: [],
      actionsThisTurn: [],
      recoveredJokers: [],
      reusedJokers: [],
    },
  };
}

// ---- PLACE COMBINATION ----

function placeCombinationImpl(
  state: GameState,
  cardIds: string[],
  type: 'tierce' | 'carre',
  jokerPlacement?: JokerPlacement
): GameState {
  if (
    state.phase !== 'playing' ||
    !state.turnState ||
    state.turnState.phase !== 'playing' ||
    state.turnState.playerId !== state.players[state.currentPlayerIndex]?.id
  ) return state;

  const currentPlayer = state.players[state.currentPlayerIndex];
  if (new Set(cardIds).size !== cardIds.length) return state;
  const cards = cardIds.map(id => currentPlayer.hand.find(c => c.id === id)).filter(Boolean) as GameCard[];

  if (cards.length !== cardIds.length || currentPlayer.hand.length - cards.length < 1) return state;

  const comboId = nextCombinationId(state);
  const combo: Combination = {
    id: comboId,
    type,
    cards,
    ownerId: currentPlayer.id,
    completedById: type === 'carre' && cards.length === 4 ? currentPlayer.id : undefined,
  };

  // Keep the Joker exactly where the player put it while preparing the meld.
  // The explicit placement wins; auto-detection is only a fallback used when no
  // arrangement was supplied (AI planning, programmatic calls).
  const explicitPlacement = jokerPlacement ?? resolveJokerPlacement(cards, type);
  if (explicitPlacement && !isExplicitPlacementValid(combo, explicitPlacement)) return state;
  if (explicitPlacement) combo.jokerPlacement = explicitPlacement;
  const placement = applyJokerPlacement(combo);
  if (explicitPlacement && !placement.jokerPlacement) return state;
  const jokerRep = placement.jokerRepresents;
  if (jokerRep) {
    combo.jokerRepresents = jokerRep;
    combo.jokerPosition = placement.jokerPosition;
  }

  // A pose prepared IN THE HAND stays limited to 5 cards for a run.
  const validation = validateCombination(placement, { maxTierceLength: 5 });
  if (!validation.valid) return state;

  // Natural cards are ordered along the run; the Joker keeps its own slot.
  const ordered = canonicalizeCombination(applyJokerPlacement(placement));
  if (!validateCombination(ordered, { maxTierceLength: 5 }).valid) return state;
  combo.cards = ordered.cards;
  combo.jokerPlacement = ordered.jokerPlacement;
  combo.jokerPosition = ordered.jokerPosition;
  combo.jokerRepresents = ordered.jokerRepresents;

  // Remove cards from hand
  const remainingHand = currentPlayer.hand.filter(c => !cardIds.includes(c.id));

  const updatedPlayers = state.players.map(p =>
    p.id === currentPlayer.id ? { ...p, hand: remainingHand } : p
  );

  Object.assign(combo, refreshJokerMetadata(combo));
  const isOpeningDraft = currentPlayer.status === 'not_opened';
  const action: TurnAction = {
    type: 'place_combination',
    playerId: currentPlayer.id,
    data: { comboId, cardIds: [...cardIds], stagedOpening: isOpeningDraft },
    timestamp: Date.now(),
  };

  return {
    ...state,
    players: updatedPlayers,
    tableCombinations: isOpeningDraft ? state.tableCombinations : [...state.tableCombinations, combo],
    turnState: {
      ...state.turnState,
      temporaryCombinations: isOpeningDraft
        ? [...state.turnState.temporaryCombinations, combo]
        : state.turnState.temporaryCombinations,
      actionsThisTurn: [...state.turnState.actionsThisTurn, action],
      reusedJokers: [...new Set([
        ...state.turnState.reusedJokers,
        ...cards.filter(card => state.turnState!.recoveredJokers.includes(card.id)).map(card => card.id),
      ])],
    },
    actionHistory: [...state.actionHistory, action],
  };
}

/** Commit the whole opening atomically without ending the turn. */
function confirmOpeningImpl(state: GameState): GameState {
  const turn = state.turnState;
  const player = state.players[state.currentPlayerIndex];
  if (state.phase !== 'playing' || !turn || turn.phase !== 'playing' || turn.playerId !== player.id || player.status === 'opened') return state;
  if (state.config.chopObligatoire && turn.drawSource === 'deck' && turn.chopWasAvailableAtTurnStart) return state;
  const requirements=openingRequirements(state,player.id);
  if(!turn.temporaryCombinations.length)return state;
  const validation = validateOpening(state, player.id, turn.temporaryCombinations);
  if (!acceptsOpening(state, turn.temporaryCombinations, validation) || player.hand.length < 1) return state;
  // 1.6.0 rami direct: the opening must go out this turn (only the discard left).
  if (state.config.ramiDirect && player.hand.length > 1) return state;
  // 1.6.0: a SUITE that starts at 0 stays 0 for the whole round.
  const movesSuite = !requirements.waived && initialSuite(state.config) !== 0;
  const openingUndo: OpeningUndo = {
    players: state.players, tableCombinations: state.tableCombinations, basePile: state.basePile,
    suite: state.suite, suiteLocked: state.suiteLocked, lastOpeningTotal: state.lastOpeningTotal,
    lastOpeningPlayerIndex: state.lastOpeningPlayerIndex, cycleCount: state.cycleCount, faults: state.faults,
    actionHistoryLength: state.actionHistory.length, turn,
  };
  return { ...state,
    players: state.players.map(p => p.id === player.id ? { ...p, status: 'opened', openingValue: validation.vierge,
      openingTotal: validation.total, openingSuiteThreshold: requirements.total, openingThreshold: validation.requiredThreshold } : p),
    tableCombinations: [...state.tableCombinations, ...turn.temporaryCombinations],
    turnState: { ...turn, temporaryCombinations: [], openedThisTurn: true, openingUndo }, suite: movesSuite?Math.max(state.suite, validation.total + 1):state.suite,
    lastOpeningTotal: movesSuite?validation.total:state.lastOpeningTotal,
    suiteLocked: true, cycleCount: 0, lastOpeningPlayerIndex: requirements.waived?state.lastOpeningPlayerIndex:state.currentPlayerIndex };
}

/**
 * 1.8.5: until the discard, every combination laid from the hand during the
 * opening turn counts in the opening — also what comes after it was validated,
 * and a carré already returned to the base. The SUITE follows.
 */
function refreshOpening(state: GameState): GameState {
  const turn = state.turnState;
  const undo = turn?.openingUndo;
  if (!turn || !undo || !turn.openedThisTurn) return state;
  const player = state.players.find(candidate => candidate.id === turn.playerId);
  if (!player || player.status !== 'opened') return state;
  let vierge = 0;
  let total = 0;
  for (const action of turn.actionsThisTurn) {
    if (action.type !== 'place_combination') continue;
    const id = action.data.comboId;
    const returned = turn.actionsThisTurn.find(item => item.type === 'complete_carre' && item.data.combinationId === id);
    const returnedIds = (returned?.data.cardIds ?? []) as string[];
    const combo = state.tableCombinations.find(item => item.id === id) ?? (returned
      ? { id: String(id), type: 'carre' as const, ownerId: player.id, cards: state.basePile.filter(card => returnedIds.includes(card.id)) }
      : undefined);
    if (!combo) continue;
    const value = calculateCombinationValue(combo);
    vierge += value.vierge;
    total += value.total;
  }
  vierge = Math.max(vierge, player.openingValue ?? 0);
  total = Math.max(total, player.openingTotal ?? 0);
  if (vierge === player.openingValue && total === player.openingTotal) return state;
  const movesSuite = !openingRequirements({ ...state, players: undo.players }, player.id).waived && initialSuite(state.config) !== 0;
  return {
    ...state,
    players: state.players.map(p => p.id === player.id ? { ...p, openingValue: vierge, openingTotal: total } : p),
    suite: movesSuite ? Math.max(state.suite, total + 1) : state.suite,
    lastOpeningTotal: movesSuite ? total : state.lastOpeningTotal,
  };
}

/**
 * 1.7.0: there is no « Valider l'ouverture » button any more. Playing on a
 * combination already on the table first opens with the draft (refused in solo
 * when the draft is insufficient). Returns null when the draft cannot open.
 */
function openDraftBeforeTablePlay(state: GameState, combinationId: string): GameState | null {
  const turn = state.turnState;
  const player = state.players[state.currentPlayerIndex];
  if (!turn || !player || player.status !== 'not_opened') return state;
  const own = turn.temporaryCombinations.filter(combo => combo.ownerId === player.id);
  if (own.length === 0 || own.some(combo => combo.id === combinationId)) return state;
  const opened = confirmOpeningImpl(state);
  return opened === state ? null : opened;
}

/** Historical evidence only. Physical reserve and current discard stay separate. */
function getDiscardAuditHistory(state: GameState): GameCard[] {
  return state.discardHistory ?? [];
}

// ---- TAKE BACK (undo an unfinished first pose) ----

/** 1.8.1: « Reprendre » is still possible after the opening was validated, until the discard. */
export function canTakeBackOpening(state: GameState): boolean {
  const turn = state.turnState;
  const player = state.players[state.currentPlayerIndex];
  return state.phase === 'playing' && !!turn && turn.phase === 'playing' && !!turn.openingUndo &&
    !!player && turn.playerId === player.id && player.status === 'opened';
}

/**
 * Back to just before the opening, then the opening draft returns to the hand.
 * Only the current player's actions are undone: a carré another player
 * returned to the base meanwhile stays there.
 */
function undoOpening(state: GameState): GameState {
  const turn = state.turnState!;
  const undo = turn.openingUndo!;
  const playerId = turn.playerId;
  let table = undo.tableCombinations;
  let basePile = undo.basePile;
  for (const action of state.actionHistory.slice(undo.actionHistoryLength)) {
    if (action.type !== 'complete_carre' || action.playerId === playerId) continue;
    const combo = table.find(item => item.id === action.data.combinationId);
    if (!combo) continue;
    table = table.filter(item => item.id !== combo.id);
    basePile = [...basePile, ...combo.cards];
  }
  const restored: GameState = {
    ...state,
    players: undo.players,
    tableCombinations: table,
    basePile,
    suite: undo.suite,
    suiteLocked: undo.suiteLocked,
    lastOpeningTotal: undo.lastOpeningTotal,
    lastOpeningPlayerIndex: undo.lastOpeningPlayerIndex,
    cycleCount: undo.cycleCount,
    faults: undo.faults,
    actionHistory: [
      ...state.actionHistory.slice(0, undo.actionHistoryLength),
      ...state.actionHistory.slice(undo.actionHistoryLength).filter(action => action.playerId !== playerId),
    ],
    turnState: undo.turn,
  };
  return takeBackCombinationsImpl(restored);
}

// Returns all combinations the current (still not-opened) player laid this turn
// back into their hand. Lets a player reclaim cards when their pose doesn't
// reach the SUITE, instead of being stuck.
function takeBackCombinationsImpl(state: GameState): GameState {
  if (
    state.phase !== 'playing' ||
    !state.turnState ||
    state.turnState.phase !== 'playing' ||
    state.turnState.playerId !== state.players[state.currentPlayerIndex]?.id
  ) return state;
  const currentPlayer = state.players[state.currentPlayerIndex];
  if (state.turnState.actionsThisTurn.some(action => action.type === 'discard')) return state;
  // 1.8.1: an opening validated this turn is undone as a whole until the discard.
  if (currentPlayer.status === 'opened') return canTakeBackOpening(state) ? undoOpening(state) : state;

  const own = getPlayerTurnCombinations(state, currentPlayer.id);
  if (own.length === 0) return state;

  const returnedCards = own.flatMap(c => c.cards);
  return {
    ...state,
    actionHistory: removeOpeningDraftActions(state.actionHistory, state.turnState),
    tableCombinations: state.tableCombinations.filter(c => c.ownerId !== currentPlayer.id),
    players: state.players.map(p =>
      p.id === currentPlayer.id ? { ...p, hand: [...p.hand, ...returnedCards] } : p
    ),
    turnState: {
      ...state.turnState,
      temporaryCombinations: state.turnState.temporaryCombinations.filter(combo => combo.ownerId !== currentPlayer.id),
      actionsThisTurn: state.turnState.actionsThisTurn.filter(action => !OPENING_DRAFT_ACTION_TYPES.has(action.type)),
      recoveredJokers: [],
      reusedJokers: [],
    },
  };
}

// ---- ADD TO COMBINATION ----

function addToCombinationImpl(
  input: GameState,
  cardId: string,
  combinationId: string,
  jokerExtension?: JokerExtensionSide
): GameState {
  const state = input.turnState?.phase === 'playing' ? openDraftBeforeTablePlay(input, combinationId) : input;
  if (!state) return input;
  const result = addToCombinationStep(state, cardId, combinationId, jokerExtension);
  return result === state ? input : refreshOpening(chargeOpenedChop(state, result, combinationId, [cardId]));
}

function addToCombinationStep(
  state: GameState,
  cardId: string,
  combinationId: string,
  jokerExtension?: JokerExtensionSide
): GameState {
  if (
    state.phase !== 'playing' ||
    !state.turnState ||
    state.turnState.phase !== 'playing' ||
    state.turnState.playerId !== state.players[state.currentPlayerIndex]?.id
  ) return state;

  const currentPlayer = state.players[state.currentPlayerIndex];
  const card = currentPlayer.hand.find(c => c.id === cardId);
  if (!card || currentPlayer.hand.length <= 1) return state;

  const comboIndex = state.tableCombinations.findIndex(combo => combo.id === combinationId);
  const temporaryIndex = state.turnState.temporaryCombinations.findIndex(combo => combo.id === combinationId);
  if (comboIndex === -1 && temporaryIndex === -1) return state;
  const isTemporary = comboIndex === -1;
  const combo = isTemporary
    ? state.turnState.temporaryCombinations[temporaryIndex]
    : state.tableCombinations[comboIndex];
  const comboOwner = state.players.find(player => player.id === combo.ownerId);
  if (!comboOwner) return state;

  // A player who has not opened may only extend their own provisional first pose.
  // Open players can extend another already-opened player's combination.
  if (comboOwner.status !== 'opened' && comboOwner.id !== currentPlayer.id) return state;
  if (currentPlayer.status === 'not_opened' && comboOwner.id !== currentPlayer.id) return state;
  if (!canAddToCombination(combo, card)) return state;

  // The card takes its logical place in the combination (a run on the table
  // has no length limit); a positioned Joker is never displaced by it.
  const inserted = card.isJoker && combo.type === 'tierce'
    ? getJokerAdditionChoices(state,cardId,combinationId).find(c=>c.side===jokerExtension && c.valid)?.combination
    : insertCardAtLogicalPosition(combo, card);
  if (!inserted) return state;
  const updatedCombo: Combination = {
    ...refreshJokerMetadata(inserted),
    completedById: combo.type === 'carre' && combo.cards.length === 3
      ? currentPlayer.id
      : combo.completedById,
  };
  if (!validateCombination(updatedCombo).valid) return state;

  const updatedCombinations = [...state.tableCombinations];
  const updatedTemporaryCombinations = [...state.turnState.temporaryCombinations];
  if (isTemporary) updatedTemporaryCombinations[temporaryIndex] = updatedCombo;
  else updatedCombinations[comboIndex] = updatedCombo;
  const action: TurnAction = {
    type: 'add_to_combination',
    playerId: currentPlayer.id,
    data: { cardId, combinationId },
    timestamp: Date.now(),
  };

  return {
    ...state,
    tableCombinations: updatedCombinations,
    players: state.players.map(p =>
      p.id === currentPlayer.id
        ? { ...p, hand: p.hand.filter(handCard => handCard.id !== cardId) }
        : p
    ),
    turnState: {
      ...state.turnState,
      temporaryCombinations: updatedTemporaryCombinations,
      actionsThisTurn: [...state.turnState.actionsThisTurn, action],
      reusedJokers: state.turnState.recoveredJokers.includes(cardId)
        ? [...new Set([...state.turnState.reusedJokers, cardId])]
        : state.turnState.reusedJokers,
    },
    actionHistory: [...state.actionHistory, action],
  };
}

// ---- RECOVER JOKER ----

/** Unopened players may adjust their own draft; opened players may recover from public melds. */
/** 1.7.0: a player still to open, with a draft on this turn, opens with it before playing on the table. */
function opensWithDraft(state: GameState, player: Player): boolean {
  return player.status === 'not_opened' && state.turnState?.playerId === player.id &&
    state.turnState.temporaryCombinations.some(combo => combo.ownerId === player.id);
}

export function canPlayerRecoverJoker(state: GameState, playerId: string, combo: Combination): boolean {
  const player=state.players.find(p=>p.id===playerId);
  if (!player) return false;
  if (combo.ownerId===playerId) return true;
  const owner=state.players.find(p=>p.id===combo.ownerId);
  return (player.status==='opened' || opensWithDraft(state,player)) && owner?.status==='opened' && state.tableCombinations.some(c=>c.id===combo.id);
}

function recoverJokerImpl(
  input: GameState,
  combinationId: string,
  replacementCardId: string | string[]
): GameState {
  const state = input.turnState?.phase === 'playing' ? openDraftBeforeTablePlay(input, combinationId) : input;
  if (!state) return input;
  const result = recoverJokerStep(state, combinationId, replacementCardId);
  const cardIds = Array.isArray(replacementCardId) ? replacementCardId : [replacementCardId];
  return result === state ? input : refreshOpening(chargeOpenedChop(state, result, combinationId, cardIds));
}

function recoverJokerStep(
  state: GameState,
  combinationId: string,
  replacementCardId: string | string[]
): GameState {
  if (
    state.phase !== 'playing' ||
    !state.turnState ||
    state.turnState.phase !== 'playing' ||
    state.turnState.playerId !== state.players[state.currentPlayerIndex]?.id
  ) return state;

  const currentPlayer = state.players[state.currentPlayerIndex];
  const replacementIds = Array.isArray(replacementCardId) ? replacementCardId : [replacementCardId];
  const replacements = replacementIds.map(id => currentPlayer.hand.find(c => c.id === id)).filter((c): c is GameCard => !!c);
  if (replacements.length !== replacementIds.length) return state;

  const comboIndex = state.tableCombinations.findIndex(combo => combo.id === combinationId);
  const temporaryIndex = state.turnState.temporaryCombinations.findIndex(combo => combo.id === combinationId);
  if (comboIndex === -1 && temporaryIndex === -1) return state;
  const isTemporary = comboIndex === -1;
  const combo = isTemporary
    ? state.turnState.temporaryCombinations[temporaryIndex]
    : state.tableCombinations[comboIndex];

  if (!canPlayerRecoverJoker(state,currentPlayer.id,combo) || !canRecoverJoker(combo, replacements)) return state;
  const jokerCard = combo.cards.find(c => c.isJoker);
  if (!jokerCard) return state;
  const recoveredPlacement = getStableJokerPlacement(combo) ?? (combo.jokerRepresents
    ? {
        jokerId: jokerCard.id,
        position: combo.cards.findIndex(card => card.isJoker),
        represents: combo.jokerRepresents,
      }
    : null);

  // The real card takes the Joker's exact slot, then the natural cards are put
  // back in their logical order. The Joker leaves the combination and returns
  // to the hand as a plain Joker, with no re-derived representation.
  const replaced: Combination = {
    ...combo,
    cards: combo.cards.flatMap(c => c.isJoker ? replacements : [c]),
    jokerRepresentation: undefined,
    completedById: replacements.length === 2 ? currentPlayer.id : combo.completedById,
    jokerPlacement: undefined,
    jokerPosition: undefined,
    jokerRepresents: undefined,
  };
  const updatedCombo = canonicalizeCombination(replaced);
  if (!validateCombination(updatedCombo).valid) return state;

  const updatedCombinations = [...state.tableCombinations];
  const updatedTemporaryCombinations = [...state.turnState.temporaryCombinations];
  if (isTemporary) updatedTemporaryCombinations[temporaryIndex] = updatedCombo;
  else updatedCombinations[comboIndex] = updatedCombo;
  const updatedHand = currentPlayer.hand
    .filter(c => !replacementIds.includes(c.id))
    .concat([jokerCard]);
  const action: TurnAction = {
    type: 'recover_joker',
    playerId: currentPlayer.id,
    data: {
      jokerId: jokerCard.id,
      replacementCardId,
      combinationId,
      jokerPosition: recoveredPlacement?.position,
      jokerRepresented: recoveredPlacement?.represents,
    },
    timestamp: Date.now(),
  };

  return {
    ...state,
    tableCombinations: updatedCombinations,
    players: state.players.map(p =>
      p.id === currentPlayer.id ? { ...p, hand: updatedHand } : p
    ),
    turnState: {
      ...state.turnState,
      temporaryCombinations: updatedTemporaryCombinations,
      recoveredJokers: [...new Set([...state.turnState.recoveredJokers, jokerCard.id])],
      actionsThisTurn: [...state.turnState.actionsThisTurn, action],
    },
    actionHistory: [...state.actionHistory, action],
  };
}

// ---- DISCARD ----

/** 1.8.1: two packs — the same value and suit, or two Jokers, are the same card for the player. */
export function sameCardFace(a: GameCard, b: GameCard): boolean {
  if (a.isJoker || b.isJoker) return a.isJoker && b.isJoker;
  return a.rank === b.rank && a.suit === b.suit;
}

/** Ids of the cards the current player laid on the table (or in his draft) this turn. */
function cardIdsLaidThisTurn(turn: TurnState): Set<string> {
  const ids = new Set<string>();
  for (const action of turn.actionsThisTurn) {
    if (action.playerId !== turn.playerId) continue;
    if (action.type === 'place_combination' && Array.isArray(action.data.cardIds)) {
      for (const id of action.data.cardIds) if (typeof id === 'string') ids.add(id);
    } else if (action.type === 'add_to_combination' && typeof action.data.cardId === 'string') {
      ids.add(action.data.cardId);
    }
  }
  return ids;
}

function findCardAnywhere(state: GameState, cardId: string): GameCard | undefined {
  const turn = state.turnState;
  if (turn?.drawnCard?.id === cardId) return turn.drawnCard;
  for (const player of state.players) {
    const found = player.hand.find(card => card.id === cardId);
    if (found) return found;
  }
  for (const combo of [...state.tableCombinations, ...(turn?.temporaryCombinations ?? [])]) {
    const found = combo.cards.find(card => card.id === cardId);
    if (found) return found;
  }
  return [...state.basePile, ...state.discardPile].find(card => card.id === cardId);
}

/**
 * A returned carré remains proof of play, scoped to this turn. 1.8.1: the
 * other card of the same value and suit (second pack), laid this turn, counts
 * as the chopped card.
 */
export function hasPlayedMandatoryChopCard(state: GameState): boolean {
  const turn = state.turnState;
  const cardId = turn?.mandatoryChopCardId;
  if (!turn || !cardId) return false;
  const chopped = findCardAnywhere(state, cardId);
  const laid = cardIdsLaidThisTurn(turn);
  const counts = (card: GameCard) => card.id === cardId || (Boolean(chopped) && laid.has(card.id) && sameCardFace(card, chopped!));
  if ([...state.tableCombinations, ...turn.temporaryCombinations].some(combo =>
    validateCombination(combo).valid && combo.cards.some(counts)
  )) return true;
  return turn.actionsThisTurn.some(action =>
    action.type === 'complete_carre' && action.playerId === turn.playerId &&
    Array.isArray(action.data.cardIds) && action.data.cardIds.some(id => {
      if (id === cardId) return true;
      const card = typeof id === 'string' ? findCardAnywhere(state, id) : undefined;
      return Boolean(card && chopped && laid.has(card.id) && sameCardFace(card, chopped));
    })
  );
}

function discardImpl(state: GameState, cardId: string, faceDown: boolean = false): GameState {
  if (
    state.phase !== 'playing' ||
    !state.turnState ||
    state.turnState.phase !== 'playing'
  ) return state;

  const turn = state.turnState;
  const currentPlayer = state.players[state.currentPlayerIndex];
  if (!currentPlayer || turn.playerId !== currentPlayer.id) return state;
  const card = currentPlayer.hand.find(handCard => handCard.id === cardId);
  if (!card) return state;
  if (ramiDirectBlocks(state, cardId)) return state;

  const ownPlaced = getPlayerTurnCombinations(state, currentPlayer.id);
  const mustChopToOpen = state.config.chopObligatoire &&
    currentPlayer.status === 'not_opened' &&
    turn.drawSource === 'deck' &&
    turn.chopWasAvailableAtTurnStart;
  let openingValidation: ReturnType<typeof validateFirstPose> | null = null;

  if (currentPlayer.status === 'not_opened') {
    const mustOpenAfterChop =
      state.config.chopSeulementOuverture && turn.drawSource === 'chop';
    if (ownPlaced.length > 0 || mustOpenAfterChop) {
      const handAfterDiscard = currentPlayer.hand.filter(handCard => handCard.id !== card.id);
      openingValidation = validateOpening(state, currentPlayer.id, ownPlaced, handAfterDiscard);
      // Refusal leaves the entire draft and state unchanged: no published
      // combination, lost card, penalty, threshold change or turn-end action.
      if (!acceptsOpening(state, ownPlaced, openingValidation)) return state;
    }
    if (mustOpenAfterChop && !(openingValidation && acceptsOpening(state, ownPlaced, openingValidation))) return state;
  }

  // CHOP obligatoire is an opening prerequisite, not a forced-draw rule. If
  // the player chose PIOCHER while a CHOP was available, discard any staged
  // first-pose draft and process this as a normal non-opening discard.
  if (mustChopToOpen && ownPlaced.length > 0 && openingValidation && acceptsOpening(state, ownPlaced, openingValidation)) {
    const rolledBack = rollbackOpeningDraft(state, currentPlayer.id);
    if (rolledBack !== state) return discard(rolledBack, cardId, faceDown);
    return state;
  }

  if (
    state.config.chopCarteObligatoireAJouer &&
    turn.drawSource === 'chop' &&
    turn.mandatoryChopCardId
  ) {
    if (!hasPlayedMandatoryChopCard(state)) return state;
  }

  // A Joker recovered this turn must be reused in a valid combination or be the
  // card discarded now. Refuse the turn-ending action instead of adding a
  // retrospective penalty.
  // 1.8.1: any other Joker laid this turn in a valid combination (or discarded)
  // stands in for a recovered Joker kept in hand.
  const validCombos = [...state.tableCombinations, ...turn.temporaryCombinations].filter(combo => validateCombination(combo).valid);
  const pendingJokers = turn.recoveredJokers.filter(jokerId =>
    currentPlayer.hand.some(handCard => handCard.id === jokerId) &&
    card.id !== jokerId &&
    !validCombos.some(combo => combo.cards.some(tableCard => tableCard.id === jokerId))
  );
  if (pendingJokers.length > 0) {
    const laid = cardIdsLaidThisTurn(turn);
    const standIns = validCombos.flatMap(combo => combo.cards)
      .filter(tableCard => tableCard.isJoker && laid.has(tableCard.id) && !turn.recoveredJokers.includes(tableCard.id)).length +
      (card.isJoker && !turn.recoveredJokers.includes(card.id) ? 1 : 0);
    if (standIns < pendingJokers.length) return state;
  }

  const validationResult = validateTurnEnd(state, currentPlayer, card);
  const isOpening = validationResult.isOpening;
  const openingValue = validationResult.vierge;
  const openingTotal = validationResult.total;
  // SUITE keeps evolving after EVERY successful opening:
  //   SUITE = valeur totale de la dernière ouverture réussie + 1.
  // Before the first opening it simply equals the initial threshold.
  // 1.6.0: a SUITE that starts at 0 stays 0 for the whole round.
  const changesSuite=isOpening&&!openingRequirements(state,currentPlayer.id).waived&&initialSuite(state.config)!==0;
  // 1.7.0: a lenient (insufficient) opening never lowers the SUITE.
  const updatedSuite = changesSuite ? Math.max(state.suite, openingTotal + 1) : state.suite;

  const updatedPlayers = state.players.map(player =>
    player.id === currentPlayer.id
      ? {
          ...player,
          hand: player.hand.filter(handCard => handCard.id !== cardId),
          status: isOpening ? 'opened' as const : player.status,
          openingValue: isOpening ? openingValue : player.openingValue,
          openingTotal: isOpening ? openingTotal : player.openingTotal,
          openingSuiteThreshold: isOpening ? openingRequirements(state,currentPlayer.id).total : player.openingSuiteThreshold,
          openingThreshold: isOpening ? validationResult.requiredThreshold : player.openingThreshold,
          usedInitialThreshold: isOpening && ownPlaced.some(combo => getJokerCount(combo.cards) > 0)
            ? true
            : player.usedInitialThreshold,
        }
      : player
  );

  const playerAfterDiscard = updatedPlayers.find(player => player.id === currentPlayer.id)!;
  const hasWon = playerAfterDiscard.hand.length === 0;
  const endType: RoundEndType | null = hasWon
    ? (card.isJoker && !faceDown ? 'RJ' : 'RS')
    : null;

  const wasDiscardPlayable = !hasWon && (currentPlayer.status === 'opened' || isOpening) && !card.isJoker &&
    isDiscardPlayable(state,currentPlayer.id,card,[...state.tableCombinations, ...turn.temporaryCombinations]);
  const naturalTierceInOpening = ownPlaced.some(combo =>
    combo.type === 'tierce' && getJokerCount(combo.cards) === 0 && validateCombination(combo).valid
  );
  const combinationsAtEnd = isOpening
    ? [...state.tableCombinations, ...turn.temporaryCombinations]
    : state.tableCombinations;
  const unrecoveredCarreResponsibleIds = combinationsAtEnd
    .filter(combo => combo.type === 'carre' && combo.cards.length === 4 && getJokerCount(combo.cards) > 0)
    .map(combo => state.config.carreResponsable === 'detenteur'
      ? combo.ownerId
      : (combo.completedById ?? combo.ownerId));
  const completedActionSnapshot: CompletedTurnActionSnapshot = Object.freeze({
    endType: endType ?? undefined,
    id: `r${state.roundNumber}-a${state.actionHistory.length}-p${currentPlayer.id}`,
    roundNumber: state.roundNumber,
    playerId: currentPlayer.id,
    discardedCardId: card.id,
    discardedCard: Object.freeze({ ...card }) as GameCard,
    wasOpenedBeforeDiscard: currentPlayer.status === 'opened' || isOpening,
    handBeforeDiscard: frozenSnapshot(currentPlayer.hand),
    tableBeforeDiscard: frozenSnapshot(combinationsAtEnd),
    turnActions: frozenSnapshot(turn.actionsThisTurn),
    wasDiscardPlayable,
    openingValue: isOpening ? openingValue : currentPlayer.openingValue,
    openingTotal: isOpening ? openingTotal : currentPlayer.openingTotal,
    openingSuiteThreshold: isOpening ? openingRequirements(state,currentPlayer.id).total : currentPlayer.openingSuiteThreshold,
    openingThreshold: isOpening ? validationResult.requiredThreshold : currentPlayer.openingThreshold,
    openingHadNaturalTierce: naturalTierceInOpening,
    openedThisTurn: isOpening || Boolean(turn.openedThisTurn),
    invalidCombinationIds: Object.freeze(
      ownPlaced.filter(combo => !validateCombination(combo).valid).map(combo => combo.id)
    ),
    unrecoveredCarreResponsibleIds: Object.freeze([...new Set(unrecoveredCarreResponsibleIds)]),
  });

  const action: TurnAction = {
    type: 'discard',
    playerId: currentPlayer.id,
    data: { cardId, faceDown: endType === 'RS' },
    timestamp: Date.now(),
  };
  const newState: GameState = {
    ...state,
    players: updatedPlayers,
    tableCombinations: combinationsAtEnd,
    faults: state.faults,
    lastOpeningTotal: changesSuite ? openingTotal : state.lastOpeningTotal,
    suite: updatedSuite,
    suiteLocked: state.suiteLocked || isOpening,
    lastOpeningPlayerIndex: changesSuite ? state.currentPlayerIndex : state.lastOpeningPlayerIndex,
    cycleCount: isOpening ? 0 : state.cycleCount,
    discardPile: [...state.discardPile, card],
    discardHistory: [...getDiscardAuditHistory(state), card],
    lastDiscardFaceDown: endType === 'RS',
    actionHistory: [...state.actionHistory, action],
    lastCompletedTurnAction: completedActionSnapshot,
    lastCompletedTurnActionsByPlayer: {
      ...state.lastCompletedTurnActionsByPlayer,
      [currentPlayer.id]: completedActionSnapshot,
    },
    faultHistoryByPlayer: lateFaultCandidate(completedActionSnapshot)
      ? {
          ...(state.faultHistoryByPlayer ?? {}),
          [currentPlayer.id]: [
            ...(state.faultHistoryByPlayer?.[currentPlayer.id] ?? []),
            compactSnapshot(completedActionSnapshot),
          ],
        }
      : state.faultHistoryByPlayer,
  };

  if (hasWon && endType) {
    const roundResult = calculateRoundScores(newState, currentPlayer.id, endType);
    const finalPlayers = updatedPlayers.map(player => {
      const roundScore = roundResult.scores[player.id] || 0;
      return {
        ...player,
        score: player.score + roundScore,
        roundScores: [...player.roundScores, roundScore],
      };
    });

    return {
      ...newState,
      phase: 'round_end',
      players: finalPlayers,
      roundResults: [...state.roundResults, roundResult],
      turnState: null,
    };
  }

  const nextIndex = getNextSeatIndex(state, state.currentPlayerIndex);
  return {
    ...newState,
    currentPlayerIndex: nextIndex,
    turnState: createTurnState(updatedPlayers[nextIndex].id),
  };
}

// ---- Turn End Validation ----

function validateTurnEnd(
  state: GameState,
  player: Player,
  discardCard: GameCard
): { isOpening: boolean; vierge: number; total: number; requiredThreshold: number } {
  if (player.status !== 'not_opened') return { isOpening: false, vierge: 0, total: 0, requiredThreshold: 0 };
  const playerCombinations = getPlayerTurnCombinations(state, player.id);
  if (playerCombinations.length === 0) return { isOpening: false, vierge: 0, total: 0, requiredThreshold: 0 };

  const handAfterDiscard = player.hand.filter(handCard => handCard.id !== discardCard.id);
  const validation = validateOpening(state, player.id, playerCombinations, handAfterDiscard);
  return acceptsOpening(state, playerCombinations, validation)
    ? { isOpening: true, vierge: validation.vierge, total: validation.total, requiredThreshold: validation.requiredThreshold }
    : { isOpening: false, vierge: 0, total: 0, requiredThreshold: validation.requiredThreshold };
}

// ---- Round Score Calculation ----

// ---- FAULT REPORTING (a player accuses another of a rule violation) ----

export interface FaultOption {
  type: FaultType;
  label: string;
}

/** 1.8.1: faults reportable until the next round starts (the playable discard is not). */
const LATE_FAULTS: readonly FaultType[] = ['opened_without_tierce', 'below_suite', 'insufficient_vierge', 'invalid_combination', 'carre_not_recovered'];

function lateFaultCandidate(snapshot: CompletedTurnActionSnapshot): boolean {
  return Boolean(snapshot.openedThisTurn) || snapshot.invalidCombinationIds.length > 0 || snapshot.unrecoveredCarreResponsibleIds.length > 0;
}

/** Same evidence without hands, table or actions (kept for the whole round). */
function compactSnapshot(snapshot: CompletedTurnActionSnapshot): CompletedTurnActionSnapshot {
  const { handBeforeDiscard, tableBeforeDiscard, turnActions, ...rest } = snapshot;
  return Object.freeze({ ...rest });
}

// The faults a player can report against someone by clicking their name.
export const REPORTABLE_FAULTS: FaultOption[] = [
  { type: 'opened_without_tierce', label: 'Ouverture sans tierce' },
  { type: 'below_suite', label: 'TOTAL d’ouverture sous la SUITE' },
  { type: 'insufficient_vierge', label: 'Points naturels sous la VIERGE' },
  { type: 'playable_discard', label: 'A défaussé une carte jouable' },
  { type: 'invalid_combination', label: 'Combinaison invalide sur la table' },
  { type: 'carre_not_recovered', label: 'Carré non récupéré' },
];

// Checks whether the accused player has actually committed the claimed fault,
// based on the current game state.
function isFaultTrue(
  state: GameState,
  snapshot: CompletedTurnActionSnapshot | null,
  accusedId: string,
  type: FaultType,
): boolean {
  const accused = state.players.find(player => player.id === accusedId);
  if (!accused) return false;
  const snapshotIsForAccused = snapshot?.playerId === accusedId;

  switch (type) {
    case 'opened_without_tierce': {
      return Boolean(
        state.config.tierceObligatoire && snapshotIsForAccused &&
        !(isTeamMode(state.config) && snapshot!.openingThreshold === 0) &&
        snapshot!.openedThisTurn === true && snapshot!.openingValue != null &&
        !snapshot!.openingHadNaturalTierce
      );
    }
    case 'below_suite': {
      return Boolean(snapshotIsForAccused && snapshot!.openedThisTurn === true && snapshot!.openingTotal != null && snapshot!.openingSuiteThreshold != null && snapshot!.openingTotal < snapshot!.openingSuiteThreshold);
    }
    case 'insufficient_vierge': {
      return Boolean(
        snapshotIsForAccused && snapshot!.openedThisTurn === true && snapshot!.openingValue != null &&
        snapshot!.openingThreshold != null &&
        snapshot!.openingValue < snapshot!.openingThreshold
      );
    }
    case 'invalid_combination': {
      return Boolean(snapshotIsForAccused && snapshot!.invalidCombinationIds.length > 0);
    }
    case 'carre_not_recovered': {
      return Boolean(snapshotIsForAccused && snapshot!.unrecoveredCarreResponsibleIds.includes(accusedId));
    }
    case 'playable_discard': {
      // Use the completed-turn snapshot, never the current discard-pile top or
      // table after the accuser has already taken another action.
      return Boolean(
        snapshotIsForAccused && snapshot!.wasOpenedBeforeDiscard && snapshot!.wasDiscardPlayable
      );
    }
    default:
      return false;
  }
}

export interface FaultReportResult {
  state: GameState;
  valid: boolean;
  message: string;
}

/**
 * A player (accuserId) reports a fault against ANY other player (accusedId).
 *
 * Reporting is never restricted to the previous player, to the current player
 * or to the player whose turn just ended, and it is never blocked by the turn
 * phase (before drawing, after drawing, while preparing an opening, during
 * somebody else's turn).
 *
 * A wrong report is NOT a fault: it gives no penalty, no malus and no score
 * change to whoever reported. Only a confirmed fault ends the round.
 */
function reportFaultImpl(
  state: GameState,
  accuserId: string,
  accusedId: string,
  type: FaultType,
  /** 1.8.3: decision of the table (« faute par vote »); absent = the game checks. */
  verdict?: boolean,
): FaultReportResult {
  const isFault = (evidence: CompletedTurnActionSnapshot) => verdict ?? isFaultTrue(state, evidence, accusedId, type);
  if (state.phase !== 'playing' && state.phase !== 'round_end') {
    return { state, valid: false, message: 'Impossible de signaler maintenant' };
  }
  const accused = state.players.find(player => player.id === accusedId);
  const accuser = state.players.find(player => player.id === accuserId);
  if (!accused || !accuser) return { state, valid: false, message: 'Joueur introuvable' };
  if (accuserId === accusedId) {
    return { state, valid: false, message: 'Vous ne pouvez pas vous signaler vous-même' };
  }

  const label = REPORTABLE_FAULTS.find(fault => fault.type === type)?.label ?? 'Faute';
  const latest = state.lastCompletedTurnActionsByPlayer[accusedId];
  // 1.8.1: opening, combination and carré faults stay reportable for the whole
  // round: the first earlier turn of the accused that holds this fault is judged.
  const earlier = verdict === undefined && LATE_FAULTS.includes(type) && !(latest && isFaultTrue(state, latest, accusedId, type))
    ? (state.faultHistoryByPlayer?.[accusedId] ?? []).find(candidate =>
        isFaultTrue(state, candidate, accusedId, type) &&
        !state.reports.some(report => report.confirmed && report.accusedId === accusedId && report.snapshotId === candidate.id && report.faultType === type))
    : undefined;
  const snapshot = earlier ?? latest;
  if (!snapshot) {
    return {
      state,
      valid: false,
      message: `${accused.name} n'a encore terminé aucun tour : rien à signaler.`,
    };
  }
  const alreadyReported = state.reports.some(report =>
    report.accuserId === accuserId &&
    report.accusedId === accusedId &&
    report.snapshotId === snapshot.id
  );
  if (alreadyReported) {
    return {
      state,
      valid: false,
      message: `Vous avez déjà signalé ce tour de ${accused.name}.`,
    };
  }
  // Review 1.6.0: a fault already confirmed on that turn is never counted twice,
  // whoever reports it again (in play or after the rami).
  if (state.reports.some(report => report.confirmed && report.accusedId === accusedId &&
      report.snapshotId === snapshot.id && report.faultType === type)) {
    return {
      state,
      valid: false,
      message: `Cette faute de ${accused.name} a déjà été sanctionnée.`,
    };
  }

  // 1.8.1: a playable discard is reported before the next player draws or chops.
  if (type === 'playable_discard' && (verdict !== undefined || isFault(snapshot))) {
    const lastTurn = state.lastCompletedTurnAction;
    const tooLate = (lastTurn != null && lastTurn.id !== snapshot.id) || (state.phase === 'playing' && Boolean(state.turnState?.hasDrawn));
    if (tooLate) {
      return {
        state,
        valid: false,
        message: `Signalement trop tard : la carte jouable se signale avant que le joueur suivant pioche ou chope.`,
      };
    }
  }

  const record: ReportRecord = {
    accuserId,
    accusedId,
    snapshotId: snapshot.id,
    faultType: type,
    confirmed: false,
  };
  const action: TurnAction = {
    type: 'report_fault',
    playerId: accuserId,
    data: { accusedId, faultType: type, evidenceActionId: snapshot.id },
    timestamp: Date.now(),
  };

  if (state.phase === 'round_end' && isFault(snapshot)) {
    const fault = createFault(accusedId, type, state.config);
    return {
      state: addLateFault(state, accused, fault, { ...record, confirmed: true }, action),
      valid: true,
      message: `Faute confirmée : ${accused.name} — ${label} (+${fault.penalty}), comptée dans la manche terminée.`,
    };
  }
  if (isFault(snapshot)) {
    // Correct accusation: penalise the accused and end the round.
    const fault = createFault(accusedId, type, state.config);
    const restored = state.turnState ? rollbackOpeningDraft(state, state.turnState.playerId) : state;
    const stateWithFault: GameState = {
      ...restored,
      faults: [...state.faults, fault],
      reports: [...state.reports, { ...record, confirmed: true }],
      actionHistory: [...state.actionHistory, action],
    };
    const roundResult = calculateFaultScores(stateWithFault, accused, fault);
    const finalPlayers = stateWithFault.players.map(p => {
      const roundScore = roundResult.scores[p.id] || 0;
      return { ...p, score: p.score + roundScore, roundScores: [...p.roundScores, roundScore] };
    });
    return {
      state: {
        ...stateWithFault,
        phase: 'round_end',
        players: finalPlayers,
        roundResults: [...state.roundResults, roundResult],
        turnState: null,
      },
      valid: true,
      message: `Faute confirmée : ${accused.name} — ${label} (+${fault.penalty}). Manche terminée.`,
    };
  }

  // Not a fault. The report is simply recorded: NO penalty for the accuser.
  return {
    state: {
      ...state,
      reports: [...state.reports, record],
      actionHistory: [...state.actionHistory, action],
    },
    valid: false,
    message: verdict === undefined
      ? `Contrôle effectué : ${accused.name} n'a pas commis « ${label} ». Aucune pénalité.`
      : `Faute refusée par le vote : ${accused.name} — ${label}. Aucune pénalité.`,
  };
}

/**
 * 1.8.4 (2 contre 2 since 1.8.3): a reported fault ends the round and costs its
 * author, or his team, that penalty only. Nobody goes out: no winner, no cards
 * counted, no malus, everybody else at 0.
 */
function calculateFaultScores(state: GameState, accused: Player, fault: Fault): RoundResult {
  const teams = isTeamMode(state.config);
  const guilty = teams ? teamOf(accused) : accused.id;
  const keys: string[] = teams ? [...TEAM_IDS] : state.players.map(player => player.id);
  return {
    winnerId: null,
    endType: 'fault',
    scores: Object.fromEntries(keys.map(key => [key, key === guilty ? fault.penalty : 0])),
    scoreBreakdown: Object.fromEntries(keys.map(key => [key, key === guilty ? [{ label: fault.description, points: fault.penalty }] : []])),
    ...(teams ? { teamScoreVersion: 2 } : {}),
    faults: [...state.faults],
  };
}

/**
 * 1.6.0: a fault confirmed after the round ended adds its penalty to the round
 * that just ended (score and breakdown) and to the running total. In 2 contre
 * 2 the team line changes and settleTeamScores recomputes the players.
 */
function addLateFault(state: GameState, accused: Player, fault: Fault, record: ReportRecord, action: TurnAction): GameState {
  const last = state.roundResults.at(-1);
  if (!last) return state;
  const key = isTeamMode(state.config) ? teamOf(accused) : accused.id;
  const result: RoundResult = {
    ...last,
    scores: { ...last.scores, [key]: (last.scores[key] ?? 0) + fault.penalty },
    scoreBreakdown: { ...last.scoreBreakdown, [key]: [...(last.scoreBreakdown?.[key] ?? []), { label: fault.description, points: fault.penalty }] },
    faults: [...(last.faults ?? []), fault],
  };
  return {
    ...state,
    faults: [...state.faults, fault],
    reports: [...state.reports, record],
    actionHistory: [...state.actionHistory, action],
    roundResults: [...state.roundResults.slice(0, -1), result],
    players: isTeamMode(state.config) ? state.players : state.players.map(p => p.id !== accused.id ? p : {
      ...p,
      score: p.score + fault.penalty,
      roundScores: p.roundScores.length ? [...p.roundScores.slice(0, -1), p.roundScores.at(-1)! + fault.penalty] : [fault.penalty],
    }),
  };
}

/**
 * Score a finished round.
 *
 * `winnerId === null` means nobody went out but the round still counts (the
 * available draw cycles are exhausted): every player is then scored on the
 * cards left in their hand — it is never a 0-0 draw.
 */
export function calculateRoundScores(
  state: GameState,
  winnerId: string | null,
  endType: RoundEndType
): RoundResult {
  if(isTeamMode(state.config))return calculateTeamScores(state,winnerId,endType);
  const scores: Record<string, number> = {};
  const scoreBreakdown: Record<string, { label: string; points: number }[]> = {};
  const faults: Fault[] = [...state.faults];

  for (const player of state.players) {
    const items: { label: string; points: number }[] = [];
    if (player.id !== winnerId) {
      if (player.status === 'not_opened') {
        const points = endType === 'RJ'
          ? state.config.rjNonOpenedPenalty
          : state.config.rsNonOpenedPenalty;
        items.push({ label: `Non ouvert (${endType})`, points });
      } else {
        const cardsLeft = player.hand.length;
        const perCard = endType === 'RJ'
          ? state.config.rjScorePerCard
          : state.config.rsScorePerCard;
        if (cardsLeft > 0) {
          items.push({
            label: `${cardsLeft} carte${cardsLeft === 1 ? '' : 's'} restante${cardsLeft === 1 ? '' : 's'} × ${perCard}`,
            points: cardsLeft * perCard,
          });
        }
      }
    }

    // Faults are additive, even for the winner; 1.8.2: the winner of RS / RJ has no CHOP malus.
    for (const fault of faults.filter(item => item.playerId === player.id && !(player.id === winnerId && isChopMalus(item)))) {
      if (fault.penalty !== 0) items.push({ label: fault.description, points: fault.penalty });
    }
    scoreBreakdown[player.id] = items;
    scores[player.id] = items.reduce((sum, item) => sum + item.points, 0);
  }

  return { winnerId, endType, scores, scoreBreakdown, faults };
}

// ---- Empty Deck Handling ----

/** A genuine draw: nobody opened, so everybody stays at 0. */
function buildNullRound(state: GameState): RoundResult {
  if(isTeamMode(state.config))return calculateTeamScores(state,null,'null_round');
  return {
    endType: 'null_round',
    scores: Object.fromEntries(state.players.map(player => [player.id, 0])),
    scoreBreakdown: Object.fromEntries(state.players.map(player => [player.id, []])),
    faults: [],
  };
}

/**
 * The available draw cycles are exhausted. This is NOT a draw as soon as at
 * least one player opened: the remaining cards are counted for everybody
 * (opened: cards × rsScorePerCard; not opened: rsNonOpenedPenalty) and the
 * configured malus are added on top.
 */
function endRoundByExhaustedCycles(state: GameState): GameState {
  if (!state.players.some(player => player.status === 'opened')) {
    return {
      ...state,
      phase: 'round_end',
      roundResults: [...state.roundResults, buildNullRound(state)],
      turnState: null,
    };
  }

  const roundResult = calculateRoundScores(state, null, 'cycles');
  const finalPlayers = state.players.map(player => {
    const roundScore = roundResult.scores[player.id] || 0;
    return {
      ...player,
      score: player.score + roundScore,
      roundScores: [...player.roundScores, roundScore],
    };
  });
  return {
    ...state,
    phase: 'round_end',
    players: finalPlayers,
    roundResults: [...state.roundResults, roundResult],
    turnState: null,
  };
}

function handleEmptyDeck(state: GameState): GameState {
  const newCycleCount = state.cycleCount + 1;

  // Check 3 cycle rule
  if (newCycleCount >= state.config.maxCycles) {
    return endRoundByExhaustedCycles(state);
  }

  // Refill the deck. Completed carrés stayed on the table during the whole base;
  // now that the deck is empty, remove every complete carré (4 cards) from the
  // table and shuffle those cards into the new deck together with the discard pile.
  // Only a TRUE carré (four natural cards, no Joker) goes back into the base.
  // A carré completed with a Joker stays on the table so the Joker can still
  // be recovered by its owner.
  const completedCarres = state.tableCombinations.filter(isTrueCarre);
  const carreCards = completedCarres.flatMap(c => c.cards);
  const remainingCombinations = state.tableCombinations.filter(
    c => !isTrueCarre(c)
  );

  // Everything that left the round — the discard pile, the carrés already put
  // into the base and the carrés just removed — forms the new draw pile.
  const newDeck = shuffleDeck([...state.discardPile, ...state.basePile, ...carreCards]);
  if (newDeck.length === 0) {
    return endRoundByExhaustedCycles(state);
  }

  return {
    ...state,
    deck: newDeck,
    discardPile: [],
    basePile: [],
    tableCombinations: remainingCombinations,
    cycleCount: newCycleCount,
    // Openings only protect the cycle in which they occurred; the next
    // reshuffle starts a fresh window for the max-cycle rule.
    lastOpeningPlayerIndex: null,
  };
}

// ---- Completed Carré: return it to the base ----

/** Player responsible for a carré, following the detenteur/completeur setting. */
export function getCarreResponsibleId(combo: Combination, config: GameConfig): string {
  return config.carreResponsable === 'detenteur'
    ? combo.ownerId
    : (combo.completedById ?? combo.ownerId);
}

/**
 * A TRUE carré (four natural cards, no Joker) may be returned to the base.
 * A brelan — including a brelan completed by a Joker — never qualifies.
 */
/**
 * 1.8.1: the player responsible for a true carré may return it at any moment of
 * the round, during anyone's turn. `playerId` defaults to the current player.
 */
export function canReturnCarreToBase(state: GameState, combinationId: string, playerId?: string): boolean {
  if (state.phase !== 'playing') return false;
  const turn = state.turnState;
  if (!turn) return false;
  const actorId = playerId ?? state.players[state.currentPlayerIndex]?.id;
  const actor = state.players.find(player => player.id === actorId);
  if (!actor) return false;

  const combo = state.tableCombinations.find(item => item.id === combinationId)
    ?? draftCarreOf(state, combinationId, actor.id);
  if (!combo) return false;
  if (!isTrueCarre(combo)) return false;
  return getCarreResponsibleId(combo, state.config) === actor.id;
}

/** A carré in the opening the current player is building (before his discard). */
function draftCarreOf(state: GameState, combinationId: string, actorId: string): Combination | undefined {
  const turn = state.turnState;
  const current = state.players[state.currentPlayerIndex];
  if (!turn || turn.phase !== 'playing' || !current || current.id !== actorId || turn.playerId !== actorId) return undefined;
  if (current.status !== 'not_opened') return undefined;
  const combo = turn.temporaryCombinations.find(item => item.id === combinationId && item.ownerId === actorId);
  // Only when the opening itself is valid: it is laid before the carré leaves.
  return combo && confirmOpeningImpl(state) !== state ? combo : undefined;
}

/** Remove the carré from the table and place its four cards into the base. */
function returnCarreToBaseImpl(input: GameState, combinationId: string, playerId?: string): GameState {
  const actorId = playerId ?? input.players[input.currentPlayerIndex]?.id;
  if (!canReturnCarreToBase(input, combinationId, actorId)) return input;
  const isCurrent = actorId === input.players[input.currentPlayerIndex]?.id && input.turnState?.playerId === actorId;
  let state: GameState | null = input;
  if (isCurrent && input.turnState?.phase === 'playing') {
    // Opening in progress: the opening is laid first (it must be valid with
    // the carré counted), then the carré goes to the base.
    state = draftCarreOf(input, combinationId, actorId!)
      ? (() => { const opened = confirmOpeningImpl(input); return opened === input ? null : opened; })()
      : openDraftBeforeTablePlay(input, combinationId);
  }
  if (!state || !canReturnCarreToBase(state, combinationId, actorId)) return input;

  const combo = state.tableCombinations.find(item => item.id === combinationId);
  if (!combo) return input;
  const action: TurnAction = {
    type: 'complete_carre',
    playerId: actorId!,
    data: { combinationId, cardIds: combo.cards.map(card => card.id) },
    timestamp: Date.now(),
  };

  return {
    ...state,
    tableCombinations: state.tableCombinations.filter(item => item.id !== combinationId),
    basePile: [...state.basePile, ...combo.cards],
    // Out of turn, the action is only in the history: the current turn is not his.
    turnState: isCurrent
      ? { ...state.turnState!, actionsThisTurn: [...state.turnState!.actionsThisTurn, action] }
      : state.turnState,
    actionHistory: [...state.actionHistory, action],
  };
}

// ---- Get Available Actions ----

export interface AvailableActions {
  canDraw: boolean;
  canChop: boolean;
  canCancelChop: boolean;
  canDiscard: boolean;
  canPlaceCombination: boolean;
  canAddToExisting: boolean;
  canRecoverJoker: boolean;
  canReportFault: boolean;
  /** Every other player can be reported, at any moment of the round. */
  reportablePlayerIds: string[];
  /** First opponent whose last completed turn has not been judged yet. */
  reportablePlayerId?: string;
  chopCard?: GameCard;
  /** True carrés the current player is allowed to return to the base. */
  returnableCarreIds: string[];
  possibleCombinations: { cardIds: string[]; type: 'tierce' | 'carre' }[];
  possibleAdditions: { cardId: string; combinationId: string; jokerExtension?: JokerExtensionSide }[];
  possibleJokerRecoveries: { combinationId: string; replacementCardId: string; replacementCardIds: string[] }[];
}

/**
 * @param perspectivePlayerId the player the report list is built for. The
 * interface passes the local player so reporting stays available even while
 * somebody else is playing.
 */
export function getAvailableActions(state: GameState, perspectivePlayerId?: string): AvailableActions {
  const result: AvailableActions = {
    canDraw: false,
    canChop: false,
    canCancelChop: false,
    canDiscard: false,
    canPlaceCombination: false,
    canAddToExisting: false,
    canRecoverJoker: false,
    canReportFault: false,
    reportablePlayerIds: [],
    returnableCarreIds: [],
    possibleCombinations: [],
    possibleAdditions: [],
    possibleJokerRecoveries: [],
  };

  if (!state.turnState || state.phase !== 'playing') return result;

  const currentPlayer = state.players[state.currentPlayerIndex];
  const ts = state.turnState;
  const viewerId = perspectivePlayerId ?? currentPlayer?.id;

  // Reporting any other player is always available: it never depends on whose
  // turn it is, on the draw phase, or on the previous player only.
  result.reportablePlayerIds = state.players
    .filter(player => player.id !== viewerId)
    .map(player => player.id);
  for (const opponentId of result.reportablePlayerIds) {
    const opponentSnapshot = state.lastCompletedTurnActionsByPlayer[opponentId];
    if (!opponentSnapshot) continue;
    const alreadyJudged = state.reports.some(report =>
      report.accuserId === viewerId &&
      report.accusedId === opponentId &&
      report.snapshotId === opponentSnapshot.id
    );
    if (alreadyJudged) continue;
    result.canReportFault = true;
    result.reportablePlayerId = opponentId;
    break;
  }

  // A TRUE carré (never a brelan, never a carré holding a Joker) may be
  // returned to the base by the player responsible for it, at any moment
  // (1.8.1), including from the opening being built.
  result.returnableCarreIds = [...state.tableCombinations, ...ts.temporaryCombinations]
    .filter(combo => canReturnCarreToBase(state, combo.id, viewerId))
    .map(combo => combo.id);

  if (ts.phase === 'must_draw') {
    // drawCard itself handles deck recycling/null-round termination, so the
    // action remains available when the current deck has reached zero.
    result.canDraw = true;
    result.canChop = canChop(state);
    if (result.canChop) {
      result.chopCard = state.discardPile[state.discardPile.length - 1];
    }
    return result;
  }

  if (ts.phase === 'playing') {
    result.canDiscard = currentPlayer.hand.length > 0;
    result.canPlaceCombination = currentPlayer.hand.length > 1;
    result.canAddToExisting = currentPlayer.hand.length > 1;
    result.canRecoverJoker = true;
    const reversibleDraftActions = new Set<TurnAction['type']>([
      'place_combination', 'add_to_combination', 'recover_joker', 'reuse_joker',
    ]);
    const canUndoOpeningDraft = currentPlayer.status === 'not_opened';
    const onlyUndoableActions = ts.actionsThisTurn.every(action =>
      action.type === 'chop' || (canUndoOpeningDraft && reversibleDraftActions.has(action.type))
    );
    const choppedCardStillInTurn = Boolean(ts.drawnCard && (
      currentPlayer.hand.some(card => card.id === ts.drawnCard!.id) ||
      ts.temporaryCombinations.some(combo => combo.cards.some(card => card.id === ts.drawnCard!.id))
    ));
    result.canCancelChop = Boolean(ts.drawSource === 'chop' && ts.drawnCard && onlyUndoableActions && choppedCardStillInTurn);


    const currentTurnCombinations = [...state.tableCombinations, ...ts.temporaryCombinations];
    for (const combo of currentTurnCombinations) {
      const comboOwner = state.players.find(player => player.id === combo.ownerId);
      if (!comboOwner) continue;
      const ownProvisional = comboOwner.id === currentPlayer.id && currentPlayer.status === 'not_opened';
      if (comboOwner.status !== 'opened' && !ownProvisional) continue;
      if (currentPlayer.status === 'not_opened' && !ownProvisional && !opensWithDraft(state, currentPlayer)) continue;

      if (currentPlayer.hand.length > 1) {
        for (const card of currentPlayer.hand) {
          if (canAddToCombination(combo, card)) {
            if (card.isJoker && combo.type === 'tierce') {
              for (const choice of getJokerAdditionChoices(state,card.id,combo.id).filter(c=>c.valid))
                result.possibleAdditions.push({cardId:card.id,combinationId:combo.id,jokerExtension:choice.side});
            } else result.possibleAdditions.push({ cardId: card.id, combinationId: combo.id });
          }
        }
      }

      // Both missing suits must belong to the same authorized player.
      const metadata = getJokerRepresentation(combo);
      if (canPlayerRecoverJoker(state,currentPlayer.id,combo) && metadata) {
        const replacements = metadata.candidates.map(candidate => currentPlayer.hand.find(card =>
          !card.isJoker && card.rank === candidate.rank && card.suit === candidate.suit))
          .filter((card): card is GameCard => !!card);
        if (canRecoverJoker(combo, replacements)) result.possibleJokerRecoveries.push({
          combinationId: combo.id, replacementCardId: replacements[0].id,
          replacementCardIds: replacements.map(card => card.id),
        });
      }
    }

    return result;
  }

  return result;
}

// ---- Check Chop Obligatoire ----

export function isChopRequired(_state: GameState): boolean {
  // Legacy helper retained for callers. CHOP obligatoire is an opening
  // prerequisite, never a forced replacement for the normal PIOCHER action.
  return false;
}

/** Optional test/debug observer; never mutates the state. */
let transitionAuditor: ((state: GameState, action: string) => void) | undefined;
export function setTransitionAuditor(auditor?: typeof transitionAuditor): void { transitionAuditor = auditor; }
function observed<A extends unknown[]>(name: string, action: (...args: A) => GameState) {
  return (...args: A): GameState => {
    const result = finalizeScoreLimit(settleTeamScores(action(...args)));
    transitionAuditor?.(result, name);
    return result;
  };
}
export const startNewRound = observed('startNewRound', startNewRoundImpl);
export const drawCard = observed('drawCard', drawCardImpl);
export const chopCard = observed('chopCard', chopCardImpl);
export const rejectChop = observed('rejectChop', rejectChopImpl);
export const placeCombination = observed('placeCombination', (...args: Parameters<typeof placeCombinationImpl>) => refreshOpening(placeCombinationImpl(...args)));
export const confirmOpening = observed('confirmOpening', confirmOpeningImpl);
export const takeBackCombinations = observed('takeBackCombinations', takeBackCombinationsImpl);
export const addToCombination = observed('addToCombination', addToCombinationImpl);
export const recoverJoker = observed('recoverJoker', recoverJokerImpl);
export const discard = observed('discard', discardImpl);
export const returnCarreToBase = observed('returnCarreToBase', returnCarreToBaseImpl);

/** Same permissions and current-state validation for UI previews and execution. */
export function getJokerAdditionChoices(state: GameState, cardId: string, combinationId: string) {
  const player=state.players[state.currentPlayerIndex];
  const card=player?.hand.find(c=>c.id===cardId);
  const combo=[...state.tableCombinations,...(state.turnState?.temporaryCombinations??[])].find(c=>c.id===combinationId);
  if (!card || !combo) return [];
  const owner=state.players.find(p=>p.id===combo.ownerId);
  const allowed=state.phase==='playing' && state.turnState?.phase==='playing' && state.turnState.playerId===player.id && player.hand.length>1 &&
    !!owner && (owner.status==='opened'||owner.id===player.id) && (player.status==='opened'||owner.id===player.id);
  return getJokerExtensionChoices(combo,card).map(c=>allowed?c:{...c,valid:false,combination:undefined,error:'Action non autorisée pendant ce tour.'});
}

/** Score limits are evaluated only after a complete round score calculation. */
export function finalizeScoreLimit(state: GameState): GameState {
  const target=state.config.targetScore;
  return state.phase==='round_end' && typeof target==='number' && target>0 &&
    state.players.some(p=>p.score>=Math.min(3000,target)) ? {...state,phase:'game_end'} : state;
}
export function reportFault(state: GameState, accuserId: string, accusedId: string, type: FaultType): FaultReportResult {
  return settledReport(state,reportFaultImpl(state,accuserId,accusedId,type));
}
/** 1.8.3: same consequences as a report, but the table decided (option « faute par vote »). */
export function reportFaultByVote(state: GameState, accuserId: string, accusedId: string, type: FaultType, confirmed: boolean): FaultReportResult {
  return settledReport(state,reportFaultImpl(state,accuserId,accusedId,type,confirmed));
}
function settledReport(before: GameState, result: FaultReportResult): FaultReportResult {
  // A late report (round already over) never ends the game by itself: the game
  // ends when the next round would start (spec 1.6.0, after a rami).
  const settled=settleTeamScores(result.state);
  return {...result,state:before.phase==='round_end'?settled:finalizeScoreLimit(settled)};
}
