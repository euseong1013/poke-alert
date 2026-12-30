# POKÉ ALERT 다인용 API 기반

이 폴더는 POKÉ ALERT 다인용 Cloudflare Worker API와 D1 데이터베이스의 기반입니다. 기존 GitHub Pages는 유지하면서, 실제 로그인 운영 시에는 Cloudflare Pages 어댑터를 통해 화면과 API를 같은 사이트에서 제공하도록 준비하고 있습니다.

## 현재 포함된 것

- `GET /auth/kakao/start`: 카카오 OAuth 로그인 시작 (일회용 state 저장)
- `GET /auth/kakao/callback`: state 검증, 인가 코드 교환, 최소 사용자 식별자 조회, 세션 발급
- `GET /api/v1/session`: 현재 로그인 세션 확인
- `GET /api/v1/push/public-key`: 현재 로그인 회원의 필수 동의·알림 동의·알림 설정을 확인한 뒤 Web Push 공개 키 조회 (브라우저 권한 요청 전 서버 사전 확인)
- `POST /api/v1/push/subscriptions`: 알림 동의가 유효한 회원의 브라우저 구독 저장
- `POST /api/v1/push/subscriptions/revoke`: 현재 회원의 브라우저 구독 철회
- `GET /api/v1/preferences`: 내 알림 설정 조회
- `POST /api/v1/preferences`: 내 알림 설정 일부 변경
- `POST /api/v1/logout`: 현재 서비스 세션 종료
- `GET /api/v1/consents`: 내 최신 동의 기록 조회
- `POST /api/v1/consents`: 약관·개인정보 필수 동의 및 선택 알림 동의 기록
- `POST /api/v1/consents/notification/withdraw`: 알림 동의 철회
- `POST /api/v1/account/delete`: 명시적 확인 후 서비스 회원 탈퇴 및 개인 데이터 삭제
- `GET /api/v1/health`: Worker와 D1 연결 확인
- `GET /api/v1/deliveries`: 로그인한 회원 본인의 알림 발송 대기·처리 이력 조회 (계정 간 조회 차단)
- `GET /api/v1/bookmarks`: 최신 필수 동의를 마친 로그인 회원의 공식 공지 북마크 조회
- `GET /api/v1/codex/progress`: 계정별 누적 방문 기록 조회
- `POST /api/v1/codex/visit`: 한국 시간 기준 하루 한 번 방문 기록 저장 (날짜는 서버가 결정)
- `POST /api/v1/bookmarks`: 활성 공식 공지를 본인 계정에 북마크 추가 (`{ "announcement_id": "..." }`)
- `DELETE /api/v1/bookmarks`: 본인 계정의 공지 북마크 삭제 (같은 JSON 본문 사용)
- `GET /api/v1/announcements`: 공개 가능한 카드 상품·추첨 소식 조회
- `GET /api/v1/announcements?kind=product`: 상품만 조회
- `GET /api/v1/announcements?kind=raffle`: 추첨·응모만 조회
- `POST /internal/v1/announcements/sync`: 모니터 전용 비밀값으로 공식 카드 소식을 D1에 upsert (서버 간 요청 전용)
- 동기화 데이터의 출시일·응모 종료일은 실제 달력에 존재하는 `YYYY-MM-DD` 값인지 검증합니다. 공식 대회·이벤트의 `eventDetails`는 일정·장소·참가 방법·참가비 중 공식 상세 페이지에 명시된 문자열만 허용하고, 알 수 없는 키·다른 카테고리의 세부정보·빈 값은 거부합니다. 저장은 `event_details` JSON 텍스트 컬럼에 하며 공개 조회 응답에서는 `event_details` 객체로 반환합니다. 수집기가 필드를 확인하지 못하면 해당 필드는 비워 둡니다. 최대 50개 공지의 회원별 대기열은 단일 `INSERT ... SELECT` 문으로 생성해 D1 배치 문장 수를 제한합니다.
- `POST /internal/v1/push/dispatch`: 알림 동의·계정 설정·활성 구독을 다시 확인한 뒤 발송 대기열을 처리하는 내부 발송 경로 (서버 간 요청 전용)
- 동기화는 정상 모니터 결과를 전체 스냅샷으로 처리합니다. 이번 결과에서 사라진 소식은 비활성화하고, 현재 결과는 다시 upsert하여 오래되거나 조건에서 제외된 소식이 공개 API에 남지 않게 합니다.
- `scripts/sync-announcements.mjs`: `docs/data.json`의 상품·추첨 결과를 API로 전달한 뒤 내부 Web Push 발송 대기열을 최대 20건 처리하며, 비밀값을 전송하기 전에 API 주소가 자격 증명·포트·경로·쿼리·fragment가 없는 HTTPS origin인지 검증
- `scripts/dispatch-push.mjs`와 `.github/workflows/web-push-dispatch.yml`: GitHub Actions에서 15분마다 발송 대기열을 최대 50건 처리하고, `workflow_dispatch`로 수동 실행도 지원
- 모니터가 정상 완료된 경우 개인 카카오 알림은 다인용 DB 동기화 실패와 분리해 계속 실행합니다. 다인용 API 장애가 기존 개인 알림을 막지 않도록 했습니다.
- `migrations/0001_initial.sql`~`0007_codex_visits.sql`, `0009_notification_categories.sql`, `0010_codex_profiles.sql`, `0011_announcement_event_details.sql`: 회원, 세션, 개인 알림 설정, 소식, 발송 기록, 동의 기록, 암호화된 Web Push 구독 및 공식 이벤트 상세 필드
- `wrangler.example.jsonc`: 실제 계정 값이 들어가기 전 설정 예시

