-- Idempotent event and per-device delivery ledger for trusted push dispatch.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS push_events (
  event_key TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('product', 'raffle', 'tournament', 'official_event')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  destination_url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS push_deliveries (
  event_key TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempted_at TEXT,
  sent_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (event_key, subscription_id),
  FOREIGN KEY (event_key) REFERENCES push_events(event_key) ON DELETE CASCADE,
  FOREIGN KEY (subscription_id) REFERENCES push_subscriptions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_push_deliveries_status
  ON push_deliveries(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_push_events_created
  ON push_events(created_at);
