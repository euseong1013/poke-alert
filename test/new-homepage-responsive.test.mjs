import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:4173';
const calendarDate = new Date();
calendarDate.setDate(15);
let server;
let browser;

before(async () => {
  server = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', 'preview',
    '--host', '127.0.0.1', '--port', '4173', '--strictPort',
  ], { stdio: 'ignore' });

  let ready = false;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(origin);
      if (response.ok) { ready = true; break; }
    } catch { /* preview server is still starting */ }
    await delay(200);
  }
  assert.equal(ready, true, 'Vite preview server did not become ready');
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  server?.kill('SIGTERM');
});

async function openApp(width, {
  session = { authenticated: false },
  preferences = {
    notifications_enabled: 1,
    product_enabled: 1,
    raffle_enabled: 1,
    tournament_enabled: 0,
    official_event_enabled: 0,
  },
  firstVisit = false,
  pendingPreferences = null,
} = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  let currentPreferences = { ...preferences };
  const preferenceWrites = [];
  await page.addInitScript(({ firstVisit, pendingPreferences }) => {
    if (!firstVisit) localStorage.setItem('poke-alert-onboarding-done', '1');
    if (pendingPreferences) {
      localStorage.setItem('poke-alert-pending-notification-preferences', JSON.stringify(pendingPreferences));
    }
  }, { firstVisit, pendingPreferences });
  await page.route('**/api/v1/session', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(session),
  }));
  await page.route('**/api/v1/preferences', async route => {
    if (route.request().method() === 'POST') {
      const patch = route.request().postDataJSON();
      preferenceWrites.push(patch);
      currentPreferences = {
        ...currentPreferences,
        ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ? 1 : 0])),
      };
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ preferences: currentPreferences }),
    });
  });
  await page.route('**/api/v1/consents', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      consents: session.required_consents_accepted ? [{
        document_type: 'notification',
        document_version: '1.0',
        accepted_at: '2026-12-25T00:00:00.000Z',
        withdrawn_at: null,
      }] : [],
    }),
  }));
  await page.route('**/api/v1/deliveries*', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ deliveries: [] }),
  }));
  await page.route('**/api/v1/bookmarks', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ bookmarks: [] }),
  }));
  await page.route('**/api/v1/codex/visit', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      visit_count: 1,
      last_visit_date: '2026-12-25',
      visited_today: true,
      unlocked_character_ids: ['saeromi'],
      selected_character_id: 'saeromi',
    }),
  }));
  await page.route('**/api/v1/announcements*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ announcements: [
      { id: 'a'.repeat(64), title: '테스트 신상품', url: 'https://pokemoncard.co.kr/', kind: 'product', published_at: '2026-12-25T00:00:00.000Z' },
      { id: 'b'.repeat(64), title: '테스트 추첨', url: 'https://pokemoncard.co.kr/', kind: 'raffle', published_at: '2026-12-25T00:00:00.000Z' },
      { id: 'c'.repeat(64), title: '테스트 공식 대회', url: 'https://pokemoncard.co.kr/', kind: 'tournament', published_at: '2026-12-25T00:00:00.000Z' },
      { id: 'd'.repeat(64), title: '테스트 공식 이벤트', url: 'https://pokemoncard.co.kr/', kind: 'official_event', published_at: '2026-12-25T00:00:00.000Z' },
      { id: 'e'.repeat(64), title: '날짜가 확인된 공식 이벤트', url: 'https://pokemoncard.co.kr/', kind: 'official_event', published_at: '2026-12-25T00:00:00.000Z', event_details: { schedule: `${calendarDate.getFullYear()}년 ${calendarDate.getMonth() + 1}월 ${calendarDate.getDate()}일 오후 2시`, venue: '공식 행사장' } },
    ] }),
  }));
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  // Existing responsive tests bypass onboarding; first-visit tests exercise it directly.
  if (!firstVisit) {
    await page.evaluate(() => localStorage.setItem('poke-alert-onboarding-done', '1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await page.getByRole('button', { name: /POKÉ\s*ALERT/ }).waitFor();
  await page.waitForFunction(() => {
    const main = document.querySelector('main');
    return Boolean(main) && !main.textContent.includes('공식 소식을 불러오고 있어요...');
  });
  return { page, context, preferenceWrites };
}

test('Pages build preserves the existing monitor files and copies the homepage assets', async () => {
  const { access } = await import('node:fs/promises');
  for (const path of ['../docs/data.json', '../docs/_headers', '../docs/_routes.json', '../docs/poke-alert-sw.js', '../docs/assets/characters/leafni.png']) {
    await access(new URL(path, import.meta.url));
  }
});

test('desktop and mobile layouts expose the correct navigation without horizontal overflow', async () => {
  for (const width of [360, 390, 768, 1024, 1440]) {
    const { page, context } = await openApp(width);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    }));
    assert.ok(dimensions.document <= dimensions.viewport + 1,
      `horizontal overflow at ${width}px: ${JSON.stringify(dimensions)}`);
    if (width < 768) {
      assert.equal(await page.locator('nav[aria-label="하단 탭 메뉴"]').isVisible(), true);
      assert.equal(await page.locator('nav[aria-label="주요 메뉴"]').isVisible(), false);
    } else {
      assert.equal(await page.locator('nav[aria-label="하단 탭 메뉴"]').isVisible(), false);
      assert.equal(await page.locator('nav[aria-label="주요 메뉴"]').isVisible(), true);
    }
    await context.close();
  }
});

