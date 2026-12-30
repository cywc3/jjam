// 브라우저에서 직접 못 부르는(CORS) 공개 데이터를 대신 받아주는 함수.
//   ?src=gamepass (기본) : 한국 게임패스 게임 ID 목록
//   ?src=netflix         : 넷플릭스 한국 주간 Top 10 (가장 최근 주)
//   ?src=steam           : 스팀 최다 플레이 · 최고 판매 (한국 스토어 기준)
//   ?src=comics&mode=classic : 완결 명작(AniList 평점 75+ 일본 만화) 중 온디스크에 단행본이 있는 것 (하루 보관)
//   ?src=comics&site=bigfile|ondisk : 요즘 뜨는 만화 단행본 (빅파일 주간 만화 TOP100 / 온디스크 만화 3일 인기순, 19금·웹 연재 제외, 제목만)
//   ?src=play&pkgs=a,b  : 플레이스토어 앱 이름·아이콘·카테고리 (한 번에 60개까지)
//   ?src=appsearch&q=   : 앱스토어 검색(아이콘·장르) — 모바일 게임 표지 찾기
//   ?src=kino&ch=<채널>  : 키노라이츠 랭킹 상위 30 (kino=전체, boxoffice, netflix, tving, coupangplay, wavve, disneyplus, watcha)
//   ?src=kinotitle&ids=1,2 : 키노라이츠 작품 페이지의 '보러가기'로 한국에서 볼 수 있는 곳 (작품당 12시간 캐시, 한 번에 40개)
//   ?src=ott&q=<제목>&type=tv|movie&year= : JustWatch 한국에서 그 작품의 OTT 작품 페이지 주소 → { title, year, links:[{k, u}] } (하루 캐시)
// 저장은 하지 않고, 따뜻한 인스턴스에서만 잠깐 메모리 캐시.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200, maxAge = 21600) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` } });

const mem = new Map<string, { t: number; v: unknown }>();
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v as T;
  const v = await fn();
  mem.set(key, { t: Date.now(), v });
  return v;
}

/* 게임패스 */
const GP_LISTS = { pc: 'fdd9e2a7-0fee-49f6-ad69-4354098401ff', console: 'f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e' };
async function gpIds(listId: string): Promise<string[]> {
  const r = await fetch(`https://catalog.gamepass.com/sigls/v2?id=${listId}&language=ko-kr&market=KR`);
  if (!r.ok) throw new Error('gamepass ' + r.status);
  const j = await r.json();
  return j.filter((x: { id?: string }) => x.id).map((x: { id: string }) => x.id);
}
const gamepass = () => cached('gp', 6 * 3600e3, async () => {
  const [pc, con] = await Promise.all([gpIds(GP_LISTS.pc), gpIds(GP_LISTS.console)]);
  return { pc, console: con };
});

/* 넷플릭스 한국 Top 10 — 공식 Top 10 사이트의 한국 영화·TV 페이지(각 1MB 이하)에서 이번 주 순위를 읽음.
   페이지 구조가 바뀌어 못 읽으면 예전처럼 전체 TSV(수십 MB, 30초 넘게 걸림)로 받음 */
