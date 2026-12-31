import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

function makeEnv(rows = []) {
  const calls = [];
  const DB = {
    prepare(sql) {
      calls.push({ sql, values: [] });
      return {
        bind(...values) {
          calls[calls.length - 1].values = values;
          return this;
        },
        async first() {
          const sql = calls[calls.length - 1].sql;
          if (sql.includes("DELETE FROM oauth_states")) return null;
          if (sql.includes("FROM sessions")) return { id: "user-1", created_at: "2026-12-20T00:00:00Z" };
          if (sql.includes("FROM consent_records")) return { accepted: 2 };
          if (sql.includes("FROM preferences")) {
            return { notifications_enabled: 1, product_enabled: 1, raffle_enabled: 1, tournament_enabled: 0, official_event_enabled: 0 };
          }
          return { ok: 1 };
        },
        async all() { return { results: rows }; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
  };
  DB.batch = async statements => statements.map(() => ({
    success: true,
    meta: { changes: 1 },
  }));
  return { env: { DB, ALLOWED_ORIGINS: "https://euseong1013.github.io", ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0", NOTIFICATION_VERSION: "1.0" }, calls };
}

test("Kakao login is fail-closed until both account approval flags and policy versions are present", async () => {
  const { env, calls } = makeEnv();
  env.KAKAO_REST_API_KEY = "test-rest-key";
  env.KAKAO_REDIRECT_URI = "https://api.example.test/auth/kakao/callback";

  env.ACCOUNT_AUTH_ENABLED = "false";
  let response = await worker.fetch(new Request("https://api.example.test/auth/kakao/start"), env);
  assert.equal(response.status, 503);
  assert.equal(calls.length, 0, "disabled login must not create OAuth state");

  env.ACCOUNT_AUTH_ENABLED = "true";
  env.ACCOUNT_POLICIES_APPROVED = "false";
  response = await worker.fetch(new Request("https://api.example.test/auth/kakao/start"), env);
  assert.equal(response.status, 503);
  assert.equal(calls.length, 0, "unapproved policies must keep OAuth disabled");

  env.ACCOUNT_POLICIES_APPROVED = "true";
  delete env.PRIVACY_VERSION;
  response = await worker.fetch(new Request("https://api.example.test/auth/kakao/start"), env);
  assert.equal(response.status, 503, "missing policy versions must fail closed");
  assert.equal(calls.length, 0);

  env.PRIVACY_VERSION = "1.0";
  response = await worker.fetch(new Request("https://api.example.test/auth/kakao/start"), env);
  assert.equal(response.status, 302);
  assert.match(response.headers.get("location"), /^https:\/\/kauth\.kakao\.com\/oauth\/authorize/);
  assert.equal(calls.some(call => call.sql.includes("INSERT INTO oauth_states")), true);
});

test("disabled account access blocks callbacks and existing sessions without touching account data", async () => {
  const { env, calls } = makeEnv();
  env.ACCOUNT_AUTH_ENABLED = "false";

  const callback = await worker.fetch(
    new Request("https://api.example.test/auth/kakao/callback?code=test-code&state=" + "a".repeat(64), {
      headers: { Cookie: "__Host-poke_oauth_state=" + "a".repeat(64) },
    }),
    env,
  );
  assert.equal(callback.status, 302);
  assert.match(callback.headers.get("location"), /login=unavailable/);
  assert.match(callback.headers.get("set-cookie"), /__Host-poke_oauth_state=;.*Max-Age=0/);

  const session = await worker.fetch(
    new Request("https://api.example.test/api/v1/session", {
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "8".repeat(64),
      },
    }),
    env,
  );
  assert.equal(session.status, 200);
  assert.deepEqual(await session.json(), { authenticated: false });
  assert.equal(calls.length, 0, "disabled account access must not query session or consent records");
});

test("API bounds streamed preference request bodies before JSON parsing", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "8".repeat(64),
        "Content-Type": "application/json",
      },
      body: " ".repeat(2049),
    }),
    env,
  );
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "payload_too_large" });
  assert.equal(calls.some(call => call.sql.startsWith("UPDATE preferences")), false);
});

test("internal announcement sync bounds request bodies before parsing", async () => {
  const { env } = makeEnv();
  env.INGEST_SECRET = "test-ingest-secret";
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/announcements/sync", {
      method: "POST",
      headers: { Authorization: "Bearer test-ingest-secret", "Content-Type": "application/json" },
      body: " ".repeat(32769),
    }),
    env,
  );
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "payload_too_large" });
});

test("all authenticated JSON endpoints enforce their own streaming body limit", async () => {
  const cases = [
    { path: "/api/v1/consents", limit: 512 },
    { path: "/api/v1/account/delete", limit: 256 },
    { path: "/api/v1/push/subscriptions", limit: 4096 },
    { path: "/api/v1/push/subscriptions/revoke", limit: 2300 },
  ];
  for (const item of cases) {
    const { env, calls } = makeEnv();
    const response = await worker.fetch(
      new Request("https://api.example.test" + item.path, {
        method: "POST",
        headers: {
          Origin: "https://euseong1013.github.io",
          Cookie: "__Host-poke_session=" + "8".repeat(64),
          "Content-Type": "application/json",
        },
        body: " ".repeat(item.limit + 1),
      }),
      env,
    );
    assert.equal(response.status, 413, item.path);
    assert.deepEqual(await response.json(), { error: "payload_too_large" }, item.path);
    assert.equal(calls.some(call => /^(INSERT|UPDATE|DELETE) /.test(call.sql)), false, item.path);
  }
});

test("internal push dispatch is disabled until account and policy approval gates are enabled", async () => {
  const { env, calls } = makeEnv();
  env.INGEST_SECRET = "test-ingest-secret";
  env.ACCOUNT_POLICIES_APPROVED = "false";
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/push/dispatch", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-ingest-secret",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ limit: 5 }),
    }),
    env,
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "account_access_disabled" });
  assert.equal(calls.length, 0, "disabled push dispatch must not touch the database");
});

test("internal push dispatch enforces its streaming body limit", async () => {
  const { env } = makeEnv();
  env.INGEST_SECRET = "test-ingest-secret";
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/push/dispatch", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-ingest-secret",
        "Content-Type": "application/json",
      },
      body: " ".repeat(1025),
    }),
    env,
  );
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "payload_too_large" });
});

