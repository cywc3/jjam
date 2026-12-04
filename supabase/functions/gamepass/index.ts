// 브라우저에서 직접 못 부르는(CORS) 공개 데이터를 대신 받아주는 함수.
//   ?src=gamepass (기본) : 한국 게임패스 게임 ID 목록
//   ?src=netflix         : 넷플릭스 한국 주간 Top 10 (가장 최근 주)
//   ?src=steam           : 스팀 최다 플레이 · 최고 판매 (한국 스토어 기준)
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

/* 넷플릭스 한국 Top 10 — 공식 TSV를 줄 단위로 흘려 읽으며 한국 행만 남김 */
const netflix = () => cached('nf', 12 * 3600e3, async () => {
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

/* 스팀 */
async function steamName(appid: number) {
  try {
    const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&cc=kr&l=korean&filters=basic`);
    const j = await r.json();
    return j?.[appid]?.data?.name || '';
  } catch { return ''; }
}
const steam = () => cached('st', 6 * 3600e3, async () => {
  const [mp, fc] = await Promise.all([
    fetch('https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/').then(r => r.json()).catch(() => null),
    fetch('https://store.steampowered.com/api/featuredcategories?cc=kr&l=korean').then(r => r.json()).catch(() => null),
  ]);
  const ranks = (mp?.response?.ranks || []).slice(0, 25);
  const mostPlayed = (await Promise.all(ranks.map(async (x: { rank: number; appid: number }) => ({ rank: x.rank, appid: x.appid, name: await steamName(x.appid) }))))
    .filter(x => x.name);
  const topSellers = (fc?.top_sellers?.items || []).map((x: { id: number; name: string }) => ({ appid: x.id, name: x.name }));
  const newReleases = (fc?.new_releases?.items || []).map((x: { id: number; name: string }) => ({ appid: x.id, name: x.name }));
  if (!mostPlayed.length && !topSellers.length) throw new Error('steam: no data');
  return { mostPlayed, topSellers, newReleases };
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const src = new URL(req.url).searchParams.get('src') || 'gamepass';
  try {
    if (src === 'netflix') return json(await netflix(), 200, 43200);
    if (src === 'steam') return json(await steam());
    return json(await gamepass());
  } catch (e) {
    return json({ error: String(e) }, 502, 0);
  }
});
