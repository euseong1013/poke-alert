import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

const ORIGIN = "https://euseong1013.github.io";
const tokens = { a: "1".repeat(64), b: "2".repeat(64) };
const sessions = new Map(
  Object.entries(tokens).map(([key, token]) => [
    createHash("sha256").update(token).digest("hex"),
    { id: `user-${key}`, created_at: "2026-12-20T00:00:00Z" },
  ]),
);

test("delivery history query is scoped to the authenticated account", async () => {
  const historyQueries = [];
  const historySql = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) return sessions.get(statement.values[0]) || null;
          if (sql.includes("FROM consent_records")) return { accepted: 2 };
          return null;
        },
        async all() {
          if (!sql.includes("FROM deliveries d JOIN announcements a")) return { results: [] };
          historyQueries.push(statement.values);
          historySql.push(sql);
          const userId = statement.values[0];
          return {
            results: [{
              id: `delivery-${userId}`,
              status: "sent",
              attempts: 1,
              announcement_id: "announcement-1",
              title: "Pokémon Card",
              url: "https://pokemonkorea.co.kr/news/1",
              kind: "tournament",
              published_at: "2026-12-20T00:00:00Z",
            }],
          };
        },
      };
      return statement;
    },
  };
  const env = {
    DB,
    ALLOWED_ORIGINS: ORIGIN,
    ACCOUNT_AUTH_ENABLED: "true",
    ACCOUNT_POLICIES_APPROVED: "true",
    TERMS_VERSION: "1.0",
    PRIVACY_VERSION: "1.0",
  };

  async function readHistory(key) {
    return worker.fetch(new Request("https://api.example.test/api/v1/deliveries", {
      headers: {
        Origin: ORIGIN,
        Cookie: `__Host-poke_session=${tokens[key]}`,
      },
    }), env);
  }

  const a = await readHistory("a");
  const b = await readHistory("b");

  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const aBody = await a.json();
  const bBody = await b.json();
  assert.equal(aBody.deliveries[0].id, "delivery-user-a");
  assert.equal(bBody.deliveries[0].id, "delivery-user-b");
  assert.equal(aBody.deliveries[0].kind, "tournament");
  assert.equal(bBody.deliveries[0].kind, "tournament");
  assert.deepEqual(historyQueries, [["user-a", 20], ["user-b", 20]]);
  assert.ok(historySql.every((sql) => sql.includes("COALESCE(a.category, a.kind) AS kind")));
});
