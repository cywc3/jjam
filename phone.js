// 폰으로 짬 나면 — 휴대폰만 있을 때 바로 시작할 것 추천 + 바로가기 + 물어볼 것
// 목록은 따로 두지 않고 '짬 나면'의 폰 게임·만화책을 그대로 씀. 여기 저장하는 건 바로가기·물어볼 것·사용 기록뿐
import { attribute, mergeSessions, recommend, usual, BROWSER, FIREFOX, NOOK, CLAUDE, DAY, MIN } from './phone-rank.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https:\/\/[^\s'"()<>\\]+$/.test(u || '') ? u : '';
const rid = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };

let sb = null, user = null, H = null, started = false, local = false, loadedP = null;
const rows = new Map(); // id → {cat:'quick'|'ask'|'log'|'meta', ...}
let T = ls.get('jjam-ph-len', 15), skip = new Set(), picks = [], seed = Math.random();

/* ---------- 저장 (Supabase phone 테이블, 없으면 이 기기에만) ---------- */
const uid = () => (user?.id || 'x').slice(0, 8), cacheKey = () => 'jjam-ph-' + (user?.id || 'x');
const saveCache = () => ls.set(cacheKey(), [...rows.values()]);
const noTable = e => /relation|schema cache|PGRST205|42P01/i.test((e?.code || '') + ' ' + (e?.message || ''));
const warnLocal = () => { local = true; $('#phWarn').hidden = false; };
async function put(r) {
  r = { ...r, upd: Date.now(), localOnly: true }; rows.set(r.id, r); saveCache();
  if (local) return;
  const { localOnly, ...data } = r;
  const { error } = await sb.from('phone').upsert({ id: r.id, user_id: user.id, data, updated_at: new Date().toISOString() });
  if (error) { if (noTable(error)) warnLocal(); else H.toast('저장에 실패했어요. 다음에 열 때 다시 올릴게요'); return; }
  if (rows.get(r.id) === r) { rows.set(r.id, data); saveCache(); }
}
async function del(id) {
  rows.delete(id); saveCache();
  if (local) return;
  const { error } = await sb.from('phone').delete().eq('id', id);
  if (error && !noTable(error)) H.toast('삭제 실패: ' + error.message);
}
async function loadAll() {
  const { data, error } = await sb.from('phone').select('id,data');
  if (error) { if (noTable(error)) { warnLocal(); seedQuicks(); } return; }
  local = false; $('#phWarn').hidden = true;
  const pend = [...rows.values()].filter(r => r.localOnly);
  rows.clear(); for (const r of data) if (r.data?.cat) rows.set(r.id, { ...r.data, id: r.id });
  for (const p of pend) { // 연결이 없거나 테이블이 생기기 전에 이 기기에만 저장한 것
    const cur = rows.get(p.id);
    if (p.cat === 'log' && cur) await put({ ...cur, s: mergeSessions(cur.s || [], p.s || []), n: [...(cur.n || []), ...(p.n || []).filter(x => !(cur.n || []).some(y => y.at === x.at))] });
    else if (!cur || (p.upd || 0) > (cur.upd || 0)) await put(p);
  }
  const old = dayId(Date.now() - 180 * DAY); // 기록은 반년치만
  for (const r of [...rows.values()]) if (r.cat === 'log' && r.id < old) await del(r.id);
  seedQuicks(); saveCache();
}
function seedQuicks() { // 처음 한 번만: aagag, 클로드
  const m = 'meta-' + uid(), old = rows.get(m), ag = 'quick-aagag-' + uid();
  if (old) { // aagag는 파이어폭스로 (광고 차단 확장, 사용 시간 정확히 기록) — 한 번만 바꾸고 이후엔 고른 대로
    if ((old.v || 1) < 2) { const q = rows.get(ag); if (q?.url && !q.br) put({ ...q, br: 'firefox' }); put({ ...old, v: 2 }); }
    return;
  }
  put({ id: m, cat: 'meta', v: 2 });
  put({ id: ag, cat: 'quick', title: 'aagag', url: 'https://aagag.com/', br: 'firefox', at: 1 });
  put({ id: 'quick-claude-' + uid(), cat: 'quick', title: '클로드', pkg: CLAUDE, at: 2 });
}
const of = cat => [...rows.values()].filter(r => r.cat === cat);
const quicks = () => of('quick').sort((a, b) => (a.at || 0) - (b.at || 0));
const asks = () => of('ask').filter(a => !a.asked).sort((a, b) => a.at - b.at);
const sessions = () => of('log').flatMap(r => r.s || []).sort((a, b) => a.s - b.s);
const nos = () => of('log').flatMap(r => r.n || []);
const dayId = t => { const d = new Date(t); return `log-${uid()}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/* ---------- 사용 기록 ---------- */
const ctx = () => { try { return H.APP?.ctx?.() || ''; } catch (e) { return ''; } };
const isClaudeUrl = u => /^https:\/\/claude\.ai\//.test(u || '');
// 파이어폭스가 깔려 있나 (앱에서만 알 수 있음, 앱이 아니면 깔렸다고 봄 → 없으면 기본 브라우저로 열림)
let ffOk = null;
const hasFF = () => { if (!H.APP) return true; if (ffOk === null) { try { ffOk = JSON.parse(H.APP.installedApps() || '[]').some(a => a.pkg === FIREFOX); } catch (e) { ffOk = false; } } return ffOk; };
const webPkg = q => q.br === 'firefox' && hasFF() ? FIREFOX : BROWSER;
const quickPkg = q => q.url ? (isClaudeUrl(q.url) ? CLAUDE : webPkg(q)) : q.pkg;
function noteOpen(k, pkg) { ls.set('jjam-ph-opens', [...ls.get('jjam-ph-opens', []).filter(o => Date.now() - o.at < 8 * DAY), { k, pkg, at: Date.now() }].slice(-300)); noteCtx(); }
function noteCtx() { if (H.APP?.ctx) ls.set('jjam-ph-ctx', [...ls.get('jjam-ph-ctx', []).filter(o => Date.now() - o.at < 8 * DAY), { at: Date.now(), c: ctx() }].slice(-300)); }
let busy = false;
async function syncLog() {
  if (busy || !H.APP?.sessions || !H.APP.hasUsage()) return;
  busy = true;
  try {
    const whole = new Map([[NOOK, 'nook']]);
    for (const q of quicks()) if (!q.url && q.pkg) whole.set(q.pkg, q.id);
    // 파이어폭스로 여는 바로가기가 하나뿐이면 파이어폭스 전체를 그걸로 침 (짬 나면에서 안 열어도 기록됨)
    const ff = quicks().filter(q => q.url && q.br === 'firefox'); if (ff.length === 1 && !whole.has(FIREFOX)) whole.set(FIREFOX, ff[0].id);
    for (const i of H.items.values()) if (i.pkg && /^[\w.]+$/.test(i.pkg)) whole.set(i.pkg, i.id);
    const now = Date.now(), since = Math.max(now - 7 * DAY, ls.get('jjam-ph-sync', 0) - DAY / 2);
    let raw; try { raw = JSON.parse(H.APP.sessions(JSON.stringify([...new Set([...whole.keys(), BROWSER, FIREFOX, CLAUDE])]), String(since))); } catch (e) { return; }
    let prog = []; try { prog = JSON.parse(H.APP.comicProgress?.() || '[]'); } catch (e) { }
    const byPath = new Map(); for (const i of H.items.values()) if (i.type === 'comic') for (const p of H.filesOf(i)) byPath.set(p, i.id);
    const books = prog.filter(r => r.at && byPath.has(r.path)).map(r => ({ k: byPath.get(r.path), at: r.at }));
    const list = attribute(raw, { opens: ls.get('jjam-ph-opens', []), whole, books, ctxs: ls.get('jjam-ph-ctx', []) });
    const days = new Map(); for (const x of list) { const d = dayId(x.s); (days.get(d) || days.set(d, []).get(d)).push(x); }
    for (const [id, l] of days) {
      const cur = rows.get(id) || { id, cat: 'log', s: [], n: [] }, s = mergeSessions(cur.s || [], l);
      if (JSON.stringify(s) !== JSON.stringify(cur.s)) await put({ ...cur, s });
    }
    ls.set('jjam-ph-sync', now);
  } finally { busy = false; }
}

/* ---------- 열기 ---------- */
const go = url => { if (H.APP) H.APP.openExternal(url); else location.href = url; };
function openWeb(u, pkg = BROWSER) {
  u = safeUrl(u); if (!u) return H.toast('주소가 이상해요');
  if (!H.isAndroid) return window.open(u, '_blank', 'noopener');
  if (isClaudeUrl(u)) return H.APP ? H.APP.openExternal(u) : window.open(u, '_blank', 'noopener');
  go(`intent://${u.slice(8).split('#')[0]}#Intent;scheme=https;action=android.intent.action.VIEW;package=${pkg};S.browser_fallback_url=${encodeURIComponent(u)};end`);
}
function openApp(pkg) {
  if (pkg === CLAUDE && !H.isAndroid) return window.open('https://claude.ai/', '_blank', 'noopener');
  if (!H.isAndroid) return H.toast('앱은 폰에서만 열 수 있어요');
  if (!H.APP) { location.href = H.launchUrl(pkg); return; }
  if (!H.APP.launch(pkg)) { if (pkg === CLAUDE) openWeb('https://claude.ai/new'); else H.toast('앱을 찾지 못했어요 (지웠나요?)'); }
}
function openQuick(q, tab) { noteOpen(q.id, quickPkg(q)); if (tab) openApp(webPkg(q)); else if (q.url) openWeb(q.url, webPkg(q)); else openApp(q.pkg); }
async function copy(t) {
  if (H.APP?.copy) { H.APP.copy(t); return true; }
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
  const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { } a.remove(); return ok;
}
async function ask(a) {
  const ok = await copy(a.text);
  if (!ok) return H.toast('질문을 복사하지 못했어요. 글자를 길게 눌러 복사해 주세요');
  put({ ...a, asked: Date.now() }); render();
  H.toast('복사했어요. 클로드에 붙여 넣으세요', '되돌리기', () => { const c = rows.get(a.id); if (c) { const { asked, ...r } = c; put(r); render(); } }, 8000);
  noteOpen(quicks().find(q => q.pkg === CLAUDE)?.id || 'claude', CLAUDE); openApp(CLAUDE);
}
function start(k) {
  const q = rows.get(k);
  if (q?.cat === 'quick') { const a = q.pkg === CLAUDE && asks()[0]; return a ? ask(a) : openQuick(q); }
  const it = H.items.get(k); if (!it) return;
  if (it.type === 'comic') { noteOpen(k, NOOK); if (!H.APP.readComic(JSON.stringify(H.filesOf(it)))) H.toast('파일을 찾지 못했어요 (옮기거나 지웠나요?)'); }
  else { noteOpen(k, it.pkg); openApp(it.pkg); }
}

