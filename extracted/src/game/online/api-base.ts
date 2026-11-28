/**
 * Where the online server lives.
 *
 * The website is served by the same Cloudflare Worker as `/ws`, so the base is
 * empty by default and the WebSocket follows the page's origin. The Android
 * build (Capacitor) points at the hosted HTTPS server through
 * `NEXT_PUBLIC_API_BASE`, inlined at build time.
 *
 * Only the online mode is affected. Solo, 2-versus-2 and local pass-and-play
 * never touch the network.
 */
export function apiBase(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE ?? "";
  return raw.trim().replace(/\/+$/, "");
}

/** WebSocket endpoint of the online server (`wss://` on HTTPS). */
export function wsUrl(): string {
  const base = apiBase();
  const origin = base || `${window.location.protocol}//${window.location.host}`;
  return `${origin.replace(/^http/, "ws")}/ws`;
}
