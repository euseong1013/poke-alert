
// POKÉ ALERT 카카오톡 알림 발송 (DAY 3)
// monitor.mjs가 data/state.json의 pending에 쌓아 둔 '새 포켓몬 카드 상품·추첨·응모 소식'을
// 카카오톡 '나에게 보내기'로 보냅니다. (monitor.yml에서 monitor.mjs 다음에 실행)
//
// 약속
//  - 보낼 알림이 없으면 카카오 서버를 호출하지 않습니다. (Secrets도 필요 없음)
//  - 보내는 대상은 type이 new/changed 이고 kind가 product/raffle 인 항목뿐입니다.
//  - 성공한 알림은 pending에서 제거하고 sent 장부에 기록합니다.
//  - 실패한 알림은 pending에 그대로 남겨 다음 실행에서 다시 시도합니다.
//  - 토큰·Secret은 코드에 쓰지 않고 환경변수(GitHub Secrets)로만 받습니다.
//  - 발송 결과는 전달됨 / 미전달 / 불확실로 구분합니다.
//  - 401은 토큰 문제라서 이번 실행의 발송을 전부 멈춥니다.
//
// 한계: 외부 API와 파일 저장 사이에 정확히 한 번 발송을 보장할 수는 없습니다.
//
// 환경변수
// KAKAO_REST_API_KEY, KAKAO_REFRESH_TOKEN (필수), KAKAO_CLIENT_SECRET (선택)
import fs from 'node:fs';
import path from 'node:path';

const STATE = process.env.MONITOR_STATE || 'data/state.json';
const DATA = process.env.MONITOR_DATA || 'docs/data.json';
const { KAKAO_REST_API_KEY: KEY, KAKAO_CLIENT_SECRET: SECRET, KAKAO_REFRESH_TOKEN: REFRESH } = process.env;

const HOME = 'https://euseong1013.github.io/poke-alert/';
const TOKEN_URL = 'https://kauth.kakao.com/oauth/token';
const SEND_URL = 'https://kapi.kakao.com/v2/api/talk/memo/default/send';

const SEND_TYPES = new Set(['new', 'changed']);
const SEND_KINDS = new Set(['product', 'raffle']);
const KIND_LABEL = { product: '카드 상품', raffle: '카드 추첨·응모' };
const MAX_PER_RUN = 10;
const MAX_SENT_KEPT = 300;
const MAX_TEXT = 200;
const MAX_CONSECUTIVE_FAIL = 2;
const MAX_UNCERTAIN = 3;
const MAX_RETRY_AFTER_MS = 60000;
const CONNECT_PHASE = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
const TLS_PHASE = /^(ERR_TLS|ERR_SSL|CERT_|DEPTH_ZERO|UNABLE_TO_|SELF_SIGNED)/;
const UNCERTAIN_KAKAO_CODES = new Set([-1, -603]);

const gapEnv = process.env.KAKAO_SEND_GAP_MS;
const GAP = gapEnv !== undefined && gapEnv !== '' && Number(gapEnv) >= 0 ? Number(gapEnv) : 1000;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const safe = v => String(v ?? '').replace(/[^\w.\-]/g, '').slice(0, 40);

function loadState() {
  if (!fs.existsSync(STATE)) return null;
  let raw;
  try { raw = fs.readFileSync(STATE, 'utf8'); } catch (e) { throw new Error(`${STATE}을(를) 읽을 수 없어요: ${e.message}`); }
  let st;
  try { st = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new Error(`${STATE}이(가) 올바른 JSON이 아니에요. 아무것도 보내지 않고 멈췄어요.`); }
  if (!isObj(st)) throw new Error(`${STATE}의 최상위가 객체가 아니에요. 아무것도 보내지 않고 멈췄어요.`);
  if (st.pending !== undefined && !(Array.isArray(st.pending) && st.pending.every(isObj))) throw new Error(`${STATE}의 pending 형식이 올바르지 않아요.`);
  if (st.sent !== undefined && !(Array.isArray(st.sent) && st.sent.every(x => isObj(x) && typeof x.id === 'string'))) throw new Error(`${STATE}의 sent 형식이 올바르지 않아요.`);
  return { ...st, pending: st.pending ?? [], sent: st.sent ?? [] };
}

function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(tmp, file);
  } catch (e) {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw e;
  }
}

function writeStatus(patch, removeKeys = []) {
  try {
    const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
    if (!isObj(data)) throw new Error('not object');
    const kakao = { ...(isObj(data.kakao) ? data.kakao : {}), ...patch };
    for (const k of removeKeys) delete kakao[k];
    data.kakao = kakao;
    writeAtomic(DATA, JSON.stringify(data, null, 2) + '\n');
  } catch {
    console.warn('화면 상태를 기록하지 못했어요. 발송 결과에는 영향 없어요.');
  }
}

