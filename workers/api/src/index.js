const ALLOWED_KINDS = new Set(["product", "raffle"]);
const MAX_ANNOUNCEMENTS = 50;
const OFFICIAL_HOSTS = new Set(["pokemonkorea.co.kr", "www.pokemonkorea.co.kr", "pokemoncard.co.kr", "www.pokemoncard.co.kr"]);

function isOfficialAnnouncement(row) {
  try {
    const parsed = new URL(row.url);
    return parsed.protocol === "https:" && OFFICIAL_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function json(data, status = 200, origin = null) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  };
  if (origin) {
    headers["access-control-allow-origin"] = origin;
    headers["vary"] = "Origin";
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function corsOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  const allowed = (env.ALLOWED_ORIGINS || "https://euseong1013.github.io")
    .split(",").map(value => value.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : false;
}

export default {
  async fetch(request, env) {
    const origin = corsOrigin(request, env);
    if (origin === false) return json({ error: "origin_not_allowed" }, 403);

    if (request.method === "OPTIONS") {
      if (!origin) return new Response(null, { status: 204 });
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "600",
          "vary": "Origin",
        },
      });
    }

    const url = new URL(request.url);
    if (request.method !== "GET") {
      return json({ error: "method_not_allowed" }, 405, origin);
    }

    if (url.pathname === "/api/v1/health") {
      try {
        await env.DB.prepare("SELECT 1 AS ok").first();
        return json({ status: "ok", database: "connected" }, 200, origin);
      } catch {
        return json({ status: "unavailable", database: "unavailable" }, 503, origin);
      }
    }

    if (url.pathname === "/api/v1/announcements") {
      try {
        const requestedLimit = Number(url.searchParams.get("limit") || 20);
        const limit = Number.isInteger(requestedLimit)
          ? Math.max(1, Math.min(requestedLimit, MAX_ANNOUNCEMENTS))
          : 20;
        const kind = url.searchParams.get("kind");
        if (kind && !ALLOWED_KINDS.has(kind)) {
          return json({ error: "invalid_kind" }, 400, origin);
        }

        const query = kind
          ? env.DB.prepare(
              "SELECT id, title, url, kind, published_at, release_date, application_end_at FROM announcements WHERE active = 1 AND kind = ? ORDER BY published_at DESC LIMIT ?"
            ).bind(kind, limit)
          : env.DB.prepare(
              "SELECT id, title, url, kind, published_at, release_date, application_end_at FROM announcements WHERE active = 1 ORDER BY published_at DESC LIMIT ?"
            ).bind(limit);
        const result = await query.all();
        const announcements = (result.results || []).filter(isOfficialAnnouncement);
        return json({ announcements }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }

    return json({ error: "not_found" }, 404, origin);
  },
};
