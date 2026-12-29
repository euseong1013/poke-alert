-- Limit guardian approval code attempts to five per user per 15-minute window.
CREATE TABLE IF NOT EXISTS guardian_approval_attempts (
  user_id TEXT PRIMARY KEY NOT NULL,
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
