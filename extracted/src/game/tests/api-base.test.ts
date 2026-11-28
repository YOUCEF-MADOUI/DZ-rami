// The Android shell talks to a hosted server; the web build stays same-origin.
import { afterEach, describe, expect, it } from 'vitest';
import { apiBase, apiUrl, isRemoteApi } from '@/game/online/api-base';

const original = process.env.NEXT_PUBLIC_API_BASE;

afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_API_BASE;
  else process.env.NEXT_PUBLIC_API_BASE = original;
});

describe('multiplayer API base', () => {
  it('stays relative on the web (no base configured)', () => {
    delete process.env.NEXT_PUBLIC_API_BASE;
    expect(apiBase()).toBe('');
    expect(apiUrl()).toBe('/api/multiplayer');
    expect(isRemoteApi()).toBe(false);
  });

  it('points at the hosted server inside the Android app', () => {
    process.env.NEXT_PUBLIC_API_BASE = 'https://dz-rami.example.com';
    expect(apiUrl()).toBe('https://dz-rami.example.com/api/multiplayer');
    expect(apiUrl('/api/health')).toBe('https://dz-rami.example.com/api/health');
    expect(isRemoteApi()).toBe(true);
  });

  it('tolerates a trailing slash, spaces and a missing path', () => {
    process.env.NEXT_PUBLIC_API_BASE = '  https://dz-rami.example.com//  ';
    expect(apiBase()).toBe('https://dz-rami.example.com');
    expect(apiUrl()).toBe('https://dz-rami.example.com/api/multiplayer');
    expect(apiUrl('api/multiplayer')).toBe('https://dz-rami.example.com/api/multiplayer');
  });

  it('keeps an empty value as "same origin"', () => {
    process.env.NEXT_PUBLIC_API_BASE = '   ';
    expect(apiBase()).toBe('');
    expect(isRemoteApi()).toBe(false);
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
