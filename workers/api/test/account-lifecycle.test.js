import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const token = "a".repeat(64);
const headers = {
  Origin: "https://euseong1013.github.io",
  Cookie: "__Host-poke_session=" + token,
};

test("정지·삭제 상태의 계정은 기존 세션으로 다시 인증되지 않는다", async () => {
  const calls = [];
  const DB = {
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) { call.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) return null;
          return null;
        },
      };
    },
  };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/session", { headers }),
    {
      DB,
      ALLOWED_ORIGINS: "https://euseong1013.github.io",
      ACCOUNT_AUTH_ENABLED: "true",
      ACCOUNT_POLICIES_APPROVED: "true",
      TERMS_VERSION: "1.0",
      PRIVACY_VERSION: "1.0",
    },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { authenticated: false });
  const lookup = calls.find(call => call.sql.includes("FROM sessions"));
  assert.ok(lookup);
  assert.match(lookup.sql, /sessions\.expires_at > \?/);
  assert.match(lookup.sql, /users\.status = 'active'/);
});

test("회원 탈퇴는 현재 로그인 계정만 삭제하고 세션 쿠키를 만료한다", async () => {
  const calls = [];
  const DB = {
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) { call.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) {
            return { id: "account-a", created_at: "2026-12-20T00:00:00Z" };
          }
          if (sql.includes("COUNT(DISTINCT cr.document_type)")) return { accepted: 2 };
          return null;
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
  };
  const response = await worker.fetch(
    new Request("https://api.example.test/api/v1/account/delete", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
    }),
    {
      DB,
      ALLOWED_ORIGINS: "https://euseong1013.github.io",
      ACCOUNT_AUTH_ENABLED: "true",
      ACCOUNT_POLICIES_APPROVED: "true",
      TERMS_VERSION: "1.0",
      PRIVACY_VERSION: "1.0",
    },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { account_deleted: true });
  const deletion = calls.find(call => call.sql === "DELETE FROM users WHERE id = ?");
  assert.ok(deletion);
  assert.deepEqual(deletion.values, ["account-a"]);
  assert.match(response.headers.get("Set-Cookie") || "", /__Host-poke_session=; Path=\/; Max-Age=0/);
});
