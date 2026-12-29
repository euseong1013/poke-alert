-- POKÉ ALERT: account-owned character collection.
-- Run after 0001_multi_user.sql. All writes must use the user_id derived
-- from a verified server-side session, never a client-supplied owner ID.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS user_collection (
  user_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  unlocked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  selected INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0, 1)),
  PRIMARY KEY (user_id, character_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_collection_selected
  ON user_collection(user_id, selected);

-- A user may select at most one character.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_collection_one_selected
  ON user_collection(user_id) WHERE selected = 1;
