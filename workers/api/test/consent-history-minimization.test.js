import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

test("consent history returns only the latest minimized consent fields for the authenticated account", async () => {
  const statements = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("FROM sessions")) {
            return { id: "private-user-id", created_at: "2026-12-22T00:00:00Z" };
          }
          return null;
        },
        async all() {
          return {
            results: [
              {
                document_type: "terms",
                document_version: "1.0",
                accepted_at: "2026-12-22T00:00:00.000Z",
                withdrawn_at: null,
              },
              {
                document_type: "privacy",
                document_version: "1.0",
                accepted_at: "2026-12-22T00:00:00.000Z",
                withdrawn_at: null,
              },
            ],
          };
        },
      };
      statements.push(statement);
      return statement;
    },
  };
  const token = "a".repeat(64);
  const response = await worker.fetch(new Request(
    "https://api.example.test/api/v1/consents",
    { headers: { Cookie: `__Host-poke_session=${token}` } },
  ), { DB, ACCOUNT_AUTH_ENABLED: "true", ACCOUNT_POLICIES_APPROVED: "true", TERMS_VERSION: "1.0", PRIVACY_VERSION: "1.0" });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.consents, [
    {
      document_type: "terms",
      document_version: "1.0",
      accepted_at: "2026-12-22T00:00:00.000Z",
      withdrawn_at: null,
    },
    {
      document_type: "privacy",
      document_version: "1.0",
      accepted_at: "2026-12-22T00:00:00.000Z",
      withdrawn_at: null,
    },
  ]);
  assert.equal(JSON.stringify(body).includes("private-user-id"), false);
  assert.equal(Object.hasOwn(body.consents[0], "user_id"), false);

  const historyQuery = statements.find(item => item.sql.includes("FROM consent_records"));
  assert.ok(historyQuery);
  assert.equal(
    historyQuery.sql.trim().startsWith(
      "SELECT document_type, document_version, accepted_at, withdrawn_at"
    ),
    true,
  );
  assert.deepEqual(historyQuery.values, ["private-user-id"]);
});
