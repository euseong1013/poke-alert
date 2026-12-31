// POKÉ ALERT 모니터 (DAY 2)
// 공식 홈페이지의 '새로운 소식'을 읽어 새 글/수정을 감지하고, 중복 알림을 막기 위해 data/state.json에 기록합니다.
// 카카오톡 발송은 DAY 3에 붙입니다. 지금은 보낼 알림을 state.pending에 쌓아두기만 합니다.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://pokemonkorea.co.kr/';
const UA = 'POKE-ALERT/0.1 (personal non-commercial notifier; github.com/euseong1013/poke-alert)';
const PRODUCT = 'poke-alert'; // robots.txt의 User-agent 줄에서 우리를 가리키는 이름 (대소문자 구분 없음)
const DATA = process.env.MONITOR_DATA || 'docs/data.json'; // 설정이 없으면 기존 경로
const STATE = process.env.MONITOR_STATE || 'data/state.json'; // 설정이 없으면 기존 경로
const CATS = ['카드 게임', '애니 & 영화', '애니메이션', '게임', '상품', '이벤트', '뉴스'];
// 알림(pending)을 만드는 종류. notice(일반 공지 등)는 감지해서 기록만 하고 알림은 만들지 않습니다.
const ALERT_KINDS = new Set(['product', 'raffle', 'tournament', 'official_event']);
const PRODUCT_RETENTION_DAYS = 14;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

const text = h => h
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

// ── 파일 읽기: 손상된 파일은 절대 덮어쓰지 않습니다 ─────────────────────
const defaultData = () => ({ updatedAt: null, monitor: { state: 'idle' }, kakao: { state: 'not_connected' }, products: [], raffles: [], tournaments: [], officialEvents: [], schedule: [] });
const defaultState = () => ({ seen: {}, pending: [], errors: [] });

function checkData(d) {
  if (!isObj(d)) throw new Error('최상위가 객체가 아니에요');
  return d;
}
function checkState(s) {
  if (!isObj(s)) throw new Error('최상위가 객체가 아니에요');
  if (s.seen !== undefined && !(isObj(s.seen) && Object.values(s.seen).every(isObj))) throw new Error('seen 형식이 올바르지 않아요');
  if (s.pending !== undefined && !(Array.isArray(s.pending) && s.pending.every(isObj))) throw new Error('pending 형식이 올바르지 않아요');
  if (s.errors !== undefined && !Array.isArray(s.errors)) throw new Error('errors 형식이 올바르지 않아요');
  return { ...defaultState(), ...s };
}
// 파일이 없으면 기본값. 있는데 읽을 수 없거나 형식이 틀리면 오류(아무것도 저장하지 않고 멈춤).
function loadJson(file, makeDefault, check) {
  if (!fs.existsSync(file)) return makeDefault();
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { throw new Error(`${file}을(를) 읽을 수 없어요: ${e.message}`); }
  let obj;
  try { obj = JSON.parse(raw); } catch { throw new Error(`${file}이(가) 올바른 JSON이 아니에요. 덮어쓰지 않고 멈췄어요. 파일을 확인해 주세요.`); }
  try { return check(obj); } catch (e) { throw new Error(`${file}의 형식이 올바르지 않아요(${e.message}). 덮어쓰지 않고 멈췄어요.`); }
}

