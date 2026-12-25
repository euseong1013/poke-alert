# AI Studio frontend ↔ Cloudflare Worker API mapping

This document is the implementation contract for the integration branch. It is based on the checked-in AI Studio frontend and the Worker source on `feature/multi-user-foundation`.

## Current mismatch (do not deploy the prototype server)

| AI Studio prototype call | Worker contract | Integration action |
| --- | --- | --- |
| `GET /api/auth/status` | `GET /api/v1/session` | Replace status response mapping; do not keep the prototype's profile shape. |
| `GET /api/auth/url?terms=...` | `GET /auth/kakao/start` | Start OAuth by top-level navigation. Consent must be recorded through the versioned consent API, not trusted from query parameters. |
| `POST /api/auth/logout` | `POST /api/v1/logout` | Map response and clear client user state. |
| `GET /api/news` | `GET /api/v1/announcements` | Convert only verified product/raffle announcements; the Worker does not expose tournament or generic event records. |
| `GET /api/characters` | No Worker route | Ship public character catalogue as static frontend data. Keep user unlock state separate. |
| `POST /api/me/bookmarks` | No Worker route | Add D1-backed, authenticated bookmark table and endpoints before enabling account bookmarks. |
| `PUT /api/me/preferences` | `GET|POST /api/v1/preferences` | Translate the UI fields to the Worker schema; do not silently discard tournaments/quiet-hours. |
| `PUT /api/me/consents` | `GET|POST /api/v1/consents`; `POST /api/v1/consents/notification/withdraw` | Use versioned records. Required terms/privacy and optional notification consent must remain distinct. |
| `DELETE /api/me` | `POST /api/v1/account/delete` | Require explicit `{ "confirm": "DELETE" }` and handle the session cookie expiry. |
| `GET /api/me/notifications` | `GET /api/v1/deliveries` | Map delivery status and official announcement metadata; do not label queued/pending items as sent. |

## Data-model decisions required before enabling UI

1. **Announcement mapping:** Worker kinds are `product` and `raffle`. UI categories such as `tournament`, `store`, and generic `event` must not be fabricated from those records. Keep unsupported sections clearly marked as unavailable or provide a separate verified public source.
2. **Preferences:** Worker currently stores `notifications_enabled`, `product_enabled`, and `raffle_enabled`. The UI also offers tournaments and quiet hours. Add a migration and delivery enforcement before presenting those options as saved settings; otherwise hide/disable them with an honest explanation.
3. **Profile fields:** Worker session currently exposes the authenticated account identity/creation timestamp, not the prototype nickname/profile image. Only show fields actually provided by an approved API contract.
4. **Bookmarks and codex:** The current Worker schema has no bookmark or per-account character-progress tables. Add owner-scoped D1 tables and endpoints before claiming cross-device sync. Local-only visual preferences may remain in localStorage, but must not be described as account-backed.
5. **Consent flow:** The UI must not treat checkbox state or URL query parameters as persisted consent. Submit exact versioned consent data to the Worker and only enable notification delivery after valid optional notification consent is stored.
6. **Kakao:** OAuth login establishes an account/session; it does not prove that KakaoTalk message delivery is supported or enabled. Keep the current verified Web Push delivery path distinct. Do not show “카카오톡 알림 연결 완료” until a supported Kakao message product, user authorization, encrypted per-user token lifecycle, delivery worker, and real-account test are complete.

## Required verification before preview promotion

- Type-check and production build the React app.
- Test unauthenticated and authenticated session states against the Worker.
- Test required terms/privacy consent and optional notification consent, including withdrawal.
- Test logout and account deletion, including cookie expiry.
- Test two independent accounts for bookmark, preference, codex, and delivery isolation after those APIs exist.
- Verify all displayed announcement links remain on approved official hosts.
- Run a real Web Push test separately from any future KakaoTalk messaging test.
- Deploy to a preview hostname only. Production promotion requires a separate explicit review.

## Current status

This mapping is documentation, not a completed adapter. The AI Studio app still calls its Express prototype endpoints, and the Worker does not yet implement all account features displayed by the UI. No deployment or real KakaoTalk message delivery is claimed.
