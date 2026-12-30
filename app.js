import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import * as CFG from './config.js';
import { startOut, showOut, isNaverShare, openNaverShare, openGpxShare, isEtShare, openEtShare } from './out.js'; // 없는 항목이 있어도 앱이 멈추지 않게 통째로 가져옴
import { startPhone, showPhone } from './phone.js';
const { SUPABASE_URL, SUPABASE_KEY } = CFG, GAMEPASS_FN = CFG.GAMEPASS_FN || 'gamepass';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https:\/\/[^\s'"()<>\\]+$/.test(u || '') ? u : '';
const SH = { tv: ['#ff5a3c', '#e8433a', '#ff7a45'], game: ['#4a5cff', '#5b3df5', '#2f7bff'], mobile: ['#a03df5', '#8b2fd6', '#c04bd8'], comic: ['#e8a400', '#d98c00', '#f0b51c'], act: ['#13a06f', '#0e8f7a', '#3a9d4a'] };
const TN = { tv: '영상', game: '게임', comic: '만화', act: '활동' }, TT = { 1: '30분', 2: '2시간', 3: '하루' }, EN = { 1: '가볍게', 2: '보통', 3: '빡세게' };
const NEXT = { want: 'doing', doing: 'done', done: 'want', paused: 'doing' }, SL = { want: '하고 싶음', doing: '하는 중', done: '다 했음', paused: '하다 말았음' };
// 종류·장르 (뽑기 기준)
const KIND = { drama: '시리즈', movie: '영화', game: '게임', mobile: '모바일 게임', webtoon: '웹툰', book: '만화책', act: '활동' };
// 큰 분류 4개: 영상 / 게임 / 만화 / 활동 (항목에는 그대로 종류만 저장, 화면에서 묶음)
const CATS = [['video', '영상', ['drama', 'movie']], ['games', '게임', ['game', 'mobile']], ['comic', '만화', ['webtoon', 'book']], ['act', '활동', ['act']]];
const catOf = k => CATS.find(c => c[2].includes(k));
const kindIn = (v, i) => v === 'all' || kindOf(i) === v || !!CATS.find(c => c[0] === v)?.[2].includes(kindOf(i));
// 분류 버튼: 큰 분류 + (고른 분류에 종류가 2개 이상이면) 그 안의 종류
function catChips(cur, attr, allLabel) {
  const c = CATS.find(x => x[0] === cur) || catOf(cur);
  let h = [['all', allLabel], ...CATS.map(x => [x[0], x[1]])].map(([v, b]) => `<button class="chip" ${attr}="${v}" aria-pressed="${v === cur || !!(c && v === c[0])}">${b}</button>`).join('');
  if (c && c[2].length > 1) h += '<span class="csep" aria-hidden="true"></span>' + [[c[0], '전체'], ...c[2].map(k => [k, KIND[k]])].map(([v, b]) => `<button class="chip csub" ${attr}="${v}" aria-pressed="${v === cur}">${b}</button>`).join('');
  return h;
}
const kindOf = it => it.type === 'game' ? (it.sub === 'mobile' ? 'mobile' : 'game') : it.type === 'act' ? 'act' : it.type === 'comic' ? (it.sub === 'webtoon' ? 'webtoon' : 'book') : (it.sub || (it.ref?.type === 'movie' ? 'movie' : 'drama'));
const TMDB_G = { 28: '액션', 12: '모험', 16: '애니메이션', 35: '코미디', 80: '범죄', 99: '다큐', 18: '드라마', 10751: '가족', 14: '판타지', 36: '역사', 27: '공포', 10402: '음악', 9648: '미스터리', 10749: '로맨스', 878: 'SF', 53: '스릴러', 10752: '전쟁', 37: '서부', 10759: '액션', 10762: '키즈', 10763: '시사', 10764: '예능', 10765: 'SF', 10766: '드라마', 10767: '예능', 10768: '전쟁', 10770: '드라마' };
const RAWG_G = { action: '액션', adventure: '어드벤처', 'role-playing-games-rpg': 'RPG', strategy: '전략', shooter: '슈팅', puzzle: '퍼즐', racing: '레이싱', sports: '스포츠', simulation: '시뮬레이션', platformer: '플랫폼', fighting: '격투', arcade: '아케이드', casual: '캐주얼', indie: '인디', family: '가족', 'board-games': '보드', card: '카드', educational: '교육', 'massively-multiplayer': 'MMO' };
const GENRE_VOCAB = {
  drama: ['드라마', '로맨스', '코미디', '액션', '스릴러', '범죄', '미스터리', '공포', 'SF', '판타지', '예능', '다큐', '애니메이션', '역사', '가족'],
  movie: ['드라마', '로맨스', '코미디', '액션', '스릴러', '범죄', '미스터리', '공포', 'SF', '판타지', '다큐', '애니메이션', '역사', '가족', '모험', '음악'],
  game: ['액션', '어드벤처', 'RPG', '전략', '슈팅', '퍼즐', '레이싱', '스포츠', '시뮬레이션', '격투', '플랫폼', '캐주얼', '인디', 'MMO', '보드', '카드'],
  act: ['야외', '운동', '전시', '공연', '여행', '맛집', '모임', '취미', '배움'],
  webtoon: ['액션', '판타지', '로맨스', '드라마', '코미디', '스릴러', '무협', '스포츠', '일상', '학원', 'SF', '공포', '미스터리'],
};
GENRE_VOCAB.book = GENRE_VOCAB.webtoon;
GENRE_VOCAB.mobile = [...GENRE_VOCAB.game, '카지노', '퀴즈', '음악', '단어'];
const PLAY_G = { GAME_ACTION: '액션', GAME_ADVENTURE: '어드벤처', GAME_ARCADE: '아케이드', GAME_BOARD: '보드', GAME_CARD: '카드', GAME_CASINO: '카지노', GAME_CASUAL: '캐주얼', GAME_EDUCATIONAL: '교육', GAME_MUSIC: '음악', GAME_PUZZLE: '퍼즐', GAME_RACING: '레이싱', GAME_ROLE_PLAYING: 'RPG', GAME_SIMULATION: '시뮬레이션', GAME_SPORTS: '스포츠', GAME_STRATEGY: '전략', GAME_TRIVIA: '퀴즈', GAME_WORD: '단어' };
const isAndroid = /Android/i.test(navigator.userAgent);
// 안드로이드 크롬에서 패키지 이름으로 앱 실행 (설치 경로 무관)
// AppShelf 열기 (안 깔려 있으면 F-Droid 페이지로)
const SHELF = 'io.github.xtratter.appshelf';
const shelfUrl = () => `intent://launch#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=${SHELF};S.browser_fallback_url=${encodeURIComponent('https://f-droid.org/packages/' + SHELF + '/')};end`;
// 짬 나면 안드로이드 앱 안에서 열렸을 때 앱이 넣어 주는 연결 (설치된 앱 목록, 앱 실행, 공유 받은 내용)
const APP = window.JjamApp || null;
// 만화책 뷰어(mana-nook)가 깔려 있나: 앱에서 돌아올 때마다 다시 확인
let nookOk = null;
const hasNook = () => { if (nookOk === null) { try { nookOk = !!APP?.hasNook?.(); } catch (e) { nookOk = false; } } return nookOk; };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') nookOk = null; });
const launchUrl = pkg => `intent://launch#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=${pkg};end`;
const genresTmdb = ids => [...new Set((ids || []).map(i => TMDB_G[i]).filter(Boolean))].slice(0, 4);
const genresRawg = slugs => [...new Set((slugs || []).map(g => RAWG_G[g]).filter(Boolean))].slice(0, 4);

const items = new Map();
let sb = null, user = null, settings = { tmdb: '', rawg: '', auto: true };
let loadingP = null;
let addType = 'tv', filt = (()=>{ try { return localStorage.getItem('jjam-filt') || 'all'; } catch (e) { return 'all'; } })(), q = '', K = 'all', G = 'all', shuffle = 0, editId = null, pSrc = 'tv';

const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const daysTo = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return Math.round((new Date(y, m - 1, d) - today()) / 864e5); };
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- POE2: 빌드 노트 앱(poe2-build-note)의 내 캐릭터를 카드에 ----------
   같은 사이트(cywc3.github.io)에 있는 char.json을 읽어 지금 시즌·캐릭터를 보여 주고, ▶ 빌드로 빌드 노트 앱을 엶 */
const POE_BASE = 'https://cywc3.github.io/poe2-build-note/', POE_PKG = 'io.github.cywc3.poe2note';
const isPoe2 = it => it.type === 'game' && /path\s*of\s*exile\s*2|패스\s*오브\s*엑자일\s*2|poe\s*2/i.test(it.title || '');
const POE_LEAGUE = { 'Conquerors of Wraeclast': '레이클라스트의 정복자들' };
const POE_CLS = { 'Abyssal Lich': '심연의 리치', 'Acolyte of Chayula': '애컬라이트 오브 차율라', Amazon: '아마존', Assassin: '어쌔신', 'Blood Mage': '블러드 메이지', Chronomancer: '크로노맨서', Deadeye: '데드아이', 'Disciple of Varashta': '디사이플 오브 바라시타', 'Gemling Legionnaire': '젬링 리저네어', Infernalist: '인퍼널리스트', Infiltrator: '인필트레이터', Invoker: '인보커', Knight: '나이트', Lich: '리치', 'Martial Artist': '마셜 아티스트', 'Master at Arms': '마스터 앳 암즈', Oracle: '오라클', Pathfinder: '패스파인더', Ritualist: '리추얼리스트', Shaman: '샤먼', 'Smith of Kitava': '스미스 오브 키타바', 'Spirit Walker': '스피릿 워커', Stormweaver: '스톰위버', Tactician: '택티션', Titan: '타이탄', Warbringer: '워브링어', Witchhunter: '위치헌터', Druid: '드루이드', Duelist: '듀얼리스트', Huntress: '헌트리스', Mercenary: '머서너리', Monk: '몽크', Ranger: '레인저', Sorceress: '소서리스', Warrior: '워리어', Witch: '위치', Shadow: '쉐도우' };
let poeChar = null;
async function loadPoe() {
  if (![...items.values()].some(isPoe2)) return;
  try {
    const c = await (await fetch(POE_BASE + 'char.json', { cache: 'no-cache' })).json();
    if (!c?.name) return;
    const next = { league: POE_LEAGUE[c.league] || c.league || '', name: c.name, level: c.level, cls: POE_CLS[c.cls] || c.cls || '' };
    if (JSON.stringify(next) !== JSON.stringify(poeChar)) { poeChar = next; render(); }
  } catch (e) { }
}
const poeLine = () => poeChar ? `${poeChar.league ? poeChar.league + ' · ' : ''}${poeChar.name} Lv${poeChar.level} ${poeChar.cls}`.trim() : '';
function openPoe() {
  const web = POE_BASE + '#guide';
  if (!isAndroid) return window.open(web, '_blank', 'noopener');
  const url = `intent://open?v=guide#Intent;scheme=poe2note;package=${POE_PKG};S.browser_fallback_url=${encodeURIComponent(web)};end`;
  if (APP) APP.openExternal(url); else location.href = url;
}
/* ---------- 시리즈·영화: 볼 수 있는 OTT 앱의 작품 페이지로 바로 ----------
   JustWatch(Edge Function ?src=ott)로 작품 페이지 주소를 찾아 it.ott=[{k,u}]에 저장, 카드에 '▶ 넷플릭스' 버튼 */
