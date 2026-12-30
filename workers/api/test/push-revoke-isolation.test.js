import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const ORIGIN = "https://euseong1013.github.io";
const token = "9".repeat(64);
const userId = "user-a";
const endpoint = "https://fcm.googleapis.com/fcm/send/account-a";
const tokenHash = createHash("sha256").update(token).digest("hex");

test("push subscription revocation is scoped to the authenticated account and endpoint", async () => {
  const statements = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions") && this.values[0] === tokenHash) {
            return { id: userId, created_at: "2026-12-20T00:00:00Z" };
          }
          return null;
        },
        async run() {
          return { success: true, meta: { changes: 1 } };
        },
      };
      statements.push(statement);
      return statement;
    },
  };
  const env = { DB, ALLOWED_ORIGINS: ORIGIN, ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0" };

  const response = await worker.fetch(new Request(
    "https://api.example.test/api/v1/push/subscriptions/revoke",
    {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        Cookie: `__Host-poke_session=${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ endpoint }),
    },
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { revoked: true });
  const revoke = statements.find(statement =>
    statement.sql.startsWith("UPDATE push_subscriptions")
  );
  assert.ok(revoke);
  assert.deepEqual(revoke.values.slice(1), [
    userId,
    createHash("sha256").update(endpoint).digest("hex"),
  ]);
});
