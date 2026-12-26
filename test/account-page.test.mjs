import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { chromium } from "playwright";

const files = new Map();
for (const name of ["index.html", "account.html", "account.css", "account-page.js", "account-client.js", "push-client.js"]) {
  files.set("/docs/" + name, await readFile(new URL("../docs/" + name, import.meta.url)));
}
let browser;
let server;
let origin;
let state;

before(async () => {
  server = http.createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path.startsWith("/api/v1/")) {
      const method = req.method || "GET";
      state.requests ||= [];
      state.requests.push({ path, method });
      if (path === "/api/v1/session") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(state.authenticated
          ? { authenticated: true, required_consents_accepted: state.consented }
          : { authenticated: false }));
        return;
      }
      if (path === "/api/v1/consents" && method === "POST") {
        state.consented = true;
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"saved":true}');
        return;
      }
      if (path === "/api/v1/preferences" && method === "POST") {
        let raw = "";
        for await (const chunk of req) raw += chunk;
        state.preferences = JSON.parse(raw);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ preferences: state.preferences }));
        return;
      }
      if (path === "/api/v1/preferences" && method === "GET") {
        if (state.failPreferences) {
          res.writeHead(503, { "content-type": "application/json" });
          res.end('{"error":"service_unavailable"}');
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ preferences: state.preferences || { notifications_enabled: 1, product_enabled: 1, raffle_enabled: 0, tournament_enabled: 0, official_event_enabled: 0 } }));
        return;
      }
      if (path === "/api/v1/consents" && method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ consents: state.notificationConsent ? [{ document_type: "notification", withdrawn_at: null }] : [] }));
        return;
      }
      if (path === "/api/v1/push/subscriptions/revoke" && method === "POST") {
        if (state.failRevoke) {
          res.writeHead(503, { "content-type": "application/json" });
          res.end('{"error":"service_unavailable"}');
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"revoked":true}');
        return;
      }
      if (path === "/api/v1/account/delete" && method === "POST") {
        state.authenticated = false;
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"account_deleted":true}');
        return;
      }
      if (path === "/api/v1/consents/notification/withdraw" && method === "POST") {
        state.notificationConsent = false;
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"withdrawn":true}');
        return;
      }
      if (path === "/api/v1/deliveries") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ deliveries: state.deliveries || [{ title: state.deliveryTitle || "테스트 신상품", kind: "product", status: "sent", sent_at: "2026-12-20T09:30:00.000Z" }] }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
      return;
    }
    const body = files.get(path);
    if (!body) { res.writeHead(404); res.end("Not found"); return; }
    const type = path.endsWith(".css") ? "text/css" : path.endsWith(".js") ? "text/javascript" : "text/html";
    res.writeHead(200, { "content-type": type + "; charset=utf-8" });
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await new Promise(resolve => server?.close(resolve));
});

async function openAccount({ withPush = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((withPush) => {
    window.__permissionCalls = 0;
    const original = Notification.requestPermission.bind(Notification);
    Object.defineProperty(Notification, "requestPermission", {
      configurable: true,
      value: (...args) => { window.__permissionCalls++; return original(...args); }
    });
    if (withPush) {
      Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({
          endpoint: "https://fcm.googleapis.com/fcm/send/test-endpoint",
          unsubscribe: async () => { window.__localPushUnsubscribed = true; return true; }
        }) } }) }
      });
    }
  }, withPush);
  const page = await context.newPage();
  await page.goto(origin + "/docs/account.html");
  return { page, context };
}

test("로그아웃 상태에서는 로그인 안내만 보이고 계정 API 외 설정은 노출하지 않는다", async () => {
  state = { authenticated: false, consented: false };
  const { page, context } = await openAccount();
  await page.getByRole("link", { name: "카카오 로그인 시작" }).waitFor();
  await page.getByRole("link", { name: "이용약관 초안 보기" }).waitFor();
  await page.getByRole("link", { name: "개인정보 처리방침 초안 보기" }).waitFor();
  assert.equal(await page.getByText(/계정 식별 정보가 처리됩니다/).count(), 1);
  assert.equal(await page.getByRole("heading", { name: "서비스 이용 동의" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "알림 설정 저장" }).count(), 0);
  await context.close();
});

