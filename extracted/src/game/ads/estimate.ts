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
