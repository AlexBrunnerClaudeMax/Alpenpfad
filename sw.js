/* All in Alps: Service Worker
   - App startet sofort aus dem Zwischenspeicher. Die Dateien einer Version gehören zusammen: Ein Update gilt erst, wenn alles geladen ist
   - Kartenkacheln: zuerst Offline-Paket, dann Zwischenspeicher, dann Netz
   - Kartenstile, Schriften und Symbole: sofort aus dem Speicher, im Hintergrund erneuern (stale-while-revalidate)
   - Tourenkataloge kommen aus dem Speicher der Version, die grossen werden beim ersten Gebrauch gespeichert
   - Fotos (Vorschaubilder von Wikimedia): eigener Bild-Speicher mit begrenzter Anzahl, sofort zeigen und nach 7 Tagen im Hintergrund erneuern
   - 'ap2-offline' (Offline-Karten und -Touren) wird nie automatisch gelöscht, nur unter «Meine» */
const V = 'ap2-4.22.0';
const SHELL = 'ap2-shell-' + V;
const TILES = 'ap2-tiles';
const STYLE = 'ap2-style';
const DATA = 'ap2-data-' + V;
const OFFLINE = 'ap2-offline';
// 3.61: Vorschaubilder der Fotos (Wikimedia) in eigenem Speicher, höchstens 400 Stück
const IMG = 'ap2-img';
// Letztes Lawinenbulletin, gespeichert von js/avalanche.js mit Uhrzeit und Gültigkeit
const LAST = 'ap2-last';
// Höhenprofile, Ortssuche und Wegsperrungen von swisstopo, höchstens 400 Antworten
const GEO = 'ap2-geo';
const ASSETS = ['./', './index.html', './css/app.css', './vendor/maplibre-gl.js', './vendor/maplibre-gl.css',
  './js/core.js', './js/lang-start.js', './js/lang.js', './js/pro.js', './js/auth.js', './js/pace.js', './js/dem.js', './js/rec.js', './js/water.js', './js/reports.js', './js/avatar3d.js', './js/figur.js', './js/haar.js', './js/figurzeug.js', './js/bewegung.js', './js/frisur.js', './js/gesicht.js', './js/recht.js', './js/hinweis.js', './js/selfie.js', './js/profil.js', './js/ziele.js', './js/teilen.js', './js/unterwegs.js', './js/uhr.js', './js/avatarfoto.js', './js/avatar.js', './js/rundblick.js', './js/ar.js', './js/flyover.js', './js/sun.js', './js/himmel.js', './js/summits.js', './js/social.js', './js/trip.js', './js/icons.js', './js/data.js', './js/judge.js', './js/closed.js', './js/check.js', './js/map.js', './js/legende.js', './js/search.js', './js/place.js', './js/plan.js', './js/snowgrid.js', './js/snow.js', './js/transit.js', './js/cost.js', './js/weather.js', './js/fog.js', './js/tilework.js', './js/snowcover.js', './js/where.js', './js/wxview.js', './js/wxat.js', './js/avalanche.js', './js/ai-prompt.js', './js/ai.js', './js/street.js',
  './js/webcams.js', './js/dayplan.js', './js/discover.js', './js/tour.js', './js/pack.js', './js/logbuch.js', './js/go.js', './js/more.js', './js/qr-codes.js', './js/setup.js', './js/help.js', './js/sos.js', './js/offline.js', './js/app.js',
  './manifest.webmanifest', './icons/icon-192.png', './fonts/plus-jakarta-sans-latin.woff2', './fonts/plus-jakarta-sans-latin-ext.woff2'];
// Kataloge: die kleinen gleich, die grossen (Skitouren, genaue Linien) beim ersten Gebrauch
const DATA_PRE = ['./data/tours.json', './data/tours-winter.json', './data/poi.json', './data/peaks.json', './data/gipfel.json', './data/orte.json', './data/relief.json', './data/wasser.json', './data/sights.json', './data/webcams.json', './data/ski.json', './data/ch-border.json', './data/regions.json', './data/access.json', './data/stops.json'];

