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
  const visits = new Map([["user-a", new Set()], ["user-b", new Set()]]);
  const DB = {
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) { call.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) return sessions.get(call.values[0]) || null;
          if (sql.includes("FROM consent_records")) return { accepted: 2 };
          if (sql.includes("FROM codex_visits")) {
            const [today, userId] = call.values;
            const dates = [...(visits.get(userId) || new Set())].sort();
            return {
              visit_count: dates.length,
              last_visit_date: dates.at(-1) || null,
              visited_today: dates.includes(today) ? 1 : 0,
            };
          }
          return null;
        },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE INTO codex_visits")) {
            const [userId, visitDate] = call.values;
            if (!visits.has(userId)) visits.set(userId, new Set());
            const previousSize = visits.get(userId).size;
            visits.get(userId).add(visitDate);
            return { success: true, meta: { changes: visits.get(userId).size > previousSize ? 1 : 0 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      };
    },
  };
  return { DB, calls, visits };
}

function request(token, method = "GET", suffix = "progress") {
  return new Request(`https://api.example.test/api/v1/codex/${suffix}?user_id=user-b`, {
    method,
    headers: { Origin: ORIGIN, Cookie: `${COOKIE}=${token}` },
  });
}

const envFor = DB => ({
  DB, ALLOWED_ORIGINS: ORIGIN, TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0",
});

test("server records one Korea-date visit per account per day", async () => {
  const { DB, calls, visits } = fixture();
  const first = await worker.fetch(request(tokenA, "POST", "visit"), envFor(DB));
  const second = await worker.fetch(request(tokenA, "POST", "visit"), envFor(DB));
  const other = await worker.fetch(request(tokenB, "POST", "visit"), envFor(DB));
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(other.status, 200);
  const a = await first.json();
  const b = await second.json();
  const c = await other.json();
  assert.equal(a.visit_count, 1);
  assert.equal(b.visit_count, 1);
  assert.equal(c.visit_count, 1);
  assert.equal(a.visited_today, true);
  assert.equal(visits.get("user-a").size, 1);
  assert.equal(visits.get("user-b").size, 1);
  const inserts = calls.filter(call => call.sql.startsWith("INSERT OR IGNORE INTO codex_visits"));
  assert.deepEqual(inserts.map(call => call.values[0]), ["user-a", "user-a", "user-b"]);
});

test("codex progress is private and ignores client account selectors", async () => {
  const { DB, calls, visits } = fixture();
  visits.get("user-a").add("2026-12-22");
  visits.get("user-b").add("2026-12-20");
  const response = await worker.fetch(request(tokenA), envFor(DB));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.visit_count, 1);
  const query = calls.find(call => call.sql.includes("FROM codex_visits"));
  assert.equal(query.values[1], "user-a");
});

test("codex progress requires authentication and current required consent", async () => {
  const { DB } = fixture();
  const anonymous = await worker.fetch(request("c".repeat(64)), envFor(DB));
  assert.equal(anonymous.status, 401);

  const originalPrepare = DB.prepare;
  DB.prepare = function(sql) {
    if (sql.includes("FROM consent_records")) {
      return { bind() { return this; }, async first() { return { accepted: 1 }; } };
    }
    return originalPrepare.call(this, sql);
  };
  const missingConsent = await worker.fetch(request(tokenA, "POST", "visit"), envFor(DB));
  assert.equal(missingConsent.status, 428);
  assert.equal(missingConsent.headers.get("cache-control"), "no-store");
});
