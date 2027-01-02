// monitor.mjs 검증 스크립트.  실행:  node test/monitor.test.mjs
// - 모든 테스트는 임시 폴더에서 monitor.mjs를 별도 프로세스로 실행합니다.
// - 가짜 HTML(fixture)만 쓰며 네트워크에 접속하지 않습니다.
// - 시작/끝에 실제 data/state.json, docs/data.json의 해시를 비교해 변경 여부를 확인합니다.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MONITOR = path.join(ROOT, 'monitor.mjs');
const REAL_FILES = ['data/state.json', 'docs/data.json'].map(f => path.join(ROOT, f));

const sha = f => (fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : 'MISSING');
const realBefore = REAL_FILES.map(sha);

// ── 도구 ────────────────────────────────────────────────
const tmpDirs = [];
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poke-alert-test-'));
  tmpDirs.push(dir);
  const fx = path.join(dir, 'fx');
  fs.mkdirSync(fx);
  return { dir, fx, data: path.join(dir, 'out', 'data.json'), state: path.join(dir, 'out', 'state.json') };
}

const NAV = '<nav><a href="/about">포켓몬코리아 소개</a><a href="/news/">새로운 소식</a></nav>';
const li = ({ href, title, cat = '', date, isNew = false }) =>
  `<li><a href="${href}">${isNew ? '<em>NEW</em> ' : ''}<span class="t">${title}</span> <span class="c">${cat}</span> <time>${date}</time></a></li>`;
const page = (items, extra = '') => `<!doctype html><html><body>${NAV}<ul>${items.map(li).join('\n')}</ul>${extra}</body></html>`;

function setFixture(sb, { items, extra = '', details, robots }) {
  fs.writeFileSync(path.join(sb.fx, 'list.html'), page(items, extra));
  const dj = path.join(sb.fx, 'details.json');
  if (details) fs.writeFileSync(dj, JSON.stringify(details)); else fs.rmSync(dj, { force: true });
  const rb = path.join(sb.fx, 'robots.txt');
  if (robots !== undefined) fs.writeFileSync(rb, robots); else fs.rmSync(rb, { force: true });
}

function run(sb, { useDefaultPaths = false, now = '2026-12-10T12:00:00.000Z' } = {}) {
  const env = { ...process.env, MONITOR_FIXTURE: sb.fx, MONITOR_NOW: now };
  delete env.MONITOR_DATA;
  delete env.MONITOR_STATE;

  if (!useDefaultPaths) {
    env.MONITOR_DATA = sb.data;
    env.MONITOR_STATE = sb.state;
  }

  const r = spawnSync(process.execPath, [MONITOR], {
    cwd: sb.dir,
    env,
    encoding: 'utf8',
    timeout: 60000
  });

  if (r.status !== 0) {
    console.error('MONITOR EXIT:', r.status);
    console.error('MONITOR STDOUT:', r.stdout);
    console.error('MONITOR STDERR:', r.stderr);
  }

  return { code: r.status, out: r.stdout + r.stderr };
}
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));

// 가짜 글들
const NEWS = id => `https://pokemonkorea.co.kr/news/2/${id}`;
const P_OLD = { href: '/news/2/20001', title: '포켓몬 카드 게임 MEGA 확장팩 「옛날팩」 발매!', cat: '카드 게임', date: '2026년 10월 01일' };
const N_OLD = { href: '/news/5/20002', title: '홈페이지 점검 안내', cat: '뉴스', date: '2026년 10월 02일' };
const P_NEW = { href: '/news/2/30001', title: '포켓몬 카드 게임 MEGA 확장팩 「신상팩」 12월 발매!', cat: '카드 게임', date: '2026년 12월 10일', isNew: true };
const R_NEW = { href: '/news/2/30002', title: '포켓몬 카드 게임 MEGA 프리미엄 덱 세트 추첨 응모 일정 안내', cat: '카드 게임', date: '2026년 12월 10일', isNew: true };
const N_NEW = { href: '/news/5/30003', title: '개인정보 처리방침 개정 안내', cat: '뉴스', date: '2026년 12월 10일' };
const ANIME = { href: '/news/3/30004', title: '애니메이션 신규 에피소드 방송 안내', cat: '애니메이션', date: '2026년 12월 10일' };
const GAME_REL = { href: '/news/4/30005', title: '「Pokémon Pokopia」 DLC 출시!', cat: '게임', date: '2026년 12월 10일' };
const KAKAO = { href: 'https://nnz.kr/abc123', title: '「포켓몬」카카오 이모티콘 출시!!', cat: '상품', date: '2026년 12월 10일' };
const GOODS_RAFFLE = { href: '/news/4/30006', title: '포켓몬센터 굿즈 추첨 응모 안내', cat: '이벤트', date: '2026년 12월 10일' };
const T_NEW = { href: '/news/2/30007', title: '포켓몬 카드 게임 로드 투 플레이 대회 안내', cat: '카드 게임', date: '2026년 12월 10일', isNew: true };
const T_APPLICATION = { href: '/news/2/30009', title: '포켓몬 카드 게임 지역 대회 참가 응모 안내', cat: '카드 게임', date: '2026년 12월 10일', isNew: true };
const E_NEW = { href: '/news/7/30008', title: '포켓몬 카드샵 송도 오픈 안내', cat: '이벤트', date: '2026년 12월 10일', isNew: true };
const T_TEAM_MASTERS = { href: '/news/2/30010', title: '「Pokémon Team Masters」 개최 결정!', cat: '카드 게임', date: '2026년 9월 28일', isNew: true };

const BASE_ITEMS = [P_OLD, N_OLD];
const pend = f => readJson(f).pending;

