/* Michael'ın Salonu – çevrim dışı önbellek (önce önbellek, arkada güncelle) */
const CACHE = 'ms-v6';
const SHELL = ['./', 'index.html', 'style.css?v=6', 'js/util.js?v=6', 'js/core.js?v=6',
  'js/games/papaz.js?v=6', 'js/games/pisti.js?v=6', 'js/games/bloom.js?v=6', 'js/games/okey.js?v=6',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin && !url.href.startsWith('https://unpkg.com/peerjs')) return;
  // Sayfa: önce ağ (güncel sürüm), olmazsa önbellek
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put('./', c)); return r; })
      .catch(() => caches.match('./').then(r => r || caches.match('index.html'))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
