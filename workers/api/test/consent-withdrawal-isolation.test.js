import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const ORIGIN = "https://euseong1013.github.io";
const tokenA = "7".repeat(64);
const tokenB = "8".repeat(64);
const userForToken = new Map([
  [createHash("sha256").update(tokenA).digest("hex"), "user-a"],
  [createHash("sha256").update(tokenB).digest("hex"), "user-b"],
]);

test("notification-consent withdrawal only changes the signed-in account's records", async () => {
  const batches = [];
  const DB = {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; } };
      statement.first = async () => {
        if (sql.includes("FROM sessions")) {
          const userId = userForToken.get(statement.values[0]);
          return userId ? { id: userId, created_at: "2026-12-20T00:00:00Z" } : null;
        }
        return null;
      };
      return statement;
    },
    async batch(statements) {
      batches.push(statements);
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };
  const env = { DB, ALLOWED_ORIGINS: ORIGIN, ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0" };

  const response = await worker.fetch(new Request(
    "https://api.example.test/api/v1/consents/notification/withdraw",
    {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        Cookie: `__Host-poke_session=${tokenA}`,
      },
    },
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { withdrawn: true, records_updated: 1 });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 4);
  for (const statement of batches[0]) {
    assert.ok(statement.values.includes("user-a"));
    assert.ok(!statement.values.includes("user-b"));
  }
  assert.match(batches[0][0].sql, /UPDATE consent_records/);
  assert.match(batches[0][1].sql, /UPDATE deliveries/);
  assert.match(batches[0][2].sql, /UPDATE push_subscriptions/);
  assert.match(batches[0][3].sql, /UPDATE preferences SET notifications_enabled = 0/);
});
