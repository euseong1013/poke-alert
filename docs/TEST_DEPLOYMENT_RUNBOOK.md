# POKÉ ALERT 테스트 배포 실행표

이 문서는 공개 운영 배포가 아니라 보호자와 함께 진행하는 **테스트 환경 전용** 절차입니다.
현재 코드 검증이 통과했더라도 실제 로그인·D1·푸시 동작은 배포 전까지 검증된 것이 아닙니다.

## 0. 시작 전 안전 확인

- 보호자가 Cloudflare 계정 소유자/관리자로 직접 로그인하고 각 변경을 확인합니다.
- 운영 도메인·운영 DB·운영 Worker는 선택하지 않습니다. 테스트 프로젝트만 사용합니다.
- OAuth 비밀값, Worker Secret, GitHub Actions Secret은 채팅·이슈·PR·코드에 붙여 넣지 않습니다.
- 테스트 계정에는 실제 개인정보를 최소한으로 사용합니다. 미성년자 계정의 공개 서비스 전환은 보호자 검토와 적절한 동의 절차가 끝나기 전까지 보류합니다.
- 이 실행표의 모든 항목은 테스트 도메인에서만 진행합니다. 실제 메시지/푸시 발송은 별도 승인 전에는 하지 않습니다.

## 0-A. PR 브랜치 동기화 기록

- PR #39는 PR #38의 최신 계정 선택·알림 기록 변경을 포함하도록 병합 커밋으로 동기화했습니다.
- 동기화 커밋: `828d26970b746eda570c2440b0a782cbcd498d8a`
- 이 작업은 기능 브랜치의 Git 이력만 정리했으며, PR #39를 병합하거나 Cloudflare·D1 환경을 변경하지 않았습니다.
- 동기화 이후 자동 검증을 다시 실행하고, 새 커밋의 결과를 확인한 뒤 다음 단계로 진행합니다.

## 1. 테스트 코드와 Pages 빌드

1. 저장소 `euseong1013/poke-alert`의 PR #39 브랜치 `feature/official-event-ingestion`을 확인합니다.
2. PR #39가 Draft 상태인 동안에는 운영 브랜치에 병합하지 않습니다.
3. Cloudflare Pages 테스트 프로젝트의 연결 저장소·브랜치가 승인된 테스트 브랜치인지 확인합니다.
4. Pages 설정은 저장소 루트, 빌드 명령 `npm run build`, 출력 디렉터리 `docs`인지 확인합니다.
5. 미리보기 주소가 테스트 도메인인지, `functions/[[path]].js` Pages Function이 포함되는지 확인합니다.

> **브랜치 미리보기의 로그인/API 주의:** 현재 `wrangler.jsonc`의 `ALLOWED_ORIGINS`, `FRONTEND_URL`, `KAKAO_REDIRECT_URI`는 기본 테스트 주소 `https://poke-alert-test.pages.dev`에 맞춰져 있습니다. Cloudflare가 만든 브랜치 별칭 `https://feature-official-event-inges.poke-alert-test.pages.dev`는 별도 출처이므로, 기본 변수 그대로라면 화면 배포 성공만으로 계정 API·OAuth까지 정상이라고 볼 수 없습니다. 브랜치 미리보기에서 계정 기능을 시험하려면 보호자가 해당 Preview 환경의 허용 Origin·프론트엔드 URL·카카오 Redirect URI를 그 미리보기 주소에 맞게 별도로 대조·설정해야 합니다. 그 설정을 하지 않았다면 계정/OAuth 검증은 기본 테스트 주소에서만 진행하고, 미리보기 주소에서는 공개 화면 확인까지만 합니다.

> **새 홈페이지 표시 확인:** 현재 저장소의 `docs/index.html`은 Vite 빌드 산출물과 별개인 기존 정적 파일입니다. 새 React 홈페이지는 `npm run build`가 실행되어 `docs/index.html`과 `docs/assets/`를 생성해야 표시됩니다. 따라서 빌드 명령이 비어 있는 Pages 설정이나 GitHub Pages의 기존 정적 파일 화면만 보고 새 홈페이지 통합이 완료됐다고 판단하지 않습니다. Cloudflare Pages의 빌드 명령 `npm run build`, 출력 디렉터리 `docs`를 확인한 뒤 테스트 도메인에서 실제 화면을 확인합니다.
6. 배포 후 첫 확인은 공개 홈 화면과 정적 데이터 로드만 진행합니다. 로그인·푸시 권한은 아직 요청하지 않습니다.

## 2. 테스트 D1 데이터베이스