test("API rejects browser origins when the allowlist is not configured", async () => {
  const { env } = makeEnv();
  delete env.ALLOWED_ORIGINS;
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/session", {
      headers: { Origin: "https://euseong1013.github.io" },
    }),
    env,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
});

const VALID_PUSH_SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/test-endpoint",
  keys: {
    p256dh: "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    auth: "AAAAAAAAAAAAAAAAAAAAAA",
  },
};

test("consent history selects the most recently inserted record when timestamps tie", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/consents", {
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "8".repeat(64),
      },
    }),
    env,
  );
  assert.equal(response.status, 200);
  const query = calls.find(call => call.sql.includes("FROM consent_records WHERE user_id"));
  assert.ok(query);
  assert.match(query.sql, /ORDER BY accepted_at DESC, rowid DESC LIMIT 1/);
});

test("required consent gate checks the latest terms and privacy records", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "8".repeat(64),
      },
    }),
    env,
  );
  assert.equal(response.status, 200);
  const query = calls.find(call => call.sql.includes("COUNT(DISTINCT cr.document_type)"));
  assert.ok(query);
  assert.match(query.sql, /cr\.rowid = \(SELECT c2\.rowid/);
  assert.match(query.sql, /ORDER BY c2\.accepted_at DESC, c2\.rowid DESC LIMIT 1/);
  assert.deepEqual(query.values, ["user-1", env.TERMS_VERSION, env.PRIVACY_VERSION]);
});

test("Web Push public key requires an authenticated member with current notification consent", async () => {
  const { env, calls } = makeEnv();
  env.VAPID_PUBLIC_KEY = VALID_PUSH_SUBSCRIPTION.keys.p256dh;
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/public-key", {
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "7".repeat(64),
      },
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { public_key: VALID_PUSH_SUBSCRIPTION.keys.p256dh });
  const unauthenticated = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/public-key"),
    env,
  );
  assert.equal(unauthenticated.status, 401);
  const permission = calls.find(call => call.sql.includes("FROM preferences p WHERE p.user_id"));
  assert.ok(permission);
  assert.match(permission.sql, /document_version = \\?/);
  assert.match(permission.sql, /c\.rowid = \(SELECT c2\.rowid/);
  assert.deepEqual(permission.values, ["user-1", env.NOTIFICATION_VERSION]);

  delete env.VAPID_PUBLIC_KEY;
  const missing = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/public-key", {
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "7".repeat(64),
      },
    }),
    env,
  );
  assert.equal(missing.status, 503);
});

test("Web Push public key is not returned before notification consent", async () => {
  const { env } = makeEnv();
  env.VAPID_PUBLIC_KEY = VALID_PUSH_SUBSCRIPTION.keys.p256dh;
  const originalPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = sql => {
    if (sql.includes("FROM preferences p WHERE p.user_id")) {
      return {
        bind() { return this; },
        async first() { return null; },
      };
    }
    return originalPrepare(sql);
  };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/public-key", {
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "6".repeat(64),
      },
    }),
    env,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "notification_consent_required" });
});

test("Web Push subscription requires current notification consent and stores encrypted credentials", async () => {
  const { env, calls } = makeEnv();
  env.PUSH_ENCRYPTION_KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/subscriptions", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "9".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(VALID_PUSH_SUBSCRIPTION),
    }),
    env,
  );
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { saved: true });
  const permission = calls.find(call => call.sql.includes("FROM consent_records c WHERE c.user_id = p.user_id"));
  assert.ok(permission);
  assert.match(permission.sql, /document_version = \?/);
  assert.match(permission.sql, /c\.rowid = \(SELECT c2\.rowid/);
  assert.deepEqual(permission.values, ["user-1", env.NOTIFICATION_VERSION]);
  const insert = calls.find(call => call.sql.startsWith("INSERT INTO push_subscriptions"));
  assert.ok(insert);
  const transfer = calls.find(call => call.sql.startsWith("UPDATE push_subscriptions") &&
    call.sql.includes("endpoint_hash = ? AND user_id <> ?"));
  assert.ok(transfer, "the endpoint must be revoked from any previous account");
  assert.deepEqual(transfer.values.slice(1), [insert.values[2], "user-1", "user-1", insert.values[2]]);
  assert.match(transfer.sql, /\(SELECT COUNT\(\*\) FROM push_subscriptions target WHERE target\.user_id = \? AND target\.revoked_at IS NULL AND target\.endpoint_hash <> \?\) < 10/s);
  assert.equal(insert.values[1], "user-1");
  assert.match(insert.values[2], /^[a-f0-9]{64}$/);
  assert.match(insert.values[3], /^[A-Za-z0-9_-]+$/);
  assert.match(insert.values[4], /^[A-Za-z0-9_-]+$/);
  assert.equal(insert.values[5], 1);
  assert.deepEqual(insert.values.slice(6), ["user-1", insert.values[2]]);
  assert.match(insert.sql, /COUNT\(\*\).*revoked_at IS NULL/s);
  assert.match(insert.sql, /endpoint_hash <> \?/);
  assert.match(insert.sql, /\) < 10 ON CONFLICT/);
  assert.notEqual(insert.values[3], JSON.stringify(VALID_PUSH_SUBSCRIPTION));
});

test("Web Push subscription enforces the per-account active device limit atomically", async () => {
  const { env } = makeEnv();
  env.PUSH_ENCRYPTION_KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
  env.DB.batch = async statements => statements.map((statement, index) => ({
    success: true,
    meta: { changes: index === 1 ? 0 : 1 },
  }));
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/subscriptions", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "9".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(VALID_PUSH_SUBSCRIPTION),
    }),
    env,
  );
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "push_subscription_limit_reached" });
});

test("Web Push subscription fails closed when encryption key configuration is invalid", async () => {
  const { env, calls } = makeEnv();
  env.PUSH_ENCRYPTION_KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
  env.PUSH_ENCRYPTION_KEY_VERSION = "not-a-version";
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/subscriptions", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "4".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(VALID_PUSH_SUBSCRIPTION),
    }),
    env,
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "push_storage_unavailable" });
  assert.equal(calls.some(call => call.sql.startsWith("INSERT INTO push_subscriptions")), false);
});

