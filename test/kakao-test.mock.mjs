import fs from 'node:fs';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const logFile = process.env.POKE_KAKAO_TEST_LOG;
const responses = JSON.parse(process.env.POKE_KAKAO_TEST_RESPONSES || '[]');
let responseIndex = 0;

function record(entry) {
  if (logFile) fs.appendFileSync(logFile, JSON.stringify(entry) + '\n');
}

globalThis.fetch = async url => {
  record({ type: 'fetch', url: String(url) });
  if (responseIndex >= responses.length) throw new Error('Unexpected fetch');
  const next = responses[responseIndex++];
  return {
    status: next.status,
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
  return {
    status: Number(process.env.POKE_KAKAO_TEST_GH_STATUS ?? 0),
    error: process.env.POKE_KAKAO_TEST_GH_ERROR ? new Error('mocked CLI failure') : undefined,
    stdout: '',
    stderr: ''
  };
};
syncBuiltinESMExports();
