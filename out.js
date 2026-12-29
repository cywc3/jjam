// 같이 시간 나면 — 같이 갈 곳(등산·트래킹·쇼핑·카페·맛집)을 모아 두고, 반나절·하루 코스로 묶기
import * as CFG from './config.js';
import { parseGpx, simplify, stats as trackStats, elevSvg, nearestOn, osmTrack, hav } from './track.js';
const KAKAO_KEY = CFG.KAKAO_JS_KEY || '';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https:\/\/[^\s'"()<>\\]+$/.test(u || '') ? u : '';
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const CATS = {
  hike: { n: '등산', c: '#2f8f4e', e: '⛰' },
  trek: { n: '트래킹', c: '#13a06f', e: '🥾' },
  shop: { n: '쇼핑', c: '#7a5cff', e: '🛍' },
  cafe: { n: '카페', c: '#b0703a', e: '☕' },
  food: { n: '맛집', c: '#e8433a', e: '🍽' },
  show: { n: '공연·볼거리', c: '#d6336c', e: '🎭' },
};
const isWalk = c => c === 'hike' || c === 'trek'; // 제목 + 위치를 따로 받는 종류

let sb = null, user = null, toast = () => { }, ready = false, local = false;
const places = new Map(); // 장소 + 저장한 코스(cat: 'course')
let oFilt = 'all';

/* ---------- 저장 (Supabase places 테이블, 없으면 이 기기에만) ---------- */
const cacheKey = () => 'jjam-out-' + (user?.id || 'x');
function saveCache() { try { localStorage.setItem(cacheKey(), JSON.stringify([...places.values()])); } catch (e) { } }
function loadCache() { try { for (const p of JSON.parse(localStorage.getItem(cacheKey()) || '[]')) places.set(p.id, p); } catch (e) { } }
const noTable = e => /places|relation|schema cache|PGRST205|42P01/i.test((e?.code || '') + ' ' + (e?.message || ''));
function warnLocal() {
  local = true; $('#oWarn').hidden = false;
}
async function put(p) {
  p.upd = Date.now(); places.set(p.id, p); saveCache(); render();
  if (local) return;
  const { error } = await sb.from('places').upsert({ id: p.id, user_id: user.id, data: p, updated_at: new Date().toISOString() });
  if (error) { if (noTable(error)) warnLocal(); else toast('저장에 실패했어요: ' + error.message); }
}
async function del(id) {
  places.delete(id); saveCache(); render();
  if (local) return;
  const { error } = await sb.from('places').delete().eq('id', id);
  if (error && !noTable(error)) toast('삭제 실패: ' + error.message);
}
async function loadAll() {
  const { data, error } = await sb.from('places').select('id,data');
  if (error) { if (noTable(error)) warnLocal(); return; }
  local = false; $('#oWarn').hidden = true;
  // 테이블이 생기기 전에 이 기기에만 저장해 둔 것은 올려 줌
  const remote = new Set(data.map(r => r.id)), pending = [...places.values()].filter(p => !remote.has(p.id) && p.localOnly);
  places.clear(); for (const r of data) if (r.data) places.set(r.id, { ...r.data, id: r.id });
  for (const p of pending) { delete p.localOnly; put(p); }
  // 예전에 경유지로 만들어 저장한 선은 지움 (정확도가 낮아 기능을 뺌)
  for (const p of [...places.values()]) if (p.track?.src === 'auto' || (p.track?.src === 'made' && trackStats(p.track.points).dist < 200)) { const { track, ...rest } = p; put(rest); }
  saveCache(); render();
}
function subscribe() {
  sb.channel('places-' + user.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'places', filter: 'user_id=eq.' + user.id }, p => {
      if (p.eventType === 'DELETE') places.delete(p.old.id);
      else if (p.new?.data) { const cur = places.get(p.new.id); if (!cur || (p.new.data.upd || 0) >= (cur.upd || 0)) places.set(p.new.id, { ...p.new.data, id: p.new.id }); }
      saveCache(); render();
    }).subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !local) loadAll(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(etReturnPrompt, 400); });
  window.addEventListener('focus', () => setTimeout(etReturnPrompt, 400));
}

