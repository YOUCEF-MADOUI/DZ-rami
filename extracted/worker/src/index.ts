/**
 * Entry Worker: `/ws` upgrades to the single RamiServer Durable Object,
 * `/healthz` answers "ok", `/api/stats` returns the ad counter, everything else is the static site (assets).
 */
export { RamiServer } from "./rami-server";

export interface Env {
  RAMI: DurableObjectNamespace;
  ASSETS: Fetcher;
  PUBLIC_HOST: string;
  DEV_ORIGINS: string;
}

/** Origins allowed to open the WebSocket. */
export function allowedOrigins(env: Pick<Env, "PUBLIC_HOST" | "DEV_ORIGINS">): Set<string> {
  const origins = new Set(["https://localhost", "capacitor://localhost"]);
  const host = env.PUBLIC_HOST?.trim();
  if (host) origins.add(`https://${host}`);
  for (const origin of (env.DEV_ORIGINS ?? "").split(",")) if (origin.trim()) origins.add(origin.trim());
  return origins;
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
    if (url.pathname === "/api/stats") return env.RAMI.get(env.RAMI.idFromName("main")).fetch(request);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
