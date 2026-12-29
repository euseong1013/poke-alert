const encoder = new TextEncoder();
const SESSION_COOKIE = "pa_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signSession(userId, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must contain at least 32 characters");
  const payload = toBase64Url(encoder.encode(JSON.stringify({
    sub: userId,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_SECONDS,
    iss: "poke-alert"
  })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload)));
  return payload + "." + toBase64Url(signature);
}

export async function verifySession(token, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!token || !secret || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), fromBase64Url(parts[1]), encoder.encode(parts[0]));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    if (payload.iss !== "poke-alert" || typeof payload.sub !== "string" || !payload.sub ||
        !Number.isInteger(payload.iat) || payload.iat > nowSeconds + 60 ||
        !Number.isInteger(payload.exp) || payload.exp <= nowSeconds ||
        payload.exp <= payload.iat || payload.exp - payload.iat > SESSION_SECONDS) return null;
    return { userId: payload.sub, expiresAt: payload.exp };
  } catch {
    return null;
  }
}

export async function sessionFromRequest(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  return verifySession(token, env.SESSION_SECRET);
}

export function cookieValue(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(index + 1).trim()); }
    catch { return null; }
  }
  return null;
}

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export async function getAccount(request, env) {
  const session = await sessionFromRequest(request, env);
  if (!session || !env.DB) return null;
  return env.DB.prepare(
    "SELECT id, guardian_approved, created_at FROM users WHERE id = ? LIMIT 1"
  ).bind(session.userId).first();
}

export async function accountReadiness(user, env) {
  if (!user) return { ready: false, reason: "AUTH_REQUIRED" };
  if (Number(user.guardian_approved) !== 1) return { ready: false, reason: "GUARDIAN_APPROVAL_REQUIRED" };
  if (env.ACCOUNT_POLICIES_APPROVED !== "true" || !env.TERMS_POLICY_VERSION || !env.PRIVACY_POLICY_VERSION) {
    return { ready: false, reason: "POLICY_REVIEW_REQUIRED" };
  }
  const rows = await env.DB.prepare(
    "SELECT consent_type FROM user_consents WHERE user_id = ? AND granted = 1 AND ((consent_type = 'terms' AND policy_version = ?) OR (consent_type = 'privacy' AND policy_version = ?))"
  ).bind(user.id, env.TERMS_POLICY_VERSION, env.PRIVACY_POLICY_VERSION).all();
  const accepted = new Set((rows.results || []).map(row => row.consent_type));
  if (!accepted.has("terms") || !accepted.has("privacy")) return { ready: false, reason: "CONSENT_REQUIRED" };
  return { ready: true };
}

export function todayInSeoul(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const get = type => parts.find(part => part.type === type)?.value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
}
