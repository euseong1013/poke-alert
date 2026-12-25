-- Persist the selected guide character per account. Unlocks remain derived
-- exclusively from server-recorded daily visits and the Worker-side catalog.
CREATE TABLE IF NOT EXISTS codex_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  selected_character_id TEXT NOT NULL DEFAULT 'saeromi' CHECK (
    selected_character_id IN (
      'saeromi', 'yellow_bolt', 'yellow_bell', 'white_cat', 'white_bunny',
      'black_monster', 'brown_round', 'gray_grumpy', 'purple_dragon'
    )
  ),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
