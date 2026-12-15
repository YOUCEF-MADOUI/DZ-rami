// 1.8.2 /stats: period filter of the estimates and the protected player list.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DEFAULT_ECPM, periodStart, periodTotals, type AdDayRow } from '../ads/estimate';
import { MemoryProfileKv, SocialService } from '../online/social';
import StatsView from '@/app/stats/StatsView';

const row = (date: string, banner: number): AdDayRow => ({ date, web: { banner, interstitial: 0, devices: 2, adblock: 1 } });

describe('periods', () => {
  it('calendar starts; the week starts on Sunday', () => {
    // 2026-12-15 is a Tuesday.
    expect(periodStart('today', '2026-12-15')).toBe('2026-12-15');
    expect(periodStart('week', '2026-12-15')).toBe('2026-12-13');
    expect(periodStart('week', '2026-12-13')).toBe('2026-12-13');
    expect(periodStart('month', '2026-12-15')).toBe('2026-12-01');
    expect(periodStart('year', '2026-12-15')).toBe('2026-01-01');
  });

  it('sums only the days of the period', () => {
    const days = [row('2026-12-15', 1), row('2026-12-13', 10), row('2026-12-12', 100), row('2026-11-30', 1000), row('2025-12-31', 10000)];
    const banner = (['today', 'week', 'month', 'year', 'all'] as const).map(p => periodTotals(days, DEFAULT_ECPM, p, '2026-12-15').banner);
    expect(banner).toEqual([1, 11, 111, 1111, 11111]);
    const month = periodTotals(days, DEFAULT_ECPM, 'month', '2026-12-15');
    expect(month.revenue).toBeCloseTo((111 * 0.2) / 1000, 9);
    expect(month.adblockShare).toBe(0.5);
  });
});

describe('player list in the social service', () => {
  it('keeps country and platforms, and writes only when they change', () => {
    const kv = new MemoryProfileKv();
    let n = 0;
    const social = new SocialService(kv, () => Date.parse('2026-12-15T10:00:00Z'), () => `id${++n}`);
    const identity = 'a'.repeat(64);
    social.claimPseudo(identity, 'Magnum', undefined, '1234');
    expect(social.registered(new Set())[0]).toMatchObject({ name: 'Magnum#1234', country: 'XX', platforms: [], online: false });
    const before = kv.writes;
    social.seen(identity, { country: 'DZ', platform: 'web' });
    social.seen(identity, { country: 'DZ', platform: 'web' });
    social.seen(identity, { platform: 'android' });
    social.seen(identity);
    expect(kv.writes - before).toBe(2);
    const again = new SocialService(kv, () => 0, () => 'x');
    expect(again.registered(new Set(['id1']))[0]).toMatchObject({ country: 'DZ', platforms: ['android', 'web'], online: true });
  });
});

describe('StatsView (1.8.2)', () => {
  let root: Root | null = null;
  let host: HTMLDivElement;
  const today = new Date().toISOString().slice(0, 10);
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith('/api/stats/players')) return Response.json({ days: [row(today, 3), row('2020-01-01', 40)] });
    if ((init!.headers as Record<string, string>).Authorization !== `Bearer ${encodeURIComponent('clé de test 12')}`)
      return Response.json({ error: 'Mot de passe incorrect.' }, { status: 401 });
    return Response.json({
      players: [
        { name: 'Magnum#1234', country: 'DZ', platforms: ['android', 'web'], lastSeen: 0, online: true },
        { name: 'Sofia#0001', country: 'XX', platforms: [], lastSeen: 0, online: false },
      ],
    });
  });
  beforeEach(async () => {
    vi.stubGlobal('fetch', fetchFn);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => { root!.render(<StatsView />); await new Promise(r => setTimeout(r, 20)); });
  });
  afterEach(() => {
    act(() => root!.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('the filter changes the ads and the table', () => {
    const ads = () => host.querySelector('[data-period-ads]')!.textContent;
    expect(ads()).toBe('3');
    act(() => (host.querySelector('[data-period="all"]') as HTMLButtonElement).click());
    expect(ads()).toBe('43');
    expect(host.querySelectorAll('[data-period-table] tbody tr')).toHaveLength(2);
    expect(host.querySelector('[data-period="all"]')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows the players only after the right password', async () => {
    const section = () => host.querySelector('[data-registered]')!;
    const submit = async (value: string) => {
      const input = section().querySelector('input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { section().querySelector('form')!.requestSubmit(); await new Promise(r => setTimeout(r, 20)); });
    };
    await submit('faux');
    expect(section().textContent).toContain('Mot de passe incorrect.');
    expect(section().textContent).not.toContain('Magnum');
    await submit('clé de test 12');
    const rows = Array.from(section().querySelectorAll('tbody tr')).map(r => r.textContent);
    expect(rows[0]).toContain('Magnum#1234');
    expect(rows[0]).toContain('Algérie');
    expect(rows[0]).toContain('APK + Web');
    expect(rows[1]).toContain('Inconnu');
  });
});
