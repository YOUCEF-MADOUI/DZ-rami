// One bar at the top of the game screen: Menu, game values, stats.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import GameTopBar from '@/components/GameTopBar';
import GameScreen from '@/components/GameScreen';
import { DEFAULT_CONFIG, type GameConfig } from '../core/types';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
function mount(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}

describe('GameTopBar', () => {
  it('shows menu, stats and the game values', () => {
    const onMenu = vi.fn(), onStats = vi.fn();
    const el = mount(
      <GameTopBar onMenu={onMenu} onStats={onStats}
        items={{ vierge: 91, suite: 95, total: 12, round: 3, stock: 40, opened: false, score: 120, scoreLabel: 'Score', combos: 2 }} />,
    );
    const text = el.textContent!.replace(/\s+/g, ' ');
    for (const part of ['Menu', 'VIERGE : 91', 'SUITE : 95', 'TOTAL : 12', 'M3', 'Pioche', '40', 'Non ouvert', 'Score', '120', '2 comb.'])
      expect(text).toContain(part);
    act(() => (el.querySelector('[data-top-menu]') as HTMLButtonElement).click());
    act(() => (el.querySelector('[data-top-stats]') as HTMLButtonElement).click());
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(onStats).toHaveBeenCalledTimes(1);
  });
});

describe('GameScreen layout', () => {
  it('puts the top bar first and has no bottom info bar', () => {
    const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
    const state = { ...startNewRound(performDrawing(createInitialGameState(config, ['Vous', 'Amine', 'Karim']))), phase: 'playing' as const };
    const el = mount(<GameScreen initialState={state} config={state.config} playerNames={state.players.map(p => p.name)} onBack={() => {}} />);
    const layout = el.querySelector('.game-layout')!;
    expect(layout.firstElementChild?.hasAttribute('data-game-top-bar')).toBe(true);
    expect(el.querySelector('.game-info-bar')).toBeNull();
    expect(el.querySelector('.local-player-summary')).toBeNull();
  });
});