test("Web Push subscription rejects unapproved endpoints and malformed key material", async () => {
  const { env, calls } = makeEnv();
  env.PUSH_ENCRYPTION_KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
  const invalid = [
    { ...VALID_PUSH_SUBSCRIPTION, endpoint: "https://attacker.example/collect" },
    { ...VALID_PUSH_SUBSCRIPTION, endpoint: "http://fcm.googleapis.com/fcm/send/test" },
    { ...VALID_PUSH_SUBSCRIPTION, keys: { p256dh: "invalid", auth: "invalid" } },
    { ...VALID_PUSH_SUBSCRIPTION, unexpected: "extra-data" },
    { ...VALID_PUSH_SUBSCRIPTION, keys: { ...VALID_PUSH_SUBSCRIPTION.keys, extra: "field" } },
  ];
  for (const subscription of invalid) {
    const response = await worker.fetch(
      new Request("https://api.example.test/api/v1/push/subscriptions", {
        method: "POST",
        headers: {
          Origin: "https://euseong1013.github.io",
          Cookie: "__Host-poke_session=" + "8".repeat(64),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(subscription),
      }),
      env,
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_push_subscription" });
  }
  assert.equal(calls.some(call => call.sql.startsWith("INSERT INTO push_subscriptions")), false);
});

test("Web Push subscription cannot be stored without notification consent", async () => {
  const { env, calls } = makeEnv();
  env.PUSH_ENCRYPTION_KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
  const originalPrepare = env.DB.prepare;
  env.DB.prepare = function(sql) {
    if (sql.includes("FROM preferences p")) {
      calls.push({ sql, values: [] });
      return { bind(...values) { calls[calls.length - 1].values = values; return this; }, async first() { return null; } };
    }
    return originalPrepare.call(this, sql);
  };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/subscriptions", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "7".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(VALID_PUSH_SUBSCRIPTION),
    }),
    env,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "notification_consent_required" });
  assert.equal(calls.some(call => call.sql.startsWith("INSERT INTO push_subscriptions")), false);
});

test("Web Push subscription can be revoked only for the authenticated account", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/push/subscriptions/revoke", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "6".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ endpoint: VALID_PUSH_SUBSCRIPTION.endpoint }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { revoked: true });
  const update = calls.find(call => call.sql.startsWith("UPDATE push_subscriptions"));
  assert.deepEqual(update.values.slice(1), ["user-1", update.values[2]]);
  assert.match(update.values[2], /^[a-f0-9]{64}$/);
});

test("announcement sync requires the server-side ingest secret", async () => {
  const { env, calls } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/announcements/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ announcements: [] }),
    }),
    env,
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(calls.length, 0);
});

test("announcement sync rejects non-JSON media types", async () => {
  const { env, calls } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/announcements/sync", {
      method: "POST",
      headers: {
        Authorization: "Bearer private-test-secret",
        "Content-Type": "application/jsonp",
      },
      body: JSON.stringify({ announcements: [] }),
    }),
    env,
  );
  assert.equal(response.status, 415);
  assert.deepEqual(await response.json(), { error: "json_required" });
  assert.equal(calls.length, 0);
});

test("announcement sync upserts only validated official card items", async () => {
  const { env, calls } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  let batchSize = 0;
  env.DB.batch = async statements => { batchSize = statements.length; return { success: true }; };
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/announcements/sync", {
      method: "POST",
      headers: {
        Authorization: "Bearer private-test-secret",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ announcements: [{
        title: "포켓몬 카드 신상품",
        url: "https://pokemonkorea.co.kr/news/21588",
        date: "2026년 11월 27일",
        kind: "product",
        releaseDate: "2026-12-01",
      }] }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { synced: 1 });
  assert.equal(batchSize, 4);
  const deactivateIndex = calls.findIndex(call => call.sql === "UPDATE announcements SET active = 0 WHERE active = 1");
  const upsertIndex = calls.findIndex(call => call.sql.includes("ON CONFLICT(source_key) DO UPDATE"));
  const staleCleanupIndex = calls.findIndex(call => call.sql.includes("UPDATE deliveries SET status = 'skipped'") && call.sql.includes("announcement_id IN (SELECT id FROM announcements WHERE active = 0)"));
  const queueIndex = calls.findIndex(call => call.sql.includes("INSERT OR IGNORE INTO deliveries"));
  assert.ok(deactivateIndex >= 0);
  assert.ok(upsertIndex > deactivateIndex);
  assert.ok(staleCleanupIndex > upsertIndex, "stale deliveries must be cancelled after current announcements are reactivated");
  assert.ok(queueIndex > staleCleanupIndex, "new deliveries must be queued after stale deliveries are cancelled");
  const queue = calls[queueIndex];
  assert.ok(queue);
  assert.match(queue.values[0], /^[a-f0-9]{64}$/);
  assert.equal(queue.values.at(-1), env.NOTIFICATION_VERSION);
  assert.equal(queue.values.length, 2);
  assert.match(queue.sql, /product_enabled = 1/);
  assert.match(queue.sql, /tournament_enabled = 1/);
  assert.match(queue.sql, /official_event_enabled = 1/);
  assert.match(queue.sql, /document_type = 'notification'/);
  assert.match(queue.sql, /document_version = \?/);
  assert.match(queue.sql, /c\.rowid = \(SELECT c2\.rowid/);
  assert.match(queue.sql, /withdrawn_at IS NULL/);
});

test("announcement sync accepts tournament and official event categories without losing their canonical kind", async () => {
  for (const kind of ["tournament", "official_event"]) {
    const { env, calls } = makeEnv();
    env.INGEST_SECRET = "private-test-secret";
    env.DB.batch = async statements => ({ success: true, meta: { changes: statements.length } });
    const response = await worker.fetch(
      new Request("https://api.example.test/internal/v1/announcements/sync", {
        method: "POST",
        headers: {
          Authorization: "Bearer private-test-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ announcements: [{
          title: "공식 카드 행사",
          url: "https://pokemonkorea.co.kr/news/31000",
          date: "2026년 12월 20일",
          kind,
        }] }),
      }),
      env,
    );
    assert.equal(response.status, 200, kind);
    assert.deepEqual(await response.json(), { synced: 1 }, kind);
    const insert = calls.find(call => call.sql.startsWith("INSERT INTO announcements"));
    assert.ok(insert, kind);
    assert.equal(insert.values[4], "raffle", "legacy kind must remain within the old CHECK constraint");
    assert.equal(insert.values[5], kind, "canonical category must retain the new category");
    const queue = calls.find(call => call.sql.includes("INSERT OR IGNORE INTO deliveries"));
    assert.ok(queue, kind);
    assert.match(queue.sql, new RegExp(`COALESCE\\(a\\.category, a\\.kind\\) = '${kind}'`));
  }
});

