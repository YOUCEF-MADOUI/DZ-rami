// Version manifest published with the site: what is the latest APK?
import { describe, it, expect } from 'vitest';
import { parseManifest, needsUpdate, fetchManifest, MANIFEST_URL, type UpdateManifest } from '../update/manifest';

const SHA = 'a'.repeat(64);
const good = { versionCode: 4, versionName: '1.3.0', apkUrl: 'https://github.com/YOUCEF-MADOUI/DZ-rami/releases/download/v1.3.0/dz-rami.apk', sha256: SHA };

describe('parseManifest', () => {
  it('parses a valid manifest', () => {
    expect(parseManifest(good)).toEqual(good);
  });

  it.each([
    ['versionCode 0', { ...good, versionCode: 0 }],
    ['versionCode not an integer', { ...good, versionCode: 4.5 }],
    ['http link', { ...good, apkUrl: 'http://example.com/a.apk' }],
    ['sha256 of 63 chars', { ...good, sha256: 'a'.repeat(63) }],
    ['sha256 in capitals', { ...good, sha256: 'A'.repeat(64) }],
    ['missing versionName', { versionCode: 4, apkUrl: good.apkUrl, sha256: SHA }],
    ['null', null],
    ['array', [good]],
  ])('rejects %s', (_label, raw) => {
    expect(parseManifest(raw)).toBeNull();
  });
});

describe('needsUpdate', () => {
  const m = good as UpdateManifest;
  it('only when the published version is newer', () => {
    expect(needsUpdate(3, m)).toBe(true);
    expect(needsUpdate(4, m)).toBe(false);
    expect(needsUpdate(5, m)).toBe(false);
  });
  it('never without a manifest', () => {
    expect(needsUpdate(3, null)).toBe(false);
  });
});

describe('fetchManifest', () => {
  const asFetch = (fn: (url: string, init?: RequestInit) => Promise<Response>) => fn as unknown as typeof fetch;

  it('reads the manifest with cache no-store', async () => {
    let seen: RequestInit | undefined;
    let url = '';
    const m = await fetchManifest(asFetch(async (u, init) => { url = u; seen = init; return new Response(JSON.stringify(good)); }));
    expect(m).toEqual(good);
    expect(url).toBe(MANIFEST_URL);
    expect(seen?.cache).toBe('no-store');
  });

  it('returns null on a network error', async () => {
    expect(await fetchManifest(asFetch(async () => { throw new TypeError('Failed to fetch'); }))).toBeNull();
  });

  it('returns null on a timeout', async () => {
    expect(await fetchManifest(asFetch(() => new Promise(() => {})), MANIFEST_URL, 20)).toBeNull();
  });

  it('returns null on HTTP 404', async () => {
    expect(await fetchManifest(asFetch(async () => new Response('nope', { status: 404 })))).toBeNull();
  });

  it('returns null on invalid JSON', async () => {
    expect(await fetchManifest(asFetch(async () => new Response('{oops')))).toBeNull();
  });
});
