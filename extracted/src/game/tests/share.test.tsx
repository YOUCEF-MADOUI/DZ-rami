// "Partager le jeu": invite friends to download DZ-rami.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import QRCode from 'qrcode';
import { SHARE_MESSAGE, SHARE_URL, shareGame, copyLink, qrSvg } from '../share/share';
import ShareScreen from '@/components/ShareScreen';
import HomeScreen from '@/components/HomeScreen';
import { DEFAULT_CONFIG } from '../core/types';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
async function mount(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(el);
    await new Promise(r => setTimeout(r, 20));
  });
  return host;
}
const button = (label: string) => Array.from(host!.querySelectorAll('button')).find(b => (b.textContent ?? '').includes(label)) ?? null;
const clip = () => ({ writeText: vi.fn(async () => {}) }) as unknown as Clipboard;

describe('share message', () => {
  it('contains both exact links', () => {
    expect(SHARE_URL).toBe('https://rami.livereon.com/android');
    expect(SHARE_MESSAGE).toBe("Viens jouer au rami algérien avec moi sur DZ-rami ! 🃏\nTélécharge l'app : https://rami.livereon.com/android\nou joue directement : https://rami.livereon.com");
  });
});

describe('shareGame', () => {
  it('prefers the Capacitor share sheet', async () => {
    const capacitorShare = vi.fn(async () => ({}));
    const navigatorShare = vi.fn(async () => {});
    expect(await shareGame({ capacitorShare, navigatorShare })).toBe('shared');
    expect(capacitorShare).toHaveBeenCalledWith({ title: 'DZ-rami', text: SHARE_MESSAGE });
    expect(navigatorShare).not.toHaveBeenCalled();
  });

  it('falls back to navigator.share', async () => {
    const navigatorShare = vi.fn(async () => {});
    expect(await shareGame({ navigatorShare })).toBe('shared');
    expect(navigatorShare).toHaveBeenCalledWith({ title: 'DZ-rami', text: SHARE_MESSAGE });
  });

  it('falls back to copying the message', async () => {
    const clipboard = clip();
    expect(await shareGame({ clipboard })).toBe('copied');
    expect(clipboard.writeText).toHaveBeenCalledWith(SHARE_MESSAGE);
  });

  it('with nothing available, asks for a manual copy', async () => {
    expect(await shareGame({})).toBe('manual');
  });

  it('a cancelled share is not an error', async () => {
    const abort = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
    expect(await shareGame({ navigatorShare: vi.fn(async () => { throw abort; }) })).toBe('cancelled');
    expect(await shareGame({ capacitorShare: vi.fn(async () => { throw new Error('Share canceled'); }) })).toBe('cancelled');
  });
});

describe('copyLink', () => {
  it('copies the download link', async () => {
    const clipboard = clip();
    expect(await copyLink(clipboard)).toBe('copied');
    expect(clipboard.writeText).toHaveBeenCalledWith(SHARE_URL);
  });
  it('without clipboard asks for a manual copy', async () => {
    expect(await copyLink(undefined)).toBe('manual');
  });
});

describe('qrSvg', () => {
  it('encodes the download link as an SVG QR code', async () => {
    const svg = await qrSvg(SHARE_URL);
    expect(svg.startsWith('<svg')).toBe(true);
    const size = QRCode.create(SHARE_URL, {}).modules.size;
    expect(svg).toContain(`viewBox="0 0 ${size + 2} ${size + 2}"`);
  });
});

describe('ShareScreen', () => {
  it('shows the invitation, the QR code, the address and the three buttons', async () => {
    const el = await mount(<ShareScreen onClose={() => {}} env={{ clipboard: clip() }} />);
    expect(el.textContent).toContain('Invite tes amis');
    expect(el.textContent).toContain('rami.livereon.com/android');
    expect(el.querySelector('[data-share-qr] svg')).not.toBeNull();
    for (const b of ['Envoyer le lien', 'Copier le lien', 'Fermer']) expect(button(b)).not.toBeNull();
  });

  it('Copier le lien confirms with « Lien copié »', async () => {
    await mount(<ShareScreen onClose={() => {}} env={{ clipboard: clip() }} />);
    await act(async () => { button('Copier le lien')!.click(); await new Promise(r => setTimeout(r, 0)); });
    expect(host!.textContent).toContain('Lien copié');
  });

  it('without share nor clipboard, shows the link as selectable text', async () => {
    await mount(<ShareScreen onClose={() => {}} env={{}} />);
    await act(async () => { button('Envoyer le lien')!.click(); await new Promise(r => setTimeout(r, 0)); });
    expect(host!.querySelector('[data-share-manual]')?.textContent).toContain(SHARE_URL);
  });

  it('a cancelled share shows no error', async () => {
    const abort = Object.assign(new Error('x'), { name: 'AbortError' });
    await mount(<ShareScreen onClose={() => {}} env={{ navigatorShare: vi.fn(async () => { throw abort; }) }} />);
    await act(async () => { button('Envoyer le lien')!.click(); await new Promise(r => setTimeout(r, 0)); });
    expect(host!.querySelector('[role="alert"]')).toBeNull();
    expect(host!.textContent).toContain('Invite tes amis');
  });

  it('Fermer closes the screen', async () => {
    const onClose = vi.fn();
    await mount(<ShareScreen onClose={onClose} env={{}} />);
    act(() => button('Fermer')!.click());
    expect(onClose).toHaveBeenCalled();
  });
});

describe('HomeScreen', () => {
  it('shows « Partager le jeu » right after « Paramètres »', async () => {
    const onShare = vi.fn();
    await mount(<HomeScreen onStartSolo={() => {}} onStartMulti={() => {}} onSettings={() => {}} onShare={onShare} config={DEFAULT_CONFIG} />);
    const labels = Array.from(host!.querySelectorAll('button')).map(b => (b.textContent ?? '').trim());
    const settings = labels.findIndex(l => l.includes('Paramètres'));
    expect(labels[settings + 1]).toContain('Partager le jeu');
    act(() => button('Partager le jeu')!.click());
    expect(onShare).toHaveBeenCalled();
  });
});
