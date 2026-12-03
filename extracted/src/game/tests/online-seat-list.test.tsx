// 1.5.0 waiting room: the host fills free seats with robots of a chosen difficulty.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import SeatList, { type SeatRoom } from '@/components/online/SeatList';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
const room: SeatRoom = {
  capacity: 4,
  hostPlayerId: 'player-0',
  members: [
    { playerId: 'player-0', name: 'Ali', ready: true, connected: true, seat: 'Sud' },
    { playerId: 'player-2', name: 'Robot 3', ready: true, connected: true, seat: 'Nord', bot: { difficulty: 'hard' } },
  ],
};
async function mount(isHost: boolean, onAddBot = vi.fn(), onRemoveBot = vi.fn()) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root!.render(<SeatList room={room} isHost={isHost} disabled={false} onAddBot={onAddBot} onRemoveBot={onRemoveBot} />); });
  return { onAddBot, onRemoveBot };
}
const seat = (i: number) => host!.querySelector(`[data-seat-slot="${i}"]`)!;

describe('SeatList', () => {
  it('shows robots with their difficulty', async () => {
    await mount(false);
    expect(seat(2).textContent).toContain('🤖');
    expect(seat(2).textContent).toContain('Robot 3');
    expect(seat(2).textContent).toContain('Difficile');
  });

  it('lets the host add a robot on a free seat with the chosen difficulty, and remove one', async () => {
    const { onAddBot, onRemoveBot } = await mount(true);
    const select = seat(1).querySelector('select') as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.textContent)).toEqual(['Facile', 'Moyen', 'Difficile']);
    expect(select.value).toBe('normal');
    act(() => {
      select.value = 'easy';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const add = Array.from(seat(1).querySelectorAll('button')).find(b => b.textContent?.includes('+ Robot'))!;
    act(() => add.click());
    expect(onAddBot).toHaveBeenCalledWith(1, 'easy');
    expect(seat(0).querySelector('button')).toBeNull(); // a human seat has no robot control
    const remove = Array.from(seat(2).querySelectorAll('button')).find(b => b.textContent?.includes('Retirer'))!;
    act(() => remove.click());
    expect(onRemoveBot).toHaveBeenCalledWith(2);
  });

  it('shows no robot controls to the other players', async () => {
    await mount(false);
    expect(host!.querySelector('[data-add-bot]')).toBeNull();
    expect(Array.from(host!.querySelectorAll('button')).some(b => b.textContent?.includes('Retirer'))).toBe(false);
  });
});
