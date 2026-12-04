import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https:\/\/[^\s'"()<>\\]+$/.test(u || '') ? u : '';
const SH = { tv: ['#ff5a3c', '#e8433a', '#ff7a45'], game: ['#4a5cff', '#5b3df5', '#2f7bff'], act: ['#13a06f', '#0e8f7a', '#3a9d4a'] };
const TN = { tv: 'TV', game: '게임', act: '활동' }, TT = { 1: '30분', 2: '2시간', 3: '하루' }, EN = { 1: '가볍게', 2: '보통', 3: '빡세게' };
const NEXT = { want: 'doing', doing: 'done', done: 'want' }, SL = { want: '하고 싶음', doing: '하는 중', done: '다 했음' };

const items = new Map();
let sb = null, user = null, settings = { tmdb: '', rawg: '', auto: true };
let addType = 'tv', filt = 'all', q = '', T = 2, M = 1, shuffle = 0, editId = null, pSrc = 'tv';

const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const daysTo = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return Math.round((new Date(y, m - 1, d) - today()) / 864e5); };
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- render ---------- */
function poster(it, extra = '') {
  const c = SH[it.type] || SH.tv, u = safeUrl(it.img);
  const bg = u ? `background-image:url('${u}')` : `background:linear-gradient(150deg,${c[hash(it.id) % 3]},${c[(hash(it.id) + 1) % 3]})`;
  const dd = daysTo(it.due); let due = '';
  if (dd !== null && it.status !== 'done') due = dd < 0 ? '<span class="tag due">기한 지남</span>' : dd <= 30 ? `<span class="tag due">${dd === 0 ? '오늘까지' : 'D-' + dd}</span>` : '';
  const pl = it.status === 'doing' && it.type === 'tv' ? `<button class="plus" data-plus="${esc(it.id)}" aria-label="${esc(it.title)} 다음 화 봤음">+1화</button>` : '';
  return `<div class="poster ${u ? 'img' : ''} ${extra}" role="button" tabindex="0" data-id="${esc(it.id)}" aria-label="${esc(it.title)}, ${SL[it.status]}. 탭하면 ${SL[NEXT[it.status]]}로" style="${bg}">
    <svg class="gl" aria-hidden="true"><use href="#g-${esc(it.type)}"/></svg>
    <div class="tags"><span class="tag">${TN[it.type] || ''}</span>${due}<span class="tag">${TT[it.time] || ''}</span><span class="tag">${EN[it.energy] || ''}</span></div>
    <div style="${pl ? 'padding-right:64px' : ''}"><div class="ptitle">${esc(it.title)}</div>${it.prog && it.status === 'doing' ? `<span class="pprog">▶ ${esc(it.prog)}</span>` : ''}${it.why ? `<div class="pwhy">${esc(it.why)}</div>` : ''}</div>${pl}
  </div>`;
}
const live = () => [...items.values()].filter(i => i.status !== 'done');
const urgency = it => { const d = daysTo(it.due); return d === null ? 9999 : d; };
function score(it) {
  let s = 0; if (it.status === 'doing') s += 30; const d = daysTo(it.due); if (d !== null && d >= 0 && d <= 21) s += 22 - d;
  if (+it.time === T) s += 10; if (+it.energy === M) s += 5; return s + (hash(it.id + shuffle) % 7);
}
const fits = () => live().filter(i => +i.time <= T && +i.energy <= M);

function renderRecs() {
  const f = fits().sort((a, b) => score(b) - score(a)).slice(0, 3);
  $('#recs').innerHTML = f.length ? f.map(i => poster(i)).join('') : `<div class="empty">${items.size ? '이 조건에 맞는 게 없어요. 시간이나 기분을 바꿔 보거나, 항목에 시간·에너지를 붙여 주세요.' : '위 입력칸에 보고 싶은 걸 하나 적어 보세요.'}</div>`;
  const n = fits().length; $('#recNote').textContent = n > 3 ? `조건에 맞는 ${n}개 중 하던 것·마감 임박한 것부터 골랐어요.` : '';
}
function renderShelf() {
  const d = live().filter(i => i.status === 'doing').sort((a, b) => (b.upd || 0) - (a.upd || 0));
  $('#doingSec').hidden = !d.length; $('#shelf').innerHTML = d.map(i => `<div>${poster(i)}</div>`).join('');
}
function renderWall() {
  const w = live().filter(i => i.status === 'want' && (filt === 'all' || i.type === filt) && (!q || (i.title + ' ' + (i.why || '')).toLowerCase().includes(q)));
  w.sort((a, b) => urgency(a) - urgency(b) || (b.created || 0) - (a.created || 0));
  $('#wall').innerHTML = w.length ? w.map(i => poster(i)).join('') : `<p class="mute">${items.size ? '여기엔 아직 없어요.' : '비어 있어요. 위에서 제목만 적어 넣어 보세요.'}</p>`;
  const done = [...items.values()].filter(i => i.status === 'done').sort((a, b) => (b.upd || 0) - (a.upd || 0));
  $('#doneSum').textContent = `다 한 것 ${done.length}개`;
  $('#doneList').innerHTML = done.map(i => `<li><button data-edit="${esc(i.id)}"><span class="dot" style="background:${SH[i.type]?.[0] || '#999'}"></span>${esc(i.title)}<span class="mute" style="margin-inline-start:auto;font-size:13px">${TN[i.type] || ''}</span></button></li>`).join('');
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAll(); });
}
async function loadSettings() {
  const { data } = await sb.from('settings').select('*').eq('user_id', user.id).maybeSingle();
  if (data) settings = { tmdb: data.tmdb_token || '', rawg: data.rawg_key || '', auto: data.auto_fill !== false };
}
async function saveSettings() {
  const { error } = await sb.from('settings').upsert({ user_id: user.id, tmdb_token: settings.tmdb, rawg_key: settings.rawg, auto_fill: settings.auto });
  toast(error ? '설정 저장 실패: ' + error.message : '설정을 저장했어요');
}