test("maximum announcement snapshot queues all eligible deliveries in one D1 statement", async () => {
  const { env, calls } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  let batchSize = 0;
  env.DB.batch = async statements => { batchSize = statements.length; return { success: true }; };
  const announcements = Array.from({ length: 50 }, (_, index) => ({
    title: "포켓몬 카드 소식 " + index,
    url: "https://pokemonkorea.co.kr/news/" + (30000 + index),
    date: "2026년 12월 20일",
    kind: index % 2 ? "raffle" : "product",
  }));
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/announcements/sync", {
      method: "POST",
      headers: {
        Authorization: "Bearer private-test-secret",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ announcements }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { synced: 50 });
  assert.equal(batchSize, 53);
  const queueStatements = calls.filter(call => call.sql.includes("INSERT OR IGNORE INTO deliveries"));
  assert.equal(queueStatements.length, 1);
  assert.equal(queueStatements[0].values.length, 51);
  assert.equal(queueStatements[0].values.at(-1), env.NOTIFICATION_VERSION);
  assert.equal((queueStatements[0].sql.match(/\?/g) || []).length, 51);
  assert.match(queueStatements[0].sql, /COALESCE\(a.category, a.kind\) = 'product'/);
  assert.match(queueStatements[0].sql, /COALESCE\(a.category, a.kind\) = 'raffle'/);
  assert.match(queueStatements[0].sql, /COALESCE\(a.category, a.kind\) = 'tournament'/);
  assert.match(queueStatements[0].sql, /COALESCE\(a.category, a.kind\) = 'official_event'/);
});

test("empty healthy snapshot cancels stale pending deliveries", async () => {
  const { env, calls } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  let batchSize = 0;
  env.DB.batch = async statements => { batchSize = statements.length; return { success: true }; };
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/announcements/sync", {
      method: "POST",
      headers: {
        Authorization: "Bearer private-test-secret",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ announcements: [] }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { synced: 0 });
  assert.equal(batchSize, 2);
  assert.ok(calls.some(call => call.sql === "UPDATE announcements SET active = 0 WHERE active = 1"));
  assert.ok(calls.some(call =>
    call.sql.includes("UPDATE deliveries SET status = 'skipped'") &&
    call.sql.includes("announcement_id IN (SELECT id FROM announcements WHERE active = 0)")
  ));
  assert.equal(calls.some(call => call.sql.includes("INSERT OR IGNORE INTO deliveries")), false);
});

test("announcement sync rejects non-official URLs and invalid categories", async () => {
  const { env } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  for (const item of [
    { title: "fake", url: "https://example.com/news/1", date: "2026년 12월 20일", kind: "product" },
    { title: "notice", url: "https://pokemonkorea.co.kr/news/1", date: "2026년 12월 20일", kind: "notice" },
    { title: "nonstandard port", url: "https://pokemonkorea.co.kr:444/news/1", date: "2026년 12월 20일", kind: "product" },
    { title: "userinfo URL", url: "https://attacker@pokemonkorea.co.kr/news/1", date: "2026년 12월 20일", kind: "product" },
  ]) {
    const response = await worker.fetch(
      new Request("https://api.example.test/internal/v1/announcements/sync", {
        method: "POST",
        headers: {
          Authorization: "Bearer private-test-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ announcements: [item] }),
      }),
      env,
    );
    assert.equal(response.status, 400);
  }
});

test("announcement sync rejects impossible release and application end dates", async () => {
  const { env } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  let batches = 0;
  env.DB.batch = async () => { batches++; return { success: true }; };
  const base = {
    title: "포켓몬 카드 신상품",
    url: "https://pokemonkorea.co.kr/news/21588",
    date: "2026년 11월 27일",
    kind: "product",
  };
  for (const item of [
    { ...base, releaseDate: "2026-02-30" },
    { ...base, releaseDate: "2026-13-01" },
    { ...base, endDate: "2026-04-31" },
    { ...base, endDate: "2026-00-10" },
  ]) {
    const response = await worker.fetch(
      new Request("https://api.example.test/internal/v1/announcements/sync", {
        method: "POST",
        headers: {
          Authorization: "Bearer private-test-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ announcements: [item] }),
      }),
      env,
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_announcement" });
  }
  assert.equal(batches, 0);
});

test("health endpoint checks D1 and returns a minimal status", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/health"),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", database: "connected" });
});

test("health endpoint fails closed when D1 is unavailable", async () => {
  const env = { DB: { prepare() { throw new Error("private database detail"); } } };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/health"),
    env,
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable", database: "unavailable" });
});

test("unsupported API methods return route-specific Allow headers", async () => {
  const { env } = makeEnv();
  const readOnly = await worker.fetch(
    new Request("https://api.example.test/api/v1/announcements", {
      method: "PUT",
      headers: { Origin: "https://euseong1013.github.io" },
    }),
    env,
  );
  assert.equal(readOnly.status, 405);
  assert.equal(readOnly.headers.get("allow"), "GET, OPTIONS");
  assert.equal(readOnly.headers.get("access-control-allow-origin"), "https://euseong1013.github.io");
  assert.deepEqual(await readOnly.json(), { error: "method_not_allowed" });

  const readWrite = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      method: "PUT",
      headers: { Origin: "https://euseong1013.github.io" },
    }),
    env,
  );
  assert.equal(readWrite.status, 405);
  assert.equal(readWrite.headers.get("allow"), "GET, POST, OPTIONS");

  const missing = await worker.fetch(
    new Request("https://api.example.test/api/v1/missing", {
      method: "PUT",
      headers: { Origin: "https://euseong1013.github.io" },
    }),
    env,
  );
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: "not_found" });
});

test("delivery history is limited to the authenticated account", async () => {
  const { env, calls } = makeEnv([]);
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/deliveries?limit=999", {
      headers: { Cookie: "__Host-poke_session=" + "9".repeat(64) },
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deliveries: [] });
  const query = calls.find(call => call.sql.includes("FROM deliveries d JOIN announcements"));
  assert.ok(query);
  assert.deepEqual(query.values, ["user-1", 50]);
});

