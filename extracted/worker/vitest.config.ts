import path from "node:path";
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../src") } },
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { PUBLIC_HOST: "rami.example.com", DEV_ORIGINS: "", STATS_PASSWORD: "mot-de-passe-de-test" } },
    }),
  ],
});