// ── 저장: 임시 파일에 먼저 쓰고 → 교체 → 실패하면 이전 상태로 되돌립니다 ───────
// files: [{ file, text }] 순서대로 교체합니다. (state → data)
function saveTransaction(files) {
  const stamp = `${process.pid}-${Date.now()}`;
  const rm = f => { try { fs.rmSync(f, { force: true }); } catch { /* 무시 */ } };
  const staged = [];
  // 1) 준비 단계: 임시 파일에만 씁니다. 원본은 건드리지 않습니다.
  try {
    for (const f of files) {
      fs.mkdirSync(path.dirname(f.file), { recursive: true });
      const tmp = `${f.file}.tmp-${stamp}`;
      staged.push({ file: f.file, tmp, orig: fs.existsSync(f.file) ? fs.readFileSync(f.file) : null });
      fs.writeFileSync(tmp, f.text);
    }
  } catch (e) {
    staged.forEach(s => rm(s.tmp));
    throw new Error(`저장 준비 중 실패했어요(원본은 그대로예요): ${e.message}`);
  }
  // 2) 교체 단계
  const done = [];
  try {
    for (const s of staged) { fs.renameSync(s.tmp, s.file); done.push(s); }
  } catch (e) {
    staged.forEach(s => rm(s.tmp));
    if (done.length === 0) throw new Error(`저장 중 실패했어요(원본은 바뀌지 않았어요): ${e.message}`);
    // 이미 바뀐 파일을 원래대로 되돌립니다.
    const failed = [];
    for (const s of done.reverse()) {
      const rb = `${s.file}.tmp-rb-${stamp}`;
      try {
        if (s.orig === null) fs.rmSync(s.file, { force: true });
        else { fs.writeFileSync(rb, s.orig); fs.renameSync(rb, s.file); }
      } catch { failed.push(path.basename(s.file)); }
      rm(rb);
    }
    if (failed.length) throw new Error(`저장 중 실패했고, 되돌리지 못한 파일이 있어요: ${failed.join(', ')} — 수동 확인이 필요해요. (${e.message})`);
    throw new Error(`저장 중 실패해서 이전 상태로 되돌렸어요: ${e.message}`);
  }
}

// ── 네트워크 / fixture ───────────────────────────────────────────────
// MONITOR_FIXTURE: 파일 하나(목록 HTML) 또는 폴더(list.html, details.json, robots.txt). 네트워크를 쓰지 않습니다.
function fixtureInfo() {
  const f = process.env.MONITOR_FIXTURE;
  if (!f) return null;
  if (!fs.existsSync(f)) return { type: 'missing', path: f };
  return { type: fs.statSync(f).isDirectory() ? 'dir' : 'file', path: f };
}

// 실제 HTTP 요청. 5xx·429·연결 오류·시간 초과는 늘려가며 재시도하고, 그 밖의 4xx는 재시도 없이 결과를 돌려줍니다.
async function httpGet(url, attempts) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ko' }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return { status: r.status, text: await r.text() };
      if (r.status >= 400 && r.status < 500 && r.status !== 429) return { status: r.status, text: '' };
      last = new Error('HTTP ' + r.status);
    } catch (e) { last = e; }
    if (i < attempts - 1) await sleep(3000 * (i + 1));
  }
  throw last;
}

// 목록/상세 페이지 가져오기
async function getPage(url) {
  const fx = fixtureInfo();
  if (fx) {
    if (url === BASE) {
      if (fx.type === 'dir') {
        const file = path.join(fx.path, 'list.html');
        if (!fs.existsSync(file)) throw new Error('fixture/list.html이 없습니다.');
        return fs.readFileSync(file, 'utf8');
      }
      if (fx.type === 'file') return fs.readFileSync(fx.path, 'utf8');
      throw new Error('MONITOR_FIXTURE가 올바른 파일 또는 폴더가 아닙니다.');
    }
    if (fx.type === 'dir') {
      const dj = path.join(fx.path, 'details.json');
      if (fs.existsSync(dj)) {
        const d = JSON.parse(fs.readFileSync(dj, 'utf8'));
        if (typeof d[url] === 'string') return d[url];
      }
    }
    throw new Error('fixture에 상세 페이지가 없습니다: ' + url);
  }
  const r = await httpGet(url, url === BASE ? 3 : 2);
  if (r.status < 200 || r.status >= 300) throw new Error('HTTP ' + r.status);
  return r.text;
}

