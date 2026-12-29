# POKÉ ALERT account API setup (draft)

This branch adds Cloudflare Pages Functions for Kakao OAuth and account-owned data.
It is deliberately **not launch-ready**. The shared guardian approval code is only
a development gate; it does **not** establish a legal guardian's identity or
replace legally valid parental consent / age-verification procedures. Account login remains disabled unless the
operator explicitly configures the required server-side variables and completes
guardian, privacy, and service-policy review.

## Cloudflare Pages

- Build output directory: `docs` (configured in `wrangler.toml`).
- Add a Cloudflare Pages D1 binding named `DB` pointing to the existing
  `poke-alert-test-db` database.
- Apply migrations in order: `0001_multi_user.sql`, `0002_user_collection.sql`,
  then `0003_guardian_account_gate.sql`, `0004_guardian_approval_rate_limit.sql`, and `0005_web_push_subscriptions.sql`.

## Server-side variables / secrets

Set these only in Cloudflare Pages project settings; never put values in Git:

- `ACCOUNT_AUTH_ENABLED`: keep `false` until the service is reviewed.
- `KAKAO_REST_API_KEY`: Kakao application's REST API key.
- `KAKAO_CLIENT_SECRET`: Kakao client secret, if enabled in Kakao Developers.
- `SESSION_SECRET`: random secret with at least 32 characters.
- `APP_ORIGIN`: exact HTTPS origin of the deployed Pages site.
- `GUARDIAN_APPROVAL_CODE`: a long random code held by the parent/guardian.
- `ACCOUNT_POLICIES_APPROVED`: keep `false` until the service terms and privacy
  notice have been reviewed and approved by a parent/guardian.
- `TERMS_POLICY_VERSION` and `PRIVACY_POLICY_VERSION`: set only after the
  corresponding final policy documents are published and reviewed.

## Activation order

1. A parent/guardian reviews the service, data collected, and the policy documents.
2. Configure the D1 binding and apply all migrations.
3. Configure Kakao OAuth redirect URI as
   `APP_ORIGIN/api/auth/kakao/callback`.
4. Do not treat the parent-held approval code as identity verification. Before
   any real account is enabled, implement and verify a lawful guardian identity
   and consent process appropriate to the operator, users, and applicable law.
5. Publish and review the service terms and privacy notice; only then set the
   policy approval flag and policy versions.
6. Test two separate accounts, cross-account denial, consent-version handling,
   and session logout in the deployed preview.
7. Set `ACCOUNT_AUTH_ENABLED=true` only after all checks pass.

## API contract

- `GET /api/auth/kakao/start` — begin OAuth with one-time state validation.
- `GET /api/auth/kakao/callback` — exchange the code server-side; never expose
  Kakao access tokens to browser JavaScript.
- `GET /api/me` — report authentication and account-readiness state.
- `POST /api/guardian/approve` — parent-held approval code; server-side only,
  limited to five attempts per user per 15-minute window.
- `POST /api/consents` — versioned required terms/privacy consent.
- `GET/PUT /api/preferences` — account-scoped notification preferences.
- `POST /api/visits` — record one visit per Seoul calendar day and unlock only
  server-calculated characters.
- `GET/PUT /api/collection` — account-scoped collection and selection.
- `POST /api/auth/logout` — clear the HttpOnly session cookie.
- `POST /api/account/delete` — delete the signed-in account and all account-owned
  rows through database foreign-key cascades; Kakao app permissions must also
  be revoked separately in Kakao account settings.

All writes derive the account ID from a signed HttpOnly session. Client-supplied
user IDs are ignored. Data endpoints remain blocked until guardian approval and
both required policy consents are present.

## Web Push subscription API status

The account-scoped subscription API is implemented in this draft branch:

- `POST /api/push/subscriptions` stores the browser endpoint and public
  subscription keys for the signed-in, fully approved account.
- `DELETE /api/push/subscriptions` removes only an endpoint owned by the
  signed-in account.
- Ownership is derived from the signed HttpOnly session; clients cannot submit
  a `user_id`. HTTPS endpoints and subscription-key formats are validated.
- An endpoint already owned by another account is rejected, and subscriptions
  are removed automatically when their account is deleted.

This is subscription registration/storage only. VAPID key management, push
encryption and sending, expired-endpoint cleanup, service-worker/browser
permission UI, and real-device delivery tests remain outstanding. Keep public
account access disabled until guardian/legal review and deployment checks are
complete. Any VAPID private key must be stored only as a Cloudflare secret.