test("필수 동의 전에는 설정을 조회하지 않고 필수 동의 후 개인 설정을 표시한다", async () => {
  state = { authenticated: true, consented: false };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "서비스 이용 동의" }).waitFor();
  await page.getByLabel("이용약관에 동의합니다. (필수)").check();
  await page.getByLabel("개인정보 처리방침에 동의합니다. (필수)").check();
  await page.getByRole("button", { name: "동의 내용 저장" }).click();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  await page.getByRole("status").filter({ hasText: "동의 내용을 저장했어요." }).waitFor();
  assert.equal(await page.getByText("테스트 신상품").count(), 1);
  assert.equal(await page.locator("#content li .muted").first().textContent(), "신상품 · 전송 완료 · 2026. 12. 20. 오후 6:30");
  assert.equal(await page.getByRole("button", { name: "2단계 · 브라우저 알림 켜기" }).isDisabled(), true);
  assert.equal(await page.evaluate(() => window.__permissionCalls), 0);
  await page.getByRole("button", { name: "알림 수신 동의 다시 확인" }).click();
  await page.getByRole("heading", { name: "최신 동의 확인" }).waitFor();
  assert.equal(await page.getByLabel("신상품·추첨·대회·공식 이벤트 알림 수신에 동의합니다. (선택)").isChecked(), false);
  await context.close();
});

test("알림 기록은 알 수 없는 상태와 잘못된 날짜를 안전한 한국어 문구로 표시한다", async () => {
  state = {
    authenticated: true,
    consented: true,
    deliveries: [
      { title: "상태 확인 소식", kind: "raffle", status: "future_status", sent_at: "not-a-date" },
      { title: "대기 중인 소식", kind: "product", status: "pending", created_at: "2026-12-20T09:30:00.000Z" },
      { title: "취소된 소식", kind: "product", status: "skipped", created_at: "2026-12-20T09:20:00.000Z" }
    ]
  };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  const rows = page.locator("#content li");
  assert.equal(await rows.count(), 3);
  assert.equal(await rows.nth(0).locator(".muted").textContent(), "추첨·응모 · 상태 확인 중");
  assert.equal(await rows.nth(1).locator(".muted").textContent(), "신상품 · 전송 대기 · 2026. 12. 20. 오후 6:30");
  assert.equal(await rows.nth(2).locator(".muted").textContent(), "신상품 · 전송 취소 · 2026. 12. 20. 오후 6:20");
  assert.equal(await page.getByText("Invalid Date").count(), 0);
  await context.close();
});

test("알림 권한은 화면 진입이나 서버 확인만으로 요청하지 않는다", async () => {
  state = { authenticated: true, consented: true };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  assert.equal(await page.evaluate(() => window.__permissionCalls), 0);
  assert.equal(await page.getByRole("button", { name: "2단계 · 브라우저 알림 켜기" }).isDisabled(), true);
  await context.close();
});


test("계정 설정에서 대회와 공식 이벤트 알림을 각각 저장한다", async () => {
  state = {
    authenticated: true,
    consented: true,
    preferences: {
      notifications_enabled: 1,
      product_enabled: 1,
      raffle_enabled: 0,
      tournament_enabled: 0,
      official_event_enabled: 0
    }
  };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  await page.getByLabel("카드 대회 소식").check();
  await page.getByLabel("포켓몬 공식 이벤트 소식").check();
  await page.getByRole("button", { name: "알림 설정 저장" }).click();
  await page.getByRole("status").filter({ hasText: "알림 설정을 저장했어요." }).waitFor();
  assert.deepEqual(state.preferences, {
    notifications_enabled: true,
    product_enabled: true,
    raffle_enabled: false,
    tournament_enabled: true,
    official_event_enabled: true
  });
  await context.close();
});

