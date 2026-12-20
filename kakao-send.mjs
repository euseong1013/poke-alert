// POKÉ ALERT 카카오톡 알림 발송 (DAY 3)
// monitor.mjs가 data/state.json의 pending에 쌓아 둔 '새 포켓몬 카드 상품·추첨·응모 소식'을
// 카카오톡 '나에게 보내기'로 보냅니다.
//
// 약속
// - 보낼 알림이 없으면 카카오 서버를 호출하지 않습니다.
// - new/changed 및 product/raffle 항목만 발송합니다.
// - 성공한 알림은 pending에서 제거하고 sent 장부에 기록합니다.
// - 실패한 알림은 pending에 남겨 다음 실행에서 다시 시도합니다.
// - 토큰과 Secret은 코드나 로그에 기록하지 않습니다.
// - HTTP 200 + result_code 0만 전달 성공으로 인정합니다.
// - 발송 결과가 불확실하면 같은 실행에서 재발송하지 않습니다.
// - 불확실한 결과가 3번 쌓이면 자동 발송을 보류합니다.
// - 발송 직전에 sending 표시를 저장합니다.
// - 파일은 임시 파일에 기록하고 fsync 후 교체합니다.
//
// 리프레시 토큰 자동 갱신
// - 카카오가 새 refresh_token을 발급하면 GitHub Secret을 자동으로 교체합니다.
// - GitHub App 토큰(GH_TOKEN)을 사용합니다.
// - 새 토큰은 로그나 파일에 기록하지 않습니다.
// - Secret 저장에 실패하면 메시지 발송을 중단합니다.
//
// 환경변수
// KAKAO_REST_API_KEY, KAKAO_REFRESH_TOKEN: 필수
// KAKAO_CLIENT_SECRET: 선택
// GH_TOKEN: GitHub Actions에서 자동 전달
// MONITOR_STATE, MONITOR_DATA: 선택

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const STATE = process.env.MONITOR_STATE || 'data/state.json';
const DATA = process.env.MONITOR_DATA || 'docs/data.json';

const {
  KAKAO_REST_API_KEY: KEY,
  KAKAO_CLIENT_SECRET: SECRET,
  KAKAO_REFRESH_TOKEN: REFRESH
} = process.env;

const HOME = 'https://euseong1013.github.io/poke-alert/?source=kakao&v=20261220';
const TOKEN_URL = 'https://kauth.kakao.com/oauth/token';
const SEND_URL = 'https://kapi.kakao.com/v2/api/talk/memo/default/send';

const SEND_TYPES = new Set(['new', 'changed']);
const SEND_KINDS = new Set(['product', 'raffle']);

const KIND_LABEL = {
  product: '카드 상품',
  raffle: '카드 추첨·응모'
};

const MAX_PER_RUN = 10;
const MAX_SENT_KEPT = 300;
const MAX_TEXT = 200;
const MAX_CONSECUTIVE_FAIL = 2;
const MAX_UNCERTAIN = 3;
const MAX_RETRY_AFTER_MS = 60000;

const CONNECT_PHASE = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT'
]);

const TLS_PHASE = /^(ERR_TLS|ERR_SSL|CERT_|DEPTH_ZERO|UNABLE_TO_|SELF_SIGNED)/;

const UNCERTAIN_KAKAO_CODES = new Set([-1, -603]);

const gapEnv = process.env.KAKAO_SEND_GAP_MS;
const GAP = gapEnv !== undefined && gapEnv !== '' && Number(gapEnv) >= 0
  ? Number(gapEnv)
  : 1000;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const isObj = value =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value);

const safe = value =>
  String(value ?? '').replace(/[^\w.\-]/g, '').slice(0, 40);


// ── 파일 읽기 및 쓰기 ───────────────────────────────────

