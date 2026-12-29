// 앱 껍데기만 캐시 (데이터·API 요청은 항상 네트워크)
const CACHE = 'jjam-v78';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'out.js', 'track.js', 'phone.js', 'phone-rank.js', 'config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // 안드로이드 공유 메뉴로 들어온 앱 목록: 잠깐 보관하고 가져오기 화면으로 보냄
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      try {
        const f = await e.request.formData(), parts = [f.get('title'), f.get('text'), f.get('url')].filter(Boolean).map(String);
        for (const file of f.getAll('files')) if (file && file.text) parts.push(await file.text());
        const c = await caches.open('jjam-share'); await c.put('payload', new Response(parts.join('\n')));
      } catch (err) { }
      return Response.redirect(new URL('./#import', self.registration.scope).href, 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // 네트워크 우선, 실패하면 캐시 (업데이트가 바로 반영되도록)
  // no-cache: 매번 서버에 바뀌었는지 확인 (안 바뀌었으면 304로 빠르게)
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
