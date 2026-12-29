import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { signSession, verifySession, constantTimeEqual, accountReadiness } from "../functions/_lib/auth.js";
import { sameOrigin, readJson, redirect } from "../functions/_lib/http.js";

test("signed sessions accept only untampered, unexpired user claims", async () => {
  const secret = "a".repeat(48);
  const token = await signSession("user-123", secret, 1000);
  assert.deepEqual(await verifySession(token, secret, 1001), { userId: "user-123", expiresAt: 1000 + 604800 });
  assert.equal(await verifySession(token + "x", secret, 1001), null);
  assert.equal(await verifySession(token, secret, 1000 + 604800), null);
  assert.equal(await verifySession(token, "b".repeat(48), 1001), null);
  const futureToken = await signSession("user-123", secret, 5000);
  assert.equal(await verifySession(futureToken, secret, 1001), null);
});

test("session signing refuses short secrets", async () => {
  await assert.rejects(() => signSession("user-123", "short", 1000));
});

test("constant-time comparison handles equal and unequal values", () => {
  assert.equal(constantTimeEqual("guardian-code", "guardian-code"), true);
  assert.equal(constantTimeEqual("guardian-code", "guardian-codf"), false);
  assert.equal(constantTimeEqual("short", "longer"), false);
  assert.equal(constantTimeEqual(null, "x"), false);
});

test("mutating requests require an exact same-origin Origin header", () => {
  assert.equal(sameOrigin(new Request("https://poke-alert-test.pages.dev/api/preferences", {
    method: "PUT", headers: { origin: "https://poke-alert-test.pages.dev" }
  })), true);
  assert.equal(sameOrigin(new Request("https://poke-alert-test.pages.dev/api/preferences", {
    method: "PUT", headers: { origin: "https://evil.example" }
  })), false);
  assert.equal(sameOrigin(new Request("https://poke-alert-test.pages.dev/api/preferences", { method: "PUT" })), false);
});

test("JSON request parser rejects malformed and oversized bodies", async () => {
  const valid = await readJson(new Request("https://example.test/api", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ terms: true })
  }));
  assert.deepEqual(valid.value, { terms: true });
  const malformed = await readJson(new Request("https://example.test/api", { method: "POST", body: "{" }));
  assert.equal(malformed.error, "INVALID_JSON");
  const oversized = await readJson(new Request("https://example.test/api", { method: "POST", body: JSON.stringify({ x: "123456789" }) }), 5);
  assert.equal(oversized.error, "BODY_TOO_LARGE");
});

test("account data stays blocked until guardian approval and both reviewed policies", async () => {
  const pending = await accountReadiness({ id: "u1", guardian_approved: 0 }, {});
  assert.equal(pending.reason, "GUARDIAN_APPROVAL_REQUIRED");
  const noPolicies = await accountReadiness({ id: "u1", guardian_approved: 1 }, {
    ACCOUNT_POLICIES_APPROVED: "false", DB: {}
  });
  assert.equal(noPolicies.reason, "POLICY_REVIEW_REQUIRED");
});