function loadState() {
  if (!fs.existsSync(STATE)) return null;

  let raw;

  try {
    raw = fs.readFileSync(STATE, 'utf8');
  } catch (error) {
    throw new Error(`${STATE}을(를) 읽을 수 없어요: ${error.message}`);
  }

  let state;

  try {
    state = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(
      `${STATE}이(가) 올바른 JSON이 아니에요. 아무것도 보내지 않고 멈췄어요.`
    );
  }

  if (!isObj(state)) {
    throw new Error('state.json의 최상위 형식이 올바르지 않아요.');
  }

  if (
    state.pending !== undefined &&
    !(
      Array.isArray(state.pending) &&
      state.pending.every(isObj)
    )
  ) {
    throw new Error('state.json의 pending 형식이 올바르지 않아요.');
  }

  if (
    state.sent !== undefined &&
    !(
      Array.isArray(state.sent) &&
      state.sent.every(item => isObj(item) && typeof item.id === 'string')
    )
  ) {
    throw new Error('state.json의 sent 형식이 올바르지 않아요.');
  }

  return {
    ...state,
    pending: state.pending ?? [],
    sent: state.sent ?? []
  };
}


function writeAtomic(file, content) {
  const temporary = `${file}.tmp-${process.pid}-${Date.now()}`;

  let fd;

  try {
    fd = fs.openSync(temporary, 'w');

    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);

    fs.closeSync(fd);
    fd = undefined;

    fs.renameSync(temporary, file);

  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }

    try {
      fs.rmSync(temporary, { force: true });
    } catch {}

    throw error;
  }
}


function writeStatus(patch, removeKeys = []) {
  try {
    const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));

    if (!isObj(data)) {
      throw new Error('data.json 형식 오류');
    }

    const kakao = {
      ...(isObj(data.kakao) ? data.kakao : {}),
      ...patch
    };

    for (const key of removeKeys) {
      delete kakao[key];
    }

    data.kakao = kakao;

    writeAtomic(
      DATA,
      JSON.stringify(data, null, 2) + '\n'
    );

  } catch {
    console.warn(
      '화면 상태를 기록하지 못했어요. 발송 결과에는 영향 없어요.'
    );
  }
}


// ── 메시지 만들기 ───────────────────────────────────────

const cleanText = value =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const isHttpUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

const isTarget = item =>
  SEND_TYPES.has(item.type) &&
  SEND_KINDS.has(item.kind) &&
  typeof item.title === 'string' &&
  item.title.trim() !== '' &&
  typeof item.url === 'string' &&
  isHttpUrl(item.url);

const idOf = item =>
  item.type === 'changed'
    ? `changed|${item.url}|${item.to ?? ''}`
    : `new|${item.url}`;


function cutTitle(title, room) {
  if (title.length <= room) return title;

  const chars = Array.from(title);

  while (chars.length && (chars.join('') + '…').length > room) {
    chars.pop();
  }

  return chars.join('') + '…';
}


function buildText(item) {
  const resend =
    Number.isInteger(item.uncertain) && item.uncertain > 0
      ? ' (재전송)'
      : '';

  const head = (
    item.type === 'changed'
      ? `[POKÉ ALERT] 포켓몬 ${KIND_LABEL[item.kind]} 소식이 수정됐어요`
      : `[POKÉ ALERT] 새 포켓몬 ${KIND_LABEL[item.kind]} 소식`
  ) + resend;

  const meta = item.type === 'changed'
    ? (
        item.from && item.to
          ? `수정일 ${cleanText(item.from)} → ${cleanText(item.to)}`
          : ''
      )
    : cleanText(item.date);

  const make = (title, withUrl) =>
    [head, '', title, meta, withUrl ? item.url : '']
      .filter((line, index) => line !== '' || index === 1)
      .join('\n');

  const title = cleanText(item.title);
  const full = make(title, true);

  if (full.length <= MAX_TEXT) {
    return full;
  }

  const room = MAX_TEXT - (make('\u0001', true).length - 1);

  if (room >= 12) {
    return make(cutTitle(title, room), true);
  }

  return make(
    cutTitle(title, MAX_TEXT - (make('\u0001', false).length - 1)),
    false
  );
}


const templateOf = item => ({
  object_type: 'text',
  text: buildText(item),
  link: {
    web_url: HOME,
    mobile_web_url: HOME
  },
  button_title: '화면 열기'
});


// ── 카카오 API ──────────────────────────────────────────

