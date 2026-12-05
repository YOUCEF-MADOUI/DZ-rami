#!/usr/bin/env node
/**
 * 1.7.0 — Web Push keys for the site's notifications. Run by the owner:
 *   npm run push:keys
 * Generates a VAPID key pair, writes the PUBLIC key into worker/wrangler.jsonc
 * (VAPID_PUBLIC_KEY) and pipes the PRIVATE key straight into
 * `wrangler secret put VAPID_PRIVATE_KEY`. The private key is never printed
 * nor written to disk. Then redeploy: npm run worker:deploy
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const config = path.join(root, "worker", "wrangler.jsonc");
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");

const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)));
const privateKey = (await crypto.subtle.exportKey("jwk", keys.privateKey)).d;

const child = spawn("npx", ["wrangler", "secret", "put", "VAPID_PRIVATE_KEY"], {
  cwd: path.join(root, "worker"),
  stdio: ["pipe", "inherit", "inherit"],
  shell: process.platform === "win32",
});
child.stdin.end(privateKey);
const code = await new Promise((resolve) => child.on("close", resolve));
if (code !== 0) {
  console.error("wrangler secret put a échoué : rien n'a été modifié.");
  process.exit(1);
}
const text = readFileSync(config, "utf8");
const next = text.replace(/"VAPID_PUBLIC_KEY":\s*"[^"]*"/, `"VAPID_PUBLIC_KEY": "${publicKey}"`);
if (next === text && !text.includes(publicKey)) {
  console.error("VAPID_PUBLIC_KEY introuvable dans worker/wrangler.jsonc.");
  process.exit(1);
}
writeFileSync(config, next);
console.log(`Clé publique écrite dans worker/wrangler.jsonc. Redéploie : npm run worker:deploy`);