const cleanText = s => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const isHttpUrl = u => {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:'; }
  catch { return false; }
};

const isTarget = p => SEND_TYPES.has(p.type) && SEND_KINDS.has(p.kind)
  && typeof p.title === 'string' && p.title.trim() !== ''
  && typeof p.url === 'string' && isHttpUrl(p.url);

const idOf = p => (p.type === 'changed' ? `changed|${p.url}|${p.to ?? ''}` : `new|${p.url}`);

function cutTitle(title, room) {
  if (title.length <= room) return title;
  const chars = Array.from(title);
  while (chars.length && (chars.join('') + '…').length > room) chars.pop();
  return chars.join('') + '…';
}

function buildText(p) {
  const resend = Number.isInteger(p.uncertain) && p.uncertain > 0 ? ' (재전송)' : '';
  const head = (p.type === 'changed'
    ? `[POKÉ ALERT] 포켓몬 ${KIND_LABEL[p.kind]} 소식이 수정됐어요`
    : `[POKÉ ALERT] 새 포켓몬 ${KIND_LABEL[p.kind]} 소식`) + resend;
  const meta = p.type === 'changed'
    ? (p.from && p.to ? `수정일 ${cleanText(p.from)} → ${cleanText(p.to)}` : '')
    : cleanText(p.date);
  const make = (title, withUrl) => [head, '', title, meta, withUrl ? p.url : ''].filter((l, i) => l !== '' || i === 1).join('\n');
  const title = cleanText(p.title);
  const full = make(title, true);
  if (full.length <= MAX_TEXT) return full;
  const room = MAX_TEXT - (make('\u0001', true).length - 1);
  if (room >= 12) return make(cutTitle(title, room), true);
  return make(cutTitle(title, MAX_TEXT - (make('\u0001', false).length - 1)), false);
}

const templateOf = p => ({
  object_type: 'text',
  text: buildText(p),
  link: { web_url: HOME, mobile_web_url: HOME },
  button_title: '화면 열기',
});

function parseRetryAfter(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : Math.max(0, t - Date.now());
}

async function post(url, params, headers = {}) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8', ...headers },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(20000),
    });
    let j = {};
    try { j = await r.json(); } catch {}
    return {
      status: r.status,
      j: isObj(j) ? j : {},
      retryAfterMs: parseRetryAfter(r.headers && r.headers.get ? r.headers.get('retry-after') : null)
    };
  } catch (e) {
    return { status: 0, j: {}, phase: failurePhase(e) };
  }
}

function failurePhase(e) {
  const code = e && e.cause && e.cause.code ? e.cause.code : e && e.code;
  return typeof code === 'string' && (CONNECT_PHASE.has(code) || TLS_PHASE.test(code)) ? 'not-sent' : 'unknown';
}

const retryable = s => s === 0 || s === 429 || s >= 500;

async function withRetry(fn, tries = 3) {
  let r;
  for (let i = 0; i < tries; i++) {
    r = await fn();
    if (!retryable(r.status)) return r;
    if (i < tries - 1) {
      const ra = r.status === 429 ? r.retryAfterMs : null;
      if (ra !== null && ra !== undefined && ra > MAX_RETRY_AFTER_MS) return r;
      await sleep(ra !== null && ra !== undefined ? ra : GAP * 2 * 2 ** i);
    }
  }
  return r;
}

async function refreshToken() {
  const r = await withRetry(() => post(TOKEN_URL, {
    grant_type: 'refresh_token',
    client_id: KEY,
    refresh_token: REFRESH,
    ...(SECRET ? { client_secret: SECRET } : {}),
  }));
  if (r.status !== 200 || typeof r.j.access_token !== 'string' || !r.j.access_token) {
    return { ok: false, error: `토큰 갱신 실패 (${r.status ? 'HTTP ' + r.status : '연결 실패'}, ${safe(r.j.error_code || r.j.error) || '코드 없음'})` };
  }
  return { ok: true, access: r.j.access_token, renewed: Boolean(r.j.refresh_token) };
}

function classifySend(r) {
  if (r.status === 200 && r.j.result_code === 0) return 'delivered';
  if (r.status === 401 || r.j.code === -401) return 'auth';
  if (r.status === 0) return r.phase === 'not-sent' ? 'retry-safe' : 'uncertain';
  if (r.status === 429) return 'retry-safe';
  if (r.status >= 500) return 'uncertain';
  if (UNCERTAIN_KAKAO_CODES.has(r.j.code)) return 'uncertain';
  if (r.status === 200) return Number.isInteger(r.j.result_code) ? 'rejected' : 'uncertain';
  return 'rejected';
}