function parseRetryAfter(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const text = String(value).trim();

  if (/^\d+$/.test(text)) {
    return Number(text) * 1000;
  }

  const time = Date.parse(text);

  return Number.isNaN(time)
    ? null
    : Math.max(0, time - Date.now());
}


async function post(url, params, headers = {}) {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
        ...headers
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(20000)
    });

    let json = {};

    try {
      json = await response.json();
    } catch {}

    return {
      status: response.status,
      j: isObj(json) ? json : {},
      retryAfterMs: parseRetryAfter(
        response.headers?.get?.('retry-after')
      )
    };

  } catch (error) {
    return {
      status: 0,
      j: {},
      phase: failurePhase(error)
    };
  }
}


function failurePhase(error) {
  const code =
    error?.cause?.code ||
    error?.code;

  return (
    typeof code === 'string' &&
    (CONNECT_PHASE.has(code) || TLS_PHASE.test(code))
  )
    ? 'not-sent'
    : 'unknown';
}


const retryable = status =>
  status === 0 ||
  status === 429 ||
  status >= 500;


async function withRetry(fn, tries = 3) {
  let result;

  for (let i = 0; i < tries; i++) {
    result = await fn();

    if (!retryable(result.status)) {
      return result;
    }

    if (i < tries - 1) {
      const retryAfter =
        result.status === 429
          ? result.retryAfterMs
          : null;

      if (
        retryAfter !== null &&
        retryAfter !== undefined &&
        retryAfter > MAX_RETRY_AFTER_MS
      ) {
        return result;
      }

      await sleep(
        retryAfter !== null && retryAfter !== undefined
          ? retryAfter
          : GAP * 2 * 2 ** i
      );
    }
  }

  return result;
}


// ── 카카오 토큰 갱신 ────────────────────────────────────

async function refreshToken() {
  const result = await withRetry(() =>
    post(TOKEN_URL, {
      grant_type: 'refresh_token',
      client_id: KEY,
      refresh_token: REFRESH,
      ...(SECRET ? { client_secret: SECRET } : {})
    })
  );

  if (
    result.status !== 200 ||
    typeof result.j.access_token !== 'string' ||
    !result.j.access_token
  ) {
    return {
      ok: false,
      error: `토큰 갱신 실패 (${
        result.status
          ? 'HTTP ' + result.status
          : '연결 실패'
      }, ${safe(result.j.error_code || result.j.error) || '코드 없음'})`
    };
  }

  const rotatedRefresh =
    typeof result.j.refresh_token === 'string' &&
    result.j.refresh_token.trim()
      ? result.j.refresh_token
      : null;

  return {
    ok: true,
    access: result.j.access_token,
    refresh: rotatedRefresh,
    renewed: Boolean(rotatedRefresh)
  };
}


// ── GitHub Secret 자동 갱신 ─────────────────────────────

async function updateGitHubRefreshSecret(newRefreshToken) {
  if (!newRefreshToken) {
    return {
      ok: true,
      updated: false
    };
  }

  if (
    process.env.GITHUB_ACTIONS !== 'true' ||
    !process.env.GH_TOKEN
  ) {
    return {
      ok: false,
      error: '새 카카오 리프레시 토큰을 저장할 GitHub 인증 환경이 없어요.'
    };
  }

  // 새 토큰이 Actions 로그에 노출되지 않도록 마스킹합니다.
  console.log('::add-mask::' + newRefreshToken);

  let lastError = null;

  // GitHub Secret 저장을 최대 3번 시도합니다.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = spawnSync(
      'gh',
      [
        'secret',
        'set',
        'KAKAO_REFRESH_TOKEN',
        '--repo',
        'euseong1013/poke-alert'
      ],
      {
        input: newRefreshToken,
        encoding: 'utf8',
        timeout: 30000,
        windowsHide: true,
        env: process.env
      }
    );

    if (!result.error && result.status === 0) {
      console.log('GitHub KAKAO_REFRESH_TOKEN Secret 자동 업데이트 성공.');

      return {
        ok: true,
        updated: true
      };
    }

    // CLI의 출력에는 민감한 값이 섞일 수 있으므로 출력하지 않습니다.
    lastError = result.error
      ? result.error.code || 'CLI 실행 오류'
      : `종료 코드 ${result.status}`;

    if (attempt < 3) {
      await sleep(1000 * attempt);
    }
  }

  return {
    ok: false,
    error: `GitHub KAKAO_REFRESH_TOKEN Secret 업데이트 실패 (${lastError || '원인 불명'}).`
  };
}


