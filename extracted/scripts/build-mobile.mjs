#!/usr/bin/env node
/**
 * Static export for the Android shell (Capacitor), with the address of the
 * online server baked in.
 *
 *   npm run build:mobile
 *   npm run build:mobile -- --api-base https://rami.example.com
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
const result = spawnSync("npx", ["next", "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_API_BASE: apiBase },
  shell: process.platform === "win32",
});
if (result.status !== 0) process.exit(result.status ?? 1);
if (!existsSync(join(outDir, "index.html"))) {
  console.error("✖ L’export statique n’a produit aucun out/index.html.");
  process.exit(1);
}
console.log(
  `\n✔ Export prêt dans out/ ${apiBase ? "(en ligne activé)" : ""}` +
    "\n  Étape suivante : npx cap sync android && cd android && ./gradlew assembleRelease",
);
