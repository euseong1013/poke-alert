import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function makeEnv() {
  const prepared = [];
  const batches = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
      };
      prepared.push(statement);
      return statement;
    },
    async batch(statements) {
      batches.push(statements);
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };
  return {
    env: { DB, INGEST_SECRET: "test-ingest-secret", NOTIFICATION_VERSION: "1.0" },
    prepared,
    batches,
  };
}

async function sync(env, announcements) {
  return worker.fetch(new Request("https://api.example.test/internal/v1/announcements/sync", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-ingest-secret",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ announcements }),
  }), env);
}

const base = {
  title: "로드 투 플레이어 개최!",
  kind: "official_event",
  date: "2026년 12월 1일",
};

test("stable namespaced sourceId keeps one announcement identity when its official URL changes", async () => {
  const first = makeEnv();
  const firstResponse = await sync(first.env, [{
    ...base,
    sourceId: "pokemonkorea:road-to-player:21589",
    url: "https://www.pokemoncard.co.kr/_news?id=21589",
  }]);
  assert.equal(firstResponse.status, 200);
  assert.equal((await firstResponse.json()).synced, 1);

  const second = makeEnv();
  const secondResponse = await sync(second.env, [{
    ...base,
    title: "로드 투 플레이어 안내 (수정)",
    sourceId: "pokemonkorea:road-to-player:21589",
    url: "https://pokemonkorea.co.kr/road_to_player/menu841",
  }]);
  assert.equal(secondResponse.status, 200);

  const firstInsert = first.prepared.find(item => item.sql.startsWith("INSERT INTO announcements"));
  const secondInsert = second.prepared.find(item => item.sql.startsWith("INSERT INTO announcements"));
  assert.ok(firstInsert);
  assert.ok(secondInsert);
  assert.equal(firstInsert.values[1], secondInsert.values[1], "source_key must remain stable");
  assert.equal(firstInsert.values[0], secondInsert.values[0], "announcement ID must remain stable");
  assert.equal(secondInsert.values[2], "로드 투 플레이어 안내 (수정)");
  assert.equal(secondInsert.values[3], "https://pokemonkorea.co.kr/road_to_player/menu841");
});

test("stable sourceId must be namespaced and contain only safe identifier characters", async () => {
  const { env, batches } = makeEnv();
  const response = await sync(env, [{
    ...base,
    sourceId: "road to player",
    url: "https://pokemonkorea.co.kr/road_to_player/menu841",
  }]);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "invalid_announcement" });
  assert.equal(batches.length, 0, "invalid identity must not reach the database");
});

test("announcements without sourceId retain URL-path identity", async () => {
  const a = makeEnv();
  const b = makeEnv();
  const urlA = "https://www.pokemoncard.co.kr/_news?id=21589&utm_source=one";
  const urlB = "https://www.pokemoncard.co.kr/_news?id=21589&utm_source=two";
  assert.equal((await sync(a.env, [{ ...base, url: urlA }])).status, 200);
  assert.equal((await sync(b.env, [{ ...base, url: urlB }])).status, 200);
  const insertA = a.prepared.find(item => item.sql.startsWith("INSERT INTO announcements"));
  const insertB = b.prepared.find(item => item.sql.startsWith("INSERT INTO announcements"));
  assert.equal(insertA.values[1], insertB.values[1], "tracking query parameters must not change identity");
});

test("explicit event details are persisted as JSON for tournament/event announcements only", async () => {
  const { env, prepared } = makeEnv();
  const details = {
    schedule: "2026년 12월 27일 14:00",
    venue: "포켓몬 카드샵 송도",
    registration: "온라인 예약",
    fee: "무료",
  };
  const response = await sync(env, [{
    ...base,
    sourceId: "pokemonkorea:tournament:53001",
    url: "https://pokemonkorea.co.kr/news/2/53001",
    eventDetails: details,
  }]);
  assert.equal(response.status, 200);
  const insert = prepared.find(item => item.sql.startsWith("INSERT INTO announcements"));
  assert.ok(insert);
  assert.equal(JSON.parse(insert.values[10]), JSON.stringify(details));
});

test("event details reject unknown keys, non-string values, and product categories", async () => {
  for (const [kind, eventDetails] of [
    ["tournament", { secret: "unexpected" }],
    ["official_event", { venue: 42 }],
    ["product", { venue: "not applicable" }],
  ]) {
    const { env, batches } = makeEnv();
    const response = await sync(env, [{
      ...base,
      kind,
      url: "https://pokemonkorea.co.kr/news/2/53002",
      eventDetails,
    }]);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_announcement" });
    assert.equal(batches.length, 0);
  }
});
