// House banner: portrait only, one ad counted per full visible minute.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import AdBanner from '@/components/ads/AdBanner';
import { MonetizationProvider } from '@/game/ads/MonetizationProvider';

let portrait: boolean;
let listeners: Set<() => void>;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
let counts: string[];

function setPortrait(value: boolean) {
  portrait = value;
  act(() => { for (const l of listeners) l(); });
}

beforeEach(() => {
  vi.useFakeTimers();
  portrait = true;
  listeners = new Set();
  counts = [];
  vi.spyOn(window, 'matchMedia').mockImplementation(((query: string) => ({
    get matches() { return query.includes('portrait') ? portrait : !portrait; },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  })) as unknown as typeof window.matchMedia);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(
    <MonetizationProvider useGate={() => ({ online: true, retry: () => {} })} tally={{ count: k => counts.push(k) }}>
      <AdBanner />
    </MonetizationProvider>,
  ));
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  vi.useRealTimers();
});

const banner = () => host!.querySelector('[data-ad-banner]');

describe('AdBanner', () => {
  it('shows the house promotion in portrait', () => {
    expect(banner()).not.toBeNull();
    expect(banner()!.textContent).toContain('Publicité');
  });

  it('is hidden in landscape', () => {
    setPortrait(false);
    expect(banner()).toBeNull();
  });

  it('counts one per visible minute', () => {
    act(() => { vi.advanceTimersByTime(125_000); });
    expect(counts).toEqual(['banner', 'banner']);
  });

  it('rotation resets the minute', () => {
    act(() => { vi.advanceTimersByTime(50_000); });
    setPortrait(false);
    act(() => { vi.advanceTimersByTime(30_000); });
    setPortrait(true);
    act(() => { vi.advanceTimersByTime(50_000); });
    expect(counts).toEqual([]);
  });
});