self.addEventListener('install', (e) => {
  // cache: 'no-cache' fragt immer beim Server nach, lädt aber nur, was sich geändert hat
  const fresh = (u) => new Request(u, { cache: 'no-cache' }), update = !!self.registration.active;
  e.waitUntil(Promise.all([
    caches.open(SHELL).then((c) => c.addAll(ASSETS.map(fresh))),
    // Update: Fehlt eine Datei (Netz weg), bleibt die alte Version ganz, der nächste Start versucht es wieder
    caches.open(DATA).then((c) => Promise.all(DATA_PRE.map((u) => c.add(fresh(u)).catch((err) => { if (update) throw err; }))))
    // Gewählte Sprache: das Wörterbuch der alten Version gehört zur alten App, darum die neue Fassung gleich mitladen
    , Promise.all(['fr', 'it', 'en'].map(async (l) => { const u = `./data/lang-${l}.json`; if (await caches.match(u)) await (await caches.open(DATA)).add(fresh(u)).catch(() => {}); }))
  ]).then(async () => {
    // Direkt nach dem Hochladen liefert ein Server kurz noch alte Dateien: dann später nochmals
    const core = await (await caches.match('./js/core.js', { cacheName: SHELL })).text();
    if (!core.includes(`'${V.slice(4)}'`)) { await caches.delete(SHELL); throw new Error('Dateien passen nicht zur Version'); }
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  const keep = [SHELL, TILES, STYLE, DATA, OFFLINE, IMG, LAST, GEO];
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !keep.includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
let lastTrim = 0, lastImgTrim = 0, lastGeoTrim = 0;
async function trim(name, max) {
  const c = await caches.open(name); const keys = await c.keys();
  if (keys.length > max) for (const k of keys.slice(0, keys.length - max)) await c.delete(k);
}
const TILE_HOST = /^(wmts\d*\.geo\.admin\.ch|tiles\.mapterhorn\.com|tiles\.opensnowmap\.org|vectortiles\d?\.geo\.admin\.ch)$/;
const isStyleRes = (url) => /\/styles\/.+\.json$|\/fonts\/|\/sprite|\.pbf$/.test(url.pathname) && !/\/tiles\//.test(url.pathname);

// aus dem Speicher dieser Version, sonst laden und behalten
function once(e, cacheName) {
  return caches.open(cacheName).then(async (c) => await c.match(e.request) || await caches.match(e.request.url, { cacheName: OFFLINE, ignoreVary: true })
    || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }));
}
// zuerst gespeichert, im Hintergrund erneuern
function swr(e, cacheName) {
  return caches.open(cacheName).then(async (c) => {
    const hit = await c.match(e.request) || await caches.match(e.request.url, { cacheName: OFFLINE, ignoreVary: true });
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;
  if (url.origin === location.origin) {
    // Kataloge (alle Saisons) und genaue Linien
    if (/\/data\/[^/]+\.json$/.test(url.pathname)) { e.respondWith(once(e, DATA)); return; }
    // Downloads (APK, Einzeldatei, Video) gehen direkt ans Netz und nie in den Speicher
    if (/\.(apk|zip|mp4|webm)$|version\.json$|Einzeldatei\.html$|Handy-App\.html$/i.test(url.pathname)) return;
    // Nebenseiten (Download, QR-Code, Handy): zuerst Netz. Sonst käme statt der Download-Seite immer die App
    if (req.mode === 'navigate' && !/\/(index\.html)?$/.test(url.pathname)) {
      e.respondWith(fetch(req).then((r) => { if (r.ok && r.type === 'basic') { const cl = r.clone(); caches.open(SHELL).then((c) => c.put(req, cl)); } return r; })
        .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (await caches.match('./index.html')) || Response.error()));
      return;
    }
    // App-Dateien: nur aus dem Speicher dieser Version. Einzeln erneuert würden sich beim Update alte und neue Dateien mischen,
    // und die App startet am Berg nicht mehr. Neue Versionen kommen über einen neuen sw.js.
    e.respondWith(caches.open(SHELL).then(async (c) => {
      const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match('./index.html') : null);
      return hit || fetch(req).then((r) => { if (r.ok && r.type === 'basic') c.put(req, r.clone()); return r; }).catch(() => Response.error());
    }));
    return;
  }
  if (TILE_HOST.test(url.host)) {
    // Offline-Download der App selbst: direkt aus dem Netz, nicht doppelt speichern
    if (req.cache === 'no-store') return;
    // Stil, Schriften und Symbole der Vektorkarte
    if (isStyleRes(url)) { e.respondWith(swr(e, STYLE)); return; }
    // Kacheln: Offline-Paket, dann Zwischenspeicher, dann Netz
    e.respondWith((async () => {
      const off = await caches.match(req.url, { cacheName: OFFLINE, ignoreVary: true });
      if (off) return off;
      const c = await caches.open(TILES);
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) { c.put(req, r.clone()); if (Date.now() - lastTrim > 120000) { lastTrim = Date.now(); e.waitUntil(trim(TILES, 6000)); } }
      return r;
    })());
    return;
  }
  // Vorschaubilder der Fotos: sofort aus dem Bild-Speicher, ältere als 7 Tage im Hintergrund erneuern (stale-while-revalidate)
  if (url.host === 'upload.wikimedia.org' && url.pathname.includes('/thumb/') && req.destination === 'image') {
    e.respondWith((async () => {
      const c = await caches.open(IMG);
      const hit = await c.match(req.url);
      // anonym über CORS laden (Wikimedia erlaubt das): die Antwort ist nicht «opak» und belegt nur ihre echte Grösse
      const net = () => fetch(req.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => {
        if (r.ok) {
          c.put(req.url, r.clone());
          if (Date.now() - lastImgTrim > 60000) { lastImgTrim = Date.now(); e.waitUntil(trim(IMG, 400).catch(() => {})); }
        }
        return r;
      });
      if (hit) {
        const age = Date.now() - (Date.parse(hit.headers.get('date') || '') || 0);
        if (age > 7 * 864e5) e.waitUntil(net().catch(() => {}));
        return hit;
      }
      return net().catch(() => fetch(req));
    })());
    return;
  }
  // Höhen und Wegsperrungen: Netz, sonst gespeichert. Wetter und Lawinen speichert die App selbst mit Datum,
  // damit ein alter Stand nie wie ein aktueller aussieht.
  if (/^(api3\.geo\.admin\.ch|api\.open-meteo\.com|aws\.slf\.ch)$/.test(url.host)) {
    e.respondWith(fetch(req).then((r) => {
      if (r.ok && url.host === 'api3.geo.admin.ch') {
        const cl = r.clone(); caches.open(GEO).then((c) => c.put(req, cl)).catch(() => {});
        if (Date.now() - lastGeoTrim > 60000) { lastGeoTrim = Date.now(); e.waitUntil(trim(GEO, 400).catch(() => {})); }
      }
      return r;
    }).catch(async () => (await caches.match(req)) || Response.error()));
  }
});

// Meldung während der Aufnahme: Antippen holt die App nach vorne
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow('./')))); });