async function nfPage(path: string) {
  const r = await fetch('https://www.netflix.com/tudum/top10/' + path, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'en-US' } });
  if (!r.ok) throw new Error('netflix ' + r.status);
  const h = (await r.text()).replace(/\\\\"/g, '"').replace(/\\"/g, '"');
  const out: { category: string; rank: number; title: string; season: string; weeks: number; week: string }[] = [], seen = new Set<number>();
  for (const p of h.split('"__typename":"PulseTop10ItemEntity"').slice(1)) {
    const c = p.match(/"weekEndDate":"(\d{4}-\d{2}-\d{2})","category":"([A-Z_]+)","weeklyRank":(\d+)/), t = p.match(/"title":"((?:[^"\\]|\\.){1,160})"/);
    if (!c || !t || seen.has(+c[3])) continue;
    seen.add(+c[3]);
    const full = t[1].replace(/\\u([0-9a-f]{4})/gi, (_, x) => String.fromCharCode(parseInt(x, 16))).replace(/\\(.)/g, '$1');
    const tv = !/MOVIE|FILM/.test(c[2]);
    const sm = tv ? full.match(/^(.*?):\s*((?:Season|Limited Series|Part|Volume|Collection|Book|Chapter|시즌)(?![a-z]).*|\S*\s*\d+\s*-\s*\d+)$/i) : null;
    out.push({ category: tv ? 'TV (Non-English)' : 'Films (Non-English)', rank: +c[3], title: sm ? sm[1].trim() : full, season: tv ? full : '', weeks: +((p.match(/"cumulativeWeeksInTop10":(\d+)/) || [])[1] || 0), week: c[1] });
  }
  return out;
}
const netflix = () => cached('nf2', 3 * 3600e3, async () => {
  try {
    const [mv, tv] = await Promise.all([nfPage('south-korea'), nfPage('south-korea/tv')]);
    const items = [...tv, ...mv];
    if (tv.length >= 5 && mv.length >= 5) return { week: items.reduce((a, x) => x.week > a ? x.week : a, ''), src: 'page', items: items.map(({ week: _, ...x }) => x).sort((a, b) => a.category.localeCompare(b.category) || a.rank - b.rank) };
  } catch (_) { /* 아래 TSV로 */ }
  return await netflixTsv();
});
const netflixTsv = () => cached('nf', 12 * 3600e3, async () => {
  const r = await fetch('https://www.netflix.com/tudum/top10/data/all-weeks-countries.tsv');
  if (!r.ok || !r.body) throw new Error('netflix ' + r.status);
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', head: string[] | null = null, latest = '';
  let rows: Record<string, string>[] = [];
  const take = (line: string) => {
    if (!line) return;
    const cells = line.split('\t');
    if (!head) { head = cells; return; }
    const row: Record<string, string> = {};
    head.forEach((h, i) => (row[h] = cells[i] ?? ''));
    if (row.country_iso2 !== 'KR') return;
    if (row.week > latest) { latest = row.week; rows = []; }
    if (row.week === latest) rows.push(row);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { take(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); }
  }
  take(buf);
  return {
    week: latest,
    items: rows.map(x => ({
      category: x.category, rank: +x.weekly_rank, title: x.show_title,
      season: x.season_title && x.season_title !== 'N/A' ? x.season_title : '', weeks: +x.cumulative_weeks_in_top_10 || 0,
    })).sort((a, b) => a.category.localeCompare(b.category) || a.rank - b.rank),
  };
});

/* 키노라이츠 랭킹 — 공개 랭킹 페이지(robots.txt 허용 경로)의 HTML에 담긴 상위 순위만 읽음. 하루 수 회 이하. */
const KINO_CH = new Set(['kino', 'boxoffice', 'netflix', 'tving', 'coupangplay', 'wavve', 'disneyplus', 'watcha']);
const kino = (ch: string) => cached('kino2:' + ch, 3600e3, async () => {
  if (!KINO_CH.has(ch)) throw new Error('unknown channel');
  // 가끔 실패하면 한 번 더
  let r = await fetch(`https://kinolights.com/ranking/${ch}`, { headers: { 'User-Agent': 'Mozilla/5.0 (personal watchlist; jjam)', 'Accept-Language': 'ko-KR' } }).catch(() => null);
  if (!r?.ok) { await new Promise(f => setTimeout(f, 800)); r = await fetch(`https://kinolights.com/ranking/${ch}`, { headers: { 'User-Agent': 'Mozilla/5.0 (personal watchlist; jjam)', 'Accept-Language': 'ko-KR' } }); }
  if (!r.ok) throw new Error('kinolights ' + r.status);
  // Next.js 페이지 안의 데이터 문자열은 따옴표가 \" 로 이스케이프되어 있음
  const html = (await r.text()).replace(/\\\\"/g, '"').replace(/\\"/g, '"');
  const chunks = html.split('"__typename":"RankedContent"').slice(1);
  const seen = new Set<string>(), items: unknown[] = [];
  for (const c of chunks) {
    const head = c.match(/"content":\{"__typename":"(\w+)","id":"(\d+)"/);
    const title = c.match(/"titleKr":"([^"]+)"/);
    if (!head || !title || seen.has(head[2])) continue;
    seen.add(head[2]);
    const delta = c.match(/"delta":(-?\d+|null)/), isNew = c.match(/"isNew":(true|false)/);
    items.push({
      rank: items.length + 1, kinoId: head[2], type: '',
      title: title[1].replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))),
      delta: delta && delta[1] !== 'null' ? +delta[1] : null, isNew: isNew?.[1] === 'true',
    });
    if (items.length >= 30) break;
  }
  if (!items.length) throw new Error('kinolights: 순위를 읽지 못했어요 (페이지 구조 변경?)');
  // 순위 페이지엔 시리즈/영화 구분이 없어서 작품 페이지(12시간 캐시, '볼 수 있는 곳'과 같이 씀)에서 받아 둠
  let kt: Record<string, unknown> = {};
  try { kt = await kinoTitles(items.map(x => (x as { kinoId: string }).kinoId)); } catch { /* 종류를 못 받아도 순위는 돌려줌 (앱이 TMDB로 맞춤) */ }
  for (const x of items as { kinoId: string; type: string }[]) x.type = (kt[x.kinoId] as { kind?: string } | undefined)?.kind || '';
  return { ch, updated: new Date().toISOString(), typed: true, items };
});