## 보안 설계 원칙

- 카카오 로그인만으로 필수 약관·개인정보 동의를 대신하지 않습니다. 최신 약관과 개인정보 처리방침 버전에 모두 동의해야 개인 설정·발송 기록·푸시 구독 등 계정 기능을 이용할 수 있으며, 동의 전에는 세션 상태와 동의 저장 경로만 허용합니다. 필수 동의도 문서 종류별 최신 기록만 인정하며, 같은 시각에 기록된 경우 SQLite `rowid`를 보조 정렬 기준으로 사용해 이전 버전이 다시 유효해지는 것을 막습니다.

- 카카오 액세스 토큰은 사용자 식별 API 호출에만 잠시 사용하고 저장하지 않습니다. 리프레시 토큰도 저장하지 않습니다. OAuth 응답의 액세스 토큰 형식·크기와 숫자형 회원 식별자를 검증합니다.
- 브라우저에는 카카오 토큰을 전달하지 않습니다.
- OAuth state는 무작위 일회용 값이며 해시만 D1에 저장하고 10분 후 만료됩니다. 콜백 state 형식과 인증 코드 길이도 검증합니다. 카카오 토큰 교환 및 사용자 조회 요청은 10초 timeout과 리디렉션 차단을 적용해 인증 코드·클라이언트 비밀값·액세스 토큰이 다른 목적지로 전달되지 않도록 합니다.
- 카카오 인가 코드 교환과 사용자 식별 API 요청은 각각 10초 제한을 두어 외부 API 지연으로 로그인 요청이 무기한 대기하지 않게 합니다.
- 로그인 세션도 원문 대신 SHA-256 해시를 저장하며 7일 후 만료됩니다.
- 세션 쿠키는 Secure, HttpOnly, SameSite=Lax를 사용합니다. Cloudflare Pages에서 화면과 API를 같은 사이트로 제공해 브라우저의 서드파티 쿠키 제한을 피하는 구조를 준비했습니다.
- 브라우저에서 들어오는 POST 요청은 허용된 Origin이 있어야 합니다. 내부 서버 간 동기화·발송 요청은 브라우저 Origin 대신 `INGEST_SECRET` 인증을 사용합니다.
- 모든 JSON POST 본문은 스트림을 읽는 동안 경로별 바이트 상한을 적용합니다. 상한을 넘으면 본문을 즉시 취소하고 JSON 파싱·DB 변경 전에 `413 payload_too_large`를 반환합니다. 내부 공지 동기화 32 KiB, 발송 실행 1 KiB, 회원 설정 2 KiB, 동의 512 B, 회원 탈퇴 256 B, Web Push 구독 4 KiB, 구독 철회 2.3 KiB로 제한하며 각 경로의 초과 요청을 자동 테스트합니다.
- 허용된 웹사이트 Origin만 CORS에 등록하고, 세션 쿠키를 사용하는 브라우저 요청에는 자격 증명 허용 헤더를 함께 반환합니다. `ALLOWED_ORIGINS`가 비어 있거나 누락되면 브라우저 Origin을 모두 거부하는 fail-closed 방식입니다.
- 회원별 발송 기록은 `UNIQUE(user_id, announcement_id)`로 중복 발송을 막습니다. 북마크도 `(user_id, announcement_id)` 복합 기본 키와 사용자별 조회 인덱스를 사용하며, API는 세션에서 확인한 사용자 ID만 사용합니다.
- Web Push 구독은 알림 동의와 알림 설정이 활성화된 회원만 등록할 수 있습니다. 구독 endpoint는 해시로 색인하고, 실제 endpoint 및 브라우저 키 정보는 계정·endpoint에 묶인 AES-GCM 인증 암호화로 저장하며 키 버전도 기록합니다. 암호화 키는 `PUSH_ENCRYPTION_KEY` Secret으로만 설정하고 `PUSH_ENCRYPTION_KEY_VERSION`으로 버전을 기록하며, 허용된 주요 브라우저 푸시 서비스 호스트만 등록됩니다. AES-GCM 추가 인증 데이터에 회원 ID·endpoint 해시·키 버전을 묶어 다른 계정이나 구독 레코드로 암호문을 옮겨도 검증에 실패하도록 했습니다. 계정별 활성 기기 구독은 최대 10개로 제한하며, D1의 조건부 INSERT에서 검사해 동시 등록 요청으로 제한을 넘기지 않도록 합니다. 이미 등록된 같은 기기의 갱신은 기기 수 제한에 걸리지 않습니다.
- 알림 동의를 거절·철회하거나 전체 알림을 끄면 해당 계정의 기존 Web Push 구독도 즉시 폐기 처리됩니다. 계정 삭제 시 외래 키 cascade로 구독 기록도 삭제됩니다.
- `docs/push-client.js`는 서버 동의 사전 확인 함수 `preparePushNotifications()`와 브라우저 권한 요청 함수 `enablePushNotifications()`를 분리합니다. 사전 확인이 끝난 뒤 별도의 사용자 클릭으로만 브라우저 권한을 요청하며, 페이지 로드 시 자동 요청하지 않습니다. 새 사전 확인이 이전 요청을 대체하도록 세대 번호를 검증하고, 로그아웃·동의 변경 시 `clearPreparedPushNotifications()`로 준비된 권한 단계를 무효화할 수 있습니다. 로그아웃, 계정 탈퇴, 알림 동의 철회·거절, 전체 알림 끄기 및 브라우저 구독 해제 동작은 이 무효화를 자동 호출합니다. 구독 저장·철회 API 요청에는 15초 제한과 리디렉션 차단을 적용합니다. 기존 브라우저 구독의 `applicationServerKey`가 서버의 최신 VAPID 공개 키와 다르면, 서버 구독 기록을 먼저 철회하고 로컬 구독을 해제한 뒤 새 키로 재구독합니다. 서버 철회가 실패하면 기존 로컬 구독을 유지해 복구 가능한 상태로 남깁니다.
- `docs/push-sw.js`는 알림 표시와 공식 포켓몬 사이트 링크 검증을 담당합니다. 아직 기존 화면에서 로드하거나 등록하지 않았습니다.
- Web Push 공급자 요청은 endpoint 호스트 allowlist와 10초 timeout을 적용하며, 공급자 응답의 리디렉션은 따라가지 않고 실패·재시도 처리합니다. 사용자 제공 endpoint가 허용된 호스트에서 외부 주소로 이동시키는 경우에도 요청 본문이 다른 목적지로 전달되지 않도록 합니다.
- Web Push 발송은 정상 모니터 동기화 뒤 내부 dispatch 경로에서 실행되며, 별도 GitHub Actions가 15분마다 재시도 대기열을 처리합니다. 로그인 UI·구독 UI는 아직 운영 화면에 연결하지 않았으며, VAPID 및 암호화 비밀값이 설정되지 않으면 발송은 실패 폐쇄 방식으로 재시도 대기 상태에 남습니다.
- 정상 모니터 스냅샷을 동기화할 때 활성 회원 중 알림 수신을 켜고 최신 알림 동의가 유효한 계정에만 발송 대기 항목을 생성합니다. 상품·추첨 설정도 각각 적용하며, 중복 항목은 DB 고유 제약으로 차단합니다. 모니터 결과에서 사라진 소식의 미발송 항목은 `skipped` 처리합니다. 회원이 알림을 끄거나 동의를 철회해도 해당 회원의 미발송 대기 항목은 즉시 `skipped` 처리합니다.
- 회원 탈퇴는 로그인 세션과 명시적 `DELETE` 확인을 요구하며, 사용자 행 삭제 시 외래 키 `ON DELETE CASCADE`로 세션·개인 설정·동의 기록·발송 기록·서버 푸시 구독·북마크·도감 방문 기록을 함께 정리합니다. 계정 화면은 탈퇴 API 호출 전에 현재 브라우저의 푸시 구독을 서버에서 철회하고 로컬에서도 해제합니다. 이 단계가 실패하면 탈퇴 API를 호출하지 않아 브라우저 구독이 남은 채 탈퇴가 완료된 것으로 표시하지 않습니다.
- 약관과 개인정보 필수 동의는 각각 `TERMS_VERSION`, `PRIVACY_VERSION`에 설정된 버전으로 기록합니다. 알림 동의는 선택 사항이며, `NOTIFICATION_VERSION`과 일치하는 최신 유효 동의가 있어야 구독 등록·발송 대기열 생성·실제 발송이 가능합니다. 알림 동의 문서 버전이 바뀌면 이전 버전의 동의만으로는 새 알림을 보내지 않으며, 이용자가 새 버전에 다시 동의해야 합니다. 최신 알림 동의는 `accepted_at`과 SQLite `rowid`를 함께 정렬해 단 하나의 마지막 기록으로 판정합니다. 같은 밀리초에 동의 기록이 연속 저장되어도 이전 문서 버전이 최신 동의로 오인되지 않도록 API·대기열·실제 발송 경로에서 같은 규칙을 사용합니다. 동의하지 않으면 기존 알림 동의도 철회하고 대기 중인 발송을 취소합니다. 별도 알림 동의 철회 API도 제공합니다.
- 동의 API는 동의 사실과 버전만 기록하며, 실제 약관·개인정보 처리방침 문서의 법적 적합성 검토를 대체하지 않습니다.
- 카카오 액세스 토큰은 사용자 식별 직후 폐기하므로 이 API가 카카오 계정 연결 해제까지 대신 수행하지는 않습니다. 카카오 연결 해제는 별도 재인증·공식 unlink 흐름이 구현되기 전까지 사용자가 카카오 계정 설정에서 직접 관리해야 합니다.
- 실제 카카오 로그인 및 발송은 운영 환경 설정 전까지 제공하지 않습니다. 모니터 동기화는 `INGEST_SECRET` Worker Secret과 GitHub Actions의 `POKE_ALERT_INGEST_SECRET`가 일치하고, `POKE_ALERT_API_URL`이 설정된 경우에만 실행됩니다. 비밀값은 저장소에 커밋하지 않습니다.

