import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { chromium } from "playwright";

const html = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
let fixture;
let server;
let browser;
let origin;

before(async () => {
  server = http.createServer((req, res) => {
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
    products: [{
      title: "테스트 신상품",
      url: "https://example.com/product",
      date: "2026년 12월 14일",
      preReleaseDate: "2026년 12월 18일",
      releaseDate: "2026년 12월 23일"
    }],
    raffles: [{ title: "테스트 추첨", url: "https://example.com/event", date: "2026년 12월 14일" }],
    schedule: [{ title: "예정 일정", date: "2027년 1월 3일", url: "https://example.com/schedule" }],
    ...overrides
  };
}

async function openPage(data, viewport = { width: 1280, height: 900 }, colorScheme = "light") {
  fixture = data;
  const context = await browser.newContext({ viewport, colorScheme });
  const page = await context.newPage();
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
  const productText = await page.locator("#products .notice-item").innerText();
  assert.match(productText, /게시일: 2026년 12월 14일/);
  assert.match(productText, /카드샵 선행 발매: 2026년 12월 18일/);
  assert.match(productText, /정식 발매: 2026년 12월 23일/);
  assert.equal(await page.locator("#raffles .notice-item").count(), 1);
  assert.equal(await page.locator("#schedulePanel").isVisible(), true);
  assert.equal(await page.locator("#schedule .schedule-item").count(), 1);
  assert.equal(await page.locator("#products a").getAttribute("rel"), "noopener noreferrer");
  await context.close();
});

test("빈 목록은 안내 문구로 표시하고 일정 패널은 숨긴다", async () => {
  const { page, context } = await openPage(sampleData({ products: [], raffles: [], schedule: [] }));
  assert.match(await page.locator("#products").innerText(), /아직 감지된 신상품이 없어요/);
  assert.match(await page.locator("#raffles").innerText(), /아직 감지된 추첨 이벤트가 없어요/);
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
