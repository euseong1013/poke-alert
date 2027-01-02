import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const token = "c".repeat(64);
const userId = "account-owner";
const origin = "https://euseong1013.github.io";
const tokenHash = createHash("sha256").update(token).digest("hex");

test("preference updates and pending-delivery cancellation stay within the signed-in account", async () => {
  const prepared = [];
  let batchStatements = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) return { id: userId, created_at: "2026-12-20T00:00:00Z" };
          if (sql.includes("FROM consent_records")) return { accepted: 2 };
          if (sql.includes("FROM preferences")) {
            return { notifications_enabled: 1, product_enabled: 1, raffle_enabled: 1, tournament_enabled: 0, official_event_enabled: 0 };
          }
          return null;
        },
      };
      prepared.push(statement);
      return statement;
    },
    async batch(statements) {
      batchStatements = statements;
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };
  const env = {
    DB,
    ALLOWED_ORIGINS: origin,
    ACCOUNT_AUTH_ENABLED: "true",
    ACCOUNT_POLICIES_APPROVED: "true",
    TERMS_VERSION: "1.0",
    PRIVACY_VERSION: "1.0",
  };

  const response = await worker.fetch(new Request("https://api.example.test/api/v1/preferences", {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: `__Host-poke_session=${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raffle_enabled: false }),
  }), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    preferences: { notifications_enabled: 1, product_enabled: 1, raffle_enabled: 0, tournament_enabled: 0, official_event_enabled: 0 },
  });

  assert.equal(batchStatements.length, 2);
  assert.match(batchStatements[0].sql, /UPDATE preferences SET/);
  assert.deepEqual(batchStatements[0].values, [1, 1, 0, 0, 0, userId]);
  assert.match(batchStatements[1].sql, /UPDATE deliveries SET status = 'skipped'/);
  assert.match(batchStatements[1].sql, /COALESCE\(category, kind\) = \?/);
  assert.deepEqual(batchStatements[1].values, [userId, "raffle"]);
  assert.ok(prepared.some(statement =>
    statement.sql.includes("FROM sessions") && statement.values[0] === tokenHash
  ));
});
