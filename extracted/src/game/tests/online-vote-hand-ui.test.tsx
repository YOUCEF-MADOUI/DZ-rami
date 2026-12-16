// 1.8.3: vote card, sharing of a hand with a spectator, Android layout.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OnlineAction, RoomView } from '@/game/online/protocol';
import OnlineGameScreen from '@/components/online/OnlineGameScreen';
import { roomWithTable } from './online-room-fixture';

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); host?.remove(); root = null; });
function mount(room: RoomView) {
  const send = vi.fn(async (_: OnlineAction) => true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<OnlineGameScreen room={room} disabled={false} send={send} onBack={() => {}} onLeave={() => {}} onClaimHost={() => {}} />));
  return send;
}
const click = (selector: string) => act(async () => (host.querySelector(selector) as HTMLButtonElement).click());

describe('vote on a fault', () => {
  const vote = { id: 'v1', accuserId: 'player-1', accusedId: 'player-2', fault: 'playable_discard' as const, yes: 1, no: 0, voters: 3, leftMs: 30_000, canVote: true };
  it('shows who accuses whom and sends Oui or Non', async () => {
    const send = mount({ ...roomWithTable(), faultDecision: 'vote', faultVote: vote });
    const card = host.querySelector('[data-fault-vote]')!;
    expect(card.textContent).toContain('Amine signale une faute de Karim');
    expect(card.textContent).toContain('1 / 3 votes');
    await click('[data-vote-yes]');
    expect(send).toHaveBeenLastCalledWith({ type: 'voteFault', voteId: 'v1', yes: true });
    await click('[data-vote-no]');
    expect(send).toHaveBeenLastCalledWith({ type: 'voteFault', voteId: 'v1', yes: false });
  });
  it('no button once voted; then the result', () => {
    mount({ ...roomWithTable(), faultVote: { ...vote, canVote: false, voted: false } });
    expect(host.querySelector('[data-vote-yes]')).toBeNull();
    expect(host.textContent).toContain('Tu as voté Non');
    act(() => root!.unmount()); host.remove();
    mount({ ...roomWithTable(), faultResult: { id: 'v1', text: 'Faute refusée par le vote', confirmed: false, yes: 1, no: 2 } });
    expect(host.querySelector('[data-fault-result]')?.textContent).toContain('Oui : 1 · Non : 2');
  });
});

describe('hand shown to a spectator', () => {
  const watcher = (patch: Partial<RoomView>, hand = false): RoomView => {
    const room = roomWithTable();
    return { ...room, viewerRole: 'spectator', viewerId: '', ...patch, game: { ...room.game!, ...(hand ? {} : { viewerId: '', localHand: [] }) } } as RoomView;
  };
  it('a spectator asks a player', async () => {
    const send = mount(watcher({}));
    expect(host.querySelector('[data-local-hand-panel]')).toBeNull();
    await click('[data-ask-hand="player-1"]');
    expect(send).toHaveBeenCalledWith({ type: 'askHand', playerId: 'player-1' });
  });
  it('once accepted he sees the hand, with no way to play', () => {
    mount(watcher({ handView: { playerId: 'player-0', status: 'granted' } }, true));
    expect(host.querySelector('[data-local-hand-panel]')).not.toBeNull();
    expect(host.textContent).toContain('Tu vois la main de Yacine');
    expect(host.querySelector('[data-actions-right]')?.textContent).toBe('');
  });
  it('the player accepts, refuses or stops', async () => {
    const send = mount({ ...roomWithTable(), handRequests: [{ id: 's1', name: 'Walid' }], handViewers: [{ id: 's2', name: 'Samir' }] });
    await click('[data-hand-accept]');
    expect(send).toHaveBeenLastCalledWith({ type: 'answerHand', spectatorId: 's1', accept: true });
    await click('[data-hand-refuse]');
    expect(send).toHaveBeenLastCalledWith({ type: 'answerHand', spectatorId: 's1', accept: false });
    await click('[data-hand-stop]');
    expect(send).toHaveBeenLastCalledWith({ type: 'stopHand', spectatorId: 's2' });
  });
  it('the rest of the table is told', () => {
    mount({ ...roomWithTable(), spectators: [{ name: 'Walid', connected: true, watching: 'player-1' }] });
    expect(host.querySelector('[data-hand-public]')?.textContent).toContain('Walid regarde la main de Amine');
  });
});

describe('Android layout', () => {
  const css = readFileSync('src/app/globals.css', 'utf8');
  it('full-screen panels stay clear of the status bar; card backs are hidden in the app only', () => {
    expect(css).toMatch(/\.safe-panel \{[^}]*safe-area-inset-top/);
    expect(readFileSync('src/components/social/PlayersPanel.tsx', 'utf8')).toContain('safe-panel fixed inset-0');
    expect(css).toMatch(/\[data-native\] \.arena-stage \.seat-panel \.opponent-hand \{ display:none; \}/);
  });
});
