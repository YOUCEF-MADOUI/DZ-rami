// 1.4.1 action bar: one main button on the right per context (Piocher, then
// Annuler CHOP until a card is selected, then Défausser); the left zone wraps
// instead of scrolling. Same actions, same conditions as before.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DEFAULT_CONFIG, type GameConfig, type GameState } from '../core/types';
import { createInitialGameState, discard, performDrawing, startNewRound } from '../core/engine';
import { primaryAction } from '../ui/primary-action';
import GameScreen from '@/components/GameScreen';

describe('primaryAction', () => {
  const base = { mine: true, phase: 'playing', canCancelChop: false, selectedCount: 0 };
  it('is null when it is not my turn', () => {
    expect(primaryAction({ ...base, mine: false, phase: 'must_draw' })).toBeNull();
  });
  it('is Piocher before drawing', () => {
    expect(primaryAction({ ...base, phase: 'must_draw' })).toBe('draw');
  });
  it('is Annuler CHOP after a CHOP while nothing is selected', () => {
    expect(primaryAction({ ...base, canCancelChop: true })).toBe('cancelChop');
  });
  it('becomes Défausser as soon as a card is selected, and back', () => {
    expect(primaryAction({ ...base, canCancelChop: true, selectedCount: 1 })).toBe('discard');
    expect(primaryAction({ ...base, canCancelChop: true, selectedCount: 2 })).toBe('discard');
    expect(primaryAction({ ...base, canCancelChop: true, selectedCount: 0 })).toBe('cancelChop');
  });
  it('is Défausser during a normal turn', () => {
    expect(primaryAction(base)).toBe('discard');
  });
  it('is null in any other phase', () => {
    expect(primaryAction({ ...base, phase: 'round_end' })).toBeNull();
  });
});

const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
const names = ['Amine', 'Sofia', 'Yacine'];
function mustDraw(): GameState {
  const base = startNewRound(performDrawing(createInitialGameState(config, names, { humans: 'all' })));
  const seat = base.players.findIndex(p => !p.isAI);
  const playing: GameState = {
    ...base,
    phase: 'playing',
    currentPlayerIndex: seat,
    turnState: { ...base.turnState!, playerId: base.players[seat].id, phase: 'playing', hasDrawn: true, isInitialDealTurn: false, drawSource: undefined, temporaryCombinations: [], actionsThisTurn: [] },
  };
  return discard(playing, playing.players[seat].hand[playing.players[seat].hand.length - 1].id);
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
const tick = () => new Promise(r => setTimeout(r, 20));
async function mount(state: GameState) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<GameScreen initialState={state} hotseat config={state.config} playerNames={state.players.map(p => p.name)} onBack={() => {}} />);
    await tick();
  });
  const ready = Array.from(host.querySelectorAll('button')).find(b => /prêt|C'est moi|Je suis/i.test(b.textContent ?? ''));
  if (ready) await act(async () => { ready.click(); await tick(); });
}
const text = (sel: string) => host!.querySelector(sel)?.textContent ?? '';
async function click(el: Element) { await act(async () => { (el as HTMLElement).click(); await tick(); }); }

describe('action bar after a CHOP', () => {
  it('Annuler CHOP replaces Défausser until a card is selected', async () => {
    await mount(mustDraw());
    const chop = Array.from(host!.querySelectorAll('[data-actions-left] button')).find(b => b.textContent?.includes('CHOP'));
    expect(chop).toBeTruthy();
    await click(chop!);
    expect(text('[data-actions-right]')).toContain('Annuler CHOP');
    expect(text('[data-actions-right]')).not.toContain('Défausser');
    expect(text('[data-actions-left]')).not.toContain('Annuler CHOP');

    const card = host!.querySelector('.hand-fan [data-card-id]')!;
    await click(card);
    expect(text('[data-actions-right]')).toContain('Défausser');
    expect(text('[data-actions-right]')).not.toContain('Annuler CHOP');

    await click(host!.querySelector('.hand-fan [data-card-id]')!);
    expect(text('[data-actions-right]')).toContain('Annuler CHOP');
  });

  it('the left zone wraps instead of scrolling', async () => {
    await mount(mustDraw());
    const left = host!.querySelector('[data-actions-left]')!;
    expect(left.className).toContain('flex-wrap');
    expect(left.className).not.toContain('overflow-x-auto');
  });
});
