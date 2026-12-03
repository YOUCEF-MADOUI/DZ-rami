// 1.5.0: start-up tutorial (voice and camera need Wi-Fi) and the cellular reminder.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Tutorial, { StartupTutorial } from '@/components/Tutorial';
import WifiNotice from '@/components/WifiNotice';
import SettingsScreen from '@/components/SettingsScreen';
import { markTutorialSeen, resetTutorial, tutorialSeen } from '../ui/prefs';
import { isCellular } from '../ui/network';
import { DEFAULT_CONFIG } from '../core/types';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
async function mount(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  return host;
}
const button = (label: string) => Array.from(host!.querySelectorAll('button')).find(b => (b.textContent ?? '').includes(label)) ?? null;
const setConnection = (type: string | undefined) => Object.defineProperty(navigator, 'connection', { configurable: true, value: type === undefined ? undefined : { type } });

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
  setConnection(undefined);
});

describe('tutorial prefs', () => {
  it('remembers that the tutorial was seen, and can forget it', () => {
    expect(tutorialSeen()).toBe(false);
    markTutorialSeen();
    expect(tutorialSeen()).toBe(true);
    expect(window.localStorage.getItem('dz-rami:tutorial-seen')).not.toBeNull();
    resetTutorial();
    expect(tutorialSeen()).toBe(false);
  });
});

describe('Tutorial', () => {
  it('walks through 3 cards; card 2 explains Wi-Fi for voice and camera', async () => {
    const onDone = vi.fn();
    await mount(<Tutorial onDone={onDone} />);
    expect(host!.querySelector('[data-tutorial]')).not.toBeNull();
    act(() => button('Suivant')!.click());
    const text = host!.textContent ?? '';
    expect(text).toContain('Voix et caméra : connecte-toi en Wi-Fi');
    expect(text).toContain('ne pourront pas entendre ni être entendus');
    act(() => button('Suivant')!.click());
    expect(button('Suivant')).toBeNull();
    act(() => button("C'est parti")!.click());
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('StartupTutorial', () => {
  it('shows on first launch, « Passer » marks it seen, then it no longer shows', async () => {
    await mount(<StartupTutorial />);
    expect(host!.querySelector('[data-tutorial]')).not.toBeNull();
    act(() => button('Passer')!.click());
    expect(host!.querySelector('[data-tutorial]')).toBeNull();
    expect(tutorialSeen()).toBe(true);
    act(() => root!.unmount());
    host!.remove();
    root = null;
    await mount(<StartupTutorial />);
    expect(host!.querySelector('[data-tutorial]')).toBeNull();
  });

  it('« Revoir le tutoriel » in Paramètres resets it', async () => {
    markTutorialSeen();
    const onReplay = vi.fn();
    await mount(<SettingsScreen config={DEFAULT_CONFIG} onSave={() => {}} onBack={() => {}} onReplayTutorial={onReplay} />);
    act(() => button('Revoir le tutoriel')!.click());
    expect(tutorialSeen()).toBe(false);
    expect(onReplay).toHaveBeenCalled();
  });
});

describe('WifiNotice', () => {
  it('is hidden when the connection is unknown or Wi-Fi', async () => {
    expect(isCellular()).toBe(false);
    setConnection('wifi');
    await mount(<WifiNotice />);
    expect(host!.querySelector('[data-wifi-notice]')).toBeNull();
  });

  it('shows on cellular and can be dismissed', async () => {
    setConnection('cellular');
    expect(isCellular()).toBe(true);
    await mount(<WifiNotice />);
    expect(host!.querySelector('[data-wifi-notice]')?.textContent).toContain('Wi-Fi');
    act(() => (host!.querySelector('[data-wifi-notice] button') as HTMLButtonElement).click());
    expect(host!.querySelector('[data-wifi-notice]')).toBeNull();
  });
});
