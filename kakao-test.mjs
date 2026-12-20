// 카카오톡 '나에게 보내기' 테스트 (GitHub Actions에서 수동 실행)
// 비밀값은 GitHub Secrets에서 환경변수로만 받습니다. 토큰과 응답 본문은 절대 출력하지 않습니다.
// 결과(연결됨/오류)는 docs/data.json의 "kakao" 항목에만 기록합니다. 비밀값은 기록하지 않습니다.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const {
  KAKAO_REST_API_KEY: key,
  KAKAO_CLIENT_SECRET: secret,
  KAKAO_REFRESH_TOKEN: refresh,
  GH_TOKEN: ghToken
} = process.env;
const DATA = 'docs/data.json';
const REPO = 'euseong1013/poke-alert';

function writeStatus(state, message) {
  try {
    const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
    data.kakao = {
      ...(data.kakao || {}),
      state,
      checkedAt: new Date().toISOString(),
      ...(message ? { message } : {}),
    };
    fs.writeFileSync(DATA, JSON.stringify(data, null, 2) + '\n');
    console.log('화면 상태 기록:', state);
  } catch {
    console.warn('화면 상태를 기록하지 못했어요 (data.json을 읽거나 쓸 수 없음). 발송 결과에는 영향 없어요.');
  }
}

function saveRotatedRefreshToken(token) {
  if (process.env.GITHUB_ACTIONS !== 'true' || !ghToken) return false;

  console.log('::add-mask::' + token);

  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = spawnSync(
      'gh',
      ['secret', 'set', 'KAKAO_REFRESH_TOKEN', '--repo', REPO],
      {
        input: token,
        encoding: 'utf8',
        timeout: 30000,
        windowsHide: true,
        env: process.env
      }
    );

    if (!result.error && result.status === 0) {
      console.log('GitHub KAKAO_REFRESH_TOKEN Secret 자동 업데이트 성공.');
      return true;
    }
  }

  return false;
}

if (!key || !refresh) {
  console.error('Secrets가 비어 있어요. KAKAO_REST_API_KEY, KAKAO_REFRESH_TOKEN 이름과 값을 확인해 주세요.');
  writeStatus('error', 'Secrets가 비어 있어요');
  process.exit(1);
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
    try { j = await r.json(); } catch { /* 본문이 JSON이 아니면 무시 */ }
    return { status: r.status, j };
  } catch (error) {
    return { status: 0, j: {}, networkCode: error?.cause?.code || error?.code || 'NETWORK_ERROR' };
  }
}

async function postTokenWithRetry(url, params) {
  const safeConnectErrors = new Set([
    'UND_ERR_CONNECT_TIMEOUT',
    'EAI_AGAIN',
    'ENOTFOUND',
  ]);

  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await post(url, params);
    if (result.status !== 0 || !safeConnectErrors.has(result.networkCode)) {
      return result;
    }
    if (attempt < 3) {
      const wait = attempt * 2000;
      console.warn(`카카오 인증 서버 연결 시간 초과. ${wait / 1000}초 후 재시도합니다. (${attempt}/2)`);
      await new Promise(resolve => setTimeout(resolve, wait));
    }
  }
  return { status: 0, j: {}, networkCode: 'CONNECT_TIMEOUT' };
}

// 1) 리프레시 토큰으로 새 액세스 토큰 받기
const t = await postTokenWithRetry('https://kauth.kakao.com/oauth/token', {
  grant_type: 'refresh_token',
  client_id: key,
  refresh_token: refresh,
  ...(secret ? { client_secret: secret } : {}),
});
if (t.status !== 200 || !t.j.access_token) {
  console.error('토큰 갱신 실패:', t.status, t.j.error_code || t.j.error || '');
  writeStatus('error', `토큰 갱신 실패 (HTTP ${t.status}, ${t.j.error_code || t.j.error || '코드 없음'})`);
  process.exit(1);
}
console.log('::add-mask::' + t.j.access_token);

// 2) 새 리프레시 토큰은 메시지 발송 전에 GitHub Secret에 저장합니다.
if (typeof t.j.refresh_token === 'string' && t.j.refresh_token.trim()) {
  if (!saveRotatedRefreshToken(t.j.refresh_token)) {
    console.error('새 리프레시 토큰을 GitHub Secret에 저장하지 못해 테스트 메시지 발송을 중단했어요.');
    writeStatus('error', '새 리프레시 토큰을 GitHub Secret에 저장하지 못했어요');
    process.exit(1);
  }
}

// 3) 나에게 보내기 (기본 템플릿: 텍스트)
const home = 'https://euseong1013.github.io/poke-alert/';
const template = {
  object_type: 'text',
  text: '[POKÉ ALERT]\n\n테스트 메시지예요. 이 메시지가 보이면 카카오톡 연결이 성공한 거예요!',
  link: { web_url: home, mobile_web_url: home },
  button_title: '화면 열기',
};
const s = await post(
  'https://kapi.kakao.com/v2/api/talk/memo/default/send',
  { template_object: JSON.stringify(template) },
  { Authorization: 'Bearer ' + t.j.access_token },
);
if (s.status === 200 && s.j.result_code === 0) {
  console.log('발송 성공 (result_code 0). 카카오톡 "나와의 채팅"을 확인하세요.');
  writeStatus('connected');
} else {
  console.error('발송 실패:', s.status, s.j.code ?? '');
  writeStatus('error', `발송 실패 (HTTP ${s.status}, 코드 ${s.j.code ?? '없음'})`);
  process.exit(1);
}
