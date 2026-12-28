/**
 * Cloudflare Worker — Zero Trust Edge Gate & Security Header Hardener
 * Sits in front of Cloud Skydive apps/web (Vercel) and orchestrator API routes.
 * Performs cryptographic RS256 JWKS verification of `cf-access-jwt-assertion`
 * against `https://${env.CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`, checks
 * `aud`, `exp`, and `nbf`, caches JWKS, and applies strict security headers.
 */

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
let jwksCache = { domain: "", fetchedAt: 0, keys: [] };

function base64UrlToUint8Array(input) {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtSegment(segment) {
  const text = new TextDecoder().decode(base64UrlToUint8Array(segment));
  return JSON.parse(text);
}

function normalizeTeamDomain(rawDomain) {
  return String(rawDomain || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
}

async function fetchJwksKeys(teamDomain, forceRefresh = false) {
  const now = Date.now();
  if (
    !forceRefresh &&
    jwksCache.domain === teamDomain &&
    jwksCache.keys.length > 0 &&
    now - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS
  ) {
    return jwksCache.keys;
  }

  const certsUrl = `https://${teamDomain}/cdn-cgi/access/certs`;
  const resp = await fetch(certsUrl, { headers: { Accept: "application/json" } });
  if (!resp.ok) {
    throw new Error(`JWKS fetch failed (${resp.status})`);
  }
  const data = await resp.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  jwksCache = { domain: teamDomain, fetchedAt: now, keys };
  return keys;
}

async function verifyAccessJwt(token, env) {
  const teamDomain = normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN);
  if (!teamDomain) {
    return { valid: false, reason: "missing_cf_access_team_domain" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return { valid: false, reason: "malformed_jwt" };
  }
  const [headerB64, payloadB64, signatureB64] = parts;

  let header;
  let payload;
  try {
    header = decodeJwtSegment(headerB64);
    payload = decodeJwtSegment(payloadB64);
  } catch {
    return { valid: false, reason: "invalid_jwt_encoding" };
  }

  if (header?.alg !== "RS256" || !header?.kid) {
    return { valid: false, reason: "unsupported_jwt_alg_or_missing_kid" };
  }

  let keys = await fetchJwksKeys(teamDomain, false);
  let jwk = keys.find((k) => k.kid === header.kid && k.kty === "RSA");
  if (!jwk) {
    // Key rotation: retry once with a fresh JWKS fetch
    keys = await fetchJwksKeys(teamDomain, true);
    jwk = keys.find((k) => k.kid === header.kid && k.kty === "RSA");
  }
  if (!jwk) {
    return { valid: false, reason: "signing_key_not_found" };
  }

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signatureBytes = base64UrlToUint8Array(signatureB64);
  const signatureValid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    signatureBytes,
    signingInput
  );
  if (!signatureValid) {
    return { valid: false, reason: "invalid_signature" };
  }

  const aud = payload?.aud;
  const audMatches = Array.isArray(aud)
    ? aud.includes(env.CF_ACCESS_AUD)
    : aud === env.CF_ACCESS_AUD;
  if (!audMatches) {
    return { valid: false, reason: "invalid_audience" };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload?.exp !== "number" || nowSec >= payload.exp) {
    return { valid: false, reason: "token_expired" };
  }
  if (typeof payload?.nbf === "number" && nowSec < payload.nbf) {
    return { valid: false, reason: "token_not_yet_valid" };
  }

  return { valid: true, payload };
}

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

    // Cryptographically verify Cloudflare Access RS256 JWT when CF_ACCESS_AUD is configured
    if (env.CF_ACCESS_AUD) {
      const jwt = request.headers.get("cf-access-jwt-assertion");
      if (!jwt) {
        return new Response(JSON.stringify({ error: "Zero Trust authentication required" }), {
          status: 401,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }
      try {
        const verification = await verifyAccessJwt(jwt, env);
        if (!verification.valid) {
          return new Response(
            JSON.stringify({ error: "Invalid Zero Trust token", reason: verification.reason }),
            { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store" } }
          );
        }
      } catch {
        return new Response(JSON.stringify({ error: "Zero Trust verification failed" }), {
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
