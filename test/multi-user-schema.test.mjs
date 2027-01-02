import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../migrations/0001_multi_user.sql", import.meta.url), "utf8");

test("identity is unique per trusted provider subject", () => {
  assert.match(sql, /UNIQUE\s*\(auth_provider,\s*auth_subject\)/i);
  assert.match(sql, /id\s+TEXT\s+PRIMARY KEY/i);
});

test("consent records are versioned and owned by a user", () => {
  assert.match(sql, /PRIMARY KEY\s*\(user_id,\s*consent_type,\s*policy_version\)/i);
  assert.match(sql, /FOREIGN KEY\s*\(user_id\) REFERENCES users\(id\) ON DELETE CASCADE/i);
  assert.match(sql, /granted\s+INTEGER\s+NOT NULL CHECK\s*\(granted IN \(0, 1\)\)/i);
});

test("notification preferences are isolated per user and validate booleans", () => {
  assert.match(sql, /CREATE TABLE IF NOT EXISTS notification_preferences/i);
  assert.match(sql, /user_id\s+TEXT PRIMARY KEY NOT NULL/i);
  for (const field of ["product_alerts", "raffle_alerts", "tournament_alerts", "official_event_alerts"]) {
    const pattern = new RegExp(field + "\\s+INTEGER\\s+NOT NULL DEFAULT [01] CHECK\\s*\\(\\s*" + field + "\\s+IN\\s*\\(0, 1\\)\\s*\\)", "i");
    assert.match(sql, pattern);
  }
});

test("collection visits cannot duplicate a user's daily visit", () => {
  assert.match(sql, /PRIMARY KEY\s*\(user_id,\s*visit_date\)/i);
  assert.match(sql, /CHECK\s*\(length\(visit_date\) = 10\)/i);
  assert.match(sql, /FOREIGN KEY\s*\(user_id\) REFERENCES users\(id\) ON DELETE CASCADE/i);
});

test("schema enables foreign-key enforcement", () => {
  assert.match(sql, /PRAGMA foreign_keys = ON/i);
});