/* ---------- 추천 카드 ---------- */
// 시작한 것만 추천 (새로 시작할 것은 '짬 나면'에서 고름): 하는 중·하다 만 것, 또는 폰에 10분 이상 한 기록이 있는 게임
const begun = (i, did) => i.status === 'doing' || i.status === 'paused' || did.has(i.id) || !!i.readAt || Math.max(i.play?.t || 0, Object.values(i.play?.d || {}).reduce((a, b) => a + b, 0)) >= 10;
function cands() {
  const did = new Set(sessions().map(x => x.k));
  const out = quicks().map(q => ({ k: q.id, kind: 'quick', asks: q.pkg === CLAUDE ? asks().length : 0 }));
  if (H.isAndroid) for (const i of H.items.values()) { // PC에서는 열 수 없으니 바로가기만
    if (i.status === 'done' || i.trash || i.list === 'together' || !begun(i, did)) continue;
    if (i.pkg && /^[\w.]+$/.test(i.pkg)) out.push({ k: i.id, kind: 'game', status: i.status, last: i.play?.last || 0 });
    else if (i.type === 'comic' && H.filesOf(i).length && H.hasNook()) out.push({ k: i.id, kind: 'comic', status: i.status, last: i.readAt || 0 });
  }
  return out;
}
const rng = s => () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
const ago = t => { const a = new Date(), b = new Date(t); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); const d = Math.round((a - b) / DAY); return d <= 0 ? '오늘' : d === 1 ? '어제' : d < 14 ? `${d}일 전` : d < 60 ? `${Math.floor(d / 7)}주 전` : `${Math.floor(d / 30)}달 전`; };
const mins = m => m >= 60 ? `${Math.floor(m / 60)}시간${Math.round(m % 60) ? ` ${Math.round(m % 60)}분` : ''}` : `${Math.max(1, Math.round(m))}분`;
const hourTxt = () => { const h = new Date().getHours(); return h < 6 ? '새벽' : h < 11 ? '아침' : h < 14 ? '점심때' : h < 18 ? '오후' : h < 22 ? '저녁' : '밤'; };
const SLOT = { go: '이어서', now: '지금 딱', old: '오랜만에', alt: '이것도' };
const nameOf = k => rows.get(k)?.title || H.items.get(k)?.title || (k === 'nook' ? '만화책' : k === 'claude' ? '클로드' : '');
function why(p, sess) {
  const a = p.asks && asks()[0], it = H.items.get(p.k), cnt = sess.filter(x => x.k === p.k).length;
  if (a) return `물어볼 것 ${p.asks}개 · "${a.text.slice(0, 40)}${a.text.length > 40 ? '…' : ''}" 복사하고 열기`;
  if (p.slot === 'go') return [it?.type === 'comic' && it.prog ? `${it.prog}부터` : '', `${ago(p.last)} 하던 것`].filter(Boolean).join(' · ');
  if (p.slot === 'old') return p.last ? `마지막은 ${ago(p.last)}` : it?.status === 'paused' ? '하다 만 것' : '하는 중으로 담아 둔 것';
  if (p.n >= 2) return `${[0, 6].includes(new Date().getDay()) ? '주말' : '평일'} 이 시간대에 ${p.n}번 · 보통 ${mins(p.typ)}`;
  if (p.slot === 'alt' && it?.type === 'comic' && it.prog) return `${it.prog}부터`;
  if (cnt >= 3) return `보통 ${mins(p.typ)} 정도 해요`;
  return p.last ? `마지막은 ${ago(p.last)}` : '쓰다 보면 언제 권할지 맞춰져요';
}
// 바로가기 아이콘: 앱은 폰에 깔린 앱 아이콘, 사이트는 그 사이트 아이콘(큰 것 → 작은 것), 둘 다 없으면 첫 글자
const icons = new Map();
function iconSrcs(q) {
  if (q.pkg && !q.url && H.APP?.appIcon) { if (!icons.has(q.pkg)) { let d = ''; try { d = H.APP.appIcon(q.pkg); } catch (e) { } icons.set(q.pkg, d); } if (/^data:image\/png/.test(icons.get(q.pkg))) return [icons.get(q.pkg)]; }
  let o = ''; try { o = new URL(q.url || (q.pkg === CLAUDE ? 'https://claude.ai/' : '')).origin; } catch (e) { return []; }
  return [o + '/apple-touch-icon.png', o + '/favicon.ico'].filter(u => icons.get(u) !== false);
}
function icon(q) {
  const [a, b] = iconSrcs(q);
  return `<b class="disp">${esc(q.title.slice(0, 1).toUpperCase())}</b>${a ? `<img src="${esc(a)}" ${b ? `data-next="${esc(b)}"` : ''} alt="" referrerpolicy="no-referrer">` : ''}`;
}
function thumb(k) {
  const q = rows.get(k); if (q?.cat === 'quick') return `<span class="phimg no">${icon(q)}</span>`;
  const it = H.items.get(k), u = safeUrl(it?.img);
  if (u) return `<span class="phimg" style="background-image:url('${u}')"></span>`;
  const g = it ? (it.type === 'comic' ? 'comic' : 'mobile') : '';
  return `<span class="phimg no">${g ? `<svg viewBox="0 0 100 100"><use href="#g-${g}"/></svg>` : `<b class="disp">${esc(nameOf(k).slice(0, 1).toUpperCase())}</b>`}</span>`;
}
function draw() {
  const sess = sessions(), base = { cands: cands(), sess, nos: nos(), now: Date.now(), T, c: ctx() };
  picks = recommend({ ...base, skip, rnd: rng(Math.floor(seed * 233280)) });
  if (!picks.length && skip.size) { skip.clear(); picks = recommend({ ...base, skip, rnd: rng(Math.floor(seed * 233280)) }); }
  $('#phRecs').innerHTML = picks.map(p => `<div class="phcard" data-slot="${p.slot}"><button type="button" class="phgo" data-phgo="${esc(p.k)}">${thumb(p.k)}<span class="phtx"><small>${SLOT[p.slot]}</small><b>${esc(nameOf(p.k))}</b><span>${esc(why(p, sess))}</span></span></button><button type="button" class="phno" data-phno="${esc(p.k)}" aria-label="${esc(nameOf(p.k))} 지금 말고">지금 말고</button></div>`).join('')
    || '<p class="empty">추천할 게 없어요. 짬 나면에서 게임이나 만화책을 시작하거나 아래에 바로가기를 추가해 보세요.</p>';
  const s = $('#phState'); let msg = '', btn = '';
  if (!H.APP) msg = H.isAndroid ? '여기서는 열기만 되고 사용 시간은 기록되지 않아요. 짬 나면 안드로이드 앱에서 열면 기록돼요.' : 'PC에서는 물어볼 것과 바로가기만 정리할 수 있어요. 게임과 만화는 폰에서 열려요.';
  else if (!H.APP.sessions) msg = '앱을 새 버전으로 업데이트하면 언제 얼마나 했는지 기록하기 시작해요.';
  else if (!H.APP.hasUsage()) { msg = '사용 정보 접근을 켜야 언제 얼마나 했는지 기록할 수 있어요.'; btn = '<button type="button" class="mini" id="phAsk">켜기</button>'; }
  s.innerHTML = msg ? `${esc(msg)} ${btn}` : ''; s.hidden = !msg;
}
function render() {
  if (!started || $('#phone').hidden) return;
  document.querySelectorAll('#phLen .chip').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === T));
  draw();
  $('#phQuick').innerHTML = quicks().map(q => `<li><span class="phimg no phsm">${icon(q)}</span><span class="phn"><b>${esc(q.title)}</b><small class="mute">${esc(q.url ? q.url.replace(/^https:\/\/|\/$/g, '') + (isClaudeUrl(q.url) ? '' : q.br !== 'firefox' ? ' · 삼성 인터넷' : hasFF() ? ' · 파이어폭스' : ' · 파이어폭스가 없어 삼성 인터넷으로 열려요') : '앱')}</small>${q.br === 'firefox' && !hasFF() ? '<button type="button" class="mini" data-phff>파이어폭스 설치</button>' : ''}</span><span class="pha"><button type="button" class="btn pri" data-phq="${esc(q.id)}">열기</button>${q.url && H.isAndroid && !isClaudeUrl(q.url) ? `<button type="button" class="btn" data-phtab="${esc(q.id)}">보던 탭</button>` : ''}<button type="button" class="btn" data-phedit="${esc(q.id)}" aria-label="${esc(q.title)} 고치기">고치기</button></span></li>`).join('') || '<li class="mute">바로가기가 없어요.</li>';
  const wait = asks(), done = of('ask').filter(a => a.asked).sort((a, b) => b.asked - a.asked);
  $('#phAsks').innerHTML = wait.map(a => `<li><span class="phn">${esc(a.text)}</span><span class="pha"><button type="button" class="btn pri" data-phask="${esc(a.id)}">물어보기</button><button type="button" class="btn" data-phdel="${esc(a.id)}">지우기</button></span></li>`).join('') || '<li class="mute">궁금한 게 떠오르면 적어 두세요. 짬이 날 때 추천에 같이 떠요.</li>';
  $('#phDoneBox').hidden = !done.length; $('#phDoneN').textContent = done.length;
  $('#phDone').innerHTML = done.slice(0, 50).map(a => `<li><span class="phn">${esc(a.text)}<small class="mute">${ago(a.asked)} 물어봄</small></span><span class="pha">${safeUrl(a.link) ? `<button type="button" class="btn pri" data-phlink="${esc(a.id)}">대화 열기</button>` : `<button type="button" class="btn" data-phadd="${esc(a.id)}">대화 링크 넣기</button>`}<button type="button" class="btn" data-phdel="${esc(a.id)}">지우기</button></span></li>`).join('');
  // 최근 7일: 기록이 제대로 쌓이는지 눈으로 볼 수 있게
  const wk = new Map(); for (const x of sessions()) if (Date.now() - x.s < 7 * DAY && nameOf(x.k)) { const v = wk.get(x.k) || { m: 0, n: 0 }; v.m += x.d / 60; v.n++; wk.set(x.k, v); }
  const top = [...wk].sort((a, b) => b[1].m - a[1].m).slice(0, 8), mx = top[0]?.[1].m || 1;
  $('#phLog').innerHTML = top.map(([k, v]) => `<li><span>${esc(nameOf(k))}</span><i style="--w:${Math.max(3, Math.round(v.m / mx * 100))}%"></i><small>${mins(v.m)} · ${v.n}번</small></li>`).join('') || '<li class="mute">아직 기록이 없어요.</li>';
}
function noThanks(k) {
  const id = dayId(Date.now()), at = Date.now(), cur = rows.get(id) || { id, cat: 'log', s: [], n: [] };
  put({ ...cur, n: [...(cur.n || []), { k, at }] }); render();
  H.toast(`${nameOf(k)}: 이 시간대에는 덜 권할게요`, '되돌리기', () => { const c = rows.get(id); if (c) { put({ ...c, n: (c.n || []).filter(x => x.at !== at) }); render(); } });
}