const OTT_PKG = { netflix: 'com.netflix.mediaclient', disney: 'com.disney.disneyplus', coupang: 'com.coupang.mobile.play', tving: 'net.cj.cjhv.gs.tving', wavve: 'kr.co.captv.pooqV2', watcha: 'com.frograms.wplay' };
const OTT_NAME = { netflix: '넷플릭스', disney: '디즈니+', coupang: '쿠팡플레이', tving: '티빙', wavve: '웨이브', watcha: '왓챠', apple: '애플TV+', prime: '프라임' };
// 구독 중인 곳 먼저
const ottBest = it => { const l = (it.ott || []).filter(x => x?.u && /^https:\/\//.test(x.u)); const sub = settings?.subs || ['netflix', 'disney', 'coupang']; return l.find(x => sub.includes(x.k)) || l[0] || null; };
function openOtt(k, u) {
  const pkg = OTT_PKG[k];
  if (!isAndroid || !pkg) return window.open(u, '_blank', 'noopener');
  const m = u.match(/^https:\/\/([^#]+)/); if (!m) return;
  const url = `intent://${m[1]}#Intent;scheme=https;action=android.intent.action.VIEW;package=${pkg};S.browser_fallback_url=${encodeURIComponent(u)};end`;
  if (APP) APP.openExternal(url); else location.href = url;
}
let ottOff = false;
async function findOtt() {
  if (ottOff || !user) return;
  const WEEK = 7 * 864e5;
  const todo = [...items.values()].filter(i => i.type === 'tv' && i.status !== 'done' && (!i.ottAt || Date.now() - i.ottAt > WEEK))
    .sort((a, b) => (a.status === 'doing' ? 0 : 1) - (b.status === 'doing' ? 0 : 1)).slice(0, 8);
  let found = 0, tried = 0;
  for (const it of todo) {
    let d;
    try {
      const { data, error } = await sb.functions.invoke(`${GAMEPASS_FN || 'gamepass'}?src=ott&q=${encodeURIComponent(it.title)}&type=${it.sub === 'movie' || it.ref?.type === 'movie' ? 'movie' : 'tv'}&year=${encodeURIComponent(it.year || '')}`, { method: 'GET' });
      // 함수가 오류(5xx)를 내면 data가 비어서 와요 → 응답 본문에서 오류 내용을 꺼냄
      let body = data; if (error && error.context?.json) { try { body = await error.context.json(); } catch (e) { } }
      if (error || !body || body.error) throw new Error((body && body.error) || (error && error.message) || '응답 없음');
      d = body;
    } catch (e) { ottOff = true; toast('OTT 바로가기를 찾지 못했어요: ' + String(e.message || e).slice(0, 160), null, null, 12000); return; }
    if (!d || !Array.isArray(d.links)) { ottOff = true; toast('OTT 바로가기: Supabase 함수가 아직 예전 버전이에요 (hyper-endpoint 다시 배포 필요)', null, null, 10000); return; }
    tried++; if (d.links.length) found++;
    const cur = items.get(it.id); if (!cur) continue;
    await patch(it.id, { ott: d.links, ottAt: Date.now() });
  }
  if (tried) console.info(`OTT 바로가기: ${tried}개 확인, ${found}개 찾음`);
}
/* ---------- render ---------- */
const vis = it => kindOf(it) === 'mobile' ? 'mobile' : it.type; // 색·아이콘 구분용 (만화는 comic)
function poster(it, extra = '') {
  const c = SH[vis(it)] || SH.tv, u = safeUrl(it.img);
  const bg = u ? `background-image:url('${u}')` : `background:linear-gradient(150deg,${c[hash(it.id) % 3]},${c[(hash(it.id) + 1) % 3]})`;
  const dd = daysTo(it.due); let due = '';
  const as = airState(it);
  if (as) due = as.kind === 'new' ? `<span class="tag new">${as.byDay ? '새 화 나왔어요' : `새 화 ${as.n}개`}</span>` : as.kind === 'newSeason' ? `<span class="tag new">시즌 ${as.s} 시작</span>` : as.kind === 'seasonDone' ? `<span class="tag">${as.ended ? '종영' : '시즌 끝'} · 다 봤어요?</span>` : `<span class="tag">${nextLabel(as.next)}</span>`;
  else if (it.status === 'paused') due = '<span class="tag">하다 말았음</span>';
  else if (dd !== null && it.status !== 'done') due = dd < 0 ? '<span class="tag due">기한 지남</span>' : dd <= 30 ? `<span class="tag due">${dd === 0 ? '오늘까지' : 'D-' + dd}</span>` : '';
  const poe = isPoe2(it);
  const pl = poe ? `<button class="plus" data-poe="1" aria-label="POE2 빌드 노트 열기">▶ 빌드</button>`
    : it.pkg && /^[\w.]+$/.test(it.pkg) && isAndroid ? `<button class="plus" data-launch="${esc(it.pkg)}" aria-label="${esc(it.title)} 실행">▶ 실행</button>`

    : it.type === 'comic' && it.file && hasNook() ? `<button class="plus" data-comic="${esc(it.id)}" aria-label="${esc(it.title)} 만화책 뷰어로 읽기">▶ 읽기</button>`
    : it.status === 'doing' && (it.type === 'tv' || it.type === 'comic') ? `<button class="plus" data-plus="${esc(it.id)}" aria-label="${esc(it.title)} 다음 ${it.sub === 'book' ? '권' : '화'} 봤음">+1${it.sub === 'book' ? '권' : '화'}</button>` : '';
  const ob = it.type === 'tv' && ottBest(it), obtn = ob ? `<button class="plus ott" data-ott="${esc(ob.k)}" data-u="${esc(ob.u)}" aria-label="${esc(it.title)} ${esc(OTT_NAME[ob.k] || ob.k)}에서 보기">▶ ${esc(OTT_NAME[ob.k] || ob.k)}</button>` : '';
  const btns = obtn ? `<div class="pbtns">${obtn}${pl}</div>` : pl;
  return `<div class="poster ${u ? 'img' : ''} ${extra}" role="button" tabindex="0" data-id="${esc(it.id)}" aria-label="${esc(it.title)}, ${SL[it.status]}. 탭하면 ${SL[NEXT[it.status]]}로" style="${bg}">
    <svg class="gl" aria-hidden="true"><use href="#g-${esc(vis(it))}"/></svg>
    <div class="tags"><span class="tag">${KIND[kindOf(it)]}</span>${it.vols > 1 ? `<span class="tag">${it.vols}권</span>` : ''}${due}${(it.genres || []).filter(g => g !== KIND[kindOf(it)]).slice(0, 2).map(g => `<span class="tag">${esc(g)}</span>`).join('')}</div>
    <div style="${obtn ? (pl ? 'padding-right:170px' : 'padding-right:110px') : pl ? 'padding-right:64px' : ''}"><div class="ptitle">${esc(it.title)}</div>${poe && poeChar ? `<span class="pprog">${esc(poeLine())}</span>` : it.prog && it.status === 'doing' ? `<span class="pprog">▶ ${esc(it.prog)}</span>` : ''}${playLine(it)}${it.why ? `<div class="pwhy">${esc(it.why)}</div>` : ''}</div>${btns}
  </div>`;
}
/* ---------- 매주 나오는 시리즈: TMDB 방영 정보로 '새 화 기다리는 중' 가려내기 ---------- */
let air = (() => { try { return JSON.parse(localStorage.getItem('jjam-air5') || '{}'); } catch (e) { return {}; } })();
const isTmdbTv = i => i.type === 'tv' && i.ref?.src === 'tmdb' && i.ref.type === 'tv';
// 내가 보는 시즌·화: 제목/진도의 "시즌 n", 진도의 마지막 숫자
function myPos(it) {
  const sm = (it.prog || '').match(/시즌\s*(\d+)/) || (it.title || '').match(/시즌\s*(\d+)\s*$/);
  const season = it.ref?.season || (sm ? +sm[1] : 0);
  const p = (it.prog || '').replace(/시즌\s*\d+/, ''), em = p.match(/(\d+)\s*화/) || p.match(/(\d+)(?!.*\d)/);
  return { season, ep: em ? +em[1] : 0 };
}
// { kind: 'new', n } 새 화가 나와 있음 · { kind: 'wait', next } 다 따라잡고 다음 화 기다림 · { kind: 'newSeason', s } 새 시즌 시작
// 방송 요일: 직접 고른 요일, 없으면 TMDB 마지막 방영일의 요일 (최근 3주 안에 방영한 방영 중 시리즈만)
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function autoDays(it) {
  const a = isTmdbTv(it) && air[it.ref.id]; if (!a?.last?.d) return [];
  const d = new Date(a.last.d + 'T00:00:00'), ago = (Date.now() - d) / 864e5;
  return ago <= 21 && (a.returning || a.next) ? [d.getDay()] : [];
}
const airDays = it => it.airDays?.length ? it.airDays : autoDays(it);
// 마지막으로 본 날 다음의 첫 방송일. 그날이 지났으면 새 화가 나온 것
function weekly(it) {
  const days = airDays(it); if (!days.length) return null;
  const base = new Date(it.seenAt || it.upd || Date.now()); base.setHours(0, 0, 0, 0);
  const d = new Date(base); do d.setDate(d.getDate() + 1); while (!days.includes(d.getDay()));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (today > d) return { kind: 'new', byDay: true, on: ymd(d) };
  return { kind: 'wait', next: { d: ymd(d), today: +today === +d }, byDay: true };
}
function airState(it) {
  if (it.status !== 'doing' || !((it.type === 'tv' && it.sub !== 'movie') || (it.type === 'comic' && it.sub === 'webtoon'))) return null; // 시리즈와 연재 웹툰
  const a = isTmdbTv(it) ? air[it.ref.id] : null;
  // 이미 나온 화가 남아 있으면(TMDB 회차 > 내 진도) 요일과 상관없이 '새 화'
  if (a?.last) {
    const me = myPos(it), season = me.season || a.last.s;
    if (a.last.s > season) return { kind: 'newSeason', s: a.last.s };
    if (a.last.s === season && me.ep && me.ep < a.last.e) return { kind: 'new', n: a.last.e - me.ep };
  }
  // 다 따라잡았으면: 직접 정한 요일 → TMDB 다음 화 → 자동 요일 순으로 다음 화 계산
  if (it.airDays?.length || !a?.last) return weekly(it);
  const me = myPos(it), season = me.season || a.last.s;
  if (a.last.s < season) return a.next ? { kind: 'wait', next: a.next } : null;
  if (!me.ep) return weekly(it);
  if (me.ep < a.last.e) return { kind: 'new', n: a.last.e - me.ep };
  if (a.next) return { kind: 'wait', next: a.next };
  const wk = weekly(it); if (wk) return wk;
  const lastD = a.last.d, ago = lastD ? (Date.now() - new Date(lastD + 'T00:00:00')) / 864e5 : 99;
  const full = a.last.of && a.last.e >= a.last.of;
  if (ago <= 14 && !(full && !a.returning)) { const d = new Date(lastD + 'T00:00:00'); while (d < new Date(new Date().toDateString())) d.setDate(d.getDate() + 7); return { kind: 'wait', next: { d: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, guess: true } }; }
  return { kind: 'seasonDone', ended: !a.returning };
}
const isWaiting = i => airState(i)?.kind === 'wait';
const WD = '일월화수목금토';
const nextLabel = n => { if (!n?.d) return '다음 화 미정'; if (n.today) return '오늘 방송'; const d = new Date(n.d + 'T00:00:00'); return `다음 화 ${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})${n.guess ? '쯤' : ''}`; };
let airBusy = false;
async function loadAir() {
  if (airBusy || !settings.tmdb) return; airBusy = true; let changed = false;
  try {
    const todo = [...items.values()].filter(i => i.status === 'doing' && isTmdbTv(i) && !(air[i.ref.id] && Date.now() - air[i.ref.id].t < 6 * 36e5));
    await Promise.all(todo.slice(0, 20).map(async i => {
      try {
        const d = await tmdb(`/tv/${i.ref.id}?language=ko-KR`);
        const L = d.last_episode_to_air, N = d.next_episode_to_air;
        const sc = L && (d.seasons || []).find(x => x.season_number === L.season_number)?.episode_count;
        air[i.ref.id] = { t: Date.now(), last: L ? { s: L.season_number, e: L.episode_number, d: L.air_date, of: sc || 0 } : null, next: N ? { s: N.season_number, e: N.episode_number, d: N.air_date } : null, returning: d.status === 'Returning Series' || d.status === 'In Production', status: d.status, name: d.name };
        changed = true;
      } catch (e) { }
    }));
  } finally { airBusy = false; }
  if (changed) { try { localStorage.setItem('jjam-air5', JSON.stringify(air)); } catch (e) { } render(); if (editId && items.get(editId)) airNote(items.get(editId)); }
}
// 내 목록 / 같이 보는 목록: 항목의 list가 'together'면 같이 보는 목록에만 보임
let curList = 'mine';
const inView = i => (i.list === 'together') === (curList === 'together');
const viewItems = () => [...items.values()].filter(inView);
const LIST_NAME = { mine: '내 목록', together: '같이 보는 목록' };
const live = () => viewItems().filter(i => i.status !== 'done');
const urgency = it => { const d = daysTo(it.due); return d === null ? 9999 : d; };
function score(it) {
  let s = 0; if (it.status === 'doing') s += 30; if (it.status === 'paused') s -= 12; const ak = airState(it)?.kind; if (ak === 'new' || ak === 'newSeason') s += 8; const d = daysTo(it.due); if (d !== null && d >= 0 && d <= 21) s += 22 - d;
  return s + (hash(it.id + shuffle) % 13);
}
const inKind = i => kindIn(K, i);
const fits = () => live().filter(i => !isWaiting(i) && inKind(i) && (G === 'all' || (i.genres || []).includes(G)));
// 장르 버튼: 지금 고른 종류 안에서 내 목록에 실제로 있는 장르만, 많은 순
function renderGenres() {
  const cnt = new Map(); for (const i of live().filter(inKind)) for (const g of i.genres || []) if (g !== KIND[K]) cnt.set(g, (cnt.get(g) || 0) + 1);
  const list = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(x => x[0]);
  if (G !== 'all' && !list.includes(G)) G = 'all';
  $('#qGenre').hidden = !list.length;
  $('#qGenre').innerHTML = '<b>장르는?</b>' + ['all', ...list].map(g => `<button class="chip" data-v="${esc(g)}" aria-pressed="${g === G}">${g === 'all' ? '아무거나' : esc(g)}</button>`).join('');
}

function renderRecs() {
  renderGenres();
  const f = fits().sort((a, b) => score(b) - score(a)).slice(0, 3);
  $('#recs').innerHTML = f.length ? f.map(i => poster(i)).join('') : `<div class="empty">${viewItems().length ? '이 조건에 맞는 게 없어요. 종류나 장르를 바꿔 보세요.' : '위 입력칸에 보고 싶은 걸 하나 적어 보세요.'}</div>`;
  const n = fits().length; $('#recNote').textContent = n > 3 ? `조건에 맞는 ${n}개 중 하던 것·마감 임박한 것 먼저, 나머지는 그때그때 섞어서 골랐어요.` : '';
}
let dFilt = 'all';
$('#doingKinds').addEventListener('click', e => { const b = e.target.closest('[data-dk]'); if (!b) return; dFilt = b.dataset.dk; renderShelf(); });
function renderShelf() {
  const all = live().filter(i => i.status === 'doing').sort((a, b) => (b.upd || 0) - (a.upd || 0));
  // 종류별로 나눠 보기: 실제로 있는 종류만 버튼으로
  if (all.some(i => isTmdbTv(i) && !air[i.ref.id])) setTimeout(loadAir, 200); // 새로 하던 중이 된 시리즈의 방영 정보
  const kinds = ['drama', 'movie', 'game', 'mobile', 'webtoon', 'book', 'act'].filter(k => all.some(i => kindOf(i) === k));
  if (dFilt !== 'all' && !kinds.includes(dFilt)) dFilt = 'all';
  $('#doingKinds').hidden = kinds.length < 2;
  $('#doingKinds').innerHTML = ['all', ...kinds].map(k => `<button class="chip" data-dk="${k}" aria-pressed="${k === dFilt}">${k === 'all' ? `전체 ${all.length}` : `${KIND[k]} ${all.filter(i => kindOf(i) === k).length}`}</button>`).join('');
  const d0 = dFilt === 'all' ? all : all.filter(i => kindOf(i) === dFilt);
  const wait = d0.filter(isWaiting), d = d0.filter(i => !isWaiting(i)).sort((a, b) => (/new/i.test(airState(b)?.kind || '') ? 1 : 0) - (/new/i.test(airState(a)?.kind || '') ? 1 : 0));
  $('#doingSec').hidden = !all.length; $('#shelf').innerHTML = d.length ? d.map(i => `<div>${poster(i)}</div>`).join('') : '<p class="mute">지금 볼 게 없어요. 새 화를 기다리는 중이에요.</p>';
  $('#waitBox').hidden = !wait.length; $('#waitSum').textContent = `새 화 기다리는 중 ${wait.length}개`;
  $('#waitShelf').innerHTML = wait.sort((a, b) => (airState(a).next?.d || '9') < (airState(b).next?.d || '9') ? -1 : 1).map(i => `<div>${poster(i)}</div>`).join('');
}
function renderWall() {
  const w = live().filter(i => i.status === 'want' && kindIn(filt, i) && (!q || norm(i.title + ' ' + (i.why || '')).includes(norm(q)) || norm(i.title).includes(norm(q).slice(0, Math.max(2, norm(q).length - 1)))));
  w.sort((a, b) => urgency(a) - urgency(b) || (b.created || 0) - (a.created || 0));
  const cats = CATS.map(c => [c, w.filter(i => c[2].includes(kindOf(i)))]).filter(x => x[1].length);
  let wclose = []; try { wclose = JSON.parse(localStorage.getItem('jjam-wclose') || '[]'); } catch (e) { }
  const grouped = filt === 'all' && cats.length > 1;
  $('#wall').innerHTML = !w.length ? '' : grouped ? cats.map(([c, l]) => { const shut = wclose.includes(c[0]) && !q; return `<button class="whead" data-wsec="${c[0]}" aria-expanded="${!shut}"><b>${c[1]}</b><span class="mute">${l.length}</span><span class="wcar">${shut ? '▸' : '▾'}</span></button>` + (shut ? '' : l.map(i => poster(i)).join('')); }).join('') : w.map(i => poster(i)).join('');
  if (!w.length) $('#wall').innerHTML = `<p class="mute">${viewItems().length ? '여기엔 아직 없어요.' : '비어 있어요. 위에서 제목만 적어 넣어 보세요.'}</p>`;
  const li = i => `<li><button data-edit="${esc(i.id)}"><span class="dot" style="background:${SH[vis(i)]?.[0] || '#999'}"></span>${esc(i.title)}${i.prog ? `<span class="mute small">${esc(i.prog)}</span>` : ''}<span class="mute" style="margin-inline-start:auto;font-size:13px">${KIND[kindOf(i)] || ''}</span></button></li>`;
  const ps = viewItems().filter(i => i.status === 'paused').sort((a, b) => (b.upd || 0) - (a.upd || 0));
  $('#pausedBox').hidden = !ps.length; $('#pausedSum').textContent = `하다 만 것 ${ps.length}개`; $('#pausedList').innerHTML = ps.map(li).join('');
  const done = viewItems().filter(i => i.status === 'done').sort((a, b) => (b.upd || 0) - (a.upd || 0));
  $('#doneSum').textContent = `다 한 것 ${done.length}개`;
  $('#doneList').innerHTML = done.map(i => i.rating ? li(i).replace('<span class="mute" style="margin-inline-start:auto', `<span class="rate">★${i.rating}</span><span class="mute" style="margin-inline-start:auto`) : `<li><button data-edit="${esc(i.id)}"><span class="dot" style="background:${SH[vis(i)]?.[0] || '#999'}"></span>${esc(i.title)}<span class="mute" style="margin-inline-start:auto;font-size:13px">${KIND[kindOf(i)] || ''}</span></button></li>`).join('');
}
function render() { renderRecs(); renderShelf(); renderWall(); if (editId) syncPrev(); }
const status = t => { $('#status').textContent = t; };

/* ---------- storage ---------- */
const cacheKey = () => 'jjam-cache-' + (user?.id || 'x');
function saveCache() { try { localStorage.setItem(cacheKey(), JSON.stringify([...items.values()])); } catch (e) { } }
function loadCache() { try { for (const i of JSON.parse(localStorage.getItem(cacheKey()) || '[]')) items.set(i.id, i); } catch (e) { } }

async function put(it) {
  it.upd = Date.now(); items.set(it.id, it); render(); saveCache();
  const { error } = await sb.from('items').upsert({ id: it.id, user_id: user.id, data: it, updated_at: new Date().toISOString() });
  if (error) { status('저장 실패: ' + error.message); toast('저장에 실패했어요. 연결을 확인해 주세요'); }
}
async function patch(id, ch) { const it = items.get(id); if (it) await put({ ...it, ...ch }); }
async function del(id) {
  items.delete(id); render(); saveCache();
  const { error } = await sb.from('items').delete().eq('id', id);
  if (error) status('삭제 실패: ' + error.message);
}
async function loadAll() {
  const { data, error } = await sb.from('items').select('id,data');
  if (error) { status('불러오기 실패: ' + error.message); return; }
  items.clear(); for (const r of data) if (r.data?.title) items.set(r.id, { ...r.data, id: r.id });
  render(); saveCache(); status('내 계정에 저장돼요 · 다른 기기와 자동으로 맞춰져요');
}
function subscribe() {
  sb.channel('items-' + user.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: 'user_id=eq.' + user.id }, p => {
      if (p.eventType === 'DELETE') items.delete(p.old.id);
      else if (p.new?.data) { const cur = items.get(p.new.id); if (!cur || (p.new.data.upd || 0) >= (cur.upd || 0)) items.set(p.new.id, { ...p.new.data, id: p.new.id }); }
      render(); saveCache();
    }).subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadingP = loadAll(); loadAir(); Promise.resolve(loadingP).then(() => { loadPoe(); findOtt(); }, () => { }); } });
}
async function loadSettings() {
  const { data } = await sb.from('settings').select('*').eq('user_id', user.id).maybeSingle();
  let localSubs = null; try { localSubs = JSON.parse(localStorage.getItem('jjam-subs') || 'null'); } catch (e) { }
  if (data) settings = { tmdb: data.tmdb_token || '', rawg: data.rawg_key || '', auto: data.auto_fill !== false, subs: data.prefs?.subs || localSubs || null, kakao: data.prefs?.kakao || '' };
  else settings.subs = localSubs;
  watcha = data?.prefs?.watcha || watcha; seenX = data?.prefs?.seen || seenX; wIdx = null;
  apk = { hidden: [], known: '', ...(data?.prefs?.apk || {}) };
}
// quiet: 구독 칩처럼 자주 바뀌는 저장은 알림 없이
async function saveSettings(quiet) {
  try { localStorage.setItem('jjam-subs', JSON.stringify(settings.subs || null)); } catch (e) { }
  const row = { user_id: user.id, tmdb_token: settings.tmdb, rawg_key: settings.rawg, auto_fill: settings.auto };
  let { error } = await sb.from('settings').upsert({ ...row, prefs: { subs: settings.subs, ...(watcha ? { watcha } : {}), seen: seenX, apk, ...(settings.kakao ? { kakao: settings.kakao } : {}) } });
  if (error && /prefs/.test(error.message)) {
    ({ error } = await sb.from('settings').upsert(row));
    if (!error && !quiet) toast('저장했어요. 구독 선택을 다른 기기와 맞추려면 SQL 한 줄이 필요해요 (README 참고)');
    if (!error) return;
  }
  if (error) toast('설정 저장 실패: ' + error.message); else if (!quiet) toast('설정을 저장했어요');
}
/* ---------- cover search ---------- */
const LIGHT_TV = [35, 16, 10751, 10764, 10767, 10402], HEAVY_TV = [99, 36, 10752, 10768];
const LIGHT_G = ['casual', 'puzzle', 'arcade', 'card', 'board-games', 'family'], HEAVY_G = ['role-playing-games-rpg', 'strategy', 'massively-multiplayer'];
const firstSentence = s => { s = (s || '').trim(); const m = s.match(/^.{8,60}?[.!?。]/); return (m ? m[0] : s.slice(0, 50) + (s.length > 50 ? '…' : '')); };

const tmdbMemo = new Map(); // 같은 검색어는 다시 부르지 않음 (자동완성이 빨라짐)
function searchTMDB(query) {
  const k = norm(query); if (!tmdbMemo.has(k)) tmdbMemo.set(k, searchTMDB0(query).catch(e => { tmdbMemo.delete(k); throw e; }));
  return tmdbMemo.get(k);
}
async function searchTMDB0(query) {
  if (!settings.tmdb) throw new Error('설정(⚙)에서 TMDB 토큰을 넣어 주세요');
  const r = await fetch(`https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(query)}&language=ko-KR&include_adult=false`, { headers: { Authorization: 'Bearer ' + settings.tmdb, accept: 'application/json' } });
  if (!r.ok) throw new Error('TMDB 오류 ' + r.status);
  const j = await r.json();
  return (j.results || []).filter(x => (x.media_type === 'tv' || x.media_type === 'movie') && x.poster_path).slice(0, 12).map(x => {
    const g = x.genre_ids || [], light = g.some(v => LIGHT_TV.includes(v)), heavy = g.some(v => HEAVY_TV.includes(v));
    return {
      img: 'https://image.tmdb.org/t/p/w500' + x.poster_path, thumb: 'https://image.tmdb.org/t/p/w185' + x.poster_path,
      name: x.title || x.name, sub: [(x.release_date || x.first_air_date || '').slice(0, 4), x.media_type === 'tv' ? '시리즈' : '영화'].filter(Boolean).join(' · '),
      ref: { src: 'tmdb', type: x.media_type, id: x.id },
      meta: { type: 'tv', sub: x.media_type === 'movie' ? 'movie' : 'drama', genres: genresTmdb(x.genre_ids), time: x.media_type === 'tv' && light ? 1 : 2, energy: light ? 1 : heavy ? 3 : 2, why: firstSentence(x.overview) }
    };
  });
}
// 띄어쓰기·오타에 관대한 한국어 위키백과 검색으로 정확한 제목 후보 얻기
async function wikiTitles(query) {
  try {
    const r = await fetch(`https://ko.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=4&format=json&origin=*`);
    return ((await r.json()).query?.search || []).map(x => x.title.replace(/\s*\([^)]*\)\s*$/, '')).filter(Boolean);
  } catch (e) { return []; }
}
// 제목 비슷한 정도 (글자 2개씩 묶어 겹치는 비율, 띄어쓰기·기호 무시)
function similar(a, b) {
  a = norm(a); b = norm(b); if (!a || !b) return 0; if (a === b) return 1;
  const bg = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const A = bg(a), B = bg(b); let hit = 0; for (const [k, n] of A) hit += Math.min(n, B.get(k) || 0);
  return (2 * hit) / Math.max(1, a.length + b.length - 2);
}
const SEASON_RE = /\s*(?:시즌\s*(\d+)|season\s*(\d+)|(\d+)\s*기)\s*$/i;
async function searchTV(query, opts = {}) {
  // "지구마블 세계여행 시즌4"처럼 시즌을 붙여 써도 찾기 (TMDB는 시즌을 한 작품으로 묶음)
  const sm = query.match(SEASON_RE), want = sm ? +(sm[1] || sm[2] || sm[3]) : 0, base = sm ? query.slice(0, sm.index).trim() || query : query;
  let r = [...await searchTMDB(base)];
  if (r.length < 3 && !opts.fast) {
    const alts = [...new Set(await wikiTitles(base))].filter(t => norm(t) !== norm(base)).slice(0, 3);
    for (const x of await Promise.all(alts.map(a => searchTMDB(a).catch(() => [])))) r.push(...x);
  }
  const seen = new Set(); r = r.filter(x => !seen.has(x.img) && seen.add(x.img));
  r = r.map((x, i) => ({ x, s: similar(x.name, base) * 2 - i * 0.02 })).sort((a, b) => b.s - a.s).map(v => v.x).slice(0, 12);
  if (!opts.fast && r[0]) r = await withSeasons(r, base, want);
  return r;
}
// 맨 위 시리즈가 여러 시즌이면 최신 시즌부터 따로 보여 줌 (찾는 시즌이 있으면 맨 앞)
const tvDetail = new Map();
async function withSeasons(r, base, want) {
  const top = r[0]; if (top.ref?.type !== 'tv' || similar(top.name, base) < 0.4) return r;
  try {
    if (!tvDetail.has(top.ref.id)) tvDetail.set(top.ref.id, tmdb(`/tv/${top.ref.id}?language=ko-KR`));
    const d = await tvDetail.get(top.ref.id);
    const ss = (d.seasons || []).filter(x => x.season_number > 0 && (x.episode_count || 0) > 0).sort((a, b) => b.season_number - a.season_number);
    if (ss.length < 2) return r;
    const pick = [...(want ? ss.filter(x => x.season_number === want) : []), ...ss.filter(x => x.season_number !== want)].slice(0, 3);
    const rows = pick.map(x => ({
      ...top, name: `${top.name} 시즌 ${x.season_number}`,
      img: x.poster_path ? 'https://image.tmdb.org/t/p/w500' + x.poster_path : top.img, thumb: x.poster_path ? 'https://image.tmdb.org/t/p/w185' + x.poster_path : top.thumb,
      sub: [(x.air_date || '').slice(0, 4), `시즌 ${x.season_number}${x.season_number === ss[0].season_number ? ' · 최신' : ''}`, `${x.episode_count}화`].filter(Boolean).join(' · '),
      ref: { ...top.ref, season: x.season_number }, meta: { ...top.meta, prog: `시즌 ${x.season_number}` }
    }));
    top.sub = `${top.sub} · 시즌 ${ss[0].season_number}까지`;
    return want ? [...rows, top, ...r.slice(1)] : [top, ...rows, ...r.slice(1)];
  } catch (e) { return r; }
}
// 한글 게임 제목 → 한국어 위키백과 문서의 영어판 제목 (예: 하데스 2 → Hades II). 한글 제목은 기억해 뒀다가 표시에 씀
const enToKo = new Map();
async function koToEn(query) {
  try {
    const r = await fetch(`https://ko.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query + ' 게임')}&gsrlimit=5&prop=langlinks&lllang=en&format=json&origin=*`);
    const j = await r.json();
    return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index)
      .filter(p => p.langlinks?.[0]?.['*'])
      .map(p => { const en = p.langlinks[0]['*'].replace(/\s*\((?:\d{4} )?video game\)$/i, ''); enToKo.set(norm(en), p.title.replace(/\s*\([^)]*\)\s*$/, '')); return en; }).slice(0, 2);
  } catch (e) { return []; }
}
async function rawgSearch(query) {
  const r = await fetch(`https://api.rawg.io/api/games?key=${encodeURIComponent(settings.rawg)}&search=${encodeURIComponent(query)}&page_size=12`);
  if (!r.ok) throw new Error('RAWG 오류 ' + r.status);
  return (await r.json()).results || [];
}
async function searchRAWG(query) {
  if (!settings.rawg) throw new Error('설정(⚙)에서 RAWG 키를 넣어 주세요');
  let list = [];
  if (/[가-힣]/.test(query)) {
    const en = await koToEn(query);
    for (const t of en) list.push(...await rawgSearch(t));
    if (!list.length) list = await rawgSearch(query);
  } else list = await rawgSearch(query);
  // 중복 제거, 인기 없는 동명 게임은 뒤로
  const seen = new Set(); list = list.filter(x => x.background_image && !seen.has(x.id) && seen.add(x.id));
  const top = Math.max(0, ...list.map(x => x.added || 0));
  if (top >= 200) list = [...list.filter(x => (x.added || 0) >= 20), ...list.filter(x => (x.added || 0) < 20)];
  return list.slice(0, 12).map(x => {
    const g = (x.genres || []).map(v => v.slug), light = g.some(v => LIGHT_G.includes(v)), heavy = g.some(v => HEAVY_G.includes(v));
    return {
      img: x.background_image, thumb: x.background_image.replace('/media/games/', '/media/crop/600/400/games/'), wide: true,
      name: enToKo.get(norm(x.name)) || x.name, sub: [(x.released || '').slice(0, 4), enToKo.has(norm(x.name)) ? x.name : ''].filter(Boolean).join(' · '),
      ref: { src: 'rawg', type: 'game', id: x.id },
      meta: { type: 'game', genres: genresRawg(g), time: light ? 1 : heavy ? 3 : 2, energy: light ? 1 : heavy ? 3 : 2, why: (x.genres || []).map(v => v.name).slice(0, 3).join(' · ') }
    };
  });
}
async function searchPhotos(query) {
  const r = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=15&prop=imageinfo&iiprop=url|mime&iiurlwidth=600&format=json&origin=*`);
  if (!r.ok) throw new Error('사진 검색 오류 ' + r.status);
  const j = await r.json();
  return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index)
    .filter(p => p.imageinfo?.[0]?.thumburl && /jpeg|png|webp/.test(p.imageinfo[0].mime))
    .slice(0, 12).map(p => ({ img: p.imageinfo[0].thumburl, thumb: p.imageinfo[0].thumburl, wide: true, name: p.title.replace(/^File:|\.\w+$/g, ''), sub: 'Wikimedia', meta: {} }));
}
const AS_G = { '액션': '액션', '어드벤처': '어드벤처', '롤플레잉': 'RPG', '전략': '전략', '시뮬레이션': '시뮬레이션', '퍼즐': '퍼즐', '레이싱': '레이싱', '스포츠': '스포츠', '캐주얼': '캐주얼', '아케이드': '아케이드', '보드': '보드', '카드': '카드', '카지노': '카지노', '음악': '음악', '단어': '단어', '퀴즈': '퀴즈', '트리비아': '퀴즈', '패밀리': '가족' };
// 모바일 게임: 앱스토어 공식 검색 (플레이스토어 검색은 robots.txt로 막혀 있음)
async function searchApps(query) {
  // apkvision 목록(안드로이드 포팅·변조판 등)에서 먼저 찾고, 앱스토어 결과를 뒤에 붙임
  const [d, local] = await Promise.all([fnCallRaw('appsearch&q=' + encodeURIComponent(query)).catch(() => ({ results: [] })), loadApk().then(() => apkFind(query)).catch(() => [])]);
  const seen = new Set(local.map(x => apkNorm(x.name)));
  return [...local, ...(d.results || []).filter(x => safeUrl(x.icon) && !seen.has(apkNorm(x.name))).map(x => ({
    img: x.icon, thumb: x.icon, name: x.name, sub: [x.genres?.includes('게임') ? (x.genres.find(g => AS_G[g]) || '게임') : x.primary, x.seller].filter(Boolean).join(' · '),
    meta: { type: 'game', sub: 'mobile', genres: [...new Set((x.genres || []).map(g => AS_G[g]).filter(Boolean))].slice(0, 3), setTitle: true }
  }))];
}
// apkvision 목록에서 제목으로 찾기 (앞부분이 맞는 것 → 포함된 것, 추천 높은 순)
function apkFind(query) {
  const n = apkNorm(query); if (!apkData || n.length < 2) return [];
  const hit = apkData.games.map(g => { const t = apkNorm(g.title); return [g, t.startsWith(n) ? 2 : t.includes(n) ? 1 : 0]; }).filter(x => x[1]);
  hit.sort((a, b) => b[1] - a[1] || (b[0].rec || 0) - (a[0].rec || 0));
  return hit.slice(0, 4).map(([g]) => ({
    img: apkOk(g.img), thumb: apkOk(g.img) || 'icon.svg', name: g.title, sub: ['apkvision', g.rec === 2 ? '★★' : g.rec === 1 ? '★' : '', g.genre].filter(Boolean).join(' · '),
    ref: { src: 'apkvision', id: g.id },
    meta: { type: 'game', sub: 'mobile', genres: GENRE_VOCAB.mobile.includes(g.genre) ? [g.genre] : [], why: g.memo || '', setTitle: true }
  }));
}
// 위키백과 대표 이미지 (한국어 + 영어 위키, 키 불필요)
async function searchWiki(query) {
  const one = async (lang, q) => {
    const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=8&prop=pageimages&piprop=thumbnail&pithumbsize=600&format=json&origin=*`);
    const j = await r.json();
    return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index).filter(p => p.thumbnail?.source)
      .map(p => ({ img: p.thumbnail.source, thumb: p.thumbnail.source, name: p.title, sub: lang === 'ko' ? '한국어 위키백과' : '영어 위키백과', meta: {} }));
  };
  const enQ = /[가-힣]/.test(query) ? ((await koToEn(query))[0] || query) : query;
  const [ko, en] = await Promise.all([one('ko', query).catch(() => []), one('en', enQ).catch(() => [])]);
  const seen = new Set(); return [...ko, ...en].filter(x => !seen.has(x.img) && seen.add(x.img)).slice(0, 12);
}
// 만화·웹툰: AniList 공개 API (키 없음). 한국 웹툰은 한글 원제, 일본 만화도 한글 별칭으로 찾아짐
const AL_G = { Action: '액션', Comedy: '코미디', Drama: '드라마', Fantasy: '판타지', Horror: '공포', Mystery: '미스터리', Psychological: '스릴러', Romance: '로맨스', 'Sci-Fi': 'SF', 'Slice of Life': '일상', Sports: '스포츠', Thriller: '스릴러', Supernatural: '판타지' };
async function searchComic(query, sub) {
  const q = `query($s:String){Page(perPage:12){media(search:$s,type:MANGA,isAdult:false,sort:[SEARCH_MATCH,POPULARITY_DESC]){id title{native romaji} synonyms countryOfOrigin status volumes genres coverImage{large medium}}}}`;
  const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: q, variables: { s: query } }) });
  if (!r.ok) throw new Error('AniList ' + r.status);
  const list = (await r.json()).data?.Page?.media || [];
  const ko = t => /[가-힣]/.test(t || '');
  if (sub === 'webtoon') list.sort((a, b) => (b.countryOfOrigin === 'KR') - (a.countryOfOrigin === 'KR'));
  return list.filter(m => safeUrl(m.coverImage?.large)).map(m => {
    const name = [m.title.native, ...(m.synonyms || [])].find(ko) || m.title.native || m.title.romaji;
    const g = [...new Set((m.genres || []).map(x => AL_G[x]).filter(Boolean))].slice(0, 3);
    return {
      img: m.coverImage.large, thumb: m.coverImage.medium || m.coverImage.large, name,
      sub: [m.countryOfOrigin === 'KR' ? '웹툰' : m.countryOfOrigin === 'JP' ? '일본 만화' : '만화', m.status === 'FINISHED' ? '완결' : m.status === 'RELEASING' ? '연재 중' : '', m.volumes ? m.volumes + '권' : '', g.join('·')].filter(Boolean).join(' · '),
      ref: { src: 'anilist', id: m.id },
      meta: { type: 'comic', ...(sub ? { sub } : {}), genres: g, setTitle: true }
    };
  });
}
const SEARCH = { tv: searchTV, game: searchRAWG, mobile: searchApps, webtoon: q => searchComic(q, 'webtoon'), book: q => searchComic(q, 'book'), comic: q => searchComic(q), wiki: searchWiki, act: searchPhotos };

let lastResults = [];
async function runPicker() {
  const query = $('#pq').value.trim(); if (!query) return;
  const g = $('#pgrid'); g.innerHTML = '<p class="msg">찾는 중…</p>';
  try {
    lastResults = await SEARCH[pSrc](query);
    g.innerHTML = lastResults.length ? lastResults.map((x, i) => `<button type="button" class="${x.wide ? 'wide' : pSrc === 'mobile' ? 'sq' : ''}" data-pick="${i}"><img src="${esc(safeUrl(x.thumb))}" alt="" loading="lazy"><small>${esc(x.name)}${x.sub ? ' · ' + esc(x.sub) : ''}</small></button>`).join('')
      : '<p class="msg">결과가 없어요. 검색어를 바꿔 보세요 (영문 제목도 잘 돼요).</p>';
  } catch (e) { g.innerHTML = `<p class="msg">${esc(e.message)}</p>`; }
}
// 표지를 고르면 그 작품 정보로 소개·종류·시간·에너지도 맞춤.
// 직접 쓴 소개(whyAuto=false)나 직접 고른 시간·에너지(metaAuto=false)는 건드리지 않음.
async function applyPick(id, x) {
  const it = items.get(id); if (!it || !safeUrl(x.img)) return;
  const m = x.meta || {}, ch = { img: x.img };
  if (m.why && (!it.why || it.whyAuto !== false)) { ch.why = m.why; ch.whyAuto = true; }
  if (it.metaAuto !== false) {
    if (m.type) ch.type = m.type; if (m.sub) ch.sub = m.sub; if (m.time) ch.time = m.time; if (m.energy) ch.energy = m.energy;
    if (m.type || m.time || m.energy) ch.metaAuto = true;
  }
  if (m.genres?.length && it.genresAuto !== false) ch.genres = m.genres;
  if (m.setTitle && x.name && x.name !== it.title) { ch.title = x.name; const before = { ...it }; setTimeout(() => toast(`"${x.name}"(으)로 이름도 바꿨어요`, '되돌리기', () => put(before)), 50); }
  await patch(id, ch);
  if (editId === id) { fillForm(items.get(id), true); if (ch.title) $('#fTitle').value = ch.title; }
}
async function autoFill(id) {
  const it = items.get(id); if (!it || !settings.auto) return;
  const fn = SEARCH[kindOf(it) === 'mobile' ? 'mobile' : it.type]; if (it.type === 'act') return;
  try {
    const r = await fn(it.title), x = r[0]; if (!x) return toast(`"${it.title.slice(0, 16)}"에 맞는 작품을 못 찾았어요`, '직접 찾기', () => openEdit(id, true));
    const before = { ...items.get(id) };
    await applyPick(id, { ...x, meta: { ...x.meta, setTitle: false } });
    // 제목이 충분히 비슷하면 정확한 제목으로 고침 (띄어쓰기·오타 보정)
    if (norm(x.name) !== norm(it.title) || x.name !== it.title) {
      if (similar(x.name, it.title) >= 0.5) { await patch(id, { title: x.name, ref: x.ref }); return toast(`"${x.name}"(으)로 맞췄어요`, '되돌리기', () => put(before)); }
    } else await patch(id, { ref: x.ref });
    toast(`표지 넣었어요: ${x.name}`, '다른 표지', () => openEdit(id, true));
  } catch (e) { toast(e.message); }
}

/* ---------- 입력 자동완성 ---------- */
let sugList = [], sugIdx = -1, sugSeq = 0, sugTimer;
function closeSug() { $('#suggest').hidden = true; sugList = []; sugIdx = -1; }
function drawSug() {
  const el = $('#suggest');
  if (!sugList.length) { el.hidden = true; return; }
  el.innerHTML = sugList.map((x, i) => `<button type="button" role="option" class="sg ${i === sugIdx ? 'on' : ''}" data-sug="${i}" aria-selected="${i === sugIdx}"><img src="${esc(safeUrl(x.thumb))}" alt="" class="${x.wide ? 'wide' : ''}"><span><b>${esc(x.name)}</b><small>${esc(x.sub || '')}</small></span></button>`).join('')
    + '<p class="sgnote">Enter만 누르면 입력한 그대로 담고, 맞는 작품을 찾아 제목을 맞춰요</p>';
  el.hidden = false;
}
$('#addInput').addEventListener('input', () => {
  clearTimeout(sugTimer); const qv = $('#addInput').value.trim();
  if (qv.length < 2 || !SEARCH[addType]) return closeSug();
  sugTimer = setTimeout(async () => {
    const my = ++sugSeq;
    const show = r => { if (my !== sugSeq || $('#addInput').value.trim() !== qv) return false; sugList = r.slice(0, 7); sugIdx = -1; drawSug(); return true; };
    try {
      // 영상: TMDB 결과를 먼저 보여 주고, 시즌·철자 보정 결과는 뒤이어 채움
      if (addType === 'tv') { const f = await searchTV(qv, { fast: true }).catch(() => null); if (f?.length && !show(f)) return; }
      show(await SEARCH[addType](qv));
    }
    catch (e) { closeSug(); }
  }, 250);
});
$('#addInput').addEventListener('keydown', e => {
  if ($('#suggest').hidden) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); sugIdx = Math.min(sugList.length - 1, sugIdx + 1); drawSug(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sugIdx = Math.max(-1, sugIdx - 1); drawSug(); }
  else if (e.key === 'Escape') closeSug();
  else if (e.key === 'Enter' && sugIdx >= 0) { e.preventDefault(); addFromSug(sugList[sugIdx]); }
});
$('#addInput').addEventListener('blur', () => setTimeout(closeSug, 200));
$('#suggest').addEventListener('mousedown', e => e.preventDefault()); // 클릭 전에 입력칸 blur로 닫히지 않게
$('#suggest').addEventListener('click', e => { const b = e.target.closest('[data-sug]'); if (b) addFromSug(sugList[+b.dataset.sug]); });
async function addFromSug(x) {
  if (!x) return; closeSug(); sugSeq++; $('#addInput').value = '';
  if (inMine(x.name)) return toast(`"${x.name}"은(는) 이미 목록에 있어요`);
  const m = x.meta || {};
  const it = { id: newId(), title: x.name, type: m.type || ADD_TS[addType][0], sub: m.sub || ADD_TS[addType][1], genres: m.genres || [], time: m.time || 2, energy: m.energy || 2, status: 'want', why: m.why || '', whyAuto: true, metaAuto: true, prog: '', due: '', img: x.img, ref: x.ref, created: Date.now(), list: curList };
  await put(it); toast(`"${x.name.slice(0, 20)}" 담았어요`, '자세히', () => openEdit(it.id));
}

