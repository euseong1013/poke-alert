import test from "node:test";
import assert from "node:assert/strict";
import { dispatchPushQueue } from "../workers/api/scripts/dispatch-push.mjs";

const counts = {
  claimed: 3, sent: 2, retried: 1, failed: 0, skipped: 0, expired_subscriptions: 0,
};

test("scheduled dispatch stays disabled unless explicitly enabled", async () => {
  const result = await dispatchPushQueue({
    enabled: false,
    apiUrl: "https://poke-alert.example.test",
    secret: "test-secret",
  });
  assert.deepEqual(result, { skipped: true, reason: "disabled" });
});

test("scheduled dispatch skips when secrets are not configured after opt-in", async () => {
  const result = await dispatchPushQueue({ enabled: true, apiUrl: "", secret: "" });
  assert.deepEqual(result, { skipped: true, reason: "not_configured" });
});

test("scheduled dispatch calls only the HTTPS internal endpoint and reports counts", async () => {
  let request;
  const result = await dispatchPushQueue({
    enabled: true,
    apiUrl: "https://poke-alert.example.test",
    secret: "test-secret",
    fetchImpl: async (url, options) => {
      request = { url: url.toString(), options };
      return new Response(JSON.stringify({ processed: counts }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    },
  });
  assert.deepEqual(result, { skipped: false, processed: counts });
  assert.equal(request.url, "https://poke-alert.example.test/internal/v1/push/dispatch");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.headers.Authorization, "Bearer test-secret");
  assert.deepEqual(JSON.parse(request.options.body), { limit: 50 });
});

test("scheduled dispatch rejects insecure or credential-bearing API URLs", async () => {
  for (const apiUrl of [
    "http://poke-alert.example.test",
    "not-a-valid-url",
    "https://user:pass@poke-alert.example.test",
    "https://poke-alert.example.test:444",
    "https://poke-alert.example.test:443",
    " https://poke-alert.example.test",
    "https://poke-alert.example.test?",
    "https://poke-alert.example.test#",
    "https://poke-alert.example.test/?forward=1",
    "https://poke-alert.example.test/nested/api",
  ]) {
    await assert.rejects(
      dispatchPushQueue({ enabled: true, apiUrl, secret: "test-secret", fetchImpl: async () => {
        throw new Error("network must not be called");
      } }),
      /HTTPS URL/,
    );
  }
});

test("scheduled dispatch rejects invalid limits and malformed server results", async () => {
  await assert.rejects(
    dispatchPushQueue({ enabled: true, apiUrl: "https://poke-alert.example.test", secret: "x", limit: 51 }),
    /limit/,
  );
  await assert.rejects(
    dispatchPushQueue({
      enabled: true,
      apiUrl: "https://poke-alert.example.test",
      secret: "x",
      fetchImpl: async () => new Response(JSON.stringify({ processed: { sent: "many" } }), { status: 200 }),
    }),
    /invalid result/,
  );
});

test("scheduled dispatch reports a safe error for failed API responses", async () => {
  await assert.rejects(
    dispatchPushQueue({
      enabled: true,
      apiUrl: "https://poke-alert.example.test",
      secret: "x",
      fetchImpl: async () => new Response("private upstream details", { status: 503 }),
    }),
    /HTTP 503/,
  );
});
