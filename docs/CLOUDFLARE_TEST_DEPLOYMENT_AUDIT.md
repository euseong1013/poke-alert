# POKÉ ALERT Cloudflare 테스트 배포 설정 점검

이 문서는 저장소의 실제 Pages 설정과 배포 기록, 기존 테스트 실행표를 대조한 기록입니다. **Cloudflare Pages의 PR 미리보기 자동 배포는 성공했지만, 이 작업에서 원격 D1 마이그레이션·계정 로그인·실제 푸시를 실행하지는 않았습니다.**

## 현재 Pages 연결 구조

현재 통합 경로는 **Cloudflare Pages + Pages Functions + D1**입니다.

| 파일 | 확인 결과 |
|---|---|
| `wrangler.jsonc` | Pages 프로젝트 `poke-alert-test`, 출력 폴더 `./docs`, D1 바인딩 `DB`를 지정합니다. |
| `wrangler.jsonc`의 D1 항목 | 기존 테스트 DB `poke-alert-test-db`와 실제 database ID가 설정되어 있고, 마이그레이션 폴더는 `workers/api/migrations`입니다. |
| `wrangler.jsonc`의 Origin 설정 | `ALLOWED_ORIGINS`, `FRONTEND_URL`, `KAKAO_REDIRECT_URI`는 기본 테스트 주소 `https://poke-alert-test.pages.dev`에 맞춰져 있습니다. |
| `functions/[[path]].js` | Pages Functions 요청을 기존 `workers/api/src/index.js`로 전달합니다. |
| `docs/_routes.json` | `/api/*`, `/auth/*`, `/internal/*`를 Pages Functions에 전달합니다. |
| `package.json` | `npm run build`가 Vite 빌드를 실행합니다. Pages 출력 폴더는 `docs`입니다. |

## 배포 기록과 브랜치 미리보기의 중요한 차이

PR #42의 최신 커밋 `01665596ba2b9666f3b2b98c8fda21050b62a954`에 대해 Cloudflare Pages 봇이 **Deploy successful**을 기록했습니다.

- PR: https://github.com/euseong1013/poke-alert/pull/42
- 브랜치 미리보기: https://feat-verified-event-calendar.poke-alert-test.pages.dev

다만 현재 설정의 허용 Origin과 OAuth Redirect URI는 기본 테스트 주소만 포함합니다. Cloudflare 브랜치 미리보기는 별도 출처이므로, 브랜치 미리보기에서 페이지가 열린다는 사실만으로 계정 API·OAuth가 정상이라고 볼 수 없습니다. 보호자가 해당 Preview 환경의 Origin·프론트엔드 URL·카카오 Redirect URI를 그 미리보기 주소에 맞춰 별도로 설정·확인하지 않았다면, 그 주소에서는 공개 화면만 확인하고 계정 기능은 기본 테스트 주소에서만 시험해야 합니다.

이번 실행 환경에서는 브랜치 미리보기 URL을 직접 열어 브라우저 화면과 API 응답까지 확인하지 못했습니다. 따라서 배포 봇의 성공 기록은 빌드·배포 성공 근거이지, 런타임 API나 사용자 화면의 최종 승인 근거는 아닙니다.

## D1 마이그레이션 순서

기존 `docs/TEST_DEPLOYMENT_RUNBOOK.md`와 Worker 마이그레이션을 대조한 결과, 현재 통합 경로의 적용 순서는 다음과 같습니다.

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

**0008은 일부러 비워 둔 번호입니다.** PR #35의 `0008_codex_profiles.sql`은 별도 실험 브랜치의 중복 구현이며, 현재 통합 경로는 PR #38의 `0010_codex_profiles.sql`을 사용합니다. 0008을 현재 마이그레이션에 추가 적용하지 않습니다. 번호가 연속되지 않는 것 자체는 오류가 아닙니다.

현재 코드의 스키마 테스트는 위 10개 파일을 로컬 SQLite 메모리 DB에 순서대로 적용하고, 테이블·컬럼·계정 격리·삭제 cascade·푸시 기기 제한 등을 검사합니다. 이 테스트는 원격 Cloudflare D1에 적용되었다는 증거가 아닙니다.

원격 상태를 확인할 때는 보호자가 테스트 DB 이름과 ID를 먼저 대조한 후 읽기 전용 명령만 사용합니다.

```bash
npx wrangler d1 migrations list poke-alert-test-db --remote
npx wrangler d1 execute poke-alert-test-db --remote --command "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;"
```

원격 마이그레이션 적용은 데이터베이스를 실제로 변경합니다. 이 문서는 적용을 승인하지 않으며, 보호자가 대상 DB와 SQL 변경을 검토하기 전에는 실행하지 않습니다.

## 배포 전 안전 게이트