// ── 발송 응답 분류 ──────────────────────────────────────

function classifySend(result) {
  if (
    result.status === 200 &&
    result.j.result_code === 0
  ) {
    return 'delivered';
  }

  if (
    result.status === 401 ||
    result.j.code === -401
  ) {
    return 'auth';
  }

  if (result.status === 0) {
    return result.phase === 'not-sent'
      ? 'retry-safe'
      : 'uncertain';
  }

  if (result.status === 429) {
    return 'retry-safe';
  }

  if (result.status >= 500) {
    return 'uncertain';
  }

  if (UNCERTAIN_KAKAO_CODES.has(result.j.code)) {
    return 'uncertain';
  }

  if (result.status === 200) {
    return Number.isInteger(result.j.result_code)
      ? 'rejected'
      : 'uncertain';
  }

  return 'rejected';
}


async function sendOne(access, item) {
  let result;
  let kind;
  let tooLong = false;

  for (let i = 0; i < 3; i++) {
    result = await post(
      SEND_URL,
      {
        template_object: JSON.stringify(templateOf(item))
      },
      {
        Authorization: 'Bearer ' + access
      }
    );

    kind = classifySend(result);

    if (kind !== 'retry-safe') {
      break;
    }

    if (i < 2) {
      const retryAfter =
        result.status === 429
          ? result.retryAfterMs
          : null;

      if (
        retryAfter !== null &&
        retryAfter !== undefined &&
        retryAfter > MAX_RETRY_AFTER_MS
      ) {
        tooLong = true;
        break;
      }

      await sleep(
        retryAfter !== null && retryAfter !== undefined
          ? retryAfter
          : GAP * 2 * 2 ** i
      );
    }
  }

  const code = safe(result.j.code ?? '없음');

  if (kind === 'delivered') {
    return { ok: true };
  }

  if (kind === 'auth') {
    return {
      ok: false,
      auth: true,
      error: `인증 실패 (HTTP ${result.status}, 코드 ${code})`
    };
  }

  if (kind === 'uncertain') {
    const what =
      result.status === 0
        ? '응답 없음: 시간 초과/연결 끊김'
        : result.status === 200
          ? 'HTTP 200이지만 성공 응답이 아님'
          : result.status >= 500
            ? `HTTP ${result.status}: 처리 여부를 알 수 없음`
            : `HTTP ${result.status}, 코드 ${code}: 처리 여부를 알 수 없음`;

    return {
      ok: false,
      uncertain: true,
      error: `발송 결과 불확실 (${what})`
    };
  }

  if (tooLong) {
    return {
      ok: false,
      error: 'HTTP 429, Retry-After가 너무 길어 이번 실행에서는 기다리지 않아요'
    };
  }

  return {
    ok: false,
    error: result.status
      ? `HTTP ${result.status}, 코드 ${code}`
      : '연결 실패'
  };
}


// ── 본 작업 ─────────────────────────────────────────────