## Web Push 발송 암호화 및 큐 처리

- `src/web-push.js`는 RFC 8291 방식의 P-256 ECDH + HKDF + AES-128-GCM payload 암호화와 RFC 8292 VAPID ES256 JWT 인증을 구현합니다. 푸시 공급자 요청은 10초 제한을 적용해 외부 서비스 지연으로 발송 작업이 무기한 대기하지 않게 합니다.
- 구독 endpoint는 승인된 브라우저 푸시 서비스 호스트만 허용합니다.
- 2xx는 성공, 404/410은 만료 구독, 429/5xx는 재시도, 그 밖의 4xx는 영구 실패로 분류합니다. 공급자 응답 본문이나 구독 endpoint는 로그·API 응답으로 노출하지 않습니다.
- `src/push-delivery.js`는 D1에서 대기 항목을 원자적으로 claim하고, 각 기기 발송 직전에 계정 상태·상품/추첨 설정·최신 알림 동의·해당 기기의 활성 구독을 다시 확인합니다. 발송 대기 중 동의 철회나 설정 변경이 감지되면 해당 발송을 건너뜁니다. 구독 endpoint 및 키는 AES-GCM으로 복호화해 발송 모듈에만 전달합니다.
- `VAPID_PRIVATE_KEY`와 `PUSH_ENCRYPTION_KEY`는 Worker Secret으로만 관리해야 합니다. `VAPID_SUBJECT`에는 운영자 연락처를 `mailto:` 또는 HTTPS URL로 설정합니다. VAPID 공개 키만 브라우저 설정에 노출합니다.
- 2xx 성공, 404/410 만료 구독 폐기, 429/5xx 재시도, 그 밖의 4xx 실패로 분류합니다. 재시도는 최대 5회이며 지수형 대기 시간을 사용합니다. 10분 넘게 `sending`에 남은 작업은 다음 실행에서 복구합니다. 전송 완료 후 상태 저장 전에 Worker가 종료되면 중복 전송 가능성이 있는 at-least-once 방식이며, 서비스 워커의 안정적인 알림 tag로 중복 배너를 줄입니다.
- `npm run test:web-push`와 `npm run test:api`는 RFC 8291 암호화 형식, VAPID JWT, 큐 claim, 동의 재검증, 재시도·만료 구독 정리를 검사합니다. `npm run test:push-dispatch`는 15분 예약 실행 스크립트의 HTTPS 목적지 검증, 비밀값 누락 시 no-op, 요청 형식 및 오류 처리를 검사합니다.

