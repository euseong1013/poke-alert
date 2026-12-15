import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SCRIPT = path.join(ROOT, 'kakao-test.mjs');
const MOCK = path.join(HERE, 'kakao-test.mock.mjs');

function runTest({ responses, github = true, ghStatus = 0, ghError = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poke-alert-kakao-manual-'));
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(docs);
  const data = path.join(docs, 'data.json');
  const log = path.join(dir, 'calls.jsonl');
  fs.writeFileSync(data, JSON.stringify({ kakao: { state: 'unknown' }, monitor: { state: 'ok' } }));

  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  delete env.GH_TOKEN;
  Object.assign(env, {
    KAKAO_REST_API_KEY: 'fake-rest-key',
    KAKAO_REFRESH_TOKEN: 'fake-refresh-token',
    MONITOR_UNUSED: '1',
    POKE_KAKAO_TEST_LOG: log,
    POKE_KAKAO_TEST_RESPONSES: JSON.stringify(responses),
    POKE_KAKAO_TEST_GH_STATUS: String(ghStatus),
    POKE_KAKAO_TEST_GH_ERROR: ghError ? '1' : '',
  });
  if (github) {
    env.GITHUB_ACTIONS = 'true';
    env.GH_TOKEN = 'fake-github-token';
  }

  const result = spawnSync(process.execPath, ['--import', MOCK, SCRIPT], {
    cwd: dir,
    env,
    encoding: 'utf8',
    timeout: 10000
  });
  const calls = fs.existsSync(log)
    ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
    : [];
  return {
    result,
    calls,
    data: JSON.parse(fs.readFileSync(data, 'utf8')),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

const token = { status: 200, body: { access_token: 'fake-access-token' } };
const rotated = { status: 200, body: { access_token: 'fake-access-token', refresh_token: 'fake-rotated-refresh-token' } };
const sent = { status: 200, body: { result_code: 0 } };

test('새 refresh token이 없으면 GitHub Secret을 건드리지 않고 테스트 메시지를 보낸다', () => {
  const run = runTest({ responses: [token, sent] });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.calls.filter(x => x.type === 'spawnSync').length, 0);
    assert.equal(run.calls.filter(x => x.type === 'fetch').length, 2);
    assert.equal(run.data.kakao.state, 'connected');
  } finally { run.cleanup(); }
});

test('새 refresh token은 GitHub Secret에 저장한 다음에만 테스트 메시지를 보낸다', () => {
  const run = runTest({ responses: [rotated, sent] });
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    const cliIndex = run.calls.findIndex(x => x.type === 'spawnSync');
    const sendIndex = run.calls.findIndex(x => x.type === 'fetch' && x.url.includes('/talk/memo/'));
    assert.ok(cliIndex >= 0 && sendIndex > cliIndex, 'Secret 저장이 발송보다 먼저여야 함');
    const cli = run.calls[cliIndex];
    assert.equal(cli.command, 'gh');
    assert.ok(cli.args.includes('KAKAO_REFRESH_TOKEN'));
    assert.equal(cli.inputProvided, true);
    assert.equal(run.result.stdout.replace('::add-mask::fake-rotated-refresh-token', '').includes('fake-rotated-refresh-token'), false);
    assert.equal(run.result.stderr.includes('fake-rotated-refresh-token'), false);
    assert.equal(run.data.kakao.state, 'connected');
  } finally { run.cleanup(); }
});

test('새 refresh token이 나왔지만 GitHub 인증이 없으면 발송하지 않는다', () => {
  const run = runTest({ responses: [rotated], github: false });
  try {
    assert.equal(run.result.status, 1);
    assert.equal(run.calls.filter(x => x.type === 'spawnSync').length, 0);
    assert.equal(run.calls.filter(x => x.type === 'fetch').length, 1);
    assert.equal(run.data.kakao.state, 'error');
  } finally { run.cleanup(); }
});

test('GitHub Secret 저장에 실패하면 3회 시도하고 메시지를 보내지 않는다', () => {
  const run = runTest({ responses: [rotated], ghStatus: 1 });
  try {
    assert.equal(run.result.status, 1);
    assert.equal(run.calls.filter(x => x.type === 'spawnSync').length, 3);
    assert.equal(run.calls.filter(x => x.type === 'fetch').length, 1);
    assert.equal(run.data.kakao.state, 'error');
  } finally { run.cleanup(); }
});