async function main() {
  const now = new Date().toISOString();

  let state;

  try {
    state = loadState();
  } catch (error) {
    console.error('오류:', error.message);
    process.exitCode = 1;
    return;
  }

  if (!state || state.pending.length === 0) {
    console.log('보낼 알림이 없어요.');
    return;
  }

  const persist = () =>
    writeAtomic(
      STATE,
      JSON.stringify(state, null, 2) + '\n'
    );


  // 1. 발송 대상 분류

  const sentIds = new Set(state.sent.map(item => item.id));
  const seenIds = new Set();

  const keep = [];
  const queue = [];

  let ignored = 0;
  let dropped = 0;
  let held = 0;
  let recovered = 0;

  for (const item of state.pending) {
    if (!isTarget(item)) {
      ignored++;
      keep.push(item);
      continue;
    }

    const id = idOf(item);

    if (sentIds.has(id) || seenIds.has(id)) {
      dropped++;
      continue;
    }

    seenIds.add(id);

    if (item.sending !== undefined) {
      delete item.sending;

      item.uncertain =
        (Number.isInteger(item.uncertain) ? item.uncertain : 0) + 1;

      item.lastError =
        '발송 결과 불확실 (이전 실행이 발송 도중 중단됨)';

      recovered++;
    }

    keep.push(item);

    if (
      Number.isInteger(item.uncertain) &&
      item.uncertain >= MAX_UNCERTAIN
    ) {
      held++;
      continue;
    }

    queue.push(item);
  }

  state.pending = keep;

  if (ignored) {
    console.warn(
      `알림 대상이 아닌 항목 ${ignored}건은 보내지 않고 pending에 그대로 뒀어요.`
    );
  }

  if (dropped) {
    console.log(
      `이미 보냈거나 중복인 알림 ${dropped}건은 보내지 않고 정리했어요.`
    );
  }

  if (recovered) {
    console.warn(
      `이전 실행이 발송 도중 멈춘 알림 ${recovered}건은 발송 결과 불확실로 처리해요.`
    );
  }

  const heldMessage =
    `알림 ${held}건 보류 (발송 결과가 ${MAX_UNCERTAIN}번 불확실했어요. 카카오톡에 왔는지 확인한 뒤 state.json의 해당 항목을 정리해 주세요)`;

  if (held) {
    console.warn(heldMessage);
  }

  const batch = queue.slice(0, MAX_PER_RUN);

  if (batch.length === 0) {
    if (dropped || recovered) {
      try {
        persist();
      } catch (error) {
        console.error('저장 오류:', error.message);
        process.exitCode = 1;
      }
    }

    if (held) {
      writeStatus({
        checkedAt: now,
        state: 'error',
        message: heldMessage
      });
    }

    console.log('새로 보낼 알림이 없어요.');
    return;
  }


  const finish = (statusPatch, removeKeys) => {
    writeStatus(
      {
        checkedAt: now,
        ...statusPatch
      },
      removeKeys
    );
  };


  // 2. Secrets 및 토큰 준비

  if (!KEY || !REFRESH) {
    console.error(
      'Secrets가 비어 있어요. KAKAO_REST_API_KEY, KAKAO_REFRESH_TOKEN을 확인해 주세요.'
    );

    try {
      persist();
    } catch {}

    finish({
      state: 'error',
      message: 'Secrets가 비어 있어요'
    });

    process.exitCode = 1;
    return;
  }


  const tok = await refreshToken();

  if (!tok.ok) {
    console.error(
      tok.error,
      '(알림은 pending에 그대로 남아 있어요)'
    );

    try {
      persist();
    } catch {}

    finish({
      state: 'error',
      message: tok.error
    });

    process.exitCode = 1;
    return;
  }


  // 액세스 토큰을 Actions 로그에서 마스킹합니다.

  if (process.env.GITHUB_ACTIONS === 'true') {
    console.log('::add-mask::' + tok.access);
  }


  // 3. 새 리프레시 토큰이 있으면 GitHub Secret 자동 갱신

  const secretUpdate =
    await updateGitHubRefreshSecret(tok.refresh);

  if (!secretUpdate.ok) {
    console.error(
      secretUpdate.error,
      '(알림은 pending에 그대로 남아 있어요)'
    );

    try {
      persist();
    } catch {}

    finish({
      state: 'error',
      message: '새 카카오 리프레시 토큰을 GitHub Secret에 저장하지 못해 발송을 중단했어요.'
    });

    process.exitCode = 1;
    return;
  }

  if (secretUpdate.updated) {
    console.log(
      '카카오 리프레시 토큰 갱신 및 GitHub Secret 저장 완료.'
    );
  }


  // 4. 카카오톡 발송

  let sent = 0;
  let failed = 0;
  let uncertainN = 0;
  let consecutive = 0;

  let authFailed = false;
  let saveFailed = false;
  let intentFailed = false;

  for (let i = 0; i < batch.length; i++) {
    if (consecutive >= MAX_CONSECUTIVE_FAIL) {
      console.warn(
        '연속으로 실패해서 이번 실행에서는 나머지를 보내지 않아요.'
      );
      break;
    }

    const item = batch[i];

    item.sending = now;

    try {
      persist();
    } catch (error) {
      delete item.sending;

      intentFailed = true;

      console.error(
        `발송 전 기록을 저장하지 못해서 멈춰요: ${error.message}`
      );

      break;
    }

    const result = await sendOne(tok.access, item);

    if (result.ok) {
      state.pending = state.pending.filter(
        entry => entry !== item
      );

      state.sent = [
        ...state.sent,
        {
          id: idOf(item),
          at: now
        }
      ].slice(-MAX_SENT_KEPT);

      try {
        persist();
      } catch (error) {
        saveFailed = true;

        console.error(
          `카카오톡 발송은 성공했지만 기록 저장에 실패했어요: ${error.message}`
        );

        break;
      }

      sent++;
      consecutive = 0;

      console.log(
        `발송 성공: [${item.type}/${item.kind}] ${cleanText(item.title).slice(0, 60)}`
      );

    } else if (result.auth) {
      delete item.sending;

      authFailed = true;

      console.error(
        result.error,
        '(남은 알림은 pending에 그대로 남아 있어요)'
      );

      break;

    } else {
      delete item.sending;

      failed++;
      consecutive++;

      item.attempts =
        (Number.isInteger(item.attempts) ? item.attempts : 0) + 1;

      item.lastError = result.error;
      item.lastAttemptAt = now;

      if (result.uncertain) {
        uncertainN++;

        item.uncertain =
          (Number.isInteger(item.uncertain) ? item.uncertain : 0) + 1;

        console.error(
          `발송 결과 불확실: [${item.type}/${item.kind}] ${cleanText(item.title).slice(0, 60)} - ${result.error}`
        );

      } else {
        console.error(
          `발송 실패: [${item.type}/${item.kind}] ${cleanText(item.title).slice(0, 60)} - ${result.error}`
        );
      }
    }

    if (GAP && i < batch.length - 1) {
      await sleep(GAP);
    }
  }


  // 5. 저장 오류 확인

  if (saveFailed) {
    finish({
      state: 'error',
      message: '발송 후 기록 저장 실패',
      ...(sent ? { lastSentAt: now } : {})
    });

    process.exitCode = 1;
    return;
  }

  if (intentFailed) {
    finish({
      state: 'error',
      message: '발송 전 기록 저장 실패'
    });

    process.exitCode = 1;
    return;
  }

  try {
    persist();
  } catch (error) {
    console.error('저장 오류:', error.message);
    process.exitCode = 1;
  }


  // 6. 화면 상태 기록

  const left = state.pending.filter(isTarget).length;

  const ok =
    !authFailed &&
    failed === 0 &&
    held === 0 &&
    process.exitCode !== 1;

  const problems = [];

  if (authFailed) {
    problems.push('발송 중 인증 실패');
  }

  if (failed - uncertainN > 0) {
    problems.push(
      `알림 ${failed - uncertainN}건 발송 실패 (다음 실행에서 다시 시도)`
    );
  }

  if (uncertainN > 0) {
    problems.push(
      `알림 ${uncertainN}건 발송 결과 불확실 (다음 실행에서 재시도)`
    );
  }

  if (held > 0) {
    problems.push(heldMessage);
  }

  const patch = ok
    ? {
        state: 'connected',
        ...(sent ? { lastSentAt: now } : {})
      }
    : {
        state: 'error',
        message: problems.join(' / ') || '발송 중 오류',
        ...(sent ? { lastSentAt: now } : {})
      };

  const remove = [
    ...(ok ? ['message'] : []),
    ...(tok.renewed ? [] : ['notice'])
  ];

  if (tok.renewed) {
    patch.notice =
      '새 리프레시 토큰이 발급됐고 GitHub Secret에 자동 저장됐어요.';
  }

  finish(patch, remove);

  console.log(
    `발송 ${sent}건 성공, ${failed}건 실패, 보류 ${held}건, 대기 중 ${left}건`
  );

  if (authFailed || failed > 0) {
    process.exitCode = 1;
  }
}


main().catch(error => {
  console.error(
    '예상하지 못한 오류:',
    error && error.message ? error.message : error
  );

  process.exitCode = 1;
});