// ── 테스트 정의 ─────────────────────────────────────────
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg ?? '값 불일치'}\n  기대: ${JSON.stringify(b)}\n  실제: ${JSON.stringify(a)}`); };
const ok = (c, msg) => { if (!c) throw new Error(msg ?? '조건 불만족'); };

test('1. node --check monitor.mjs 문법 검사', () => {
  const r = spawnSync(process.execPath, ['--check', MONITOR], { encoding: 'utf8' });
  eq(r.status, 0, r.stderr);
});

test('2. 새 글 감지: 기준선 이후 새 카드 신제품 글이 pending에 들어간다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); eq(run(sb).code, 0);
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS] }); eq(run(sb).code, 0);
  const p = pend(sb.state);
  eq(p.length, 1); eq(p[0].type, 'new'); eq(p[0].url, NEWS(30001));
  ok(NEWS(30001) in readJson(sb.state).seen, 'seen에 기록되어야 함');
});

test('3. 첫 실행: 과거 게시물로 알림을 만들지 않는다 (상태 파일 없음 / 빈 상태 둘 다)', () => {
  const sb = sandbox();
  setFixture(sb, { items: [P_NEW, R_NEW, N_NEW, ...BASE_ITEMS] });
  eq(run(sb).code, 0);
  let s = readJson(sb.state);
  eq(s.pending, []); eq(Object.keys(s.seen).length, 5);
  const d = readJson(sb.data);
  eq(d.products.length, 1, '14일 이상 지난 신제품은 목록에서 제외'); eq(d.raffles.length, 1); eq(d.monitor.state, 'ok');
  // 빈 기본 구조에서도 기준선 처리
  const sb2 = sandbox();
  fs.mkdirSync(path.dirname(sb2.state), { recursive: true });
  fs.writeFileSync(sb2.state, JSON.stringify({ seen: {}, pending: [], errors: [] }));
  setFixture(sb2, { items: [P_NEW, R_NEW] });
  eq(run(sb2).code, 0); eq(pend(sb2.state), []);
  // 환경변수 경로만 쓰고 기본 경로(docs/, data/)는 만들지 않는다
  ok(!fs.existsSync(path.join(sb.dir, 'docs')) && !fs.existsSync(path.join(sb.dir, 'data')), '기본 경로에 파일이 생기면 안 됨');
});

test('4. 카드 신제품 글만 새 알림(kind=product)으로 들어간다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); run(sb);
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS] }); run(sb);
  const p = pend(sb.state);
  eq(p.map(x => x.kind), ['product']);
  eq(Object.keys(p[0]).sort(), ['date', 'kind', 'title', 'type', 'url']);
});

test('5. 카드 추첨·응모 글만 새 알림(kind=raffle)으로 들어간다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); run(sb);
  setFixture(sb, { items: [R_NEW, ...BASE_ITEMS] }); run(sb);
  eq(pend(sb.state).map(x => x.kind), ['raffle']);
});

test('6. 일반 공지·애니·게임 출시·카드 아닌 상품·카드 아닌 추첨은 알림에서 제외, 기록은 한다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); run(sb);
  setFixture(sb, { items: [N_NEW, ANIME, GAME_REL, KAKAO, GOODS_RAFFLE, ...BASE_ITEMS] });
  eq(run(sb).code, 0);
  eq(pend(sb.state), [], '알림이 없어야 함');
  const s = readJson(sb.state);
  for (const u of [NEWS(30003).replace('/2/', '/5/'), 'https://nnz.kr/abc123']) ok(u in s.seen, `${u} 기록 누락`);
  eq(Object.values(s.seen).filter(v => v.kind !== 'notice').map(v => v.title), [P_OLD.title], 'notice가 아닌 것은 기존 카드 글뿐');
  const d = readJson(sb.data);
  ok(!d.products.some(x => /이모티콘|DLC/.test(x.title)), '카드 아닌 글이 홈페이지 신제품에 있으면 안 됨');
  eq(d.raffles, []);
});


test('6-1. 공식 카드 대회와 공식 행사는 별도 카테고리로 수집·알림·홈페이지 목록에 반영한다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); eq(run(sb).code, 0);
  setFixture(sb, { items: [T_NEW, E_NEW, ...BASE_ITEMS] }); eq(run(sb).code, 0);
  const pending = pend(sb.state);
  eq(pending.map(item => item.kind).sort(), ['official_event', 'tournament']);
  const data = readJson(sb.data);
  eq(data.tournaments.map(item => item.url), [NEWS(30007)]);
  eq(data.officialEvents.map(item => item.url), ['https://pokemonkorea.co.kr/news/7/30008']);
  eq(readJson(sb.state).seen[NEWS(30007)].kind, 'tournament');
  eq(readJson(sb.state).seen['https://pokemonkorea.co.kr/news/7/30008'].kind, 'official_event');
});

test('6-2. 카드 대회 참가 응모는 일반 추첨이 아닌 tournament로 분류한다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); eq(run(sb).code, 0);
  setFixture(sb, { items: [T_APPLICATION, ...BASE_ITEMS] }); eq(run(sb).code, 0);
  eq(pend(sb.state).map(item => item.kind), ['tournament']);
  eq(readJson(sb.data).tournaments.map(item => item.url), [NEWS(30009)]);
  eq(readJson(sb.data).raffles, []);
});

test('6-3. Pokémon Team Masters 개최 안내는 카드 대회(tournament)로 분류한다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); eq(run(sb).code, 0);
  setFixture(sb, { items: [T_TEAM_MASTERS, ...BASE_ITEMS] }); eq(run(sb).code, 0);
  eq(pend(sb.state).map(item => item.kind), ['tournament']);
  eq(readJson(sb.data).tournaments.map(item => item.url), [NEWS(30010)]);
  eq(readJson(sb.data).raffles, []);
});

test('7. 같은 글을 여러 번 검사해도 중복 알림이 생기지 않는다 (+같은 제목·날짜의 다른 주소)', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); run(sb);
  const dupUrl = { ...P_NEW, href: 'https://pokemoncard.co.kr/card/9999' };
  setFixture(sb, { items: [P_NEW, dupUrl, R_NEW, ...BASE_ITEMS] });
  for (let i = 0; i < 4; i++) eq(run(sb).code, 0);
  eq(pend(sb.state).map(x => x.kind).sort(), ['product', 'raffle'], '제품 1건+추첨 1건만 있어야 함');
});

test('8. 수정일 변경을 감지하고, 같은 변경을 두 번 알리지 않는다', () => {
  const sb = sandbox();
  const url = NEWS(30001);
  const detail = d => `<html><body><h1>제목</h1><p>게시일 2026년 12월 10일</p><p>수정일 ${d}</p></body></html>`;
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS], details: { [url]: detail('2026년 12월 10일') } });
  run(sb);
  eq(readJson(sb.state).seen[url].modified, '2026-12-10'); eq(pend(sb.state), []);
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS], details: { [url]: detail('2026년 12월 11일') } });
  run(sb); run(sb);
  const p = pend(sb.state);
  eq(p.length, 1); eq(p[0].type, 'changed'); eq([p[0].from, p[0].to], ['2026-12-10', '2026-12-11']);
  eq(readJson(sb.state).seen[url].modified, '2026-12-11');
});

test('8-1. 공식 카드 상품 상세 페이지의 발매일을 게시일과 분리해 기록한다', () => {
  const sb = sandbox();
  const card = {
    href: 'https://pokemoncard.co.kr/card/1004',
    title: '포켓몬 카드 게임 MEGA 확장팩 「파동시커」 발매!',
    cat: '카드 게임',
    date: '2026년 12월 04일'
  };
  setFixture(sb, {
    items: [card],
    details: {
      [card.href]: '<html><body><h1>파동시커</h1><p>발매일 2026-12-23</p></body></html>'
    },
    robots: 'User-agent: *\nAllow: /'
  });
  eq(run(sb).code, 0);
  const d = readJson(sb.data);
  eq(d.products[0].date, '2026년 12월 04일', '게시일은 그대로 보존');
  eq(d.products[0].releaseDate, '2026-12-23', '발매일은 별도 필드');
  eq(d.schedule, [], '기존 수동 일정 배열은 변경하지 않음');
});

test('8-2. 잘못된 발매일은 기록하지 않고 게시일만 보존한다', () => {
  const sb = sandbox();
  const card = {
    href: 'https://pokemoncard.co.kr/card/1004',
    title: '포켓몬 카드 게임 MEGA 확장팩 「잘못된 날짜」 발매!',
    cat: '카드 게임',
    date: '2026년 12월 04일'
  };
  setFixture(sb, {
    items: [card],
    details: { [card.href]: '<p>발매일 2026-13-45</p>' },
    robots: 'User-agent: *\nAllow: /'
  });
  eq(run(sb).code, 0);
  const d = readJson(sb.data);
  eq(d.products[0].date, '2026년 12월 04일');
  ok(!('releaseDate' in d.products[0]), '잘못된 날짜 필드는 없어야 함');
});

test('9. 테스트가 실제 data/state.json, docs/data.json을 바꾸지 않았다 (맨 마지막에 확인)', () => {
  // 아래 최종 비교에서 처리됩니다.
});

test('10. 수정일을 읽을 수 없으면 기존 수정일을 덮어쓰지 않고 알림도 없다 (수정일 없음 / 가져오기 실패)', () => {
  const sb = sandbox();
  const url = NEWS(30001);
  setFixture(sb, { items: [P_NEW], details: { [url]: '<p>수정일 2026년 12월 10일</p>' } }); run(sb);
  setFixture(sb, { items: [P_NEW], details: { [url]: '<p>수정일 표기가 사라진 페이지</p>' } }); eq(run(sb).code, 0);
  eq(readJson(sb.state).seen[url].modified, '2026-12-10'); eq(pend(sb.state), []);
  setFixture(sb, { items: [P_NEW], details: { [url]: null } }); eq(run(sb).code, 0);
  eq(readJson(sb.state).seen[url].modified, '2026-12-10'); eq(pend(sb.state), []);
});

test('11. 처음 알게 된 수정일은 알림 없이 기록만 한다', () => {
  const sb = sandbox();
  const url = NEWS(30001);
  setFixture(sb, { items: [P_NEW] }); run(sb);
  eq(readJson(sb.state).seen[url].modified, null);
  setFixture(sb, { items: [P_NEW], details: { [url]: '<p>수정일 2026년 12월 11일</p>' } }); run(sb);
  eq(readJson(sb.state).seen[url].modified, '2026-12-11'); eq(pend(sb.state), []);
});

test('12. 손상된 state.json은 덮어쓰지 않고 오류로 끝난다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); run(sb);
  fs.writeFileSync(sb.state, '{ "seen": {broken');
  const before = [sha(sb.state), sha(sb.data)];
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS] });
  const r = run(sb);
  eq(r.code, 1); eq([sha(sb.state), sha(sb.data)], before, '두 파일 모두 그대로여야 함');
});

test('13. 목록을 못 읽는 오류가 나면 기존 기록·홈페이지 목록·pending이 보존되고 오류만 기록된다', () => {
  const sb = sandbox();
  setFixture(sb, { items: [P_NEW, R_NEW, ...BASE_ITEMS] }); run(sb);
  setFixture(sb, { items: [P_OLD] }); run(sb); // 정상 한 번 더
  const s0 = readJson(sb.state), d0 = readJson(sb.data);
  fs.writeFileSync(path.join(sb.fx, 'list.html'), '<html><body>점검중</body></html>');
  const r = run(sb);
  eq(r.code, 1);
  const s1 = readJson(sb.state), d1 = readJson(sb.data);
  eq(s1.seen, s0.seen); eq(s1.pending, s0.pending); eq(s1.errors.length, 1);
  eq(d1.products, d0.products); eq(d1.raffles, d0.raffles); eq(d1.monitor.state, 'error');
  // 가짜 목록 자체가 없는 경우도 동일
  fs.rmSync(path.join(sb.fx, 'list.html'));
  eq(run(sb).code, 1); eq(readJson(sb.state).seen, s0.seen);
});

test('14. 환경변수가 없으면 기존 경로 docs/data.json, data/state.json을 사용한다', () => {
  const sb = sandbox();
  fs.mkdirSync(path.join(sb.dir, 'docs')); fs.mkdirSync(path.join(sb.dir, 'data'));
  fs.writeFileSync(path.join(sb.dir, 'docs/data.json'), JSON.stringify({ kakao: { state: 'connected' }, schedule: [{ x: 1 }] }));
  fs.writeFileSync(path.join(sb.dir, 'data/state.json'), JSON.stringify({ seen: {}, pending: [], errors: [] }));
  setFixture(sb, { items: [P_NEW] });
  eq(run(sb, { useDefaultPaths: true }).code, 0);
  const d = readJson(path.join(sb.dir, 'docs/data.json'));
  eq(d.kakao, { state: 'connected' }, 'kakao 값 보존'); eq(d.schedule, [{ x: 1 }], 'schedule 값 보존'); eq(d.products.length, 1);
  eq(Object.keys(readJson(path.join(sb.dir, 'data/state.json')).seen), [NEWS(30001)]);
});

test('15. 가짜 링크(javascript:, mailto:, #, 주석·스크립트 속 링크)는 소식으로 읽지 않고, &amp; 주소는 올바르게 처리한다', () => {
  const sb = sandbox();
  const extra = `
    <a href="javascript:void(0)">포켓몬 카드 게임 가짜1 발매! 2026년 12월 01일</a>
    <a href="mailto:a@b.c">포켓몬 카드 게임 가짜2 발매! 2026년 12월 01일</a>
    <a href="#top">포켓몬 카드 게임 가짜3 발매! 2026년 12월 01일</a>
    <!-- <a href="/news/2/99998">포켓몬 카드 게임 주석 속 발매! 2026년 12월 01일</a> -->
    <script>var t='<a href="/news/2/99997">포켓몬 카드 게임 스크립트 속 발매! 2026년 12월 01일</a>';</script>
    <a href="/news/2/99996">포켓몬 카드 게임 잘못된 날짜 발매! 2026년 13월 45일</a>`;
  setFixture(sb, { items: [{ ...P_OLD, href: '/news/2/30009?a=1&amp;b=2' }], extra });
  eq(run(sb).code, 0);
  eq(Object.keys(readJson(sb.state).seen), ['https://pokemonkorea.co.kr/news/2/30009?a=1&b=2']);
});

test('16. robots.txt: 전체 차단은 멈추고, 일부 경로 차단·그룹 순서 처리가 올바르다', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS, robots: 'User-agent: *\nDisallow: /' });
  const r = run(sb); eq(r.code, 1);
  ok(/robots/.test(readJson(sb.data).monitor.message), '오류 메시지에 robots 언급');
  eq(readJson(sb.state).seen, {}, '차단 시 기록을 만들지 않음');
  setFixture(sb, { items: BASE_ITEMS, robots: 'User-agent: *\nUser-agent: other-bot\nDisallow: /' });
  eq(run(sb).code, 1);
  setFixture(sb, { items: BASE_ITEMS, robots: 'User-agent: other-bot\nDisallow: /\n\nUser-agent: *\nDisallow: /private' });
  eq(run(sb).code, 0);
  setFixture(sb, { items: BASE_ITEMS, robots: 'User-agent: *\nDisallow: /\nAllow: /$' });
  eq(run(sb).code, 0);
});

test('17. 기존 저장소의 실제 state.json 구조와 호환된다 (같은 글을 새 글로 오인하지 않음)', () => {
  const real = path.join(ROOT, 'data/state.json');
  if (!fs.existsSync(real)) return 'SKIP';
  const seen = readJson(real).seen ?? {};
  if (Object.keys(seen).length === 0) return 'SKIP';
  const sb = sandbox();
  fs.mkdirSync(path.dirname(sb.state), { recursive: true });
  fs.copyFileSync(real, sb.state);
  const items = Object.entries(seen).map(([href, v]) => ({ href, title: v.title, date: v.date }));
  setFixture(sb, { items });
  eq(run(sb).code, 0);
  const after = readJson(sb.state);
  eq(after.pending, readJson(real).pending ?? [], '실제 기록으로 새 알림이 생기면 안 됨');
  eq(Object.keys(after.seen).sort(), Object.keys(seen).sort(), '키(URL)가 그대로여야 함');
  for (const [k, v] of Object.entries(seen)) eq(after.seen[k].modified, v.modified ?? null, `수정일 보존: ${k}`);
});


test('18. MONITOR_FIXTURE 기존 파일 방식: 파일 하나만으로 동작하고, 없는 경로는 오류로 처리하며 기록을 보존한다', () => {
  const sb = sandbox();
  const file = path.join(sb.dir, 'list-only.html');
  const runFile = fx => {
    const env = { ...process.env, MONITOR_FIXTURE: fx, MONITOR_DATA: sb.data, MONITOR_STATE: sb.state };
    const r = spawnSync(process.execPath, [MONITOR], { cwd: sb.dir, env, encoding: 'utf8' });
    return r.status;
  };
  fs.writeFileSync(file, page(BASE_ITEMS)); eq(runFile(file), 0);
  eq(pend(sb.state), []);
  fs.writeFileSync(file, page([P_NEW, R_NEW, N_NEW, ...BASE_ITEMS])); eq(runFile(file), 0);
  eq(pend(sb.state).map(x => x.kind).sort(), ['product', 'raffle']);
  const s0 = readJson(sb.state), d0 = readJson(sb.data);
  eq(runFile(path.join(sb.dir, '없는-파일.html')), 1);
  const s1 = readJson(sb.state), d1 = readJson(sb.data);
  eq(s1.seen, s0.seen); eq(s1.pending, s0.pending); eq(d1.products, d0.products); eq(d1.raffles, d0.raffles);
});

test('19. robots.txt 세부 규칙: 전용 User-agent 우선, Allow/Disallow 최장 일치, * 와 $ 패턴, 대소문자, 빈 Disallow', () => {
  const url = NEWS(30001);
  const mk = (robots, mod) => {
    const sb = sandbox();
    const d = m => ({ [url]: `<p>수정일 ${m}</p>` });
    setFixture(sb, { items: [P_NEW], details: d('2026년 12월 10일'), robots: '' }); run(sb); // 기준선(수정일 12-10 기록)
    setFixture(sb, { items: [P_NEW], details: d('2026년 12월 11일'), robots });
    const r = run(sb);
    return { code: r.code, modified: readJson(sb.state).seen[url].modified, pending: pend(sb.state).length };
  };
  // 목록('/')은 허용하되 /news/ 상세만 막으면: 실행은 성공, 상세는 열지 않아 수정일 변경을 못 봄(기록 유지)
  eq(mk('User-agent: *\nDisallow: /news/'), { code: 0, modified: '2026-12-10', pending: 0 }, '/news/ 차단');
  // 더 긴(구체적인) Allow가 이긴다
  eq(mk('User-agent: *\nDisallow: /news/\nAllow: /news/2/'), { code: 0, modified: '2026-12-11', pending: 1 }, 'Allow 최장 일치');
  // 길이가 같으면 Allow가 이긴다
  eq(mk('User-agent: *\nDisallow: /news/2/30001\nAllow: /news/2/30001'), { code: 0, modified: '2026-12-11', pending: 1 }, '동일 길이는 Allow');
  // 와일드카드와 $
  eq(mk('User-agent: *\nDisallow: /news/*/30001$'), { code: 0, modified: '2026-12-10', pending: 0 }, '* 와 $ 차단');
  eq(mk('User-agent: *\nDisallow: /news/*/3000$'), { code: 0, modified: '2026-12-11', pending: 1 }, '$ 는 끝에서만 일치');
  // 우리 전용 그룹이 * 그룹보다 우선
  eq(mk('User-agent: *\nDisallow: /\n\nUser-agent: POKE-ALERT\nAllow: /').code, 0, '전용 그룹 허용이 우선');
  eq(mk('User-agent: *\nAllow: /\n\nUser-agent: poke-alert\nDisallow: /').code, 1, '전용 그룹 차단이 우선');
  // 대소문자 무시 / 주석 / 빈 Disallow
  eq(mk('USER-AGENT: *\nDISALLOW: /news/ # 주석').modified, '2026-12-10', '지시어 대소문자·주석');
  eq(mk('User-agent: *\nDisallow:').pending, 1, '빈 Disallow는 모두 허용');
  // 다른 봇만 막는 규칙은 영향 없음
  eq(mk('User-agent: googlebot\nDisallow: /').pending, 1, '다른 봇 규칙은 무시');
});

test('20. 서로 다른 URL의 같은 제목·날짜 글: 나중 실행에서 나타나도 중복 알림 없음', () => {
  const sb = sandbox();
  setFixture(sb, { items: BASE_ITEMS }); run(sb);
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS] }); run(sb);
  eq(pend(sb.state).length, 1);
  const mirror = { ...P_NEW, href: 'https://www.pokemonkorea.co.kr/news/2/77777#mirror' };
  setFixture(sb, { items: [mirror, P_NEW, ...BASE_ITEMS] }); run(sb); run(sb);
  eq(pend(sb.state).length, 1, '다른 주소로 다시 올라와도 알림은 1건');
  ok(mirror.href in readJson(sb.state).seen, '새 주소도 기록은 한다');
  // 제목이 같아도 날짜가 다르면 별개의 글
  setFixture(sb, { items: [{ ...P_NEW, href: '/news/2/88888', date: '2026년 12월 20일' }, mirror, P_NEW, ...BASE_ITEMS] }); run(sb);
  eq(pend(sb.state).length, 2);
});

test('21. 손상/비정상 JSON을 여러 형태로 만나도 기존 파일을 덮어쓰지 않고 임시 파일도 남기지 않는다', () => {
  const cases = [
    ['state', '{ "seen": {broken'], ['state', '[]'], ['state', '"문자열"'],
    ['state', JSON.stringify({ seen: [], pending: [], errors: [] })],
    ['state', JSON.stringify({ seen: { 'https://x.kr/a': 'oops' }, pending: [], errors: [] })],
    ['state', JSON.stringify({ seen: {}, pending: {}, errors: [] })],
    ['data', '{ "products": [ '], ['data', '[1,2]'],
  ];
  for (const [which, content] of cases) {
    const sb = sandbox();
    setFixture(sb, { items: BASE_ITEMS }); run(sb);
    const f = which === 'state' ? sb.state : sb.data;
    fs.writeFileSync(f, content);
    const before = [sha(sb.state), sha(sb.data)];
    setFixture(sb, { items: [P_NEW, ...BASE_ITEMS] });
    const r = run(sb);
    eq(r.code, 1, `${which}: ${content}`);
    eq([sha(sb.state), sha(sb.data)], before, `${which} 손상 시 파일이 바뀜: ${content}`);
    eq(fs.readdirSync(path.dirname(sb.state)).filter(n => n.includes('.tmp-')), [], '임시 파일 잔여물');
  }
});

test('22. 아직 발송 전인 새 글 알림이 있으면 같은 글의 수정 알림을 따로 쌓지 않는다 (수정일 기록은 갱신)', () => {
  const sb = sandbox();
  const url = NEWS(30001);
  const det = d => ({ [url]: `<p>수정일 ${d}</p>` });
  setFixture(sb, { items: BASE_ITEMS, details: {} }); run(sb);                       // 기준선
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS], details: det('2026년 12월 10일') }); run(sb); // 새 글 알림 1건
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS], details: det('2026년 12월 12일') }); run(sb); run(sb);
  eq(pend(sb.state).map(x => x.type), ['new']);
  eq(readJson(sb.state).seen[url].modified, '2026-12-12');
  // 새 글 알림이 이미 발송되어 pending에서 빠진 뒤의 수정은 정상 알림
  const s = readJson(sb.state); s.pending = []; fs.writeFileSync(sb.state, JSON.stringify(s));
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS], details: det('2026년 12월 13일') }); run(sb); run(sb);
  eq(pend(sb.state).map(x => x.type), ['changed']);
});

// ── 실제 fetch 경로(가짜 fetch로 대체) ──────────────────
function stubbed(sb, cfg, extraEnv = {}) {
  const stub = path.join(sb.dir, 'fetch-stub.mjs');
  fs.writeFileSync(stub, `
    import fs from 'node:fs';
    const cfg = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(sb.dir, 'stub-cfg.json'))}, 'utf8'));
    const counts = {};
    globalThis.fetch = async (url, opts = {}) => {
      const key = new URL(url).pathname === '/robots.txt' ? 'robots' : (url === 'https://pokemonkorea.co.kr/' ? 'list' : 'detail');
      counts[key] = (counts[key] || 0) + 1;
      fs.appendFileSync(${JSON.stringify(path.join(sb.dir, 'stub-log.jsonl'))}, JSON.stringify({ key, url, ua: opts.headers && opts.headers['User-Agent'], aborts: !!opts.signal }) + '\\n');
      const rules = cfg[key] || [{ status: 404 }];
      const r = rules[Math.min(counts[key] - 1, rules.length - 1)];
      if (r.throw) throw new TypeError('fetch failed');
      return new Response(r.body ?? '', { status: r.status });
    };`);
  fs.writeFileSync(path.join(sb.dir, 'stub-cfg.json'), JSON.stringify(cfg));
  const env = { ...process.env, MONITOR_DATA: sb.data, MONITOR_STATE: sb.state, ...extraEnv };
  delete env.MONITOR_FIXTURE;
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, MONITOR], { cwd: sb.dir, env, encoding: 'utf8', timeout: 120000 });
  const logf = path.join(sb.dir, 'stub-log.jsonl');
  const log = fs.existsSync(logf) ? fs.readFileSync(logf, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  fs.rmSync(logf, { force: true });
  const n = k => log.filter(x => x.key === k).length;
  return { code: r.status, out: r.stdout + r.stderr, log, n };
}

test('23. 실제 fetch 경로: robots 404는 1회만 요청, 목록 503은 재시도 후 성공, User-Agent/타임아웃 사용', () => {
  const sb = sandbox();
  const r = stubbed(sb, {
    robots: [{ status: 404 }],
    list: [{ status: 503 }, { status: 200, body: page([P_NEW]) }],
    detail: [{ status: 200, body: '<p>수정일 2026년 12월 11일</p>' }],
  });
  eq(r.code, 0, r.out);
  eq([r.n('robots'), r.n('list'), r.n('detail')], [1, 2, 1], '요청 횟수');
  ok(r.log.every(x => /POKE-ALERT/.test(x.ua ?? '') && x.aborts), 'UA와 타임아웃 신호가 모든 요청에 있어야 함');
  eq(readJson(sb.state).seen[NEWS(30001)].modified, '2026-12-11');
});

test('24. 실제 fetch 경로: 목록이 404면 재시도 없이 오류로 끝나고, 기존 기록은 보존된다', () => {
  const sb = sandbox();
  setFixture(sb, { items: [P_NEW, ...BASE_ITEMS] }); run(sb); // 기존 기록 만들기(fixture)
  const s0 = readJson(sb.state), d0 = readJson(sb.data);
  const r = stubbed(sb, { robots: [{ status: 200, body: '' }], list: [{ status: 404 }] });
  eq(r.code, 1); eq(r.n('list'), 1, '404는 재시도하지 않음');
  const s1 = readJson(sb.state), d1 = readJson(sb.data);
  eq(s1.seen, s0.seen); eq(d1.products, d0.products); eq(d1.monitor.state, 'error');
});

test('25. 실제 fetch 경로: 상세 페이지 요청은 한 번에 최대 6건으로 제한된다', () => {
  const sb = sandbox();
  const items = Array.from({ length: 9 }, (_, i) => ({ href: `/news/2/4000${i}`, title: `포켓몬 카드 게임 확장팩 「테스트${i}」 발매!`, cat: '카드 게임', date: '2026년 12월 1일' }));
  const r = stubbed(sb, { robots: [{ status: 200, body: 'User-agent: *\nDisallow: /admin' }], list: [{ status: 200, body: page(items) }], detail: [{ status: 200, body: '<p>수정일 2026년 12월 11일</p>' }] });
  eq(r.code, 0, r.out);
  eq([r.n('robots'), r.n('list'), r.n('detail')], [1, 1, 6]);
  eq(Object.keys(readJson(sb.state).seen).length, 9); eq(pend(sb.state), []);
});

test('26. GitHub Actions 단계 재현(monitor.yml과 동일한 명령): 실행 → git add 두 파일 → 커밋, 성공/실패 모두', () => {
  if (spawnSync('git', ['--version']).status !== 0) return 'SKIP';
  const sb = sandbox();
  const repo = path.join(sb.dir, 'repo');
  fs.mkdirSync(path.join(repo, 'data'), { recursive: true }); fs.mkdirSync(path.join(repo, 'docs'));
  fs.copyFileSync(MONITOR, path.join(repo, 'monitor.mjs'));
  fs.writeFileSync(path.join(repo, 'data/state.json'), JSON.stringify({ seen: {}, pending: [], errors: [] }));
  fs.writeFileSync(path.join(repo, 'docs/data.json'), JSON.stringify({ kakao: { state: 'connected' }, products: [], raffles: [], schedule: [] }));
  const sh = (cmd, env = {}) => spawnSync('bash', ['-ec', cmd], { cwd: repo, env: { ...process.env, ...env }, encoding: 'utf8' });
  eq(sh('git init -q && git config user.name t && git config user.email t@t && git add -A && git commit -qm seed').status, 0);
  const step = 'git config user.name "poke-alert-bot"; git config user.email "poke-alert-bot@users.noreply.github.com"; git add docs/data.json data/state.json; git diff --cached --quiet || (git commit -qm "확인 결과 업데이트")';
  // 1) 정상 실행: 기본 경로(환경변수 없음) + fixture
  setFixture(sb, { items: [P_OLD, N_OLD] });
  let r = sh('node monitor.mjs', { MONITOR_FIXTURE: sb.fx }); eq(r.status, 0, r.stdout + r.stderr);
  eq(sh(step).status, 0);
  eq(sh('git show --name-only --format= HEAD').stdout.trim().split('\n').sort(), ['data/state.json', 'docs/data.json']);
  // 2) 오류 실행(목록 없음): 종료 코드 1이어도 저장 단계는 if: always()로 실행되고, 파일은 유효한 JSON
  fs.writeFileSync(path.join(sb.fx, 'list.html'), '<html>점검중</html>');
  r = sh('node monitor.mjs', { MONITOR_FIXTURE: sb.fx }); eq(r.status, 1);
  eq(sh(step).status, 0);
  eq(readJson(path.join(repo, 'docs/data.json')).kakao, { state: 'connected' }, 'kakao 값 보존');
  eq(readJson(path.join(repo, 'data/state.json')).errors.length, 1);
  eq(sh('git status --porcelain').stdout.trim(), '', '커밋되지 않은 잔여 파일이 없어야 함');
});


test('27. 날짜 검증: 실제 달력에 있는 날짜만 통과 (윤년 포함), 수정일도 동일', () => {
  const sb = sandbox();
  const mk = (id, date) => ({ href: `/news/2/${id}`, title: `포켓몬 카드 게임 확장팩 「날짜${id}」 발매!`, cat: '카드 게임', date });
  const valid = [mk(50001, '2028년 2월 29일'), mk(50002, '2026년 12월 31일'), mk(50003, '2026년 2월 28일')];
  const invalid = [
    mk(60001, '2026년 2월 30일'), mk(60002, '2025년 2월 29일'), mk(60003, '2026년 4월 31일'), mk(60004, '2026년 6월 31일'),
    mk(60005, '2026년 9월 31일'), mk(60006, '2100년 2월 29일'), mk(60007, '2026년 0월 10일'), mk(60008, '2026년 12월 0일'),
    mk(60009, '2026년 13월 1일'), mk(60010, '2101년 1월 1일'), mk(60011, '1989년 1월 1일'),
  ];
  const det = {
    [NEWS(50001)]: '<p>수정일 2028년 02월 29일</p>',   // 윤일: 인정
    [NEWS(50002)]: '<p>수정일 2026년 02월 30일</p>',   // 없는 날짜: 못 읽은 것으로 처리
    [NEWS(50003)]: '<p>수정일 2025년 02월 29일</p>',   // 평년 2/29: 못 읽은 것으로 처리
  };
  setFixture(sb, { items: [...valid, ...invalid], details: det });
  eq(run(sb).code, 0);
  const seen = readJson(sb.state).seen;
  eq(Object.keys(seen).sort(), valid.map(v => NEWS(v.href.split('/').pop())).sort(), '실제 존재하는 날짜의 글만 기록');
  eq(seen[NEWS(50001)].date, '2028년 02월 29일');
  eq(seen[NEWS(50001)].modified, '2028-02-29');
  eq(seen[NEWS(50002)].modified, null); eq(seen[NEWS(50003)].modified, null);
  // 이미 기록된 수정일이 있을 때, 존재하지 않는 수정일은 기존 값을 덮어쓰지 못한다
  const s = readJson(sb.state); s.seen[NEWS(50002)].modified = '2026-12-01'; fs.writeFileSync(sb.state, JSON.stringify(s));
  eq(run(sb).code, 0); eq(readJson(sb.state).seen[NEWS(50002)].modified, '2026-12-01'); eq(pend(sb.state), []);
});

test('28. robots.txt를 읽지 못했을 때: 4xx는 진행, 5xx·429·연결 실패는 요청 없이 멈추고 기록 보존, 일시 오류는 재시도 후 진행', () => {
  const trial = robots => {
    const sb = sandbox();
    setFixture(sb, { items: [P_OLD, N_OLD] }); eq(run(sb).code, 0);
    const s0 = readJson(sb.state), d0 = readJson(sb.data);
    const r = stubbed(sb, { robots, list: [{ status: 200, body: page([P_OLD, N_OLD]) }], detail: [{ status: 200, body: '<p>수정일 2026년 12월 01일</p>' }] });
    return { sb, r, s0, d0 };
  };
  for (const code of [404, 403, 410]) {
    const { r } = trial([{ status: code }]);
    eq(r.code, 0, `HTTP ${code}는 진행해야 함\n${r.out}`); eq([r.n('robots'), r.n('list')], [1, 1], `HTTP ${code} 요청 수`);
  }
  const blocked = [['HTTP 503', [{ status: 503 }]], ['HTTP 500', [{ status: 500 }]], ['HTTP 429', [{ status: 429 }]], ['연결 실패', [{ throw: true }]]];
  for (const [label, robots] of blocked) {
    const { sb, r, s0, d0 } = trial(robots);
    eq(r.code, 1, `${label}: 종료 코드`);
    eq([r.n('list'), r.n('detail')], [0, 0], `${label}: robots를 모르면 목록/상세 요청을 보내면 안 됨`);
    eq(r.n('robots'), 2, `${label}: robots는 최대 2회 시도`);
    const s1 = readJson(sb.state), d1 = readJson(sb.data);
    ok(/robots/.test(d1.monitor.message), `${label}: 오류 메시지에 robots 언급`);
    eq([s1.seen, s1.pending, s1.errors.length], [s0.seen, s0.pending, s0.errors.length + 1], `${label}: 기록 보존`);
    eq([d1.products, d1.raffles, d1.kakao], [d0.products, d0.raffles, d0.kakao], `${label}: 홈페이지 데이터 보존`);
  }
  // 일시적 5xx는 재시도 후 정상 진행
  const { r } = trial([{ status: 503 }, { status: 200, body: 'User-agent: *\nDisallow: /admin' }]);
  eq(r.code, 0, r.out); eq([r.n('robots'), r.n('list')], [2, 1]);
  // 응답이 와서 전체 차단이면 당연히 멈춤(기존 동작)
  eq(trial([{ status: 200, body: 'User-agent: *\nDisallow: /' }]).r.code, 1);
});

// ── 저장 실패 주입(테스트 전용 사전 로드 파일; 운영 코드에는 훅이 없음) ──
function faulted(sb, mode, { env = {} } = {}) {
  const f = path.join(sb.dir, 'fault.mjs');
  fs.writeFileSync(f, `
    import fs from 'node:fs';
    const mode = ${JSON.stringify(mode)};
    const boom = m => Object.assign(new Error('EIO: 주입된 저장 오류 (' + m + ')'), { code: 'EIO' });
    const origRename = fs.renameSync, origWrite = fs.writeFileSync;
    let stateRenames = 0;
    fs.renameSync = (a, b) => {
      const to = String(b);
      if (mode === 'state-rename' && to.endsWith('state.json')) throw boom('state rename');
      if (mode === 'data-rename' && to.endsWith('data.json')) throw boom('data rename');
      if (mode === 'data-rename-rollback-fails') {
        if (to.endsWith('data.json')) throw boom('data rename');
        if (to.endsWith('state.json') && ++stateRenames >= 2) throw boom('state rollback');
      }
      return origRename(a, b);
    };
    fs.writeFileSync = (file, ...rest) => {
      if (mode === 'data-stage' && String(file).includes('data.json.tmp-')) throw boom('data stage');
      return origWrite(file, ...rest);
    };`);
  const e = { ...process.env, MONITOR_FIXTURE: sb.fx, MONITOR_DATA: sb.data, MONITOR_STATE: sb.state, ...env };
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(f).href, MONITOR], { cwd: sb.dir, env: e, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}
const leftovers = sb => fs.readdirSync(path.dirname(sb.state)).filter(n => n.includes('.tmp-'));

test('29. 저장 실패 시 state/data 불일치 없음: 준비 단계 실패·교체 단계 실패는 모두 이전 상태로, 되돌리기까지 실패하면 크게 알림', () => {
  const fresh = () => {
    const sb = sandbox();
    setFixture(sb, { items: BASE_ITEMS }); eq(run(sb).code, 0);
    setFixture(sb, { items: [P_NEW, ...BASE_ITEMS] }); // 이번 실행에서 새 글 1건이 생기는 상황
    return { sb, before: [sha(sb.state), sha(sb.data)] };
  };
  // (a) data 교체 단계 실패 → 먼저 바뀐 state도 원래대로 복구
  { const { sb, before } = fresh(); const r = faulted(sb, 'data-rename');
    eq(r.code, 1); ok(/되돌렸어요/.test(r.out), '복구 안내 메시지\n' + r.out);
    eq([sha(sb.state), sha(sb.data)], before, '(a) 두 파일 모두 이전 상태'); eq(leftovers(sb), [], '(a) 임시 파일');
    // 이후 정상 실행하면 새 글이 정확히 한 번 반영되고 state와 data가 일치
    eq(run(sb).code, 0);
    eq(pend(sb.state).length, 1); ok(readJson(sb.data).products.some(x => x.url === NEWS(30001)), '(a) data에도 반영');
    ok(NEWS(30001) in readJson(sb.state).seen, '(a) state에도 반영'); }
  // (b) 첫 번째(state) 교체부터 실패
  { const { sb, before } = fresh(); const r = faulted(sb, 'state-rename');
    eq(r.code, 1); eq([sha(sb.state), sha(sb.data)], before, '(b)'); eq(leftovers(sb), [], '(b) 임시 파일'); }
  // (c) 준비 단계(data 임시 파일 쓰기) 실패 → 어떤 원본도 건드리지 않음
  { const { sb, before } = fresh(); const r = faulted(sb, 'data-stage');
    eq(r.code, 1); ok(/저장 준비 중 실패/.test(r.out), r.out);
    eq([sha(sb.state), sha(sb.data)], before, '(c)'); eq(leftovers(sb), [], '(c) 임시 파일'); }
  // (d) 복구마저 실패하면: 종료 코드 1과 함께 수동 확인 필요를 분명히 알림, data는 그대로, 임시 파일 잔여물 없음
  { const { sb, before } = fresh(); const r = faulted(sb, 'data-rename-rollback-fails');
    eq(r.code, 1); ok(/되돌리지 못한 파일/.test(r.out) && /state\.json/.test(r.out), '(d) 경고 메시지\n' + r.out);
    eq(sha(sb.data), before[1], '(d) data는 그대로'); eq(leftovers(sb), [], '(d) 임시 파일'); }
  // (e) state와 data를 같은 파일로 지정한 잘못된 설정은 쓰기 전에 거부
  { const sb = sandbox(); setFixture(sb, { items: BASE_ITEMS }); run(sb);
    const before = sha(sb.state);
    const env = { ...process.env, MONITOR_FIXTURE: sb.fx, MONITOR_DATA: sb.state, MONITOR_STATE: sb.state };
    const r = spawnSync(process.execPath, [MONITOR], { cwd: sb.dir, env, encoding: 'utf8' });
    eq(r.status, 1); eq(sha(sb.state), before, '(e) 파일 보존');
    ok(/같은 파일/.test(r.stdout + r.stderr), '(e) 원인을 알려 주는 메시지\n' + r.stdout + r.stderr); }
});

test('30. 발매일: 앞쪽의 안내 문구를 건너뛰고 실제 날짜를 찾으며 잘못된 날짜는 제외한다', () => {
  const sb = sandbox();
  const products = [
    { href: 'https://pokemoncard.co.kr/card/1004', title: '포켓몬 카드 게임 MEGA 확장팩 「파동시커」 발매!', cat: '카드 게임', date: '2026년 12월 04일' },
    { href: 'https://pokemoncard.co.kr/card/1003', title: '포켓몬 카드 게임 MEGA 덱 세트 발매!', cat: '카드 게임', date: '2026년 12월 04일' },
    { href: 'https://pokemoncard.co.kr/card/1002', title: '포켓몬 카드 게임 MEGA 확장팩 「테스트」 발매!', cat: '카드 게임', date: '2026년 12월 03일' },
  ];
  const details = {
    'https://pokemoncard.co.kr/card/1004': '<p>발매일 안내</p><p>상품 정보</p><li>발매일 2026-12-23</li>',
    'https://pokemoncard.co.kr/card/1003': '<li>발매일：2026-12-11</li>',
    'https://pokemoncard.co.kr/card/1002': '<li>발매일 2026-02-30</li>',
  };
  setFixture(sb, { items: products, details, robots: 'User-agent: *\\nAllow: /card/' });
  eq(run(sb).code, 0);
  const out = readJson(sb.data).products;
  eq(out.find(x => x.url === products[0].href).releaseDate, '2026-12-23');
  eq(out.find(x => x.url === products[1].href).releaseDate, '2026-12-11');
  ok(!('releaseDate' in out.find(x => x.url === products[2].href)), '존재하지 않는 날짜는 저장하지 않아야 함');
});

test('32. 응모 마감일이 지난 추첨은 숨기고, 진행 중이거나 날짜를 확인하지 못한 추첨은 유지한다', () => {
  const sb = sandbox();
  const expired = { ...R_NEW, href: '/news/2/52001', title: '포켓몬 카드 게임 추첨 응모 마감 테스트' };
  const active = { ...R_NEW, href: '/news/2/52002', title: '포켓몬 카드 게임 추첨 응모 진행 테스트' };
  const unknown = { ...R_NEW, href: '/news/2/52003', title: '포켓몬 카드 게임 추첨 응모 날짜 미확인 테스트' };
  setFixture(sb, {
    items: [expired, active, unknown],
    details: {
      [NEWS(52001)]: '<p>응모 기간: 2026.12.01 ~ 2026.12.10</p>',
      [NEWS(52002)]: '<p>응모 기간: 2026.12.01 ~ 2026.12.25</p>'
    },
    robots: 'User-agent: *\\nAllow: /'
  });
  eq(run(sb, { now: '2026-12-20T12:00:00.000Z' }).code, 0);
  const raffles = readJson(sb.data).raffles;
  eq(raffles.map(x => x.url).sort(), [NEWS(52002), NEWS(52003)].sort());
  eq(raffles.find(x => x.url === NEWS(52002)).endDate, '2026-12-25');
  ok(!raffles.some(x => x.url === NEWS(52001)), '마감된 응모는 숨겨야 함');
});

test('33. 공식 대회·이벤트 상세 페이지에서 명시된 일정·장소·참가 방법·참가비만 추출한다', () => {
  const sb = sandbox();
  const event = {
    href: '/news/2/53001',
    title: '포켓몬 카드 게임 공식 토너먼트 안내',
    cat: '카드 게임',
    date: '2026년 12월 20일',
  };
  const details = {
    [NEWS(53001)]: '<p>일정: 2026년 12월 27일 14:00</p><p>장소: 포켓몬 카드샵 송도</p><p>참가 방법: 온라인 예약 12월 22일~26일</p><p>참가비: 무료</p>',
  };
  setFixture(sb, { items: [event], details, robots: 'User-agent: *\\nAllow: /news/' });
  eq(run(sb).code, 0);
  const item = readJson(sb.data).tournaments[0];
  eq(item.eventDetails, {
    schedule: '2026년 12월 27일 14:00',
    venue: '포켓몬 카드샵 송도',
    registration: '온라인 예약 12월 22일~26일',
    fee: '무료',
  });
});

test('34. 공식 이벤트 상세 정보가 없는 필드는 임의로 채우지 않는다', () => {
  const sb = sandbox();
  const event = {
    href: '/news/2/53002',
    title: '포켓몬 공식 체험 행사 안내',
    cat: '이벤트',
    date: '2026년 12월 20일',
  };
  setFixture(sb, {
    items: [event],
    details: { [NEWS(53002)]: '<p>장소: 포켓몬 센터</p><p>참가 방법: 현장 접수</p>' },
    robots: 'User-agent: *\\nAllow: /news/',
  });
  eq(run(sb).code, 0);
  const item = readJson(sb.data).officialEvents[0];
  eq(item.eventDetails, { venue: '포켓몬 센터', registration: '현장 접수' });
  ok(!('schedule' in item.eventDetails) && !('fee' in item.eventDetails), '없는 값은 생략');
});

// ── 실행 ────────────────────────────────────────────────
let failed = 0, skipped = 0;
for (const t of tests) {
  try {
    const r = t.fn();
    if (r === 'SKIP') { skipped++; console.log(`SKIP  ${t.name}`); continue; }
    if (t.name.startsWith('9.')) continue;
    console.log(`PASS  ${t.name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${t.name}\n      ${String(e.message).replace(/\n/g, '\n      ')}`);
  }
}

// 9번: 실제 파일 변경 여부
{
  const after = REAL_FILES.map(sha);
  const same = after.every((h, i) => h === realBefore[i]);
  console.log(`${same ? 'PASS' : 'FAIL'}  9. 실제 data/state.json, docs/data.json 변경 없음 (${REAL_FILES.map((f, i) => `${path.relative(ROOT, f)}: ${after[i] === 'MISSING' ? '없음' : after[i].slice(0, 8)}`).join(', ')})`);
  if (!same) failed++;
}

for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
console.log(`\n결과: ${tests.length - failed - skipped}개 통과, ${failed}개 실패, ${skipped}개 건너뜀`);
process.exitCode = failed ? 1 : 0;

test('31. 게시일 기준 14일 이상 지난 신제품은 홈페이지 목록에서 제외하고 13일 이내는 유지한다', () => {
  const sb = sandbox();
  const stale = { ...P_NEW, href: '/news/2/51001', title: '포켓몬 카드 게임 오래된 확장팩 발매!', date: '2026년 12월 05일' };
  const boundary = { ...P_NEW, href: '/news/2/51002', title: '포켓몬 카드 게임 14일 된 확장팩 발매!', date: '2026년 12월 05일' };
  const recent = { ...P_NEW, href: '/news/2/51003', title: '포켓몬 카드 게임 최근 확장팩 발매!', date: '2026년 12월 06일' };
  setFixture(sb, { items: [stale, boundary, recent] });
  eq(run(sb, { now: '2026-12-19T12:00:00.000Z' }).code, 0);
  const products = readJson(sb.data).products;
  eq(products.map(x => x.url), [NEWS(51003)], '14일 이상 된 신제품은 사라지고 13일 된 신제품은 남아야 함');
});
