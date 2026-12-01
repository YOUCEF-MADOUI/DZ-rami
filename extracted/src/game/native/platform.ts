/**
 * True only inside the Android app. `@capacitor/core` also defines
 * `window.Capacitor` on the web, so its presence alone proves nothing:
 * only a native runtime answers `isNativePlatform()` with true.
 */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  const capacitor = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  try {
    return !!capacitor?.isNativePlatform?.();
  } catch {
    return false;
  }
}
