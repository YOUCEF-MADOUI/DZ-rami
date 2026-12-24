// 1.8.6: option « Voir les cartes de la défausse ».
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import DiscardSpread from '@/components/DiscardSpread';
import GameRulesFields from '@/components/rules/GameRulesFields';
import { DEFAULT_CONFIG, type GameConfig } from '../core/types';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';
import { projectPlayerView, projectSpectatorView } from '../core/public-view';

let root: Root | null = null, host: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); host?.remove(); root = null; });
function mount(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(el));
}
function state(config: Partial<GameConfig>) {
  const s = startNewRound(performDrawing(createInitialGameState({ ...DEFAULT_CONFIG, ...config }, ['A', 'B', 'C', 'D'])));
  return { ...s, discardPile: s.deck.slice(0, 4), deck: s.deck.slice(4) };
}

describe('hidden discard', () => {
  it('sends every card by default, only the last one when off', () => {
    const open = state({});
    expect(projectPlayerView(open, open.players[0].id).discardPile.every(Boolean)).toBe(true);
    const closed = state({ defausseVisible: false });
    for (const view of [projectPlayerView(closed, closed.players[1].id), projectSpectatorView(closed)]) {
      expect(view.discardPile.slice(0, 3)).toEqual([null, null, null]);
      expect(view.discardPile[3]?.id).toBe(closed.discardPile[3].id);
    }
  });

  it('shows the last card and the count, never opens, still lets CHOP', () => {
    const inspect = vi.fn(), chop = vi.fn(), cards = state({}).discardPile;
    const el = (canChop: boolean) => <DiscardSpread cards={cards} faceDown={false} canChop={canChop} onChop={chop} onInspect={inspect} closed />;
    mount(el(false));
    expect(host.querySelectorAll('.discard-spread-card')).toHaveLength(1);
    expect(host.querySelector('[data-discard-count]')!.textContent).toBe('4 cartes');
    const press = () => act(() => { host.querySelectorAll<HTMLElement>('button, .discard-spread-card *').forEach(b => b.dispatchEvent(new MouseEvent('click', { bubbles: true }))); });
    press();
    expect(inspect).not.toHaveBeenCalled();
    expect(chop).not.toHaveBeenCalled();
    act(() => root!.render(el(true)));
    press();
    expect(chop).toHaveBeenCalled();
    expect(inspect).not.toHaveBeenCalled();
  });

  it('is a setting, on by default', () => {
    const onConfig = vi.fn();
    mount(<GameRulesFields config={DEFAULT_CONFIG} onChange={() => {}} onConfig={onConfig} />);
    const row = [...host.querySelectorAll('[data-setting="defausseVisible"]')][0];
    expect(row.textContent).toContain('Voir les cartes de la défausse');
    act(() => (row.querySelector('button') as HTMLButtonElement).click());
    expect(onConfig.mock.calls[0][0].defausseVisible).toBe(false);
  });
});
