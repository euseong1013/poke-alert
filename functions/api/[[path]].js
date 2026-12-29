import { json, redirect, readJson, sameOrigin, setCookie, clearCookie, cookieValue } from "../_lib/http.js";
import { signSession, verifySession, sessionFromRequest, sessionCookie, clearSessionCookie, constantTimeEqual, getAccount, accountReadiness, todayInSeoul } from "../_lib/auth.js";
import { sendWebPushNotification } from "../_lib/web-push.js";

const CHARACTERS = [
  ["saeromi", 1], ["yellow-lightning", 2], ["yellow-bell", 3],
  ["white-cat", 4], ["white-rabbit", 5], ["black-monster", 6],
  ["brown-round", 7], ["gray-stone", 8], ["purple-dragon", 11]
];
const OAUTH_STATE_COOKIE = "pa_oauth_state";
const OAUTH_STATE_SECONDS = 600;

function appOrigin(env) {
  try {
    const url = new URL(env.APP_ORIGIN || "");
    if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password) return null;
    return url.origin;
  } catch { return null; }
}

function apiError(code, status = 400, extra = {}) {
  return json({ ok: false, error: code, ...extra }, status);
}

function authEnabled(env) {
  return env.ACCOUNT_AUTH_ENABLED === "true" &&
    !!env.KAKAO_REST_API_KEY &&
    !!env.SESSION_SECRET && env.SESSION_SECRET.length >= 32 &&
    env.ACCOUNT_POLICIES_APPROVED === "true" &&
    !!env.TERMS_POLICY_VERSION && !!env.PRIVACY_POLICY_VERSION &&
    !!env.DB && !!appOrigin(env);
}

async function currentReadyAccount(request, env) {
  if (!authEnabled(env)) return { response: apiError("ACCOUNT_LOGIN_NOT_CONFIGURED", 503) };
  const user = await getAccount(request, env);
  if (!user) return { response: apiError("AUTH_REQUIRED", 401) };
  const readiness = await accountReadiness(user, env);
  if (!readiness.ready) return { user, response: apiError(readiness.reason, 403) };
  return { user };
}

async function startKakaoLogin(request, env) {
  if (!authEnabled(env)) return apiError("ACCOUNT_LOGIN_NOT_CONFIGURED", 503);
  const origin = appOrigin(env);
  const stateBytes = crypto.getRandomValues(new Uint8Array(32));
  const state = Array.from(stateBytes, byte => byte.toString(16).padStart(2, "0")).join("");
  const redirectUri = origin + "/api/auth/kakao/callback";
  const authorize = new URL("https://kauth.kakao.com/oauth/authorize");
  authorize.searchParams.set("client_id", env.KAKAO_REST_API_KEY);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("state", state);
  return redirect(authorize.toString(), 302, {
    "set-cookie": setCookie(OAUTH_STATE_COOKIE, state, OAUTH_STATE_SECONDS)
  });
}

