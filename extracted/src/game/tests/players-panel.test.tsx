// 1.8.0: the players panel of the menus — folded pill with counters, friends first, chat, add by name#tag.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getAppChannel, setAppChannelFactory } from '../online/app-channel';
import type { OnlineChannel } from '../online/channel';
import { SocialProvider } from '../social/SocialProvider';
import PlayersPanel from '../../components/social/PlayersPanel';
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
let createdTable = 0;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
async function mount(view: SocialView = VIEW) {
  sessionStorage.clear();
  channel = new FakeChannel();
  channel.view = view;
  setAppChannelFactory(() => channel as unknown as OnlineChannel);
  getAppChannel();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<SocialProvider><PlayersPanel onCreateTable={() => { createdTable++; }} /></SocialProvider>));
  await flush();
}
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const $ = (sel: string) => document.querySelector(sel);
const click = async (el: Element | null) => {
  expect(el).not.toBeNull();
  act(() => (el as HTMLElement).click());
  await flush();
};
const type = (el: Element | null, value: string) =>
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const rows = () => [...document.querySelectorAll('[data-player-row]')].map((r) => r.getAttribute('data-player-row'));
const open = async () => click($('[aria-label="Ouvrir le volet joueurs"]'));

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  setAppChannelFactory(null);
});