test("delivery history requires an authenticated account", async () => {
  const { env, calls } = makeEnv([]);
  const originalPrepare = env.DB.prepare;
  env.DB.prepare = function(sql) {
    if (sql.includes("FROM sessions")) {
      calls.push({ sql, values: [] });
      return { bind() { return this; }, async first() { return null; } };
    }
    return originalPrepare.call(this, sql);
  };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/deliveries"),
    env,
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(calls.some(call => call.sql.includes("FROM deliveries d JOIN announcements")), false);
});
test("announcement endpoint only returns official HTTPS source links", async () => {
  const rows = [
    { id: "a", title: "카드 상품", url: "https://pokemonkorea.co.kr/news/1", kind: "product" },
    { id: "b", title: "외부 링크", url: "https://example.com/fake", kind: "raffle" },
    { id: "c", title: "비보안 링크", url: "http://pokemoncard.co.kr/card/1", kind: "product" },
  ];
  const { env } = makeEnv(rows);
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/announcements"),
    env,
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.announcements.map(item => item.id), ["a"]);
});

test("announcement endpoint parses stored official event details into a safe object", async () => {
  const details = {
    schedule: "2026년 12월 27일 14:00",
    venue: "포켓몬 카드샵 송도",
    registration: "온라인 예약",
    fee: "무료",
  };
  const { env, calls } = makeEnv([{
    id: "event-1",
    title: "공식 대회 안내",
    url: "https://pokemonkorea.co.kr/news/2/53001",
    kind: "tournament",
    published_at: "2026-12-20T00:00:00.000Z",
    event_details: JSON.stringify(details),
  }]);
  const response = await worker.fetch(new Request("https://api.example.test/api/v1/announcements"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.announcements[0].event_details, details);
  assert.match(calls[0].sql, /event_details/);
});

test("malformed stored event detail JSON is omitted instead of breaking public announcements", async () => {
  const { env } = makeEnv([{
    id: "event-2",
    title: "공식 행사 안내",
    url: "https://pokemonkorea.co.kr/news/2/53002",
    kind: "official_event",
    published_at: "2026-12-20T00:00:00.000Z",
    event_details: "{bad json",
  }]);
  const response = await worker.fetch(new Request("https://api.example.test/api/v1/announcements"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.announcements[0].event_details, null);
});

test("announcement endpoint rejects unknown categories", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/announcements?kind=notice"),
    env,
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "invalid_kind" });
  assert.equal(calls.length, 0);
});

test("announcement endpoint clamps excessive limits and binds category", async () => {
  const { env, calls } = makeEnv([]);
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/announcements?kind=raffle&limit=999"),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(calls[0].values, ["raffle", 50]);
  assert.match(calls[0].sql, /COALESCE\(category, kind\)/);
});

test("allowed CORS preflight exposes only the configured browser origin and required headers", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      method: "OPTIONS",
      headers: {
        Origin: "https://euseong1013.github.io",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    }),
    env,
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://euseong1013.github.io");
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, POST, OPTIONS");
  assert.equal(response.headers.get("access-control-allow-headers"), "content-type");
  assert.equal(response.headers.get("access-control-max-age"), "600");
  assert.equal(response.headers.get("vary"), "Origin");
  assert.equal(await response.text(), "");
});

test("CORS preflight advertises only methods supported by each route", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/announcements", {
      method: "OPTIONS",
      headers: {
        Origin: "https://euseong1013.github.io",
        "Access-Control-Request-Method": "GET",
      },
    }),
    env,
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");

  const internal = await worker.fetch(
    new Request("https://api.example.test/internal/v1/push/dispatch", {
      method: "OPTIONS",
      headers: {
        Origin: "https://euseong1013.github.io",
        "Access-Control-Request-Method": "POST",
      },
    }),
    env,
  );
  assert.equal(internal.status, 204);
  assert.equal(internal.headers.get("access-control-allow-methods"), "POST, OPTIONS");
});

test("CORS preflight from an unconfigured origin is rejected before route handling", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      method: "OPTIONS",
      headers: { Origin: "null" },
    }),
    env,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
});

test("unknown origins are rejected", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/health", {
      headers: { Origin: "https://evil.example" },
    }),
    env,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
});

test("POST requests without an Origin are rejected", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/health", { method: "POST" }),
    env,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin_required" });
});

test("Kakao login start creates a hashed one-time state and redirects to Kakao", async () => {
  const { env, calls } = makeEnv();
  env.KAKAO_REST_API_KEY = "test-rest-key";
  env.KAKAO_REDIRECT_URI = "https://api.example.test/auth/kakao/callback";
  const response = await worker.fetch(
    new Request("https://api.example.test/auth/kakao/start"),
    env,
  );
  assert.equal(response.status, 302);
  const target = new URL(response.headers.get("Location"));
  assert.equal(target.origin, "https://kauth.kakao.com");
  assert.equal(target.pathname, "/oauth/authorize");
  assert.equal(target.searchParams.get("client_id"), "test-rest-key");
  assert.equal(target.searchParams.get("redirect_uri"), env.KAKAO_REDIRECT_URI);
  assert.match(target.searchParams.get("state"), /^[a-f0-9]{64}$/);
  assert.ok(response.headers.get("Set-Cookie").includes("__Host-poke_oauth_state=" + target.searchParams.get("state")));
  assert.ok(calls.some(call => call.sql === "DELETE FROM oauth_states WHERE expires_at <= ?"));
  assert.ok(calls.some(call => call.sql === "DELETE FROM sessions WHERE expires_at <= ?"));
  const insert = calls.find(call => call.sql.includes("INSERT INTO oauth_states"));
  assert.ok(insert);
  assert.notEqual(insert.values[0], target.searchParams.get("state"));
});

test("Kakao login start fails safely when configuration is missing", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/auth/kakao/start"),
    env,
  );
  assert.equal(response.status, 503);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  const page = await response.text();
  assert.match(page, /카카오 로그인을 준비하고 있어요/);
  assert.match(page, /href="\/account\.html"/);
});

test("Kakao callback rejects missing or invalid state before token exchange", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/auth/kakao/callback?code=not-a-real-code&state=invalid", {
      headers: { Cookie: "__Host-poke_oauth_state=invalid" },
    }),
    env,
  );
  assert.equal(response.status, 302);
  assert.match(response.headers.get("Location"), /login=cancelled/);
  assert.equal(calls.length, 0);
});