테스트 프로젝트의 D1 바인딩 이름은 `DB`여야 하며, 대상은 테스트 데이터베이스인지 보호자가 이름과 ID를 대조합니다.

마이그레이션은 아래 순서로 검토합니다.

1. `0001_initial.sql`
2. `0002_oauth_states.sql`
3. `0003_drop_unused_oauth_tokens.sql`
4. `0004_push_subscriptions.sql`
5. `0005_delivery_history_index.sql`
6. `0006_bookmarks.sql`
7. `0007_codex_visits.sql`
8. `0009_notification_categories.sql`
9. `0010_codex_profiles.sql`
10. `0011_announcement_event_details.sql`

**주의:** `0008_codex_profiles.sql`은 이전 PR #35의 중복 구현입니다. 현재 통합 경로는 PR #38의 `0010_codex_profiles.sql`을 사용하므로 0008을 추가 적용하지 않습니다. 번호가 연속되지 않는 것은 의도된 상태입니다.

- 적용 전 테스트 DB가 맞는지 두 사람이 함께 확인합니다.
- 운영 DB에는 이 마이그레이션을 적용하지 않습니다.
- 적용 뒤 `python3 workers/api/test/schema.test.py`의 스키마·계정 분리 검증 결과와 실제 테스트 DB의 테이블/컬럼을 대조합니다.
- 실패하거나 대상이 불분명하면 중단하고 DB 변경을 반복 실행하지 않습니다.

### 2-A. D1 원격 상태 사전 확인 (읽기 전용)

보호자가 테스트 프로젝트와 D1 데이터베이스 이름·ID를 대조한 뒤, 먼저 아래 읽기 전용 명령만 실행합니다. 이 단계에서는 스키마를 변경하지 않습니다.

```bash
npx wrangler d1 migrations list poke-alert-test-db --remote
```

- 출력된 적용 완료/미적용 마이그레이션 목록을 이 문서의 2절 순서와 대조합니다.
- 예상 대상은 0001~0007, 0009~0011입니다. 0008은 적용하지 않습니다.
- 데이터베이스 이름 또는 ID가 다르거나 목록이 예상과 다르면 즉시 중단합니다.
- 이 목록 명령은 실제 테이블 구조 전체를 증명하지 않으므로, 적용 상태 확인과 스키마 확인은 별개로 기록합니다.

실제 테이블 목록을 확인할 필요가 있을 때만 다음 읽기 전용 조회를 실행합니다.

```bash
npx wrangler d1 execute poke-alert-test-db --remote --command "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;"
```

**마이그레이션 적용은 별도 승인 단계입니다.** 보호자가 테스트 DB임을 다시 확인하고 변경 내용을 검토한 뒤에만 아래 명령을 실행합니다. 이 명령은 데이터베이스 스키마를 실제로 변경하므로 사전 확인용으로 실행하지 않습니다.

```bash
npx wrangler d1 migrations apply poke-alert-test-db --remote
```

적용 후에는 마이그레이션 목록을 다시 조회하고, 테이블/컬럼과 계정 격리 테스트를 별도로 확인합니다. Python의 `schema.test.py` 통과는 로컬 SQLite 메모리 DB에서 마이그레이션 SQL을 검증한 결과이며, 원격 Cloudflare D1에 적용됐다는 증거가 아닙니다. `0011_announcement_event_details.sql`은 공식 대회·이벤트 상세 필드를 보관하는 `event_details` 컬럼을 추가합니다.

## 3. Worker 및 Pages 환경 설정 대조

비밀값은 값 자체가 아니라 **이름과 저장 위치만** 대조합니다.

Worker 변수/Secret의 코드 참조 이름:
- 변수: `ALLOWED_ORIGINS`, `FRONTEND_URL`, `KAKAO_REDIRECT_URI`, `ACCOUNT_AUTH_ENABLED`, `ACCOUNT_POLICIES_APPROVED`, `TERMS_VERSION`, `PRIVACY_VERSION`, `NOTIFICATION_VERSION`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `PUSH_ENCRYPTION_KEY_VERSION`
- Secret: `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET`, `INGEST_SECRET`, `VAPID_PRIVATE_KEY`, `PUSH_ENCRYPTION_KEY`

GitHub Actions에서 사용하는 설정:
- Repository Variables: `POKE_ALERT_ENABLE_ANNOUNCEMENT_SYNC`, `POKE_ALERT_ENABLE_PUSH_DISPATCH` (기본값은 미설정/false)
- Secrets: `POKE_ALERT_API_URL`, `POKE_ALERT_INGEST_SECRET`
- 기존 운영자 카카오 알림이 필요한 경우에만 해당 workflow가 참조하는 카카오 Secret 이름을 확인합니다.

