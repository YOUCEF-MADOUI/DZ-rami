// The Android shell talks to a hosted server; the web build stays same-origin.
import { afterEach, describe, expect, it } from 'vitest';
import { apiBase } from '@/game/online/api-base';

const original = process.env.NEXT_PUBLIC_API_BASE;

afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_API_BASE;
  else process.env.NEXT_PUBLIC_API_BASE = original;
});

describe('multiplayer server base', () => {
  it('is empty on the web (same origin)', () => {
    delete process.env.NEXT_PUBLIC_API_BASE;
    expect(apiBase()).toBe('');
  });

  it('tolerates a trailing slash and spaces', () => {
    process.env.NEXT_PUBLIC_API_BASE = '  https://dz-rami.example.com//  ';
    expect(apiBase()).toBe('https://dz-rami.example.com');
  });

  it('keeps an empty value as "same origin"', () => {
    process.env.NEXT_PUBLIC_API_BASE = '   ';
    expect(apiBase()).toBe('');
  });
});

describe('multiplayer WebSocket URL', () => {
  it('uses wss on the hosted server', async () => {
    const { wsUrl } = await import('@/game/online/api-base');
    process.env.NEXT_PUBLIC_API_BASE = 'https://rami.example.com';
    expect(wsUrl()).toBe('wss://rami.example.com/ws');
    process.env.NEXT_PUBLIC_API_BASE = 'http://localhost:8787';
    expect(wsUrl()).toBe('ws://localhost:8787/ws');
  });
  it('follows the page origin when no base is configured', async () => {
    const { wsUrl } = await import('@/game/online/api-base');
    delete process.env.NEXT_PUBLIC_API_BASE;
    expect(wsUrl()).toBe(`ws://${window.location.host}/ws`);
  });
});
