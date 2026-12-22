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