async function kakaoCallback(request, env) {
  const origin = appOrigin(env);
  if (!authEnabled(env) || !origin) return apiError("ACCOUNT_LOGIN_NOT_CONFIGURED", 503);
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const savedState = cookieValue(request, OAUTH_STATE_COOKIE);
  const clearState = clearCookie(OAUTH_STATE_COOKIE);
  if (!code || code.length > 2048 || !state || !constantTimeEqual(state, savedState || "")) {
    return redirect(origin + "/?auth_error=oauth_state", 302, { "set-cookie": clearState });
  }

  const redirectUri = origin + "/api/auth/kakao/callback";
  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: env.KAKAO_REST_API_KEY,
    redirect_uri: redirectUri,
    code
  });
  if (env.KAKAO_CLIENT_SECRET) tokenBody.set("client_secret", env.KAKAO_CLIENT_SECRET);

  let tokenResponse;
  try {
    tokenResponse = await fetch("https://kauth.kakao.com/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: tokenBody
    });
  } catch {
    return redirect(origin + "/?auth_error=provider_unavailable", 302, { "set-cookie": clearState });
  }
  if (!tokenResponse.ok) return redirect(origin + "/?auth_error=provider_token", 302, { "set-cookie": clearState });
  const tokenData = await tokenResponse.json().catch(() => null);
  if (!tokenData || typeof tokenData.access_token !== "string") {
    return redirect(origin + "/?auth_error=provider_token", 302, { "set-cookie": clearState });
  }

  let profileResponse;
  try {
    profileResponse = await fetch("https://kapi.kakao.com/v2/user/me", {
      headers: { authorization: "Bearer " + tokenData.access_token }
    });
  } catch {
    return redirect(origin + "/?auth_error=provider_unavailable", 302, { "set-cookie": clearState });
  }
  const profile = profileResponse.ok ? await profileResponse.json().catch(() => null) : null;
  if (!profile || (typeof profile.id !== "string" && typeof profile.id !== "number")) {
    return redirect(origin + "/?auth_error=provider_profile", 302, { "set-cookie": clearState });
  }

  const subject = String(profile.id);
  const userId = crypto.randomUUID();
  try {
    await env.DB.prepare(
      "INSERT INTO users (id, auth_provider, auth_subject) VALUES (?, 'kakao', ?) ON CONFLICT(auth_provider, auth_subject) DO UPDATE SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')"
    ).bind(userId, subject).run();
    const user = await env.DB.prepare(
      "SELECT id, guardian_approved FROM users WHERE auth_provider = 'kakao' AND auth_subject = ? LIMIT 1"
    ).bind(subject).first();
    if (!user) throw new Error("User upsert did not return an account");
    const sessionToken = await signSession(user.id, env.SESSION_SECRET);
    const location = Number(user.guardian_approved) === 1
      ? origin + "/?account=consent"
      : origin + "/?account=guardian";
    return redirect(location, 302, {
      "set-cookie": [clearState, sessionCookie(sessionToken)]
    });
  } catch {
    return redirect(origin + "/?auth_error=account_storage", 302, { "set-cookie": clearState });
  }
}

async function requireSameOrigin(request) {
  return sameOrigin(request) ? null : apiError("ORIGIN_NOT_ALLOWED", 403);
}

async function getMe(request, env) {
  if (!authEnabled(env)) return json({ ok: true, authenticated: false, loginEnabled: false });
  const user = await getAccount(request, env);
  if (!user) return json({ ok: true, authenticated: false, loginEnabled: authEnabled(env) });
  const readiness = await accountReadiness(user, env);
  return json({
    ok: true,
    authenticated: true,
    status: readiness.ready ? "ready" : readiness.reason.toLowerCase(),
    guardianApproved: Number(user.guardian_approved) === 1,
    loginEnabled: authEnabled(env)
  });
}