test("Kakao callback never issues a session when atomic account initialization fails", async () => {
  const previousFetch = globalThis.fetch;
  const state = "d".repeat(64);
  let stateConsumed = false;
  let batchCount = 0;
  let batchStatementCount = 0;
  const DB = {
    prepare(sql) {
      return {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("DELETE FROM oauth_states")) {
            if (stateConsumed) return null;
            stateConsumed = true;
            return { state_hash: this.values[0] };
          }
          return null;
        },
      };
    },
    async batch(items) {
      batchCount++;
      batchStatementCount = items.length;
      throw new Error("simulated_atomic_batch_failure");
    },
  };
  globalThis.fetch = async url => {
    const target = new URL(url);
    if (target.hostname === "kauth.kakao.com") {
      return { ok: true, json: async () => ({ access_token: "temporary-token", expires_in: 3600 }) };
    }
    if (target.hostname === "kapi.kakao.com") {
      return { ok: true, json: async () => ({ id: 987654321 }) };
    }
    throw new Error("Unexpected external request");
  };

  try {
    const env = {
      DB,
      ACCOUNT_AUTH_ENABLED: "true",
      ACCOUNT_POLICIES_APPROVED: "true",
      TERMS_VERSION: "1.0",
      PRIVACY_VERSION: "1.0",
      KAKAO_REST_API_KEY: "test-rest-key",
      KAKAO_CLIENT_SECRET: "test-client-secret",
      KAKAO_REDIRECT_URI: "https://app.example.test/auth/kakao/callback",
      FRONTEND_URL: "https://app.example.test/",
    };
    const response = await worker.fetch(new Request(
      "https://app.example.test/auth/kakao/callback?code=fake-code&state=" + state,
      { headers: { Cookie: "__Host-poke_oauth_state=" + state } },
    ), env);

    assert.equal(response.status, 302);
    assert.match(response.headers.get("Location"), /login=failed/);
    assert.equal(batchCount, 1);
    assert.equal(batchStatementCount, 3);
    assert.doesNotMatch(response.headers.get("Set-Cookie") || "", /__Host-poke_session=/);
    assert.match(response.headers.get("Set-Cookie") || "", /__Host-poke_oauth_state=.*Max-Age=0/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("session endpoint never authenticates without a session cookie", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/session"),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { authenticated: false });
});

test("logout requires a browser Origin and rejects requests without one", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/logout", { method: "POST" }),
    env,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin_required" });
});

test("logout returns credentialed CORS headers and expires the session cookie", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/logout", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "9".repeat(64),
      },
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://euseong1013.github.io");
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.match(response.headers.get("Set-Cookie"), /Path=\//);
  assert.match(response.headers.get("Set-Cookie"), /Secure/);
  assert.match(response.headers.get("Set-Cookie"), /HttpOnly/);
  assert.match(response.headers.get("Set-Cookie"), /SameSite=Lax/);
  assert.deepEqual(await response.json(), { logged_out: true });
  assert.ok(calls.some(call => call.sql.startsWith("DELETE FROM sessions")));
});

test("preference endpoints require an authenticated user", async () => {
  const { env } = makeEnv();
  const getResponse = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences"),
    env,
  );
  assert.equal(getResponse.status, 401);
  assert.deepEqual(await getResponse.json(), { error: "unauthorized" });

  const postResponse = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ product_enabled: false }),
    }),
    env,
  );
  assert.equal(postResponse.status, 401);
  assert.deepEqual(await postResponse.json(), { error: "unauthorized" });
});


test("authenticated user can update only their own notification preferences", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "a".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ product_enabled: false }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).preferences, {
    notifications_enabled: 1,
    product_enabled: 0,
    raffle_enabled: 1,
    tournament_enabled: 0,
    official_event_enabled: 0,
  });
  const update = calls.find(call => call.sql.startsWith("UPDATE preferences"));
  assert.deepEqual(update.values, [1, 0, 1, 0, 0, "user-1"]);
  assert.ok(calls.some(call => call.sql.includes("UPDATE deliveries SET status = 'skipped'")));
});

test("turning off all notifications revokes saved Web Push subscriptions", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "5".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ notifications_enabled: false }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.ok(calls.some(call => call.sql.startsWith("UPDATE push_subscriptions")));
  assert.ok(calls.some(call =>
    call.sql.startsWith("UPDATE preferences SET notifications_enabled = ?,")
  ));
  assert.ok(calls.some(call => call.sql.startsWith("UPDATE deliveries SET status = 'skipped'")));
});

test("preference endpoint rejects unknown settings and non-boolean values", async () => {
  const { env } = makeEnv();
  for (const body of [
    { email: "person@example.test" },
    { product_enabled: "false" },
    {},
  ]) {
    const response = await worker.fetch(
      new Request("https://api.example.test/api/v1/preferences", {
        method: "POST",
        headers: {
          Origin: "https://euseong1013.github.io",
          Cookie: "__Host-poke_session=" + "b".repeat(64),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
      env,
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_preferences" });
  }
});

test("Kakao callback rejects a state cookie mismatch", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/auth/kakao/callback?code=not-a-real-code&state=expected", {
      headers: { Cookie: "__Host-poke_oauth_state=attacker-controlled" },
    }),
    env,
  );
  assert.equal(response.status, 302);
  assert.match(response.headers.get("Location"), /login=cancelled/);
  assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
});

test("account deletion requires an authenticated session and explicit confirmation", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/account/delete", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "c".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirm: "NO" }),
    }),
    env,
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "confirmation_required" });
  assert.equal(calls.some(call => call.sql.startsWith("DELETE FROM users")), false);
});

test("account deletion removes only the authenticated user's account and expires its session cookie", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/account/delete", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "d".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirm: "DELETE" }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { account_deleted: true });
  assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
  const deletion = calls.find(call => call.sql.startsWith("DELETE FROM users"));
  assert.deepEqual(deletion.values, ["user-1"]);
});

test("account deletion rejects requests without an authenticated session", async () => {
  const { env, calls } = makeEnv();
  const originalPrepare = env.DB.prepare;
  env.DB.prepare = function(sql) {
    if (sql.includes("FROM sessions")) {
      calls.push({ sql, values: [] });
      return { bind() { return this; }, async first() { return null; } };
    }
    return originalPrepare.call(this, sql);
  };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/account/delete", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirm: "DELETE" }),
    }),
    env,
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(calls.some(call => call.sql.startsWith("DELETE FROM users")), false);
});

test("consent recording requires explicit terms and privacy acceptance", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/consents", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "e".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accept_terms: false,
        accept_privacy: true,
        accept_notifications: false,
      }),
    }),
    env,
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "invalid_consent" });
  assert.equal(calls.length, 1); // only the authenticated-session lookup
});