// ── robots.txt (RFC 9309 방식) ───────────────────────────────────────
// 같은 그룹의 User-agent 줄들을 묶고, 대소문자·주석을 처리합니다. 알 수 없는 줄은 무시합니다.
function parseRobots(src) {
  const groups = [];
  let cur = null, collecting = false;
  for (const raw of src.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = raw.replace(/#.*$/, '').trim().match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (!collecting) { cur = { agents: [], rules: [] }; groups.push(cur); collecting = true; }
      cur.agents.push(val.toLowerCase());
    } else if (key === 'allow' || key === 'disallow') {
      if (!cur) continue;
      collecting = false;
      if (val) cur.rules.push({ allow: key === 'allow', pattern: val }); // 빈 값(Disallow:)은 규칙 없음 = 모두 허용
    }
  }
  return groups;
}
// 우리 이름의 그룹이 있으면 그것만, 없으면 * 그룹의 규칙을 씁니다.
function rulesForUs(groups) {
  const mine = groups.filter(g => g.agents.includes(PRODUCT));
  return (mine.length ? mine : groups.filter(g => g.agents.includes('*'))).flatMap(g => g.rules);
}
// 규칙 글자 중 *는 아무 글자, 끝의 $는 문자열 끝을 뜻합니다.
const patternRegex = p => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
// 가장 긴(구체적인) 규칙이 이기고, 길이가 같으면 Allow가 이깁니다. 맞는 규칙이 없으면 허용.
function allowedBy(rules, url) {
  const u = new URL(url);
  const target = u.pathname + u.search;
  let best = null;
  for (const r of rules) {
    if (!patternRegex(r.pattern).test(target)) continue;
    const len = r.pattern.length;
    if (!best || len > best.len || (len === best.len && r.allow && !best.allow)) best = { len, allow: r.allow };
  }
  return best ? best.allow : true;
}
// robots.txt 읽기: 2xx면 규칙 적용, 4xx(429 제외)면 '없음'으로 보고 제한 없음,
// 5xx·429·연결 실패는 알 수 없으므로 안전을 위해 멈춥니다.
async function loadRobots(origin = new URL(BASE).origin) {
  const fx = fixtureInfo();
  if (fx) {
    const f = fx.type === 'dir' ? path.join(fx.path, 'robots.txt') : null;
    return f && fs.existsSync(f) ? rulesForUs(parseRobots(fs.readFileSync(f, 'utf8'))) : [];
  }
  let r;
  try { r = await httpGet(new URL('/robots.txt', origin).href, 2); } catch (e) {
    throw new Error(`robots.txt를 확인할 수 없어(${e.message}) 안전을 위해 확인을 멈췄어요.`);
  }
  if (r.status >= 200 && r.status < 300) return rulesForUs(parseRobots(r.text));
  if (r.status >= 400 && r.status < 500) return [];
  throw new Error(`robots.txt를 확인할 수 없어(HTTP ${r.status}) 안전을 위해 확인을 멈췄어요.`);
}

// 공식 카드 상품 상세 페이지의 발매일을 게시일과 별도로 읽습니다.
function isCardProductUrl(value) {
  try {
    const u = new URL(value);
    const parts = u.pathname.split('/').filter(Boolean);
    const numericId = parts.length === 2 && parts[1].length > 0 && [...parts[1]].every(ch => ch >= '0' && ch <= '9');
    return u.hostname === 'pokemoncard.co.kr' && parts[0] === 'card' && numericId;
  } catch { return false; }
}

function releaseDateFromHtml(html) {
  // 페이지 안에 '발매일'이라는 문구가 여러 번 나올 수 있으므로,
  // 첫 문구 위치만 보지 말고 날짜가 실제로 이어지는 항목을 찾습니다.
  const body = text(html);
  const m = body.match(/발매일\s*[:：]?\s*([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})/);
  if (!m || !validDate(+m[1], +m[2], +m[3])) return null;
  return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
}