async function approveGuardian(request, env) {
  if (!authEnabled(env)) return apiError("ACCOUNT_LOGIN_NOT_CONFIGURED", 503);
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  if (!env.GUARDIAN_APPROVAL_CODE || env.GUARDIAN_APPROVAL_CODE.length < 24) {
    return apiError("GUARDIAN_APPROVAL_NOT_CONFIGURED", 503);
  }
  const user = await getAccount(request, env);
  if (!user) return apiError("AUTH_REQUIRED", 401);
  if (Number(user.guardian_approved) === 1) return json({ ok: true, guardianApproved: true });
  const attempts = await env.DB.prepare(
    "INSERT INTO guardian_approval_attempts (user_id, window_started_at, attempts) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1) ON CONFLICT(user_id) DO UPDATE SET attempts = CASE WHEN window_started_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes') THEN 1 ELSE attempts + 1 END, window_started_at = CASE WHEN window_started_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes') THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE window_started_at END RETURNING attempts"
  ).bind(user.id).first();
  if (Number(attempts?.attempts || 0) > 5) return apiError("GUARDIAN_APPROVAL_RATE_LIMITED", 429);
  const body = await readJson(request);
  if (body.error) return apiError(body.error, 400);
  const code = typeof body.value.code === "string" ? body.value.code : "";
  if (!constantTimeEqual(code, env.GUARDIAN_APPROVAL_CODE)) return apiError("GUARDIAN_APPROVAL_INVALID", 403);
  await env.DB.prepare("DELETE FROM guardian_approval_attempts WHERE user_id = ?").bind(user.id).run();
  await env.DB.prepare(
    "UPDATE users SET guardian_approved = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).bind(user.id).run();
  return json({ ok: true, guardianApproved: true });
}

async function saveConsents(request, env) {
  if (!authEnabled(env)) return apiError("ACCOUNT_LOGIN_NOT_CONFIGURED", 503);
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  const user = await getAccount(request, env);
  if (!user) return apiError("AUTH_REQUIRED", 401);
  if (Number(user.guardian_approved) !== 1) return apiError("GUARDIAN_APPROVAL_REQUIRED", 403);
  if (env.ACCOUNT_POLICIES_APPROVED !== "true" || !env.TERMS_POLICY_VERSION || !env.PRIVACY_POLICY_VERSION) {
    return apiError("POLICY_REVIEW_REQUIRED", 503);
  }
  const body = await readJson(request);
  if (body.error) return apiError(body.error, 400);
  if (body.value.terms !== true || body.value.privacy !== true) return apiError("REQUIRED_CONSENT_MISSING", 400);
  const statements = [
    env.DB.prepare("INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES (?, 'terms', ?, 1) ON CONFLICT(user_id, consent_type, policy_version) DO UPDATE SET granted = 1, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(user.id, env.TERMS_POLICY_VERSION),
    env.DB.prepare("INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES (?, 'privacy', ?, 1) ON CONFLICT(user_id, consent_type, policy_version) DO UPDATE SET granted = 1, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(user.id, env.PRIVACY_POLICY_VERSION)
  ];
  await env.DB.batch(statements);
  return json({ ok: true, consentSaved: true });
}

async function getPreferences(request, env) {
  const access = await currentReadyAccount(request, env);
  if (access.response) return access.response;
  const row = await env.DB.prepare("SELECT product_alerts, raffle_alerts, tournament_alerts, official_event_alerts FROM notification_preferences WHERE user_id = ?").bind(access.user.id).first();
  return json({
    ok: true,
    preferences: row || { product_alerts: 1, raffle_alerts: 1, tournament_alerts: 0, official_event_alerts: 0 }
  });
}

async function putPreferences(request, env) {
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  const access = await currentReadyAccount(request, env);
  if (access.response) return access.response;
  const body = await readJson(request);
  if (body.error) return apiError(body.error, 400);
  const keys = ["product_alerts", "raffle_alerts", "tournament_alerts", "official_event_alerts"];
  if (keys.some(key => typeof body.value[key] !== "boolean")) return apiError("INVALID_PREFERENCES", 400);
  await env.DB.prepare(
    "INSERT INTO notification_preferences (user_id, product_alerts, raffle_alerts, tournament_alerts, official_event_alerts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET product_alerts = excluded.product_alerts, raffle_alerts = excluded.raffle_alerts, tournament_alerts = excluded.tournament_alerts, official_event_alerts = excluded.official_event_alerts, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')"
  ).bind(access.user.id, ...keys.map(key => body.value[key] ? 1 : 0)).run();
  return json({ ok: true });
}

async function recordVisit(request, env) {
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  const access = await currentReadyAccount(request, env);
  if (access.response) return access.response;
  const date = todayInSeoul();
  await env.DB.prepare("INSERT OR IGNORE INTO collection_visits (user_id, visit_date) VALUES (?, ?)").bind(access.user.id, date).run();
  const countRow = await env.DB.prepare("SELECT COUNT(*) AS count FROM collection_visits WHERE user_id = ?").bind(access.user.id).first();
  const count = Number(countRow?.count || 0);
  const eligible = CHARACTERS.filter(([, unlockAt]) => unlockAt <= count);
  for (let index = 0; index < eligible.length; index++) {
    const [characterId] = eligible[index];
    await env.DB.prepare(
      "INSERT OR IGNORE INTO user_collection (user_id, character_id, selected) VALUES (?, ?, ?)"
    ).bind(access.user.id, characterId, index === 0 ? 1 : 0).run();
  }
  return json({ ok: true, visitCount: count, unlockedCharacterIds: eligible.map(([id]) => id) });
}

async function getCollection(request, env) {
  const access = await currentReadyAccount(request, env);
  if (access.response) return access.response;
  const rows = await env.DB.prepare("SELECT character_id, unlocked_at, selected FROM user_collection WHERE user_id = ? ORDER BY unlocked_at, character_id").bind(access.user.id).all();
  const visits = await env.DB.prepare("SELECT COUNT(*) AS count FROM collection_visits WHERE user_id = ?").bind(access.user.id).first();
  return json({ ok: true, visitCount: Number(visits?.count || 0), characters: rows.results || [] });
}

async function selectCollectionCharacter(request, env) {
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  const access = await currentReadyAccount(request, env);
  if (access.response) return access.response;
  const body = await readJson(request);
  if (body.error) return apiError(body.error, 400);
  const characterId = body.value.characterId;
  if (typeof characterId !== "string" || !CHARACTERS.some(([id]) => id === characterId)) return apiError("INVALID_CHARACTER", 400);
  const unlocked = await env.DB.prepare("SELECT 1 AS ok FROM user_collection WHERE user_id = ? AND character_id = ? LIMIT 1").bind(access.user.id, characterId).first();
  if (!unlocked) return apiError("CHARACTER_LOCKED", 403);
  await env.DB.batch([
    env.DB.prepare("UPDATE user_collection SET selected = 0 WHERE user_id = ?").bind(access.user.id),
    env.DB.prepare("UPDATE user_collection SET selected = 1 WHERE user_id = ? AND character_id = ?").bind(access.user.id, characterId)
  ]);
  return json({ ok: true, selectedCharacterId: characterId });
}


function decodeBase64UrlLength(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return -1;
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    return atob(padded).length;
  } catch { return -1; }
}

function validUncompressedP256Key(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const binary = atob(padded);
    return binary.length === 65 && binary.charCodeAt(0) === 4;
  } catch { return false; }
}

function validPushSubscription(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (typeof value.endpoint !== "string" || value.endpoint.length > 2048) return false;
  try {
    const endpoint = new URL(value.endpoint);
    const host = endpoint.hostname.toLowerCase();
    const allowedHost = host === "fcm.googleapis.com" || host === "web.push.apple.com" ||
      host.endsWith(".push.services.mozilla.com") || host.endsWith(".notify.windows.com") ||
      host.endsWith(".push.apple.com");
    if (endpoint.protocol !== "https:" || !allowedHost || endpoint.username || endpoint.password) return false;
  } catch { return false; }
  if (!validUncompressedP256Key(value.p256dh)) return false;
  if (decodeBase64UrlLength(value.auth) !== 16) return false;
  return value.contentEncoding === undefined || value.contentEncoding === "aes128gcm";
}

async function registerPushSubscription(request, env) {
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  const access = await currentReadyAccount(request, env);
  if (access.response) return access.response;
  const body = await readJson(request, 4096);
  if (body.error) return apiError(body.error, 400);
  if (!validPushSubscription(body.value)) return apiError("INVALID_PUSH_SUBSCRIPTION", 400);

  const { endpoint, p256dh, auth } = body.value;
  const existing = await env.DB.prepare(
    "SELECT id, user_id FROM push_subscriptions WHERE endpoint = ? LIMIT 1"
  ).bind(endpoint).first();
  if (existing && existing.user_id !== access.user.id) {
    return apiError("PUSH_ENDPOINT_ALREADY_IN_USE", 409);
  }
  if (existing) {
    await env.DB.prepare(
      "UPDATE push_subscriptions SET p256dh_key = ?, auth_key = ?, content_encoding = 'aes128gcm', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND user_id = ?"
    ).bind(p256dh, auth, existing.id, access.user.id).run();
    return json({ ok: true, subscriptionSaved: true });
  }

  try {
    await env.DB.prepare(
      "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh_key, auth_key, content_encoding) VALUES (?, ?, ?, ?, ?, 'aes128gcm')"
    ).bind(crypto.randomUUID(), access.user.id, endpoint, p256dh, auth).run();
  } catch {
    // A concurrent request may have claimed the globally unique endpoint.
    const raced = await env.DB.prepare(
      "SELECT id, user_id FROM push_subscriptions WHERE endpoint = ? LIMIT 1"
    ).bind(endpoint).first();
    if (!raced || raced.user_id !== access.user.id) return apiError("PUSH_ENDPOINT_ALREADY_IN_USE", 409);
    await env.DB.prepare(
      "UPDATE push_subscriptions SET p256dh_key = ?, auth_key = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND user_id = ?"
    ).bind(p256dh, auth, raced.id, access.user.id).run();
  }
  return json({ ok: true, subscriptionSaved: true });
}

async function removePushSubscription(request, env) {
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  const access = await currentReadyAccount(request, env);
  if (access.response) return access.response;
  const body = await readJson(request, 4096);
  if (body.error) return apiError(body.error, 400);
  if (typeof body.value.endpoint !== "string" || body.value.endpoint.length > 2048) {
    return apiError("INVALID_PUSH_ENDPOINT", 400);
  }
  const result = await env.DB.prepare(
    "DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?"
  ).bind(body.value.endpoint, access.user.id).run();
  return json({ ok: true, subscriptionRemoved: Number(result.meta?.changes || 0) > 0 });
}


const PUSH_PREFERENCE_COLUMNS = Object.freeze({
  product: { column: "product_alerts", defaultValue: 1 },
  raffle: { column: "raffle_alerts", defaultValue: 1 },
  tournament: { column: "tournament_alerts", defaultValue: 0 },
  official_event: { column: "official_event_alerts", defaultValue: 0 }
});

function getPushPublicKey(env) {
  if (!env.VAPID_PUBLIC_KEY) return apiError("PUSH_NOT_CONFIGURED", 503);
  try {
    const key = validUncompressedP256Key(env.VAPID_PUBLIC_KEY) ? env.VAPID_PUBLIC_KEY : "";
    if (!key) return apiError("PUSH_NOT_CONFIGURED", 503);
    return json({ ok: true, publicKey: key });
  } catch { return apiError("PUSH_NOT_CONFIGURED", 503); }
}

async function dispatchPushNotifications(request, env) {
  if (!env.PUSH_DISPATCH_SECRET || env.PUSH_DISPATCH_SECRET.length < 32) {
    return apiError("PUSH_DISPATCH_NOT_CONFIGURED", 503);
  }
  const authorization = request.headers.get("authorization") || "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!constantTimeEqual(supplied, env.PUSH_DISPATCH_SECRET)) return apiError("UNAUTHORIZED", 401);
  if (!env.DB || !appOrigin(env)) return apiError("PUSH_SERVICE_NOT_CONFIGURED", 503);

  const body = await readJson(request, 8192);
  if (body.error) return apiError(body.error, 400);
  const value = body.value;
  if (typeof value.kind !== "string" || !Object.hasOwn(PUSH_PREFERENCE_COLUMNS, value.kind)) return apiError("INVALID_PUSH_KIND", 400);
  const preference = PUSH_PREFERENCE_COLUMNS[value.kind];
  if (typeof value.eventId !== "string" || !value.eventId.trim() ||
      value.eventId.length > 4096 || /[\u0000-\u001f\u007f]/.test(value.eventId)) {
    return apiError("INVALID_PUSH_EVENT_ID", 400);
  }
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 80 ||
      typeof value.body !== "string" || !value.body.trim() || value.body.length > 240) {
    return apiError("INVALID_PUSH_CONTENT", 400);
  }
  let targetUrl = appOrigin(env) + "/";
  if (value.url !== undefined) {
    try {
      const parsed = new URL(value.url);
      if (parsed.origin !== appOrigin(env) || parsed.username || parsed.password) return apiError("INVALID_PUSH_URL", 400);
      targetUrl = parsed.toString();
    } catch { return apiError("INVALID_PUSH_URL", 400); }
  }

  try {
    await env.DB.prepare("DELETE FROM push_events WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')").run();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO push_events (event_key, kind, title, body, destination_url) VALUES (?, ?, ?, ?, ?)"
    ).bind(value.eventId, value.kind, value.title.trim(), value.body.trim(), targetUrl).run();
    const stored = await env.DB.prepare(
      "SELECT kind, title, body, destination_url FROM push_events WHERE event_key = ? LIMIT 1"
    ).bind(value.eventId).first();
    if (!stored || stored.kind !== value.kind || stored.title !== value.title.trim() ||
        stored.body !== value.body.trim() || stored.destination_url !== targetUrl) {
      return apiError("PUSH_EVENT_ID_CONFLICT", 409);
    }
  } catch {
    return apiError("PUSH_STORAGE_UNAVAILABLE", 503);
  }

  let rows;
  try {
    rows = await env.DB.prepare(
      "SELECT ps.id, ps.user_id, ps.endpoint, ps.p256dh_key, ps.auth_key " +
      "FROM push_subscriptions ps LEFT JOIN notification_preferences np ON np.user_id = ps.user_id " +
      "WHERE COALESCE(np." + preference.column + ", " + preference.defaultValue + ") = 1 LIMIT 500"
    ).all();
  } catch {
    return apiError("PUSH_STORAGE_UNAVAILABLE", 503);
  }

  const summary = { attempted: 0, sent: 0, expired: 0, failed: 0, skipped: 0 };
  for (const subscription of rows.results || []) {
    try {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO push_deliveries (event_key, subscription_id, status) VALUES (?, ?, 'pending')"
      ).bind(value.eventId, subscription.id).run();
      const claim = await env.DB.prepare(
        "UPDATE push_deliveries SET status = 'sending', attempted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') " +
        "WHERE event_key = ? AND subscription_id = ? AND (status IN ('pending','failed') OR (status = 'sending' AND updated_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes'))) RETURNING status"
      ).bind(value.eventId, subscription.id).first();
      if (!claim) {
        summary.skipped++;
        continue;
      }
      summary.attempted++;
      try {
        const response = await sendWebPushNotification({
          endpoint: subscription.endpoint,
          p256dh: subscription.p256dh_key,
          auth: subscription.auth_key
        }, {
          title: value.title.trim(),
          body: value.body.trim(),
          url: targetUrl,
          tag: "poke-alert-" + value.eventId.slice(0, 80)
        }, env);
        if (response.ok) {
          summary.sent++;
          await env.DB.prepare(
            "UPDATE push_deliveries SET status = 'sent', sent_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE event_key = ? AND subscription_id = ?"
          ).bind(value.eventId, subscription.id).run();
          await env.DB.prepare(
            "UPDATE push_subscriptions SET last_success_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
          ).bind(subscription.id).run();
        } else if (response.status === 404 || response.status === 410) {
          summary.expired++;
          await env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(subscription.id).run();
        } else {
          summary.failed++;
          await env.DB.prepare(
            "UPDATE push_deliveries SET status = 'failed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE event_key = ? AND subscription_id = ?"
          ).bind(value.eventId, subscription.id).run();
        }
      } catch {
        summary.failed++;
        await env.DB.prepare(
          "UPDATE push_deliveries SET status = 'failed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE event_key = ? AND subscription_id = ?"
        ).bind(value.eventId, subscription.id).run();
      }
    } catch {
      summary.failed++;
    }
  }
  return json({ ok: true, ...summary });
}

