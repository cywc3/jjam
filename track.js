// 코스 선(트랙) 다루기: GPX 읽기, 줄이기, 거리·고도 계산, 오픈스트리트맵에서 길 선 찾기
// 점 형식: [경도, 위도, 고도|null]

const R = 6371000, rad = Math.PI / 180;
export function hav(a, b) {
  const dLat = (b[1] - a[1]) * rad, dLng = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// GPX 텍스트 → 점 목록 (trkpt, 없으면 rtept)
export function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('GPX 파일을 읽지 못했어요');
  let nodes = [...doc.getElementsByTagName('trkpt')];
  if (!nodes.length) nodes = [...doc.getElementsByTagName('rtept')];
  const pts = nodes.map(n => {
    const ele = n.getElementsByTagName('ele')[0];
    return [+n.getAttribute('lon'), +n.getAttribute('lat'), ele ? Math.round(+ele.textContent) : null];
  }).filter(p => isFinite(p[0]) && isFinite(p[1]));
  if (pts.length < 2) throw new Error('GPX에 코스 좌표가 없어요');
  const name = doc.querySelector('trk > name, metadata > name, rte > name')?.textContent?.trim() || '';
  return { points: pts, name };
}

// 더글라스-포이커로 점 줄이기 (지도·저장용). tol: 미터
export function simplify(pts, tol = 6, max = 1200) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const kx = Math.cos(pts[0][1] * rad) * R * rad, ky = R * rad; // 근처에서 평면으로
  const xy = pts.map(p => [p[0] * kx, p[1] * ky]);
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let md = 0, mi = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / L));
      const d = Math.hypot(xy[i][0] - ax - t * dx, xy[i][1] - ay - t * dy);
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  let out = pts.filter((_, i) => keep[i]);
  if (out.length > max) { const step = Math.ceil(out.length / max); out = out.filter((_, i) => i % step === 0 || i === out.length - 1); }
  return out;
}

// 거리·고도 통계와 1km 지점
export function stats(pts) {
  let dist = 0, up = 0, down = 0, maxE = -Infinity, minE = Infinity, hasE = false;
  const cum = [0], kms = [];
  let nextKm = 1000, lastE = null;
  for (let i = 1; i < pts.length; i++) {
    const d = hav(pts[i - 1], pts[i]);
    while (dist + d >= nextKm && d > 0) { // 1km 지점 보간
      const t = (nextKm - dist) / d, a = pts[i - 1], b = pts[i];
      kms.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, nextKm / 1000]);
      nextKm += 1000;
    }
    dist += d; cum.push(dist);
  }
  for (const p of pts) {
    if (p[2] == null) continue;
    hasE = true; maxE = Math.max(maxE, p[2]); minE = Math.min(minE, p[2]);
    if (lastE != null) { const dh = p[2] - lastE; if (Math.abs(dh) >= 3) { if (dh > 0) up += dh; else down -= dh; lastE = p[2]; } } else lastE = p[2];
  }
  return { dist, up: Math.round(up), down: Math.round(down), maxE: hasE ? maxE : null, minE: hasE ? minE : null, cum, kms, hasE };
}