async function releaseDateOf(url, rules) {
  try {
    if (!isCardProductUrl(url)) return null;
    if (!allowedBy(rules, url)) {
      console.warn(`[발매일] robots.txt에서 접근을 허용하지 않음: ${url}`);
      return null;
    }
    const html = await getPage(url);
    const releaseDate = releaseDateFromHtml(html);
    if (!releaseDate) console.warn(`[발매일] 페이지에서 날짜를 찾지 못함: ${url}`);
    return releaseDate;
  } catch (e) {
    console.warn(`[발매일] 조회 실패: ${url} — ${e.message}`);
    return null;
  }
}
// ── 목록 읽기 ───────────────────────────────────────────────────────
// 실제 달력에 있는 날짜인지 확인합니다 (윤년 포함, 2000~2100년).
function validDate(y, m, d) {
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// 링크 글자 끝이 '2026년 12월 08일'인 항목을 소식으로 봅니다. (제목 + 분류 + 날짜가 한 링크 안에 있는 구조)
// 주석·스크립트·스타일 속 링크, javascript:/mailto:/# 링크, 없는 날짜는 소식으로 읽지 않습니다.
function parseList(html) {
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ');
  const out = new Map();
  for (const m of clean.matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const d = text(m[2]).match(/^(.*?)\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/);
    if (!d || !validDate(+d[2], +d[3], +d[4])) continue;
    const href = m[1].replace(/&amp;/g, '&').trim();
    if (!href || href.startsWith('#')) continue;
    let u;
    try { u = new URL(href, BASE); } catch { continue; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    const url = u.href;
    let title = d[1].replace(/^NEW\s+/, '').trim(), category = '';
    for (const c of CATS) if (title.endsWith(' ' + c)) { category = c; title = title.slice(0, -c.length).trim(); break; }
    if (!title || out.has(url)) continue;
    out.set(url, { url, title, category, date: `${d[2]}년 ${pad(d[3])}월 ${pad(d[4])}일` });
  }
  return [...out.values()];
}

// 카드 관련 글(분류가 '카드 게임'이거나 제목에 '카드')만 상품/추첨으로 봅니다. 나머지는 notice.
const isCard = (title, category) => category === '카드 게임' || /카드/.test(title);
const kindOf = (title, category = '') => {
  const card = isCard(title, category);
  // 카드 게임 대회 제목에 '발매 기념'이 들어가도 상품으로 잘못 분류하지 않도록 대회를 먼저 판별합니다.
  if (card && /토너먼트|대회|리그|배틀|선발전/.test(title)) return 'tournament';
  if (card && /추첨|응모|래플|당첨/.test(title)) return 'raffle';
  if (card && /발매|출시|예약|판매|확장팩|덱 세트|카드 세트/.test(title)) return 'product';
  if (category === '이벤트' && /추첨|응모|래플|당첨/.test(title)) return 'notice';
  if (category === '이벤트') return 'official_event';
  return 'notice';
};

// 글 안의 '수정일'을 읽습니다. 못 읽거나 없는 날짜면 null.
function raffleEndDateFromHtml(html) {
  const body = text(html);
  const date = '(\\d{4})[.\\-/년 ]+\\s*(\\d{1,2})[.\\-/월 ]+\\s*(\\d{1,2})일?';
  const patterns = [
    new RegExp('(?:응모|접수|신청|참가)\\s*(?:기간|마감|종료일?)\\s*[:：]?\\s*' + date + '\\s*(?:~|〜|～|부터|-)\\s*(?:' + date + ')', 'i'),
    new RegExp('(?:응모|접수|신청|참가)\\s*(?:마감|종료일?)\\s*[:：]?\\s*' + date, 'i')
  ];
  for (const re of patterns) {
    const m = body.match(re);
    if (!m) continue;
    const offset = re === patterns[0] ? 4 : 1;
    const y = Number(m[offset]), mo = Number(m[offset + 1]), d = Number(m[offset + 2]);
    if (validDate(y, mo, d)) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return null;
}

async function raffleEndDateOf(url, rules) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'pokemonkorea.co.kr' && parsed.hostname !== 'www.pokemonkorea.co.kr') return null;
    if (!parsed.pathname.startsWith('/news/') || !allowedBy(rules, url)) return null;
    return raffleEndDateFromHtml(await getPage(url));
  } catch (e) {
    console.warn(`[추첨 마감일] 조회 실패: ${url} — ${e.message}`);
    return null;
  }
}

// 공식 상세 페이지의 명시적 항목만 읽습니다. 날짜·장소 등을 추측하거나 제목에서 만들어내지 않습니다.
function eventDetailsFromHtml(html) {
  const body = text(html);
  const field = (label, nextLabels) => {
    const next = nextLabels.map(x => `(?:${x})`).join('|');
    const re = new RegExp(`(?:${label})\\s*\\|\\s*(.*?)(?=\\s+(?:${next})\\s*\\||$)`, 'i');
    const match = body.match(re);
    if (!match) return null;
    const value = match[1].replace(/\s+/g, ' ').trim();
    return value && value.length <= 240 ? value : null;
  };
  const labels = ['대회명','참가 대상','일정','장소','인원','참가 방법','참가비','접수 기간','신청 기간','응모 기간'];
  const eventDate = field('일정', labels.filter(x => x !== '일정'));
  const venue = field('장소', labels.filter(x => x !== '장소'));
  const registration = field('참가 방법|접수 기간|신청 기간|응모 기간', labels.filter(x => !['참가 방법','접수 기간','신청 기간','응모 기간'].includes(x)));
  const fee = field('참가비', labels.filter(x => x !== '참가비'));
  return Object.fromEntries(Object.entries({ eventDate, venue, registration, fee }).filter(([, value]) => value));
}

