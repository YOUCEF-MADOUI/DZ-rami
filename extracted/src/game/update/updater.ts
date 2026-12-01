/**
 * Native side of the mandatory update (Java plugin `ApkUpdater` in
 * android/app): downloads the APK into the app cache, checks its SHA-256 and
 * opens the Android installer. Only used inside the Android app.
 */
import { registerPlugin } from "@capacitor/core";

export type DownloadResult = { ok: true } | { ok: false; reason: "corrupt" | "network" };

export interface ApkUpdaterPlugin {
  download(options: { url: string; sha256: string }): Promise<DownloadResult>;
  canInstall(): Promise<{ value: boolean }>;
  openInstallSettings(): Promise<void>;
  install(): Promise<void>;
  addListener(event: "progress", cb: (p: { percent: number }) => void): Promise<{ remove(): void }>;
}

export const ApkUpdater = registerPlugin<ApkUpdaterPlugin>("ApkUpdater");
