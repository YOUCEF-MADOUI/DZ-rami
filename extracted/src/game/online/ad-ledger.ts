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
  /** Batch id chosen by the device: a resent batch is recorded once. */
  batch?: string;
}

const BATCH_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;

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
  if (body.batch !== undefined && (typeof body.batch !== "string" || !BATCH_PATTERN.test(body.batch))) return null;
  return {
    platform,
    counts: { banner, interstitial },
    ...(body.adblock === undefined ? {} : { adblock: body.adblock }),
    ...(body.batch === undefined ? {} : { batch: body.batch as string }),
  };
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

/** Sum of two stored days (pure). */
export function addDays(a: AdDay, b: AdDay): AdDay {
  const out: AdDay = { ...a };
  for (const p of ["android", "web"] as AdPlatform[]) {
    const x = a[p],
      y = b[p];
    if (!y) continue;
    out[p] = {
      banner: (x?.banner ?? 0) + y.banner,
      interstitial: (x?.interstitial ?? 0) + y.interstitial,
      devices: (x?.devices ?? 0) + y.devices,
      adblock: (x?.adblock ?? 0) + y.adblock,
    };
  }
  return out;
}

/**
 * Reports kept in memory and written at most once per interval, whatever the
 * traffic: storage writes stay O(1) per minute (free-plan quota) even if many
 * devices, or a scripted client, report at once.
 */
export class AdBuffer {
  private deltas = new Map<string, AdDay>();
  private lastWrite = -Infinity;

  constructor(private intervalMs = 60_000) {}

  add(report: AdReport, now: number): void {
    const date = utcDay(now);
    this.deltas.set(date, addToDay(this.deltas.get(date) ?? {}, report));
  }

  /** Deltas to write now (and forget), or null when the last write is too recent. */
  takeIfDue(now: number): Map<string, AdDay> | null {
    if (!this.deltas.size || now - this.lastWrite < this.intervalMs) return null;
    const out = this.deltas;
    this.deltas = new Map();
    this.lastWrite = now;
    return out;
  }

  /** Not yet written for this day (merged into /api/stats). */
  pending(date: string): AdDay | undefined {
    return this.deltas.get(date);
  }
}