/* ---------- 카카오 장소 검색 (JS SDK, 도메인 등록된 키) ---------- */
let kakaoP = null;
function kakao() {
  return kakaoP ||= new Promise((res, rej) => {
    if (!KAKAO_KEY) return rej(new Error('config.js에 KAKAO_JS_KEY가 없어요'));
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(KAKAO_KEY)}&libraries=services&autoload=false`;
    s.onload = () => { try { window.kakao.maps.load(() => res(window.kakao)); } catch (e) { rej(e); } };
    s.onerror = () => rej(new Error('카카오 지도를 불러오지 못했어요 (카카오맵 사용 설정·도메인 등록 확인)'));
    document.head.append(s);
  }).catch(e => { kakaoP = null; throw e; });
}
const fromKakao = d => ({ name: d.place_name, addr: d.road_address_name || d.address_name, jibun: d.address_name, lat: +d.y, lng: +d.x, kakao: d.place_url, kcat: d.category_name || '', code: d.category_group_code || '', kid: d.id });
// o: { at:{lat,lng}, radius, code, sort:'dist'|'acc' }
async function kSearch(q, o = {}) {
  const k = await kakao(), S = k.maps.services, ps = new S.Places(), opt = { size: 15 };
  if (o.at) { opt.location = new k.maps.LatLng(o.at.lat, o.at.lng); if (o.radius) opt.radius = Math.min(20000, o.radius); opt.sort = o.sort === 'dist' ? S.SortBy.DISTANCE : S.SortBy.ACCURACY; }
  if (o.code) opt.category_group_code = o.code;
  if (o.page) opt.page = o.page;
  return new Promise((res, rej) => ps.keywordSearch(q, (data, st) => st === S.Status.OK ? res(data.map(fromKakao)) : st === S.Status.ZERO_RESULT ? res([]) : rej(new Error('카카오 검색 실패')), opt));
}
function guessCat(x) {
  const t = (x.kcat || '') + ' ' + x.name;
  if (x.code === 'CE7' || /카페|커피|디저트|베이커리/.test(t)) return 'cafe';
  if (x.code === 'FD6' || /음식점/.test(t)) return 'food';
  if (x.code === 'CT1' || /문화,예술|공연|전시|미술관|박물관|갤러리|극장|아트홀|아트센터|콘서트홀|과학관|아쿠아리움|테마파크/.test(t)) return 'show';
  if (/둘레길|산책로|트레킹|트래킹|걷기|올레|숲길|공원|수목원/.test(t)) return 'trek';
  if (/(^|>|\s)산(\s|$)|봉$|등산|국립공원|자연,명소/.test(t)) return 'hike';
  if (/쇼핑|백화점|아울렛|소품|마트|시장|서점|편집숍|패션/.test(t)) return 'shop';
  return null;
}
const region = a => (a || '').split(/\s+/).slice(1, 3).join(' ');

/* ---------- 네이버 지도 공유 텍스트 → 이름·주소·링크 ---------- */
// 예: "[네이버 지도]\n시흥프리미엄아울렛\n경기 시흥시 서해안로 699\nhttps://naver.me/xxxx"
const NAVER_RE = /https:\/\/(?:naver\.me|(?:m\.)?map\.naver\.com|(?:m\.)?place\.naver\.com)\/[^\s'"<>]+/;
export const isNaverShare = t => NAVER_RE.test(t || '');
function parseNaver(text) {
  const m = (text || '').match(NAVER_RE); if (!m) return null;
  const lines = text.replace(m[0], '\n').split(/\n+/).map(l => l.trim()).filter(l => l && !/^\[?(네이버\s*지도|NAVER\s*Map)\]?$/i.test(l));
  const isAddr = l => /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|충청|전북|전남|전라|경북|경남|경상|제주)/.test(l) && /\d/.test(l);
  const addr = lines.find(isAddr) || '', name = (lines.find(l => !isAddr(l)) || '').replace(/^\[|\]$/g, '').slice(0, 80);
  return { url: m[0], name, addr };
}
async function geocode(addr) {
  const k = await kakao(), S = k.maps.services;
  return new Promise(res => new S.Geocoder().addressSearch(addr, (d, st) => res(st === S.Status.OK && d[0] ? { lat: +d[0].y, lng: +d[0].x, addr: d[0].road_address?.address_name || d[0].address_name, jibun: d[0].address?.address_name || d[0].address_name } : null)));
}
const bigrams = t => { t = (t || '').replace(/[\s()·\-]/g, ''); const a = []; for (let i = 0; i < t.length - 1; i++) a.push(t.slice(i, i + 2)); return a; };
const likeName = (a, b) => { const A = bigrams(a), B = new Set(bigrams(b)); return A.length ? A.filter(x => B.has(x)).length / A.length : 0; };
// 네이버 이름·주소로 카카오의 같은 장소를 찾음 (주소 → 좌표 → 그 근처에서 이름 비슷한 곳). 못 찾으면 주소 좌표만
async function matchNaver(n) {
  let at = n.addr ? await geocode(n.addr).catch(() => null) : null;
  const q = n.name || n.addr; if (!q) return at ? { name: n.name, ...at } : null;
  let r = await kSearch(q, at ? { at, radius: 1000, sort: 'dist' } : {}).catch(() => []);
  if (!r.length && at) r = await kSearch(n.name.split(/\s+/)[0], { at, radius: 500, sort: 'dist' }).catch(() => []);
  const best = r.map(x => ({ x, s: likeName(n.name, x.name) + likeName(x.name, n.name) - (at ? dist(at, x) / 2000 : 0) })).sort((a, b) => b.s - a.s)[0];
  if (best && (best.s > 0.5 || (at && dist(at, best.x) < 150))) return best.x;
  return at ? { name: n.name, ...at } : r[0] || null;
}

/* ---------- 공공 걷기·등산 코스 (data/trails.json: 국립공원 탐방코스 · 전국길관광정보 · 두루누비) ---------- */
// t: { id, s:'np'|'walk'|'dn', k:'hike'|'trek', n:이름, g:공원·지자체·길, km, m:분, lv:1~3, cy, st:출발지, sa:출발 주소, en:도착지, via:경유, pk:주차장, rg:'경기 성남시', at:[lat,lng], d:소개 }
let trailsP = null;
const loadTrails = () => (trailsP ||= fetch('data/trails.json').then(r => { if (!r.ok) throw new Error('코스 데이터를 못 불러왔어요'); return r.json(); }).catch(e => { trailsP = null; throw e; }));
const LVN = { 1: '쉬움', 2: '보통', 3: '어려움' }, SRC = { np: '국립공원', walk: '지역 걷기길', dn: '코리아둘레길' };
export const dur = m => !m ? '' : m < 60 ? m + '분' : Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : '');
const trailLine = t => [t.km ? t.km + 'km' : '', dur(t.m), LVN[t.lv] || '', t.cy === '순환' ? '순환' : ''].filter(Boolean).join(' · ');
const tnorm = s => (s || '').toLowerCase().replace(/[\s·\-()~,]/g, '');
async function searchTrails(q, cat) {
  const T = await loadTrails(), nq = tnorm(q); if (!nq) return [];
  const words = q.trim().split(/\s+/).map(tnorm).filter(Boolean);
  return T.map(t => {
    const name = tnorm(t.n), all = name + tnorm(t.g) + tnorm(t.rg) + tnorm(t.st) + tnorm(t.d);
    if (!words.every(w => all.includes(w))) return null;
    const sc = (name.startsWith(nq) ? 0 : name.includes(nq) ? 1 : 2) + (cat && t.k !== cat ? 0.5 : 0) + (t.s === 'np' ? 0 : 0.2) - (t.gpx ? 0.3 : 0);
    return { t, sc };
  }).filter(Boolean).sort((a, b) => a.sc - b.sc || (a.t.km || 99) - (b.t.km || 99)).slice(0, 10)
    .map(({ t }) => ({ name: t.n, label: t.n, sub: [trailLine(t), t.rg || t.g, SRC[t.s]].filter(Boolean).join(' · '), cat: t.k, trail: t }));
}
const SIDO = { '서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천', '광주광역시': '광주', '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종', '경기도': '경기', '강원특별자치도': '강원', '강원도': '강원', '충청북도': '충북', '충청남도': '충남', '전북특별자치도': '전북', '전라북도': '전북', '전라남도': '전남', '전남광주통합특별시': '전남', '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주' };
async function regionOf(at) {
  const k = await kakao(), S = k.maps.services;
  return new Promise(res => new S.Geocoder().coord2RegionCode(at.lng, at.lat, (d, st) => {
    const r = st === S.Status.OK && (d.find(x => x.region_type === 'B') || d[0]);
    if (!r) return res(null);
    const sd = SIDO[r.region_1depth_name] || r.region_1depth_name;
    res({ sido: sd, key: sd === '세종' ? '세종' : sd + ' ' + (r.region_2depth_name || '').split(' ')[0] });
  }));
}
// 코스 출발지 좌표: 주소 → 좌표 (기기에 기억), 국립공원은 '공원 + 출발지' 검색, 없으면 공원 중심
let tgeo = (() => { try { return JSON.parse(localStorage.getItem('jjam-tgeo') || '{}'); } catch (e) { return {}; } })();
async function trailStart(t) {
  if (tgeo[t.id]) return tgeo[t.id];
  let p = null;
  if (t.sa) { const g = await geocode(t.sa).catch(() => null); if (g) p = { name: t.st || t.n, addr: g.addr, jibun: g.jibun, lat: g.lat, lng: g.lng }; }
  if (!p && t.st) {
    const park = t.s === 'np' ? t.g.replace(' 국립공원', '').replace('국립공원', '') : '';
    const at = t.at ? { lat: t.at[0], lng: t.at[1] } : null;
    const r = await kSearch(`${park} ${t.st}`.trim(), at ? { at, radius: 20000 } : {}).catch(() => []);
    if (r[0]) p = { name: t.st, addr: r[0].addr, jibun: r[0].jibun, lat: r[0].lat, lng: r[0].lng, kakao: r[0].kakao, kid: r[0].kid };
  }
  if (!p && t.at) p = { name: t.g, addr: t.rg || '', lat: t.at[0], lng: t.at[1], rough: true };
  if (p) { tgeo[t.id] = p; try { localStorage.setItem('jjam-tgeo', JSON.stringify(tgeo)); } catch (e) { } }
  return p;
}
const trailInfo = t => ({ id: t.id, src: t.s, gpx: t.gpx, ea: t.ea, km: t.km, m: t.m, lv: t.lv, cy: t.cy, st: t.st, en: t.en, via: t.via, pk: t.pk, g: t.g, d: t.d });
function trailMemo(t) {
  return [t.d, t.st ? `${t.st} → ${t.en || ''}` : '', t.via ? '경유: ' + t.via : '', t.pk ? '주차: ' + t.pk : ''].filter(Boolean).join('\n');
}
// 코스 짜기용: 시작점 근처 공공 코스 (같은 시·군 → 같은 시·도 순으로 몇 개만 좌표를 찾아 거리 확인)
async function trailCands(cats, at, far, len, used) {
  const T = await loadTrails(), maxM = len === 'full' ? 360 : 200;
  const ok = t => cats.includes(t.k) && (!t.m || t.m <= maxM) && !used.has(t.n);
  const rg = await regionOf(at).catch(() => null);
  const near = T.filter(t => ok(t) && t.at && dist(at, { lat: t.at[0], lng: t.at[1] }) <= far + 8000);
  let pool = rg ? T.filter(t => ok(t) && !t.at && t.rg === rg.key) : [];
  if (rg && pool.length < 4) pool = pool.concat(T.filter(t => ok(t) && !t.at && t.rg?.startsWith(rg.sido + ' ') && t.rg !== rg.key));
  pool = [...near, ...pool.sort(() => Math.random() - .5)].slice(0, 8);
  const out = [];
  for (const t of pool) {
    const p = await trailStart(t).catch(() => null);
    if (p && dist(at, p) <= far) out.push({ ...recStop({ ...p, kcat: SRC[t.s] }, t.k), name: p.name, title: t.n, trail: trailInfo(t), pub: true });
  }
  return out.sort((a, b) => dist(at, a) - dist(at, b));
}

/* ---------- 요즘 뜨는 집인지 (Supabase 함수 buzz: 다음 블로그·카페 최근 후기 수) ---------- */
const BUZZ_FN = CFG.BUZZ_FN || 'buzz';
const buzzCats = c => c === 'cafe' || c === 'food' || c === 'shop' || c === 'show';
// 검색어 동네: '성수동2가' → '성수', 없으면 구·시 이름
function areaWord(a) {
  const t = (a || '').split(/\s+/), d = t.find(w => /[동읍면리가]$/.test(w) && !/^\d/.test(w));
  if (d) return d.replace(/\d+가$/, '').replace(/(동|읍|면|리)$/, '') || d;
  return (t[1] || '').replace(/(시|군|구)$/, '');
}
const buzzQ = x => `${x.name} ${areaWord(x.jibun || x.addr)}`.trim();
let bzCache = (() => { try { return JSON.parse(localStorage.getItem('jjam-buzz2') || '{}'); } catch (e) { return {}; } })();
const bzFlight = new Map(), bzErr = new Map();
const bzGet = x => { const q = buzzQ(x), c = bzCache[q]; return c && Date.now() - c.t < 7 * 864e5 ? c.v : bzErr.has(q) ? { error: bzErr.get(q) } : null; };
function getBuzz(x) {
  const q = buzzQ(x), c = bzCache[q]; if (c && Date.now() - c.t < 7 * 864e5) return Promise.resolve(c.v);
  if (bzFlight.has(q)) return bzFlight.get(q);
  const pr = sb.functions.invoke(`${BUZZ_FN}?q=${encodeURIComponent(q)}&name=${encodeURIComponent(x.name)}`, { method: 'GET' }).then(async ({ data, error }) => {
    bzFlight.delete(q);
    if (error || !data || data.error) { // 실패 이유를 화면에 보여 줌 (저장은 안 함)
      let why = data?.error || error?.message || '응답 없음';
      try { const st = error?.context?.status, b = await error?.context?.json?.(); why = (b?.error || b?.message || why) + (st ? ` (${st})` : ''); } catch (e) { }
      if (/404|not found/i.test(why)) why = `Supabase에 '${BUZZ_FN}' 함수가 없어요 (${why})`;
      bzErr.set(q, why); return { error: why };
    }
    bzCache[q] = { t: Date.now(), v: data };
    const ks = Object.keys(bzCache); if (ks.length > 400) for (const k of ks.slice(0, 100)) delete bzCache[k];
    try { localStorage.setItem('jjam-buzz2', JSON.stringify(bzCache)); } catch (e) { }
    return data;
  }).catch(() => { bzFlight.delete(q); return null; });
  bzFlight.set(q, pr); return pr;
}
const bzScore = b => b && !b.error ? b.recent + 2 * b.waiting : -1;
// 대표 사진 (블로그·카페 글 썸네일, 누르면 그 글로)
const thumbOf = x => { const b = bzGet(x); return b && !b.error && b.thumbs?.[0]?.src ? safeUrl(b.thumbs[0].src) : ''; };
function photosHtml(b, n = 3) {
  const t = (b && !b.error && b.thumbs || []).filter(t => safeUrl(t.src)).slice(0, n);
  return t.length ? `<div class="photos">${t.map(t => `<a href="${esc(safeUrl((t.url || '').replace(/^http:/, 'https:')) || '#')}" target="_blank" rel="noopener"><img src="${esc(t.src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></a>`).join('')}</div>` : '';
}
function buzzHtml(b) {
  if (!b) return '';
  if (b.error) return `<small class="mute">후기 수를 못 가져왔어요: ${esc(b.error)}</small>`;
  const head = b.recent ? `🔥 최근 3달 후기 ${b.recent}${b.waiting ? ` · 웨이팅 언급 ${b.waiting}` : ''}` : '최근 3달 후기 거의 없음';
  const list = b.posts?.length ? `<ul>${b.posts.slice(0, 3).map(p => `<li><a href="${esc(safeUrl(p.url.replace(/^http:/, 'https:')) || '#')}" target="_blank" rel="noopener">${esc(p.title)}</a> <small>${esc(p.date)}${p.from ? ' · ' + esc(p.from) : ''}</small></li>`).join('')}</ul><small class="mute">다음 블로그·카페 최신 글 기준 · 협찬·체험단 글 ${b.ads}개 뺌</small>` : '';
  return `<details class="bzd${b.recent >= 10 ? ' hot' : b.recent ? '' : ' cold'}"><summary>${head}</summary>${list}</details>`;
}
// 네이버 블로그·인스타 해시태그 바로가기
function socialA(x) {
  const tag = (x.name || '').replace(/[^\p{L}\p{N}_]/gu, '');
  return `<a class="mini" href="https://search.naver.com/search.naver?ssc=tab.blog.all&query=${encodeURIComponent(buzzQ(x))}" target="_blank" rel="noopener">블로그</a>${tag ? `<a class="mini" href="https://www.instagram.com/explore/tags/${encodeURIComponent(tag)}/" target="_blank" rel="noopener">#인스타</a>` : ''}`;
}
async function fillCardBuzz() {
  const els = [...document.querySelectorAll('#out [data-bzp]')], todo = [];
  for (const el of els) {
    const p = places.get(el.dataset.bzp); if (!p?.place) continue;
    const x = { ...p.place, name: p.place.name || p.title }, c = bzGet(x);
    if (c) el.innerHTML = photosHtml(c) + buzzHtml(c); else todo.push([el, x]);
  }
  for (let i = 0; i < todo.length; i += 3) await Promise.all(todo.slice(i, i + 3).map(async ([el, x]) => { const b = await getBuzz(x); if (b && el.isConnected) el.innerHTML = photosHtml(b) + buzzHtml(b); }));
}
// 코스: 지금 보이는 장소와, 아직 안 건드린 자리의 카카오 추천 후보를 요즘 뜨는 순으로
async function fillCourseBuzz(c, only) {
  const jobs = [], pickS = only ? c.slots.filter((_, n) => only.includes(n)) : c.slots;
  for (const s of pickS) {
    const cur = s.cands[s.i];
    if (buzzCats(cur.cat) && !cur.trail) jobs.push(getBuzz(cur));
    if (!c.saved && !s.fixed) {
      for (const x of s.cands.filter(x => x.rec && !x.pub && buzzCats(x.cat)).slice(0, 8)) jobs.push(getBuzz(x));
      for (const x of s.cands.slice(0, TOPN).filter(x => !x.rec && buzzCats(x.cat) && !x.trail)) jobs.push(getBuzz(x));
    }
  }
  await Promise.all(jobs);
  if (course !== c) return;
  for (const s of pickS) {
    if (c.saved || s.touched || s.fixed) continue;
    const cur = s.cands[s.i], firstRec = s.cands.findIndex(x => x.rec && !x.pub);
    if (firstRec < 0) continue;
    const head = s.cands.slice(0, firstRec), recs = s.cands.slice(firstRec);
    recs.sort((a, b) => bzScore(bzGet(b)) - bzScore(bzGet(a)));
    s.cands = [...head, ...recs];
    s.i = cur.rec && !cur.pub ? firstRec : s.cands.indexOf(cur);
  }
  c.buzzed = true; drawCourse(c.saved);
}

/* ---------- 지도 링크 ---------- */
const placeName = p => p.place?.name || p.title;
const nSearch = q => `https://map.naver.com/p/search/${encodeURIComponent(q.trim())}`;
const gu = pl => (pl?.jibun || pl?.addr || '').split(/\s+/)[1] || '';
const isAndroidUA = /Android/i.test(navigator.userAgent), isIOS = /iPhone|iPad/i.test(navigator.userAgent);
// 공유 링크가 있으면 그것, 코스 출발지(사직단 같은 지점)는 좌표에 핀을 꽂아 네이버 지도 앱으로, 그 밖엔 이름으로 검색
function naverUrl(p) {
  if (safeUrl(p.naver)) return p.naver;
  const pl = p.place;
  if (p.trail && pl?.lat) {
    const web = nSearch(`${pl.name} ${gu(pl)}`);
    const q = `place?lat=${pl.lat}&lng=${pl.lng}&name=${encodeURIComponent(pl.name)}&appname=${encodeURIComponent(location.origin)}`;
    if (isAndroidUA) return `intent://${q}#Intent;scheme=nmap;package=com.nhn.android.nmap;S.browser_fallback_url=${encodeURIComponent(web)};end`;
    if (isIOS) return 'nmap://' + q;
    return web;
  }
  return nSearch(placeName(p));
}
// data-nv: 여기서 네이버 지도를 열고 그 앱에서 '공유 → 짬 나면'하면 이 항목에 링크를 붙임
const naverA = (p, label = '네이버 지도 ↗', id = p.id) => { const u = naverUrl(p); return `<a class="mini" href="${esc(u)}"${u.startsWith('https:') ? ' target="_blank" rel="noopener"' : ''}${id && !p.naver ? ` data-nv="${esc(id)}"` : ''}>${label}</a>`; };
const NVWAIT = 'jjam-nvwait';
function waitingFor() { try { const w = JSON.parse(localStorage.getItem(NVWAIT) || 'null'); return w && Date.now() - w.at < 20 * 60e3 && places.has(w.id) ? w.id : null; } catch (e) { return null; } }
const kakaoUrl = p => safeUrl(p.place?.kakao) || (p.place?.lat ? `https://map.kakao.com/link/map/${encodeURIComponent(placeName(p))},${p.place.lat},${p.place.lng}` : '');

/* ---------- 거리 ---------- */
function dist(a, b) {
  if (!a?.lat || !b?.lat) return Infinity;
  const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function legLabel(m) {
  if (!isFinite(m)) return '';
  const km = m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 10) * 10 + 'm';
  if (m <= 1500) return `걸어서 약 ${Math.max(1, Math.round(m * 1.3 / 70))}분 · ${km}`;
  return `차·대중교통 약 ${Math.round(m * 1.4 / 350 + 8)}분 · ${km}`;
}

/* ---------- 목록 그리기 ---------- */
const list = () => [...places.values()].filter(p => p.cat !== 'course');
const courses = () => [...places.values()].filter(p => p.cat === 'course').sort((a, b) => (b.created || 0) - (a.created || 0));
function card(p) {
  const C = CATS[p.cat] || CATS.food, sub = [p.place && p.place.name !== p.title ? p.place.name : '', p.place ? region(p.place.jibun || p.place.addr) : ''].filter(Boolean).join(' · ');
  return `<article class="pcard${p.visited ? ' seen' : ''}" style="--c:${C.c}" data-pid="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(p.title)} 편집">
    <div class="pc-top"><span class="otag">${C.e} ${C.n}</span>${p.visited ? '<span class="otag v">가봤음</span>' : ''}${p.place?.lat ? '' : '<span class="otag w">위치 없음</span>'}</div>
    <h3>${esc(p.title)}</h3>${p.trail ? `<p class="pc-trail">${esc(trailLine(p.trail))}</p>` : ''}${sub ? `<p class="pc-sub">${esc(sub)}</p>` : ''}${p.memo ? `<p class="pc-memo">${esc(p.memo)}</p>` : ''}
    ${buzzCats(p.cat) && p.place ? `<div class="buzz" data-bzp="${esc(p.id)}">${(b => photosHtml(b) + buzzHtml(b))(bzGet({ ...p.place, name: p.place.name || p.title }))}</div>` : ''}
    <div class="pc-acts">${naverA(p)}${buzzCats(p.cat) && p.place ? socialA({ ...p.place, name: p.place.name || p.title }) : ''}${(p.trail || p.track) && p.place?.lat ? `<button class="mini" data-tnavp="${esc(p.id)}">🗺 코스 지도</button>` : ''}${p.place?.lat ? `<button class="mini" data-from="${esc(p.id)}">이 곳으로 코스 짜기</button>` : ''}</div>
  </article>`;
}
function render() {
  if (!ready) return;
  const all = list(), fl = all.filter(p => oFilt === 'all' || p.cat === oFilt);
  const want = fl.filter(p => !p.visited).sort((a, b) => (b.created || 0) - (a.created || 0)), seen = fl.filter(p => p.visited);
  $('#oFilters').innerHTML = [['all', '전체'], ...Object.entries(CATS).map(([k, v]) => [k, v.n])].map(([k, n]) => {
    const cnt = k === 'all' ? all.length : all.filter(p => p.cat === k).length;
    return `<button class="chip" data-of="${k}" aria-pressed="${oFilt === k}">${n}${cnt ? ` <small>&nbsp;${cnt}</small>` : ''}</button>`;
  }).join('');
  $('#oGrid').innerHTML = want.length ? want.map(card).join('') : `<div class="empty oempty">${all.length ? '여기엔 아직 없어요.' : '같이 가고 싶은 곳을 담아 보세요. 가게 이름으로 찾으면 위치까지 저장돼서 코스를 짤 수 있어요.'} <button class="btn" data-oadd>+ 담기</button></div>`;
  $('#oSeenBox').hidden = !seen.length; $('#oSeenSum').textContent = `가봤던 곳 ${seen.length}`;
  $('#oSeen').innerHTML = seen.map(card).join('');
  const cs = courses();
  $('#oCourseBox').hidden = !cs.length;
  $('#oCourses').innerHTML = cs.map(c => `<li><button class="ccard" data-course="${esc(c.id)}"><b>${esc(c.title)}</b><small>${esc(c.stops.map(s => s.name).join(' → '))}</small></button><button class="mini" data-cdel="${esc(c.id)}" aria-label="${esc(c.title)} 지우기">지우기</button></li>`).join('');
  if (!$('#out').hidden) fillCardBuzz();
}

/* ---------- 자동완성 (카카오 장소 검색) ---------- */
// input에 붙이면 아래 box에 후보를 보여 주고, 고르면 onPick(x). extra(q): 맨 앞에 붙일 후보(저장한 곳 등)
function suggest(input, box, onPick, { extra, near, when, source } = {}) {
  let timer, seq = 0, items = [], idx = -1;
  const draw = () => {
    if (!items.length) { box.hidden = true; return; }
    box.innerHTML = items.map((x, i) => `<button type="button" class="sg osg ${i === idx ? 'on' : ''}" data-i="${i}"><span class="oico" style="--c:${(CATS[x.cat || guessCat(x)] || {}).c || '#888'}">${x.icon || (CATS[x.cat || guessCat(x)] || {}).e || '📍'}</span><span><b>${esc(x.label || x.name)}</b><small>${esc(x.sub ?? [(x.kcat || '').split(' > ').pop(), region(x.jibun || x.addr)].filter(Boolean).join(' · '))}</small></span></button>`).join('');
    box.hidden = false;
  };
  const closeIt = () => { box.hidden = true; items = []; idx = -1; };
  input.addEventListener('input', () => {
    clearTimeout(timer); const q = input.value.trim();
    if (q.length < 1 || (when && !when())) return closeIt();
    timer = setTimeout(async () => {
      const my = ++seq, ex = extra ? extra(q) : [];
      items = ex; idx = -1; draw();
      if (q.length < 2) return;
      try {
        const r = source ? await source(q) : await kSearch(q, near ? { at: near(), radius: 20000 } : {});
        if (my !== seq) return; items = [...ex, ...r.slice(0, 8)]; draw();
      } catch (e) { if (my === seq && !ex.length) { box.innerHTML = `<p class="sgnote">${esc(e.message)}</p>`; box.hidden = false; } }
    }, 250);
  });
  input.addEventListener('keydown', e => {
    if (box.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(-1, idx - 1); draw(); }
    else if (e.key === 'Escape') closeIt();
    else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); const x = items[idx]; closeIt(); onPick(x); }
  });
  input.addEventListener('blur', () => setTimeout(closeIt, 200));
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { const x = items[+b.dataset.i]; closeIt(); onPick(x); } });
}

