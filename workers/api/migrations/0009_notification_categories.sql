-- Add canonical announcement categories without rebuilding announcements (which would cascade-delete deliveries/bookmarks).
ALTER TABLE announcements ADD COLUMN category TEXT
  CHECK (category IN ('product', 'raffle', 'tournament', 'official_event'));
UPDATE announcements SET category = kind WHERE category IS NULL;
ALTER TABLE preferences ADD COLUMN tournament_enabled INTEGER NOT NULL DEFAULT 0 CHECK (tournament_enabled IN (0, 1));
ALTER TABLE preferences ADD COLUMN official_event_enabled INTEGER NOT NULL DEFAULT 0 CHECK (official_event_enabled IN (0, 1));
CREATE INDEX IF NOT EXISTS announcements_category_active_idx ON announcements(category, active, published_at DESC);
