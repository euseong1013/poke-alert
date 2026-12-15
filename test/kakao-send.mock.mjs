// Test-only network and GitHub CLI isolation for kakao-send.mjs.
// This preload is used only by the child processes started in kakao-send.test.mjs.
import fs from 'node:fs';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const logFile = process.env.POKE_TEST_LOG;
const responses = JSON.parse(process.env.POKE_TEST_RESPONSES || '[]');
let responseIndex = 0;

function record(entry) {
  if (logFile) fs.appendFileSync(logFile, JSON.stringify(entry) + '\n');
}

globalThis.fetch = async url => {
  record({ type: 'fetch', url: String(url) });
  if (responseIndex >= responses.length) {
    throw new Error('Unexpected fetch: no mocked response remains');
  }
  const next = responses[responseIndex++];
  if (next.throwCode) {
    const error = new Error('mocked network failure');
    error.cause = { code: next.throwCode };
    throw error;
  }
  return {
    status: next.status,
    headers: { get: name => next.headers?.[String(name).toLowerCase()] ?? null },
    json: async () => next.body ?? {}
  };
};

childProcess.spawnSync = (command, args, options = {}) => {
  record({
    type: 'spawnSync',
    command: String(command),
    args: Array.isArray(args) ? args : [],
    inputProvided: typeof options.input === 'string' && options.input.length > 0
  });
  return { status: 0, signal: null, stdout: '', stderr: '' };
};
syncBuiltinESMExports();
