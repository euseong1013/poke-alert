# POKÉ ALERT Cloudflare 테스트 배포 설정 점검

이 문서는 코드·CI 검증과 실제 Cloudflare 설정을 혼동하지 않도록 현재 저장소의 배포 설정 파일을 대조한 기록입니다. **설정 파일만 추가·수정했으며 Cloudflare 계정, D1 데이터베이스, Worker, Pages 배포는 변경하지 않았습니다.**

## 현재 파일별 역할

| 파일 | 현재 확인된 역할 | 주의 |
|---|---|---|
| `wrangler.toml` | Pages 프로젝트 이름 `poke-alert-test`, 출력 폴더 `./docs` 지정 | D1 바인딩 `DB`가 없습니다. 이 파일만으로 계정 API가 작동한다고 볼 수 없습니다. |
| `wrangler.pages.example.jsonc` | Pages용 D1 바인딩과 Pages 환경 변수 예시 | 값은 예시/placeholder입니다. 실제 DB ID와 테스트 도메인으로 보호자가 대조해야 합니다. |
| `workers/api/wrangler.example.jsonc` | 독립 Worker API를 별도 배포할 때의 예시 | Pages Functions 같은 사이트 배포를 선택한다면 별도 Worker 배포 설정과 혼용하지 않습니다. |
| `functions/[[path]].js` | Pages Functions 요청을 기존 `workers/api/src/index.js`로 전달 | Pages Functions가 실제 배포되어야 API 경로가 동작합니다. |
| `docs/_routes.json` | `/api/*`, `/auth/*`, `/internal/*`를 Functions로 전달 | `/internal/*` 누락 시 공지 동기화·푸시 내부 경로가 어댑터를 통과하지 못합니다. |
| `package.json` | `npm run build`가 Vite 빌드 실행 | Pages 빌드 명령은 `npm run build`, 출력 폴더는 `docs`여야 새 React 화면 산출물이 제공됩니다. |

## 테스트 DB 연결 전 확인

1. 보호자가 Cloudflare 대시보드에서 테스트 D1의 이름과 ID를 직접 확인합니다. 기존에 만든 테스트 DB 이름은 `poke-alert-test-db`로 기록되어 있지만, 실제 대상은 대시보드의 이름과 ID를 함께 대조해 확정합니다.
2. `wrangler.pages.example.jsonc`의 `d1_databases`에서 `binding`은 `DB`, `database_name`은 확인된 테스트 DB 이름, `database_id`는 해당 DB의 실제 ID, `migrations_dir`는 `workers/api/migrations`인지 확인합니다.
3. 예시 파일의 현재 `database_name`은 `poke-alert-db`이고 ID는 placeholder입니다. 따라서 기존 테스트 DB와 자동으로 일치한다고 가정하면 안 됩니다.
4. Pages 프로젝트 설정과 Wrangler 설정이 서로 다른 DB를 가리키지 않는지 확인합니다.
5. 테스트용 Pages Origin, `ALLOWED_ORIGINS`, `FRONTEND_URL`, `KAKAO_REDIRECT_URI`가 모두 동일한 테스트 사이트를 가리키는지 확인합니다.
6. D1 마이그레이션 목록을 읽기 전용으로 확인한 뒤, 보호자가 대상 DB와 변경 내용을 다시 검토하고 승인하기 전에는 원격 마이그레이션을 적용하지 않습니다.

## 배포 경로 선택

현재 권장 통합 구조는 **Cloudflare Pages + Pages Functions + D1**입니다. 이 구조에서는 정적 홈페이지와 계정 API가 같은 사이트 출처를 사용합니다. GitHub Pages는 정적 화면을 제공할 수 있지만 Pages Functions를 실행하지 않으므로, GitHub Pages 주소에서 계정 API·OAuth가 작동한다고 간주하면 안 됩니다.

독립 Worker API 방식은 별도 출처/쿠키/CORS 및 프론트엔드 연결을 추가로 검증해야 합니다. 두 배포 구조를 동시에 설정하거나 서로의 Wrangler 예시를 섞지 않습니다.

## 배포 전 안전 게이트

- [ ] 보호자가 Cloudflare 테스트 프로젝트와 D1 이름·ID를 직접 대조
- [ ] Pages 빌드 명령 `npm run build`, 출력 폴더 `docs` 확인
- [ ] Pages D1 바인딩 `DB`가 테스트 DB를 가리키는지 확인
- [ ] 마이그레이션 디렉터리가 `workers/api/migrations`인지 확인
- [ ] 테스트 Origin·OAuth Redirect URI 일치 확인
- [ ] 비밀값은 Cloudflare/GitHub의 Secret 저장소에만 입력하고 채팅·저장소에는 공유하지 않음
- [ ] 약관·개인정보 문서와 미성년자 보호자 동의 절차 검토 전에는 실제 회원가입을 활성화하지 않음
- [ ] 계정 격리·실제 OAuth·실제 기기 푸시 검증은 테스트 환경에서 별도 수행

이 문서는 설정 대조를 돕는 체크리스트이며, 원격 D1 적용·서비스 배포·법률 검토를 대신하지 않습니다.
