// Online: each device shows the full-screen ad once per new round.
import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useRoundAdBreak, forgetAnnouncedRounds } from '@/game/ads/round-ad';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  forgetAnnouncedRounds();
});

function Probe({ room, round, calls }: { room: string; round: number | undefined; calls: number[] }) {
  useRoundAdBreak(room, round, then => { calls.push(round ?? -1); then(); });
  return null;
}
function show(room: string, round: number | undefined, calls: number[]) {
  if (!root) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(createElement(Probe, { room, round, calls })));
}

describe('useRoundAdBreak', () => {
  it('fires once per new round', () => {
    const calls: number[] = [];
    for (const r of [undefined, 1, 1, 1, 2, 2]) show('T1', r, calls);
    expect(calls).toEqual([1, 2]);
  });

  it('does not fire again when the screen remounts on a round already announced', () => {
    const calls: number[] = [];
    show('T1', 1, calls);
    act(() => root!.unmount());
    root = null;
    show('T1', 1, calls);
    expect(calls).toEqual([1]);
  });

  it('tracks each table separately', () => {
    const calls: number[] = [];
    show('T1', 1, calls);
    show('T2', 1, calls);
    expect(calls).toEqual([1, 1]);
  });
});
