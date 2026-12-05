// 1.6.0: after a rami the players keep their hand on screen and can still report.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OnlineAction, RoomView } from '@/game/online/protocol';
import OnlineGameScreen from '@/components/online/OnlineGameScreen';
import { roundEndRoom } from './online-room-fixture';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
function mount(room: RoomView, send: (a: OnlineAction) => Promise<boolean>) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(<OnlineGameScreen room={room} disabled={false} send={send} onBack={() => {}} onLeave={() => {}} onClaimHost={() => {}} />);
  });
}

describe('online round end', () => {
  it('online: at round end the hand stays visible and Signaler is offered', () => {
    const room = roundEndRoom();
    const send = vi.fn(async () => true);
    mount(room, send);
    const hand = host!.querySelector('[data-local-hand-panel]');
    expect(hand?.querySelectorAll('[data-card-id]').length).toBe(room.game!.localHand.length);
    const amine = Array.from(host!.querySelectorAll<HTMLButtonElement>('.seat-player-name')).find(b => b.textContent?.includes('Amine'))!;
    act(() => amine.click());
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.includes('Confirmer le signalement'))!;
    expect(confirm.disabled).toBe(false);
    act(() => confirm.click());
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'report', accusedId: room.members[1].playerId }));
  });
});

describe('online ready for the next round (1.6.0)', () => {
  it('the bar lists who is awaited', () => {
    const room = roundEndRoom();
    const send = vi.fn(async () => true);
    mount({ ...room, nextRound: { readyIds: [room.members[1].playerId], waiting: ['Yacine', 'Karim'], meReady: false } }, send);
    expect(host!.querySelector('[data-waiting-next]')?.textContent).toContain('En attente de : Yacine, Karim');
    const ready = host!.querySelector<HTMLButtonElement>('[data-ready-next]')!;
    expect(ready.textContent).toContain('Prêt pour la manche suivante');
    expect(Array.from(host!.querySelectorAll('button')).some(b => b.textContent?.includes('Manche Suivante'))).toBe(false);
    act(() => ready.click());
    expect(send).toHaveBeenCalledWith({ type: 'readyNext' });
  });

  it('the button is disabled once pressed', () => {
    const room = roundEndRoom();
    mount({ ...room, nextRound: { readyIds: [room.viewerId], waiting: ['Karim'], meReady: true } }, vi.fn(async () => true));
    expect(host!.querySelector<HTMLButtonElement>('[data-ready-next]')!.disabled).toBe(true);
  });
});
