#!/usr/bin/env node
/**
 * Writes public/version.json, read by the app at each launch (mandatory
 * update). Run it AFTER publishing the GitHub release with the signed APK,
 * and BEFORE deploying the site. It downloads the published APK and refuses
 * to write anything unless its SHA-256 matches the local APK:
 *
 *   npm run release:manifest                 (APK: ../apk/dz-rami.apk)
 *   npm run release:manifest -- --apk path/to/app-release.apk
 *
 * Release order: APK → GitHub release v<versionName> with the APK → this
 * script → `npm run build && npm run worker:deploy`. The site must never
 * announce a version whose APK is not published (every player would be
 * blocked on a failing download).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = "YOUCEF-MADOUI/DZ-rami";

export function readVersion(gradleText) {
  const code = /versionCode\s+(\d+)/.exec(gradleText);
  const name = /versionName\s+"([^"]+)"/.exec(gradleText);
  if (!code || !name) throw new Error("versionCode / versionName introuvables dans build.gradle");
  return { versionCode: Number(code[1]), versionName: name[1] };
}

export function buildManifest({ versionCode, versionName, sha256 }) {
  return {
    versionCode,
    versionName,
    apkUrl: `https://github.com/${REPO}/releases/download/v${versionName}/dz-rami.apk`,
    sha256,
  };
}

/** Downloads the published APK and compares its SHA-256 with the local one. */
export async function verifyRemoteApk(apkUrl, sha256, fetchImpl = globalThis.fetch) {
  try {
    const res = await fetchImpl(apkUrl, { redirect: "follow", cache: "no-store" });
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const remote = createHash("sha256").update(Buffer.from(await res.arrayBuffer())).digest("hex");
    return remote === sha256 ? { ok: true } : { ok: false, reason: `SHA-256 différent (${remote})` };
  } catch (error) {
    return { ok: false, reason: `téléchargement impossible (${error?.message ?? error})` };
  }
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const index = process.argv.indexOf("--apk");
  const apk = index >= 0 && process.argv[index + 1] ? resolve(process.argv[index + 1]) : resolve(root, "..", "apk", "dz-rami.apk");
  const version = readVersion(readFileSync(join(root, "android", "app", "build.gradle"), "utf8"));
  const sha256 = createHash("sha256").update(readFileSync(apk)).digest("hex");
  const manifest = buildManifest({ ...version, sha256 });
  const check = await verifyRemoteApk(manifest.apkUrl, sha256);
  if (!check.ok) {
    console.error(`✖ ${manifest.apkUrl} : ${check.reason}`);
    console.error("  Publie d'abord la release GitHub v" + version.versionName + " avec ce même APK, puis relance.");
    process.exit(1);
  }
  writeFileSync(join(root, "public", "version.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`✔ public/version.json : ${version.versionName} (code ${version.versionCode}), SHA-256 ${sha256}`);
  console.log(`  APK lu : ${apk} — identique à l'APK publié sur GitHub.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