/* ---------- uploads ---------- */
async function shrink(file) {
  try {
    const bm = await createImageBitmap(file), k = Math.min(1, 900 / Math.max(bm.width, bm.height));
    const c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', .85));
  } catch (e) { return file; }
}
async function setImage(id, file, bufP, quiet) {
  if (!file || !/^image\//.test(file.type)) return toast('이미지 파일이 아니에요');
  // 안드로이드에서 붙여넣은 이미지는 잠깐만 읽을 수 있어서 먼저 메모리로 복사
  let mem;
  try { mem = new Blob([await (bufP || file.arrayBuffer())], { type: file.type }); }
  catch (e) { return toast('붙여넣은 이미지를 읽지 못했어요. 이미지를 갤러리에 저장한 뒤 "사진 고르기"로 골라 주세요', null, null, 10000); }
  if (editId === id) { try { $('#fPrev').style.backgroundImage = `url('${URL.createObjectURL(mem)}')`; } catch (e) { } }
  if (!quiet) toast('올리는 중…', null, null, 25000);
  try {
    const blob = await shrink(mem), ext = blob.type === 'image/png' ? 'png' : 'jpg';
    const path = `${user.id}/${id}-${Date.now()}.${ext}`;
    const up = sb.storage.from('covers').upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false, cacheControl: '31536000' });
    const { error } = await Promise.race([up, new Promise(r => setTimeout(() => r({ error: { message: '20초 안에 응답이 없어요 (네트워크 확인)' } }), 20000))]);
    if (error) throw error;
    const { data } = sb.storage.from('covers').getPublicUrl(path);
    await patch(id, { img: data.publicUrl }); if (!quiet) toast('표지를 넣었어요');
  } catch (e) {
    console.error('[짬 나면] 표지 올리기 실패', e);
    const m = e?.message || String(e);
    const hint = /row-level security|policy|Unauthorized|403/i.test(m) ? ' → 저장소 권한 SQL을 실행해 주세요 (README)' : /Bucket not found/i.test(m) ? ' → covers 저장소가 없어요 (schema.sql 실행)' : '';
    if (!quiet) toast('표지 올리기 실패: ' + m + hint, null, null, 12000);
    if (editId === id) syncPrev();
  }
}

/* ---------- toast ---------- */
let tt, tfn = null;
function toast(m, label, fn, ms = 4500) {
  $('#toastMsg').textContent = m; $('#toastAct').hidden = !label; $('#toastAct').textContent = label || ''; tfn = fn || null;
  $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), ms);
}
$('#toastAct').addEventListener('click', () => { tfn && tfn(); $('#toast').classList.remove('on'); });

/* ---------- tap / long-press ---------- */
function cycle(id) {
  const it = items.get(id); if (!it) return; const prev = it.status, nx = NEXT[prev];
  patch(id, { status: nx }); if (nx === 'doing') setTimeout(loadAir, 300);
  if (nx === 'done' && !it.rating) toast(`"${it.title.slice(0, 16)}" 다 했음 · 별점 줄까요?`, '★ 별점', () => openEdit(id), 6000);
  else toast(`"${it.title.slice(0, 16)}" → ${SL[nx]}`, '되돌리기', () => patch(id, { status: prev }));
}
function bump(id) {
  const it = items.get(id); if (!it) return; const p = it.prog || '';
  const m = p.match(/(\d+)(\s*화)(?!.*\d)/) || p.match(/(\d+)(?!.*\d)/);
  const np = m ? p.slice(0, m.index) + (+m[1] + 1) + p.slice(m.index + m[1].length) : it.sub === 'book' ? '1권' : '1화';
  patch(id, { prog: np, seenAt: Date.now() }); toast(`${it.title.slice(0, 14)} · ${np}`, '되돌리기', () => patch(id, { prog: p }));
}
let lp = null, lpAt = 0, sx = 0, sy = 0; // lpAt: 길게 눌러 편집을 연 시각
document.addEventListener('pointerdown', e => {
  const p = e.target.closest('.poster'); if (!p || e.target.closest('.plus') || e.button > 0) return;
  sx = e.clientX; sy = e.clientY; p.classList.add('press');
  lp = setTimeout(() => { lpAt = Date.now(); p.classList.remove('press'); navigator.vibrate?.(15); openEdit(p.dataset.id); }, 500);
});
const cancelLp = () => { clearTimeout(lp); document.querySelectorAll('.press').forEach(x => x.classList.remove('press')); };
document.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancelLp(); });
['pointerup', 'pointercancel', 'scroll'].forEach(t => document.addEventListener(t, cancelLp, true));
// 우클릭은 항상 편집 열기. 단, 터치 길게 누르기로 방금 열었으면 중복으로 열지 않음
document.addEventListener('contextmenu', e => { const p = e.target.closest('.poster'); if (!p) return; e.preventDefault(); cancelLp(); if (Date.now() - lpAt > 800) openEdit(p.dataset.id); });
document.addEventListener('click', e => {
  const pb = e.target.closest('[data-plus]'); if (pb) { e.stopPropagation(); return bump(pb.dataset.plus); }
  const ob = e.target.closest('[data-ott]'); if (ob) { e.stopPropagation(); return openOtt(ob.dataset.ott, ob.dataset.u); }
  if (e.target.closest('[data-poe]')) { e.stopPropagation(); return openPoe(); }
  const cb = e.target.closest('[data-comic]'); if (cb) { e.stopPropagation(); const ci = items.get(cb.dataset.comic); if (ci && !APP.readComic(JSON.stringify(filesOf(ci)))) toast('파일을 찾지 못했어요 (옮기거나 지웠나요?)'); return; }
  const lb = e.target.closest('[data-launch]'); if (lb) { e.stopPropagation(); if (APP) APP.launch(lb.dataset.launch); else location.href = launchUrl(lb.dataset.launch); return; }
  const ed = e.target.closest('[data-edit]'); if (ed) return openEdit(ed.dataset.edit);
  const pk = e.target.closest('[data-pick]'); if (pk) { const x = lastResults[+pk.dataset.pick]; if (x && editId) { applyPick(editId, x); toast('표지와 소개를 바꿨어요'); } return; }
  const p = e.target.closest('.poster'); if (!p) return;
  if (Date.now() - lpAt < 800) return; // 길게 누르고 뗀 직후의 클릭은 상태 변경 안 함
  cycle(p.dataset.id);
});
document.addEventListener('keydown', e => {
  const p = e.target.closest?.('.poster'); if (!p) return;
  if ((e.key === 'Enter' && e.shiftKey) || e.key === 'ContextMenu') { e.preventDefault(); openEdit(p.dataset.id); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cycle(p.dataset.id); }
});
document.addEventListener('dragover', e => { const p = e.target.closest('.poster'); if (!p) return; e.preventDefault(); p.classList.add('drop'); });
document.addEventListener('dragleave', e => { e.target.closest?.('.poster')?.classList.remove('drop'); });
document.addEventListener('drop', e => {
  const p = e.target.closest('.poster'); if (!p) return; e.preventDefault(); p.classList.remove('drop');
  const f = [...(e.dataTransfer?.files || [])].find(f => /^image\//.test(f.type));
  if (f) return setImage(p.dataset.id, f);
  const u = safeUrl((e.dataTransfer?.getData('text/uri-list') || '').split('\n')[0].trim());
  if (u && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u)) { patch(p.dataset.id, { img: u }); toast('표지를 넣었어요'); } else toast('이미지를 끌어다 놓아 주세요');
});

/* ---------- controls ---------- */
function seg(group, val, attr = 'data-v') { for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.getAttribute(attr) === String(val))); }
$('#qChips').innerHTML = catChips(K, 'data-v', '아무거나');
$('#qKind').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; K = b.dataset.v; G = 'all'; $('#qChips').innerHTML = catChips(K, 'data-v', '아무거나'); shuffle++; renderRecs(); });
$('#qGenre').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; G = b.dataset.v; shuffle++; renderRecs(); });
$('#fChips').innerHTML = catChips(filt, 'data-f', '전체');
$('#shelfBtn').hidden = !(isAndroid && !APP && (filt === 'mobile' || filt === 'games'));
$('#wall').addEventListener('click', e => { const h = e.target.closest('[data-wsec]'); if (!h) return; let a = []; try { a = JSON.parse(localStorage.getItem('jjam-wclose') || '[]'); } catch (x) { } const k = h.dataset.wsec; a = a.includes(k) ? a.filter(x => x !== k) : [...a, k]; try { localStorage.setItem('jjam-wclose', JSON.stringify(a)); } catch (x) { } renderWall(); });
$('#filters').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; filt = b.dataset.f; try { localStorage.setItem('jjam-filt', filt); } catch (x) { } $('#fChips').innerHTML = catChips(filt, 'data-f', '전체'); $('#shelfBtn').hidden = !(isAndroid && !APP && (filt === 'mobile' || filt === 'games')); renderWall(); });
$('#shelfBtn').addEventListener('click', e => { e.stopPropagation(); location.href = shelfUrl(); });
$('#shelfBtn2').addEventListener('click', () => { location.href = shelfUrl(); });
$('#sPwBtn').addEventListener('click', async () => {
  const password = $('#sPw').value; if (password.length < 6) return toast('비밀번호는 6자 이상으로 해 주세요');
  const { error } = await sb.auth.updateUser({ password });
  if (error) return toast('비밀번호를 정하지 못했어요: ' + error.message, null, null, 8000);
  $('#sPw').value = ''; toast('비밀번호를 정했어요. 앱에서 이메일과 이 비밀번호로 로그인하세요', null, null, 6000);
});
if (isAndroid && !APP) $('#appDl').hidden = false;
if (APP) $('#shelfBtn2').hidden = true;
$('#search').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); renderWall(); });
const ADD_PH = { tv: '보고 싶은 시리즈·영화 제목 — Enter', game: '하고 싶은 게임 제목 — Enter', mobile: '모바일 게임 제목 — Enter', webtoon: '보고 싶은 웹툰 제목 — Enter', book: '보고 싶은 만화책 제목 — Enter', act: '하고 싶은 활동 — Enter' };
// 입력칸 종류 → 저장할 type/sub
const ADD_TS = { tv: ['tv'], game: ['game'], mobile: ['game', 'mobile'], webtoon: ['comic', 'webtoon'], book: ['comic', 'book'], act: ['act'] };
$('#addKind').addEventListener('change', e => { // 입력칸 왼쪽 종류: 추천 검색 대상과 담기는 종류가 바뀜
  addType = e.target.value; $('#addInput').placeholder = ADD_PH[addType];
  if ($('#addInput').value.trim()) $('#addInput').dispatchEvent(new Event('input')); else closeSug();
});
$('#addInput').placeholder = ADD_PH[addType];
$('#addForm').addEventListener('submit', async e => {
  e.preventDefault(); const t = $('#addInput').value.trim(); if (!t) return; closeSug(); sugSeq++;
  const it = { id: newId(), title: t.slice(0, 80), type: ADD_TS[addType][0], sub: ADD_TS[addType][1], time: 2, energy: 2, status: 'want', why: '', prog: '', due: '', img: '', created: Date.now(), list: curList };
  $('#addInput').value = ''; await put(it);
  if (settings.auto && SEARCH[addType]) autoFill(it.id); else toast(`"${t.slice(0, 20)}" 담았어요`, '자세히', () => openEdit(it.id));
});
$('#shL').addEventListener('click', () => $('#shelf').scrollBy({ left: -260, behavior: 'smooth' }));
$('#shR').addEventListener('click', () => $('#shelf').scrollBy({ left: 260, behavior: 'smooth' }));
$('#pickBtn').addEventListener('click', () => {
  const pool = fits().length ? fits() : live(); if (!pool.length) return toast('먼저 하나 담아 주세요');
  const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches; let n = 0; const steps = reduce ? 1 : 12;
  const tick = () => {
    const it = pool[Math.floor(Math.random() * pool.length)]; $('#recs').innerHTML = poster(it, n === steps - 1 ? 'drawn' : ''); n++;
    if (n < steps) setTimeout(tick, 60 + n * 14); else { $('#recNote').textContent = `오늘은 "${it.title}" 어때요? 카드를 탭하면 하는 중으로 옮겨요.`; shuffle++; }
  }; tick();
});

/* ---------- edit dialog ---------- */
const form = $('#edit'); let ev = {};
for (const g of form.querySelectorAll('.segs[data-k]')) g.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; ev[g.dataset.k] = b.dataset.v; seg(g, b.dataset.v);
  if (g.dataset.k === 'kind') { ev.type = { drama: 'tv', movie: 'tv', game: 'game', mobile: 'game', webtoon: 'comic', book: 'comic', act: 'act' }[ev.kind]; drawFormGenres(); drawStars(); }
});
/* ---------- 별점: 같은 별을 다시 누르면 반 개 ---------- */
// 편집 창에 TMDB 방영 정보 보여 주기 (왜 '새 화'·'기다리는 중'이 그렇게 나오는지 확인용)
function drawAirDays(it) {
  const box = $('#fAirBox'), tv = (it.type === 'tv' && ev.kind !== 'movie') || ev.kind === 'webtoon'; box.hidden = !tv; if (!tv) return;
  const auto = autoDays(it);
  $('#fDays').innerHTML = [...WD].map((w, i) => `<button type="button" class="chip" data-day="${i}" aria-pressed="${ev.airDays.includes(i)}">${w}</button>`).join('')
    + `<small class="mute">${ev.airDays.length ? '' : auto.length ? `자동: ${auto.map(i => WD[i]).join('·')}요일 (TMDB 마지막 방영일 기준)` : '정하면 그 요일로 다음 화를 계산해요'}</small>`;
  $('#fNaver').href = `https://search.naver.com/search.naver?query=${encodeURIComponent(it.title.replace(/\s*시즌\s*\d+\s*$/, '') + ' 방송정보')}`;
  const st = airState(it); $('#fSkip').hidden = !(st?.kind === 'new' && st.byDay); $('#fSkip').dataset.on = st?.on || '';
}
$('#fDays').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (!b) return; const d = +b.dataset.day; ev.airDays = ev.airDays.includes(d) ? ev.airDays.filter(x => x !== d) : [...ev.airDays, d].sort(); drawAirDays(items.get(editId)); });
// 결방: 그 방송일을 본 것으로 치고 다음 방송일로 넘김
$('#fSkip').addEventListener('click', async () => { const id = editId, on = $('#fSkip').dataset.on; if (!id || !on) return; await patch(id, { seenAt: new Date(on + 'T12:00:00').getTime() }); toast('다음 방송일로 넘겼어요'); drawAirDays(items.get(id)); airNote(items.get(id)); });
function airNote(it) {
  drawAirDays(it);
  const el = $('#fAir'); if (!el) return;
  if (it.type !== 'tv' || ev.kind === 'movie') { el.hidden = true; return; }
  el.hidden = false;
  if (!isTmdbTv(it)) { el.textContent = 'TMDB 작품과 연결이 안 돼 있어서 방영 정보를 못 봐요. 아래 "표지 고르기"에서 TV·영화로 골라 주면 연결돼요.'; return; }
  const a = air[it.ref.id];
  if (!a) { el.textContent = 'TMDB 방영 정보를 불러오는 중…'; if (it.status === 'doing') setTimeout(loadAir, 100); return; }
  if (!a.last) { el.textContent = 'TMDB에 방영된 회차 정보가 아직 없어요.'; return; }
  const me = myPos(it);
  el.textContent = `TMDB: 시즌 ${a.last.s} · ${a.last.e}화까지 방영${a.last.of ? `(전 ${a.last.of}화)` : ''} · 마지막 ${a.last.d || '?'} · ${a.next ? nextLabel(a.next) : '다음 화 정보 없음'} · ${a.returning ? '방영 중' : a.status === 'Ended' ? '종영' : a.status || ''} / 내 진도: ${me.season ? `시즌 ${me.season} ` : ''}${me.ep ? me.ep + '화' : '숫자 없음'}`;
}
function drawStars() {
  const r = ev.rating || 0;
  $('#fStars').innerHTML = [1, 2, 3, 4, 5].map(n => `<button type="button" class="star ${r >= n ? 'on' : r >= n - 0.5 ? 'half' : ''}" data-star="${n}" aria-label="${n}점">★</button>`).join('')
    + `<span class="mute small">${r ? r + '점' : '아직 없음'}</span>${r ? '<button type="button" class="linkBtn" data-star="0">지우기</button>' : ''}`;
  const tv = ev.kind === 'drama' || ev.kind === 'movie';
  $('#fWatcha').hidden = !tv;
  if (tv) { const u = watchaUrl($('#fTitle').value || items.get(editId)?.title || ''); $('#fWatcha').href = u; if (u.startsWith('intent:')) $('#fWatcha').removeAttribute('target'); else $('#fWatcha').target = '_blank'; }
}
$('#fWatcha').addEventListener('click', e => { e.preventDefault(); openWatcha($('#fTitle').value.trim() || items.get(editId)?.title || ''); });
$('#fStars').addEventListener('click', e => {
  const b = e.target.closest('[data-star]'); if (!b) return; const n = +b.dataset.star;
  ev.rating = n === 0 ? 0 : ev.rating === n ? n - 0.5 : n; drawStars();
});
// 왓챠피디아: 백업에 있는 작품은 그 작품 페이지, 없으면 검색 결과
// 왓챠피디아 열기: 작품 번호를 알면 작품 페이지(왓챠피디아 앱이 이 주소를 받게 등록돼 있어서 앱이 있으면 앱으로), 모르면 구글에서 찾기
function openWatcha(title) {
  const u = watchaUrl(title);
  if (APP) APP.openExternal(u); else if (u.startsWith('intent:')) location.href = u; else window.open(u, '_blank', 'noopener');
}
function watchaUrl(title) {
  const s = seenOf(title);
  return s?.id && (s.exact || s.part) ? `https://pedia.watcha.com/contents/${encodeURIComponent(s.id)}` : searchUrl(title); // 언어 없는 주소: 앱이 받는 기본 형태
}
// 폰에선 왓챠 앱이 검색 주소를 가로채 홈만 열어서, 구글에서 왓챠 작품 페이지를 찾게 함
// (작품 페이지 링크는 앱에서도 그 작품으로 열림)
function searchUrl(title) {
  const q = encodeURIComponent(title).replace(/%20/g, '+');
  if (!isAndroid) return `https://pedia.watcha.com/ko/search?query=${q}`;
  return `https://www.google.com/search?q=${q}+site%3Apedia.watcha.com`;
}
$('#fGenres').addEventListener('click', e => {
  const b = e.target.closest('[data-g]'); if (!b) return; const g = b.dataset.g;
  ev.genres = ev.genres.includes(g) ? ev.genres.filter(x => x !== g) : [...ev.genres, g]; drawFormGenres();
});
$('#pSrc').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; pSrc = b.dataset.s; seg($('#pSrc'), pSrc, 'data-s'); runPicker(); });
$('#pGo').addEventListener('click', runPicker);
// 구글 이미지 검색을 새 탭으로 (사람이 직접 골라 복사 → 붙여넣기)
function syncFind() {
  const it = items.get(editId), extra = { mobile: '게임 아이콘', game: '게임', drama: '포스터', movie: '포스터', act: '' }[it ? kindOf(it) : ''] || '';
  $('#fFind').href = 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(($('#pq').value || it?.title || '') + ' ' + extra);
}
$('#pq').addEventListener('input', syncFind);
$('#pq').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runPicker(); } });
function syncPrev() {
  const it = items.get(editId); if (!it) return; const u = safeUrl(it.img);
  $('#fPrev').style.backgroundImage = u ? `url('${u}')` : ''; $('#fPrev').style.backgroundColor = u ? '' : (SH[it.type] || SH.tv)[0];
}
// 편집 창 칸 채우기. metaOnly면 표지 선택으로 바뀐 소개·종류·시간·에너지만 갱신
function drawFormGenres() {
  const voc = [...new Set([...(GENRE_VOCAB[ev.kind] || []), ...ev.genres])];
  $('#fGenres').innerHTML = voc.map(g => `<button type="button" class="chip" data-g="${esc(g)}" aria-pressed="${ev.genres.includes(g)}">${esc(g)}</button>`).join('');
}
function fillForm(it, metaOnly) {
  ev = { ...ev, type: it.type, kind: kindOf(it), genres: [...(it.genres || [])] };
  drawFormGenres();
  if (!metaOnly) { ev.airDays = [...(it.airDays || [])]; ev.status = it.status; ev.rating = it.rating || 0; ev.list = it.list === 'together' ? 'together' : 'mine'; }
  for (const g of form.querySelectorAll('.segs[data-k]')) seg(g, ev[g.dataset.k]);
  $('#fWhy').value = it.why || ''; drawStars(); airNote(it);
  if (!metaOnly) { $('#fTitle').value = it.title; $('#fProg').value = it.prog || ''; $('#fDue').value = it.due || ''; }
}
function openEdit(id, focusPicker) {
  const it = items.get(id); if (!it) return; editId = id;
  fillForm(it);
  pSrc = kindOf(it) === 'mobile' ? 'mobile' : it.type; $('#pq').value = pSrc === 'mobile' && it.pkg ? cleanName(it.title, it.pkg) : it.title; seg($('#pSrc'), pSrc, 'data-s');
  syncFind(); $('#pgrid').innerHTML = ''; lastResults = [];
  drawPlay(it);
  syncPrev(); $('#delBtn').textContent = '삭제'; $('#delBtn').dataset.sure = '';
  $('#dlg').classList.add('on');
  if (focusPicker) runPicker(); else setTimeout(() => $('#fTitle').focus(), 30);
}
const close = () => { $('#dlg').classList.remove('on'); editId = null; };
$('#cancelBtn').addEventListener('click', close);
$('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg') close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (editId) close(); $('#setDlg').classList.remove('on'); } });
$('#pasteZone').addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type)) || [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'))?.getAsFile();
  if (f && editId) { e.preventDefault(); const bufP = f.arrayBuffer(); return setImage(editId, f, bufP); }
  const html = e.clipboardData?.getData('text/html') || '', txt = (e.clipboardData?.getData('text') || '').trim();
  const src = (html.match(/<img[^>]+src="([^"]+)"/i) || [])[1] || txt;
  if (src && editId) { e.preventDefault(); return useImageSrc(editId, src.replace(/&amp;/g, '&')); }
  // 그 밖에는 붙여넣기를 그대로 두고, 칸에 들어온 이미지를 확인
  setTimeout(() => { const img = $('#pasteZone img'); resetPasteZone(); if (img && editId) useImageSrc(editId, img.getAttribute('src') || ''); else if (editId) toast('이미지를 복사해서 붙여넣어 주세요'); }, 80);
});
const PZ = $('#pasteZone').innerHTML;
function resetPasteZone() { $('#pasteZone').innerHTML = PZ; }
// data: 이미지는 파일로 바꿔 올리고, https 주소는 그대로 표지로
async function useImageSrc(id, src) {
  if (/^data:image\//.test(src)) { try { const b = await (await fetch(src)).blob(); return setImage(id, new File([b], 'paste', { type: b.type })); } catch (e) { return toast('이미지를 읽지 못했어요'); } }
  const u = safeUrl(src); if (u) { await patch(id, { img: u }); return toast('이미지 주소로 표지를 넣었어요'); }
  toast('이미지를 복사해서 붙여넣어 주세요');
}
$('#pasteZone').addEventListener('beforeinput', e => { if (e.inputType !== 'insertFromPaste') e.preventDefault(); });
$('#fFile').addEventListener('change', e => { const f = e.target.files[0]; if (f && editId) setImage(editId, f, f.arrayBuffer()); e.target.value = ''; });
$('#fNoImg').addEventListener('click', () => editId && patch(editId, { img: '' }));
document.addEventListener('paste', e => {
  if (!editId || e.target.closest?.('#pasteZone') || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  const f = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type)); if (f) { e.preventDefault(); setImage(editId, f, f.arrayBuffer()); }
});
form.addEventListener('submit', e => {
  e.preventDefault(); const it = items.get(editId); if (!it) return close();
  const why = $('#fWhy').value.trim();
  const n = { ...it, title: $('#fTitle').value.trim() || it.title, type: ev.type, sub: ev.type === 'tv' || ev.type === 'comic' ? ev.kind : ev.kind === 'mobile' ? 'mobile' : undefined, genres: ev.genres, status: ev.status, list: ev.list || 'mine', rating: ev.rating || 0, why, prog: $('#fProg').value.trim(), due: $('#fDue').value, airDays: ev.airDays || [] };
  if (n.prog !== (it.prog || '')) n.seenAt = Date.now();
  if (ev.genres.join() !== (it.genres || []).join()) n.genresAuto = false; // 직접 고친 장르는 자동으로 덮어쓰지 않음
  if (why !== (it.why || '')) n.whyAuto = false; // 직접 고친 소개는 이후 표지를 바꿔도 유지
  if (ev.type !== it.type || ev.kind !== kindOf(it)) n.metaAuto = false;
  put(n); close(); if (n.status === 'done' && it.status !== 'done') toast('하나 끝냈어요. 다 한 것에 옮겨 뒀어요');
});
$('#delBtn').addEventListener('click', e => {
  const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '정말 지울까요?'; return; }
  const id = editId, old = items.get(id); close(); del(id); toast('지웠어요', '되돌리기', () => old && put(old));
});

/* ---------- settings dialog ---------- */
$('#setBtn').addEventListener('click', () => {
  $('#sTmdb').value = settings.tmdb; $('#sRawg').value = settings.rawg; $('#sKakao').value = settings.kakao || ''; $('#sAuto').checked = settings.auto; syncWatchaNote();
  $('#who').textContent = user?.email ? `${user.email}로 로그인됨` : ''; $('#setDlg').classList.add('on');
});
$('#setClose').addEventListener('click', () => $('#setDlg').classList.remove('on'));
$('#setDlg').addEventListener('click', e => { if (e.target.id === 'setDlg') $('#setDlg').classList.remove('on'); });
$('#setForm').addEventListener('submit', async e => {
  e.preventDefault(); settings = { ...settings, tmdb: $('#sTmdb').value.trim(), rawg: $('#sRawg').value.trim(), kakao: $('#sKakao').value.trim(), auto: $('#sAuto').checked }; dData = null; for (const k in secP) delete secP[k];
  await saveSettings(); $('#setDlg').classList.remove('on');
  if (!$('#discover').hidden) openDiscover();
});
$('#logoutBtn').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });
$('#expBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify([...items.values()], null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `jjam-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
});
$('#impFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const arr = JSON.parse(await f.text()); if (!Array.isArray(arr)) throw new Error();
    let n = 0; for (const x of arr) if (x && typeof x.title === 'string') { await put({ ...x, id: x.id || newId(), img: safeUrl(x.img) }); n++; }
    toast(`${n}개 가져왔어요`);
  } catch (err) { toast('JSON 형식이 맞지 않아요'); }
});

/* ---------- discover (요즘 뜨는 것) ---------- */
const OTT = [
  { k: 'netflix', name: '넷플릭스', c: '#e50914', re: /^netflix/i },
  { k: 'disney', name: '디즈니+', c: '#0e3fbe', re: /disney/i },
  { k: 'coupang', name: '쿠팡플레이', c: '#2f80ed', re: /coupang/i },
  { k: 'tving', name: '티빙', c: '#ff153c', re: /tving/i },
  { k: 'wavve', name: '웨이브', c: '#1351f9', re: /wavve/i },
  { k: 'watcha', name: '왓챠', c: '#ff0558', re: /watcha/i },
  { k: 'apple', name: '애플TV+', c: '#444', re: /apple tv/i },
  { k: 'prime', name: '프라임 비디오', c: '#00a8e1', re: /amazon prime|prime video/i },
  { k: 'gamepass', name: '게임패스', c: '#107c10', re: /(?!)/, game: true },
];
const OTTK = Object.fromEntries(OTT.map(o => [o.k, o]));
const DEFAULT_SUBS = ['netflix', 'disney', 'coupang', 'gamepass'];
let dOnlyMine = false, dData = null, provMap = {}, gp = null; // gp: 게임패스 목록(불러오면 배열)
const subs = () => settings.subs || DEFAULT_SUBS;

