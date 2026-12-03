// 1.4.1 ⓘ button: the help texts leave the action bar and go to an info
// panel (situation first, then details, then general tips).
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { situationHints } from '../ui/hints';
import GameInfo from '@/components/GameInfo';
import GameScreen from '@/components/GameScreen';
import { DEFAULT_CONFIG, type GameConfig, type GameState } from '../core/types';
import { createInitialGameState, discard, performDrawing, startNewRound } from '../core/engine';

const none = { chopMustOpen: false, chopCardPending: false, chopObligatoire: false, openingStatus: null, invalidSelection: false, canReport: false };

describe('situationHints', () => {
  it('is empty when nothing special happens', () => {
    expect(situationHints(none)).toEqual([]);
  });
  it('lists every help text, in order', () => {
    expect(situationHints({ chopMustOpen: true, chopCardPending: true, chopObligatoire: true, openingStatus: 'Il manque 12 points', invalidSelection: true, canReport: true })).toEqual([
      '✋ CHOP : vous devez ouvrir ou annuler',
      'La carte CHOP doit être jouée dans une combinaison',
      'CHOP obligatoire',
      'Il manque 12 points',
      'Sélection invalide',
      'Cliquez sur un nom adverse pour le signaler',
    ]);
  });
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  host = null;
  root = null;
});
const tick = () => new Promise(r => setTimeout(r, 20));
function render(el: React.ReactElement) {
  if (!host) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(el));
}
const button = () => host!.querySelector('[data-game-info]') as HTMLButtonElement;

describe('GameInfo', () => {
  it('opens a panel with the situation, the details and the tips', () => {
    render(<GameInfo situation={['CHOP obligatoire']} details={['Connecté en temps réel.']} />);
    expect(button().getAttribute('aria-label')).toBe('Infos et astuces');
    expect(host!.querySelector('[data-info-panel]')).toBeNull();
    act(() => button().click());
    const panel = host!.querySelector('[data-info-panel]')!;
    expect(panel.textContent).toContain('CHOP obligatoire');
    expect(panel.textContent).toContain('Connecté en temps réel.');
    expect(panel.textContent).toContain('Astuces');
    act(() => button().click());
    expect(host!.querySelector('[data-info-panel]')).toBeNull();
  });

  it('pulses on a new situation until it is opened', () => {
    render(<GameInfo situation={[]} />);
    expect(button().dataset.infoNew).toBe('false');
    render(<GameInfo situation={['CHOP obligatoire']} />);
    expect(button().dataset.infoNew).toBe('true');
    act(() => button().click());
    expect(button().dataset.infoNew).toBe('false');
    act(() => button().click());
    render(<GameInfo situation={['CHOP obligatoire']} />);
    expect(button().dataset.infoNew).toBe('false');
    render(<GameInfo situation={['Sélection invalide']} />);
    expect(button().dataset.infoNew).toBe('true');
  });
});

describe('solo screen', () => {
  const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
  function mustDraw(): GameState {
    const base = startNewRound(performDrawing(createInitialGameState(config, ['Amine', 'Sofia', 'Yacine'], { humans: 'all' })));
    const seat = base.players.findIndex(p => !p.isAI);
    const playing: GameState = {
      ...base, phase: 'playing', currentPlayerIndex: seat,
      turnState: { ...base.turnState!, playerId: base.players[seat].id, phase: 'playing', hasDrawn: true, isInitialDealTurn: false, drawSource: undefined, temporaryCombinations: [], actionsThisTurn: [] },
    };
    return discard(playing, playing.players[seat].hand[playing.players[seat].hand.length - 1].id);
  }

  it('shows the CHOP help in the ⓘ panel, not in the action bar', async () => {
    const state = mustDraw();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(<GameScreen initialState={state} hotseat config={state.config} playerNames={state.players.map(p => p.name)} onBack={() => {}} />);
      await tick();
    });
    const ready = Array.from(host.querySelectorAll('button')).find(b => /prêt|C'est moi|Je suis/i.test(b.textContent ?? ''));
    if (ready) await act(async () => { ready.click(); await tick(); });
    const chop = Array.from(host.querySelectorAll('[data-actions-left] button')).find(b => b.textContent?.includes('CHOP'))!;
    await act(async () => { (chop as HTMLElement).click(); await tick(); });
    expect(host.querySelector('[data-actions-left]')!.textContent).not.toContain('vous devez ouvrir');
    expect(host.querySelector('[data-actions-left] span')).toBeNull();
    await act(async () => { button().click(); await tick(); });
    expect(host.querySelector('[data-info-panel]')!.textContent).toContain('CHOP');
  });
});
