// POKÉ ALERT 전체 흐름 통합 테스트
// 가짜 홈페이지 → monitor.mjs → pending → kakao-send.mjs → 가짜 카카오 응답
// 실제 포켓몬코리아·카카오 서버에는 접속하지 않습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MONITOR = path.join(ROOT, 'monitor.mjs');
const SENDER = path.join(ROOT, 'kakao-send.mjs');
const MOCK = path.join(ROOT, 'test', 'kakao-send.mock.mjs');

test('새 카드 소식이 감지되어 카카오 발송 성공 기록까지 이어진다 (전체 가짜 환경)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poke-alert-pipeline-'));
  try {
    const fixture = path.join(dir, 'fixture');
    fs.mkdirSync(fixture);
    const state = path.join(dir, 'state.json');
    const data = path.join(dir, 'data.json');
    const calls = path.join(dir, 'calls.jsonl');

    const oldItem = {
      href: '/news/2/20001',
      title: '포켓몬 카드 게임 MEGA 확장팩 「기존상품」 발매!',
      date: '2026년 10월 01일'
    };
    const newItem = {
      href: '/news/2/30001',
      title: '포켓몬 카드 게임 MEGA 확장팩 「통합테스트상품」 발매!',
      date: '2026년 12월 17일'
    };
    const page = items => `<!doctype html><html><body>
      <nav><a href="/news/">새로운 소식</a></nav><ul>
      ${items.map(item => `<li><a href="${item.href}"><span class="t">${item.title}</span><span class="c">카드 게임</span><time>${item.date}</time></a></li>`).join('\n')}
      </ul></body></html>`;

    const writeFixture = items =>
      fs.writeFileSync(path.join(fixture, 'list.html'), page(items));

    const runMonitor = () => spawnSync(process.execPath, [MONITOR], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60000,
      env: {
        ...process.env,
        MONITOR_FIXTURE: fixture,
        MONITOR_STATE: state,
        MONITOR_DATA: data
      }
    });

    // 첫 실행은 기존 소식을 기준선으로 등록한다.
    writeFixture([oldItem]);
    let result = runMonitor();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(state, 'utf8')).pending, []);

    // 새 카드 상품이 나타나면 pending에 들어가야 한다.
    writeFixture([newItem, oldItem]);
    result = runMonitor();
    assert.equal(result.status, 0, result.stderr);

    const queued = JSON.parse(fs.readFileSync(state, 'utf8'));
    assert.equal(queued.pending.length, 1);
    assert.equal(queued.pending[0].kind, 'product');
    assert.equal(queued.pending[0].title, newItem.title);

    // 카카오 토큰·발송 응답은 모두 가짜로 대체한다.
    const env = {
      ...process.env,
      KAKAO_REST_API_KEY: 'fake-rest-key',
      KAKAO_REFRESH_TOKEN: 'fake-refresh-token',
      KAKAO_SEND_GAP_MS: '0',
      MONITOR_STATE: state,
      MONITOR_DATA: data,
      POKE_TEST_LOG: calls,
      POKE_TEST_RESPONSES: JSON.stringify([
        { status: 200, body: { access_token: 'fake-access-token' } },
        { status: 200, body: { result_code: 0 } }
      ])
    };
    delete env.GITHUB_ACTIONS;
    delete env.GH_TOKEN;

    result = spawnSync(process.execPath, ['--import', MOCK, SENDER], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: 15000
    });
    assert.equal(result.status, 0, result.stderr);

    const finalState = JSON.parse(fs.readFileSync(state, 'utf8'));
    assert.equal(finalState.pending.length, 0);
    assert.equal(finalState.sent.length, 1);
    assert.equal(finalState.sent[0].id, 'new|https://pokemonkorea.co.kr/news/2/30001');

    const apiCalls = fs.readFileSync(calls, 'utf8')
      .trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    assert.equal(apiCalls.filter(call => call.type === 'fetch').length, 2);
    assert.match(apiCalls[0].url, /kauth\.kakao\.com\/oauth\/token/);
    assert.match(apiCalls[1].url, /kapi\.kakao\.com\/v2\/api\/talk\/memo\/default\/send/);

    const screen = JSON.parse(fs.readFileSync(data, 'utf8'));
    assert.equal(screen.kakao.state, 'connected');
    assert.match(result.stdout, /발송 성공/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
