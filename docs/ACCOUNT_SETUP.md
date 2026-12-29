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
  then `0003_guardian_account_gate.sql`, `0004_guardian_approval_rate_limit.sql`, `0005_web_push_subscriptions.sql`, and `0006_push_delivery_ledger.sql`.

## Server-side variables / secrets

Set these only in Cloudflare Pages project settings; never put values in Git:

- `ACCOUNT_AUTH_ENABLED`: keep `false` until the service is reviewed. The API also refuses Kakao OAuth unless `ACCOUNT_POLICIES_APPROVED=true` and both policy-version variables are present, so enabling this flag alone cannot start collecting account identities.
- `KAKAO_REST_API_KEY`: Kakao application's REST API key.
- `KAKAO_CLIENT_SECRET`: Kakao client secret, if enabled in Kakao Developers.
- `SESSION_SECRET`: random secret with at least 32 characters.
- `APP_ORIGIN`: exact HTTPS origin of the deployed Pages site.
- `GUARDIAN_APPROVAL_CODE`: a long random code held by the parent/guardian.
- `ACCOUNT_POLICIES_APPROVED`: keep `false` until the service terms and privacy
  notice have been reviewed and approved by a parent/guardian.
- `TERMS_POLICY_VERSION` and `PRIVACY_POLICY_VERSION`: set only after the
  corresponding final policy documents are published and reviewed.
- `VAPID_PUBLIC_KEY`: base64url-encoded uncompressed P-256 public key.
- `VAPID_PRIVATE_KEY`: base64url-encoded 32-byte P-256 private scalar; store as a
  Cloudflare secret and never commit it.
- `VAPID_SUBJECT`: a monitored `mailto:` contact or HTTPS contact URL.
- `PUSH_DISPATCH_SECRET`: random secret of at least 32 characters; store only
  as a Cloudflare secret and in the trusted dispatching workflow's secret store.
- GitHub Actions secret `PUSH_API_ORIGIN`: the Cloudflare Pages HTTPS origin.
- GitHub Actions secret `PUSH_DISPATCH_SECRET`: the same dispatch secret as Cloudflare.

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
- `GET /api/push/public-key` — return the public VAPID key for browser subscription.
- `POST/DELETE /api/push/subscriptions` — register or remove the current account's device endpoint.
- `POST /api/push/dispatch` — server-secret-protected dispatch for a selected alert category.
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

The draft now includes:
- VAPID ES256 authorization and RFC 8291 `aes128gcm` payload encryption.
- `POST /api/push/dispatch`, protected by a server-only bearer secret. It accepts
  `kind` (`product`, `raffle`, `tournament`, or `official_event`), a short
  title/body, and an optional same-origin URL; it sends only to accounts whose
  matching notification preference is enabled.
- Expired push endpoints (HTTP 404/410) are removed automatically. Push
  endpoints are restricted to known browser push provider hostnames.

This is a tested code path, not proof of delivery to a real browser. The
service-worker registration/permission UI and monitor workflow bridge are
implemented. Cloudflare secret configuration, D1 migration application, and
real-device delivery tests remain outstanding. Keep public account access disabled until
guardian/legal review and deployment checks are complete.

## Protected push dispatch contract

A trusted server-side workflow can call `POST /api/push/dispatch` with
`Authorization: Bearer <PUSH_DISPATCH_SECRET>`. Never expose this secret to
browser JavaScript or commit it. Example JSON:

```json
{
  "eventId": "new|https://pokemonkorea.co.kr/news/example|",
  "kind": "product",
  "title": "새 카드 상품 소식",
  "body": "공식 홈페이지에 새 소식이 등록됐어요.",
  "url": "https://your-pages-origin.example/"
}
```

The endpoint is server-to-server only and accepts same-origin destination URLs.
It processes at most 500 matching subscriptions per request. The GitHub Actions monitor workflow invokes `push-send.mjs` before the Kakao sender
for newly detected or changed card products, card raffles, card-game tournaments,
and official-event news. The monitor classifies card-game tournament titles before
checking release keywords, so a title such as a release-celebration tournament is
not mistakenly displayed as a new product. Non-card raffle notices remain excluded
from the official-event category. The bridge safely skips when its GitHub Actions
secrets are absent. Classification is based on the official site's news category
and title keywords; it does not yet extract verified event schedules, venues,
registration windows, or fees from detail pages.

A D1 delivery ledger records a per-event, per-device result so already
successful deliveries are skipped on subsequent monitor runs. Failed and
stale in-progress deliveries can be retried. This is a tested code path, not
proof of delivery to a real browser; Cloudflare secrets, D1 migrations, and
real-device delivery tests remain outstanding.

## Deployment safety checklist (operator + parent/guardian)

Before connecting production data, verify the Pages project is the intended
preview project and that its production branch is the reviewed feature branch.
A successful Pages build only proves that static assets and Functions bundle;
it does not prove that the API can reach D1 or that OAuth / push delivery works.

### D1 binding and migration verification

1. In the Cloudflare Pages project, open **Settings → Functions → D1 database
   bindings** and add the binding name `DB` for the intended test database.
2. Confirm the binding is present for the environment being tested (Preview
   and Production are separate environments). Do not attach a personal or
   unrelated database.
3. From a trusted local terminal with Wrangler authenticated to the correct
   Cloudflare account, inspect migration status before applying anything:
   `npx wrangler d1 migrations list poke-alert-test-db --remote`.
4. Review the migration files in this repository and the target database name
   before applying them. Apply only to the test database first:
   `npx wrangler d1 migrations apply poke-alert-test-db --remote`.
5. Re-run the migration list and verify all six migrations are recorded. Do not
   use `--remote` against a production database until the parent/operator has
   explicitly approved the target and a backup/restore plan exists.

The migration command is intentionally documented, not executed by this
repository workflow. A repository preview build cannot apply D1 migrations.

### Safe preview verification

- Keep `ACCOUNT_AUTH_ENABLED=false` and
  `ACCOUNT_POLICIES_APPROVED=false` in both Preview and Production.
- Do not add Kakao, session, VAPID, or dispatch secrets until the operator has
  verified the project, origin, and secret ownership with a parent/guardian.
- With login disabled, check that the homepage and public news JSON load and
  that account endpoints report a disabled/not-ready state.
- After a parent-approved legal and privacy review, test using two controlled
  test accounts. Confirm account A cannot read, change, or delete account B's
  preferences, collection, consent, or push subscriptions.
- Test push delivery only with a device/account owned by the operator and
  remove the test subscription afterward.
- Keep the pull request in draft until the above checks and all automated
  checks are complete. Do not merge or announce a public launch based only on
  a green preview build.

### Rollback

If a preview behaves unexpectedly, disable the Pages deployment or restore the
previous known-good deployment from Cloudflare Pages deployment history. Keep
account authentication and policy approval disabled while investigating.
If any real account data has been collected, do not simply delete the database:
first follow the reviewed incident, retention, and user-notification process.


## Structured event details

For tournament and official-event news, the monitor now reads the already-fetched
official detail page and stores only explicitly labeled values when present:
`eventDate`, `venue`, `registration`, and `fee`. Missing or unrecognized
values are omitted; the monitor does not infer a date, venue, registration
window, or fee from a title or neighboring article. The source URL remains the
authoritative reference. This parser is intentionally conservative and may
leave fields blank when the official page uses a different layout.