describe('players panel (1.8.0)', () => {
  it('folded: my avatar, friends online in green, strangers online in yellow', async () => {
    await mount();
    expect($('[data-panel-pill]')).not.toBeNull();
    expect($('[data-count-friends]')?.textContent).toBe('1');
    expect($('[data-count-strangers]')?.textContent).toBe('3');
    expect($('[role="tablist"]')).toBeNull();
  });

  it('the arrow opens it: friends first (online before offline), then players online', async () => {
    await mount();
    await open();
    expect(rows()).toEqual(['Lyes', 'Karim', 'Nadia', 'Sami', 'Yani']);
    expect($('[data-panel-me]')?.textContent).toContain('Amine#1111');
  });

  it('the friends section folds', async () => {
    await mount();
    await open();
    await click($('[data-section-friends] button[aria-expanded]'));
    expect(rows()).toEqual(['Nadia', 'Sami', 'Yani']);
  });

  it('« + » next to a player online asks him as a friend', async () => {
    await mount();
    await open();
    expect($('[data-player-row="Lyes"] [data-add-friend]')).toBeNull();
    await click($('[data-player-row="Nadia"] [data-add-friend]'));
    expect(channel.sent).toContainEqual({ command: 'friendRequestId', id: 'p4' });
  });

  it('a requested player shows « ✓ demandé » instead of « + »', async () => {
    await mount({ ...VIEW, requestsOut: [{ id: 'p5', pseudo: 'Sami', tag: '2222' }] });
    await open();
    expect($('[data-player-row="Sami"] [data-add-friend]')).toBeNull();
    expect($('[data-player-row="Sami"]')?.textContent).toContain('✓ demandé');
  });

  it('Ajouter: name and #tag send one request; empty state without requests', async () => {
    await mount();
    await open();
    await click($('[role="tab"][data-tab="ajouter"]'));
    expect($('[data-panel-add]')?.textContent).toContain("Il n'y a rien pour le moment");
    type($('[data-add-name]'), 'Karim');
    type($('[data-add-tag]'), '2222');
    await click($('[data-add-submit]'));
    expect(channel.sent).toContainEqual({ command: 'friendRequest', pseudo: 'Karim#2222' });
  });

  it('Messages: an unread conversation opens, is read, and I can answer', async () => {
    await mount();
    await open();
    channel.emit({ kind: 'chat', from: 'Nadia', fromId: 'p4', message: { id: 'm1', from: 'p4', to: 'p1', text: 'Salam', at: 1 } });
    await flush();
    expect($('[role="tab"][data-tab="messages"]')?.textContent).toContain('1');
    await click($('[role="tab"][data-tab="messages"]'));
    await click($('[data-conversation="p4"]'));
    expect(channel.sent).toContainEqual({ command: 'chatRead', ids: ['m1'] });
    expect($('[data-chat-thread]')?.textContent).toContain('Salam');
    expect($('[data-chat-thread]')?.textContent).toContain('Les messages disparaissent une fois lus.');
    type($('[data-chat-input]'), 'Wa alaykoum salam');
    await click($('[data-chat-send]'));
    expect(channel.sent).toContainEqual({ command: 'chatSend', to: 'p4', text: 'Wa alaykoum salam' });
    expect($('[data-chat-thread]')?.textContent).toContain('Wa alaykoum salam');
  });

  it('the player menu writes to, invites and blocks a player', async () => {
    await mount();
    await open();
    await click($('[data-player-row="Nadia"] [data-player-menu]'));
    await click($('[data-action-invite]'));
    expect(channel.sent).toContainEqual({ command: 'invite', id: 'p4' });
    await click($('[data-player-row="Nadia"] [data-player-menu]'));
    const confirm = window.confirm;
    window.confirm = () => true;
    await click($('[data-action-block]'));
    window.confirm = confirm;
    expect(channel.sent).toContainEqual({ command: 'block', id: 'p4' });
    await click($('[data-player-row="Sami"] [data-player-menu]'));
    await click($('[data-action-write]'));
    expect($('[data-chat-thread]')).not.toBeNull();
  });

  it('an invitation without a table offers to create one', async () => {
    await mount();
    await open();
    channel.fail = (b) => (b.command === 'invite' ? Object.assign(new Error('Pour inviter, assieds-toi à une table.'), { code: 'no_table' }) : null);
    await click($('[data-player-row="Nadia"] [data-player-menu]'));
    await click($('[data-action-invite]'));
    expect($('[role="alert"]')?.textContent).toContain('Pour inviter');
    await click($('[data-create-table]'));
    expect(createdTable).toBe(1);
  });

  it('never opens the connection itself before the app does', async () => {
    let created = 0;
    setAppChannelFactory(() => {
      created++;
      return new FakeChannel() as unknown as OnlineChannel;
    });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<SocialProvider><PlayersPanel /></SocialProvider>));
    await flush();
    expect(created).toBe(0);
  });

  it('review: a stranger in none of the lists keeps his name, and the thread can block or report him', async () => {
    await mount();
    await open();
    channel.emit({ kind: 'chat', from: 'Rachid', fromId: 'p9', fromTag: '6666', fromAvatar: 4, message: { id: 'm5', from: 'p9', to: 'p1', text: 'pénible', at: 1 } });
    await flush();
    await click($('[role="tab"][data-tab="messages"]'));
    expect($('[data-conversation="p9"]')?.textContent).toContain('Rachid');
    await click($('[data-conversation="p9"]'));
    expect($('[data-chat-thread] header')?.textContent).toContain('Rachid#6666');
    await click($('[data-chat-thread] [data-thread-report]'));
    expect(channel.sent).toContainEqual({ command: 'report', id: 'p9', text: 'pénible' });
    const confirm = window.confirm;
    window.confirm = () => true;
    await click($('[data-chat-thread] [data-thread-block]'));
    window.confirm = confirm;
    expect(channel.sent).toContainEqual({ command: 'block', id: 'p9' });
  });

  it('review: senders of unread messages come with the view', async () => {
    await mount({ ...VIEW, unread: [{ id: 'm7', from: 'p9', to: 'p1', text: 'coucou', at: 1 }], senders: [{ id: 'p9', pseudo: 'Rachid', tag: '6666', avatar: 4 }] });
    await open();
    await click($('[role="tab"][data-tab="messages"]'));
    expect($('[data-conversation="p9"]')?.textContent).toContain('Rachid');
  });
});
