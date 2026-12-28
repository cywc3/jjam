// 폰으로 짬 나면 — 추천 계산과 사용 기록 정리 (화면·저장과 분리, 순수 함수만)
// 기록 한 건: { k: 무엇(항목 id·바로가기 id·'nook'), s: 시작(ms), d: 초, c: 상황 글자(h=이어폰, p=컨트롤러, w=와이파이) }
export const MIN = 60000, DAY = 864e5;
export const BROWSER = 'com.sec.android.app.sbrowser', FIREFOX = 'org.mozilla.firefox', NOOK = 'com.cywc3.mananook', CLAUDE = 'com.anthropic.claude';
const isWeekend = t => { const d = new Date(t).getDay(); return d === 0 || d === 6; };
const minOfDay = t => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
const clockGap = (a, b) => { const x = Math.abs(minOfDay(a) - minOfDay(b)); return Math.min(x, 1440 - x); };
export const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/* ---------- 폰의 앱 사용 구간 → 무엇을 했는지 ----------
   raw:   [[패키지, 시작, 끝], ...]
   opens: 짬 나면에서 눌러 연 것 [{k, pkg, at}]
   whole: Map(패키지 → k)  앱 전체를 한 가지로 치는 것 (게임, 앱 바로가기)
   books: [{k, at}]        뷰어에 남은 작품별 마지막 읽은 때
   ctxs:  [{at, c}]        짬 나면을 연 순간의 상황 */
export function attribute(raw, { opens = [], whole = new Map(), books = [], ctxs = [] }) {
  const out = [];
  let lastKey = new Map(); // 패키지별 직전 구간: 잠깐 나갔다 오면 이어서 침
  for (const [pkg, s, e] of [...raw].sort((a, b) => a[1] - b[1])) {
    if (!(e > s)) continue;
    const o = opens.filter(x => x.pkg === pkg && s - x.at > -5000 && s - x.at < 2 * MIN).sort((a, b) => b.at - a.at)[0];
    const prev = lastKey.get(pkg);
    let k = o?.k || (prev && s - prev.e < 3 * MIN ? prev.k : null) || whole.get(pkg) || null;
    if (pkg === NOOK && (!k || k === 'nook')) k = books.find(b => b.at >= s - 5000 && b.at <= e + MIN)?.k || 'nook';
    if (!k) continue; // 어느 사이트인지 모르는 인터넷 사용 등은 남기지 않음
    lastKey.set(pkg, { k, e });
    const last = out[out.length - 1];
    if (last && last.k === k && s - last.e < 3 * MIN) { last.e = Math.max(last.e, e); continue; }
    const cx = ctxs.filter(x => s - x.at > -5000 && s - x.at < 10 * MIN).sort((a, b) => b.at - a.at)[0];
    out.push({ k, s, e, c: cx?.c || '' });
  }
  return out.filter(x => x.e - x.s >= MIN).map(x => ({ k: x.k, s: x.s, d: Math.round((x.e - x.s) / 1000), c: x.c }));
}
// 이미 저장한 기록에 새로 읽은 기록 합치기: 시간이 겹치면 같은 한 번으로 보고 늘어난 만큼만 고침
export function mergeSessions(old, fresh) {
  const out = old.map(x => ({ ...x }));
  for (const n of fresh) {
    const ne = n.s + n.d * 1000, hit = out.find(x => Math.min(ne, x.s + x.d * 1000) > Math.max(n.s, x.s));
    if (!hit) { out.push({ ...n }); continue; }
    const s = Math.min(hit.s, n.s), e = Math.max(hit.s + hit.d * 1000, ne);
    hit.s = s; hit.d = Math.round((e - s) / 1000); if (hit.k === 'nook') hit.k = n.k; if (!hit.c) hit.c = n.c;
  }
  return out.sort((a, b) => a.s - b.s);
}

/* ---------- 추천 ----------
   후보: { k, kind: 'game'|'comic'|'quick', status, last(ms), asks(물어볼 것 수) } */
