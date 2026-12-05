/**
 * 1.7.0: playable tutorial scenes. Each scene is a real prepared table: one
 * instruction at a time, the player does the action, and the next step only
 * comes once the expected action shows in the game state (or in the locks).
 * Fixtures are built with the engine itself, so they obey the rules.
 */
import { createInitialGameState, discard, placeCombination } from '../core/engine';
import { applyJokerPlacement, resolveJokerPlacement } from '../core/validation';
import { applyMode, type GameMode } from '../core/variants';
import {
  DEFAULT_CONFIG,
  type Card,
  type Combination,
  type GameCard,
  type GameConfig,
  type GameState,
  type Rank,
  type RoundEndType,
  type Suit,
  type TurnState,
} from '../core/types';
import type { SoloView } from '../core/solo-storage';

/** What a step looks at: the game and the player's locked groups. */
export interface TutorialFrame {
  state: GameState;
  lockedSets: string[][];
}
export interface TutorialStep {
  text: string;
  done: (frame: TutorialFrame) => boolean;
}
export interface TutorialScenario {
  id: string;
  mode: GameMode;
  title: string;
  summary: string;
  state: GameState;
  view: SoloView;
  steps: TutorialStep[];
  /** Shown when the last step is done. */
  outro: string;
}

export const ME = 'player-0';
const NAMES = ['Vous', 'Amine'];

const c = (rank: Rank, suit: Suit, tag = ''): Card => ({ id: `t-${rank}${suit[0]}${tag}`, rank, suit, pack: 1, isJoker: false });
const JOKER: GameCard = { id: 't-joker', isJoker: true, jokerIndex: 1 };
const ids = (cards: GameCard[]) => cards.map(card => card.id);

function turn(playerId: string, phase: TurnState['phase'], extra: Partial<TurnState> = {}): TurnState {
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
    ...extra,
  };
}

interface TableSetup {
  mode: GameMode;
  config?: Partial<GameConfig>;
  myHand: GameCard[];
  theirHand?: GameCard[];
  phase?: TurnState['phase'];
  meOpened?: boolean;
  themOpened?: boolean;
  table?: Combination[];
  discardPile?: GameCard[];
  deck?: GameCard[];
  chopAvailable?: boolean;
}

function table(setup: TableSetup): GameState {
  const config: GameConfig = { ...applyMode({ ...DEFAULT_CONFIG, playerCount: 2 }, setup.mode), lenientOpening: false, ...setup.config };
  const base = createInitialGameState(config, NAMES, { humans: 'first' });
  const phase = setup.phase ?? 'playing';
  return {
    ...base,
    phase: 'playing',
    players: base.players.map((p, i) => ({
      ...p,
      hand: i === 0 ? setup.myHand : (setup.theirHand ?? [c('2', 'spades', 'o1'), c('9', 'hearts', 'o2'), c('4', 'diamonds', 'o3'), c('J', 'clubs', 'o4'), c('6', 'spades', 'o5')]),
      status: (i === 0 ? setup.meOpened : setup.themOpened) ? 'opened' as const : 'not_opened' as const,
    })),
    deck: setup.deck ?? [c('3', 'clubs', 'd1'), c('8', 'diamonds', 'd2'), c('Q', 'spades', 'd3'), c('5', 'diamonds', 'd4'), c('9', 'clubs', 'd5')],
    discardPile: setup.discardPile ?? [c('4', 'hearts', 'p1')],
    tableCombinations: setup.table ?? [],
    currentPlayerIndex: 0,
    firstPlayerIndex: 0,
    roundNumber: 1,
    turnState: turn(ME, phase, { chopWasAvailableAtTurnStart: !!setup.chopAvailable }),
  };
}

const view = (hand: GameCard[]): SoloView => ({ sortMode: 'manual', manualOrder: ids(hand), lockedSets: [], selectedCards: [] });

