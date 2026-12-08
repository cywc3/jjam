// 가게가 요즘 뜨는지: 다음(카카오) 블로그·카페 최신 글을 받아 최근 3개월 후기 수·웨이팅 언급을 셈
//   GET ?q=<검색어: 가게 이름 + 동네>&name=<가게 이름>
//   GET ?gpx=<두루누비 GPX 경로(/data/…gpx)> : 코스 GPX를 받아 좌표·고도 목록으로 → { points:[[경도,위도,고도]…] } (최대 800점)
//   GET ?route=<경도,위도;(경유지…;)경도,위도>  : 도보 경로, 경유지 최대 5곳(카카오맵 도보 경로 API) → { points:[[x,y]…], distance(m), time(초) }
// 필요한 비밀값: KAKAO_REST_KEY (카카오 개발자 콘솔 → 앱 → REST API 키)
// 광고 글(협찬·체험단 등)은 세지 않음. 광고 아닌 글의 썸네일 4장을 대표 사진으로 줌. 저장은 하지 않고, 따뜻한 인스턴스에서만 하루 메모리 캐시.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });

const mem = new Map<string, { t: number; v: unknown }>();
const AD = /협찬|제공\s?받|체험단|원고료|소정의|지원\s?받아|업체로부터|광고\s?포함|유료\s?광고|내돈내산\s?아님/;
const WAIT = /웨이팅|줄\s?(을\s?)?서|줄이\s?길|오픈런|대기\s?(시간|번호|인원|팀)|테이블링|캐치테이블/;
const strip = (s: string) => (s || '').replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, ' ').trim();
const norm = (s: string) => (s || '').toLowerCase().replace(/[\s·\-()\[\]_.,'"!?~]/g, '');

type Doc = { title: string; contents: string; url: string; datetime: string; blogname?: string; cafename?: string; thumbnail?: string };
async function search(kind: 'blog' | 'cafe', q: string, key: string, size: number) {
  const u = `https://dapi.kakao.com/v2/search/${kind}?query=${encodeURIComponent(q)}&sort=recency&size=${size}`;
  const r = await fetch(u, { headers: { Authorization: `KakaoAK ${key}` } });
  if (!r.ok) throw new Error(`kakao ${kind} ${r.status}`);
  return await r.json() as { meta: { total_count: number }; documents: Doc[] };
}

// 도보 경로: 좌표 2개(출발;도착). 결과는 하루 메모리 캐시
async function walk(route: string, key: string) {
  const pts = route.split(';').map(p => p.split(',').map(Number));
  if (pts.length < 2 || pts.length > 7 || pts.flat().some(n => !isFinite(n))) return json({ error: 'route 형식: 경도,위도;(경유지;)경도,위도 — 경유지 5곳까지' }, 400);
  const ck = 'walk|' + pts.flat().map(n => n.toFixed(5)).join(','), hit = mem.get(ck);
  if (hit && Date.now() - hit.t < 86400e3) return json(hit.v);
  const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1], via = pts.slice(1, -1);
  const vq = via.length ? `&via_x=${via.map(p => p[0]).join(',')}&via_y=${via.map(p => p[1]).join(',')}` : '';
  const r = await fetch(`https://dapi.kakao.com/v2/routing/walk?start_x=${sx}&start_y=${sy}&end_x=${ex}&end_y=${ey}${vq}`, { headers: { Authorization: `KakaoAK ${key}` } });
  if (!r.ok) return json({ error: `kakao walk ${r.status}` }, 502);
  const d = await r.json();
  if (d.status !== 'OK' || !d.route) return json({ error: 'no route', status: d.status }, 200);
  const points: number[][] = [];
  for (const leg of d.route.legs || []) for (const st of leg.steps || []) for (const pt of st.path?.points || []) {
    const last = points[points.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) points.push([+pt[0].toFixed(6), +pt[1].toFixed(6)]);
  }
  const v = { points, distance: d.route.properties?.totalDistance, time: d.route.properties?.totalTime };
  mem.set(ck, { t: Date.now(), v });
  return json(v);
}

// 두루누비 GPX (브라우저에서는 CORS로 못 받음). 두루누비 파일 경로만 허용
async function gpx(path: string) {
  if (!/^\/data\/[\w\/.-]+\.gpx$/i.test(path)) return json({ error: 'gpx 경로가 이상해요' }, 400);
  const ck = 'gpx|' + path, hit = mem.get(ck);
  if (hit && Date.now() - hit.t < 7 * 86400e3) return json(hit.v);
  const r = await fetch('https://www.durunubi.kr/editImgUp.do?filePath=' + path);
  if (!r.ok) return json({ error: `durunubi ${r.status}` }, 502);
  const xml = await r.text(), pts: number[][] = [];
  for (const m of xml.matchAll(/<(?:trkpt|rtept)\b([^>]*?)\/>|<(?:trkpt|rtept)\b([^>]*)>([\s\S]*?)<\/(?:trkpt|rtept)>/g)) {
    const attrs = m[1] || m[2] || '', body = m[3] || '';
    const lat = +(attrs.match(/lat=["']([-\d.]+)/) || [])[1], lon = +(attrs.match(/lon=["']([-\d.]+)/) || [])[1];
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const ele = +((body.match(/<ele>([-\d.]+)<\/ele>/) || [])[1] ?? NaN);
    pts.push([+lon.toFixed(6), +lat.toFixed(6), isFinite(ele) ? Math.round(ele) : null as unknown as number]);
  }
  if (!pts.length) return json({ error: 'GPX에 좌표가 없어요' }, 200);
  const step = Math.max(1, Math.ceil(pts.length / 800)), points = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  const v = { points };
  mem.set(ck, { t: Date.now(), v });
  return json(v);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const key = Deno.env.get('KAKAO_REST_KEY');
  if (!key) return json({ error: 'KAKAO_REST_KEY 비밀값이 없어요' }, 500);
  const u0 = new URL(req.url), route = u0.searchParams.get('route'), gp = u0.searchParams.get('gpx');
  if (gp) return gpx(gp).catch(e => json({ error: String((e as Error).message || e) }, 502));
  if (route) return walk(route, key).catch(e => json({ error: String((e as Error).message || e) }, 502));
  const u = u0, q = (u.searchParams.get('q') || '').trim().slice(0, 60), name = (u.searchParams.get('name') || q).trim().slice(0, 40);
  if (!q) return json({ error: 'q가 필요해요' }, 400);
  const ck = q + '|' + name, hit = mem.get(ck);
  if (hit && Date.now() - hit.t < 86400e3) return json(hit.v);
  try {
    const [blog, cafe] = await Promise.all([search('blog', q, key, 50), search('cafe', q, key, 25).catch(() => null)]);
    // 가게 이름이 실제로 들어간 글만 (지점명 '○○점'은 떼고 비교)
    const core = norm(name.replace(/\s*\S+점$/, '')) || norm(name);
    const since = Date.now() - 90 * 864e5;
    let recent = 0, waiting = 0, ads = 0, related = 0;
    const posts: { title: string; url: string; date: string; from: string; wait: boolean }[] = [];
    const thumbs: { src: string; url: string }[] = []; // 대표 사진: 광고 아닌 최근 글의 썸네일
    for (const d of [...blog.documents, ...(cafe?.documents || [])]) {
      const text = strip(d.title) + ' ' + strip(d.contents);
      if (core.length >= 2 && !norm(text).includes(core)) continue;
      related++;
      if (AD.test(text)) { ads++; continue; }
      const t = Date.parse(d.datetime), w = WAIT.test(text);
      if (t >= since) { recent++; if (w) waiting++; }
      if (d.thumbnail && thumbs.length < 4) thumbs.push({ src: d.thumbnail.replace(/^http:/, 'https:'), url: d.url });
      if (posts.length < 5) posts.push({ title: strip(d.title).slice(0, 80), url: d.url, date: (d.datetime || '').slice(0, 10), from: d.blogname || d.cafename || '', wait: w });
    }
    const v = { q, total: blog.meta.total_count + (cafe?.meta.total_count || 0), sampled: blog.documents.length + (cafe?.documents.length || 0), related, recent, waiting, ads, posts, thumbs, at: new Date().toISOString() };
    mem.set(ck, { t: Date.now(), v });
    return json(v);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
