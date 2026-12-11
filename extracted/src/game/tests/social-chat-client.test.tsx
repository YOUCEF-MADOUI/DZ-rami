// 1.8.0: threads kept in memory only, read receipts, counters, photo cache.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getAppChannel, setAppChannelFactory } from '../online/app-channel';
import type { OnlineChannel } from '../online/channel';
import { SocialProvider, useSocial } from '../social/SocialProvider';
import type { ChatMessage, SocialEntry, SocialNotice, SocialView } from '../online/social-types';
import { EMPTY_SOCIAL } from '../online/social-types';

const ME = { id: 'p1', pseudo: 'Amine', tag: '1111', avatar: 0, acceptsInvites: true, push: { web: 0, fcm: 0 } };
const entry = (id: string, pseudo: string, friend: boolean, state: SocialEntry['state'] = 'online'): SocialEntry => ({ id, pseudo, tag: '0001', avatar: 1, state, friend, invitable: true });

class FakeChannel {
  view: SocialView = EMPTY_SOCIAL;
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
  emit(notice: SocialNotice) {
    act(() => this.social.forEach((cb) => cb(notice)));
  }
  async request(body: Record<string, unknown>) {
    this.sent.push(body);
    return { snapshot: {} as never, data: { ...this.view, ...(this.answer(body) as object) } };
  }
}

let channel: FakeChannel;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
const probe: { api?: ReturnType<typeof useSocial> } = {};
function Probe() {
  const api = useSocial();
  useLayoutEffect(() => {
    probe.api = api;
  });
  return null;
}
async function mount(view: SocialView) {
  channel = new FakeChannel();
  channel.view = view;
  setAppChannelFactory(() => channel as unknown as OnlineChannel);
  getAppChannel();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<SocialProvider><Probe /></SocialProvider>));
  await flush();
}
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
const msg = (id: string, from: string, text: string): ChatMessage => ({ id, from, to: 'p1', text, at: 1000 });

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  setAppChannelFactory(null);
  vi.restoreAllMocks();
});

describe('social provider chat (1.8.0)', () => {
  it('a chat notice counts as unread until the thread is opened, then is read', async () => {
    await mount({ ...EMPTY_SOCIAL, me: ME, online: [entry('p2', 'Karim', false)] });
    channel.emit({ kind: 'chat', from: 'Karim', fromId: 'p2', message: msg('m1', 'p2', 'Salam') });
    await flush();
    expect(probe.api!.unreadCount('p2')).toBe(1);
    expect(probe.api!.unreadCount()).toBe(1);
    act(() => probe.api!.openThread('p2'));
    await flush();
    expect(channel.sent).toContainEqual({ command: 'chatRead', ids: ['m1'] });
    expect(probe.api!.unreadCount('p2')).toBe(0);
    expect(probe.api!.threads.p2.map((l) => l.text)).toEqual(['Salam']);
  });

  it('a message arriving on the open thread is read at once', async () => {
    await mount({ ...EMPTY_SOCIAL, me: ME });
    act(() => probe.api!.openThread('p2'));
    channel.emit({ kind: 'chat', from: 'Karim', fromId: 'p2', message: msg('m2', 'p2', 'Ça va ?') });
    await flush();
    expect(channel.sent).toContainEqual({ command: 'chatRead', ids: ['m2'] });
    expect(probe.api!.unreadCount('p2')).toBe(0);
  });

  it('unread messages of the view fill the threads once', async () => {
    await mount({ ...EMPTY_SOCIAL, me: ME, unread: [msg('m1', 'p2', 'Salam'), msg('m3', 'p3', 'Hé')] });
    expect(probe.api!.unreadCount()).toBe(2);
    act(() => probe.api!.refresh());
    await flush();
    expect(probe.api!.threads.p2).toHaveLength(1);
  });

  it('sending adds my line, the read receipt marks it read', async () => {
    await mount({ ...EMPTY_SOCIAL, me: ME });
    channel.answer = (body) => (body.command === 'chatSend' ? { sent: { id: 'm9', from: 'p1', to: 'p2', text: 'Salam', at: 5 } } : {});
    await act(() => probe.api!.sendMessage('p2', 'Salam'));
    expect(channel.sent).toContainEqual({ command: 'chatSend', to: 'p2', text: 'Salam' });
    expect(probe.api!.threads.p2).toEqual([expect.objectContaining({ id: 'm9', mine: true, text: 'Salam' })]);
    channel.emit({ kind: 'chatRead', from: 'Karim', fromId: 'p2', readIds: ['m9'] });
    await flush();
    expect(probe.api!.threads.p2[0].read).toBe(true);
  });

  it('nothing of the chat is written to the device storage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await mount({ ...EMPTY_SOCIAL, me: ME });
    channel.emit({ kind: 'chat', from: 'Karim', fromId: 'p2', message: msg('m1', 'p2', 'Salam') });
    await act(() => probe.api!.sendMessage('p2', 'Salut'));
    expect(setItem.mock.calls.filter(([key]) => /chat|thread|message/i.test(String(key)))).toEqual([]);
  });

  it('counts friends online and strangers online', async () => {
    await mount({
      ...EMPTY_SOCIAL,
      me: ME,
      friends: [entry('p2', 'Karim', true, 'solo'), entry('p3', 'Lyes', true, 'offline')],
      online: [entry('p4', 'Nadia', false), entry('p5', 'Sami', false), entry('p6', 'Yani', false), entry('p3', 'Lyes', true, 'offline')],
    });
    expect(probe.api!.counts).toEqual({ friendsOnline: 1, strangersOnline: 3 });
  });

  it('a photo is asked once per version and cached', async () => {
    await mount({ ...EMPTY_SOCIAL, me: ME });
    channel.answer = (body) => (body.command === 'photo' ? { photo: { id: 'p2', rev: 3, data: 'data:image/webp;base64,AAAA' } } : {});
    expect(probe.api!.photoOf('p2', 3)).toBeUndefined();
    await flush();
    expect(probe.api!.photoOf('p2', 3)).toBe('data:image/webp;base64,AAAA');
    probe.api!.photoOf('p2', 3);
    await flush();
    expect(channel.sent.filter((b) => b.command === 'photo')).toHaveLength(1);
    expect(probe.api!.photoOf('p2', undefined)).toBeUndefined();
  });
});