/* ---------- 창: 바로가기, 대화 링크 ---------- */
function dialog(title, body, onSave) {
  const d = document.createElement('div'); d.className = 'adlg';
  d.innerHTML = `<form class="adlg-in phform" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${body}<div class="abtns"><button class="abtn pri">저장</button><button type="button" class="abtn" data-x>닫기</button></div></form>`;
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-x]')) d.remove(); });
  d.addEventListener('keydown', e => { if (e.key === 'Escape') d.remove(); });
  d.querySelector('form').addEventListener('submit', e => { e.preventDefault(); if (onSave(new FormData(e.target), d) !== false) { d.remove(); render(); } });
  document.body.append(d); d.querySelector('input,select')?.focus(); return d;
}
const fixUrl = u => { u = (u || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; try { return safeUrl(new URL(u.replace(/^http:/i, 'https:')).href); } catch (e) { return ''; } };
function editQuick(q) {
  let apps = []; try { apps = JSON.parse(H.APP?.installedApps() || '[]').sort((a, b) => a.name.localeCompare(b.name, 'ko')); } catch (e) { }
  if (q?.pkg && !apps.some(a => a.pkg === q.pkg)) apps.unshift({ pkg: q.pkg, name: q.title });
  const d = dialog(q ? '바로가기 고치기' : '바로가기 추가', `<label>이름<input name="title" required maxlength="30" value="${esc(q?.title || '')}"></label><label>사이트 주소<input name="url" inputmode="url" autocapitalize="off" placeholder="예: aagag.com" value="${esc(q?.url || '')}"></label><label>사이트를 열 브라우저<select name="br"><option value="">삼성 인터넷</option><option value="firefox" ${q?.br === 'firefox' ? 'selected' : ''}>파이어폭스</option></select></label>${apps.length ? `<label>또는 앱<select name="pkg"><option value="">고르지 않음</option>${apps.map(a => `<option value="${esc(a.pkg)}" ${a.pkg === q?.pkg ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>` : ''}${/^https:\/\/([\w-]+\.)?aagag\.com\//.test(q?.url || '') && q.br === 'firefox' ? '<button type="button" class="abtn" data-us>파이어폭스에 글 기록 스크립트 설치</button>' : ''}${q ? '<button type="button" class="abtn" data-rm>이 바로가기 지우기</button>' : ''}<p class="mute small" data-err role="alert"></p>`, (f, dl) => {
    const raw = f.get('url'), url = fixUrl(raw), pkg = f.get('pkg') || '', err = m => { dl.querySelector('[data-err]').textContent = m; return false; };
    if (raw.trim() && !url) return err('주소를 확인해 주세요.');
    if (!url && !pkg) return err(apps.length ? '사이트 주소나 앱 중 하나를 넣어 주세요.' : '사이트 주소를 넣어 주세요.');
    put({ id: q?.id || rid('quick'), cat: 'quick', at: q?.at || Date.now(), title: f.get('title').trim(), ...(url ? { url, ...(f.get('br') ? { br: f.get('br') } : {}) } : { pkg }) });
  });
  d.querySelector('[data-us]')?.addEventListener('click', () => openWeb('https://cywc3.github.io/jjam/aagag.user.js', webPkg(q)));
  d.querySelector('[data-rm]')?.addEventListener('click', () => { d.remove(); del(q.id); render(); H.toast(`${q.title} 바로가기를 지웠어요`, '되돌리기', () => { put(q); render(); }); });
}
function bind() {
  // 아이콘을 못 받으면 다음 주소로, 그것도 없으면 첫 글자 (load·error는 위로 안 올라와서 capture로 받음)
  $('#phone').addEventListener('error', e => { const i = e.target; if (i.tagName !== 'IMG') return; icons.set(i.getAttribute('src'), false); if (i.dataset.next) { i.src = i.dataset.next; delete i.dataset.next; } else i.remove(); }, true);
  $('#phLen').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; T = +b.dataset.v; ls.set('jjam-ph-len', T); skip.clear(); render(); });
  $('#phMore').addEventListener('click', () => { picks.forEach(p => skip.add(p.k)); seed = Math.random(); render(); });
  $('#phAdd').addEventListener('click', () => editQuick());
  $('#phAskForm').addEventListener('submit', e => { e.preventDefault(); const i = $('#phAskIn'), t = i.value.trim(); if (!t) return; put({ id: rid('ask'), cat: 'ask', text: t.slice(0, 4000), at: Date.now() }); i.value = ''; render(); });
  $('#phone').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, r = id => rows.get(id);
    if ('phff' in d) H.APP.openExternal('https://play.google.com/store/apps/details?id=' + FIREFOX);
    else if (d.phgo) start(d.phgo); else if (d.phno) noThanks(d.phno);
    else if (d.phq) openQuick(r(d.phq)); else if (d.phtab) openQuick(r(d.phtab), true); else if (d.phedit) editQuick(r(d.phedit));
    else if (d.phask) ask(r(d.phask)); else if (d.phlink) openWeb(r(d.phlink).link);
    else if (d.phdel) { const a = r(d.phdel); del(a.id); render(); H.toast('지웠어요', '되돌리기', () => { put(a); render(); }); }
    else if (d.phadd) dialog('대화 링크 넣기', '<label>클로드 대화 주소<input name="link" inputmode="url" placeholder="https://claude.ai/chat/…" required></label><p class="mute small" data-err role="alert"></p>', (f, dl) => {
      const u = fixUrl(f.get('link')); if (!isClaudeUrl(u)) { dl.querySelector('[data-err]').textContent = 'claude.ai 주소를 넣어 주세요.'; return false; }
      put({ ...r(d.phadd), link: u });
    });
    else if (b.id === 'phAsk') { H.APP.askUsage(); H.toast("목록에서 '짬 나면'을 켜고 돌아오세요"); }
  });
}
async function refresh() {
  ffOk = null;
  noteCtx(); await Promise.resolve(H.loading()).catch(() => { });
  loadedP = loadAll(); await loadedP; await syncLog(); render();
}
export async function startPhone(client, u, h) {
  if (started) return; started = true; sb = client; user = u; H = h;
  bind(); for (const r of ls.get(cacheKey(), [])) rows.set(r.id, r);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { skip.clear(); setTimeout(() => refresh().catch(() => { }), 900); } });
  await refresh();
}
export function showPhone() { render(); }