// 고도 그래프 SVG (w×h), 선택적으로 위치 표시(0~1)
export function elevSvg(pts, st, w = 320, h = 70, at = null) {
  if (!st.hasE || st.maxE == null || st.dist < 100) return '';
  const span = Math.max(20, st.maxE - st.minE), y = e => h - 6 - ((e - st.minE) / span) * (h - 18);
  let d = '', area = '';
  pts.forEach((p, i) => { if (p[2] == null) return; const x = (st.cum[i] / st.dist) * w; d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y(p[2]).toFixed(1)}`; });
  if (!d) return '';
  area = d + `L${w} ${h}L0 ${h}Z`;
  const mark = at != null ? `<line x1="${(at * w).toFixed(1)}" x2="${(at * w).toFixed(1)}" y1="0" y2="${h}" stroke="#062a1c" stroke-width="1.5"/>` : '';
  return `<svg class="elev" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="고도 그래프: 최고 ${st.maxE}m"><path d="${area}" fill="#9fe1cb" opacity=".7"/><path d="${d}" fill="none" stroke="#0f6e56" stroke-width="2" vector-effect="non-scaling-stroke"/>${mark}</svg>`;
}

// 코스 위에서 가장 가까운 지점의 진행률(0~1)과 거리(m)
export function nearestOn(pts, st, p) {
  let best = Infinity, bi = 0;
  for (let i = 0; i < pts.length; i++) { const d = hav(pts[i], p); if (d < best) { best = d; bi = i; } }
  return { frac: st.dist ? st.cum[bi] / st.dist : 0, off: best, i: bi };
}

/* ---------- 오픈스트리트맵 (Overpass API) ---------- */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
// 코스 이름에서 검색할 핵심어: '인왕산자락 이야기길' → '인왕산자락', '서울숲길' → '서울숲'
export function coreName(n) {
  const w = (n || '').replace(/\(.*?\)/g, ' ').replace(/\d+\s*(코스|구간)/g, ' ').trim().split(/\s+/)[0] || '';
  let c = w.replace(/(이야기길|둘레길|산책로|탐방로|코스)$/, '');
  if (c.length >= 4 && c.endsWith('길')) c = c.slice(0, -1);
  return c.length >= 2 ? c : w;
}
const esc = s => s.replace(/[\\"^$.*+?()[\]{}|]/g, '\\$&');
// 출발지 근처에서 이름이 맞는 길(경로 관계 → 이름 붙은 길) 선을 찾아 한 줄로 이음
export async function osmTrack(name, start, km) {
  const core = coreName(name); if (core.length < 2) return null;
  const r = Math.round(Math.min(15000, 1500 + (km || 3) * 700));
  const q = `[out:json][timeout:8];(relation["route"~"hiking|foot|walking"]["name"~"${esc(core)}"](around:${r},${start.lat},${start.lng});way["highway"~"path|footway|track|pedestrian|steps|bridleway|cycleway"]["name"~"${esc(core)}"](around:${r},${start.lat},${start.lng}););out geom;`;
  let data = null;
  for (const url of OVERPASS) { // 서버마다 7초까지만 기다림
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 7000);
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal });
      if (res.ok) { data = await res.json(); break; }
    } catch (e) { } finally { clearTimeout(tm); }
  }
  if (!data?.elements?.length) return null;
  // 관계가 있으면 관계의 길들, 없으면 이름 붙은 길들
  const rels = data.elements.filter(e => e.type === 'relation');
  let ways = rels.length
    ? rels.flatMap(rel => (rel.members || []).filter(m => m.type === 'way' && m.geometry?.length > 1 && !/alternative|excursion|approach/.test(m.role || '')).map(m => m.geometry))
    : data.elements.filter(e => e.type === 'way' && e.geometry?.length > 1).map(e => e.geometry);
  const reach = r + 2000, s = [start.lng, start.lat];
  ways = ways.map(g => g.map(p => [p.lon, p.lat, null])).filter(g => g.some(p => hav(p, s) < reach));
  if (!ways.length) return null;
  const { main, rest } = stitch(ways, s);
  const len = main.reduce((a, p, i) => i ? a + hav(main[i - 1], p) : 0, 0);
  if (len < 300) return null;
  return { points: main, branches: rest, name: rels[0]?.tags?.name || data.elements.find(e => e.tags?.name)?.tags?.name || '', src: 'osm' };
}
// 조각난 길을 출발지에서 가장 가까운 조각부터 끝점이 맞닿는 순서로 이어 붙임 (40m 안)
function stitch(ways, s) {
  const left = ways.slice();
  let bi = 0, bd = Infinity, rev = false;
  left.forEach((g, i) => { const d0 = hav(g[0], s), d1 = hav(g.at(-1), s); if (d0 < bd) { bd = d0; bi = i; rev = false; } if (d1 < bd) { bd = d1; bi = i; rev = true; } });
  let main = left.splice(bi, 1)[0]; if (rev) main = main.slice().reverse();
  for (let guard = 0; guard < 400 && left.length; guard++) {
    const end = main.at(-1); let fi = -1, fr = false, fd = 40;
    left.forEach((g, i) => { const d0 = hav(g[0], end), d1 = hav(g.at(-1), end); if (d0 < fd) { fd = d0; fi = i; fr = false; } if (d1 < fd) { fd = d1; fi = i; fr = true; } });
    if (fi < 0) break;
    let g = left.splice(fi, 1)[0]; if (fr) g = g.slice().reverse();
    main = main.concat(g.slice(1));
  }
  for (let guard = 0; guard < 400 && left.length; guard++) { // 앞쪽으로도 이어 붙임
    const head = main[0]; let fi = -1, fr = false, fd = 40;
    left.forEach((g, i) => { const d0 = hav(g.at(-1), head), d1 = hav(g[0], head); if (d0 < fd) { fd = d0; fi = i; fr = false; } if (d1 < fd) { fd = d1; fi = i; fr = true; } });
    if (fi < 0) break;
    let g = left.splice(fi, 1)[0]; if (fr) g = g.slice().reverse();
    main = g.slice(0, -1).concat(main);
  }
  // 출발지가 뒤쪽 끝에 더 가까우면 뒤집어서 출발지부터
  if (hav(main.at(-1), s) < hav(main[0], s)) main = main.slice().reverse();
  return { main, rest: left };
}
