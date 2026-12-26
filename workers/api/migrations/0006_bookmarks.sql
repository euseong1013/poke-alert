-- Per-account saved official announcements. Account deletion cascades safely.
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, announcement_id)
);

CREATE INDEX IF NOT EXISTS bookmarks_user_created_idx
  ON bookmarks(user_id, created_at DESC);