// ---- step checks ----
const me = (f: TutorialFrame) => f.state.players.find(p => p.id === ME)!;
const drew = (f: TutorialFrame) => f.state.turnState?.playerId === ME && f.state.turnState.phase === 'playing' && f.state.turnState.drawSource === 'deck';
const chopped = (f: TutorialFrame) => f.state.turnState?.playerId === ME && f.state.turnState.drawSource === 'chop';
const discarded = (f: TutorialFrame) => f.state.actionHistory.some(a => a.type === 'discard' && a.playerId === ME);
const locked = (cards: GameCard[]) => (f: TutorialFrame) =>
  f.lockedSets.some(set => set.length === cards.length && cards.every(card => set.includes(card.id)));
const laid = (...groups: GameCard[][]) => (f: TutorialFrame) => {
  const mine = [...f.state.tableCombinations, ...(f.state.turnState?.temporaryCombinations ?? [])].filter(combo => combo.ownerId === ME);
  return groups.every(group => mine.some(combo => group.every(card => combo.cards.some(x => x.id === card.id))));
};
const opened = (f: TutorialFrame) => me(f).status === 'opened';
const roundEnded = (type: RoundEndType) => (f: TutorialFrame) =>
  (f.state.phase === 'round_end' || f.state.phase === 'game_end') && f.state.roundResults.at(-1)?.endType === type;
const comboSize = (comboId: string, size: number) => (f: TutorialFrame) =>
  f.state.tableCombinations.find(combo => combo.id === comboId)?.cards.length === size;
const jokerInHand = (f: TutorialFrame) => me(f).hand.some(card => card.isJoker);
const reported = (type: string, accusedId: string) => (f: TutorialFrame) =>
  f.state.faults.some(fault => fault.type === type && fault.playerId === accusedId);

// ---- scenes ----

function firstTurn(): TutorialScenario {
  const hand = [c('3', 'spades'), c('7', 'hearts'), c('9', 'diamonds'), c('J', 'clubs'), c('Q', 'hearts'), c('5', 'clubs'), c('K', 'spades')];
  return {
    id: 'premier-tour', mode: 'blanc', title: 'Premier tour', summary: 'Piocher, puis défausser une carte.',
    state: table({ mode: 'blanc', myHand: hand, phase: 'must_draw' }), view: view(hand),
    steps: [
      { text: 'Chaque tour commence par une carte : touchez « PIOCHER » pour prendre la carte du dessus de la pioche.', done: drew },
      { text: 'Chaque tour finit par une défausse. La carte piochée est déjà sélectionnée : touchez ✕ pour vider la sélection, choisissez une carte qui ne vous sert pas (le 3♠ par exemple), puis « 🗑️ Défausser ».', done: discarded },
    ],
    outro: 'C’est tout pour un tour : piocher (ou CHOP), poser si vous pouvez, défausser.',
  };
}

function ramiDirect(): TutorialScenario {
  const run = [c('10', 'hearts'), c('J', 'hearts'), c('Q', 'hearts')];
  const carre = [c('K', 'spades'), c('K', 'hearts'), c('K', 'diamonds')];
  const hand = [...run, c('5', 'clubs'), ...carre];
  return {
    id: 'rami-direct', mode: 'blanc', title: 'Rami blanc : sortir d’un coup', summary: 'Verrouiller, poser toutes ses cartes et faire RS.',
    state: table({ mode: 'blanc', myHand: hand }), view: view(hand),
    steps: [
      { text: 'En Rami blanc, on ouvre et on sort dans le même tour (rami direct). Votre main est prête ! Verrouillez d’abord la suite 10♥ V♥ D♥ : touchez la petite flèche ⌄ sous ces trois cartes.', done: locked(run) },
      { text: 'Verrouillez aussi le brelan R♠ R♥ R♦ avec sa flèche ⌄. Un groupe verrouillé reste ensemble quand vous triez ou déplacez vos cartes.', done: locked(carre) },
      { text: 'Posez les deux combinaisons : touchez « Sélectionner » sous un groupe, puis « 🃏 Poser ». Faites-le pour les deux.', done: laid(run, carre) },
      { text: 'Il ne reste qu’une carte : sélectionnez le 5♣. Le bouton devient « 🏁 RS » : touchez-le pour sortir.', done: roundEnded('RS') },
    ],
    outro: 'RS ! Vous êtes sorti : les adversaires comptent les cartes qui leur restent.',
  };
}

