import sqlite3
import unittest
from pathlib import Path

SCHEMA = (Path(__file__).resolve().parents[1] / "migrations" / "0001_multi_user.sql").read_text(encoding="utf-8")


class MultiUserSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(SCHEMA)

    def tearDown(self):
        self.db.close()

    def add_user(self, user_id):
        self.db.execute(
            "INSERT INTO users (id, auth_provider, auth_subject) VALUES (?, 'test', ?)",
            (user_id, "subject-" + user_id),
        )

    def test_users_are_distinct_and_provider_subject_is_unique(self):
        self.add_user("u1")
        self.add_user("u2")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO users (id, auth_provider, auth_subject) VALUES ('u3', 'test', 'subject-u1')"
            )

    def test_consent_is_versioned_and_user_scoped(self):
        self.add_user("u1")
        self.db.execute(
            "INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES ('u1', 'terms', 'v1', 1)"
        )
        self.db.execute(
            "INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES ('u1', 'terms', 'v2', 0)"
        )
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM user_consents WHERE user_id='u1'").fetchone()[0], 2)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO user_consents (user_id, consent_type, policy_version, granted) VALUES ('missing', 'terms', 'v1', 1)"
            )

    def test_notification_preferences_are_separate_per_user(self):
        self.add_user("u1")
        self.add_user("u2")
        self.db.execute("INSERT INTO notification_preferences (user_id, product_alerts) VALUES ('u1', 0)")
        self.db.execute("INSERT INTO notification_preferences (user_id, product_alerts) VALUES ('u2', 1)")
        rows = dict(self.db.execute("SELECT user_id, product_alerts FROM notification_preferences"))
        self.assertEqual(rows, {"u1": 0, "u2": 1})

    def test_notification_flags_reject_non_boolean_values(self):
        self.add_user("u1")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO notification_preferences (user_id, product_alerts) VALUES ('u1', 2)")

    def test_daily_collection_visits_are_unique_per_user_not_globally(self):
        self.add_user("u1")
        self.add_user("u2")
        self.db.execute("INSERT INTO collection_visits (user_id, visit_date) VALUES ('u1', '2026-12-27')")
        self.db.execute("INSERT INTO collection_visits (user_id, visit_date) VALUES ('u2', '2026-12-27')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO collection_visits (user_id, visit_date) VALUES ('u1', '2026-12-27')")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM collection_visits").fetchone()[0], 2)

    def test_deleting_user_cascades_only_their_records(self):
        self.add_user("u1")
        self.add_user("u2")
        self.db.execute("INSERT INTO notification_preferences (user_id) VALUES ('u1')")
        self.db.execute("INSERT INTO notification_preferences (user_id) VALUES ('u2')")
        self.db.execute("DELETE FROM users WHERE id='u1'")
        remaining = self.db.execute("SELECT user_id FROM notification_preferences").fetchall()
        self.assertEqual(remaining, [("u2",)])


if __name__ == "__main__":
    unittest.main()
