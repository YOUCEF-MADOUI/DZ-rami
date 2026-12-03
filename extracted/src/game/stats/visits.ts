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
}

const DAY = 86_400_000;
const KEEP_DAYS = 31;
const PRUNED_KEY = "visit-pruned";

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

export function isDevice(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

/** Two upper-case letters, else "XX" (unknown). */
export function countryCode(value: unknown): string {
  return typeof value === "string" && /^[A-Z]{2}$/.test(value) ? value : "XX";
}

export function recordVisit(kv: VisitKv, device: string, country: string, now: number): void {
  const today = utcDay(now);
  const key = `visit:${today}:${device}`;
  // One write per device and day: repeated hellos cost a read, not a write (free-plan quota).
  if (kv.get(key) !== undefined) return;
  kv.put(key, countryCode(country));
  if (kv.get(PRUNED_KEY) === today) return;
  const oldest = utcDay(now - (KEEP_DAYS - 1) * DAY);
  for (const [key] of kv.list({ prefix: "visit:" })) if (key.slice(6, 16) < oldest) kv.delete(key);
  kv.put(PRUNED_KEY, today);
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
  return { today: todayCount, week: week.size, month: latest.size, online, countries: { today: todayCountries, month } };
}
