/* AlpenPfad 2.1 Service Worker: App sofort aktuell, Karten offline zwischengespeichert */
const V = 'ap2-3.7.0';
const SHELL = 'ap2-shell-' + V;
const TILES = 'ap2-tiles';
const DATA = 'ap2-data-' + V;
const ASSETS = ['./', './index.html', './css/app.css', './vendor/maplibre-gl.js', './vendor/maplibre-gl.css',
  './js/core.js', './js/icons.js', './js/data.js', './js/map.js', './js/search.js', './js/place.js', './js/plan.js', './js/snow.js', './js/transit.js', './js/weather.js', './js/fog.js', './js/tilework.js', './js/snowcover.js', './js/wxview.js', './js/wxat.js', './js/avalanche.js', './js/ai.js', './js/street.js',
  './js/webcams.js', './js/discover.js', './js/tour.js', './js/pack.js', './js/go.js', './js/more.js', './js/sos.js', './js/app.js',
  './data/tours.json', './data/poi.json', './data/sights.json', './data/webcams.json', './data/ski.json', './manifest.webmanifest', './icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, TILES, DATA].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
async function trim(name, max) {
  const c = await caches.open(name); const keys = await c.keys();
  if (keys.length > max) for (const k of keys.slice(0, keys.length - max)) await c.delete(k);
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Eigene Dateien: zuerst Netz (immer neueste Version), sonst Zwischenspeicher
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const cl = r.clone(); caches.open(SHELL).then((c) => c.put(req, cl)); } return r; }).catch(() => caches.match(req, { ignoreSearch: true }).then((m) => m || caches.match('./index.html'))));
    return;
  }
  // Kartenkacheln und Gelände: zuerst Zwischenspeicher
  if (/wmts\.geo\.admin\.ch|tiles\.mapterhorn\.com|vectortiles\d?\.geo\.admin\.ch/.test(url.host) && !/style\.json$/.test(url.pathname)) {
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) { c.put(req, r.clone()); if (Math.random() < 0.02) trim(TILES, 4000); }
      return r;
    }));
    return;
  }
  // Routen-Geometrie und Profile: Netz, sonst Zwischenspeicher (offline unterwegs)
  if (/api3\.geo\.admin\.ch/.test(url.host)) {
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const cl = r.clone(); caches.open(DATA).then((c) => c.put(req, cl)); } return r; }).catch(() => caches.match(req)));
  }
});
