/**
 * 1.5.0: is this device on a mobile network? Only Android browsers/WebViews
 * report it (Network Information API); unknown means "not cellular".
 * Voice and camera go phone to phone and usually fail on 4G (carrier NAT).
 */
export function isCellular(): boolean {
  try {
    const connection = (navigator as Navigator & { connection?: { type?: string } }).connection;
    return connection?.type === "cellular";
  } catch {
    return false;
  }
}
