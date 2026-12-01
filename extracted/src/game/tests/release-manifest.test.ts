// @vitest-environment node
// scripts/release-manifest.mjs writes public/version.json for the update check.
import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS module without types
import { readVersion, buildManifest } from '../../../scripts/release-manifest.mjs';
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