test("consent recording stores required agreements and only stores optional notification consent when accepted", async () => {
  const { env, calls } = makeEnv();
  let batchCount = 0;
  env.DB.batch = async statements => { batchCount = statements.length; return { success: true }; };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/consents", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "f".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accept_terms: true,
        accept_privacy: true,
        accept_notifications: false,
      }),
    }),
    env,
  );
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { saved: true, notifications_accepted: false });
  assert.equal(batchCount, 6);
  assert.ok(calls.some(call => call.sql.includes("FROM sessions")));
  assert.ok(calls.some(call =>
    call.sql.startsWith("UPDATE consent_records") &&
    call.sql.includes("document_type = 'notification'")
  ));
  assert.ok(calls.some(call =>
    call.sql.startsWith("UPDATE deliveries SET status = 'skipped'") &&
    call.sql.includes("WHERE user_id = ? AND status = 'pending'")
  ));
  assert.ok(calls.some(call => call.sql.startsWith("UPDATE push_subscriptions")));
  assert.ok(calls.some(call =>
    call.sql.startsWith("UPDATE preferences SET notifications_enabled = 0")
  ));
});

test("explicit notification consent records the configured notification version", async () => {
  const { env, calls } = makeEnv();
  let batchSize = 0;
  env.DB.batch = async statements => { batchSize = statements.length; return { success: true }; };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/consents", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "2".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accept_terms: true,
        accept_privacy: true,
        accept_notifications: true,
      }),
    }),
    env,
  );
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { saved: true, notifications_accepted: true });
  assert.equal(batchSize, 3);
  const notification = calls.find(call =>
    call.sql.includes("INSERT INTO consent_records") &&
    call.sql.includes("'notification'")
  );
  assert.ok(notification);
  assert.equal(notification.values[2], "1.0");
});

test("notification consent can be withdrawn without deleting the account", async () => {
  const { env, calls } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/consents/notification/withdraw", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "1".repeat(64),
      },
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { withdrawn: true, records_updated: 1 });
  assert.ok(calls.some(call => call.sql.startsWith("UPDATE consent_records")));
  assert.ok(calls.some(call => call.sql.includes("UPDATE deliveries SET status = 'skipped'")));
  assert.ok(calls.some(call => call.sql.startsWith("UPDATE push_subscriptions")));
});

test("필수 약관·개인정보 동의가 없는 계정은 개인 기능을 사용할 수 없다", async () => {
  const { env, calls } = makeEnv();
  const originalPrepare = env.DB.prepare;
  env.DB.prepare = function(sql) {
    if (sql.includes("FROM consent_records") && sql.includes("COUNT(DISTINCT cr.document_type)")) {
      calls.push({ sql, values: [] });
      return {
        bind(...values) { calls[calls.length - 1].values = values; return this; },
        async first() { return { accepted: 1 }; },
      };
    }
    return originalPrepare.call(this, sql);
  };
  const headers = {
    Origin: "https://euseong1013.github.io",
    Cookie: "__Host-poke_session=" + "5".repeat(64),
  };
  const session = await worker.fetch(
    new Request("https://api.example.test/api/v1/session", { headers }), env
  );
  assert.equal(session.status, 200);
  assert.equal((await session.json()).required_consents_accepted, false);

  const preferences = await worker.fetch(
    new Request("https://api.example.test/api/v1/preferences", { headers }), env
  );
  assert.equal(preferences.status, 428);
  assert.deepEqual(await preferences.json(), { error: "required_consents_required" });

  const deliveries = await worker.fetch(
    new Request("https://api.example.test/api/v1/deliveries", { headers }), env
  );
  assert.equal(deliveries.status, 428);
  assert.deepEqual(await deliveries.json(), { error: "required_consents_required" });
});

test("필수 약관 동의 저장은 동의 전용 경로에서 계속 가능하다", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/consents", {
      method: "POST",
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "2".repeat(64),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accept_terms: true,
        accept_privacy: true,
        accept_notifications: false,
      }),
    }),
    env,
  );
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    saved: true,
    notifications_accepted: false,
  });
});


test("internal Web Push dispatch requires the server-side ingest secret", async () => {
  const { env, calls } = makeEnv();
  env.INGEST_SECRET = "private-test-secret";
  const denied = await worker.fetch(
    new Request("https://api.example.test/internal/v1/push/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 10 }),
    }),
    env,
  );
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), { error: "unauthorized" });
  assert.equal(calls.length, 0);
});

test("internal Web Push dispatch validates batch size and returns bounded processing counts", async () => {
  const { env } = makeEnv([]);
  env.INGEST_SECRET = "private-test-secret";
  const response = await worker.fetch(
    new Request("https://api.example.test/internal/v1/push/dispatch", {
      method: "POST",
      headers: {
        Authorization: "Bearer private-test-secret",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ limit: 50 }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    processed: {
      claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0, expired_subscriptions: 0,
    },
  });

  const invalid = await worker.fetch(
    new Request("https://api.example.test/internal/v1/push/dispatch", {
      method: "POST",
      headers: {
        Authorization: "Bearer private-test-secret",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ limit: 500 }),
    }),
    env,
  );
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { error: "invalid_payload" });
});


test("Kakao callback rejects malformed state and oversized authorization codes before database access", async () => {
  const { env, calls } = makeEnv();
  const state = "a".repeat(64);
  for (const [callbackState, code] of [
    ["not-a-valid-state", "valid-code"],
    [state, "x".repeat(2049)],
  ]) {
    const url = new URL("https://app.example.test/auth/kakao/callback");
    url.searchParams.set("state", callbackState);
    url.searchParams.set("code", code);
    const response = await worker.fetch(
      new Request(url, {
        headers: { Cookie: "__Host-poke_oauth_state=" + state },
      }),
      env,
    );
    assert.equal(response.status, 302);
    assert.match(response.headers.get("Location"), /login=cancelled/);
  }
  assert.equal(calls.length, 0);
});

