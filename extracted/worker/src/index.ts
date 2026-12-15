/**
 * Entry Worker: `/ws` upgrades to the single RamiServer Durable Object,
 * `/healthz` answers "ok", `/api/stats` returns the ad counter and player counts, `/api/hello` records a daily visit, everything else is the static site (assets).
 */
export { RamiServer } from "./rami-server";

export interface Env {
  RAMI: DurableObjectNamespace;
  ASSETS: Fetcher;
  PUBLIC_HOST: string;
  DEV_ORIGINS: string;
  /** Cloudflare Realtime TURN key (secrets set by the owner with `wrangler secret put`). */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /** 1.7.0 Web Push: public VAPID key (var) and its private scalar (secret). */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** 1.7.0 FCM (APK notifications): Firebase service account JSON (secret). */
  FCM_SERVICE_ACCOUNT?: string;
  /** 1.8.2: password of the player list on /stats (secret, 12 characters or more). */
  STATS_PASSWORD?: string;
}

/** Origins allowed to open the WebSocket. */
export function allowedOrigins(env: Pick<Env, "PUBLIC_HOST" | "DEV_ORIGINS">): Set<string> {
  const origins = new Set(["https://localhost", "capacitor://localhost"]);
  const host = env.PUBLIC_HOST?.trim();
  if (host) origins.add(`https://${host}`);
  for (const origin of (env.DEV_ORIGINS ?? "").split(",")) if (origin.trim()) origins.add(origin.trim());
  return origins;
}

/**
 * Update manifest read by the Android app at each launch. The app runs at
 * https://localhost, so the response needs CORS; never cached, and never the
 * SPA fallback page if the file is missing (the app would then fail open).
 */
async function versionManifest(request: Request, env: Env): Promise<Response> {
  const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
  const asset = await env.ASSETS.fetch(request);
  const isJson = asset.ok && (asset.headers.get("Content-Type") ?? "").includes("json");
  if (!isJson) return new Response("Introuvable", { status: 404, headers });
  return new Response(asset.body, { status: 200, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") return new Response("ok", { headers: { "Cache-Control": "no-store" } });
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
        return new Response("WebSocket attendu.", { status: 426 });
      const origin = request.headers.get("Origin") ?? "";
      if (!allowedOrigins(env).has(origin)) return new Response("Origine refusée.", { status: 403 });
      return env.RAMI.get(env.RAMI.idFromName("main")).fetch(request);
    }
    if (url.pathname === "/version.json") return versionManifest(request, env);
    if (url.pathname === "/api/push-key")
      // 1.7.0: public VAPID key for the site's push subscription (empty = notifications off).
      return Response.json(
        { key: env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY ?? "" : "" },
        { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } },
      );
    if (url.pathname === "/api/turn") {
      // The app (https://localhost) sends an Authorization header: answer the preflight.
      if (request.method === "OPTIONS")
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET",
            "Access-Control-Allow-Headers": "Authorization",
            "Access-Control-Max-Age": "86400",
          },
        });
      return env.RAMI.get(env.RAMI.idFromName("main")).fetch(request);
    }
    if (url.pathname === "/api/stats" || url.pathname === "/api/stats/players") return env.RAMI.get(env.RAMI.idFromName("main")).fetch(request);
    if (url.pathname === "/api/hello") {
      // Sent by the app (https://localhost) and the site: JSON body, so a preflight.
      if (request.method === "OPTIONS")
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "POST",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "86400",
          },
        });
      if (request.method !== "POST") return new Response("POST attendu.", { status: 405 });
      return env.RAMI.get(env.RAMI.idFromName("main")).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
