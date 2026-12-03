// 1.5.0: the table shows the absent-player countdown, the robot stand-in, and
// lets the absent player take his seat back.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OnlineAction, RoomView } from '@/game/online/protocol';
import OnlineGameScreen from '@/components/online/OnlineGameScreen';
import { roomWithTable } from './online-room-fixture';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
function mount(room: RoomView, send: (a: OnlineAction) => Promise<boolean> = async () => true) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(<OnlineGameScreen room={room} disabled={false} send={send} onBack={() => {}} onLeave={() => {}} onClaimHost={() => {}} />);
  });
}


describe('absent player at the online table', () => {
  it('shows ⏳ m:ss on the absent player\'s seat', () => {
    const room = roomWithTable();
    const amine = room.members[1];
    mount({ ...room, absentMinutes: 2, absent: { playerId: amine.playerId, leftMs: 90_000 } });
    const seat = Array.from(host!.querySelectorAll('.seat-panel')).find(s => s.textContent?.includes('Amine'))!;
    expect(seat.querySelector('[data-absent-countdown]')?.textContent).toBe('⏳ 1:30');
  });

  it('shows the robot standing in', () => {
    const room = roomWithTable();
    room.members[1] = { ...room.members[1], standIn: true };
    mount(room);
    const seat = Array.from(host!.querySelectorAll('.seat-panel')).find(s => s.textContent?.includes('Amine'))!;
    expect(seat.textContent).toContain('🤖 remplace Amine');
  });

  it('warns the viewer whose own time runs, and lets a replaced player resume', async () => {
    const room = roomWithTable();
    mount({ ...room, absentMinutes: 2, absent: { playerId: room.viewerId, leftMs: 45_000 } });
    expect(host!.querySelector('[data-my-absent]')?.textContent).toContain('0:45');
    act(() => root!.unmount());
    host!.remove();
    const send = vi.fn(async () => true);
    const replaced = roomWithTable();
    replaced.members[0] = { ...replaced.members[0], standIn: true };
    mount(replaced, send);
    const resume = host!.querySelector('[data-resume]') as HTMLButtonElement;
    expect(resume.textContent).toContain('Reprendre ma place');
    await act(async () => resume.click());
    expect(send).toHaveBeenCalledWith({ type: 'resume' });
  });
});
