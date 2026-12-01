// The web build may load @capacitor/core (which defines window.Capacitor):
// only a native runtime counts as the Android app.
import { afterEach, describe, expect, it } from 'vitest';
import { isNativeApp } from '../native/platform';
import { adPlatform } from '../ads/config';

const w = window as unknown as { Capacitor?: unknown };
afterEach(() => { delete w.Capacitor; });

describe('isNativeApp', () => {
  it('is false without Capacitor', () => {
    expect(isNativeApp()).toBe(false);
    expect(adPlatform()).toBe('web');
  });
  it('is false when @capacitor/core runs on the web', () => {
    w.Capacitor = { isNativePlatform: () => false, Plugins: {} };
    expect(isNativeApp()).toBe(false);
    expect(adPlatform()).toBe('web');
  });
  it('is true inside the Android app', () => {
    w.Capacitor = { isNativePlatform: () => true, Plugins: {} };
    expect(isNativeApp()).toBe(true);
    expect(adPlatform()).toBe('android');
  });
});