async function detailInfoOf(url) {
  let html;
  try {
    html = await getPage(url);
  } catch {
    return { modified: null, eventDetails: {} };
  }

  // Keep modified-date parsing independent from optional event parsing.
  // Unexpected event markup must never erase a valid modified date.
  const m = text(html).match(/수정일\\s*(\\d{4})년\\s*(\\d{1,2})월\\s*(\\d{1,2})일/);
  const modified = m && validDate(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
  let eventDetails = {};
  try {
    eventDetails = eventDetailsFromHtml(html);
  } catch (error) {
    console.warn('[행사 상세정보] 형식 확인 실패: ' + error.message);
  }
  return { modified, eventDetails };
}

async function main() {
  const now = process.env.MONITOR_NOW || new Date().toISOString();
  if (path.resolve(DATA) === path.resolve(STATE)) {
    console.error('오류: MONITOR_DATA와 MONITOR_STATE가 같은 파일이에요. 서로 덮어쓰게 되어서 아무것도 저장하지 않고 멈췄어요.');
    process.exitCode = 1;
    return;
  }
  let data, st;
  try {
    data = loadJson(DATA, defaultData, checkData);
    st = loadJson(STATE, defaultState, checkState);
  } catch (e) {
    console.error('오류:', e.message);
    process.exitCode = 1; // 손상된 파일은 그대로 두고 멈춥니다 (아무것도 저장하지 않음)
    return;
  }

  const work = structuredClone(st); // 작업용 복사본: 중간에 오류가 나도 원래 기록은 그대로
  try {
    const rules = await loadRobots();
    if (!allowedBy(rules, BASE)) throw new Error('robots.txt가 접근을 허용하지 않아 확인을 멈췄어요.');
    const items = parseList(await getPage(BASE));
    if (items.length === 0) throw new Error('소식 목록을 찾지 못했어요. 사이트 구조가 바뀌었을 수 있어요.');

    const baseline = Object.keys(work.seen).length === 0; // 첫 실행은 기준선만 저장하고 알림은 만들지 않음
    const seenContent = new Set(Object.values(work.seen).map(v => `${v.title}|${v.date}`));
    let detail = 0;
    const eventDetailsByUrl = new Map();
    let noticeOnly = 0; // 감지만 하고 알림에서 제외한 새 일반 공지 수
    for (const it of items) {
      const kind = kindOf(it.title, it.category);
      const key = `${it.title}|${it.date}`;
      const old = work.seen[it.url];
      const sameElsewhere = !old && seenContent.has(key); // 주소만 다른 같은 제목·날짜의 글
      let modified = old?.modified ?? null;
      if (!sameElsewhere && ALERT_KINDS.has(kind) && /pokemonkorea\.co\.kr\/news\//.test(it.url) && detail < 6 && allowedBy(rules, it.url)) {
        if (!fixtureInfo()) await sleep(1500); // 실제 사이트에는 천천히 요청
        detail++;
        const detailInfo = await detailInfoOf(it.url);
        modified = detailInfo.modified ?? modified;
        if (['tournament', 'official_event'].includes(kind) && Object.keys(detailInfo.eventDetails).length) eventDetailsByUrl.set(it.url, detailInfo.eventDetails);
      }
      if (!old) {
        work.seen[it.url] = { title: it.title, kind, date: it.date, modified, firstSeen: now };
        seenContent.add(key);
        if (!baseline && !sameElsewhere) {
          if (ALERT_KINDS.has(kind)) work.pending.push({ type: 'new', kind, title: it.title, url: it.url, date: it.date });
          else noticeOnly++;
        }
      } else if (modified && old.modified && modified !== old.modified) {
        const unsentNew = work.pending.some(p => p.url === it.url && p.type === 'new'); // 새 글 알림이 아직 안 나갔으면 따로 쌓지 않음
        const unsentChanged = work.pending.find(p => p.url === it.url && p.type === 'changed');
        if (ALERT_KINDS.has(kind) && !unsentNew) {
          if (unsentChanged) { unsentChanged.title = it.title; unsentChanged.to = modified; }
          else work.pending.push({ type: 'changed', kind, title: it.title, url: it.url, from: old.modified, to: modified });
        }
        work.seen[it.url] = { ...old, modified };
      } else if (modified && !old.modified) {
        work.seen[it.url] = { ...old, modified };
      }
    }
    const releaseDates = new Map();
    const productPages = items.filter(i => kindOf(i.title, i.category) === 'product' && isCardProductUrl(i.url)).slice(0, 6);
    if (productPages.length) {
      let cardRules = null;
      try {
        cardRules = await loadRobots('https://pokemoncard.co.kr');
      } catch (e) {
        console.warn(`[발매일] robots.txt 확인 실패 — 발매일 수집을 건너뜀: ${e.message}`);
      }
      if (cardRules) for (const item of productPages) {
        if (!fixtureInfo()) await sleep(1500);
        const releaseDate = await releaseDateOf(item.url, cardRules);
        if (releaseDate) releaseDates.set(item.url, releaseDate);
      }
    }
    const raffleEndDates = new Map();
    const rafflePages = items.filter(i => {
      if (kindOf(i.title, i.category) !== 'raffle') return false;
      try {
        const url = new URL(i.url);
        return ['pokemonkorea.co.kr', 'www.pokemonkorea.co.kr'].includes(url.hostname) && url.pathname.startsWith('/news/');
      } catch { return false; }
    }).slice(0, 6);
    for (const item of rafflePages) {
      if (!fixtureInfo()) await sleep(1500);
      const endDate = await raffleEndDateOf(item.url, rules);
      if (endDate) raffleEndDates.set(item.url, endDate);
    }
    const by = k => {
      const used = new Set(), list = [];
      const today = new Date(now);
      const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
      for (const i of items) {
        const key = `${i.title}|${i.date}`;
        if (kindOf(i.title, i.category) !== k || used.has(key)) continue;
        used.add(key);
        if (k === 'product') {
          const posted = i.date.match(/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/);
          if (posted && validDate(+posted[1], +posted[2], +posted[3])) {
            const postedUtc = Date.UTC(+posted[1], +posted[2] - 1, +posted[3]);
            const ageDays = Math.floor((todayUtc - postedUtc) / 86400000);
            if (ageDays >= PRODUCT_RETENTION_DAYS) continue;
          }
        }
        const raffleEndDate = k === 'raffle' ? raffleEndDates.get(i.url) : null;
        if (raffleEndDate && raffleEndDate < now.slice(0, 10)) continue;
        const item = { title: i.title, url: i.url, date: i.date };
        if (['tournament', 'official_event'].includes(k) && eventDetailsByUrl.has(i.url)) Object.assign(item, eventDetailsByUrl.get(i.url));
        if (k === 'product' && releaseDates.has(i.url)) item.releaseDate = releaseDates.get(i.url);
        if (k === 'raffle' && raffleEndDate) item.endDate = raffleEndDate;
        list.push(item);
      }
      return list.slice(0, 6);
    };
    Object.assign(data, { updatedAt: now, monitor: { state: 'ok' }, products: by('product'), raffles: by('raffle'), tournaments: by('tournament'), officialEvents: by('official_event') });
    st = work;
    console.log(`소식 ${items.length}개 확인${baseline ? ' (첫 실행: 기준선 저장)' : ''}, 알림 대기 ${st.pending.length}건${noticeOnly ? ` (새 일반 공지 ${noticeOnly}건은 감지만 하고 알림 제외)` : ''}`);
  } catch (e) {
    console.error('오류:', e.message);
    data.monitor = { state: 'error', message: e.message };
    st.errors = [...(st.errors || []), { at: now, message: e.message }].slice(-20);
    process.exitCode = 1; // 실패로 표시되면 GitHub가 이메일로 알려줍니다
  }

  try {
    saveTransaction([
      { file: STATE, text: JSON.stringify(st, null, 2) + '\n' },
      { file: DATA, text: JSON.stringify(data, null, 2) + '\n' },
    ]);
  } catch (e) {
    console.error('오류:', e.message);
    process.exitCode = 1;
  }
}
main().catch(e => { console.error('예상하지 못한 오류:', e && e.message ? e.message : e); process.exitCode = 1; });
