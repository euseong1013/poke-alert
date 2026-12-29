import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { chromium } from "playwright";

const html = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
const charactersJs = await readFile(new URL("../docs/characters.js", import.meta.url), "utf8");
const serviceWorkerJs = await readFile(new URL("../docs/service-worker.js", import.meta.url), "utf8");
const tinyGif = Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", "base64");
let fixture;
let accountFixture = { ok: true, authenticated: false, loginEnabled: false };
let preferencesFixture = { ok: true, preferences: { product_alerts: 1, raffle_alerts: 1, tournament_alerts: 0, official_event_alerts: 0 } };
let visitFixture = { ok: true, visitCount: 3, unlockedCharacterIds: ["saeromi", "yellow-lightning", "yellow-bell"] };
let collectionFixture = { ok: true, visitCount: 3, characters: [{ character_id: "saeromi", selected: 0 }, { character_id: "yellow-lightning", selected: 0 }, { character_id: "yellow-bell", selected: 1 }] };
let lastSelectedCharacter = null;
let server;
let browser;
let origin;

before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/api/push/public-key") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, publicKey: "B".repeat(87) }));
      return;
    }
    if (req.url === "/service-worker.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "service-worker-allowed": "/" });
      res.end(serviceWorkerJs);
      return;
    }
    if (req.url === "/api/me") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(accountFixture));
      return;
    }
    if (req.url === "/api/account/delete" && req.method === "POST") {
      accountFixture = { ok: true, authenticated: false, loginEnabled: false };
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, accountDeleted: true }));
      return;
    }
    if (req.url === "/api/preferences") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(preferencesFixture));
      return;
    }
    if (req.url === "/api/visits" && req.method === "POST") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(visitFixture));
      return;
    }
    if (req.url === "/api/collection" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(collectionFixture));
      return;
    }
    if (req.url === "/api/collection" && req.method === "PUT") {
      let raw = "";
      req.on("data", chunk => raw += chunk);
      req.on("end", () => {
        try { lastSelectedCharacter = JSON.parse(raw).characterId; } catch {}
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    if (req.url.startsWith("/docs/data.json")) {
      if (fixture === "network-error") {
        res.writeHead(503, { "content-type": "application/json" });
        res.end('{"error":"unavailable"}');
        return;
      }
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(fixture));
      return;
    }
    if (req.url.startsWith("/docs/characters.js")) {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
      res.end(charactersJs);
      return;
    }
    if (req.url === "/docs/index.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await new Promise(resolve => server?.close(resolve));
});

function sampleData(overrides = {}) {
  return {
    updatedAt: "2026-12-14T12:30:31.185Z",
    monitor: { state: "ok" },
    kakao: { state: "connected", checkedAt: "2026-12-12T01:04:32.480Z" },
    products: [{ title: "테스트 신상품", url: "https://example.com/product", date: "2026년 12월 14일" }],
    raffles: [{ title: "테스트 추첨", url: "https://example.com/event", date: "2026년 12월 14일" }],
    tournaments: [{ title: "테스트 카드 대회", url: "https://example.com/tournament", date: "2026년 12월 15일", eventDate: "2026년 12월 27일 14시", venue: "포켓몬 카드샵 송도", registration: "온라인 예약", fee: "무료" }],
    officialEvents: [{ title: "테스트 공식 이벤트", url: "https://example.com/official-event", date: "2026년 12월 16일" }],
    schedule: [{ title: "예정 일정", date: "2027년 1월 3일", url: "https://example.com/schedule" }],
    ...overrides
  };
}

async function openPage(data, viewport = { width: 1280, height: 900 }, colorScheme = "light", initScript = null) {
  fixture = data;
  const context = await browser.newContext({ viewport, colorScheme });
  if (initScript) await context.addInitScript(initScript);
  else await context.addInitScript(() => {
    localStorage.setItem("poke-alert-onboarding-v1", "done");
    localStorage.setItem("poke-alert-collection-v1", JSON.stringify({ days: [], announced: ["초록 새싹"] }));
    sessionStorage.setItem("poke-alert-unlock:초록 새싹", "1");
  });
  const page = await context.newPage();
  await page.route("https://raw.githubusercontent.com/**", route => route.fulfill({ status: 200, contentType: "image/gif", body: tinyGif }));
  await page.goto(`${origin}/docs/index.html`);
  await page.waitForFunction(() => {
    const last = document.querySelector("#last");
    const error = document.querySelector("#fetch-error");
    return (last && last.textContent !== "불러오는 중") || (error && !error.hidden);
  });
  return { page, context };
}

test("테스트 데이터로 신상품·추첨·일정·상태를 표시한다", async () => {
  const { page, context } = await openPage(sampleData());
  assert.match(await page.locator("#mon").innerText(), /모니터링 정상/);
  assert.match(await page.locator("#kko").innerText(), /연결됨/);
  assert.equal(await page.locator("#products .notice-item").count(), 1);
  assert.equal(await page.locator("#raffles .notice-item").count(), 3);
  assert.match(await page.locator("#raffles").innerText(), /카드 대회/);
  assert.match(await page.locator("#raffles").innerText(), /공식 이벤트/);
  assert.match(await page.locator("#raffles").innerText(), /일정: 2026년 12월 27일 14시/);
  assert.match(await page.locator("#raffles").innerText(), /장소: 포켓몬 카드샵 송도/);
  assert.match(await page.locator("#raffles").innerText(), /참가·신청: 온라인 예약/);
  assert.match(await page.locator("#raffles").innerText(), /참가비: 무료/);
  await page.locator('[data-tab="schedule"]').click();
  assert.equal(await page.locator("#schedulePanel").isVisible(), true);
  assert.equal(await page.locator("#schedule .schedule-item").count(), 1);
  assert.equal(await page.locator("#products a").getAttribute("rel"), "noopener noreferrer");
  await context.close();
});

test("빈 목록은 안내 문구로 표시하고 일정 패널은 숨긴다", async () => {
  const { page, context } = await openPage(sampleData({ products: [], raffles: [], tournaments: [], officialEvents: [], schedule: [] }));
  assert.match(await page.locator("#products").innerText(), /아직 감지된 신상품이 없어요/);
  assert.match(await page.locator("#raffles").innerText(), /아직 감지된 이벤트나 대회가 없어요/);
  assert.equal(await page.locator("#schedulePanel").isVisible(), false);
  await context.close();
});

test("데이터 로딩 실패 시 오류 안내를 표시한다", async () => {
  const { page, context } = await openPage("network-error");
  await page.locator("#fetch-error").waitFor({ state: "visible" });
  assert.match(await page.locator("#mon").innerText(), /확인 불가/);
  assert.match(await page.locator("#products").innerText(), /데이터를 불러올 수 없어요/);
  await context.close();
});

test("안전하지 않은 링크는 클릭 가능한 링크로 만들지 않는다", async () => {
  const { page, context } = await openPage(sampleData({
    products: [{ title: "위험 링크", url: "javascript:alert(1)", date: "오늘" }]
  }));
  assert.equal(await page.locator("#products a").count(), 0);
  assert.match(await page.locator("#products").innerText(), /위험 링크/);
  await context.close();
});

test("360px 모바일과 1280px 데스크톱에서 가로 넘침이 없다", async () => {
  for (const width of [360, 480, 850, 1280]) {
    const { page, context } = await openPage(sampleData(), { width, height: 900 });
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth
    }));
    assert.ok(dimensions.document <= dimensions.viewport + 1, `가로 넘침: ${width}px ${JSON.stringify(dimensions)}`);
    await context.close();
  }
});

