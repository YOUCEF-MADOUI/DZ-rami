/**
 * 1.7.0 game counters: parties per mode/variant (solo, online, same device)
 * and rounds won by a human or a robot, per robot difficulty. One storage row
 * per UTC day (`games:<YYYY-MM-DD>`), merged counters. No player data.
 */
import type { VisitKv } from "./visits";

export type GameCounts = Record<string, number>;

const KEY = /^(game:(solo|online|local)|mode:(blanc|serre|serre-chop|custom)|variant:(classic|teams)|round:(easy|normal|hard):(human|bot))$/;
const DAY = 86_400_000;
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Known counters with whole values 0–1000 (a batch from one device); null otherwise. */
export function parseGameCounts(value: unknown): GameCounts | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: GameCounts = {};
  for (const [key, n] of Object.entries(value as Record<string, unknown>)) {
    if (!KEY.test(key) || !Number.isInteger(n) || (n as number) < 0 || (n as number) > 1000) return null;
    if (n) out[key] = n as number;
  }
  return Object.keys(out).length ? out : null;
}

export function mergeCounts(a: GameCounts, b: GameCounts): GameCounts {
  const out = { ...a };
  for (const [key, n] of Object.entries(b)) out[key] = (out[key] ?? 0) + n;
  return out;
}

export function addGameCounts(kv: VisitKv, counts: GameCounts, now: number): void {
  const key = `games:${utcDay(now)}`;
  kv.put(key, mergeCounts((kv.get(key) as GameCounts | undefined) ?? {}, counts));
}

export interface GameStats {
  games: { solo: number; online: number; local: number };
  modes: { blanc: number; serre: number; "serre-chop": number; custom: number };
  variants: { classic: number; teams: number };
  rounds: Record<"easy" | "normal" | "hard", { human: number; bot: number }>;
}

/** Sums over the last 30 days. */
export function gameStats(kv: VisitKv, now: number, pending: GameCounts = {}): GameStats {
  const from = utcDay(now - 29 * DAY);
  let total: GameCounts = { ...pending };
  for (const [key, value] of kv.list({ prefix: "games:" })) if (key.slice(6) >= from) total = mergeCounts(total, (value as GameCounts) ?? {});
  const n = (key: string) => total[key] ?? 0;
  const round = (d: string) => ({ human: n(`round:${d}:human`), bot: n(`round:${d}:bot`) });
  return {
    games: { solo: n("game:solo"), online: n("game:online"), local: n("game:local") },
    modes: { blanc: n("mode:blanc"), serre: n("mode:serre"), "serre-chop": n("mode:serre-chop"), custom: n("mode:custom") },
    variants: { classic: n("variant:classic"), teams: n("variant:teams") },
    rounds: { easy: round("easy"), normal: round("normal"), hard: round("hard") },
  };
}

/** Counters for a game that starts. */
export function startCounts(kind: "solo" | "online" | "local", config: { mode?: string; variant?: string }): GameCounts {
  const mode = config.mode === "blanc" || config.mode === "serre" || config.mode === "serre-chop" ? config.mode : "custom";
  return { [`game:${kind}`]: 1, [`mode:${mode}`]: 1, [`variant:${config.variant === "teams" ? "teams" : "classic"}`]: 1 };
}