// TMDB는 한꺼번에 많이 부르면 429(너무 많음)로 막혀서, 동시에 8개까지만 보내고 막히면 잠깐 쉬었다 다시
let tmdbActive = 0; const tmdbQueue = [];
const tmdbSlot = () => tmdbActive < 8 ? (tmdbActive++, Promise.resolve()) : new Promise(r => tmdbQueue.push(r));
const tmdbDone = () => { const n = tmdbQueue.shift(); if (n) n(); else tmdbActive--; };
async function tmdb(path) {
  if (!settings.tmdb) throw new Error('⚙ 설정에서 TMDB 토큰을 넣어 주세요');
  for (let tries = 0; ; tries++) {
    await tmdbSlot(); let r;
    try { r = await fetch('https://api.themoviedb.org/3' + path, { headers: { Authorization: 'Bearer ' + settings.tmdb, accept: 'application/json' } }); }
    finally { tmdbDone(); }
    if (r.status === 429 && tries < 3) { await new Promise(res => setTimeout(res, 800 * (tries + 1))); continue; }
    if (!r.ok) throw new Error('TMDB 오류 ' + r.status);
    return r.json();
  }
}
let provP = null;
const loadProviders = () => (provP ||= loadProvidersRaw().catch(e => { provP = null; throw e; }));
let provNames = [], provFound = new Set(), provIds = {}; // 진단용: TMDB가 한국에서 아는 서비스 이름들
async function loadProvidersRaw() {
  const ids = new Set(), names = new Set();
  for (const t of ['tv', 'movie']) {
    const j = await tmdb(`/watch/providers/${t}?watch_region=KR`);
    for (const p of j.results || []) {
      names.add(p.provider_name);
      const o = OTT.find(o => o.re.test(p.provider_name)); if (o) { provMap[p.provider_id] = o.k; ids.add(p.provider_id); provFound.add(o.k); (provIds[o.k] ||= new Set()).add(p.provider_id); }
    }
  }
  provNames = [...names].sort(); console.info('[짬 나면] TMDB 한국 서비스 목록:', provNames.join(', '));
  if (dData) renderDiscover();
  return [...ids];
}
// 작품별 "한국에서 어디서 볼 수 있나" (하루 캐시)
function wpCache() { try { localStorage.removeItem('jjam-wp'); return JSON.parse(localStorage.getItem('jjam-wp2') || '{}'); } catch (e) { return {}; } }
async function whereFor(type, id, cache) {
  const key = type + ':' + id, hit = cache[key];
  if (hit && Date.now() - hit.t < 864e5) return hit.k;
  const kr = (await tmdb(`/${type}/${id}/watch/providers`)).results?.KR || {};
  let k = [...new Set([...(kr.flatrate || []), ...(kr.ads || []), ...(kr.free || [])].map(p => provMap[p.provider_id]).filter(Boolean))];
  if (!k.length && (kr.rent || kr.buy)) k = ['rent'];
  cache[key] = { t: Date.now(), k }; return k;
}
const tmdbItem = (x, type) => ({
  src: 'tmdb', type, id: x.id, title: x.title || x.name, year: (x.release_date || x.first_air_date || '').slice(0, 4),
  img: x.poster_path ? 'https://image.tmdb.org/t/p/w342' + x.poster_path : '', big: x.poster_path ? 'https://image.tmdb.org/t/p/w500' + x.poster_path : '',
  overview: x.overview || '', desc: x.overview || '', genre_ids: x.genre_ids || [], where: []
});
// 게임패스(한국): ID 목록은 Supabase 함수가, 이름·이미지는 브라우저가 MS 스토어에서 직접 (하루 캐시)
const gpNorm = s => norm((s || '').replace(/[™®©]/g, '').replace(/\((?:pc|windows|xbox[^)]*|game preview)\)/ig, '').replace(/\b(for windows( 10)?|xbox series x\|s|xbox one|standard edition|pc)\b/ig, ''));
async function loadGamePass() {
  try { const c = JSON.parse(localStorage.getItem('jjam-gp') || 'null'); if (c && Date.now() - c.t < 864e5 && c.games?.length) return c.games; } catch (e) { }
  const { data, error } = await sb.functions.invoke(GAMEPASS_FN || 'gamepass', { method: 'GET' });
  if (error || !data || data.error) throw new Error('게임패스 목록을 못 받았어요' + (error ? ': ' + error.message : ''));
  const all = [...new Set([...(data.pc || []), ...(data.console || [])])], prods = [];
  const chunks = []; for (let i = 0; i < all.length; i += 20) chunks.push(all.slice(i, i + 20));
  for (let i = 0; i < chunks.length; i += 5) await Promise.all(chunks.slice(i, i + 5).map(async ch => {
    try { const r = await fetch(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ch.join(',')}&market=KR&languages=ko-kr,en-us`); if (r.ok) prods.push(...((await r.json()).Products || [])); } catch (e) { }
  }));
  const img = list => { for (const p of ['Poster', 'BoxArt', 'SuperHeroArt', 'Tile']) { const m = (list || []).find(x => x.ImagePurpose === p); if (m) return 'https:' + m.Uri.replace(/^https?:/, ''); } return ''; };
  const games = prods.map(p => {
    const L = p.LocalizedProperties || [], ko = L.find(l => /ko/i.test(l.Language || '')) || L[0] || {}, en = L.find(l => /en/i.test(l.Language || '')) || ko;
    return { id: p.ProductId, title: ko.ProductTitle || en.ProductTitle, titleEn: en.ProductTitle || ko.ProductTitle, img: img(ko.Images || en.Images), released: (p.MarketProperties?.[0]?.OriginalReleaseDate || '').slice(0, 10), pc: (data.pc || []).includes(p.ProductId), console: (data.console || []).includes(p.ProductId) };
  }).filter(g => g.title);
  try { localStorage.setItem('jjam-gp', JSON.stringify({ t: Date.now(), games })); } catch (e) { }
  return games;
}
// 목록 하나씩 도착하는 대로 그리기 (점진 로딩)
const fnMemo = {};
const fnCall = src => (fnMemo[src] ||= fnCallRaw(src).catch(e => { delete fnMemo[src]; throw e; }));
// 함수가 가끔 한도 초과 등으로 실패하면 잠깐 뒤 한 번 더 부르고, 그래도 안 되면 실제 이유를 보여 줌
const fnCallRaw = async (src, retry = 1) => {
  const { data, error } = await sb.functions.invoke(`${GAMEPASS_FN || 'gamepass'}?src=${src}`, { method: 'GET' });
  if (!error && data && !data.error) return data;
  let why = (data && data.error) || '';
  if (!why && error?.context) { try { const b = await error.context.clone().json(); why = b?.error || b?.msg || b?.message || ''; } catch (e) { try { why = (await error.context.text()).slice(0, 120); } catch (x) { } } }
  const st = error?.context?.status;
  if (retry > 0 && !/unknown|site=|키를|key/i.test(why)) { await new Promise(f => setTimeout(f, 1500)); return fnCallRaw(src, retry - 1); }
  throw new Error(why ? `${why}${st ? ` (${st})` : ''}` : st ? `서버 응답 ${st} — 잠시 뒤 ↻를 눌러 주세요` : (error?.message || '응답 없음'));
};
const ymdOff = (months) => { const d = new Date(); d.setMonth(d.getMonth() - months); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const rawgItem = x => ({
  src: 'rawg', type: 'game', id: x.id, title: x.name, year: (x.released || '').slice(0, 4),
  img: (x.background_image || '').replace('/media/games/', '/media/crop/600/400/games/'), big: x.background_image || '',
  overview: (x.genres || []).map(g => g.name).slice(0, 3).join(' · '), genres: (x.genres || []).map(g => g.slug), where: []
});
const steamItem = x => ({
  src: 'steam', type: 'game', id: x.appid, title: x.name, year: '', overview: x.rank ? `지금 동시접속 ${x.rank}위` : '',
  // 함수가 준 이미지(최근 게임은 해시 붙은 주소) → 없으면 새 경로 → 옛 경로 순으로 겹쳐서, 앞에 것이 안 뜨면 뒤에 것이 보임
  img: safeUrl(x.img) || `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${x.appid}/header.jpg`, img2: `https://cdn.akamai.steamstatic.com/steam/apps/${x.appid}/header.jpg`, big: safeUrl(x.img) || `https://cdn.akamai.steamstatic.com/steam/apps/${x.appid}/header.jpg`, genres: [], where: []
});
async function rawg(path) {
  if (!settings.rawg) throw new Error('게임 추천은 ⚙ 설정에서 RAWG 키를 넣으면 보여요');
  const r = await fetch(`https://api.rawg.io/api${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(settings.rawg)}`);
  if (!r.ok) throw new Error('RAWG 오류 ' + r.status); return r.json();
}
let gpNames = null;
function markGP() {
  if (!gpNames || !dData) return;
  for (const k of Object.keys(dData.L)) for (const it of dData.L[k]) if (it.type === 'game' && it.src !== 'gp') it.where = gpNames.has(gpNorm(it.title)) ? ['gamepass'] : [];
  // 게임패스로 바로 할 수 있는 인기작 = 스팀·RAWG 인기 목록 ∩ 게임패스
  const seen = new Set();
  dData.L.gpHot = ['steamTop', 'steamSell', 'games'].flatMap(k => dData.L[k] || []).filter(it => it.where.includes('gamepass') && !seen.has(gpNorm(it.title)) && seen.add(gpNorm(it.title))).slice(0, 20);
}
async function withWhere(list) {
  await loadProviders(); // 서비스 목록(provMap)이 먼저 있어야 "어디서 볼 수 있나"를 맞게 판별
  const cache = wpCache();
  for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(async it => { try { it.where = await whereFor(it.type, it.id, cache); } catch (e) { } }));
  try { localStorage.setItem('jjam-wp2', JSON.stringify(cache)); } catch (e) { }
  return list;
}
async function tasteSeeds(kind) {
  const mine = [...items.values()].filter(i => kind === 'game' ? i.type === 'game' : i.type === 'tv');
  const pri = s => ({ done: 0, doing: 1, want: 2 }[s] ?? 3);
  return mine.sort((a, b) => pri(a.status) - pri(b.status) || (b.upd || 0) - (a.upd || 0)).slice(0, 4);
}
// 넷플릭스 영어 제목 → TMDB 작품. 제목이 정확히 같은 것 > 한국 작품 > 인기순으로 고르고, 표시는 한국어 정보로.
async function matchTitle(title, type) {
  const en = (await tmdb(`/search/${type}?query=${encodeURIComponent(title)}&language=en-US`)).results || [];
  if (!en.length) return null;
  const n = norm(title), nm = x => norm(x.name || x.title), on = x => norm(x.original_name || x.original_title);
  const score = x => (nm(x) === n || on(x) === n ? 100 : 0) + (x.original_language === 'ko' ? 30 : 0) + ((x.origin_country || []).includes('KR') ? 10 : 0) + Math.min(20, (x.popularity || 0) / 10);
  const best = en.slice(0, 10).sort((a, b) => score(b) - score(a))[0];
  const ko = await tmdb(`/${type}/${best.id}?language=ko-KR`);
  return { ...best, ...ko, genre_ids: (ko.genres || []).map(g => g.id), media_type: type };
}
const LOADERS = {
  async nf() {
    const d = await fnCall('netflix'), out = [];
    await Promise.all(d.items.slice(0, 20).map(async x => {
      const type = /tv/i.test(x.category) ? 'tv' : 'movie';
      try {
        const r = await matchTitle(x.title, type);
        if (!r) return;
        const it = tmdbItem(r, type); it.rank = `${type === 'tv' ? 'TV' : '영화'} ${x.rank}위`; it.order = (type === 'tv' ? 0 : 100) + x.rank;
        it.overview = `넷플릭스 제목: ${x.season || x.title} · Top 10 ${x.weeks}주째 · ` + it.overview; out.push(it);
      } catch (e) { }
    }));
    dData.nfWeek = d.week; await withWhere(out); for (const it of out) if (!it.where.includes('netflix')) it.where.unshift('netflix');
    return out.sort((a, b) => a.order - b.order);
  },
  async kdrama() { return withWhere(((await tmdb(`/discover/tv?language=ko-KR&with_original_language=ko&sort_by=popularity.desc&first_air_date.gte=${ymdOff(24)}&without_genres=10763,10767`)).results || []).slice(0, 20).map(x => tmdbItem(x, 'tv'))); },
  async kmovie() { return withWhere(((await tmdb(`/discover/movie?language=ko-KR&with_original_language=ko&sort_by=popularity.desc&primary_release_date.gte=${ymdOff(24)}`)).results || []).slice(0, 20).map(x => tmdbItem(x, 'movie'))); },
  async trend() { return withWhere(((await tmdb('/trending/all/week?language=ko-KR')).results || []).filter(x => x.media_type === 'tv' || x.media_type === 'movie').slice(0, 20).map(x => tmdbItem(x, x.media_type))); },
  async krtv() { const ids = (await loadProviders()).join('|'); return withWhere(((await tmdb(`/discover/tv?language=ko-KR&watch_region=KR&with_watch_monetization_types=flatrate&with_watch_providers=${ids}&sort_by=popularity.desc`)).results || []).slice(0, 20).map(x => tmdbItem(x, 'tv'))); },
  async krmovie() { const ids = (await loadProviders()).join('|'); return withWhere(((await tmdb(`/discover/movie?language=ko-KR&watch_region=KR&with_watch_monetization_types=flatrate&with_watch_providers=${ids}&sort_by=popularity.desc`)).results || []).slice(0, 20).map(x => tmdbItem(x, 'movie'))); },
  // 내 취향: 키노라이츠 통합·OTT별·박스오피스 순위(국내에서 지금 뜨는 작품)를 모아 내 목록 장르와 맞는 순으로
  async taste() {
    const gw = {};
    for (const i of items.values()) if (i.type === 'tv') for (const g of i.genres || []) gw[g] = (gw[g] || 0) + (i.rating ? i.rating - 2.5 : ({ want: 1, doing: 2, done: 2, paused: 0.5 }[i.status] ?? 1)); // 별점: 낮게 준 장르는 빼기
    if (!Object.keys(gw).length) throw new Error('내 목록에 장르가 있는 드라마·영화를 몇 개 담으면 보여요');
    const keys = ['kino:kino:', 'kino:boxoffice:', ...Object.entries(KINO_SLUG).map(([k, slug]) => `kino:${slug}:${k}`)];
    const lists = await Promise.all(keys.map(k => loadSec(k).catch(() => [])));
    const pool = new Map();
    for (const list of lists) for (const it of list) {
      const n = norm(it.title); if (inMine(it.title) || seenOf(it.title)?.exact) continue;
      const cur = pool.get(n);
      if (cur) { for (const w of it.where || []) if (!cur.it.where.includes(w)) cur.it.where.push(w); cur.best = Math.min(cur.best, it.order || 99); cur.hits++; }
      else pool.set(n, { it: { ...it, where: [...(it.where || [])], rank: '' }, best: it.order || 99, hits: 1 });
    }
    const out = [];
    for (const v of pool.values()) {
      const gs = genresTmdb(v.it.genre_ids); if (!gs.length) continue;
      const hit = gs.filter(g => gw[g] > 0);
      const sc = hit.reduce((t, g) => t + gw[g], 0) / Math.sqrt(gs.length) + (31 - Math.min(30, v.best)) / 15 + v.hits * 0.3;
      if (!hit.length) continue;
      v.it.overview = `내 취향: ${hit.slice(0, 3).join('·')} · ` + (v.it.overview || '').replace(/^키노라이츠 \d+위( · (NEW|[▲▼]\d+))? · /, '');
      out.push({ it: v.it, sc });
    }
    return out.sort((a, b) => b.sc - a.sc).slice(0, 24).map(v => v.it);
  },
  'comic:ondisk'() { return comicSite('ondisk'); },
  async 'comic:ondiskBest'() {
    const d = await fnCall('comics&mode=classic'), k = 'comic:ondiskBest';
    const list = (d.list || []).map((x, n) => {
      const g = [...new Set((x.al.genres || []).map(v => AL_G[v]).filter(Boolean))].slice(0, 3);
      return { src: 'cm', type: 'comic', id: 'al' + x.al.id, alId: x.al.id, title: x.title, year: '', img: safeUrl(x.al.img) || '', big: safeUrl(x.al.img) || '', genres: g, vols: x.vols, end: true, where: [], poster: true, rank: String(n + 1),
        overview: [`평점 ${x.al.score}`, x.vols, '완결', g.join('·'), `온디스크 ${x.hits}개`].filter(Boolean).join(' · ') };
    });
    // 표지는 카카오 책 검색의 국내판을 먼저, 없으면 AniList(일본판) 그대로
    if (settings.kakao && list.length) {
      let i = 0, done = 0, last = 0, stop = false;
      const show = () => { if (!dData || Date.now() - last < 700) return; last = Date.now(); cmProg[k] = `국내판 표지 찾는 중 ${done}/${list.length}`; dData.L[k] = list; dData.errs[k] = ''; if (dSec === k && !$('#discover').hidden) renderDiscover(); };
      const work = async () => { while (i < list.length && !stop) { const it = list[i++]; try { const b = await kakaoBook([it.title]); if (b) { it.kb = b; it.img = it.big = b.big || b.img; if (b.pub) it.overview = it.overview.replace(' · 완결', ` · 완결 · ${b.pub}`); } } catch (e) { stop = true; } done++; show(); } };
      await Promise.all([work(), work(), work(), work()]);
      kbSave(); cmProg[k] = '';
    }
    return list;
  },

  'comic:bigfile'() { return comicSite('bigfile'); },
  async games() { return ((await rawg(`/games?dates=${ymdOff(6)},${ymdOff(0)}&ordering=-added&page_size=20`)).results || []).filter(x => x.background_image).map(rawgItem); },
  async steamTop() { return (await fnCall('steam')).mostPlayed.slice(0, 20).map(steamItem); },
  async steamSell() { const d = await fnCall('steam'); return d.topSellers.slice(0, 20).map(x => ({ ...steamItem(x), overview: '스팀 한국 스토어 최고 판매' })); },
  async tasteG() {
    const seeds = await tasteSeeds('game'); if (!seeds.length) return [];
    const g = new Map();
    for (const s of seeds) {
      try {
        const q = /[가-힣]/.test(s.title) ? ((await koToEn(s.title))[0] || s.title) : s.title;
        const r = (await rawg(`/games?search=${encodeURIComponent(q)}&page_size=1`)).results?.[0];
        for (const x of r?.genres || []) g.set(x.slug, (g.get(x.slug) || 0) + 1);
      } catch (e) { }
    }
    const top = [...g.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]); if (!top.length) return [];
    return ((await rawg(`/games?genres=${top.join(',')}&dates=${ymdOff(36)},${ymdOff(0)}&ordering=-added&metacritic=75,100&page_size=25`)).results || [])
      .filter(x => x.background_image && !inMine(x.name)).slice(0, 20).map(x => { const it = rawgItem(x); it.overview = '내 게임과 같은 장르 · ' + it.overview; return it; });
  },
  async gpHot() {
    await Promise.all(['gp', 'steamTop', 'steamSell', 'games'].map(k => loadSec(k).catch(() => { })));
    markGP(); return dData.L.gpHot || [];
  },
  async gp() {
    const games = await loadGamePass();
    gp = games; gpNames = new Set(games.flatMap(g => [gpNorm(g.title), gpNorm(g.titleEn)]));
    const today = new Date().toISOString().slice(0, 10);
    return games.filter(g => g.released && g.released <= today).sort((a, b) => b.released.localeCompare(a.released)).slice(0, 20)
      .map(g => ({ src: 'gp', type: 'game', id: g.id, title: g.title.replace(/[™®]/g, '').replace(/\s*(?:for windows(?: 10)?|\((?:pc|windows)\))\s*$/i, ''), year: g.released.slice(0, 4), img: g.img, big: g.img, overview: [g.pc && 'PC', g.console && '콘솔'].filter(Boolean).join(' · '), genres: [], where: ['gamepass'], poster: true }));
  },
};
/* ---------- 만화 단행본 인기 (웹하드 순위의 제목만 + 카카오 책 검색으로 표지·출판사) ---------- */
const KB_LS = 'jjam-kb2'; try { localStorage.removeItem('jjam-kb1'); } catch (e) { }
let kbCache = (() => { try { return JSON.parse(localStorage.getItem(KB_LS) || '{}'); } catch (e) { return {}; } })();
const kbSave = () => { try { const now = Date.now(); for (const [k, v] of Object.entries(kbCache)) if (now - v.t > 30 * 864e5) delete kbCache[k]; localStorage.setItem(KB_LS, JSON.stringify(kbCache)); } catch (e) { } };
const cmK = s => (s || '').toLowerCase().replace(/[^0-9a-z가-힣ぁ-んァ-ン一-龥]/g, '');
const COMIC_PUB = /대원씨아이|서울미디어코믹스|학산문화사|삼양|시공사|AK커뮤니케이션즈|애니북스|북박스|미우|문학동네|길찾기|에이케이|하이브|디앤씨|대원|코믹|comic/i;
const NOVEL_HINT = /노벨|노블|소설|novel|L노벨|J노블|S노벨|NT노벨|라이트/i;
async function kakaoBook(cands) {
  const key = cands.map(cmK).join('|');
  const hit = kbCache[key]; if (hit && (hit.v || Date.now() - hit.t < 7 * 864e5)) return hit.v;
  let best = null;
  for (const q of cands) {
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 8000);
    let r; try { r = await fetch(`https://dapi.kakao.com/v3/search/book?target=title&size=20&query=${encodeURIComponent(q)}`, { headers: { Authorization: 'KakaoAK ' + settings.kakao }, signal: ac.signal }); } catch (e) { return undefined; } finally { clearTimeout(tm); } // 늦으면 이번엔 건너뜀 (저장 안 함)
    if (r.status === 401 || r.status === 403) throw new Error('카카오 REST 키가 맞지 않아요 (설정 ⚙)');
    if (r.status === 429) throw new Error('카카오 책 검색이 잠시 막혔어요 (너무 많이 부름)');
    if (!r.ok) return undefined;
    const k = cmK(q);
    const docs = ((await r.json()).documents || []).map(d => {
      // 끝의 권 번호만 뗌 ("제 3권"의 '제'는 띄어 쓴 경우만 — "우주형제 1"이 "우주형"이 되지 않게)
      const base = d.title.replace(/\([^)]*\)/g, ' ').replace(/\s+(?:제\s*)?\d+(?:\.\d+)?\s*(?:권|부)?\s*$/, '').replace(/\s+(?:[상중하]권?|완결|세트|SET)\s*$/i, '').trim();
      const bk = cmK(base);
      const ok = bk.length >= 2 && (bk === k || (k.length >= 4 && bk.length >= 4 && (bk.startsWith(k) || k.startsWith(bk))));
      if (!ok || !d.thumbnail) return null;
      const novel = NOVEL_HINT.test(d.title + ' ' + d.publisher), comic = COMIC_PUB.test(d.publisher) || /코믹|만화/.test(d.title);
      const one = /(?:^|\D)0*1\s*(?:권)?\s*(?:\)|$)/.test(d.title.replace(/\s+$/, ''));
      return { d, sc: (comic ? 3 : 0) - (novel ? 5 : 0) + (one ? 1 : 0) + (bk === k ? 1 : 0) };
    }).filter(Boolean).sort((a, b) => b.sc - a.sc);
    if (docs.length && docs[0].sc > -3) {
      const d = docs[0].d, f = (d.thumbnail.match(/fname=([^&]+)/) || [])[1];
      const big = f ? decodeURIComponent(f).replace(/^http:/, 'https:') : d.thumbnail;
      best = { title: d.title.replace(/\s*\d+\s*(?:권)?\s*$/, '').trim(), img: d.thumbnail, big, pub: d.publisher || '', auth: (d.authors || []).join(', '), isbn: (d.isbn || '').split(' ').pop(), url: d.url || '' };
      break;
    }
  }
  kbCache[key] = { t: Date.now(), v: best };
  return best;
}
async function comicSite(site, mode = '') {
  if (!settings.kakao) throw new Error('설정(⚙)에서 카카오 REST API 키를 넣으면 표지가 있는 단행본만 골라 보여 드려요');
  const k = 'comic:' + site + (mode === 'best' ? 'Best' : ''), name = site === 'ondisk' ? '온디스크' : '빅파일', G = { 코메디: '코미디', '액션/공포': '액션', '드라마/순정': '로맨스' };
  const d = await fnCall('comics&site=' + site + (mode ? '&mode=' + mode : ''));
  const list = d.list || [], out = new Array(list.length).fill(null);
  const cards = () => list.map((x, n) => [x, out[n]]).filter(([, b]) => b).slice(0, 40).map(([x, b], n) => ({
    src: 'cm', type: 'comic', id: site + (b.isbn || n), title: x.title, year: '', img: b.big || b.img, big: b.big || b.img, genres: G[x.genre] ? [G[x.genre]] : [], kb: b,
    vols: x.vols || '', end: !!x.end, where: [], poster: true, rank: String(n + 1),
    overview: [mode === 'best' ? '' : `${name} ${x.rank}위`, b.pub, x.vols, x.end ? '완결' : '', x.cmt ? `댓글 ${x.cmt}` : ''].filter(Boolean).join(' · '),
  }));
  let i = 0, done = 0, err = null, last = 0;
  const show = force => { // 찾는 대로 바로 보여 줌
    if (!dData) return; cmProg[k] = done < list.length ? `표지 찾는 중 ${done}/${list.length}` : '';
    if (!force && Date.now() - last < 700) return; last = Date.now();
    const c = cards(); if (c.length) { dData.L[k] = c; dData.errs[k] = ''; }
    if (dSec === k && !$('#discover').hidden) renderDiscover();
  };
  const work = async () => { while (i < list.length && !err) { const n = i++; try { out[n] = await kakaoBook(list[n].cands || [list[n].title]); } catch (e) { err = e; } done++; show(); } };
  show(true);
  await Promise.all([work(), work(), work(), work()]);
  kbSave(); cmProg[k] = '';
  if (err && !out.some(Boolean)) throw err;
  if (err) toast(err.message);
  return cards();
}
const cmProg = {};
const SECS = [
  { k: 'nf', g: 'tv', b: '넷플릭스 Top 10', t: '넷플릭스 한국 Top 10', s: '넷플릭스 공식 주간 순위' },
  { k: 'kdrama', g: 'tv', b: '한국 시리즈·예능', t: '한국 시리즈·예능 인기', s: '최근 2년 한국 작품 인기순' },
  { k: 'kmovie', g: 'tv', b: '한국 영화', t: '한국 영화 인기', s: '최근 2년 한국 영화 인기순' },
  { k: 'taste', g: 'tv', b: '내 취향', t: '내 취향 · 지금 국내에서 뜨는 것 중', s: '키노라이츠 통합·OTT별·박스오피스 순위에서 내 목록 장르와 맞는 순' },
  { k: 'trend', g: 'tv', b: '전 세계 화제', t: '이번 주 전 세계 화제', s: 'TMDB 트렌딩' },
  { k: 'krtv', g: 'tv', b: 'OTT 시리즈', t: '국내 OTT 시리즈 인기', s: '국내 OTT에서 볼 수 있는 것 중 전 세계 인기순' },
  { k: 'krmovie', g: 'tv', b: 'OTT 영화', t: '국내 OTT 영화 인기', s: '국내 OTT에서 볼 수 있는 것 중 전 세계 인기순' },
  { k: 'comic:ondiskBest', g: 'comic', b: '완결 명작', t: '완결 명작 · 온디스크에 있는 것', s: 'AniList 평점 75점 이상 완결 일본 만화 중 온디스크에 단행본이 올라와 있는 것 · 평점순 · 하루 한 번 갱신' },
  { k: 'comic:ondisk', g: 'comic', b: '온디스크', t: '온디스크 만화 인기', s: '3일 인기순 · 단행본만 · 19금 제외 · 표지는 카카오 책 검색' },
  { k: 'comic:bigfile', g: 'comic', b: '빅파일', t: '빅파일 만화 인기', s: '주간 TOP100 · 단행본만 · 19금 제외 · 표지는 카카오 책 검색' },
  { k: 'gpHot', g: 'game', b: '게임패스 인기작', t: '게임패스로 바로 할 수 있는 인기작', s: '스팀·RAWG 인기 순위 중 게임패스에 있는 것' },
  { k: 'steamTop', g: 'game', b: '스팀 최다 플레이', t: '스팀 최다 플레이', s: '지금 동시접속자 순' },
  { k: 'steamSell', g: 'game', b: '스팀 최고 판매', t: '스팀 최고 판매', s: '스팀 한국 스토어 기준' },
  { k: 'tasteG', g: 'game', b: '내 취향', t: '내 게임과 비슷한 게임', s: '담아둔 게임의 장르 기준 · 평점 75+' },
  { k: 'games', g: 'game', b: '요즘 뜨는 게임', t: '요즘 뜨는 게임', s: 'RAWG · 최근 6개월 출시작 중 많이 담긴 순' },
  { k: 'gp', g: 'game', b: '게임패스 신작', t: '게임패스 최근 출시작', s: '지금 한국 게임패스에 있는 게임 중 최신순' },
];
// 서비스별 카테고리: 구독 중인 OTT마다 "○○에서 인기" (한국 작품 가중치)
async function loadOtt(key, mode = 'new') {
  await loadProviders();
  const ids = [...(provIds[key] || [])].join('|');
  if (!ids) throw new Error(`TMDB 한국 데이터에 ${OTTK[key].name} 정보가 없어요`);
  // 최신: 시리즈는 최근 6개월 안에 회차가 나온 것, 영화는 최근 18개월 안에 공개된 것
  const base = `language=ko-KR&watch_region=KR&with_watch_providers=${ids}&with_watch_monetization_types=flatrate|ads|free&sort_by=popularity.desc`;
  const tvQ = mode === 'new' ? `${base}&air_date.gte=${ymdOff(6)}` : base, mvQ = mode === 'new' ? `${base}&primary_release_date.gte=${ymdOff(18)}` : base;
  const [tvKo, mvKo, tvAll, mvAll] = await Promise.all([
    tmdb(`/discover/tv?${tvQ}&with_original_language=ko`), tmdb(`/discover/movie?${mvQ}&with_original_language=ko`),
    tmdb(`/discover/tv?${tvQ}`), tmdb(`/discover/movie?${mvQ}`),
  ]);
  const pick = (a, b, n) => { // 시리즈·영화를 인기순으로 섞어서 n개
    const r = [...(a.results || []).map(x => [x, 'tv']), ...(b.results || []).map(x => [x, 'movie'])];
    return r.sort((x, y) => (y[0].popularity || 0) - (x[0].popularity || 0)).slice(0, n);
  };
  const ko = pick(tvKo, mvKo, 16);
  const seen = new Set(ko.map(([x, t]) => t + x.id));
  const other = pick(tvAll, mvAll, 40).filter(([x, t]) => x.original_language !== 'ko' && !seen.has(t + x.id)).slice(0, 24 - ko.length >= 8 ? 24 - ko.length : 8);
  return withWhere([...ko, ...other].map(([x, t]) => tmdbItem(x, t)));
}
// 키노라이츠 랭킹: 함수가 순위·한글 제목만 넘겨주고, 표지·볼 곳은 TMDB에서 맞춰 붙임
const KINO_SLUG = { netflix: 'netflix', disney: 'disneyplus', coupang: 'coupangplay', tving: 'tving', wavve: 'wavve', watcha: 'watcha' };
// 키노라이츠 순위에는 시리즈/영화 구분이 같이 옴 → TMDB에서도 그 종류로만 찾음 (구분이 없으면 둘 다 찾아봄).
// "굿파트너 2", "○○ 시즌2"처럼 시즌 번호가 붙은 제목은 번호를 뗀 제목으로도 찾음.
// 키노라이츠 제목 → TMDB 작품: 브라우저에 저장해 두고 다시 찾지 않음 (찾은 건 7일, 못 찾은 건 1일)
const mkCache = (() => { try { return JSON.parse(localStorage.getItem('jjam-mk2') || '{}'); } catch (e) { return {}; } })();
let mkSave = 0;
function mkPut(k, x) {
  mkCache[k] = { t: Date.now(), x: x && { id: x.id, media_type: x.media_type, title: x.title, name: x.name, release_date: x.release_date, first_air_date: x.first_air_date, poster_path: x.poster_path, overview: (x.overview || '').slice(0, 300), genre_ids: x.genre_ids, original_language: x.original_language } };
  clearTimeout(mkSave); mkSave = setTimeout(() => { try { const keep = Object.entries(mkCache).filter(([, v]) => Date.now() - v.t < 7 * 864e5).slice(-1500); localStorage.setItem('jjam-mk2', JSON.stringify(Object.fromEntries(keep))); } catch (e) { } }, 500);
}
async function matchKo(title, type) {
  const ck = (type ? type + ':' : '') + norm(title), hit = mkCache[ck];
  if (hit && Date.now() - hit.t < (hit.x ? 7 : 1) * 864e5) return hit.x;
  const m = await matchKo0(title, type); mkPut(ck, m); return m;
}
async function matchKo0(title, type) {
  const variants = [title];
  const stripped = title.replace(/\s*(?:시즌\s*\d+|season\s*\d+|\d+기|:?\s*파트\s*\d+|part\s*\d+|\d+)\s*$/i, '').trim();
  if (stripped && stripped !== title) variants.push(stripped);
  let best = null, bs = -1;
  for (const v of variants) {
    const r = type ? ((await tmdb(`/search/${type}?query=${encodeURIComponent(v)}&language=ko-KR`)).results || []).map(x => ({ ...x, media_type: type }))
      : (await tmdb(`/search/multi?query=${encodeURIComponent(v)}&language=ko-KR`)).results || [];
    for (const x of r.slice(0, 10)) {
      if (x.media_type !== 'tv' && x.media_type !== 'movie') continue;
      const sc = similar(x.name || x.title, v) * 100 + (x.original_language === 'ko' ? 8 : 0) + Math.min(5, (x.popularity || 0) / 20) + (v === title ? 2 : 0);
      if (sc > bs) { bs = sc; best = x; }
    }
    if (bs >= 100) break;
  }
  return bs >= 45 ? best : null; // 너무 다른 작품은 붙이지 않음
}
async function loadKino(ch, ottKey) {
  const d = await fnCall('kino&ch=' + ch), out = [];
  await Promise.all(d.items.map(async x => {
    let it;
    let err = false;
    const kt = d.typed && (x.type === 'movie' || x.type === 'tv') ? x.type : null; // 키노라이츠 작품 페이지에서 받아 온 종류 (예전 함수면 null)
    try { const m = await matchKo(x.title, kt); if (m) it = tmdbItem(m, m.media_type); } catch (e) { err = true; }
    it ||= { matchErr: err, src: 'kino', type: kt || 'tv', kindUnknown: !kt, id: x.kinoId, title: x.title, year: '', img: '', big: '', overview: '', desc: '', genre_ids: [], where: [] };
    it.title = x.title; // 키노라이츠 한글 제목 그대로
    it.rank = `${x.rank}위`; it.order = x.rank;
    const mv = x.isNew ? 'NEW' : x.delta > 0 ? `▲${x.delta}` : x.delta < 0 ? `▼${-x.delta}` : '';
    it.overview = `키노라이츠 ${x.rank}위${mv ? ' · ' + mv : ''} · ` + (it.overview || '');
    out.push(it);
  }));
  out.sort((a, b) => a.order - b.order);
  const byTitle = new Map(d.items.map(x => [norm(x.title), x.kinoId]));
  // 키노라이츠 작품 페이지의 '보러가기'(가장 정확)는 저장된 것만 먼저 쓰고, 나머지는 목록을 띄운 뒤 채움
  const kt = kinoTitleCached(d.items.map(x => x.kinoId));
  const [, seen] = await Promise.all([withWhere(out.filter(i => i.src === 'tmdb' && !kt[byTitle.get(norm(i.title))])), kinoWhere()]);
  // 정보가 하나도 없으면(보러가기 비어 있음) TMDB·순위 대조 결과를 그대로 둠
  const applyKt = (i, k) => {
    if (k.img && !safeUrl(i.img)) { i.img = k.img; i.big = k.img; }
    i.soon = k.soon || [];
    if (!k.k.length && !k.rent) return false;
    i.where = [...k.k]; if (!i.where.length) i.where = ['rent']; i.kinoId = byTitle.get(norm(i.title)); kinoAvail.set(norm(i.title), i.where); return true;
  };
  const missing = d.items.map(x => x.kinoId).filter(id => !kt[id]);
  if (missing.length) kinoTitleWhere(missing).then(more => {
    let n = 0; for (const i of out) { const k = more[byTitle.get(norm(i.title))]; if (k) { applyKt(i, k); n++; } }
    if (n) { const key = Object.keys(dData?.L || {}).find(x => dData.L[x] === out); if (key) try { localStorage.setItem(SEC_LS + key, JSON.stringify({ t: Date.now(), v: out })); } catch (e) { } renderDiscover(); }
  });
  for (const i of out) {
    const k = kt[byTitle.get(norm(i.title))];
    if (k && applyKt(i, k)) { if (ottKey && !i.where.includes(ottKey)) i.where.unshift(ottKey); continue; }
    // TMDB(저스트워치)에 아직 없는 신작은 키노라이츠 OTT별 순위에 올라 있는지로 보충
    const extra = seen.get(norm(i.title)) || [];
    if (ottKey) extra.unshift(ottKey);
    for (const k of extra) if (!i.where.includes(k)) i.where.push(k);
    i.where = i.where.filter(k => k !== 'rent' || i.where.length === 1);
  }
  return out;
}
// 키노라이츠 작품별 볼 수 있는 곳 (브라우저에 하루 저장, 함수가 아직 옛 버전이면 조용히 건너뜀)
const kinoAvail = new Map(); // 제목 → 볼 수 있는 곳 (다른 목록 카드에도 보충)
let ktOff = false;
function kinoTitleCached(ids) {
  let c = {}; try { c = JSON.parse(localStorage.getItem('jjam-kt2') || '{}'); } catch (e) { }
  const out = {}; for (const id of ids) { const h = c[id]; if (h && Date.now() - h.t < 864e5) out[id] = h; } return out;
}
async function kinoTitleWhere(ids) {
  if (ktOff) return {};
  let c = {}; try { c = JSON.parse(localStorage.getItem('jjam-kt2') || '{}'); } catch (e) { }
  const out = {}, need = [];
  for (const id of ids) { const h = c[id]; if (h && Date.now() - h.t < 864e5) out[id] = h; else need.push(id); }
  for (let i = 0; i < need.length; i += 40) {
    try {
      const r = await fnCallRaw('kinotitle&ids=' + need.slice(i, i + 40).join(','));
      if (!r || r.error || r.pc || r.console) { ktOff = true; break; } // 함수가 옛 버전(kinotitle 없음)
      for (const [id, v] of Object.entries(r)) { out[id] = c[id] = { t: Date.now(), k: v.k || [], rent: !!v.rent, soon: v.soon || [], img: v.img || '' }; }
    } catch (e) { break; }
  }
  try { localStorage.setItem('jjam-kt2', JSON.stringify(Object.fromEntries(Object.entries(c).filter(([, v]) => Date.now() - v.t < 864e5)))); } catch (e) { }
  return out;
}
// 키노라이츠 OTT별·박스오피스 순위를 모아 "제목 → 볼 수 있는 곳" 지도 만들기 (6시간 캐시)
let kwP = null, kwAt = 0;
function kinoWhere() {
  if (kwP && Date.now() - kwAt < 6 * 3600e3) return kwP;
  kwAt = Date.now();
  return kwP = Promise.all([...Object.entries(KINO_SLUG), ['theater', 'boxoffice']].map(async ([k, slug]) => {
    try { return [k, (await fnCall('kino&ch=' + slug)).items.map(x => norm(x.title))]; } catch (e) { return [k, []]; }
  })).then(rows => {
    const m = new Map();
    for (const [k, titles] of rows) for (const t of titles) { if (!m.has(t)) m.set(t, []); m.get(t).push(k); }
    return m;
  });
}