test('event calendar opens on the current local month', async () => {
  const { page, context } = await openApp(390);
  await page.locator('nav[aria-label="하단 탭 메뉴"]').getByRole('button', { name: '이벤트' }).click();
  const expectedMonth = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}년 ${now.getMonth() + 1}월`;
  });
  await page.getByRole('heading', { name: expectedMonth, exact: true }).waitFor();
  await context.close();
});

test('all four announcement categories are mapped correctly in the event tab', async () => {
  const { page, context } = await openApp(390);
  await page.locator('nav[aria-label="하단 탭 메뉴"]').getByRole('button', { name: '이벤트' }).click();
  await page.getByRole('heading', { name: '이벤트 · 추첨 일정' }).waitFor();
  await page.getByRole('tab', { name: '공식 대회' }).click();
  assert.equal(await page.getByText('테스트 공식 대회').count(), 1);
  await page.getByRole('tab', { name: '공식 이벤트' }).click();
  assert.equal(await page.getByText('테스트 공식 이벤트').count(), 1);
  assert.equal(await page.getByText('테스트 공식 대회').count(), 0);
  await page.getByRole('tab', { name: '추첨·응모' }).click();
  assert.equal(await page.getByText('테스트 추첨').count(), 1);
  await page.getByRole('button', { name: '진행 중' }).click();
  assert.equal(await page.getByText('해당 조건의 일정이 없습니다').count(), 1,
    'announcements without verified status must not be shown as active');
  await page.getByRole('button', { name: '상태 미확인' }).click();
  assert.equal(await page.getByText('테스트 추첨').count(), 1);
  await context.close();
});

test('explicit official event schedule dates appear on the matching calendar day', async () => {
  const { page, context } = await openApp(390);
  await page.locator('nav[aria-label="하단 탭 메뉴"]').getByRole('button', { name: '이벤트' }).click();
  await page.getByRole('heading', { name: '이벤트 · 추첨 일정' }).waitFor();
  const day = page.getByRole('button', { name: String(calendarDate.getDate()), exact: true });
  await day.waitFor();
  assert.match(await day.getAttribute('class'), /bg-\[#FCEEF3\]/,
    'an event with an explicitly verified date should mark its calendar day');
  await day.click();
  await page.getByText('날짜가 확인된 공식 이벤트').waitFor();
  assert.equal(await page.getByText('테스트 공식 이벤트').count(), 0,
    'selecting a date should filter to the event scheduled on that date');
  await context.close();
});

test('account settings can be exited through the app tabs without browser back navigation', async () => {
  const { page, context } = await openApp(390);
  const tabs = page.locator('nav[aria-label="하단 탭 메뉴"]');
  await tabs.getByRole('button', { name: '설정' }).click();
  await page.getByText('카카오 계정', { exact: true }).waitFor();
  await tabs.getByRole('button', { name: '홈' }).click();
  await page.getByRole('heading', { name: /포켓몬 카드 신상품부터/ }).waitFor();
  assert.equal(await page.locator('nav[aria-label="하단 탭 메뉴"]').getByRole('button', { name: '홈' }).getAttribute('aria-current'), 'page');
  await context.close();
});

test('codex shows each character artwork once without a duplicate floating mascot', async () => {
  const { page, context } = await openApp(390);
  const tabs = page.locator('nav[aria-label="하단 탭 메뉴"]');
  await tabs.getByRole('button', { name: '도감' }).click();
  await page.getByRole('heading', { name: '캐릭터 도감' }).waitFor();
  assert.equal(await page.locator('img[alt="새로미"]').count(), 1);
  assert.equal(await page.locator('aside[aria-label="새로미 안내 말풍선"]').count(), 0);
  await context.close();
});

test('account settings show the Worker-backed login entry when logged out', async () => {
  const { page, context } = await openApp(1440);
  await page.locator('nav[aria-label="주요 메뉴"]').getByRole('button', { name: '설정' }).click();
  await page.getByText('카카오 계정', { exact: true }).waitFor();
  await page.getByRole('button', { name: '카카오로 로그인 / 회원가입' }).waitFor();
  await context.close();
});


test('account settings expose all four notification categories and persist each category switch', async () => {
  const { page, context } = await openApp(390, {
    session: { authenticated: true, required_consents_accepted: true },
  });
  const tabs = page.locator('nav[aria-label="하단 탭 메뉴"]');
  await tabs.getByRole('button', { name: '설정' }).click();
  await page.getByRole('heading', { name: '계정별 알림 설정' }).waitFor();

  const switches = page.locator('button[role="switch"]');
  await switches.nth(1).waitFor();
  assert.equal(await switches.count(), 5, 'global toggle plus four category toggles should be visible');
  assert.deepEqual(await switches.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-checked'))),
    ['true', 'true', 'true', 'false', 'false']);

  await switches.nth(3).click();
  await page.waitForFunction(() => {
    const items = [...document.querySelectorAll('button[role="switch"]')];
    return items[3]?.getAttribute('aria-checked') === 'true';
  });
  await switches.nth(4).click();
  await page.waitForFunction(() => {
    const items = [...document.querySelectorAll('button[role="switch"]')];
    return items[4]?.getAttribute('aria-checked') === 'true';
  });
  assert.equal(await page.getByText('카드 대회 알림').count(), 1);
  assert.equal(await page.getByText('공식 이벤트 알림').count(), 1);
  await context.close();
});


test('first-visit guide lets users choose four notification categories with the requested defaults', async () => {
  const { page, context } = await openApp(390, { firstVisit: true });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'POKÉ ALERT에 오신 걸 환영해요!' }).waitFor();
  for (let step = 0; step < 4; step += 1) {
    await dialog.getByRole('button', { name: '다음' }).click();
  }
  await dialog.getByRole('heading', { name: '어떤 소식을 받아볼까요?' }).waitFor();
  const product = dialog.getByRole('checkbox', { name: '카드 신상품 소식' });
  const raffle = dialog.getByRole('checkbox', { name: '카드 추첨·응모 소식' });
  const tournament = dialog.getByRole('checkbox', { name: '포켓몬 카드 대회 소식' });
  const official = dialog.getByRole('checkbox', { name: '포켓몬 공식 이벤트 소식' });
  assert.equal(await product.isChecked(), true);
  assert.equal(await raffle.isChecked(), true);
  assert.equal(await tournament.isChecked(), false);
  assert.equal(await official.isChecked(), false);
  await dialog.getByRole('button', { name: '선택 저장하고 시작하기' }).click();
  const saved = await page.evaluate(() => JSON.parse(
    localStorage.getItem('poke-alert-pending-notification-preferences') || 'null',
  ));
  assert.deepEqual(saved, {
    product_enabled: true,
    raffle_enabled: true,
    tournament_enabled: false,
    official_event_enabled: false,
  });
  await context.close();
});

test('first-visit category choices are saved through the account API after required account consent', async () => {
  const pendingPreferences = {
    product_enabled: true,
    raffle_enabled: true,
    tournament_enabled: false,
    official_event_enabled: false,
  };
  const { page, context, preferenceWrites } = await openApp(390, {
    session: { authenticated: true, required_consents_accepted: true },
    pendingPreferences,
  });
  await page.waitForFunction(() => localStorage.getItem('poke-alert-pending-notification-preferences') === null);
  assert.equal(preferenceWrites.length, 1);
  assert.deepEqual(preferenceWrites[0], pendingPreferences);
  await context.close();
});
