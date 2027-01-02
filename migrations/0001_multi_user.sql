-- POKÉ ALERT multi-user foundation
-- Identity is supplied by a trusted authentication provider; never accept a client-chosen user_id.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  auth_provider TEXT NOT NULL,
  auth_subject TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (auth_provider, auth_subject)
);

CREATE TABLE IF NOT EXISTS user_consents (
  user_id TEXT NOT NULL,
  consent_type TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
  decided_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, consent_type, policy_version),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY NOT NULL,
  product_alerts INTEGER NOT NULL DEFAULT 1 CHECK (product_alerts IN (0, 1)),
  raffle_alerts INTEGER NOT NULL DEFAULT 1 CHECK (raffle_alerts IN (0, 1)),
  tournament_alerts INTEGER NOT NULL DEFAULT 0 CHECK (tournament_alerts IN (0, 1)),
  official_event_alerts INTEGER NOT NULL DEFAULT 0 CHECK (official_event_alerts IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS collection_visits (
  user_id TEXT NOT NULL,
  visit_date TEXT NOT NULL CHECK (length(visit_date) = 10),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, visit_date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_consents_user ON user_consents(user_id);
CREATE INDEX IF NOT EXISTS idx_collection_visits_date ON collection_visits(visit_date);