test("계정 화면은 작은 모바일부터 데스크톱까지 가로 넘침이 없다", async () => {
  state = { authenticated: false, consented: false };
  const { page, context } = await openAccount();
  for (const width of [320, 360, 390, 480, 850, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    const size = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth
    }));
    assert.ok(size.page <= size.viewport + 1, `계정 화면 가로 넘침: ${width}px ${JSON.stringify(size)}`);
  }
  await context.close();
});

test("서버에서 받은 소식 제목은 HTML로 실행되지 않고 텍스트로 표시한다", async () => {
  state = { authenticated: true, consented: true, deliveryTitle: '<img src=x onerror="window.__injected=1">'};
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  const title = page.locator("#content li").first();
  assert.equal(await title.evaluate(el => el.firstChild.textContent), '<img src=x onerror="window.__injected=1">');
  assert.equal(await page.locator("#content img").count(), 0);
  assert.equal(await page.locator("#content script").count(), 0);
  assert.equal(await page.evaluate(() => window.__injected || 0), 0);
  await context.close();
});

test("알림 동의 철회는 서버 철회 후 계정 화면을 다시 불러온다", async () => {
  state = { authenticated: true, consented: true, notificationConsent: true, requests: [] };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  await page.getByRole("button", { name: "알림 동의 철회" }).click();
  await page.getByText("브라우저 알림을 받으려면 별도의 선택 동의가 필요합니다.").waitFor();
  assert.ok(state.requests.some(item => item.path === "/api/v1/consents/notification/withdraw" && item.method === "POST"));
  assert.equal(await page.evaluate(() => window.__permissionCalls), 0);
  await context.close();
});

test("회원 탈퇴는 명시적으로 확인한 뒤에만 계정 삭제 API를 호출한다", async () => {
  state = { authenticated: true, consented: true, notificationConsent: false, requests: [] };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "회원 탈퇴" }).click();
  assert.equal(state.requests.some(item => item.path === "/api/v1/account/delete"), false);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "회원 탈퇴" }).click();
  await page.getByRole("link", { name: "카카오 로그인 시작" }).waitFor();
  await page.getByRole("status").filter({ hasText: "회원 탈퇴가 완료되었습니다." }).waitFor();
  assert.equal(state.requests.some(item => item.path === "/api/v1/account/delete" && item.method === "POST"), true);
  await context.close();
});

test("계정 API 오류가 발생하면 설정 화면을 정상 상태로 가장하지 않는다", async () => {
  state = { authenticated: true, consented: true, failPreferences: true, requests: [] };
  const { page, context } = await openAccount();
  await page.getByRole("status").filter({ hasText: "계정 요청을 처리하지 못했습니다." }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "알림 설정" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "2단계 · 브라우저 알림 켜기" }).count(), 0);
  await context.close();
});

