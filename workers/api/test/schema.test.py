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
):
    db.executescript((root / "migrations" / filename).read_text(encoding="utf-8"))

tables = {
    row[0] for row in db.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    )
}
required = {
    "users", "sessions", "preferences", "announcements",
    "deliveries", "consent_records", "oauth_states", "push_subscriptions",
}
assert required <= tables, f"Missing tables: {required - tables}"
assert "oauth_tokens" not in tables, "Unused OAuth token table should be dropped"

columns = {
    row[1] for row in db.execute("PRAGMA table_info(preferences)")
}
assert {
    "user_id", "notifications_enabled", "product_enabled", "raffle_enabled"
} <= columns

db.execute(
    "INSERT INTO users (id, kakao_user_id) VALUES (?, ?)",
    ("user-1", "kakao-1"),
)
db.execute("INSERT INTO preferences (user_id) VALUES (?)", ("user-1",))
db.execute(
    "INSERT INTO announcements (id, source_key, title, url, kind, published_at) "
    "VALUES (?, ?, ?, ?, ?, ?)",
    ("notice-1", "source-1", "Card", "https://pokemonkorea.co.kr/news/1",
     "product", "2026-12-20T00:00:00Z"),
)
db.execute(
    "INSERT INTO deliveries (id, user_id, announcement_id) VALUES (?, ?, ?)",
    ("delivery-1", "user-1", "notice-1"),
)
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
db.execute("DELETE FROM users WHERE id = ?", ("user-1",))
assert db.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] == 0
print("Encrypted push subscription schema and account-deletion cascade: PASS")