## Cloudflare Pages 보안 헤더

`docs/_headers`는 Cloudflare Pages 배포 시 적용할 기본 브라우저 보안 헤더를 설정합니다.

- MIME 타입 추측 방지(`X-Content-Type-Options: nosniff`)
- 외부 사이트로 전달되는 참조 정보 최소화(`Referrer-Policy`)
- 페이지의 iframe 삽입 차단(`X-Frame-Options: DENY`)
- 카메라·마이크·위치 권한의 기본 차단(`Permissions-Policy`)
- API와 OAuth 응답 캐시 방지, 서비스 워커 파일 재검증

이 파일은 Cloudflare Pages용이며 GitHub Pages 운영 화면에는 적용되지 않습니다. CSP와 HSTS는 현재 인라인 스크립트·스타일 및 실제 도메인 배포 구성을 먼저 점검한 뒤 별도 적용합니다. 설정 회귀 테스트는 `npm run test:pages-config`에서 실행합니다.

## 같은 사이트 배포 구조 (Cloudflare Pages 준비)

GitHub Pages와 별도 도메인의 Worker API를 바로 연결하면 브라우저의 서드파티 쿠키 제한으로 로그인 세션이 차단될 수 있습니다. 이를 피하기 위해 Cloudflare Pages에서 정적 화면과 API를 같은 사이트로 제공하는 배포 어댑터를 준비했습니다.

