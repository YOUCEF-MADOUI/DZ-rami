/**
 * 1.5.0 player stats. One storage row per device and UTC day:
 * `visit:<YYYY-MM-DD>:<device>` = ISO country (from Cloudflare). No IP, no
 * name: the device id is random and only lives on the player's phone.
 * Rows older than 31 days are deleted (at most once a day).
 */
export interface VisitKv {
  get(key: string): unknown;
  put(key: string, value: unknown): void;
  delete(key: string): unknown;
  list(options: { prefix: string }): Iterable<[string, unknown]>;
}

export interface PlayerStats {
  today: number;
  week: number;
  month: number;
  online: number;
  countries: { today: Record<string, number>; month: Record<string, number> };
  /** 1.7.0: APK devices ever seen, and those seen in the last 30 days. */
  apk: { installs: number; active30: number };
  /** 1.7.0: most players connected at once today (Algiers day) and the record. */
  peak: { today: number; record: { n: number; day: string } | null };
  /** 1.7.0: per hour of the day (Algiers time), the hourly maximum averaged over 7 days. */
  hours: number[];
  /** 1.7.0: devices first seen 7–23 days ago, and how many came back 7 days or more later. */
  retention7: { cohort: number; returned: number };
}

export type VisitPlatform = "android" | "web";

const DAY = 86_400_000;
const KEEP_DAYS = 31;
const PRUNED_KEY = "visit-pruned";

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);
/** Algeria is UTC+1 all year (no daylight saving). */
const ALGIERS = 3_600_000;
const algiers = (now: number) => new Date(now + ALGIERS).toISOString();

export function isDevice(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

/** Two upper-case letters, else "XX" (unknown). */
export function countryCode(value: unknown): string {
  return typeof value === "string" && /^[A-Z]{2}$/.test(value) ? value : "XX";
}

export function recordVisit(kv: VisitKv, device: string, country: string, now: number, platform: VisitPlatform = "web"): void {
  const today = utcDay(now);
  // 1.7.0: first day an APK device was seen (one write per device, ever).
  if (platform === "android" && kv.get(`apk:${device}`) === undefined) kv.put(`apk:${device}`, today);
  const key = `visit:${today}:${device}`;
  // One write per device and day: repeated hellos cost a read, not a write (free-plan quota).
  if (kv.get(key) !== undefined) return;
  kv.put(key, countryCode(country));
  if (kv.get(PRUNED_KEY) === today) return;
  const oldest = utcDay(now - (KEEP_DAYS - 1) * DAY);
  for (const [key] of kv.list({ prefix: "visit:" })) if (key.slice(6, 16) < oldest) kv.delete(key);
  for (const [key] of kv.list({ prefix: "hour:" })) if (key.slice(5, 15) < oldest) kv.delete(key);
  for (const [key] of kv.list({ prefix: "peak:" })) if (key.slice(5, 15) < oldest) kv.delete(key);
  kv.put(PRUNED_KEY, today);
}

/**
 * 1.7.0: players connected right now. Keeps today's peak, the record and the
 * maximum of the current hour (Algiers time); writes only when one rises.
 */
export function recordOnline(kv: VisitKv, count: number, now: number): void {
  if (!Number.isInteger(count) || count < 1) return;
  const iso = algiers(now);
  const day = iso.slice(0, 10);
  const raise = (key: string) => {
    if (count > (Number(kv.get(key)) || 0)) kv.put(key, count);
  };
  raise(`peak:${day}`);
  raise(`hour:${day}:${iso.slice(11, 13)}`);
  const record = kv.get("peak-record") as { n?: number } | undefined;
  if (count > (record?.n ?? 0)) kv.put("peak-record", { n: count, day });
}

/** Unique devices today, over 7 and 30 days; countries today and over 30 days (latest country per device). */
export function playerStats(kv: VisitKv, now: number, online: number): PlayerStats {
  const today = utcDay(now);
  const weekStart = utcDay(now - 6 * DAY);
  const monthStart = utcDay(now - 29 * DAY);
  const week = new Set<string>();
  const latest = new Map<string, { day: string; country: string }>();
  const todayCountries: Record<string, number> = {};
  let todayCount = 0;
  for (const [key, value] of kv.list({ prefix: "visit:" })) {
    const day = key.slice(6, 16);
    const device = key.slice(17);
    if (day < monthStart) continue;
    const country = countryCode(value);
    const known = latest.get(device);
    if (!known || known.day < day) latest.set(device, { day, country });
    if (day >= weekStart) week.add(device);
    if (day === today) {
      todayCount++;
      todayCountries[country] = (todayCountries[country] ?? 0) + 1;
    }
  }
  const month: Record<string, number> = {};
  for (const { country } of latest.values()) month[country] = (month[country] ?? 0) + 1;

  // 1.7.0 APK installs.
  let installs = 0,
    active30 = 0;
  for (const [key] of kv.list({ prefix: "apk:" })) {
    installs++;
    if (latest.has(key.slice(4))) active30++;
  }

  // 1.7.0 peaks and hours (Algiers days).
  const algiersToday = algiers(now).slice(0, 10);
  const recordRaw = kv.get("peak-record") as { n?: number; day?: string } | undefined;
  const record = recordRaw?.n && recordRaw.day ? { n: recordRaw.n, day: recordRaw.day } : null;
  const hours = new Array<number>(24).fill(0);
  const firstHourDay = algiers(now - 6 * DAY).slice(0, 10);
  for (const [key, value] of kv.list({ prefix: "hour:" })) {
    const day = key.slice(5, 15);
    if (day < firstHourDay || day > algiersToday) continue;
    const hour = Number(key.slice(16, 18));
    if (hour >= 0 && hour < 24) hours[hour] += (Number(value) || 0) / 7;
  }

  // 1.7.0 retention: first visit within the kept window, 7 to 23 days ago.
  const first = new Map<string, string>(),
    last = new Map<string, string>();
  const keptFrom = utcDay(now - (KEEP_DAYS - 1) * DAY);
  for (const [key] of kv.list({ prefix: "visit:" })) {
    const day = key.slice(6, 16),
      device = key.slice(17);
    if (!first.has(device) || day < first.get(device)!) first.set(device, day);
    if (!last.has(device) || day > last.get(device)!) last.set(device, day);
  }
  const cohortFrom = utcDay(now - 23 * DAY),
    cohortTo = utcDay(now - 7 * DAY);
  let cohort = 0,
    returned = 0;
  for (const [device, day] of first) {
    if (day < cohortFrom || day > cohortTo || day <= keptFrom) continue;
    cohort++;
    if (last.get(device)! >= utcDay(Date.parse(day) + 7 * DAY)) returned++;
  }

  return {
    today: todayCount,
    week: week.size,
    month: latest.size,
    online,
    countries: { today: todayCountries, month },
    apk: { installs, active30 },
    peak: { today: Number(kv.get(`peak:${algiersToday}`)) || 0, record },
    hours,
    retention7: { cohort, returned },
  };
}
