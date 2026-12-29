// ==UserScript==
// @name         짬 나면 · aagag 도우미
// @namespace    https://cywc3.github.io/jjam/
// @version      1.1.0
// @description  볼 만한 글 추천, 본 글 기록, 자주 보는 주제 강조, 싫은 단어 숨기기 (기록은 이 브라우저 안에만 저장)
// @match        https://aagag.com/*
// @match        https://*.aagag.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @updateURL    https://cywc3.github.io/jjam/aagag.user.js
// @downloadURL  https://cywc3.github.io/jjam/aagag.user.js
// ==/UserScript==
(() => {
  'use strict';
  const get = (k, d) => { try { return JSON.parse(GM_getValue(k, '')) ?? d; } catch (e) { return d; } };
  const set = (k, v) => GM_setValue(k, JSON.stringify(v));
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // log: 누른 글 [{t:제목, u:주소, f:어디 글, at}], stat: 목록에 나온 횟수 S·누른 횟수 C, 낱말별(s,c)·커뮤니티별(fs,fc)
  let log = get('log', []), stat = get('stat', { S: 0, C: 0, s: {}, c: {} }), seen = new Set(get('seen', []));
  stat.fs = stat.fs || {}; stat.fc = stat.fc || {};
  let cfg = { hide: [], hot: [], not: [], on: true, ...get('cfg', {}) };

  /* ---------- 낱말 ---------- */
  const STOP = new Set('그리고 하지만 그런데 이거 저거 그거 오늘 어제 진짜 정말 근데 지금 이번 요즘 있는 없는 하는 되는 같은 대한 관련 이유 사진 영상 근황 jpg jpeg png gif mp4 webp manwha txt the and for'.split(' '));
  const words = t => [...new Set((t.toLowerCase().match(/[가-힣]+|[a-z][a-z0-9]+/g) || [])
    .map(w => /^[가-힣]{3,}$/.test(w) ? w.replace(w.length > 3 ? /(에서|으로|까지|부터|은|는|이|가|을|를|의|에|도|로|과|와)$/ : /(은|는|가|을|를|의|에)$/, '') : w)
    .filter(w => w.length >= 2 && !STOP.has(w)))];
  // 다른 글보다 두 배 넘게 자주 누른 낱말만 '자주 보는 주제' (누른 글이 30개는 쌓여야 시작)
  function topics() {
    if (stat.C < 30) return [];
    const base = stat.C / Math.max(stat.S, 1);
    return Object.entries(stat.c).filter(([w, c]) => c >= 3 && !cfg.not.includes(w))
      .map(([w, c]) => [w, ((c + base * 10) / ((stat.s[w] || c) + 10)) / base, c]).filter(x => x[1] >= 2)
      .sort((a, b) => b[1] - a[1]).slice(0, 40);
  }
  // 커뮤니티: 나온 횟수에 비해 얼마나 자주 누르나 (1 = 평균)
  const siteLift = f => { const b = stat.C / Math.max(stat.S, 1); return b && stat.fs[f] ? (((stat.fc[f] || 0) + b * 20) / (stat.fs[f] + 20)) / b : 1; };
  const SITE = { issue: 'aagag 추천', fmkorea: '펨코', mlbpark: '엠팍', theqoo: '더쿠', bobae: '보배', ruli: '루리', ppomppu: '뽐뿌', humor: '웃대', clien: '끌량', slrclub: 'SLR', inven: '인벤', '82cook': '82쿡', ou: '오유', damoang: '다모앙', etoland: '이토' };
  const siteName = f => SITE[f] || f || '';
  function shrink() { // 오래된 취향은 천천히 잊고, 저장 크기도 묶어 둠
    if (stat.S < 6000) return;
    for (const m of [stat.s, stat.c, stat.fs, stat.fc]) for (const w in m) { m[w] = m[w] / 2; if (m[w] < 0.6) delete m[w]; }
    stat.S /= 2; stat.C /= 2;
  }

  /* ---------- 글 목록 찾기: 같은 모양으로 여러 번 나오고 글자가 긴 링크 묶음 ---------- */
  const sig = a => { let s = '', e = a; for (let i = 0; i < 4 && e && e !== document.body; i++, e = e.parentElement) s += e.tagName + '.' + ([...e.classList].filter(c => !/\d/.test(c))[0] || '') + '<'; return s; };
  function titleOf(a) {
    const named = a.querySelector('[class*=title i],[class*=subject i]'); if (named && named.textContent.trim().length > 1) return named.textContent.replace(/\s+/g, ' ').trim();
    let best = ''; const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const t = w.currentNode.data.replace(/\s+/g, ' ').trim(); if (t.length > best.length) best = t; }
    return best;
  }
  // aagag 목록: a.article.t = 추천(이슈) 글, a.article.mi = 커뮤니티 글(ss="커뮤니티_번호"). 제목은 .title 바로 아래 글자만 (댓글 수·용량·시각 제외)
  function known() {
    return [...document.querySelectorAll('a.article[ss][href]')].map(a => {
      const h = a.querySelector('.title'), t = h ? [...h.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ').replace(/\s+/g, ' ').trim() || titleOf(a) : '';
      return { a, t, row: a, f: a.pathname.startsWith('/issue') ? 'issue' : (a.getAttribute('ss') || '').split('_')[0] };
    }).filter(p => p.t && p.f);
  }
  function posts() {
    const k = known(); if (k.length) return k; // 아래는 화면이 바뀌어 못 찾을 때의 대비책
    const g = new Map();
    for (const a of document.querySelectorAll('a[href]')) {
      if (!/^https?:/.test(a.href)) continue;
      const t = titleOf(a).replace(/\s*[\[(]\s*\d+\s*[\])]\s*$/, ''); if (t.length < 2) continue;
      const k = sig(a); (g.get(k) || g.set(k, []).get(k)).push({ a, t });
    }
    const out = [];
    for (const l of g.values()) {
      const len = l.map(x => x.t.length).sort((x, y) => x - y)[l.length >> 1];
      if (l.length < 6 || len < 8 || new Set(l.map(x => x.a.href)).size < l.length * 0.6) continue;
      const mine = new Set(l.map(x => x.a));
      for (const p of l) { // 글 하나를 감싸는 칸: 다른 글이 들어 있지 않은 가장 큰 상자
        let r = p.a; while (r.parentElement && r.parentElement !== document.body && ![...r.parentElement.querySelectorAll('a[href]')].some(x => x !== p.a && mine.has(x))) r = r.parentElement;
        out.push({ ...p, row: r });
      }
    }
    return out;
  }

  /* ---------- 화면에 반영 ---------- */
  GM_addStyle(`[data-jj-hide]{display:none!important}[data-jj-hot]{box-shadow:inset 5px 0 0 #f2b51d!important;background-color:rgba(242,181,29,.16)!important}`);
  let cur = [], hidden = 0, hot = 0;
  function apply() {
    cur = posts(); hidden = hot = 0; let add = 0;
    const tp = new Set(topics().map(x => x[0]));
    for (const p of cur) {
      const low = p.t.toLowerCase(), ws = words(p.t);
      const h = cfg.on && cfg.hide.some(w => low.includes(w)), o = cfg.on && !h && (cfg.hot.some(w => low.includes(w)) || ws.some(w => tp.has(w)));
      p.row.toggleAttribute('data-jj-hide', h); p.row.toggleAttribute('data-jj-hot', o); hidden += h; hot += o;
      if (!h && !seen.has(p.a.href)) { seen.add(p.a.href); add++; stat.S++; if (p.f) stat.fs[p.f] = (stat.fs[p.f] || 0) + 1; for (const w of ws) stat.s[w] = (stat.s[w] || 0) + 1; }
    }
    if (add) { shrink(); seen = new Set([...seen].slice(-4000)); set('seen', [...seen]); set('stat', stat); }
    if (box?.classList.contains('open')) draw();
  }
  // 볼 만한 글: 자주 보는 주제 + 자주 보는 커뮤니티 + 직접 넣은 단어. 이미 본 글은 뺌
  function best() {
    if (stat.C < 30 && !cfg.hot.length) return [];
    const tp = new Map(topics().map(x => [x[0], x[1]])), done = new Set(log.map(x => x.u)), got = new Set();
    return cur.filter(p => !done.has(p.a.href) && !p.row.hasAttribute('data-jj-hide') && !got.has(p.a.href) && got.add(p.a.href)).map(p => {
      const w = words(p.t).filter(x => tp.has(x)).sort((a, b) => tp.get(b) - tp.get(a)), my = cfg.hot.find(x => p.t.toLowerCase().includes(x));
      return { ...p, why: my || w[0] || '', v: (my ? 3 : 0) + (w[0] ? Math.log2(tp.get(w[0])) : 0) + (stat.C < 30 ? 0 : Math.log2(siteLift(p.f))) };
    }).filter(p => p.v > 0.5).sort((a, b) => b.v - a.v).slice(0, 7);
  }
  function onClick(e) {
    if (e.target.closest?.('.nick')) return; // 글쓴이 누르기는 글을 여는 게 아님
    if (e.type === 'auxclick' && e.button !== 1) return;
    const a = e.target.closest?.('a[href]'), p = a && cur.find(x => x.a === a); if (!p) return;
    const old = log.find(x => x.u === a.href);
    if (!old) { stat.C++; if (p.f) { stat.fc[p.f] = (stat.fc[p.f] || 0) + 1; stat.fs[p.f] = Math.max(stat.fs[p.f] || 0, stat.fc[p.f]); } for (const w of words(p.t)) { stat.c[w] = (stat.c[w] || 0) + 1; stat.s[w] = Math.max(stat.s[w] || 0, stat.c[w]); } set('stat', stat); }
    log = [{ t: p.t.slice(0, 200), u: a.href, f: p.f || '', at: Date.now() }, ...log.filter(x => x !== old)].slice(0, 1000); set('log', log);
  }
  document.addEventListener('click', onClick, true); document.addEventListener('auxclick', onClick, true);

  /* ---------- 설정 창 ---------- */
  const host = document.createElement('div'); host.style.cssText = 'all:initial;position:fixed;z-index:2147483000;left:0;bottom:0';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
  *{box-sizing:border-box;font-family:"Noto Sans KR",sans-serif}
  #fab{position:fixed;left:10px;bottom:76px;width:44px;height:44px;border:0;border-radius:13px;background:#f2b51d;color:#2b1d00;font:700 20px sans-serif;opacity:.6}
  #box{display:none;position:fixed;inset:auto 0 0 0;max-height:78vh;overflow:auto;background:#fffdf8;color:#1b1712;padding:16px 16px 28px;border-radius:18px 18px 0 0;box-shadow:0 -6px 30px rgba(0,0,0,.3);font-size:15px;line-height:1.5}
  #box.open{display:block}h2{font-size:18px;margin:0}h3{font-size:15px;margin:20px 0 6px}p{margin:4px 0;color:#6b6257;font-size:14px}
  .top{display:flex;justify-content:space-between;align-items:center}button{min-height:44px;border:1px solid #ddd3c0;border-radius:12px;background:#fff;color:#1b1712;padding:0 14px;font-size:14px}
  form{display:flex;gap:8px}input{flex:1;min-width:0;min-height:44px;border:1px solid #ddd3c0;border-radius:12px;padding:0 12px;font-size:16px;background:#fff;color:#1b1712}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.chips button{background:#fff3cf;border-color:#f2d27a}
  ol{list-style:none;margin:0;padding:0}li a{display:block;padding:10px 0;border-bottom:1px solid #eee5d5;color:#1b1712;text-decoration:none;overflow-wrap:anywhere}li small{color:#6b6257}
  .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
  @media(prefers-color-scheme:dark){#box{background:#1d1a16;color:#f3ece0}button,input{background:#2a2620;color:#f3ece0;border-color:#4a4338}.chips button{background:#453810;border-color:#6d5a1e}li a{color:#f3ece0;border-color:#38322a}p,li small{color:#b5aa9a}#fab{background:#f2b51d;color:#2b1d00}}
  </style><button id="fab" aria-label="aagag 도우미 열기">J</button><div id="box" role="dialog" aria-label="aagag 도우미"></div>`;
  const box = root.getElementById('box');
  const chips = (k, l) => `<div class="chips">${l.map(w => `<button data-rm="${k}" data-w="${esc(w)}" aria-label="${esc(w)} 빼기">${esc(w)} ✕</button>`).join('')}</div>`;
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`; };
  function draw() {
    const act = root.activeElement; if (act?.tagName === 'INPUT' && act.value) return; // 입력 중에는 다시 그리지 않음
    const tp = topics().map(x => x[0]), bs = best();
    const fav = Object.entries(stat.fc).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([f, c]) => `${esc(siteName(f))} ${Math.round(c)}`).join(' · ');
    box.innerHTML = `<div class="top"><h2>aagag 도우미</h2><button data-do="close">닫기</button></div>
    <p>이 화면에서 글 ${cur.length}개를 찾았어요 · 강조 ${hot} · 숨김 ${hidden}</p>
    <h3>지금 볼 만한 글</h3>${bs.length ? `<ol>${bs.map(p => `<li><a href="${esc(p.a.href)}" target="${esc(p.a.target)}" data-pick="${cur.findIndex(x => x.a === p.a)}">${esc(p.t)} <small>${esc([siteName(p.f), p.why].filter(Boolean).join(' · '))}</small></a></li>`).join('')}</ol>` : `<p>${stat.C < 30 ? `글을 30개쯤 보면 골라 드려요 (지금 ${Math.floor(stat.C)}개)` : '이 화면에는 새로 권할 글이 없어요.'}</p>`}
    ${fav ? `<p>자주 보는 곳: ${fav}</p>` : ''}
    <h3>숨길 단어</h3><form data-add="hide"><input aria-label="숨길 단어" placeholder="제목에 있으면 숨김"><button>추가</button></form>${chips('hide', cfg.hide)}
    <h3>강조할 단어</h3><form data-add="hot"><input aria-label="강조할 단어" placeholder="제목에 있으면 노란색"><button>추가</button></form>${chips('hot', cfg.hot)}
    <h3>자주 보는 주제</h3>${tp.length ? '<p>알아서 강조해요. 아닌 건 눌러서 빼세요.</p>' + chips('not', tp) : `<p>${stat.C < 30 ? `글을 30개쯤 보면 찾기 시작해요 (지금 ${Math.floor(stat.C)}개)` : '아직 뚜렷한 주제가 없어요.'}</p>`}
    <h3>최근 본 글 ${log.length}개</h3><ol>${log.slice(0, 30).map(x => `<li><a href="${esc(x.u)}">${esc(x.t)} <small>${x.f ? esc(siteName(x.f)) + ' · ' : ''}${ago(x.at)}</small></a></li>`).join('') || '<li><p>아직 없어요.</p></li>'}</ol>
    <div class="row"><button data-do="onoff">강조·숨김 ${cfg.on ? '끄기' : '켜기'}</button><button data-do="struct">화면 구조 복사</button><button data-do="wipe">기록 지우기</button></div>`;
  }
  const show = () => { box.classList.add('open'); draw(); };
  const save = () => { set('cfg', cfg); apply(); };
  root.addEventListener('submit', e => { e.preventDefault(); const k = e.target.dataset.add, i = e.target.querySelector('input'), w = i.value.trim().toLowerCase(); if (!w) return; i.value = ''; if (!cfg[k].includes(w)) cfg[k].push(w); save(); });
  let wipe = 0;
  root.addEventListener('click', e => {
    const pk = e.target.closest('[data-pick]'), src = pk && cur[+pk.dataset.pick];
    if (src && src.a.isConnected && src.a.href === pk.href) { e.preventDefault(); box.classList.remove('open'); src.a.click(); return; } // 원래 글을 누른 것처럼: 기록과 aagag의 읽음 표시가 같이 됨
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (b.id === 'fab') return box.classList.contains('open') ? box.classList.remove('open') : show();
    if (d.rm) { if (d.rm === 'not') cfg.not.push(d.w); else cfg[d.rm] = cfg[d.rm].filter(w => w !== d.w); save(); }
    else if (d.do === 'close') box.classList.remove('open');
    else if (d.do === 'onoff') { cfg.on = !cfg.on; save(); }
    else if (d.do === 'struct') { // 글을 잘못 찾을 때 고치라고 보낼 것: 주소와 목록 앞부분의 태그 구조
      const at = cur[0]?.row.parentElement || document.body;
      GM_setClipboard(`${location.href}\n찾은 글 ${cur.length}\n${cur.slice(0, 5).map(p => p.t).join('\n')}\n---\n${at.outerHTML.replace(/<(script|style|svg)[\s\S]*?<\/\1>/gi, '').slice(0, 8000)}`); b.textContent = '복사했어요';
    } else if (d.do === 'wipe') { // 실수 방지: 두 번 눌러야 지움
      if (Date.now() - wipe > 4000) { wipe = Date.now(); b.textContent = '한 번 더 누르면 지워요'; return; }
      log = []; stat = { S: 0, C: 0, s: {}, c: {}, fs: {}, fc: {} }; seen = new Set(); set('log', log); set('stat', stat); set('seen', []); cfg.not = []; save();
    }
  });
  document.body.append(host); GM_registerMenuCommand('aagag 도우미 열기', show);

  let tm; const later = () => { clearTimeout(tm); tm = setTimeout(apply, 400); };
  new MutationObserver(l => { if (l.some(m => m.addedNodes.length && m.target !== host)) later(); }).observe(document.body, { childList: true, subtree: true });
  apply();
})();