test("다크 모드에서도 페이지 배경과 글자색을 적용한다", async () => {
  const { page, context } = await openPage(sampleData(), { width: 1280, height: 900 }, "dark");
  const colors = await page.locator("body").evaluate(el => ({
    background: getComputedStyle(el).backgroundColor,
    color: getComputedStyle(el).color
  }));
  assert.notEqual(colors.background, "rgba(0, 0, 0, 0)");
  assert.notEqual(colors.background, "rgb(247, 247, 250)");
  assert.notEqual(colors.color, "rgb(32, 33, 42)");
  await context.close();
});


test("캐릭터 도감과 종·돌 GIF 주소를 표시한다", async () => {
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="collection"]').click();
  const panel = page.locator(".collection-panel");
  await panel.waitFor({ state: "visible" });
  assert.equal(await panel.locator(".collection-character").count(), 9);
  const bell = panel.locator('[data-character="노란 종"] img');
  const stone = panel.locator('[data-character="회색 찡그리"] img');
  assert.match(await bell.getAttribute("src"), /main\/docs\/bell\.png/);
  assert.match(await stone.getAttribute("src"), /main\/docs\/stone\.png/);
  assert.equal(await stone.getAttribute("hidden"), null);
  assert.equal(await panel.locator('[data-character="회색 찡그리"] canvas.stone-static-frame').count(), 0);
  assert.equal(await panel.locator('[data-character="회색 찡그리"]').isDisabled(), true);
  assert.equal(await page.locator(".collection-guide").count(), 1);
  await context.close();
});

