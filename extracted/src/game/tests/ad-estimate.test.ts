// Revenue estimate shown on /stats.
import { describe, it, expect } from 'vitest';
import { estimate, DEFAULT_ECPM, type AdDayRow } from '../ads/estimate';

const today = '2026-11-29';
function day(offset: number, banner: number, interstitial: number, devices = 0, adblock = 0): AdDayRow {
  const date = new Date(Date.UTC(2026, 10, 29 - offset)).toISOString().slice(0, 10);
  return { date, android: { banner, interstitial, devices, adblock } };
}

describe('estimate', () => {
  it('computes the 7-day average and the 25 $ payback', () => {
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => day(i, 1000, 100));
    const e = estimate(days, DEFAULT_ECPM, today);
    expect(e.perDay7).toBeCloseTo(0.35, 6);
    expect(e.perMonth).toBeCloseTo(10.5, 6);
    expect(e.daysTo25).toBe(72);
  });

  it('counts missing days as zero in the 7-day average', () => {
    const e = estimate([day(0, 7000, 0)], DEFAULT_ECPM, today);
    expect(e.perDay7).toBeCloseTo(0.2, 6);
  });

  it('ignores days older than 7 days for the average', () => {
    const e = estimate([day(8, 100000, 0)], DEFAULT_ECPM, today);
    expect(e.perDay7).toBe(0);
  });

  it('adds web and android', () => {
    const row: AdDayRow = { date: today, android: { banner: 500, interstitial: 0, devices: 0, adblock: 0 }, web: { banner: 500, interstitial: 0, devices: 0, adblock: 0 } };
    expect(estimate([row], DEFAULT_ECPM, today).perDay7).toBeCloseTo(0.2 / 7, 6);
  });

  it('ad-blocker share over 30 days', () => {
    const e = estimate([day(0, 0, 0, 10, 2), day(20, 0, 0, 10, 3), day(40, 0, 0, 100, 100)], DEFAULT_ECPM, today);
    expect(e.adblockShare).toBeCloseTo(0.25, 6);
  });

  it('no data', () => {
    const e = estimate([], DEFAULT_ECPM, today);
    expect(e.perDay7).toBe(0);
    expect(e.daysTo25).toBeNull();
    expect(e.adblockShare).toBeNull();
  });
});