// 2단 구조: 출처(그룹) → 세부 기준
const groups = () => {
  const ott = subs().filter(k => OTTK[k] && !OTTK[k].game).map(k => ({
    id: k, g: 'tv', b: OTTK[k].name,
    items: [...(KINO_SLUG[k] ? [{ k: `kino:${KINO_SLUG[k]}:${k}`, b: '키노라이츠 순위' }] : []), ...(k === 'netflix' ? [{ k: 'nf', b: '공식 Top 10' }] : []), { k: `ott:${k}:new`, b: '최신작' }, { k: `ott:${k}:all`, b: '전체 인기' }]
  }));
  return [...ott,
    { id: 'korea', g: 'tv', b: '한국 전체', items: [{ k: 'kino:kino:', b: '통합 순위' }, { k: 'kino:boxoffice:', b: '박스오피스' }, ...(subs().includes('netflix') ? [] : [{ k: 'nf', b: '넷플릭스 Top 10' }]), { k: 'kdrama', b: '한국 시리즈·예능' }, { k: 'kmovie', b: '한국 영화' }] },
    { id: 'taste', g: 'tv', b: '내 취향', items: [{ k: 'taste', b: '지금 뜨는 것 중' }] },
    { id: 'gpg', g: 'game', b: '게임패스', items: [{ k: 'gpHot', b: '인기작' }, { k: 'gp', b: '최근 출시' }] },
    { id: 'steam', g: 'game', b: '스팀', items: [{ k: 'steamTop', b: '최다 플레이' }, { k: 'steamSell', b: '최고 판매' }] },
    { id: 'apk', g: 'game', b: `모바일 게임${apkNewCount() ? ` <i class="nb">${apkNewCount()}</i>` : ''}`, items: [{ k: 'apk:fit', b: '나한테 맞는 것' }, { k: 'apk:all', b: '전체' }, { k: 'apk:hidden', b: '숨긴 것' }] },
    { id: 'rawg', g: 'game', b: '요즘 뜨는 게임', items: [{ k: 'games', b: '최근 6개월' }] },
    { id: 'tasteG', g: 'game', b: '내 취향', items: [{ k: 'tasteG', b: '비슷한 게임' }] },
    { id: 'cmOndisk', g: 'comic', b: '온디스크', items: [{ k: 'comic:ondiskBest', b: '완결 명작' }, { k: 'comic:ondisk', b: '3일 인기' }] },
    { id: 'cmBigfile', g: 'comic', b: '빅파일', items: [{ k: 'comic:bigfile', b: '주간 TOP100' }] },
  ];
};
const secInfo = k => {
  const km = k.match(/^kino:(\w+):(\w*)$/);
  if (km) return { k, t: km[1] === 'kino' ? '키노라이츠 통합 순위' : km[1] === 'boxoffice' ? '키노라이츠 박스오피스' : `${OTTK[km[2]]?.name || ''} 키노라이츠 순위`, s: '국내 OTT·극장 통합 랭킹 · 랭킹 출처 키노라이츠' };
  const m = k.match(/^ott:(\w+):(new|all)$/);
  if (m) return { k, t: `${OTTK[m[1]].name} ${m[2] === 'new' ? '최신작' : '전체 인기'}`, s: m[2] === 'new' ? '최근 6개월 방영 시리즈 · 최근 1년 반 영화 · 한국 작품 먼저' : '인기순 · 한국 작품 먼저' };
  return SECS.find(x => x.k === k);
};
const groupOf = k => groups().find(g => g.items.some(i => i.k === k));
let lastSub = (() => { try { return JSON.parse(localStorage.getItem('jjam-dsub') || '{}'); } catch (e) { return {}; } })();
const norm = s => (s || '').toLowerCase().replace(/[\s:：·\-–—'’!?.,]/g, '');
/* ---------- 왓챠피디아 별점 백업: 목록엔 넣지 않고 "본 작품" 표시에만 씀 ---------- */
let watcha = null, wIdx = null; // watcha: [[제목, 연도, 별점, 종류]]
const baseT = t => norm(t).replace(/(시즌\d+|season\d+|\d+기|파트\d+|part\d+|\d+)$/i, '');
// seenX: 추천 카드의 W로 "봤음" 표시한 작품 ([제목, 연도, 별점, 't'|'m', 왓챠 id]) — 왓챠 백업과 같이 씀, 내 목록에는 안 넣음
let seenX = [];
function buildWIdx() {
  wIdx = { ex: new Map(), base: new Map() };
  // 왓챠 백업을 먼저 넣고, W로 남긴 기록은 별점만 덮어씀 (왓챠 작품 번호는 지키기)
  const put = (m, k, v, over) => { if (!k) return; const o = m.get(k); if (!o) m.set(k, v); else if (over) m.set(k, { ...o, r: v.r || o.r, id: o.id || v.id }); };
  for (const [t, y, r, , id] of watcha || []) { put(wIdx.ex, norm(t), { r, y, id }); put(wIdx.base, baseT(t), { r, y, id }); }
  for (const [t, y, r, , id] of seenX) { put(wIdx.ex, norm(t), { r, y, id }, true); put(wIdx.base, baseT(t), { r, y, id }, true); }
}
// exact: 같은 작품, 아니면 이전 시즌·같은 시리즈를 본 것
function seenOf(title) {
  if ((watcha?.length || seenX.length) && !wIdx) buildWIdx();
  const n = norm(title), mine = [...items.values()].find(i => i.type === 'tv' && i.status === 'done' && norm(i.title) === n);
  if (mine) return { r: mine.rating || 0, exact: true, mine: true, id: wIdx?.ex.get(n)?.id || wIdx?.base.get(baseT(title))?.id };
  if (!watcha?.length && !seenX.length) return null; if (!wIdx) buildWIdx();
  const e = wIdx.ex.get(norm(title)); if (e) return { ...e, exact: true };
  const b = wIdx.base.get(baseT(title)); return b ? { ...b, exact: false, part: baseT(title) === norm(title) } : null;
}
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
function readWatcha(text) {
  const rows = parseCSV(text); if (rows.length < 2) throw new Error('CSV에 내용이 없어요');
  const h = rows[0].map(x => x.trim().toLowerCase()), col = (...ns) => h.findIndex(x => ns.includes(x));
  const ti = col('title', '제목'), yi = col('year', '연도'), ri = col('rating', '별점', '평점'), ty = col('type', '종류');
  const si = col('status', '상태'), ii = col('id'); // '보고싶어요'는 본 게 아니라서 뺌
  if (ti < 0) throw new Error('제목(Title) 칸을 찾지 못했어요');
  return rows.slice(1).filter(r => si < 0 || !/보고\s*싶/.test(r[si] || '')).map(r => [r[ti]?.trim(), r[yi]?.trim() || '', parseFloat(r[ri]) || 0, (r[ty] || '').trim().toLowerCase().startsWith('tv') ? 't' : 'm', ii >= 0 ? (r[ii] || '').trim() : '']).filter(r => r[0]);
}
const inMine = t => [...items.values()].some(i => norm(i.title) === norm(t));
/* 만화책은 이름이 조금 달라도 같은 작품으로: 띄어쓰기·괄호·판본 이름(완전판·애장판…)·끝 권수를 빼고 비교,
   한쪽이 다른 쪽을 포함하거나 글자 구성이 거의 같으면 같다고 봄. 내 만화책은 목록 제목 + 폰 파일·폴더 이름까지 */
const ckey = s => (s || '').toLowerCase()
  .replace(/[\[(【〈<][^\])】〉>]*[\])】〉>]/g, ' ')
  .replace(/완전판|애장판|신장판|복각판|개정판|소장판|소장본|풀\s*컬러|컬러판?|e\s*북본?|고화질|고화소장|소장|완결|미완|단행본|만화책|코믹스?|합본|특별판|한정판|디럭스\s*에디션/g, ' ')
  .replace(/(?:제?\s*\d+\s*(?:권|화|부)?\s*(?:[-~]\s*\d+\s*(?:권|화)?)?|\d+기|part\s*\d+|vol\.?\s*\d+)\s*$/i, '')
  .replace(/[^0-9a-z가-힣ぁ-んァ-ン一-龥]/g, '');
