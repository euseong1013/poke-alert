import { processPushBatch } from "./push-delivery.js";

const ALLOWED_KINDS = new Set(["product", "raffle", "tournament", "official_event"]);
const PREFERENCE_COLUMNS = { product: "product_enabled", raffle: "raffle_enabled", tournament: "tournament_enabled", official_event: "official_event_enabled" };
const MAX_ANNOUNCEMENTS = 50;
const OFFICIAL_HOSTS = new Set([
  "pokemonkorea.co.kr",
  "www.pokemonkorea.co.kr",
  "pokemoncard.co.kr",
  "www.pokemoncard.co.kr",
]);
const SESSION_COOKIE = "__Host-poke_session";
const OAUTH_STATE_COOKIE = "__Host-poke_oauth_state";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const OAUTH_STATE_SECONDS = 10 * 60;
const CODEX_UNLOCKS = Object.freeze({ saeromi: 0, yellow_bolt: 2, yellow_bell: 3, white_cat: 4, white_bunny: 5, black_monster: 6, brown_round: 7, gray_grumpy: 8, purple_dragon: 11 });
function unlockedCodexCharacters(visitCount) {
  return Object.entries(CODEX_UNLOCKS).filter(([, requiredVisits]) => visitCount >= requiredVisits).map(([characterId]) => characterId);
}
const ROUTE_METHODS = new Map([
  ["/auth/kakao/start", ["GET"]],
  ["/auth/kakao/callback", ["GET"]],
  ["/api/v1/push/public-key", ["GET"]],
  ["/api/v1/session", ["GET"]],
  ["/api/v1/preferences", ["GET", "POST"]],
  ["/api/v1/logout", ["POST"]],
  ["/api/v1/consents", ["GET", "POST"]],
  ["/api/v1/consents/notification/withdraw", ["POST"]],
  ["/api/v1/account/delete", ["POST"]],
  ["/api/v1/push/subscriptions", ["POST"]],
  ["/api/v1/push/subscriptions/revoke", ["POST"]],
  ["/api/v1/health", ["GET"]],
  ["/api/v1/deliveries", ["GET"]],
  ["/api/v1/bookmarks", ["GET", "POST", "DELETE"]],
  ["/api/v1/codex/progress", ["GET"]],
  ["/api/v1/codex/visit", ["POST"]],
  ["/api/v1/codex/selection", ["POST"]],
  ["/api/v1/announcements", ["GET"]],
  ["/internal/v1/announcements/sync", ["POST"]],
  ["/internal/v1/push/dispatch", ["POST"]],
]);

function json(data, status = 200, origin = null, extraHeaders = {}) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    ...extraHeaders,
  };
  if (origin) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-credentials"] = "true";
    headers["vary"] = "Origin";
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function corsOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  const allowed = (env.ALLOWED_ORIGINS || "")
    .split(",").map(value => value.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : false;
}

function hasJsonContentType(request) {
  const mediaType = (request.headers.get("content-type") || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  return mediaType === "application/json";
}

async function readTextLimited(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return { text: "" };
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("request_body_too_large");
        return { tooLarge: true };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } finally {
    reader.releaseLock();
  }
}

const PUSH_ENDPOINT_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new Error("invalid_base64url");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function validPushEndpoint(value) {
  try {
    if (typeof value !== "string" || value.length > 2048) return false;
    const endpoint = new URL(value);
    const allowedHost = PUSH_ENDPOINT_HOSTS.has(endpoint.hostname) ||
      endpoint.hostname.endsWith(".notify.windows.com");
    return endpoint.protocol === "https:" && allowedHost && !endpoint.username &&
      !endpoint.password && !endpoint.port;
  } catch {
    return false;
  }
}

function validPushSubscription(value) {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.keys(value).some(key => !["endpoint", "expirationTime", "keys"].includes(key)) ||
        !validPushEndpoint(value.endpoint) || !value.keys || typeof value.keys !== "object" ||
        Array.isArray(value.keys) ||
        Object.keys(value.keys).sort().join(",") !== "auth,p256dh" ||
        (value.expirationTime !== undefined && value.expirationTime !== null &&
          !Number.isFinite(value.expirationTime))) return false;
    const p256dh = decodeBase64Url(value.keys.p256dh);
    const auth = decodeBase64Url(value.keys.auth);
    return p256dh.length === 65 && p256dh[0] === 4 && auth.length === 16;
  } catch {
    return false;
  }
}

async function encryptPushPayload(value, env, userId, endpointHash) {
  const rawKey = decodeBase64Url(env.PUSH_ENCRYPTION_KEY || "");
  if (rawKey.length !== 32) throw new Error("push_encryption_key_not_configured");
  const keyVersion = Number(env.PUSH_ENCRYPTION_KEY_VERSION || 1);
  if (!Number.isSafeInteger(keyVersion) || keyVersion < 1) {
    throw new Error("invalid_push_encryption_key_version");
  }
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(`${userId}:${endpointHash}:${keyVersion}`);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return {
    ciphertext: encodeBase64Url(new Uint8Array(ciphertext)),
    iv: encodeBase64Url(iv),
    keyVersion,
  };
}

function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(data, value => value.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

function cookieValue(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

function sessionCookie(value, maxAge = SESSION_SECONDS) {
  return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function redirect(location, extraHeaders = {}) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store",
  });
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (name.toLowerCase() === "set-cookie" && Array.isArray(value)) {
      for (const cookie of value) headers.append("Set-Cookie", cookie);
    } else {
      headers.set(name, value);
    }
  }
  return new Response(null, { status: 302, headers });
}