- `functions/[[path]].js`는 `/api/*` 및 `/auth/*` 요청을 기존 Worker API 코드로 전달합니다.
- `docs/_routes.json`은 `/api/*`, `/auth/*`, `/internal/*` 경로만 Pages Functions로 전달하고 나머지 정적 파일은 그대로 제공합니다. 내부 공지 동기화·푸시 발송 경로도 Pages 어댑터를 거쳐야 하므로 `/internal/*`를 포함합니다.
- `wrangler.pages.example.jsonc`는 Pages 빌드 출력 폴더(`docs`)와 D1 바인딩 예시입니다.
- Pages 배포 시 실제 Pages 주소로 `ALLOWED_ORIGINS`와 `FRONTEND_URL`을 설정하고, 카카오 개발자 콘솔의 Redirect URI를 `https://실제-Pages-주소/auth/kakao/callback`으로 등록해야 합니다.
- `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET`, `INGEST_SECRET`, `PUSH_ENCRYPTION_KEY`는 Pages 환경의 비밀값으로 설정하며 저장소에 커밋하지 않습니다. `VAPID_PUBLIC_KEY`는 공개 설정값이며, 이미 구현된 Web Push 발송 시 사용하는 `VAPID_PRIVATE_KEY`는 별도 Secret으로만 관리합니다.
- D1 데이터베이스 ID와 실제 약관·개인정보 문서 검토가 끝나기 전에는 배포하지 않습니다.
- 운영 준비가 승인되면 예시 파일을 저장소 루트의 `wrangler.jsonc`로 복사하고 실제 D1 ID를 설정합니다. 그 뒤 보호자와 함께 `npx wrangler d1 migrations apply poke-alert-db --remote`로 마이그레이션을 적용하고, Pages 프로젝트의 빌드 출력 폴더를 `docs`로 지정합니다. 이 단계는 실제 Cloudflare 계정에 변경을 가하므로 현재 자동으로 실행하지 않습니다.