/* ---------- 담기·편집 창 ---------- */
let edit = null; // 편집 중인 장소 (사본)
let here = null; // 마지막으로 알아낸 내 위치 (검색 가까운 순)
function drawEdit() {
  const p = edit, walk = isWalk(p.cat);
  for (const b of $('#oCat').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === p.cat));
  $('#oTitleL').textContent = walk ? '제목' : '가게 이름';
  $('#oTitle').placeholder = walk ? (p.cat === 'hike' ? '산·코스 이름으로 찾기 (예: 북한산, 관악산)' : '길 이름·동네로 찾기 (예: 둘레길, 강화)') : '이름으로 찾기 — 고르면 위치까지 저장돼요';
  $('#oTrail').innerHTML = p.trail ? `<span class="otag">${esc(SRC[p.trail.src] || '')}</span><small>${esc(trailLine(p.trail))}${p.trail.st ? ` · ${esc(p.trail.st)} → ${esc(p.trail.en || '')}` : ''}</small><button type="button" class="mini" id="oUntrail">코스 정보 빼기</button>` : '';
  $('#oTrail').hidden = !p.trail;
  $('#oGpxBox').hidden = !walk;
  const gs = p.track ? withStats(p.track).st : null;
  $('#oGpx').innerHTML = gs ? `<span class="otag">🗺 ${esc(p.track.name || 'GPX')}</span><small>${(gs.dist / 1000).toFixed(1)}km${gs.hasE ? ` · 오르막 +${gs.up}m` : ''}</small><button type="button" class="mini" id="oUngpx">빼기</button>` : '<small class="mute">올리면 코스 선을 이 파일대로 그려요</small>';
  $('#oLocBox').hidden = !walk;
  const pl = p.place;
  $('#oPlace').innerHTML = pl ? `<span class="otag">📍 ${esc(pl.name)}</span><small class="mute">${esc(pl.addr || '')}</small><button type="button" class="mini" id="oUnplace">빼기</button>` : `<small class="mute">${walk ? '위치를 찾아 고르면 코스 짜기에 쓸 수 있어요' : '목록에서 가게를 고르면 위치가 저장돼요'}</small>`;
  $('#oLinks').innerHTML = `${places.has(p.id) && pl?.lat ? `<button type="button" class="mini" data-cfrom="1">이 곳으로 코스 짜기</button>` : ''}${naverA(p, '네이버 지도에서 보기 ↗')}${kakaoUrl(p) ? `<a class="mini" href="${esc(kakaoUrl(p))}" target="_blank" rel="noopener">카카오맵 ↗</a>` : ''}`;
  $('#oLinks').hidden = !(p.title || pl);
  $('#oNaverHint').hidden = !!p.naver;
  saveDraft();
}
// 작성 중인 폼 임시 보관 (네이버 지도 앱에 다녀오는 사이 앱이 새로 열려도 복원)
const DRAFT = 'jjam-out-draft', LASTCAT = 'jjam-out-lastcat';
const lastCat = () => { try { return localStorage.getItem(LASTCAT) || ''; } catch (e) { return ''; } };
function saveDraft() {
  if (!edit) return;
  const d = { ...edit, title: $('#oTitle').value, memo: $('#oMemo').value, naver: $('#oNaver').value.trim(), visited: $('#oVisited').checked };
  if (!d.title.trim() && !d.memo.trim() && !d.naver && !d.place) return clearDraft(); // 빈 폼은 보관 안 함
  try { localStorage.setItem(DRAFT, JSON.stringify({ at: Date.now(), d })); } catch (e) { }
}
const clearDraft = () => { try { localStorage.removeItem(DRAFT); } catch (e) { } };
function loadDraft() { try { const x = JSON.parse(localStorage.getItem(DRAFT) || 'null'); return x && Date.now() - x.at < 3 * 3600e3 ? x.d : null; } catch (e) { return null; } }
function openEdit(p) {
  edit = p ? JSON.parse(JSON.stringify(p)) : { id: newId(), cat: oFilt !== 'all' ? oFilt : lastCat() || 'food', title: '', memo: '', visited: false, created: Date.now() };
  const saved = places.has(edit.id);
  $('#oDlgT').textContent = saved ? '자세히' : '같이 갈 곳 담기';
  $('#oTitle').value = edit.title; $('#oLoc').value = ''; $('#oMemo').value = edit.memo || ''; $('#oNaver').value = edit.naver || ''; $('#oVisited').checked = !!edit.visited;
  $('#oDel').hidden = !saved; $('#oAttach').hidden = true; drawEdit();
  $('#oDlg').classList.add('on'); setTimeout(() => $('#oTitle').focus(), 50);
}
// 네이버 공유 텍스트를 편집 중인 항목에 반영: 이름은 네이버 것으로, 링크 저장, 위치는 카카오에서 맞춤
async function applyNaver(text) {
  const n = parseNaver(text); if (!n || !edit) return false;
  const me = edit;
  me.naver = n.url; $('#oNaver').value = n.url;
  if (n.name && (!isWalk(me.cat) || !$('#oTitle').value.trim())) { me.title = n.name; $('#oTitle').value = n.name; }
  $('#oPlace').innerHTML = '<small class="mute">네이버 공유에서 위치 찾는 중…</small>';
  try {
    const x = await matchNaver(n);
    if (edit !== me) return true;
    if (x) {
      me.place = { name: n.name || x.name, addr: x.addr || n.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid };
      const g = x.code || x.kcat ? guessCat(x) : null;
      if (g && !places.has(me.id) && !me.catTouched) me.cat = g;
    } else toast('위치를 못 찾았어요. 위치는 직접 찾아 주세요');
  } catch (e) { toast(e.message); }
  if (edit === me) drawEdit();
  return true;
}
// 같은 장소 이름이 네이버·카카오에서 다를 때: 네이버 지도 앱 공유 → 짬 나면으로 들어온 경우
async function fillFormNaver(n) {
  const me = edit; me.naver = n.url; $('#oNaver').value = n.url; localStorage.removeItem(NVWAIT);
  $('#oDlg').classList.add('on'); saveDraft();
  toast(`작성 중이던 ‘${$('#oTitle').value.trim() || '항목'}’에 네이버 지도 링크를 넣었어요. 저장을 눌러 주세요`, null, null, 6000);
  if (!me.place?.lat) {
    const x = await matchNaver(n).catch(() => null);
    if (x && edit === me) me.place = { name: n.name || x.name, addr: x.addr || n.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid };
  }
  if (edit === me) drawEdit();
}
// 이미 담아 둔 장소와 같은 곳인지: 주소가 같거나, 이름이 같거나, 좌표가 80m 안
const addrKey = a => (a || '').replace(/^(\S+)/, w => SIDO[w] || w).replace(/\s+/g, '');
function sameAs(n, x) {
  const L = list();
  return (n.addr && L.find(p => p.place && [p.place.addr, p.place.jibun].some(a => a && addrKey(a) === addrKey(n.addr))))
    || (n.name && L.find(p => [p.title, p.place?.name].some(t => t && tnorm(t) === tnorm(n.name))))
    || (x?.lat && L.filter(p => p.place?.lat).map(p => ({ p, d: dist(x, p.place) })).filter(o => o.d < 80).sort((a, b) => a.d - b.d)[0]?.p) || null;
}
function attachNaver(old, n, text) {
  const p = { ...old, naver: n.url };
  if (!old.place?.lat && n.x) p.place = { name: n.name || n.x.name, addr: n.x.addr || n.addr, jibun: n.x.jibun, lat: n.x.lat, lng: n.x.lng, kakao: n.x.kakao, kid: n.x.kid };
  put(p);
  toast(`‘${old.title}’에 네이버 지도 링크를 붙였어요`, '새로 담기로', () => { put(old); openEdit(); applyNaver(text); }, 8000);
}
// 네이버 지도 앱에서 '공유 → 짬 나면': 방금 지도를 열었던 항목이나 이미 담아 둔 같은 장소면 그 항목에 링크만 붙이고, 아니면 새로 담기
export async function openNaverShare(text) {
  if (!ready || !isNaverShare(text)) return false;
  // 작성 중인 폼이 있으면 그 폼의 '네이버 지도 공유' 칸에만 넣음 (종류·제목·메모는 그대로)
  if (edit) { await fillFormNaver(parseNaver(text)); return true; }
  // 공유로 앱이 막 열린 경우 이 기기에 저장된 게 없을 수 있어 서버에서 다 불러온 뒤에 비교
  await Promise.race([loadedP?.catch(() => { }), new Promise(r => setTimeout(r, 6000))]);
  const n = parseNaver(text), wid = waitingFor(); localStorage.removeItem(NVWAIT);
  let hit = wid ? places.get(wid) : sameAs(n);
  if (!hit) { n.x = await matchNaver(n).catch(() => null); hit = sameAs({}, n.x); }
  if (hit) { if (!n.x && !hit.place?.lat) n.x = await matchNaver(n).catch(() => null); attachNaver(hit, n, text); return true; }
  openEdit(); shareText = text; await applyNaver(text); drawAttach(n); return true;
}
// 새로 담기 창에서도 근처(2km)에 담아 둔 곳이 있으면 "여기에 붙이기" 버튼으로 보여 줌
let shareText = null;
function drawAttach(n) {
  const box = $('#oAttach'), at = edit?.place;
  const c = list().filter(p => p.id !== edit?.id).map(p => ({ p, d: at?.lat && p.place?.lat ? dist(at, p.place) : Infinity }))
    .filter(o => o.d < 2000).sort((a, b) => a.d - b.d).slice(0, 4);
  box.hidden = !c.length;
  box.innerHTML = c.length ? `<small class="mute">이미 담은 곳에 링크만 붙일까요?</small>${c.map(o => `<button type="button" class="mini" data-attach="${esc(o.p.id)}">${CATS[o.p.cat]?.e || ''} ${esc(o.p.title)} <small>${o.d < 1000 ? Math.round(o.d) + 'm' : (o.d / 1000).toFixed(1) + 'km'}</small></button>`).join('')}` : '';
}
const closeEdit = () => { $('#oDlg').classList.remove('on'); edit = null; shareText = null; $('#oAttach').hidden = true; clearDraft(); };
function setPlace(x) {
  edit.place = { name: x.name, addr: x.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid };
  const g = guessCat(x);
  if (!isWalk(edit.cat)) { edit.title = x.name; $('#oTitle').value = x.name; if (g && !isWalk(g)) edit.cat = g; }
  else if (!$('#oTitle').value.trim()) { edit.title = x.name; $('#oTitle').value = x.name; }
  $('#oLoc').value = ''; drawEdit();
}