async function sendOne(access, p) {
  let r, kind, tooLong = false;
  for (let i = 0; i < 3; i++) {
    r = await post(SEND_URL, { template_object: JSON.stringify(templateOf(p)) }, { Authorization: 'Bearer ' + access });
    kind = classifySend(r);
    if (kind !== 'retry-safe') break;
    if (i < 2) {
      const ra = r.status === 429 ? r.retryAfterMs : null;
      if (ra !== null && ra !== undefined && ra > MAX_RETRY_AFTER_MS) { tooLong = true; break; }
      await sleep(ra !== null && ra !== undefined ? ra : GAP * 2 * 2 ** i);
    }
  }
  const code = safe(r.j.code ?? '없음');
  if (kind === 'delivered') return { ok: true };
  if (kind === 'auth') return { ok: false, auth: true, error: `인증 실패 (HTTP ${r.status}, 코드 ${code})` };
  if (kind === 'uncertain') {
    const what = r.status === 0 ? '응답 없음: 시간 초과/연결 끊김'
      : r.status === 200 ? 'HTTP 200이지만 성공 응답이 아님'
      : r.status >= 500 ? `HTTP ${r.status}: 처리 여부를 알 수 없음`
      : `HTTP ${r.status}, 코드 ${code}: 처리 여부를 알 수 없음`;
    return { ok: false, uncertain: true, error: `발송 결과 불확실 (${what})` };
  }
  if (tooLong) return { ok: false, error: 'HTTP 429, Retry-After가 너무 길어 이번 실행에서는 기다리지 않아요' };
  return { ok: false, error: r.status ? `HTTP ${r.status}, 코드 ${code}` : '연결 실패' };
}