/* ---------- cover search ---------- */
const LIGHT_TV = [35, 16, 10751, 10764, 10767, 10402], HEAVY_TV = [99, 36, 10752, 10768];
const LIGHT_G = ['casual', 'puzzle', 'arcade', 'card', 'board-games', 'family'], HEAVY_G = ['role-playing-games-rpg', 'strategy', 'massively-multiplayer'];
const firstSentence = s => { s = (s || '').trim(); const m = s.match(/^.{8,60}?[.!?。]/); return (m ? m[0] : s.slice(0, 50) + (s.length > 50 ? '…' : '')); };

async function searchTMDB(query) {
  if (!settings.tmdb) throw new Error('설정(⚙)에서 TMDB 토큰을 넣어 주세요');
  const r = await fetch(`https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(query)}&language=ko-KR&include_adult=false`, { headers: { Authorization: 'Bearer ' + settings.tmdb, accept: 'application/json' } });
  if (!r.ok) throw new Error('TMDB 오류 ' + r.status);
  const j = await r.json();
  return (j.results || []).filter(x => (x.media_type === 'tv' || x.media_type === 'movie') && x.poster_path).slice(0, 12).map(x => {
    const g = x.genre_ids || [], light = g.some(v => LIGHT_TV.includes(v)), heavy = g.some(v => HEAVY_TV.includes(v));
    return {
      img: 'https://image.tmdb.org/t/p/w500' + x.poster_path, thumb: 'https://image.tmdb.org/t/p/w185' + x.poster_path,
      name: x.title || x.name, sub: [(x.release_date || x.first_air_date || '').slice(0, 4), x.media_type === 'tv' ? '시리즈' : '영화'].filter(Boolean).join(' · '),
      meta: { type: 'tv', time: x.media_type === 'tv' && light ? 1 : 2, energy: light ? 1 : heavy ? 3 : 2, why: firstSentence(x.overview) }
    };
  });
}
// 한글 게임 제목 → 한국어 위키백과 문서의 영어판 제목 (예: 하데스 2 → Hades II)
async function koToEn(query) {
  try {
    const r = await fetch(`https://ko.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query + ' 게임')}&gsrlimit=5&prop=langlinks&lllang=en&format=json&origin=*`);
    const j = await r.json();
    return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index)
      .map(p => p.langlinks?.[0]?.['*']).filter(Boolean)
      .map(t => t.replace(/\s*\((?:\d{4} )?video game\)$/i, '')).slice(0, 2);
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
      name: x.name, sub: (x.released || '').slice(0, 4),
      meta: { type: 'game', time: light ? 1 : heavy ? 3 : 2, energy: light ? 1 : heavy ? 3 : 2, why: (x.genres || []).map(v => v.name).slice(0, 3).join(' · ') }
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
const SEARCH = { tv: searchTMDB, game: searchRAWG, act: searchPhotos };

let lastResults = [];
async function runPicker() {
  const query = $('#pq').value.trim(); if (!query) return;
  const g = $('#pgrid'); g.innerHTML = '<p class="msg">찾는 중…</p>';
  try {
    lastResults = await SEARCH[pSrc](query);
    g.innerHTML = lastResults.length ? lastResults.map((x, i) => `<button type="button" class="${x.wide ? 'wide' : ''}" data-pick="${i}"><img src="${esc(safeUrl(x.thumb))}" alt="" loading="lazy"><small>${esc(x.name)}${x.sub ? ' · ' + esc(x.sub) : ''}</small></button>`).join('')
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
    if (m.type) ch.type = m.type; if (m.time) ch.time = m.time; if (m.energy) ch.energy = m.energy;
    if (m.type || m.time || m.energy) ch.metaAuto = true;
  }
  await patch(id, ch);
  if (editId === id) fillForm(items.get(id), true);
}
async function autoFill(id) {
  const it = items.get(id); if (!it || !settings.auto) return;
  const fn = SEARCH[it.type]; if (it.type === 'act') return;
  try { const r = await fn(it.title); if (r[0]) { await applyPick(id, r[0]); toast(`표지 넣었어요: ${r[0].name}`, '다른 표지', () => openEdit(id, true)); } }
  catch (e) { toast(e.message); }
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
async function setImage(id, file) {
  if (!file || !/^image\//.test(file.type)) return toast('이미지 파일이 아니에요');
  toast('올리는 중…');
  const path = `${user.id}/${id}-${Date.now()}.jpg`;
  const { error } = await sb.storage.from('covers').upload(path, await shrink(file), { contentType: 'image/jpeg', upsert: true });
  if (error) return toast('올리기 실패: ' + error.message);
  const { data } = sb.storage.from('covers').getPublicUrl(path);
  await patch(id, { img: data.publicUrl }); toast('표지를 넣었어요');
}

/* ---------- toast ---------- */
let tt, tfn = null;
function toast(m, label, fn) {
  $('#toastMsg').textContent = m; $('#toastAct').hidden = !label; $('#toastAct').textContent = label || ''; tfn = fn || null;
  $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 4500);
}
$('#toastAct').addEventListener('click', () => { tfn && tfn(); $('#toast').classList.remove('on'); });

/* ---------- tap / long-press ---------- */
function cycle(id) {
  const it = items.get(id); if (!it) return; const prev = it.status, nx = NEXT[prev];
  patch(id, { status: nx }); toast(`"${it.title.slice(0, 16)}" → ${SL[nx]}`, '되돌리기', () => patch(id, { status: prev }));
}
function bump(id) {
  const it = items.get(id); if (!it) return; const p = it.prog || '';
  const m = p.match(/(\d+)(\s*화)(?!.*\d)/) || p.match(/(\d+)(?!.*\d)/);
  const np = m ? p.slice(0, m.index) + (+m[1] + 1) + p.slice(m.index + m[1].length) : '1화';
  patch(id, { prog: np }); toast(`${it.title.slice(0, 14)} · ${np}`, '되돌리기', () => patch(id, { prog: p }));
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
$('#qTime').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; T = +b.dataset.v; seg($('#qTime'), T); renderRecs(); });
$('#qMood').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; M = +b.dataset.v; seg($('#qMood'), M); renderRecs(); });
$('#filters').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; filt = b.dataset.f; seg($('#filters'), filt, 'data-f'); renderWall(); });
$('#search').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); renderWall(); });
$('#addType').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; addType = b.dataset.t; seg($('#addType'), addType, 'data-t'); });
$('#addForm').addEventListener('submit', async e => {
  e.preventDefault(); const t = $('#addInput').value.trim(); if (!t) return;
  const it = { id: newId(), title: t.slice(0, 80), type: addType, time: 2, energy: 2, status: 'want', why: '', prog: '', due: '', img: '', created: Date.now() };
  $('#addInput').value = ''; await put(it);
  if (settings.auto && addType !== 'act') autoFill(it.id); else toast(`"${t.slice(0, 20)}" 담았어요`, '자세히', () => openEdit(it.id));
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
for (const g of form.querySelectorAll('.segs[data-k]')) g.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; ev[g.dataset.k] = b.dataset.v; seg(g, b.dataset.v); });
$('#pSrc').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; pSrc = b.dataset.s; seg($('#pSrc'), pSrc, 'data-s'); runPicker(); });
$('#pGo').addEventListener('click', runPicker);
$('#pq').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runPicker(); } });
function syncPrev() {
  const it = items.get(editId); if (!it) return; const u = safeUrl(it.img);
  $('#fPrev').style.backgroundImage = u ? `url('${u}')` : ''; $('#fPrev').style.backgroundColor = u ? '' : (SH[it.type] || SH.tv)[0];
}
// 편집 창 칸 채우기. metaOnly면 표지 선택으로 바뀐 소개·종류·시간·에너지만 갱신
function fillForm(it, metaOnly) {
  ev = { ...ev, type: it.type, time: String(it.time), energy: String(it.energy) };
  if (!metaOnly) ev.status = it.status;
  for (const g of form.querySelectorAll('.segs[data-k]')) seg(g, ev[g.dataset.k]);
  $('#fWhy').value = it.why || '';
  if (!metaOnly) { $('#fTitle').value = it.title; $('#fProg').value = it.prog || ''; $('#fDue').value = it.due || ''; }
}
function openEdit(id, focusPicker) {
  const it = items.get(id); if (!it) return; editId = id;
  fillForm(it);
  $('#pq').value = it.title; pSrc = it.type; seg($('#pSrc'), pSrc, 'data-s'); $('#pgrid').innerHTML = ''; lastResults = [];
  syncPrev(); $('#delBtn').textContent = '삭제'; $('#delBtn').dataset.sure = '';
  $('#dlg').classList.add('on');
  if (focusPicker) runPicker(); else setTimeout(() => $('#fTitle').focus(), 30);
}
const close = () => { $('#dlg').classList.remove('on'); editId = null; };
$('#cancelBtn').addEventListener('click', close);
$('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg') close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (editId) close(); $('#setDlg').classList.remove('on'); } });
$('#pasteZone').addEventListener('paste', e => {
  e.preventDefault();
  const f = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type)) || [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'))?.getAsFile();
  if (f && editId) return setImage(editId, f);
  const u = safeUrl((e.clipboardData?.getData('text') || '').trim());
  if (u && editId) { patch(editId, { img: u }); toast('이미지 주소로 표지를 넣었어요'); } else toast('이미지를 복사해서 붙여넣어 주세요');
});
$('#pasteZone').addEventListener('beforeinput', e => { if (e.inputType !== 'insertFromPaste') e.preventDefault(); });
$('#fFile').addEventListener('change', e => { const f = e.target.files[0]; if (f && editId) setImage(editId, f); e.target.value = ''; });
$('#fNoImg').addEventListener('click', () => editId && patch(editId, { img: '' }));
document.addEventListener('paste', e => {
  if (!editId || e.target.closest?.('#pasteZone') || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  const f = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type)); if (f) { e.preventDefault(); setImage(editId, f); }
});
form.addEventListener('submit', e => {
  e.preventDefault(); const it = items.get(editId); if (!it) return close();
  const why = $('#fWhy').value.trim();
  const n = { ...it, title: $('#fTitle').value.trim() || it.title, type: ev.type, time: +ev.time, energy: +ev.energy, status: ev.status, why, prog: $('#fProg').value.trim(), due: $('#fDue').value };
  if (why !== (it.why || '')) n.whyAuto = false; // 직접 고친 소개는 이후 표지를 바꿔도 유지
  if (ev.type !== it.type || +ev.time !== +it.time || +ev.energy !== +it.energy) n.metaAuto = false;
  put(n); close(); if (n.status === 'done' && it.status !== 'done') toast('하나 끝냈어요. 다 한 것에 옮겨 뒀어요');
});
$('#delBtn').addEventListener('click', e => {
  const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '정말 지울까요?'; return; }
  const id = editId, old = items.get(id); close(); del(id); toast('지웠어요', '되돌리기', () => old && put(old));
});

