// Interstitial "Publicité" before each round and the internet requirement.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DEFAULT_CONFIG, type GameConfig, type GameState } from '../core/types';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';
import GameScreen from '@/components/GameScreen';
import { MonetizationProvider, useMonetization } from '@/game/ads/MonetizationProvider';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let gate: { online: boolean; retry: () => void };
let retries = 0;
const useStubGate = () => gate;

beforeEach(() => {
  retries = 0;
  gate = { online: true, retry: () => { retries++; } };
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

function mount(element: React.ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(element));
  return host;
}

const text = () => (host?.textContent ?? '').replace(/\s+/g, ' ');
const button = (label: string) =>
  Array.from(host!.querySelectorAll('button')).find(b => (b.textContent ?? '').includes(label)) ?? null;

/** A button that launches something through adBreak and counts the launches. */
function Launcher({ onRun }: { onRun: () => void }) {
  const { adBreak } = useMonetization();
  const [, force] = useState(0);
  return <button onClick={() => { adBreak(onRun); force(n => n + 1); }}>Lancer</button>;
}

describe('adBreak', () => {
  it('shows the ad then runs the action after Continuer', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    mount(<MonetizationProvider useGate={useStubGate} delayMs={5000}><Launcher onRun={run} /></MonetizationProvider>);
    act(() => button('Lancer')!.click());
    expect(text()).toContain('Publicité');
    expect(button('Continuer')).toBeNull();
    act(() => { vi.advanceTimersByTime(4900); });
    expect(button('Continuer')).toBeNull();
    act(() => { vi.advanceTimersByTime(200); });
    expect(button('Continuer')).not.toBeNull();
    expect(run).not.toHaveBeenCalled();
    act(() => button('Continuer')!.click());
    expect(run).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('Publicité');
  });

  it('blocks while offline, then shows the ad once back online', () => {
    vi.useFakeTimers();
    gate = { online: false, retry: () => { retries++; } };
    const run = vi.fn();
    const tree = (g: typeof gate) => (
      <MonetizationProvider useGate={() => g} delayMs={5000}><Launcher onRun={run} /></MonetizationProvider>
    );
    mount(tree(gate));
    act(() => button('Lancer')!.click());
    expect(text()).toContain('Connexion internet requise pour jouer');
    expect(text()).not.toContain('Publicité');
    act(() => button('Réessayer')!.click());
    expect(retries).toBe(1);
    expect(run).not.toHaveBeenCalled();
    act(() => root!.render(tree({ online: true, retry: () => {} })));
    expect(text()).not.toContain('Connexion internet requise pour jouer');
    expect(text()).toContain('Publicité');
  });

  it('counts one interstitial per ad shown', () => {
    vi.useFakeTimers();
    const counts: string[] = [];
    mount(
      <MonetizationProvider useGate={useStubGate} delayMs={0} tally={{ count: k => counts.push(k) }}>
        <Launcher onRun={() => {}} />
      </MonetizationProvider>,
    );
    act(() => button('Lancer')!.click());
    act(() => { vi.advanceTimersByTime(10); });
    act(() => button('Continuer')!.click());
    expect(counts).toEqual(['interstitial']);
  });

  it('whenOnline runs at once when online, without an ad', () => {
    const run = vi.fn();
    function Resume() {
      const { whenOnline } = useMonetization();
      return <button onClick={() => whenOnline(run)}>Reprendre</button>;
    }
    mount(<MonetizationProvider useGate={useStubGate}><Resume /></MonetizationProvider>);
    act(() => button('Reprendre')!.click());
    expect(run).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('Publicité');
  });
});

describe('without a provider', () => {
  it('runs the action directly (no ad, no internet check)', () => {
    const run = vi.fn();
    mount(<Launcher onRun={run} />);
    act(() => button('Lancer')!.click());
    expect(run).toHaveBeenCalledTimes(1);
  });
});

const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
function roundEndState(phase: 'round_end' | 'game_end'): GameState {
  const base = startNewRound(performDrawing(createInitialGameState(config, ['Vous', 'Amine', 'Karim'])));
  return { ...base, phase };
}
function renderAt(state: GameState) {
  return mount(
    <MonetizationProvider useGate={useStubGate} delayMs={5000}>
      <GameScreen initialState={state} config={state.config} playerNames={state.players.map(p => p.name)} onBack={() => {}} />
    </MonetizationProvider>,
  );
}

describe('GameScreen round transitions', () => {
  it('Manche Suivante goes through the ad', () => {
    renderAt(roundEndState('round_end'));
    expect(text()).not.toContain('Publicité');
    act(() => button('Manche Suivante')!.click());
    expect(text()).toContain('Publicité');
  });

  it('game end shows no ad', () => {
    renderAt(roundEndState('game_end'));
    expect(button('Manche Suivante')).toBeNull();
    expect(text()).not.toContain('Publicité');
  });
});
