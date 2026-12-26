import test from "node:test";
import assert from "node:assert/strict";
import { processPushBatch } from "../src/push-delivery.js";

function fakeEnv({
  claimed = [],
  subscriptions = [],
  eligibility = { user_eligible: 1, subscription_active: 1 },
} = {}) {
  const calls = [];
  let eligibilityIndex = 0;
  const DB = {
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) { call.values = values; return this; },
        async all() {
          if (sql.startsWith("UPDATE deliveries SET status = 'sending'")) return { results: claimed };
          if (sql.startsWith("SELECT a.id AS announcement_id")) return { results: subscriptions };
          return { results: [] };
        },
        async first() {
          if (sql.startsWith("SELECT CASE WHEN u.status")) {
            if (Array.isArray(eligibility)) return eligibility[eligibilityIndex++] || null;
            return eligibility;
          }
          return null;
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
  };
  return { env: { DB, NOTIFICATION_VERSION: "1.0" }, calls };
}

const delivery = { id: "delivery-1", user_id: "user-1", announcement_id: "news-1", attempts: 1 };
const subscriptionRecord = {
  announcement_id: "news-1",
  title: "새 카드 상품",
  url: "https://pokemonkorea.co.kr/news/123",
  kind: "product",
  endpoint_hash: "a".repeat(64),
  payload_ciphertext: "ciphertext",
  payload_iv: "iv",
  encryption_key_version: 1,
};

