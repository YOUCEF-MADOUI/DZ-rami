'use client';
/**
 * Ad-blocker detector. Phone blockers (private DNS, AdGuard…) filter
 * Google's ad addresses: when the ad script cannot be reached twice in a row
 * while the game server answers, the device has a blocker. A failure while
 * the game server is unreachable is a network cut, not a blocker.
 *
 * Today ("house" ads) the result is only counted, never shown.
 */
import { useEffect } from 'react';

export const PROBE_URL = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
export type AdblockResult = 'blocked' | 'clear' | 'unknown';

export class AdblockDetector {
  private hints = 0;

  constructor(
    private fetchImpl: typeof fetch,
    private channelOpen: () => boolean,
    private timeoutMs = 5000,
  ) {}

  private async reachable(): Promise<boolean> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>(resolve => {
      timer = setTimeout(() => {
        abort.abort();
        resolve(false);
      }, this.timeoutMs);
    });
    const attempt = this.fetchImpl(PROBE_URL, { mode: 'no-cors', cache: 'no-store', signal: abort.signal })
      .then(() => true)
      .catch(() => false);
    try {
      return await Promise.race([attempt, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async probe(): Promise<AdblockResult> {
    if (!this.channelOpen()) return 'unknown';
    if (await this.reachable()) {
      this.hints = 0;
      return 'clear';
    }
    if (!this.channelOpen()) return 'unknown';
    this.hints += 1;
    return this.hints >= 2 ? 'blocked' : 'unknown';
  }
}

/** First probe 10 s after start, then at most once an hour; definite results go to `report`. */
export function useAdblockProbe(detector: () => AdblockDetector, report: (blocked: boolean) => void): void {
  useEffect(() => {
    const d = detector();
    let stopped = false;
    const run = async () => {
      // Two probes a minute apart give the "two hints in a row" a chance.
      let result = await d.probe();
      if (result === 'unknown' && !stopped) {
        await new Promise(r => setTimeout(r, 60_000));
        if (!stopped) result = await d.probe();
      }
      if (!stopped && result !== 'unknown') report(result === 'blocked');
    };
    const first = window.setTimeout(run, 10_000);
    const hourly = window.setInterval(run, 3_600_000);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(hourly);
    };
  }, [detector, report]);
}