async function pickTrail(x) {
  const t = x.trail, me = edit; if (!t || !me) return;
  me.title = t.n; $('#oTitle').value = t.n; me.cat = t.k; me.trail = trailInfo(t);
  if (!$('#oMemo').value.trim()) $('#oMemo').value = trailMemo(t);
  drawEdit(); $('#oPlace').innerHTML = '<small class="mute">출발지 위치 찾는 중…</small>';
  let p = null;
  if (t.gpx) { // GPX가 있으면 그 출발점이 가장 정확
    const tr = await getTrack({ trail: trailInfo(t), title: t.n, name: t.st || t.n }).catch(() => null);
    if (tr) {
      const [lng, lat] = tr.points[0];
      const a = await (async () => { try { const k = await kakao(), S = k.maps.services; return await new Promise(r => new S.Geocoder().coord2Address(lng, lat, (d, st) => r(st === S.Status.OK && d[0] ? (d[0].road_address || d[0].address).address_name : ''))); } catch (e) { return ''; } })();
      p = { name: t.st || '출발점', addr: a || t.sa || '', jibun: a, lat, lng };
    }
  }
  if (!p) p = await trailStart(t).catch(e => { toast(e.message); return null; });
  if (edit !== me) return;
  if (p) me.place = { name: p.name, addr: p.addr, jibun: p.jibun, lat: p.lat, lng: p.lng, kakao: p.kakao, kid: p.kid };
  else toast('출발지 위치는 직접 찾아 주세요');
  drawEdit(); if (p?.rough) toast('출발지를 정확히 못 찾아 공원 중심으로 넣었어요. 위치칸에서 바꿀 수 있어요');
}

/* ---------- 코스 짜기 ---------- */
// 고른 것(체크)으로 순서를 짬: 등산 → 산책 → 볼거리 → 쇼핑 → 카페 → 식사. 식사 ×2면 첫 활동 뒤 점심, 마지막에 저녁
const PICKS = [['trek', '🥾 산책'], ['hike', '⛰ 등산'], ['show', '🎭 볼거리'], ['shop', '🛍 쇼핑'], ['cafe', '☕ 카페'], ['food', '🍽 식사']];
const PICKKEY = 'jjam-out-picks';
let cPick = (() => { try { return JSON.parse(localStorage.getItem(PICKKEY)) || null; } catch (e) { return null; } })() || { trek: 1, cafe: 1, food: 1 };
const SLOTN = { hike: '등산', trek: '산책', show: '볼거리', shop: '쇼핑', cafe: '카페', food: '식사' };
function planOf(pk) {
  const acts = ['hike', 'trek', 'show', 'shop'].filter(k => pk[k]), seq = [];
  const nf = pk.food || 0, slot = (t, n = SLOTN[t]) => ({ t, time: n });
  if (nf >= 2) { if (acts[0]) seq.push(slot(acts[0])); seq.push(slot('food', '점심')); for (const a of acts.slice(1)) seq.push(slot(a)); if (pk.cafe) seq.push(slot('cafe')); seq.push(slot('food', '저녁')); }
  else { for (const a of acts) seq.push(slot(a)); if (pk.cafe) seq.push(slot('cafe')); if (nf) seq.push(slot('food')); }
  return seq.map((x, i, a) => ({ ...x, label: a.length === 1 ? '' : i === 0 ? '먼저' : i === a.length - 1 ? '마지막' : '다음' }));
}
function drawPicks() {
  $('#cPick').innerHTML = '<b>뭐 할까?</b>' + PICKS.map(([k, n]) => `<button type="button" class="chip" data-pk="${k}" aria-pressed="${!!cPick[k]}">${cPick[k] ? '✓ ' : ''}${n}${k === 'food' && cPick[k] >= 2 ? ' ×2' : ''}</button>`).join('');
}
// 저장한 곳이 근처에 없을 때 카카오에서 찾는 검색어
const FALL = {
  cafe: [{ q: '카페', code: 'CE7', r: 1500 }], food: [{ q: '맛집', code: 'FD6', r: 1500 }],
  shop: [{ q: '소품샵', r: 3000 }, { q: '쇼핑', r: 3000 }], trek: [{ q: '산책로', r: 4000 }, { q: '공원', r: 3000 }], hike: [{ q: '등산로', r: 15000 }],
  show: [{ q: '전시', code: 'CT1', r: 5000 }, { q: '공연장', r: 5000 }],
};
let cAnchor = null, course = null, cBusy = false;
function slotCats(t) {
  return [t];
}
const toStop = p => ({ name: placeName(p), title: p.title, trail: p.trail, cat: p.cat, addr: p.place.addr, jibun: p.place.jibun, lat: p.place.lat, lng: p.place.lng, kakao: p.place.kakao, naver: p.naver, pid: p.id, visited: !!p.visited });
const recStop = (x, cat) => ({ name: x.name, title: x.name, cat, addr: x.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid, rec: true, kcat: x.kcat });
async function fallback(cats, at, used) {
  for (const cat of cats) for (const f of FALL[cat] || []) {
    const r = (await kSearch(f.q, { at, radius: f.r, code: f.code, sort: 'acc' })).filter(x => !used.has(x.name));
    if (r.length) { const top = r.slice(0, 10); for (let i = top.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [top[i], top[j]] = [top[j], top[i]]; } return top.map(x => recStop(x, cat)); }
  }
  return [];
}
// 카페·맛집 자리의 테마 칩. 같은 테마를 다시 돌리면 이미 본 곳은 빼고 반경을 넓힘
const THEMES = {
  cafe: [{ k: 'any', n: '상관없음', q: '카페', code: 'CE7' }, { k: 'dessert', n: '디저트', q: '디저트카페' }, { k: 'bakery', n: '베이커리', q: '베이커리' }, { k: 'roast', n: '로스터리', q: '로스터리' }, { k: 'brunch', n: '브런치', q: '브런치' }, { k: 'book', n: '북카페', q: '북카페' }],
  food: [{ k: 'any', n: '상관없음', q: '맛집', code: 'FD6' }, { k: 'kor', n: '한식', q: '한식', code: 'FD6' }, { k: 'jpn', n: '일식', q: '일식', code: 'FD6' }, { k: 'wes', n: '양식', q: '양식', code: 'FD6' }, { k: 'chn', n: '중식', q: '중식', code: 'FD6' }, { k: 'meat', n: '고기', q: '고기집', code: 'FD6' }, { k: 'noodle', n: '면', q: '국수', code: 'FD6' }, { k: 'bar', n: '술집', q: '술집', code: 'FD6' }],
};
const RADII = [1500, 3000, 5000];
const themeOf = (cat, k) => (THEMES[cat] || []).find(t => t.k === k) || THEMES[cat]?.[0];
const NOCHAIN = 'jjam-out-nochain';
let noChain = (() => { try { return localStorage.getItem(NOCHAIN) !== '0'; } catch (e) { return true; } })();
const BRANDS = /^(스타벅스|투썸|이디야|메가MGC|메가커피|컴포즈커피|빽다방|할리스|파스쿠찌|엔제리너스|탐앤탐스|커피빈|폴바셋|더벤티|매머드|공차|배스킨라빈스|던킨|파리바게뜨|뚜레쥬르|맥도날드|버거킹|롯데리아|KFC|맘스터치|서브웨이|도미노|피자헛|교촌|BBQ|bhc|굽네|본죽|김밥천국|아웃백|빕스|애슐리)/i;
function isChain(x) {
  const nm = (x.name || '').replace(/\s/g, ''); if (BRANDS.test(nm)) return true;
  const segs = (x.kcat || '').split(' > '), last = (segs.at(-1) || '').replace(/\s/g, '');
  // 카카오 분류 맨 끝이 브랜드명이고(예: … > 커피전문점 > 스타벅스) 이름이 'OO점'으로 끝나면 체인점
  return segs.length >= 4 && last.length >= 2 && !/[,·]/.test(last) && nm.startsWith(last) && nm !== last && /점$/.test(nm);
}
const shownOf = s => s.cands.slice(0, TOPN).concat(s.cands[s.i] || []).filter(x => x.rec).map(x => x.kid || x.name);
async function themedRecs(cat, at, used, s) {
  const th = themeOf(cat, s.theme), o = { at, radius: RADII[Math.min(s.round || 0, RADII.length - 1)], code: th.code, sort: 'acc' };
  let r = await kSearch(th.q, o);
  if (r.length >= 15) r = r.concat(await kSearch(th.q, { ...o, page: 2 }).catch(() => []));
  const seen = new Set(); r = r.filter(x => { const k = x.kid || x.name; if (seen.has(k) || used.has(x.name) || (noChain && isChain(x))) return false; seen.add(k); return true; });
  let fresh = r.filter(x => !s.shown?.has(x.kid || x.name));
  if (!fresh.length && r.length) { s.shown = new Set(); fresh = r; toast('이 근처 후보는 다 봤어요. 처음부터 다시 보여 줘요'); }
  const top = fresh.slice(0, 10); for (let i = top.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [top[i], top[j]] = [top[j], top[i]]; }
  return top.map(x => recStop(x, cat));
}
const prevOf = (c, n) => { const p = n ? c.slots[n - 1].cands[c.slots[n - 1].i] : c.anchor; return n && p.end ? p.end : p; };
// 자리 하나만 테마로 다시 찾기 (칩을 누를 때, 체인점 설정을 바꿀 때)
async function rethemeSlot(n, k) {
  const c = course, s = c?.slots[n]; if (!s || c.saved || s.fixed || s.loading || !THEMES[s.t]) return;
  if (k === s.theme) { s.shown = new Set([...(s.shown || []), ...shownOf(s)]); s.round = Math.min((s.round || 0) + 1, RADII.length - 1); }
  else if (k) { s.theme = k; s.round = 0; s.shown = new Set(); }
  const used = new Set(c.slots.filter((_, i) => i !== n).map(x => x.cands[x.i]?.name));
  s.loading = true; drawCourse();
  try {
    const recs = await themedRecs(s.t, prevOf(c, n), used, s);
    if (course !== c) return;
    if (!recs.length) { toast(`${RADII[s.round] / 1000}km 안에 ‘${themeOf(s.t, s.theme).n}’ 후보가 없어요`); return; }
    const mine = s.cands.filter(x => !x.rec);
    s.cands = s.theme === 'any' ? [...mine, ...recs] : [...recs, ...mine]; s.i = 0; s.touched = false;
  } catch (e) { toast(e.message); }
  finally { s.loading = false; }
  if (course !== c) return;
  c.buzzed = false; drawCourse(); fillCourseBuzz(c, [n]).catch(() => { c.buzzed = true; drawCourse(); });
}
function themesHtml(s, n) {
  const th = THEMES[s.t]; if (!th) return '';
  return `<div class="cthemes" role="group" aria-label="${s.t === 'cafe' ? '카페' : '식당'} 테마">${th.map(t => {
    const on = (s.theme || 'any') === t.k;
    return `<button type="button" class="tchip" data-thm="${n}:${t.k}" aria-pressed="${on}"${on ? ' title="한 번 더 누르면 안 본 곳을 더 넓게 찾아요"' : ''}>${esc(t.n)}${on ? ' ↻' : ''}</button>`;
  }).join('')}<small>${s.loading ? '찾는 중…' : `${RADII[Math.min(s.round || 0, RADII.length - 1)] / 1000}km 안`}</small></div>`;
}
// '어디서?'에 치기만 하고 목록에서 안 골랐을 때: 우리 목록에서 이름이 맞는 곳 → 카카오 검색 첫 결과
async function resolveTyped() {
  const q = $('#cWhere').value.trim(); if (!q) return false;
  const nq = tnorm(q), mine = list().filter(p => p.place?.lat && tnorm(p.title + (p.place.name || '')).includes(nq))
    .sort((a, b) => (tnorm(a.title).startsWith(nq) ? 0 : 1) - (tnorm(b.title).startsWith(nq) ? 0 : 1))[0];
  if (mine) { setAnchor({ name: mine.title, lat: mine.place.lat, lng: mine.place.lng, pid: mine.id }); return true; }
  const r = await kSearch(q, here ? { at: here, radius: 20000 } : {}).catch(() => []);
  if (r[0]) { setAnchor({ name: r[0].name, lat: r[0].lat, lng: r[0].lng }); return true; }
  toast(`‘${q}’을(를) 못 찾았어요. 목록에서 골라 주세요`); return false;
}
// 코스 출발지와 도착지가 다른 길(편도)은 다음 장소를 도착지 근처에서 찾음
async function trailEndOf(x) {
  const tn = x.trail ? trackNow(x) : undefined; if (tn) return trackEnd(x, tn);
  const t = x.trail; if (!t || !t.en || t.cy === '순환' || t.en === t.st || !x.lat) return null;
  const key = 'end:' + (t.id || x.name + t.en);
  if (key in tgeo) return tgeo[key];
  if (t.ea) { // 데이터에 도착지 주소가 있으면 그게 가장 정확
    const g = await geocode(t.ea).catch(() => null);
    if (g && dist(x, g) < 20000) { const e = { name: t.en, lat: g.lat, lng: g.lng }; tgeo[key] = e; try { localStorage.setItem('jjam-tgeo', JSON.stringify(tgeo)); } catch (err) { } return e; }
  }
  const r = await kSearch(t.en, { at: x, radius: 8000, sort: 'acc' }).catch(() => null);
  if (!r) return null;
  const e = r[0] && dist(x, r[0]) < 10000 ? { name: t.en, lat: r[0].lat, lng: r[0].lng } : null;
  tgeo[key] = e; try { localStorage.setItem('jjam-tgeo', JSON.stringify(tgeo)); } catch (err) { }
  return e;
}
async function buildCourse() {
  if (!cAnchor && !(await resolveTyped())) { if (!$('#cWhere').value.trim()) toast('어디서 시작할지 먼저 골라 주세요'); $('#cWhere').focus(); return; }
  if (cBusy) return; cBusy = true; $('#cGo').disabled = true; $('#cOut').innerHTML = '<p class="cmsg">코스 짜는 중…</p>';
  try {
    // 같은 조건으로 다시 짜면: 자리마다 테마는 그대로, 이미 본 곳은 빼고 반경을 한 단계 넓힘
    const plan = planOf(cPick), sig = plan.map(x => x.t + x.time).join(), len = plan.length >= 4 || cPick.hike ? 'full' : 'half';
    if (!plan.length) { $('#cOut').innerHTML = '<p class="cmsg">뭐 할지 하나 이상 골라 주세요.</p>'; return; }
    const old = course && !course.saved && course.anchor === cAnchor && course.sig === sig ? course : null;
    const slots = plan.map((s, pos) => {
      const o = old?.slots.find(x => x.pos === pos);
      return { ...s, pos, cats: slotCats(s.t), cands: [], i: 0, theme: o?.theme || 'any', round: o ? Math.min((o.round || 0) + 1, RADII.length - 1) : 0, shown: new Set(o ? [...(o.shown || []), ...shownOf(o)] : []) };
    });
    const used = new Set(), center = cAnchor;
    // 시작 장소가 저장한 곳이면 맞는 자리에 먼저 넣음
    const ap = cAnchor.pid && places.get(cAnchor.pid);
    if (ap) { // 고른 것에 없는 종류면 맨 앞에 자리를 하나 더 만듦
      let s = slots.find(s => s.cats.includes(ap.cat));
      if (!s) { s = { t: ap.cat, time: SLOTN[ap.cat] || CATS[ap.cat]?.n || '시작', label: '먼저', pos: -1, cats: [ap.cat], cands: [], i: 0, theme: 'any', round: 0, shown: new Set() }; slots.unshift(s); if (slots[1]?.label === '먼저') slots[1].label = '다음'; }
      s.cands = [toStop(ap)]; s.fixed = true; used.add(ap.place.name);
    }
    let prev = center;
    for (const s of slots) {
      if (!s.cands.length) {
        const far = s.t === 'hike' ? 25000 : s.t === 'trek' ? 12000 : 5000; // 등산·산책은 멀리까지
        const mine = list().filter(p => s.cats.includes(p.cat) && p.place?.lat && !used.has(p.place.name))
          .map(p => ({ p, d: dist(prev, p.place), sc: dist(prev, p.place) + (p.visited ? 2500 : 0) + Math.random() * 1200 }))
          .filter(x => x.d <= far && dist(center, x.p.place) <= far + 3000).sort((a, b) => a.sc - b.sc).map(x => toStop(x.p));
        let pub = [], rec = [];
        if (s.cats.some(isWalk)) pub = await trailCands(s.cats.filter(isWalk), prev, far, len, used).catch(() => []);
        try { rec = THEMES[s.t] ? await themedRecs(s.t, prev, used, s) : await fallback(s.cats, prev, used); } catch (e) { if (!mine.length && !pub.length) throw e; }
        if (pub.length && !mine.length) rec = rec.filter(r => !s.cats.filter(isWalk).includes(r.cat)).concat(rec.filter(r => isWalk(r.cat))); // 공공 코스를 카카오 산책로보다 앞에
        rec = rec.filter(r => !mine.some(m => m.name === r.name));
        s.cands = THEMES[s.t] && s.theme !== 'any' && rec.length ? [...rec, ...mine] : [...mine, ...pub, ...rec];
      }
      const pick = s.cands[s.i];
      if (pick) { used.add(pick.name); if (pick.trail && pick.end === undefined) pick.end = await trailEndOf(pick); prev = pick.end || pick; }
    }
    course = { len, sig, anchor: cAnchor, slots: slots.filter(s => s.cands.length) };
    if (!course.slots.length) { $('#cOut').innerHTML = '<p class="cmsg">근처에서 갈 만한 곳을 못 찾았어요. 다른 곳에서 시작해 보세요.</p>'; course = null; return; }
    drawCourse();
  } catch (e) { $('#cOut').innerHTML = `<p class="cmsg">${esc(e.message)}</p>`; }
  finally { cBusy = false; $('#cGo').disabled = false; }
}
// 도보 경로 (buzz 함수 ?route=) — 3km 이하 구간만, 기기에 30일 기억
const WALK_MAX = 3000;
let wkCache = (() => { try { return JSON.parse(localStorage.getItem('jjam-walk') || '{}'); } catch (e) { return {}; } })();
const wkKey = (a, b, v = []) => [a, ...v, b].flatMap(p => [p.lng, p.lat]).map(n => (+n).toFixed(5)).join(',');
const wkGet = (a, b, v) => { const c = wkCache[wkKey(a, b, v)]; return c && Date.now() - c.t < 30 * 864e5 ? c.v : null; };
const wkFlight = new Map();
function getWalk(a, b, v = []) {
  const k = wkKey(a, b, v), c = wkGet(a, b, v); if (c) return Promise.resolve(c);
  if (wkFlight.has(k)) return wkFlight.get(k);
  const pr = sb.functions.invoke(`${BUZZ_FN}?route=${[a, ...v, b].map(p => `${p.lng},${p.lat}`).join(';')}`, { method: 'GET' }).then(({ data, error }) => {
    wkFlight.delete(k);
    if (error || !data || data.error || !data.points?.length) return null;
    wkCache[k] = { t: Date.now(), v: data };
    const ks = Object.keys(wkCache); if (ks.length > 300) for (const x of ks.slice(0, 80)) delete wkCache[x];
    try { localStorage.setItem('jjam-walk', JSON.stringify(wkCache)); } catch (e) { }
    return data;
  }).catch(() => { wkFlight.delete(k); return null; });
  wkFlight.set(k, pr); return pr;
}
// 메모 경유지로 코스 선 만들기 (버튼으로만): 경유 문구(→, >, ~ …)를 순서대로 앞 지점 근처에서 찾아 점을 찍고
// 카카오 도보 경로로 이어 붙임 (한 번에 경유지 5곳까지라 구간을 나눠 호출). 고도는 없고, 정확도는 추정
function viaNames(t) {
  const skip = new Set([tnorm(t.st), tnorm(t.en)]);
  return [...new Set((t.via || '').split(/\s*(?:→|->|>|~|ㆍ|·|,|\(|\)|\s-\s)\s*/).map(w => w.replace(/^\d+\s*[.)]\s*/, '').trim()).filter(w => w.length >= 2 && w.length <= 20 && !skip.has(tnorm(w))))];
}
const VIA_TAIL = /(정상|헬기장|입구|약수터|쉼터|전망대|삼거리|사거리|갈림길|계곡|물놀이장|주차장|광장|정자|팔각정|탐방로|등산로)$/;
function viaVariants(nm) {
  const out = [nm], m = nm.match(VIA_TAIL);
  if (m) { const base = nm.slice(0, -m[1].length).trim(); if (base.length >= 2) out.push(`${base} ${m[1]}`, base); }
  return [...new Set(out)];
}
async function fullTrail(p) { // 예전에 담은 항목도 최신 데이터(도착 주소·경유)로 채움
  const t = { ...(p.trail || {}) };
  if (t.id) { const T = await loadTrails().catch(() => []); const d = T.find(y => y.id === t.id); if (d) { t.via ||= d.via; t.ea ||= d.ea; t.en ||= d.en; t.st ||= d.st; t.cy ||= d.cy; } }
  if (!t.via) t.via = ((p.memo || '').match(/경유[:：]\s*(.+)/) || [])[1] || '';
  return t;
}
const hasVia = p => !!(p?.trail?.via || /경유[:：]/.test(p?.memo || '') || p?.trail?.id);
async function madeTrack(p) {
  const t = await fullTrail(p), x = p.place; if (!x?.lat) throw new Error('출발지 위치가 있어야 만들 수 있어요');
  const names = [...viaNames(t), ...(t.en && t.en !== t.st ? [t.en] : [])];
  if (!names.length) throw new Error('메모에 경유지가 없어요');
  const marks = [{ name: t.st || x.name, lat: x.lat, lng: x.lng }];
  let prev = marks[0];
  const missed = [];
  for (const nm of names.slice(0, 14)) {
    let best = null;
    for (const q of viaVariants(nm)) { // '장수산정상' → '장수산 정상' → '장수산' 순으로
      const r = await kSearch(q, { at: prev, radius: 3000, sort: 'acc' }).catch(() => []);
      best = r.slice(0, 6).filter(y => dist(prev, y) <= 3000).map(y => ({ y, sc: dist(prev, y) - 800 * (likeName(nm, y.name) + likeName(y.name, nm)) })).sort((a, b) => a.sc - b.sc)[0]?.y;
      if (best) break;
    }
    if (!best) { missed.push(nm); continue; }
    if (marks.some(m => dist(m, best) < 60)) continue;
    const m = { name: nm, lat: best.lat, lng: best.lng }; marks.push(m); prev = m;
  }
  if (t.ea) { // 도착지는 주소로 확정
    const g = await geocode(t.ea).catch(() => null);
    if (g && dist(x, g) < 20000) { const i = marks.findIndex(m => m.name === t.en); if (i > 0) marks.splice(i, 1); marks.push({ name: t.en, lat: g.lat, lng: g.lng }); }
  }
  const loop = t.cy === '순환' || (t.st && t.en && tnorm(t.st) === tnorm(t.en)) || (t.ea && t.ea === t.sa);
  if (loop && dist(marks.at(-1), marks[0]) > 200) marks.push({ ...marks[0], name: t.en || marks[0].name });
  const middle = marks.filter(m => dist(m, marks[0]) > 120 && dist(m, marks.at(-1)) > 120).length;
  if (marks.length < 2 || middle < 1) throw new Error(`경유지 위치를 못 찾아서 선을 만들지 못했어요${missed.length ? ` (못 찾은 곳: ${missed.slice(0, 4).join(', ')})` : ''}. GPX를 올려 주세요`);
  const points = [];
  for (let i = 0; i < marks.length - 1; i += 6) { // 출발 + 경유 5 + 도착 = 7점씩, 끝점을 겹쳐서
    const seg = marks.slice(i, i + 7); if (seg.length < 2) break;
    const w = await getWalk(seg[0], seg.at(-1), seg.slice(1, -1));
    const add = w?.points?.length ? w.points.map(q => [q[0], q[1], null]) : seg.map(m => [m.lng, m.lat, null]);
    points.push(...(points.length ? add.slice(1) : add));
  }
  const len = points.reduce((a, q, i) => i ? a + hav(points[i - 1], q) : 0, 0);
  if (len < 200) throw new Error('만든 선이 너무 짧아요. 경유지를 제대로 못 찾은 것 같아요');
  if (missed.length) toast(`못 찾은 경유지는 건너뛰었어요: ${missed.slice(0, 4).join(', ')}`, null, null, 6000);
  return { points, marks: marks.map(m => [m.lng, m.lat, m.name]), src: 'made', name: p.title };
}
async function makeFromMemo(id, btn) {
  const p = places.get(id); if (!p) return;
  const label = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = '선 만드는 중…'; }
  try {
    const tr = await madeTrack(p);
    attachTrack(places.get(id) || p, tr);
    try { localStorage.removeItem(GPXWAIT); } catch (e) { }
    if (tCur?.pid === id) openTrailMap(tCur);
  } catch (e) { toast(e.message); }
  finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
}

