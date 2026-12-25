# AI Studio → POKÉ ALERT integration audit

Status: compatibility audit only. This document does not claim that the AI Studio frontend is deployed or that Kakao message delivery is enabled.

## Repositories inspected

- Frontend prototype: `euseong1013/poke-alert-ai-studio` (default branch `main`)
- Service/API foundation: `euseong1013/poke-alert` (branch `feature/multi-user-foundation`)
- Integration work branch: `integration/ai-studio-d1-adapter`

## Confirmed frontend structure

The AI Studio app is a React + TypeScript application. Its main shell is `src/App.tsx`; it contains the five tabs (home, products, events, codex, settings), responsive desktop/mobile navigation, theme switching, onboarding, character selection, and bookmark UI. The UI can be retained as the presentation layer.

The prototype server in `server.ts` is an Express application. It currently exposes routes including:

- `GET /api/news`
- `GET /api/characters`
- `GET /api/auth/status`
- `GET /api/auth/url`
- `GET /auth/callback`
- `POST /api/auth/logout`
- `GET /api/me`
- `PUT /api/me/preferences`
- `PUT /api/me/consents`
- `POST /api/me/bookmarks`
- `GET /api/me/notifications`
- `GET /api/me/characters`
- `DELETE /api/me`

## Production API compatibility

The existing Cloudflare Worker uses a different API contract:

- `GET /auth/kakao/start` and `GET /auth/kakao/callback`
- `GET /api/v1/session`
- `GET|POST /api/v1/preferences`
- `POST /api/v1/logout`
- `GET|POST /api/v1/consents`
- `POST /api/v1/consents/notification/withdraw`
- `POST /api/v1/account/delete`
- `GET /api/v1/announcements`
- `GET /api/v1/deliveries`
- Web Push subscription endpoints under `/api/v1/push/*`

The AI Studio frontend must not be pointed at the Worker until its client calls and response types are adapted. The routes are not interchangeable.

## Blocking issues before production integration

1. **Prototype persistence is not production-safe.** `server/store.ts` writes account data to `.data/poke_alert_users.json`. That local filesystem is not a durable multi-instance Cloudflare storage layer.
2. **Prototype OAuth state and sessions are process memory.** `server/oauthHelpers.ts` stores pending OAuth states and sessions in global in-memory Maps. This is not suitable for a horizontally scaled serverless deployment.
3. **The prototype and Worker have different consent schemas and preference names.** The frontend currently models product, raffle, tournament, and quiet-hours preferences; the Worker schema has notification/product/raffle preferences and versioned consent records. This needs an explicit product decision and migration, not silent data dropping.
4. **The prototype includes bookmarks, character unlocks, and notification history.** The current Worker API does not expose all of those resources. They need D1 tables and authenticated, user-scoped endpoints before the matching UI can be considered fully integrated.
5. **Kakao login is not the same as Kakao message delivery.** OAuth identity/session support does not by itself prove that the service can send a notification to each user's KakaoTalk. A supported Kakao message API, required consent/scopes, token lifecycle, per-user encrypted token storage, delivery queue, retry handling, and real-account verification must be established separately.
6. **No real Kakao credentials or tokens belong in source control.** Configuration must remain in Cloudflare secrets. Do not paste credentials into chat or commit them.

## Safe integration sequence

1. Keep the React UI as the target frontend and remove dependence on the prototype Express server for production.
2. Add a typed frontend API client for the Worker contract, with credentials included only for same-origin authenticated requests.
3. Extend D1 migrations and Worker endpoints for the required profile/bookmark/character/history data, always scoped to the authenticated user.
4. Replace prototype-only localStorage identity/progress assumptions with account-backed state where cross-device persistence is promised. Keep harmless UI preferences local if desired.
5. Add automated API, migration, browser, and account-isolation tests.
6. Deploy only to a preview environment first. Verify signup/login, consent withdrawal, account deletion, two-account isolation, and notification delivery before production promotion.
7. Implement KakaoTalk message delivery only after confirming the currently supported Kakao API product and the required user consent. Until then, do not label Kakao notifications as connected or working.

## Verification boundary

This audit is based on repository source inspection. It does not assert that any production deployment, Kakao OAuth approval, or KakaoTalk message send has succeeded.