/* 플레이스토어 앱 정보 — 패키지 이름으로 이름·아이콘·카테고리 조회 (폰 게임 가져오기용) */
const PKG_RE = /^[A-Za-z][\w]*(\.[A-Za-z_][\w]*)+$/;
const unent = (s: string) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
async function playOne(pkg: string) {
  const key = 'play:' + pkg, hit = mem.get(key);
  if (hit && Date.now() - hit.t < 24 * 3600e3) return hit.v;
  let v: unknown = null;
  for (const gl of ['KR', 'US']) {
    const r = await fetch(`https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}&hl=ko&gl=${gl}`, { headers: { 'Accept-Language': 'ko-KR' } });
    if (r.status === 404) continue;
    if (!r.ok) break;
    const h = await r.text();
    let name = '', cat = '', icon = '';
    const ld = h.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
    if (ld) { try { const j = JSON.parse(ld[1]); name = j.name || ''; cat = j.applicationCategory || ''; icon = j.image || ''; } catch { /* 무시 */ } }
    if (!name) name = (h.match(/<meta property="og:title" content="([^"]+)"/)?.[1] || '').replace(/\s*-\s*Google Play.*$/, '');
    if (!icon) icon = h.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || '';
    v = { name: unent(name), cat, icon };
    break;
  }
  mem.set(key, { t: Date.now(), v });
  return v;
}
async function play(pkgs: string[]) {
  const list = [...new Set(pkgs.filter(p => PKG_RE.test(p)))].slice(0, 60), apps: Record<string, unknown> = {};
  for (let i = 0; i < list.length; i += 6) {
    await Promise.all(list.slice(i, i + 6).map(async p => { try { apps[p] = await playOne(p); } catch { apps[p] = null; } }));
  }
  return { apps };
}

/* 앱스토어 공식 검색 API (iTunes Search) — 모바일 게임 이름으로 아이콘·장르 찾기 */
async function appSearch(q: string) {
  q = (q || '').trim().slice(0, 80);
  if (!q) return { results: [] };
  return cached('as:' + q, 24 * 3600e3, async () => {
    const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=kr&entity=software&lang=ko_kr&limit=15`);
    if (!r.ok) throw new Error('appstore ' + r.status);
    const j = await r.json();
    const list = (j.results || []).map((x: Record<string, unknown>) => ({
      name: x.trackName, icon: x.artworkUrl512 || x.artworkUrl100, genres: x.genres || [], primary: x.primaryGenreName, seller: x.sellerName,
    }));
    // 게임을 앞으로
    list.sort((a: { genres: string[] }, b: { genres: string[] }) => Number(b.genres.includes('게임') || b.genres.includes('Games')) - Number(a.genres.includes('게임') || a.genres.includes('Games')));
    return { results: list.slice(0, 10) };
  });
}

/* 스팀 */
// 이름과 대표 이미지(최근 게임은 이미지 주소에 해시가 붙어 옛 주소로는 안 나옴)
async function steamInfo(appid: number) {
  try {
    const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&cc=kr&l=korean&filters=basic`);
    const j = await r.json(), d = j?.[appid]?.data;
    return { name: d?.name || '', img: d?.header_image || '' };
  } catch { return { name: '', img: '' }; }
}
const steam = () => cached('st2', 6 * 3600e3, async () => {
  const [mp, fc] = await Promise.all([
    fetch('https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/').then(r => r.json()).catch(() => null),
    fetch('https://store.steampowered.com/api/featuredcategories?cc=kr&l=korean').then(r => r.json()).catch(() => null),
  ]);
  const ranks = (mp?.response?.ranks || []).slice(0, 25);
  const mostPlayed = (await Promise.all(ranks.map(async (x: { rank: number; appid: number }) => ({ rank: x.rank, appid: x.appid, ...(await steamInfo(x.appid)) }))))
    .filter(x => x.name);
  const topSellers = (fc?.top_sellers?.items || []).map((x: { id: number; name: string; header_image?: string; large_capsule_image?: string }) => ({ appid: x.id, name: x.name, img: x.header_image || x.large_capsule_image || '' }));
  const newReleases = (fc?.new_releases?.items || []).map((x: { id: number; name: string; header_image?: string }) => ({ appid: x.id, name: x.name, img: x.header_image || '' }));
  if (!mostPlayed.length && !topSellers.length) throw new Error('steam: no data');
  return { mostPlayed, topSellers, newReleases };
});

