// 같이 시간 나면 — 같이 갈 곳(등산·트래킹·쇼핑·카페·맛집)을 모아 두고, 반나절·하루 코스로 묶기
import * as CFG from './config.js';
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
  return new Promise((res, rej) => ps.keywordSearch(q, (data, st) => st === S.Status.OK ? res(data.map(fromKakao)) : st === S.Status.ZERO_RESULT ? res([]) : rej(new Error('카카오 검색 실패')), opt));
}
function guessCat(x) {
  const t = (x.kcat || '') + ' ' + x.name;
  if (x.code === 'CE7' || /카페|커피|디저트|베이커리/.test(t)) return 'cafe';
  if (x.code === 'FD6' || /음식점/.test(t)) return 'food';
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

/* ---------- 지도 링크 ---------- */
const placeName = p => p.place?.name || p.title;
const naverUrl = p => safeUrl(p.naver) || `https://map.naver.com/p/search/${encodeURIComponent(placeName(p))}`;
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
    <h3>${esc(p.title)}</h3>${sub ? `<p class="pc-sub">${esc(sub)}</p>` : ''}${p.memo ? `<p class="pc-memo">${esc(p.memo)}</p>` : ''}
    <div class="pc-acts"><a class="mini" href="${esc(naverUrl(p))}" target="_blank" rel="noopener">네이버 지도 ↗</a>${p.place?.lat ? `<button class="mini" data-from="${esc(p.id)}">여기서 코스 짜기</button>` : ''}</div>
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
}