const LOW = { suiteOuverture: 51, viergeOuverture: 51 } satisfies Partial<GameConfig>;

function openSerre(mode: GameMode): TutorialScenario {
  const run = [c('10', 'hearts'), c('J', 'hearts'), c('Q', 'hearts')];
  const carre = [c('K', 'spades'), c('K', 'hearts'), c('K', 'diamonds')];
  const hand = [c('3', 'clubs'), ...run, c('7', 'spades'), ...carre, c('2', 'diamonds')];
  return {
    id: `ouvrir-${mode}`, mode, title: 'Ouvrir', summary: 'Verrouiller les combinaisons prêtes, les poser, défausser pour ouvrir.',
    state: table({ mode, myHand: hand, config: LOW }), view: view(hand),
    steps: [
      { text: 'Pour ouvrir, vos combinaisons doivent atteindre la SUITE (ici 51 points pour l’exemple). Verrouillez la suite 10♥ V♥ D♥ avec la flèche ⌄ sous ces cartes.', done: locked(run) },
      { text: 'Verrouillez le brelan R♠ R♥ R♦ de la même façon.', done: locked(carre) },
      { text: 'Posez les deux : « Sélectionner » sous un groupe, puis « 🃏 Poser ». Elles restent en brouillon jusqu’à la défausse.', done: laid(run, carre) },
      { text: 'Défaussez une carte (le 3♣ par exemple) : l’ouverture se valide toute seule à la défausse.', done: opened },
    ],
    outro: 'Ouvert ! Désormais vous pouvez poser sur vos combinaisons et sur celles des autres joueurs ouverts.',
  };
}

function opponentCombo(): TutorialScenario {
  const theirs: Combination = { id: 'tuto-amine', type: 'tierce', ownerId: 'player-1', cards: [c('5', 'clubs', 'a'), c('6', 'clubs', 'a'), c('7', 'clubs', 'a')] };
  const eight = c('8', 'clubs');
  const hand = [c('2', 'hearts'), eight, c('J', 'spades'), c('4', 'diamonds')];
  return {
    id: 'combinaison-adversaire', mode: 'serre', title: 'Jouer sur la combinaison d’un adversaire', summary: 'Ajouter une carte sur la table d’Amine.',
    state: table({ mode: 'serre', myHand: hand, meOpened: true, themOpened: true, table: [theirs] }), view: view(hand),
    steps: [
      { text: 'Vous êtes ouvert. Amine a posé 5♣ 6♣ 7♣. Sélectionnez votre 8♣, puis touchez la combinaison d’Amine pour l’y ajouter.', done: comboSize(theirs.id, 4) },
      { text: 'Bien joué : une carte de moins en main. Terminez le tour en défaussant une carte.', done: discarded },
    ],
    outro: 'Plus vous videz votre main, plus vous approchez du RS.',
  };
}

