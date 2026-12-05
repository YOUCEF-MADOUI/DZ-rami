// The APK only offers notifications when it was built with Firebase
// (android/app/google-services.json): without it, the native plugin throws and
// the Capacitor bridge turns that into a crash.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../native/platform', () => ({ isNativeApp: () => true }));

afterEach(() => vi.unstubAllEnvs());

describe('native push support (1.7.0)', () => {
  it('APK built without Firebase: notifications are not offered', async () => {
    vi.stubEnv('NEXT_PUBLIC_NATIVE_PUSH', '');
    const { pushSupport } = await import('../social/push-client');
    expect(pushSupport()).toBe('unsupported');
  });

  it('APK built with Firebase: native notifications', async () => {
    vi.stubEnv('NEXT_PUBLIC_NATIVE_PUSH', '1');
    const { pushSupport } = await import('../social/push-client');
    expect(pushSupport()).toBe('native');
  });
});
