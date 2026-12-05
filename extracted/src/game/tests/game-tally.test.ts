import { describe, it, expect, vi } from 'vitest';
import { GameTally } from '../stats/game-tally';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}

describe('game tally (1.7.0)', () => {
  it('batches counts every 5 minutes and resends the same batch after a failure', async () => {
    let now = 1_000_000;
    const storage = new MemoryStorage();
    const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    const tally = new GameTally(storage as unknown as Storage, send, () => now);
    tally.add({ 'game:solo': 1 });
    tally.add({ 'game:solo': 1, 'round:easy:bot': 1 });
    await tally.flush();
    expect(send).not.toHaveBeenCalled();
    now += 5 * 60_000;
    await tally.flush();
    await tally.flush(true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toEqual(send.mock.calls[1][0]);
    expect(send.mock.calls[0][0]).toMatchObject({ command: 'tally', counts: { 'game:solo': 2, 'round:easy:bot': 1 } });
    await tally.flush(true);
    expect(send).toHaveBeenCalledTimes(2);
    const reloaded = new GameTally(storage as unknown as Storage, send, () => now);
    expect(reloaded.pending()).toEqual({});
  });
});
