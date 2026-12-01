/**
 * Mandatory update state machine (pure: the native plugin and the manifest
 * are injected). States: checking → ok | required → downloading →
 * needs-permission → installing; errors stay blocking with "Réessayer".
 */
import { needsUpdate, type UpdateManifest } from "./manifest";
import type { ApkUpdaterPlugin } from "./updater";

export type UpdateState =
  | { step: "checking" }
  | { step: "ok" }
  | { step: "required"; manifest: UpdateManifest }
  | { step: "downloading"; manifest: UpdateManifest; percent: number }
  | { step: "needs-permission"; manifest: UpdateManifest }
  | { step: "installing"; manifest: UpdateManifest }
  | { step: "error"; manifest: UpdateManifest; message: string };

export const CORRUPT_MESSAGE = "Le fichier téléchargé est abîmé. Réessaie.";
export const NETWORK_MESSAGE = "Téléchargement interrompu. Vérifie ta connexion puis réessaie.";

/**
 * versionCode of the installed app (Capacitor `App.getInfo().build`).
 * Throws when unreadable: the flow then lets the player in, instead of
 * treating it as 0 (which would force a reinstall at every launch).
 */
export function parseBuild(build: unknown): number {
  const text = typeof build === "number" ? String(build) : typeof build === "string" ? build.trim() : "";
  if (!/^[1-9]\d*$/.test(text)) throw new Error(`Version installée illisible : ${String(build)}`);
  return Number(text);
}

export interface UpdateDeps {
  localCode(): Promise<number>;
  fetchManifest(): Promise<UpdateManifest | null>;
  updater: ApkUpdaterPlugin;
}

export class UpdateFlow {
  private state: UpdateState = { step: "checking" };
  private busy = false;

  constructor(
    private deps: UpdateDeps,
    private onChange: (state: UpdateState) => void,
  ) {}

  private set(state: UpdateState) {
    this.state = state;
    this.onChange(state);
  }

  private manifest(): UpdateManifest | null {
    return "manifest" in this.state ? this.state.manifest : null;
  }

  async start(): Promise<void> {
    this.set({ step: "checking" });
    try {
      const [local, manifest] = await Promise.all([this.deps.localCode(), this.deps.fetchManifest()]);
      this.set(manifest && needsUpdate(local, manifest) ? { step: "required", manifest } : { step: "ok" });
    } catch {
      // Version unreadable: never lock the player out.
      this.set({ step: "ok" });
    }
  }

  async update(): Promise<void> {
    const manifest = this.manifest();
    if (!manifest || this.busy) return;
    this.busy = true;
    this.set({ step: "downloading", manifest, percent: 0 });
    let listener: { remove(): void } | null = null;
    try {
      listener = await this.deps.updater.addListener("progress", ({ percent }) =>
        this.set({ step: "downloading", manifest, percent: Math.max(0, Math.min(100, Math.round(percent))) }),
      );
      const result = await this.deps.updater.download({ url: manifest.apkUrl, sha256: manifest.sha256 });
      if (!result.ok) {
        this.set({ step: "error", manifest, message: result.reason === "corrupt" ? CORRUPT_MESSAGE : NETWORK_MESSAGE });
        return;
      }
      await this.installOrAsk(manifest);
    } catch {
      this.set({ step: "error", manifest, message: NETWORK_MESSAGE });
    } finally {
      listener?.remove();
      this.busy = false;
    }
  }

  private async installOrAsk(manifest: UpdateManifest) {
    const { value } = await this.deps.updater.canInstall();
    if (!value) {
      this.set({ step: "needs-permission", manifest });
      return;
    }
    this.set({ step: "installing", manifest });
    await this.deps.updater.install();
  }

  async openSettings(): Promise<void> {
    await this.deps.updater.openInstallSettings();
  }

  /** The app is back in front: from the settings screen, or from the installer. */
  async resumed(): Promise<void> {
    const manifest = this.manifest();
    if (!manifest) return;
    if (this.state.step === "needs-permission") {
      try {
        await this.installOrAsk(manifest);
      } catch {
        this.set({ step: "error", manifest, message: NETWORK_MESSAGE });
      }
    } else if (this.state.step === "installing") {
      // Still running this old version: the player cancelled the installer.
      // The checked file stays in the cache, so "Mettre à jour" is instant.
      this.set({ step: "required", manifest });
    }
  }
}
