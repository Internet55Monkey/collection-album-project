// 電波がなくても開けるように、アプリ本体をiPhoneの中に置いておく係。中身を変えたら SHELL の番号を上げる。
const SHELL = 'shell-4', HEAVY = 'heavy-1'; // HEAVY は大きくてめったに変わらない切り抜き用の部品
const FILES = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png',
  'js/app.js', 'js/album.js', 'js/cut.js', 'js/backup.js', 'js/state.js', 'js/ui.js', 'js/db.js', 'js/image.js', 'js/layout.js', 'js/designs.js', 'js/zip.js', 'js/segment.worker.js', 'js/effects.js', 'js/effect.worker.js'];
const isHeavy = u => /\/(vendor|models)\//.test(u.pathname);

self.addEventListener('install', e => e.waitUntil(
  caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== HEAVY).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const heavy = isHeavy(u), c = await caches.open(heavy ? HEAVY : SHELL);
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    if (hit) return hit;
    const r = await fetch(e.request);
    if (heavy && r.status === 200) await c.put(u.href, r.clone());
    return r;
  })());
});
