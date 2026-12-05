// 1.5.0 stats: unique players (random device id, no IP, no name) and countries.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { isDevice, playerStats, recordVisit, type VisitKv } from '../stats/visits';
import { sendHello } from '../stats/hello';
import StatsView from '@/app/stats/StatsView';

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-03T12:00:00Z');
const dev = (n: number) => n.toString(16).padStart(32, '0');

function memoryKv(): VisitKv & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: k => map.get(k),
    put: (k, v) => void map.set(k, v),
    delete: k => map.delete(k),
    list: ({ prefix }) => [...map.entries()].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a.localeCompare(b)),
  };
}

describe('visit log', () => {
  it('accepts only 32 hex characters as a device id', () => {
    expect(isDevice(dev(1))).toBe(true);
    expect(isDevice('abc')).toBe(false);
    expect(isDevice(dev(1).toUpperCase().replace('0', 'Z'))).toBe(false);
    expect(isDevice(42)).toBe(false);
  });

  it('writes a visit row once per device and day, however often it says hello (review 1.5.0)', () => {
    const kv = memoryKv();
    const put = vi.spyOn(kv, 'put');
    for (let i = 0; i < 50; i++) recordVisit(kv, dev(1), 'DZ', T0 + i * 1000);
    expect(put.mock.calls.filter(([k]) => String(k).startsWith('visit:'))).toHaveLength(1);
  });

  it('counts the same device once per day, and aggregates countries', () => {
    const kv = memoryKv();
    recordVisit(kv, dev(1), 'DZ', T0);
    recordVisit(kv, dev(1), 'DZ', T0 + 1000);
    recordVisit(kv, dev(2), 'DZ', T0);
    recordVisit(kv, dev(3), 'FR', T0);
    recordVisit(kv, dev(4), 'FR', T0 - 3 * DAY);
    recordVisit(kv, dev(5), 'CA', T0 - 20 * DAY);
    const p = playerStats(kv, T0, 7);
    expect(p).toMatchObject({ today: 3, week: 4, month: 5, online: 7 });
    expect(p.countries.today).toEqual({ DZ: 2, FR: 1 });
    expect(p.countries.month).toEqual({ DZ: 2, FR: 2, CA: 1 });
  });

  it('counts a device in the month under its latest country', () => {
    const kv = memoryKv();
    recordVisit(kv, dev(1), 'FR', T0 - 5 * DAY);
    recordVisit(kv, dev(1), 'DZ', T0);
    expect(playerStats(kv, T0, 0).countries.month).toEqual({ DZ: 1 });
  });

  it('deletes visits older than 31 days', () => {
    const kv = memoryKv();
    recordVisit(kv, dev(1), 'DZ', T0 - 40 * DAY);
    recordVisit(kv, dev(2), 'DZ', T0 - 10 * DAY);
    recordVisit(kv, dev(3), 'DZ', T0);
    const keys = [...kv.map.keys()].filter(k => k.startsWith('visit:'));
    expect(keys).toHaveLength(2);
    expect(keys.some(k => k.includes(dev(1)))).toBe(false);
  });
});

describe('sendHello', () => {
  beforeEach(() => window.localStorage.clear());
  it('posts a random device id once per UTC day and ignores errors', async () => {
    const fetchFn = vi.fn(async () => new Response('{}'));
    await sendHello(fetchFn as unknown as typeof fetch, T0);
    await sendHello(fetchFn as unknown as typeof fetch, T0 + 1000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/hello$/);
    expect(init.method).toBe('POST');
    const device = JSON.parse(String(init.body)).device;
    expect(isDevice(device)).toBe(true);
    // 1.7.0: the platform and version come along (APK installs).
    expect(JSON.parse(String(init.body))).toMatchObject({ platform: 'web', version: '1.7.0' });
    await sendHello(fetchFn as unknown as typeof fetch, T0 + DAY);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((fetchFn.mock.calls[1] as unknown as [string, RequestInit])[1].body)).device).toBe(device);
    const failing = vi.fn(async () => { throw new Error('offline'); });
    await expect(sendHello(failing as unknown as typeof fetch, T0 + 2 * DAY)).resolves.toBeUndefined();
  });
});

describe('StatsView players', () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    if (root) act(() => root!.unmount());
    host?.remove();
    vi.unstubAllGlobals();
  });
  it('shows the counts and a country table sorted by count', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      days: [],
      players: { today: 3, week: 9, month: 21, online: 2, countries: { today: { FR: 1, DZ: 2 }, month: { FR: 5, DZ: 15, CA: 1 } } },
    })));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => { root!.render(<StatsView />); await new Promise(r => setTimeout(r, 20)); });
    const section = host.querySelector('[data-players]');
    expect(section).not.toBeNull();
    const text = section!.textContent ?? '';
    expect(text).toContain('Algérie');
    expect(text).toContain('21');
    const rows = Array.from(section!.querySelectorAll('[data-country-month] tbody tr')).map(r => r.textContent ?? '');
    expect(rows[0]).toContain('Algérie');
    expect(rows[1]).toContain('France');
    // Old servers send no 1.7.0 blocks: the page still works without them.
    expect(host.querySelector('[data-apk-stats]')).toBeNull();
  });

  it('1.7.0: shows APK installs, downloads, peak, hours, retention, modes and robots', async () => {
    const hours = new Array(24).fill(0);
    hours[20] = 6;
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      days: [],
      players: {
        today: 3, week: 9, month: 21, online: 2, countries: { today: {}, month: {} },
        apk: { installs: 42, active30: 30 }, peak: { today: 7, record: { n: 12, day: '2026-12-04' } }, hours, retention7: { cohort: 10, returned: 4 },
      },
      games: {
        games: { solo: 50, online: 8, local: 2 },
        modes: { blanc: 10, serre: 30, 'serre-chop': 10, custom: 10 },
        variants: { classic: 45, teams: 15 },
        rounds: { easy: { human: 9, bot: 1 }, normal: { human: 5, bot: 5 }, hard: { human: 1, bot: 3 } },
      },
      downloads: 120,
    })));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => { root!.render(<StatsView />); await new Promise(r => setTimeout(r, 20)); });
    const apk = host.querySelector('[data-apk-stats]')!.textContent!;
    expect(apk).toContain('42');
    expect(apk).toContain('120');
    expect(host.querySelector('[data-peak-stats]')!.textContent).toContain('4 décembre 2026');
    expect(host.querySelectorAll('[data-hours] > div')).toHaveLength(24);
    expect(host.querySelector('[data-retention]')!.textContent).toContain('40 %');
    expect(host.querySelector('[data-game-stats]')!.textContent).toContain('Rami serré30 · 50 %');
    expect(host.querySelector('[data-robot-stats]')!.textContent).toContain('🤖 3 · 75 %');
  });
});