test("다크 테마에서 종 GIF의 검정 배경을 남색 카드 배경과 자연스럽게 섞는다", async () => {
  const unlockAll = () => {
    localStorage.setItem("poke-alert-onboarding-v1", "done");
    localStorage.setItem("poke-alert-collection-v1", JSON.stringify({
      days: Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`),
      announced: ["초록 새싹","노란 번개","노란 종","하얀 고양이","하얀 토끼","검은 몬스터","갈색 둥근이","회색 찡그리","보라 드래곤"]
    }));
    localStorage.setItem("poke-alert-theme-v1", "dark");
  };
  const { page, context } = await openPage(sampleData(), { width: 1280, height: 900 }, "dark", unlockAll);
  await page.locator('[data-tab="collection"]').click();
  const bell = page.locator('[data-character="노란 종"]');
  await bell.click();
  assert.equal(await bell.locator(".avatar img").evaluate(el => getComputedStyle(el).mixBlendMode), "screen");
  assert.equal(await bell.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(58, 45, 73)");
  await context.close();
});

test("캐릭터 GIF는 선택된 캐릭터에서만 재생한다", async () => {
  const unlockAll = () => {
    localStorage.setItem("poke-alert-onboarding-v1", "done");
    localStorage.setItem("poke-alert-collection-v1", JSON.stringify({
      days: Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`),
      announced: ["초록 새싹","노란 번개","노란 종","하얀 고양이","하얀 토끼","검은 몬스터","갈색 둥근이","회색 찡그리","보라 드래곤"]
    }));
  };
  const { page, context } = await openPage(sampleData(), { width: 1280, height: 900 }, "light", unlockAll);
  await page.locator('[data-tab="collection"]').click();
  const panel = page.locator(".collection-panel");
  await panel.waitFor({ state: "visible" });
  const bell = panel.locator('[data-character="노란 종"]');
  const stone = panel.locator('[data-character="회색 찡그리"]');
  assert.equal(await panel.locator('img[src*="magical-bell.gif"]').count(), 0);
  assert.equal(await panel.locator('img[src*="stone.gif.gif"]').count(), 0);
  assert.match(await stone.locator("img").getAttribute("src"), /stone\.png/);
  assert.equal(await stone.locator("img").isVisible(), true);
  assert.equal(await stone.isDisabled(), false);
  assert.doesNotMatch(await page.locator(".collection-guide .guide-avatar img").getAttribute("src"), /\.gif/);
  await bell.click();
  assert.match(await bell.locator("img").getAttribute("src"), /magical-bell\.gif/);
  assert.match(await page.locator(".collection-guide .guide-avatar img").getAttribute("src"), /bell\.png/);
  assert.equal(await panel.locator('img[src*="stone.gif.gif"]').count(), 0);
  await stone.click();
  assert.match(await stone.locator("img").getAttribute("src"), /stone\.gif\.gif/);
  assert.match(await page.locator(".collection-guide .guide-avatar img").getAttribute("src"), /stone\.png/);
  assert.equal(await panel.locator('img[src*="magical-bell.gif"]').count(), 0);
  assert.match(await bell.locator("img").getAttribute("src"), /bell\.png/);
  assert.match(await stone.locator("img").getAttribute("src"), /stone\.gif\.gif/);
  assert.equal(await stone.getAttribute("aria-pressed"), "true");
  assert.equal(await bell.getAttribute("aria-pressed"), "false");
  await context.close();
});

