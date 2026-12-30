import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const tokenA = "d".repeat(64);
const tokenB = "e".repeat(64);
const hash = value => createHash("sha256").update(value).digest("hex");
const origin = "https://euseong1013.github.io";

function envWithTwoAccounts() {
  const deletedUsers = [];
  const sessions = new Map([
    [hash(tokenA), { id: "user-a", created_at: "2026-12-20T00:00:00Z" }],
    [hash(tokenB), { id: "user-b", created_at: "2026-12-20T00:00:00Z" }],
  ]);
  const DB = {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; } };
      statement.first = async () => {
        if (sql.includes("FROM sessions")) return sessions.get(statement.values[0]) || null;
        return null;
      };
      statement.run = async () => {
        if (sql === "DELETE FROM users WHERE id = ?") deletedUsers.push(statement.values[0]);
        return { success: true, meta: { changes: 1 } };
      };
      return statement;
    },
  };
  return {
    env: { DB, ALLOWED_ORIGINS: origin, ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0" },
    deletedUsers,
  };
}

async function deleteAccount(token, env, body = { confirm: "DELETE" }) {
  return worker.fetch(new Request("https://api.example.test/api/v1/account/delete", {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: `__Host-poke_session=${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }), env);
}

test("account deletion targets only the authenticated account", async () => {
  const { env, deletedUsers } = envWithTwoAccounts();

  const response = await deleteAccount(tokenA, env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { account_deleted: true });
  assert.deepEqual(deletedUsers, ["user-a"]);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
});

test("account deletion requires the exact confirmation and does not delete on mismatch", async () => {
  const { env, deletedUsers } = envWithTwoAccounts();

  const response = await deleteAccount(tokenA, env, { confirm: "delete" });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "confirmation_required" });
  assert.deepEqual(deletedUsers, []);
});

test("account deletion rejects unauthenticated requests", async () => {
  const { env, deletedUsers } = envWithTwoAccounts();

  const response = await deleteAccount("f".repeat(64), env);

  assert.equal(response.status, 401);
  assert.deepEqual(deletedUsers, []);
});