// 코스 선(트랙): 직접 올린 GPX → 두루누비 GPX → 오픈스트리트맵 → 없음 (받은 건 기기에 기억)
let trkCache = (() => { try { return JSON.parse(localStorage.getItem('jjam-track3') || '{}'); } catch (e) { return {}; } })();
const trkMem = new Map(), trkFlight = new Map(), trkErr = new Map();
function saveTrk(k, v) {
  trkCache[k] = { t: Date.now(), v };
  const ks = Object.keys(trkCache).sort((x, y) => trkCache[x].t - trkCache[y].t);
  while (ks.length > 25) delete trkCache[ks.shift()];
  for (let i = 0; i < 5; i++) { try { localStorage.setItem('jjam-track3', JSON.stringify(trkCache)); break; } catch (e) { const o = Object.keys(trkCache)[0]; if (!o) break; delete trkCache[o]; } }
}
const trkKey = x => x.pid && places.get(x.pid)?.track && places.get(x.pid).track.src !== 'auto' ? 'up:' + x.pid : x.trail?.id ? 'tr:' + x.trail.id : null;
// 지금 바로 알 수 있는 트랙 (없으면 null, 모르면 undefined)
function trackNow(x) {
  const up = x.pid && places.get(x.pid)?.track; if (up && up.src !== 'auto') return withStats(up);
  const k = trkKey(x); if (!k) return null;
  if (trkMem.has(k)) return trkMem.get(k);
  const c = trkCache[k];
  if (c && c.v?.src !== 'auto' && (c.v || Date.now() - c.t < 7 * 864e5)) { const v = c.v ? withStats(c.v) : null; trkMem.set(k, v); return v; }
  return undefined;
}
function withStats(tr) { if (!tr) return null; if (!tr.st) Object.defineProperty(tr, 'st', { value: trackStats(tr.points), enumerable: false }); return tr; }
function getTrack(x) {
  const now = trackNow(x); if (now !== undefined) return Promise.resolve(now);
  const k = trkKey(x); if (trkFlight.has(k)) return trkFlight.get(k);
  const t = x.trail;
  const pr = (async () => {
    let tr = null, failed = '';
    trkErr.delete(k);
    if (!t.gpx && t.id) { const T = await loadTrails().catch(() => []); const d = T.find(y => y.id === t.id); if (d?.gpx) t.gpx = d.gpx; } // 예전에 담은 항목도 새 데이터의 GPX 사용
    if (t.gpx) {
      const { data, error } = await sb.functions.invoke(`${BUZZ_FN}?gpx=${encodeURIComponent(t.gpx)}`, { method: 'GET' }).catch(e => ({ error: e }));
      if (data?.points?.length > 1) tr = { points: data.points, src: 'gpx' };
      else failed = data?.error || (error ? '서버 함수 응답 없음' : '') || (data && !data.points ? 'buzz 함수에 GPX 기능이 없어요 — 함수를 업데이트해 주세요' : '');
    }
    if (!tr && x.lat) { const o = await osmTrack(x.title || t.g || x.name, x, t.km).catch(() => null); if (o) tr = { points: simplify(o.points, 4), branches: (o.branches || []).slice(0, 12).map(g => simplify(g, 6, 200)), name: o.name, src: 'osm' }; }
    // 너무 먼 데서 시작하면(이름만 같은 다른 길) 버림
    if (tr?.src === 'osm' && x.lat && Math.min(hav(tr.points[0], [x.lng, x.lat]), hav(tr.points.at(-1), [x.lng, x.lat])) > 3000) tr = null;
    if (!tr && failed) trkErr.set(k, failed); // 받기 실패는 기억하지 않음 (다음에 다시 시도)
    else saveTrk(k, tr);
    trkFlight.delete(k);
    const v = withStats(tr); trkMem.set(k, v); return v;
  })();
  trkFlight.set(k, pr); return pr;
}
const TRSRC = { gpx: '두루누비 GPX', upload: '내가 올린 GPX', osm: 'OpenStreetMap', made: '메모 경유지로 만든 선(추정)' };
// 트랙 끝을 도착지로 (순환이면 없음)
function trackEnd(x, tr) {
  if (!tr) return undefined;
  const e = tr.points.at(-1), s = tr.points[0];
  if (hav(e, s) < 300) return null;
  return { name: x.trail?.en || '코스 끝', lat: e[1], lng: e[0] };
}
// 트랙 위의 1/3, 2/3 지점 (앱 길찾기 경유지)
function trackVias(tr) {
  const st = tr.st, out = [];
  for (const f of [1 / 3, 2 / 3]) { const i = st.cum.findIndex(c => c >= st.dist * f); const p = tr.points[Math.max(0, i)]; out.push({ lat: p[1], lng: p[0] }); }
  return out;
}
// 카카오맵 앱 도보 길찾기 (경유지 2곳까지), 앱이 없거나 PC면 웹 길찾기
function kakaoWalkNav(a, b, vias = []) {
  const v = vias.slice(0, 2);
  const q = `route?sp=${a.lat},${a.lng}${v[0] ? `&vp=${v[0].lat},${v[0].lng}` : ''}${v[1] ? `&vp2=${v[1].lat},${v[1].lng}` : ''}&ep=${b.lat},${b.lng}&by=FOOT`;
  const web = walkLink(a, b);
  if (isAndroidUA) return `intent://${q}#Intent;scheme=kakaomap;package=net.daum.android.map;S.browser_fallback_url=${encodeURIComponent(web)};end`;
  if (isIOS) return 'kakaomap://' + q;
  return web;
}
function navFor(x, tr) {
  const start = { name: x.name, lat: x.lat, lng: x.lng };
  if (tr) { const e = tr.points.at(-1); return kakaoWalkNav(start, { name: x.trail?.en || x.title, lat: e[1], lng: e[0] }, trackVias(tr)); }
  const end = x.end?.lat ? x.end : null;
  return end ? kakaoWalkNav(start, end) : null;
}

