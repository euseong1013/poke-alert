import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const ORIGIN = "https://euseong1013.github.io";
const tokens = { a: "a".repeat(64), b: "b".repeat(64) };
const tokenHash = token => createHash("sha256").update(token).digest("hex");
const sessions = new Map([
  [tokenHash(tokens.a), { id: "user-a", created_at: "2026-12-20T00:00:00Z" }],
  [tokenHash(tokens.b), { id: "user-b", created_at: "2026-12-20T00:00:00Z" }],
]);

test("consent history reads are scoped to the authenticated account", async () => {
  const queries = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) return sessions.get(this.values[0]) || null;
          return null;
        },
        async all() {
          if (!sql.includes("FROM consent_records")) return { results: [] };
          queries.push(this.values);
          const userId = this.values[0];
          return { results: [{ document_type: "terms", document_version: userId === "user-a" ? "1.0" : "2.0" }] };
        },
      };
      return statement;
    },
  };
  const env = { DB, ALLOWED_ORIGINS: ORIGIN };

  async function read(token) {
    return worker.fetch(new Request("https://api.example.test/api/v1/consents", {
      headers: { Origin: ORIGIN, Cookie: `__Host-poke_session=${token}` },
    }), env);
  }

  const a = await read(tokens.a);
  const b = await read(tokens.b);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal((await a.json()).consents[0].document_version, "1.0");
  assert.equal((await b.json()).consents[0].document_version, "2.0");
  assert.deepEqual(queries, [["user-a"], ["user-b"]]);
});

test("logout invalidates only the current account's session token", async () => {
  const deleted = [];
  const DB = {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; } };
      statement.run = async () => {
        if (sql.startsWith("DELETE FROM sessions")) deleted.push(statement.values[0]);
        return { success: true, meta: { changes: 1 } };
      };
      return statement;
    },
  };
  const env = { DB, ALLOWED_ORIGINS: ORIGIN };
  const response = await worker.fetch(new Request("https://api.example.test/api/v1/logout", {
    method: "POST",
    headers: { Origin: ORIGIN, Cookie: `__Host-poke_session=${tokens.a}` },
  }), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { logged_out: true });
  assert.deepEqual(deleted, [tokenHash(tokens.a)]);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
});
