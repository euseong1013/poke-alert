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
  const env = { DB, ALLOWED_ORIGINS: ORIGIN, ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0" };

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
  const env = { DB, ALLOWED_ORIGINS: ORIGIN, ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0" };
  const response = await worker.fetch(new Request("https://api.example.test/api/v1/logout", {
    method: "POST",
    headers: { Origin: ORIGIN, Cookie: `__Host-poke_session=${tokens.a}` },
  }), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { logged_out: true });
  assert.deepEqual(deleted, [tokenHash(tokens.a)]);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
});

test("Kakao account creation, required consent, session, and private preferences work as one flow", async () => {
  const previousFetch = globalThis.fetch;
  const state = "c".repeat(64);
  const users = new Map();
  const storedSessions = new Map();
  const consents = [];
  const preferences = new Map();
  let stateConsumed = false;
  const statements = [];
  const accountBatches = [];

  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("DELETE FROM oauth_states")) {
            if (stateConsumed) return null;
            stateConsumed = true;
            return { state_hash: this.values[0] };
          }
          if (sql.startsWith("INSERT INTO users")) {
            const user = { id: "integrated-user", created_at: "2026-12-22T00:00:00Z" };
            users.set(user.id, user);
            return { id: user.id };
          }
          if (sql.includes("FROM sessions")) {
            const userId = storedSessions.get(this.values[0]);
            return userId ? users.get(userId) || null : null;
          }
          if (sql.includes("COUNT(DISTINCT cr.document_type)")) {
            const userId = this.values[0];
            const latest = new Map();
            for (const item of consents.filter(row => row.user_id === userId)) {
              latest.set(item.document_type, item);
            }
            const accepted = ["terms", "privacy"].filter(type => {
              const item = latest.get(type);
              const expected = type === "terms" ? this.values[1] : this.values[2];
              return item && item.document_version === expected && !item.withdrawn_at;
            }).length;
            return { accepted };
          }
          if (sql.startsWith("SELECT notifications_enabled")) {
            return preferences.get(this.values[0]) || null;
          }
          return null;
        },
        async all() {
          if (sql.includes("FROM consent_records WHERE user_id")) {
            const userId = this.values[0];
            return { results: consents.filter(row => row.user_id === userId) };
          }
          return { results: [] };
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
      statements.push(statement);
      return statement;
    },
    async batch(items) {
      if (items[0]?.sql.startsWith("INSERT INTO users")) {
        accountBatches.push(items.map(item => item.sql));
        const [createUser, createPreferences, createSession] = items;
        const kakaoUserId = createUser.values[1];
        const user = users.get("integrated-user") || {
          id: "integrated-user", created_at: "2026-12-22T00:00:00Z",
        };
        users.set(user.id, user);
        if (createPreferences.sql.includes("SELECT id FROM users") &&
            createPreferences.values[0] === kakaoUserId) {
          preferences.set(user.id, {
            notifications_enabled: 1, product_enabled: 1, raffle_enabled: 1,
          });
        }
        if (createSession.sql.includes("SELECT ?, id, ?") &&
            createSession.values[2] === kakaoUserId) {
          storedSessions.set(createSession.values[0], user.id);
        }
        return items.map(() => ({ success: true, meta: { changes: 1 } }));
      }
      for (const item of items) {
        const sql = item.sql;
        if (sql.startsWith("INSERT INTO consent_records")) {
          const type = sql.includes("'terms'") ? "terms" :
            sql.includes("'privacy'") ? "privacy" : "notification";
          consents.push({
            user_id: item.values[1],
            document_type: type,
            document_version: item.values[2],
            accepted_at: item.values[3],
            withdrawn_at: null,
          });
        }
        if (sql.startsWith("UPDATE preferences SET notifications_enabled = 0")) {
          const current = preferences.get(item.values[0]);
          if (current) preferences.set(item.values[0], { ...current, notifications_enabled: 0 });
        }
      }
      return items.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };

  globalThis.fetch = async url => {
    const target = new URL(url);
    if (target.hostname === "kauth.kakao.com") {
      return { ok: true, json: async () => ({ access_token: "flow-test-token", expires_in: 3600 }) };
    }
    if (target.hostname === "kapi.kakao.com") {
      return { ok: true, json: async () => ({ id: 987654321 }) };
    }
    throw new Error("Unexpected external request");
  };

  try {
    const env = {
      DB,
      ALLOWED_ORIGINS: ORIGIN,
      ACCOUNT_AUTH_ENABLED: "true",
      ACCOUNT_POLICIES_APPROVED: "true",
      KAKAO_REST_API_KEY: "test-rest-key",
      KAKAO_CLIENT_SECRET: "test-client-secret",
      KAKAO_REDIRECT_URI: "https://app.example.test/auth/kakao/callback",
      FRONTEND_URL: "https://app.example.test/",
      TERMS_VERSION: "1.0",
      PRIVACY_VERSION: "1.0",
      NOTIFICATION_VERSION: "1.0",
    };

    const login = await worker.fetch(new Request(
      "https://app.example.test/auth/kakao/callback?code=fake-code&state=" + state,
      { headers: { Cookie: "__Host-poke_oauth_state=" + state } },
    ), env);
    assert.equal(login.status, 302);
    assert.match(login.headers.get("Location"), /login=success/);
    const sessionToken = login.headers.get("Set-Cookie")
      .match(/__Host-poke_session=([a-f0-9]{64})/)?.[1];
    assert.ok(sessionToken, "login must issue an opaque session cookie");
    assert.equal(users.size, 1, "Kakao login creates one local account");
    assert.ok(preferences.has("integrated-user"), "account creation initializes private preferences");
    assert.equal(accountBatches.length, 1, "account, preferences, and session are created in one atomic D1 batch");
    assert.equal(accountBatches[0].length, 3);
    assert.match(accountBatches[0][1], /SELECT id FROM users/);
    assert.match(accountBatches[0][2], /SELECT \?, id, \?/);

    const headers = {
      Origin: ORIGIN,
      Cookie: "__Host-poke_session=" + sessionToken,
    };
    const beforeConsent = await worker.fetch(new Request(
      "https://app.example.test/api/v1/session", { headers },
    ), env);
    assert.equal(beforeConsent.status, 200);
    assert.equal((await beforeConsent.json()).required_consents_accepted, false);

    const blockedPreferences = await worker.fetch(new Request(
      "https://app.example.test/api/v1/preferences", { headers },
    ), env);
    assert.equal(blockedPreferences.status, 428);

    const saved = await worker.fetch(new Request(
      "https://app.example.test/api/v1/consents",
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          accept_terms: true,
          accept_privacy: true,
          accept_notifications: false,
        }),
      },
    ), env);
    assert.equal(saved.status, 201);
    assert.deepEqual(await saved.json(), { saved: true, notifications_accepted: false });

    const afterConsent = await worker.fetch(new Request(
      "https://app.example.test/api/v1/session", { headers },
    ), env);
    assert.equal((await afterConsent.json()).required_consents_accepted, true);

    const privatePreferences = await worker.fetch(new Request(
      "https://app.example.test/api/v1/preferences", { headers },
    ), env);
    assert.equal(privatePreferences.status, 200);
    const savedPreferences = (await privatePreferences.json()).preferences;
    assert.deepEqual(savedPreferences, {
      notifications_enabled: 0, product_enabled: 1, raffle_enabled: 1,
    });
    assert.equal(
      savedPreferences.notifications_enabled,
      0,
      "declining optional notification consent must turn the master notification preference off",
    );

    const history = await worker.fetch(new Request(
      "https://app.example.test/api/v1/consents", { headers },
    ), env);
    assert.equal(history.status, 200);
    const historyBody = await history.json();
    assert.deepEqual(historyBody.consents.map(item => item.document_type).sort(), ["privacy", "terms"]);
    assert.ok(historyBody.consents.every(item => item.user_id === undefined || item.user_id === "integrated-user"));
    assert.equal(consents.length, 2, "declining optional notifications must not create notification consent");
  } finally {
    globalThis.fetch = previousFetch;
  }
});
