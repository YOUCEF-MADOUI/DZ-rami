/**
 * Ad counter on the device. Counts are kept in localStorage (an app killed
 * before sending loses nothing) and sent in one batch at most every 5
 * minutes; after a successful send only the amounts sent are subtracted, so
 * counts added meanwhile are kept and nothing is counted twice.
 */
import { utcDay, type AdPlatform } from "../online/ad-ledger";

const KEY = "dz-rami:ads";
export const AD_FLUSH_MS = 5 * 60_000;

interface Saved {
  banner: number;
  interstitial: number;
  /** Ad-blocker state waiting to be sent. */
  adblock?: boolean;
  /** UTC day of the last ad-blocker state sent. */
  adblockSentDay?: string;
  lastSent: number;
}

export class AdTally {
  private state: Saved;
  private sending = false;

  constructor(
    private storage: Storage | null,
    private send: (body: Record<string, unknown>) => Promise<unknown>,
    private platform: AdPlatform,
    private now: () => number,
  ) {
    this.state = this.load();
  }

  private load(): Saved {
    try {
      const raw = this.storage?.getItem(KEY);
      if (raw) {
        const v = JSON.parse(raw) as Partial<Saved>;
        return {
          banner: Number(v.banner) || 0,
          interstitial: Number(v.interstitial) || 0,
          adblock: typeof v.adblock === "boolean" ? v.adblock : undefined,
          adblockSentDay: typeof v.adblockSentDay === "string" ? v.adblockSentDay : undefined,
          lastSent: Number(v.lastSent) || this.now(),
        };
      }
    } catch {
      // Storage disabled or corrupt: start empty.
    }
    return { banner: 0, interstitial: 0, lastSent: this.now() };
  }

  private save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      // Storage full or disabled: counts stay in memory.
    }
  }

  count(kind: "banner" | "interstitial"): void {
    this.state[kind] += 1;
    this.save();
  }

  /** Ad-blocker state, sent at most once per UTC day. */
  setAdblock(blocked: boolean): void {
    if (this.state.adblockSentDay === utcDay(this.now())) return;
    this.state.adblock = blocked;
    this.save();
  }

  async flush(force = false): Promise<void> {
    if (this.sending) return;
    if (!force && this.now() - this.state.lastSent < AD_FLUSH_MS) return;
    const banner = Math.min(this.state.banner, 500),
      interstitial = Math.min(this.state.interstitial, 500),
      adblock = this.state.adblock;
    if (!banner && !interstitial && adblock === undefined) return;
    const body: Record<string, unknown> = { command: "ads", platform: this.platform, banner, interstitial };
    if (adblock !== undefined) body.adblock = adblock;
    this.sending = true;
    try {
      await this.send(body);
      this.state = this.load();
      this.state.banner = Math.max(0, this.state.banner - banner);
      this.state.interstitial = Math.max(0, this.state.interstitial - interstitial);
      if (adblock !== undefined) {
        this.state.adblock = undefined;
        this.state.adblockSentDay = utcDay(this.now());
      }
      this.state.lastSent = this.now();
      this.save();
    } catch {
      // Offline or refused: keep everything for the next attempt.
    } finally {
      this.sending = false;
    }
  }
}
