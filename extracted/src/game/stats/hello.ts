import { apiBase } from "../online/api-base";
import { isNativeApp } from "../native/platform";
import { APP_VERSION } from "../app-version";

const DEVICE_KEY = "dz-rami:device";
const DAY_KEY = "dz-rami:hello-day";

function deviceId(): string {
  let id = window.localStorage.getItem(DEVICE_KEY);
  if (!id || !/^[0-9a-f]{32}$/.test(id)) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    id = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    window.localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

/**
 * 1.5.0: tells the server "this device opened DZ-rami today", once per UTC
 * day. Only a random id is sent (the server adds the country). Errors are
 * ignored: stats never get in the way of playing.
 */
export async function sendHello(fetchFn: typeof fetch = fetch, now = Date.now()): Promise<void> {
  try {
    const day = new Date(now).toISOString().slice(0, 10);
    if (window.localStorage.getItem(DAY_KEY) === day) return;
    const res = await fetchFn(`${apiBase()}/api/hello`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device: deviceId(), platform: isNativeApp() ? "android" : "web", version: APP_VERSION }),
    });
    if (res.ok) window.localStorage.setItem(DAY_KEY, day);
  } catch {
    // Offline, storage disabled…: try again next launch.
  }
}