test("Kakao account creation stays disabled until reviewed policy versions are configured", async () => {
  const source = await readFile(new URL("../functions/api/[[path]].js", import.meta.url), "utf8");
  const gate = source.match(/function authEnabled\(env\) \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(gate, /ACCOUNT_POLICIES_APPROVED === "true"/);
  assert.match(gate, /TERMS_POLICY_VERSION/);
  assert.match(gate, /PRIVACY_POLICY_VERSION/);
  assert.match(source, /if \(!authEnabled\(env\)\) return apiError\("ACCOUNT_LOGIN_NOT_CONFIGURED", 503\)/);
});

test("API derives ownership from the verified session and rate-limits guardian approval", async () => {
  const source = await readFile(new URL("../functions/api/[[path]].js", import.meta.url), "utf8");
  assert.match(source, /getAccount\(request, env\)/);
  assert.match(source, /guardian_approval_attempts/);
  assert.match(source, /api\/account\/delete/);
  assert.match(source, /DELETE FROM users WHERE id = \?/);
  assert.match(source, /GUARDIAN_APPROVAL_RATE_LIMITED/);
  assert.match(source, /async function currentReadyAccount\(request, env\) \{\s*if \(!authEnabled\(env\)\)/);
  assert.match(source, /async function getMe\(request, env\) \{\s*if \(!authEnabled\(env\)\)/);
  assert.doesNotMatch(source, /body\.value\.user_id|body\.value\.userId/);
  assert.match(source, /WHERE user_id = \?/);
});

test("redirect helper emits independent Set-Cookie headers", async () => {
  const response = redirect("https://example.test/", 302, { "set-cookie": ["state=one; Path=/", "session=two; Path=/"] });
  assert.equal(response.status, 302);
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /state=one/);
  assert.match(cookies[1], /session=two/);
});

test("account gate migrations default new users to pending guardian review", async () => {
  const migration = await readFile(new URL("../migrations/0003_guardian_account_gate.sql", import.meta.url), "utf8");
  const rateLimit = await readFile(new URL("../migrations/0004_guardian_approval_rate_limit.sql", import.meta.url), "utf8");
  assert.match(migration, /guardian_approved INTEGER NOT NULL DEFAULT 0/);
  assert.match(rateLimit, /guardian_approval_attempts/);
});


test("Web Push APIs validate subscriptions and bind ownership to the signed account", async () => {
  const source = await readFile(new URL("../functions/api/[[path]].js", import.meta.url), "utf8");
  assert.match(source, /async function registerPushSubscription\(request, env\)/);
  assert.match(source, /async function removePushSubscription\(request, env\)/);
  assert.match(source, /currentReadyAccount\(request, env\)/);
  assert.match(source, /PUSH_ENDPOINT_ALREADY_IN_USE/);
  assert.match(source, /validUncompressedP256Key\(value\.p256dh\)/);
  assert.match(source, /decodeBase64UrlLength\(value\.auth\) !== 16/);
  assert.match(source, /endpoint\.protocol !== "https:"/);
  assert.match(source, /WHERE endpoint = \? AND user_id = \?/);
  assert.match(source, /api\/push\/subscriptions/);
  assert.doesNotMatch(source, /body\.value\.user_id|body\.value\.userId/);
});

import { createVapidAuthorization, encryptWebPushPayload } from "../functions/_lib/web-push.js";

function testB64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function testHkdf(ikm, salt, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8
  ));
}

test("Web Push aes128gcm payload uses a valid record header and decrypts", async () => {
  const receiver = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  const receiverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", receiver.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const subscription = { p256dh: testB64Url(receiverPublic), auth: testB64Url(auth) };
  const plain = JSON.stringify({ title: "POKÉ ALERT", body: "새 소식이 있어요" });
  const encrypted = await encryptWebPushPayload(subscription, plain);

  assert.equal(encrypted.length > 16 + 4 + 1 + 65 + 16, true);
  const salt = encrypted.slice(0, 16);
  assert.equal(new DataView(encrypted.buffer, encrypted.byteOffset + 16, 4).getUint32(0), 4096);
  assert.equal(encrypted[20], 65);
  const senderPublic = encrypted.slice(21, 86);
  assert.equal(senderPublic[0], 4);
  const senderKey = await crypto.subtle.importKey(
    "raw", senderPublic, { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: senderKey }, receiver.privateKey, 256
  ));
  const keyInfo = new TextEncoder().encode("WebPush: info\0");
  const info = new Uint8Array(keyInfo.length + receiverPublic.length + senderPublic.length);
  info.set(keyInfo); info.set(receiverPublic, keyInfo.length); info.set(senderPublic, keyInfo.length + receiverPublic.length);
  const ikm = await testHkdf(shared, auth, info, 32);
  const cek = await testHkdf(ikm, salt, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await testHkdf(ikm, salt, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const decoded = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, key, encrypted.slice(86)
  ));
  assert.equal(new TextDecoder().decode(decoded.slice(0, -1)), plain);
  assert.equal(decoded.at(-1), 2);
});