test("Kakao callback consumes one-time state, creates a hashed session, and never returns Kakao tokens", async () => {
  const previousFetch = globalThis.fetch;
  const state = "a".repeat(64);
  const statements = [];
  const batches = [];
  let stateConsumed = false;
  let externalCalls = 0;
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("DELETE FROM oauth_states")) {
            assert.equal(this.values[0], createHash("sha256").update(state).digest("hex"));
            if (stateConsumed) return null;
            stateConsumed = true;
            return { state_hash: this.values[0] };
          }
          if (sql.startsWith("INSERT INTO users")) return { id: "new-user" };
          return null;
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
      statements.push(statement);
      return statement;
    },
    async batch(items) {
      batches.push(items);
      return items.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };
  globalThis.fetch = async (url, options = {}) => {
    externalCalls++;
    const target = new URL(url);
    if (target.hostname === "kauth.kakao.com") {
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.ok(options.signal instanceof AbortSignal);
      return { ok: true, json: async () => ({ access_token: "temporary-kakao-token", expires_in: 3600 }) };
    }
    if (target.hostname === "kapi.kakao.com") {
      assert.equal(options.headers.Authorization, "Bearer temporary-kakao-token");
      assert.equal(options.redirect, "error");
      assert.ok(options.signal instanceof AbortSignal);
      return { ok: true, json: async () => ({ id: 123456789 }) };
    }
    throw new Error("Unexpected external request");
  };

  try {
    const env = {
      DB,
      ALLOWED_ORIGINS: "https://euseong1013.github.io",
      ACCOUNT_AUTH_ENABLED: "true",
      ACCOUNT_POLICIES_APPROVED: "true",
      TERMS_VERSION: "1.0",
      PRIVACY_VERSION: "1.0",
      KAKAO_REST_API_KEY: "test-rest-key",
      KAKAO_CLIENT_SECRET: "test-client-secret",
      KAKAO_REDIRECT_URI: "https://app.example.test/auth/kakao/callback",
      FRONTEND_URL: "https://app.example.test/",
    };
    const response = await worker.fetch(
      new Request("https://app.example.test/auth/kakao/callback?code=fake-code&state=" + state, {
        headers: { Cookie: "__Host-poke_oauth_state=" + state },
      }),
      env,
    );

    assert.equal(response.status, 302);
    assert.match(response.headers.get("Location"), /login=success/);
    const cookies = response.headers.get("Set-Cookie") || "";
    assert.match(cookies, /__Host-poke_session=[a-f0-9]{64}/);
    assert.match(cookies, /HttpOnly/);
    assert.match(cookies, /Secure/);
    assert.match(cookies, /SameSite=Lax/);
    assert.equal(cookies.includes("temporary-kakao-token"), false);
    assert.equal(batches.length, 1);
    const userInsert = batches[0].find(item => item.sql.startsWith("INSERT INTO users"));
    assert.ok(userInsert);
    assert.equal(userInsert.values[1], "123456789");
    assert.equal(batches[0].length, 3);
    assert.match(batches[0][1].sql, /INSERT INTO preferences/);
    assert.match(batches[0][1].sql, /SELECT id FROM users/);
    assert.match(batches[0][2].sql, /INSERT INTO sessions/);
    assert.match(batches[0][2].sql, /SELECT \?, id, \?/);
    const sessionToken = cookies.match(/__Host-poke_session=([a-f0-9]{64})/)?.[1];
    assert.ok(sessionToken);
    assert.equal(
      batches[0][2].values[0],
      createHash("sha256").update(sessionToken).digest("hex"),
    );
    assert.notEqual(batches[0][2].values[0], sessionToken);
    assert.ok(statements.some(item => item.sql.startsWith("DELETE FROM oauth_states")));

    const replay = await worker.fetch(
      new Request("https://app.example.test/auth/kakao/callback?code=fake-code&state=" + state, {
        headers: { Cookie: "__Host-poke_oauth_state=" + state },
      }),
      env,
    );
    assert.equal(replay.status, 400);
    assert.deepEqual(await replay.json(), { error: "invalid_or_expired_state" });
    assert.equal(externalCalls, 2, "a replayed state must not trigger another Kakao request");
    assert.equal(batches.length, 1, "a replayed state must not create another session");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("session response does not expose the internal account identifier", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/session", {
      headers: {
        Origin: "https://euseong1013.github.io",
        Cookie: "__Host-poke_session=" + "8".repeat(64),
      },
    }),
    env,
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.authenticated, true);
  assert.equal(body.required_consents_accepted, true);
  assert.deepEqual(body.user, { created_at: "2026-12-20T00:00:00Z" });
  assert.equal(JSON.stringify(body).includes("user-1"), false);
});

test("두 계정의 알림 기록 조회는 서로의 데이터가 섞이지 않는다", async () => {
  const usersByTokenHash = new Map([
    [createHash("sha256").update("a".repeat(64)).digest("hex"), "user-a"],
    [createHash("sha256").update("b".repeat(64)).digest("hex"), "user-b"],
  ]);
  const records = [
    { user_id: "user-a", id: "delivery-a", title: "A 계정 신상품", url: "https://pokemonkorea.co.kr/news/a", kind: "product", status: "sent" },
    { user_id: "user-b", id: "delivery-b", title: "B 계정 추첨", url: "https://pokemonkorea.co.kr/news/b", kind: "raffle", status: "sent" },
  ];
  const calls = [];
  const DB = {
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) { call.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) {
            const id = usersByTokenHash.get(call.values[0]);
            return id ? { id, created_at: "2026-12-20T00:00:00Z" } : null;
          }
          if (sql.includes("FROM consent_records")) return { accepted: 2 };
          return null;
        },
        async all() {
          if (sql.includes("FROM deliveries d JOIN announcements")) {
            return { results: records.filter(item => item.user_id === call.values[0]) };
          }
          return { results: [] };
        },
      };
    },
  };
  const env = {
    DB,
    ALLOWED_ORIGINS: "https://euseong1013.github.io",
    ACCOUNT_AUTH_ENABLED: "true",
    ACCOUNT_POLICIES_APPROVED: "true",
    TERMS_VERSION: "1.0",
    PRIVACY_VERSION: "1.0",
  };
  async function readHistory(token) {
    const response = await worker.fetch(
      new Request("https://api.example.test/api/v1/deliveries", {
        headers: { Cookie: "__Host-poke_session=" + token },
      }),
      env,
    );
    assert.equal(response.status, 200);
    return (await response.json()).deliveries;
  }

  const historyA = await readHistory("a".repeat(64));
  const historyB = await readHistory("b".repeat(64));
  assert.deepEqual(historyA.map(item => item.id), ["delivery-a"]);
  assert.deepEqual(historyB.map(item => item.id), ["delivery-b"]);
  assert.equal(historyA.some(item => item.id === "delivery-b"), false);
  assert.equal(historyB.some(item => item.id === "delivery-a"), false);

  const historyQueries = calls.filter(call => call.sql.includes("FROM deliveries d JOIN announcements"));
  assert.deepEqual(historyQueries.map(call => call.values[0]), ["user-a", "user-b"]);
});
