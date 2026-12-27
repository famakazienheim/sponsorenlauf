// Hält die App offline verfügbar. Zuerst Netz (damit Updates ankommen), bei Ausfall oder
// lahmem WLAN nach 4 s die gespeicherte Version. Fotos und Server-Aufrufe werden nie gespeichert.
const CACHE = 'sponsorenlauf-v14';
const FILES = ['./', 'index.html', 'wall.html', 'mosaik.html', 'manifest.webmanifest',
  'css/common.css', 'css/counter.css', 'css/wall.css', 'css/mosaik.css', 'css/design.css',
  'js/config.js', 'js/common.js', 'js/queue.js', 'js/mosaic.js', 'js/party.js', 'js/nav.js', 'js/counter.js', 'js/wall.js', 'js/mosaik.js',
  'img/clown.webp', 'img/clown-klein.webp', 'img/hintergrund.jpg',
  'fonts/lilita-one.woff2', 'fonts/barlow-condensed-800-italic.woff2', 'fonts/barlow-condensed-700-normal.woff2',
  'img/app-clown-pink-180.png', 'img/app-clown-pink-512.png'];
const URLS = new Set(FILES.map((f) => new URL(f, self.location).href));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = e.request.url.split(/[?#]/)[0];
  if (e.request.method !== 'GET' || !URLS.has(url)) return;
  const fromCache = () => caches.match(url).then((r) => r || Response.error());
  // no-cache: beim Server nachfragen, sonst zeigt der Browser bis zu 10 Minuten lang die alte Version
  const network = fetch(e.request.url, { cache: 'no-cache' }).then((res) => {
    if (!res.ok) return fromCache();
    const copy = res.clone();
    e.waitUntil(caches.open(CACHE).then((c) => c.put(url, copy)));
    return res;
  });
  const slow = new Promise((r) => setTimeout(r, 4000)).then(() => caches.match(url)).then((r) => r || network);
  e.respondWith(Promise.race([network, slow]).catch(fromCache));
});
