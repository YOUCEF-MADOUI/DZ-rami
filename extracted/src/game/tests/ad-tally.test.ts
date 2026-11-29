// Ad counter on the device: batched, persisted, never double-counted.
import { describe, it, expect, beforeEach } from 'vitest';
import { AdTally } from '../ads/tally';

const MIN = 60_000;
let time: number;
let storage: Storage;
let sent: Record<string, unknown>[];
let fail: boolean;
let release: (() => void) | null;
const send = (body: Record<string, unknown>) => {
  sent.push(body);
  if (fail) return Promise.reject(new Error('offline'));
  if (release === undefined) return Promise.resolve();
  return new Promise<void>(r => { release = r; });
};
const make = () => new AdTally(storage, send, 'android', () => time);

beforeEach(() => {
  time = Date.UTC(2026, 10, 29, 10, 0, 0);
  window.localStorage.clear();
  storage = window.localStorage;
  sent = [];
  fail = false;
  release = undefined as unknown as null;
});

describe('AdTally', () => {
  it('batches until 5 minutes', async () => {
    const t = make();
    t.count('banner');
    t.count('banner');
    t.count('interstitial');
    time += MIN;
    await t.flush();
    expect(sent).toHaveLength(0);
    time += 4 * MIN;
    await t.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ command: 'ads', platform: 'android', banner: 2, interstitial: 1 });
    expect(sent[0].batch).toMatch(/^[A-Za-z0-9_-]{6,64}$/);
    time += 5 * MIN;
    await t.flush();
    expect(sent).toHaveLength(1);
  });

  it('force sends at once', async () => {
    const t = make();
    t.count('interstitial');
    await t.flush(true);
    expect(sent).toHaveLength(1);
  });

  it('survives reload', async () => {
    make().count('banner');
    const again = make();
    await again.flush(true);
    expect(sent[0]).toMatchObject({ banner: 1, interstitial: 0 });
  });

  it('failed send keeps counts', async () => {
    const t = make();
    t.count('banner');
    fail = true;
    await t.flush(true);
    fail = false;
    await t.flush(true);
    expect(sent.at(-1)).toMatchObject({ banner: 1 });
  });

  it('counts added during send are kept', async () => {
    const t = make();
    t.count('banner');
    release = null;
    const pending = t.flush(true);
    t.count('banner');
    release!();
    await pending;
    release = undefined as unknown as null;
    await t.flush(true);
    expect(sent.map(s => s.banner)).toEqual([1, 1]);
  });

  it('sends the adblock state once per day', async () => {
    const t = make();
    t.setAdblock(true);
    await t.flush(true);
    t.setAdblock(true);
    t.count('banner');
    await t.flush(true);
    expect(sent[0]).toMatchObject({ adblock: true });
    expect(sent[1]).not.toHaveProperty('adblock');
    time += 24 * 60 * MIN;
    t.setAdblock(false);
    await t.flush(true);
    expect(sent[2]).toMatchObject({ adblock: false });
  });

  it('sends nothing when there is nothing to report', async () => {
    await make().flush(true);
    expect(sent).toHaveLength(0);
  });
});

describe('AdTally batch id (lost acknowledgement)', () => {
  it('resends the same batch with the same id after a failure, new counts wait for the next batch', async () => {
    const t = make();
    t.count('banner');
    fail = true;
    await t.flush(true);
    t.count('banner');
    fail = false;
    await t.flush(true);
    expect(sent[1]).toMatchObject({ banner: 1 });
    expect(sent[1].batch).toBe(sent[0].batch);
    expect(typeof sent[0].batch).toBe('string');
    await t.flush(true);
    expect(sent[2]).toMatchObject({ banner: 1 });
    expect(sent[2].batch).not.toBe(sent[0].batch);
  });
});
