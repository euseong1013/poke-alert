import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const ORIGIN = "https://euseong1013.github.io";
const COOKIE = "__Host-poke_session";
const tokenA = "a".repeat(64);
const tokenB = "b".repeat(64);
const hash = value => createHash("sha256").update(value).digest("hex");

function fixture() {
  const calls = [];
  const sessions = new Map([
    [hash(tokenA), { id: "user-a", created_at: "2026-12-20T00:00:00Z" }],
    [hash(tokenB), { id: "user-b", created_at: "2026-12-20T00:00:00Z" }],
  ]);
  const saved = new Map([["user-a", ["a".repeat(64)]], ["user-b", ["b".repeat(64)]]]);
  const DB = {
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) { call.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) return sessions.get(call.values[0]) || null;
          if (sql.includes("FROM consent_records")) return { accepted: 2 };
          if (sql.includes("FROM announcements WHERE id")) return { id: call.values[0] };
          return null;
        },
        async all() {
          if (sql.includes("FROM bookmarks")) {
            return { results: (saved.get(call.values[0]) || []).map(announcement_id => ({ announcement_id, created_at: "2026-12-22T00:00:00Z" })) };
          }
          return { results: [] };
        },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE INTO bookmarks")) {
            const [userId, announcementId] = call.values;
            const list = saved.get(userId) || [];
            if (!list.includes(announcementId)) list.push(announcementId);
            saved.set(userId, list);
          }
          if (sql.startsWith("DELETE FROM bookmarks")) {
            const [userId, announcementId] = call.values;
            const list = saved.get(userId) || [];
            const next = list.filter(id => id !== announcementId);
            saved.set(userId, next);
            return { success: true, meta: { changes: next.length === list.length ? 0 : 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
  };
  return { DB, calls, saved };
}

function request(token, method = "GET", body) {
  return new Request("https://api.example.test/api/v1/bookmarks", {
    method,
    headers: {
      Origin: ORIGIN,
      Cookie: `${COOKIE}=${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

const envFor = DB => ({ DB, ALLOWED_ORIGINS: ORIGIN, ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0" });

test("bookmark reads are isolated to each authenticated account", async () => {
  const { DB, calls } = fixture();
  const a = await worker.fetch(request(tokenA), envFor(DB));
  const b = await worker.fetch(request(tokenB), envFor(DB));
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.deepEqual((await a.json()).bookmarks.map(row => row.announcement_id), ["a".repeat(64)]);
  assert.deepEqual((await b.json()).bookmarks.map(row => row.announcement_id), ["b".repeat(64)]);
  const reads = calls.filter(call => call.sql.includes("FROM bookmarks"));
  assert.deepEqual(reads.map(call => call.values[0]), ["user-a", "user-b"]);
});

test("bookmark deletion is scoped to the authenticated account", async () => {
  const { DB, calls, saved } = fixture();
  const response = await worker.fetch(request(tokenA, "DELETE", { announcement_id: "b".repeat(64) }), envFor(DB));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { removed: false });
  assert.deepEqual(saved.get("user-b"), ["b".repeat(64)]);
  const deletion = calls.find(call => call.sql.startsWith("DELETE FROM bookmarks"));
  assert.deepEqual(deletion.values, ["user-a", "b".repeat(64)]);
});

test("bookmarks require a valid official announcement identifier and reject anonymous access", async () => {
  const { DB } = fixture();
  const invalid = await worker.fetch(request(tokenA, "POST", { announcement_id: "not-an-id" }), envFor(DB));
  assert.equal(invalid.status, 400);
  const anonymous = await worker.fetch(request("c".repeat(64)), envFor(DB));
  assert.equal(anonymous.status, 401);
});
