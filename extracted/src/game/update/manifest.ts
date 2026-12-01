/**
 * Version manifest published with the site (`version.json`): the latest APK,
 * where to download it and its SHA-256. Anything unexpected reads as "no
 * manifest" so a broken or unreachable site never locks players out.
 */
export interface UpdateManifest {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256: string;
}

export const MANIFEST_URL = "https://rami.livereon.com/version.json";

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function parseManifest(raw: unknown): UpdateManifest | null {
  if (!isRecord(raw)) return null;
  const { versionCode, versionName, apkUrl, sha256 } = raw;
  if (typeof versionCode !== "number" || !Number.isInteger(versionCode) || versionCode <= 0) return null;
  if (typeof versionName !== "string" || !versionName.trim()) return null;
  if (typeof apkUrl !== "string" || !/^https:\/\/\S+$/.test(apkUrl)) return null;
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  return { versionCode, versionName, apkUrl, sha256 };
}

export function needsUpdate(localCode: number, manifest: UpdateManifest | null): boolean {
  return !!manifest && manifest.versionCode > localCode;
}

export async function fetchManifest(
  fetchImpl: typeof fetch,
  url: string = MANIFEST_URL,
  timeoutMs = 8000,
): Promise<UpdateManifest | null> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve(null);
    }, timeoutMs);
  });
  const attempt = (async () => {
    try {
      const res = await fetchImpl(url, { cache: "no-store", signal: abort.signal });
      if (!res.ok) return null;
      return parseManifest(await res.json());
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([attempt, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
