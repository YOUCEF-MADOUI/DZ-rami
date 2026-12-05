// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { playerStats, recordOnline, recordVisit, type VisitKv } from '../stats/visits';
import { addGameCounts, gameStats, parseGameCounts } from '../stats/game-ledger';

class Kv implements VisitKv {
  rows = new Map<string, unknown>();
  writes = 0;
  get(k: string) { return this.rows.get(k); }
  put(k: string, v: unknown) { this.writes++; this.rows.set(k, v); }
  delete(k: string) { return this.rows.delete(k); }
  *list({ prefix }: { prefix: string }): Iterable<[string, unknown]> {
    for (const e of [...this.rows].sort((a, b) => a[0].localeCompare(b[0]))) if (e[0].startsWith(prefix)) yield e;
  }
}
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 5, 12);
const dev = (n: number) => n.toString(16).padStart(32, '0');

describe('APK installs (1.7.0)', () => {
  it('an APK hello records the device once; installs and 30-day actives are counted', () => {
    const kv = new Kv();
    recordVisit(kv, dev(1), 'DZ', T0, 'android');
    recordVisit(kv, dev(1), 'DZ', T0 + DAY, 'android');
    recordVisit(kv, dev(2), 'FR', T0, 'web');
    recordVisit(kv, dev(3), 'DZ', T0 - 40 * DAY, 'android');
    expect(kv.get(`apk:${dev(1)}`)).toBe('2026-12-05');
    const stats = playerStats(kv, T0 + DAY, 0);
    expect(stats.apk).toEqual({ installs: 2, active30: 1 });
  });
});

describe('online peaks and hours (1.7.0)', () => {
  it('peak and record only write when they rise', () => {
    const kv = new Kv();
    recordOnline(kv, 3, T0);
    recordOnline(kv, 5, T0);
    const writes = kv.writes;
    recordOnline(kv, 4, T0);
    recordOnline(kv, 5, T0);
    expect(kv.writes).toBe(writes);
    recordOnline(kv, 2, T0 + DAY);
    const stats = playerStats(kv, T0 + DAY, 2);
    expect(stats.peak).toEqual({ today: 2, record: { n: 5, day: '2026-12-05' } });
  });

  it('hours: hourly maximum averaged over 7 days, in Algiers time (UTC+1)', () => {
    const kv = new Kv();
    recordOnline(kv, 6, Date.UTC(2026, 11, 5, 19, 30)); // 20 h in Algiers
    recordOnline(kv, 2, Date.UTC(2026, 11, 4, 19, 10));
    const hours = playerStats(kv, T0, 0).hours;
    expect(hours).toHaveLength(24);
    expect(hours[20]).toBeCloseTo(8 / 7);
    expect(hours[19]).toBe(0);
  });
});

describe('retention (1.7.0)', () => {
  it('share of devices first seen 7 to 23 days ago that came back at least 7 days later', () => {
    const kv = new Kv();
    // Device 1: first seen 10 days ago, back 2 days ago (+8): returned.
    recordVisit(kv, dev(1), 'DZ', T0 - 10 * DAY);
    recordVisit(kv, dev(1), 'DZ', T0 - 2 * DAY);
    // Device 2: first seen 10 days ago, back only 3 days later: not returned.
    recordVisit(kv, dev(2), 'DZ', T0 - 10 * DAY);
    recordVisit(kv, dev(2), 'DZ', T0 - 7 * DAY);
    // Device 3: first seen 3 days ago: too recent, not in the cohort.
    recordVisit(kv, dev(3), 'DZ', T0 - 3 * DAY);
    expect(playerStats(kv, T0, 0).retention7).toEqual({ cohort: 2, returned: 1 });
  });
});

describe('game counts (1.7.0)', () => {
  it('accepts only known counters', () => {
    expect(parseGameCounts({ 'game:solo': 2, 'mode:serre': 1, 'round:hard:bot': 3 })).toEqual({ 'game:solo': 2, 'mode:serre': 1, 'round:hard:bot': 3 });
    expect(parseGameCounts({ 'game:solo': -1 })).toBeNull();
    expect(parseGameCounts({ hack: 1 })).toBeNull();
    expect(parseGameCounts({ 'game:solo': 5000 })).toBeNull();
    expect(parseGameCounts({})).toBeNull();
  });

  it('adds counts by day and sums 30 days', () => {
    const kv = new Kv();
    addGameCounts(kv, { 'game:solo': 1, 'mode:serre': 1, 'variant:classic': 1 }, T0);
    addGameCounts(kv, { 'game:online': 1, 'mode:blanc': 1, 'round:easy:human': 2, 'round:easy:bot': 1 }, T0 + DAY);
    addGameCounts(kv, { 'game:solo': 9 }, T0 - 40 * DAY);
    const stats = gameStats(kv, T0 + DAY);
    expect(stats.games).toEqual({ solo: 1, online: 1, local: 0 });
    expect(stats.modes).toEqual({ blanc: 1, serre: 1, 'serre-chop': 0, custom: 0 });
    expect(stats.rounds.easy).toEqual({ human: 2, bot: 1 });
  });
});
