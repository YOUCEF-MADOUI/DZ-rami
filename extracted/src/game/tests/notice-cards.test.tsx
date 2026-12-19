// 1.8.4: cards and sounds for messages, friend requests, invitations, hands asked and votes.
import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getAppChannel, setAppChannelFactory } from '../online/app-channel';
import type { OnlineChannel } from '../online/channel';
import type { RoomView } from '../online/protocol';
import { EMPTY_SOCIAL, type SocialNotice, type SocialView } from '../online/social-types';
import { SocialProvider } from '../social/SocialProvider';
import { __setAudioForTests, setSoundOn } from '../audio/sounds';
import { __resetAlerts } from '../audio/alerts';
import SocialOverlay from '@/components/social/SocialOverlay';
import PlayersPanel from '@/components/social/PlayersPanel';
import OnlineGameScreen from '@/components/online/OnlineGameScreen';
import { DEFAULT_CONFIG } from '../core/types';
import { roomWithTable } from './online-room-fixture';

const ME = { id: 'p1', pseudo: 'Amine', tag: '1111', avatar: 0, acceptsInvites: true, push: { web: 0, fcm: 0 } };
const FROM = { from: 'Karim', fromId: 'p2', fromTag: '2222', fromAvatar: 3 };
let view: SocialView;
let sent: Record<string, unknown>[];
let listeners: Set<(n: SocialNotice) => void>;
let played: string[];
let root: Root | null = null;
let host: HTMLDivElement;

const flush = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
async function mount(ui: React.ReactNode) {
  const channel = {
    start() {}, close() {}, currentStatus: () => 'open', onStatus: () => () => {},
    onSocial: (cb: (n: SocialNotice) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
    request: async (body: Record<string, unknown>) => { sent.push(body); return { snapshot: {}, data: { ...view } }; },
  };
  setAppChannelFactory(() => channel as unknown as OnlineChannel);
  getAppChannel();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<SocialProvider>{ui}</SocialProvider>));
  await flush();
}
const receive = async (notice: SocialNotice) => { act(() => listeners.forEach((cb) => cb(notice))); await flush(); };
const chat = (id: string, text: string): SocialNotice => ({ kind: 'chat', ...FROM, message: { id, from: 'p2', to: 'p1', text, at: 1 } });
const cards = () => [...document.querySelectorAll('[data-social-toast]')];
const click = (selector: string) => act(async () => (document.querySelector(selector) as HTMLButtonElement).click());

beforeEach(() => {
  view = { ...EMPTY_SOCIAL, me: ME };
  sent = []; listeners = new Set(); played = [];
  __resetAlerts();
  setSoundOn(true);
  __setAudioForTests((name) => played.push(name));
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null;
  __setAudioForTests(null); setAppChannelFactory(null); setSoundOn(true);
  vi.useRealTimers();
});

describe('messages', () => {
  it('a message shows who wrote and what, with one sound; a second one joins the same card', async () => {
    await mount(<SocialOverlay onJoin={() => {}} />);
    await receive(chat('m1', 'Salut !'));
    await receive(chat('m2', 'Tu joues ?'));
    expect(cards()).toHaveLength(1);
    expect(cards()[0].textContent).toContain('Karim · 2 messages');
    expect(cards()[0].textContent).toContain('Tu joues ?');
    expect(played).toEqual(['message']);
  });

  it('messages received while away are announced once, even if the server repeats them', async () => {
    view = { ...view, unread: [{ id: 'm1', from: 'p2', to: 'p1', text: 'Hier soir', at: 1 }], senders: [{ id: 'p2', pseudo: 'Karim', tag: '2222', avatar: 3 }] };
    await mount(<SocialOverlay onJoin={() => {}} />);
    expect(cards()[0].textContent).toContain('Karim');
    await click('[aria-label="Fermer la notification"]');
    await receive({ kind: 'friendAccepted', from: 'Lyes' }); // refreshes the view
    expect(cards().map((c) => c.getAttribute('data-kind'))).toEqual(['info']);
  });

  it('« Répondre » opens the conversation', async () => {
    const onReply = vi.fn();
    await mount(<><PlayersPanel expanded onExpandedChange={() => {}} /><SocialOverlay onJoin={() => {}} onReply={onReply} /></>);
    await receive(chat('m1', 'Salut !'));
    await click('[data-notice-reply]');
    await flush();
    expect(onReply).toHaveBeenCalled();
    expect(cards()).toHaveLength(0);
    expect(document.querySelector('[data-tab="messages"]')!.getAttribute('aria-selected')).toBe('true');
    expect(sent).toContainEqual({ command: 'chatRead', ids: ['m1'] });
  });

  it('sound switched off: the card only', async () => {
    setSoundOn(false);
    await mount(<SocialOverlay onJoin={() => {}} />);
    await receive(chat('m1', 'Salut !'));
    expect(cards()).toHaveLength(1);
    expect(played).toEqual([]);
  });
});

