-- Accounts remain inactive until a parent/guardian has approved the account.
-- The approval flag is server-controlled; clients cannot set it through profile APIs.
ALTER TABLE users
  ADD COLUMN guardian_approved INTEGER NOT NULL DEFAULT 0
  CHECK (guardian_approved IN (0, 1));
