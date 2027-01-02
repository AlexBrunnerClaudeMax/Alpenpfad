/* Karte: swisstopo Landeskarte (2D), Vektorkarte mit geraden Namen (3D/Modern), Luftbild.
   ÖV-Haltestellen wie bei Maps, Antippen zeigt immer nützliche Infos. */
(function () {
  'use strict';
  const AP = window.AP;
  const M = (AP.map = {});
  const WMTS = (layer, ext = 'jpeg') => `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
  const VT = 'https://vectortiles.geo.admin.ch';
  // 3.59: In der Android-App (und überall ohne aktiven Service Worker) laufen Kacheln, Schriften und Symbole
  // über das Protokoll «aptile://»: zuerst Offline-Paket, dann Kachelspeicher, dann Netz. So geht die Karte
  // auch im Flugmodus und nach einem Kaltstart ohne Netz.
  const TILE_HOSTS = /^(wmts\d*\.geo\.admin\.ch|tiles\.mapterhorn\.com|vectortiles\d?\.geo\.admin\.ch|tiles\.opensnowmap\.org)$/;
  const TILE_CACHE = 'ap2-tiles', OFF_CACHE = 'ap2-offline', TILE_MAX = 6000;
  M._proto = false;
  M.wrapUrl = (u) => {
    if (!M._proto || typeof u !== 'string' || !u.startsWith('https://')) return u;
    const host = u.slice(8).split('/')[0];
    return TILE_HOSTS.test(host) ? 'aptile://' + u.slice(8) : u;
  };
  M.realUrl = (u) => String(u || '').replace(/^aptile:\/\//, 'https://');
  M.wrapSrc = (s) => (!M._proto || !s || !Array.isArray(s.tiles) ? s : { ...s, tiles: s.tiles.map(M.wrapUrl) });
  function wrapStyle(st) {
    if (!M._proto || !st) return st;
    for (const k of Object.keys(st.sources || {})) st.sources[k] = M.wrapSrc(st.sources[k]);
    if (typeof st.glyphs === 'string') st.glyphs = M.wrapUrl(st.glyphs);
    if (typeof st.sprite === 'string') st.sprite = M.wrapUrl(st.sprite);
    else if (Array.isArray(st.sprite)) st.sprite = st.sprite.map((x) => (x && typeof x.url === 'string' ? { ...x, url: M.wrapUrl(x.url) } : x));
    return st;
  }
  let tilePuts = 0;
  async function trimTiles() {
    try { const c = await caches.open(TILE_CACHE); const keys = await c.keys(); if (keys.length > TILE_MAX) for (const k of keys.slice(0, keys.length - TILE_MAX)) await c.delete(k); } catch (e) {}
  }
  M.initProto = () => {
    if (M._proto || typeof caches === 'undefined' || !window.maplibregl?.addProtocol) return;
    if (!AP.isApk && navigator.serviceWorker?.controller) return; // im Web erledigt das der Service Worker
    M._proto = true;
    maplibregl.addProtocol('aptile', async (params, ctl) => {
      const url = M.realUrl(params.url);
      const asData = async (r) => (params.type === 'json' ? { data: await r.json() } : params.type === 'string' ? { data: await r.text() } : { data: await r.arrayBuffer() });
      let hit = null;
      try { hit = (await caches.match(url, { cacheName: OFF_CACHE, ignoreVary: true })) || (await (await caches.open(TILE_CACHE)).match(url)); } catch (e) {}
      if (hit) return asData(hit);
      const r = await fetch(url, { signal: ctl?.signal, mode: 'cors' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await r.arrayBuffer();
      try {
        const c = await caches.open(TILE_CACHE);
        await c.put(url, new Response(buf.slice(0), { status: 200, headers: { 'content-type': r.headers.get('content-type') || '' } }));
        if (++tilePuts % 300 === 0) trimTiles();
      } catch (e) {}
      if (params.type === 'json') return { data: JSON.parse(new TextDecoder().decode(buf)) };
      if (params.type === 'string') return { data: new TextDecoder().decode(buf) };
      return { data: buf };
    });
  };
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  // Handy erkennen: Touch + kleiner Bildschirm -> leichtere Einstellungen, damit alles flüssig bleibt
  const MOBILE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  const LOWEND = MOBILE && ((navigator.deviceMemory || 4) <= 3 || (navigator.hardwareConcurrency || 8) <= 4);
  M.mobile = MOBILE; M.lowEnd = LOWEND;
  // Kartenschärfe: früher dauerhaft gedrosselt gespeichert, das wird jetzt gelöscht (nur noch pro Sitzung)
  try { localStorage.removeItem('ap2_pr'); } catch (e) {}
  M.sharp = () => AP.store.get('sharp', false) === true;
  M.prMax = () => Math.min(dpr, M.sharp() ? 2.5 : LOWEND ? 1.2 : MOBILE ? 1.35 : 2);
  M.setSharp = (on) => { AP.store.set('sharp', !!on); try { map?.setPixelRatio?.(M.prMax()); } catch (e) {} };
  const TS = 256; // 256px-Kacheln = halb so viele Requests, deutlich schnelleres Laden beim Zoomen
  const CHB = [5.1, 45.4, 11.3, 48.2];

  let map, markers = [], routeMarkers = [], meMarker = null;
  if (!AP.store.get('baseModern395', false)) { AP.store.set('base', 'modern'); AP.store.set('baseModern395', 1); }
  M.base = AP.store.get('base', 'modern'); // modern (Standard) | photo | map
  if (!['map', 'modern', 'photo'].includes(M.base)) M.base = 'modern';
  M.is3d = AP.store.get('3d', false);
  const ALPINE = ['alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking'];
  M.overlays = AP.store.get('overlays6', null) || { trails: true, wtrails: true, snowshoe: true, skitours: true, slope: false, oev: false, sights: false };
  if (!AP.store.get('oevDef384', false)) { M.overlays.oev = false; AP.store.set('overlays6', M.overlays); AP.store.set('oevDef384', 1); }
  // Im Sommer sind die drei Wegarten beim Start und beim Wechsel auf Sommer immer eingeschaltet. Ausschalten gilt nur, bis die App neu startet
  const summerWays = () => { if (AP.settings.season === 'winter') return; M.overlays.trails = true; for (const k of ['hikeT1', 'hikeT2', 'hikeT4']) delete M.overlays[k]; };
  summerWays();
  if (!AP.store.get('winWaysDef452', false)) {
    M.overlays.trails = true;
    M.overlays.wtrails = true;
    M.overlays.snowshoe = true;
    M.overlays.skitours = true;
    AP.store.set('overlays6', M.overlays);
    AP.store.set('winWaysDef452', 1);
  }

  const fc = (features) => ({ type: 'FeatureCollection', features });
  M.fc = fc;
  const DATA = { meacc: fc([]), tours: fc([]), route: fc([]), track: fc([]), rdone: fc([]), recpt: fc([]), huts: fc([]), slf: fc([]), sights: fc([]), plan: fc([]), snow: fc([]), ski: fc([]), tourhl: fc([]), tourlbl: fc([]), chmask: fc([]), chline: fc([]), chout: fc([]), chfar: fc([]) };

  // ---------- Stile ----------
  const styleCache = {};
  async function vecStyle(name) {
    if (!styleCache[name]) {
      const su = `${VT}/styles/${name}/style.json`;
      styleCache[name] = AP.fetchJSON(su, { ttl: 6 * 3600e3, timeout: navigator.onLine === false ? 1500 : 12000 }).then(async (j) => {
        try { if (typeof caches !== 'undefined') await (await caches.open('ap2-style')).put(su, new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } })); } catch (e) {}
        return j;
      }, async (e) => {
        // 3.59: ohne Netz den gespeicherten Stil nehmen (Offline-Paket oder letzter Besuch)
        try {
          if (typeof caches !== 'undefined') {
            const hit = (await caches.match(su, { cacheName: 'ap2-offline', ignoreVary: true })) || (await caches.match(su, { cacheName: 'ap2-style', ignoreVary: true }));
            if (hit) return hit.json();
          }
        } catch (e2) {}
        throw e;
      });
    }
    try { return JSON.parse(JSON.stringify(await styleCache[name])); } catch (e) { delete styleCache[name]; throw e; }
  }
  M.bldOn = () => !LOWEND && (M.is3d || M.base === 'modern');
  M.kind = () => (M.base === 'photo' ? 'img' : M.base === 'modern' ? 'vec' : 'lk');

  const vtSource = (name) => ({ type: 'vector', tiles: [`${VT}/tiles/ch.swisstopo.${name}.vt/v1.0.0/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14, bounds: [3.57, 44.18, 13.66, 48.88], attribution: '© swisstopo' });
  function extraSources() {
    const s = {
      trails: { type: 'raster', tiles: [WMTS('ch.swisstopo.swisstlm3d-wanderwege', 'png')], tileSize: TS, minzoom: 9, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85] },
      wtrails: { type: 'raster', tiles: [WMTS('ch.astra.winterwanderwege', 'png')], tileSize: TS, minzoom: 8, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85] },
      snowshoe: { type: 'raster', tiles: [WMTS('ch.astra.schneeschuhwanderwege', 'png')], tileSize: TS, minzoom: 8, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85] },
      skitours: { type: 'raster', tiles: [WMTS('ch.swisstopo-karto.skitouren', 'png')], tileSize: TS, minzoom: 7.5, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '© swisstopo / SAC' },
      slope: { type: 'raster', tiles: [WMTS('ch.swisstopo.hangneigung-ueber_30', 'png')], tileSize: TS, minzoom: 8, maxzoom: 17, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '© swisstopo' },
      wrz: { type: 'raster', tiles: [WMTS('ch.bafu.wrz-wildruhezonen_portal', 'png')], tileSize: TS, minzoom: 7, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '© BAFU' },
      // 3.59: echte Pistenlinien (OpenSnowMap, blau/rot/schwarz) + Bergbahnen/Skilifte von swisstopo
      pistes: { type: 'raster', tiles: ['https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png'], tileSize: 256, minzoom: 9, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '© OpenSnowMap.org, © OpenStreetMap' },
      lifts: { type: 'raster', tiles: [WMTS('ch.swisstopo.bahnen-winter', 'png')], tileSize: TS, minzoom: 10, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '© swisstopo' }
    };
    if (M.is3d) s.dem = { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: MOBILE ? 11 : 13, attribution: '© Mapterhorn' };
    return s;
  }
  const OV_LAYERS = [
    { id: 'ov-slope', type: 'raster', source: 'slope', minzoom: 8, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.6, 'raster-fade-duration': 150 } },
    { id: 'ov-wrz', type: 'raster', source: 'wrz', minzoom: 7, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.75, 'raster-fade-duration': 150 } },
    { id: 'ov-trails', type: 'raster', source: 'trails', minzoom: 9, layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.48, 11, 0.82, 13, 1], 'raster-fade-duration': 150 } },
    { id: 'ov-wtrails', type: 'raster', source: 'wtrails', minzoom: 8.5, layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 0.55, 10.5, 0.92], 'raster-fade-duration': 150 } },
    { id: 'ov-snowshoe', type: 'raster', source: 'snowshoe', minzoom: 8.5, layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 0.55, 10.5, 0.92], 'raster-fade-duration': 150 } },
    { id: 'ov-skitours', type: 'raster', source: 'skitours', minzoom: 7.5, layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 7.5, 0.55, 10, 0.92], 'raster-fade-duration': 150 } },
    { id: 'ov-lifts', type: 'raster', source: 'lifts', minzoom: 10.5, layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 10.5, 0, 11.5, 0.85], 'raster-fade-duration': 150 } },
    { id: 'ov-pistes', type: 'raster', source: 'pistes', minzoom: 9.5, layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 9.5, 0, 10.5, 1], 'raster-contrast': 0.15, 'raster-saturation': 0.25, 'raster-fade-duration': 150 } }
  ];

  const LEG = ['==', '!=', '>', '>=', '<', '<=', 'in', '!in', 'has', '!has', 'none'];
  function isLegacy(f) {
    if (!Array.isArray(f)) return false;
    if (f[0] === 'all' || f[0] === 'any') return f.slice(1).some(isLegacy);
    return LEG.includes(f[0]) && typeof f[1] === 'string' && !(f[0] === 'in' && Array.isArray(f[2]));
  }

  // Moderne Karte «Alpen modern»: eigenes Relief aus dem Höhenmodell, klare Farben, Wanderwege als Vektorlinien nach Kategorie
  const VTRAIL_CLS = ['path', 'footway', 'track', 'trail', 'minor', 'service', 'via_ferrata', 'path_construction', 'footway_construction'];
  function modernize(st, winter) {
    const HIDE = /^(hachure|pattern_landcover|hillshade_yellow|scree_|contour_line_blue|landcover_casing|landuse_outline|hazard|boundary_disputed|construct_line)/;
    const C = winter
      ? { bg: '#EEF3F8', forest: '#C3D9CB', grass: '#F7F9FB', rock: '#E3E7ED', ice: '#FFFFFF', wet: '#DCEBF0', other: '#F2F5F8', res: '#E7EAEF', ind: '#E6E5EE', water: '#8FC3EC', waterLn: '#6FAEE0', shadow: '#36506E', light: '#FFFFFF', accent: '#4B6585', contour: '#8C9BAE' }
      : { bg: '#F4F1E8', forest: '#B2D59F', grass: '#E3EDCF', rock: '#E9E4DC', ice: '#FBFDFF', wet: '#D2ECE6', other: '#ECEFE1', res: '#ECE6DC', ind: '#E8E3EC', water: '#86C8F2', waterLn: '#5FB1E7', shadow: '#3A4F66', light: '#FFF9EC', accent: '#4D6174', contour: '#A9865D' };
    const road = (motor, main, other) => ['match', ['get', 'class'], ['motorway', 'trunk'], motor, ['primary', 'secondary'], main, other];
    const P = (l, k, v) => { l.paint = l.paint || {}; l.paint[k] = v; };
    st.layers.forEach((l) => {
      if (HIDE.test(l.id)) { l.layout = { ...(l.layout || {}), visibility: 'none' }; return; }
      const id = l.id;
      if (id === 'background') P(l, 'background-color', C.bg);
      else if (id === 'hillshade_grey') l.layout = { ...(l.layout || {}), visibility: 'none' };
      else if (id === 'landcover') { const m = (f, i, r, o) => ['match', ['get', 'class'], ['forest', 'wood'], f, ['ice', 'glacier'], i, ['rock', 'scree', 'bare_rock'], r, o]; P(l, 'fill-opacity', ['interpolate', ['linear'], ['zoom'], 5, 0, 7, m(0.7, 0.95, 0.65, 0.4), 13, m(0.85, 0.95, 0.8, 0.6)]); P(l, 'fill-color', ['match', ['get', 'class'], ['forest', 'wood'], C.forest, ['ice', 'glacier'], C.ice, ['rock', 'scree', 'bare_rock'], C.rock, ['grass', 'meadow', 'scrub'], C.grass, ['wetland', 'swamp'], C.wet, C.other]); }
      else if (id === 'landuse') P(l, 'fill-color', ['match', ['get', 'class'], ['residential', 'suburb', 'neighbourhood'], C.res, ['industrial', 'commercial', 'retail'], C.ind, ['cemetery'], '#D9E8D2', ['pitch', 'stadium', 'golf_course'], '#D2EBC4', C.res]);
      else if (id === 'water') P(l, 'fill-color', C.water);
      else if (id === 'water_outline') P(l, 'line-color', C.waterLn);
      else if (id === 'water_line' || id === 'water_line_intermittent') P(l, 'line-color', C.water);
      else if (id === 'contour_line') { P(l, 'line-color', C.contour); P(l, 'line-blur', 0); P(l, 'line-opacity', ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.5, 0.3, 16, 0.45]); }
      else if (id === 'park') P(l, 'line-color', '#A9D59A');
      else if (/^(l1_|l2_)?road_casing$|_road_casing$/.test(id) || id === 'road_casing') { P(l, 'line-color', road('#E4963A', '#D6C6A2', '#D8D1C4')); P(l, 'line-blur', 0); }
      else if (/^(l1_|l2_)?fill$/.test(id) || id === 'road_fill' || /^l\d_fill$/.test(id)) { P(l, 'line-color', road('#FFBE5C', '#FFE49B', '#FFFFFF')); P(l, 'line-blur', 0); }
      else if (id === 'tunnel_road') P(l, 'line-color', '#E2DDD4');
      else if (id === 'building') P(l, 'fill-color', '#DCD4C7');
      else if (id === 'building_casing' || id === 'building_ln') P(l, 'line-color', '#CBC1B2');
      else if (id === 'road_path_footway_ferry') P(l, 'line-color', ['match', ['get', 'class'], ['ferry', 'car_ferry'], '#4FA7DD', '#8A847A']);
      else if (l.type === 'symbol' && l.paint) {
        // klare, kräftige Schrift mit weissem Rand
        const big = /^place_(city|town)/.test(id);
        if (/water/.test(id)) P(l, 'text-color', '#2C77B0');
        else if (/glacier/.test(id)) P(l, 'text-color', '#5B87B5');
        else if (!/country|park/.test(id)) P(l, 'text-color', big ? '#16212A' : '#3F4A53');
        P(l, 'text-halo-color', winter ? 'rgba(255,255,255,0.96)' : 'rgba(255,253,247,0.96)'); P(l, 'text-halo-width', big ? 1.8 : 1.5); P(l, 'text-halo-blur', 0.2);
        if (id === 'contour_line_pt' || id === 'spot_elevation') l.layout = { ...(l.layout || {}), visibility: 'none' };
      }
    });
    const at = (id) => st.layers.findIndex((l) => l.id === id);
    // Relief aus dem Höhenmodell (wie bei Outdoor-Apps), Höhenlinien darüber
    {
      st.sources.demhs = { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: 11 };
      const hs = { id: 'relief', type: 'hillshade', source: 'demhs', paint: { 'hillshade-shadow-color': C.shadow, 'hillshade-highlight-color': C.light, 'hillshade-accent-color': C.accent, 'hillshade-illumination-direction': 315, 'hillshade-illumination-anchor': 'map', 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 6, 0.72, 10, 0.62, 12, 0.5, 14, 0.4, 16, 0.3] } };
      let k = at('landuse'); if (k < 0) k = at('landcover');
      st.layers.splice(k + 1, 0, hs);
      const ci = at('contour_line');
      if (ci >= 0) { const [cl] = st.layers.splice(ci, 1); st.layers.splice(at('relief') + 1, 0, cl); }
    }
    // Wanderwege direkt aus der Vektorkarte: schon ab Zoom 9.5 sichtbar für leichtere Planung
    const flt = (kinds) => ['all', ['has', 'sac_scale'], ['match', ['get', 'class'], VTRAIL_CLS, true, false], ['match', ['get', 'sac_scale'], kinds, true, false]];
    const w = (a, b, c, d) => ['interpolate', ['linear'], ['zoom'], 9.5, a, 12, b, 15, c, 18, d];
    const base = { type: 'line', source: 'base_v1.0.0', 'source-layer': 'transportation', minzoom: 9.5, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' } };
    const op = ['interpolate', ['linear'], ['zoom'], 9.5, 0.45, 11, 0.95];
    const trails = [
      { ...base, id: 'vtrail-case', filter: flt(['hiking', 'mountain_hiking', 'alpine_hiking', 'demanding_mountain_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking']), paint: { 'line-color': '#FFFFFF', 'line-width': w(2.0, 3.2, 4.6, 7), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 9.5, 0.4, 11, 0.85] } },
      { ...base, id: 'vtrail', filter: flt(['hiking']), paint: { 'line-color': '#EE8A12', 'line-width': w(1, 1.7, 2.5, 4.2), 'line-opacity': op } },
      { ...base, id: 'vtrail-mtn', filter: flt(['mountain_hiking', 'demanding_mountain_hiking']), layout: { ...base.layout, 'line-cap': winter ? 'round' : 'butt' }, paint: { 'line-color': '#E0362C', 'line-width': w(1, 1.7, 2.5, 4.2), 'line-opacity': op, ...(winter ? {} : { 'line-dasharray': [2.4, 1.3] }) } },
      { ...base, id: 'vtrail-alp', filter: flt(['alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking']), layout: { ...base.layout, 'line-cap': winter ? 'round' : 'butt' }, paint: { 'line-color': '#2563EB', 'line-width': w(1, 1.7, 2.5, 4.2), 'line-opacity': op, ...(winter ? {} : { 'line-dasharray': [1.6, 1.4] }) } }
    ];
    let ti = at('l1_road_casing'); if (ti < 0) ti = st.layers.findIndex((l) => l.type === 'symbol');
    st.layers.splice(ti < 0 ? st.layers.length : ti, 0, ...trails);
  }
  // Die swisstopo-Grundkarte hat eigene Haltestellen, Gipfel, Kirchen und Zeltplätze. Die App zeichnet diese selbst (klarere Symbole),
  // darum hier ausblenden -> keine doppelten Punkte und Namen mehr übereinander.
  const DUP_SUB = ['railway_station', 'halt', 'tram_stop', 'bus_stop', 'funicular_stop', 'cable_car_station', 'gondola_station', 'chair_lift_station', 'aerialway_station', 'ferry_terminal', 'ferry', 'car_ferry', 'elevator', 'subway_stop', 'subway_entrance', 'camp_site', 'caravan_site', 'waterfall'];
  function dedupeBase(st) {
    for (const l of st.layers) {
      if (l.type !== 'symbol') continue;
      if (l['source-layer'] === 'mountain_peak') { l.layout = { ...(l.layout || {}), visibility: 'none' }; continue; }
      if (l['source-layer'] !== 'poi') continue;
      const f = l.filter;
      if (!f || isLegacy(f)) l.filter = ['all', ...(f ? [f] : []), ['!in', 'subclass', ...DUP_SUB], ['!=', 'class', 'place_of_worship']];
      else l.filter = ['all', f, ['!', ['in', ['get', 'subclass'], ['literal', DUP_SUB]]], ['!=', ['get', 'class'], 'place_of_worship']];
    }
  }
  // Quelle des Kartenbilds, und ob statt des gewählten Bilds die Landeskarte einspringen musste
  let picKey = null, fellBack = false;
  async function buildStyle() {
    const kind = M.kind();
    const winter = AP.settings.season === 'winter';
    let st;
    if (kind === 'lk') {
      st = {
        version: 8,
        glyphs: `${VT}/fonts/{fontstack}/{range}.pbf`,
        sources: {
          [(picKey = 'lk')]: { type: 'raster', tiles: [WMTS(winter ? 'ch.swisstopo.pixelkarte-farbe-winter' : 'ch.swisstopo.pixelkarte-farbe')], tileSize: TS, maxzoom: 18, bounds: CHB, attribution: '© swisstopo' },
          'base_v1.0.0': vtSource('base')
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#E9EEEA' } },
          { id: 'base-lk', type: 'raster', source: 'lk', paint: { 'raster-fade-duration': 120 } }
        ]
      };
    } else {
      try {
        st = await vecStyle(kind === 'img' ? 'ch.swisstopo.imagerybasemap.vt' : 'ch.swisstopo.lightbasemap.vt');
        dedupeBase(st);
        picKey = Object.keys(st.sources).find((k) => st.sources[k].type === (kind === 'img' ? 'raster' : 'vector'));
        if (kind !== 'img') modernize(st, winter);
        else {
          // Scharfes swisstopo SWISSIMAGE Orthofoto auf ALLEN Zoomstufen (auch weit draussen nicht mehr verschwommen!)
          const imgSrcKey = Object.keys(st.sources || {}).find((k) => st.sources[k]?.type === 'raster');
          if (imgSrcKey) {
            st.sources[imgSrcKey] = { type: 'raster', tiles: [WMTS('ch.swisstopo.swissimage', 'jpeg')], tileSize: 256, minzoom: 0, maxzoom: 19, bounds: CHB, attribution: '© swisstopo' };
          }
          st.layers.forEach((l) => {
            if (l.type === 'background') l.paint = { ...(l.paint || {}), 'background-color': '#2B3A2E' };
            if (l.type === 'raster' && l.source === imgSrcKey) {
              l.paint = { ...(l.paint || {}), 'raster-resampling': 'linear', 'raster-fade-duration': 160 };
            }
          });
          // 4.00: Auf dem Luftbild keine groben grauen Striche mehr: dezente Strassen + genau die gleichen klaren Vektor-Wanderwege wie auf der normalen Karte (auf Luftbild gut lesbar, aber nicht zu grell)
          const vecSrc = Object.keys(st.sources || {}).find((k) => st.sources[k]?.type === 'vector') || 'base_v1.0.0';
          if (st.sources[vecSrc]) {
            const fltImg = (kinds) => ['all', ['has', 'sac_scale'], ['match', ['get', 'class'], VTRAIL_CLS, true, false], ['match', ['get', 'sac_scale'], kinds, true, false]];
            const wImg = (a, b, c, d) => ['interpolate', ['linear'], ['zoom'], 10, a, 12.5, b, 15, c, 18, d];
            const tBase = { type: 'line', source: vecSrc, 'source-layer': 'transportation', minzoom: 10, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' } };
            const tOp = ['interpolate', ['linear'], ['zoom'], 10, 0.6, 12, 1];
            const imgLayers = [
              { id: 'img-road-minor', type: 'line', source: vecSrc, 'source-layer': 'transportation', minzoom: 12.5,
                filter: ['match', ['get', 'class'], ['tertiary', 'minor', 'service', 'unclassified', 'residential', 'living_street'], true, false],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': 'rgba(248, 250, 252, 0.55)', 'line-width': ['interpolate', ['linear'], ['zoom'], 12.5, 0.8, 15, 1.8, 17, 2.8], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 14, 0.52] } },
              { id: 'img-road-main', type: 'line', source: vecSrc, 'source-layer': 'transportation', minzoom: 10.5,
                filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], true, false],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk'], '#FBBF24', '#FEF08A'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10.5, 1.0, 13.5, 2.2, 16, 3.6], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 10.5, 0, 12.2, 0.62] } },
              { ...tBase, id: 'vtrail-case', filter: fltImg(['hiking', 'mountain_hiking', 'alpine_hiking', 'demanding_mountain_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking']), paint: { 'line-color': '#FFFFFF', 'line-width': wImg(2.2, 3.4, 4.6, 6.4), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.35, 12, 0.85] } },
              { ...tBase, id: 'vtrail', filter: fltImg(['hiking']), paint: { 'line-color': '#F08A00', 'line-width': wImg(1.3, 2.1, 2.9, 4.2), 'line-opacity': tOp } },
              { ...tBase, id: 'vtrail-mtn', filter: fltImg(['mountain_hiking', 'demanding_mountain_hiking']), layout: { ...tBase.layout, 'line-cap': winter ? 'round' : 'butt' }, paint: { 'line-color': '#E5281C', 'line-width': wImg(1.3, 2.1, 2.9, 4.2), 'line-opacity': tOp, ...(winter ? {} : { 'line-dasharray': [2.4, 1.3] }) } },
              { ...tBase, id: 'vtrail-alp', filter: fltImg(['alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking']), layout: { ...tBase.layout, 'line-cap': winter ? 'round' : 'butt' }, paint: { 'line-color': '#1560FF', 'line-width': wImg(1.3, 2.1, 2.9, 4.2), 'line-opacity': tOp, ...(winter ? {} : { 'line-dasharray': [1.6, 1.4] }) } }
            ];
            const symAt = st.layers.findIndex((l) => l.type === 'symbol');
            st.layers.splice(symAt < 0 ? st.layers.length : symAt, 0, ...imgLayers);
          }
        }
      } catch {
        AP.toast('Vektorkarte nicht erreichbar, zeige Landeskarte');
        M.base = 'map'; M.is3d = false; fellBack = true;
        return buildStyle();
      }
      st.layers.forEach((l) => {
        // Namen immer aufrecht zum Bildschirm, damit sie in 3D nicht verzerrt sind
        if (l.type === 'symbol' && l.layout && (l.layout['symbol-placement'] || 'point') === 'point') {
          l.layout['text-pitch-alignment'] = 'viewport';
          l.layout['icon-pitch-alignment'] = 'viewport';
          if (l.layout['text-rotation-alignment'] === 'map') l.layout['text-rotation-alignment'] = 'viewport';
        }
        if (l.type === 'symbol' && l['source-layer'] === 'mountain_peak') { l.layout = l.layout || {}; l.layout.visibility = 'none'; }
        // Eigene antippbare ÖV-Symbole ersetzen die der Vektorkarte
        if (l.type === 'symbol' && l['source-layer'] === 'poi') {
          const f = JSON.stringify(l.filter || '');
          if (/bus_stop|tram_stop|railway_station|funicular_stop|cable_car_station|gondola_station|ferry_terminal/.test(f)) {
            // Alte (Legacy-) Filter und Ausdrücke dürfen nicht gemischt werden
            l.filter = isLegacy(l.filter) ? ['all', l.filter, ['!in', 'subclass', ...Object.keys(OEV)]] : ['all', l.filter || true, ['!', ['in', ['get', 'subclass'], ['literal', Object.keys(OEV)]]]];
          }
        }
      });
    }
    // Vektorkacheln direkt vom Hauptserver (HTTP/2, eine Verbindung)
    for (const [k, src] of Object.entries(st.sources)) { const m = /ch\.swisstopo\.(\w+)\.vt\//.exec(src.url || ''); if (src.type === 'vector' && m) st.sources[k] = vtSource(m[1]); }
    Object.assign(st.sources, extraSources());
    const firstSym = st.layers.findIndex((l) => l.type === 'symbol');
    st.layers.splice(firstSym < 0 ? st.layers.length : firstSym, 0, ...OV_LAYERS.map((l) => JSON.parse(JSON.stringify(l))));
    // Himmel/Nebel nur im echten 3D-Modus (verhindert Adreno/Mali GPU-Flackern im 2D-Modus auf Android!)
    if (M.is3d) {
      st.sky = {
        'sky-color': winter ? '#89B8E8' : '#7EC0F2',
        'sky-horizon-blend': 0.55,
        'horizon-color': winter ? '#E4EFF9' : '#DFEEF8',
        'horizon-fog-blend': 0.75,
        'fog-color': winter ? '#DCE7F2' : '#D8E7F0',
        'fog-ground-blend': 0.55
      };
    }
    return st;
  }

  // ---------- Eigene Ebenen (werden nach jedem Stilwechsel neu gesetzt) ----------
  const OEV = { railway_station: 'train', halt: 'train', tram_stop: 'tram', bus_stop: 'bus', funicular_stop: 'funi', cable_car_station: 'cable', gondola_station: 'cable', chair_lift_station: 'chair', ferry_terminal: 'boat' };
  M.OEV = OEV;
  // [Name, Länge, Breite, Art, Haltestellen-ID] (transport.opendata.ch, Dez. 2026)
  const MAIN_ST = [["Zürich HB",8.54021,47.37818,"train","8503000"],["Bern",7.43913,46.94883,"train","8507000"],["Basel SBB",7.58956,47.54741,"train","8500010"],["Genève",6.14245,46.21021,"train","8501008"],["Lausanne",6.62909,46.51679,"train","8501120"],["Luzern",8.31018,47.05018,"train","8505000"],["Winterthur",8.72382,47.50033,"train","8506000"],["St. Gallen",9.3699,47.42318,"train","8506302"],["Lugano",8.947,46.0055,"train","8505300"],["Biel/Bienne",7.24291,47.13289,"train","8504300"],["Thun",7.62961,46.75485,"train","8507100"],["Interlaken Ost",7.87027,46.69112,"train","8507492"],["Interlaken West",7.85145,46.68263,"train","8507493"],["Spiez",7.6801,46.68639,"train","8507483"],["Brig",7.9881,46.31943,"train","8501609"],["Visp",7.88147,46.29403,"train","8501605"],["Sion",7.3592,46.22755,"train","8501506"],["Martigny",7.07912,46.10583,"train","8501500"],["Chur",9.52894,46.85309,"train","8509000"],["Landquart",9.55404,46.96744,"train","8509002"],["Davos Platz",9.82101,46.79177,"train","8509073"],["Davos Dorf",9.84183,46.80956,"train","8509072"],["St. Moritz",9.84585,46.49799,"train","8509253"],["Pontresina",9.89632,46.49076,"train","8509255"],["Samedan",9.87319,46.53376,"train","8509251"],["Scuol-Tarasp",10.28681,46.7938,"train","8509268"],["Zermatt",7.74784,46.024,"train","8501689"],["Täsch",7.77451,46.06746,"train","8501688"],["Saas-Fee, Busterminal",7.92957,46.1088,"bus","8501782"],["Grindelwald",8.03331,46.62436,"train","8507380"],["Grindelwald Terminal",8.01711,46.62551,"train","8505226"],["Lauterbrunnen",7.90809,46.59843,"train","8507384"],["Wengen",7.921,46.6049,"train","8507372"],["Mürren BLM",7.89724,46.56411,"train","8507379"],["Kleine Scheidegg",7.96012,46.58479,"train","8507374"],["Jungfraujoch",7.98209,46.54747,"train","8507364"],["Meiringen",8.18425,46.72733,"train","8508308"],["Brienz",8.03894,46.75485,"train","8508305"],["Kandersteg",7.67141,46.49539,"train","8507475"],["Frutigen",7.65142,46.58891,"train","8507478"],["Zweisimmen",7.37486,46.55348,"train","8507290"],["Gstaad",7.28422,46.47495,"train","8501399"],["Montreux",6.91044,46.43588,"train","8501300"],["Vevey",6.84345,46.463,"train","8501200"],["Aigle",6.96369,46.31686,"train","8501400"],["Bellinzona",9.02951,46.19543,"train","8505213"],["Locarno",8.80136,46.17242,"train","8505400"],["Arth-Goldau",8.54945,47.04904,"train","8505004"],["Zug",8.51505,47.17371,"train","8502204"],["Olten",7.9077,47.35193,"train","8500218"],["Aarau",8.05128,47.39136,"train","8502113"],["Baden",8.30771,47.47642,"train","8503504"],["Schaffhausen",8.63276,47.69828,"train","8503424"],["Frauenfeld",8.89656,47.55816,"train","8506100"],["Rapperswil SG",8.81675,47.22489,"train","8503110"],["Ziegelbrücke",9.06005,47.13616,"train","8503225"],["Glarus",9.07156,47.03992,"train","8503230"],["Linthal",8.99779,46.92557,"train","8503239"],["Sargans",9.44626,47.04483,"train","8509411"],["Buchs SG",9.47864,47.16841,"train","8509404"],["Appenzell",9.40953,47.32853,"train","8506286"],["Wasserauen",9.42862,47.28556,"train","8506289"],["Engelberg",8.40251,46.81952,"train","8508399"],["Andermatt",8.59328,46.63689,"train","8505165"],["Göschenen",8.58881,46.66581,"train","8505119"],["Airolo",8.60862,46.52752,"train","8505201"],["Disentis/Mustér",8.85518,46.70509,"train","8509179"],["Flims Dorf, Post",9.28761,46.83666,"bus","8509773"],["Arosa",9.67946,46.78392,"train","8509157"],["Klosters Platz",9.88085,46.86955,"train","8509068"],["Fribourg/Freiburg",7.15105,46.80315,"train","8504100"],["Neuchâtel",6.9357,46.99673,"train","8504221"],["La Chaux-de-Fonds",6.82598,47.09837,"train","8504314"],["Yverdon-les-Bains",6.64095,46.78154,"train","8504200"],["Solothurn",7.54269,47.20419,"train","8500207"],["Langenthal",7.78472,47.2173,"train","8508100"],["Burgdorf",7.62169,47.0607,"train","8508005"],["Sursee",8.09789,47.1708,"train","8502007"],["Stans",8.36658,46.9584,"train","8508391"],["Sarnen",8.2475,46.89461,"train","8508314"],["Brunnen",8.61007,46.99917,"train","8505007"],["Flüelen",8.6243,46.90173,"train","8505112"],["Altdorf UR",8.63158,46.87574,"train","8505113"],["Einsiedeln",8.74448,47.12858,"train","8503283"],["Pfäffikon SZ",8.77813,47.203,"train","8503209"],["Wil SG",9.041,47.46241,"train","8506206"],["Romanshorn",9.37937,47.56552,"train","8506121"],["Kreuzlingen",9.16908,47.65255,"train","8506131"],["Rorschach",9.50514,47.478,"train","8506311"],["Wädenswil",8.67522,47.2293,"train","8503206"],["Uster",8.71871,47.35037,"train","8503125"],["Zürich Flughafen",8.5624,47.45039,"train","8503016"],["Rigi Kulm",8.48523,47.05518,"train","8505069"],["Vitznau",8.48239,47.00936,"train","8508464"],["Pilatus Kulm",8.25595,46.97943,"cableway","8508456"],["Alpnachstad",8.27785,46.95504,"train","8508317"],["Kriens Mattenhof",8.30234,47.02658,"train","8516351"],["Gornergrat",7.78219,45.98332,"train","8501694"],["Schynige Platte",7.9113,46.65231,"train","8507387"],["Grütschalp",7.89087,46.59651,"train","8507378"],["Lenk im Simmental",7.44378,46.458,"train","8507279"],["Adelboden, Post",7.56029,46.49369,"bus","8507851"],["Leukerbad, Busterminal",7.62641,46.37979,"bus","8501656"],["Fiesch",8.13419,46.40628,"train","8501672"],["Emmetten (Talstation)",8.51368,46.95609,"cableway","8530682"],["Mörel",8.04714,46.35621,"train","8501676"],["Oberwald",8.34294,46.53085,"train","8501661"],["Realp",8.50346,46.59863,"train","8505163"],["Poschiavo",10.05448,46.32467,"train","8509361"],["Tirano",10.16669,46.21574,"train","8509369"],["Thusis",9.44061,46.69804,"train","8509189"],["Ilanz",9.20771,46.77525,"train","8509171"],["Le Locle",6.74615,47.05786,"train","8504316"],["Porrentruy",7.08008,47.42092,"train","8500126"],["Delémont",7.35006,47.36201,"train","8500109"],["Moutier",7.38104,47.28067,"train","8500105"],["Nyon",6.23597,46.38442,"train","8501030"],["Morges",6.49397,46.5111,"train","8501037"],["Bulle",7.05301,46.61923,"train","8504086"],["Château-d'Oex",7.1321,46.47476,"train","8501394"],["Montbovon",7.04214,46.48542,"train","8504070"],["Les Diablerets",7.15502,46.35116,"train","8501479"],["Villars-sur-Ollon",7.05623,46.29626,"train","8501495"],["Champéry",6.87149,46.17495,"train","8501448"],["Le Châble TV",7.21462,46.07864,"cableway","8530676"],["Verbier, Médran",7.23316,46.09363,"bus","8570693"],["Sierre/Siders",7.53282,46.29212,"train","8501509"],["Leuk",7.64493,46.31158,"train","8501601"],["Crans-Montana, gare",7.48945,46.31316,"bus","8579470"],["Spiez, Lötschbergplatz",7.67408,46.68988,"bus","8588164"],["Goppenstein",7.75492,46.36771,"train","8507474"],["Laax Murschetg (Talstation)",9.26331,46.8202,"cableway","8530785"],["Lenzerheide/Lai, Post",9.55796,46.72741,"bus","8509790"],["Savognin, posta",9.60088,46.59551,"bus","8509874"],["Bergün/Bravuogn",9.74642,46.63155,"train","8509197"],["Filisur",9.68235,46.67518,"train","8509195"],["Tiefencastel",9.57245,46.66399,"train","8509192"],["Zernez",10.09008,46.69784,"train","8509262"],["Müstair, posta",10.44596,46.62615,"bus","8509798"]];
  const OEV_COL = { train: '#C8102E', tram: '#0E7C86', bus: '#2563EB', funi: '#9333EA', cable: '#7C3AED', chair: '#7C3AED', boat: '#0369A1' };
  M.OEV_COL = OEV_COL;
  const ICONS = {
    train: 'M12 2c4.4 0 7 1.6 7 4.5V15a3 3 0 0 1-2.2 2.9L19 21h-2.6l-1.9-2.8h-5L7.6 21H5l2.2-3.1A3 3 0 0 1 5 15V6.5C5 3.6 7.6 2 12 2zM7 7.2v4.3h10V7.2a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1zM8.3 13.4a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm7.4 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zM10 3.4v1.5h4V3.4z',
    tram: 'M9 2h6v2h-2v1h2a3 3 0 0 1 3 3v8a3 3 0 0 1-2 2.8l2 2.2h-2.5l-1.8-2H10.3l-1.8 2H6l2-2.2A3 3 0 0 1 6 16V8a3 3 0 0 1 3-3h2V4H9zM8 8v4h8V8zm1 6.5a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z',
    bus: 'M6 3h12a2 2 0 0 1 2 2v11a2 2 0 0 1-1 1.7V20h-3v-2H8v2H5v-2.3A2 2 0 0 1 4 16V5a2 2 0 0 1 2-2zM6 6v5h12V6zm1.5 7.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm9 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z',
    funi: 'M2 19.6 22 8.2v2.3L2 21.9zM5.2 13.9 14.3 8a1.4 1.4 0 0 1 1.9.4l1.9 2.8-10.5 6.8-2.6-2.1a1.3 1.3 0 0 1 .2-2zM8.6 13.8l2.5-1.6 1 1.4-2.5 1.6zm3.8-2.5 2.3-1.5 1 1.4-2.3 1.5z',
    cable: 'M2.5 3.5 21.5 6l-.3 1.6-8.2-1.1V8h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h3V6.2L2.2 5zM8 11v3h8v-3z',
    chair: 'M2.5 3.5 21.5 6l-.3 1.6-8.2-1.1V10h-2V6.2L2.2 5zM7 11h2v4h7a2 2 0 0 1 2 2v3h-2v-3H9a2 2 0 0 1-2-2z',
    boat: 'M11 2h2v3h4l1 5.2 3 1-3 7.3c-1 .5-2 1-3.5 1S13 19 12 18.5c-1 .5-2 1-3.5 1S6 19 6 18.5L3 11.2l3-1L7 5h4zM8.8 7l-.4 2.4L12 8.3l3.6 1.1L15.2 7z'
  };
  M.styleUrls = () => Object.keys(styleCache).map((n) => `${VT}/styles/${n}/style.json`);
  M.oevSvg = (kind, size = 22) => `<svg class="oev-ic" width="${size}" height="${size}" viewBox="-3 -3 30 30" aria-hidden="true"><rect x="-3" y="-3" width="30" height="30" rx="7" fill="${OEV_COL[kind] || '#2563EB'}"/><path d="${ICONS[kind] || ICONS.bus}" fill="#fff" fill-rule="evenodd"/></svg>`;
  function canvasIcon(draw, size) {
    const ratio = Math.min(dpr, 2.5), s = Math.round(size * ratio);
    const c = document.createElement('canvas');
    c.width = c.height = s;
    draw(c.getContext('2d'), s);
    return { img: c.getContext('2d').getImageData(0, 0, s, s), ratio };
  }
  function roundRect(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
  const oevIcon = (kind) => canvasIcon((x, s) => {
    x.fillStyle = '#fff'; roundRect(x, 0, 0, s, s, s * 0.28); x.fill();
    x.fillStyle = OEV_COL[kind]; roundRect(x, s * 0.08, s * 0.08, s * 0.84, s * 0.84, s * 0.22); x.fill();
    x.save(); x.translate(s * 0.17, s * 0.17); x.scale((s * 0.66) / 24, (s * 0.66) / 24);
    x.fillStyle = '#fff'; x.fill(new Path2D(ICONS[kind]), 'evenodd'); x.restore();
  }, 26);
  // Skigebiete: eigenes Abzeichen (blau mit weissem Rand und Skifahrer) und blaues Namensschild
  const SKI_BLUE = '#0B5CAD';
  const skiIcon = () => canvasIcon((x, s) => {
    x.save(); x.shadowColor = 'rgba(15,35,60,0.35)'; x.shadowBlur = s * 0.08; x.shadowOffsetY = s * 0.03;
    x.fillStyle = '#fff'; roundRect(x, s * 0.05, s * 0.04, s * 0.9, s * 0.9, s * 0.28); x.fill(); x.restore();
    const g = x.createLinearGradient(0, 0, 0, s); g.addColorStop(0, '#1C83E6'); g.addColorStop(1, SKI_BLUE);
    x.fillStyle = g; roundRect(x, s * 0.12, s * 0.11, s * 0.76, s * 0.76, s * 0.22); x.fill();
    x.save(); x.translate(s * 0.21, s * 0.19); x.scale((s * 0.58) / 24, (s * 0.58) / 24); x.fillStyle = '#fff'; x.fill(new Path2D(POI_IC.ski[1]), 'evenodd'); x.restore();
  }, 34);
  const skiPill = () => {
    const r = Math.min(dpr, 2.5), q = (v) => Math.round(v * r), w = q(28), h = q(24);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; roundRect(x, 0, 0, w, h, q(9)); x.fill();
    x.fillStyle = SKI_BLUE; roundRect(x, q(1.6), q(1.6), w - q(3.2), h - q(3.2), q(7.6)); x.fill();
    return { img: x.getImageData(0, 0, w, h), opt: { pixelRatio: r, stretchX: [[q(10), q(18)]], stretchY: [[q(9), q(15)]], content: [q(6), q(4), q(22), q(20)] } };
  };
  const sightIcon = () => canvasIcon((x, s) => {
    x.fillStyle = '#fff'; x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, 7); x.fill();
    x.fillStyle = '#EA580C'; x.beginPath(); x.arc(s / 2, s / 2, s * 0.42, 0, 7); x.fill();
    x.save(); x.translate(s * 0.2, s * 0.2); x.scale((s * 0.6) / 24, (s * 0.6) / 24); x.fillStyle = '#fff';
    x.fill(new Path2D('M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z')); x.restore();
  }, 28);

  // Kartensymbole: farbige Medaillons mit weissem Zeichen
  const POI_IC = {
    hut: ['#B45309', 'M12 3 2 11.5h2.8V20h5.2v-5h4v5h5.2v-8.5H22z'],
    whut: ['#92400E', 'M12 4 3 12h2.5v8h13v-8H21zM10 14h4v6h-4z'],
    inn: ['#0F766E', 'M3 6h2v7h7V9h6a3 3 0 0 1 3 3v8h-2v-3H5v3H3zm5.5 2.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z'],
    peak: ['#3F4A5A', 'M1.5 20.5 9 6.5l3.6 6.2 2.4-3.7 7.5 11.5z'],
    hill: ['#4D7C0F', 'M1.5 19.5C5 12 8 9.5 12 9.5s7 2.5 10.5 10z'],
    fall: ['#0284C7', 'M5 3h14v2.5c-1.8 0-2.3 2-4.7 2S12 5.5 12 5.5 11.2 7.5 8.7 7.5 6.8 5.5 5 5.5zM6.5 10h2v10h-2zm4.5 0h2v11h-2zm4.5 0h2v10h-2z'],
    chapel: ['#6D28D9', 'M11 2h2v3h3v2h-3v3l5 3v8h-4v-4a2 2 0 0 0-4 0v4H6v-8l5-3V7H8V5h3z'],
    camp: ['#15803D', 'M12 3 22.5 20.5h-21zm0 6.5-4.6 9h9.2z'],
    view: ['#DB2777', 'M12 5C6.5 5 2.5 12 2.5 12S6.5 19 12 19s9.5-7 9.5-7S17.5 5 12 5zm0 3.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z'],
    ski: ['#0369A1', 'M15 2.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2.4 15.2l19.8 5.4-.5 1.9L1.9 17.1zM9.5 7.5h5.2l2.6 3.4-1.6 1.2-1.6-2-1.4 2.6 2.4 2.4-.4 3.2-2-.5.3-2-3.3-3.2 1.6-3.2H10l-1.8 2.6-1.6-1.1z']
  };
  M.POI_IC = POI_IC;
  const poiIcon = (k) => canvasIcon((x, s) => {
    const [c, d] = POI_IC[k];
    x.fillStyle = '#fff'; x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, 7); x.fill();
    const g = x.createLinearGradient(0, 0, 0, s); g.addColorStop(0, c); g.addColorStop(1, shade(c));
    x.fillStyle = g; x.beginPath(); x.arc(s / 2, s / 2, s * 0.42, 0, 7); x.fill();
    x.save(); x.translate(s * 0.22, s * 0.2); x.scale((s * 0.56) / 24, (s * 0.56) / 24); x.fillStyle = '#fff'; x.fill(new Path2D(d), 'evenodd');
    x.restore();
  }, 26);
  function shade(hex) { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.round(v * 0.72)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }

  const EXAG = 1.3; // überall dieselbe Überhöhung -> kein Springen beim Wechsel

  function addAppLayers() {
    for (const k of Object.keys(OEV_COL)) if (!map.hasImage('oev-' + k)) { const i = oevIcon(k); map.addImage('oev-' + k, i.img, { pixelRatio: i.ratio }); }
    if (!map.hasImage('sight')) { const i = sightIcon(); map.addImage('sight', i.img, { pixelRatio: i.ratio }); }
    if (!map.hasImage('ski-badge')) { const i = skiIcon(); map.addImage('ski-badge', i.img, { pixelRatio: i.ratio }); }
    if (!map.hasImage('ski-pill')) { const i = skiPill(); map.addImage('ski-pill', i.img, i.opt); }
    for (const k of Object.keys(POI_IC)) if (!map.hasImage('poi-' + k)) { const i = poiIcon(k); map.addImage('poi-' + k, i.img, { pixelRatio: i.ratio }); }
    for (const [k, d] of Object.entries(DATA)) if (!map.getSource(k)) map.addSource(k, { type: 'geojson', data: said(k, d), lineMetrics: k === 'route' });
    const add = (l) => { if (!map.getLayer(l.id)) map.addLayer(l); };
    const lineL = { 'line-cap': 'round', 'line-join': 'round' };
    const avaVis = AP.avalanche?.mapOn ? 'visible' : 'none';
    // Schweiz-Rahmen: ausserhalb ein heller Schleier, an der Grenze eine klare Linie (die App gilt nur für die Schweiz)
    add({ id: 'ch-veil', type: 'fill', source: 'chmask', paint: { 'fill-color': M.base === 'photo' ? '#0E1A24' : '#EEF2F5', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.62, 9, 0.55, 12, 0.42], 'fill-antialias': true } });
    const farC = M.base === 'photo' ? '#17242B' : '#E6EBEE';
    add({ id: 'ch-far', type: 'fill', source: 'chfar', paint: { 'fill-color': farC, 'fill-opacity': 1 } });
    add({ id: 'ch-far-soft', type: 'line', source: 'chfar', layout: lineL, paint: { 'line-color': farC, 'line-opacity': 0.9, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 5, 40, 8, 320], 'line-blur': ['interpolate', ['exponential', 2], ['zoom'], 5, 40, 8, 320] } });
    add({ id: 'ch-glow', type: 'line', source: 'chline', layout: lineL, paint: { 'line-color': '#0B1F2A', 'line-opacity': 0.10, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 5, 10, 12], 'line-blur': ['interpolate', ['linear'], ['zoom'], 6, 5, 10, 12] } });
    add({ id: 'ch-edge', type: 'line', source: 'chline', layout: lineL, paint: { 'line-color': '#FFFFFF', 'line-opacity': M.base === 'photo' ? 0.55 : 0.78, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.8, 10, 3, 14, 4] } });
    add({ id: 'ch-line', type: 'line', source: 'chline', layout: lineL, paint: { 'line-color': M.base === 'photo' ? '#F8FAFC' : '#64748B', 'line-opacity': M.base === 'photo' ? 0.72 : 0.52, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.9, 10, 1.3, 14, 1.8] } });
    add({ id: 'ch-out', type: 'symbol', source: 'chout', maxzoom: 7.3, layout: { 'text-field': ['get', 't'], 'text-font': ['Frutiger Neue Condensed Medium'], 'text-size': 10.5, 'text-letter-spacing': 0.05, 'text-max-width': 11, 'text-allow-overlap': false, 'text-pitch-alignment': 'viewport' }, paint: { 'text-color': M.base === 'photo' ? 'rgba(255,255,255,0.46)' : 'rgba(40,52,62,0.44)', 'text-halo-color': M.base === 'photo' ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.7)', 'text-halo-width': 1.2 } });
    add({ id: 'me-acc', type: 'fill', source: 'meacc', paint: { 'fill-color': '#2563EB', 'fill-opacity': 0.13 } });
    add({ id: 'me-acc-line', type: 'line', source: 'meacc', paint: { 'line-color': '#2563EB', 'line-opacity': 0.45, 'line-width': 1 } });
    add({ id: 'slf-fill', type: 'fill', source: 'slf', layout: { visibility: avaVis }, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.38 } });
    if (!map.getSource('vtrail-snow')) map.addSource('vtrail-snow', { type: 'geojson', data: fc([]) });
    if (!map.getLayer('vtrail-snow-dash')) {
      const beforeSnow = map.getLayer('tours-casing') ? 'tours-casing' : undefined;
      map.addLayer({
        id: 'vtrail-snow-dash', type: 'line', source: 'vtrail-snow', minzoom: 9.5,
        layout: { visibility: 'none', 'line-cap': 'butt', 'line-join': 'round' },
        paint: {
          'line-color': M.kind() === 'img' ? '#0F172A' : '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9.5, 1.3, 12, 2.2, 15, 3.1, 18, 4.9],
          'line-dasharray': [1.6, 1.8],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 9.5, 0.5, 11, 0.96]
        }
      }, beforeSnow);
    }
    add({ id: 'slf-line', type: 'line', source: 'slf', layout: { visibility: avaVis }, paint: { 'line-color': '#fff', 'line-width': 1 } });
    // 3.89 / 4.7: Klare, kontrastreiche Touren-Übersicht direkt von ganz oben (auch bei vielen Routen)
    const hov = ['boolean', ['feature-state', 'hover'], false];
    add({ id: 'tours-casing', type: 'line', source: 'tours', paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 5.5, ['case', hov, 5.5, 2.8], 7, ['case', hov, 7.5, 4.2], 10, ['case', hov, 10.5, 6.6], 13, ['case', hov, 13, 8.6]], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 5.5, 0.72, 8.0, 0.92] }, layout: lineL });
    add({ id: 'tours-line', type: 'line', source: 'tours', paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 5.5, ['case', hov, 3.6, 1.6], 7, ['case', hov, 4.6, 2.5], 10, ['case', hov, 6.2, 4.0], 13, ['case', hov, 7.8, 5.2]], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 5.5, 0.82, 8.0, 0.96] }, layout: lineL });
    add({ id: 'tours-name', type: 'symbol', source: 'tourlbl', minzoom: 9.2, layout: { 'text-field': ['get', 'name'], 'text-font': ['Frutiger Neue Condensed Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9.2, 11.5, 14, 13.5], 'text-max-width': 9, 'text-padding': 4, 'text-anchor': 'center', 'symbol-sort-key': ['get', 'rank'], 'text-pitch-alignment': 'viewport' }, paint: { 'text-color': ['get', 'dark'], 'text-halo-color': 'rgba(255,255,255,0.96)', 'text-halo-width': 2.2, 'text-halo-blur': 0.25, 'text-opacity': ['interpolate', ['linear'], ['zoom'], 9.2, 0, 10.0, 1] } });
    // 3.92: Aktive Tour & Route lassen beim Reinzoomen den Wanderweg in der Mitte klar sichtbar (Doppel-Schiene mit transparentem Kern)
    add({ id: 'tourhl-casing', type: 'line', source: 'tourhl', paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 8.5, 10, 10.5, 13, 12], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0.96, 12.6, 0] }, layout: lineL });
    add({ id: 'tourhl-line', type: 'line', source: 'tourhl', paint: { 'line-color': '#FF2E54', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 4.4, 10, 5.6, 13, 7], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0.96, 12.8, 0.16] }, layout: lineL });
    add({ id: 'tourhl-rail-halo', type: 'line', source: 'tourhl', minzoom: 11.2, paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.0, 15, 3.8], 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, 4.6, 15, 6.8], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0, 12.5, 0.82] }, layout: lineL });
    add({ id: 'tourhl-rail', type: 'line', source: 'tourhl', minzoom: 11.2, paint: { 'line-color': '#FF2E54', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.8, 15, 2.2], 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, 5.6, 15, 8.0], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0, 12.5, 0.96] }, layout: lineL });
    const planCol = ['case', ['boolean', ['get', 'provisional'], false], '#0EA5E9', '#0F766E'];
    add({ id: 'plan-casing', type: 'line', source: 'plan', paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 6.5, 14, 9.5], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0.95, 12.6, 0] }, layout: lineL });
    add({ id: 'plan-line', type: 'line', source: 'plan', paint: { 'line-color': planCol, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3.8, 14, 5.4], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0.95, 12.8, 0.14] }, layout: lineL });
    add({ id: 'plan-rail-halo', type: 'line', source: 'plan', minzoom: 11.2, paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.0, 15, 3.6], 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, 4.6, 15, 6.8], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0, 12.5, 0.82] }, layout: lineL });
    add({ id: 'plan-rail', type: 'line', source: 'plan', minzoom: 11.2, paint: { 'line-color': planCol, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.8, 15, 2.2], 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, 5.6, 15, 8.0], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0, 12.5, 0.96] }, layout: lineL });
    add({ id: 'route-glow', type: 'line', source: 'route', minzoom: 11.2, paint: { 'line-color': '#E11D48', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 13, 15, 18], 'line-blur': 2, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0, 12.6, 0.16] }, layout: lineL });
    add({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 6, 12, 9.5], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.2, 0.94, 12.3, 0] }, layout: lineL });
    add({ id: 'route-line', type: 'line', source: 'route', paint: { 'line-color': '#E11D48', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3.6, 12, 5.6], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.2, 0.95, 12.6, 0.08] }, layout: lineL });
    add({ id: 'route-rail-halo', type: 'line', source: 'route', minzoom: 11.0, paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.2, 15, 3.8], 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, 4.8, 15, 7.0], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.2, 0, 12.4, 0.86] }, layout: lineL });
    add({ id: 'route-rail', type: 'line', source: 'route', minzoom: 11.0, paint: { 'line-color': '#E11D48', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.9, 15, 2.3], 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, 5.8, 15, 8.2], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.2, 0, 12.4, 0.96] }, layout: lineL });
    // Pfeile auf der Route: man sieht, in welche Richtung die Tour läuft
    if (!map.hasImage('rarrow')) { const i = canvasIcon((x, sz) => { x.lineJoin = 'round'; x.lineCap = 'round'; x.beginPath(); x.moveTo(sz * 0.32, sz * 0.22); x.lineTo(sz * 0.7, sz * 0.5); x.lineTo(sz * 0.32, sz * 0.78); x.strokeStyle = '#7F1D1D'; x.lineWidth = sz * 0.26; x.stroke(); x.strokeStyle = '#FFFFFF'; x.lineWidth = sz * 0.13; x.stroke(); }, 16); map.addImage('rarrow', i.img, { pixelRatio: i.ratio }); }
    add({ id: 'route-arrow', type: 'symbol', source: 'route', minzoom: 10.5, layout: { 'symbol-placement': 'line', 'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 11, 70, 16, 110], 'icon-image': 'rarrow', 'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.75, 16, 1.05], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map' } });
    // Unterwegs: das geschaffte Stück der Route wird grau, der Punkt zeigt die Stelle im Höhenprofil
    add({ id: 'rdone-line', type: 'line', source: 'rdone', paint: { 'line-color': '#64748B', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5, 12, 8, 15, 11], 'line-opacity': 0.92 }, layout: lineL });
    add({ id: 'recpt-dot', type: 'circle', source: 'recpt', paint: { 'circle-radius': 9, 'circle-color': '#FACC15', 'circle-stroke-color': '#10201A', 'circle-stroke-width': 3 } });
    add({ id: 'track-line', type: 'line', source: 'track', paint: { 'line-color': '#2563EB', 'line-width': 4, 'line-dasharray': [1, 1.5] } });
    // 3D-Häuser (swisstopo-Gebäude mit Höhe), nur im 3D-Modus
    if (!map.getLayer('bld3d')) {
      const before = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      map.addLayer({ id: 'bld3d', type: 'fill-extrusion', source: 'base_v1.0.0', 'source-layer': 'building', minzoom: MOBILE ? 15.2 : 14.5, layout: { visibility: M.bldOn() ? 'visible' : 'none' },
        paint: { 'fill-extrusion-color': M.kind() === 'img' ? '#E7E2DA' : ['match', ['get', 'class'], 'roof', '#D6D3CE', '#E4E0DA'], 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], MOBILE ? 15.2 : 14.5, 0, MOBILE ? 16.0 : 15.3, 0.88], 'fill-extrusion-vertical-gradient': true } }, before);
    }
    const symTxt = { 'text-font': ['Frutiger Neue Condensed Medium'], 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1.3, 'text-justify': 'auto', 'text-padding': 3, 'text-optional': true, 'text-max-width': 8, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' };
    const symPaint = (c) => ({ 'text-color': c, 'text-halo-color': '#fff', 'text-halo-width': 1.6 });
    // Gipfel mit Höhe
    const pk = ['get', 'class'];
    add({ id: 'peaks', type: 'symbol', source: 'base_v1.0.0', 'source-layer': 'mountain_peak', minzoom: 9,
      filter: ['all', ['has', 'name'], ['any', ['in', pk, ['literal', ['main_peak', 'alpine_peak']]], ['all', ['in', pk, ['literal', ['peak', 'main_hill']]], ['>=', ['zoom'], 11.5]], ['all', ['==', pk, 'hill'], ['>=', ['zoom'], 13]]]],
      layout: { ...symTxt, 'icon-image': ['match', pk, ['main_hill', 'hill'], 'poi-hill', 'poi-peak'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.55, 13, 0.85], 'symbol-sort-key': ['coalesce', ['get', 'rank'], 9],
        'text-field': ['step', ['zoom'], '', 10.5, ['format', ['get', 'name'], {}, '\n', {}, ['concat', ['to-string', ['round', ['coalesce', ['get', 'ele'], 0]]], ' m'], { 'font-scale': 0.85 }]], 'text-size': 12 },
      paint: symPaint('#1F2937') });
    // Hütten (eigene Liste) und Orte aus der swisstopo-Karte
    // Berggasthäuser gibt es viele: erst von nahem zeigen, Hütten schon früher
    add({ id: 'huts', type: 'symbol', source: 'huts', minzoom: 9.5, filter: ['any', ['!=', ['get', 'typ'], 2], ['>=', ['zoom'], 12]],
      layout: { ...symTxt, 'icon-image': 'poi-hut', 'icon-size': ['interpolate', ['linear'], ['zoom'], 9.5, 0.6, 13, 0.9], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 11.5, ['get', 'name']], 'text-size': 12 },
      paint: symPaint('#78350F') });
    const pc = ['get', 'class'], ps = ['get', 'subclass'];
    add({ id: 'pois2', type: 'symbol', source: 'base_v1.0.0', 'source-layer': 'poi', minzoom: 12,
      filter: ['all', ['has', 'name'], ['any',
        ['==', ps, 'wilderness_hut'],
        ['all', ['==', ps, 'inn'], ['>=', ['zoom'], 13.5]],
        ['==', pc, 'waterfall'], ['==', pc, 'campsite'], ['==', pc, 'attraction'], ['==', pc, 'viewpoint'],
        ['all', ['==', pc, 'place_of_worship'], ['>=', ['zoom'], 14]]]],
      layout: { ...symTxt, 'icon-image': ['case', ['==', ps, 'wilderness_hut'], 'poi-whut', ['==', ps, 'inn'], 'poi-inn', ['==', pc, 'waterfall'], 'poi-fall', ['==', pc, 'campsite'], 'poi-camp', ['==', pc, 'place_of_worship'], 'poi-chapel', 'poi-view'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.62, 15, 0.9], 'text-field': ['step', ['zoom'], '', 13.5, ['get', 'name']], 'text-size': 11.5 },
      paint: symPaint('#334155') });
    // Skigebiete (Winter): Symbol + Name, antippen = Ortsansicht
    // Skigebiete: Symbol immer sichtbar (auch in der Übersicht), Namen nach Grösse, solange Platz ist
    // Abzeichen zuerst, das Namensschild liegt darüber (bleibt lesbar). Ab Zoom 10.3 mit Höhe von Tal bis Gipfel.
    add({ id: 'ski-pt', type: 'symbol', source: 'ski', layout: { visibility: 'none', 'icon-image': 'ski-badge',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 6, ['case', ['>=', ['get', 'km'], 80], 0.72, 0.6], 9, ['case', ['>=', ['get', 'km'], 80], 0.95, 0.85], 13, 1.1],
      'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['-', 0, ['get', 'km']], 'icon-pitch-alignment': 'viewport' } });
    add({ id: 'ski-txt', type: 'symbol', source: 'ski', minzoom: 7.4, layout: { visibility: 'none',
      'text-field': ['step', ['zoom'], ['get', 'short'], 10.3, ['format', ['get', 'short'], {}, '\n', {}, ['get', 'range'], { 'font-scale': 0.8 }]],
      'text-font': ['Frutiger Neue Condensed Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 7.4, 11, 10, 12.5, 13, 14], 'text-line-height': 1.15,
      'text-anchor': 'top', 'text-offset': [0, 1.45], 'text-padding': 4, 'text-max-width': 14, 'symbol-sort-key': ['-', 0, ['get', 'km']],
      'icon-image': 'ski-pill', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 7, 2, 7], 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
      paint: { 'text-color': '#FFFFFF' } });
    // Weit draussen nur Stationen mit Schnee, sonst verdecken die vielen «0» im Flachland die Berge; tiefer Schnee liegt oben
    const snowF = ['any', ['>=', ['zoom'], 8], ['>', ['get', 'cm'], 0]];
    add({ id: 'snow-pts', type: 'circle', source: 'snow', filter: snowF, layout: { 'circle-sort-key': ['get', 'cm'] }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 11, 11, 15], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    add({ id: 'snow-txt', type: 'symbol', source: 'snow', filter: snowF, layout: { 'symbol-sort-key': ['get', 'cm'], 'text-field': ['get', 'label'], 'text-font': ['Frutiger Neue Condensed Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10.5, 11, 13], 'text-allow-overlap': true, 'text-pitch-alignment': 'viewport' }, paint: { 'text-color': '#0B2540' } });
    // Landeskarte: unsichtbare, billige Kreise zum Antippen statt unsichtbarer Schrift-Ebenen (spart Rechenzeit beim Zoomen)
    for (const id of ['peaks', 'huts', 'pois2']) {
      const l = map.getLayer(id); if (!l || map.getLayer(id + '-tap')) continue;
      const d = map.getStyle().layers.find((x) => x.id === id);
      map.addLayer({ id: id + '-tap', type: 'circle', source: d.source, ...(d['source-layer'] ? { 'source-layer': d['source-layer'] } : {}), minzoom: d.minzoom || 0, ...(d.filter ? { filter: d.filter } : {}), layout: { visibility: 'none' }, paint: { 'circle-radius': 12, 'circle-opacity': 0, 'circle-stroke-opacity': 0 } });
    }
    add({ id: 'sights', type: 'symbol', source: 'sights', layout: { 'icon-image': 'sight', 'icon-size': ['interpolate', ['linear'], ['zoom'], 7, 0.62, 12, 0.95], 'icon-allow-overlap': true, 'symbol-sort-key': ['get', 'rank'], 'text-field': ['step', ['zoom'], '', 9.5, ['get', 'name']], 'text-font': ['Frutiger Neue Condensed Medium'], 'text-size': 12.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1.45, 'text-justify': 'auto', 'text-optional': true, 'text-max-width': 8, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' }, paint: { 'text-color': '#7C2D12', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
    // ÖV-Haltestellen aus der swisstopo-Vektorkarte: standardmässig AUS (über Karte 1-Tipp einschaltbar), kompakt & sauber skaliert
    const sub = ['get', 'subclass'];
    const isTrain = ['==', sub, 'railway_station'];
    const isLift = ['in', sub, ['literal', ['cable_car_station', 'gondola_station', 'funicular_stop', 'chair_lift_station', 'ferry_terminal']]];
    add({
      id: 'oev', type: 'symbol', source: 'base_v1.0.0', 'source-layer': 'poi', minzoom: 7.0,
      filter: ['all', ['has', 'station_id'], ['in', sub, ['literal', Object.keys(OEV)]], ['any', isTrain, isLift, ['>=', ['zoom'], 10.5]]],
      layout: {
        // swisstopo zählt Zahnradbahnen (BOB, WAB, Rigi …) als «funicular»: nur echte Standseilbahnen lila, sonst Zug
        'icon-image': ['case', ['all', ['==', sub, 'funicular_stop'], ['!', ['any', ...['bahn', 'seil', 'funi', 'gurten', 'niesen', 'stoos', 'marzili', 'harder', 'giessbach', 'reichenbach', 'muottas', 'sonnenberg', 'dolder', 'bürgenstock', 'braunwald', 'ritom', 'allmend'].map((w) => ['in', w, ['downcase', ['coalesce', ['get', 'name'], '']]])]]], 'oev-train',
          ['match', sub, ...Object.entries(OEV).flatMap(([k, v]) => [k, 'oev-' + v]), 'oev-bus']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 7.0, 0.48, 9.5, 0.60, 12, 0.72, 16, 0.84],
        'icon-padding': 4,
        'symbol-sort-key': ['case', isTrain, 0, isLift, 1, 2],
        'text-field': ['step', ['zoom'], '', 10.2, ['case', ['any', isTrain, isLift], ['get', 'name'], ''], 12.4, ['get', 'name']],
        'text-font': ['Frutiger Neue Condensed Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10.2, 10.5, 14, 12], 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': ['interpolate', ['linear'], ['zoom'], 7, 0.85, 12, 1.05, 16, 1.15], 'text-justify': 'auto', 'text-padding': 4, 'text-optional': true, 'text-max-width': 8.5,
        'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport'
      },
      paint: { 'text-color': '#10201A', 'text-halo-color': 'rgba(255,255,255,0.96)', 'text-halo-width': 1.8 }
    });
    // Wichtige Bahnhöfe schon weit draussen (die Vektorkarte hat unter Zoom 13 kaum Haltestellen)
    // 3.56/3.84: ALLE ÖV-Haltestellen aus der offiziellen BAV-Liste (data/stops.json), kompakt & ohne Überladung
    if (!map.getSource('mainst')) {
      map.addSource('mainst', { type: 'geojson', data: fc(MAIN_ST.map(([n, x, y, ic, id]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [x, y] }, properties: { name: n, station_id: id, k: ic === 'cableway' ? 'cable' : ic === 'bus' ? 'bus' : 'train' } }))) });
      const PRIO = ['match', ['get', 'k'], 'train', 0, 'cable', 1, 'funi', 1, 'chair', 2, 'boat', 2, 'tram', 3, 4];
      add({ id: 'oev-main', type: 'symbol', source: 'mainst', minzoom: 12,
        layout: { 'icon-image': ['concat', 'oev-', ['get', 'k']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.70, 16, 0.84], 'icon-allow-overlap': false, 'icon-padding': 4, 'symbol-sort-key': PRIO,
          'text-field': ['step', ['zoom'], '', 12.6, ['get', 'name']], 'text-font': ['Frutiger Neue Condensed Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12.6, 11, 16, 12], 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 1.05, 'text-optional': true, 'text-justify': 'auto', 'text-padding': 4, 'text-max-width': 8.5, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#10201A', 'text-halo-color': 'rgba(255,255,255,0.96)', 'text-halo-width': 1.8 } });
      // 3.60: die 27'000 Haltestellen (1,5 MB) erst laden, wenn man nah genug ist (Ebene ab Zoom 12) -> schnellerer Start
      const fillStops = () => { M.stopsReady = M.loadStops().then((f) => map.getSource('mainst')?.setData(f)).catch(() => {}); };
      if (M._stopsFc || map.getZoom() >= 10.5) fillStops();
      else if (!M._stopsWait) {
        M._stopsWait = true;
        const onZ = () => { if (map.getZoom() >= 10.5) { map.off('zoomend', onZ); M._stopsWait = false; fillStops(); } };
        map.on('zoomend', onZ);
      }
    }
    // Bahnhöfe und Bergbahnen ab Zoom 10 immer zeigen (nie von Ortsnamen verdeckt, z. B. Luzern Bahnhof unter «LUZERN»)
    {
      const L0 = map.getStyle().layers.find((x) => x.id === 'oev');
      if (L0 && !map.getLayer('oev-rail')) {
        map.setFilter('oev', ['all', L0.filter, ['any', ['<', ['zoom'], 10], ['!', ['any', isTrain, isLift]]]]);
        add({ id: 'oev-rail', type: 'symbol', source: 'base_v1.0.0', 'source-layer': 'poi', minzoom: 10,
          filter: ['all', ['has', 'station_id'], ['any', isTrain, isLift]],
          layout: { ...L0.layout, 'icon-allow-overlap': true, 'symbol-z-order': 'source', 'text-field': ['get', 'name'] },
          paint: { ...L0.paint, 'text-color': '#0B1A14' } });
      }
    }
    M.applyOverlays();
    if (M.is3d) map.setTerrain({ source: 'dem', exaggeration: EXAG });
    AP.emit('map:style');
  }

  const SAY = ['tourlbl', 'chout', 'sights', 'snow', 'reports', 'water', 'plan'], SAYK = ['name', 't', 'label', 'short'];
  const said = (src, d) => (AP.i18n.get() === 'de' || !SAY.includes(src) || !d?.features ? d : { ...d, features: d.features.map((f) => { const p = { ...f.properties }; for (const k of SAYK) if (typeof p[k] === 'string') p[k] = AP.i18n.t(p[k]); return { ...f, properties: p }; }) });
  M.setData = (src, data) => { DATA[src] = data; if (map && map.getSource(src)) map.getSource(src).setData(said(src, data)); };
  AP.on('lang', () => { for (const s of SAY) if (DATA[s]?.features?.length) M.setData(s, DATA[s]); });

  let styleToken = 0;
  M.applyStyle = async () => {
    const tok = ++styleToken;
    const st = wrapStyle(await buildStyle());
    if (tok !== styleToken) return;
    M.curKind = M.kind();
    // Landeskarte nicht weiter als ihre echte Auflösung vergrössern (sonst leere oder verpixelte Kacheln)
    map.setMaxZoom(M.curKind === 'lk' ? 17.5 : 18.5);
    map.setStyle(st, { diff: false });
  };

  M.init = () => {
    globalThis.__apLodScale = 1;
    try { M.initProto(); } catch (e) {}
    // Auf dem Handy: parallele Requests sauber begrenzen + veraltete Zoom-Kacheln sofort abbrechen -> kein Hängen, kein Flackern, 2x schnelleres Laden!
    try { maplibregl.setMaxParallelImageRequests(MOBILE ? 6 : 20); } catch (e) {}
    try {
      map = M.gl = new maplibregl.Map({
        container: 'map',
        style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#2B3A2E' } }] },
        center: [8.23, 46.78], zoom: MOBILE ? 7.0 : 7.4, minZoom: 5, maxZoom: 18.5, maxPitch: 62,
        pixelRatio: M.prMax(),
        maxTileCacheZoomLevels: MOBILE ? 4 : 7,
        maxTileCacheSize: MOBILE ? 64 : 180,
        antialias: !MOBILE,
        refreshExpiredTiles: false,
        renderWorldCopies: false,
        trackResize: true,
        attributionControl: { compact: true },
        locale: { 'Map.Title': 'Karte', 'AttributionControl.ToggleAttribution': 'Quellen der Karte', 'AttributionControl.MapFeedback': 'Rückmeldung zur Karte', 'Marker.Title': 'Punkt auf der Karte', 'Popup.Close': 'Schliessen' },
        fadeDuration: MOBILE ? 0 : 80,
        cancelPendingTileRequestsWhileZooming: MOBILE,
        dragRotate: true, touchPitch: true
      });
      // 3.59: auch später hinzugefügte Quellen (3D-Gelände usw.) über «aptile://» laden
      { const addSrc = map.addSource.bind(map); map.addSource = (id, src) => addSrc(id, M.wrapSrc(src)); }
      // 3.64: Kamera-Rand als einmaliger Versatz statt als bleibender Karten-Rand. MapLibre addiert den alten Rand sonst bei
      // jedem weiteren Flug dazu, bis die Karte auf dem Handy gar nicht mehr auf Touren oder Orte zoomt.
      ['flyTo', 'easeTo'].forEach((fn) => {
        const orig = map[fn].bind(map);
        map[fn] = (o, ev) => {
          if (!o || !o.padding || typeof o.padding !== 'object') return orig(o, ev);
          const { padding: p, offset, ...rest } = o, ox = offset ? (offset.x ?? offset[0] ?? 0) : 0, oy = offset ? (offset.y ?? offset[1] ?? 0) : 0;
          return orig({ ...rest, offset: [ox + ((p.left || 0) - (p.right || 0)) / 2, oy + ((p.top || 0) - (p.bottom || 0)) / 2] }, ev);
        };
      });
      // WebGL-Kontextverlust auf Android WebView sauber abfangen & automatisch wiederherstellen (kein dauerhaftes Einfrieren!)
      const cv = map.getCanvas();
      cv.style.touchAction = 'none';
      cv.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); }, false);
      cv.addEventListener('webglcontextrestored', () => { try { map.resize(); M.applyStyle(); } catch (e) {} }, false);
      // Android Touch-Guard: falls ein Multi-Touch-Gesture abgebrochen wird, Map-Interaktion sofort entsperren
      cv.addEventListener('touchcancel', () => { try { map.stop(); } catch (e) {} }, { passive: true });
    } catch (e) {
      /* Ohne WebGL: App bleibt bedienbar (Touren, Wetter, Notruf), nur die Karte fehlt */
      M.noGL = true;
      const d = new Proxy(function () {}, { get: (t, k) => (k === 'then' || typeof k === 'symbol' ? undefined : k === 'loaded' || k === 'isStyleLoaded' ? () => false : k === 'valueOf' ? () => 0 : k === 'toString' ? () => '' : d), apply: () => d });
      map = M.gl = d;
      document.body.classList.add('nogl');
      document.getElementById('map').innerHTML = '<div class="nogl-msg"><span><b>Dieses Gerät kann die Karte nicht zeigen.</b><br>Touren, Wetter und Notruf gehen trotzdem. Meist hilft ein neuerer Browser.</span></div>';
    }
    map.touchZoomRotate.enableRotation();
    // Automatisch flüssig (nur Desktop): auf Mobilgeräten NIE setPixelRatio zur Laufzeit ändern, da WebGL-Buffer-Resize Flackern auslöst!
    if (!MOBILE) {
      let fr = [], raf = 0, last = 0, slow = 0, fast = 0;
      const tick = (t) => { if (last) fr.push(t - last); last = t; raf = requestAnimationFrame(tick); };
      map.on('movestart', () => { fr = []; last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); });
      map.on('moveend', () => {
        cancelAnimationFrame(raf); if (fr.length < 12 || M.sharp()) return;
        fr.sort((a, b) => a - b); const med = fr[fr.length >> 1];
        slow = med > 30 ? slow + 1 : 0;
        fast = med < 20 ? fast + 1 : 0;
        const pr = map.getPixelRatio(), max = M.prMax();
        if (slow >= 2 && pr > 1.25) { map.setPixelRatio(Math.max(1.25, Math.round((pr - 0.25) * 100) / 100)); slow = 0; fast = 0; }
        else if (fast >= 3 && pr < max) { map.setPixelRatio(Math.min(max, Math.round((pr + 0.25) * 100) / 100)); fast = 0; }
      });
    }
    // 3D-Terrain ohne ruckartiges Ein-/Ausschalten beim Zoomen (verhindert Flackern!)
    const syncTerrainZoom = () => {};
    map.on('zoomend', syncTerrainZoom);
    // MapLibre 4.7 lässt nach jeder Kamerafahrt die Höhe des Blickpunkts eingefroren, oft auf 0 m: dann schaut die Karte unter den Berg, also am Ort vorbei
    map.on('moveend', () => { if (map.terrain && map._elevationFreeze && !map.isMoving()) { map._elevationFreeze = false; map.triggerRepaint(); } });
    // 3D: Kamera hält bei jedem Bild weich Abstand zum Gelände (statt nachträglich zu springen) -> nie mehr durch Berge
    if (!M.noGL) map.transformCameraUpdate = (tr) => {
      const t = map.terrain;
      if (!t || orbitRaf) return {};
      try {
        const cp = tr.getCameraPosition();
        const g = t.getElevationForLngLatZoom(cp.lngLat, tr.zoom);
        const clear = tr.zoom >= 15 ? 90 : tr.zoom >= 13 ? 160 : 260;
        if (!Number.isFinite(g) || cp.altitude >= g + clear) return {};
        const o = map.calculateCameraOptionsFromTo(cp.lngLat, g + clear, tr.center, tr.elevation);
        if (!Number.isFinite(o.pitch) || !Number.isFinite(o.zoom)) return {};
        return { pitch: Math.min(tr.pitch, o.pitch), zoom: o.zoom };
      } catch (e) { return {}; }
    };
    map.on('style.load', () => {
      addAppLayers();
      if (!M.loaded) { M.loaded = true; AP.emit('map:ready'); }
    });
    M.applyStyle();
    // Schweizer Grenze laden: Schleier ausserhalb + Zoom- und Verschiebe-Grenzen passend zum Bildschirm
    fetch('data/ch-border.json').then((r) => r.json()).then((f) => {
      const ring = f.geometry.coordinates[0];
      M.chRing = ring;
      M.setData('chmask', fc([{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-2, 38], [20, 38], [20, 55], [-2, 55], [-2, 38]], ring.slice().reverse()] } }]));
      M.setData('chline', fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } }]));
      // Weiter aussen: weich abgerundeter, ruhiger Rand statt abgeschnittener Karte
      const oval = []; for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a); const k = Math.pow(Math.pow(Math.abs(c), 3) + Math.pow(Math.abs(sn), 3), -1 / 3); oval.push([8.23 + 3.3 * c * k, 46.82 + 1.45 * sn * k]); }
      M.setData('chfar', fc([{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-20, 30], [40, 30], [40, 65], [-20, 65], [-20, 30]], oval.reverse()] } }]));
      const t = 'Ausserhalb der Schweiz\nkeine App-Daten';
      M.setData('chout', fc([[7.0, 48.18], [11.05, 46.95], [7.6, 45.28], [5.22, 46.75]].map((c) => ({ type: 'Feature', properties: { t }, geometry: { type: 'Point', coordinates: c } }))));
    }).catch(() => {});
    M.fitCH();
    let rsT = 0;
    addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(M.fitCH, 200); }, { passive: true });
    // Skigebiete für die Karte
    AP.data.skiAreas().then((list) => {
      M.setData('ski', fc(list.map((r) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r[3], r[2]] }, properties: { name: r[0], short: r[0].split(/ \(| – | - /)[0], max: r[5] || r[4], km: r[6] || 0, range: r[5] ? `${AP.fmtNum(r[4])}–${AP.fmtNum(r[5])} m` : `ab ${AP.fmtNum(r[4])} m` } }))));
    }).catch(() => {});
    // Pisten-Ebene nicht erreichbar: einmal melden und ausblenden
    let pisteErr = 0;
    // Pistenlinien nicht erreichbar: Bahnen von swisstopo bleiben, nur einmal Hinweis
    map.on('error', (e) => { if (e?.sourceId === 'pistes' && ++pisteErr === 6) AP.toast('Pistenlinien gerade nicht erreichbar, Bahnen und Lifte werden weiter gezeigt'); });
    watchPic();
    AP.data.ready.then(() => {
      const huts = AP.data.poi?.huts || [];
      M.setData('huts', fc(huts.map((h) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [h[2], h[1]] }, properties: { name: h[0], ele: h[3], typ: h[4] } }))));
    });
    // Antippen: immer passende Infos
    map.on('click', (e) => {
      if (AP.reports?.pickTap?.([e.lngLat.lng, e.lngLat.lat])) return; // gerade wird eine Stelle für eine Wegmeldung gewählt
      if (AP.offline?._closeFrame) return; // gerade wird ein Offline-Ausschnitt gewählt
      if (AP.app.view === 'radar') return AP.emit('radar:tap', [e.lngLat.lng, e.lngLat.lat]);
      if (AP.street?.on) return AP.street.at([e.lngLat.lng, e.lngLat.lat], e.point);
      if (AP.plan?.active) return AP.plan.tap([e.lngLat.lng, e.lngLat.lat]);
      M.stopOrbit();
      if (AP.app.view === 'discover' && AP.where?.tap([e.lngLat.lng, e.lngLat.lat])) return;
      const pad = MOBILE ? 18 : 12, box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
      const vis = (l) => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none';
      const layers = ['ski-pt', 'ski-txt', 'oev', 'oev-rail', 'oev-main', 'sights', 'huts', 'peaks', 'pois2', 'huts-tap', 'peaks-tap', 'pois2-tap', 'snow-pts', 'tours-line'].filter(vis);
      // das nächstgelegene Symbol zuerst (nicht irgendeins im Fangbereich)
      const near = (a) => { const g = a.geometry; if (g.type !== 'Point') return 1e9; const q = map.project(g.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y); };
      const cand = layers.length ? map.queryRenderedFeatures(box, { layers }) : [];
      const pts = cand.filter((x) => x.geometry.type === 'Point').sort((a, b) => near(a) - near(b));
      const f = pts[0] || cand[0] || (vis('slf-fill') ? map.queryRenderedFeatures(e.point, { layers: ['slf-fill'] })[0] : null);
      if (f) {
        const p = f.properties;
        if (/-tap$/.test(f.layer.id)) f.layer = { ...f.layer, id: f.layer.id.replace(/-tap$/, '') };
        if (f.layer.id === 'oev-main') return AP.app.go('station', { id: String(p.station_id), name: p.name, ll: f.geometry.coordinates, kind: p.k });
        if (f.layer.id === 'oev' || f.layer.id === 'oev-rail') return AP.app.go('station', { id: String(p.station_id), name: p.name, ll: f.geometry.coordinates, kind: p.subclass === 'funicular_stop' && !/bahn|seil|funi|gurten|niesen|stoos|marzili|harder|giessbach|reichenbach|muottas|sonnenberg|dolder|bürgenstock|braunwald|ritom|allmend/i.test(p.name || '') ? 'train' : OEV[p.subclass] });
        if (f.layer.id === 'sights') return AP.app.go('place', { sight: p.id });
        if (f.layer.id === 'huts') return AP.app.go('place', { ll: f.geometry.coordinates, name: p.name, ele: p.ele, type: 'hut', typ: p.typ });
        if (f.layer.id === 'peaks' || f.layer.id === 'pois2') return AP.app.go('place', { ll: f.geometry.coordinates, name: p.name, ele: p.ele, type: f.layer.id === 'peaks' ? 'mountain_peak' : 'poi', cls: p.subclass || p.class });
        if (f.layer.id === 'snow-pts') return AP.snow?.tap(p);
        if (f.layer.id === 'ski-pt' || f.layer.id === 'ski-txt') return AP.app.go('place', { ll: f.geometry.coordinates, name: p.name, ele: p.max, type: 'ski' });
        if (f.layer.id === 'slf-fill') return AP.avalanche.detail(p, [e.lngLat.lng, e.lngLat.lat]);
        if (f.layer.id === 'tours-line' && p.key) {
          // 3.59 Handy, Karte «Alle Touren»: erstes Antippen zeigt Name + hebt Linie hervor, zweites öffnet
          if (MOBILE && AP.app.view === 'map' && M._tourTip && f.id !== M._tipId) { M._tipId = f.id; return M._tourTip(f, e.lngLat, true); }
          M._tipId = null; M.tourHoverOff?.();
          return AP.emit('tour:tap', p.key);
        }
      }
      if (M._tipId != null) { M._tipId = null; M.tourHoverOff?.(); return; }
      // Gipfel, Orte, Seen aus der Vektorkarte
      const named = map.queryRenderedFeatures(box).find((x) => x.layer.type === 'symbol' && ['mountain_peak', 'place', 'water_name', 'poi', 'park', 'area_name', 'aerodrome_label'].includes(x.sourceLayer) && x.properties.name);
      if (named) return AP.app.go('place', { ll: named.geometry.type === 'Point' ? named.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat], name: named.properties.name, ele: named.properties.ele, type: named.sourceLayer, cls: named.properties.class });
      // leere Stelle: wie swisstopo nichts öffnen, nur kurzer Hinweis beim ersten Mal
      if (!AP.store.get('lpHint', false)) { AP.store.set('lpHint', true); AP.toast('Lange drücken: Höhe und Koordinaten'); }
    });
    // Lange drücken: Ort mit Höhe und Koordinaten (wie swisstopo)
    let lp = null;
    const lpOpen = (pt) => { if (AP.plan?.active || document.body.classList.contains('rep-pick')) return; const ll = map.unproject(pt); M.pin([ll.lng, ll.lat]); AP.app.go('place', { ll: [ll.lng, ll.lat], pin: true }); };
    map.on('touchstart', (e) => {
      clearTimeout(lp?.t); if (e.originalEvent.touches.length !== 1) { lp = null; return; }
      const pt = e.point; lp = { pt, t: setTimeout(() => { lp = null; navigator.vibrate?.(15); lpOpen(pt); }, 550) };
    });
    map.on('touchmove', (e) => { if (lp && (Math.abs(e.point.x - lp.pt.x) > 10 || Math.abs(e.point.y - lp.pt.y) > 10)) { clearTimeout(lp.t); lp = null; } });
    ['touchend', 'touchcancel', 'movestart', 'zoomstart'].forEach((ev) => map.on(ev, () => { if (lp) { clearTimeout(lp.t); lp = null; } }));
    map.on('contextmenu', (e) => { if (!MOBILE) lpOpen(e.point); });
    // Massstab wie bei swisstopo + flüssiger Bewegungs-Status für 60fps-Handy-Rendering
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: 'metric' }), 'top-left');
    let mvT = 0;
    map.on('movestart', () => { clearTimeout(mvT); document.body.classList.add('map-moving'); });
    map.on('moveend', () => {
      clearTimeout(mvT);
      mvT = setTimeout(() => document.body.classList.remove('map-moving'), 120);
      const sc = document.querySelector('.maplibregl-ctrl-scale');
      if (sc) sc.style.visibility = /NaN/.test(sc.textContent) ? 'hidden' : '';
    });
    // Kompass erscheint, sobald die Karte gedreht ist
    // 3.87: Live-Webcams-Knopf direkt oben rechts (Sommer & Winter)
    const bcam = AP.$('#btnCams');
    if (bcam) {
      bcam.innerHTML = AP.ic('camera', 20);
      const syncCamBtn = (on) => { bcam.classList.toggle('on', !!on); bcam.setAttribute('aria-pressed', String(!!on)); };
      AP.on('webcams', syncCamBtn);
      bcam.onclick = () => {
        AP.haptic?.(6);
        const on = !AP.webcams?.on;
        AP.webcams?.toggle?.(on);
        if (on) AP.toast('414 Live-Webcams auf der Karte eingeblendet', 2600);
      };
    }
    const bn = AP.$('#btnNorth');
    if (bn) {
      bn.onclick = () => { if (M.follow === 'compass') M.setFollow('follow'); map.easeTo({ bearing: 0, pitch: M.is3d ? map.getPitch() : 0 }); };
      const upd = () => { const b = map.getBearing(); bn.classList.toggle('off', Math.abs(b) < 0.5 && M.follow !== 'compass'); bn.firstElementChild && (bn.firstElementChild.style.transform = `rotate(${-b}deg)`); };
      map.on('rotate', upd); upd();
    }
    // Verschieben beendet das Mitführen
    map.on('dragstart', () => { if (M.follow) M.setFollow(null); });
    let hovId = null, tip = null;
    const OP_LINE = ['interpolate', ['linear'], ['zoom'], 6.8, 0.6, 8.5, 0.96];
    const OP_CASE = ['interpolate', ['linear'], ['zoom'], 6.8, 0.45, 8.5, 0.92];
    const hv = ['boolean', ['feature-state', 'hover'], false];
    let dimmed = false;
    const dim = (on) => {
      if (on === dimmed || !map.getLayer('tours-line')) return; dimmed = on;
      map.setPaintProperty('tours-line', 'line-opacity', on ? ['case', hv, 1, 0.22] : OP_LINE);
      map.setPaintProperty('tours-casing', 'line-opacity', on ? ['case', hv, 1, 0.18] : OP_CASE);
      if (map.getLayer('tours-name')) map.setPaintProperty('tours-name', 'text-opacity', on ? ['case', ['==', ['get', 'key'], M._focusKey || ''], 1, 0.25] : ['interpolate', ['linear'], ['zoom'], 10.4, 0, 11, 1]);
    };
    const hovOff = () => { if (hovId != null) map.setFeatureState({ source: 'tours', id: hovId }, { hover: false }); hovId = null; tip?.remove(); tip = null; M._focusKey = null; dim(false); AP.emit('tour:hl', null); };
    M.tourHoverOff = hovOff;
    // 3.63: eine Tour aus der Liste hervorheben (andere blass), ohne Popup
    M.tourFocus = (key) => {
      if (!key) return hovOff();
      const i = M.toursShown.findIndex((x) => x.key === key);
      if (i < 0) return;
      if (hovId != null) map.setFeatureState({ source: 'tours', id: hovId }, { hover: false });
      tip?.remove(); tip = null;
      hovId = i + 1; M._focusKey = key;
      map.setFeatureState({ source: 'tours', id: hovId }, { hover: true });
      dimmed = false; dim(true);
    };
    map.on('mousemove', (e) => {
      if (AP.plan?.active) {
        map.getCanvas().style.cursor = AP.plan.drawing ? 'crosshair' : '';
        return hovOff();
      }
      const layers = ['oev', 'oev-rail', 'oev-main', 'sights', 'huts', 'peaks', 'pois2', 'tours-line', 'ski-pt', 'ski-txt'].filter((l) => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
      if (!layers.length) return hovOff();
      const hit = map.queryRenderedFeatures([[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]], { layers });
      map.getCanvas().style.cursor = hit.length ? 'pointer' : '';
      // 3.59: Tour unter der Maus hervorheben und Namen zeigen
      const tf = hit.find((x) => x.layer.id === 'tours-line');
      if (!tf || hit.some((x) => x.geometry.type === 'Point')) return hovOff();
      if (tf.id === hovId) { tip?.setLngLat(e.lngLat); return; }
      showTip(tf, e.lngLat, false);
    });
    // Name, Anstrengung, Länge der Tour als kleine Glas-Karte (Handy: mit «Öffnen»)
    const showTip = (tf, ll, btn) => {
      hovOff(); hovId = tf.id; M._focusKey = tf.properties.key;
      map.setFeatureState({ source: 'tours', id: hovId }, { hover: true });
      dimmed = false; dim(true); AP.emit('tour:hl', tf.properties.key);
      const t = M.toursShown.find((x) => x.key === tf.properties.key);
      if (!t) return;
      const box = document.createElement('div');
      box.className = 'tour-tip' + (btn ? ' tt-btn' : '');
      const shapeLbl = t.winter
        ? ({ skitour: 'Skitour', snowshoe: 'Schneeschuh', winterhike: 'Winterwandern' }[t.kind] || 'Wintertour') + (t.loop ? ' · Rundtour' : t.back || t.retour ? ' · Hin & zurück' : ' · A → B')
        : (t.loop ? 'Rundtour' : t.back || t.retour ? 'Hin & zurück' : 'A → B');
      box.innerHTML = `<b>${AP.esc(t.name || t.t || '')}</b><span><i style="background:${tf.properties.color}"></i>${AP.esc(shapeLbl)} · ${AP.fmtKm(t.km)} · ${AP.fmtMin(AP.data.time(t))}${t.up ? ` · ↑ ${AP.fmtNum(t.up)} m` : ''}</span>${btn ? '<button type="button" class="tt-open">Tour öffnen ›</button>' : ''}`;
      if (btn) box.onclick = (ev) => { ev.stopPropagation(); hovOff(); AP.emit('tour:tap', t.key); };
      tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'tour-tip-pop', maxWidth: '280px' }).setLngLat(ll).setDOMContent(box).addTo(map);
    };
    M._tourTip = showTip;
    map.getCanvas().addEventListener('mouseleave', () => hovOff());
    AP.$('#btn3d').classList.toggle('on', M.is3d);
    AP.$('#btn3d').setAttribute('aria-pressed', String(!!M.is3d));
    AP.$('#btn3d').onclick = () => M.set3d(!M.is3d);
    // (3.62: toter #btnMap-Code entfernt, Knopf gibt es nicht mehr)
    AP.$('#btnLocate').innerHTML = AP.ic('locate');
    AP.$('#btnLocate').onclick = () => M.locateBtn();
    const bp = AP.$('#btnPlan');
    if (bp) {
      bp.innerHTML = AP.ic('pen');
      bp.setAttribute('aria-label', 'Route zeichnen');
      bp.title = 'Route zeichnen';
      const setMode = (v) => {
        const on = v === 'plan' || !!AP.plan?.active;
        bp.classList.toggle('on', on);
        bp.setAttribute('aria-pressed', String(on));
      };
      bp.onclick = () => {
        if (AP.plan?.active) AP.plan.cancel();
        else AP.plan.start({ free: true });
      };
      AP.on('view', setMode);
      setMode(AP.app?.view);
    }
    AP.on('season', () => { summerWays(); M.applyStyle(); });
  };

  M.whenReady = (fn) => (M.loaded ? fn() : AP.on('map:ready', fn));

  /* Kommt vom Kartenbild mehrmals nacheinander nichts an (kein Netz, swisstopo antwortet nicht), steht das auf der Karte, mit «Nochmals».
     Kommt wieder etwas, lädt auch der Rest nach und der Hinweis verschwindet. Fehlende Kacheln am Rand (404) zählen nicht.
     Ohne Netz ist nur das gespeicherte Gebiet da: Ist mindestens ein Drittel der Kacheln da, sieht man die Karte (gröbere füllen die Lücken), und der Hinweis wäre falsch. */
  M.noPic = false;
  let picMiss = 0;
  const setPic = (off) => { if (M.noPic !== off) { M.noPic = off; AP.emit('mappic'); } };
  M.picAgain = () => {
    picMiss = 0; setPic(false);
    if (fellBack) { fellBack = false; M.base = AP.store.get('base', 'modern'); return M.applyStyle(); }
    const s = map?.getSource(picKey); if (s?.setTiles) s.setTiles(s.tiles);
  };
  const picSaved = () => { const l = Object.values(map.style?.sourceCaches?.[picKey]?._tiles || {}); return navigator.onLine === false && l.length > 0 && l.filter((t) => t.hasData()).length * 3 >= l.length; };
  const watchPic = () => {
    map.on('error', (e) => { const n = e?.error?.status; if (e?.sourceId === picKey && !(n >= 400 && n < 500 && n !== 429) && ++picMiss >= 3 && !picSaved()) setPic(true); });
    map.on('idle', () => { if (M.noPic && picSaved()) { picMiss = 0; setPic(false); } });
    map.on('sourcedata', (e) => { if (!e.tile || e.sourceId !== picKey || e.tile.state !== 'loaded') return; const was = M.noPic; picMiss = 0; if (was) M.picAgain(); });
    window.addEventListener('online', () => setTimeout(() => { if (picMiss || M.noPic || fellBack) M.picAgain(); }, 800));
  };

  M.setBase = (b) => {
    M.base = b;
    AP.store.set('base', b);
    if (M.kind() !== M.curKind) M.applyStyle();
  };
  M.applyOverlays = () => {
    if (!map) return;
    setTimeout(() => AP.emit('overlays', M.overlays), 0);
    const winter = AP.settings.season === 'winter';
    const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    // Route offen oder Zeichnen aktiv: Karte ruhig halten, aber Wander- und Winterwege immer sichtbar lassen, damit man unter der Linie die Wegart sieht
    const planning = !!AP.plan?.active;
    const fo = !!M.focus && !planning;
    for (const id of ['tours-casing', 'tours-line', 'tours-name', 'tourhl-casing', 'tourhl-line', 'tourhl-rail-halo', 'tourhl-rail']) vis(id, !planning);
    const hasActiveRoute = !!routeOn || !!M.focus;
    const isSummerRoute = hasActiveRoute && routeTour && !routeTour.winter && routeTour.kind !== 'ski';
    const isWinterRoute = hasActiveRoute && routeTour && (routeTour.winter || routeTour.kind === 'ski');
    const tr = M.overlays.trails || planning || hasActiveRoute;
    const sumInWin = winter && (M.overlays.summerTrails === true || planning || isSummerRoute);
    const vec = M.kind() === 'vec' || (M.kind() === 'img' && !!map.getLayer('vtrail'));
    vis('ov-trails', (!winter && tr && !vec) || (sumInWin && !vec));
    const showSum = ((!winter && tr) || sumInWin) && vec;
    const h1 = winter ? true : M.overlays.hikeT1 !== false;
    const h2 = winter ? true : M.overlays.hikeT2 !== false;
    const h4 = winter ? true : M.overlays.hikeT4 !== false;
    vis('vtrail-case', showSum && (h1 || h2 || h4));
    // Der Rand nur unter Wegen, die auch eingeschaltet sind. Sonst bleiben ausgeschaltete Wege als graue Striche stehen
    if (map.getLayer('vtrail-case')) map.setFilter('vtrail-case', ['all', ['has', 'sac_scale'], ['match', ['get', 'class'], VTRAIL_CLS, true, false], ['match', ['get', 'sac_scale'], [...(h1 ? ['hiking'] : []), ...(h2 ? ['mountain_hiking', 'demanding_mountain_hiking'] : []), ...(h4 ? ALPINE : []), '-'], true, false]]);
    vis('vtrail', showSum && h1);
    vis('vtrail-mtn', showSum && h2);
    vis('vtrail-alp', showSum && h4);
    vis('vtrail-snow-dash', sumInWin && vec);
    if (sumInWin && vec) M.scheduleSnowTrails?.();
    else M.setData?.('vtrail-snow', fc([]));
    const isSkiRoute = hasActiveRoute && routeTour && routeTour.kind === 'skitour';
    const showW = winter && tr && M.overlays.wtrails !== false;
    const showSn = winter && tr && M.overlays.snowshoe !== false;
    const showSk = winter && tr && M.overlays.skitours !== false;
    vis('ov-wtrails', showW || (isWinterRoute && !isSkiRoute && routeTour?.kind === 'winterhike'));
    vis('ov-snowshoe', showSn || (isWinterRoute && routeTour?.kind === 'snowshoe'));
    vis('ov-skitours', showSk || isSkiRoute);
    vis('ov-slope', M.overlays.slope);
    vis('ov-wrz', M.overlays.wrz === true);
    M.legends();
    // Wintersport nur als Zusatz: Skigebiete und Pistenplan sind aus, bis man sie einschaltet
    vis('ov-pistes', winter && M.overlays.pistes === true && !fo);
    vis('ov-lifts', winter && M.overlays.pistes === true && !fo);
    vis('ski-pt', winter && M.overlays.ski === true && !fo); vis('ski-txt', winter && M.overlays.ski === true && !fo);
    vis('oev', false);
    vis('oev-rail', false);
    vis('oev-main', M.overlays.oev !== false && !fo);
    vis('sights', M.overlays.sights === true && !fo);
    // Landeskarte wie bei swisstopo: keine eigenen Symbole darüber (die Karte hat Gipfel, Hütten, Orte selbst). Antippen geht weiter.
    const lk = M.kind() === 'lk';
    for (const id of ['peaks', 'huts', 'pois2']) if (map.getLayer(id)) {
      const hide = lk || fo;
      map.setLayoutProperty(id, 'visibility', hide ? 'none' : 'visible');
      if (map.getLayer(id + '-tap')) map.setLayoutProperty(id + '-tap', 'visibility', hide ? 'visible' : 'none');
    }
  };

  M.set3d = (on) => {
    if (on && AP.pro && !AP.pro.isPro()) { AP.pro.open('3d', () => M.set3d(true)); return; }
    M.is3d = on;
    // Viele Zusatzebenen in 3D sind auf dem Handy schwer: kurz darauf hinweisen
    if (on && M.mobile) { const n = [M.overlays.slope, M.overlays.wrz === true, M.overlays.pistes === true, M.overlays.ski === true, AP.avalanche?.mapOn, AP.snow?.on, AP.radar?.on].filter(Boolean).length; if (n >= 2) AP.toast(`3D mit ${n} Zusatzebenen kann auf dem Handy ruckeln. Tipp: nicht benötigte Ebenen ausschalten.`, 5000); }
    AP.store.set('3d', on);
    AP.$('#btn3d').classList.toggle('on', on);
    AP.$('#btn3d').setAttribute('aria-pressed', String(!!on));
    AP.emit('3d', on);
    const go = () => {
      if (on) {
        if (!map.getSource('dem')) map.addSource('dem', { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: MOBILE ? 11 : 13, attribution: '© Mapterhorn' });
        map.setTerrain({ source: 'dem', exaggeration: EXAG });
        if (map.getLayer('bld3d')) map.setLayoutProperty('bld3d', 'visibility', M.bldOn() ? 'visible' : 'none');
        globalThis.__apLodScale = MOBILE ? 1 : dpr >= 2 ? 1.3 : 1;
        // Wenn man noch weit draussen in der Landesübersicht ist, sanft in die Berge hineinzoomen, damit 3D sofort scharf & beeindruckend wirkt
        const z = map.getZoom();
        const opts = { pitch: Math.min(58, Math.max(map.getPitch(), 54)), duration: 700 };
        if (z < 9.8) opts.zoom = 10.6;
        map.easeTo(opts);
      } else {
        map.setTerrain(null);
        if (map.getLayer('bld3d')) map.setLayoutProperty('bld3d', 'visibility', M.bldOn() ? 'visible' : 'none');
        globalThis.__apLodScale = 1;
        map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      }
    };
    // schnell zweimal getippt: ein noch wartendes «3D an» gilt dann nicht mehr
    if (M.kind() !== M.curKind) { AP.once('map:style', () => { if (M.is3d === on) go(); }); M.applyStyle(); }
    else go();
  };

  // Schöne Orte nur zeigen, wenn explizit im Orte-Reiter aktiv (nicht standardmässig an)
  M.showSights = (list) => M.whenReady(() => {
    const arr = (list || []).filter((s) => s?.ll);
    M.setData('sights', fc(arr.map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.ll }, properties: { id: s.id, name: s.name, rank: s.rank || 2 } }))));
    if (map.getLayer('sights')) map.setLayoutProperty('sights', 'visibility', arr.length ? 'visible' : 'none');
  });

  // ---------- Touren ----------
  // 4.22: 8 klare, kontrastreiche Farben, damit man viele Touren aufeinander sofort unterscheiden kann
  const ROUTE_PAL = [
    ['#059669', '#047857'], // Smaragd
    ['#2563EB', '#1D4ED8'], // Kobaltblau
    ['#9333EA', '#7E22CE'], // Violett
    ['#EA580C', '#C2410C'], // Orange
    ['#0891B2', '#0E7490'], // Türkis
    ['#DB2777', '#BE185D'], // Magenta
    ['#4F46E5', '#4338CA'], // Indigo
    ['#CA8A04', '#A16207']  // Ocker
  ];
  const TOUR_COL = ['#059669', '#059669', '#2563EB', '#EA580C', '#DB2777'];
  const TOUR_DARK = ['#047857', '#047857', '#1D4ED8', '#C2410C', '#BE185D'];
  M.TOUR_COL = TOUR_COL;
  M.tourColor = (t, idx) => {
    if (Number.isInteger(idx) && idx >= 0) return ROUTE_PAL[idx % ROUTE_PAL.length];
    if (!t) return ROUTE_PAL[0];
    let h = 0;
    const k = String(t.key || t.id || t.name || '');
    for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
    return ROUTE_PAL[h % ROUTE_PAL.length];
  };
  let tourTok = 0;
  const tourFc = (tours) => fc(tours.map((t, i) => {
    const [col, dk] = M.tourColor(t, i);
    return { type: 'Feature', id: i + 1, geometry: { type: 'LineString', coordinates: AP.data.fineNow?.(t) || t.g }, properties: { key: t.key, color: col, dark: dk, name: t.name || t.t || '', rank: t.pop ? 0 : i } };
  }));
  const lblFc = (tours) => fc(tours.map((t, i) => {
    const g = AP.data.fineNow?.(t) || t.g;
    const c = g?.length > 1 ? AP.data.along(g, t.loop || t.retour ? 0.42 : 0.5) : t.s;
    const [, dk] = M.tourColor(t, i);
    return c ? { type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { key: t.key, dark: dk, name: t.name || t.t || '', rank: t.pop ? 0 : i } } : null;
  }).filter(Boolean));
  const setTours = (tours) => { M.setData('tours', tourFc(tours)); M.setData('tourlbl', lblFc(tours)); };
  M.toursShown = [];
  M.showTours = (tours, { numbered = [] } = {}) => M.whenReady(() => {
    const tok = ++tourTok;
    M.tourHoverOff?.(); M._tipId = null;
    if (!tours.length) clearHlLabel();
    M.toursShown = tours; AP.legende?.soon();
    setTours(tours);
    // genaue Linien nur für die wichtigsten Touren nachladen, damit auch Tausende Übersichtslinien sofort bei 60 fps bleiben
    const fineTarget = numbered.length ? numbered : tours.slice(0, 80);
    if (fineTarget.length && AP.data.fineLoad) AP.data.fineLoad(fineTarget).then(() => { if (tok === tourTok) setTours(tours); }).catch(() => {});
    markers.forEach((m) => m.remove());
    markers = numbered.map((t, i) => {
      const el = document.createElement('div');
      el.className = 'mk num';
      el.textContent = i + 1;
      el.dataset.key = t.key;
      el.onclick = (e) => { e.stopPropagation(); if (AP.app.view === 'discover' && !el.classList.contains('sel')) { M.hlTour(t); AP.emit('tour:focus', t.key); } else AP.emit('tour:tap', t.key); };
      return new maplibregl.Marker({ element: el }).setLngLat(t.s).addTo(map);
    });
    // Nummern, die sich überdecken: nur die bessere Tour zeigen (ohne Zoom-Ruckler)
    if (!M._mkDecl) {
      M._mkDecl = true;
      map.on('moveend', () => M.declutter());
    }
    M.declutter();
  });
  M.declutter = () => {
    if (AP.app?.view !== 'discover') return;
    const z = map?.getZoom ? map.getZoom() : 10;
    const hideAll = z < 8.8;
    const shown = [];
    const gap = M.is3d ? 54 : 44;
    markers.forEach((m) => {
      const el = m.getElement();
      if (hideAll && !el.classList.contains('sel')) { el.classList.add('mk-hide'); return; }
      const p = map.project(m.getLngLat());
      const hit = shown.some((q) => Math.abs(q.x - p.x) < gap && Math.abs(q.y - p.y) < gap);
      el.classList.toggle('mk-hide', hit && !el.classList.contains('sel'));
      if (!hit || el.classList.contains('sel')) shown.push(p);
    });
  };
  M.highlight = () => markers.forEach((m) => m.getElement().classList.remove('sel'));
  // Eine Tour hervorheben (Entdecken: zeigt Route leuchtend + schwimmendes Namens-Schild direkt auf der Übersichtskarte)
  M.hlKey = null;
  let hlLabelMk = null;
  const clearHlLabel = () => { if (hlLabelMk) { hlLabelMk.remove(); hlLabelMk = null; } };
  M.hlTour = (t, { pan = false, num = null } = {}) => M.whenReady(() => {
    const key = t?.key || null;
    if (key === M.hlKey && !pan) return;
    M.hlKey = key;
    clearHlLabel();
    const g0 = t?.g ? (AP.data.fineNow?.(t) || t.g) : null;
    M.setData('tourhl', g0 ? fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: g0 }, properties: {} }]) : fc([]));
    // Übrige Routen leicht abdämpfen, damit die hervorgehobene Route sofort heraussticht
    if (map.getLayer('tours-line')) map.setPaintProperty('tours-line', 'line-opacity', key ? 0.42 : ['interpolate', ['linear'], ['zoom'], 6.5, 0.72, 8.2, 0.94]);
    if (map.getLayer('tours-casing')) map.setPaintProperty('tours-casing', 'line-opacity', key ? 0.45 : ['interpolate', ['linear'], ['zoom'], 6.5, 0.55, 8.2, 0.88]);
    // Schwimmendes Routen-Schild (#Nr · Name · km · Hm) direkt über der aktiven Route
    if (t && !String(key).startsWith('ski:') && (g0?.length || t.s)) {
      const mid = g0?.length > 1 ? AP.data.along(g0, t.loop || t.retour ? 0.35 : 0.5) : t.s;
      const idx = num ?? (markers.findIndex((m) => m.getElement().dataset.key === key) + 1 || null);
      if (mid) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'mk-hl-pill';
        const meta = [t.km ? AP.fmtKm(t.km) : '', t.up ? `↑ ${AP.fmtNum(t.up)} m` : ''].filter(Boolean).join(' · ');
        el.innerHTML = `${idx ? `<b class="num">${idx}</b>` : ''}<span><strong>${AP.esc(t.name || t.t || '')}</strong>${meta ? `<small class="num">${meta}</small>` : ''}</span>`;
        el.onclick = (e) => { e.stopPropagation(); AP.emit('tour:tap', key); };
        const qx = map.project(mid).x, cw = map.getContainer().clientWidth || innerWidth;
        const anc = qx > cw * 0.56 ? 'bottom-right' : qx < cw * 0.34 ? 'bottom-left' : 'bottom';
        const off = anc === 'bottom-right' ? [-14, -12] : anc === 'bottom-left' ? [14, -12] : [0, -12];
        hlLabelMk = new maplibregl.Marker({ element: el, anchor: anc, offset: off }).setLngLat(mid).addTo(map);
      }
    }
    // gleich danach die genaue Linie auf den Wanderwegen nachladen (statt grober Übersichtslinie)
    clearTimeout(M._hlT);
    if (t && !t.own && AP.tour?.geometry) M._hlT = setTimeout(() => AP.tour.geometry(t).then((g) => { if (M.hlKey === key && g?.length > 1) M.setData('tourhl', fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: g }, properties: {} }])); }).catch(() => {}), 380);
    markers.forEach((m) => { const e = m.getElement(); const on = e.dataset.key === key; e.classList.toggle('sel', on); if (on) e.classList.remove('mk-hide'); });
    if (pan && (t?.s || t?.g?.length)) {
      // nur verschieben, wenn der Start nicht im sichtbaren Teil der Karte (über dem Blatt) liegt
      const ll = t.s || t.g[0], pd = M.padding(), q = map.project(ll), c = map.getContainer();
      const ok = q.x > pd.left - 10 && q.x < c.clientWidth - pd.right + 10 && q.y > pd.top - 10 && q.y < c.clientHeight - pd.bottom + 10;
      if (!ok) map.easeTo({ center: ll, padding: pd, duration: 550 });
    }
  });
  // Kartenausschnitt, der gerade sichtbar ist (ohne den Teil unter dem Blatt)
  M.visibleBounds = () => {
    const pd = M.padding(), c = map.getContainer();
    const a = map.unproject([pd.left, pd.top]), b = map.unproject([c.clientWidth - pd.right, c.clientHeight - pd.bottom]);
    return new maplibregl.LngLatBounds([Math.min(a.lng, b.lng), Math.min(a.lat, b.lat)], [Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)]);
  };

  // Mitte des sichtbaren Teils: map.getCenter() liegt am Handy unter dem Blatt und am PC hinter der Seitenleiste
  M.visCenter = () => {
    try {
      const pd = M.padding(), c = map.getContainer();
      const p = map.unproject([(pd.left + c.clientWidth - pd.right) / 2, (pd.top + c.clientHeight - pd.bottom) / 2]);
      if (Number.isFinite(p.lng) && Number.isFinite(p.lat)) return [p.lng, p.lat];
    } catch {}
    return map?.getCenter ? map.getCenter().toArray() : null;
  };

  let routeOn = false, routeTour = null;
  // Hat der Name der Haltestelle neben den Kartenknöpfen keinen Platz, bleibt nur ihr Zeichen
  const tidyStops = () => {
    const w = map.getContainer().clientWidth, max = w - (w < 640 ? 66 : 12);
    routeMarkers.forEach((m) => { const el = m.getElement(); if (!el._ll) return; if (!el._w) { el._w = el.offsetWidth; if (!el._w) return; } const x = map.project(el._ll).x + 10; el.classList.toggle('mini', x + el._w > max); });
  };
  // keep = Route bleibt nur liegen (Karte, Wetter): andere Symbole auf der Karte nicht ausblenden
  M.showRoute = (coords, tour, { keep = false } = {}) => M.whenReady(() => {
    const prevTour = routeTour;
    routeOn = !!coords;
    routeTour = coords ? (tour || null) : null;
    if (coords) clearHlLabel();
    M.setData('route', coords ? fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }]) : fc([]));
    routeMarkers.forEach((m) => m.remove());
    routeMarkers = [];
    const f = !!coords && !keep;
    if (!M._tidy) { M._tidy = true; map.on('moveend', tidyStops); }
    if (f !== M.focus || prevTour !== routeTour) { M.focus = f; document.body.classList.toggle('route-focus', f); M.applyOverlays(); }
    if (!coords) return;
    const mk = (cls, txt, ll) => { const el = document.createElement('div'); el.className = 'mk ' + cls; el.textContent = txt; return new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map); };
    routeMarkers.push(mk('start', 'A', coords[0]));
    // Start = Ziel (Rundtour, hin und zurück): nur ein Punkt, sonst liegt B genau auf A
    const endLl = coords[coords.length - 1];
    if (!tour?.loop && AP.dist(coords[0], endLl) > 60) routeMarkers.push(mk('end', 'B', endLl));
    // ÖV-Haltestellen von Start und Ziel mit Verkehrsmittel und Namen
    const stop = (st, kind, label) => {
      if (!st?.ll) return;
      const el = document.createElement('div'); el.className = 'mk-stop';
      el.innerHTML = `${M.oevSvg(kind || 'bus', 20)}<span><small>${label}</small>${AP.esc(st.name || '')}</span>`;
      el.onclick = (e) => { e.stopPropagation(); AP.app.go('station', { id: st.id, name: st.name, ll: st.ll }); };
      routeMarkers.push(new maplibregl.Marker({ element: el, anchor: 'left', offset: [10, 0] }).setLngLat(st.ll).addTo(map));
      el._ll = st.ll; tidyStops();
    };
    if (tour && !keep && !tour.own && AP.tour?.travelMode?.() !== 'auto') {
      const fl = tour.flow || {};
      const same = tour.es && tour.ss && tour.es.id === tour.ss.id;
      stop(tour.ss, fl.upKind || M.stopKind(tour.ss?.id) || M.guessStop(tour.ss?.name), same ? 'Start und Ziel' : 'Start');
      if (!same) stop(tour.es, fl.downKind || M.stopKind(tour.es?.id) || M.guessStop(tour.es?.name), 'Ziel');
    }
  });
  M.clearRoute = () => M.showRoute(null);
  // Liegt gerade eine Route auf der Karte? Zusatzebenen dürfen dann nicht wegzoomen
  M.hasRoute = () => !!routeOn;
  // Unter den Ortsnamen einfügen: bei Luftbild und moderner Karte bleiben Orte, Gipfel und Seen über Nebel und Wolken lesbar
  M.underLabels = () => {
    if (M.kind() !== 'lk') { const l = map.getStyle().layers.find((x) => x.type === 'symbol' && x['source-layer']); if (l) return l.id; }
    return map.getLayer('tours-casing') ? 'tours-casing' : undefined;
  };
  // Verkehrsmittel einer Haltestelle aus dem Namen schätzen (bis die echte Verbindung bekannt ist)
  // auch ohne fertige Karte abrufbar: der Fahrplan braucht die Art der Haltestelle, um Bergbahnen zu erkennen
  M.loadStops = () => (M._stopsP ||= fetch('data/stops.json').then((r) => r.json()).then((arr) => {
    M.stopKinds = new Map(arr.map((a) => [String(a[4]), a[3]])); M.stopList = arr;
    M._stopsFc = fc(arr.map(([n, x, y, k, id]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [x, y] }, properties: { name: n, station_id: id, k } })));
    return M._stopsFc;
  }).catch((e) => { M._stopsP = null; throw e; }));
  M.stopKind = (id) => (id != null && M.stopKinds ? M.stopKinds.get(String(id)) : null) || null;
  M.guessStop = (n = '') => /niesen|gurten|muottas|harder kulm|giessbach|reichenbachfall|marzili|polybahn|stoosbahn|sonnenberg/i.test(n) ? 'funi' : /(?<!rigi )kulm\b|bergstation|luftseil|seilbahn|gondel|\(lsb\)|\blsb\b|\blb\b|first \(grindelwald|männlichen|pilatus kulm|stoos|fiesch.*eggishorn/i.test(n) ? 'cable'
    : /standseil|funi|drahtseil/i.test(n) ? 'funi' : /sessel/i.test(n) ? 'chair' : /bahnhof|\bbhf\b|kleine scheidegg|schynige platte|eigergletscher|grütschalp|gornergrat|riffelalp|rigi/i.test(n) ? 'train' : /schiff|see \(|\bsee\b.*steg|schiffstation/i.test(n) ? 'boat' : 'bus';

  // Nummerierte Hütten-Pins auf der Karte (Entdecken -> Hütten: man sieht sofort wo jede Hütte liegt!)
  let hutMarkers = [];
  M.showHuts = (list = []) => M.whenReady(() => {
    hutMarkers.forEach((m) => m.remove());
    hutMarkers = (list || []).map((h, i) => {
      const el = document.createElement('div');
      el.className = 'mk num hut-mk';
      el.textContent = i + 1;
      el.title = h[0] + (h[3] ? ` (${AP.fmtNum(h[3])} m)` : '');
      el.onclick = (e) => {
        e.stopPropagation();
        M.hlHut(i);
        AP.app.go('place', { ll: [h[2], h[1]], name: h[0], ele: h[3] || null, typ: h[4], url: h[5] || '', type: 'hut' });
      };
      return new maplibregl.Marker({ element: el }).setLngLat([h[2], h[1]]).addTo(map);
    });
  });
  // 3.55: ein Ort aus einer Liste hervorheben (wie eine Tour): Punkt mit Ring
  let hlPtMk = null;
  M.hlPoint = (ll) => M.whenReady(() => {
    if (!ll) { if (hlPtMk) hlPtMk.remove(); hlPtMk = null; return; }
    if (!hlPtMk) { const el = document.createElement('div'); el.className = 'mk-hlpt'; el.innerHTML = '<span></span>'; hlPtMk = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map); }
    else hlPtMk.setLngLat(ll);
  });
  M.hlHut = (idx) => {
    hutMarkers.forEach((m, i) => m.getElement().classList.toggle('sel', i === idx));
  };

  let chTok = 0; // Eine wartende Landesübersicht verfällt, sobald die Karte woanders hin soll (sonst zeigt «Profil» die Schweiz statt der Tour)
  const SMOOTH_EASE = (t) => 1 - Math.pow(1 - t, 3.2);
  M.smoothMs = (ll) => {
    try {
      const c = map.getCenter().toArray(), km = AP.dist(c, ll) / 1000;
      return Math.round(Math.min(1250, Math.max(850, 820 + Math.sqrt(km) * 34)));
    } catch { return 950; }
  };
  M.fit = (coords, opts = {}) => M.whenReady(() => {
    if (!coords?.length) return;
    chTok++;
    const b = coords.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
    const sw = b.getSouthWest(), ne = b.getNorthEast();
    const spanKm = AP.dist([sw.lng, sw.lat], [ne.lng, ne.lat]) / 1000;
    const autoMaxZ = spanKm < 1.8 ? 13.3 : spanKm < 6.5 ? 12.95 : 12.55;
    const pd = M.padding(opts.extraPad || 0);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const { extraPad, instant, ...rest } = opts;
    map.fitBounds(b, {
      padding: pd,
      maxZoom: autoMaxZ,
      duration: instant || reduce ? 0 : M.smoothMs(b.getCenter().toArray()),
      easing: SMOOTH_EASE,
      essential: true,
      ...rest
    });
  });
  // Speziell für Routen-Auswahl (Liste, Detail, KI, Zeichnen): grosszügiges Padding im freien Kartenbereich + sanfte 900–1150 ms Kamera-Fahrt
  M.fitRoute = (coords, opts = {}) => M.fit(coords, { extraPad: AP.wide() ? 28 : 18, ...opts });
  // Rand für Karte-Zentrieren: aus der echten Lage des Blatts (Handy unten, Computer links)
  // Kleinster Zoom = ganze Schweiz passt auf den Bildschirm; verschieben nur wenig über die Grenze hinaus
  const CH_BB = [5.94, 45.81, 10.5, 47.81];
  M.fitCH = () => {
    if (M.noGL || !map || !map.getContainer) return;
    const c = map.getContainer(), W = c.clientWidth || innerWidth, H = c.clientHeight || innerHeight;
    if (W < 50 || H < 50) return;
    const mx = (x) => (x + 180) / 360, my = (y) => { const s = Math.sin(y * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
    const x0 = mx(CH_BB[0]), x1 = mx(CH_BB[2]), y0 = my(CH_BB[3]), y1 = my(CH_BB[1]);
    const pad = Math.min(40, W * 0.06);
    // PC: links liegt das Blatt über der Karte -> die Schweiz muss in den freien Teil rechts davon passen
    const inset = AP.wide() ? Math.min(W * 0.45, (AP.$('#panel')?.getBoundingClientRect().right || 440) + 16) : 0;
    // Handy und Tablet: das halb offene Blatt deckt unten gut die Hälfte ab, die Schweiz muss darüber Platz haben
    const mob = !AP.wide(), free = mob ? Math.max(160, H * 0.47 - 80) : H - pad * 2;
    const z = Math.log2(Math.min((W - inset - pad * 2) / ((x1 - x0) * 512), free / ((y1 - y0) * 512)));
    const minZ = Math.max(5, Math.round((z - 0.25) * 100) / 100);
    const span = 512 * Math.pow(2, minZ), hx = (W / span) * 0.62 + inset / span, hy = (H / span) * 0.62;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const ix = (x) => x * 360 - 180, iy = (y) => { const n = Math.PI - 2 * Math.PI * y; return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
    M.minZ = minZ;
    try {
      map.setMaxBounds(null);
      map.setMinZoom(minZ);
      map.setMaxBounds([[ix(cx - hx), iy(cy + (mob ? H / span * 0.9 : hy))], [ix(cx + hx), iy(cy - hy)]]);
    } catch (e) {}
  };

  // Ganze Schweiz zeigen, links und rechts nichts abgeschnitten (Wetter-Übersicht)
  M.showCH = (dur = 650) => M.whenReady(() => {
    if (M.noGL) return;
    const my = ++chTok;
    // 3.57: erst wenn das Blatt fertig gleitet (sonst rechnet die Mitte mit der alten Blatthöhe)
    let last = -1, n = 0, t0 = performance.now();
    const settle = () => {
      if (my !== chTok) return;
      const top = Math.round(AP.$('#panel')?.getBoundingClientRect().top || 0);
      if (top === last) n++; else { n = 0; last = top; }
      const dt = performance.now() - t0;
      if ((n < 4 || dt < 420) && dt < 1200) return requestAnimationFrame(settle);
      fitCHNow(dur);
    };
    requestAnimationFrame(settle);
  });
  const fitCHNow = (dur) => {
    const pd = M.padding(), mob = !AP.wide();
    // Handy: rechts stehen die Kartenknöpfe, das Engadin darf nicht darunter verschwinden
    const btn = mob ? AP.$('#btn3d')?.getBoundingClientRect() : null, rt = btn && btn.width && btn.left > innerWidth / 2 ? Math.round(innerWidth - btn.left) + 2 : 10;
    const padding = mob ? { top: 70, bottom: pd.bottom, left: 8, right: Math.min(rt, 70) } : { ...pd, top: 60, bottom: innerHeight <= 520 ? 64 : 60, right: innerHeight <= 520 ? 56 : 40 };
    try { map.stop(); map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); map.fitBounds([[CH_BB[0], CH_BB[1]], [CH_BB[2], CH_BB[3]]], { padding, pitch: 0, bearing: 0, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : dur }); }
    catch (e) { map.easeTo({ center: [8.23, 46.8], zoom: M.minZ || 7, pitch: 0, bearing: 0 }); }
  };
  M.padding = (extra = 0) => {
    const h = window.innerHeight;
    const r = AP.$('#panel')?.getBoundingClientRect();
    const sb = AP.$('#searchBar')?.getBoundingClientRect();
    const drawTb = AP.$('#drawToolbar:not(.hidden)')?.getBoundingClientRect();
    // Während der Aufnahme: zwischen dem Kopf und dem Blatt mit den Zahlen
    const rv = document.body.classList.contains('rec-on') && AP.$('#recView .rv-sheet')?.getBoundingClientRect();
    if (rv) {
      const top = AP.$('#recView .rv-top').getBoundingClientRect(), side = AP.wide();
      return { top: Math.round((side ? 60 : top.bottom + 24) + extra), bottom: Math.round((side ? 60 : h - rv.top + 24) + extra), left: Math.round((side ? rv.right + 40 : 40) + extra), right: Math.round(40 + extra) };
    }
    const topBase = Math.max(sb?.bottom || 64, drawTb?.bottom || 0);
    if (AP.wide()) {
      const low = h <= 520;
      return {
        top: Math.round((low ? 72 : Math.max(96, topBase + 34)) + extra),
        bottom: Math.round((low ? 74 : 102) + extra),
        left: Math.max(84, Math.round((r?.right || 440) + (low ? 26 : 54) + extra)),
        right: Math.round((low ? 74 : 102) + extra)
      };
    }
    const tb = AP.$('.tabbar')?.getBoundingClientRect().height || 64;
    const pn = AP.$('#panel');
    let top = h - tb - 128;
    if (pn && pn.offsetHeight) {
      const F = pn.offsetHeight, s = pn.dataset.snap, pk = /^(plan|radar)$/.test(document.body.dataset.view || '') ? 182 : 76;
      top = Math.min(h - tb, pn.offsetTop + (s === 'hidden' ? F : s === 'peek' ? F - pk : F * (document.body.dataset.view === 'discover' && AP.$('#tlist', pn) ? 0.41 : 0.46)));
    }
    const bottom = Math.round(h - top + 36 + extra);
    const padTop = Math.round(Math.max(118, topBase + 40) + extra);
    return {
      top: padTop,
      bottom: Math.max(52, Math.min(bottom, h - padTop - 126)),
      left: Math.round(44 + extra * 0.6),
      right: Math.round(82 + extra * 0.6)
    };
  };
  // Sanft hinfliegen: Dauer wächst mit Distanz und Zoom-Unterschied (nie ruckartig springen)
  M.glideMs = (ll, zoom) => {
    const c = map.getCenter().toArray(), km = AP.dist(c, ll) / 1000, dz = Math.abs((zoom ?? map.getZoom()) - map.getZoom());
    return Math.round(Math.min(2800, Math.max(750, 650 + Math.sqrt(km) * 260 + dz * 120)));
  };
  M.flyTo = (ll, zoom = 13, opts = {}) => M.whenReady(() => {
    chTok++;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    map.flyTo({ center: ll, zoom, padding: M.padding(), duration: reduce ? 0 : M.glideMs(ll, zoom), curve: 1.35, essential: true, ...opts });
  });

  // Rundflug wie Google Earth
  let orbitRaf = null;
  M.orbit = (ll, { zoom = 13.4, pitch = 68 } = {}) => {
    M.stopOrbit();
    const start = () => {
      map.flyTo({ center: ll, zoom, pitch, bearing: map.getBearing() - 20, duration: 2200, padding: M.padding() });
      map.once('moveend', () => {
        let last = performance.now();
        const step = (t) => { map.setBearing(map.getBearing() + (t - last) * 0.005); last = t; orbitRaf = requestAnimationFrame(step); };
        orbitRaf = requestAnimationFrame(step);
        const stop = () => M.stopOrbit();
        map.once('mousedown', stop); map.once('touchstart', stop); map.once('wheel', stop);
      });
    };
    if (!M.is3d) { M.set3d(true); AP.once('map:style', () => setTimeout(start, 300)); if (M.kind() === M.curKind) setTimeout(start, 700); }
    else start();
  };
  M.stopOrbit = () => { if (orbitRaf) cancelAnimationFrame(orbitRaf); orbitRaf = null; };

  // ---------- Standort (wie swisstopo: blauer Punkt, Genauigkeit, Blickrichtung, Mitführen, Kompass) ----------
  M.me = null;
  M.follow = null; // null | 'follow' | 'compass'
  let wantZoom = false, watchId = null, heading = null, pinMarker = null, lastHead = 0;
  const circle = (ll, r) => {
    const pts = [], k = 111320, cos = Math.cos((ll[1] * Math.PI) / 180);
    for (let i = 0; i <= 48; i++) { const a = (i / 48) * 2 * Math.PI; pts.push([ll[0] + (r * Math.sin(a)) / (k * cos), ll[1] + (r * Math.cos(a)) / k]); }
    return fc([{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] }, properties: {} }]);
  };
  function onPos(p) {
    const ll = [p.coords.longitude, p.coords.latitude];
    const first = !M.me;
    M.me = { ll, acc: p.coords.accuracy, alt: p.coords.altitude, t: Date.now() };
    if (heading == null && p.coords.heading != null && !isNaN(p.coords.heading) && p.coords.speed > 0.8) setHeading(p.coords.heading);
    M.setMe(ll);
    M.setData('meacc', M.me.acc > 8 ? circle(ll, Math.min(M.me.acc, 3000)) : fc([]));
    if (wantZoom && map) { wantZoom = false; map.flyTo({ center: ll, zoom: Math.max(map.getZoom(), 16), padding: M.padding(), duration: 1200 }); }
    else if (M.follow && map) map.easeTo({ center: ll, duration: first ? 0 : 600, padding: M.padding() });
    AP.emit('me', M.me);
  }
  M.watch = () => {
    if (!navigator.geolocation) { AP.toast('Standort nicht verfügbar'); return false; }
    startCompass();
    if (watchId == null) watchId = navigator.geolocation.watchPosition(onPos, (err) => {
      if (err.code === 1) { AP.toast('Standort nicht freigegeben. In den Einstellungen des Browsers oder Handys erlauben.', 6000); M.setFollow(null); M.unwatch(); }
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
    return true;
  };
  M.unwatch = () => { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; };
  // Kompass des Handys (wie bei Google Maps: weicher blauer Sichtkegel, der live mitdreht!)
  let smoothHead = null, gotAbsOrient = false;
  function setHeading(h) {
    const target = ((h % 360) + 360) % 360;
    if (smoothHead == null) smoothHead = target;
    else {
      const diff = ((target - smoothHead + 540) % 360) - 180;
      smoothHead = (smoothHead + diff * 0.28 + 360) % 360;
    }
    heading = smoothHead;
    const el = meMarker?.getElement(); if (el) el.classList.add('has-dir');
    meMarker?.setRotation(heading);
    if (M.follow === 'compass' && map && Math.abs(((heading - lastHead + 540) % 360) - 180) > 3) { lastHead = heading; map.easeTo({ bearing: heading, duration: 250, padding: M.padding() }); }
  }
  function onOrientAbs(e) {
    if (typeof e.alpha !== 'number') return;
    gotAbsOrient = true;
    const so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    setHeading(360 - e.alpha + so);
  }
  function onOrient(e) {
    let h = null;
    if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) h = e.webkitCompassHeading;
    else if (!gotAbsOrient && typeof e.alpha === 'number') h = 360 - e.alpha;
    if (h == null) return;
    const so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    setHeading(h + so);
  }
  let orientOn = false;
  async function startCompass() {
    if (orientOn) return true;
    try { if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') { const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return false; } } catch (e) { return false; }
    if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onOrientAbs, true);
    window.addEventListener('deviceorientation', onOrient, true);
    orientOn = true; return true;
  }
  M.setFollow = (mode) => {
    M.follow = mode;
    const b = AP.$('#btnLocate'); if (!b) return;
    b.classList.toggle('on', !!mode);
    b.classList.toggle('compass', mode === 'compass');
    b.innerHTML = AP.ic(mode === 'compass' ? 'compass' : 'locate');
    b.setAttribute('aria-label', mode === 'compass' ? 'Karte dreht mit dem Handy' : mode ? 'Karte folgt meinem Standort' : 'Mein Standort');
    if (mode !== 'compass' && map && Math.abs(map.getBearing()) > 0.5 && M.follow === null) {} // Drehung bleibt, Kompass-Knopf setzt Norden
    AP.$('#btnNorth')?.classList.toggle('off', !(mode === 'compass' || (map && Math.abs(map.getBearing()) >= 0.5)));
    b.setAttribute('aria-pressed', String(!!mode));
  };
  // Knopf: 1x zentrieren + folgen, 2x Kompass (Karte dreht mit), 3x Verfolgung aus (Norden oben)
  M.locateBtn = async () => {
    startCompass();
    // Mitte des sichtbaren Kartenteils (über dem Blatt), nicht der ganzen Karte
    const centered = M.me && (() => { const a = map.project(M.me.ll), k = map.getContainer(), pd = M.padding(), c = { x: (pd.left + k.clientWidth - pd.right) / 2, y: (pd.top + k.clientHeight - pd.bottom) / 2 }; return Math.hypot(a.x - c.x, a.y - c.y) < 40 && map.getZoom() >= 14; })();
    if (M.follow === 'follow' && centered) {
      M.setFollow('compass');
      if (heading != null) map.easeTo({ bearing: heading, duration: 300, padding: M.padding() });
      else AP.toast('Kompass: Handy kurz drehen');
      return;
    }
    if (M.follow === 'compass') {
      // Verfolgung ausschalten: Karte bleibt stehen, Norden oben, Punkt bleibt sichtbar
      M.setFollow(null); map.easeTo({ bearing: 0, duration: 300 });
      AP.toast('Standort-Verfolgung aus');
      return;
    }
    if (!(await AP.hinweis.geo())) return AP.toast('Ohne Standort geht es auch: Such den Ort oben oder tippe ihn auf der Karte an.', 5000);
    if (!M.watch()) return;
    M.setFollow('follow');
    // immer auf mich hineinzoomen: sofort zum letzten Punkt, dann zum frischen
    if (M.me) map.flyTo({ center: M.me.ll, zoom: Math.max(map.getZoom(), 16), padding: M.padding(), duration: 1200 });
    if (!M.me || Date.now() - M.me.t > 15000) { wantZoom = true; AP.toast('Standort wird gesucht…'); navigator.geolocation.getCurrentPosition(onPos, (e) => { if (e.code !== 1 && M.follow) AP.toast('Noch kein GPS-Signal. Am besten kurz ins Freie gehen.', 4500); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); }
  };
  // für andere Teile der App: einmal Standort holen (startet auch den blauen Punkt)
  M.locate = (fly) => new Promise((res) => {
    if (!navigator.geolocation) { AP.toast('Standort nicht verfügbar'); return res(null); }
    if (M.me && Date.now() - M.me.t < 30000) { if (fly) map.flyTo({ center: M.me.ll, zoom: Math.max(map.getZoom(), 14), padding: M.padding() }); return res(M.me); }
    AP.hinweis.geo().then((ok) => {
    if (!ok) { AP.toast('Ohne Standort geht es auch: Such den Ort oben oder tippe ihn auf der Karte an.', 5000); return res(null); }
    navigator.geolocation.getCurrentPosition((p) => {
      onPos(p); M.watch();
      if (fly) map.flyTo({ center: M.me.ll, zoom: Math.max(map.getZoom(), 14), padding: M.padding() });
      res(M.me);
    }, (err) => { AP.toast(err?.code === 1 ? 'Standort nicht freigegeben. Tippe den Ort auf der Karte an oder such ihn oben.' : 'Standort gerade nicht gefunden. Nochmals versuchen oder den Ort eintippen.', 5000); res(null); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
    });
  });
  M.setMe = (ll) => M.whenReady(() => {
    if (!meMarker) {
      const el = document.createElement('div'); el.className = 'me-dot';
      el.innerHTML = '<i class="me-cone"></i><b></b>';
      meMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map', opacityWhenCovered: '0.6' }).setLngLat(ll).addTo(map);
      if (heading != null) { el.classList.add('has-dir'); meMarker.setRotation(heading); }
    } else meMarker.setLngLat(ll);
  });
  // Stecknadel beim langen Drücken
  M.pin = (ll) => M.whenReady(() => {
    if (!ll) { pinMarker?.remove(); pinMarker = null; return; }
    if (!pinMarker) { const el = document.createElement('div'); el.className = 'drop-pin'; pinMarker = new maplibregl.Marker({ element: el, anchor: 'bottom', opacityWhenCovered: '0.6' }).setLngLat(ll).addTo(map); }
    else pinMarker.setLngLat(ll);
  });
  AP.on('view', (v) => { if (v !== 'place') M.pin(null); });
  // Standort im Hintergrund leise starten, wenn schon erlaubt (wie swisstopo)
  M.whenReady(() => { try { navigator.permissions?.query({ name: 'geolocation' }).then((r) => { if (r.state === 'granted') M.watch(); }).catch(() => {}); } catch (e) {} });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!M.follow && !AP.mytour?.active) M.unwatch(); } else if (M.me) M.watch(); });

  // Interaktive Legende direkt auf der Karte (Sommer & Winter: Wege einzeln antippen zum Ein-/Ausschalten)
  M.legendHtml = () => {
    const winter = AP.settings.season === 'winter', ov = M.overlays;
    const ck = (k, on, lineHtml, lbl) => `<label class="leg-tog"><input type="checkbox" data-leg-ov="${k}" ${on ? 'checked' : ''}>${lineHtml}<span>${lbl}</span></label>`;
    let h = '';
    if (winter) {
      h += `<div class="leg-box"><b>Ein- und ausschalten</b><div class="leg-col">
        ${ck('wtrails', ov.trails && ov.wtrails !== false, '<i class="ln" style="background:#E044C2"></i>', 'Winterwanderwege')}
        ${ck('snowshoe', ov.trails && ov.snowshoe !== false, '<i class="ln" style="background:#8C0A50"></i>', 'Schneeschuhrouten')}
        ${ck('skitours', ov.trails && ov.skitours !== false, '<i class="ln" style="background:#0033FF"></i>', 'Skitouren')}
        ${ck('summerTrails', ov.summerTrails === true, '<i class="ln" style="background:linear-gradient(90deg,#EE8A12 0 42%,#E0362C 42% 76%,#2563EB 76% 100%)"></i>', 'Wanderwege')}
        ${ck('oev', ov.oev !== false, '<i class="ln" style="background:#C8102E"></i>', 'ÖV-Haltestellen')}
        ${ck('ski', ov.ski === true, '<i class="ln" style="background:#2563EB"></i>', 'Skigebiete')}
        ${ck('reports', !!AP.reports?.on, '<i class="ln" style="background:#EA580C"></i>', 'Wegmeldungen')}
      </div>${ov.summerTrails === true ? '<div class="leg-row" style="margin-top:5px"><span><i class="ln" style="background:#EE8A12"></i><i class="ln" style="background:#E0362C;margin-left:2px"></i>Schneefrei</span><span><i class="ln dash" style="--lc:#E0362C"></i><i class="ln dash" style="--lc:#2563EB;margin-left:2px"></i>Mit Schnee</span></div><small style="display:block;margin-top:3px">Ausgezogene Linie: schneefrei. Gestrichelt: mit Schnee.</small>' : ''}</div>`;
    } else {
      h += `<div class="leg-box"><b>Ein- und ausschalten</b><div class="leg-col">
        ${ck('hikeT1', ov.trails && ov.hikeT1 !== false, '<i class="ln" style="background:#EE8A12"></i>', 'Wanderweg T1')}
        ${ck('hikeT2', ov.trails && ov.hikeT2 !== false, '<i class="ln dash" style="--lc:#E0362C"></i>', 'Bergwanderweg T2 bis T3')}
        ${ck('hikeT4', ov.trails && ov.hikeT4 !== false, '<i class="ln dot" style="--lc:#2563EB"></i>', 'Alpinwanderweg T4 bis T6')}
        ${ck('oev', ov.oev !== false, '<i class="ln" style="background:#C8102E"></i>', 'ÖV-Haltestellen')}
        ${ck('water', !!AP.water?.on, '<i class="ln" style="background:#0284C7"></i>', 'Trinkwasser &amp; Brunnen')}
        ${ck('reports', !!AP.reports?.on, '<i class="ln" style="background:#EA580C"></i>', 'Wegmeldungen')}
      </div></div>`;
    }
    if (AP.avalanche?.mapOn) h += AP.avalanche.legendHtml();
    if (M.overlays.slope) h += `<div class="leg-box"><b>Steile Hänge</b><div class="leg-row">${[['#F0E208', '30–35°'], ['#F16D23', '35–40°'], ['#DC045A', '40–45°'], ['#C688B9', '45–50°'], ['#4A4A4A', 'über 50°']].map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div><small>swisstopo, ab Zoom 8 sichtbar. Hangneigung allein sagt nichts über die Lawinengefahr.</small></div>`;
    if (M.overlays.pistes === true && AP.settings.season === 'winter') h += `<div class="leg-box"><b>Pisten und Bahnen</b><div class="leg-row"><span><i class="ln" style="background:#2563EB"></i>leicht (blau)</span><span><i class="ln" style="background:#DC2626"></i>mittel (rot)</span><span><i class="ln" style="background:#111827"></i>schwer (schwarz)</span></div><small>Pisten ab Zoom 10 (OpenStreetMap-Daten), Bahnen und Lifte von swisstopo. Massgebend ist der Pistenplan des Skigebiets.</small></div>`;
    if (M.overlays.wrz === true) h += `<div class="leg-box"><b>Wildruhezonen</b><div class="leg-row"><span><i style="background:#FF9B8D"></i>rechtsverbindlich</span><span><i style="background:#FFE680"></i>empfohlen</span><span><i class="ln" style="background:#139800"></i>erlaubter Weg</span><span><i class="ln dash" style="background:#139800"></i>Weg mit Einschränkung</span></div><small>BAFU und Kantone. In rechtsverbindlichen Zonen nur die eingezeichneten Wege benutzen.</small></div>`;
    return h;
  };
  M.bindLegendToggles = (root) => {
    if (!root) return;
    root.querySelectorAll('[data-leg-ov]').forEach((inp) => {
      inp.onchange = () => {
        const k = inp.dataset.legOv, on = inp.checked;
        if (k === 'water') { AP.water?.toggle?.(on); return; }
        if (k === 'reports') { AP.reports?.toggle?.(on); return; }
        if (k === 'wtrails' || k === 'snowshoe' || k === 'skitours') {
          M.overlays[k] = on;
          if (on) M.overlays.trails = true;
          else if (M.overlays.wtrails === false && M.overlays.snowshoe === false && M.overlays.skitours === false) M.overlays.trails = false;
        } else if (k === 'hikeT1' || k === 'hikeT2' || k === 'hikeT4') {
          M.overlays[k] = on;
          if (on) M.overlays.trails = true;
          else if (M.overlays.hikeT1 === false && M.overlays.hikeT2 === false && M.overlays.hikeT4 === false) M.overlays.trails = false;
        } else {
          M.overlays[k] = on;
        }
        AP.store.set('overlays6', M.overlays);
        M.applyOverlays();
      };
    });
  };
  // Gezeichnet wird die Legende in js/legende.js
  M.legends = () => AP.legende?.soon();

  M.addHtmlMarker = (el, ll, o) => new maplibregl.Marker({ element: el, ...(o || {}) }).setLngLat(ll).addTo(map);

  // 4.60: Filmreifer 3D-Routenflug (Flyover) entlang einer Tour
  let flyRaf = 0;
  M.stopFlyover = () => { if (flyRaf) { cancelAnimationFrame(flyRaf); flyRaf = 0; } };
  M.flyover = (coords, opts) => {
    if (AP.flyover?.play) { AP.flyover.play({ ...(opts || {}), coords }); return; }
    if (!map || M.noGL || !coords || coords.length < 2) return;
    if (AP.pro && !AP.pro.isPro()) { AP.pro.open('flyover', () => M.flyover(coords)); return; }
    M.stopFlyover();
    if (!M.is3d) { M.set3d(true); AP.$('#btn3d')?.classList.add('on'); }
    if (!AP.wide()) AP.panel.set('peek');
    const step = Math.max(1, Math.floor(coords.length / 60));
    const pts = coords.filter((_, i) => i === 0 || i === coords.length - 1 || i % step === 0);
    const dur = 7500;
    const t0 = performance.now();
    const cancel = () => M.stopFlyover();
    map.once('mousedown', cancel);
    map.once('touchstart', cancel);
    map.once('wheel', cancel);
    AP.toast('3D-Routenflug gestartet (Karte berühren zum Stoppen)', 2600);
    const tick = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      const pos = u * (pts.length - 1);
      const idx = Math.min(pts.length - 2, Math.floor(pos));
      const f = pos - idx;
      const a = pts[idx], b = pts[idx + 1];
      const lng = a[0] + (b[0] - a[0]) * f;
      const lat = a[1] + (b[1] - a[1]) * f;
      const look = pts[Math.min(pts.length - 1, idx + 3)];
      const brg = (Math.atan2((look[0] - lng) * Math.cos((lat * Math.PI) / 180), look[1] - lat) * 180) / Math.PI;
      map.jumpTo({ center: [lng, lat], zoom: 13.4, pitch: 66, bearing: brg, padding: M.padding() });
      if (u < 1) flyRaf = requestAnimationFrame(tick);
      else flyRaf = 0;
    };
    flyRaf = requestAnimationFrame(tick);
  };

  // 4.52: Schnelle Schneegrenze auf Sommer-Wanderwegen im Winter (DEM Zoom 8 + Zellen-Cache + Subsampling):
  // Nur Abschnitte mit Schnee (>= 5 cm aus Live-Schneedaten + Höhenmodell) werden gestrichelt, durchgezogene Linien sind aktuell schneefrei.
  let snowTrailT = 0, snowTrailTok = 0, snowTrailBound = false;
  M.scheduleSnowTrails = () => {
    clearTimeout(snowTrailT);
    snowTrailT = setTimeout(() => M.updateSnowTrails(), 120);
  };
  M.updateSnowTrails = async () => {
    if (!map || M.noGL || AP.settings.season !== 'winter') return;
    if (!map.getLayer('vtrail-snow-dash') || map.getLayoutProperty('vtrail-snow-dash', 'visibility') === 'none') return;
    if (!snowTrailBound) {
      snowTrailBound = true;
      map.on('moveend', () => M.scheduleSnowTrails());
      map.on('idle', () => { if (AP.settings.season === 'winter' && map.getLayoutProperty('vtrail-snow-dash', 'visibility') !== 'none' && !M._snowTrailHasData) M.scheduleSnowTrails(); });
    }
    if (map.getZoom() < 9.5) { M._snowTrailHasData = false; M.setData('vtrail-snow', fc([])); return; }
    const tok = ++snowTrailTok;
    try {
      const SC = AP.snowcover, F = AP.fog;
      if (!SC?.prepare || !F?.dem) return;
      const scReady = SC.grid ? Promise.resolve() : SC.prepare();
      const layers = ['vtrail', 'vtrail-mtn', 'vtrail-alp'].filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
      if (!layers.length) return;
      // Zoom 8 DEM-Kacheln (1–2 statt 12 Kacheln -> ~8x schneller bei völlig ausreichender Höhenauflösung für die Schneegrenze)
      const Z = 8, nTile = 1 << Z;
      const toXY = (lon, lat) => {
        const x = ((lon + 180) / 360) * nTile;
        const r = (lat * Math.PI) / 180;
        const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * nTile;
        return [x, y];
      };
      const b = map.getBounds();
      const [x0, y0] = toXY(b.getWest(), b.getNorth());
      const [x1, y1] = toXY(b.getEast(), b.getSouth());
      const bx0 = Math.floor(x0), bx1 = Math.floor(x1), by0 = Math.floor(y0), by1 = Math.floor(y1);
      const tileJobs = [];
      const dems = new Map();
      for (let bx = bx0; bx <= bx1 && tileJobs.length < 6; bx++) {
        for (let by = by0; by <= by1 && tileJobs.length < 6; by++) {
          const k = `${bx}/${by}`;
          tileJobs.push(F.dem(Z, bx, by).then((t) => t && dems.set(k, t)).catch(() => {}));
        }
      }
      // Schneedaten & DEM-Kacheln parallel laden
      await Promise.all([scReady, ...tileJobs]);
      if (tok !== snowTrailTok || !SC.grid || !dems.size) return;
      const feats = map.queryRenderedFeatures({ layers });
      if (!feats.length) { M._snowTrailHasData = false; return; }
      const eleAt = (lon, lat) => {
        const [tx, ty] = toXY(lon, lat);
        const bx = Math.floor(tx), by = Math.floor(ty);
        const t = dems.get(`${bx}/${by}`);
        if (!t) return null;
        const sx = Math.max(0, Math.min(t.w - 1, Math.floor((tx - bx) * t.w)));
        const sy = Math.max(0, Math.min(t.w - 1, Math.floor((ty - by) * t.w)));
        const p = (sy * t.w + sx) * 4;
        return t.d[p] * 256 + t.d[p + 1] + t.d[p + 2] / 256 - 32768;
      };
      // Schneegrenze pro ~500m-Rasterzelle cachen, statt SC.at() für jeden einzelnen Punkt neu zu interpolieren
      const cellCache = new Map();
      const isSnowy = (c) => {
        const ck = ((c[0] * 180) | 0) + ',' + ((c[1] * 240) | 0);
        let v = cellCache.get(ck);
        if (v !== undefined) return v;
        const h = eleAt(c[0], c[1]);
        v = h != null && (SC.at(c, h)?.cm || 0) >= 5;
        cellCache.set(ck, v);
        return v;
      };
      const snowy = [];
      for (let fi = 0; fi < feats.length; fi++) {
        const g = feats[fi].geometry;
        if (!g) continue;
        const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        for (const coords of parts) {
          const len = coords.length;
          if (len < 2) continue;
          const step = len > 24 ? Math.ceil(len / 20) : 1;
          let cur = null;
          for (let i = 0; i < len; i += step) {
            const c = coords[i];
            if (isSnowy(c)) {
              if (!cur) cur = i > 0 ? [coords[Math.max(0, i - step)], c] : [c];
              else cur.push(c);
            } else if (cur) {
              if (cur.length >= 2) snowy.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: cur }, properties: {} });
              cur = null;
            }
          }
          if (step > 1 && isSnowy(coords[len - 1])) {
            if (!cur) cur = [coords[len - 2], coords[len - 1]];
            else cur.push(coords[len - 1]);
          }
          if (cur && cur.length >= 2) snowy.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: cur }, properties: {} });
        }
      }
      M._snowTrailHasData = true;
      M.setData('vtrail-snow', fc(snowy));
    } catch {}
  };
})();