function jokerRj(): TutorialScenario {
  const cards = [c('9', 'diamonds', 'a'), JOKER, c('J', 'diamonds', 'a')];
  const theirs = applyJokerPlacement({ id: 'tuto-joker', type: 'tierce', ownerId: 'player-1', cards, jokerPlacement: resolveJokerPlacement(cards, 'tierce') ?? undefined });
  const ten = c('10', 'diamonds');
  const hand = [ten];
  return {
    id: 'joker-rj', mode: 'serre', title: 'Récupérer un joker et faire RJ', summary: 'Remplacer le joker de la table par sa vraie carte, puis sortir avec.',
    state: table({ mode: 'serre', myHand: hand, meOpened: true, themOpened: true, table: [theirs] }), view: view(hand),
    steps: [
      { text: 'Sur la table, 9♦ Joker V♦ : le joker remplace le 10♦, et vous l’avez ! Sélectionnez votre 10♦ puis touchez « Récupérer le Joker ».', done: jokerInHand },
      { text: 'Le joker est dans votre main et c’est votre dernière carte. Sélectionnez-le et touchez « 🃏 RJ » : sortir avec un joker visible rapporte double.', done: roundEnded('RJ') },
    ],
    outro: 'RJ ! Les pénalités des adversaires sont doublées.',
  };
}

function faultReport(): TutorialScenario {
  const run: Combination = { id: 'tuto-faute', type: 'tierce', ownerId: 'player-1', cards: [c('5', 'clubs', 'a'), c('6', 'clubs', 'a'), c('7', 'clubs', 'a')] };
  const hand = [c('3', 'spades'), c('9', 'hearts'), c('Q', 'diamonds'), c('K', 'clubs'), c('2', 'hearts')];
  // Amine (opened) discards the 8♣ although it fits his own 5♣ 6♣ 7♣.
  const before = table({ mode: 'serre', myHand: hand, themOpened: true, meOpened: true, table: [run], theirHand: [c('8', 'clubs', 'a'), c('4', 'spades', 'o'), c('J', 'hearts', 'o'), c('6', 'diamonds', 'o')] });
  const amineTurn: GameState = { ...before, currentPlayerIndex: 1, turnState: turn('player-1', 'playing', { drawSource: 'deck' }) };
  const state = discard(amineTurn, 't-8ca');
  return {
    id: 'signaler-faute', mode: 'serre', title: 'Signaler une faute', summary: 'Un adversaire défausse une carte jouable : la signaler.',
    state, view: view(hand),
    steps: [
      { text: 'Amine vient de défausser le 8♣… alors qu’il pouvait le poser sur son 5♣ 6♣ 7♣ ! C’est une faute. Touchez son nom (⚠️) en haut, puis choisissez « A défaussé une carte jouable ».', done: reported('playable_discard', 'player-1') },
    ],
    outro: 'Faute confirmée : Amine prend la pénalité et la manche s’arrête. Un signalement faux ne coûte rien : restez attentif aux défausses des autres.',
  };
}

function openingFault(): TutorialScenario {
  const hand = [c('3', 'spades'), c('9', 'hearts'), c('Q', 'diamonds'), c('K', 'clubs'), c('2', 'hearts')];
  // Multiplayer: an insufficient opening is accepted; the others must report it.
  const before = table({
    mode: 'serre', myHand: hand, config: { ...LOW, lenientOpening: true },
    theirHand: [c('10', 'clubs', 'a'), c('J', 'clubs', 'a'), c('Q', 'clubs', 'a'), c('4', 'spades', 'o'), c('6', 'diamonds', 'o')],
  });
  const amineTurn: GameState = { ...before, currentPlayerIndex: 1, turnState: turn('player-1', 'playing', { drawSource: 'deck' }) };
  const state = discard(placeCombination(amineTurn, ['t-10ca', 't-Jca', 't-Qca'], 'tierce'), 't-4so');
  return {
    id: 'faute-ouverture', mode: 'serre', title: 'Une ouverture insuffisante', summary: 'En multijoueur, une ouverture sous la SUITE passe : à vous de la signaler.',
    state, view: view(hand),
    steps: [
      { text: 'En multijoueur, le jeu ne dit pas si une ouverture est suffisante. Amine vient d’ouvrir avec 10♣ V♣ D♣ : 30 points, alors que la SUITE est à 51. Touchez son nom (⚠️), puis « TOTAL d’ouverture sous la SUITE ».', done: reported('below_suite', 'player-1') },
    ],
    outro: 'Bien vu : une ouverture insuffisante est une faute, mais seulement si quelqu’un la signale au bon moment.',
  };
}

