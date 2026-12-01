// 1.4.0 bottom row: CHOP (and every contextual action) on the left of the
// hand, Piocher / Défausser on the right. Same buttons, same conditions.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DEFAULT_CONFIG, type GameConfig, type GameState } from '../core/types';
import { createInitialGameState, discard, performDrawing, startNewRound } from '../core/engine';
import GameScreen from '@/components/GameScreen';

const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
const names = ['Amine', 'Sofia', 'Yacine'];

function dealtHotseatGame(): GameState {
  const base = startNewRound(performDrawing(createInitialGameState(config, names, { humans: 'all' })));
  const seat = base.players.findIndex(p => !p.isAI);
  return {
    ...base,
    phase: 'playing',
    currentPlayerIndex: seat,
    turnState: { ...base.turnState!, playerId: base.players[seat].id, phase: 'playing', hasDrawn: true, isInitialDealTurn: false, drawSource: undefined, temporaryCombinations: [], actionsThisTurn: [] },
  };
}
/** Next seat at must_draw, with a CHOP window on the discard just played. */
function mustDraw(): GameState {
  const base = dealtHotseatGame();
  return discard(base, base.players[0].hand[base.players[0].hand.length - 1].id);
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
async function mount(state: GameState, hotseat = true) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<GameScreen initialState={state} hotseat={hotseat} config={state.config} playerNames={state.players.map(p => p.name)} onBack={() => {}} />);
    await new Promise(r => setTimeout(r, 20));
  });
  // Pass-and-play gate: the player holding the device confirms.
  const ready = Array.from(host.querySelectorAll('button')).find(b => /prêt|C'est moi|Je suis/i.test(b.textContent ?? ''));
  if (ready) await act(async () => { ready.click(); await new Promise(r => setTimeout(r, 20)); });
  return host;
}
const labels = (sel: string) => Array.from(host!.querySelectorAll(`${sel} button`)).map(b => (b.textContent ?? '').trim());
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('bottom row', () => {
  it('Piocher is on the right of the hand, CHOP on the left', async () => {
    await mount(mustDraw());
    const left = host!.querySelector('[data-actions-left]')!;
    const right = host!.querySelector('[data-actions-right]')!;
    const fan = host!.querySelector('.hand-fan')!;
    expect(labels('[data-actions-right]').some(l => l.includes('Piocher'))).toBe(true);
    expect(labels('[data-actions-left]').some(l => l.includes('Piocher'))).toBe(false);
    if (labels('[data-actions-left]').some(l => l.includes('CHOP'))) expect(labels('[data-actions-right]').some(l => l.includes('CHOP'))).toBe(false);
    expect(follows(left, fan)).toBe(true);
    expect(follows(fan, right)).toBe(true);
  });

  it('Défausser takes the place of Piocher on the right', async () => {
    await mount(dealtHotseatGame());
    expect(labels('[data-actions-right]').some(l => l.includes('Défausser'))).toBe(true);
    expect(labels('[data-actions-left]').some(l => l.includes('Défausser'))).toBe(false);
  });

  it('contextual actions go to the left stack', async () => {
    await mount(dealtHotseatGame());
    const firstCard = host!.querySelector('[data-card-id] .card, [data-card-id]') as HTMLElement;
    await act(async () => { firstCard.click(); await new Promise(r => setTimeout(r, 10)); });
    const right = labels('[data-actions-right]');
    expect(right.every(l => /Piocher|Défausser/.test(l))).toBe(true);
    expect(labels('[data-actions-left]').some(l => l === '✕')).toBe(true);
  });

  it('the stock count stays visible in the discard band', async () => {
    await mount(dealtHotseatGame());
    expect(host!.querySelector('[data-discard-hub]')?.textContent).toMatch(/Pioche · \d+/);
  });
});
