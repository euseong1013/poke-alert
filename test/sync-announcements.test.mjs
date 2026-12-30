import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "workers/api/scripts/sync-announcements.mjs");

function runWithData(data, enabled = true) {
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
        POKE_ALERT_ENABLE_ANNOUNCEMENT_SYNC: enabled ? "true" : "false",
        POKE_ALERT_API_URL: "https://api.example.test",
        POKE_ALERT_INGEST_SECRET: "test-only-secret",
      },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("announcement sync is disabled unless explicitly enabled", () => {
  const result = runWithData({
    monitor: { state: "ok" },
    products: [], raffles: [], tournaments: [], officialEvents: [],
  }, false);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /POKE_ALERT_ENABLE_ANNOUNCEMENT_SYNC is not true/);
});

test("announcement sync refuses incomplete healthy monitor snapshots before network access", () => {
  const complete = { monitor: { state: "ok" }, products: [], raffles: [], tournaments: [], officialEvents: [] };
  for (const key of ["products", "raffles", "tournaments", "officialEvents"]) {
    const data = { ...complete }; delete data[key];
    const result = runWithData(data);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /missing one or more announcement category arrays/);
  }
  const malformed = { ...complete, tournaments: null };
  const result = runWithData(malformed);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /missing one or more announcement category arrays/);
});

test("announcement sync forwards verified event detail fields to the Worker", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poke-alert-sync-details-"));
  try {
    const dataPath = path.join(dir, "data.json");
    const capturePath = path.join(dir, "request.json");
    const mockPath = path.join(dir, "mock-fetch.mjs");
    fs.writeFileSync(dataPath, JSON.stringify({
      monitor: { state: "ok" }, products: [], raffles: [],
      tournaments: [{
        title: "공식 대회 안내", url: "https://pokemonkorea.co.kr/news/2/53001",
        date: "2026년 12월 20일",
        eventDetails: { schedule: "2026년 12월 27일 14:00", venue: "포켓몬 카드샵 송도", registration: "온라인 예약", fee: "무료" },
      }],
      officialEvents: [],
    }));
    fs.writeFileSync(mockPath, `
      import fs from "node:fs";
      globalThis.fetch = async (_url, options) => {
        fs.writeFileSync(process.env.POKE_ALERT_CAPTURE, options.body);
        return new Response(JSON.stringify({ synced: 1 }), { status: 200, headers: { "content-type": "application/json" } });
      };
    `);
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(mockPath).href, SCRIPT], {
      cwd: ROOT, encoding: "utf8", timeout: 10000,
      env: {
        ...process.env, MONITOR_DATA: dataPath, POKE_ALERT_CAPTURE: capturePath,
        POKE_ALERT_ENABLE_ANNOUNCEMENT_SYNC: "true",
        POKE_ALERT_API_URL: "https://api.example.test",
        POKE_ALERT_INGEST_SECRET: "test-only-secret",
      },
    });
    assert.equal(result.status, 0, result.stderr);
    const body = JSON.parse(fs.readFileSync(capturePath, "utf8"));
    assert.deepEqual(body.announcements[0].eventDetails, {
      schedule: "2026년 12월 27일 14:00", venue: "포켓몬 카드샵 송도",
      registration: "온라인 예약", fee: "무료",
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("announcement sync refuses unhealthy monitor snapshots", () => {
  const result = runWithData({
    monitor: { state: "error" },
    products: [],
    raffles: [],
    tournaments: [],
    officialEvents: [],
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not healthy/);
});
