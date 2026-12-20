import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../../../functions/[[path]].js";

test("Cloudflare Pages adapter forwards same-origin API requests to the Worker", async () => {
  const request = new Request("https://poke-alert.pages.dev/api/v1/health");
  const env = {
    DB: {
      prepare(sql) {
        assert.equal(sql, "SELECT 1 AS ok");
        return { async first() { return { ok: 1 }; } };
      },
    },
  };

  const response = await onRequest({ request, env });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    database: "connected",
  });
});