test("새 캐릭터 해금 시 축하 화면을 한 번만 표시한다", async () => {
  const beforeUnlock = () => {
    localStorage.setItem("poke-alert-onboarding-v1", "done");
    localStorage.setItem("poke-alert-collection-v1", JSON.stringify({
      days: ["2020-01-01", "2020-01-02", "2020-01-03", "2020-01-04", "2020-01-05"],
      announced: []
    }));
  };
  const { page, context } = await openPage(sampleData(), { width: 1280, height: 900 }, "light", beforeUnlock);
  const celebration = page.locator(".unlock-celebration");
  await celebration.waitFor({ state: "visible" });
  assert.equal(await celebration.locator(".unlock-celebration-title").innerText(), "새로운 친구!");
  assert.equal(await celebration.locator(".unlock-celebration-name").innerText(), "검은 몬스터");
  assert.equal(await celebration.locator(".unlock-celebration-image").isVisible(), true);
  await celebration.locator(".unlock-celebration-close").click();
  assert.equal(await page.locator(".unlock-celebration").count(), 0);
  await page.reload();
  assert.equal(await page.locator(".unlock-celebration").count(), 0);
  await context.close();
});


test("계정 설정은 서버가 로그인 기능을 허용할 때만 카카오 로그인 버튼을 표시한다", async () => {
  accountFixture = { ok: true, authenticated: false, loginEnabled: false };
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="settings"]').click();
  await page.locator("#account-status").waitFor();
  assert.match(await page.locator("#account-status").innerText(), /보호자 검토/);
  assert.equal(await page.locator("#account-login").isVisible(), false);
  assert.equal(await page.locator("#guardian-approval-form").isVisible(), false);
  await context.close();
});

test("보호자 승인 대기 계정에는 로그인 버튼 대신 보호자 확인 입력을 표시한다", async () => {
  accountFixture = { ok: true, authenticated: true, loginEnabled: true, status: "guardian_approval_required", guardianApproved: false };
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="settings"]').click();
  await page.locator("#guardian-approval-form").waitFor({ state: "visible" });
  assert.equal(await page.locator("#account-login").isVisible(), false);
  assert.equal(await page.locator("#account-logout").isVisible(), true);
  assert.match(await page.locator("#account-status").innerText(), /보호자 승인 전/);
  await context.close();
});

test("동의가 완료된 계정에는 계정별 알림 관심 분야를 불러온다", async () => {
  accountFixture = { ok: true, authenticated: true, loginEnabled: true, status: "ready", guardianApproved: true };
  preferencesFixture = { ok: true, preferences: { product_alerts: 1, raffle_alerts: 0, tournament_alerts: 1, official_event_alerts: 0 } };
  visitFixture = { ok: true, visitCount: 3, unlockedCharacterIds: ["saeromi", "yellow-lightning", "yellow-bell"] };
  collectionFixture = { ok: true, visitCount: 3, characters: [{ character_id: "saeromi", selected: 0 }, { character_id: "yellow-lightning", selected: 0 }, { character_id: "yellow-bell", selected: 1 }] };
  lastSelectedCharacter = null;
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="settings"]').click();
  await page.locator("#account-preferences-row").waitFor({ state: "visible" });
  assert.equal(await page.locator('[data-account-pref="product_alerts"]').isChecked(), true);
  assert.equal(await page.locator('[data-account-pref="raffle_alerts"]').isChecked(), false);
  assert.equal(await page.locator('[data-account-pref="tournament_alerts"]').isChecked(), true);
  await context.close();
});



