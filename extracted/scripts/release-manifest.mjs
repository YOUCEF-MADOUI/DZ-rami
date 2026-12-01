#!/usr/bin/env node
/**
 * Writes public/version.json, read by the app at each launch (mandatory
 * update). Run it AFTER building the signed APK and BEFORE deploying the site:
 *
 *   npm run release:manifest                 (APK: ../apk/dz-rami.apk)
 *   npm run release:manifest -- --apk path/to/app-release.apk
 *
 * Release order: APK → manifest → GitHub release v<versionName> with the APK
 * → `npm run build && npm run worker:deploy`. The site must never announce a
 * version whose APK is not published yet.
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

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const index = process.argv.indexOf("--apk");
  const apk = index >= 0 && process.argv[index + 1] ? resolve(process.argv[index + 1]) : resolve(root, "..", "apk", "dz-rami.apk");
  const version = readVersion(readFileSync(join(root, "android", "app", "build.gradle"), "utf8"));
  const sha256 = createHash("sha256").update(readFileSync(apk)).digest("hex");
  const manifest = buildManifest({ ...version, sha256 });
  writeFileSync(join(root, "public", "version.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`✔ public/version.json : ${version.versionName} (code ${version.versionCode}), SHA-256 ${sha256}`);
  console.log(`  APK lu : ${apk}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
