/* Fotos wie bei Maps: Männchen antippen (oder auf die Karte ziehen), Ort antippen, Bilder ansehen.
   Alle Quellen sind offiziell und frei nutzbar, Urheber und Lizenz werden immer angezeigt:
   - Panoramax: freie Strassen- und 360°-Fotos (blaue Linien)
   - Wikimedia Commons: Fotos von Leuten, 360°-Panoramen und Drohnenbilder (Punkte)
   - Mapillary: Strassenbilder, nur mit eigenem Zugangsschlüssel (grüne Linien)
   - Google Street View: in der App nur mit eigenem Google-Schlüssel (offizielle Maps Embed API),
     sonst als Link zu Google Maps. Bilder von Google werden nie kopiert. */
(function () {
  'use strict';
  const AP = window.AP;
  const PMX = 'https://api.panoramax.xyz/api';
  const CMS = 'https://commons.wikimedia.org/w/api.php';
  const MLY = 'https://graph.mapillary.com';
  const S = (AP.street = { on: false, cur: null, list: [] });
  const SRC = 'pmx', L_SEQ = 'pmx-seq', L_PIC = 'pmx-pic';
  const C_SRC = 'cmx', L_CSP = 'cmx-sp', L_CPT = 'cmx-pt';
  const M_SRC = 'mly', L_MSEQ = 'mly-seq', L_MIMG = 'mly-img';
  const COL = (S.COL = { street: '#1E88E5', 360: '#8E24AA', drone: '#00897B', foto: '#FB8C00', wide: '#F4511E', mly: '#05CB63' });
  const LABEL = { street: 'Strasse', 360: '360°', drone: 'Drohne', foto: 'Foto', wide: 'Panorama', google: 'Google' };
  S.gKey = () => String(AP.store.get('gKey', '') || '').trim();
  S.mKey = () => String(AP.store.get('mlyKey', '') || '').trim();
  const gmaps = (ll, h) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll[1].toFixed(6)},${ll[0].toFixed(6)}${Number.isFinite(h) ? '&heading=' + Math.round(h) : ''}`;
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const fmtD = (d) => (d < 950 ? Math.max(10, Math.round(d / 10) * 10) + ' m' : AP.fmtKm(d / 1000));
  const byScore = (a, b) => a.sc - b.sc;
  // Reihenfolge: Nähe, besondere Bildarten, und Qualität (Wikipedia-Titelbild, ausgezeichnete Bilder, grosse Auflösung)
  const score = (x) => (x.sc = (x.d + 150) * ({ 360: 0.35, drone: 0.5, street: 0.7, wide: 0.8 }[x.kind] || 1) * (x.wp ? 0.22 : 1) * (x.qi ? 0.45 : 1) * (x.w >= 3000 ? 0.8 : x.w && x.w < 1200 ? 1.7 : 1));
  // HTML von Commons (Urheber) sicher zu Text machen: DOMParser führt nichts aus und lädt nichts
  const txt = (h) => { try { return (new DOMParser().parseFromString(String(h || ''), 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90); } catch { return ''; } };
  // Urheber aus dem Commons-Feld «Artist»: Vorlagen, Tabellen und Upload-Hinweise entfernen, nur den Namen behalten
  const JUNK_TXT = [/this file was uploaded with[^.]*\.?/gi, /note:\s*this image is a panorama[^.]*\.?/gi, /\b(File|Datei):\S+/gi, /\(?\b(talk|diskussion|contribs?|beiträge)\b\)?/gi, /\bUser:/gi, /\bown work\b/gi, /\beigenes werk\b/gi, /\bunknown author\b|\bunbekannt\b/gi, /\bphoto(graph)?\s+(by|von)\s+/gi, /\bfoto:\s*/gi, /\bby\s+/i];
  S.artist = (h) => {
    let s = String(h || '');
    if (!s) return '';
    try {
      const doc = new DOMParser().parseFromString(s, 'text/html');
      doc.querySelectorAll('table, div, style, script, sup, .plainlinks, .noprint, .mw-collapsible, .licensetpl, .metadata, .fileinfotpl, .error').forEach((n) => n.remove());
      s = doc.body.textContent || '';
    } catch { s = s.replace(/<[^>]+>/g, ' '); }
    s = s.replace(/\s+/g, ' ').trim();
    const assumed = /no machine-readable author provided\.?\s*(.+?)\s+(assumed|vermutet)/i.exec(s);
    if (assumed) s = assumed[1];
    else s = s.replace(/no machine-readable author provided\.?/gi, '');
    for (const rx of JUNK_TXT) s = s.replace(rx, ' ');
    s = s.replace(/https?:\/\/\S+/g, ' ').replace(/[|•·]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:.\-–]+|[\s,;:\-–]+$/g, '').trim();
    if (s.length > 60) s = s.slice(0, 60).replace(/\s+\S*$/, '') + ' …';
    return /[a-zà-ÿ]/i.test(s) ? s : '';
  };
  // Aufnahmedatum robust lesen: ISO (2014-07-23 / 2014:07:23), Schweizer Format (23.7.2014), sonst nur das Jahr
  const MON = { jan: 1, januar: 1, january: 1, janvier: 1, gennaio: 1, feb: 2, februar: 2, february: 2, fevrier: 2, 'février': 2, febbraio: 2, mar: 3, 'märz': 3, maerz: 3, march: 3, mars: 3, marzo: 3, apr: 4, april: 4, avril: 4, aprile: 4, may: 5, mai: 5, maggio: 5, jun: 6, juni: 6, june: 6, juin: 6, giugno: 6, jul: 7, juli: 7, july: 7, juillet: 7, luglio: 7, aug: 8, august: 8, 'août': 8, aout: 8, agosto: 8, sep: 9, sept: 9, september: 9, septembre: 9, settembre: 9, oct: 10, okt: 10, oktober: 10, october: 10, octobre: 10, ottobre: 10, nov: 11, november: 11, novembre: 11, dec: 12, dez: 12, dezember: 12, december: 12, 'décembre': 12, decembre: 12, dicembre: 12 };
  S.photoDate = (h) => {
    const dt = /datetime="(\d{4}-\d{2}-\d{2})/.exec(String(h || ''));
    const s = dt ? dt[1] : txt(h);
    let m = /(\d{4})[-:.\/](\d{1,2})[-:.\/](\d{1,2})/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return `${+m[3]}.${+m[2]}.${m[1]}`;
    m = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\b/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12) return `${+m[1]}.${+m[2]}.${m[3]}`;
    // «3 August 2018», «3. August 2018», «August 3, 2018»
    m = /\b(\d{1,2})\.?\s+([a-zà-ÿ]{3,9})\.?\s+(\d{4})\b/i.exec(s);
    if (m && MON[m[2].toLowerCase()] && +m[1] <= 31) return `${+m[1]}.${MON[m[2].toLowerCase()]}.${m[3]}`;
    m = /\b([a-zà-ÿ]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(s);
    if (m && MON[m[1].toLowerCase()] && +m[2] <= 31) return `${+m[2]}.${MON[m[1].toLowerCase()]}.${m[3]}`;
    m = /\b(1[89]\d{2}|20\d{2})\b/.exec(s);
    return m ? m[1] : '';
  };

  // ---------- Was für ein Bild ist es? ----------
  const RX360 = /(^|[\s_(:-])360(°|[\s_.-]|$)|\bspherical|\bsph[äe]risch|equirect|photo ?sphere|pano360|kugelpanorama|vollpanorama/i;
  const RXDRONE = /(^|[^a-z])(drones?|drohnen?|dji|mavic|uav|quadcopter|multicopter)(?![a-z])|\bphantom ?\d|\baerial (photo|view|image|shot|panoram|picture|footage)|\bluftaufnahme|\bluftbild|\bvogelperspektive|\bfrom the air\b/i;
  const RXOLD = /swisstopo|\.tiff?$|ETH-BIB|LBS[ _]/i; // alte Luftbild-Scans sind keine Drohnenbilder
  // Dateinamen lesbar machen: Wikidata-IDs (Q12345) und Kamera-Nummern (IMG_1234, DSC01234, Hex-Ketten) weg
  const cleanName = (n) => { const x = String(n || '').replace(/\(?\bQ\d{2,}\b\)?/g, '').replace(/\b(IMG|DSC|DSCN|DJI|PXL|GOPR|MVIMG|P)[ _-]?\d{3,}[\w-]*/gi, '').replace(/\b[0-9a-f]{12,}\b/gi, '').replace(/\b\d{8}[ _-]?\d{4,6}\b/g, '').replace(/\s{2,}/g, ' ').replace(/^[\s,.;:_-]+|[\s,.;:_-]+$/g, '').trim(); return x.length >= 3 ? x : ''; };
  S.cleanName = cleanName;
  const RXNOIMG = /\.(svg|pdf|ogg|oga|ogv|webm|mp3|wav|flac|midi?|djvu|stl|gif|tab|map|json)$/i;
  // keine Satellitenfotos aus dem All, Karten, Wappen, Logos, Pläne usw.
  const RXJUNK = /\b(ISS\d{2,3}|STS-?\d{2,3}|view of earth|landsat|sentinel-?\d|astronaut|satellite image|karte|landkarte|map of|location map|location_map|locator map|lagekarte|positionskarte|situationsplan|topographic map|relief map|carte|wappen|coat of arms|blason|logo|unsplash|icon|symbolbild|stock photo|diagram|diagramm|grundriss|floor plan|fahrplan|briefmarke|stamp|signatur|signature|plakat|poster|screenshot|scan of|postkarte|postcard|zeitung|newspaper)\b/i;
  const RXQI = /quality images|featured pictures|valued images|pictures of the day|exzellente bilder|wiki loves earth \d{4} winners/i;
  function kindOf(title, cats, w, h) {
    const t = title + ' ' + (cats || '');
    const ar = w && h ? w / h : 0;
    if (ar && Math.abs(ar - 2) < 0.03 && (RX360.test(t) || w >= 4000)) return '360';
    if (!ar && RX360.test(title)) return '360';
    if (RXDRONE.test(t) && !RXOLD.test(title)) return 'drone';
    if (ar > 2.3) return 'wide';
    return 'foto';
  }

  // ---------- Wikimedia Commons ----------
  const cq = (p) => CMS + '?' + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...p }).toString();
  const II = { prop: 'imageinfo|coordinates', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName|DateTimeOriginal|Categories', colimit: 'max' };
  const pages = (d) => { const p = d?.query?.pages; return Array.isArray(p) ? p : p ? Object.values(p) : []; };
  const cms = new Map(); // pageid -> Bild
  function cItem(p, ll0, wp) {
    if (!Array.isArray(ll0)) ll0 = null; // auch über .map() aufgerufen (dann Index und Liste)
    if (typeof wp !== 'string') wp = null;
    const ii = p?.imageinfo?.[0], c = p?.coordinates?.[0] || (ll0 && { lon: ll0[0], lat: ll0[1] });
    const tN = String(p.title || '').replace(/_/g, ' ');
    if (!ii || !c || !ii.thumburl || RXNOIMG.test(tN) || RXJUNK.test(tN) || (ii.mime && !/^image\/(jpeg|png|webp|tiff)/.test(ii.mime))) return null;
    if (ii.width && ii.height && (ii.width < 640 || ii.height < 400)) return null;
    const em = ii.extmetadata || {};
    if (RXJUNK.test(em.Categories?.value || '') && !wp) return null;
    // Unsplash-Importe sind meist Symbolbilder ohne Ortsbezug
    if (/unsplash/i.test((em.Categories?.value || '') + ' ' + (em.Artist?.value || ''))) return null;
    const it = {
      src: 'cm', id: p.pageid, ll: [c.lon, c.lat], kind: kindOf(p.title, em.Categories?.value, ii.width, ii.height),
      qi: RXQI.test(em.Categories?.value || ''), wp: wp || cms.get(p.pageid)?.wp || null,
      name: cleanName(p.title.replace(/^(File|Datei):/i, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ')),
      w: ii.width, h: ii.height, url: ii.url, th: ii.thumburl, page: ii.descriptionurl,
      who: S.artist(em.Artist?.value), lic: txt(em.LicenseShortName?.value), date: S.photoDate(em.DateTimeOriginal?.value)
    };
    it.thumb = size(it, 250);
    cms.set(it.id, it);
    return it;
  }
  // Wikimedia liefert Vorschaubilder in festen Breiten (250, 500, 960, 1280, 1920, 3840)
  function size(it, want) {
    if (!it.w || it.w <= want) return /\.(jpe?g|png|webp)$/i.test((it.url || '').split('?')[0]) ? it.url : it.th;
    return it.th.replace(/(\d+)px-(?!.*\d+px-)/, want + 'px-');
  }
  async function cNear(ll, r = 2500, n = 40) {
    const d = await AP.fetchJSON(cq({ generator: 'geosearch', ggscoord: `${ll[1].toFixed(4)}|${ll[0].toFixed(4)}`, ggsradius: String(Math.min(10000, Math.round(r))), ggslimit: String(n), ggsnamespace: '6', ...II }), { ttl: 36e5, timeout: 12000 }).catch(() => null);
    return pages(d).map(cItem).filter(Boolean);
  }
  async function cById(id) {
    if (cms.get(id)?.url) return cms.get(id);
    const d = await AP.fetchJSON(cq({ pageids: String(id), ...II }), { ttl: 864e5, timeout: 12000 });
    return pages(d).map(cItem).filter(Boolean)[0] || null;
  }
  // Titelbilder der Wikipedia-Artikel in der Nähe (Gipfel, Seen, Hütten, Dörfer): meist die besten Bilder eines Orts
  const WPS = ['de', 'fr', 'it', 'en'];
  const wcells = new Map();
  function wNear(ll, r = 8000) {
    const k = (Math.round(ll[0] * 40) / 40) + ':' + (Math.round(ll[1] * 40) / 40) + ':' + r;
    if (wcells.has(k)) return wcells.get(k);
    const lang = ll[0] < 7.2 && ll[1] < 47 ? 'fr' : ll[1] < 46.45 && ll[0] > 8.4 && ll[0] < 9.3 ? 'it' : 'de';
    const p = (async () => {
      const u = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'geosearch', ggscoord: `${ll[1].toFixed(4)}|${ll[0].toFixed(4)}`, ggsradius: String(Math.min(10000, r)), ggslimit: '40', prop: 'pageimages|coordinates', piprop: 'name', pilicense: 'free' });
      const d = await AP.fetchJSON(u, { ttl: 864e5, timeout: 12000 }).catch(() => null);
      const arts = pages(d).filter((a) => a.pageimage && a.coordinates?.[0] && !RXNOIMG.test(a.pageimage) && !RXJUNK.test(a.pageimage.replace(/_/g, ' ')));
      if (!arts.length) return [];
      const byFile = new Map(arts.map((a) => ['File:' + a.pageimage.replace(/_/g, ' '), a]));
      const out = [];
      const names = [...byFile.keys()];
      for (let i = 0; i < names.length; i += 25) {
        const cd = await AP.fetchJSON(cq({ titles: names.slice(i, i + 25).join('|'), ...II }), { ttl: 864e5, timeout: 12000 }).catch(() => null);
        pages(cd).forEach((pg) => {
          const a = byFile.get(pg.title?.replace(/_/g, ' '));
          if (!a) return;
          // Ort des Artikels zählt (das Bild zeigt diesen Ort), nicht der Standort der Kamera
          const it = cItem({ ...pg, coordinates: null }, [a.coordinates[0].lon, a.coordinates[0].lat], a.title);
          if (it) { it.wp = a.title; it.wpLang = lang; out.push(it); }
        });
      }
      addPts(out);
      return out;
    })();
    wcells.set(k, p);
    return p;
  }
  S.wNear = wNear;

  // 360°-Panoramen und Drohnenbilder rund um einen Ort (Raster ~12 km, einmal pro Tag)
  const cells = new Map();
  function cSpecial(ll) {
    const cx = Math.round(ll[0] * 8) / 8, cy = Math.round(ll[1] * 8) / 8, k = cx + ':' + cy;
    if (cells.has(k)) return cells.get(k);
    const q = (s) => AP.fetchJSON(cq({ generator: 'search', gsrnamespace: '6', gsrlimit: '50', gsrsearch: `nearcoord:12km,${cy},${cx} ${s}`, ...II }), { ttl: 864e5, timeout: 15000 })
      .then((d) => pages(d).map(cItem).filter(Boolean)).catch(() => []);
    const p = Promise.all([q('360° OR spherical OR equirectangular OR photosphere OR Kugelpanorama'), q('DJI OR drone OR Drohne OR Luftaufnahme OR Mavic OR aerial')])
      .then(([a, b]) => { const m = new Map(); [...a, ...b].forEach((x) => m.set(x.id, x)); const out = [...m.values()]; addPts(out); return out; });
    cells.set(k, p);
    return p;
  }

  // ---------- Mapillary (nur mit eigenem Schlüssel) ----------
  const MF = 'id,is_pano,thumb_256_url,thumb_1024_url,thumb_2048_url,captured_at,creator,computed_geometry,geometry,compass_angle,computed_compass_angle';
  function mItem(x) {
    const g = x?.computed_geometry || x?.geometry; if (!g?.coordinates) return null;
    return { src: 'mly', id: String(x.id), ll: g.coordinates, kind: x.is_pano ? '360' : 'street', pano: !!x.is_pano, thumb: x.thumb_256_url, sd: x.is_pano ? (x.thumb_2048_url || x.thumb_1024_url) : (x.thumb_1024_url || x.thumb_2048_url), who: x.creator?.username || '', date: x.captured_at, dir: x.computed_compass_angle ?? x.compass_angle };
  }
  async function mNear(ll) {
    const k = S.mKey(); if (!k) return [];
    const r = 0.0025, b = [ll[0] - r, ll[1] - r * 0.7, ll[0] + r, ll[1] + r * 0.7].map((x) => x.toFixed(5)).join(',');
    const d = await AP.fetchJSON(`${MLY}/images?access_token=${encodeURIComponent(k)}&fields=${MF}&bbox=${b}&limit=40`, { ttl: 6e5, timeout: 12000 }).catch(() => null);
    return (d?.data || []).map(mItem).filter(Boolean).sort((a, c) => AP.dist(ll, a.ll) - AP.dist(ll, c.ll)).slice(0, 4);
  }
  async function mById(id) {
    const d = await AP.fetchJSON(`${MLY}/${encodeURIComponent(id)}?access_token=${encodeURIComponent(S.mKey())}&fields=${MF}`, { ttl: 6e5, timeout: 12000 });
    return mItem(d);
  }

  // ---------- Panoramax ----------
  const pItem = (f) => ({ src: 'pmx', id: f.id, ll: f.geometry.coordinates, kind: 'street', f, thumb: f.assets?.thumb?.href, date: f.properties?.datetimetz || f.properties?.datetime });
  async function nearest(ll) {
    for (const r of [0.0012, 0.004, 0.012]) {
      const b = `${ll[0] - r},${ll[1] - r * 0.7},${ll[0] + r},${ll[1] + r * 0.7}`;
      const d = await AP.fetchJSON(`${PMX}/search?bbox=${b}&limit=60`, { ttl: 6e5, timeout: 12000 }).catch(() => null);
      const f = (d?.features || []).map((x) => ({ x, d: AP.dist(ll, x.geometry.coordinates) })).sort((a, c) => a.d - c.d)[0];
      if (f) return f.x;
    }
    return null;
  }
  const pById = async (id) => (await AP.fetchJSON(`${PMX}/search?ids=${encodeURIComponent(id)}`, { ttl: 6e5, timeout: 12000 }))?.features?.[0] || null;

  // ---------- Karte: Linien und Punkte, wo es Bilder gibt ----------
  const pts = new Map(); // Commons-Punkte auf der Karte
  function addPts(arr) {
    let n = 0;
    arr.forEach((x) => { const o = pts.get(x.id); if (!o || (x.url && o.kind !== x.kind)) { pts.set(x.id, { ll: x.ll, kind: x.kind }); n++; } });
    if (!n) return;
    while (pts.size > 5000) pts.delete(pts.keys().next().value);
    const s = AP.map.gl?.getSource?.(C_SRC);
    if (s) s.setData(ptsFc());
  }
  const ptsFc = () => fc([...pts].map(([id, p]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p.ll }, properties: { id, k: p.kind } })));
  const SP = ['in', ['get', 'k'], ['literal', ['360', 'drone']]];
  function addLayers() {
    const g = AP.map.gl;
    if (AP.map.noGL || !g?.getStyle?.() || g.getSource(SRC)) return;
    g.addSource(SRC, { type: 'vector', tiles: [PMX + '/map/{z}/{x}/{y}.mvt'], minzoom: 0, maxzoom: 15, attribution: '<a href="https://panoramax.fr" target="_blank" rel="noopener">Panoramax</a>' });
    g.addLayer({ id: L_SEQ, type: 'line', source: SRC, 'source-layer': 'sequences', minzoom: 6.5, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
      paint: { 'line-color': ['match', ['get', 'type'], 'equirectangular', '#1565C0', COL.street], 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.5, 12, 3, 16, 6], 'line-opacity': 0.85 } });
    g.addLayer({ id: L_PIC, type: 'circle', source: SRC, 'source-layer': 'pictures', minzoom: 15.5, layout: { visibility: 'none' },
      paint: { 'circle-color': COL.street, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 4, 19, 8], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    g.addSource(C_SRC, { type: 'geojson', data: ptsFc(), attribution: '<a href="https://commons.wikimedia.org" target="_blank" rel="noopener">Wikimedia Commons</a>' });
    g.addLayer({ id: L_CPT, type: 'circle', source: C_SRC, minzoom: 11.5, filter: ['!', SP], layout: { visibility: 'none' },
      paint: { 'circle-color': ['match', ['get', 'k'], 'wide', COL.wide, COL.foto], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 16, 6], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2, 'circle-opacity': 0.92 } });
    g.addLayer({ id: L_CSP, type: 'circle', source: C_SRC, minzoom: 7.5, filter: SP, layout: { visibility: 'none' },
      paint: { 'circle-color': ['match', ['get', 'k'], '360', COL[360], COL.drone], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4.5, 14, 8], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    addMly();
    vis();
  }
  function addMly() {
    const g = AP.map.gl, k = S.mKey();
    if (AP.map.noGL || !g?.getStyle?.()) return;
    if (!k) { [L_MIMG, L_MSEQ].forEach((l) => g.getLayer(l) && g.removeLayer(l)); if (g.getSource(M_SRC)) g.removeSource(M_SRC); return; }
    if (g.getSource(M_SRC)) return;
    g.addSource(M_SRC, { type: 'vector', tiles: [`https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}?access_token=${encodeURIComponent(k)}`], minzoom: 6, maxzoom: 14, attribution: '<a href="https://www.mapillary.com" target="_blank" rel="noopener">Mapillary</a>' });
    const before = g.getLayer(L_SEQ) ? L_SEQ : undefined;
    g.addLayer({ id: L_MSEQ, type: 'line', source: M_SRC, 'source-layer': 'sequence', minzoom: 6, layout: { 'line-cap': 'round', visibility: 'none' },
      paint: { 'line-color': COL.mly, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1, 12, 2.5, 16, 5], 'line-opacity': 0.75 } }, before);
    g.addLayer({ id: L_MIMG, type: 'circle', source: M_SRC, 'source-layer': 'image', minzoom: 15.5, layout: { visibility: 'none' },
      paint: { 'circle-color': COL.mly, 'circle-radius': 4, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } }, before);
    vis();
  }
  function vis() {
    const g = AP.map.gl;
    if (AP.map.noGL || !g?.getLayer?.(L_SEQ)) return;
    [L_SEQ, L_PIC, L_CPT, L_CSP, L_MSEQ, L_MIMG].forEach((l) => g.getLayer(l) && g.setLayoutProperty(l, 'visibility', S.on ? 'visible' : 'none'));
  }
  // Fotos im sichtbaren Kartenausschnitt nachladen
  let viewT = 0;
  async function cView() {
    const g = AP.map.gl; if (!S.on || AP.map.noGL || !g) return;
    const z = g.getZoom(), c = g.getCenter(), ll = [c.lng, c.lat];
    if (z >= 7.5) cSpecial(ll);
    if (z < 11.5) return;
    const b = g.getBounds(), r = Math.max(200, Math.min(10000, AP.dist(ll, [b.getEast(), b.getNorth()])));
    const d = await AP.fetchJSON(cq({ list: 'geosearch', gscoord: `${ll[1].toFixed(3)}|${ll[0].toFixed(3)}`, gsradius: String(Math.round(r)), gslimit: '500', gsnamespace: '6' }), { ttl: 36e5, timeout: 12000 }).catch(() => null);
    addPts((d?.query?.geosearch || []).filter((x) => !RXNOIMG.test(x.title)).map((x) => ({ id: x.pageid, ll: [x.lon, x.lat], kind: kindOf(x.title, '', 0, 0) })));
  }

  // ---------- Modus ein/aus ----------
  S.toggle = (on = !S.on) => {
    S.on = on;
    AP.$('#btnStreet')?.classList.toggle('on', on);
    AP.$('#btnStreet')?.setAttribute('aria-pressed', String(!!on));
    setTimeout(() => AP.emit('street', on), 0);
    document.body.classList.toggle('street-mode', on);
    vis();
    const bar = AP.$('#streetBar');
    if (on) {
      const dot = (k, t) => `<span><i style="background:${COL[k]}"></i>${t}</span>`;
      bar.innerHTML = `<span class="sv-man">${MAN}</span><div class="grow"><b>Fotos und 360°</b><small>Tippe auf einen Punkt oder irgendwo auf die Karte.</small>
        <div class="sv-leg">${dot('street', 'Strasse')}${dot(360, '360°')}${dot('drone', 'Drohne')}${dot('foto', 'Fotos')}${S.mKey() ? dot('mly', 'Mapillary') : ''}</div></div>
        <button class="map-btn sm" id="svBarSet" aria-label="Google- und Mapillary-Schlüssel einstellen" title="Google und Mapillary">${AP.ic('lock', 17)}</button>
        <button class="map-btn sm" id="svBarX" aria-label="Fotos und 360° schliessen">${AP.ic('close', 18)}</button>`;
      bar.classList.remove('hidden');
      AP.$('#svBarX').onclick = () => S.toggle(false);
      AP.$('#svBarSet').onclick = () => S.settings(() => S.on && S.toggle(true));
      if (AP.panel?.get?.() !== 'peek') AP.panel?.set?.('peek');
      const g = AP.map.gl; if (g?.getZoom?.() < 12.5) g.easeTo({ zoom: 13.5, duration: 700 });
      setTimeout(() => { cView(); cThumbs(); }, 800);
    } else { bar.classList.add('hidden'); tmTok++; clearThumbs(); }
  };

  // ---------- Ort antippen: alle Bilder in der Nähe sammeln ----------
  S.gather = async (ll, first) => {
    const [p, cn, cs, ml] = await Promise.all([
      nearest(ll).then((f) => (f ? [pItem(f)] : [])).catch(() => []),
      cNear(ll, 2500), cSpecial(ll), mNear(ll).catch(() => [])
    ]);
    const all = [...p, ...ml, ...cn, ...cs.filter((x) => x.kind === '360' || x.kind === 'drone')];
    all.forEach((x) => { x.d = AP.dist(ll, x.ll); score(x); });
    const list = [], seen = new Set();
    const add = (x) => { if (!x) return; const k = x.src + ':' + x.id; if (!seen.has(k)) { seen.add(k); list.push(x); } };
    if (first) add(first);
    const street = all.filter((x) => x.src !== 'cm' && x.d < 80).sort((a, b) => a.d - b.d)[0];
    if (street) add(street);
    if (S.gKey()) add({ src: 'g', id: 'g', ll, kind: 'google', d: 0 });
    all.filter((x) => x.d < 12000).sort(byScore).slice(0, 48).forEach(add);
    return list;
  };
  S.at = async (ll, pt) => {
    let first = null;
    const g = AP.map.gl;
    if (pt && g && !AP.map.noGL) {
      const L = [L_CSP, L_CPT, L_PIC, L_MIMG].filter((l) => g.getLayer(l));
      const fs = g.queryRenderedFeatures([[pt.x - 14, pt.y - 14], [pt.x + 14, pt.y + 14]], { layers: L });
      const f = fs.map((x) => { const q = g.project(x.geometry.coordinates); return { x, d: Math.hypot(q.x - pt.x, q.y - pt.y) }; }).sort((a, b) => a.d - b.d)[0]?.x;
      if (f) {
        const id = f.properties.id, src = f.layer.id === L_PIC ? 'pmx' : f.layer.id === L_MIMG ? 'mly' : 'cm';
        first = Object.assign(src === 'cm' && cms.get(+id) ? cms.get(+id) : { src, id: src === 'cm' ? +id : String(id), kind: f.properties.k || (src === 'cm' ? 'foto' : 'street'), stub: true }, { ll: f.geometry.coordinates, d: 0 });
        ll = f.geometry.coordinates;
      }
    }
    AP.toast('Suche Fotos …', 1500);
    const list = await S.gather(ll, first);
    if (!list.length) {
      AP.modal(`<h2 style="margin:0 0 6px">Hier gibt es noch keine Fotos</h2><p class="muted" style="margin:0 0 14px">Freie Strassenbilder und Fotos gibt es vor allem in Orten, an Strassen und an bekannten Aussichtspunkten. Die Linien und Punkte zeigen, wo es welche gibt.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn primary" href="${gmaps(ll)}" target="_blank" rel="noopener">${AP.ic('external', 18)} In Google Maps ansehen</a><button class="btn ghost" data-close>OK</button></div>
        <p class="muted" style="font-size:12px;margin:12px 0 0">Mit einem eigenen Google-Schlüssel zeigt die App Street View direkt an. <button class="linkbtn" id="svNoSet">${AP.ic('lock', 13)} Schlüssel eintragen</button></p>`, (c, close) => {
        AP.$('#svNoSet', c).onclick = () => { close(); S.settings(); };
      });
      return;
    }
    S.openList(list, 0);
  };

  // ---------- Betrachter ----------
  let viewer = null, marker = null;
  const MAN = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="4.6" r="2.9" fill="#F9A825" stroke="#8D5A00" stroke-width="1"/><path d="M8.2 9.2c0-1 .8-1.8 1.8-1.8h4c1 0 1.8.8 1.8 1.8v5.2h-1.7V22h-1.9v-6.2h-.4V22H9.9v-7.6H8.2z" fill="#F9A825" stroke="#8D5A00" stroke-width="1" stroke-linejoin="round"/></svg>';
  S.MAN = MAN;

  function ensureViewer() {
    if (viewer) return viewer;
    const el = document.createElement('div');
    el.className = 'sv hidden'; el.id = 'sv';
    el.innerHTML = `<canvas class="sv-gl"></canvas><img class="sv-img hidden" alt="Foto"><div class="sv-pan hidden"><img alt="Panorama"></div><div class="sv-msg hidden" id="svMsg"></div>
      <div class="sv-top"><button class="sv-btn" id="svClose" aria-label="Zurück zur Karte">${AP.ic('back', 20)}</button><div class="sv-info grow" id="svInfo"></div><a class="sv-btn" id="svG" target="_blank" rel="noopener" title="Google Street View">G</a></div>
      <div class="sv-load" id="svLoad"><span class="dots"><i></i><i></i><i></i></span></div>
      <div class="sv-nav"><button class="sv-btn big" id="svPrev" aria-label="Zurück">${AP.ic('back', 22)}</button><span class="sv-hint" id="svHint"></span><button class="sv-btn big" id="svNext" aria-label="Weiter">${AP.ic('next', 22)}</button></div>
      <div class="sv-strip" id="svStrip"></div>`;
    document.body.appendChild(el);
    viewer = { el, canvas: AP.$('.sv-gl', el), img: AP.$('.sv-img', el), pan: AP.$('.sv-pan', el), yaw: 0, pitch: 0, fov: 1.35, pano: false };
    viewer.panImg = AP.$('img', viewer.pan);
    AP.$('#svClose', el).onclick = () => S.close();
    AP.$('#svPrev', el).onclick = () => step('prev');
    AP.$('#svNext', el).onclick = () => step('next');
    AP.$('#svG', el).addEventListener('click', (e) => {
      if (!S.gKey() || !S.cur) return; // ohne Schlüssel: Link zu Google Maps
      e.preventDefault();
      const ll = S.cur.ll; let g = S.list.find((x) => x.src === 'g');
      if (!g || AP.dist(g.ll, ll) > 30) { g = { src: 'g', id: 'g' + Date.now(), ll, kind: 'google', d: 0 }; S.list.unshift(g); renderStrip(); }
      show(g);
    });
    AP.$('#svStrip', el).addEventListener('click', (e) => { const b = e.target.closest('.sv-th'); if (b) { S._keepView = false; show(S.list[+b.dataset.i]); } });
    document.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.key === 'Escape') S.close();
      if (e.key === 'ArrowRight' && e.shiftKey) step('next');
      if (e.key === 'ArrowLeft' && e.shiftKey) step('prev');
    });
    // Breite Panoramen mit der Maus ziehen (am Handy wischt man einfach)
    let pd = null;
    viewer.pan.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { pd = { x: e.clientX, s: viewer.pan.scrollLeft }; viewer.pan.setPointerCapture(e.pointerId); } });
    viewer.pan.addEventListener('pointermove', (e) => { if (pd) viewer.pan.scrollLeft = pd.s - (e.clientX - pd.x); });
    viewer.pan.addEventListener('pointerup', () => (pd = null));
    initGL(viewer);
    return viewer;
  }

  // Kleiner 360°-Betrachter (WebGL, ein Dreieck über den ganzen Schirm)
  function initGL(v) {
    const gl = v.canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) return;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision highp float;varying vec2 v;uniform sampler2D t;uniform float yaw,pitch,fov,asp;
      void main(){float f=tan(fov*.5);vec3 d=normalize(vec3(v.x*f*asp,v.y*f,-1.));
      float cp=cos(pitch),sp=sin(pitch);d=vec3(d.x,d.y*cp-d.z*sp,d.y*sp+d.z*cp);
      float cy=cos(yaw),sy=sin(yaw);d=vec3(d.x*cy-d.z*sy,d.y,d.x*sy+d.z*cy);
      float lon=atan(d.x,-d.z);float lat=asin(clamp(d.y,-1.,1.));
      gl_FragColor=texture2D(t,vec2(fract(lon/6.2831853+.5),.5-lat/3.1415927));}`));
    gl.linkProgram(pr); gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([k, x]) => gl.texParameteri(gl.TEXTURE_2D, k, x));
    v.gl = gl; v.u = ['yaw', 'pitch', 'fov', 'asp'].reduce((o, k) => ((o[k] = gl.getUniformLocation(pr, k)), o), {});
    v.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    let raf = 0;
    v.draw = () => { if (raf) return; raf = requestAnimationFrame(() => {
      raf = 0;
      const c = v.canvas, dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform1f(v.u.yaw, v.yaw); gl.uniform1f(v.u.pitch, v.pitch); gl.uniform1f(v.u.fov, v.fov); gl.uniform1f(v.u.asp, w / Math.max(1, h));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      dirMarker();
    }); };
    // Ziehen = umschauen, zwei Finger / Mausrad = zoomen
    const pts = new Map(); let pinch0 = 0, fov0 = 0;
    v.canvas.addEventListener('pointerdown', (e) => { v.canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); fov0 = v.fov; } });
    v.canvas.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 2) { pts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) { v.fov = Math.min(1.9, Math.max(0.45, fov0 * pinch0 / d)); v.draw(); } return; }
      const k = v.fov / v.canvas.clientHeight;
      v.yaw -= (e.clientX - p[0]) * k; v.pitch = Math.max(-1.45, Math.min(1.45, v.pitch + (e.clientY - p[1]) * k));
      pts.set(e.pointerId, [e.clientX, e.clientY]); v.draw();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; };
    v.canvas.addEventListener('pointerup', up); v.canvas.addEventListener('pointercancel', up);
    v.canvas.addEventListener('wheel', (e) => { e.preventDefault(); v.fov = Math.min(1.9, Math.max(0.45, v.fov * (1 + Math.sign(e.deltaY) * 0.08))); v.draw(); }, { passive: false });
    window.addEventListener('resize', () => v.pano && v.draw());
  }

  function loadImg(url, cors) {
    return new Promise((res, rej) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.onload = () => res(i); i.onerror = rej; i.src = url; });
  }
  const $v = (s) => AP.$(s, viewer.el);
  const load = (on) => $v('#svLoad').classList.toggle('hidden', !on);
  const hint = (t) => ($v('#svHint').textContent = t || '');
  // Anzeige-Art: pano (360° WebGL), img (normales Foto), pan (breites Panorama), frame (Google), msg (Hinweis)
  function mode(m) {
    const v = viewer;
    v.pano = m === 'pano';
    v.canvas.classList.toggle('hidden', m !== 'pano');
    v.img.classList.toggle('hidden', m !== 'img');
    v.pan.classList.toggle('hidden', m !== 'pan');
    $v('#svMsg').classList.toggle('hidden', m !== 'msg');
    v.el.classList.toggle('m-frame', m === 'frame');
    if (m !== 'frame' && v.frame) { v.frame.remove(); v.frame = null; }
  }
  function msg(html) { $v('#svMsg').innerHTML = html; mode('msg'); load(false); }

  function dirMarker() {
    const it = S.cur, el = marker?.getElement(); if (!it || !el) return;
    const base = it.src === 'pmx' ? it.f?.properties?.['view:azimuth'] : it.dir;
    el.classList.toggle('nodir', !Number.isFinite(base));
    if (Number.isFinite(base)) el.style.setProperty('--dir', (base + (viewer?.pano ? (viewer.yaw * 180) / Math.PI : 0)) + 'deg');
  }
  function placeMarker(it, zoom) {
    if (!marker) { const m = document.createElement('div'); m.className = 'sv-mk'; m.innerHTML = '<i></i>'; marker = AP.map.addHtmlMarker?.(m, it.ll); } else marker.setLngLat(it.ll);
    if (!AP.map.noGL && AP.map.gl) AP.map.gl.easeTo({ center: it.ll, zoom: Math.max(AP.map.gl.getZoom(), zoom), duration: 500 });
  }

  // Bild laden und passend zeigen. want: auto (360° erkennen), flat (nie 360°)
  async function pic(it, url, hd, want = 'auto') {
    const v = viewer;
    let img = null, cors = true;
    try { img = await loadImg(url, true); } catch { cors = false; try { img = await loadImg(url, false); } catch { img = null; } }
    if (S.cur !== it) return;
    if (!img) { msg(`<b>Dieses Bild ist gerade nicht erreichbar.</b>${AP.extA(it.page, `${AP.ic('external', 15)} Quelle öffnen`, 'btn sm ghost')}`); return; }
    const ar = img.naturalWidth / img.naturalHeight;
    const m = want === 'auto' && Math.abs(ar - 2) < 0.08 && v.gl && cors ? 'pano' : ar > 2.3 ? 'pan' : 'img';
    if (m === 'pano') {
      const gl = v.gl; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      if (!S._keepView) { v.yaw = 0; v.pitch = 0; v.fov = 1.35; }
      mode('pano'); v.draw();
      hint('Ziehen zum Umschauen');
      // Schärfer nachladen, wenn das Handy es kann
      if (hd && hd !== url && !AP.map.lowEnd) loadImg(hd, true).then((big) => { if (S.cur === it && v.pano && big.naturalWidth <= v.maxTex) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, big); v.draw(); } }).catch(() => {});
    } else if (m === 'pan') {
      v.panImg.style.height = '';
      v.panImg.onload = () => { const pi = v.panImg; pi.style.height = Math.round(Math.min(v.pan.clientHeight, pi.naturalHeight * 1.6)) + 'px'; v.pan.scrollLeft = (v.pan.scrollWidth - v.pan.clientWidth) / 2; };
      v.panImg.src = (hd && !AP.map.lowEnd) ? hd : url;
      mode('pan');
      hint('Wischen zum Umschauen');
    } else {
      v.img.src = url; mode('img');
    }
    load(false);
    dirMarker();
  }

  // Ein Bild aus der Liste zeigen
  async function show(it) {
    const v = ensureViewer();
    S.cur = it;
    v.el.classList.remove('hidden');
    document.body.classList.add('sv-open');
    load(true); hint('');
    AP.$$('.sv-th', v.el).forEach((b) => b.classList.toggle('on', S.list[+b.dataset.i] === it));
    AP.$('.sv-th.on', v.el)?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    const seq = it.src === 'pmx' && (it.f?.links || []).some((l) => l.rel === 'prev' || l.rel === 'next');
    v.el.classList.toggle('no-seq', !seq);
    const G = $v('#svG'); G.href = gmaps(it.ll, it.dir); G.classList.toggle('hidden', it.src === 'g');
    try {
      if (it.src === 'g') return showGoogle(it);
      if (it.stub) {
        const full = it.src === 'cm' ? await cById(it.id) : it.src === 'mly' ? await mById(it.id) : pItem(await pById(it.id));
        if (!full) throw new Error('weg');
        Object.assign(it, full, { stub: false, d: it.d, ll: full.ll });
        renderStrip();
        if (S.cur !== it) return;
        return show(it);
      }
      if (it.src === 'pmx') return showPmx(it);
      if (it.src === 'cm') return showCommons(it);
      if (it.src === 'mly') return showMly(it);
    } catch {
      if (S.cur === it) { $v('#svInfo').innerHTML = '<b>Foto</b>'; msg('<b>Dieses Bild ist gerade nicht erreichbar.</b><span>Bitte später nochmals versuchen.</span>'); }
    }
  }
  const dateDe = (d) => { if (typeof d === 'string' && /^\d{1,2}\.\d{1,2}\.\d{4}$|^\d{4}$/.test(d)) return d; const t = d ? new Date(typeof d === 'string' && /^\d{4}:\d\d:\d\d/.test(d) ? d.replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3') : d) : null; return t && !isNaN(t) ? t.toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };

  function showPmx(it) {
    const f = it.f, p = f.properties || {};
    const who = (f.providers || []).find((x) => (x.roles || []).includes('producer'))?.name || '';
    $v('#svInfo').innerHTML = `<b>${dateDe(p.datetimetz || p.datetime) || 'Strassenbild'}</b><small>${who ? 'Foto: ' + AP.esc(who) + ' · ' : ''}${AP.esc(p.license || 'CC')} · <a href="https://api.panoramax.xyz/#focus=pic&pic=${encodeURIComponent(f.id)}" target="_blank" rel="noopener">Panoramax</a></small>`;
    it.dir = p['view:azimuth'];
    $v('#svG').href = gmaps(it.ll, it.dir);
    const links = f.links || [];
    $v('#svPrev').disabled = !links.some((l) => l.rel === 'prev'); $v('#svNext').disabled = !links.some((l) => l.rel === 'next');
    placeMarker(it, 16);
    const a = f.assets || {};
    const nav = !$v('#svPrev').disabled || !$v('#svNext').disabled;
    return pic(it, a.sd?.href || a.thumb?.href, a.hd?.href, 'auto').then(() => { if (S.cur === it && !viewer.pano && nav) hint('Pfeile: weitergehen'); S._keepView = false; });
  }
  function showCommons(it) {
    const kl = { 360: '360°-Panorama', drone: 'Drohnenbild', wide: 'Panorama' }[it.kind];
    $v('#svInfo').innerHTML = `<b>${AP.esc(it.wp || it.name)}</b><small>${it.wp ? `<a href="https://${AP.esc(it.wpLang || 'de')}.wikipedia.org/wiki/${encodeURIComponent(it.wp.replace(/ /g, '_'))}" target="_blank" rel="noopener">Wikipedia</a> · ` : ''}${it.qi ? 'ausgezeichnetes Bild · ' : ''}${kl ? kl + ' · ' : ''}${it.who ? 'Foto: ' + AP.esc(it.who) + ' · ' : ''}${AP.esc(it.lic || 'freie Lizenz')} · <a href="${AP.esc(it.page)}" target="_blank" rel="noopener">Wikimedia Commons</a>${dateDe(it.date) ? ' · ' + dateDe(it.date) : ''}</small>`;
    placeMarker(it, it.kind === 'drone' || it.kind === '360' ? 14 : 15);
    const big = v4k() ? 3840 : 1920;
    if (it.kind === '360') return pic(it, size(it, 1920), size(it, big), 'auto');
    if (it.kind === 'wide') return pic(it, size(it, 1920), size(it, big), 'flat');
    return pic(it, size(it, AP.map.mobile ? 1280 : 1920), null, 'flat');
  }
  const v4k = () => !AP.map.lowEnd && (viewer?.maxTex || 0) >= 4096;
  function showMly(it) {
    $v('#svInfo').innerHTML = `<b>${dateDe(it.date) || 'Strassenbild'}</b><small>${it.who ? 'Foto: ' + AP.esc(it.who) + ' · ' : ''}CC BY-SA 4.0 · <a href="https://www.mapillary.com/app/?pKey=${encodeURIComponent(it.id)}" target="_blank" rel="noopener">Mapillary</a></small>`;
    placeMarker(it, 16);
    return pic(it, it.sd, null, it.pano ? 'auto' : 'flat');
  }
  function showGoogle(it) {
    const v = viewer, k = S.gKey();
    $v('#svInfo').innerHTML = `<b>Google Street View</b><small>Bilder von Google, über die offizielle Google-Maps-Schnittstelle</small>`;
    placeMarker(it, 16);
    if (!k) { msg(`<b>Für Street View in der App braucht es einen eigenen Google-Schlüssel.</b><a class="btn sm primary" href="${gmaps(it.ll)}" target="_blank" rel="noopener">${AP.ic('external', 15)} In Google Maps ansehen</a>`); return; }
    mode('frame');
    if (!v.frame) {
      v.frame = document.createElement('iframe');
      v.frame.className = 'sv-frame'; v.frame.title = 'Google Street View';
      v.frame.setAttribute('allowfullscreen', ''); v.frame.setAttribute('referrerpolicy', 'no-referrer-when-downgrade'); v.frame.loading = 'eager';
      v.el.insertBefore(v.frame, $v('.sv-top'));
    }
    v.frame.onload = () => S.cur === it && load(false);
    v.frame.src = `https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(k)}&location=${it.ll[1].toFixed(6)},${it.ll[0].toFixed(6)}&fov=90&language=de&region=CH`;
    setTimeout(() => S.cur === it && load(false), 4000);
  }

  function renderStrip() {
    const v = ensureViewer(), s = $v('#svStrip'), L = S.list;
    v.el.classList.toggle('has-strip', L.length > 1);
    s.innerHTML = L.length > 1 ? L.map((x, i) => `<button class="sv-th${x === S.cur ? ' on' : ''}" data-i="${i}" title="${AP.esc(x.name || LABEL[x.kind] || 'Foto')}">${x.src === 'g' ? '<span class="g">G</span>' : x.thumb ? `<img src="${AP.esc(x.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="hide">` : `<span class="g">${AP.ic('camera', 18)}</span>`}<em style="background:${x.src === 'mly' && x.kind === 'street' ? COL.mly : COL[x.kind] || '#555'}">${LABEL[x.kind] || 'Foto'}</em>${x.src !== 'g' && x.d > 30 ? `<small>${fmtD(x.d)}</small>` : ''}</button>`).join('') : '';
  }

  S.openList = (list, i = 0) => {
    ensureViewer();
    S.list = list;
    S.cur = null;
    renderStrip();
    S._keepView = false;
    show(list[i]);
  };
  S.open = (f) => S.openList([pItem(f)], 0);

  async function step(rel) {
    const l = (S.cur?.f?.links || []).find((x) => x.rel === rel);
    if (!l) return;
    load(true);
    const f = await AP.fetchJSON(l.href, { ttl: 6e5, timeout: 12000 }).catch(() => null);
    if (!f) { load(false); AP.toast('Nächstes Foto nicht erreichbar'); return; }
    S._keepView = true;
    show(pItem(f));
  }

  S.close = () => {
    if (!viewer) return;
    viewer.el.classList.add('hidden');
    document.body.classList.remove('sv-open');
    if (viewer.frame) { viewer.frame.remove(); viewer.frame = null; }
    S.cur = null;
    if (marker) { marker.remove(); marker = null; }
  };

  // Ein Strassenbild aus einer Ortsansicht öffnen (id bekannt)
  S.openId = async (id) => {
    const f = await pById(id).catch(() => null);
    if (f) S.open(f); else AP.toast('Foto nicht erreichbar');
  };

  // ---------- Fotos aus der Gegend (Ortsansicht, Tour) ----------
  S.fillStrip = async (box, lls, title = 'Fotos aus der Gegend', opt = {}) => {
    if (!box) return;
    lls = (Array.isArray(lls?.[0]) ? lls : [lls]).filter(Boolean);
    const hero = !!opt.hero;
    if (hero) box.innerHTML = '<div class="ph-hero"><div class="phh sk"></div><div class="phh sk"></div></div>';
    const m = new Map();
    let list = [];
    const render = () => {
      if (!box.isConnected) return;
      list = [...m.values()].map((x) => (score(x), x)).sort(byScore).slice(0, hero ? 24 : 18);
      if (!list.length) return;
      const badge = (x) => (x.kind !== 'foto' ? `<em style="background:${COL[x.kind]}">${LABEL[x.kind]}</em>` : '');
      if (hero) {
        box.innerHTML = `<div class="ph-hero">${list.map((x, i) => `<button class="phh${i === 0 ? ' big' : ''}" data-i="${i}" title="${AP.esc(x.name)}"><img src="${AP.esc(size(x, 500))}" alt="" ${i > 2 ? 'loading="lazy"' : ''} decoding="async" referrerpolicy="no-referrer" data-err="rmp">${badge(x)}${x.who ? `<small>${AP.esc(x.who.slice(0, 32))}</small>` : ''}</button>`).join('')}
          <button class="phh more" data-all="1" aria-label="Alle ${list.length} Fotos als Raster zeigen">${AP.ic('grid', 22)}<b>Alle ${list.length} Fotos</b><small>Wikipedia & Commons</small></button></div>`;
      } else {
        const n360 = list.filter((x) => x.kind === '360').length, nDr = list.filter((x) => x.kind === 'drone').length;
        box.innerHTML = `<div class="label">${AP.ic('camera', 16)} ${title}</div>
          <div class="ph-strip">${list.map((x, i) => `<button class="ph" data-i="${i}" title="${AP.esc(x.name)}"><img src="${AP.esc(x.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rmp">${badge(x)}</button>`).join('')}</div>
          <p class="muted" style="font-size:11.5px;margin:6px 0 0">${[n360 && n360 + '× 360°', nDr && nDr + '× Drohne'].filter(Boolean).join(', ')}${n360 || nDr ? ' · ' : ''}Freie Fotos von Wikipedia und Wikimedia Commons. Antippen zum Ansehen.</p>`;
      }
    };
    box.onclick = (e) => { const b = e.target.closest('.ph, .phh'); if (!b || !list.length) return; if (b.dataset.all) S.gallery(list, title); else S.openList(list, +b.dataset.i || 0); };
    // Fotos in der Nähe kommen schnell, 360° und Drohnen werden nachgereicht
    const add = (arr) => { (arr || []).forEach((x) => { const d = Math.min(...lls.map((ll) => AP.dist(ll, x.ll))); if (d < (x.wp ? 6000 : x.kind === '360' || x.kind === 'drone' ? 7000 : 3500)) m.set(x.id, Object.assign(x, { d })); }); render(); };
    await Promise.all(lls.flatMap((ll, i) => [cNear(ll, 3000, 40).then(add), cSpecial(ll).then(add), i < 3 ? wNear(ll, 6000).then(add) : null].filter(Boolean))).catch(() => {});
    if (!m.size && box.isConnected) box.innerHTML = '';
  };

  // Alle Fotos als Raster; Antippen öffnet das Bild im Betrachter
  S.gallery = (list, title = 'Fotos') => {
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(title)} (${list.length})</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="ph-grid">${list.map((x, i) => `<button data-i="${i}" aria-label="${AP.esc(x.wp || x.name)}${x.who ? ', Foto: ' + AP.esc(x.who) : ''}"><img src="${AP.esc(x.thumb || x.th)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rmp"></button>`).join('')}</div>
      <p class="muted" style="font-size:11.5px;margin:8px 0 0">Freie Fotos von Wikipedia und Wikimedia Commons. Urheber und Lizenz stehen beim Bild.</p>`, (c, close) => {
      AP.$$('.ph-grid button', c).forEach((b) => (b.onclick = () => { close(); S.openList(list, +b.dataset.i); }));
    });
  };

  // ---------- Vorschaubilder direkt auf der Karte (wie Google Maps / Earth) ----------
  const tm = new Map(); let tmTok = 0, tmPick = [];
  const KPRI = { 360: 0, drone: 1, wide: 2, foto: 3 };
  function clearThumbs() { tm.forEach((mk) => mk.remove()); tm.clear(); tmPick = []; }
  async function cThumbs() {
    const g = AP.map.gl;
    if (!S.on || AP.map.noGL || !g || g.getZoom() < 12.3) { tmTok++; return clearThumbs(); }
    const tok = ++tmTok;
    const c = g.getCenter(), ll = [c.lng, c.lat], b = g.getBounds();
    const r = Math.max(300, Math.min(10000, AP.dist(ll, [b.getEast(), b.getNorth()])));
    await Promise.all([cNear(ll, r, 50), wNear(ll, Math.min(10000, Math.max(3000, r)))]);
    if (tok !== tmTok || !S.on) return;
    const W = g.getContainer().clientWidth, H = g.getContainer().clientHeight;
    const cand = [...cms.values()].filter((x) => x.th && b.contains(x.ll)).map((x) => ({ x, p: g.project(x.ll) }))
      .filter((o) => o.p.x > 24 && o.p.x < W - 24 && o.p.y > 70 && o.p.y < H - 40)
      .sort((a, d) => (KPRI[a.x.kind] ?? 3) - (KPRI[d.x.kind] ?? 3) || Math.hypot(a.p.x - W / 2, a.p.y - H / 2) - Math.hypot(d.p.x - W / 2, d.p.y - H / 2));
    const cell = AP.map.mobile ? 78 : 92, used = new Set(), pick = [];
    for (const o of cand) {
      const k = Math.floor(o.p.x / cell) + ':' + Math.floor(o.p.y / cell);
      if (used.has(k)) continue;
      used.add(k); pick.push(o.x);
      if (pick.length >= (AP.map.mobile ? 14 : 24)) break;
    }
    tmPick = pick;
    const ids = new Set(pick.map((x) => x.id));
    for (const [id, mk] of tm) if (!ids.has(id)) { mk.remove(); tm.delete(id); }
    for (const x of pick) {
      if (tm.has(x.id)) continue;
      // Äussere Hülle bewegt MapLibre, die innere darf animieren
      const el = document.createElement('div'); el.className = 'ph-pin-w';
      el.innerHTML = `<button type="button" class="ph-pin" style="--c:${COL[x.kind] || '#fff'}" aria-label="${AP.esc((LABEL[x.kind] || 'Foto') + ': ' + x.name)}"><img src="${AP.esc(size(x, 250))}" alt="" decoding="async" referrerpolicy="no-referrer">${x.kind === '360' || x.kind === 'drone' ? `<em>${LABEL[x.kind]}</em>` : ''}</button>`;
      el.querySelector('img').onerror = () => { el.style.display = 'none'; };
      el.addEventListener('click', (e) => { e.stopPropagation(); const l = tmPick.length ? tmPick : [x]; const i = l.indexOf(x); S.openList(i >= 0 ? l : [x], Math.max(0, i)); });
      tm.set(x.id, new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(x.ll).addTo(g));
    }
  }
  S.thumbs = cThumbs;

  // ---------- Eigene Schlüssel: Google Street View und Mapillary ----------
  S.settings = (done) => {
    const g = S.gKey(), m = S.mKey();
    AP.modal(`<h2 style="margin:0 0 6px">Fotos und Strassenbilder</h2><p class="muted" style="margin:0 0 8px">Ohne Einstellung zeigt die App freie Bilder von Panoramax und Wikimedia Commons. Optional: eigene Schlüssel für Google Street View und Mapillary.</p>
      <p class="muted" style="font-size:13px;margin:0 0 12px">Panoramax und Wikimedia Commons (Fotos, 360°, Drohnen) gehen ohne alles. Für Google Street View in der App und für Mapillary braucht es je einen eigenen, kostenlosen Schlüssel. Ohne Schlüssel öffnet der Knopf «G» einfach Google Maps.</p>
      <label class="muted" style="font-size:13px" for="gKeyIn">Google-Maps-Schlüssel (Maps Embed API)</label>
      <input id="gKeyIn" class="search" type="password" autocomplete="off" placeholder="AIza…" value="${AP.esc(g)}" style="width:100%;margin:4px 0 4px">
      <p class="muted" style="font-size:12px;margin:0 0 12px">Auf <a href="https://console.cloud.google.com/apis/library/maps-embed-backend.googleapis.com" target="_blank" rel="noopener">console.cloud.google.com</a> ein Projekt anlegen, «Maps Embed API» aktivieren und unter «Anmeldedaten» einen API-Schlüssel erstellen. Die Embed API ist gratis und ohne Limit, Google verlangt aber ein Rechnungskonto. Tipp: Schlüssel nur für die Maps Embed API freigeben.</p>
      <label class="muted" style="font-size:13px" for="mKeyIn">Mapillary-Zugangsschlüssel (Client Token)</label>
      <input id="mKeyIn" class="search" type="password" autocomplete="off" placeholder="MLY|…" value="${AP.esc(m)}" style="width:100%;margin:4px 0 4px">
      <p class="muted" style="font-size:12px;margin:0 0 14px">Auf <a href="https://www.mapillary.com/dashboard/developers" target="_blank" rel="noopener">mapillary.com/dashboard/developers</a> eine App registrieren (gratis) und den «Client Token» kopieren.</p>
      <p class="muted" style="font-size:12px;margin:0 0 14px">Die Schlüssel bleiben nur auf diesem Gerät gespeichert.</p>
      <div class="row" style="gap:8px"><button class="btn primary grow" id="kSave">Speichern</button><button class="btn ghost" data-close>Abbrechen</button></div>`, (c, close) => {
      AP.$('#kSave', c).onclick = () => {
        const gv = AP.$('#gKeyIn', c).value.trim(), mv = AP.$('#mKeyIn', c).value.trim();
        if (gv && !/^AIza[0-9A-Za-z_-]{20,}$/.test(gv)) { AP.toast('Ein Google-Schlüssel beginnt mit AIza'); return; }
        if (mv && !/^MLY\|/.test(mv)) { AP.toast('Ein Mapillary-Schlüssel beginnt mit MLY|'); return; }
        AP.store.set('gKey', gv); AP.store.set('mlyKey', mv);
        addMly();
        close();
        AP.toast(gv ? 'Google Street View ist eingeschaltet' : 'Gespeichert');
        done && done();
      };
    });
  };

  // ---------- Knopf: antippen = Modus, ziehen = direkt fallen lassen ----------
  function initBtn() {
    const b = AP.$('#btnStreet'); if (!b) return;
    b.innerHTML = MAN; b.title = 'Fotos und Strassenbilder';
    let drag = null;
    b.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false, ghost: null }; b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 10) {
        drag.moved = true; drag.ghost = document.createElement('div'); drag.ghost.className = 'sv-ghost'; drag.ghost.innerHTML = MAN; document.body.appendChild(drag.ghost);
        if (!S.on) S.toggle(true);
      }
      if (drag.ghost) { drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px'; }
    });
    b.addEventListener('pointerup', (e) => {
      const d = drag; drag = null; if (!d) return;
      if (d.ghost) {
        d.ghost.remove();
        const r = AP.$('#map').getBoundingClientRect();
        if (!AP.map.noGL && e.clientX > r.left && e.clientY > r.top) { const pt = { x: e.clientX - r.left, y: e.clientY - r.top }; const p = AP.map.gl.unproject([pt.x, pt.y]); S.at([p.lng, p.lat], pt); }
      } else S.toggle();
    });
    b.addEventListener('pointercancel', () => { if (drag?.ghost) drag.ghost.remove(); drag = null; });
  }

  AP.on('map:ready', () => {
    addLayers();
    if (AP.map.noGL) return;
    AP.map.gl.on('style.load', addLayers);
    AP.map.gl.on('moveend', () => { if (!S.on) return; clearTimeout(viewT); viewT = setTimeout(() => { cView(); cThumbs(); }, 350); });
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBtn); else initBtn();
})();