test("VAPID rejects malformed uncompressed P-256 public points", async () => {
  const invalidPublic = new Uint8Array(65);
  invalidPublic[0] = 3;
  const env = {
    VAPID_PUBLIC_KEY: testB64Url(invalidPublic),
    VAPID_PRIVATE_KEY: testB64Url(new Uint8Array(32).fill(1)),
    VAPID_SUBJECT: "mailto:alerts@example.org"
  };
  await assert.rejects(
    () => createVapidAuthorization("https://fcm.googleapis.com/fcm/send/test", env, 1000),
    /INVALID_VAPID_KEYS/
  );
  await assert.rejects(
    () => encryptWebPushPayload({
      p256dh: testB64Url(invalidPublic),
      auth: testB64Url(new Uint8Array(16))
    }, "{}"),
    /INVALID_SUBSCRIPTION_KEYS/
  );
});

test("VAPID rejects a valid-shaped but mismatched public/private key pair", async () => {
  const publicPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const privatePair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", publicPair.publicKey));
  const privateJwk = await crypto.subtle.exportKey("jwk", privatePair.privateKey);
  const env = {
    VAPID_PUBLIC_KEY: testB64Url(publicRaw),
    VAPID_PRIVATE_KEY: privateJwk.d,
    VAPID_SUBJECT: "mailto:alerts@example.org"
  };
  await assert.rejects(
    () => createVapidAuthorization("https://fcm.googleapis.com/fcm/send/test", env, 1000),
    /INVALID_VAPID_KEYS/
  );
});

test("VAPID authorization is a verifiable ES256 JWT scoped to the push endpoint", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const env = {
    VAPID_PUBLIC_KEY: testB64Url(publicRaw),
    VAPID_PRIVATE_KEY: privateJwk.d,
    VAPID_SUBJECT: "mailto:alerts@example.org"
  };
  const authorization = await createVapidAuthorization(
    "https://fcm.googleapis.com/fcm/send/test", env, 1000
  );
  const token = authorization.slice("vapid t=".length).split(",")[0];
  const parts = token.split(".");
  assert.equal(parts.length, 3);
  const decode = part => JSON.parse(new TextDecoder().decode(
    Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - part.length % 4) % 4)), c => c.charCodeAt(0))
  ));
  const header = decode(parts[0]);
  const payload = decode(parts[1]);
  assert.equal(header.alg, "ES256");
  assert.equal(payload.aud, "https://fcm.googleapis.com");
  assert.equal(payload.exp, 1000 + 12 * 60 * 60);
  assert.equal(payload.sub, "mailto:alerts@example.org");
  const signature = Uint8Array.from(atob(parts[2].replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - parts[2].length % 4) % 4)), c => c.charCodeAt(0));
  assert.equal(signature.length, 64);
  assert.equal(await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, pair.publicKey, signature,
    new TextEncoder().encode(parts[0] + "." + parts[1])
  ), true);
});

test("push dispatch is server-secret protected and only sends to selected preference groups", async () => {
  const source = await readFile(new URL("../functions/api/[[path]].js", import.meta.url), "utf8");
  assert.match(source, /async function dispatchPushNotifications\(request, env\)/);
  assert.match(source, /PUSH_DISPATCH_SECRET/);
  assert.match(source, /constantTimeEqual\(supplied, env\.PUSH_DISPATCH_SECRET\)/);
  assert.match(source, /product_alerts/);
  assert.match(source, /raffle_alerts/);
  assert.match(source, /tournament_alerts/);
  assert.match(source, /official_event_alerts/);
  assert.match(source, /response\.status === 404 \|\| response\.status === 410/);
  assert.match(source, /api\/push\/dispatch/);
  assert.match(source, /parsed\.origin !== appOrigin\(env\)/);
  assert.match(source, /INSERT OR IGNORE INTO push_events/);
  assert.match(source, /INSERT OR IGNORE INTO push_deliveries/);
  assert.match(source, /status IN \('pending','failed'\)/);
  assert.match(source, /PUSH_EVENT_ID_CONFLICT/);
  assert.match(source, /created_at < strftime/);
  const dispatcher = await readFile(new URL("../push-send.mjs", import.meta.url), "utf8");
  assert.match(dispatcher, /eventId/);
  assert.match(dispatcher, /PUSH_API_ORIGIN/);
  assert.match(dispatcher, /PUSH_DISPATCH_SECRET/);
  assert.match(dispatcher, /"product", "raffle", "tournament", "official_event"/);
});

test("Cloudflare Pages API module parses and exports its request handler", async () => {
  const api = await import("../functions/api/[[path]].js");
  assert.equal(typeof api.onRequest, "function");
});
