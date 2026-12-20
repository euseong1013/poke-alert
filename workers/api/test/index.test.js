import test from "node:test";
import assert from "node:assert/strict";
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
        async first() { return { ok: 1 }; },
        async all() { return { results: rows }; },
      };
    },
  };
  return { env: { DB, ALLOWED_ORIGINS: "https://euseong1013.github.io" }, calls };
}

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

test("non-GET methods are rejected", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/health", { method: "POST" }),
    env,
  );
  assert.equal(response.status, 405);
  assert.deepEqual(await response.json(), { error: "method_not_allowed" });
});
