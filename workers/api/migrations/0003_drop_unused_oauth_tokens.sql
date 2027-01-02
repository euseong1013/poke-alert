-- Kakao OAuth access and refresh tokens are not needed after user identification.
-- Drop the unused token vault to minimize retained personal credentials.
DROP TABLE IF EXISTS oauth_tokens;
