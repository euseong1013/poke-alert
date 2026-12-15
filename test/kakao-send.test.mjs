import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SENDER = path.join(ROOT, 'kakao-send.mjs');
const MOCK = path.join(HERE, 'kakao-send.mock.mjs');

const target = {
  type: 'new',
  kind: 'product',
  title: '테스트 카드 상품',
  url: 'https://pokemonkorea.co.kr/news/123',
  date: '2026년 12월 15일'
};

function runSender({ pending = [], responses = [], extraEnv = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poke-alert-kakao-test-'));
  const statePath = path.join(dir, 'state.json');
  const dataPath = path.join(dir, 'data.json');
  const logPath = path.join(dir, 'calls.jsonl');

  fs.writeFileSync(statePath, JSON.stringify({ pending, sent: [] }, null, 2));
  fs.writeFileSync(dataPath, JSON.stringify({ kakao: { state: 'unknown' } }, null, 2));

  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  delete env.GH_TOKEN;
  Object.assign(env, {
    KAKAO_REST_API_KEY: 'fake-rest-key',
    KAKAO_REFRESH_TOKEN: 'fake-refresh-token',
    KAKAO_SEND_GAP_MS: '0',
    MONITOR_STATE: statePath,
    MONITOR_DATA: dataPath,
    POKE_TEST_LOG: logPath,
    POKE_TEST_RESPONSES: JSON.stringify(responses),
    ...extraEnv
  });

  const result = spawnSync(process.execPath, ['--import', MOCK, SENDER], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 15000
  });

  const calls = fs.existsSync(logPath)
    ? fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
    : [];

  return {
    result,
    calls,
    state: JSON.parse(fs.readFileSync(statePath, 'utf8')),
    data: JSON.parse(fs.readFileSync(dataPath, 'utf8')),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

const tokenOk = { status: 200, body: { access_token: 'fake-access-token' } };
const sendOk = { status: 200, body: { result_code: 0 } };

test('대기 알림이 없으면 네트워크를 호출하지 않는다', () => {
  const run = runSender();
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 0);
  } finally {
    run.cleanup();
  }
});

test('발송 대상이 아닌 항목은 보존하고 전송하지 않는다', () => {
  const notice = { type: 'new', kind: 'notice', title: '일반 공지', url: 'https://example.com' };
  const run = runSender({ pending: [notice] });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.deepEqual(run.state.pending, [notice]);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 0);
  } finally {
    run.cleanup();
  }
});

test('성공 응답만 pending에서 제거하고 sent 장부에 기록한다', () => {
  const run = runSender({ pending: [target], responses: [tokenOk, sendOk] });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 2);
    assert.equal(run.state.pending.length, 0);
    assert.equal(run.state.sent.length, 1);
    assert.equal(run.state.sent[0].id, 'new|' + target.url);
    assert.equal(run.data.kakao.state, 'connected');
  } finally {
    run.cleanup();
  }
});

test('HTTP 5xx 발송 결과는 불확실로 남기고 같은 실행에서 재발송하지 않는다', () => {
  const run = runSender({
    pending: [target],
    responses: [tokenOk, { status: 503, body: { message: 'temporary error' } }]
  });
  try {
    assert.equal(run.result.status, 1);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 2);
    assert.equal(run.state.pending.length, 1);
    assert.equal(run.state.pending[0].uncertain, 1);
    assert.equal('sending' in run.state.pending[0], false);
    assert.equal(run.state.sent.length, 0);
  } finally {
    run.cleanup();
  }
});

test('새 refresh token이 나오면 GitHub 인증이 없는 환경에서 발송을 중단한다', () => {
  const run = runSender({
    pending: [target],
    responses: [{
      status: 200,
      body: { access_token: 'fake-access-token', refresh_token: 'fake-rotated-refresh-token' }
    }]
  });
  try {
    assert.equal(run.result.status, 1);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 1);
    assert.equal(run.calls.some(call => call.type === 'spawnSync'), false);
    assert.equal(run.state.pending.length, 1);
    assert.equal(run.result.stdout.includes('fake-rotated-refresh-token'), false);
    assert.equal(run.result.stderr.includes('fake-rotated-refresh-token'), false);
  } finally {
    run.cleanup();
  }
});