/* ---------- settings dialog ---------- */
$('#setBtn').addEventListener('click', () => {
  $('#sTmdb').value = settings.tmdb; $('#sRawg').value = settings.rawg; $('#sAuto').checked = settings.auto;
  $('#who').textContent = user?.email ? `${user.email}로 로그인됨` : ''; $('#setDlg').classList.add('on');
});
$('#setClose').addEventListener('click', () => $('#setDlg').classList.remove('on'));
$('#setDlg').addEventListener('click', e => { if (e.target.id === 'setDlg') $('#setDlg').classList.remove('on'); });
$('#setForm').addEventListener('submit', async e => {
  e.preventDefault(); settings = { tmdb: $('#sTmdb').value.trim(), rawg: $('#sRawg').value.trim(), auto: $('#sAuto').checked };
  await saveSettings(); $('#setDlg').classList.remove('on');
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

/* ---------- boot ---------- */
async function start() {
  $('#loginGate').hidden = true; $('#app').hidden = false;
  loadCache(); render(); status('불러오는 중…');
  await Promise.all([loadAll(), loadSettings()]); subscribe();
  if (!settings.tmdb && !settings.rawg) toast('⚙ 설정에서 TMDB·RAWG 키를 넣으면 표지가 자동으로 들어가요', '설정 열기', () => $('#setBtn').click());
}
(async () => {
  if (!SUPABASE_URL || !SUPABASE_KEY) { $('#setupGate').hidden = false; return; }
  sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  const { data: { session } } = await sb.auth.getSession();
  if (session) { user = session.user; start(); }
  else $('#loginGate').hidden = false;
  sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_IN' && !user && s) { user = s.user; history.replaceState(null, '', location.pathname); start(); } });
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault(); const email = $('#loginEmail').value.trim();
    $('#loginMsg').textContent = '보내는 중…';
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    $('#loginMsg').textContent = error ? '실패: ' + error.message : '메일함을 확인해 주세요. 링크를 누르면 바로 로그인돼요. (이 기기에서 열어 주세요)';
  });
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
