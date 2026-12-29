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
  assert.match(source, /decodeBase64UrlLength\(value\.p256dh\) !== 65/);
  assert.match(source, /decodeBase64UrlLength\(value\.auth\) !== 16/);
  assert.match(source, /endpoint\.protocol !== "https:"/);
  assert.match(source, /WHERE endpoint = \? AND user_id = \?/);
  assert.match(source, /api\/push\/subscriptions/);
  assert.doesNotMatch(source, /body\.value\.user_id|body\.value\.userId/);
});