/* ---------- 자동완성 (카카오 장소 검색) ---------- */
// input에 붙이면 아래 box에 후보를 보여 주고, 고르면 onPick(x). extra(q): 맨 앞에 붙일 후보(저장한 곳 등)
function suggest(input, box, onPick, { extra, near, when } = {}) {
  let timer, seq = 0, items = [], idx = -1;
  const draw = () => {
    if (!items.length) { box.hidden = true; return; }
    box.innerHTML = items.map((x, i) => `<button type="button" class="sg osg ${i === idx ? 'on' : ''}" data-i="${i}"><span class="oico" style="--c:${(CATS[x.cat || guessCat(x)] || {}).c || '#888'}">${x.icon || (CATS[x.cat || guessCat(x)] || {}).e || '📍'}</span><span><b>${esc(x.label || x.name)}</b><small>${esc(x.sub ?? [x.kcat.split(' > ').pop(), region(x.jibun || x.addr)].filter(Boolean).join(' · '))}</small></span></button>`).join('');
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
        const r = await kSearch(q, near ? { at: near(), radius: 20000 } : {});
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
  $('#oTitle').placeholder = walk ? (p.cat === 'hike' ? '예: 북한산 백운대 코스' : '예: 서울숲 한 바퀴') : '이름으로 찾기 — 고르면 위치까지 저장돼요';
  $('#oLocBox').hidden = !walk;
  const pl = p.place;
  $('#oPlace').innerHTML = pl ? `<span class="otag">📍 ${esc(pl.name)}</span><small class="mute">${esc(pl.addr || '')}</small><button type="button" class="mini" id="oUnplace">빼기</button>` : `<small class="mute">${walk ? '위치를 찾아 고르면 코스 짜기에 쓸 수 있어요' : '목록에서 가게를 고르면 위치가 저장돼요'}</small>`;
  $('#oLinks').innerHTML = `<a class="mini" href="${esc(naverUrl(p))}" target="_blank" rel="noopener">네이버 지도에서 보기 ↗</a>${kakaoUrl(p) ? `<a class="mini" href="${esc(kakaoUrl(p))}" target="_blank" rel="noopener">카카오맵 ↗</a>` : ''}`;
  $('#oLinks').hidden = !(p.title || pl);
  $('#oNaverHint').hidden = !!p.naver;
}
function openEdit(p) {
  edit = p ? JSON.parse(JSON.stringify(p)) : { id: newId(), cat: oFilt !== 'all' ? oFilt : 'food', title: '', memo: '', visited: false, created: Date.now() };
  $('#oDlgT').textContent = p ? '자세히' : '같이 갈 곳 담기';
  $('#oTitle').value = edit.title; $('#oLoc').value = ''; $('#oMemo').value = edit.memo || ''; $('#oNaver').value = edit.naver || ''; $('#oVisited').checked = !!edit.visited;
  $('#oDel').hidden = !p; drawEdit();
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
export function openNaverShare(text) {
  if (!ready || !isNaverShare(text)) return false;
  openEdit(); applyNaver(text); return true;
}
const closeEdit = () => { $('#oDlg').classList.remove('on'); edit = null; };
function setPlace(x) {
  edit.place = { name: x.name, addr: x.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid };
  const g = guessCat(x);
  if (!isWalk(edit.cat)) { edit.title = x.name; $('#oTitle').value = x.name; if (g && !isWalk(g)) edit.cat = g; }
  else if (!$('#oTitle').value.trim()) { edit.title = x.name; $('#oTitle').value = x.name; }
  $('#oLoc').value = ''; drawEdit();
}

/* ---------- 코스 짜기 ---------- */
const PLAN = {
  half: [{ t: 'act', time: '오후 2시', label: '같이 놀기' }, { t: 'cafe', time: '오후 4시', label: '카페' }, { t: 'food', time: '오후 6시', label: '저녁' }],
  full: [{ t: 'act', time: '오전 10시', label: '오전' }, { t: 'food', time: '낮 12시 반', label: '점심' }, { t: 'cafe', time: '오후 2시 반', label: '카페' }, { t: 'more', time: '오후 4시', label: '구경' }, { t: 'food', time: '오후 6시 반', label: '저녁' }],
};
// 저장한 곳이 근처에 없을 때 카카오에서 찾는 검색어
const FALL = {
  cafe: [{ q: '카페', code: 'CE7', r: 1500 }], food: [{ q: '맛집', code: 'FD6', r: 1500 }],
  shop: [{ q: '소품샵', r: 3000 }, { q: '쇼핑', r: 3000 }], trek: [{ q: '산책로', r: 4000 }, { q: '공원', r: 3000 }], hike: [{ q: '등산로', r: 15000 }],
};
let cAnchor = null, cLen = 'half', cAct = 'any', course = null, cBusy = false;
function slotCats(t) {
  if (t === 'act') return cAct === 'any' ? ['trek', 'shop', 'hike'] : [cAct];
  if (t === 'more') return cAct === 'shop' ? ['trek'] : ['shop', 'trek'];
  return [t];
}
const toStop = p => ({ name: placeName(p), title: p.title, cat: p.cat, addr: p.place.addr, jibun: p.place.jibun, lat: p.place.lat, lng: p.place.lng, kakao: p.place.kakao, naver: p.naver, pid: p.id, visited: !!p.visited });
const recStop = (x, cat) => ({ name: x.name, title: x.name, cat, addr: x.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid, rec: true, kcat: x.kcat });
async function fallback(cats, at, used) {
  for (const cat of cats) for (const f of FALL[cat] || []) {
    const r = (await kSearch(f.q, { at, radius: f.r, code: f.code, sort: 'acc' })).filter(x => !used.has(x.name));
    if (r.length) { const top = r.slice(0, 10); for (let i = top.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [top[i], top[j]] = [top[j], top[i]]; } return top.map(x => recStop(x, cat)); }
  }
  return [];
}
async function buildCourse() {
  if (!cAnchor) { toast('어디서 시작할지 먼저 골라 주세요'); $('#cWhere').focus(); return; }
  if (cBusy) return; cBusy = true; $('#cGo').disabled = true; $('#cOut').innerHTML = '<p class="cmsg">코스 짜는 중…</p>';
  try {
    const slots = PLAN[cLen].map(s => ({ ...s, cats: slotCats(s.t), cands: [], i: 0 }));
    const used = new Set(), center = cAnchor;
    // 시작 장소가 저장한 곳이면 맞는 자리에 먼저 넣음
    const ap = cAnchor.pid && places.get(cAnchor.pid);
    if (ap) { const s = slots.find(s => s.cats.includes(ap.cat)) || slots.find(s => s.t === 'act'); if (s) { s.cands = [toStop(ap)]; s.fixed = true; used.add(ap.place.name); } }
    let prev = center;
    for (const s of slots) {
      if (!s.cands.length) {
        const far = cAct === 'hike' && s.cats.includes('hike') ? 25000 : 5000; // 산은 '등산'을 고른 경우만 멀리까지
        const mine = list().filter(p => s.cats.includes(p.cat) && p.place?.lat && !used.has(p.place.name))
          .map(p => ({ p, d: dist(prev, p.place), sc: dist(prev, p.place) + (p.visited ? 2500 : 0) + Math.random() * 1200 }))
          .filter(x => x.d <= far && dist(center, x.p.place) <= far + 3000).sort((a, b) => a.sc - b.sc).map(x => toStop(x.p));
        let rec = [];
        try { rec = await fallback(s.cats, prev, used); } catch (e) { if (!mine.length) throw e; }
        s.cands = [...mine, ...rec.filter(r => !mine.some(m => m.name === r.name))];
      }
      const pick = s.cands[s.i];
      if (pick) { used.add(pick.name); prev = pick; }
    }
    course = { len: cLen, anchor: cAnchor, slots: slots.filter(s => s.cands.length) };
    if (!course.slots.length) { $('#cOut').innerHTML = '<p class="cmsg">근처에서 갈 만한 곳을 못 찾았어요. 다른 곳에서 시작해 보세요.</p>'; course = null; return; }
    drawCourse();
  } catch (e) { $('#cOut').innerHTML = `<p class="cmsg">${esc(e.message)}</p>`; }
  finally { cBusy = false; $('#cGo').disabled = false; }
}
function drawCourse(saved) {
  if (!course) { $('#cOut').innerHTML = ''; return; }
  let prev = course.anchor, html = '';
  course.slots.forEach((s, n) => {
    const x = s.cands[s.i], C = CATS[x.cat] || CATS.food, d = dist(prev, x);
    if (n || (course.anchor && !course.anchor.pid && isFinite(d) && d > 80)) html += `<li class="leg">${n ? '' : `${esc(course.anchor.name)}에서 `}${legLabel(d)}</li>`;
    const badge = x.rec ? '<span class="otag r">카카오 추천</span>' : x.visited ? '<span class="otag v">가봤음</span>' : x.pid ? '<span class="otag m">우리 목록</span>' : '';
    const inList = x.pid || list().some(p => p.place?.kid && p.place.kid === x.kid);
    html += `<li class="stop" style="--c:${C.c}"><div class="when"><b>${esc(s.time)}</b><small>${esc(s.label)}</small></div>
      <div class="sbody"><div class="pc-top"><span class="otag">${C.e} ${C.n}</span>${badge}</div>
      <h3>${esc(x.title || x.name)}</h3><p class="pc-sub">${esc([x.title && x.title !== x.name ? x.name : '', x.rec ? (x.kcat || '').split(' > ').pop() : '', region(x.jibun || x.addr)].filter(Boolean).join(' · '))}</p>
      <div class="pc-acts"><a class="mini" href="${esc(naverUrl({ title: x.name, naver: x.naver, place: x }))}" target="_blank" rel="noopener">네이버 지도 ↗</a>${s.cands.length > 1 && !s.fixed && !saved ? `<button class="mini" data-swap="${n}">↻ 다른 곳 <small>${s.i + 1}/${s.cands.length}</small></button>` : ''}${x.rec && !inList ? `<button class="mini" data-keep="${n}">☆ 목록에 담기</button>` : ''}</div></div></li>`;
    prev = x;
  });
  const last = course.slots.at(-1).cands[course.slots.at(-1).i];
  $('#cOut').innerHTML = `<ol class="course">${html}</ol>
    <div class="cacts">${saved ? `<span class="mute small">저장한 코스: ${esc(saved.title)}</span>` : '<button class="btn pri" id="cSave">이 코스 저장</button><button class="btn" id="cAgain">다시 짜기</button>'}
    <a class="btn" href="https://map.kakao.com/link/to/${encodeURIComponent(last.name)},${last.lat},${last.lng}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;text-decoration:none">마지막 장소 길찾기 ↗</a></div>
    <p class="cmsg small">${saved ? '' : '‘카카오 추천’은 가까운 곳 중 검색 순위가 높은 곳이에요. 네이버 지도에서 리뷰를 보고 마음에 들면 담아 두세요.'}</p>`;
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
  document.getElementById('out').addEventListener('click', e => {
    if (e.target.closest('[data-oadd]')) return openEdit();
    const f = e.target.closest('[data-from]');
    if (f) { const p = places.get(f.dataset.from); setAnchor({ name: p.title, lat: p.place.lat, lng: p.place.lng, pid: p.id }); window.scrollTo({ top: 0, behavior: 'smooth' }); buildCourse(); return; }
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
  suggest($('#oLoc'), $('#oLocSug'), setPlace, { near: () => here });
  $('#oPlace').addEventListener('click', e => { if (e.target.id === 'oUnplace') { delete edit.place; drawEdit(); } });
  $('#oForm').addEventListener('submit', e => {
    e.preventDefault();
    const t = $('#oTitle').value.trim(); if (!t) { $('#oTitle').focus(); return; }
    const nv = ($('#oNaver').value.match(NAVER_RE) || [''])[0];
    delete edit.catTouched;
    const p = { ...edit, title: t.slice(0, 80), memo: $('#oMemo').value.trim(), naver: /^https:\/\/(naver\.me|m?\.?map\.naver\.com|map\.naver\.com|m\.place\.naver\.com|place\.naver\.com)\//.test(nv) ? nv : '', visited: $('#oVisited').checked };
    if (local) p.localOnly = true;
    const isNew = !places.has(p.id); closeEdit(); put(p);
    if (isNew) toast(`${CATS[p.cat].n}에 담았어요${p.place ? '' : ' · 위치가 없으면 코스엔 안 들어가요'}`);
  });
  $('#oCancel').addEventListener('click', closeEdit);
  $('#oDlg').addEventListener('click', e => { if (e.target.id === 'oDlg') closeEdit(); });
  $('#oDel').addEventListener('click', () => { const p = places.get(edit.id); closeEdit(); if (p) { del(p.id); toast(`'${p.title}'을(를) 지웠어요`, '되돌리기', () => put(p)); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && edit) closeEdit(); });

  // 코스 짜기
  const savedMatches = q => list().filter(p => p.place?.lat && (p.title + ' ' + (p.place.name || '')).toLowerCase().includes(q.toLowerCase())).slice(0, 4)
    .map(p => ({ ...p.place, label: p.title, cat: p.cat, sub: '우리 목록 · ' + region(p.place.jibun || p.place.addr), pid: p.id }));
  suggest($('#cWhere'), $('#cWhereSug'), x => setAnchor({ name: x.label || x.name, lat: x.lat, lng: x.lng, pid: x.pid }), { extra: savedMatches, near: () => here });
  $('#cHere').addEventListener('click', async () => {
    try { const h = await myLocation(); setAnchor({ name: '내 위치', ...h }); } catch (e) { toast(e.message); }
  });
  $('#cAnchor').addEventListener('click', e => { if (e.target.id === 'cUnanchor') { setAnchor(null); $('#cWhere').focus(); } });
  $('#cLen').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; cLen = b.dataset.v; for (const x of $('#cLen').children) x.setAttribute('aria-pressed', String(x === b)); });
  $('#cAct').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; cAct = b.dataset.v; for (const x of $('#cAct').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b)); });
  $('#cGo').addEventListener('click', buildCourse);
  $('#cOut').addEventListener('click', e => {
    const sw = e.target.closest('[data-swap]');
    if (sw) { const s = course.slots[+sw.dataset.swap]; s.i = (s.i + 1) % s.cands.length; drawCourse(); return; }
    const k = e.target.closest('[data-keep]');
    if (k) {
      const s = course.slots[+k.dataset.keep], x = s.cands[s.i];
      const p = { id: newId(), cat: x.cat, title: x.name, place: { name: x.name, addr: x.addr, jibun: x.jibun, lat: x.lat, lng: x.lng, kakao: x.kakao, kid: x.kid }, memo: '', visited: false, created: Date.now(), ...(local ? { localOnly: true } : {}) };
      put(p); s.cands[s.i] = { ...toStop(p) }; drawCourse(); toast(`${CATS[p.cat].n}에 담았어요`);
      return;
    }
    if (e.target.id === 'cAgain') return buildCourse();
    if (e.target.id === 'cSave') {
      const stops = course.slots.map(s => ({ ...s.cands[s.i], time: s.time, label: s.label }));
      const c = { id: newId(), cat: 'course', title: `${course.anchor.name} ${course.len === 'full' ? '하루' : '반나절'} 코스`, len: course.len, anchor: course.anchor, stops, created: Date.now(), ...(local ? { localOnly: true } : {}) };
      put(c); toast('코스를 저장했어요 · 아래 ‘저장한 코스’에 있어요'); drawCourse(c);
    }
  });
}

let started = false;
export async function startOut(client, u, toastFn) {
  if (started) return; started = true;
  sb = client; user = u; toast = toastFn || toast;
  bind(); ready = true; loadCache(); render();
  await loadAll(); if (!local) subscribe();
}
// 화면에 보일 때마다 (위치 권한이 이미 있으면 내 위치를 조용히 알아 둠)
export function showOut() {
  render();
  navigator.permissions?.query({ name: 'geolocation' }).then(s => { if (s.state === 'granted') myLocation().catch(() => { }); }).catch(() => { });
}
