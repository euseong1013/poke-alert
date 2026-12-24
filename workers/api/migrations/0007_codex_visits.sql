-- One server-recorded visit per account per Korea calendar day.
CREATE TABLE IF NOT EXISTS codex_visits (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visit_date TEXT NOT NULL CHECK (
    length(visit_date) = 10 AND
    visit_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  ),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, visit_date)
);

CREATE INDEX IF NOT EXISTS codex_visits_user_date_idx
  ON codex_visits(user_id, visit_date DESC);