function bigramSim(a, b) {
  if (a.length < 2 || b.length < 2) return 0;
  const g = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const x = s.slice(i, i + 2); m.set(x, (m.get(x) || 0) + 1); } return m; };
  const A = g(a), B = g(b); let hit = 0;
  for (const [x, n] of A) hit += Math.min(n, B.get(x) || 0);
  return 2 * hit / (a.length + b.length - 2);
}
const ckSame = (a, b, deep = true) => {
  if (!a || !b) return false;
  if (a === b) return true;
  // "SLAM DUNK 슬램덩크"처럼 영어가 섞였으면 한글 부분만으로도 비교
  if (deep && /[가-힣]/.test(a) && /[가-힣]/.test(b) && /[a-z]/.test(a + b)) { const ka = a.replace(/[a-z]/g, ''), kb = b.replace(/[a-z]/g, ''); if (ka.length >= 2 && kb.length >= 2 && ckSame(ka, kb, false)) return true; }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  if (s.length >= 3 && l.includes(s) && s.length / l.length >= 0.45) return true;
  return s.length >= 4 && bigramSim(a, b) >= 0.78;
};
const comicNames = i => [i.title, i.origTitle, ...(filesOf(i).slice(0, 3).map(f => comicSeries({ name: f.split('/').pop(), dir: f.split('/').slice(0, -1).join('/') }))), dirOf(i).split('/').pop()].filter(Boolean);
function mineOf(it) {
  const n = norm(it.title), exact = [...items.values()].find(i => norm(i.title) === n);
  if (exact || it.type !== 'comic') return exact || null;
  const keys = [...new Set([it.title, it.kb?.title].filter(Boolean).map(ckey))].filter(x => x.length >= 2);
  return [...items.values()].find(i => i.type === 'comic' && comicNames(i).some(nm => { const k = ckey(nm); return keys.some(x => ckSame(x, k)); })) || null;
}
const avail = it => it.type === 'comic' || (it.type === 'game' && !gp) || it.where.some(k => subs().includes(k));
function renderSubs() {
  $('#subs').innerHTML = OTT.map(o => `<button type="button" class="sub" style="--c:${o.c}" data-sub="${o.k}" aria-pressed="${subs().includes(o.k)}"><i></i>${o.name}</button>`).join('');
  // 내가 켠 서비스인데 TMDB(JustWatch) 한국 데이터에 없으면 알려주기
  const miss = provNames.length ? OTT.filter(o => !o.game && subs().includes(o.k) && !provFound.has(o.k)) : [];
  $('#subsNote').hidden = !miss.length;
  if (miss.length) $('#subsNote').innerHTML = `${miss.map(o => esc(o.name)).join(', ')}: TMDB 한국 데이터에서 찾지 못해서 "어디서 볼 수 있나"에 표시되지 않아요. <details><summary>TMDB가 아는 한국 서비스 ${provNames.length}개 보기</summary>${provNames.map(esc).join(', ')}</details>`;
}
// TMDB 목록(한국 드라마·영화, OTT 최신작 등)을 볼 때 키노라이츠 순위들을 뒤에서 불러와 '볼 수 있는 곳'을 보충
let kinoWarm = null;
function warmKino() {
  if (kinoWarm) return; const keys = ['kino:kino:', 'kino:boxoffice:', ...Object.entries(KINO_SLUG).map(([k, slug]) => `kino:${slug}:${k}`)];
  kinoWarm = new Promise(r => setTimeout(r, 2500)).then(() => Promise.all(keys.map(k => loadSec(k).catch(() => [])))).then(() => renderDiscover());
}
function applyKino(it) {
  if (it.type === 'game' || it.src === 'kino' || it.kinoId) return;
  const k = kinoAvail.get(norm(it.title)); if (!k) return;
  it.where = [...new Set([...it.where.filter(x => x !== 'rent'), ...k])]; if (!it.where.length && k.includes('rent')) it.where = ['rent'];
}
function dcard(it, n) {
  const cm = it.type === 'comic';
  if (!cm) applyKino(it);
  const hadIn = mineOf(it), on = avail(it), had = !!hadIn, seen = it.type !== 'game' && !cm && seenOf(it.title);
  const soonChips = (it.soon || []).filter(x => OTTK[x.k]).map(x => { const d = new Date(x.d + 'T00:00:00'); return `<span class="soon" style="--c:${OTTK[x.k].c}">${OTTK[x.k].name} ${d.getMonth() + 1}/${d.getDate()} 공개</span>`; }).join('');
  const where = cm || (it.type === 'game' && !gp) ? '' : `<div class="where">${soonChips}${it.where.length || soonChips ? it.where.map(k => k === 'rent' ? '<span>대여·구매만</span>' : k === 'theater' ? '<span class="on" style="--c:#7a5af8">극장 상영 중</span>' : !OTTK[k] ? '' : `<span class="${subs().includes(k) ? 'on' : ''}" style="--c:${OTTK[k].c}">${OTTK[k].name}</span>`).join('') : (it.type === 'game' ? '<span>게임패스 없음</span>' : '<span>국내 스트리밍 없음</span>')}</div>`;
  return `<div class="dcard ${on ? '' : 'off'} ${seen?.exact ? 'seen' : ''} ${it.type === 'game' && !it.poster ? 'wide' : ''}">
    <div class="dimg ${safeUrl(it.img) ? '' : 'noimg'}" style="${safeUrl(it.img) ? `background-image:url('${safeUrl(it.img)}')${safeUrl(it.img2) ? `,url('${safeUrl(it.img2)}')` : ''}` : ''}" data-ph="${esc((it.title || '').slice(0, 14))}"><span class="drank">${esc(it.rank || n)}</span>${seen ? `<span class="dseen">${seen.exact ? '봤음' : seen.part ? '일부 시즌 봤음' : '이전 시즌 봤음'}${seen.r ? ' ★' + seen.r : ''}</span>` : ''}
      ${had ? `<button type="button" class="dadd" disabled title="${esc(hadIn.title || '')}">${hadIn?.list === 'together' ? '같이 봄 ✓' : '내 목록 ✓'}</button>` : `<span class="dadd2"><button type="button" class="dadd" data-dadd="${esc(it.src + ':' + it.type + ':' + it.id)}" data-dlist="mine">+ 내 목록</button>${it.type !== 'game' && !cm ? `<button type="button" class="dadd tog" data-dadd="${esc(it.src + ':' + it.type + ':' + it.id)}" data-dlist="together">+ 같이</button>` : ''}</span>`}</div>
    <div class="dtitle">${esc(it.title)}<a class="dgo" href="https://www.google.com/search?q=${encodeURIComponent(it.title + ' ' + (it.year || '') + (cm ? ' 만화' : it.type === 'game' ? ' 게임' : it.type === 'movie' ? ' 영화' : ' 드라마'))}" target="_blank" rel="noopener" title="구글에서 찾아보기" aria-label="구글에서 찾아보기">G</a>${it.type !== 'game' && !cm ? `<button type="button" class="dgo dw" data-dw="${esc(it.src + ':' + it.type + ':' + it.id)}" title="봤어요 · 별점 남기기" aria-label="봤어요 · 별점 남기기">W</button>` : ''}</div>
    <div class="dsub">${[it.year, it.kindUnknown ? '' : { tv: '시리즈', movie: '영화', game: '게임', comic: it.country === 'KR' ? '웹툰' : '만화책' }[it.type]].filter(Boolean).join(' · ')}</div>
    ${where}${it.overview ? `<div class="dover">${esc(it.overview)}</div>` : ''}
  </div>`;
}
let dSec = (() => { try { return localStorage.getItem('jjam-dsec') || 'nf'; } catch (e) { return 'nf'; } })();
const secP = {}; // 섹션별 불러오기 (한 번만, 6시간 유지)
const SEC_LS = 'jjam-sec3:';
try { Object.keys(localStorage).filter(k => /^jjam-sec2?:/.test(k)).forEach(k => localStorage.removeItem(k)); } catch (e) { }
const SEC_FRESH = 30 * 6e4, SEC_KEEP = 24 * 36e5; // 30분 지나면 뒤에서 새로 받음, 하루 넘은 건 버림
const secAt = {}; // 섹션별 받은 시각
const agoMin = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`; };
function loadSec(k, force) {
  if (k.startsWith('apk:')) return loadApk();
  if (!force && secP[k] && (secP[k].live || Date.now() - secP[k].t < SEC_FRESH)) return secP[k].p;
  // 받아 둔 목록이 있으면 먼저 바로 보여 주고, 30분이 지났으면 뒤에서 새로 받아 바꿔 끼움
  let stale = null;
  if (!force) {
    if (dData.L[k]?.length && secAt[k]) stale = { t: secAt[k], v: dData.L[k] };
    else try { const c = JSON.parse(localStorage.getItem(SEC_LS + k) || 'null'); if (c && Date.now() - c.t < SEC_KEEP && c.v?.length) stale = c; } catch (e) { }
  }
  if (stale) {
    dData.L[k] = stale.v; dData.errs[k] = ''; secAt[k] = stale.t;
    for (const it of stale.v) if (it.src === 'kino' || it.kinoId) kinoAvail.set(norm(it.title), it.where);
    if (Date.now() - stale.t < SEC_FRESH) { secP[k] = { t: stale.t, p: Promise.resolve(stale.v) }; if (k === dSec) setTimeout(renderDiscover, 0); return secP[k].p; }
    if (k === dSec) setTimeout(renderDiscover, 0);
  }
  dData.pending.add(k);
  const om = k.match(/^ott:(\w+):(new|all)$/), km = k.match(/^kino:(\w+):(\w*)$/);
  const fn = LOADERS[k] || (om ? () => loadOtt(om[1], om[2]) : km ? () => loadKino(km[1], km[2] || null) : null);
  if (!fn) return Promise.reject(new Error('unknown'));
  if (force || stale) for (const m in fnMemo) if (/^(kino|netflix|comics|steam)/.test(m)) delete fnMemo[m];
  const p = fn().then(v => {
    if (secP[k]) secP[k].live = false;
    if (!dData) return v;
    if (stale && !v.length) return stale.v; // 새로 받은 게 비었으면 있던 것 유지
    dData.L[k] = v; dData.errs[k] = ''; secAt[k] = Date.now();
    if (!v.some(i => i.matchErr)) try { localStorage.setItem(SEC_LS + k, JSON.stringify({ t: Date.now(), v })); } catch (e) { }
    return v;
  })
    .catch(e => { delete secP[k]; if (dData && !stale) { dData.L[k] = []; dData.errs[k] = e.message; } if (stale) return stale.v; throw e; })
    .finally(() => { if (!dData) return; dData.pending.delete(k); markGP(); if (k === dSec || k === 'gp') renderDiscover(); });
  secP[k] = { t: Date.now(), p: stale ? Promise.resolve(stale.v) : p, live: true };
  return stale ? Promise.resolve(stale.v) : p;
}
function renderTabs() {
  const cur = groupOf(dSec);
  const row = (g, label) => `<div class="grp"><b>${label}</b>${groups().filter(x => x.g === g).map(x => `<button type="button" class="dtab" role="tab" data-grp="${x.id}" aria-selected="${x === cur || x.id === cur?.id}">${x.b}</button>`).join('')}</div>`;
  const subRow = cur && cur.items.length > 1 ? `<div class="grp sub"><b>${esc(cur.b)}</b>${cur.items.map(i => `<button type="button" class="dtab s" data-sec="${i.k}" aria-selected="${i.k === dSec}">${i.b}</button>`).join('')}</div>` : '';
  $('#dTabs').innerHTML = row('tv', '영상') + row('game', '게임') + row('comic', '만화') + subRow;
}
function renderDiscover() {
  renderSubs(); renderTabs();
  if (!groupOf(dSec)) { dSec = groups()[0].items[0].k; loadSec(dSec).catch(() => { }); }
  $('.dfilters').hidden = dSec.startsWith('apk:') || groupOf(dSec)?.g === 'comic';
  if (dSec.startsWith('apk:')) return renderApk();
  const sec = secInfo(dSec);
  if (!dData || !dData.L[sec.k] && !dData.errs[sec.k]) { $('#dLists').innerHTML = `<section class="dsec"><h2>${sec.t}<small>${cmProg[sec.k] || '불러오는 중…'}</small></h2></section>`; return; }
  let list = dData.L[sec.k] || [];
  if (list.some(i => i.type !== 'game' && i.type !== 'comic')) { list.forEach(applyKino); if (!sec.k.startsWith('kino:') && sec.k !== 'taste') warmKino(); }
  const tvSec = groupOf(dSec)?.g === 'tv' || list.some(i => i.type !== 'game' && i.type !== 'comic');
  $('#dKind').hidden = !tvSec;
  if (tvSec && dKind !== 'all') list = list.filter(i => i.type === dKind);
  if (dOnlyMine && groupOf(dSec)?.g !== 'comic') list = list.filter(avail);
  if (dHideSeen) list = list.filter(i => !(i.type !== 'game' && seenOf(i.title)?.exact));
  const sub = sec.k === 'nf' && dData.nfWeek ? `${sec.s} · ${dData.nfWeek} 주` : cmProg[sec.k] ? `${cmProg[sec.k]} · ${sec.s}` : sec.s;
  const empty = dData.errs[sec.k] ? esc(dData.errs[sec.k])
    : (sec.k === 'taste' || sec.k === 'tasteG') && !(dData.L[sec.k] || []).length ? '목록에 작품을 담고 "하는 중"이나 "다 했음"으로 바꾸면 비슷한 걸 찾아드려요.'
    : dOnlyMine ? '내 구독에서 볼 수 있는 작품이 없어요.' : dKind !== 'all' ? `이 순위에는 ${dKind === 'movie' ? '영화' : '시리즈'}가 없어요.` : '보여줄 작품이 없어요.';
  const busy = dData.pending.has(sec.k) || !!cmProg[sec.k];
  const when = busy && list.length ? ' · 새로 받는 중…' : secAt[sec.k] ? ` · ${agoMin(secAt[sec.k])} 받음` : '';
  $('#dLists').innerHTML = `<section class="dsec"><h2>${sec.t}<small>${sub}${when}</small><button type="button" class="drefresh" data-drefresh="${esc(sec.k)}" ${busy ? 'disabled' : ''} title="새로 불러오기" aria-label="새로 불러오기">↻</button></h2>${list.length ? `<div class="dgrid ${list.every(i => i.type === 'game') ? 'games' : ''}${list.every(i => i.type === 'comic') ? ' comics' : ''}">${list.map((it, i) => dcard(it, i + 1)).join('')}</div>` : `<p class="dmsg">${empty}</p>`}</section>`;
}
function openDiscover() {
  if (!dData) dData = { L: {}, errs: {}, pending: new Set() };
  renderDiscover();
  loadSec(dSec).catch(() => { });
  loadSec('gp').catch(() => { }); // 게임 카드의 게임패스 표시용 (하루 캐시)
  loadApk().then(() => renderTabs()).catch(() => { }); // 모바일 게임 탭의 새 게임 수
}
$('#dTabs').addEventListener('click', e => {
  const gb = e.target.closest('[data-grp]'), sb_ = e.target.closest('[data-sec]');
  if (gb) { const g = groups().find(x => x.id === gb.dataset.grp); dSec = (g.items.find(i => i.k === lastSub[g.id]) || g.items[0]).k; }
  else if (sb_) dSec = sb_.dataset.sec; else return;
  const g = groupOf(dSec); if (g) lastSub[g.id] = dSec;
  try { localStorage.setItem('jjam-dsec', dSec); localStorage.setItem('jjam-dsub', JSON.stringify(lastSub)); } catch (err) { }
  renderDiscover(); loadSec(dSec).catch(() => { });
});
async function addFromDiscover(key, list = 'mine', extra = {}) {
  const [src, type, id] = key.split(':');
  const it = Object.values(dData?.L || {}).flat().find(x => x.src === src && x.type === type && String(x.id) === id); if (!it || mineOf(it)) return;
  let time = 2, energy = 2;
  if (src === 'tmdb') { const g = it.genre_ids, light = g.some(v => LIGHT_TV.includes(v)), heavy = g.some(v => HEAVY_TV.includes(v)); time = type === 'tv' && light ? 1 : 2; energy = light ? 1 : heavy ? 3 : 2; }
  else { const g = it.genres || [], light = g.some(v => LIGHT_G.includes(v)), heavy = g.some(v => HEAVY_G.includes(v)); time = energy = light ? 1 : heavy ? 3 : 2; }
  if (type === 'comic') {
    const c = { id: newId(), title: it.title, type: 'comic', sub: it.country === 'KR' ? 'webtoon' : 'book', genres: it.genres || [], time: 1, energy: 1, status: 'want', why: it.overview, whyAuto: true, metaAuto: true, prog: '', due: '', img: it.big || it.img || '', ...(it.kb?.isbn ? { ref: { src: 'kakao', id: it.kb.isbn } } : it.alId ? { ref: { src: 'anilist', id: it.alId } } : {}), created: Date.now(), list };
    Object.assign(c, extra); await put(c); renderDiscover();
    return toast(`"${it.title.slice(0, 18)}" 내 목록에 담았어요`, '보러 가기', () => { location.hash = ''; });
  }
  const why = src === 'tmdb' ? firstSentence(it.desc || '') : it.overview;
  const n = { id: newId(), title: it.title, type: type === 'game' ? 'game' : 'tv', sub: type === 'movie' ? 'movie' : type === 'tv' ? 'drama' : undefined, genres: src === 'tmdb' ? genresTmdb(it.genre_ids) : genresRawg(it.genres), time, energy, status: 'want', why, whyAuto: true, metaAuto: true, prog: '', due: '', img: it.big || it.img, ott: it.where, ref: { src, type, id }, created: Date.now(), list };
  Object.assign(n, extra);
  await put(n); if (!$('#explore').hidden) renderExplore(); else renderDiscover(); if (extra.status === 'done') return n; toast(`"${it.title.slice(0, 18)}" ${LIST_NAME[list]}에 담았어요`, '보러 가기', () => { location.hash = list === 'together' ? 'together' : ''; });
}
/* ---------- 모바일 게임 추천 (apkvision.json, 읽기 전용) ----------
   목록은 예약 작업이 저장소의 apkvision 브랜치에 덮어쓰고, 앱은 읽기만 해요.
   숨김·마지막으로 본 목록(새 게임 표시용)은 내 설정(prefs.apk)에 저장 */
const APK_URL = CFG.APK_URL || 'https://raw.githubusercontent.com/cywc3/jjam/apkvision/apkvision.json';
let apk = { hidden: [], known: '' }, apkData = null, apkErr = '', apkP = null, apkAt = 0, apkNew = null, apkKnownSaved = false;
const apkF = { r2: false, kr: false, nw: false, ctl: new Set(), ty: new Set() };
let apkSort = 'rec', apkN = 40;
const APK_CTL = { tap: '📱 탭', mobile: '📱 모바일', pc_tap: '🖱️ PC탭', pad: '🕹️ 패드' };
const APK_TY = { port: '포팅', official: '공식', android: '안드로이드', mod: '변조판' };
const apkKnown = () => new Set((apk.known || '').split(',').filter(Boolean));
try { const c = JSON.parse(localStorage.getItem('jjam-apk') || 'null'); if (c?.games) apkData = c; } catch (e) { }
function loadApk() {
  if (apkP && Date.now() - apkAt < 30 * 60e3) return apkP;
  apkAt = Date.now();
  return apkP = fetch(APK_URL, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(d => {
      if (!Array.isArray(d?.games)) throw new Error('형식이 달라요');
      apkData = { updated_at: d.updated_at || '', games: d.games.filter(g => g && g.id != null && g.title) }; apkErr = '';
      try { localStorage.setItem('jjam-apk', JSON.stringify(apkData)); } catch (e) { }
    })
    .catch(e => { apkErr = e.message; apkP = null; })
    .finally(() => { if (dSec.startsWith('apk:') && !$('#discover').hidden) renderDiscover(); });
}
function apkNewSet() {
  if (!apkData) return new Set();
  const known = apkKnown(), gs = apkData.games;
  if (known.size) return new Set(gs.filter(g => !known.has(Number(g.id).toString(36))).map(g => g.id));
  const top = gs.reduce((m, g) => (g.added_at || '') > m ? g.added_at : m, ''); // 처음 볼 때는 가장 최근에 들어온 날 것만
  return new Set(gs.filter(g => top && g.added_at === top).map(g => g.id));
}
const apkNewCount = () => apkNew ? 0 : apkNewSet().size;
const apkFit = g => (g.rec || 0) >= 1 && g.control !== 'pad';
function apkList() {
  const hid = new Set(apk.hidden || []), v = dSec.split(':')[1];
  let l = apkData.games.filter(g => v === 'hidden' ? hid.has(g.id) : !hid.has(g.id) && (v === 'all' || apkFit(g)) && !(m => m && m.status !== 'done')(myApk(g)));
  if (apkF.r2) l = l.filter(g => g.rec === 2);
  if (apkF.kr) l = l.filter(g => g.korean === 'yes');
  if (apkF.nw) l = l.filter(g => apkNew?.has(g.id));
  if (apkF.ctl.size) l = l.filter(g => apkF.ctl.has(g.control));
  if (apkF.ty.size) l = l.filter(g => apkF.ty.has(g.type));
  const num = x => typeof x === 'number' ? x : -1;
  const cmp = {
    rec: (a, b) => num(b.rec) - num(a.rec) || (b.korean === 'yes') - (a.korean === 'yes') || num(b.works_pct) - num(a.works_pct),
    new: (a, b) => (b.added_at || '').localeCompare(a.added_at || '') || (b.date || '').localeCompare(a.date || ''),
    rating: (a, b) => num(b.rating) - num(a.rating),
  }[apkSort];
  return l.sort(cmp);
}
// 그림·페이지는 apkvision.org 주소만 씀 (그 밖의 주소는 무시)
const apkOk = u => typeof u === 'string' && /^https:\/\/apkvision\.org\//.test(u) ? u : '';
const apkImg = g => esc(apkOk(g.img));
const apkPage = g => apkOk(g.url) || 'https://www.google.com/search?q=' + encodeURIComponent('site:apkvision.org ' + g.title);
// 설치한 앱 이름·내 목록 항목과 apkvision 게임 맞추기 (대소문자·기호·MOD 같은 말 무시)
const apkNorm = t => String(t || '').toLowerCase().replace(/\((mod|apk|full|premium|unlocked|port|beta|netflix)[^)]*\)/g, ' ')
  .replace(/\b(mod|apk|mobile|netflix|edition|full|premium|unlocked|port|android)\b/g, ' ').replace(/[^a-z0-9가-힣]/g, '');
function apkMatch(name) {
  const n = apkNorm(name); if (!apkData || n.length < 3) return null;
  return apkData.games.find(g => apkNorm(g.title) === n) || apkData.games.find(g => g.title.includes(':') && apkNorm(g.title.split(':')[0]) === n && n.length >= 5) || null;
}
// 이 apkvision 게임이 내 목록 어디에 있나 (apkvision 번호 → 같은 이름의 모바일 게임 순)
function myApk(g) {
  const all = [...items.values()];
  return all.find(i => i.ref?.src === 'apkvision' && String(i.ref.id) === String(g.id))
    || all.find(i => i.type === 'game' && (i.sub === 'mobile' || kindOf(i) === 'mobile') && apkNorm(i.title) === apkNorm(g.title)) || null;
}
function acard(g) {
  const mine = myApk(g), done = mine?.status === 'done', isNew = apkNew?.has(g.id), hidden = (apk.hidden || []).includes(g.id);
  const badges = [g.rec === 2 ? '<span class="ab rec">★★ 강추</span>' : g.rec === 1 ? '<span class="ab rec">★ 추천</span>' : '',
    g.korean === 'yes' ? '<span class="ab">🇰🇷 한국어</span>' : g.korean === 'partial' ? '<span class="ab">🇰🇷 일부</span>' : '',
    APK_CTL[g.control] ? `<span class="ab ${g.control === 'pad' ? 'pad' : ''}">${APK_CTL[g.control]}</span>` : '',
    APK_TY[g.type] ? `<span class="ab">${APK_TY[g.type]}</span>` : '', g.owned ? '<span class="ab own">보유</span>' : '', done ? '<span class="ab done">다 했음</span>' : ''].join('');
  const stat = [typeof g.works_pct === 'number' ? `작동 ${g.works_pct}%` : '', typeof g.rating === 'number' ? `★${g.rating.toFixed(1)}` : ''].filter(Boolean).join(' · ');
  return `<div class="acard ${g.rec === 2 ? 'r2' : ''}" data-apkd="${esc(g.id)}">
    <div class="atop">${apkImg(g) ? `<img class="aico" src="${apkImg(g)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<div>${isNew ? '<span class="anew">NEW</span> ' : ''}<b class="dtitle">${esc(g.title)}</b></div></div>
    <div class="abadges">${badges}</div>
    <div class="dsub">${[g.genre, g.version, g.date && g.date.slice(5).replace('-', '/')].filter(Boolean).map(esc).join(' · ')}</div>
    ${g.memo ? `<div class="amemo">${esc(g.memo)}</div>` : ''}${stat ? `<div class="astat">${stat}</div>` : ''}
    <div class="abtns">${mine && !done ? '<button type="button" class="abtn" disabled>내 목록 ✓</button>' : `<button type="button" class="abtn pri" data-apkadd="${esc(g.id)}">${done ? '+ 다시 담기' : '+ 내 목록'}</button>`}<a class="abtn" href="${esc(apkPage(g))}" target="_blank" rel="noopener noreferrer">apkvision</a><button type="button" class="abtn" data-apkhide="${esc(g.id)}">${hidden ? '다시 보기' : '숨기기'}</button></div>
  </div>`;
}
function renderApk() {
  const v = dSec.split(':')[1];
  if (!apkData) { $('#dLists').innerHTML = `<section class="dsec"><h2>모바일 게임<small>${apkErr ? '' : '불러오는 중…'}</small></h2>${apkErr ? '<p class="dmsg">게임 목록을 아직 불러오지 못했어요. 잠시 후 다시 열어 주세요.</p>' : ''}</section>`; return; }
  if (!apkNew) { apkNew = apkNewSet(); renderTabs(); }
  if (!apkKnownSaved && user) { apkKnownSaved = true; apk.known = apkData.games.map(g => Number(g.id).toString(36)).join(','); saveSettings(true); }
  const list = apkList(), up = apkData.updated_at ? new Date(apkData.updated_at) : null;
  const upTxt = up && !isNaN(up) ? `목록 갱신: ${up.getMonth() + 1}/${up.getDate()} ${String(up.getHours()).padStart(2, '0')}:${String(up.getMinutes()).padStart(2, '0')}` : '';
  const chip = (attr, val, on, label) => `<button type="button" class="achip" ${attr}="${val}" aria-pressed="${on}">${label}</button>`;
  const ctls = (v === 'fit' ? ['tap', 'mobile', 'pc_tap'] : Object.keys(APK_CTL)).map(k => chip('data-actl', k, apkF.ctl.has(k), APK_CTL[k])).join('');
  const sub = v === 'fit' ? '추천(★ 이상)이면서 가상 패드가 아닌 것' : v === 'hidden' ? '숨긴 게임 · "다시 보기"로 되돌려요' : '전체 목록';
  $('#dLists').innerHTML = `<section class="dsec"><h2>모바일 게임<small>${sub} · apkvision.org 정리${upTxt ? ' · ' + upTxt : ''}</small></h2>
    <div class="abar"><span class="aseg">${[['rec', '추천순'], ['new', '최신순'], ['rating', '평점순']].map(([k, b]) => `<button type="button" data-asort="${k}" aria-pressed="${apkSort === k}">${b}</button>`).join('')}</span>
    ${chip('data-af', 'r2', apkF.r2, '★★만')}${chip('data-af', 'kr', apkF.kr, '🇰🇷 한국어')}${chip('data-af', 'nw', apkF.nw, `NEW${apkNew.size ? ' ' + apkNew.size : ''}`)}${ctls}${Object.keys(APK_TY).map(k => chip('data-aty', k, apkF.ty.has(k), APK_TY[k])).join('')}</div>
    ${list.length ? `<div class="agrid">${list.slice(0, apkN).map(acard).join('')}</div>${list.length > apkN ? `<button type="button" class="btn amore" data-amore>더 보기 (${list.length - apkN}개 남음)</button>` : ''}`
      : `<p class="dmsg">${v === 'hidden' ? '숨긴 게임이 없어요.' : '조건에 맞는 게임이 없어요.'}</p>`}</section>`;
}
function apkDetail(id) {
  const g = apkData?.games.find(x => String(x.id) === String(id)); if (!g) return;
  const rows = [['추천', g.rec === 2 ? '★★ 강력 추천' : g.rec === 1 ? '★ 추천' : '-'], ['한국어', [g.korean, g.korean_note].filter(Boolean).join(' · ')], ['조작', APK_CTL[g.control] || g.control], ['형태', APK_TY[g.type] || g.type],
    ['장르', g.genre], ['플랫폼', g.platform], ['버전', g.version], ['게시일', g.date], ['목록에 들어온 날', g.added_at], ['작동률', typeof g.works_pct === 'number' ? g.works_pct + '%' : ''], ['평점', g.rating], ['보유', g.owned ? '예' : ''], ['메모', g.memo]]
    .filter(([, v]) => v != null && v !== '');
  const d = document.createElement('div'); d.className = 'adlg';
  d.innerHTML = `<div class="adlg-in" role="dialog" aria-modal="true" aria-label="${esc(g.title)}"><h3>${apkImg(g) ? `<img class="aico big" src="${apkImg(g)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}${esc(g.title)}</h3><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="abtns"><a class="abtn" href="${esc(apkPage(g))}" target="_blank" rel="noopener noreferrer">apkvision에서 보기</a><a class="abtn" href="https://www.google.com/search?q=${encodeURIComponent(g.title + ' 게임')}" target="_blank" rel="noopener">구글</a><button type="button" class="abtn pri" data-aclose>닫기</button></div></div>`;
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-aclose]')) d.remove(); });
  document.body.appendChild(d);
}
async function apkAdd(id) {
  const g = apkData?.games.find(x => String(x.id) === String(id)); if (!g) return;
  const m = myApk(g), ref = { ...(m?.ref || {}), src: 'apkvision', id: g.id };
  if (m) { // 이미 담긴 게임(설치해서 들어온 것 포함)이면 합치기, 다 했음이면 다시 하고 싶은 것으로
    await patch(m.id, { ref, status: m.status === 'done' ? 'want' : m.status, img: m.img || apkOk(g.img), upd: Date.now() });
    renderDiscover(); return toast(m.status === 'done' ? `"${g.title.slice(0, 18)}" 다시 담았어요` : `"${g.title.slice(0, 18)}" 내 목록과 합쳤어요`);
  }
  const n = { id: newId(), title: g.title, type: 'game', sub: 'mobile', genres: GENRE_VOCAB.mobile.includes(g.genre) ? [g.genre] : [], time: 2, energy: 2, status: 'want', why: g.memo || '', whyAuto: true, metaAuto: true, prog: '', due: '', img: apkOk(g.img), ref: { src: 'apkvision', id: g.id }, src: 'apkvision', created: Date.now(), list: 'mine' };
  await put(n); renderDiscover(); toast(`"${g.title.slice(0, 18)}" 내 목록에 담았어요`, '보러 가기', () => { location.hash = ''; });
}
// 목록 새로고침: 폰에 저장해 둔 목록을 버리고 다시 받음
function refreshSec(k) {
  delete secP[k]; try { localStorage.removeItem(SEC_LS + k); } catch (e) { }
  for (const m in fnMemo) delete fnMemo[m];
  if (dData) { delete dData.L[k]; delete dData.errs[k]; }
  renderDiscover(); loadSec(k, true).catch(() => { });
}
$('#dLists').addEventListener('click', e => {
  const rf = e.target.closest('[data-drefresh]'); if (rf) return refreshSec(rf.dataset.drefresh);
  const t = e.target.closest('[data-apkadd],[data-apkhide],[data-asort],[data-af],[data-actl],[data-aty],[data-amore],[data-apkd]'); if (!t) return;
  const d = t.dataset;
  if (d.apkadd) return apkAdd(d.apkadd);
  if (d.apkhide) { const id = Number(d.apkhide), h = new Set(apk.hidden || []); h.has(id) ? h.delete(id) : h.add(id); apk.hidden = [...h]; saveSettings(true); toast(h.has(id) ? '숨겼어요 · "숨긴 것"에서 되돌릴 수 있어요' : '다시 보이게 했어요'); }
  else if (d.asort) { apkSort = d.asort; apkN = 40; }
  else if (d.af) { apkF[d.af] = !apkF[d.af]; apkN = 40; }
  else if (d.actl) { apkF.ctl.has(d.actl) ? apkF.ctl.delete(d.actl) : apkF.ctl.add(d.actl); apkN = 40; }
  else if (d.aty) { apkF.ty.has(d.aty) ? apkF.ty.delete(d.aty) : apkF.ty.add(d.aty); apkN = 40; }
  else if (d.amore !== undefined) apkN += 40;
  else if (d.apkd) return apkDetail(d.apkd);
  renderApk();
});
$('#dLists').addEventListener('contextmenu', e => { const c = e.target.closest('[data-apkd]'); if (c) { e.preventDefault(); apkDetail(c.dataset.apkd); } });
let subsTimer;
$('#subs').addEventListener('click', e => {
  const b = e.target.closest('[data-sub]'); if (!b) return;
  const s = new Set(subs()); s.has(b.dataset.sub) ? s.delete(b.dataset.sub) : s.add(b.dataset.sub);
  settings.subs = OTT.map(o => o.k).filter(k => s.has(k)); renderDiscover();
  clearTimeout(subsTimer); subsTimer = setTimeout(() => saveSettings(true), 800);
});
$('#dOnlyMine').addEventListener('change', e => { dOnlyMine = e.target.checked; renderDiscover(); });
let dHideSeen = false;
// 요즘 뜨는 것: 전체 / 시리즈 / 영화 (기기에 기억)
let dKind = (() => { try { return localStorage.getItem('jjam-dkind') || 'all'; } catch (e) { return 'all'; } })();
seg($('#dKind'), dKind, 'data-v');
$('#dKind').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; dKind = b.dataset.v; seg($('#dKind'), dKind, 'data-v'); try { localStorage.setItem('jjam-dkind', dKind); } catch (er) { } renderDiscover(); });
$('#dHideSeen').addEventListener('change', e => { dHideSeen = e.target.checked; renderDiscover(); });
function syncWatchaNote() { $('#wNote').textContent = watcha?.length ? `${watcha.length}개 저장됨 · 요즘 뜨는 것에 "봤음"으로 표시해요${watcha.some(r => r[4]) ? '' : ' · CSV를 한 번 다시 가져오면 "왓챠피디아에도 남기기"가 작품 페이지로 바로 열려요'}` : '아직 없어요'; $('#wClear').hidden = !watcha?.length; }
$('#wFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    watcha = readWatcha(await f.text()); wIdx = null; await saveSettings(true); syncWatchaNote();
    toast(`왓챠피디아 평가 ${watcha.length}개를 백업했어요`); if (dData) { for (const k in secP) if (k === 'taste') delete secP[k]; renderDiscover(); }
  } catch (err) { toast('CSV를 읽지 못했어요: ' + err.message, null, null, 8000); }
});
$('#wClear').addEventListener('click', async () => { watcha = null; wIdx = null; await saveSettings(true); syncWatchaNote(); toast('왓챠피디아 백업을 지웠어요'); if (dData) renderDiscover(); });
document.addEventListener('click', e => { const b = e.target.closest('[data-dadd]'); if (b && !b.disabled) addFromDiscover(b.dataset.dadd, b.dataset.dlist || 'mine'); });
/* ---------- 탐색: TMDB 조건 검색 (OTT · 종류 · 한국/외국 · 장르 · 구매/대여 제외 · 본 작품 제외 · 정렬) ---------- */
// 장르 하나를 영화/시리즈 TMDB 장르 번호로 (시리즈에 없는 장르는 null)
const XGEN = [['액션', 28, 10759], ['모험', 12, 10759], ['코미디', 35, 35], ['범죄', 80, 80], ['드라마', 18, 18], ['로맨스', 10749, null], ['스릴러', 53, null], ['미스터리', 9648, 9648],
  ['공포', 27, null], ['SF', 878, 10765], ['판타지', 14, 10765], ['가족', 10751, 10751], ['역사', 36, null], ['전쟁', 10752, 10768], ['음악', 10402, null]];
