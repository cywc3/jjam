// 게임패스(한국) 게임 ID 목록을 대신 받아주는 함수.
// catalog.gamepass.com 은 브라우저 직접 호출(CORS)을 막아서 여기서 받아 넘겨줌.
const LISTS = { pc: 'fdd9e2a7-0fee-49f6-ad69-4354098401ff', console: 'f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e' };
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

async function ids(listId: string): Promise<string[]> {
  const r = await fetch(`https://catalog.gamepass.com/sigls/v2?id=${listId}&language=ko-kr&market=KR`);
  if (!r.ok) throw new Error('gamepass ' + r.status);
  const j = await r.json();
  return j.filter((x: { id?: string }) => x.id).map((x: { id: string }) => x.id);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const [pc, con] = await Promise.all([ids(LISTS.pc), ids(LISTS.console)]);
    return new Response(JSON.stringify({ pc, console: con }), {
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=21600' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
});
