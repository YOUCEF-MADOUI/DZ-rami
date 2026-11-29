// @vitest-environment node
// The Durable Object writes the ad counter at most once a minute.
import { describe, it, expect } from 'vitest';
import { AdBuffer, addDays } from '../online/ad-ledger';

const T0 = Date.UTC(2026, 10, 29, 12, 0, 0);
const rep = (banner: number) => ({ platform: 'web' as const, counts: { banner, interstitial: 0 } });

describe('AdBuffer', () => {
  it('writes the first report at once, then at most once a minute', () => {
    const b = new AdBuffer(60_000);
    b.add(rep(1), T0);
    expect(b.takeIfDue(T0)?.get('2026-11-29')?.web?.banner).toBe(1);
    b.add(rep(2), T0 + 10_000);
    b.add(rep(3), T0 + 20_000);
    expect(b.takeIfDue(T0 + 20_000)).toBeNull();
    expect(b.pending('2026-11-29')?.web?.banner).toBe(5);
    expect(b.takeIfDue(T0 + 60_000)?.get('2026-11-29')?.web?.banner).toBe(5);
    expect(b.pending('2026-11-29')).toBeUndefined();
  });

  it('keeps each UTC day apart', () => {
    const b = new AdBuffer(60_000);
    b.add(rep(1), Date.UTC(2026, 10, 29, 23, 59, 50));
    b.add(rep(1), Date.UTC(2026, 10, 30, 0, 0, 10));
    const out = b.takeIfDue(Date.UTC(2026, 10, 30, 0, 0, 10))!;
    expect([...out.keys()].sort()).toEqual(['2026-11-29', '2026-11-30']);
  });

  it('addDays sums two stored days', () => {
    expect(addDays({ web: { banner: 1, interstitial: 2, devices: 1, adblock: 0 } }, { web: { banner: 3, interstitial: 0, devices: 1, adblock: 1 } }))
      .toEqual({ web: { banner: 4, interstitial: 2, devices: 2, adblock: 1 } });
  });
});
