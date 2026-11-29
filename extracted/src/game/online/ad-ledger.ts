/**
 * Ad counter shared by the client, the hub and the Durable Object: what the
 * devices report, and how one day is stored (`ads:YYYY-MM-DD`).
 */
export type AdPlatform = "android" | "web";
export interface AdCounts {
  banner: number;
  interstitial: number;
}
export interface AdPlatformDay extends AdCounts {
  /** Devices that sent their ad-blocker state that day. */
  devices: number;
  /** Among them, devices with an ad blocker. */
  adblock: number;
}
export type AdDay = Partial<Record<AdPlatform, AdPlatformDay>>;

export interface AdLedger {
  add(platform: AdPlatform, counts: AdCounts, adblock?: boolean): void;
}

export interface AdReport {
  platform: AdPlatform;
  counts: AdCounts;
  adblock?: boolean;
}

/** Most ads one device may report in a single batch. */
export const MAX_ADS_PER_REPORT = 500;

const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_ADS_PER_REPORT ? v : null;

/** A valid report, or null (unknown platform, negative or huge counts, wrong types). */
export function parseAdReport(body: Record<string, unknown>): AdReport | null {
  const platform = body.platform;
  if (platform !== "android" && platform !== "web") return null;
  const banner = count(body.banner),
    interstitial = count(body.interstitial);
  if (banner === null || interstitial === null) return null;
  if (body.adblock !== undefined && typeof body.adblock !== "boolean") return null;
  return { platform, counts: { banner, interstitial }, ...(body.adblock === undefined ? {} : { adblock: body.adblock }) };
}

/** Adds one report to a stored day (pure, used by the Durable Object). */
export function addToDay(day: AdDay, report: AdReport): AdDay {
  const old = day[report.platform] ?? { banner: 0, interstitial: 0, devices: 0, adblock: 0 };
  return {
    ...day,
    [report.platform]: {
      banner: old.banner + report.counts.banner,
      interstitial: old.interstitial + report.counts.interstitial,
      devices: old.devices + (report.adblock === undefined ? 0 : 1),
      adblock: old.adblock + (report.adblock === true ? 1 : 0),
    },
  };
}

/** UTC calendar day, the storage key suffix. */
export function utcDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}
