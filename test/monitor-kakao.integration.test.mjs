// 통합 테스트: 가짜 공식 소식 → monitor pending → 가짜 카카오 응답 → sent 장부
// 실제 네트워크, GitHub CLI, 카카오톡, 운영 state/data 파일을 사용하지 않습니다.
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

const NAV = '<nav><a href="/news/">새로운 소식</a></nav>';
const li = ({ href, title, cat = '카드 게임', date, isNew = false }) =>
  `<li><a href="${href}">${isNew ? '<em>NEW</em> ' : ''}<span class="t">${title}</span> <span class="c">${cat}</span> <time>${date}</time></a></li>`;
const page = items => `<!doctype html><html><body>${NAV}<ul>${items.map(li).join('\n')}</ul></body></html>`;

const OLD_PRODUCT = {
  href: '/news/2/20001',
  title: '포켓몬 카드 게임 MEGA 확장팩 「기존 상품」 발매!',
  date: '2026년 12월 01일'
};
const OLD_NOTICE = {
  href: '/news/5/20002',
  title: '홈페이지 점검 안내',
  cat: '뉴스',
  date: '2026년 12월 02일'
};
const NEW_PRODUCT = {
  href: '/news/2/30001',
  title: '포켓몬 카드 게임 MEGA 확장팩 「통합 테스트 상품」 발매!',
  date: '2026년 12월 15일',
  isNew: true
};
const NEW_RAFFLE = {
  href: '/news/2/30002',
  title: '포켓몬 카드 게임 MEGA 프리미엄 덱 세트 추첨 응모 안내',
  date: '2026년 12월 15일',
  isNew: true
};

function run(command, args, env, cwd = ROOT) {
  return spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 30000
  });
}

test('가짜 신제품·추첨이 monitor에서 생성되어 sender의 가짜 성공 응답 후 sent로 이동한다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poke-alert-integration-'));
  try {
    const fixture = path.join(dir, 'fixture');
    fs.mkdirSync(fixture);
    const statePath = path.join(dir, 'state.json');
    const dataPath = path.join(dir, 'data.json');
    const logPath = path.join(dir, 'calls.jsonl');

    fs.writeFileSync(path.join(fixture, 'list.html'), page([OLD_PRODUCT, OLD_NOTICE]));
    const baseEnv = {
      ...process.env,
      MONITOR_FIXTURE: fixture,
      MONITOR_STATE: statePath,
      MONITOR_DATA: dataPath,
      MONITOR_NOW: "2026-12-20T12:00:00.000Z"
    };
    delete baseEnv.GITHUB_ACTIONS;
    delete baseEnv.GH_TOKEN;

    const baseline = run('monitor', [MONITOR], baseEnv);
    assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr);

    fs.writeFileSync(
      path.join(fixture, 'list.html'),
      page([NEW_PRODUCT, NEW_RAFFLE, OLD_PRODUCT, OLD_NOTICE])
    );
    const detected = run('monitor', [MONITOR], baseEnv);
    assert.equal(detected.status, 0, detected.stdout + detected.stderr);

    const detectedState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.deepEqual(
      detectedState.pending.map(item => [item.type, item.kind]),
      [['new', 'product'], ['new', 'raffle']]
    );

    const responses = [
      { status: 200, body: { access_token: 'fake-integration-access' } },
      { status: 200, body: { result_code: 0 } },
      { status: 200, body: { result_code: 0 } }
    ];
    const senderEnv = {
      ...baseEnv,
      KAKAO_REST_API_KEY: 'fake-rest-key',
      KAKAO_REFRESH_TOKEN: 'fake-refresh-token',
      KAKAO_SEND_GAP_MS: '0',
      POKE_TEST_LOG: logPath,
      POKE_TEST_RESPONSES: JSON.stringify(responses)
    };
    delete senderEnv.MONITOR_FIXTURE;

    const sent = run('sender', ['--import', MOCK, SENDER], senderEnv);
    assert.equal(sent.status, 0, sent.stdout + sent.stderr);

    const calls = fs.readFileSync(logPath, 'utf8')
      .trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    assert.equal(calls.filter(call => call.type === 'fetch').length, 3);
    assert.equal(calls.some(call => call.type === 'spawnSync'), false);

    const finalState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(finalState.pending.length, 0);
    assert.deepEqual(
      finalState.sent.map(item => item.id).sort(),
      [
        'new|https://pokemonkorea.co.kr/news/2/30001',
        'new|https://pokemonkorea.co.kr/news/2/30002'
      ].sort()
    );

    const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    assert.equal(data.products.some(item => /통합 테스트 상품/.test(item.title)), true);
    assert.equal(data.raffles.some(item => /프리미엄 덱 세트/.test(item.title)), true);
    assert.equal(data.kakao.state, 'connected');

    // 이미 pending이 비었으므로 후속 실행은 네트워크 없이 종료해야 합니다.
    const noWorkLog = path.join(dir, 'no-work.jsonl');
    const noWorkEnv = {
      ...senderEnv,
      POKE_TEST_LOG: noWorkLog,
      POKE_TEST_RESPONSES: '[]'
    };
    const noWork = run('sender', ['--import', MOCK, SENDER], noWorkEnv);
    assert.equal(noWork.status, 0, noWork.stdout + noWork.stderr);
    assert.equal(fs.existsSync(noWorkLog), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
