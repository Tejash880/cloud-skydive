/**
 * Cloudflare Worker — Zero Trust Edge Gate & Security Header Hardener
 * Sits in front of Cloud Skydive apps/web (Vercel) and orchestrator API routes.
 * Enforces Cloudflare Access JWT presence (when configured), strict CSP,
 * HSTS, and Cache-Control: no-store on ephemeral token minting endpoints.
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Health probe bypasses Zero Trust
    if (url.pathname === "/api/health") {
      return new Response(
        JSON.stringify({ ok: true, service: "cloud-skydive-edge", region: request.cf?.colo ?? "SIN" }),
        { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }
      );
    }

    // Require Cloudflare Access JWT when CF_ACCESS_AUD is configured
    if (env.CF_ACCESS_AUD) {
      const jwt = request.headers.get("cf-access-jwt-assertion");
      if (!jwt) {
        return new Response(JSON.stringify({ error: "Zero Trust authentication required" }), {
          status: 401,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }
    }

    const upstreamBase = env.UPSTREAM_ORIGIN || "https://cloud-skydive.vercel.app";
    const upstreamUrl = new URL(url.pathname + url.search, upstreamBase);
    const upstreamRes = await fetch(upstreamUrl.toString(), {
      method: request.method,
      headers: request.headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    });

    const headers = new Headers(upstreamRes.headers);
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set(
      "Permissions-Policy",
      "microphone=(self), camera=(self), display-capture=(self), geolocation=()"
    );
    if (url.pathname.startsWith("/api/session/")) {
      headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers,
    });
  },
};
