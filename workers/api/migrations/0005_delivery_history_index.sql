-- Speed up each member's own delivery-history lookup without changing queue ordering.
CREATE INDEX IF NOT EXISTS deliveries_user_history_idx
  ON deliveries(user_id, created_at DESC);