- [ ] 보호자가 Cloudflare Pages 테스트 프로젝트와 D1 이름·ID를 직접 대조
- [ ] Pages 빌드 명령 `npm run build`, 출력 폴더 `docs` 확인
- [ ] Pages Functions 어댑터와 `docs/_routes.json` 경로 포함 확인
- [ ] 브랜치 미리보기에서 계정 기능을 시험할 경우 Preview 환경의 Origin·OAuth Redirect URI 별도 검토
- [ ] 원격 D1 적용 상태와 실제 테이블 구조를 별도로 확인
- [ ] 비밀값은 Cloudflare/GitHub Secret 저장소에만 입력하고 채팅·저장소에는 공유하지 않음
- [ ] 약관·개인정보 문서 및 미성년자 보호자 동의 절차 검토 전에는 실제 회원가입을 활성화하지 않음
- [ ] 계정 격리·실제 OAuth·실제 기기 푸시 검증은 승인된 테스트 환경에서 별도로 수행

GitHub Pages는 정적 화면을 제공할 수 있지만 Pages Functions를 실행하지 않으므로, GitHub Pages 주소에서 계정 API·OAuth가 작동한다고 간주하면 안 됩니다. 이 문서는 설정 대조용 기록이며, 원격 D1 적용·실서비스 배포·법률 검토를 대신하지 않습니다.


## PR 스택 간 아키텍처 충돌 점검 (2026-12-30)

열린 PR #38~#42의 실제 base/head 관계와 설정 파일을 다시 대조했습니다.

- PR #38 → #39 → #41 → #42는 계정 도감 연동, 공식 소식 수집, 행사 상세, 달력 날짜 기능을 순서대로 쌓는 체인입니다. PR #42의 base는 PR #41의 head 브랜치입니다.
- PR #40은 위 체인에 연결되지 않고 `main`을 base로 하는 별도 구현입니다. 자체 `wrangler.toml`, `functions/api/[[path]].js`, `migrations/`를 사용합니다.
- PR #42의 현재 통합 경로는 `wrangler.jsonc`, `functions/[[path]].js`, `workers/api/src/index.js`, `workers/api/migrations/`를 사용합니다.
- 두 경로는 API 라우팅, 마이그레이션 디렉터리와 파일 체계가 다르므로 PR #40을 현재 체인에 그대로 병합하거나 두 설정 파일을 동시에 활성화하면 안 됩니다. 특히 PR #40의 별도 마이그레이션을 현재 D1에 추가 적용하지 않습니다.

### PR #40 처리 원칙

PR #40은 다인용 기능의 대체 구현/비교 자료로만 보류합니다. 현재 통합 체인의 기능을 보강할 필요가 있으면 코드와 테스트를 항목별로 검토해 현재 Worker 기반 경로에 필요한 변경만 이식해야 합니다. PR #40 자체의 병합, base 변경, D1 마이그레이션 적용은 별도 검토와 명시적 승인이 필요합니다.

### 최신 자동 검증 상태 (2027-01-02 재확인)

- 현재 PR #42의 통합 브랜치는 `feat/verified-event-calendar-dates`입니다.
- 최신 검증 대상 커밋: `bc76f4db226b` (전체 SHA는 GitHub 커밋 링크에서 확인)
- GitHub Actions Push 실행 #53227087507: 성공.
- GitHub Actions Pull request 실행 #53227089872: 성공.
- Pull request 실행의 `validate` job은 Worker API·계정 격리, 계정 API, Web Push, 공지 동기화, Pages 설정, 로컬 D1 스키마, TypeScript, 이벤트 날짜 파서, Vite 빌드, Chromium PC·모바일 브라우저 검사를 모두 성공으로 완료했습니다.
- 이 최신 결과는 이전 커밋의 실패 실행(#53225948859 등) 이후 수정된 커밋에 대한 결과입니다. 실패 이력은 삭제하거나 성공으로 바꾸지 않습니다.
- 이 결과는 자동화 테스트 성공일 뿐, 원격 D1 적용, 실 OAuth, 실제 두 계정의 배포 환경 격리, 실기기 푸시 수신 또는 운영 배포를 증명하지 않습니다.

### 최신 자동 검증 상태

- PR #42 head: `01665596ba2b9666f3b2b98c8fda21050b62a954`
- PR #42는 Draft / open 상태이며 아직 병합되지 않았습니다.
- 이 head SHA에 연결된 GitHub Actions run `52743143754`의 결론은 `success`입니다.
- Cloudflare Pages 봇의 Deploy successful 기록은 이 커밋의 미리보기 배포 성공을 나타냅니다. 실제 D1 연결, API 런타임, OAuth, 두 계정 간 격리, 실기기 푸시 검증을 뜻하지는 않습니다.