describe('friends and invitations', () => {
  it('a friend request is answered from the card', async () => {
    await mount(<SocialOverlay onJoin={() => {}} />);
    await receive({ kind: 'friendRequest', ...FROM });
    expect(cards()[0].textContent).toContain("Karim veut t'ajouter en ami.");
    expect(played).toEqual(['friend']);
    await click('[data-notice-accept]');
    await flush();
    expect(sent).toContainEqual({ command: 'friendAnswer', id: 'p2', accept: true });
    expect(cards()[0].textContent).toContain('Karim est maintenant ton ami.');
  });

  it('pending requests show on the folded panel', async () => {
    view = { ...view, requestsIn: [{ id: 'p2', pseudo: 'Karim', tag: '2222' }] };
    await mount(<PlayersPanel expanded={false} />);
    expect(document.querySelector('[data-count-requests]')!.textContent).toContain('1');
  });

  it('an invitation rings twice, and stops once answered', async () => {
    vi.useFakeTimers();
    view = { ...view, invites: [{ id: 'i1', from: 'Karim', fromTag: '2222', roomName: 'T', expiresIn: 300000, config: DEFAULT_CONFIG, count: 1, capacity: 4 }] };
    await mount(<SocialOverlay onJoin={() => {}} />);
    expect(played).toEqual(['invite']);
    act(() => { vi.advanceTimersByTime(4100); });
    expect(played).toEqual(['invite', 'invite']);
    act(() => { vi.advanceTimersByTime(20000); });
    expect(played).toHaveLength(2);
  });
});

describe('at the table', () => {
  const send = vi.fn(async () => true);
  const screen = (room: RoomView) => (
    <>
      <OnlineGameScreen room={room} disabled={false} send={send} onBack={() => {}} onLeave={() => {}} onClaimHost={() => {}} />
      <SocialOverlay onJoin={() => {}} />
    </>
  );
  const rerender = async (room: RoomView) => { act(() => root!.render(<SocialProvider>{screen(room)}</SocialProvider>)); await flush(); };
  const watcher = (patch: Partial<RoomView>): RoomView => {
    const room = roomWithTable();
    return { ...room, viewerRole: 'spectator', viewerId: '', ...patch, game: { ...room.game!, viewerId: '', localHand: [] } } as RoomView;
  };

  it('a request to see the hand and a vote share one stack, each with its sound', async () => {
    await mount(screen(roomWithTable()));
    await rerender({ ...roomWithTable(), handRequests: [{ id: 's1', name: 'Walid' }] });
    const vote = { id: 'v1', accuserId: 'player-1', accusedId: 'player-2', fault: 'playable_discard' as const, yes: 1, no: 0, voters: 3, leftMs: 30_000, canVote: true };
    await rerender({ ...roomWithTable(), handRequests: [{ id: 's1', name: 'Walid' }], faultVote: vote });
    const stack = document.getElementById('notice-stack')!;
    expect(stack.querySelector('[data-hand-request]')).not.toBeNull();
    expect(stack.querySelector('[data-fault-vote]')).not.toBeNull();
    expect(played.filter((n) => n === 'alert' || n === 'vote')).toEqual(['alert', 'vote']);
  });

  it('the spectator asks from the seat of the player, then is told the answer', async () => {
    await mount(screen(watcher({})));
    await click('[data-seat-ask-hand="player-1"]');
    expect(send).toHaveBeenLastCalledWith({ type: 'askHand', playerId: 'player-1' });
    await rerender(watcher({ handView: { playerId: 'player-1', status: 'asked' } }));
    expect(document.querySelector('[data-seat-ask-hand="player-1"]')).toBeNull();
    await rerender(watcher({ handView: { playerId: 'player-1', status: 'refused' } }));
    expect(cards()[0].textContent).toContain('Amine ne montre pas sa main.');
    expect(played).toContain('soft');
  });
});

it('every sound has its file', () => {
  const files = readdirSync('public/sounds');
  for (const name of ['message', 'friend', 'invite', 'alert', 'vote', 'soft']) expect(files).toContain(`${name}.wav`);
});
