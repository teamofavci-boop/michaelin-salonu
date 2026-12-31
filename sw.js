/* Michael'ın Salonu – çevrim dışı önbellek (önce önbellek, arkada güncelle) */
const CACHE = 'ms-v19';
const SHELL = ['./', 'index.html', 'style.css?v=19', 'js/util.js?v=19', 'js/qr.js?v=19', 'js/core.js?v=19',
  'js/games/papaz.js?v=19', 'js/games/pisti.js?v=19', 'js/games/bloom.js?v=19', 'js/games/okey.js?v=19', 'js/games/tombala.js?v=19',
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
  if (req.headers.has('range') || url.pathname.endsWith('.mp3')) return;   // ses dosyası: doğrudan ağdan
  if (url.origin !== location.origin && !url.href.startsWith('https://unpkg.com/peerjs')) return;
  // Sayfa: önce ağ (güncel sürüm), olmazsa önbellek
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put('./', c)); return r; })
      .catch(() => caches.match('./').then(r => r || caches.match('index.html'))));
    return;
  }
  // Her şey önce ağdan (güncel sürüm hemen gelsin), ağ yoksa önbellekten
  e.respondWith(fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); } return r; })
    .catch(() => caches.match(req)));
});