function chop(mode: GameMode): TutorialScenario {
  const run = [c('10', 'hearts'), c('J', 'hearts'), c('Q', 'hearts')];
  const kings = [c('K', 'spades'), c('K', 'hearts')];
  const top = c('K', 'diamonds', 'chop');
  const hand = [c('3', 'clubs'), ...run, c('7', 'spades'), ...kings, c('2', 'diamonds')];
  const obligatoire = mode === 'serre-chop';
  return {
    id: `chop-${mode}`, mode, title: obligatoire ? 'Le CHOP obligatoire' : 'Le CHOP', summary: obligatoire
      ? 'La défausse permet d’ouvrir : il faut la prendre pour ouvrir.'
      : 'Prendre la défausse de l’adversaire pour ouvrir.',
    state: table({ mode, myHand: hand, phase: 'must_draw', config: LOW, discardPile: [top], chopAvailable: true }), view: view(hand),
    steps: [
      {
        text: obligatoire
          ? 'Amine a défaussé le R♦ : avec vos R♠ R♥ il fait un brelan qui vous permet d’ouvrir (SUITE 51 ici). En CHOP obligatoire, si vous piochez vous ne pourrez pas ouvrir ce tour : touchez « CHOP ».'
          : 'Amine a défaussé le R♦ : avec vos R♠ R♥ il fait un brelan. Touchez « CHOP » pour prendre cette carte (en Rami serré, le CHOP sert à ouvrir et coûte un malus de 50 points à celui qui l’a défaussée).',
        done: chopped,
      },
      { text: 'Posez la suite 10♥ V♥ D♥ (« Sélectionner » sous le groupe, puis « 🃏 Poser »). Pour le brelan, touchez une à une R♠, R♥ et le R♦ pris (à droite de la main), puis « 🃏 Poser ». La carte prise doit être posée ce tour.', done: laid(run, [...kings, top]) },
      { text: 'Défaussez une carte pour valider l’ouverture.', done: opened },
    ],
    outro: obligatoire
      ? 'En CHOP obligatoire : quand la défausse vous permet d’ouvrir, prenez-la. Si vous piochez, l’ouverture attendra.'
      : 'Le CHOP est réservé à l’ouverture en Rami serré, et la carte prise doit être jouée.',
  };
}

export function tutorialScenarios(): TutorialScenario[] {
  return [
    firstTurn(),
    ramiDirect(),
    openSerre('serre'),
    opponentCombo(),
    jokerRj(),
    faultReport(),
    openingFault(),
    chop('serre'),
    openSerre('serre-chop'),
    chop('serre-chop'),
  ];
}

/** 1.7.0: the complete tutorial of each mode, in order. */
export const MODE_COURSES: Record<GameMode, string[]> = {
  blanc: ['premier-tour', 'rami-direct'],
  serre: ['premier-tour', 'ouvrir-serre', 'combinaison-adversaire', 'joker-rj', 'chop-serre', 'signaler-faute', 'faute-ouverture'],
  'serre-chop': ['premier-tour', 'ouvrir-serre-chop', 'chop-serre-chop', 'combinaison-adversaire', 'joker-rj', 'signaler-faute', 'faute-ouverture'],
};

export function courseOf(mode: GameMode): TutorialScenario[] {
  const all = tutorialScenarios();
  return MODE_COURSES[mode].map(id => all.find(s => s.id === id)!);
}

export function tutorialScenario(id: string): TutorialScenario | undefined {
  return tutorialScenarios().find(s => s.id === id);
}

/** Index of the first step not done yet, given the steps already passed (steps advance one by one). */
export function advanceStep(scenario: TutorialScenario, current: number, frame: TutorialFrame): number {
  let step = current;
  while (step < scenario.steps.length && scenario.steps[step].done(frame)) step++;
  return step;
}