function oauthStateCookie(value, maxAge = OAUTH_STATE_SECONDS) {
  return `${OAUTH_STATE_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function frontendUrl(env, path = "/") {
  const base = new URL(env.FRONTEND_URL || "https://euseong1013.github.io/poke-alert/");
  return new URL(path.replace(/^\//, ""), base).toString();
}

function accountAccessEnabled(env) {
  return env.ACCOUNT_AUTH_ENABLED === "true" &&
    env.ACCOUNT_POLICIES_APPROVED === "true" &&
    typeof env.TERMS_VERSION === "string" && env.TERMS_VERSION.trim().length > 0 &&
    typeof env.PRIVACY_VERSION === "string" && env.PRIVACY_VERSION.trim().length > 0;
}

async function startKakaoLogin(env) {
  if (!accountAccessEnabled(env) || !env.KAKAO_REST_API_KEY || !env.KAKAO_REDIRECT_URI) {
    return new Response(
      '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>로그인 준비 중 | POKÉ ALERT</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:24px;color:#493e55;background:#f7f2fa"><main style="padding:28px;border:1px solid #eee4ef;border-radius:20px;background:#fffdfb"><h1>카카오 로그인을 준비하고 있어요</h1><p>테스트 사이트의 카카오 로그인 설정이 아직 완료되지 않았습니다.</p><p>잠시 후 다시 시도해 주세요.</p><a href="/account.html">계정 페이지로 돌아가기</a></main></body></html>',
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
    );
  }
  const now = new Date().toISOString();
  await env.DB.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").bind(now).run();
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now).run();
  const state = randomToken();
  const stateHash = await sha256(state);
  const expiresAt = new Date(Date.now() + OAUTH_STATE_SECONDS * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO oauth_states (state_hash, expires_at) VALUES (?, ?)"
  ).bind(stateHash, expiresAt).run();

  const authorize = new URL("https://kauth.kakao.com/oauth/authorize");
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", env.KAKAO_REST_API_KEY);
  authorize.searchParams.set("redirect_uri", env.KAKAO_REDIRECT_URI);
  authorize.searchParams.set("state", state);
  return redirect(authorize.toString(), {
    "Set-Cookie": oauthStateCookie(state),
  });
}

async function exchangeKakaoCode(code, env) {
  if (!env.KAKAO_REST_API_KEY || !env.KAKAO_CLIENT_SECRET || !env.KAKAO_REDIRECT_URI) {
    throw new Error("oauth_not_configured");
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: env.KAKAO_REST_API_KEY,
    redirect_uri: env.KAKAO_REDIRECT_URI,
    code,
    client_secret: env.KAKAO_CLIENT_SECRET,
  });
  const response = await fetch("https://kauth.kakao.com/oauth/token", {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" },
    body,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("kakao_token_exchange_failed");
  const data = await response.json();
  if (typeof data.access_token !== "string" || !data.access_token || data.access_token.length > 8192 ||
      !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error("invalid_kakao_token_response");
  }
  return data;
}

async function fetchKakaoUser(accessToken) {
  const response = await fetch("https://kapi.kakao.com/v2/user/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("kakao_user_lookup_failed");
  const data = await response.json();
  const userId = String(data.id ?? "");
  if (!/^\d{1,32}$/.test(userId)) throw new Error("invalid_kakao_user");
  return userId;
}

async function completeKakaoLogin(request, env) {
  if (!accountAccessEnabled(env)) {
    return redirect(frontendUrl(env, "?login=unavailable"), {
      "Set-Cookie": oauthStateCookie("", 0),
    });
  }
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const browserState = cookieValue(request, OAUTH_STATE_COOKIE);
  if (!state || !/^[a-f0-9]{64}$/.test(state) || !code || code.length > 2048 ||
      !browserState || browserState !== state || url.searchParams.has("error")) {
    return redirect(frontendUrl(env, "?login=cancelled"), {
      "Set-Cookie": oauthStateCookie("", 0),
    });
  }

  const stateHash = await sha256(state);
  const consumed = await env.DB.prepare(
    "DELETE FROM oauth_states WHERE state_hash = ? AND expires_at > ? RETURNING state_hash"
  ).bind(stateHash, new Date().toISOString()).first();
  if (!consumed) return json({ error: "invalid_or_expired_state" }, 400, null, {
    "Set-Cookie": oauthStateCookie("", 0),
  });

  try {
    const tokens = await exchangeKakaoCode(code, env);
    const kakaoUserId = await fetchKakaoUser(tokens.access_token);
    const session = randomToken();
    const sessionHash = await sha256(session);
    const sessionExpiresAt = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();

    // Keep account creation, default preferences, and session creation in one
    // D1 batch. If any statement fails, D1 rolls the batch back so a partial
    // account cannot be left behind without its initial preferences/session.
    const accountResults = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (id, kakao_user_id) VALUES (?, ?) " +
        "ON CONFLICT(kakao_user_id) DO UPDATE SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
        "WHERE users.status = 'active'"
      ).bind(crypto.randomUUID(), kakaoUserId),
      env.DB.prepare(
        "INSERT INTO preferences (user_id) " +
        "SELECT id FROM users WHERE kakao_user_id = ? AND status = 'active' " +
        "ON CONFLICT(user_id) DO NOTHING"
      ).bind(kakaoUserId),
      env.DB.prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at) " +
        "SELECT ?, id, ? FROM users WHERE kakao_user_id = ? AND status = 'active'"
      ).bind(sessionHash, sessionExpiresAt, kakaoUserId),
    ]);
    if (!Number(accountResults?.[0]?.meta?.changes)) {
      return redirect(frontendUrl(env, "?login=unavailable"));
    }

    return redirect(frontendUrl(env, "?login=success"), {
      "Set-Cookie": [sessionCookie(session), oauthStateCookie("", 0)],
    });
  } catch {
    return redirect(frontendUrl(env, "?login=failed"), {
      "Set-Cookie": oauthStateCookie("", 0),
    });
  }
}

async function currentUser(request, env) {
  if (!accountAccessEnabled(env)) return null;
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = await sha256(token);
  return env.DB.prepare(
    "SELECT users.id, users.created_at FROM sessions " +
    "JOIN users ON users.id = sessions.user_id " +
    "WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.status = 'active' LIMIT 1"
  ).bind(tokenHash, new Date().toISOString()).first();
}

async function hasCurrentRequiredConsents(user, env) {
  if (!env.TERMS_VERSION || !env.PRIVACY_VERSION) return false;
  const result = await env.DB.prepare(
    "SELECT COUNT(DISTINCT cr.document_type) AS accepted FROM consent_records cr " +
    "WHERE cr.user_id = ? AND cr.withdrawn_at IS NULL " +
    "AND cr.rowid = (SELECT c2.rowid FROM consent_records c2 " +
      "WHERE c2.user_id = cr.user_id AND c2.document_type = cr.document_type " +
      "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1) " +
    "AND ((cr.document_type = 'terms' AND cr.document_version = ?) OR " +
    "(cr.document_type = 'privacy' AND cr.document_version = ?))"
  ).bind(user.id, env.TERMS_VERSION, env.PRIVACY_VERSION).first();
  return Number(result?.accepted || 0) === 2;
}

async function logout(request, env, origin) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(await sha256(token)).run();
  }
  return json({ logged_out: true }, 200, origin, {
    "Set-Cookie": sessionCookie("", 0),
  });
}

function seoulDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = type => parts.find(item => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function isValidDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isOfficialAnnouncement(row) {
  try {
    const parsed = new URL(row.url);
    return parsed.protocol === "https:" &&
      OFFICIAL_HOSTS.has(parsed.hostname) &&
      !parsed.username && !parsed.password &&
      (!parsed.port || parsed.port === "443");
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const origin = corsOrigin(request, env);
    if (origin === false) return json({ error: "origin_not_allowed" }, 403);

    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      if (!origin) return new Response(null, { status: 204 });
      const supportedMethods = ROUTE_METHODS.get(url.pathname);
      if (!supportedMethods) return json({ error: "not_found" }, 404, origin);
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": [...supportedMethods, "OPTIONS"].join(", "),
          "access-control-allow-headers": "content-type",
          "access-control-allow-credentials": "true",
          "access-control-max-age": "600",
          "vary": "Origin",
        },
      });
    }

    if (url.pathname === "/internal/v1/announcements/sync" && request.method === "POST") {
      const secret = env.INGEST_SECRET;
      const authorization = request.headers.get("Authorization") || "";
      if (!secret || authorization !== `Bearer ${secret}`) {
        return json({ error: "unauthorized" }, 401);
      }
      if (!hasJsonContentType(request)) {
        return json({ error: "json_required" }, 415);
      }
      let body;
      try {
        const parsed = await readTextLimited(request, 32768);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_payload" }, 400);
      }
      if (!body || !Array.isArray(body.announcements) || body.announcements.length > 50) {
        return json({ error: "invalid_payload" }, 400);
      }
      const rows = body.announcements;
      const valid = rows.every(item =>
        item && typeof item.title === "string" && item.title.trim().length > 0 &&
        item.title.length <= 300 && typeof item.url === "string" &&
        ALLOWED_KINDS.has(item.kind) &&
        typeof item.date === "string" &&
        (item.sourceId === undefined || (
          typeof item.sourceId === "string" &&
          /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(item.sourceId)
        )) &&
        (!item.releaseDate || isValidDateOnly(item.releaseDate)) &&
        (!item.endDate || isValidDateOnly(item.endDate)) &&
        (item.eventDetails === undefined || (
          (item.kind === "tournament" || item.kind === "official_event") &&
          item.eventDetails && typeof item.eventDetails === "object" &&
          !Array.isArray(item.eventDetails) &&
          Object.keys(item.eventDetails).length >= 1 &&
          Object.keys(item.eventDetails).every(key =>
            ["schedule", "venue", "registration", "fee"].includes(key) &&
            typeof item.eventDetails[key] === "string" &&
            item.eventDetails[key].trim().length > 0 &&
            item.eventDetails[key].length <= 160
          )
        )) &&
        isOfficialAnnouncement(item)
      );
      if (!valid) return json({ error: "invalid_announcement" }, 400);
      try {
        // Treat each healthy monitor result as a complete snapshot. Mark old rows
        // inactive in the same D1 batch, then reactivate/upsert the current items.
        // This keeps items removed by the monitor's age/eligibility rules out of the public API.
        const statements = [
          env.DB.prepare("UPDATE announcements SET active = 0 WHERE active = 1"),
        ];
        const deliveryItems = [];
        for (const item of rows) {
          const parsedDate = item.date.match(/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/);
          if (!parsedDate) return json({ error: "invalid_announcement_date" }, 400);
          const year = Number(parsedDate[1]), month = Number(parsedDate[2]), day = Number(parsedDate[3]);
          const published = new Date(Date.UTC(year, month - 1, day));
          if (published.getUTCFullYear() !== year || published.getUTCMonth() !== month - 1 || published.getUTCDate() !== day) {
            return json({ error: "invalid_announcement_date" }, 400);
          }
          const category = item.kind;
          // Preserve the legacy constrained kind value for older readers.
          const legacyKind = category === "product" ? "product" : "raffle";
          const parsedUrl = new URL(item.url);
          // A collector may provide a stable, namespaced official source ID so
          // edits that move to a different URL still update the same announcement.
          // Without one, retain the existing category + canonical host/path identity.
          const sourceIdentity = item.sourceId
            ? `source-id:${item.sourceId}`
            : `url:https://${parsedUrl.host}${parsedUrl.pathname}`;
          const sourceKey = await sha256(`${category}|${sourceIdentity}`);
          const id = await sha256(`announcement|${sourceKey}`);
          statements.push(env.DB.prepare(
            "INSERT INTO announcements (id, source_key, title, url, kind, category, published_at, release_date, application_end_at, event_details, active) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1) " +
            "ON CONFLICT(source_key) DO UPDATE SET title = excluded.title, url = excluded.url, " +
            "published_at = excluded.published_at, release_date = excluded.release_date, " +
            "application_end_at = excluded.application_end_at, event_details = excluded.event_details, active = 1, " +
            "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
          ).bind(id, sourceKey, item.title.trim(), item.url, legacyKind, category, published.toISOString(),
            item.releaseDate || null, item.endDate || null, item.eventDetails ? JSON.stringify(item.eventDetails) : null));
          // Queue once per eligible account; the unique user/announcement key prevents duplicates.
          deliveryItems.push({ id, kind: category });
        }
        // Cancel pending deliveries for announcements still absent after all
        // current snapshot items have been reactivated.
        statements.push(env.DB.prepare(
          "UPDATE deliveries SET status = 'skipped', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
          "WHERE status = 'pending' AND announcement_id IN (SELECT id FROM announcements WHERE active = 0)"
        ));
        if (deliveryItems.length) {
          const placeholders = deliveryItems.map(() => "?").join(", ");
          statements.push(env.DB.prepare(
            "INSERT OR IGNORE INTO deliveries (id, user_id, announcement_id, status, next_attempt_at) " +
            "SELECT lower(hex(randomblob(16))), u.id, a.id, 'pending', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "FROM announcements a JOIN users u ON u.status = 'active' " +
            "JOIN preferences p ON p.user_id = u.id " +
            "WHERE a.id IN (" + placeholders + ") " +
            "AND p.notifications_enabled = 1 " +
            "AND ((COALESCE(a.category, a.kind) = 'product' AND p.product_enabled = 1) OR " +
            "(COALESCE(a.category, a.kind) = 'raffle' AND p.raffle_enabled = 1) OR " +
            "(COALESCE(a.category, a.kind) = 'tournament' AND p.tournament_enabled = 1) OR " +
            "(COALESCE(a.category, a.kind) = 'official_event' AND p.official_event_enabled = 1)) " +
            "AND EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = u.id " +
              "AND c.document_type = 'notification' AND c.document_version = ? AND c.withdrawn_at IS NULL " +
              "AND c.rowid = (SELECT c2.rowid FROM consent_records c2 " +
        "WHERE c2.user_id = c.user_id AND c2.document_type = 'notification' " +
              "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1))"
          ).bind(...deliveryItems.map(item => item.id), env.NOTIFICATION_VERSION));
        }
        if (statements.length) await env.DB.batch(statements);
        return json({ synced: rows.length }, 200);
      } catch {
        return json({ error: "service_unavailable" }, 503);
      }
    }

    if (url.pathname === "/internal/v1/push/dispatch" && request.method === "POST") {
      const secret = env.INGEST_SECRET;
      const authorization = request.headers.get("Authorization") || "";
      if (!secret || authorization !== `Bearer ${secret}`) {
        return json({ error: "unauthorized" }, 401);
      }
      if (!accountAccessEnabled(env)) return json({ error: "account_access_disabled" }, 503);
      if (!hasJsonContentType(request)) return json({ error: "json_required" }, 415);
      let body;
      try {
        const parsed = await readTextLimited(request, 1024);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_payload" }, 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          Object.keys(body).some(key => key !== "limit") ||
          (body.limit !== undefined && (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 50))) {
        return json({ error: "invalid_payload" }, 400);
      }
      try {
        const result = await processPushBatch(env, { limit: body.limit ?? 20 });
        return json({ processed: result }, 200);
      } catch {
        return json({ error: "push_dispatch_unavailable" }, 503);
      }
    }

    if (request.method === "POST" && !origin) {
      return json({ error: "origin_required" }, 403);
    }
    if (url.pathname === "/auth/kakao/start" && request.method === "GET") {
      return startKakaoLogin(env);
    }
    if (url.pathname === "/auth/kakao/callback" && request.method === "GET") {
      return completeKakaoLogin(request, env);
    }
    if (url.pathname === "/api/v1/push/public-key" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      let permission;
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
        permission = await env.DB.prepare(
          "SELECT 1 AS ok FROM preferences p WHERE p.user_id = ? AND p.notifications_enabled = 1 " +
          "AND EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = p.user_id " +
            "AND c.document_type = 'notification' AND c.document_version = ? AND c.withdrawn_at IS NULL " +
            "AND c.rowid = (SELECT c2.rowid FROM consent_records c2 " +
        "WHERE c2.user_id = c.user_id AND c2.document_type = 'notification' " +
            "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1)) LIMIT 1"
        ).bind(user.id, env.NOTIFICATION_VERSION).first();
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
      if (!permission) return json({ error: "notification_consent_required" }, 403, origin);
      try {
        const publicKey = decodeBase64Url(env.VAPID_PUBLIC_KEY || "");
        if (publicKey.length !== 65 || publicKey[0] !== 4) {
          return json({ error: "push_not_configured" }, 503, origin);
        }
        return json({ public_key: env.VAPID_PUBLIC_KEY }, 200, origin);
      } catch {
        return json({ error: "push_not_configured" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/session" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return json({ authenticated: false }, 200, origin);
      try {
        const requiredConsentsAccepted = await hasCurrentRequiredConsents(user, env);
        return json({
          authenticated: true,
          required_consents_accepted: requiredConsentsAccepted,
          user: { created_at: user.created_at },
        }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/preferences" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
        const preferences = await env.DB.prepare(
          "SELECT notifications_enabled, product_enabled, raffle_enabled, tournament_enabled, official_event_enabled FROM preferences WHERE user_id = ?"
        ).bind(user.id).first();
        if (!preferences) return json({ error: "preferences_not_found" }, 404, origin);
        return json({ preferences }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/preferences" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
      if (!hasJsonContentType(request)) {
        return json({ error: "json_required" }, 415, origin);
      }
      let body;
      try {
        const parsed = await readTextLimited(request, 2048);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413, origin);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_preferences" }, 400, origin);
      }
      const allowed = ["notifications_enabled", "product_enabled", "raffle_enabled", "tournament_enabled", "official_event_enabled"];
      const keys = Object.keys(body || {});
      if (!keys.length || keys.some(key => !allowed.includes(key)) ||
          keys.some(key => typeof body[key] !== "boolean")) {
        return json({ error: "invalid_preferences" }, 400, origin);
      }
      try {
        const current = await env.DB.prepare(
          "SELECT notifications_enabled, product_enabled, raffle_enabled, tournament_enabled, official_event_enabled FROM preferences WHERE user_id = ?"
        ).bind(user.id).first();
        if (!current) return json({ error: "preferences_not_found" }, 404, origin);
        const next = {
          notifications_enabled: body.notifications_enabled ?? Boolean(current.notifications_enabled),
          product_enabled: body.product_enabled ?? Boolean(current.product_enabled),
          raffle_enabled: body.raffle_enabled ?? Boolean(current.raffle_enabled),
          tournament_enabled: body.tournament_enabled ?? Boolean(current.tournament_enabled),
          official_event_enabled: body.official_event_enabled ?? Boolean(current.official_event_enabled),
        };
        const statements = [
          env.DB.prepare(
            "UPDATE preferences SET notifications_enabled = ?, product_enabled = ?, raffle_enabled = ?, tournament_enabled = ?, official_event_enabled = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE user_id = ?"
          ).bind(Number(next.notifications_enabled), Number(next.product_enabled), Number(next.raffle_enabled), Number(next.tournament_enabled), Number(next.official_event_enabled), user.id),
        ];
        if (!next.notifications_enabled) {
          statements.push(env.DB.prepare(
            "UPDATE deliveries SET status = 'skipped', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE user_id = ? AND status = 'pending'"
          ).bind(user.id));
          statements.push(env.DB.prepare(
            "UPDATE push_subscriptions SET revoked_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE user_id = ? AND revoked_at IS NULL"
          ).bind(new Date().toISOString(), user.id));
        } else {
          for (const [category, column] of Object.entries(PREFERENCE_COLUMNS)) {
            if (Boolean(current[column]) && !next[column]) statements.push(env.DB.prepare(
              "UPDATE deliveries SET status = 'skipped', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE user_id = ? AND status = 'pending' AND announcement_id IN (SELECT id FROM announcements WHERE COALESCE(category, kind) = ?)"
            ).bind(user.id, category));
          }
        }
        await env.DB.batch(statements);
        return json({ preferences: {
          notifications_enabled: Number(next.notifications_enabled),
          product_enabled: Number(next.product_enabled),
          raffle_enabled: Number(next.raffle_enabled),
          tournament_enabled: Number(next.tournament_enabled),
          official_event_enabled: Number(next.official_event_enabled),
        } }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/logout" && request.method === "POST") {
      return logout(request, env, origin);
    }
    if (url.pathname === "/api/v1/consents" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        const result = await env.DB.prepare(
          "SELECT document_type, document_version, accepted_at, withdrawn_at " +
          "FROM consent_records WHERE user_id = ? " +
          "AND id IN (SELECT id FROM consent_records c2 WHERE c2.user_id = consent_records.user_id " +
          "AND c2.document_type = consent_records.document_type ORDER BY accepted_at DESC, rowid DESC LIMIT 1) " +
          "ORDER BY document_type"
        ).bind(user.id).all();
        return json({ consents: result.results || [] }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/consents" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      if (!hasJsonContentType(request)) {
        return json({ error: "json_required" }, 415, origin);
      }
      let body;
      try {
        const parsed = await readTextLimited(request, 512);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413, origin);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_consent" }, 400, origin);
      }
      const keys = Object.keys(body || {}).sort();
      if (keys.join(",") !== "accept_notifications,accept_privacy,accept_terms" ||
          body.accept_terms !== true || body.accept_privacy !== true ||
          typeof body.accept_notifications !== "boolean") {
        return json({ error: "invalid_consent" }, 400, origin);
      }
      const versions = {
        terms: env.TERMS_VERSION,
        privacy: env.PRIVACY_VERSION,
        notification: env.NOTIFICATION_VERSION,
      };
      if (!versions.terms || !versions.privacy || !versions.notification) {
        return json({ error: "consent_versions_not_configured" }, 503, origin);
      }
      try {
        const now = new Date().toISOString();
        const statements = [
          env.DB.prepare(
            "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) VALUES (?, ?, 'terms', ?, ?)"
          ).bind(crypto.randomUUID(), user.id, versions.terms, now),
          env.DB.prepare(
            "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) VALUES (?, ?, 'privacy', ?, ?)"
          ).bind(crypto.randomUUID(), user.id, versions.privacy, now),
        ];
        if (body.accept_notifications) {
          statements.push(env.DB.prepare(
            "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) VALUES (?, ?, 'notification', ?, ?)"
          ).bind(crypto.randomUUID(), user.id, versions.notification, now));
        } else {
          // An explicit decline also withdraws any earlier active notification consent.
          statements.push(env.DB.prepare(
            "UPDATE consent_records SET withdrawn_at = ? WHERE user_id = ? " +
            "AND document_type = 'notification' AND withdrawn_at IS NULL"
          ).bind(now, user.id));
          statements.push(env.DB.prepare(
            "UPDATE deliveries SET status = 'skipped', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "WHERE user_id = ? AND status = 'pending'"
          ).bind(user.id));
          statements.push(env.DB.prepare(
            "UPDATE push_subscriptions SET revoked_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "WHERE user_id = ? AND revoked_at IS NULL"
          ).bind(now, user.id));
          statements.push(env.DB.prepare(
            "UPDATE preferences SET notifications_enabled = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "WHERE user_id = ?"
          ).bind(user.id));
        }
        await env.DB.batch(statements);
        return json({ saved: true, notifications_accepted: body.accept_notifications }, 201, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/consents/notification/withdraw" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        const now = new Date().toISOString();
        const results = await env.DB.batch([
          env.DB.prepare(
            "UPDATE consent_records SET withdrawn_at = ? WHERE user_id = ? " +
            "AND document_type = 'notification' AND withdrawn_at IS NULL"
          ).bind(now, user.id),
          env.DB.prepare(
            "UPDATE deliveries SET status = 'skipped', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "WHERE user_id = ? AND status = 'pending'"
          ).bind(user.id),
          env.DB.prepare(
            "UPDATE push_subscriptions SET revoked_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "WHERE user_id = ? AND revoked_at IS NULL"
          ).bind(now, user.id),
          env.DB.prepare(
            "UPDATE preferences SET notifications_enabled = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "WHERE user_id = ?"
          ).bind(user.id),
        ]);
        return json({ withdrawn: true, records_updated: results[0]?.meta?.changes ?? 0 }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/account/delete" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      if (!hasJsonContentType(request)) {
        return json({ error: "json_required" }, 415, origin);
      }
      let body;
      try {
        const parsed = await readTextLimited(request, 256);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413, origin);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "confirmation_required" }, 400, origin);
      }
      if (!body || body.confirm !== "DELETE" || Object.keys(body).length !== 1) {
        return json({ error: "confirmation_required" }, 400, origin);
      }
      try {
        // User-owned rows are removed by the schema's ON DELETE CASCADE constraints.
        await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id).run();
        return json({ account_deleted: true }, 200, origin, {
          "Set-Cookie": sessionCookie("", 0),
        });
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }

    if (url.pathname === "/api/v1/push/subscriptions" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
      if (!hasJsonContentType(request)) return json({ error: "json_required" }, 415, origin);
      let body;
      try {
        const parsed = await readTextLimited(request, 4096);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413, origin);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_push_subscription" }, 400, origin);
      }
      if (!validPushSubscription(body)) {
        return json({ error: "invalid_push_subscription" }, 400, origin);
      }
      try {
        const permission = await env.DB.prepare(
          "SELECT 1 AS ok FROM preferences p WHERE p.user_id = ? AND p.notifications_enabled = 1 " +
          "AND EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = p.user_id " +
          "AND c.document_type = 'notification' AND c.document_version = ? AND c.withdrawn_at IS NULL " +
          "AND c.rowid = (SELECT c2.rowid FROM consent_records c2 " +
        "WHERE c2.user_id = c.user_id AND c2.document_type = 'notification' " +
            "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1)) LIMIT 1"
        ).bind(user.id, env.NOTIFICATION_VERSION).first();
        if (!permission) return json({ error: "notification_consent_required" }, 403, origin);
        const subscription = {
          endpoint: body.endpoint,
          keys: { p256dh: body.keys.p256dh, auth: body.keys.auth },
        };
        const endpointHash = await sha256(body.endpoint);
        const encrypted = await encryptPushPayload(subscription, env, user.id, endpointHash);
        // A browser PushSubscription belongs to one signed-in account at a time.
        // Transfer this endpoint away from any previous account before attaching it
        // to the current account, in the same D1 batch as the upsert. This prevents
        // a shared browser from continuing to receive another account's alerts.
        const now = new Date().toISOString();
        const statements = [
          env.DB.prepare(
            "UPDATE push_subscriptions SET revoked_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
            "WHERE endpoint_hash = ? AND user_id <> ? AND revoked_at IS NULL " +
            "AND (SELECT COUNT(*) FROM push_subscriptions target WHERE target.user_id = ? " +
            "AND target.revoked_at IS NULL AND target.endpoint_hash <> ?) < 10"
          ).bind(now, endpointHash, user.id, user.id, endpointHash),
          env.DB.prepare(
            "INSERT INTO push_subscriptions " +
            "(id, user_id, endpoint_hash, payload_ciphertext, payload_iv, encryption_key_version) " +
            "SELECT ?, ?, ?, ?, ?, ? WHERE (" +
              "SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ? " +
              "AND revoked_at IS NULL AND endpoint_hash <> ?" +
            ") < 10 ON CONFLICT(user_id, endpoint_hash) DO UPDATE SET " +
            "payload_ciphertext = excluded.payload_ciphertext, payload_iv = excluded.payload_iv, " +
            "encryption_key_version = excluded.encryption_key_version, revoked_at = NULL, " +
            "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
          ).bind(crypto.randomUUID(), user.id, endpointHash, encrypted.ciphertext,
            encrypted.iv, encrypted.keyVersion, user.id, endpointHash),
        ];
        const stored = await env.DB.batch(statements);
        if (stored[1]?.meta?.changes === 0) {
          return json({ error: "push_subscription_limit_reached" }, 409, origin);
        }
        return json({ saved: true }, 201, origin);
      } catch {
        return json({ error: "push_storage_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/push/subscriptions/revoke" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      if (!hasJsonContentType(request)) return json({ error: "json_required" }, 415, origin);
      let body;
      try {
        const parsed = await readTextLimited(request, 2300);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413, origin);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_push_endpoint" }, 400, origin);
      }
      if (!body || Object.keys(body).length !== 1 || !validPushEndpoint(body.endpoint)) {
        return json({ error: "invalid_push_endpoint" }, 400, origin);
      }
      try {
        const result = await env.DB.prepare(
          "UPDATE push_subscriptions SET revoked_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
          "WHERE user_id = ? AND endpoint_hash = ? AND revoked_at IS NULL"
        ).bind(new Date().toISOString(), user.id, await sha256(body.endpoint)).run();
        return json({ revoked: (result.meta?.changes ?? 0) > 0 }, 200, origin);
      } catch {
        return json({ error: "push_storage_unavailable" }, 503, origin);
      }
    }

    const supportedMethods = ROUTE_METHODS.get(url.pathname);
    if (!supportedMethods) return json({ error: "not_found" }, 404, origin);
    if (!supportedMethods.includes(request.method)) {
      return json({ error: "method_not_allowed" }, 405, origin, {
        "Allow": [...supportedMethods, "OPTIONS"].join(", "),
      });
    }
    if (url.pathname === "/api/v1/health") {
      try {
        await env.DB.prepare("SELECT 1 AS ok").first();
        return json({ status: "ok", database: "connected" }, 200, origin);
      } catch {
        return json({ status: "unavailable", database: "unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/deliveries" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
        const requestedLimit = Number(url.searchParams.get("limit") || 20);
        const limit = Number.isInteger(requestedLimit)
          ? Math.max(1, Math.min(requestedLimit, MAX_ANNOUNCEMENTS))
          : 20;
        const result = await env.DB.prepare(
          "SELECT d.id, d.status, d.attempts, d.sent_at, d.created_at, " +
          "a.id AS announcement_id, a.title, a.url, COALESCE(a.category, a.kind) AS kind, a.category, a.published_at " +
          "FROM deliveries d JOIN announcements a ON a.id = d.announcement_id " +
          "WHERE d.user_id = ? ORDER BY d.created_at DESC LIMIT ?"
        ).bind(user.id, limit).all();
        const deliveries = (result.results || []).filter(item => isOfficialAnnouncement(item));
        return json({ deliveries }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/bookmarks" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
        const result = await env.DB.prepare(
          "SELECT b.announcement_id, b.created_at FROM bookmarks b " +
          "JOIN announcements a ON a.id = b.announcement_id " +
          "WHERE b.user_id = ? ORDER BY b.created_at DESC"
        ).bind(user.id).all();
        return json({ bookmarks: result.results || [] }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    if ((url.pathname === "/api/v1/bookmarks") &&
        (request.method === "POST" || request.method === "DELETE")) {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
      if (!hasJsonContentType(request)) return json({ error: "json_required" }, 415, origin);
      let body;
      try {
        const parsed = await readTextLimited(request, 512);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413, origin);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_bookmark" }, 400, origin);
      }
      if (!body || Array.isArray(body) ||
          Object.keys(body).length !== 1 || typeof body.announcement_id !== "string" ||
          !/^[a-f0-9]{64}$/.test(body.announcement_id)) {
        return json({ error: "invalid_bookmark" }, 400, origin);
      }
      try {
        if (request.method === "POST") {
          const announcement = await env.DB.prepare(
            "SELECT id FROM announcements WHERE id = ? AND active = 1"
          ).bind(body.announcement_id).first();
          if (!announcement) return json({ error: "announcement_not_found" }, 404, origin);
          await env.DB.prepare(
            "INSERT OR IGNORE INTO bookmarks (user_id, announcement_id) VALUES (?, ?)"
          ).bind(user.id, body.announcement_id).run();
          return json({ saved: true }, 201, origin);
        }
        const result = await env.DB.prepare(
          "DELETE FROM bookmarks WHERE user_id = ? AND announcement_id = ?"
        ).bind(user.id, body.announcement_id).run();
        return json({ removed: (result.meta?.changes ?? 0) > 0 }, 200, origin);
      } catch {
        return json({ error: "bookmark_storage_unavailable" }, 503, origin);
      }
    }
    if (url.pathname === "/api/v1/codex/selection" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
      if (!hasJsonContentType(request)) return json({ error: "json_required" }, 415, origin);
      let body;
      try {
        const parsed = await readTextLimited(request, 256);
        if (parsed.tooLarge) return json({ error: "payload_too_large" }, 413, origin);
        body = JSON.parse(parsed.text);
      } catch {
        return json({ error: "invalid_character_selection" }, 400, origin);
      }
      if (!body || Array.isArray(body) || Object.keys(body).length !== 1 ||
          typeof body.character_id !== "string" || !Object.hasOwn(CODEX_UNLOCKS, body.character_id)) {
        return json({ error: "invalid_character_selection" }, 400, origin);
      }
      try {
        const requiredVisits = CODEX_UNLOCKS[body.character_id];
        if (requiredVisits > 1) {
          const progress = await env.DB.prepare(
            "SELECT COUNT(*) AS visit_count FROM codex_visits WHERE user_id = ?"
          ).bind(user.id).first();
          if (Number(progress?.visit_count || 0) < requiredVisits) {
            return json({ error: "character_locked" }, 403, origin);
          }
        }
        await env.DB.prepare(
          "INSERT INTO codex_profiles (user_id, selected_character_id) VALUES (?, ?) " +
          "ON CONFLICT(user_id) DO UPDATE SET selected_character_id = excluded.selected_character_id, " +
          "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
        ).bind(user.id, body.character_id).run();
        const latest = await env.DB.prepare(
          "SELECT COUNT(*) AS visit_count FROM codex_visits WHERE user_id = ?"
        ).bind(user.id).first();
        return json({
          selected_character_id: body.character_id,
          unlocked_character_ids: unlockedCodexCharacters(Number(latest?.visit_count || 0)),
        }, 200, origin);
      } catch {
        return json({ error: "codex_selection_unavailable" }, 503, origin);
      }
    }
    if ((url.pathname === "/api/v1/codex/progress" && request.method === "GET") ||
        (url.pathname === "/api/v1/codex/visit" && request.method === "POST")) {
      const user = await currentUser(request, env);
      if (!user) return json({ error: "unauthorized" }, 401, origin);
      try {
        if (!await hasCurrentRequiredConsents(user, env)) {
          return json({ error: "required_consents_required" }, 428, origin);
        }
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
      try {
        const today = seoulDateKey();
        if (request.method === "POST") {
          // The server chooses the date in Korea time; clients cannot submit
          // backdated or future dates. The unique key counts once per day.
          await env.DB.prepare(
            "INSERT OR IGNORE INTO codex_visits (user_id, visit_date) VALUES (?, ?)"
          ).bind(user.id, today).run();
        }
        const progress = await env.DB.prepare(
          "SELECT COUNT(*) AS visit_count, MAX(visit_date) AS last_visit_date, " +
          "MAX(CASE WHEN visit_date = ? THEN 1 ELSE 0 END) AS visited_today " +
          "FROM codex_visits WHERE user_id = ?"
        ).bind(today, user.id).first();
        const visitCount = Number(progress?.visit_count || 0);
        const profile = await env.DB.prepare(
          "SELECT selected_character_id FROM codex_profiles WHERE user_id = ?"
        ).bind(user.id).first();
        const unlockedCharacterIds = unlockedCodexCharacters(visitCount);
        const selectedCharacterId = unlockedCharacterIds.includes(profile?.selected_character_id)
          ? profile.selected_character_id
          : "saeromi";
        return json({
          visit_count: visitCount,
          last_visit_date: progress?.last_visit_date || null,
          visited_today: Number(progress?.visited_today || 0) === 1,
          unlocked_character_ids: unlockedCharacterIds,
          selected_character_id: selectedCharacterId,
        }, 200, origin);
      } catch {
        return json({ error: "codex_progress_unavailable" }, 503, origin);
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
              "SELECT id, title, url, COALESCE(category, kind) AS kind, published_at, release_date, application_end_at, event_details FROM announcements WHERE active = 1 AND COALESCE(category, kind) = ? ORDER BY published_at DESC LIMIT ?"
            ).bind(kind, limit)
          : env.DB.prepare(
              "SELECT id, title, url, COALESCE(category, kind) AS kind, published_at, release_date, application_end_at, event_details FROM announcements WHERE active = 1 ORDER BY published_at DESC LIMIT ?"
            ).bind(limit);
        const result = await query.all();
        const announcements = (result.results || []).filter(isOfficialAnnouncement).map(item => {
          let event_details = null;
          if (typeof item.event_details === "string") {
            try {
              const parsed = JSON.parse(item.event_details);
              if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) event_details = parsed;
            } catch { /* ignore malformed legacy detail payload */ }
          }
          return { ...item, event_details };
        });
        return json({ announcements }, 200, origin);
      } catch {
        return json({ error: "service_unavailable" }, 503, origin);
      }
    }
    return json({ error: "not_found" }, 404, origin);
  },
};