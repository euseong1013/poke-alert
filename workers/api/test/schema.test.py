import pathlib
import sqlite3

root = pathlib.Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")

for filename in (
    "0001_initial.sql",
    "0002_oauth_states.sql",
    "0003_drop_unused_oauth_tokens.sql",
    "0004_push_subscriptions.sql",
    "0005_delivery_history_index.sql",
    "0006_bookmarks.sql",
    "0007_codex_visits.sql",
    "0009_notification_categories.sql",
    "0010_codex_profiles.sql",
    "0011_announcement_event_details.sql",
):
    db.executescript((root / "migrations" / filename).read_text(encoding="utf-8"))

tables = {
    row[0] for row in db.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    )
}
required = {
    "users", "sessions", "preferences", "announcements",
    "deliveries", "consent_records", "oauth_states", "push_subscriptions", "bookmarks", "codex_visits", "codex_profiles",
}
assert required <= tables, f"Missing tables: {required - tables}"
assert "oauth_tokens" not in tables, "Unused OAuth token table should be dropped"
announcement_columns = {row[1] for row in db.execute("PRAGMA table_info(announcements)")}
assert "event_details" in announcement_columns, "Missing structured event details column"

# Reapplying the idempotent table/index migrations must be safe for an already-current schema. The one-time ALTER TABLE migration 0009 is intentionally excluded.
for filename in (
    "0001_initial.sql",
    "0002_oauth_states.sql",
    "0003_drop_unused_oauth_tokens.sql",
    "0004_push_subscriptions.sql",
    "0005_delivery_history_index.sql",
    "0006_bookmarks.sql",
    "0007_codex_visits.sql",
    "0010_codex_profiles.sql",
):
    db.executescript((root / "migrations" / filename).read_text(encoding="utf-8"))

reapplied_tables = {
    row[0] for row in db.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    )
}
assert required <= reapplied_tables, "Reapplying migrations removed a required table"
assert "oauth_tokens" not in reapplied_tables, "Reapplying migrations restored the unused token table"

columns = {
    row[1] for row in db.execute("PRAGMA table_info(preferences)")
}
assert {
    "user_id", "notifications_enabled", "product_enabled", "raffle_enabled",
    "tournament_enabled", "official_event_enabled",
} <= columns

db.executemany(
    "INSERT INTO users (id, kakao_user_id) VALUES (?, ?)",
    [("user-1", "kakao-1"), ("user-2", "kakao-2")],
)
db.execute("INSERT INTO preferences (user_id) VALUES (?)", ("user-1",))
db.execute("INSERT INTO preferences (user_id) VALUES (?)", ("user-2",))
defaults = db.execute(
    "SELECT tournament_enabled, official_event_enabled FROM preferences WHERE user_id = ?",
    ("user-1",),
).fetchone()
assert defaults == (0, 0), "New categories must default to disabled"
db.execute(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    ("session-1", "user-1", "2027-01-01T00:00:00Z"),
)
db.execute(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    ("session-2", "user-2", "2027-01-01T00:00:00Z"),
)
db.execute(
    "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) "
    "VALUES (?, ?, ?, ?, ?)",
    ("consent-1", "user-1", "terms", "1.0", "2026-12-18T00:00:00Z"),
)
db.execute(
    "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) "
    "VALUES (?, ?, ?, ?, ?)",
    ("consent-2", "user-2", "terms", "1.0", "2026-12-18T00:00:00Z"),
)
db.execute(
    "INSERT INTO announcements (id, source_key, title, url, kind, published_at) "
    "VALUES (?, ?, ?, ?, ?, ?)",
    ("notice-1", "source-1", "Card", "https://pokemonkorea.co.kr/news/1",
     "product", "2026-12-20T00:00:00Z"),
)
db.execute(
    "INSERT INTO announcements (id, source_key, title, url, kind, category, published_at) "
    "VALUES (?, ?, ?, ?, ?, ?, ?)",
    ("tournament-1", "source-tournament", "Official tournament", "https://pokemonkorea.co.kr/news/2",
     "raffle", "tournament", "2026-12-21T00:00:00Z"),
)
assert db.execute("SELECT category FROM announcements WHERE id = ?", ("tournament-1",)).fetchone() == ("tournament",)
try:
    db.execute(
        "INSERT INTO announcements (id, source_key, title, url, kind, category, published_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        ("bad-category", "source-bad", "Bad", "https://pokemonkorea.co.kr/news/3",
         "raffle", "notice", "2026-12-22T00:00:00Z"),
    )
    raise AssertionError("Unknown announcement category was accepted")
except sqlite3.IntegrityError:
    pass