async function logout(request) {
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  return json({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
}

async function deleteAccount(request, env) {
  const originError = await requireSameOrigin(request);
  if (originError) return originError;
  const user = await getAccount(request, env);
  if (!user) return apiError("AUTH_REQUIRED", 401);
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id).run();
  return json({ ok: true, accountDeleted: true }, 200, { "set-cookie": clearSessionCookie() });
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "GET" && path === "/api/auth/kakao/start") return startKakaoLogin(request, env);
  if (request.method === "GET" && path === "/api/auth/kakao/callback") return kakaoCallback(request, env);
  if (request.method === "POST" && path === "/api/auth/logout") return logout(request);
  if (request.method === "POST" && path === "/api/account/delete") return deleteAccount(request, env);
  if (request.method === "POST" && path === "/api/push/subscriptions") return registerPushSubscription(request, env);
  if (request.method === "DELETE" && path === "/api/push/subscriptions") return removePushSubscription(request, env);
  if (request.method === "GET" && path === "/api/push/public-key") return getPushPublicKey(env);
  if (request.method === "POST" && path === "/api/push/dispatch") return dispatchPushNotifications(request, env);
  if (request.method === "GET" && path === "/api/me") return getMe(request, env);
  if (request.method === "POST" && path === "/api/guardian/approve") return approveGuardian(request, env);
  if (request.method === "POST" && path === "/api/consents") return saveConsents(request, env);
  if (request.method === "GET" && path === "/api/preferences") return getPreferences(request, env);
  if (request.method === "PUT" && path === "/api/preferences") return putPreferences(request, env);
  if (request.method === "POST" && path === "/api/visits") return recordVisit(request, env);
  if (request.method === "GET" && path === "/api/collection") return getCollection(request, env);
  if (request.method === "PUT" && path === "/api/collection") return selectCollectionCharacter(request, env);
  return apiError("NOT_FOUND", 404);
}
