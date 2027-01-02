import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "workers/api/scripts/sync-announcements.mjs");

function runWithData(data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poke-alert-sync-"));
  try {
    const dataPath = path.join(dir, "data.json");
    fs.writeFileSync(dataPath, JSON.stringify(data));
    return spawnSync(process.execPath, [SCRIPT], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 10000,
      env: {
        ...process.env,
        MONITOR_DATA: dataPath,
        POKE_ALERT_API_URL: "https://api.example.test",
        POKE_ALERT_INGEST_SECRET: "test-only-secret",
      },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("announcement sync refuses incomplete healthy monitor snapshots before network access", () => {
  for (const data of [
    { monitor: { state: "ok" }, products: [] },
    { monitor: { state: "ok" }, raffles: [] },
    { monitor: { state: "ok" }, products: null, raffles: [] },
  ]) {
    const result = runWithData(data);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /missing product or raffle arrays/);
  }
});

test("announcement sync refuses unhealthy monitor snapshots", () => {
  const result = runWithData({
    monitor: { state: "error" },
    products: [],
    raffles: [],
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not healthy/);
});