const XKIND = [['all', '전체'], ['movie', '영화'], ['tv', '시리즈'], ['ani', '애니메이션'], ['variety', '예능'], ['docu', '다큐']];
const xF = (() => { const d = { ott: [], kind: 'all', origin: 'all', gen: [], noRent: true, noSeen: false, sort: 'pop' }; try { return { ...d, ...JSON.parse(localStorage.getItem('jjam-xf') || '{}') }; } catch (e) { return d; } })();
let xPage = 1, xSeq = 0, xMore = false;
const xSave = () => { try { localStorage.setItem('jjam-xf', JSON.stringify(xF)); } catch (e) { } };
function xChips() {
  const chip = (attr, v, on, label, c) => `<button type="button" class="xchip" ${attr}="${esc(v)}" aria-pressed="${on}">${c ? `<i style="--c:${c}"></i>` : ''}${label}</button>`;
  $('#xOtt').dataset.label = 'OTT'; $('#xKind').dataset.label = '종류'; $('#xOrigin').dataset.label = '나라'; $('#xGen').dataset.label = '장르';
  $('#xOtt').innerHTML = chip('data-xott', 'all', !xF.ott.length, '전체') + OTT.filter(o => !o.game).map(o => chip('data-xott', o.k, xF.ott.includes(o.k), o.name, o.c)).join('');
  $('#xKind').innerHTML = XKIND.map(([k, b]) => chip('data-xkind', k, xF.kind === k, b)).join('');
  $('#xOrigin').innerHTML = [['all', '전체'], ['ko', '한국'], ['foreign', '외국']].map(([k, b]) => chip('data-xorg', k, xF.origin === k, b)).join('');
  $('#xGen').innerHTML = chip('data-xgen', 'all', !xF.gen.length, '아무거나') + XGEN.map(([g]) => chip('data-xgen', g, xF.gen.includes(g), g)).join('');
  $('#xNoRent').checked = xF.noRent; $('#xNoSeen').checked = xF.noSeen; $('#xSort').value = xF.sort;
}
// 종류 → 부를 TMDB 목록들 [type, 추가 장르 조건]
function xQueries() {
  const k = xF.kind;
  if (k === 'movie') return [['movie', '']]; if (k === 'tv') return [['tv', '']];
  if (k === 'ani') return [['tv', '16'], ['movie', '16']];
  if (k === 'variety') return [['tv', '10764|10767']];
  if (k === 'docu') return [['tv', '99'], ['movie', '99']];
  return [['tv', ''], ['movie', '']];
}
async function xFetch(page) {
  await loadProviders();
  const ids = (xF.ott.length ? xF.ott : OTT.filter(o => !o.game).map(o => o.k)).flatMap(k => [...(provIds[k] || [])]);
  if (!ids.length) throw new Error('TMDB 한국 데이터에 고른 OTT 정보가 없어요');
  const today = ymd(new Date());
  const runs = xQueries().map(async ([type, kindG]) => {
    let gen = '';
    if (xF.gen.length) { const g = [...new Set(xF.gen.map(n => XGEN.find(x => x[0] === n)?.[type === 'movie' ? 1 : 2]).filter(Boolean))]; if (!g.length) return []; gen = g.join('|'); }
    const dateK = type === 'movie' ? 'primary_release_date' : 'first_air_date';
    const sort = xF.sort === 'new' ? `${dateK}.desc&${dateK}.lte=${today}` : xF.sort === 'rate' ? `vote_average.desc&vote_count.gte=${xF.origin === 'ko' ? 20 : 150}` : 'popularity.desc';
    const q = [`language=ko-KR&watch_region=KR&with_watch_providers=${ids.join('|')}`, `with_watch_monetization_types=${xF.noRent ? 'flatrate|free|ads' : 'flatrate|free|ads|rent|buy'}`, `sort_by=${sort}`, `page=${page}`,
      kindG ? `with_genres=${kindG}${gen ? ',' + gen : ''}` : gen ? `with_genres=${gen}` : '', xF.origin === 'ko' ? 'with_original_language=ko' : '', xF.kind === 'all' || xF.kind === 'movie' || xF.kind === 'tv' ? 'without_genres=10763' : ''].filter(Boolean).join('&');
    const r = await tmdb(`/discover/${type}?${q}`);
    return { type, total: r.total_pages || 1, list: (r.results || []).map(x => ({ ...x, _t: type })) };
  });
  const res = (await Promise.all(runs)).filter(x => x && x.list);
  xMore = res.some(r => r.total > page);
  let all = res.flatMap(r => r.list);
  if (xF.origin === 'foreign') all = all.filter(x => x.original_language !== 'ko');
  if (xF.sort === 'new') all.sort((a, b) => (b.release_date || b.first_air_date || '').localeCompare(a.release_date || a.first_air_date || ''));
  else all.sort((a, b) => xF.sort === 'rate' ? (b.vote_average || 0) - (a.vote_average || 0) : (b.popularity || 0) - (a.popularity || 0));
  return withWhere(all.map(x => tmdbItem(x, x._t)));
}
async function xLoad(more) {
  const my = ++xSeq;
  if (!dData) dData = { L: {}, errs: {}, pending: new Set() };
  if (!more) { xPage = 1; dData.L.explore = null; renderExplore(); } else xPage++;
  try {
    const r = await xFetch(xPage); if (my !== xSeq) return;
    const seen = new Set((more ? dData.L.explore || [] : []).map(i => i.type + i.id));
    dData.L.explore = [...(more ? dData.L.explore || [] : []), ...r.filter(i => !seen.has(i.type + i.id))]; dData.errs.explore = null;
  } catch (e) { if (my !== xSeq) return; dData.errs.explore = e.message; if (!more) dData.L.explore = []; }
  renderExplore();
}
function renderExplore() {
  const L = dData?.L.explore, err = dData?.errs.explore;
  if (!L) { $('#xLists').innerHTML = `<section class="dsec"><h2>작품 목록<small>찾는 중…</small></h2></section>`; return; }
  let list = L;
  if (xF.noSeen) list = list.filter(i => !seenOf(i.title)?.exact);
  const kindLbl = XKIND.find(x => x[0] === xF.kind)?.[1];
  const sub = [xF.ott.length ? xF.ott.map(k => OTTK[k].name).join('·') : '모든 OTT', kindLbl !== '전체' ? kindLbl : '', xF.origin === 'ko' ? '한국' : xF.origin === 'foreign' ? '외국' : '', xF.gen.join('·'), { pop: '인기순', new: '최신순', rate: '평점순' }[xF.sort]].filter(Boolean).join(' · ');
  $('#xLists').innerHTML = `<section class="dsec"><h2>작품 목록<small>${esc(sub)}</small></h2>${list.length ? `<div class="dgrid">${list.map((it, i) => dcard(it, i + 1)).join('')}</div>` : `<p class="dmsg">${esc(err || '조건에 맞는 작품이 없어요. 조건을 줄여 보세요.')}</p>`}
    ${xMore && L.length ? '<button type="button" class="btn amore" id="xMoreBtn">더 보기</button>' : ''}</section>`;
}
function openExplore() { xChips(); if (!dData?.L.explore) xLoad(); else renderExplore(); }
$('#explore').addEventListener('click', e => {
  const b = e.target.closest('[data-xott],[data-xkind],[data-xorg],[data-xgen],#xMoreBtn'); if (!b) return;
  if (b.id === 'xMoreBtn') { b.disabled = true; b.textContent = '불러오는 중…'; return xLoad(true); }
  const d = b.dataset;
  if (d.xott) xF.ott = d.xott === 'all' ? [] : xF.ott.includes(d.xott) ? xF.ott.filter(k => k !== d.xott) : [...xF.ott, d.xott];
  else if (d.xkind) xF.kind = d.xkind;
  else if (d.xorg) xF.origin = d.xorg;
  else if (d.xgen) xF.gen = d.xgen === 'all' ? [] : xF.gen.includes(d.xgen) ? xF.gen.filter(g => g !== d.xgen) : [...xF.gen, d.xgen];
  xSave(); xChips(); xLoad();
});
$('#xNoRent').addEventListener('change', e => { xF.noRent = e.target.checked; xSave(); xLoad(); });
$('#xNoSeen').addEventListener('change', e => { xF.noSeen = e.target.checked; xSave(); renderExplore(); });
$('#xSort').addEventListener('change', e => { xF.sort = e.target.value; xSave(); xLoad(); });
/* ---------- 추천 카드의 W: 봤어요 + 별점 (우리 별점 저장, 왓챠피디아에도 남기러 가기) ---------- */
function seenDialog(key) {
  const [src, type, id] = key.split(':');
  const it = Object.values(dData?.L || {}).flat().find(x => x && x.src === src && x.type === type && String(x.id) === id); if (!it) return;
  let r = seenOf(it.title)?.exact ? seenOf(it.title).r || 0 : 0;
  const d = document.createElement('div'); d.className = 'adlg';
  const draw = () => {
    d.querySelector('.stars').innerHTML = [1, 2, 3, 4, 5].map(n => `<button type="button" class="star ${r >= n ? 'on' : r >= n - 0.5 ? 'half' : ''}" data-wstar="${n}" aria-label="${n}점">★</button>`).join('') + `<span class="mute small">${r ? r + '점' : '별점 없이도 저장돼요'}</span>`;
  };
  const wu = watchaUrl(it.title);
  d.innerHTML = `<div class="adlg-in" role="dialog" aria-modal="true" aria-label="${esc(it.title)} 봤어요"><h3>${esc(it.title)}${it.year ? ` <small class="mute">${esc(it.year)}</small>` : ''}</h3>
    <p class="mute small" style="margin:0 0 8px">봤던 작품이면 별점을 고르고 저장하세요. 내 목록에는 넣지 않고, 추천에 "봤음"으로만 표시돼요.</p>
    <div class="stars"></div><p class="mute small" style="margin:4px 0 12px">같은 별을 한 번 더 누르면 반 개</p>
    <div class="abtns"><a class="abtn" id="wPedia" href="${esc(wu)}" ${wu.startsWith('intent:') ? '' : 'target="_blank" rel="noopener"'}>왓챠피디아에도 남기기</a><button type="button" class="abtn pri" id="wSave">봤음으로 저장</button><button type="button" class="abtn" data-aclose>닫기</button></div></div>`;
  draw();
  d.addEventListener('click', async e => {
    const st = e.target.closest('[data-wstar]');
    if (st) { const n = +st.dataset.wstar; r = r === n ? n - 0.5 : n; return draw(); }
    if (e.target.closest('#wPedia')) { e.preventDefault(); return openWatcha(it.title); }
    if (e.target.closest('#wSave')) {
      const n = norm(it.title), old = seenX.find(x => norm(x[0]) === n);
      seenX = [[it.title, it.year || '', r || 0, it.type === 'movie' ? 'm' : 't', old?.[4] || seenOf(it.title)?.id || null], ...seenX.filter(x => norm(x[0]) !== n)].slice(0, 2000);
      wIdx = null; saveSettings(true);
      d.remove(); if (!$('#explore').hidden) renderExplore(); else renderDiscover();
      return toast(`"${it.title.slice(0, 16)}" 봤음으로 저장했어요${r ? ` · ★${r}` : ''}`);
    }
    if (e.target === d || e.target.closest('[data-aclose]')) d.remove();
  });
  document.body.appendChild(d);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-dw]'); if (b) { e.preventDefault(); e.stopPropagation(); seenDialog(b.dataset.dw); } }, true);
/* ---------- 만화책: 앱 안에서 Download 폴더(하위 폴더 포함)의 압축파일을 목록으로 ----------
   한 압축파일에 통째로 든 작품은 파일 하나가 작품 하나, "원피스 01권.zip · 02권.zip"처럼 권별 파일은 같은 폴더에서 이름으로 묶어 한 작품.
   처음엔 고르게 하고, 그다음부터 새 파일은 자동으로 담거나 그 작품에 붙이고, 다 지워진 작품은 다 했음으로 */
const comicTitle = n => n.replace(/\.(zip|cbz|rar|cbr|7z|cb7)$/i, '').replace(/[\[\(【].*?[\]\)】]/g, ' ').replace(/[_]+/g, ' ')
  .replace(/\d+\s*[-~]\s*\d+\s*권?|전?\s*\d+\s*권/g, ' ').replace(/(^|\s)(완결|완|full|scan|스캔)(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim() || n;
// 작품 이름: 끝의 권 번호(01, v02, vol.3, 제4권)까지 떼고, 남는 게 없으면 폴더 이름
function comicSeries(f) {
  const t = comicTitle(f.name).replace(/[\s._-]*(?:v|vol\.?|제)?\s*\d{1,4}\s*(?:권|화|부)?$/i, '').trim();
  return t && !/^\d+$/.test(t) ? t : (f.dir || '').split('/').pop() || comicTitle(f.name);
}
const comicKey = f => (f.dir || '') + '|' + norm(comicSeries(f));
const natCmp = (a, b) => a.localeCompare(b, 'ko', { numeric: true });
const filesOf = it => it.files?.length ? it.files : it.file ? [it.file] : [];
const dirOf = it => it.cdir ?? (it.why?.startsWith('폰 Download/') ? it.why.slice(12) : '');
// 파일 목록을 작품별로 묶기: [{key, title, dir, files:[path…], size}]
function comicGroups(files) {
  const m = new Map();
  for (const f of files) { const k = comicKey(f); const g = m.get(k) || { key: k, title: comicSeries(f), dir: f.dir, files: [], size: 0 }; g.files.push(f.path); g.size += f.size || 0; m.set(k, g); }
  for (const g of m.values()) g.files.sort(natCmp);
  return [...m.values()];
}
async function comicCover(id) { // 권 수·첫 장 표지 (백그라운드)
  try {
    const it = items.get(id); if (!it) return; const fs = filesOf(it);
    const d = JSON.parse(APP.comicInfo(fs[0]) || '{}');
    const cur = items.get(id), n = filesOf(cur || it).length, vols = n > 1 ? n : d.vols; // 그사이 새 권이 붙었을 수 있어 다시 셈
    if (cur && vols && vols !== cur.vols) await patch(id, { vols });
    if (d.cover && !items.get(id)?.img) { const b = await (await fetch(d.cover)).blob(); await setImage(id, new File([b], 'cover.jpg', { type: 'image/jpeg' }), null, true); }
  } catch (e) { }
  if (!items.get(id)?.img) await comicCoverOnline(id); // 압축 파일에서 못 꺼냈으면(rar·7z, 첫 장이 이미지가 아님 등) 책 검색으로
}
/* 표지 없는 만화책: 카카오 책 검색(국내판) → 없으면 AniList. "SF 액션 스페이프 브라더 우주형제"처럼 앞에 설명이 붙은 이름은
   앞 단어를 하나씩 떼어 가며 찾고, 그렇게 찾았으면 제목도 찾은 이름으로 (원래 이름은 origTitle 에 남김). 실패하면 일주일 뒤 다시 */
async function comicCoverOnline(id) {
  const it = items.get(id); if (!it || it.img || it.type !== 'comic') return false;
  if (it.coverTry && Date.now() - it.coverTry < 7 * 864e5) return false;
  const base = (it.title || '').replace(/[\[(【][^\])】]*[\])】]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = base.split(' ').filter(Boolean), cands = [base, (it.title || '').split(/\s+-\s+/)[0].trim()];
  for (let i = 1; i < words.length && cands.length < 6; i++) cands.push(words.slice(i).join(' '));
  const uniq = [...new Set(cands.filter(c => ckey(c).length >= 2))];
  let hit = null, used = '';
  if (settings.kakao) for (const c of uniq) { try { const b = await kakaoBook([c]); if (b) { hit = { img: b.big || b.img, name: b.title }; used = c; break; } } catch (e) { break; } }
  if (!hit) for (const c of uniq.slice(0, 3)) { try { const r = (await searchComic(c, 'book')).find(m => ckSame(ckey(m.name), ckey(c))); if (r) { hit = { img: r.img, name: r.name, ref: r.ref }; used = c; break; } } catch (e) { break; } }
  kbSave();
  if (!hit) { await patch(id, { coverTry: Date.now() }); return false; }
  const ch = { img: hit.img, coverTry: Date.now() };
  if (used !== uniq[0] && hit.name && ckSame(ckey(hit.name), ckey(used))) { ch.title = hit.name.replace(/\s*\d+\s*권?\s*$/, '').trim(); if (!it.origTitle) ch.origTitle = it.title; }
  if (hit.ref && !it.ref) ch.ref = hit.ref;
  await patch(id, ch);
  return true;
}
let coverSweep = false;
async function fillComicCovers() {
  if (coverSweep) return; coverSweep = true;
  try { for (const it of [...items.values()].filter(i => i.type === 'comic' && !i.img && i.status !== 'done')) await comicCoverOnline(it.id); }
  finally { coverSweep = false; }
}
async function addComic(g, k = 0) {
  const id = newId();
  await put({ id, title: g.title, type: 'comic', sub: 'book', file: g.files[0], files: g.files, cdir: g.dir || '', vols: g.files.length > 1 ? g.files.length : undefined, genres: [], status: 'want', why: g.dir ? `폰 Download/${g.dir}` : '폰 Download 폴더', whyAuto: true, time: 2, energy: 1, prog: '', due: '', img: '', created: Date.now() - k, list: 'mine' });
  return id;
}
// ▶ 읽기: 권별 파일이면 진도(예: "3권")에 맞는 권, 없으면 1권
function comicPath(it) {
  const fs = filesOf(it); if (fs.length < 2) return fs[0];
  const n = +((it.prog || '').match(/(\d+)\s*권/) || [])[1] || 1; return fs[Math.min(fs.length, Math.max(1, n)) - 1];
}
// 만화책 뷰어(mana-nook)에서 읽은 만큼 카드에 적기: 앱이 열릴 때마다 뷰어의 기록을 읽어 와서
// 마지막으로 읽은 권·쪽을 진도로("3권 45/180쪽"), 처음 읽기 시작하면 '하는 중'으로, 다 읽으면 '다 했음'으로 바꿀지 물어봄
async function nookProgress() {
  if (!APP?.comicProgress) return;
  let rows; try { rows = JSON.parse(APP.comicProgress() || '[]'); } catch (e) { return; }
  if (!rows.length) return;
  const byPath = new Map(); for (const r of rows) (byPath.get(r.path) || byPath.set(r.path, []).get(r.path)).push(r);
  for (const it of [...items.values()]) {
    if (it.type !== 'comic') continue;
    const fs = filesOf(it); if (!fs.length) continue;
    // 권 순서: 파일 순서대로, 한 파일 안에 여러 권이면 그 안에서 제목 순
    const vols = [];
    for (const p of fs) { const rs = (byPath.get(p) || []).slice().sort((a, b) => natCmp(a.title, b.title)); if (rs.length) vols.push(...rs); else vols.push(null); }
    const read = vols.filter(r => r && r.at > 0); if (!read.length) continue;
    const cur = read.reduce((a, b) => b.at > a.at ? b : a);
    if ((it.readAt || 0) >= cur.at) continue; // 이미 적은 기록
    const n = vols.indexOf(cur) + 1, total = vols.length, allDone = vols.every(r => r && r.fin);
    const page = cur.fin ? '다 읽음' : cur.pages ? `${Math.min(cur.last + 1, cur.pages)}/${cur.pages}쪽` : `${cur.last + 1}쪽`;
    const ch = { prog: allDone ? (total > 1 ? `${total}권 다 읽음` : '다 읽음') : total > 1 ? `${n}권 ${page}` : page, readAt: cur.at };
    if (total > 1 && total !== it.vols) ch.vols = total;
    if (it.status === 'want' || it.status === 'paused') { ch.status = 'doing'; ch.upd = Date.now(); }
    await patch(it.id, ch);
    if (allDone && it.status !== 'done') toast(`"${it.title}" 다 읽었어요`, '다 했음으로', () => patch(it.id, { status: 'done', upd: Date.now() }), 10000);
  }
}
// 예전에 권별로 따로 담긴 항목들을 한 작품으로 합치기
async function mergeComics() {
  const its = [...items.values()].filter(i => i.type === 'comic' && filesOf(i).length);
  const by = new Map();
  for (const i of its) { const p = filesOf(i)[0], k = comicKey({ name: p.split('/').pop(), dir: dirOf(i), path: p }); (by.get(k) || by.set(k, []).get(k)).push(i); }
  let n = 0;
  for (const [k, g] of by) {
    if (g.length < 2) continue;
    g.sort((a, b) => natCmp(filesOf(a)[0], filesOf(b)[0]));
    const keep = g.find(i => i.status !== 'want') || g[0], all = [...new Set(g.flatMap(filesOf))].sort(natCmp);
    const title = comicSeries({ name: all[0].split('/').pop(), dir: dirOf(keep) });
    await patch(keep.id, { title, file: all[0], files: all, vols: all.length, img: keep.img || g.find(i => i.img)?.img || '' });
    for (const i of g) if (i.id !== keep.id) await del(i.id);
    n += g.length - 1;
  }
  if (n) toast(`권별로 따로 담겼던 만화책을 작품별로 묶었어요 (${n}개 합침)`);
}
function comicChooser(groups) {
  const d = document.createElement('div'); d.className = 'adlg';
  d.innerHTML = `<div class="adlg-in" role="dialog" aria-modal="true" aria-label="만화책 담기"><h3>폰의 만화책 ${groups.length}작품</h3><p class="mute small" style="margin:0 0 8px">Download 폴더(하위 폴더 포함)에서 찾았어요. 권별로 나뉜 파일은 한 작품으로 묶었어요. 담을 것만 고르세요. 다음부터는 새로 넣은 파일만 자동으로 담겨요.</p>
    <div class="abtns" style="margin-bottom:8px"><button type="button" class="abtn" data-all="1">모두 선택</button><button type="button" class="abtn" data-all="0">모두 해제</button></div>
    <div class="clist">${groups.map((g, i) => `<label class="check"><input type="checkbox" data-ci="${i}" checked> <span>${esc(g.title)}<small class="mute"> · ${esc(g.dir || 'Download')}${g.files.length > 1 ? ` · 파일 ${g.files.length}개` : ''} · ${Math.round(g.size / 1048576)}MB</small></span></label>`).join('')}</div>
    <div class="abtns" style="margin-top:12px"><button type="button" class="abtn pri" id="comicGo">담기</button><button type="button" class="abtn" data-aclose>나중에</button></div></div>`;
  d.addEventListener('click', async e => {
    const a = e.target.closest('[data-all]'); if (a) { d.querySelectorAll('[data-ci]').forEach(x => x.checked = a.dataset.all === '1'); return; }
    if (e.target.closest('#comicGo')) {
      const pick = [...d.querySelectorAll('[data-ci]:checked')].map(x => groups[+x.dataset.ci]); d.remove();
      let k = 0; const ids = []; for (const g of pick) ids.push(await addComic(g, k++));
      toast(`만화책 ${pick.length}작품을 담았어요. 표지를 가져오는 중…`);
      for (const id of ids) await comicCover(id);
      return;
    }
    if (e.target === d || e.target.closest('[data-aclose]')) d.remove();
  });
  document.body.appendChild(d);
}
async function syncComics(ask) {
  if (!APP?.comicFiles) return;
  if (!ask && document.querySelector('.dlg.on, .adlg')) return; // 다른 창(게임 고르기 등)이 열려 있으면 다음에
  if (!APP.hasFiles()) { if (ask) { APP.askFiles(); toast('"모든 파일 접근"을 허용하고 돌아오면 만화책을 찾아요', null, null, 8000); } return; }
  let files; try { files = JSON.parse(APP.comicFiles() || '[]'); } catch (e) { return; }
  await mergeComics();
  const comics = [...items.values()].filter(i => i.type === 'comic' && filesOf(i).length);
  const owner = new Map(); for (const i of comics) for (const p of filesOf(i)) owner.set(p, i);
  const now = new Set(files.map(f => f.path)), first = !Array.isArray(apk.comics), seen = new Set(apk.comics || []);
  apk.comics = [...now]; saveSettings(true);
  // 이미 담긴 작품에 같은 작품의 새 권 파일이 생기면 그 작품에 붙임
  const byKey = new Map(comics.map(i => [comicKey({ name: filesOf(i)[0].split('/').pop(), dir: dirOf(i), path: filesOf(i)[0] }), i]));
  const loose = [], attach = new Map();
  for (const f of files) { if (owner.has(f.path)) continue; const it = byKey.get(comicKey(f)); if (it) (attach.get(it.id) || attach.set(it.id, []).get(it.id)).push(f.path); else loose.push(f); }
  for (const [id, ps] of attach) { const it = items.get(id), all = [...new Set([...filesOf(it), ...ps])].sort(natCmp); await patch(id, { files: all, file: all[0], vols: all.length }); }
  const groups = comicGroups(loose);
  if (first || ask) { if (groups.length) comicChooser(groups); else if (ask) toast(attach.size ? `새 권 파일을 ${attach.size}작품에 붙였어요` : '새로 찾은 만화책이 없어요'); return; }
  const fresh = groups.filter(g => g.files.some(p => !seen.has(p)));
  const gone = comics.filter(i => i.status !== 'done' && !filesOf(i).some(p => now.has(p)));
  for (const i of comics) { const left = filesOf(i).filter(p => now.has(p)); if (left.length && left.length < filesOf(i).length) await patch(i.id, { files: left, file: left[0], vols: left.length > 1 ? left.length : i.vols }); }
  if (!fresh.length && !gone.length) return;
  const undo = []; let k = 0;
  for (const g of fresh) { const id = await addComic(g, k++); undo.push(['del', id]); comicCover(id); }
  for (const i of gone) { undo.push(['status', i.id, i.status]); await patch(i.id, { status: 'done', upd: Date.now() }); }
  toast([fresh.length ? `새 만화책 ${fresh.length}작품 담음` : '', gone.length ? `지운 만화책 ${gone.length}작품 다 했음으로` : ''].filter(Boolean).join(' · '), '되돌리기', async () => {
    for (const [t, id, st] of undo) { if (t === 'del') await del(id); else await patch(id, { status: st }); } toast('되돌렸어요');
  }, 10000);
}
if (APP?.comicFiles) { $('#comicBtn').hidden = false; $('#comicBtn').addEventListener('click', () => { $('#setDlg')?.classList.remove('on'); syncComics(true); }); }
function route() {
  // 같이 시간 나면 (#out), 폰으로 짬 나면 (#phone): 짬 나면의 탭·빠른 추가는 숨김
  const out = location.hash.startsWith('#out'), ph = location.hash === '#phone', mode = out ? 'out' : ph ? 'phone' : 'jjam';
  try { localStorage.setItem('jjam-mode', mode); } catch (e) { }
  document.body.classList.toggle('outmode', out || ph); $('#out').hidden = !out; $('#phone').hidden = !ph;
  document.querySelectorAll('.modes a').forEach(a => a.toggleAttribute('aria-current', a.dataset.mode === mode));
  document.querySelector('.modes a[aria-current]')?.setAttribute('aria-current', 'page');
  document.title = out ? '같이 시간 나면' : ph ? '폰으로 짬 나면' : '짬 나면';
  if (ph) { $('#mine').hidden = true; $('#discover').hidden = true; $('#explore').hidden = true; if (user) showPhone(); return; }
  if (out) { $('#mine').hidden = true; $('#discover').hidden = true; $('#explore').hidden = true; if (user) showOut(); return; }
  const disc = location.hash === '#discover', tog = location.hash === '#together', exp = location.hash === '#explore';
  $('#mine').hidden = disc || exp; $('#discover').hidden = !disc; $('#explore').hidden = !exp;
  if (!disc && !exp) { const nl = tog ? 'together' : 'mine'; if (nl !== curList) { curList = nl; K = 'all'; G = 'all'; } document.body.classList.toggle('tog', tog); $('#h-now').textContent = tog ? '같이 짬이 났다면,' : '지금 짬이 났다면,'; render(); }
  document.querySelectorAll('.tabs a').forEach(a => a.toggleAttribute('aria-current', a.dataset.tab === (disc ? 'discover' : exp ? 'explore' : tog ? 'together' : 'mine')));
  document.querySelectorAll('.tabs a[aria-current]').forEach(a => a.setAttribute('aria-current', 'page'));
  if (disc && user) openDiscover();
  if (exp && user) openExplore();
}
window.addEventListener('hashchange', route);

/* ---------- 폰 게임 가져오기 (공유 · 붙여넣기 · 파일) ---------- */
const PKG = /[A-Za-z][\w]*(?:\.[A-Za-z_][\w]*)+/;
const PKG_FULL = new RegExp('^' + PKG.source + '$');
const SYS = /^(android|com\.android\.|com\.google\.android\.(?!play\.games)|com\.samsung\.|com\.sec\.|com\.qualcomm\.|com\.qti\.|com\.lge\.|com\.miui\.|com\.xiaomi\.|com\.facebook\.(?:services|appmanager|system))/;
// 패키지 이름으로 사람이 읽을 이름 만들기 (예: com.proximabeta.nikke → Nikke)
function pkgName(pkg) {
  const segs = pkg.split('.').filter(x => !/^(com|net|org|io|co|kr|jp|cn|tw|us|en|ko|sea|asia|android|game|games|mobile|global|gp|google|play|app|apps|official|free|full|paid)$/i.test(x));
  const t = segs.pop() || pkg.split('.').pop();
  return t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
// 공유 텍스트에 섞인 출처·버전·날짜·용량 같은 군더더기를 빼고 앱 이름만 남김
function cleanName(n, pkg) {
  n = (n || '').replace(pkg, ' ').replace(/https?:\S+/g, ' ')
    .replace(/\b(Google Play( Store)?|Play Store|F-?Droid|Aurora( Store)?|Obtainium|Galaxy Store|APK(Pure|Mirror)?|sideload(ed)?|installed|install(ed)?\s*from|source|version|updated|update)\b/gi, ' ')
    .replace(/(버전|설치(일|됨)?|출처|업데이트|크기)\s*[:：]?/g, ' ')
    .replace(/\d{4}[-./]\d{1,2}[-./]\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?/g, ' ')
    .replace(/\b\d+(\.\d+)?\s*(MB|KB|GB|B)\b/gi, ' ').replace(/\bv?\d+(\.\d+){1,}\S*/g, ' ')
    .replace(/[|•·,;()\[\]{}"'`*#>—–]+/g, ' ').replace(/\s+-\s+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || n.length > 40 || !/[A-Za-z가-힣ぁ-んァ-ン一-龥]/.test(n) || /\w\.\w+\.\w/.test(n)) return pkgName(pkg);
  return n.replace(/[:：\-]+$/, '').trim();
}
// AppShelf/AppList 등 어떤 형식이든 (JSON·CSV·마크다운·텍스트) 패키지 이름과 앱 이름을 뽑음
function parseAppList(text) {
  const out = new Map();
  const add = (pkg, name) => { if (!pkg || !PKG_FULL.test(pkg) || SYS.test(pkg) || /^(www|http)/i.test(pkg)) return; if (!out.has(pkg) || (!out.get(pkg) && name)) out.set(pkg, (name || '').trim()); };
  try {
    const walk = o => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      const pk = ['packageName', 'package', 'pkg', 'packageId', 'id', 'appId'].map(k => o[k]).find(v => typeof v === 'string' && PKG_FULL.test(v));
      if (pk) { const nm = ['name', 'label', 'appName', 'title', 'appLabel'].map(k => o[k]).find(v => typeof v === 'string') || ''; add(pk, nm.trim() && nm.length <= 40 ? nm.trim() : pkgName(pk)); }
      Object.values(o).forEach(v => typeof v === 'object' && walk(v));
    };
    walk(JSON.parse(text)); if (out.size) return out;
  } catch (e) { }
  let prev = '';
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) { prev = ''; continue; }
    const cells = line.split(/[,;\t|]/).map(c => c.trim().replace(/^"|"$/g, ''));
    let pkg = cells.find(c => PKG_FULL.test(c)), name = '';
    if (pkg) name = cells.find(c => c && c !== pkg && /[A-Za-z가-힣]/.test(c) && !/^v?\d[\d.]*/.test(c) && !PKG_FULL.test(c) && c.length < 60) || '';
    else {
      const m = line.match(new RegExp('[(\\[]?(' + PKG.source + ')[)\\]]?')); if (!m || /https?:|\.(com|net|org|kr)\/|@/.test(line)) { if (!prev && /[A-Za-z가-힣]/.test(line)) prev = line.trim(); continue; }
      pkg = m[1]; name = line.replace(m[0], ' ').replace(/^\s*[-*]\s+/, '').trim();
    }
    name = cleanName(name.replace(/^[-*\s]+/, ''), pkg);
    // "앱 이름 줄 / 패키지 줄"처럼 나뉜 형식이면 바로 위 줄을 이름으로
    if (name === pkgName(pkg) && prev && !PKG.test(prev)) { const pn = cleanName(prev, pkg); if (pn !== pkgName(pkg)) name = pn; }
    add(pkg, name);
    prev = '';
    continue;
  }
  return out;
}
let imp = null; // { rows: [{pkg, name, icon, cat, game, pick}], gamesOnly }
async function lookupPlay(pkgs) {
  const res = {};
  for (let i = 0; i < pkgs.length; i += 40) {
    try { const d = await fnCallRaw('play&pkgs=' + pkgs.slice(i, i + 40).join(',')); Object.assign(res, d.apps || {}); } catch (e) { }
    $('#impMsg').textContent = `플레이스토어에서 정보 찾는 중… ${Math.min(i + 40, pkgs.length)}/${pkgs.length}`;
  }
  return res;
}
const minePkgs = () => new Map([...items.values()].filter(i => i.pkg).map(i => [i.pkg, i]));
async function startImport(text) {
  openImport();
  const found = parseAppList(text || '');
  if (!found.size) { $('#impMsg').textContent = '앱 목록에서 패키지 이름을 찾지 못했어요. AppShelf에서 JSON·CSV로 내보내거나 텍스트로 공유해 주세요.'; return; }
  const pkgs = [...found.keys()];
  imp = { rows: pkgs.map(pkg => ({ pkg, name: found.get(pkg) || pkg, icon: '', cat: '', game: false, pick: false })), gamesOnly: true };
  $('#impMsg').textContent = `앱 ${pkgs.length}개를 찾았어요. 플레이스토어에서 정보 찾는 중…`; renderImport();
  const info = await lookupPlay(pkgs), mine = minePkgs(); await loadApk().catch(() => { });
  for (const r of imp.rows) {
    const x = info[r.pkg];
    if (x) { r.name = x.name || r.name; r.icon = safeUrl(x.icon) ? x.icon : ''; r.cat = x.cat || ''; }
    r.apk = apkMatch(r.name); if (r.apk && !r.icon) r.icon = apkOk(r.apk.img);
    r.game = /^GAME/.test(r.cat) || !!r.apk; r.known = !!x || !!r.apk; r.had = mine.has(r.pkg); r.pick = r.game && !r.had;
  }
  imp.rows.sort((a, b) => (b.game - a.game) || (a.had - b.had) || a.name.localeCompare(b.name, 'ko'));
  const gone = [...mine.values()].filter(i => !found.has(i.pkg) && i.status !== 'done');
  imp.gone = gone;
  $('#impMsg').textContent = `게임 ${imp.rows.filter(r => r.game).length}개 · 플레이스토어에 없는 앱 ${imp.rows.filter(r => !r.known).length}개 (게임이면 직접 체크해 주세요)`;
  renderImport();
}
function renderImport() {
  if (!imp) { $('#impList').innerHTML = ''; return; }
  const rows = imp.rows.filter(r => !imp.gamesOnly || r.game || !r.known || r.pick);
  $('#impList').innerHTML = rows.map(r => `<label class="irow ${r.had ? 'had' : ''}"><input type="checkbox" data-ipkg="${esc(r.pkg)}" ${r.pick ? 'checked' : ''} ${r.had ? 'disabled' : ''}>
    ${r.icon ? `<img src="${esc(r.icon)}" alt="">` : '<span class="noicon"></span>'}
    <span class="it">${r.known ? `<b>${esc(r.name)}</b>` : `<input class="iname" data-iname="${esc(r.pkg)}" value="${esc(r.name)}" aria-label="이름">`}<small>${r.had ? '이미 담음' : r.apk ? 'apkvision 게임' : r.game ? (PLAY_G[r.cat] || '게임') : r.known ? '게임 아님' : '플레이스토어에 없음'} · ${esc(r.pkg)}</small></span></label>`).join('');
  const n = imp.rows.filter(r => r.pick).length;
  $('#impGo').textContent = n ? `선택한 ${n}개 담기` : '담을 게임을 골라 주세요'; $('#impGo').disabled = !n;
  $('#impGone').hidden = !imp.gone?.length;
  if (imp.gone?.length) $('#impGone').innerHTML = `폰에서 지운 것 같은 게임 ${imp.gone.length}개: ${imp.gone.slice(0, 5).map(i => esc(i.title)).join(', ')}${imp.gone.length > 5 ? ' …' : ''} <button type="button" class="linkBtn" id="impDone">"다 했음"으로 옮기기</button>`;
}
function openImport() {
  imp = null; $('#impText').value = ''; $('#impList').innerHTML = ''; $('#impMsg').textContent = 'AppShelf에서 공유하거나, 내보낸 내용을 붙여넣거나, 파일을 골라 주세요.';
  $('#impGo').disabled = true; $('#impGone').hidden = true; $('#setDlg').classList.remove('on'); $('#impDlg').classList.add('on');
}
$('#impBtn').addEventListener('click', () => { if (!APP) return openImport(); try { startImport(JSON.parse(APP.installedApps() || '[]').map(a => `${a.pkg} ${a.name}`).join('\n')); } catch (e) { openImport(); } });
$('#impClose').addEventListener('click', () => { $('#impDlg').classList.remove('on'); if (APP && imp && !Array.isArray(apk.apps)) { apk.apps = imp.rows.map(r => r.pkg); saveSettings(true); } });
$('#impDlg').addEventListener('click', e => { if (e.target.id === 'impDlg') $('#impDlg').classList.remove('on'); });
$('#impParse').addEventListener('click', () => startImport($('#impText').value));
$('#impFile').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) startImport(await f.text()); });
$('#impOnly').addEventListener('change', e => { if (imp) { imp.gamesOnly = e.target.checked; renderImport(); } });
$('#impList').addEventListener('input', e => { const n = e.target.closest('[data-iname]'); if (!n || !imp) return; const r = imp.rows.find(x => x.pkg === n.dataset.iname); if (r) r.name = n.value; });
$('#impList').addEventListener('change', e => { const c = e.target.closest('[data-ipkg]'); if (!c || !imp || c.matches('[data-iname]')) return; const r = imp.rows.find(x => x.pkg === c.dataset.ipkg); if (r) { r.pick = c.checked; renderImport(); } });
$('#impGone').addEventListener('click', async e => { if (e.target.id !== 'impDone' || !imp) return; for (const i of imp.gone) await patch(i.id, { status: 'done' }); toast(`${imp.gone.length}개를 다 했음으로 옮겼어요`); imp.gone = []; renderImport(); });
// 설치된 게임 하나를 내 목록에 담기 (apkvision 게임이면 먼저 담아 둔 항목에 합침). 새로 만든 항목 id를 돌려줌
async function addInstalled(r, k = 0) {
  const prev = r.apk && myApk(r.apk);
  if (prev && !prev.pkg) { await patch(prev.id, { pkg: r.pkg, img: prev.img || r.icon, status: prev.status === 'done' ? 'want' : prev.status, ref: { ...(prev.ref || {}), src: 'apkvision', id: r.apk.id }, upd: Date.now() }); return { merged: prev.id }; }
  const ag = r.apk, id = newId();
  await put({ id, title: r.name, type: 'game', sub: 'mobile', pkg: r.pkg, img: r.icon, genres: PLAY_G[r.cat] ? [PLAY_G[r.cat]] : ag && GENRE_VOCAB.mobile.includes(ag.genre) ? [ag.genre] : [], status: 'want', why: '내 폰에 설치된 게임', whyAuto: true, metaAuto: true, time: 1, energy: 1, prog: '', due: '', created: Date.now() - k, ...(ag ? { ref: { src: 'apkvision', id: ag.id }, src: 'apkvision' } : {}) });
  return { added: id };
}
$('#impGo').addEventListener('click', async () => {
  if (!imp) return; const pick = imp.rows.filter(r => r.pick && !r.had); let k = 0;
  for (const r of pick) await addInstalled(r, k++);
  if (APP) { apk.apps = (imp.rows || []).map(r => r.pkg); saveSettings(true); }
  $('#impDlg').classList.remove('on'); toast(`모바일 게임 ${pick.length}개를 담았어요`);
});
/* ---------- 앱 안에서: 설치·삭제를 열 때마다 자동 반영 ----------
   지난번에 본 패키지 목록(prefs.apk.apps)과 비교해서 새로 깔린 게임은 담고, 지운 게임은 다 했음으로 */
