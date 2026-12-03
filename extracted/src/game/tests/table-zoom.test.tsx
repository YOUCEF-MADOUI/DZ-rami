// 1.4.0: a single magnifier opens an enlarged, still playable view of the table.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import GameScreen from '@/components/GameScreen';
import { DEFAULT_CONFIG, type GameCard, type GameConfig, type GameState } from '../core/types';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});

const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
const card = (rank: GameCard['rank' & keyof GameCard], suit: 'hearts' | 'spades', id: string) =>
  ({ id, rank, suit, pack: 2, isJoker: false }) as unknown as GameCard;

/** Amine (opened) has 5♥6♥7♥ on the table; it is my turn, I am opened and hold 8♥ and K♠. */
function tableState(): GameState {
  const base = startNewRound(performDrawing(createInitialGameState(config, ['Vous', 'Amine', 'Karim'])));
  const me = base.players.findIndex(p => !p.isAI);
  const amine = base.players.findIndex((p, i) => i !== me);
  const eight = card('8' as never, 'hearts', 'zz-8h');
  const king = card('K' as never, 'spades', 'zz-Ks');
  const players = base.players.map((p, i) =>
    i === me ? { ...p, status: 'opened' as const, hand: [...p.hand.slice(0, 12), eight, king] }
      : i === amine ? { ...p, status: 'opened' as const } : p);
  return {
    ...base,
    phase: 'playing',
    players,
    currentPlayerIndex: me,
    tableCombinations: [{
      id: 'c1', type: 'tierce', ownerId: base.players[amine].id,
      cards: [card('5' as never, 'hearts', 'zz-5h'), card('6' as never, 'hearts', 'zz-6h'), card('7' as never, 'hearts', 'zz-7h')],
    }],
    turnState: { ...base.turnState!, playerId: base.players[me].id, phase: 'playing', hasDrawn: true, isInitialDealTurn: false, drawSource: 'deck', temporaryCombinations: [], actionsThisTurn: [] },
  } as GameState;
}

function mount(state: GameState) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<GameScreen initialState={state} config={state.config} playerNames={state.players.map(p => p.name)} onBack={() => {}} />));
  return host;
}
const q = <T extends Element>(sel: string) => host!.querySelector(sel) as T | null;
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });
const comboCards = () => q('[data-table-zoom] [data-combo-id="c1"]')?.querySelectorAll('.card').length ?? 0;

describe('single magnifier', () => {
  it('there is one magnifier and no per-seat zoom', () => {
    mount(tableState());
    expect(host!.querySelectorAll('[data-table-zoom-toggle]')).toHaveLength(1);
    expect(host!.querySelectorAll('.seat-zoom')).toHaveLength(0);
  });

  it('opening the zoom keeps the hand and the action buttons', () => {
    mount(tableState());
    click(q('[data-table-zoom-toggle]'));
    expect(q('[data-table-zoom]')).not.toBeNull();
    expect(host!.textContent).toContain('Combinaisons sur la table');
    expect(q('[data-local-hand-panel] [data-card-id="zz-8h"]')).not.toBeNull();
    expect(Array.from(host!.querySelectorAll('button')).some(b => b.textContent?.includes('Défausser'))).toBe(true);
  });

  it('adding a valid card from the zoom uses the same table action', () => {
    mount(tableState());
    click(q('[data-table-zoom-toggle]'));
    expect(comboCards()).toBe(3);
    click(q('[data-card-id="zz-8h"] .card') ?? q('[data-card-id="zz-8h"]'));
    const combo = q('[data-table-zoom] [data-combo-id="c1"]');
    expect(combo?.getAttribute('role')).toBe('button');
    click(combo);
    expect(q('[data-local-hand-panel] [data-card-id="zz-8h"]')).toBeNull();
    expect(comboCards()).toBe(4);
  });

  it('a card that does not fit cannot be added, exactly like on the normal table', () => {
    mount(tableState());
    click(q('[data-card-id="zz-Ks"] .card') ?? q('[data-card-id="zz-Ks"]'));
    const normal = q('[data-combo-id="c1"]')?.getAttribute('role') ?? null;
    click(q('[data-table-zoom-toggle]'));
    const zoomed = q('[data-table-zoom] [data-combo-id="c1"]')?.getAttribute('role') ?? null;
    expect(normal).toBeNull();
    expect(zoomed).toBeNull();
  });

  it('✕ Réduire returns to the normal table', () => {
    mount(tableState());
    click(q('[data-table-zoom-toggle]'));
    click(Array.from(host!.querySelectorAll('button')).find(b => b.textContent?.includes('Réduire')) ?? null);
    expect(q('[data-table-zoom]')).toBeNull();
  });
});

describe('1.4.1 magnifier shows only the combinations and the hand', () => {
  it('hides the discard while it is open, and brings it back on close', () => {
    mount(tableState());
    expect(q('.discard-dock:not([data-zoom-hidden])')).toBeTruthy();
    click(q('[data-table-zoom-toggle]'));
    expect(q('[data-table-zoom]')).toBeTruthy();
    expect(q('.discard-dock:not([data-zoom-hidden])')).toBeNull();
    expect(q('.hand-fan')).toBeTruthy();
    click(q('[data-table-zoom-toggle]'));
    expect(q('.discard-dock:not([data-zoom-hidden])')).toBeTruthy();
  });
});
