// 1.8.0: first launch asks the name, a #tag (suggested), an avatar or a photo.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getAppChannel, setAppChannelFactory } from '../online/app-channel';
import type { OnlineChannel } from '../online/channel';
import { SocialProvider } from '../social/SocialProvider';
import PseudoGate from '../../components/social/PseudoGate';
import ProfileSettings from '../../components/social/ProfileSettings';
import { AVATARS } from '../../components/social/avatars';
import { EMPTY_SOCIAL, type SocialView } from '../online/social-types';

const ME = { id: 'p1', pseudo: 'Amine', tag: '1111', avatar: 2, acceptsInvites: true, push: { web: 0, fcm: 0 } };

class FakeChannel {
  view: SocialView = EMPTY_SOCIAL;
  sent: Record<string, unknown>[] = [];
  answer: (body: Record<string, unknown>) => unknown = () => ({});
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
    const extra = this.answer(body);
    if (extra instanceof Error) throw extra;
    return { snapshot: {} as never, data: { ...this.view, ...(extra as object) } };
  }
}

let channel: FakeChannel;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
async function mount(ui: React.ReactNode, view: SocialView, answer?: FakeChannel['answer']) {
  channel = new FakeChannel();
  channel.view = view;
  if (answer) channel.answer = answer;
  setAppChannelFactory(() => channel as unknown as OnlineChannel);
  getAppChannel();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<SocialProvider>{ui}</SocialProvider>));
  await flush();
}
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const type = (el: Element, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = (el: Element | null) => act(() => (el as HTMLElement).click());

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  setAppChannelFactory(null);
});

describe('identity (1.8.0)', () => {
  it('12 drawn avatars', () => {
    expect(AVATARS).toHaveLength(12);
  });

  it('first launch: name, suggested tag, avatar, sent together', async () => {
    await mount(<PseudoGate />, EMPTY_SOCIAL, (b) => (b.command === 'suggestTag' ? { tag: '4821' } : {}));
    const tag = document.querySelector('[data-tag-input]') as HTMLInputElement;
    expect(tag.value).toBe('4821');
    type(document.querySelector('[data-pseudo-input]')!, 'Yacine');
    click(document.querySelector('[data-avatar="5"]'));
    click(document.querySelector('[data-pseudo-gate] button[type="submit"]'));
    await flush();
    expect(channel.sent).toContainEqual({ command: 'setPseudo', pseudo: 'Yacine', tag: '4821' });
    expect(channel.sent).toContainEqual({ command: 'setAvatar', index: 5 });
  });

  it('review: without a choice the server keeps its avatar (derived from the id)', async () => {
    await mount(<PseudoGate />, EMPTY_SOCIAL, (b) => (b.command === 'suggestTag' ? { tag: '4821' } : {}));
    type(document.querySelector('[data-pseudo-input]')!, 'Yacine');
    click(document.querySelector('[data-pseudo-gate] button[type="submit"]'));
    await flush();
    expect(channel.sent.some((b) => b.command === 'setAvatar')).toBe(false);
  });

  it('🎲 draws another tag; a taken name#tag is shown', async () => {
    let n = 0;
    await mount(<PseudoGate />, EMPTY_SOCIAL, (b) => {
      if (b.command === 'suggestTag') return { tag: ++n === 1 ? '4821' : '7777' };
      if (b.command === 'setPseudo') return Object.assign(new Error('Ce nom#indicatif est déjà pris.'), { code: 'tag_taken' });
      return {};
    });
    click(document.querySelector('[data-new-tag]'));
    await flush();
    expect((document.querySelector('[data-tag-input]') as HTMLInputElement).value).toBe('7777');
    type(document.querySelector('[data-pseudo-input]')!, 'Yacine');
    click(document.querySelector('[data-pseudo-gate] button[type="submit"]'));
    await flush();
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Ce nom#indicatif est déjà pris.');
  });

  it('settings show name#tag, and list the blocked players to unblock', async () => {
    await mount(<ProfileSettings />, { ...EMPTY_SOCIAL, me: ME, blocked: [{ id: 'p9', pseudo: 'Bad', tag: '6666' }] });
    expect(document.querySelector('[data-profile-settings]')?.textContent).toContain('Amine#1111');
    click(document.querySelector('[data-unblock="p9"]'));
    await flush();
    expect(channel.sent).toContainEqual({ command: 'unblock', id: 'p9' });
  });
});
