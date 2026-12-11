import { describe, it, expect, afterEach, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../core/types';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getAppChannel, setAppChannelFactory } from '../online/app-channel';
import type { OnlineChannel } from '../online/channel';
import { SocialProvider } from '../social/SocialProvider';
import PseudoGate from '../../components/social/PseudoGate';
import PlayersScreen from '../../components/social/PlayersScreen';
import SocialOverlay from '../../components/social/SocialOverlay';
import type { SocialNotice, SocialView } from '../online/social-types';

const EMPTY: SocialView = { me: null, friends: [], online: [], requestsIn: [], requestsOut: [], invites: [], unread: [], blocked: [] };
const ME = { id: 'p1', pseudo: 'Amine', tag: '1111', avatar: 0, acceptsInvites: true, push: { web: 0, fcm: 0 } };

class FakeChannel {
  view: SocialView = EMPTY;
  sent: Record<string, unknown>[] = [];
  social = new Set<(n: SocialNotice) => void>();
  answer: (body: Record<string, unknown>) => unknown = () => ({});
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
  async request(body: Record<string, unknown>) {
    this.sent.push(body);
    const extra = this.answer(body);
    if (extra instanceof Error) throw extra;
    return { snapshot: {} as never, data: { ...this.view, ...(extra as object) } };
  }
}

let channel: FakeChannel;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
function mount(ui: React.ReactNode, view: SocialView) {
  channel = new FakeChannel();
  channel.view = view;
  setAppChannelFactory(() => channel as unknown as OnlineChannel);
  getAppChannel(); // the app opens the channel (online gate, counters)
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<SocialProvider>{ui}</SocialProvider>));
}
function cleanup() {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
}
const fireEvent = {
  click: (el: Element) => act(() => (el as HTMLElement).click()),
  change: (el: Element, { target }: { target: { value: string } }) =>
    act(() => {
      const input = el as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, target.value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }),
};
const byText = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;
const screen = {
  getByText: byText,
  getByLabelText: (re: RegExp) => {
    const label = [...document.querySelectorAll('label')].find((l) => re.test(l.textContent ?? ''))!;
    return document.getElementById(label.htmlFor)!;
  },
  getByRole: (role: string) => document.querySelector(`[role="${role}"]`)!,
};
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

afterEach(() => {
  cleanup();
  setAppChannelFactory(null);
});

describe('social provider (1.7.0)', () => {
  it('never opens the connection itself, and follows it once the app opens it', async () => {
    channel = new FakeChannel();
    channel.view = { ...EMPTY, me: ME };
    let created = 0;
    setAppChannelFactory(() => { created++; return channel as unknown as OnlineChannel; });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<SocialProvider><PseudoGate /></SocialProvider>));
    await flush();
    expect(created).toBe(0);
    act(() => { getAppChannel(); });
    await flush();
    expect(channel.sent).toEqual([{ command: 'social' }]);
  });
});

describe('pseudo gate (1.7.0)', () => {
  it('blocks the app until a pseudo is accepted, showing the server refusal', async () => {
    mount(<PseudoGate />, EMPTY);
    await flush();
    expect(document.querySelector('[data-pseudo-gate]')).not.toBeNull();
    channel.answer = (b) => (b.command === 'setPseudo' && b.pseudo === 'Pris' ? new Error('Ce pseudo est déjà pris.') : {});
    fireEvent.change(document.getElementById('tag-input')!, { target: { value: '1111' } });
    fireEvent.change(screen.getByLabelText(/Ton nom/), { target: { value: 'Pris' } });
    fireEvent.click(screen.getByText('Valider'));
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('Ce pseudo est déjà pris.');
    channel.answer = () => ({ me: { ...ME, pseudo: 'Amine' } });
    fireEvent.change(screen.getByLabelText(/Ton nom/), { target: { value: 'Amine' } });
    fireEvent.click(screen.getByText('Valider'));
    await flush();
    expect(document.querySelector('[data-pseudo-gate]')).toBeNull();
    expect(channel.sent).toContainEqual({ command: 'setPseudo', pseudo: 'Amine', tag: '1111' });
  });

  it('stays hidden when the player already has a pseudo', async () => {
    mount(<PseudoGate />, { ...EMPTY, me: ME });
    await flush();
    expect(document.querySelector('[data-pseudo-gate]')).toBeNull();
  });
});

