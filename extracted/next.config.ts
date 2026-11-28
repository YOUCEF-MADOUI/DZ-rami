import type { NextConfig } from "next";

/**
 * One fully static export (`out/`) for both the website and the Android app
 * (Capacitor). There is no Next.js server any more: online multiplayer is
 * served by the Cloudflare Worker (`worker/`), which also hosts `out/`.
 */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  allowedDevOrigins: ["*.e2b.app"],
  // Keep the development badge away from the bottom Menu control.
  devIndicators: { position: "top-right" },
};

export default nextConfig;
