// 1.8.0: invite from the lobby, see the table's rules before accepting, « + » next to a player at the table.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getAppChannel, setAppChannelFactory } from '../online/app-channel';
import type { OnlineChannel } from '../online/channel';
import { SocialProvider } from '../social/SocialProvider';
import InviteList from '../../components/online/InviteList';
import SeatAddFriend from '../../components/social/SeatAddFriend';
import SocialOverlay from '../../components/social/SocialOverlay';
import { DEFAULT_CONFIG } from '../core/types';
import { EMPTY_SOCIAL, type SocialEntry, type SocialView } from '../online/social-types';

const ME = { id: 'p1', pseudo: 'Amine', tag: '1111', avatar: 0, acceptsInvites: true, push: { web: 0, fcm: 0 } };
const entry = (id: string, pseudo: string, friend: boolean, state: SocialEntry['state'] = 'online'): SocialEntry => ({ id, pseudo, tag: '2222', avatar: 1, state, friend, invitable: state !== 'offline' && state !== 'game' });
const VIEW: SocialView = {
  ...EMPTY_SOCIAL,
  me: ME,
  friends: [entry('p2', 'Karim', true), entry('p3', 'Lyes', true, 'offline')],
  online: [entry('p4', 'Nadia', false), entry('p2', 'Karim', true), entry('p5', 'Sami', false, 'game')],
};

class FakeChannel {
  view: SocialView = EMPTY_SOCIAL;
  sent: Record<string, unknown>[] = [];
  start() {}
  close() {}
  currentStatus() {
    return 'open';
  }
  onStatus() {
    return () => {};
  }
  onSocial() {
    return () => {};
  }
  async request(body: Record<string, unknown>) {
    this.sent.push(body);
    return { snapshot: {} as never, data: this.view };
  }
}

let channel: FakeChannel;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
async function mount(ui: React.ReactNode, view: SocialView = VIEW) {
  channel = new FakeChannel();
  channel.view = view;
  setAppChannelFactory(() => channel as unknown as OnlineChannel);
  getAppChannel();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<SocialProvider>{ui}</SocialProvider>));
  await flush();
}
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const $ = (sel: string) => document.querySelector(sel);
const click = async (el: Element | null) => {
  expect(el).not.toBeNull();
  act(() => (el as HTMLElement).click());
  await flush();
};

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  setAppChannelFactory(null);
});

describe('table invitations (1.8.0)', () => {
  it('the lobby lists friends online first, then strangers, and invites', async () => {
    await mount(<InviteList />);
    const names = [...document.querySelectorAll('[data-invite-row]')].map((r) => r.getAttribute('data-invite-row'));
    expect(names).toEqual(['Karim', 'Nadia']);
    expect($('[data-invite-list]')?.textContent).toContain('Inviter des joueurs');
    await click($('[data-invite-row="Nadia"] [data-invite]'));
    expect(channel.sent).toContainEqual({ command: 'invite', id: 'p4' });
    expect($('[data-invite-row="Nadia"] [data-invite]')?.textContent).toBe('Invité ✓');
  });

  it('players already at the table are not offered', async () => {
    await mount(<InviteList exclude={['p4']} />);
    const names = [...document.querySelectorAll('[data-invite-row]')].map((r) => r.getAttribute('data-invite-row'));
    expect(names).toEqual(['Karim']);
  });

  it('the invitation shows mode, seats and rules before accepting', async () => {
    const config = { ...DEFAULT_CONFIG, variant: 'teams' as const, playerCount: 4 as const, mode: 'serre' as const };
    await mount(<SocialOverlay onJoin={() => {}} />, {
      ...VIEW,
      invites: [{ id: 'i1', from: 'Karim', fromTag: '2222', roomName: 'Table de Karim', expiresIn: 60000, config, count: 1, capacity: 4 }],
    });
    const dialog = $('[data-invite-dialog]')?.textContent ?? '';
    expect(dialog).toContain('Karim#2222');
    expect(dialog).toContain('2 contre 2');
    expect(dialog).toContain('Rami serré');
    expect(dialog).toContain('1/4');
    expect($('[data-invite-dialog] [data-room-rules-summary]')).not.toBeNull();
    expect($('[data-accept-invite]')?.textContent).toBe('Rejoindre');
  });

  it('« + » at the table: a stranger has it, a friend, a bot or me not', async () => {
    await mount(
      <>
        <SeatAddFriend profileId="p4" name="Nadia" />
        <SeatAddFriend profileId="p2" name="Karim" />
        <SeatAddFriend name="Robot" />
        <SeatAddFriend profileId="p1" name="Amine" />
      </>,
    );
    expect(document.querySelectorAll('[data-add-friend-seat]')).toHaveLength(1);
    await click($('[data-add-friend-seat]'));
    expect(channel.sent).toContainEqual({ command: 'friendRequestId', id: 'p4' });
  });

  it('« + » is gone once the request is sent', async () => {
    await mount(<SeatAddFriend profileId="p4" name="Nadia" />, { ...VIEW, requestsOut: [{ id: 'p4', pseudo: 'Nadia', tag: '2222' }] });
    expect($('[data-add-friend-seat]')).toBeNull();
  });
});