describe('players screen (1.7.0)', () => {
  const view: SocialView = {
    ...EMPTY,
    me: ME,
    friends: [
      { id: 'p2', pseudo: 'Sofiane', tag: '2222', avatar: 1, state: 'solo', friend: true, invitable: true },
      { id: 'p3', pseudo: 'Lyes', tag: '3333', avatar: 2, state: 'offline', friend: true, invitable: false },
    ],
    online: [{ id: 'p4', pseudo: 'Karim', tag: '4444', avatar: 3, state: 'lobby', friend: false, invitable: true }],
    requestsIn: [{ id: 'p5', pseudo: 'Nadia', tag: '5555' }],
  };

  it('lists friends with their state and an invite button when invitable', async () => {
    mount(<PlayersScreen onBack={() => {}} onCreateTable={() => {}} />, view);
    await flush();
    expect(document.querySelector('[data-player-row="Sofiane"]')!.textContent).toContain('🟢 en solo');
    expect(document.querySelector('[data-player-row="Lyes"]')!.textContent).toContain('⚪ hors ligne');
    expect(document.querySelector('[data-invite="Sofiane"]')).not.toBeNull();
    expect(document.querySelector('[data-invite="Lyes"]')).toBeNull();
    fireEvent.click(document.querySelector('[data-invite="Sofiane"]')!);
    await flush();
    expect(channel.sent.at(-1)).toEqual({ command: 'invite', id: 'p2' });
    expect(screen.getByRole('status').textContent).toContain('Invitation envoyée à Sofiane');
  });

  it('offers to create a table when the invite needs one', async () => {
    const onCreateTable = vi.fn();
    mount(<PlayersScreen onBack={() => {}} onCreateTable={onCreateTable} />, view);
    await flush();
    channel.answer = (b) => (b.command === 'invite' ? Object.assign(new Error('Pour inviter, assieds-toi à une table.'), { code: 'no_table' }) : {});
    fireEvent.click(document.querySelector('[data-invite="Sofiane"]')!);
    await flush();
    fireEvent.click(document.querySelector('[data-create-table]')!);
    expect(onCreateTable).toHaveBeenCalled();
  });

  it('adds a friend by pseudo and accepts a request', async () => {
    mount(<PlayersScreen onBack={() => {}} onCreateTable={() => {}} />, view);
    await flush();
    fireEvent.click(document.querySelector('[data-tab="requests"]')!);
    expect(document.querySelector('[data-tab="requests"]')!.textContent).toBe('Demandes (1)');
    fireEvent.change(document.querySelector('[data-add-friend-input]')!, { target: { value: 'Yacine' } });
    fireEvent.click(document.querySelector('[data-add-friend]')!);
    await flush();
    expect(channel.sent.at(-1)).toEqual({ command: 'friendRequest', pseudo: 'Yacine' });
    fireEvent.click(document.querySelector('[data-accept-request="Nadia"]')!);
    await flush();
    expect(channel.sent.at(-1)).toEqual({ command: 'friendAnswer', id: 'p5', accept: true });
  });

  it('online tab lists players online', async () => {
    mount(<PlayersScreen onBack={() => {}} onCreateTable={() => {}} />, view);
    await flush();
    fireEvent.click(document.querySelector('[data-tab="online"]')!);
    expect(document.querySelector('[data-player-row="Karim"]')!.textContent).toContain('🟡 dans une salle');
  });
});

describe('invite dialog (1.7.0)', () => {
  it('shows the invitation over any screen; accept hands the table to the page', async () => {
    const onJoin = vi.fn();
    mount(<SocialOverlay onJoin={onJoin} />, { ...EMPTY, me: ME, invites: [{ id: 'i1', from: 'Sofiane', fromTag: '2222', roomName: 'Les cousins', expiresIn: 300000, config: DEFAULT_CONFIG, count: 1, capacity: 2 }] });
    await flush();
    expect(document.querySelector('[data-invite-dialog]')!.textContent).toContain('Sofiane t’invite à sa table « Les cousins »'.replace('’', "'"));
    channel.answer = (b) => (b.command === 'inviteAnswer' ? { invites: [], roomId: 'room42' } : {});
    fireEvent.click(document.querySelector('[data-accept-invite]')!);
    await flush();
    expect(channel.sent.at(-1)).toEqual({ command: 'inviteAnswer', id: 'i1', accept: true });
    expect(onJoin).toHaveBeenCalledWith('room42');
    expect(document.querySelector('[data-invite-dialog]')).toBeNull();
  });

  it('a friend notice shows a short message', async () => {
    mount(<SocialOverlay onJoin={() => {}} />, { ...EMPTY, me: ME });
    await flush();
    act(() => channel.social.forEach((cb) => cb({ kind: 'friendAccepted', from: 'Lyes' })));
    await flush();
    expect(document.querySelector('[data-social-toast]')!.textContent).toBe("Lyes a accepté ta demande d'ami.");
  });
});