// 작품 페이지(robots 허용)의 '보러가기' 링크 주소로 서비스 판별. 모르는 곳(시리즈온·구글플레이 등)은 대여·구매로
const KT_HOST: [RegExp, string][] = [[/netflix\.com/, 'netflix'], [/tving\.com/, 'tving'], [/coupangplay\.com/, 'coupang'], [/wavve\.com/, 'wavve'], [/disneyplus\.com/, 'disney'], [/watcha\.com/, 'watcha'], [/tv\.apple\.com/, 'apple'], [/primevideo\.com|amazon\.com/, 'prime'], [/cgv\.co\.kr|lottecinema\.co\.kr|megabox\.co\.kr/, 'theater']];
// 작품 페이지에 함께 오는 데이터(vodOfferItems·contentTheaters)에서 한국 OTT·극장·공개 예정일·포스터를 읽음
const kinoTitle = (id: string) => cached('kt3:' + id, 12 * 3600e3, async () => {
  const r = await fetch(`https://kinolights.com/title/${id}`, { headers: { 'User-Agent': 'Mozilla/5.0 (personal watchlist; jjam)', 'Accept-Language': 'ko-KR' } });
  if (!r.ok) throw new Error('kinolights ' + r.status);
  const h = await r.text(), k = new Set<string>(), soon: { k: string; d: string }[] = []; let rent = false, theater = false;
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  for (const c of h.split('VodOfferItemOutput').slice(1)) {
    const chunk = c.slice(0, 1200);
    const type = (chunk.match(/monetizationType\\*":\\*"(\w+)/) || [])[1] || '';
    const url = (chunk.match(/url\\*":\\*"(https?:[^"\\]+)/) || [])[1] || '';
    const open = (chunk.match(/openDate\\*":\\*"(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
    const hit = KT_HOST.find(([re]) => re.test(url));
    if (!hit || hit[1] === 'theater') { if (type) rent = true; continue; }
    if (/buy|rent/i.test(type)) { rent = true; continue; }
    if (open && open > today) { if (!soon.some(x => x.k === hit[1])) soon.push({ k: hit[1], d: open }); continue; }
    k.add(hit[1]);
  }
  for (const c of h.split('ContentTheaterMappingOutput').slice(1)) if (/isActive\\*":true/.test(c.slice(0, 400))) theater = true;
  if (theater) k.add('theater');
  // 첫 posterImage가 이 작품 포스터. 작은 크기로 받는 주소로 바꿈
  const pm = h.match(/posterImage\\*":\{[^}]{0,200}pathUrl\\*":\\*"(https:\/\/file\.kinolights\.com\/original\/[^"\\]+)/);
  const img = pm ? pm[1].replace('https://file.kinolights.com/original/', 'https://file-dit.kinolights.com/fit-in/384x0/original/') : '';
  // 시리즈/영화: 작품 페이지의 회차 수(episodeCount)가 1 이상이면 시리즈
  const ep = +((h.match(/episodeCount\\*":(\d+)/) || [])[1] || 0);
  return { k: [...k], rent, soon, img, kind: ep > 0 ? 'tv' : 'movie' };
});
// 작품 페이지는 꽤 커서 한꺼번에 많이 열면 함수 메모리·시간 한도를 넘겨 통째로 실패함 → 6개씩, 전체 8초까지만 (못 받은 건 종류 없이)
async function kinoTitles(ids: string[]) {
  const list = [...new Set(ids.filter(x => /^\d+$/.test(x)))].slice(0, 40), out: Record<string, unknown> = {};
  const until = Date.now() + 8000;
  let i = 0;
  const worker = async () => { while (i < list.length && Date.now() < until) { const id = list[i++]; try { out[id] = await kinoTitle(id); } catch { /* 건너뜀 */ } } };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

/* OTT 작품 페이지: JustWatch 공개 GraphQL (공식 API가 아니라 바뀌면 에러 내용을 그대로 돌려줌) */
const JW_Q = `query S($f: TitleFilter!, $country: Country!, $language: Language!, $first: Int!, $of: OfferFilter!) {
  popularTitles(country: $country, filter: $f, first: $first) { edges { node { objectType
    content(country: $country, language: $language) { title originalReleaseYear }
    offers(country: $country, platform: WEB, filter: $of) { monetizationType standardWebURL } } } } }`;
const nrm = (s: string) => (s || '').toLowerCase().replace(/[\s·:\-()\[\]_.,'"!?~]/g, '');
const ott = (q: string, type: string, year: string) => cached(`ott1:${type}:${year}:${q}`, 24 * 3600e3, async () => {
  const r = await fetch('https://apis.justwatch.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (personal watchlist; jjam)', 'Accept-Language': 'ko-KR' },
    body: JSON.stringify({ query: JW_Q, variables: { f: { searchQuery: q }, country: 'KR', language: 'ko', first: 6, of: { bestOnly: true } } }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.data) throw new Error('justwatch ' + r.status + ' ' + JSON.stringify(j?.errors || j).slice(0, 300));
  type Node = { objectType: string; content: { title: string; originalReleaseYear: number }; offers: { monetizationType: string; standardWebURL: string }[] };
  const want = type === 'movie' ? 'MOVIE' : type === 'tv' ? 'SHOW' : '';
  const nodes: Node[] = (j.data.popularTitles?.edges || []).map((e: { node: Node }) => e.node).filter((n: Node) => !want || n.objectType === want);
  // 제목이 같은 것 > 연도가 가까운 것 > 인기 순
  const score = (n: Node, i: number) => (nrm(n.content?.title) === nrm(q) ? 4 : nrm(n.content?.title).includes(nrm(q)) || nrm(q).includes(nrm(n.content?.title)) ? 2 : 0)
    + (year && Math.abs((n.content?.originalReleaseYear || 0) - +year) <= 1 ? 2 : 0) - i * 0.1;
  const best = nodes.map((n, i) => [n, score(n, i)] as const).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < 1.5) return { title: '', year: 0, links: [] };
  const n = best[0], links: { k: string; u: string }[] = [];
  for (const o of n.offers || []) {
    if (!/FLATRATE|FREE|ADS/.test(o.monetizationType || '')) continue; // 대여·구매는 빼고
    const hit = KT_HOST.find(([re]) => re.test(o.standardWebURL || ''));
    if (hit && hit[1] !== 'theater' && !links.some(l => l.k === hit[1])) links.push({ k: hit[1], u: o.standardWebURL });
  }
  return { title: n.content?.title || '', year: n.content?.originalReleaseYear || 0, links };
});


/* 요즘 뜨는 만화책: 웹하드 두 곳의 만화 인기 순위에서 제목만 가져와 정리 (19금 제외, 다운로드 링크는 쓰지 않음) */
const CM_ADULT = /19금|성인|\+19|19\+|에로|섹스|색스|동인지|헨타이|무삭제|거유|음란|발정|능욕|조교|최면|타락|임신|NTR|야애니|엣찌|AV/i;
const CM_UA = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36', 'Accept-Language': 'ko-KR,ko;q=0.9' };
function cmUnesc(s: string) { return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)); }
function cmClean(raw: string) {
  let t = cmUnesc(raw).replace(/\s+/g, ' ').trim();
  const lead = /^\s*(?:완\s+(?=\S)|\[[^\]]{0,24}\]|\((?:\d{1,2}[./]\d{1,2}|[^)]{0,6})\)|-?완결-?\s*[◆◇▶▷■●★☆♥]*|미완\s*[◆▶]*|[◆◇▶▷■●★☆♥@/]+)\s*/;
  for (let i = 0; i < 8 && lead.test(t); i++) t = t.replace(lead, '');
  // "공포호러. 제목" 처럼 장르 소개가 앞에 붙은 것만 뗌 ("소녀를 사다. 바이 스프링" 같은 제목은 그대로)
  const pre = t.match(/^([^.!?\d]{1,14})\.\s+/);
  if (pre && /공포|호러|SF|액션|힐링|드라마|청춘|러브|코믹|개그|스릴러|미스터리|판타지|학원|스포츠|추리|로맨스|일상|무협|순정|코미디|감동|명작|격투|요리|역사|전쟁|배틀|성장|복수|이세계/i.test(pre[1])) t = t.slice(pre[0].length);
  t = t.split(/\s+(?:[-~]\s*)?(?=0*\d+(?:[.-]\d+)?\s*[-~]\s*\d|0*\d+\s*(?:권|화|부)(?:\s|$|\[)|0*\d+\.\s|[상중하]권|\[(?![^\]]*\][가-힣])|\(|E북|e북|단권|단편|소장|고화|번외|웹판|완결|미완|\d+\s*~)/)[0];
  const bang = t.lastIndexOf('! '); if (bang > 0 && bang < 30 && /[가-힣A-Za-z]{2}/.test(t.slice(bang + 2))) t = t.slice(bang + 2); // "간츠의 전설이 다시 한번! 간츠 E"
  for (let i = 0; i < 4; i++) t = t.replace(/\s+(?:컬러|애장판|완전판|E북본?|e북|소장본?|고화질?|신장판|외전)$/i, '');
  return t.replace(/[\s\-~·,:.]+$/, '').trim();
}
const cmKey = (s: string) => s.toLowerCase().replace(/[^0-9a-z가-힣ぁ-んァ-ン一-龥]/g, '');
function cmMeta(raw: string) {
  const r = cmUnesc(raw);
  const v = r.match(/(\d+)(?:[.-]\d+)?\s*(?:권|화)?\s*(?:\]|\)|$|\s)/g);
  const range = r.match(/0*(\d+)\s*[-~]\s*0*(\d+)(?:[.-]\d+)?\s*(권|화)?/);
  return { vols: range ? `${+range[1]}~${+range[2]}${range[3] || (+range[2] > 60 ? '화' : '권')}` : '', end: /완결|\(완\)|완◆|단권|단편/.test(r) && !/미완/.test(r) };
}
// 단행본만: "1~72화" 같은 웹 연재·단편·몇 쪽짜리는 빼고, 권·소장·E북이 붙었거나 60권 이하로 묶인 것
function cmBook(raw: string) {
  const r = cmUnesc(raw);
  if (/\d\s*화|단편|\d+\s*p\b|\[\d+\s*p\]|웹판|직번|AI번|\d\s*EP\b/i.test(r)) return false;
  if (/\d\s*권|소장|E북|e북|단행본|애장판|완전판|신장판/.test(r)) return true;
  const m = r.match(/\d+\s*[-~]\s*0*(\d+)/); return !!m && +m[1] <= 60;
}
// 검색에 쓸 후보 이름: 정리한 제목, "소개. 제목"이면 뒤쪽, "제목~부제"면 앞쪽
function cmCands(t: string) {
  const c = [t]; const d = t.lastIndexOf('. '); if (d > 0) { c.push(t.slice(d + 2)); c.push(t.slice(0, d)); }
  const w = t.indexOf('~'); if (w > 3) c.push(t.slice(0, w)); const sp = t.split(' - ')[0]; if (sp !== t) c.push(sp);
  // "성장드라마 바쿠만"처럼 장르 말이 앞에 붙은 것은 떼고도 찾아봄
  const g = t.match(/^(\S+)\s+(.{2,})$/); if (g && /드라마|코미디|코메디|액션|호러|공포|스릴러|미스터리|판타지|러브|청춘|성장|스포츠|SF|개그|일상/i.test(g[1])) c.splice(1, 0, g[2]);
  return [...new Set(c.map(x => x.trim()).filter(x => cmKey(x).length >= 2))].slice(0, 3);
}
// 명작 모드: 완결 + 5권 이상인 것만 (오래 연재돼 끝까지 나온 작품 위주)
const cmFin = (r: string) => /완결|완◆|\(완\)|\s완$|완\s*◆|◆◆\s*완|^완\s/.test(r) && !/미완/.test(r);
const cmVol = (r: string) => { const m = cmUnesc(r).match(/\d+\s*[-~]\s*0*(\d+)/); return m ? +m[1] : 0; };
async function comics(site: string, mode = '') {
  if (site !== 'bigfile' && site !== 'ondisk') throw new Error('site=bigfile|ondisk');
  const best = mode === 'best';
  return cached('comics3:' + site + ':' + mode, 3 * 36e5, async () => {
    const rows: { rank: number; raw: string; genre?: string }[] = [];
    if (site === 'bigfile') {
      // PC 화면으로 받아야 순위표가 나옴 (휴대폰처럼 접속하면 모바일 페이지로 넘어감)
      const r = await fetch('https://www.bigfile.co.kr/content/top100.php?ct_id=0009&gubun=21', { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'ko-KR,ko;q=0.9', Accept: 'text/html' }, redirect: 'follow' });
      if (!r.ok) throw new Error('빅파일 HTTP ' + r.status);
      const h = new TextDecoder('euc-kr').decode(await r.arrayBuffer());
      const seen = new Set<string>();
      for (const m of h.matchAll(/upload_info\.php\?co_id=(\d+)[^"]*"[^>]*?title\s*=\s*"([^"]+)"/g)) { if (seen.has(m[1])) continue; seen.add(m[1]); rows.push({ rank: seen.size, raw: m[2] }); }
      if (!rows.length) throw new Error(`빅파일 순위표를 못 읽었어요 (${r.url.slice(0, 60)}, ${h.length}자)`);
    } else {
      const seen = new Set<string>();
      const pages = best ? [['30day_comment', 8], ['3day_rank', 8]] as const : [['3day_rank', 3]] as const;
      for (const [sort, n] of pages) for (let p = 1; p <= n; p++) {
        const r = await fetch(`https://new.ondisk.co.kr/api/contents?cate=CTN&sort=${sort}&page=${p}&per_page=60`, { headers: { ...CM_UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://new.ondisk.co.kr/contents?cate=CTN' } });
        if (!r.ok) throw new Error('온디스크 HTTP ' + r.status);
        for (const x of (await r.json())?.data?.contents || []) {
          if (seen.has(String(x.idx))) continue; seen.add(String(x.idx));
          if (x.is_adult === 'Y' || /19|성인|BL/i.test(x.sub_cate_name || '')) continue;
          rows.push({ rank: seen.size, raw: String(x.title || ''), genre: x.sub_cate_name || '', cmt: +x.comment || 0 } as any);
        }
      }
    }
    const pool = new Map<string, any>();
    for (const x of rows) {
      if (CM_ADULT.test(x.raw) || !cmBook(x.raw)) continue;
      if (best && !(cmFin(x.raw) && cmVol(x.raw) >= 5)) continue;
      const title = cmClean(x.raw), k = cmKey(title);
      if (k.length < 2) continue;
      const cur = pool.get(k), cmt = (x as any).cmt || 0;
      if (cur) { cur.cmt += cmt; continue; }
      pool.set(k, { title, cands: cmCands(title), raw: cmUnesc(x.raw), rank: x.rank, genre: x.genre || '', cmt, nv: cmVol(x.raw), ...cmMeta(x.raw) });
    }
    let list = [...pool.values()];
    // 명작: 권수가 많을수록(오래 연재), 댓글이 많을수록 위로
    if (best) list = list.map(x => ({ ...x, sc: Math.log2(1 + Math.min(x.nv, 60)) + Math.min(x.cmt, 20) * 0.15 + (500 - Math.min(x.rank, 500)) / 500 })).sort((a, b) => b.sc - a.sc).map((x, i) => ({ ...x, rank: i + 1 }));
    return { at: Date.now(), site, mode, list: list.slice(0, 80) };
  });
}


/* 완결 명작 → 온디스크에 있는 것: AniList 완결 일본 만화(평점·인기 상위) + 위키데이터 한국어 이름 → 온디스크 만화 검색으로 단행본이 있는지 확인 */
async function alClassics() {
  const q = `query($p:Int,$s:[MediaSort]){Page(page:$p,perPage:50){media(type:MANGA,format_in:[MANGA],status:FINISHED,isAdult:false,countryOfOrigin:"JP",sort:$s,popularity_greater:4000){id idMal title{native romaji} synonyms averageScore popularity volumes genres coverImage{large}}}}`;
  const all = new Map<number, any>();
  for (const [s, n] of [['SCORE_DESC', 4], ['POPULARITY_DESC', 3]] as const) for (let p = 1; p <= n; p++) {
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: q, variables: { p, s: [s] } }) });
    if (!r.ok) throw new Error('AniList ' + r.status);
    for (const m of (await r.json())?.data?.Page?.media || []) all.set(m.id, m);
  }
  const list = [...all.values()].filter(m => (m.averageScore || 0) >= 75);
  // 위키데이터: MyAnimeList 번호로 한국어 이름
  const ko: Record<string, string[]> = {};
  try {
    const ids = list.map(m => m.idMal).filter(Boolean);
    for (let i = 0; i < ids.length; i += 150) {
      const sparql = `SELECT ?mal ?ko WHERE { VALUES ?mal { ${ids.slice(i, i + 150).map(x => `"${x}"`).join(' ')} } ?w wdt:P4087 ?mal . ?w rdfs:label ?ko FILTER(lang(?ko)="ko") }`;
      const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sparql), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'jjam-personal-app/1.0 (github.com/cywc3/jjam)' } });
      if (r.ok) for (const b of (await r.json()).results.bindings) (ko[b.mal.value] ||= []).push(b.ko.value);
    }
  } catch (_) { }
  return list.map(m => {
    const names = [...(ko[m.idMal] || []), ...[m.title.native, ...(m.synonyms || [])].filter((x: string) => /[가-힣]/.test(x || ''))]
      .map((x: string) => x.replace(/[【】]/g, '').replace(/\s*\([^)]*\)\s*$/, '').trim()).filter((x: string) => cmKey(x).length >= 2);
    return { m, names: [...new Set(names)].slice(0, 3) };
  }).filter(x => x.names.length);
}
async function ondiskHas(names: string[]) {
  for (const n of names) {
    const r = await fetch(`https://new.ondisk.co.kr/api/contents?cate=CTN&search_type=title&search=${encodeURIComponent(n)}&per_page=40`, { headers: { ...CM_UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://new.ondisk.co.kr/contents?cate=CTN' } });
    if (!r.ok) continue;
    const k = cmKey(n);
    const hits = ((await r.json())?.data?.contents || []).filter((x: any) => x.is_adult !== 'Y' && !/19|BL/.test(x.sub_cate_name || '') && cmBook(String(x.title || '')) && (() => { const t = cmKey(cmClean(String(x.title))); return t === k || (k.length >= 3 && t.startsWith(k)) || (k.length >= 4 && t.includes(k)); })());
    if (hits.length) return { n, hits: hits.length, raw: cmUnesc(String(hits[0].title)), vols: cmMeta(String(hits[0].title)).vols };
  }
  return null;
}
async function comicClassics() {
  return cached('cmclassic1', 24 * 36e5, async () => {
    const works = (await alClassics()).sort((a, b) => (b.m.averageScore - a.m.averageScore) || (b.m.popularity - a.m.popularity)).slice(0, 220);
    const res: any[] = new Array(works.length).fill(null);
    let i = 0;
    const worker = async () => { while (i < works.length) { const n = i++; try { res[n] = await ondiskHas(works[n].names); } catch (_) { } } };
    await Promise.all([worker(), worker(), worker(), worker(), worker()]);
    const list = works.map((w, n) => [w, res[n]] as const).filter(([, h]) => h).map(([w, h], n) => ({
      title: w.names[0], al: { id: w.m.id, img: w.m.coverImage?.large || '', genres: w.m.genres || [], score: w.m.averageScore, pop: w.m.popularity, volumes: w.m.volumes },
      rank: n + 1, vols: h!.vols || (w.m.volumes ? `1~${w.m.volumes}권` : ''), end: true, hits: h!.hits, raw: h!.raw,
    }));
    return { at: Date.now(), site: 'ondisk', mode: 'classic', checked: works.length, list };
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = new URL(req.url), src = u.searchParams.get('src') || 'gamepass';
  try {
    if (src === 'netflix') return json(await netflix(), 200, 3600);
    if (src === 'steam') return json(await steam());
    if (src === 'comics' && u.searchParams.get('mode') === 'classic') return json(await comicClassics(), 200, 43200);
    if (src === 'comics') return json(await comics(u.searchParams.get('site') || '', u.searchParams.get('mode') || ''), 200, 10800);
    if (src === 'play') return json(await play((u.searchParams.get('pkgs') || '').split(',')), 200, 86400);
    if (src === 'appsearch') return json(await appSearch(u.searchParams.get('q') || ''), 200, 86400);
    if (src === 'kino') return json(await kino(u.searchParams.get('ch') || 'kino'));
    if (src === 'ott') return json(await ott((u.searchParams.get('q') || '').slice(0, 100), u.searchParams.get('type') || '', u.searchParams.get('year') || ''), 200, 86400);
    if (src === 'kinotitle') return json(await kinoTitles((u.searchParams.get('ids') || '').split(',')), 200, 43200);
    return json(await gamepass());
  } catch (e) {
    return json({ error: String(e) }, 502, 0);
  }
});