test('GitHub Secret 갱신은 가짜 CLI만 호출한 뒤 메시지를 보낸다', () => {
  const run = runSender({
    pending: [target],
    responses: [{
      status: 200,
      body: { access_token: 'fake-access-token', refresh_token: 'fake-rotated-refresh-token' }
    }, sendOk],
    extraEnv: { GITHUB_ACTIONS: 'true', GH_TOKEN: 'fake-github-token' }
  });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    const cli = run.calls.filter(call => call.type === 'spawnSync');
    assert.equal(cli.length, 1);
    assert.equal(cli[0].command, 'gh');
    assert.ok(cli[0].args.includes('KAKAO_REFRESH_TOKEN'));
    assert.equal(cli[0].inputProvided, true);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 2);
    assert.equal(run.state.pending.length, 0);
    // The only permitted occurrence is the Actions masking directive itself.
    const stdoutWithoutMaskDirective = run.result.stdout.replace(
      '::add-mask::fake-rotated-refresh-token',
      ''
    );
    assert.equal(stdoutWithoutMaskDirective.includes('fake-rotated-refresh-token'), false);
    assert.equal(run.result.stderr.includes('fake-rotated-refresh-token'), false);
  } finally {
    run.cleanup();
  }
});

test('토큰 갱신 인증 실패 시 알림을 보존하고 발송 API를 호출하지 않는다', () => {
  const run = runSender({
    pending: [target],
    responses: [{ status: 401, body: { error: 'invalid_grant' } }]
  });
  try {
    assert.equal(run.result.status, 1);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 1);
    assert.equal(run.state.pending.length, 1);
    assert.equal(run.state.sent.length, 0);
  } finally {
    run.cleanup();
  }
});


test('HTTP 429는 Retry-After에 따라 안전하게 재시도한 뒤 성공 처리한다', () => {
  const run = runSender({
    pending: [target],
    responses: [
      tokenOk,
      { status: 429, headers: { 'retry-after': '0' }, body: { message: 'rate limited' } },
      sendOk
    ]
  });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 3);
    assert.equal(run.state.pending.length, 0);
    assert.equal(run.state.sent.length, 1);
  } finally {
    run.cleanup();
  }
});

test('전송 전 연결 실패는 안전 재시도하고 성공 응답을 받으면 완료한다', () => {
  const run = runSender({
    pending: [target],
    responses: [
      tokenOk,
      { throwCode: 'ENOTFOUND' },
      sendOk
    ]
  });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 3);
    assert.equal(run.state.pending.length, 0);
    assert.equal(run.state.sent.length, 1);
  } finally {
    run.cleanup();
  }
});

test('불확실 횟수가 3회가 되면 다음 실행에서 자동 발송을 보류한다', () => {
  const uncertainRun = runSender({
    pending: [{ ...target, uncertain: 2 }],
    responses: [
      tokenOk,
      { status: 503, body: { message: 'temporary error' } }
    ]
  });
  try {
    assert.equal(uncertainRun.result.status, 1);
    assert.equal(uncertainRun.state.pending.length, 1);
    assert.equal(uncertainRun.state.pending[0].uncertain, 3);
    assert.equal(uncertainRun.calls.filter(call => call.type === 'fetch').length, 2);
  } finally {
    uncertainRun.cleanup();
  }

  const heldRun = runSender({ pending: [{ ...target, uncertain: 3 }] });
  try {
    assert.equal(heldRun.result.status, 0);
    assert.equal(heldRun.calls.filter(call => call.type === 'fetch').length, 0);
    assert.equal(heldRun.state.pending.length, 1);
    assert.equal(heldRun.state.pending[0].uncertain, 3);
    assert.match(heldRun.data.kakao.message, /3번 불확실/);
  } finally {
    heldRun.cleanup();
  }
});

test('한 번의 실행에서는 최대 10건만 보내고 나머지는 pending에 남긴다', () => {
  const items = Array.from({ length: 12 }, (_, index) => ({
    ...target,
    title: `테스트 카드 상품 ${index + 1}`,
    url: `https://pokemonkorea.co.kr/news/${index + 1}`
  }));
  const run = runSender({
    pending: items,
    responses: [tokenOk, ...Array.from({ length: 10 }, () => sendOk)]
  });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.calls.filter(call => call.type === 'fetch').length, 11);
    assert.equal(run.state.sent.length, 10);
    assert.equal(run.state.pending.length, 2);
    assert.deepEqual(run.state.pending.map(item => item.url), items.slice(10).map(item => item.url));
  } finally {
    run.cleanup();
  }
});
