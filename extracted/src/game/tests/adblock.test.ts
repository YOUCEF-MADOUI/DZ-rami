// Ad-blocker detector: two failed probes while the game server answers.
import { describe, it, expect, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { AdblockDetector, PROBE_URL, useAdblockProbe } from '../ads/adblock';

function detector(results: boolean[], open = () => true) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    if (!results.shift()) throw new TypeError('Failed to fetch');
    return new Response(null);
  }) as unknown as typeof fetch;
  return { d: new AdblockDetector(fetchImpl, open, 50), urls };
}

describe('AdblockDetector', () => {
  it('two failures with the channel open = blocked', async () => {
    const { d, urls } = detector([false, false]);
    expect(await d.probe()).toBe('unknown');
    expect(await d.probe()).toBe('blocked');
    expect(urls[0]).toBe(PROBE_URL);
  });

  it('a single failure = unknown', async () => {
    const { d } = detector([false]);
    expect(await d.probe()).toBe('unknown');
  });

  it('a failure while the channel is closed proves nothing', async () => {
    let open = true;
    const { d } = detector([false, false, false], () => open);
    expect(await d.probe()).toBe('unknown');
    open = false;
    expect(await d.probe()).toBe('unknown');
    open = true;
    expect(await d.probe()).toBe('blocked');
  });

  it('a success = clear and resets the hints', async () => {
    const { d } = detector([false, true, false]);
    expect(await d.probe()).toBe('unknown');
    expect(await d.probe()).toBe('clear');
    expect(await d.probe()).toBe('unknown');
  });

  it('a probe that hangs counts as a failure after the timeout', async () => {
    const hang = (() => new Promise(() => {})) as unknown as typeof fetch;
    const d = new AdblockDetector(hang, () => true, 20);
    expect(await d.probe()).toBe('unknown');
    expect(await d.probe()).toBe('blocked');
  });
});


describe('useAdblockProbe (house mode)', () => {
  it('reports a blocker without showing anything to the player', async () => {
    vi.useFakeTimers();
    const reports: boolean[] = [];
    const blocked = { probe: async () => 'blocked' as const } as unknown as AdblockDetector;
    const factory = () => blocked;
    const report = (b: boolean) => reports.push(b);
    function Probe() {
      useAdblockProbe(factory, report);
      return null;
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(Probe)));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(reports).toEqual([true]);
    expect(document.body.textContent).not.toContain('bloqueur de publicité');
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });
});