db.execute(
    "INSERT INTO deliveries (id, user_id, announcement_id) VALUES (?, ?, ?)",
    ("delivery-1", "user-1", "notice-1"),
)
db.execute(
    "INSERT INTO deliveries (id, user_id, announcement_id) VALUES (?, ?, ?)",
    ("delivery-2-user2", "user-2", "notice-1"),
)
db.execute(
    "INSERT INTO bookmarks (user_id, announcement_id) VALUES (?, ?)",
    ("user-1", "notice-1"),
)
db.execute(
    "INSERT INTO bookmarks (user_id, announcement_id) VALUES (?, ?)",
    ("user-2", "notice-1"),
)
db.executemany(
    "INSERT INTO codex_visits (user_id, visit_date) VALUES (?, ?)",
    [("user-1", "2026-12-23"), ("user-2", "2026-12-24")],
)
db.execute("INSERT INTO codex_profiles (user_id, selected_character_id) VALUES (?, ?)", ("user-1", "yellow_bolt"))
db.execute("INSERT INTO codex_profiles (user_id, selected_character_id) VALUES (?, ?)", ("user-2", "saeromi"))
try:
    db.execute(
        "INSERT INTO deliveries (id, user_id, announcement_id) VALUES (?, ?, ?)",
        ("delivery-2", "user-1", "notice-1"),
    )
    raise AssertionError("Duplicate user/announcement delivery was accepted")
except sqlite3.IntegrityError:
    pass

print("D1 schema migrations: PASS")
print("Required tables and preference columns: PASS")
print("OAuth token minimization: PASS")
print("Foreign keys and duplicate-delivery constraint: PASS")

push_columns = {
    row[1] for row in db.execute("PRAGMA table_info(push_subscriptions)")
}
assert {
    "user_id", "endpoint_hash", "payload_ciphertext", "payload_iv",
    "encryption_key_version", "revoked_at"
} <= push_columns

db.execute(
    "INSERT INTO push_subscriptions "
    "(id, user_id, endpoint_hash, payload_ciphertext, payload_iv) VALUES (?, ?, ?, ?, ?)",
    ("push-1", "user-1", "endpoint-hash", "encrypted-payload", "iv"),
)
db.execute(
    "INSERT INTO push_subscriptions "
    "(id, user_id, endpoint_hash, payload_ciphertext, payload_iv) VALUES (?, ?, ?, ?, ?)",
    ("push-2", "user-2", "endpoint-hash-2", "encrypted-payload-2", "iv-2"),
)

# The exact conditional upsert used by the Worker must cap active devices at 10.
subscription_upsert = (
    "INSERT INTO push_subscriptions "
    "(id, user_id, endpoint_hash, payload_ciphertext, payload_iv, encryption_key_version) "
    "SELECT ?, ?, ?, ?, ?, ? WHERE ("
    "SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ? "
    "AND revoked_at IS NULL AND endpoint_hash <> ?"
    ") < 10 ON CONFLICT(user_id, endpoint_hash) DO UPDATE SET "
    "payload_ciphertext = excluded.payload_ciphertext, payload_iv = excluded.payload_iv, "
    "encryption_key_version = excluded.encryption_key_version, revoked_at = NULL, "
    "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
)

def save_subscription(subscription_id, endpoint_hash, payload):
    return db.execute(
        subscription_upsert,
        (subscription_id, "user-2", endpoint_hash, payload, "iv", 1,
         "user-2", endpoint_hash),
    ).rowcount

for device_number in range(1, 10):
    assert save_subscription(
        f"push-extra-{device_number}",
        f"endpoint-extra-{device_number}",
        f"encrypted-extra-{device_number}",
    ) == 1

active_count = db.execute(
    "SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ? AND revoked_at IS NULL",
    ("user-2",),
).fetchone()[0]
assert active_count == 10, f"Expected 10 active devices, got {active_count}"
assert save_subscription("push-over-limit", "endpoint-over-limit", "encrypted-over-limit") == 0, (
    "An 11th active device must be rejected"
)
assert save_subscription("push-2-refresh", "endpoint-hash-2", "refreshed-payload") == 1, (
    "Refreshing an existing device must remain allowed at the limit"
)
assert db.execute(
    "SELECT payload_ciphertext FROM push_subscriptions WHERE user_id = ? AND endpoint_hash = ?",
    ("user-2", "endpoint-hash-2"),
).fetchone()[0] == "refreshed-payload"
print("Atomic per-account Web Push device limit and existing-device refresh: PASS")
db.execute("DELETE FROM users WHERE id = ?", ("user-1",))
for table in ("sessions", "preferences", "deliveries", "consent_records", "push_subscriptions", "bookmarks", "codex_visits", "codex_profiles"):
    remaining = db.execute(
        f"SELECT COUNT(*) FROM {table} WHERE user_id = ?", ("user-1",)
    ).fetchone()[0]
    assert remaining == 0, f"Deleted account still has rows in {table}"
    survivor = db.execute(
        f"SELECT COUNT(*) FROM {table} WHERE user_id = ?", ("user-2",)
    ).fetchone()[0]
    expected_survivor = 10 if table == "push_subscriptions" else 1
    assert survivor == expected_survivor, f"Deleting user-1 affected user-2 in {table}"
print("Encrypted push subscription schema and per-account deletion cascade: PASS")
print("Deleting one account preserves another account's data: PASS")