const DEF = { game: 20, comic: 20, quick: 10 };
export function usual(k, sess, kind) { const a = sess.filter(x => x.k === k).slice(-20).map(x => x.d / 60); return a.length >= 3 ? median(a) : DEF[kind] || 15; }
// 평소 걸리는 시간이 지금 짬에 맞나 (0~1). 짧은 건 조금만, 넘치는 건 크게 깎음
export function fit(typ, T) {
  if (T >= 30 && typ >= 30) return 1;
  const r = Math.log(Math.max(typ, 1) / T);
  return Math.exp(-(r * r) / (r > 0 ? 0.6 : 2.5));
}
export function habits(sess, now, c = '') {
  const w = new Map(); let all = 0;
  for (const x of sess) {
    const age = (now - x.s) / DAY; if (age < 0) continue;
    const g = clockGap(x.s, now) / 60;
    let v = Math.exp(-g * g / 2) * (isWeekend(x.s) === isWeekend(now) ? 1 : 0.35) * Math.pow(0.5, age / 21);
    if (c && x.c) for (const f of 'hp') if (c.includes(f) && x.c.includes(f)) v *= 1.3;
    all += v; w.set(x.k, (w.get(x.k) || 0) + v);
  }
  return { get: k => (w.get(k) || 0) / (all + 1.5), all }; // +1.5: 기록이 적을 때 한두 번에 휘둘리지 않게
}
export const slotCount = (k, sess, now) => sess.filter(x => x.k === k && isWeekend(x.s) === isWeekend(now) && clockGap(x.s, now) <= 90).length;
const fresh = (last, now) => { if (!last) return 0; const d = (now - last) / DAY; return d < 1.5 ? 1 : d < 3 ? 0.8 : d < 7 ? 0.5 : d < 14 ? 0.2 : 0; };

export function recommend({ cands, sess, nos = [], now, T, c = '', skip = new Set(), rnd = Math.random }) {
  const h = habits(sess, now, c), lastS = new Map();
  for (const x of sess) lastS.set(x.k, Math.max(lastS.get(x.k) || 0, x.s + x.d * 1000));
  const pool = cands.filter(a => !skip.has(a.k) && !nos.some(n => n.k === a.k && now - n.at < 2 * 60 * MIN)).map(a => {
    const last = Math.max(a.last || 0, lastS.get(a.k) || 0), typ = usual(a.k, sess, a.kind), f = fit(typ, T), hb = h.get(a.k);
    let no = 0; for (const n of nos) if (n.k === a.k && clockGap(n.at, now) <= 90) no += 0.4 * Math.pow(0.5, (now - n.at) / (14 * DAY));
    const go = fresh(last, now);
    let score = hb * 3 + go * 0.5 + (a.status === 'doing' ? 0.2 : 0) + (a.kind === 'quick' ? 0.25 : 0) + Math.min(a.asks || 0, 3) * 0.12 - no;
    if (c.includes('p') && a.kind === 'game') score += 0.5; // 컨트롤러를 붙였으면 게임
    if (a.kind === 'quick' && now - last < 20 * MIN) score -= 0.6; // 방금 보고 온 것
    if (a.status === 'paused') score -= 0.3;
    return { ...a, last, typ, f, hb, no, go, score: score * (0.35 + 0.65 * f), n: slotCount(a.k, sess, now) };
  });
  const used = new Set(), out = [];
  const take = (slot, a) => { if (a) { used.add(a.k); out.push({ slot, ...a }); } };
  const best = (l, v) => l.reduce((m, a) => !m || v(a) > v(m) ? a : m, null);
  // 1) 이어서: 최근에 하던 게임·만화
  take('go', best(pool.filter(a => a.kind !== 'quick' && a.status !== 'paused' && a.go > 0), a => (a.go + (a.status === 'doing' ? 0.2 : 0) - a.no) * (0.5 + 0.5 * a.f)));
  // 2) 지금 딱: 이 시간대 습관 + 짬 길이
  take('now', best(pool.filter(a => !used.has(a.k)), a => a.score));
  // 3) 오랜만에: 하다가 일주일 넘게 안 한 것 중 하나
  const old = pool.filter(a => !used.has(a.k) && a.kind !== 'quick' && (!a.last || now - a.last > 7 * DAY));
  const wt = a => Math.max(0.02, (a.status === 'paused' ? 0.4 : 1) * (0.3 + 0.7 * a.f) - a.no);
  let r = rnd() * old.reduce((t, a) => t + wt(a), 0); take('old', old.find(a => (r -= wt(a)) <= 0) || old[old.length - 1]);
  // 빈자리는 다음 순위로 채움
  while (out.length < 3) { const a = best(pool.filter(x => !used.has(x.k)), x => x.score); if (!a) break; take('alt', a); }
  return out;
}
