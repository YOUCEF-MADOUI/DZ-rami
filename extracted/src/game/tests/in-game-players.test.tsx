// 1.8.1: the players panel during a game — bubble on wide screens, 👥 button beside Menu on phones.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getAppChannel, setAppChannelFactory } from '../online/app-channel';
import type { OnlineChannel } from '../online/channel';
import { SocialProvider } from '../social/SocialProvider';
import PlayersPanel from '../../components/social/PlayersPanel';
import GamePlayersButton from '../../components/social/GamePlayersButton';
import GameSideColumn from '../../components/GameSideColumn';
import { EMPTY_SOCIAL, type SocialEntry, type SocialNotice, type SocialView } from '../online/social-types';

const ME = { id: 'p1', pseudo: 'Amine', tag: '1111', avatar: 0, acceptsInvites: true, push: { web: 0, fcm: 0 } };
const entry = (id: string, pseudo: string, friend: boolean, state: SocialEntry['state'] = 'online'): SocialEntry => ({ id, pseudo, tag: '2222', avatar: 3, state, friend, invitable: state !== 'offline' });
const VIEW: SocialView = {
  ...EMPTY_SOCIAL,
  me: ME,
  friends: [entry('p2', 'Karim', true, 'offline'), entry('p3', 'Lyes', true, 'solo')],
  online: [entry('p4', 'Nadia', false), entry('p5', 'Sami', false), entry('p6', 'Yani', false)],
};

class FakeChannel {
  view: SocialView = EMPTY_SOCIAL;
  sent: Record<string, unknown>[] = [];
  social = new Set<(n: SocialNotice) => void>();
  start() {}
  close() {}
  currentStatus() {
    return 'open';
  }
  onStatus() {
    return () => {};
  }
  onSocial(cb: (n: SocialNotice) => void) {
    this.social.add(cb);
    return () => this.social.delete(cb);
  }
  emit(notice: SocialNotice) {
    act(() => this.social.forEach((cb) => cb(notice)));
  }
  fail: ((body: Record<string, unknown>) => Error | null) = () => null;
  async request(body: Record<string, unknown>) {
    this.sent.push(body);
    const failure = this.fail(body);
    if (failure) throw failure;
    const extra = body.command === 'chatSend' ? { sent: { id: 'm9', from: 'p1', to: String(body.to), text: String(body.text), at: 9 } } : {};
    return { snapshot: {} as never, data: { ...this.view, ...extra } };
  }
}

let channel: FakeChannel;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
async function mount(el: React.ReactElement) {
  sessionStorage.clear();
  channel = new FakeChannel();
  channel.view = { ...VIEW, unread: [{ id: 'm1', from: 'p4', to: 'p1', text: 'salut', at: 1 }] } as SocialView;
  setAppChannelFactory(() => channel as unknown as OnlineChannel);
  getAppChannel();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<SocialProvider>{el}</SocialProvider>));
  await flush();
}
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const $ = (sel: string) => document.querySelector(sel);

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  setAppChannelFactory(null);
});

describe('players panel during a game (1.8.1)', () => {
  it('in a game the bubble shows on wide screens only, and starts folded', async () => {
    sessionStorage.setItem('dzr.panel', 'open');
    await mount(<PlayersPanel inGame />);
    const pill = $('[data-panel-pill]') as HTMLElement;
    expect(pill).not.toBeNull();
    expect(pill.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(pill.className).toContain('lg:flex');
    expect($('[data-players-panel]')).toBeNull();
  });

  it('outside a game the bubble shows on every screen', async () => {
    await mount(<PlayersPanel />);
    expect(($('[data-panel-pill]') as HTMLElement).className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('the 👥 button (phones) shows friends online and unread messages and opens the panel', async () => {
    let opened = 0;
    await mount(<GamePlayersButton onOpen={() => { opened++; }} />);
    const button = $('[data-side-players]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    expect(button.className).toContain('lg:hidden');
    expect(button.textContent).toContain('👥');
    expect($('[data-side-players-friends]')?.textContent).toBe('1');
    act(() => button.click());
    expect(opened).toBe(1);
  });

  it('the side column puts the 👥 button right after Menu', async () => {
    await mount(<GameSideColumn onMenu={() => {}} onStats={() => {}} suite={71} players={<GamePlayersButton onOpen={() => {}} />} />);
    const buttons = [...document.querySelectorAll('[data-game-side] > button')];
    expect(buttons[0].hasAttribute('data-side-menu')).toBe(true);
    expect(buttons[1].hasAttribute('data-side-players')).toBe(true);
  });
});
