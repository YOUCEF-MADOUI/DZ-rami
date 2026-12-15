/** Revenue estimate for /stats, from the ad counter and an assumed eCPM. */
import type { AdDay, AdPlatform } from '../online/ad-ledger';

export type AdDayRow = { date: string } & AdDay;
/** Price per 1000 ads, in dollars. */
export interface Ecpm {
  banner: number;
  interstitial: number;
}

/** Assumptions until real AdMob figures exist. */
export const DEFAULT_ECPM: Ecpm = { banner: 0.2, interstitial: 1.5 };
/** One-time Google Play developer fee. */
export const PAYBACK_TARGET = 25;

const PLATFORMS: AdPlatform[] = ['android', 'web'];
const DAY_MS = 86_400_000;

function daysAgo(date: string, today: string): number {
  return Math.round((Date.parse(today) - Date.parse(date)) / DAY_MS);
}

/** 1.8.2: calendar periods of the estimate filter (UTC days, like the counter). */
export type Period = 'today' | 'week' | 'month' | 'year' | 'all';
export const PERIODS: [Period, string][] = [
  ['today', 'Aujourd’hui'],
  ['week', 'Cette semaine'],
  ['month', 'Ce mois-ci'],
  ['year', 'Cette année'],
  ['all', 'Depuis la création'],
];

/** First day of the period; the week starts on Sunday, as in Algeria. */
export function periodStart(period: Period, today: string): string {
  if (period === 'all') return '';
  if (period === 'year') return `${today.slice(0, 4)}-01-01`;
  if (period === 'month') return `${today.slice(0, 7)}-01`;
  if (period === 'today') return today;
  const time = Date.parse(today);
  return new Date(time - new Date(time).getUTCDay() * DAY_MS).toISOString().slice(0, 10);
}

/** Ads, revenue and ad-blocker share of the days of a period. */
export function periodTotals(days: AdDayRow[], ecpm: Ecpm, period: Period, today: string) {
  const start = periodStart(period, today);
  const rows = days.filter(row => row.date >= start && row.date <= today);
  let banner = 0,
    interstitial = 0,
    devices = 0,
    adblock = 0,
    revenue = 0;
  for (const row of rows) {
    revenue += revenueOf(row, ecpm);
    for (const p of PLATFORMS) {
      banner += row[p]?.banner ?? 0;
      interstitial += row[p]?.interstitial ?? 0;
      devices += row[p]?.devices ?? 0;
      adblock += row[p]?.adblock ?? 0;
    }
  }
  return { rows, banner, interstitial, revenue, adblockShare: devices > 0 ? adblock / devices : null };
}

export function revenueOf(row: AdDayRow, ecpm: Ecpm): number {
  let total = 0;
  for (const p of PLATFORMS) {
    const d = row[p];
    if (d) total += (d.banner * ecpm.banner + d.interstitial * ecpm.interstitial) / 1000;
  }
  return total;
}

export function estimate(
  days: AdDayRow[],
  ecpm: Ecpm,
  today: string = new Date().toISOString().slice(0, 10),
): { perDay7: number; perMonth: number; daysTo25: number | null; adblockShare: number | null; days: number } {
  let week = 0,
    devices = 0,
    adblock = 0,
    oldest = 0;
  for (const row of days) {
    const age = daysAgo(row.date, today);
    if (age < 0) continue;
    oldest = Math.max(oldest, age);
    if (age < 7) week += revenueOf(row, ecpm);
    if (age < 30)
      for (const p of PLATFORMS) {
        devices += row[p]?.devices ?? 0;
        adblock += row[p]?.adblock ?? 0;
      }
  }
  // Average over the days the counter has existed (today included), at most
  // 7: before a week of data, empty days must not drag the estimate down.
  const span = Math.min(7, oldest + 1);
  const perDay7 = week / span;
  return {
    days: span,
    perDay7,
    perMonth: perDay7 * 30,
    daysTo25: perDay7 > 0 ? Math.ceil(PAYBACK_TARGET / perDay7) : null,
    adblockShare: devices > 0 ? adblock / devices : null,
  };
}