async function main() {
  const now = new Date().toISOString();

  let st;
  try {
    st = loadState();
  } catch (e) {
    console.error('오류:', e.message);
    process.exitCode = 1;
    return;
  }

  if (!st || st.pending.length === 0) {
    console.log('보낼 알림이 없어요.');
    return;
  }

  const persist = () => writeAtomic(STATE, JSON.stringify(st, null, 2) + '\n');

  const sentIds = new Set(st.sent.map(x => x.id));
  const seenIds = new Set();
  const keep = [], queue = [];
  let ignored = 0, dropped = 0, held = 0, recovered = 0;

  for (const p of st.pending) {
    if (!isTarget(p)) { ignored++; keep.push(p); continue; }
    const id = idOf(p);
    if (sentIds.has(id) || seenIds.has(id)) { dropped++; continue; }
    seenIds.add(id);
    if (p.sending !== undefined) {
      delete p.sending;
      p.uncertain = (Number.isInteger(p.uncertain) ? p.uncertain : 0) + 1;
      p.lastError = '발송 결과 불확실 (이전 실행이 발송 도중 중단됨)';
      recovered++;
    }
    keep.push(p);
    if (Number.isInteger(p.uncertain) && p.uncertain >= MAX_UNCERTAIN) { held++; continue; }
    queue.push(p);
  }

  st.pending = keep;
  if (ignored) console.warn(`알림 대상이 아닌 항목 ${ignored}건은 pending에 그대로 뒀어요.`);
  if (dropped) console.log(`이미 보냈거나 중복인 알림 ${dropped}건은 정리했어요.`);
  if (recovered) console.warn(`이전 실행이 멈춘 알림 ${recovered}건은 결과 불확실로 처리해요.`);
  const heldMessage = `알림 ${held}건 보류 (발송 결과가 ${MAX_UNCERTAIN}번 불확실했어요. 카카오톡 수신 여부를 확인해 주세요)`;
  if (held) console.warn(heldMessage);

  const batch = queue.slice(0, MAX_PER_RUN);
  if (batch.length === 0) {
    if (dropped || recovered) {
      try { persist(); } catch (e) { console.error('저장 오류:', e.message); process.exitCode = 1; }
    }
    if (held) writeStatus({ checkedAt: now, state: 'error', message: heldMessage });
    console.log('새로 보낼 알림이 없어요.');
    return;
  }

  const finish = (statusPatch, removeKeys) => {
    writeStatus({ checkedAt: now, ...statusPatch }, removeKeys);
  };

  if (!KEY || !REFRESH) {
    console.error('Secrets가 비어 있어요. KAKAO_REST_API_KEY, KAKAO_REFRESH_TOKEN을 확인해 주세요.');
    try { persist(); } catch {}
    finish({ state: 'error', message: 'Secrets가 비어 있어요' });
    process.exitCode = 1;
    return;
  }

  const tok = await refreshToken();
  if (!tok.ok) {
    console.error(tok.error);
    try { persist(); } catch {}
    finish({ state: 'error', message: tok.error });
    process.exitCode = 1;
    return;
  }

  if (process.env.GITHUB_ACTIONS === 'true') console.log('::add-mask::' + tok.access);
  if (tok.renewed) console.log('주의: 새 리프레시 토큰이 발급됐어요. GitHub Secret 교체가 필요해요.');

  let sent = 0, failed = 0, uncertainN = 0, consecutive = 0;
  let authFailed = false, saveFailed = false, intentFailed = false;

  for (let i = 0; i < batch.length; i++) {
    if (consecutive >= MAX_CONSECUTIVE_FAIL) {
      console.warn('연속 실패로 이번 실행에서는 나머지를 보내지 않아요.');
      break;
    }

    const p = batch[i];
    p.sending = now;

    try {
      persist();
    } catch (e) {
      delete p.sending;
      intentFailed = true;
      console.error(`발송 전 기록 저장 실패: ${e.message}`);
      break;
    }

    const r = await sendOne(tok.access, p);

    if (r.ok) {
      st.pending = st.pending.filter(x => x !== p);
      st.sent = [...st.sent, { id: idOf(p), at: now }].slice(-MAX_SENT_KEPT);

      try {
        persist();
      } catch (e) {
        saveFailed = true;
        console.error(`발송 성공 후 기록 저장 실패: ${e.message}`);
        break;
      }

      sent++;
      consecutive = 0;
      console.log(`발송 성공: [${p.type}/${p.kind}] ${cleanText(p.title).slice(0, 60)}`);
    } else if (r.auth) {
      delete p.sending;
      authFailed = true;
      console.error(r.error);
      break;
    } else {
      delete p.sending;
      failed++;
      consecutive++;
      p.attempts = (Number.isInteger(p.attempts) ? p.attempts : 0) + 1;
      p.lastError = r.error;
      p.lastAttemptAt = now;

      if (r.uncertain) {
        uncertainN++;
        p.uncertain = (Number.isInteger(p.uncertain) ? p.uncertain : 0) + 1;
        console.error(`발송 결과 불확실: ${cleanText(p.title).slice(0, 60)} - ${r.error}`);
      } else {
        console.error(`발송 실패: ${cleanText(p.title).slice(0, 60)} - ${r.error}`);
      }
    }

    if (GAP && i < batch.length - 1) await sleep(GAP);
  }

  if (saveFailed) {
    finish({ state: 'error', message: '발송 후 기록 저장 실패', ...(sent ? { lastSentAt: now } : {}) });
    process.exitCode = 1;
    return;
  }

  if (intentFailed) {
    finish({ state: 'error', message: '발송 전 기록 저장 실패', ...(sent ? { lastSentAt: now } : {}) });
    process.exitCode = 1;
    return;
  }

  try { persist(); } catch (e) {
    console.error('저장 오류:', e.message);
    process.exitCode = 1;
  }

  const left = st.pending.filter(isTarget).length;
  const ok = !authFailed && failed === 0 && held === 0 && process.exitCode !== 1;
  const problems = [];

  if (authFailed) problems.push('발송 중 인증 실패');
  if (failed - uncertainN > 0) problems.push(`알림 ${failed - uncertainN}건 발송 실패`);
  if (uncertainN > 0) problems.push(`알림 ${uncertainN}건 발송 결과 불확실`);
  if (held > 0) problems.push(heldMessage);

  const patch = ok
    ? { state: 'connected', ...(sent ? { lastSentAt: now } : {}) }
    : { state: 'error', message: problems.join(' / ') || '발송 중 오류', ...(sent ? { lastSentAt: now } : {}) };

  const remove = [...(ok ? ['message'] : []), ...(tok.renewed ? [] : ['notice'])];
  if (tok.renewed) patch.notice = '새 리프레시 토큰이 발급됐어요. GitHub Secret 교체가 필요해요';
  finish(patch, remove);

  console.log(`발송 ${sent}건 성공, ${failed}건 실패, 보류 ${held}건, 대기 중 ${left}건`);
  if (authFailed || failed > 0) process.exitCode = 1;
}

main().catch(e => {
  console.error('예상하지 못한 오류:', e && e.message ? e.message : e);
  process.exitCode = 1;
});
