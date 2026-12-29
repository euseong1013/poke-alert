import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "migrations"


class MultiUserSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys = ON")
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            self.db.executescript(migration.read_text(encoding="utf-8"))
        self.db.executemany(
            "INSERT INTO users (id, auth_provider, auth_subject) VALUES (?, ?, ?)",
            [("u1", "test", "subject-u1"), ("u2", "test", "subject-u2")],
        )

    def tearDown(self):
        self.db.close()

    def test_guardian_approval_defaults_to_pending_and_is_user_scoped(self):
        self.assertEqual(
            self.db.execute("SELECT id, guardian_approved FROM users ORDER BY id").fetchall(),
            [("u1", 0), ("u2", 0)],
        )
        self.db.execute("UPDATE users SET guardian_approved = 1 WHERE id='u1'")
        self.assertEqual(
            self.db.execute("SELECT id, guardian_approved FROM users ORDER BY id").fetchall(),
            [("u1", 1), ("u2", 0)],
        )

    def test_guardian_approval_attempts_are_account_scoped(self):
        self.db.executemany(
            "INSERT INTO guardian_approval_attempts (user_id, window_started_at, attempts) VALUES (?, '2026-12-29T00:00:00Z', ?)",
            [("u1", 3), ("u2", 1)],
        )
        self.assertEqual(
            self.db.execute("SELECT user_id, attempts FROM guardian_approval_attempts ORDER BY user_id").fetchall(),
            [("u1", 3), ("u2", 1)],
        )

    def test_provider_identity_is_unique(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO users (id, auth_provider, auth_subject) VALUES ('u3', 'test', 'subject-u1')"
            )

    def test_consents_are_versioned_and_user_scoped(self):
        self.db.executemany(
            "INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES (?, 'terms', ?, 1)",
            [("u1", "v1"), ("u1", "v2")],
        )
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM user_consents WHERE user_id='u1'").fetchone()[0], 2)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES ('missing', 'terms', 'v1', 1)"
            )

    def test_preferences_are_separate_per_user(self):
        self.db.executemany(
            "INSERT INTO notification_preferences (user_id, product_alerts, raffle_alerts) VALUES (?, ?, ?)",
            [("u1", 1, 0), ("u2", 0, 1)],
        )
        self.assertEqual(
            self.db.execute("SELECT user_id, product_alerts, raffle_alerts FROM notification_preferences ORDER BY user_id").fetchall(),
            [("u1", 1, 0), ("u2", 0, 1)],
        )

    def test_visit_dates_are_unique_per_user_not_globally(self):
        self.db.executemany(
            "INSERT INTO collection_visits (user_id, visit_date) VALUES (?, '2026-12-29')",
            [("u1",), ("u2",)],
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO collection_visits (user_id, visit_date) VALUES ('u1', '2026-12-29')")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM collection_visits").fetchone()[0], 2)

    def test_collection_isolated_and_one_selection_per_user(self):
        self.db.executemany(
            "INSERT INTO user_collection (user_id, character_id, selected) VALUES (?, ?, 1)",
            [("u1", "saeromi"), ("u2", "yellow-bell")],
        )
        self.assertEqual(
            self.db.execute("SELECT user_id, character_id FROM user_collection ORDER BY user_id").fetchall(),
            [("u1", "saeromi"), ("u2", "yellow-bell")],
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO user_collection (user_id, character_id, selected) VALUES ('u1', 'rabbit', 1)")

    def test_unknown_user_is_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO collection_visits (user_id, visit_date) VALUES ('missing', '2026-12-29')")

    def test_push_subscriptions_are_account_scoped_and_cascade_on_delete(self):
        self.db.executemany(
            "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh_key, auth_key) VALUES (?, ?, ?, ?, ?)",
            [
                ("push-u1", "u1", "https://push.example/u1", "A" * 87, "B" * 22),
                ("push-u2", "u2", "https://push.example/u2", "C" * 87, "D" * 22),
            ],
        )
        self.assertEqual(
            self.db.execute("SELECT user_id, endpoint FROM push_subscriptions ORDER BY user_id").fetchall(),
            [("u1", "https://push.example/u1"), ("u2", "https://push.example/u2")],
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh_key, auth_key) VALUES ('push-u3', 'u2', 'https://push.example/u1', 'E', 'F')"
            )
        self.db.execute("DELETE FROM users WHERE id='u1'")
        self.assertEqual(
            self.db.execute("SELECT user_id FROM push_subscriptions").fetchall(), [("u2",)]
        )

    def test_push_delivery_ledger_is_idempotent_and_cascades(self):
        self.db.execute(
            "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh_key, auth_key) VALUES ('push-u1', 'u1', 'https://fcm.googleapis.com/fcm/send/u1', 'A', 'B')"
        )
        self.db.execute(
            "INSERT INTO push_events (event_key, kind, title, body, destination_url) VALUES ('new|event-1', 'product', '새 상품', '새 소식', 'https://example.test/')"
        )
        self.db.execute(
            "INSERT OR IGNORE INTO push_deliveries (event_key, subscription_id) VALUES ('new|event-1', 'push-u1')"
        )
        self.db.execute(
            "INSERT OR IGNORE INTO push_deliveries (event_key, subscription_id) VALUES ('new|event-1', 'push-u1')"
        )
        self.assertEqual(
            self.db.execute("SELECT COUNT(*) FROM push_deliveries WHERE event_key='new|event-1'").fetchone()[0], 1
        )
        self.db.execute(
            "UPDATE push_deliveries SET status='sent' WHERE event_key='new|event-1' AND subscription_id='push-u1'"
        )
        self.assertEqual(
            self.db.execute("SELECT status FROM push_deliveries").fetchone()[0], "sent"
        )
        self.db.execute("DELETE FROM push_subscriptions WHERE id='push-u1'")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM push_deliveries").fetchone()[0], 0)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM push_events").fetchone()[0], 1)

    def test_delete_cascades_only_the_owners_data(self):
        self.db.executemany(
            "INSERT INTO notification_preferences (user_id) VALUES (?)", [("u1",), ("u2",)]
        )
        self.db.executemany(
            "INSERT INTO guardian_approval_attempts (user_id, window_started_at, attempts) VALUES (?, '2026-12-29T00:00:00Z', 1)",
            [("u1",), ("u2",)],
        )
        self.db.executemany(
            "INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES (?, 'terms', 'v1', 1)",
            [("u1",), ("u2",)],
        )
        self.db.executemany(
            "INSERT INTO collection_visits (user_id, visit_date) VALUES (?, '2026-12-28')",
            [("u1",), ("u2",)],
        )
        self.db.executemany(
            "INSERT INTO user_collection (user_id, character_id, selected) VALUES (?, 'saeromi', 1)",
            [("u1",), ("u2",)],
        )
        self.db.execute("DELETE FROM users WHERE id='u1'")
        self.assertEqual(
            self.db.execute("SELECT user_id FROM notification_preferences").fetchall(), [("u2",)]
        )
        self.assertEqual(
            self.db.execute("SELECT user_id FROM guardian_approval_attempts").fetchall(), [("u2",)]
        )
        self.assertEqual(
            self.db.execute("SELECT user_id FROM user_consents").fetchall(), [("u2",)]
        )
        self.assertEqual(
            self.db.execute("SELECT user_id FROM collection_visits").fetchall(), [("u2",)]
        )
        self.assertEqual(
            self.db.execute("SELECT user_id FROM user_collection").fetchall(), [("u2",)]
        )


if __name__ == "__main__":
    unittest.main()
