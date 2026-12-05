#!/usr/bin/env node
/**
 * Static export for the Android shell (Capacitor), with the address of the
 * online server baked in.
 *
 *   npm run build:mobile
 *   npm run build:mobile -- --api-base https://rami.example.com
 *   npm run android:sync -- --api-base https://rami.example.com   (export + cap sync)
 *
 * Only the online mode uses `NEXT_PUBLIC_API_BASE`; solo, 2v2 and local
 * multiplayer are fully offline. The website itself is built with
 * `npm run build` (same export, server = the page's own origin).
 */
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "out");

/** `--api-base URL` (or NEXT_PUBLIC_API_BASE) points the APK at the hosted server. */
function apiBaseFromArgs() {
  const index = process.argv.indexOf("--api-base");
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return process.env.NEXT_PUBLIC_API_BASE ?? "";
}

const apiBase = apiBaseFromArgs().trim().replace(/\/+$/, "");
if (apiBase && !/^https:\/\//.test(apiBase)) {
  console.error("✖ NEXT_PUBLIC_API_BASE doit être une URL HTTPS (ex. https://rami.example.com).");
  process.exit(1);
}

console.log(
  apiBase
    ? `▶ Export Android — serveur en ligne : ${apiBase}`
    : "▶ Export statique — serveur en ligne = origine de la page",
);

rmSync(outDir, { recursive: true, force: true });
// 1.7.0: notifications only when the APK is built with Firebase (the plugin crashes without it).
const nativePush = existsSync(new URL("../android/app/google-services.json", import.meta.url));
console.log(nativePush
  ? "✔ google-services.json trouvé : notifications activées dans l'APK."
  : "ℹ Pas de android/app/google-services.json : l'APK n'aura pas les notifications (voir docs/online-multiplayer.md).");
const result = spawnSync("npx", ["next", "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_API_BASE: apiBase, NEXT_PUBLIC_NATIVE_PUSH: nativePush ? "1" : "" },
  shell: process.platform === "win32",
});
if (result.status !== 0) process.exit(result.status ?? 1);
if (!existsSync(join(outDir, "index.html"))) {
  console.error("✖ L’export statique n’a produit aucun out/index.html.");
  process.exit(1);
}
console.log(`\n✔ Export prêt dans out/ ${apiBase ? `(serveur en ligne : ${apiBase})` : ""}`);

// `--sync` copies the export into the Android project (same arguments, so
// `npm run android:sync -- --api-base …` really reaches the export).
if (process.argv.includes("--sync")) {
  const sync = spawnSync("npx", ["cap", "sync", "android"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (sync.status !== 0) process.exit(sync.status ?? 1);
  console.log("✔ Copié dans android/ — étape suivante : cd android && ./gradlew assembleRelease");
} else {
  console.log("  Étape suivante : npx cap sync android && cd android && ./gradlew assembleRelease");
}
