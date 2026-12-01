/**
 * Display preferences of this device. They only change what is shown on
 * screen, never the game rules (the SUITE still applies when it is hidden).
 */
const SHOW_SUITE_KEY = "dz-rami:show-suite";

export function showSuite(): boolean {
  try {
    return window.localStorage.getItem(SHOW_SUITE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setShowSuite(on: boolean): void {
  try {
    window.localStorage.setItem(SHOW_SUITE_KEY, on ? "on" : "off");
  } catch {
    // Not remembered: applies until the app closes.
  }
}
