'use client';
/**
 * 1.7.0: counts solo / same-device games and rounds won against robots on
 * this device, and sends them in batches (at most every 5 minutes) over the
 * app channel. Kept in local storage until the server acknowledged them.
 */
import { mergeCounts, type GameCounts } from './game-ledger';

const KEY = 'dz-rami:game-tally';
const EVERY = 5 * 60_000;

interface Saved {
  counts: GameCounts;
  lastSent: number;
  inflight?: { id: string; counts: GameCounts };
}

export class GameTally {
  private state: Saved;
  private sending = false;
  constructor(
    private storage: Storage | null,
    private send: (body: Record<string, unknown>) => Promise<unknown>,
    private now: () => number,
  ) {
    this.state = this.load();
  }
  private load(): Saved {
    try {
      const raw = this.storage?.getItem(KEY);
      if (raw) {
        const v = JSON.parse(raw) as Partial<Saved>;
        return { counts: v.counts && typeof v.counts === 'object' ? v.counts : {}, lastSent: Number(v.lastSent) || this.now(), inflight: v.inflight };
      }
    } catch {
      // Storage disabled or corrupt: start empty.
    }
    return { counts: {}, lastSent: this.now() };
  }
  private save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      // Counting is best effort.
    }
  }
  add(counts: GameCounts) {
    this.state.counts = mergeCounts(this.state.counts, counts);
    this.save();
  }
  pending(): GameCounts {
    return this.state.counts;
  }
  /** Sends the batch when due (or `force`); a lost reply resends the same batch id. */
  async flush(force = false): Promise<void> {
    if (this.sending) return;
    if (!this.state.inflight) {
      if (!Object.keys(this.state.counts).length) return;
      if (!force && this.now() - this.state.lastSent < EVERY) return;
      this.state.inflight = { id: `${this.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, counts: this.state.counts };
      this.state.counts = {};
      this.save();
    }
    this.sending = true;
    try {
      await this.send({ command: 'tally', counts: this.state.inflight!.counts, batch: this.state.inflight!.id });
      this.state.inflight = undefined;
      this.state.lastSent = this.now();
      this.save();
    } catch {
      // Offline: the same batch goes again next time.
    } finally {
      this.sending = false;
    }
  }
}
