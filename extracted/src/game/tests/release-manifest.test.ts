// @vitest-environment node
// scripts/release-manifest.mjs writes public/version.json for the update check.
import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS module without types
import { readVersion, buildManifest, verifyRemoteApk } from '../../../scripts/release-manifest.mjs';
import { createHash } from 'node:crypto';
import { parseManifest } from '../update/manifest';

const gradle = `android {\n    defaultConfig {\n        versionCode 4\n        versionName "1.3.0"\n    }\n}`;

describe('release manifest', () => {
  it('reads the version from build.gradle', () => {
    expect(readVersion(gradle)).toEqual({ versionCode: 4, versionName: '1.3.0' });
  });

  it('links the APK of this exact release and keeps the SHA-256', () => {
    const m = buildManifest({ versionCode: 4, versionName: '1.3.0', sha256: 'b'.repeat(64) });
    expect(m).toEqual({
      versionCode: 4,
      versionName: '1.3.0',
      apkUrl: 'https://github.com/YOUCEF-MADOUI/DZ-rami/releases/download/v1.3.0/dz-rami.apk',
      sha256: 'b'.repeat(64),
    });
  });

  it('produces what the app accepts', () => {
    expect(parseManifest(buildManifest({ versionCode: 4, versionName: '1.3.0', sha256: 'c'.repeat(64) }))).not.toBeNull();
  });

  it('refuses a build.gradle without a version', () => {
    expect(() => readVersion('android {}')).toThrow();
  });
});

describe('verifyRemoteApk (the site must never announce a missing APK)', () => {
  const bytes = new TextEncoder().encode('fake apk bytes');
  const sha = createHash('sha256').update(bytes).digest('hex');
  const fetchOk = (async () => new Response(bytes)) as unknown as typeof fetch;

  it('accepts a published APK with the same SHA-256', async () => {
    expect(await verifyRemoteApk('https://x/dz.apk', sha, fetchOk)).toEqual({ ok: true });
  });
  it('refuses an APK that is not published yet (404)', async () => {
    const f = (async () => new Response('Not Found', { status: 404 })) as unknown as typeof fetch;
    expect(await verifyRemoteApk('https://x/dz.apk', sha, f)).toEqual({ ok: false, reason: 'HTTP 404' });
  });
  it('refuses a published APK that differs from the local one', async () => {
    expect(await verifyRemoteApk('https://x/dz.apk', 'f'.repeat(64), fetchOk)).toMatchObject({ ok: false });
  });
  it('refuses when the download fails', async () => {
    const f = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await verifyRemoteApk('https://x/dz.apk', sha, f)).toMatchObject({ ok: false });
  });
});
