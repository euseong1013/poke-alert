-- Manual D1/SQLite isolation regression checks.
-- Apply migrations 0001 and 0002, then execute this file in a disposable DB.
PRAGMA foreign_keys = ON;
BEGIN;

INSERT INTO users (id, auth_provider, auth_subject)
VALUES ('test-user-a', 'test', 'subject-a'), ('test-user-b', 'test', 'subject-b');

INSERT INTO notification_preferences (user_id, product_alerts, raffle_alerts)
VALUES ('test-user-a', 1, 0), ('test-user-b', 0, 1);

INSERT INTO collection_visits (user_id, visit_date)
VALUES ('test-user-a', '2026-12-29'), ('test-user-b', '2026-12-29');

INSERT INTO user_collection (user_id, character_id, selected)
VALUES ('test-user-a', 'saeromi', 1), ('test-user-b', 'yellow-bell', 1);

-- Expected rows: A has (1,0), B has (0,1); each owns one visit and one character.
SELECT 'preferences-isolated' AS check_name,
       (SELECT product_alerts || ',' || raffle_alerts FROM notification_preferences WHERE user_id='test-user-a') AS user_a,
       (SELECT product_alerts || ',' || raffle_alerts FROM notification_preferences WHERE user_id='test-user-b') AS user_b;
SELECT 'visits-isolated' AS check_name,
       (SELECT count(*) FROM collection_visits WHERE user_id='test-user-a') AS user_a,
       (SELECT count(*) FROM collection_visits WHERE user_id='test-user-b') AS user_b;
SELECT 'collection-isolated' AS check_name,
       (SELECT character_id FROM user_collection WHERE user_id='test-user-a') AS user_a,
       (SELECT character_id FROM user_collection WHERE user_id='test-user-b') AS user_b;

-- The following statement must fail with a foreign-key constraint error.
-- Uncomment to verify rejection of a record for a non-existent account:
-- INSERT INTO collection_visits (user_id, visit_date) VALUES ('missing-user', '2026-12-29');

ROLLBACK;