- `ACCOUNT_AUTH_ENABLED`와 `ACCOUNT_POLICIES_APPROVED`는 모두 `false`를 기본값으로 유지합니다. Worker는 두 값이 모두 명시적으로 `true`이고 약관·개인정보 버전이 설정된 경우에만 카카오 로그인 시작/콜백, 기존 세션의 계정 API 접근, 내부 푸시 발송을 허용합니다.
- 이 두 환경 변수는 운영자의 수동 활성화 잠금일 뿐, 보호자 본인 확인이나 법적 보호자 동의를 구현·증명하지 않습니다. 보호자 검토와 적절한 동의 절차가 별도로 완료되기 전에는 값을 `true`로 바꾸지 않습니다.
- 허용 Origin, 프론트엔드 URL, 카카오 Redirect URI는 모두 테스트 도메인과 정확히 일치해야 합니다.
- `INGEST_SECRET`와 `POKE_ALERT_INGEST_SECRET`는 같은 테스트용 비밀값이어야 합니다.
- 공지 동기화는 `POKE_ALERT_ENABLE_ANNOUNCEMENT_SYNC=true`일 때만 실행됩니다. Web Push 발송은 별도로 `POKE_ALERT_ENABLE_PUSH_DISPATCH=true`일 때만 실행됩니다. 두 Repository Variable은 테스트 계정·기기 검증을 승인한 뒤 각각 따로 켭니다. 기본값에서는 DB 동기화와 실제 푸시 발송이 모두 중지됩니다.
- 공지 동기화 스크립트는 Web Push를 직접 발송하지 않습니다. 발송은 별도 예약 워크플로가 명시적 opt-in 상태를 확인한 뒤 처리합니다.
- VAPID 키와 암호화 키는 테스트용으로 별도 생성·보관하고 공개 저장소나 브라우저 번들에 넣지 않습니다.
- 키나 Redirect URI가 불일치하면 로그인/푸시 테스트를 중단하고 원인을 먼저 수정합니다.

## 4. 계정 격리 테스트 순서

승인된 테스트 계정 두 개와 테스트 브라우저 프로필 두 개를 사용합니다.

1. 각 프로필에서 테스트 도메인에 접속하고 세션이 비로그인 상태인지 확인합니다.
2. 보호자 검토를 마친 테스트 계정으로 로그인/계정 생성 흐름을 확인합니다.
3. 최신 이용약관과 개인정보 처리 안내를 각각 확인하고 필수 동의가 저장되는지 확인합니다.
4. 알림 수신 동의는 선택 항목으로 별도 확인합니다. 동의하지 않은 계정에서 브라우저 알림 권한을 자동 요청하지 않아야 합니다.
5. 두 계정에서 서로 다른 알림 설정, 북마크, 도감 방문/캐릭터 선택을 저장합니다.
6. 로그아웃 후 다른 테스트 계정으로 로그인해 앞 계정의 정보가 보이지 않는지 확인합니다.
7. 한 계정의 설정 변경·로그아웃·탈퇴가 다른 계정의 데이터에 영향을 주지 않는지 확인합니다.
8. 푸시는 명시적으로 승인된 테스트 기기에서만 마지막 단계로 확인합니다.

실제 사용자 데이터, 실제 공개 모집, 운영자 카카오 메시지 발송은 이 테스트의 범위에 포함하지 않습니다.

## 5. 테스트 완료 기준

- [ ] Pages 홈 화면이 테스트 도메인에서 정상 표시됨
- [ ] PC·모바일에서 가로 넘침과 메뉴 이동 오류가 없음
- [ ] 카카오 OAuth Redirect URI가 테스트 도메인과 일치함
- [ ] 필수 동의와 선택 알림 동의가 구분됨
- [ ] 두 계정의 설정·북마크·도감·발송 내역이 서로 분리됨
- [ ] 계정 삭제 시 해당 계정 데이터만 정리됨
- [ ] 대회·공식 이벤트가 올바른 카테고리로 표시됨
- [ ] 실제 알림 발송은 승인된 테스트 기기에서만 확인됨
- [ ] 보호자가 개인정보 처리방침·이용약관·미성년자 동의 절차를 검토함

모든 항목을 확인하기 전에는 PR을 운영 브랜치에 병합하거나 공개 서비스로 전환하지 않습니다.
