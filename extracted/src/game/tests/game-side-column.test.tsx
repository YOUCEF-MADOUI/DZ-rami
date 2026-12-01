// 1.4.0: empty top bar; Menu, scores and SUITE in a small column; SUITE setting.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import GameSideColumn from '@/components/GameSideColumn';
import GameScreen from '@/components/GameScreen';
import SettingsScreen from '@/components/SettingsScreen';
import { showSuite } from '@/game/ui/prefs';
import { DEFAULT_CONFIG, type GameConfig } from '../core/types';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
beforeEach(() => window.localStorage.clear());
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
const text = () => (host!.textContent ?? '').replace(/\s+/g, ' ');

describe('GameSideColumn', () => {
  it('shows Menu, stats and SUITE', () => {
    const onMenu = vi.fn(), onStats = vi.fn();
    mount(<GameSideColumn onMenu={onMenu} onStats={onStats} suite={71} />);
    expect(text()).toContain('Menu');
    expect(text()).toContain('SUITE 71');
    act(() => (host!.querySelector('[data-side-menu]') as HTMLButtonElement).click());
    act(() => (host!.querySelector('[data-side-stats]') as HTMLButtonElement).click());
    expect(onMenu).toHaveBeenCalled();
    expect(onStats).toHaveBeenCalled();
  });

  it('hides SUITE when the setting is off', () => {
    window.localStorage.setItem('dz-rami:show-suite', 'off');
    mount(<GameSideColumn onMenu={() => {}} onStats={() => {}} suite={71} />);
    expect(text()).not.toContain('SUITE');
  });
});

const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
function playing() {
  return { ...startNewRound(performDrawing(createInitialGameState(config, ['Vous', 'Amine', 'Karim']))), phase: 'playing' as const };
}

describe('GameScreen top', () => {
  it('has no VIERGE, TOTAL, Score, « Vous · » nor « Non ouvert »', () => {
    const s = playing();
    mount(<GameScreen initialState={s} config={s.config} playerNames={s.players.map(p => p.name)} onBack={() => {}} />);
    for (const gone of ['VIERGE', 'TOTAL', 'Score', 'Vous ·', 'Non ouvert', 'Ouvert']) expect(text()).not.toContain(gone);
    expect(host!.querySelector('[data-game-side]')).not.toBeNull();
    expect(text()).toContain(`SUITE ${s.suite}`);
  });

  it('hiding SUITE changes only the display, not the game', () => {
    const s = playing();
    window.localStorage.setItem('dz-rami:show-suite', 'off');
    mount(<GameScreen initialState={s} config={s.config} playerNames={s.players.map(p => p.name)} onBack={() => {}} />);
    expect(text()).not.toContain('SUITE');
    expect(s.suite).toBeGreaterThan(0);
    // The hand and its actions are still there exactly as before.
    expect(host!.querySelector('[data-local-hand-panel]')).not.toBeNull();
  });
});

describe('Settings', () => {
  it('toggles « SUITE masquée » and remembers it', () => {
    mount(<SettingsScreen config={DEFAULT_CONFIG} onSave={() => {}} onBack={() => {}} />);
    const toggle = host!.querySelector('[data-suite-toggle]') as HTMLButtonElement;
    expect(toggle.textContent).toContain('SUITE affichée');
    act(() => toggle.click());
    expect(toggle.textContent).toContain('SUITE masquée');
    expect(showSuite()).toBe(false);
    expect(window.localStorage.getItem('dz-rami:show-suite')).toBe('off');
  });
});
