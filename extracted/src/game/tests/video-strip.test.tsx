// 1.5.0: 📷 toggle and the thumbnails side by side at the top of the table.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import MediaButton from '@/components/MediaButton';
import VideoStrip from '@/components/VideoStrip';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
function mount(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(el));
}
const cam = () => host!.querySelector('[data-camera]') as HTMLButtonElement;
const openMenu = () => act(() => (host!.querySelector('[data-media]') as HTMLButtonElement).click());
const tap = () => act(async () => { cam().click(); await Promise.resolve(); await Promise.resolve(); });

describe('MediaButton: caméra', () => {
  it('off by default; one tap turns it on, another turns it off', async () => {
    const camera = vi.fn(async () => 'ok' as const);
    mount(<MediaButton mesh={{ talk: vi.fn(), camera }} />);
    openMenu();
    expect(cam().textContent).toBe('📷Activer la caméra');
    expect(cam().getAttribute('aria-pressed')).toBe('false');
    await tap();
    expect(camera).toHaveBeenLastCalledWith(true);
    expect(cam().textContent).toBe('📷Couper la caméra');
    expect(cam().getAttribute('aria-pressed')).toBe('true');
    await tap();
    expect(camera).toHaveBeenLastCalledWith(false);
    expect(cam().textContent).toBe('📷Activer la caméra');
  });

  it('turns off in the background and when leaving the table', async () => {
    const camera = vi.fn(async () => 'ok' as const);
    mount(<MediaButton mesh={{ talk: vi.fn(), camera }} />);
    openMenu();
    await tap();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    hidden.mockRestore();
    expect(camera).toHaveBeenLastCalledWith(false);
    await tap();
    act(() => root!.unmount());
    root = null;
    expect(camera).toHaveBeenLastCalledWith(false);
  });

  it('turning off while the camera is still opening releases it once it opens', async () => {
    let resolve: () => void = () => {};
    let opened = false;
    let live = false;
    const camera = vi.fn(async (on: boolean) => {
      if (on) {
        await new Promise<void>(r => { resolve = r; });
        opened = true;
        live = true;
      } else if (opened) live = false;
      return 'ok' as const;
    });
    mount(<MediaButton mesh={{ talk: vi.fn(), camera }} />);
    openMenu();
    await tap();
    await tap(); // off before the camera opened
    await act(async () => { resolve(); await new Promise(r => setTimeout(r, 0)); });
    expect(live).toBe(false);
    expect(cam().textContent).toBe('📷Activer la caméra');
  });

  it('a refused camera shows 📷🚫 and how to allow it', async () => {
    mount(<MediaButton mesh={{ talk: vi.fn(), camera: async () => 'denied' as const }} />);
    openMenu();
    await tap();
    expect(cam().textContent).toContain('📷🚫');
    expect(host!.textContent).toContain('caméra');
  });
});

describe('VideoStrip', () => {
  const players = [
    { id: 'player-0', name: 'Ali' },
    { id: 'player-1', name: 'Bob' },
    { id: 'player-2', name: 'Chems' },
  ];
  const stream = (id: string) => ({ id }) as unknown as MediaStream;

  it('is hidden while no camera is on', () => {
    mount(<VideoStrip mesh={{ localVideo: () => null, videoStream: () => null, state: () => 'connected' }} players={players} viewerId="player-0" />);
    expect(host!.querySelector('[data-video-strip]')).toBeNull();
  });

  it('shows one tile per player: video, own mirrored preview, initial, or Wi-Fi advice', () => {
    mount(
      <VideoStrip
        mesh={{
          localVideo: () => stream('me'),
          videoStream: (id: string) => (id === 'player-1' ? stream('bob') : null),
          state: (id: string) => (id === 'player-2' ? 'unavailable' : 'connected'),
        }}
        players={players}
        viewerId="player-0"
      />,
    );
    const tiles = Array.from(host!.querySelectorAll('[data-video-tile]'));
    expect(tiles.map(t => t.getAttribute('data-video-tile'))).toEqual(['player-0', 'player-1', 'player-2']);
    const mine = tiles[0].querySelector('video')!;
    expect(mine.muted).toBe(true);
    expect(mine.hasAttribute('playsinline')).toBe(true);
    expect(tiles[0].hasAttribute('data-mirrored')).toBe(true);
    expect(tiles[1].querySelector('video')).not.toBeNull();
    expect(tiles[1].textContent).toContain('Bob');
    expect(tiles[2].querySelector('video')).toBeNull();
    expect(tiles[2].textContent).toContain('C');
    expect(tiles[2].textContent).toContain('Vidéo indisponible (Wi-Fi conseillé)');
  });
});

describe('landscape layout with cameras (1.5.0)', () => {
  it('packs the side column two per row and puts the camera strip beside the notices', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/app/globals.css', 'utf8');
    const block = css.split('@media').filter(b => /orientation:\s*landscape\)\s*and\s*\(max-height:\s*500px\)/.test(b)).find(b => b.includes('1.5.0 side column'));
    expect(block).toBeDefined();
    expect(block!).toMatch(/\.game-layout > \.game-side\s*\{[^}]*grid-template-columns:\s*1fr 1fr/);
    expect(block!).toMatch(/\.game-layout > \.game-notices\s*\{[^}]*display:\s*flex/);
  });
});
