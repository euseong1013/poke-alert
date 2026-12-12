// POKÉ ALERT 모니터 (DAY 2)
// 공식 홈페이지의 '새로운 소식'을 읽어 새 글/수정을 감지하고, 중복 알림을 막기 위해 data/state.json에 기록합니다.
// 카카오톡 발송은 DAY 3에 붙입니다. 지금은 보낼 알림을 state.pending에 쌓아두기만 합니다.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://pokemonkorea.co.kr/';
const UA = 'POKE-ALERT/0.1 (personal non-commercial notifier; github.com/euseong1013/poke-alert)';
const DATA = process.env.MONITOR_DATA || 'docs/data.json';
const STATE = process.env.MONITOR_STATE || 'data/state.json';
const CATS = ['카드 게임', '애니 & 영화', '애니메이션', '게임', '상품', '이벤트', '뉴스'];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n'); };

const text = h => h
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

async function get(url) {

if (process.env.MONITOR_FIXTURE) {
  const fixture = process.env.MONITOR_FIXTURE;

  if (fs.existsSync(fixture) && fs.statSync(fixture).isDirectory()) {
    const file = path.join(fixture, 'list.html');
    if (!fs.existsSync(file)) throw new Error('fixture/list.html이 없습니다.');
    return url === BASE ? fs.readFileSync(file, 'utf8') : '';
  }

  if (!fs.existsSync(fixture) || !fs.statSync(fixture).isFile()) {
    throw new Error('MONITOR_FIXTURE가 올바른 파일 또는 폴더가 아닙니다.');
  }

  return url === BASE ? fs.readFileSync(fixture, 'utf8') : '';
}

  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ko' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) { err = e; await sleep(3000 * (i + 1)); }
  }
  throw err;
}

// robots.txt가 전체 접근을 막고 있으면 멈춥니다. 읽을 수 없으면 허용으로 봅니다.
async function robotsOk() {
  if (process.env.MONITOR_FIXTURE) return true;
  try {
    const t = await get(new URL('/robots.txt', BASE).href);
    let star = false;
    for (const l of t.split(/\r?\n/)) {
      const m = l.match(/^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/);
      if (!m) continue;
      const k = m[1].toLowerCase();
      if (k === 'user-agent') star = m[2] === '*';
      else if (k === 'disallow' && star && m[2] === '/') return false;
    }
  } catch { /* 못 읽으면 허용 */ }
  return true;
}

// 링크 글자 끝이 '2026년 12월 08일'인 항목을 소식으로 봅니다. (제목 + 분류 + 날짜가 한 링크 안에 있는 구조)
function parseList(html) {
  const out = new Map();
  for (const m of html.matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const d = text(m[2]).match(/^(.*?)\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/);
    if (!d) continue;
    let url;
    try { url = new URL(m[1].replace(/&amp;/g, '&'), BASE).href; } catch { continue; }
    let title = d[1].replace(/^NEW\s+/, '').trim(), category = '';
    for (const c of CATS) if (title.endsWith(' ' + c)) { category = c; title = title.slice(0, -c.length).trim(); break; }
    if (!title || out.has(url)) continue;
    out.set(url, { url, title, category, date: `${d[2]}년 ${d[3].padStart(2, '0')}월 ${d[4].padStart(2, '0')}일` });
  }
  return [...out.values()];
}

const kindOf = t => /추첨|응모|래플|당첨/.test(t) ? 'raffle'
  : /발매|출시|예약|판매|확장팩|덱 세트|카드 세트/.test(t) ? 'product' : 'notice';

// 글 안의 '수정일'을 읽습니다. 못 읽으면 null.
async function modifiedOf(url) {
  try {
    const m = text(await get(url)).match(/수정일\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/);
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
  } catch { return null; }
}

async function main() {
  const now = new Date().toISOString();
  const data = readJson(DATA, { updatedAt: null, monitor: { state: 'idle' }, kakao: { state: 'not_connected' }, products: [], raffles: [], schedule: [] });
  const st = readJson(STATE, { seen: {}, pending: [], errors: [] });
  try {
    if (!(await robotsOk())) throw new Error('robots.txt가 접근을 허용하지 않아 확인을 멈췄어요.');
    const items = parseList(await get(BASE));
    if (items.length === 0) throw new Error('소식 목록을 찾지 못했어요. 사이트 구조가 바뀌었을 수 있어요.');

    const baseline = Object.keys(st.seen).length === 0; // 첫 실행은 기준선만 저장하고 알림은 만들지 않음
    let detail = 0;
    for (const it of items) {
      const kind = kindOf(it.title);
      const old = st.seen[it.url];
      let modified = old?.modified ?? null;
      if (/pokemonkorea\.co\.kr\/news\//.test(it.url) && kind !== 'notice' && detail < 6) {
        await sleep(1500); detail++;
        modified = (await modifiedOf(it.url)) ?? modified;
      }
      if (!old) {
        st.seen[it.url] = { title: it.title, kind, date: it.date, modified, firstSeen: now };
        if (!baseline) st.pending.push({ type: 'new', kind, title: it.title, url: it.url, date: it.date });
      } else if (modified && old.modified && modified !== old.modified) {
        st.pending.push({ type: 'changed', kind, title: it.title, url: it.url, from: old.modified, to: modified });
        st.seen[it.url] = { ...old, modified };
      } else if (modified && !old.modified) {
        st.seen[it.url] = { ...old, modified };
      }
    }
    const by = k => items.filter(i => kindOf(i.title) === k).slice(0, 6).map(({ title, url, date }) => ({ title, url, date }));
    Object.assign(data, { updatedAt: now, monitor: { state: 'ok' }, products: by('product'), raffles: by('raffle') });
    console.log(`소식 ${items.length}개 확인${baseline ? ' (첫 실행: 기준선 저장)' : ''}, 알림 대기 ${st.pending.length}건`);
  } catch (e) {
    console.error('오류:', e.message);
    data.monitor = { state: 'error', message: e.message };
    st.errors = [...(st.errors || []), { at: now, message: e.message }].slice(-20);
    process.exitCode = 1; // 실패로 표시되면 GitHub가 이메일로 알려줍니다
  }
  writeJson(DATA, data);
  writeJson(STATE, st);
}
main();
