import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const ORIGIN = "https://euseong1013.github.io";
const cookieName = "__Host-poke_session";
const tokenA = "a".repeat(64);
const tokenB = "b".repeat(64);
const hash = value => createHash("sha256").update(value).digest("hex");

function makeDatabase() {
  const calls = [];
  const sessions = new Map([
    [hash(tokenA), { id: "user-a", created_at: "2026-12-20T00:00:00Z" }],
    [hash(tokenB), { id: "user-b", created_at: "2026-12-20T00:00:00Z" }],
  ]);
  const DB = {
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) { call.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) return sessions.get(call.values[0]) || null;
          if (sql.includes("FROM consent_records")) return { accepted: 2 };
          if (sql.includes("FROM preferences")) {
            const userId = call.values[0];
            return {
              notifications_enabled: userId === "user-a" ? 1 : 0,
              product_enabled: 1,
              raffle_enabled: userId === "user-a" ? 0 : 1,
              tournament_enabled: 0,
              official_event_enabled: 0,
            };
          }
          return null;
        },
        async all() { return { results: [] }; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
  };
  return { DB, calls };
}

async function getPreferences(token, env) {
  return worker.fetch(new Request("https://api.example.test/api/v1/preferences", {
    headers: {
      Origin: ORIGIN,
      Cookie: `${cookieName}=${token}`,
    },
  }), env);
}

test("preference reads are isolated by the authenticated user for two accounts", async () => {
  const { DB, calls } = makeDatabase();
  const env = {
    DB,
    ALLOWED_ORIGINS: ORIGIN,
    ACCOUNT_AUTH_ENABLED: "true",
    ACCOUNT_POLICIES_APPROVED: "true",
    TERMS_VERSION: "1.0",
    PRIVACY_VERSION: "1.0",
  };

  const responseA = await getPreferences(tokenA, env);
  const responseB = await getPreferences(tokenB, env);

  assert.equal(responseA.status, 200);
  assert.equal(responseB.status, 200);
  assert.deepEqual(await responseA.json(), {
    preferences: { notifications_enabled: 1, product_enabled: 1, raffle_enabled: 0, tournament_enabled: 0, official_event_enabled: 0 },
  });
  assert.deepEqual(await responseB.json(), {
    preferences: { notifications_enabled: 0, product_enabled: 1, raffle_enabled: 1, tournament_enabled: 0, official_event_enabled: 0 },
  });

  const preferenceQueries = calls.filter(call => call.sql.includes(
    "SELECT notifications_enabled, product_enabled, raffle_enabled, tournament_enabled, official_event_enabled FROM preferences"
  ));
  assert.deepEqual(preferenceQueries.map(call => call.values[0]), ["user-a", "user-b"]);
});

test("preference reads do not expose data when required consent is missing", async () => {
  const { DB, calls } = makeDatabase();
  const originalPrepare = DB.prepare;
  DB.prepare = function(sql) {
    if (sql.includes("FROM consent_records")) {
      return {
        bind() { return this; },
        async first() { return { accepted: 1 }; },
      };
    }
    return originalPrepare.call(this, sql);
  };
  const env = {
    DB,
    ALLOWED_ORIGINS: ORIGIN,
    ACCOUNT_AUTH_ENABLED: "true",
    ACCOUNT_POLICIES_APPROVED: "true",
    TERMS_VERSION: "1.0",
    PRIVACY_VERSION: "1.0",
  };

  const response = await getPreferences(tokenA, env);
  assert.equal(response.status, 428);
  assert.deepEqual(await response.json(), { error: "required_consents_required" });
  assert.equal(calls.some(call => call.sql.includes("FROM preferences")), false);
});


test("client-supplied account identifiers cannot switch the authenticated account", async () => {
  const { DB, calls } = makeDatabase();
  const env = {
    DB,
    ALLOWED_ORIGINS: ORIGIN,
    ACCOUNT_AUTH_ENABLED: "true",
    ACCOUNT_POLICIES_APPROVED: "true",
    TERMS_VERSION: "1.0",
    PRIVACY_VERSION: "1.0",
  };

  const response = await worker.fetch(new Request(
    "https://api.example.test/api/v1/preferences?user_id=user-b&account_id=user-b",
    {
      headers: {
        Origin: ORIGIN,
        Cookie: `${cookieName}=${tokenA}`,
        "X-Account-Id": "user-b",
      },
    },
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    preferences: { notifications_enabled: 1, product_enabled: 1, raffle_enabled: 0, tournament_enabled: 0, official_event_enabled: 0 },
  });
  const preferenceQuery = calls.find(call => call.sql.includes(
    "SELECT notifications_enabled, product_enabled, raffle_enabled, tournament_enabled, official_event_enabled FROM preferences"
  ));
  assert.ok(preferenceQuery);
  assert.equal(preferenceQuery.values[0], "user-a");
  assert.notEqual(preferenceQuery.values[0], "user-b");
});

test("client-supplied account identifiers cannot switch delivery history to another user", async () => {
  const { DB, calls } = makeDatabase();
  const env = {
    DB,
    ALLOWED_ORIGINS: ORIGIN,
    ACCOUNT_AUTH_ENABLED: "true",
    ACCOUNT_POLICIES_APPROVED: "true",
    TERMS_VERSION: "1.0",
    PRIVACY_VERSION: "1.0",
  };

  const response = await worker.fetch(new Request(
    "https://api.example.test/api/v1/deliveries?user_id=user-b&account_id=user-b&limit=10",
    {
      headers: {
        Origin: ORIGIN,
        Cookie: `${cookieName}=${tokenA}`,
        "X-Account-Id": "user-b",
      },
    },
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deliveries: [] });
  const deliveryQuery = calls.find(call => call.sql.includes(
    "FROM deliveries d JOIN announcements a"
  ));
  assert.ok(deliveryQuery);
  assert.equal(deliveryQuery.values[0], "user-a");
  assert.equal(deliveryQuery.values[1], 10);
});
