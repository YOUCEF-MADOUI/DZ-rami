// 1.8.2: the ⓘ button shows the rules of the table, nothing else.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import GameScreen from '@/components/GameScreen';
import { DEFAULT_CONFIG, type GameCard, type GameConfig } from '../core/types';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  host = null;
  root = null;
});
async function mountGame(config: GameConfig, view?: (hand: GameCard[]) => React.ComponentProps<typeof GameScreen>['initialView']) {
  const state = { ...startNewRound(performDrawing(createInitialGameState(config, ['Vous', 'Amine', 'Karim']))), phase: 'playing' as const };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<GameScreen initialState={state} initialView={view?.(state.players[0].hand)} config={state.config} playerNames={state.players.map(p => p.name)} onBack={() => {}} paused />);
    await new Promise(r => setTimeout(r, 20));
  });
  return state;
}
const button = () => host!.querySelector('[data-game-info]') as HTMLButtonElement;

describe('ⓘ', () => {
  it('opens the rules of this table and closes', async () => {
    await mountGame({ ...DEFAULT_CONFIG, playerCount: 3, malusChopOuvertureActif: false, maxCycles: 7 });
    expect(button().getAttribute('aria-label')).toBe('Règles de la table');
    act(() => button().click());
    const panel = host!.querySelector('[data-info-panel]')!;
    expect(panel.textContent).toContain('Malus CHOP ouverture : désactivé');
    expect(panel.textContent).toContain('Cycles max : 7');
    expect(panel.textContent).not.toContain('Astuces');
    act(() => button().click());
    expect(host!.querySelector('[data-info-panel]')).toBeNull();
  });
});

describe('sort button in a game (1.8.2)', () => {
  it('sorts once with the locked combination first, and leaves the lock alone', async () => {
    let locked: string[] = [];
    const state = await mountGame({ ...DEFAULT_CONFIG, playerCount: 3 }, hand => {
      locked = hand.slice(4, 7).map(c => c.id);
      return { sortMode: 'manual', manualOrder: [], lockedSets: [locked], selectedCards: [] };
    });
    const shown = () => Array.from(host!.querySelectorAll('[data-ci]')).map(e => e.querySelector('[aria-label]')!.getAttribute('aria-label'));
    const before = shown();
    expect(before).toHaveLength(state.players[0].hand.length);
    act(() => (host!.querySelector('[data-sort-rank]') as HTMLButtonElement).click());
    const after = shown();
    expect(after.slice(0, 3)).toEqual(before.slice(4, 7));
    expect([...after].sort()).toEqual([...before].sort());
    act(() => (host!.querySelector('[data-sort-rank]') as HTMLButtonElement).click());
    expect(shown()).toEqual(after);
  });
});