test("로그인한 계정은 서버 방문 기록과 선택 캐릭터를 도감에 동기화한다", async () => {
  accountFixture = { ok: true, authenticated: true, loginEnabled: true, status: "ready", guardianApproved: true };
  visitFixture = { ok: true, visitCount: 3, unlockedCharacterIds: ["saeromi", "yellow-lightning", "yellow-bell"] };
  collectionFixture = { ok: true, visitCount: 3, characters: [
    { character_id: "saeromi", selected: 0 },
    { character_id: "yellow-lightning", selected: 0 },
    { character_id: "yellow-bell", selected: 1 }
  ] };
  lastSelectedCharacter = null;
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="collection"]').click();
  await page.getByText("3 / 9마리 해금").waitFor();
  const bell = page.locator('[data-character="노란 종"][aria-pressed="true"]');
  await bell.waitFor({ state: "visible" });
  assert.equal(await page.locator('[data-character="하얀 고양이"]').isDisabled(), true);
  const selectionRequest = page.waitForRequest(request =>
    request.url().endsWith("/api/collection") && request.method() === "PUT"
  );
  await page.locator('[data-character="노란 번개"]').click();
  const request = await selectionRequest;
  assert.deepEqual(JSON.parse(request.postData()), { characterId: "yellow-lightning" });
  await context.close();
});



test("로그인한 사용자는 푸시 알림 설정 버튼을 볼 수 있다", async () => {
  accountFixture = { ok: true, authenticated: true, loginEnabled: true, status: "ready", guardianApproved: true };
  preferencesFixture = { ok: true, preferences: { product_alerts: 1, raffle_alerts: 1, tournament_alerts: 0, official_event_alerts: 0 } };
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="settings"]').click();
  await page.locator("#account-preferences-row").waitFor({ state: "visible" });
  await page.locator("#push-subscription-toggle").waitFor({ state: "visible" });
  assert.match(await page.locator("#push-subscription-toggle").innerText(), /푸시 알림 켜기|푸시 알림 끄기/);
  await context.close();
});

test("로그인 계정에서 삭제 확인 후 계정 삭제 API를 호출한다", async () => {
  accountFixture = { ok: true, authenticated: true, loginEnabled: true, status: "ready", guardianApproved: true };
  preferencesFixture = { ok: true, preferences: { product_alerts: 1, raffle_alerts: 1, tournament_alerts: 0, official_event_alerts: 0 } };
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="settings"]').click();
  await page.locator("#account-delete").waitFor({ state: "visible" });
  page.on("dialog", dialog => dialog.accept());
  const deletion = page.waitForRequest(request =>
    request.url().endsWith("/api/account/delete") && request.method() === "POST"
  );
  await page.locator("#account-delete").click();
  await deletion;
  await page.waitForFunction(() =>
    document.querySelector("#account-status")?.textContent.includes("계정 기능은 보호자 검토")
  );
  assert.equal(await page.locator("#account-delete").isVisible(), false);
  assert.equal(await page.locator("#account-login").isVisible(), false);
  await context.close();
});


test("설정 화면에서 하단 메뉴로 홈과 다른 화면으로 바로 이동할 수 있다", async () => {
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="settings"]').click();
  assert.equal(await page.locator("#settings-panel").isVisible(), true);
  await page.locator('[data-tab="home"]').click();
  assert.equal(await page.locator("#settings-panel").isVisible(), false);
  assert.equal(await page.locator("#home-poster").isVisible(), true);
  assert.equal(await page.locator('[data-tab="home"]').getAttribute("aria-current"), "page");
  await page.locator('[data-tab="collection"]').click();
  assert.equal(await page.locator(".collection-panel").isVisible(), true);
  assert.equal(await page.locator('[data-tab="collection"]').getAttribute("aria-current"), "page");
  await context.close();
});

test("화이트·다크 테마 선택을 적용하고 다시 방문해도 유지한다", async () => {
  const { page, context } = await openPage(sampleData());
  await page.locator('[data-tab="settings"]').click();
  await page.locator('[data-theme-choice="dark"]').click();
  assert.equal(await page.locator("body").getAttribute("data-theme"), "dark");
  assert.equal(await page.locator('[data-theme-choice="dark"]').getAttribute("aria-pressed"), "true");
  await page.reload();
  assert.equal(await page.locator("body").getAttribute("data-theme"), "dark");
  await page.locator('[data-tab="settings"]').click();
  await page.locator('[data-theme-choice="light"]').click();
  assert.equal(await page.locator("body").getAttribute("data-theme"), "light");
  assert.equal(await page.locator('[data-theme-choice="light"]').getAttribute("aria-pressed"), "true");
  await context.close();
});