/* ---------- 에브리트레일에서 GPX 받아 오기 (네이버 장소 공유처럼) ---------- */
// 사이트 안 검색 주소가 없어서 구글에서 사이트 한정으로 검색
const ET_RE = /https?:\/\/(?:www\.)?everytrail\.co\.kr\/[^\s'"<>]+/;
export const isEtShare = t => ET_RE.test(t || '') && !/<gpx[\s>]/i.test(t || '');
const etSearch = name => `https://www.google.com/search?q=${encodeURIComponent('site:everytrail.co.kr ' + name)}`;
const GPXWAIT = 'jjam-gpxwait';
function gpxWaiting() { try { const w = JSON.parse(localStorage.getItem(GPXWAIT) || 'null'); return w && Date.now() - w.at < 40 * 60e3 && places.has(w.id) ? w.id : null; } catch (e) { return null; } }
function etFor(id, name) { try { localStorage.setItem(GPXWAIT, JSON.stringify({ id, at: Date.now(), draft: !places.has(id) })); } catch (e) { } window.open(etSearch(name), '_blank', 'noopener'); }
// 에브리트레일에 갔다가 앱으로 돌아오면: 받은 GPX를 바로 고르는 버튼 (파일 선택 창 맨 위에 방금 받은 파일이 보여요)
function etReturnPrompt() {
  let w; try { w = JSON.parse(localStorage.getItem(GPXWAIT) || 'null'); } catch (e) { }
  if (!w || Date.now() - w.at > 40 * 60e3 || Date.now() - w.at < 3000 || Date.now() - (w.shown || 0) < 60e3) return;
  w.shown = Date.now(); try { localStorage.setItem(GPXWAIT, JSON.stringify(w)); } catch (e) { }
  const it = places.get(w.id), name = it?.title || (edit && edit.id === w.id ? $('#oTitle').value : '');
  if (!it && !(edit && edit.id === w.id)) return;
  $('#etMsg').textContent = `에브리트레일에서 받은 GPX를 ‘${name || '이 코스'}’에 넣을까요?`;
  $('#etMake').hidden = !(it && hasVia(it) && it.place?.lat); $('#etMake').dataset.id = w.id;
  const bar = $('#etBar'); bar.hidden = false; clearTimeout(bar._t); bar._t = setTimeout(() => { bar.hidden = true; }, 30000);
}
function gpxToTrack(text, fallback) {
  const g = parseGpx(text), pts = simplify(g.points, 5, 1500);
  return { points: pts, name: g.name || fallback || 'GPX', src: 'upload' };
}
function attachTrack(item, tr, et) {
  const old = item, nxt = { ...item, track: tr, ...(et ? { et } : {}) };
  trkMem.delete('up:' + item.id); put(nxt);
  toast(`‘${item.title}’에 코스 선(GPX)을 넣었어요`, '되돌리기', () => put(old), 8000);
}
// 공유로 들어온 GPX: 작성 중인 폼 → 방금 찾으러 간 항목 → 출발점이 가까운(300m) 걷기 항목 → 새로 담기
export async function openGpxShare(text) {
  if (!ready) return false;
  let tr; try { tr = gpxToTrack(text); } catch (e) { toast(e.message); return true; }
  if (edit) { edit.track = tr; $('#oDlg').classList.add('on'); drawEdit(); toast('작성 중인 항목에 GPX를 넣었어요. 저장을 눌러 주세요'); return true; }
  await Promise.race([loadedP?.catch(() => { }), new Promise(r => setTimeout(r, 6000))]);
  const wid = gpxWaiting(); localStorage.removeItem(GPXWAIT);
  const s0 = tr.points[0];
  const hit = (wid && places.get(wid)) || list().filter(p => isWalk(p.cat) && p.place?.lat).map(p => ({ p, d: hav(s0, [p.place.lng, p.place.lat]) })).filter(o => o.d < 300).sort((a, b) => a.d - b.d)[0]?.p;
  if (hit) { attachTrack(hit, tr); return true; }
  openEdit(); edit.cat = 'trek'; edit.track = tr; edit.title = tr.name; $('#oTitle').value = tr.name;
  edit.place = { name: '출발점', addr: '', lat: s0[1], lng: s0[0] }; drawEdit();
  return true;
}
// 에브리트레일 페이지 주소만 공유된 경우: 그 항목에 링크로 붙이고 GPX 받는 법 안내
export async function openEtShare(text) {
  if (!ready) return false;
  const url = (text.match(ET_RE) || [''])[0];
  if (edit) { edit.et = url; drawEdit(); toast('에브리트레일 링크를 넣었어요. 그 페이지에서 GPX 파일을 받아 공유하면 선이 들어가요'); return true; }
  await Promise.race([loadedP?.catch(() => { }), new Promise(r => setTimeout(r, 6000))]);
  const wid = gpxWaiting(), it = wid && places.get(wid);
  if (it) { put({ ...it, et: url }); toast(`‘${it.title}’에 에브리트레일 링크를 붙였어요. GPX 파일을 받아 공유하면 선도 들어가요`, null, null, 8000); return true; }
  toast('에브리트레일 링크예요. 코스 GPX 파일을 받아서 공유해 주세요');
  return true;
}

/* ---------- 코스 지도 (크게 보기): 선, 1km 표시, 고도, 내 위치 ---------- */
let tmap = null, tmapObjs = [], tWatch = null, tCur = null;
async function openTrailMap(x) {
  tCur = x; const dlg = $('#tDlg');
  $('#tTitle').textContent = x.title || x.name;
  $('#tElev').innerHTML = ''; $('#tHere').textContent = ''; $('#tNav').hidden = $('#tGpx').hidden = $('#tEt').hidden = $('#tEtOpen').hidden = $('#tMake').hidden = true;
  dlg.classList.add('on');
  const known = trackNow(x);
  if (known === undefined) { // 먼저 출발점만 보여 주고 선을 찾음
    $('#tInfo').textContent = '코스 선 찾는 중…';
    drawTrailMap(x, null, true).catch(() => { });
  }
  const tr = known !== undefined ? known : await getTrack(x).catch(() => null);
  if (tCur !== x) return;
  await drawTrailMap(x, tr, false);
}
async function drawTrailMap(x, tr, pending) {
  let k; try { k = await kakao(); } catch (e) { $('#tInfo').textContent = e.message; return; }
  const M = k.maps, box = $('#tMap');
  if (!tmap || !box.firstChild) { box.innerHTML = ''; tmap = new M.Map(box, { center: new M.LatLng(x.lat, x.lng), level: 5 }); }
  for (const o of tmapObjs) o.setMap(null); tmapObjs = [];
  const bounds = new M.LatLngBounds(), pin = (p, txt, cls, z = 3) => { const el = document.createElement('span'); el.className = 'cpin ' + cls; el.textContent = txt; tmapObjs.push(new M.CustomOverlay({ map: tmap, position: new M.LatLng(p[1], p[0]), content: el, xAnchor: .5, yAnchor: .5, zIndex: z })); bounds.extend(new M.LatLng(p[1], p[0])); };
  if (tr) {
    for (const g of tr.branches || []) tmapObjs.push(new M.Polyline({ map: tmap, path: g.map(p => new M.LatLng(p[1], p[0])), strokeWeight: 3, strokeColor: '#7f77dd', strokeOpacity: .6, strokeStyle: 'shortdash' }));
    tmapObjs.push(new M.Polyline({ map: tmap, path: tr.points.map(p => new M.LatLng(p[1], p[0])), strokeWeight: 6, strokeColor: '#0f6e56', strokeOpacity: .9 }));
    for (const p of tr.points) bounds.extend(new M.LatLng(p[1], p[0]));
    for (const km of tr.st.kms) pin(km, String(km[2]), 'km', 2);
    for (const m of (tr.marks || []).slice(1, -1)) { const el = document.createElement('span'); el.className = 'cvia'; el.title = m[2]; tmapObjs.push(new M.CustomOverlay({ map: tmap, position: new M.LatLng(m[1], m[0]), content: el, xAnchor: .5, yAnchor: .5, zIndex: 1 })); }
    const loop = hav(tr.points[0], tr.points.at(-1)) < 300;
    pin(tr.points[0], loop ? '출발·도착' : '출발', 'start'); if (!loop) pin(tr.points.at(-1), '도착', 'end');
    const st = tr.st;
    $('#tInfo').textContent = [`${(st.dist / 1000).toFixed(1)}km`, x.trail?.m ? '약 ' + dur(x.trail.m) : '', st.hasE ? `오르막 +${st.up}m · 최고 ${st.maxE}m` : '', '선: ' + (TRSRC[tr.src] || tr.src)].filter(Boolean).join(' · ');
    $('#tElev').innerHTML = elevSvg(tr.points, st, 320, 64);
  } else if (pending) {
    pin([x.lng, x.lat], '출발', 'start');
  } else {
    // 선이 없으면 도착지 주소·이름을 찾아 출발→도착을 점선으로
    const end = x.end !== undefined ? x.end : await trailEndOf(x).catch(() => null);
    if (tCur !== x) return;
    pin([x.lng, x.lat], '출발', 'start');
    if (end?.lat) { pin([end.lng, end.lat], '도착', 'end'); tmapObjs.push(new M.Polyline({ map: tmap, path: [new M.LatLng(x.lat, x.lng), new M.LatLng(end.lat, end.lng)], strokeWeight: 4, strokeColor: '#0f6e56', strokeOpacity: .7, strokeStyle: 'shortdash' })); x.end = end; }
    const why = trkErr.get(trkKey(x));
    $('#tInfo').textContent = why ? `코스 선을 못 받았어요 (${why}). 잠시 뒤 다시 열어 보거나 GPX를 올려 주세요.` : '이 코스는 선 데이터가 없어요. 출발·도착만 보여요. 코스 GPX를 올리면 선으로 그려 줘요.';
  }
  if (pending) { tmap.relayout(); tmap.setBounds(bounds, 30, 30, 30, 30); return; }
  tmap.relayout(); tmap.setBounds(bounds, 30, 30, 30, 30);
  const nav = navFor(x, tr); $('#tNav').hidden = !nav; if (nav) $('#tNav').href = nav;
  $('#tGpx').hidden = !tr;
  const own = x.pid && places.get(x.pid), weak = !tr || tr.src === 'osm';
  $('#tEt').hidden = !(weak && own); $('#tEtOpen').hidden = !own?.et; if (own?.et) $('#tEtOpen').href = own.et;
  $('#tMake').hidden = !(weak && own && hasVia(own));
  tmapObjs.tr = tr;
}
// 지금 코스 선을 GPX 파일로 내려받기
function downloadGpx() {
  const tr = tmapObjs.tr, x = tCur; if (!tr || !x) return;
  const nm = (x.title || x.name || '코스').replace(/[<&>]/g, '');
  const pts = tr.points.map(p => `<trkpt lat="${p[1]}" lon="${p[0]}">${p[2] != null ? `<ele>${p[2]}</ele>` : ''}</trkpt>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="jjam" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${nm}</name><trkseg>${pts}</trkseg></trk></gpx>`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([xml], { type: 'application/gpx+xml' }));
  a.download = nm.replace(/[\\/:*?"|]/g, '') + '.gpx'; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function closeTrailMap() { $('#tDlg').classList.remove('on'); tCur = null; if (tWatch != null) { navigator.geolocation.clearWatch(tWatch); tWatch = null; } $('#tMe').setAttribute('aria-pressed', 'false'); }
async function toggleMe() {
  if (tWatch != null) { navigator.geolocation.clearWatch(tWatch); tWatch = null; $('#tMe').setAttribute('aria-pressed', 'false'); $('#tHere').textContent = ''; return; }
  if (!navigator.geolocation) return toast('이 브라우저는 위치를 지원하지 않아요');
  const k = await kakao(), M = k.maps; let dot = null;
  $('#tMe').setAttribute('aria-pressed', 'true');
  tWatch = navigator.geolocation.watchPosition(pos => {
    const p = [pos.coords.longitude, pos.coords.latitude], ll = new M.LatLng(p[1], p[0]);
    if (!dot) { const el = document.createElement('span'); el.className = 'medot'; dot = new M.CustomOverlay({ map: tmap, position: ll, content: el, xAnchor: .5, yAnchor: .5, zIndex: 5 }); tmapObjs.push(dot); tmap.panTo(ll); } else dot.setPosition(ll);
    const tr = tmapObjs.tr;
    if (tr) {
      const n = nearestOn(tr.points, tr.st, p);
      $('#tHere').textContent = n.off > 150 ? `코스에서 ${n.off >= 1000 ? (n.off / 1000).toFixed(1) + 'km' : Math.round(n.off) + 'm'} 떨어져 있어요` : `코스 ${Math.round(n.frac * 100)}% 지점 · 남은 거리 ${((1 - n.frac) * tr.st.dist / 1000).toFixed(1)}km`;
      $('#tElev').innerHTML = elevSvg(tr.points, tr.st, 320, 64, n.off <= 150 ? n.frac : null);
    } else $('#tHere').textContent = '';
  }, () => { toast('위치 권한을 허락해 주세요'); toggleMe(); }, { enableHighAccuracy: true, maximumAge: 5000 });
}

// 카카오맵 도보 길찾기 링크 (앱이 있으면 앱으로)
const walkLink = (a, b) => `https://map.kakao.com/link/by/walk/${encodeURIComponent(a.name || '출발')},${a.lat},${a.lng}/${encodeURIComponent(b.title || b.name || '도착')},${b.lat},${b.lng}`;

// 코스 지도: 번호 핀 + 순서대로 잇는 점선 (직선이라 '대략적인' 경로), 편도 길은 출발→도착을 한 번 더 이음
let cmap = null, cmapObjs = [], cmapSig = '';
async function drawMap() {
  const box = $('#cMap');
  if (!course) { box.hidden = true; cmapSig = ''; return; }
  const pts = [];
  if (course.anchor && !course.anchor.pid && course.anchor.lat) pts.push({ ...course.anchor, kind: 'start' });
  course.slots.forEach((s, n) => { const x = s.cands[s.i]; if (x?.lat) { pts.push({ ...x, kind: 'stop', n }); if (x.end?.lat) pts.push({ ...x.end, kind: 'end', n }); } });
  const sig = pts.map(p => p.lat.toFixed(5) + ',' + p.lng.toFixed(5)).join('|');
  if (pts.length < 1) { box.hidden = true; return; }
  box.hidden = false;
  if (sig === cmapSig && cmap) return;
  cmapSig = sig;
  let k; try { k = await kakao(); } catch (e) { box.hidden = true; return; }
  const M = k.maps, LL = (p) => new M.LatLng(p.lat, p.lng);
  if (!cmap || !box.firstChild) { box.innerHTML = ''; cmap = new M.Map(box, { center: LL(pts[0]), level: 5 }); cmap.setZoomable(true); }
  for (const o of cmapObjs) o.setMap(null); cmapObjs = [];
  const bounds = new M.LatLngBounds();
  // 이동 선: 걸을 만한 구간(3km 이하)은 실제 도보 경로(실선), 나머지는 직선 점선. 길(트래킹) 출발→도착은 초록 점선
  const legs = [];
  for (let i = 1; i < pts.length; i++) legs.push({ a: pts[i - 1], b: pts[i], trail: pts[i].kind === 'end' });
  const lines = legs.map(l => new M.Polyline({ map: cmap, path: [LL(l.a), LL(l.b)], strokeWeight: 4, strokeColor: l.trail ? '#13a06f' : '#062a1c', strokeOpacity: .7, strokeStyle: 'shortdash' }));
  cmapObjs.push(...lines);
  pts.forEach((p, i) => {
    bounds.extend(LL(p));
    const C = CATS[p.cat] || {}, el = document.createElement('button');
    el.type = 'button'; el.className = 'cpin' + (p.kind === 'stop' ? '' : ' sub');
    el.style.setProperty('--c', p.kind === 'stop' ? C.c || '#062a1c' : '#062a1c');
    el.textContent = p.kind === 'start' ? '출발' : p.kind === 'end' ? '도착' : String(p.n + 1);
    el.title = p.kind === 'end' ? p.name + ' (도착)' : p.title || p.name;
    if (p.kind !== 'start') el.addEventListener('click', () => { const s = document.querySelectorAll('#cOut .stop')[p.n]; if (s) { const r = s.getBoundingClientRect(); window.scrollTo({ top: scrollY + r.top - (innerHeight - r.height) / 2, left: 0, behavior: 'smooth' }); } });
    cmapObjs.push(new M.CustomOverlay({ map: cmap, position: LL(p), content: el, yAnchor: .5, xAnchor: .5, zIndex: p.kind === 'stop' ? 3 : 2 }));
  });
  cmap.relayout();
  if (pts.length > 1) cmap.setBounds(bounds, 40, 30, 30, 30); else cmap.setCenter(LL(pts[0]));
  // 도보 경로를 받아 오면 직선을 실제 길로 바꾸고, 이동 시간 문구도 실제 값으로 다시 그림
  const mySig = sig; let changed = false;
  // 걷기 코스: 코스 선(GPX·OSM)이 있으면 그 선을 초록 실선으로, 1km마다 작은 표시. 도착지가 바뀌면 다음 구간도 다시 그림
  const trailJobs = course.slots.map(s => s.cands[s.i]).filter(x => x?.trail && x.lat).map(async x => {
    const known = trackNow(x) !== undefined, tr = await getTrack(x).catch(() => null);
    if (!known && cmapSig === mySig) changed = true; // 카드의 '코스 선' 문구 다시 그리기
    if (!tr || cmapSig !== mySig) return;
    const path = tr.points.map(p => new M.LatLng(p[1], p[0])), opt = { strokeColor: '#0f6e56', strokeStyle: 'solid', strokeOpacity: .9, strokeWeight: 6 };
    const i = legs.findIndex(l => l.trail && l.a.lat === x.lat && l.a.lng === x.lng);
    if (i >= 0) { lines[i].setPath(path); lines[i].setOptions(opt); } else cmapObjs.push(new M.Polyline({ map: cmap, path, ...opt }));
    for (const km of tr.st.kms) { const el = document.createElement('span'); el.className = 'cpin km'; el.textContent = km[2]; cmapObjs.push(new M.CustomOverlay({ map: cmap, position: new M.LatLng(km[1], km[0]), content: el, xAnchor: .5, yAnchor: .5, zIndex: 1 })); }
    const e = trackEnd(x, tr), old = x.end;
    if (e !== undefined && (!!e !== !!old || (e && old && dist(e, old) > 150))) { x.end = e; changed = true; }
  });
  await Promise.all([...trailJobs, ...legs.map(async (l, i) => {
    if (l.trail || dist(l.a, l.b) > WALK_MAX || dist(l.a, l.b) < 40) return;
    const had = !!wkGet(l.a, l.b), w = await getWalk(l.a, l.b);
    if (!w || cmapSig !== mySig) return;
    lines[i].setPath(w.points.map(p => new M.LatLng(p[1], p[0])));
    lines[i].setOptions({ strokeStyle: 'solid', strokeOpacity: .85, strokeWeight: 5 });
    if (!had) changed = true;
  })]);
  if (changed && cmapSig === mySig && course) drawCourse(course.saved);
}

// 자리마다 후보 상위 5곳(+지금 고른 곳)을 옆으로 넘기며 고르는 줄
const TOPN = 5;
function stripHtml(s, n, from) {
  const idx = s.cands.slice(0, TOPN).map((_, i) => i); if (s.i >= TOPN) idx.push(s.i);
  return `<div class="cstrip" data-strip="${n}" aria-label="다른 후보">${idx.map(i => {
    const x = s.cands[i], C = CATS[x.cat] || CATS.food, b = bzGet(x), img = thumbOf(x), d = dist(from, x);
    const tag = b && !b.error ? (b.recent ? `🔥${b.recent}${b.waiting ? ` · 웨이팅${b.waiting}` : ''}` : '후기 적음') : x.trail ? trailLine(x.trail).split(' · ').slice(0, 2).join(' · ') : x.pid ? '우리 목록' : '';
    return `<button type="button" class="ccand${i === s.i ? ' on' : ''}" data-pick="${n}:${i}" style="--c:${C.c}"${i === s.i ? ' aria-current="true"' : ''}>
      <span class="cimg">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<i>${C.e}</i></span>
      <b>${esc(x.title || x.name)}</b><small>${esc([tag, isFinite(d) ? (d < 1000 ? Math.round(d / 10) * 10 + 'm' : (d / 1000).toFixed(1) + 'km') : ''].filter(Boolean).join(' · '))}</small></button>`;
  }).join('')}</div>`;
}
function drawCourse(saved) {
  if (!course) { $('#cOut').innerHTML = ''; drawMap().catch(() => { }); return; }
  if (saved) course.saved = saved;
  if (!course.buzzing) { course.buzzing = true; fillCourseBuzz(course).catch(() => { course.buzzed = true; }); }
  let prev = course.anchor, html = '';
  course.slots.forEach((s, n) => {
    const x = s.cands[s.i], C = CATS[x.cat] || CATS.food, d = dist(prev, x);
    if (n || (course.anchor && !course.anchor.pid && isFinite(d) && d > 80)) {
      const w = d <= WALK_MAX ? wkGet(prev, x) : null;
      const lbl = w ? `걸어서 ${Math.max(1, Math.round(w.time / 60))}분 · ${w.distance >= 1000 ? (w.distance / 1000).toFixed(1) + 'km' : Math.round(w.distance / 10) * 10 + 'm'}` : legLabel(d);
      html += `<li class="leg">${n ? (prev.isEnd ? `${esc(prev.name)}(도착)에서 ` : '') : `${esc(course.anchor.name)}에서 `}${lbl}${isFinite(d) && prev.lat ? ` <a class="leglink" href="${esc(walkLink(prev, x))}" target="_blank" rel="noopener">${d <= WALK_MAX ? '🚶 길찾기' : '길찾기'} ↗</a>` : ''}</li>`;
    }
    const badge = x.pub ? `<span class="otag m">${esc(SRC[x.trail?.src] || '공공 코스')}</span>` : x.rec ? '<span class="otag r">카카오 추천</span>' : x.visited ? '<span class="otag v">가봤음</span>' : x.pid ? '<span class="otag m">우리 목록</span>' : '';
    const inList = x.pid || list().some(p => p.place?.kid && p.place.kid === x.kid);
    html += `<li class="stop" style="--c:${C.c}"><div class="when"><b>${esc(s.time)}</b><small>${esc(s.label)}</small></div>
      <div class="sbody"><div class="pc-top"><span class="otag">${C.e} ${C.n}</span>${badge}</div>
      <h3>${esc(x.title || x.name)}</h3><p class="pc-sub">${esc([x.title && x.title !== x.name ? (x.trail ? '출발 ' : '') + x.name : '', x.rec && !x.pub ? (x.kcat || '').split(' > ').pop() : '', region(x.jibun || x.addr)].filter(Boolean).join(' · '))}</p>${x.trail ? `<p class="pc-trail">${esc(trailLine(x.trail))}${x.end ? ` · 도착 ${esc(x.end.name)}` : ''}</p>${(tr => tr ? `<div class="minielev">${elevSvg(tr.points, tr.st, 320, 36)}</div><small class="mute">코스 선: ${esc(TRSRC[tr.src] || '')} · ${(tr.st.dist / 1000).toFixed(1)}km${tr.st.hasE ? ` · 오르막 +${tr.st.up}m` : ''}</small>` : tr === null ? '<small class="mute">코스 선 없음 · 출발·도착만 표시</small>' : '')(trackNow(x))}` : ''}${buzzCats(x.cat) && !x.trail ? `<div class="buzz">${photosHtml(bzGet(x))}${buzzHtml(bzGet(x)) || (course.buzzed ? '' : '<small class="mute">후기 세는 중…</small>')}</div>` : ''}
      <div class="pc-acts">${naverA({ title: x.name, naver: x.naver, place: x, trail: x.trail }, undefined, x.pid)}${buzzCats(x.cat) && !x.trail ? socialA(x) : ''}${x.trail ? `<button class="mini" data-tnav="${n}">🗺 코스 지도</button>` : ''}${x.rec && !inList ? `<button class="mini" data-keep="${n}">☆ 목록에 담기</button>` : ''}</div>${!s.fixed && !saved ? themesHtml(s, n) : ''}${s.cands.length > 1 && !s.fixed && !saved ? stripHtml(s, n, prev) : ''}</div></li>`;
    prev = x.end ? { ...x.end, isEnd: true } : x;
  });
  const last = course.slots.at(-1).cands[course.slots.at(-1).i];
  const scrolls = [...document.querySelectorAll('#cOut [data-strip]')].map(e => [e.dataset.strip, e.scrollLeft]);
  $('#cOut').innerHTML = `<ol class="course">${html}</ol>
    <div class="cacts">${saved ? `<span class="mute small">저장한 코스: ${esc(saved.title)}</span>` : '<button class="btn pri" id="cSave">이 코스 저장</button><button class="btn" id="cAgain">다시 짜기</button>'}
    <a class="btn" href="https://map.kakao.com/link/to/${encodeURIComponent(last.name)},${last.lat},${last.lng}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;text-decoration:none">마지막 장소 길찾기 ↗</a></div>
    <p class="cmsg small">${saved ? '' : '자리마다 아래 줄을 옆으로 넘겨 다른 곳을 고를 수 있어요. 카페·식당은 테마를 고를 수 있고, 같은 테마를 한 번 더 누르면 안 본 곳을 더 넓게 찾아요. 카카오 추천은 최근 3달 블로그·카페 후기(협찬 제외)가 많은 순이에요.'}</p>`;
  for (const [k, v] of scrolls) { const e = document.querySelector(`#cOut [data-strip="${k}"]`); if (e) e.scrollLeft = v; }
  drawMap().catch(() => { $('#cMap').hidden = true; });
}
function setAnchor(a) {
  cAnchor = a;
  $('#cWhere').value = ''; $('#cWhere').hidden = !!a; $('#cHere').hidden = !!a;
  $('#cAnchor').innerHTML = a ? `<span class="otag big">📍 ${esc(a.name)}</span><button type="button" class="mini" id="cUnanchor">바꾸기</button>` : '';
}
function myLocation() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('이 브라우저는 위치를 지원하지 않아요'));
    navigator.geolocation.getCurrentPosition(p => { here = { lat: p.coords.latitude, lng: p.coords.longitude }; res(here); }, () => rej(new Error('위치 권한을 허락해 주세요')), { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
}

// 특정 항목을 기준으로 코스 짜기 (카드·편집 창의 버튼)
function courseFrom(p) {
  if (!p?.place?.lat) return toast('위치가 있어야 코스를 짤 수 있어요');
  setAnchor({ name: p.title, lat: p.place.lat, lng: p.place.lng, pid: p.id });
  if (location.hash !== '#out') location.hash = '#out';
  window.scrollTo({ top: 0, behavior: 'smooth' }); buildCourse();
}

/* ---------- 이벤트 ---------- */
function bind() {
  // 필터·목록
  $('#oFilters').addEventListener('click', e => { const b = e.target.closest('[data-of]'); if (b) { oFilt = b.dataset.of; render(); } });
  $('#oAdd').addEventListener('click', () => openEdit());
  const openCard = e => {
    if (e.target.closest('a,button')) return;
    const c = e.target.closest('[data-pid]'); if (c) openEdit(places.get(c.dataset.pid));
  };
  for (const g of ['#oGrid', '#oSeen']) {
    $(g).addEventListener('click', openCard);
    $(g).addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-pid]')) openEdit(places.get(e.target.dataset.pid)); });
  }
  // 네이버 지도를 연 항목 기억 (돌아와서 공유하면 그 항목에 붙임)
  document.addEventListener('click', e => { if (e.target.closest('#oDlg a')) saveDraft(); const a = e.target.closest('[data-nv]'); if (a) try { localStorage.setItem(NVWAIT, JSON.stringify({ id: a.dataset.nv, at: Date.now() })); } catch (err) { } }, true);
  document.getElementById('out').addEventListener('click', e => {
    if (e.target.closest('[data-oadd]')) return openEdit();
    const tp = e.target.closest('[data-tnavp]');
    if (tp) { const p = places.get(tp.dataset.tnavp); openTrailMap({ ...toStop(p), trail: p.trail || {} }); return; }
    const f = e.target.closest('[data-from]');
    if (f) { courseFrom(places.get(f.dataset.from)); return; }
    const cs = e.target.closest('[data-course]');
    if (cs) { const c = places.get(cs.dataset.course); course = { len: c.len, anchor: c.anchor, slots: c.stops.map(s => ({ time: s.time, label: s.label, cands: [s], i: 0 })) }; drawCourse(c); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const cd = e.target.closest('[data-cdel]');
    if (cd) { const c = places.get(cd.dataset.cdel); del(c.id); toast('코스를 지웠어요', '되돌리기', () => put(c)); }
  });

  // 담기·편집 창
  $('#oCat').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { edit.cat = b.dataset.v; edit.catTouched = true; drawEdit(); } });
  // 어느 칸에든 네이버 지도 공유 텍스트를 붙여넣으면 이름·링크·위치를 한 번에 채움
  for (const id of ['#oTitle', '#oLoc', '#oNaver']) $(id).addEventListener('paste', e => {
    const t = e.clipboardData?.getData('text') || '';
    if (isNaverShare(t)) { e.preventDefault(); applyNaver(t); }
  });
  // 붙여넣기 이벤트 없이 들어온 경우(자동완성 등): 링크 말고 이름도 같이 있으면 반영
  $('#oNaver').addEventListener('change', () => { const v = $('#oNaver').value.trim(); if (isNaverShare(v) && v !== v.match(NAVER_RE)[0]) applyNaver(v); });
  $('#oTitle').addEventListener('input', () => { edit.title = $('#oTitle').value; });
  // 가게 종류는 제목칸에서 바로 찾고, 등산·트래킹은 위치칸에서 따로 찾음
  suggest($('#oTitle'), $('#oTitleSug'), setPlace, { near: () => here, when: () => edit && !isWalk(edit.cat) });
  // 등산·트래킹은 제목칸에서 공공 코스(국립공원·지역 걷기길·코리아둘레길)를 찾음
  suggest($('#oTitle'), $('#oTrailSug'), pickTrail, { when: () => edit && isWalk(edit.cat), source: q => searchTrails(q, edit?.cat) });
  suggest($('#oLoc'), $('#oLocSug'), setPlace, { near: () => here });
  $('#oPlace').addEventListener('click', e => { if (e.target.id === 'oUnplace') { delete edit.place; drawEdit(); } });
  $('#oAttach').addEventListener('click', e => {
    const b = e.target.closest('[data-attach]'); if (!b || !shareText) return;
    const t = shareText, old = places.get(b.dataset.attach); closeEdit(); if (old) attachNaver(old, parseNaver(t), t);
  });
  $('#oLinks').addEventListener('click', e => { if (e.target.closest('[data-cfrom]')) { const p = places.get(edit.id); closeEdit(); courseFrom(p); } });
  $('#oGpx').addEventListener('click', e => { if (e.target.id === 'oUngpx') { delete edit.track; drawEdit(); } });
  $('#oGpxFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f || !edit) return;
    if (f.size > 8e6) return toast('파일이 너무 커요 (8MB까지)');
    try {
      const g = parseGpx(await f.text()), pts = simplify(g.points, 5, 1500);
      edit.track = { points: pts, name: g.name || f.name.replace(/\.gpx$/i, ''), src: 'upload' };
      if (!$('#oTitle').value.trim()) { edit.title = edit.track.name; $('#oTitle').value = edit.track.name; }
      if (!edit.place) { // 출발점을 위치로
        const a = await (async () => { try { const k = await kakao(), S = k.maps.services; return await new Promise(r => new S.Geocoder().coord2Address(pts[0][0], pts[0][1], (d, st) => r(st === S.Status.OK && d[0] ? (d[0].road_address || d[0].address).address_name : ''))); } catch (err) { return ''; } })();
        edit.place = { name: '출발점', addr: a, jibun: a, lat: pts[0][1], lng: pts[0][0] };
      }
      drawEdit(); toast('GPX를 붙였어요');
    } catch (err) { toast(err.message); }
  });
  $('#tClose').addEventListener('click', closeTrailMap);
  $('#tDlg').addEventListener('click', e => { if (e.target.id === 'tDlg') closeTrailMap(); });
  $('#tMe').addEventListener('click', toggleMe);
  $('#tGpx').addEventListener('click', downloadGpx);
  $('#etPick').addEventListener('click', () => { $('#etBar').hidden = true; $('#etFile').click(); });
  $('#etLater').addEventListener('click', () => { $('#etBar').hidden = true; });
  $('#etMake').addEventListener('click', e => { $('#etBar').hidden = true; makeFromMemo(e.currentTarget.dataset.id); });
  $('#tMake').addEventListener('click', e => { if (tCur?.pid) makeFromMemo(tCur.pid, e.currentTarget); });
  $('#etNo').addEventListener('click', () => { $('#etBar').hidden = true; localStorage.removeItem(GPXWAIT); });
  $('#etFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 8e6) return toast('파일이 너무 커요 (8MB까지)');
    openGpxShare(await f.text());
  });
  $('#tEt').addEventListener('click', () => { const x = tCur; if (x?.pid) { etFor(x.pid, x.title || x.name); toast('에브리트레일에서 코스 GPX를 받아 공유 → 짬 나면을 누르면 이 코스에 들어가요', null, null, 7000); } });
  $('#oEt').addEventListener('click', () => { if (!edit) return; if (!places.has(edit.id)) saveDraft(); etFor(edit.id, $('#oTitle').value.trim() || edit.title); });
  $('#oTrail').addEventListener('click', e => { if (e.target.id === 'oUntrail') { delete edit.trail; drawEdit(); } });
  $('#oForm').addEventListener('submit', e => {
    e.preventDefault();
    const t = $('#oTitle').value.trim(); if (!t) { $('#oTitle').focus(); return; }
    const nv = ($('#oNaver').value.match(NAVER_RE) || [''])[0];
    delete edit.catTouched;
    const p = { ...edit, title: t.slice(0, 80), memo: $('#oMemo').value.trim(), naver: /^https:\/\/(naver\.me|m?\.?map\.naver\.com|map\.naver\.com|m\.place\.naver\.com|place\.naver\.com)\//.test(nv) ? nv : '', visited: $('#oVisited').checked };
    if (local) p.localOnly = true;
    try { localStorage.setItem(LASTCAT, p.cat); } catch (err) { }
    const isNew = !places.has(p.id); closeEdit(); put(p);
    if (isNew) toast(`${CATS[p.cat].n}에 담았어요${p.place ? '' : ' · 위치가 없으면 코스엔 안 들어가요'}`);
  });
  $('#oCancel').addEventListener('click', closeEdit);
  $('#oForm').addEventListener('input', saveDraft); $('#oForm').addEventListener('change', saveDraft);
  $('#oDlg').addEventListener('click', e => { if (e.target.id === 'oDlg') closeEdit(); });
  $('#oDel').addEventListener('click', () => { const p = places.get(edit.id); closeEdit(); if (p) { del(p.id); toast(`'${p.title}'을(를) 지웠어요`, '되돌리기', () => put(p)); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#tDlg').classList.contains('on')) closeTrailMap(); else if (edit) closeEdit(); } });

  // 코스 짜기
  const savedMatches = q => list().filter(p => p.place?.lat && (p.title + ' ' + (p.place.name || '')).toLowerCase().includes(q.toLowerCase())).slice(0, 4)
    .map(p => ({ ...p.place, label: p.title, cat: p.cat, sub: '우리 목록 · ' + region(p.place.jibun || p.place.addr), pid: p.id }));
  suggest($('#cWhere'), $('#cWhereSug'), x => setAnchor({ name: x.label || x.name, lat: x.lat, lng: x.lng, pid: x.pid }), { extra: savedMatches, near: () => here });
  $('#cHere').addEventListener('click', async () => {
    try { const h = await myLocation(); setAnchor({ name: '내 위치', ...h }); } catch (e) { toast(e.message); }
  });
  $('#cAnchor').addEventListener('click', e => { if (e.target.id === 'cUnanchor') { setAnchor(null); $('#cWhere').focus(); } });
  drawPicks();
  $('#cPick').addEventListener('click', e => { // 누를 때마다 켜기/끄기, 식사만 1 → 2(점심·저녁) → 끄기
    const b = e.target.closest('[data-pk]'); if (!b) return; const k = b.dataset.pk;
    cPick = { ...cPick, [k]: k === 'food' ? ((cPick.food || 0) + 1) % 3 : cPick[k] ? 0 : 1 };
    for (const x of Object.keys(cPick)) if (!cPick[x]) delete cPick[x];
    try { localStorage.setItem(PICKKEY, JSON.stringify(cPick)); } catch (err) { } drawPicks();
  });
  $('#cGo').addEventListener('click', buildCourse);
  $('#cNoChain').checked = noChain;
  $('#cNoChain').addEventListener('change', e => {
    noChain = e.target.checked; try { localStorage.setItem(NOCHAIN, noChain ? '1' : '0'); } catch (err) { }
    if (course && !course.saved) course.slots.forEach((s, n) => { if (THEMES[s.t] && !s.fixed) rethemeSlot(n); });
  });
  $('#cWhere').addEventListener('keydown', e => { if (e.key === 'Enter' && $('#cWhereSug').hidden) { e.preventDefault(); buildCourse(); } });
  $('#cOut').addEventListener('click', e => {
    const tn = e.target.closest('[data-tnav]');
    if (tn) { const s = course.slots[+tn.dataset.tnav]; openTrailMap(s.cands[s.i]); return; }
    const tm = e.target.closest('[data-thm]');
    if (tm) { const [n, k] = tm.dataset.thm.split(':'); rethemeSlot(+n, k); return; }
    const pk = e.target.closest('[data-pick]');
    if (pk) {
      const [n, i] = pk.dataset.pick.split(':').map(Number), s = course.slots[n];
      if (s.i === i) return;
      s.touched = true; s.i = i; drawCourse(course.saved);
      const x = s.cands[i]; if (x.trail && x.end === undefined) trailEndOf(x).then(e => { x.end = e; drawCourse(course.saved); });
      return;
    }
    const sw = e.target.closest('[data-swap]');
    if (sw) {
      const s = course.slots[+sw.dataset.swap]; s.touched = true; s.i = (s.i + 1) % s.cands.length; drawCourse(course.saved);
      if (buzzCats(s.cands[s.i].cat) && !bzGet(s.cands[s.i])) getBuzz(s.cands[s.i]).then(() => drawCourse(course.saved));
      const x = s.cands[s.i]; if (x.trail && x.end === undefined) trailEndOf(x).then(e => { x.end = e; drawCourse(); });
      return;
    }
    const k = e.target.closest('[data-keep]');
    if (k) {
      const s = course.slots[+k.dataset.keep], x = s.cands[s.i];
      const p = { id: newId(), cat: x.cat, title: x.title || x.name, ...(x.trail ? { trail: x.trail, memo: trailMemo(x.trail) } : {}), place: { name: x.name, addr: x.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid }, visited: false, created: Date.now(), ...(local ? { localOnly: true } : {}) }; p.memo ??= '';
      put(p); s.cands[s.i] = { ...toStop(p) }; drawCourse(); toast(`${CATS[p.cat].n}에 담았어요`);
      return;
    }
    if (e.target.id === 'cAgain') return buildCourse();
    if (e.target.id === 'cSave') {
      const stops = course.slots.map(s => ({ ...s.cands[s.i], time: s.time, label: s.label }));
      const c = { id: newId(), cat: 'course', title: `${course.anchor.name} 코스 · ${course.slots.map(s => s.time).join('→')}`, len: course.len, anchor: course.anchor, stops, created: Date.now(), ...(local ? { localOnly: true } : {}) };
      put(c); toast('코스를 저장했어요 · 아래 ‘저장한 코스’에 있어요'); drawCourse(c);
    }
  });
}

let started = false, loadedP = null;
export async function startOut(client, u, toastFn) {
  if (started) return; started = true;
  sb = client; user = u; toast = toastFn || toast;
  bind(); ready = true; loadCache(); render();
  const dr = loadDraft();
  // 공유로 열린 경우(#import, ?text=)는 주소를 건드리지 않음 — 바꾸면 공유 내용을 못 읽음. 화면 전환은 공유 처리 쪽에서
  const sharing = location.hash === '#import' || /[?&](text|title|url)=/.test(location.search);
  if (dr) { if (!sharing && !location.hash.startsWith('#out')) location.hash = '#out'; openEdit(dr); }
  loadedP = loadAll(); await loadedP; if (!local) subscribe();
}
// 화면에 보일 때마다 (위치 권한이 이미 있으면 내 위치를 조용히 알아 둠)
export function showOut() {
  render();
  navigator.permissions?.query({ name: 'geolocation' }).then(s => { if (s.state === 'granted') myLocation().catch(() => { }); }).catch(() => { });
}