async function syncInstalled() {
  if (!APP) return;
  let list; try { list = JSON.parse(APP.installedApps() || '[]'); } catch (e) { return; }
  const now = new Set(list.map(a => a.pkg));
  if (!Array.isArray(apk.apps) && !list.length) { apk.apps = []; saveSettings(true); return; }
  if (!Array.isArray(apk.apps)) { // 처음: 무엇을 담을지 직접 고르게 (지금 가져오기 창 그대로)
    return startImport(list.map(a => `${a.pkg} ${a.name}`).join('\n'));
  }
  const seen = new Set(apk.apps), fresh = list.filter(a => !seen.has(a.pkg) && !minePkgs().has(a.pkg));
  const gone = [...minePkgs().values()].filter(i => !now.has(i.pkg) && i.status !== 'done');
  apk.apps = [...now]; saveSettings(true);
  if (!fresh.length && !gone.length) return;
  await loadApk().catch(() => { });
  const info = fresh.length ? await lookupPlay(fresh.map(a => a.pkg)) : {};
  const undo = [];
  let n = 0;
  for (const a of fresh) {
    const x = info[a.pkg], r = { pkg: a.pkg, name: (x && x.name) || a.name, icon: x && safeUrl(x.icon) ? x.icon : '', cat: (x && x.cat) || '' };
    r.apk = apkMatch(a.name) || (x && apkMatch(x.name)); if (r.apk && !r.icon) r.icon = apkOk(r.apk.img);
    if (!(/^GAME/.test(r.cat) || r.apk || a.game)) continue; // 게임만
    const res = await addInstalled(r, n++);
    if (res.added) { undo.push(['del', res.added]); if (!r.icon) { try { const d = APP.appIcon(a.pkg); if (d) { const b = await (await fetch(d)).blob(); setImage(res.added, new File([b], 'icon.png', { type: 'image/png' }), null, true); } } catch (e) { } } }
    else undo.push(['unpkg', res.merged]);
  }
  for (const i of gone) { undo.push(['status', i.id, i.status]); await patch(i.id, { status: 'done', upd: Date.now() }); }
  const msg = [n ? `새 게임 ${n}개 담음` : '', gone.length ? `지운 게임 ${gone.length}개 다 했음으로` : ''].filter(Boolean).join(' · ');
  if (msg) toast(msg, '되돌리기', async () => {
    for (const [t, id, st] of undo) { if (t === 'del') await del(id); else if (t === 'unpkg') await patch(id, { pkg: '' }); else await patch(id, { status: st }); }
    toast('되돌렸어요');
  }, 10000);
}
// 안드로이드 공유로 들어온 목록 (서비스워커가 잠깐 보관해 둠)
// 공유로 들어온 텍스트: 네이버 지도 장소면 '같이 시간 나면'에 담기, 아니면 폰 게임 가져오기
function sharedIn(text) {
  // GPX 파일(에브리트레일·트랭글 등) → 같이 시간 나면의 걷기 코스 선으로
  if (/<gpx[\s>]/i.test(text || '')) { if (!location.hash.startsWith('#out')) location.hash = '#out'; openGpxShare(text); return; }
  if (isEtShare(text)) { if (!location.hash.startsWith('#out')) location.hash = '#out'; openEtShare(text); return; }
  if (isNaverShare(text)) { if (!location.hash.startsWith('#out')) location.hash = '#out'; openNaverShare(text); }
  else startImport(text);
}
async function takeShared() {
  try {
    const c = await caches.open('jjam-share'), r = await c.match('payload'); if (!r) return false;
    const text = await r.text(); await c.delete('payload');
    history.replaceState(null, '', location.pathname); sharedIn(text); return true;
  } catch (e) { return false; }
}

/* ---------- 장르 채우기: 장르 정보가 없는 기존 항목을 조용히 채움 (한 번에 최대 40개) ---------- */
async function backfillGenres() {
  const todo = [...items.values()].filter(i => !Array.isArray(i.genres) && (i.type === 'tv' || (i.type === 'game' && i.sub !== 'mobile'))).slice(0, 40);
  for (const it of todo) {
    try {
      if (it.type === 'tv' && settings.tmdb) {
        const m = await matchKo(it.title);
        await patch(it.id, m ? { genres: genresTmdb(m.genre_ids), sub: it.sub || (m.media_type === 'movie' ? 'movie' : 'drama'), ref: it.ref || { src: 'tmdb', type: m.media_type, id: m.id } } : { genres: [] });
      } else if (it.type === 'game' && settings.rawg) {
        const r = (await searchRAWG(it.title))[0];
        await patch(it.id, { genres: r?.meta?.genres || [] });
      }
    } catch (e) { }
    await new Promise(r => setTimeout(r, 250));
  }
}

/* ---------- boot ---------- */
async function start() {
  $('#loginGate').hidden = true; $('#app').hidden = false;
  // 마지막에 보던 모드로 열기 (공유로 열렸거나 주소에 화면이 정해져 있으면 그대로)
  try { const m = localStorage.getItem('jjam-mode'); if (!location.hash && !location.search && (m === 'out' || m === 'phone')) history.replaceState(null, '', '#' + m); } catch (e) { }
  loadCache(); render(); status('불러오는 중…');
  await Promise.all([loadAll(), loadSettings()]); subscribe(); loadAir(); loadPoe(); setTimeout(findOtt, 3000);
  startOut(sb, user, toast);
  startPhone(sb, user, { toast, items, APP, isAndroid, filesOf, hasNook, launchUrl, loading: () => loadingP }).catch(e => console.error('폰으로:', e));
  if (location.hash === '#import') { location.hash = ''; await takeShared(); }
  if (APP) { window.jjamTakeShared = () => { const t = APP.takeShared(); if (t) { route(); sharedIn(t); return true; } return false; }; if (!window.jjamTakeShared()) setTimeout(() => { syncInstalled(); setTimeout(() => syncComics().catch(() => { }).then(nookProgress).then(fillComicCovers), 1500); }, 1200); document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => Promise.resolve(loadingP).catch(() => { }).then(() => { syncInstalled(); syncComics().catch(() => { }).then(nookProgress); }), 0); }); /* 목록을 다시 받은 뒤에 맞춤 (동시에 하면 바꾼 게 덮어써짐) */ }
  // 공유 메뉴로 들어온 텍스트 (GET: ./?title=&text=&url=)
  const sp = new URLSearchParams(location.search);
  if (sp.has('text') || sp.has('title')) { const t = [sp.get('title'), sp.get('text'), sp.get('url')].filter(Boolean).join('\n'); history.replaceState(null, '', location.pathname); if (t) { route(); sharedIn(t); } }
  route();
  setTimeout(backfillGenres, 1500);
  if (!settings.tmdb && !settings.rawg) toast('⚙ 설정에서 TMDB·RAWG 키를 넣으면 표지가 자동으로 들어가요', '설정 열기', () => $('#setBtn').click());
}
(async () => {
  if (!SUPABASE_URL || !SUPABASE_KEY) { $('#setupGate').hidden = false; return; }
  // 앱에서 보낸 로그인 메일의 링크는 크롬에서 열림 → 로그인 정보를 앱으로 넘겨줌 (메일 문구를 못 고쳐도 앱 로그인이 되게)
  if (isAndroid && !APP && /access_token=/.test(location.hash)) {
    const auth = location.hash.slice(1), fromApp = new URLSearchParams(location.search).get('app') === '1';
    const toApp = fromApp || await new Promise(res => {
      $('#loginGate').hidden = false; $('#loginForm').hidden = true; $('#appHand').hidden = false;
      $('#appHandGo').onclick = () => res(true); $('#appHandStay').onclick = () => res(false);
    });
    if (toApp) { // 크롬은 사람이 누른 링크로만 앱을 열어 줘서, 누를 버튼을 보여 줌
      history.replaceState(null, '', location.pathname);
      const href = `intent://login?a=${encodeURIComponent(auth)}#Intent;scheme=jjam;package=io.github.cywc3.jjam;end`;
      $('#loginGate').hidden = false; $('#loginForm').hidden = true; $('#appHand').hidden = false;
      $('#appHand').innerHTML = `<div class="logo disp"><i></i>짬 나면</div><h1>앱으로 돌아가서 로그인</h1><p class="mute">아래 버튼을 누르면 짬 나면 앱이 열리면서 로그인돼요. 그다음 이 창은 닫아도 돼요.</p><a class="btn pri" href="${esc(href)}">짬 나면 앱 열기</a>`;
      return;
    }
    $('#appHand').hidden = true; $('#loginForm').hidden = false; $('#loginGate').hidden = true;
  }
  sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  if (APP) { $('#codeRow').hidden = false; $('#pwRow').hidden = false; } // 앱: 비밀번호 로그인, 받은 메일의 링크 주소 붙여넣기
  $('#pwBtn').addEventListener('click', async () => {
    const email = $('#loginEmail').value.trim(), password = $('#loginPw').value;
    if (!email || !password) return $('#loginMsg').textContent = '이메일과 비밀번호를 넣어 주세요.';
    $('#loginMsg').textContent = '확인 중…';
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) $('#loginMsg').textContent = /Invalid login/i.test(error.message) ? '이메일이나 비밀번호가 맞지 않아요. 비밀번호는 PC나 크롬의 짬 나면 → ⚙ 설정에서 먼저 정해 주세요.' : '로그인 실패: ' + error.message;
  });
  const { data: { session } } = await sb.auth.getSession();
  if (session) { user = session.user; start(); }
  else $('#loginGate').hidden = false;
  sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_IN' && !user && s) { user = s.user; history.replaceState(null, '', location.pathname); start(); } });
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault(); const email = $('#loginEmail').value.trim();
    $('#loginMsg').textContent = '보내는 중…';
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + (APP ? '?app=1' : '') } });
    $('#loginMsg').textContent = error ? '실패: ' + error.message : APP ? '메일의 Sign in 링크를 누른 뒤, 크롬에서 "짬 나면 앱 열기"를 눌러 주세요. 잘 안 되면 링크를 길게 눌러 주소를 복사해 아래에 붙여 넣어도 돼요.' : '메일함을 확인해 주세요. 링크를 누르면 바로 로그인돼요. 메일에 숫자 코드가 있으면 아래에 넣어도 돼요.';
    if (!error) $('#codeRow').hidden = false;
  });
  $('#codeBtn').addEventListener('click', async () => {
    const raw = $('#loginCode').value.trim(), email = $('#loginEmail').value.trim();
    let error;
    $('#loginMsg').textContent = '확인 중…';
    const m = raw.match(/[?&]token=([^&\s]+)/), ty = (raw.match(/[?&]type=([a-z_]+)/) || [])[1];
    if (m) { // 메일의 로그인 링크 주소를 붙여 넣은 경우 (종류 이름이 버전마다 달라서 차례로 시도)
      const th = decodeURIComponent(m[1]);
      for (const type of [ty === 'signup' ? 'signup' : 'magiclink', 'email']) { ({ error } = await sb.auth.verifyOtp({ token_hash: th, type })); if (!error) break; }
    }
    else {
      const token = raw.replace(/\D/g, '');
      if (!email || token.length < 6) return $('#loginMsg').textContent = '메일의 Sign in 링크 주소를 붙여 넣거나 숫자 코드를 넣어 주세요.';
      ({ error } = await sb.auth.verifyOtp({ email, token, type: 'email' }));
    }
    if (error) $('#loginMsg').textContent = '이 링크로는 로그인할 수 없어요(이미 눌렀거나 시간이 지난 링크): ' + error.message;
  });
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });

/* 앱: 창(설정·편집·가져오기 등)이 열려 있을 때는 아래로 당겨 새로고침이 되지 않게 앱에 알려 줌 */
if (APP && APP.setModal) {
  let last = null;
  const upd = () => { const m = !!document.querySelector('.dlg.on, .adlg'); if (m !== last) { last = m; APP.setModal(m); } };
  new MutationObserver(upd).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); upd();
}

/* ---------- 모바일 게임 플레이타임 (앱: 안드로이드 '사용 정보 접근') ---------- */
const dkey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 && m < 600 ? ` ${m % 60}분` : ''}` : `${m}분`;
function playOf(it) {
  const p = it.play; if (!p) return null;
  const d = p.d || {}, sum = Object.values(d).reduce((a, b) => a + b, 0);
  const wk = new Date(); wk.setDate(wk.getDate() - 6); const wk0 = dkey(wk);
  const week = Object.entries(d).filter(([k]) => k >= wk0).reduce((a, [, v]) => a + v, 0);
  return { total: Math.max(p.t || 0, sum), week, last: p.last || 0, d };
}
function playLine(it) {
  const p = playOf(it); if (!p || !p.total) return '';
  const h = m => m >= 60 ? `${Math.floor(m / 60)}시간` : `${m}분`;
  return `<span class="pplay">🕹 ${h(p.total)}${p.week ? ` · 이번 주 ${h(p.week)}` : ''}</span>`;
}
function agoTxt(t) {
  const days = Math.floor((Date.now() - t) / 86400000);
  return days <= 0 ? '오늘' : days === 1 ? '어제' : days < 30 ? `${days}일 전` : `${Math.floor(days / 30)}달 전`;
}
function drawPlay(it) {
  const p = playOf(it), box = $('#fPlay');
  if (!p || !p.total) { box.hidden = true; return; }
  const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return [d, p.d[dkey(d)] || 0]; });
  const max = Math.max(30, ...days.map(x => x[1]));
  $('#fPlayBars').innerHTML = days.map(([d, m]) => `<div class="pbar" title="${d.getMonth() + 1}/${d.getDate()} ${hm(m)}"><i style="height:${Math.round(m / max * 100)}%"></i><small>${'일월화수목금토'[d.getDay()]}</small></div>`).join('');
  $('#fPlaySum').textContent = `총 ${hm(p.total)} · 최근 7일 ${hm(p.week)}${p.last ? ` · 마지막으로 한 날 ${agoTxt(p.last)}` : ''}`;
  box.hidden = false;
}
let playBusy = false;
async function syncPlay() {
  if (!APP || !APP.usage || playBusy) return;
  if (!APP.hasUsage()) { $('#playBtn').hidden = false; askPlayOnce(); return; }
  $('#playBtn').hidden = true;
  const mine = [...items.values()].filter(i => i.pkg && /^[\w.]+$/.test(i.pkg) && !i.trash);
  if (!mine.length) return;
  playBusy = true;
  try {
    let u = {}; try { u = JSON.parse(APP.usage(JSON.stringify([...new Set(mine.map(i => i.pkg))])) || '{}'); } catch (e) { }
    const old = dkey(new Date(Date.now() - 400 * 86400000));
    for (const it of mine) {
      const x = u[it.pkg]; if (!x) continue;
      const cur = items.get(it.id); if (!cur) continue;
      const p = { d: { ...(cur.play?.d || {}) }, t: cur.play?.t || 0, last: cur.play?.last || 0 };
      for (const [k, v] of Object.entries(x.d || {})) if (v > (p.d[k] || 0)) p.d[k] = v;
      for (const k of Object.keys(p.d)) if (k < old || !p.d[k]) delete p.d[k];
      p.t = Math.max(p.t, Math.round((x.total || 0) / 60000));
      p.last = Math.max(p.last, x.last || 0);
      if (JSON.stringify(p) !== JSON.stringify({ d: cur.play?.d || {}, t: cur.play?.t || 0, last: cur.play?.last || 0 })) {
        const ch = { play: p };
        // 하고 싶음에 있던 게임을 오늘 10분 넘게 했으면 하는 중으로
        if (cur.status === 'want' && (p.d[dkey(new Date())] || 0) >= 10) { ch.status = 'doing'; toast(`${cur.title}: 하는 중으로 옮겼어요`); }
        await patch(it.id, ch);
      }
    }
    staleAsk();
  } finally { playBusy = false; }
}
// 하는 중인데 2주 넘게 안 한 게임: 하다 만 것으로 옮길지 한 번만 물어봄
function staleAsk() {
  const now = Date.now();
  const s = [...items.values()].find(i => i.pkg && i.status === 'doing' && i.play?.last && now - i.play.last > 14 * 86400000 && i.play.asked !== i.play.last);
  if (!s) return;
  patch(s.id, { play: { ...s.play, asked: s.play.last } });
  toast(`${s.title}: ${agoTxt(s.play.last)}부터 안 했어요`, '하다 만 것으로', async () => { await patch(s.id, { status: 'paused' }); toast('하다 만 것으로 옮겼어요'); }, 12000);
}
function askPlayOnce() {
  try { if (localStorage.getItem('jjam-playask')) return; localStorage.setItem('jjam-playask', '1'); } catch (e) { return; }
  if (![...items.values()].some(i => i.pkg)) return;
  toast('게임 플레이타임을 보려면 사용 정보 접근을 켜 주세요', '켜기', () => APP.askUsage(), 12000);
}
$('#playBtn').addEventListener('click', () => { if (APP?.askUsage) { APP.askUsage(); toast("목록에서 '짬 나면'을 켜고 돌아오세요"); } });

/* ---------- 앱 새 버전: Releases 의 최신 APK 를 받아 바로 설치 ---------- */
const REL = 'https://api.github.com/repos/cywc3/jjam/releases/latest';
function myCode() {
  if (!APP) return 0;
  if (APP.versionCode) return +APP.versionCode() || 0;
  const m = String(APP.version?.() || '').match(/^1\.0\.(\d+)/); return m ? +m[1] : 0;
}
async function checkUpdate() {
  if (!APP) return;
  let r = null;
  try { const c = JSON.parse(sessionStorage.getItem('jjam-rel') || 'null'); if (c && Date.now() - c.at < 3600000) r = c.r; } catch (e) { }
  if (!r) {
    try {
      const j = await (await fetch(REL, { headers: { accept: 'application/vnd.github+json' } })).json();
      const a = (j.assets || []).find(x => /\.apk$/.test(x.name));
      const m = String(j.tag_name || '').match(/^app-v1\.0\.(\d+)$/);
      if (!a || !m) return;
      r = { n: +m[1], url: a.browser_download_url, notes: j.name || '' };
      try { sessionStorage.setItem('jjam-rel', JSON.stringify({ at: Date.now(), r })); } catch (e) { }
    } catch (e) { return; }
  }
  const mine = myCode();
  if (!mine || r.n <= mine) { $('#updBar').hidden = true; return; }
  try { if (sessionStorage.getItem('jjam-updlater') === String(r.n)) return; } catch (e) { }
  upd = r;
  $('#updMsg').textContent = `새 버전(1.0.${r.n})이 나왔어요`;
  $('#updGo').disabled = false; $('#updGo').textContent = '설치';
  $('#updBar').hidden = false;
}
let upd = null;
window.jjamUpd = (st, v) => {
  if (st === 'p') { $('#updMsg').textContent = `받는 중… ${v}%`; }
  else if (st === 'ok') { $('#updMsg').textContent = '설치 화면에서 "업데이트"를 눌러 주세요'; $('#updGo').disabled = false; $('#updGo').textContent = '다시 설치'; }
  else if (st === 'err') { $('#updMsg').textContent = '받지 못했어요: ' + v; $('#updGo').disabled = false; $('#updGo').textContent = '다시 시도'; }
};
$('#updGo').addEventListener('click', () => {
  if (!upd) return;
  if (!APP.installUpdate) { APP.openExternal(upd.url); toast('크롬에서 받은 파일을 열어 설치해 주세요. 다음부터는 앱 안에서 바로 설치돼요', '', null, 10000); return; }
  const r = APP.installUpdate(upd.url);
  if (r === 'perm') toast("'이 출처 허용'을 켜고 돌아와서 설치를 다시 눌러 주세요", '', null, 10000);
  else if (r === 'start') { $('#updGo').disabled = true; $('#updMsg').textContent = '받는 중…'; }
  else toast('설치 파일 주소가 이상해요');
});
$('#updLater').addEventListener('click', () => { $('#updBar').hidden = true; try { sessionStorage.setItem('jjam-updlater', String(upd?.n || '')); } catch (e) { } });
if (APP) {
  setTimeout(() => { checkUpdate(); syncPlay(); }, 2500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => { Promise.resolve(loadingP).catch(() => { }).then(() => { syncPlay(); checkUpdate(); }); }, 600); });
}
