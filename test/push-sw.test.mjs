import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../docs/push-sw.js", import.meta.url), "utf8");

function createWorker() {
  const listeners = new Map();
  const shown = [];
  const opened = [];
  const self = {
    location: { origin: "https://alerts.example" },
    registration: {
      showNotification: async (title, options) => shown.push({ title, options })
    },
    clients: {
      openWindow: async url => opened.push(url)
    },
    addEventListener: (name, handler) => listeners.set(name, handler)
  };
  vm.runInNewContext(source, { self, URL, Set, Promise });
  return { listeners, shown, opened };
}

test("공식 포켓몬 HTTPS 링크만 알림 클릭 대상으로 허용한다", async () => {
  const worker = createWorker();
  const handler = worker.listeners.get("push");
  let wait;
  handler({
    data: { json: () => ({
      title: "신상품",
      body: "새 소식",
      url: "https://pokemoncard.co.kr/event/123",
      announcementId: "abc-123"
    }) },
    waitUntil: promise => { wait = promise; }
  });
  await wait;
  assert.equal(worker.shown.length, 1);
  assert.equal(worker.shown[0].title, "신상품");
  assert.equal(worker.shown[0].options.data.url, "https://pokemoncard.co.kr/event/123");

  const click = worker.listeners.get("notificationclick");
  let clickWait;
  click({
    notification: {
      data: worker.shown[0].options.data,
      close() {}
    },
    waitUntil: promise => { clickWait = promise; }
  });
  await clickWait;
  assert.deepEqual(worker.opened, ["https://pokemoncard.co.kr/event/123"]);
});

test("비공식 도메인·HTTP·사용자정보·포트 링크는 홈으로 대체한다", async () => {
  for (const url of [
    "https://pokemoncard.co.kr.attacker.example/fake",
    "http://pokemoncard.co.kr/event",
    "https://user@pokemoncard.co.kr/event",
    "https://pokemoncard.co.kr:444/event",
    "javascript:alert(1)"
  ]) {
    const worker = createWorker();
    let wait;
    worker.listeners.get("push")({
      data: { json: () => ({ url, title: "테스트" }) },
      waitUntil: promise => { wait = promise; }
    });
    await wait;
    assert.equal(worker.shown[0].options.data.url, "https://alerts.example/");
  }
});

test("잘못된 payload와 과도하게 긴 텍스트는 안전한 기본값·길이 제한을 적용한다", async () => {
  const worker = createWorker();
  let wait;
  worker.listeners.get("push")({
    data: { json: () => ({
      title: "T".repeat(120),
      body: "B".repeat(300),
      url: "not a URL"
    }) },
    waitUntil: promise => { wait = promise; }
  });
  await wait;
  assert.equal(worker.shown[0].title.length, 80);
  assert.equal(worker.shown[0].options.body.length, 180);
  assert.equal(worker.shown[0].options.data.url, "https://alerts.example/");
});