test("키보드 초점 표시가 버튼과 링크에 제공된다", async () => {
  state = { authenticated: false, consented: false, requests: [] };
  const { page, context } = await openAccount();
  const link = page.getByRole("link", { name: "카카오 로그인 시작" });
  for (let attempt = 0; attempt < 5; attempt++) {
    if (await link.evaluate(el => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  assert.equal(await link.evaluate(el => el === document.activeElement), true);
  const outline = await link.evaluate(el => getComputedStyle(el).outlineWidth);
  assert.equal(outline, "3px");
  await context.close();
});

test("브라우저 구독이 없는 상태에서 이 기기 알림 해제는 오류 없이 완료된다", async () => {
  state = { authenticated: true, consented: true, notificationConsent: false, requests: [] };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  await page.getByRole("button", { name: "이 기기 알림 해제" }).click();
  await page.getByText("이 기기의 브라우저 알림을 해제했어요.").waitFor();
  assert.equal(await page.getByRole("status").getAttribute("class"), "status");
  await context.close();
});

test("회원 탈퇴 전에 서버 구독과 브라우저 구독을 먼저 해제한다", async () => {
  state = { authenticated: true, consented: true, notificationConsent: false, requests: [] };
  const { page, context } = await openAccount({ withPush: true });
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "회원 탈퇴" }).click();
  await page.getByRole("link", { name: "카카오 로그인 시작" }).waitFor();
  const revokeIndex = state.requests.findIndex(item => item.path === "/api/v1/push/subscriptions/revoke");
  const deleteIndex = state.requests.findIndex(item => item.path === "/api/v1/account/delete");
  assert.ok(revokeIndex >= 0);
  assert.ok(deleteIndex > revokeIndex);
  assert.equal(await page.evaluate(() => window.__localPushUnsubscribed), true);
  await context.close();
});

test("알림 동의 철회 후 로컬 구독 정리 실패 메시지를 화면에 유지한다", async () => {
  state = { authenticated: true, consented: true, notificationConsent: true, failRevoke: true, requests: [] };
  const { page, context } = await openAccount({ withPush: true });
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  await page.getByRole("button", { name: "알림 동의 철회" }).click();
  await page.getByRole("status").filter({ hasText: "서버 알림 동의는 철회했지만 이 브라우저의 구독을 정리하지 못했습니다." }).waitFor();
  assert.equal(await page.evaluate(() => window.__localPushUnsubscribed || false), false);
  assert.equal(state.requests.some(item => item.path === "/api/v1/consents/notification/withdraw"), true);
  assert.equal(state.requests.some(item => item.path === "/api/v1/push/subscriptions/revoke"), true);
  await context.close();
});

test("알림 설정 저장 완료 메시지는 계정 정보 새로고침 후에도 표시된다", async () => {
  state = { authenticated: true, consented: true, notificationConsent: false, requests: [] };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  await page.getByRole("button", { name: "알림 설정 저장" }).click();
  await page.getByRole("status").filter({ hasText: "알림 설정을 저장했어요." }).waitFor();
  assert.ok(state.requests.some(item => item.path === "/api/v1/preferences" && item.method === "POST"));
  await context.close();
});

test("전체 알림을 끄면 하위 종류도 꺼지고 개별 설정은 저장 후 유지된다", async () => {
  state = {
    authenticated: true,
    consented: true,
    notificationConsent: false,
    preferences: { notifications_enabled: true, product_enabled: true, raffle_enabled: true },
    requests: []
  };
  const { page, context } = await openAccount();
  await page.getByRole("heading", { name: "알림 설정" }).waitFor();
  const all = page.getByLabel("전체 알림 받기");
  const products = page.getByLabel("카드 신상품 소식");
  const raffles = page.getByLabel("추첨·응모 소식");
  await all.uncheck();
  assert.equal(await products.isChecked(), false);
  assert.equal(await raffles.isChecked(), false);
  await products.check();
  await page.getByRole("button", { name: "알림 설정 저장" }).click();
  await page.getByRole("status").filter({ hasText: "알림 설정을 저장했어요." }).waitFor();
  assert.deepEqual(state.preferences, {
    notifications_enabled: false,
    product_enabled: true,
    raffle_enabled: false
  });
  assert.equal(await page.getByLabel("전체 알림 받기").isChecked(), false);
  assert.equal(await page.getByLabel("카드 신상품 소식").isChecked(), true);
  assert.equal(await page.getByLabel("추첨·응모 소식").isChecked(), false);
  await context.close();
});

test("테스트 홈페이지와 계정 화면 사이를 메뉴 링크로 왕복할 수 있다", async () => {
  state = { authenticated: false, consented: false };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(origin + "/docs/index.html");
  const accountLink = page.getByRole("link", { name: "내 계정" });
  await accountLink.waitFor();
  assert.equal(await accountLink.getAttribute("href"), "./account.html");
  await accountLink.click();
  await page.waitForURL("**/docs/account.html");
  const homeLink = page.getByRole("link", { name: "홈페이지로 돌아가기" });
  await homeLink.waitFor();
  assert.equal(await homeLink.getAttribute("href"), "./index.html");
  await homeLink.click();
  await page.waitForURL("**/docs/index.html");
  await context.close();
});
