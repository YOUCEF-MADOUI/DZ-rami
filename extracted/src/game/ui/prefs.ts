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

/** 1.5.0: the start-up tutorial is shown once per device. */
const TUTORIAL_KEY = "dz-rami:tutorial-seen";

export function tutorialSeen(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_KEY) !== null;
  } catch {
    return true; // No storage: don't show it on every launch.
  }
}

export function markTutorialSeen(): void {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, "1");
  } catch {
    // Not remembered.
  }
}

export function resetTutorial(): void {
  try {
    window.localStorage.removeItem(TUTORIAL_KEY);
  } catch {
    // Nothing to forget.
  }
}
