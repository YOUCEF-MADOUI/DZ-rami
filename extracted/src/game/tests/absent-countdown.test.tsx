// 1.5.0: "⏳ m:ss" on the seat of an absent player, counting down locally.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import AbsentCountdown, { formatCountdown } from '@/components/online/AbsentCountdown';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  vi.useRealTimers();
});

describe('absent countdown', () => {
  it('formats minutes and seconds', () => {
    expect(formatCountdown(125_000)).toBe('2:05');
    expect(formatCountdown(59_001)).toBe('1:00');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it('counts down from the time the snapshot arrived', async () => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => { root!.render(<AbsentCountdown leftMs={65_000} />); });
    expect(host.textContent).toBe('⏳ 1:05');
    await act(async () => { vi.advanceTimersByTime(6_000); });
    expect(host.textContent).toBe('⏳ 0:59');
    // A fresher snapshot resets the countdown.
    await act(async () => { root!.render(<AbsentCountdown leftMs={30_000} />); });
    expect(host.textContent).toBe('⏳ 0:30');
  });
});