visit_index = db.execute(
    "SELECT name FROM sqlite_master WHERE type='index' AND name='codex_visits_user_date_idx'"
).fetchone()
assert visit_index, "Missing per-account codex visit index"
visit_plan = db.execute(
    "EXPLAIN QUERY PLAN SELECT visit_date FROM codex_visits "
    "WHERE user_id = ? ORDER BY visit_date DESC",
    ("user-2",),
).fetchall()
assert any("codex_visits_user_date_idx" in row[3] for row in visit_plan), (
    f"Codex visit query did not use its account index: {visit_plan}"
)
print("Per-account codex visit index and query plan: PASS")

history_index = db.execute(
    "SELECT name FROM sqlite_master WHERE type='index' AND name='deliveries_user_history_idx'"
).fetchone()
assert history_index, "Missing per-account delivery-history index"
history_plan = db.execute(
    "EXPLAIN QUERY PLAN SELECT id FROM deliveries WHERE user_id = ? "
    "ORDER BY created_at DESC LIMIT ?",
    ("user-2", 20),
).fetchall()
assert any("deliveries_user_history_idx" in row[3] for row in history_plan), (
    f"Delivery-history query did not use its account index: {history_plan}"
)
print("Per-account delivery-history index and query plan: PASS")

# A changed notification-consent document version must invalidate the old opt-in.
db.execute(
    "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) "
    "VALUES (?, ?, 'notification', ?, ?)",
    ("notification-consent-v1", "user-2", "1.0", "2026-12-19T00:00:00Z"),
)

def has_current_notification_consent(user_id, version):
    row = db.execute(
        "SELECT 1 FROM consent_records c WHERE c.user_id = ? "
        "AND c.document_type = 'notification' AND c.document_version = ? "
        "AND c.withdrawn_at IS NULL "
        "AND c.rowid = (SELECT c2.rowid FROM consent_records c2 "
        "WHERE c2.user_id = c.user_id AND c2.document_type = 'notification' "
        "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1) "
        "LIMIT 1",
        (user_id, version),
    ).fetchone()
    return row is not None

assert not has_current_notification_consent("user-2", "2.0"), (
    "An older notification-consent version must not authorize current delivery"
)
db.execute(
    "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) "
    "VALUES (?, ?, 'notification', ?, ?)",
    ("notification-consent-v2", "user-2", "2.0", "2026-12-20T00:00:00Z"),
)
assert has_current_notification_consent("user-2", "2.0"), (
    "The current notification-consent version should authorize delivery"
)
db.execute(
    "UPDATE consent_records SET withdrawn_at = '2026-12-20T00:00:00Z' "
    "WHERE id = 'notification-consent-v2'"
)
assert not has_current_notification_consent("user-2", "2.0"), (
    "Withdrawn notification consent must not authorize delivery"
)

# Equal timestamps must still select exactly the last inserted consent record.
tie_timestamp = "2026-12-20T00:00:01.123Z"
db.executemany(
    "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) "
    "VALUES (?, 'user-2', 'notification', ?, ?)",
    [
        ("notification-tie-v1", "1.0", tie_timestamp),
        ("notification-tie-v2", "2.0", tie_timestamp),
    ],
)
assert not has_current_notification_consent("user-2", "1.0"), (
    "A previous version must not remain current when accepted_at timestamps tie"
)
assert has_current_notification_consent("user-2", "2.0"), (
    "The last inserted consent must win when accepted_at timestamps tie"
)
print("Notification consent version changes, withdrawal, and timestamp ties: PASS")

# Required terms/privacy gates must use the latest record, including after a version rollback.
db.execute(
    "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) "
    "VALUES (?, ?, 'privacy', ?, ?)",
    ("privacy-consent-v1", "user-2", "1.0", "2026-12-19T00:00:00Z"),
)

def has_current_required_consents(user_id, terms_version, privacy_version):
    row = db.execute(
        "SELECT COUNT(DISTINCT cr.document_type) FROM consent_records cr "
        "WHERE cr.user_id = ? AND cr.withdrawn_at IS NULL "
        "AND cr.rowid = (SELECT c2.rowid FROM consent_records c2 "
        "WHERE c2.user_id = cr.user_id AND c2.document_type = cr.document_type "
        "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1) "
        "AND ((cr.document_type = 'terms' AND cr.document_version = ?) OR "
        "(cr.document_type = 'privacy' AND cr.document_version = ?))",
        (user_id, terms_version, privacy_version),
    ).fetchone()
    return row[0] == 2

assert has_current_required_consents("user-2", "1.0", "1.0"), (
    "Current terms and privacy versions should satisfy the required-consent gate"
)
db.execute(
    "INSERT INTO consent_records (id, user_id, document_type, document_version, accepted_at) "
    "VALUES (?, ?, 'terms', ?, ?)",
    ("terms-consent-v2", "user-2", "2.0", "2026-12-21T00:00:00Z"),
)
assert not has_current_required_consents("user-2", "1.0", "1.0"), (
    "A newer terms record must invalidate the previous terms version"
)
assert has_current_required_consents("user-2", "2.0", "1.0"), (
    "The latest terms version and current privacy version should satisfy the gate"
)
print("Latest required terms/privacy version gate and rollback safety: PASS")