현재 GitHub Pages 운영 화면은 그대로 유지됩니다. Cloudflare Pages 프로젝트 생성, 계정 연결, 실제 도메인 설정 및 배포는 보호자와 함께 계정 조건을 확인한 뒤 진행해야 합니다.

도감 방문 기록은 계정별 날짜 집합으로 저장합니다. 서버가 `Asia/Seoul` 기준 날짜를 생성하고 `(user_id, visit_date)` 고유 키로 하루 중복 기록을 막습니다. 클라이언트가 과거·미래 날짜나 다른 계정 ID를 지정할 수 없습니다. 화면은 기존 캐릭터 메타데이터의 `requiredVisits` 기준으로 해금 상태를 계산하며, 별도 유료 보상이나 거래 가능한 아이템은 제공하지 않습니다.

## 다음 구현 단계

1. 카카오 연결 해제의 별도 재인증·공식 unlink 절차 검토
2. 실제 약관·개인정보 처리방침 문서 작성 및 보호자·전문가 검토
3. Cloudflare Pages same-site 쿠키 동작을 실제 브라우저에서 검증
4. 보호자와 테스트용 Cloudflare 계정·D1을 준비하고 전체 마이그레이션을 별도 테스트 DB에 적용
5. 테스트 환경에서만 `POKE_ALERT_API_URL` 및 `POKE_ALERT_INGEST_SECRET`를 설정하고 모니터 결과 동기화 검증
6. Web Push 브라우저 구독 화면 연결 및 권한 안내 설계 (사용자가 직접 누른 경우에만 권한 요청)
7. 운영 로그·보유 기간·백업·삭제·장애 대응 및 요청 제한 정책 검토
8. 실제 브라우저 통합 테스트, 부하 테스트 및 외부 보안 검토

Web Push 발송 작업자, 만료 구독 정리, 재시도·실패 복구 로직과 관련 자동 테스트는 개발 브랜치에 이미 구현되어 있습니다. 실제 키와 구독을 이용한 운영 검증은 테스트 환경과 보호자 승인 전까지 진행하지 않습니다.


- `docs/account-client.js`는 브라우저에서 같은 출처의 계정 API를 호출하는 얇은 클라이언트입니다. 계정 API 요청은 15초 제한을 적용하고, 시간 초과 시 호출자가 오류를 처리할 수 있도록 중단합니다. 세션·설정·동의·회원별 발송 기록 조회, 알림 설정 변경, 동의 철회, 로그아웃, 회원 탈퇴 요청을 제공하며 발송 기록 조회 범위는 1~50건으로 제한합니다. 세션 쿠키만 `credentials: same-origin`으로 사용합니다. 카카오 토큰이나 세션 값을 localStorage/sessionStorage에 저장하지 않습니다.
- 이 모듈은 API 호출과 입력 검증까지만 담당하며 현재 GitHub Pages 화면에서는 아직 불러오지 않습니다. 로그인 UI를 현재 운영 사이트에 연결하면 별도 사이트 쿠키 문제가 생기므로 Cloudflare Pages 같은 사이트 배포 검증이 끝난 뒤에 연결합니다.

## 테스트