test("queue claim is atomic and rechecks active account, preferences and notification consent", async () => {
  const { env, calls } = fakeEnv();
  const result = await processPushBatch(env, { now: 1_800_000_000_000, limit: 999 });
  assert.deepEqual(result, {
    claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0, expired_subscriptions: 0,
  });
  const recovery = calls[0];
  assert.match(recovery.sql, /status = 'sending'/);
  assert.match(recovery.sql, /stale_sending_recovered/);
  const claim = calls[1];
  assert.match(claim.sql, /^UPDATE deliveries SET status = 'sending'/);
  assert.match(claim.sql, /u\.status = 'active'/);
  assert.match(claim.sql, /p\.notifications_enabled = 1/);
  assert.match(claim.sql, /document_type = 'notification'/);
  assert.match(claim.sql, /document_version = \?/);
  assert.match(claim.sql, /c\.rowid = \(SELECT c2\.rowid/);
  assert.match(claim.sql, /ps\.revoked_at IS NULL/);
  assert.deepEqual(claim.values, [
    new Date(1_800_000_000_000).toISOString(),
    new Date(1_800_000_000_000).toISOString(),
    env.NOTIFICATION_VERSION,
    50,
  ]);
});

test("successful delivery marks the queue item sent", async () => {
  const { env, calls } = fakeEnv({ claimed: [delivery], subscriptions: [subscriptionRecord] });
  let payload;
  const result = await processPushBatch(env, {
    now: 1_800_000_000_000,
    decrypt: async () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/token", keys: {} }),
    send: async (_subscription, data) => { payload = data; return { status: "sent" }; },
  });
  assert.equal(result.sent, 1);
  assert.equal(payload.title, "POKÉ ALERT");
  assert.match(payload.body, /새 카드 상품/);
  assert.equal(payload.url, subscriptionRecord.url);
  const preflight = calls.find(call => call.sql.startsWith("SELECT a.id AS announcement_id"));
  assert.match(preflight.sql, /p.notifications_enabled = 1/);
  assert.match(preflight.sql, /p.product_enabled = 1/);
  assert.match(preflight.sql, /document_type = 'notification'/);
  assert.match(preflight.sql, /document_version = \?/);
  assert.match(preflight.sql, /c\.rowid = \(SELECT c2\.rowid/);
  assert.deepEqual(preflight.values, ["user-1", "news-1", env.NOTIFICATION_VERSION]);
  const lastCheck = calls.find(call => call.sql.startsWith("SELECT CASE WHEN u.status"));
  assert.ok(lastCheck);
  assert.match(lastCheck.sql, /document_version = \?/);
  assert.match(lastCheck.sql, /c\.rowid = \(SELECT c2\.rowid/);
  assert.match(lastCheck.sql, /ps.endpoint_hash = \?/);
  assert.deepEqual(lastCheck.values, [
    env.NOTIFICATION_VERSION, subscriptionRecord.endpoint_hash, "news-1", "user-1",
  ]);
  const update = calls.at(-1);
  assert.match(update.sql, /SET status = \?, next_attempt_at = \?, sent_at = \?/);
  assert.equal(update.values[0], "sent");
});

test("withdrawn consent or changed preferences prevent a device send", async () => {
  const { env, calls } = fakeEnv({
    claimed: [delivery],
    subscriptions: [subscriptionRecord],
    eligibility: { user_eligible: 0, subscription_active: 1 },
  });
  let sends = 0;
  const result = await processPushBatch(env, {
    now: 1_800_000_000_000,
    decrypt: async () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/token", keys: {} }),
    send: async () => { sends++; return { status: "sent" }; },
  });
  assert.equal(sends, 0);
  assert.equal(result.skipped, 1);
  assert.equal(calls.at(-1).values[0], "skipped");
  assert.equal(calls.at(-1).values[3], "eligibility_changed");
});

test("a device revoked after queue claim is not contacted", async () => {
  const { env, calls } = fakeEnv({
    claimed: [delivery],
    subscriptions: [subscriptionRecord],
    eligibility: { user_eligible: 1, subscription_active: 0 },
  });
  let sends = 0;
  const result = await processPushBatch(env, {
    now: 1_800_000_000_000,
    decrypt: async () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/token", keys: {} }),
    send: async () => { sends++; return { status: "sent" }; },
  });
  assert.equal(sends, 0);
  assert.equal(result.skipped, 1);
  assert.equal(calls.at(-1).values[0], "skipped");
});

test("a successful device delivery remains sent if consent changes before the next device", async () => {
  const secondSubscription = { ...subscriptionRecord, endpoint_hash: "b".repeat(64) };
  const { env, calls } = fakeEnv({
    claimed: [delivery],
    subscriptions: [subscriptionRecord, secondSubscription],
    eligibility: [
      { user_eligible: 1, subscription_active: 1 },
      { user_eligible: 0, subscription_active: 1 },
    ],
  });
  let sends = 0;
  const result = await processPushBatch(env, {
    now: 1_800_000_000_000,
    decrypt: async () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/token", keys: {} }),
    send: async () => { sends++; return { status: "sent" }; },
  });
  assert.equal(sends, 1);
  assert.equal(result.sent, 1);
  assert.equal(result.skipped, 0);
  assert.equal(calls.at(-1).values[0], "sent");
});

test("temporary provider errors schedule bounded retry instead of losing delivery", async () => {
  const { env, calls } = fakeEnv({ claimed: [delivery], subscriptions: [subscriptionRecord] });
  const result = await processPushBatch(env, {
    now: 1_800_000_000_000,
    decrypt: async () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/token", keys: {} }),
    send: async () => ({ status: "retry", code: "503" }),
  });
  assert.equal(result.retried, 1);
  const update = calls.at(-1);
  assert.equal(update.values[0], "pending");
  assert.equal(update.values[1], new Date(1_800_000_060_000).toISOString());
  assert.equal(update.values[3], "503");
});

test("expired subscriptions are revoked and delivery is skipped when no device remains", async () => {
  const { env, calls } = fakeEnv({ claimed: [delivery], subscriptions: [subscriptionRecord] });
  const result = await processPushBatch(env, {
    now: 1_800_000_000_000,
    decrypt: async () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/token", keys: {} }),
    send: async () => ({ status: "expired", code: "410" }),
  });
  assert.equal(result.expired_subscriptions, 1);
  assert.equal(result.skipped, 1);
  assert.ok(calls.some(call => call.sql.startsWith("UPDATE push_subscriptions SET revoked_at")));
  assert.equal(calls.at(-1).values[0], "skipped");
});

test("deliveries with no active subscription are safely skipped", async () => {
  const { env, calls } = fakeEnv({ claimed: [delivery], subscriptions: [] });
  const result = await processPushBatch(env);
  assert.equal(result.skipped, 1);
  assert.match(calls.at(-1).sql, /no_active_subscription/);
});

test("stale in-flight claims are recovered with a bounded retry or failed after the attempt limit", async () => {
  const { env, calls } = fakeEnv();
  await processPushBatch(env, { now: 1_800_000_000_000 });
  const recovery = calls[0];
  assert.match(recovery.sql, /CASE WHEN attempts >= \? THEN 'failed' ELSE 'pending' END/);
  assert.equal(recovery.values[0], 5);
  assert.equal(recovery.values[1], 5);
  assert.equal(recovery.values[4], new Date(1_799_999_400_000).toISOString());
});

test("retry budget exhaustion marks a delivery failed", async () => {
  const { env, calls } = fakeEnv({
    claimed: [{ ...delivery, attempts: 5 }],
    subscriptions: [subscriptionRecord],
  });
  const result = await processPushBatch(env, {
    now: 1_800_000_000_000,
    decrypt: async () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/token", keys: {} }),
    send: async () => ({ status: "retry", code: "503" }),
  });
  assert.equal(result.failed, 1);
  assert.equal(calls.at(-1).values[0], "failed");
  assert.equal(calls.at(-1).values[1], null);
});
