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

PR #42의 최신 커밋 `2ac2c387d9424994861ef6b63b8354aa9cc4d0f7`에 대해 Cloudflare Pages 봇이 **Deploy successful**을 기록했습니다.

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