- `npm run test:account`: 브라우저 계정 API 클라이언트의 same-origin 쿠키, 요청 검증, 동의, 로그아웃 및 탈퇴 호출을 검사합니다.
- `npm run test:push-sw`: Web Push 서비스 워커가 공식 포켓몬 HTTPS 주소만 열고, 비공식 링크와 잘못된 알림 데이터를 안전하게 처리하는지 검사합니다.
- `npm run test:push-client`: 서버의 로그인·동의 사전 확인이 성공하기 전에는 브라우저 알림 권한을 요청하지 않고, 사전 확인 뒤 별도의 사용자 동작에서만 권한을 요청하는지 검사합니다. 재확인 실패 시 이전 사전 확인 결과가 재사용되지 않는지도 검사합니다.
- `npm run test:announcement-sync`: 상품·응모 배열이 누락된 불완전한 모니터 결과가 기존 공지를 비활성화하지 못하도록 검사합니다.
- `npm run test:api`: API의 D1 연결 오류, 공식 도메인 필터, 잘못된 분류, 조회 개수 제한, 허용·차단 Origin, credentialed CORS preflight 응답, HTTP 메서드를 검사합니다.
- API 단위 테스트 및 D1 스키마 검증을 CI에서 실행 (계정 탈퇴 및 Web Push 구독 암호화·철회 테스트 포함)
- SQLite에서 전체 D1 마이그레이션, 계정 삭제 cascade, 회원별 발송 기록 인덱스 및 쿼리 실행 계획 검증
- GitHub Actions의 `multi-user-api-tests`가 이 브랜치의 API 변경을 검사합니다.

## 약관·개인정보 처리방침 초안

- `docs/TERMS_DRAFT.md`: 서비스 이용약관 초안
- `docs/PRIVACY_DRAFT.md`: 개인정보 처리방침 초안
- 두 문서는 코드에 구현된 데이터 항목과 동작을 바탕으로 작성한 **검토용 초안**입니다. 운영자 정보, 연락처, 실제 로그·백업 보유 기간, 외부 처리업체의 국외 이전 여부, 미성년자 법정대리인 동의 방식 등을 확인해야 합니다.
- 보호자 및 필요한 전문가의 검토와 실제 운영 환경 확인이 끝나기 전에는 이 문서를 최종 약관으로 게시하거나 회원 동의를 받지 않습니다. 따라서 회원가입 기능도 아직 운영 화면에서 활성화하지 않습니다.

## 중요한 카카오톡 메시지 API 제한

카카오 공식 문서에 따르면 카카오톡 메시지 API는 같은 서비스 사용자 사이의 상호작용 메시지 또는 사용자 본인에게 보내는 메시지를 지원합니다. 서비스가 여러 가입자에게 자동으로 일방 알림을 보내는 용도로는 제공되지 않습니다. 친구에게 보내는 기능도 별도 권한 심사와 사용자 동의, 친구 선택 과정이 필요합니다.

따라서 POKÉ ALERT의 공개 알림 기능을 카카오톡 메시지 API만으로 구현한다고 가정하지 않습니다. 실제 서비스 알림은 브라우저 Web Push를 기본 대안으로 검토하고, 카카오 알림톡은 보호자와 함께 사업자·공식 발송 대행사·이용 조건을 확인한 뒤에만 별도 검토합니다. 현재 코드는 이 제한을 우회하는 발송을 구현하지 않습니다.

## 계정 설정 전 로컬 확인

Cloudflare 계정이나 실제 앱 비밀값 없이도 SQL 마이그레이션과 Worker 코드를 검토할 수 있습니다. 배포와 실제 카카오 OAuth 연결은 보호자가 계정 및 서비스 약관을 확인한 뒤 진행합니다.

Cloudflare Pages 배포 예시는 저장소 루트의 `wrangler.pages.example.jsonc`입니다. 실제 계정 설정 전에는 이 파일을 `wrangler.jsonc`로 복사하지 말고, 보호자와 함께 Pages 및 D1 설정을 확인해야 합니다. 비밀값은 저장소나 채팅에 넣지 말고 Cloudflare Secret으로 등록해야 합니다.
