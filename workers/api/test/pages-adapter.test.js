import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../../../functions/[[path]].js";

test("Cloudflare Pages adapter forwards same-origin API requests to the Worker", async () => {
  const request = new Request("https://poke-alert.pages.dev/api/v1/health");
  const env = {
    DB: {
      prepare(sql) {
        assert.equal(sql, "SELECT 1 AS ok");
        return { async first() { return { ok: 1 }; } };
      },
    },
  };

  const response = await onRequest({ request, env });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    database: "connected",
  });
});

test("Cloudflare Pages adapter forwards internal endpoints to the secret-protected Worker", async () => {
  const response = await onRequest({
    request: new Request("https://poke-alert.pages.dev/internal/v1/announcements/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer wrong-secret" },
      body: JSON.stringify({ announcements: [] }),
    }),
    env: { INGEST_SECRET: "expected-secret" },
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
});

test("Cloudflare Pages adapter preserves the allowed same-origin credentialed CORS contract", async () => {
  const env = {
    ALLOWED_ORIGINS: "https://poke-alert.pages.dev",
    DB: {
      prepare() {
        return { async first() { return { ok: 1 }; } };
      },
    },
  };
  const allowed = await onRequest({
    request: new Request("https://poke-alert.pages.dev/api/v1/health", {
      headers: { Origin: "https://poke-alert.pages.dev" },
    }),
    env,
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://poke-alert.pages.dev");
  assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");
  assert.equal(allowed.headers.get("vary"), "Origin");

  const denied = await onRequest({
    request: new Request("https://poke-alert.pages.dev/api/v1/health", {
      headers: { Origin: "https://attacker.example" },
    }),
    env,
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(await denied.json(), { error: "origin_not_allowed" });
});
