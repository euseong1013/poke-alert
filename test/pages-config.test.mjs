import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const headers = await readFile(new URL("../docs/_headers", import.meta.url), "utf8");
const routes = JSON.parse(await readFile(new URL("../docs/_routes.json", import.meta.url), "utf8"));

test("Cloudflare Pages adapter routes public, auth, and internal API paths", () => {
  assert.deepEqual(routes.include, ["/api/*", "/auth/*", "/internal/*"]);
  assert.deepEqual(routes.exclude, []);
});

test("Cloudflare Pages 기본 보안 헤더가 모든 정적 경로에 적용된다", () => {
  const globalBlock = headers.split(/\n(?=\/)/)[0];
  for (const directive of [
    "X-Content-Type-Options: nosniff",
    "Referrer-Policy: strict-origin-when-cross-origin",
    "X-Frame-Options: DENY",
    "Permissions-Policy: camera=(), microphone=(), geolocation=()",
  ]) {
    assert.ok(globalBlock.includes(directive), `누락된 헤더: ${directive}`);
  }
});

test("인증·API 응답은 캐시하지 않고 서비스 워커는 재검증한다", () => {
  assert.match(headers, /\/api\/\*[\s\S]*?Cache-Control: no-store/);
  assert.match(headers, /\/auth\/\*[\s\S]*?Cache-Control: no-store/);
  assert.match(headers, /\/push-sw\.js[\s\S]*?Cache-Control: no-cache/);
});

const cloudflareConfig = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));

test("Cloudflare Pages 설정은 테스트 프로젝트와 D1 마이그레이션 경로를 일치시킨다", () => {
  assert.equal(cloudflareConfig.name, "poke-alert-test");
  assert.equal(cloudflareConfig.pages_build_output_dir, "./docs");
  assert.equal(cloudflareConfig.d1_databases.length, 1);
  assert.equal(cloudflareConfig.d1_databases[0].binding, "DB");
  assert.equal(cloudflareConfig.d1_databases[0].database_name, "poke-alert-test-db");
  assert.match(cloudflareConfig.d1_databases[0].database_id, /^[0-9a-f-]{36}$/);
  assert.equal(cloudflareConfig.d1_databases[0].migrations_dir, "workers/api/migrations");
});

test("Cloudflare 공개 URL 설정은 테스트 도메인으로 제한된다", () => {
  assert.equal(cloudflareConfig.vars.ALLOWED_ORIGINS, "https://poke-alert-test.pages.dev");
  assert.equal(cloudflareConfig.vars.FRONTEND_URL, "https://poke-alert-test.pages.dev");
  assert.equal(cloudflareConfig.vars.KAKAO_REDIRECT_URI, "https://poke-alert-test.pages.dev/auth/kakao/callback");
  for (const key of ["TERMS_VERSION", "PRIVACY_VERSION", "NOTIFICATION_VERSION", "PUSH_ENCRYPTION_KEY_VERSION"]) {
    assert.ok(cloudflareConfig.vars[key], `누락된 설정: ${key}`);
  }
});
