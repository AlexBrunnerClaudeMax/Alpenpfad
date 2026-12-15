/* Karte: swisstopo Landeskarte (2D), Vektorkarte mit geraden Namen (3D/Modern), Luftbild.
   ÖV-Haltestellen wie bei Maps, Antippen zeigt immer nützliche Infos. */
(function () {
  'use strict';
  const AP = window.AP;
  const M = (AP.map = {});
  const WMTS = (layer, ext = 'jpeg') => `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
  const VT = 'https://vectortiles.geo.admin.ch';
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  // Handy erkennen: Touch + kleiner Bildschirm -> leichtere Einstellungen, damit alles flüssig bleibt
  const MOBILE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  const LOWEND = MOBILE && ((navigator.deviceMemory || 4) <= 3 || (navigator.hardwareConcurrency || 8) <= 4);
  M.mobile = MOBILE; M.lowEnd = LOWEND;
  // Kartenschärfe: früher dauerhaft gedrosselt gespeichert, das wird jetzt gelöscht (nur noch pro Sitzung)
  try { localStorage.removeItem('ap2_pr'); } catch (e) {}
  M.sharp = () => AP.store.get('sharp', false) === true;
  M.prMax = () => Math.min(dpr, M.sharp() ? 3 : LOWEND ? 1.5 : 2);
  M.setSharp = (on) => { AP.store.set('sharp', !!on); try { map?.setPixelRatio?.(M.prMax()); } catch (e) {} };
  const TS = !MOBILE && dpr >= 2 ? 192 : 256; // kleinere Kacheln = höhere Zoomstufe = scharf
  const CHB = [5.1, 45.4, 11.3, 48.2];

  let map, markers = [], routeMarkers = [], meMarker = null;
  M.base = AP.store.get('base', 'map'); // map | modern | photo
  if (!['map', 'modern', 'photo'].includes(M.base)) M.base = 'map';
  M.is3d = AP.store.get('3d', false);
  M.overlays = AP.store.get('overlays4', null) || Object.assign(AP.store.get('overlays3', { trails: true, slope: false, oev: true }), { sights: false });

  const fc = (features) => ({ type: 'FeatureCollection', features });
  M.fc = fc;
  const DATA = { meacc: fc([]), tours: fc([]), route: fc([]), track: fc([]), huts: fc([]), slf: fc([]), sights: fc([]), plan: fc([]), snow: fc([]), ski: fc([]), tourhl: fc([]) };

  // ---------- Stile ----------
  const styleCache = {};
  async function vecStyle(name) {
    if (!styleCache[name]) styleCache[name] = AP.fetchJSON(`${VT}/styles/${name}/style.json`, { ttl: 6 * 3600e3, timeout: 12000 });
    try { return JSON.parse(JSON.stringify(await styleCache[name])); } catch (e) { delete styleCache[name]; throw e; }
  }
  M.bldOn = () => !LOWEND && (M.is3d || M.base === 'modern');
  M.kind = () => (M.base === 'photo' ? 'img' : M.base === 'modern' ? 'vec' : 'lk');

  const vtSource = (name) => ({ type: 'vector', tiles: [`${VT}/tiles/ch.swisstopo.${name}.vt/v1.0.0/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14, bounds: [3.57, 44.18, 13.66, 48.88], attribution: '© swisstopo' });
  function extraSources() {
    return {
      trails: { type: 'raster', tiles: [WMTS('ch.swisstopo.swisstlm3d-wanderwege', 'png')], tileSize: TS, minzoom: 12, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85] },
      wtrails: { type: 'raster', tiles: [WMTS('ch.astra.winterwanderwege', 'png')], tileSize: TS, minzoom: 9, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85] },
      snowshoe: { type: 'raster', tiles: [WMTS('ch.astra.schneeschuhwanderwege', 'png')], tileSize: TS, minzoom: 9, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85] },
      slope: { type: 'raster', tiles: [WMTS('ch.swisstopo.hangneigung-ueber_30', 'png')], tileSize: TS, minzoom: 8, maxzoom: 17, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '© swisstopo' },
      wrz: { type: 'raster', tiles: [WMTS('ch.bafu.wrz-wildruhezonen_portal', 'png')], tileSize: TS, minzoom: 7, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '© BAFU' },
      pistes: { type: 'raster', tiles: ['https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png'], tileSize: 256, minzoom: 9, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.85], attribution: '<a href="https://www.opensnowmap.org" target="_blank" rel="noopener">OpenSnowMap</a>' },
      dem: { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: MOBILE ? 12 : 13, attribution: '© Mapterhorn' }
    };
  }
  const OV_LAYERS = [
    { id: 'ov-slope', type: 'raster', source: 'slope', minzoom: 8, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.6 } },
    { id: 'ov-wrz', type: 'raster', source: 'wrz', minzoom: 7, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.75 } },
    { id: 'ov-trails', type: 'raster', source: 'trails', layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 14, 1] } },
    { id: 'ov-wtrails', type: 'raster', source: 'wtrails', minzoom: 10.5, layout: { visibility: 'none' } },
    { id: 'ov-snowshoe', type: 'raster', source: 'snowshoe', minzoom: 10.5, layout: { visibility: 'none' } },
    { id: 'ov-pistes', type: 'raster', source: 'pistes', minzoom: 9.5, layout: { visibility: 'none' }, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 9.5, 0, 10.5, 0.95] } }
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
    // Wanderwege direkt aus der Vektorkarte: gelb-orange = Wanderweg, rot gestrichelt = Bergweg, blau gestrichelt = Alpinweg
    const flt = (kinds) => ['all', ['has', 'sac_scale'], ['match', ['get', 'class'], VTRAIL_CLS, true, false], ['match', ['get', 'sac_scale'], kinds, true, false]];
    const w = (a, b, c, d) => ['interpolate', ['linear'], ['zoom'], 11.5, a, 13, b, 15, c, 18, d];
    const base = { type: 'line', source: 'base_v1.0.0', 'source-layer': 'transportation', minzoom: 11.5, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' } };
    const op = ['interpolate', ['linear'], ['zoom'], 11.5, 0, 12.3, 1];
    const trails = [
      { ...base, id: 'vtrail-case', filter: flt(['hiking', 'mountain_hiking', 'alpine_hiking', 'demanding_mountain_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking']), paint: { 'line-color': '#FFFFFF', 'line-width': w(2.2, 3.4, 4.6, 7), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0, 12.3, 0.85] } },
      { ...base, id: 'vtrail', filter: flt(['hiking']), paint: { 'line-color': winter ? '#D9468F' : '#EE8A12', 'line-width': w(1, 1.7, 2.5, 4.2), 'line-opacity': op } },
      { ...base, id: 'vtrail-mtn', filter: flt(['mountain_hiking', 'demanding_mountain_hiking']), layout: { ...base.layout, 'line-cap': 'butt' }, paint: { 'line-color': '#E0362C', 'line-width': w(1, 1.7, 2.5, 4.2), 'line-opacity': op, 'line-dasharray': [2.4, 1.3] } },
      { ...base, id: 'vtrail-alp', filter: flt(['alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking']), layout: { ...base.layout, 'line-cap': 'butt' }, paint: { 'line-color': '#2563EB', 'line-width': w(1, 1.7, 2.5, 4.2), 'line-opacity': op, 'line-dasharray': [1.6, 1.4] } }
    ];
    let ti = at('l1_road_casing'); if (ti < 0) ti = st.layers.findIndex((l) => l.type === 'symbol');
    st.layers.splice(ti < 0 ? st.layers.length : ti, 0, ...trails);
  }
  async function buildStyle() {
    const kind = M.kind();
    const winter = AP.settings.season === 'winter';
    let st;
    if (kind === 'lk') {
      st = {
        version: 8,
        glyphs: `${VT}/fonts/{fontstack}/{range}.pbf`,
        sources: {
          lk: { type: 'raster', tiles: [WMTS(winter ? 'ch.swisstopo.pixelkarte-farbe-winter' : 'ch.swisstopo.pixelkarte-farbe')], tileSize: TS, maxzoom: 18, bounds: CHB, attribution: '© swisstopo' },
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
        if (kind !== 'img') modernize(st, winter);
      } catch {
        AP.toast('Vektorkarte nicht erreichbar, zeige Landeskarte');
        M.base = 'map'; M.is3d = false;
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
    return st;
  }

  // ---------- Eigene Ebenen (werden nach jedem Stilwechsel neu gesetzt) ----------
  const OEV = { railway_station: 'train', halt: 'train', tram_stop: 'tram', bus_stop: 'bus', funicular_stop: 'funi', cable_car_station: 'cable', gondola_station: 'cable', chair_lift_station: 'chair', ferry_terminal: 'boat' };
  M.OEV = OEV;
  const OEV_COL = { train: '#C8102E', tram: '#0E7C86', bus: '#2563EB', funi: '#9333EA', cable: '#7C3AED', chair: '#7C3AED', boat: '#0369A1' };
  M.OEV_COL = OEV_COL;
  const ICONS = {
    train: 'M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-2 2.8l2 2.2h-2.5l-1.8-2H8.3l-1.8 2H4l2-2.2A3 3 0 0 1 4 15V6a3 3 0 0 1 3-3zM6 7v4h12V7zm2 6.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm8 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z',
    tram: 'M9 2h6v2h-2v1h2a3 3 0 0 1 3 3v8a3 3 0 0 1-2 2.8l2 2.2h-2.5l-1.8-2H10.3l-1.8 2H6l2-2.2A3 3 0 0 1 6 16V8a3 3 0 0 1 3-3h2V4H9zM8 8v4h8V8zm1 6.5a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z',
    bus: 'M6 3h12a2 2 0 0 1 2 2v11a2 2 0 0 1-1 1.7V20h-3v-2H8v2H5v-2.3A2 2 0 0 1 4 16V5a2 2 0 0 1 2-2zM6 6v5h12V6zm1.5 7.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm9 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z',
    funi: 'M4 20 20 6v3L8 20zM9 9h6a2 2 0 0 1 2 2v3l-8 5H7a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2zm-1 3v2h3l3-2z',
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
  M.skiSvg = (size = 22) => `<svg width="${size}" height="${size}" viewBox="-4 -4 32 32" aria-hidden="true"><rect x="-4" y="-4" width="32" height="32" rx="9" fill="#fff"/><rect x="-2" y="-2" width="28" height="28" rx="7" fill="${SKI_BLUE}"/><path d="${'M15 2.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2.4 15.2l19.8 5.4-.5 1.9L1.9 17.1zM9.5 7.5h5.2l2.6 3.4-1.6 1.2-1.6-2-1.4 2.6 2.4 2.4-.4 3.2-2-.5.3-2-3.3-3.2 1.6-3.2H10l-1.8 2.6-1.6-1.1z'}" fill="#fff" fill-rule="evenodd"/></svg>`;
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
  M.poiSvg = (k, size = 22) => { const [c, d] = POI_IC[k] || POI_IC.view; return `<svg width="${size}" height="${size}" viewBox="-3 -3 30 30" aria-hidden="true"><circle cx="12" cy="12" r="15" fill="${c}"/><path d="${d}" fill="#fff" fill-rule="evenodd"/></svg>`; };
  const poiIcon = (k) => canvasIcon((x, s) => {
    const [c, d] = POI_IC[k];
    x.fillStyle = '#fff'; x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, 7); x.fill();
    const g = x.createLinearGradient(0, 0, 0, s); g.addColorStop(0, c); g.addColorStop(1, shade(c));
    x.fillStyle = g; x.beginPath(); x.arc(s / 2, s / 2, s * 0.42, 0, 7); x.fill();
    x.save(); x.translate(s * 0.22, s * 0.2); x.scale((s * 0.56) / 24, (s * 0.56) / 24); x.fillStyle = '#fff'; x.fill(new Path2D(d), 'evenodd');
    x.restore();
  }, 26);
  function shade(hex) { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.round(v * 0.72)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }

  const effortColor = ['#16A34A', '#16A34A', '#CA8A04', '#EA580C', '#DC2626'];

  function addAppLayers() {
    for (const k of Object.keys(OEV_COL)) if (!map.hasImage('oev-' + k)) { const i = oevIcon(k); map.addImage('oev-' + k, i.img, { pixelRatio: i.ratio }); }
    if (!map.hasImage('sight')) { const i = sightIcon(); map.addImage('sight', i.img, { pixelRatio: i.ratio }); }
    if (!map.hasImage('ski-badge')) { const i = skiIcon(); map.addImage('ski-badge', i.img, { pixelRatio: i.ratio }); }
    if (!map.hasImage('ski-pill')) { const i = skiPill(); map.addImage('ski-pill', i.img, i.opt); }
    for (const k of Object.keys(POI_IC)) if (!map.hasImage('poi-' + k)) { const i = poiIcon(k); map.addImage('poi-' + k, i.img, { pixelRatio: i.ratio }); }
    for (const [k, d] of Object.entries(DATA)) if (!map.getSource(k)) map.addSource(k, { type: 'geojson', data: d, lineMetrics: k === 'route' });
    const add = (l) => { if (!map.getLayer(l.id)) map.addLayer(l); };
    const lineL = { 'line-cap': 'round', 'line-join': 'round' };
    const avaVis = AP.avalanche?.mapOn ? 'visible' : 'none';
    add({ id: 'me-acc', type: 'fill', source: 'meacc', paint: { 'fill-color': '#2563EB', 'fill-opacity': 0.13 } });
    add({ id: 'me-acc-line', type: 'line', source: 'meacc', paint: { 'line-color': '#2563EB', 'line-opacity': 0.45, 'line-width': 1 } });
    add({ id: 'slf-fill', type: 'fill', source: 'slf', layout: { visibility: avaVis }, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.38 } });
    add({ id: 'slf-line', type: 'line', source: 'slf', layout: { visibility: avaVis }, paint: { 'line-color': '#fff', 'line-width': 1 } });
    add({ id: 'tours-casing', type: 'line', source: 'tours', paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 2.5, 13, 6], 'line-opacity': 0.9 }, layout: lineL });
    add({ id: 'tours-line', type: 'line', source: 'tours', paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.4, 13, 3.5] }, layout: lineL });
    // Gewählte Tour aus der Liste: dick hervorgehoben
    add({ id: 'tourhl-casing', type: 'line', source: 'tourhl', paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 6, 13, 11] }, layout: lineL });
    add({ id: 'tourhl-line', type: 'line', source: 'tourhl', paint: { 'line-color': '#0F3D2E', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 3, 13, 6] }, layout: lineL });
    add({ id: 'plan-casing', type: 'line', source: 'plan', paint: { 'line-color': '#fff', 'line-width': 8 }, layout: lineL });
    add({ id: 'plan-line', type: 'line', source: 'plan', paint: { 'line-color': '#7C3AED', 'line-width': 4.5 }, layout: lineL });
    add({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 6, 15, 11] }, layout: lineL });
    add({ id: 'route-line', type: 'line', source: 'route', paint: { 'line-color': '#E11D48', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3.5, 15, 6.5] }, layout: lineL });
    add({ id: 'track-line', type: 'line', source: 'track', paint: { 'line-color': '#2563EB', 'line-width': 4, 'line-dasharray': [1, 1.5] } });
    // 3D-Häuser (swisstopo-Gebäude mit Höhe), nur im 3D-Modus
    if (!map.getLayer('bld3d')) {
      const before = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      map.addLayer({ id: 'bld3d', type: 'fill-extrusion', source: 'base_v1.0.0', 'source-layer': 'building', minzoom: MOBILE ? 14 : 13, layout: { visibility: M.bldOn() ? 'visible' : 'none' },
        paint: { 'fill-extrusion-color': M.kind() === 'img' ? '#E7E2DA' : ['match', ['get', 'class'], 'roof', '#D6D3CE', '#E4E0DA'], 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], MOBILE ? 14 : 13, 0, MOBILE ? 14.8 : 14, 0.92], 'fill-extrusion-vertical-gradient': true } }, before);
    }
    const symTxt = { 'text-font': ['Frutiger Neue Condensed Medium'], 'text-offset': [0, 1.05], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 8, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' };
    const symPaint = (c) => ({ 'text-color': c, 'text-halo-color': '#fff', 'text-halo-width': 1.6 });
    // Gipfel mit Höhe
    const pk = ['get', 'class'];
    add({ id: 'peaks', type: 'symbol', source: 'base_v1.0.0', 'source-layer': 'mountain_peak', minzoom: 9,
      filter: ['all', ['has', 'name'], ['any', ['in', pk, ['literal', ['main_peak', 'alpine_peak']]], ['all', ['in', pk, ['literal', ['peak', 'main_hill']]], ['>=', ['zoom'], 11.5]], ['all', ['==', pk, 'hill'], ['>=', ['zoom'], 13]]]],
      layout: { ...symTxt, 'icon-image': ['match', pk, ['main_hill', 'hill'], 'poi-hill', 'poi-peak'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.55, 13, 0.85], 'symbol-sort-key': ['coalesce', ['get', 'rank'], 9],
        'text-field': ['step', ['zoom'], '', 10.5, ['format', ['get', 'name'], {}, '\n', {}, ['concat', ['to-string', ['round', ['coalesce', ['get', 'ele'], 0]]], ' m'], { 'font-scale': 0.85 }]], 'text-size': 12 },
      paint: symPaint('#1F2937') });
    // Hütten (eigene Liste) und Orte aus der swisstopo-Karte
    add({ id: 'huts', type: 'symbol', source: 'huts', minzoom: 9.5,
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
    add({ id: 'snow-pts', type: 'circle', source: 'snow', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 11, 11, 15], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    add({ id: 'snow-txt', type: 'symbol', source: 'snow', layout: { 'text-field': ['get', 'label'], 'text-font': ['Frutiger Neue Condensed Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10.5, 11, 13], 'text-allow-overlap': true, 'text-pitch-alignment': 'viewport' }, paint: { 'text-color': '#0B2540' } });
    // Landeskarte: unsichtbare, billige Kreise zum Antippen statt unsichtbarer Schrift-Ebenen (spart Rechenzeit beim Zoomen)
    for (const id of ['peaks', 'huts', 'pois2']) {
      const l = map.getLayer(id); if (!l || map.getLayer(id + '-tap')) continue;
      const d = map.getStyle().layers.find((x) => x.id === id);
      map.addLayer({ id: id + '-tap', type: 'circle', source: d.source, ...(d['source-layer'] ? { 'source-layer': d['source-layer'] } : {}), minzoom: d.minzoom || 0, ...(d.filter ? { filter: d.filter } : {}), layout: { visibility: 'none' }, paint: { 'circle-radius': 12, 'circle-opacity': 0, 'circle-stroke-opacity': 0 } });
    }
    add({ id: 'sights', type: 'symbol', source: 'sights', layout: { 'icon-image': 'sight', 'icon-size': ['interpolate', ['linear'], ['zoom'], 7, 0.62, 12, 0.95], 'icon-allow-overlap': true, 'symbol-sort-key': ['get', 'rank'], 'text-field': ['step', ['zoom'], '', 9.5, ['get', 'name']], 'text-font': ['Frutiger Neue Condensed Medium'], 'text-size': 12.5, 'text-offset': [0, 1.25], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 8, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' }, paint: { 'text-color': '#7C2D12', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
    // ÖV-Haltestellen aus der swisstopo-Vektorkarte (jede Haltestelle der Schweiz, mit Abfahrten)
    const sub = ['get', 'subclass'];
    const isTrain = ['==', sub, 'railway_station'];
    const isLift = ['in', sub, ['literal', ['cable_car_station', 'gondola_station', 'funicular_stop', 'chair_lift_station']]];
    add({
      id: 'oev', type: 'symbol', source: 'base_v1.0.0', 'source-layer': 'poi', minzoom: 10,
      filter: ['all', ['has', 'station_id'], ['in', sub, ['literal', Object.keys(OEV)]], ['any', isTrain, ['>=', ['zoom'], 12], ['all', isLift, ['>=', ['zoom'], 11]]]],
      layout: {
        'icon-image': ['match', sub, ...Object.entries(OEV).flatMap(([k, v]) => [k, 'oev-' + v]), 'oev-bus'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.62, 13, 0.8, 16, 1],
        'icon-padding': 1,
        'symbol-sort-key': ['case', isTrain, 0, isLift, 1, 2],
        'text-field': ['step', ['zoom'], ['case', isTrain, ['get', 'name'], ''], 14, ['get', 'name']],
        'text-font': ['Frutiger Neue Condensed Regular'], 'text-size': 12, 'text-offset': [0.95, 0], 'text-anchor': 'left', 'text-optional': true, 'text-max-width': 9,
        'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport'
      },
      paint: { 'text-color': '#1F2937', 'text-halo-color': '#fff', 'text-halo-width': 1.6 }
    });
    M.applyOverlays();
    if (M.is3d) map.setTerrain({ source: 'dem', exaggeration: 1.25 });
    AP.emit('map:style');
  }

  M.setData = (src, data) => { DATA[src] = data; if (map && map.getSource(src)) map.getSource(src).setData(data); };

  let styleToken = 0;
  M.applyStyle = async () => {
    const tok = ++styleToken;
    const st = await buildStyle();
    if (tok !== styleToken) return;
    M.curKind = M.kind();
    // Landeskarte nicht weiter als ihre echte Auflösung vergrössern (sonst leere oder verpixelte Kacheln)
    map.setMaxZoom(M.curKind === 'lk' ? 17.5 : 18.5);
    map.setStyle(st, { diff: false });
  };

  M.init = () => {
    globalThis.__apLodScale = 1;
    // Mehr Kacheln gleichzeitig laden (HTTP/2), damit beim Hineinzoomen schneller alles scharf ist
    try { maplibregl.setMaxParallelImageRequests(LOWEND ? 16 : 24); } catch (e) {}
    try {
      map = M.gl = new maplibregl.Map({
        container: 'map',
        style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#E9EEEA' } }] },
        center: [8.23, 46.45], zoom: 6.9, minZoom: 6.5, maxZoom: 18.5, maxPitch: 75,
        maxBounds: [[3.5, 44.8], [13, 49]],
        pixelRatio: M.prMax(),
        maxTileCacheZoomLevels: LOWEND ? 4 : 6,
        refreshExpiredTiles: false,
        renderWorldCopies: false,
        trackResize: true,
        attributionControl: { compact: true },
        fadeDuration: MOBILE ? 100 : 150,
        cancelPendingTileRequestsWhileZooming: false,
        dragRotate: true, touchPitch: true
      });
    } catch (e) {
      /* Ohne WebGL: App bleibt bedienbar (Touren, Wetter, Notruf), nur die Karte fehlt */
      M.noGL = true;
      const d = new Proxy(function () {}, { get: (t, k) => (k === 'then' || typeof k === 'symbol' ? undefined : k === 'loaded' || k === 'isStyleLoaded' ? () => false : k === 'valueOf' ? () => 0 : k === 'toString' ? () => '' : d), apply: () => d });
      map = M.gl = d;
      document.getElementById('map').innerHTML = '<div class="nogl-msg" style="display:grid;place-items:center;height:100%;padding:24px;text-align:center;color:#55606A;font-size:15px">Die Karte braucht WebGL. Bitte Browser aktualisieren oder Hardware-Beschleunigung einschalten.</div>';
    }
    map.touchZoomRotate.enableRotation();
    // Automatisch flüssig: ruckelt das Verschieben, wird die Karte etwas weniger fein gezeichnet.
    // Nur für diese Sitzung und mit Erholung: läuft es wieder flüssig, wird sie schrittweise wieder scharf.
    // Mit «Hohe Kartenschärfe» (Einstellungen) bleibt sie immer voll scharf.
    { let fr = [], raf = 0, last = 0, slow = 0, fast = 0;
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
    // 3D: Kamera nie in den Berg fahren lassen (sonst Wände, keine Namen, Massstab NaN)
    let camRaf = 0;
    const camGuard = () => {
      camRaf = 0;
      if (!map.getTerrain() || orbitRaf) return;
      // Höhe der Kartenmitte nachführen: MapLibre bleibt sonst auf 0 m, wenn das Gelände erst nach dem Einschalten lädt
      try {
        const tr = map.transform, t = map.terrain;
        if (t && !map.isMoving()) {
          const e = t.getElevationForLngLatZoom(map.getCenter(), tr.tileZoom);
          if (Number.isFinite(e) && Math.abs(e - tr.elevation) > 30) { tr.elevation = e; map.jumpTo({ center: map.getCenter() }); }
        }
      } catch (e) {}
      // Kamera über dem Gelände halten: lieber etwas herauszoomen als in den Berg fahren
      try {
        const tr = map.transform, cp = tr.getCameraPosition();
        const g = map.terrain ? map.terrain.getElevationForLngLatZoom(cp.lngLat, tr.tileZoom) || 0 : 0;
        const above = cp.altitude - tr.elevation, need = g + 250 - tr.elevation;
        if (Number.isFinite(above) && above > 0 && need > above) map.setZoom(Math.max(map.getMinZoom(), map.getZoom() - Math.log2(need / above)));
      } catch (e) {}
    };
    map.on('move', () => { if (!camRaf && map.getTerrain()) camRaf = requestAnimationFrame(camGuard); });
    map.on('moveend', () => map.getTerrain() && camGuard());
    map.on('idle', () => map.getTerrain() && camGuard());
    map.on('sourcedata', (e) => { if (e.sourceId === 'dem' && e.tile && map.getTerrain() && !map.isMoving()) { clearTimeout(camGuard.t); camGuard.t = setTimeout(camGuard, 250); } });
    map.on('style.load', () => {
      addAppLayers();
      if (!M.loaded) { M.loaded = true; AP.emit('map:ready'); }
    });
    M.applyStyle();
    // Skigebiete für die Karte
    fetch('data/ski.json').then((r) => r.json()).then((list) => {
      M.skiList = list;
      M.setData('ski', fc(list.map((r) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r[3], r[2]] }, properties: { name: r[0], short: r[0].split(/ \(| – | - /)[0], max: r[5] || r[4], km: r[6] || 0, range: r[5] ? `${AP.fmtNum(r[4])}–${AP.fmtNum(r[5])} m` : `ab ${AP.fmtNum(r[4])} m` } }))));
    }).catch(() => {});
    // Pisten-Ebene nicht erreichbar: einmal melden und ausblenden
    let pisteErr = 0;
    map.on('error', (e) => { if (e?.sourceId === 'pistes' && ++pisteErr === 4) { M.overlays.pistes = false; M.applyOverlays(); AP.toast('Pistenplan gerade nicht erreichbar'); } });
    AP.data.ready.then(() => {
      const huts = AP.data.poi?.huts || [];
      M.setData('huts', fc(huts.map((h) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [h[2], h[1]] }, properties: { name: h[0], ele: h[3], typ: h[4] } }))));
    });
    // Antippen: immer passende Infos
    map.on('click', (e) => {
      if (AP.app.view === 'radar') return AP.emit('radar:tap', [e.lngLat.lng, e.lngLat.lat]);
      if (AP.street?.on) return AP.street.at([e.lngLat.lng, e.lngLat.lat], e.point);
      if (AP.plan?.active) return AP.plan.tap([e.lngLat.lng, e.lngLat.lat]);
      M.stopOrbit();
      const pad = MOBILE ? 18 : 12, box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
      const vis = (l) => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none';
      const layers = ['ski-pt', 'ski-txt', 'oev', 'sights', 'huts', 'peaks', 'pois2', 'huts-tap', 'peaks-tap', 'pois2-tap', 'snow-pts', 'tours-line'].filter(vis);
      // das nächstgelegene Symbol zuerst (nicht irgendeins im Fangbereich)
      const near = (a) => { const g = a.geometry; if (g.type !== 'Point') return 1e9; const q = map.project(g.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y); };
      const cand = layers.length ? map.queryRenderedFeatures(box, { layers }) : [];
      const pts = cand.filter((x) => x.geometry.type === 'Point').sort((a, b) => near(a) - near(b));
      const f = pts[0] || cand[0] || (vis('slf-fill') ? map.queryRenderedFeatures(e.point, { layers: ['slf-fill'] })[0] : null);
      if (f) {
        const p = f.properties;
        if (/-tap$/.test(f.layer.id)) f.layer = { ...f.layer, id: f.layer.id.replace(/-tap$/, '') };
        if (f.layer.id === 'oev') return AP.app.go('station', { id: String(p.station_id), name: p.name, ll: f.geometry.coordinates, kind: OEV[p.subclass] });
        if (f.layer.id === 'sights') return AP.app.go('place', { sight: p.id });
        if (f.layer.id === 'huts') return AP.app.go('place', { ll: f.geometry.coordinates, name: p.name, ele: p.ele, type: 'hut', typ: p.typ });
        if (f.layer.id === 'peaks' || f.layer.id === 'pois2') return AP.app.go('place', { ll: f.geometry.coordinates, name: p.name, ele: p.ele, type: f.layer.id === 'peaks' ? 'mountain_peak' : 'poi', cls: p.subclass || p.class });
        if (f.layer.id === 'snow-pts') return AP.snow?.tap(p);
        if (f.layer.id === 'ski-pt' || f.layer.id === 'ski-txt') return AP.app.go('place', { ll: f.geometry.coordinates, name: p.name, ele: p.max, type: 'ski' });
        if (f.layer.id === 'slf-fill') return AP.avalanche.detail(p, [e.lngLat.lng, e.lngLat.lat]);
        if (f.layer.id === 'tours-line' && p.key) return AP.emit('tour:tap', p.key);
      }
      // Gipfel, Orte, Seen aus der Vektorkarte
      const named = map.queryRenderedFeatures(box).find((x) => x.layer.type === 'symbol' && ['mountain_peak', 'place', 'water_name', 'poi', 'park', 'area_name', 'aerodrome_label'].includes(x.sourceLayer) && x.properties.name);
      if (named) return AP.app.go('place', { ll: named.geometry.type === 'Point' ? named.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat], name: named.properties.name, ele: named.properties.ele, type: named.sourceLayer, cls: named.properties.class });
      // leere Stelle: wie swisstopo nichts öffnen, nur kurzer Hinweis beim ersten Mal
      if (!AP.store.get('lpHint', false)) { AP.store.set('lpHint', true); AP.toast('Lange drücken: Höhe und Koordinaten'); }
    });
    // Lange drücken: Ort mit Höhe und Koordinaten (wie swisstopo)
    let lp = null;
    const lpOpen = (pt) => { if (AP.plan?.active) return; const ll = map.unproject(pt); M.pin([ll.lng, ll.lat]); AP.app.go('place', { ll: [ll.lng, ll.lat], pin: true }); };
    map.on('touchstart', (e) => {
      clearTimeout(lp?.t); if (e.originalEvent.touches.length !== 1) { lp = null; return; }
      const pt = e.point; lp = { pt, t: setTimeout(() => { lp = null; navigator.vibrate?.(15); lpOpen(pt); }, 550) };
    });
    map.on('touchmove', (e) => { if (lp && (Math.abs(e.point.x - lp.pt.x) > 10 || Math.abs(e.point.y - lp.pt.y) > 10)) { clearTimeout(lp.t); lp = null; } });
    ['touchend', 'touchcancel', 'movestart', 'zoomstart'].forEach((ev) => map.on(ev, () => { if (lp) { clearTimeout(lp.t); lp = null; } }));
    map.on('contextmenu', (e) => { if (!MOBILE) lpOpen(e.point); });
    // Massstab wie bei swisstopo
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: 'metric' }), 'top-left');
    map.on('moveend', () => { const sc = document.querySelector('.maplibregl-ctrl-scale'); if (sc) sc.style.visibility = /NaN/.test(sc.textContent) ? 'hidden' : ''; });
    // Kompass erscheint, sobald die Karte gedreht ist
    const bn = AP.$('#btnNorth');
    if (bn) {
      bn.onclick = () => { if (M.follow === 'compass') M.setFollow('follow'); map.easeTo({ bearing: 0, pitch: M.is3d ? map.getPitch() : 0 }); };
      const upd = () => { const b = map.getBearing(); bn.classList.toggle('off', Math.abs(b) < 0.5 && M.follow !== 'compass'); bn.firstElementChild && (bn.firstElementChild.style.transform = `rotate(${-b}deg)`); };
      map.on('rotate', upd); upd();
    }
    // Verschieben beendet das Mitführen
    map.on('dragstart', () => { if (M.follow) M.setFollow(null); });
    map.on('mousemove', (e) => {
      const layers = ['oev', 'sights', 'huts', 'peaks', 'pois2', 'tours-line', 'ski-pt', 'ski-txt'].filter((l) => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
      if (!layers.length) return;
      map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, { layers }).length ? 'pointer' : '';
    });
    AP.$('#btn3d').classList.toggle('on', M.is3d);
    AP.$('#btn3d').setAttribute('aria-pressed', String(!!M.is3d));
    AP.$('#btn3d').onclick = () => M.set3d(!M.is3d);
    const sk = AP.$('#btnSki');
    if (sk) {
      sk.innerHTML = AP.ic('ski');
      sk.onclick = () => {
        const on = M.overlays.ski !== true;
        M.overlays.ski = on; AP.store.set('overlays4', M.overlays); M.applyOverlays();
        if (on && map.getZoom() < 7) map.easeTo({ zoom: 7.6, padding: M.padding() });
        AP.toast(on ? 'Skigebiete eingeblendet. Antippen: Schnee, Wetter, Anreise.' : 'Skigebiete ausgeblendet', 2200);
      };
    }
    AP.$('#btnLocate').innerHTML = AP.ic('locate');
    AP.$('#btnLocate').onclick = () => M.locateBtn();
    AP.on('season', () => M.applyStyle());
  };

  M.whenReady = (fn) => (M.loaded ? fn() : AP.on('map:ready', fn));

  M.setBase = (b) => {
    M.base = b;
    AP.store.set('base', b);
    if (M.kind() !== M.curKind) M.applyStyle();
  };
  M.applySeason = () => M.applyStyle();
  M.applyOverlays = () => {
    if (!map) return;
    setTimeout(() => AP.emit('overlays', M.overlays), 0);
    const winter = AP.settings.season === 'winter';
    const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    // Route offen: nur Karte + Route, keine Symbol-Flut (Planen behält die Wanderwege)
    const fo = !!M.focus && !AP.plan?.active;
    const tr = (M.overlays.trails && !fo) || !!AP.plan?.active;
    const vec = M.kind() === 'vec';
    vis('ov-trails', !winter && tr && !vec);
    for (const id of ['vtrail-case', 'vtrail', 'vtrail-mtn', 'vtrail-alp']) vis(id, !winter && tr && vec);
    vis('ov-wtrails', winter && tr);
    vis('ov-snowshoe', winter && tr);
    vis('ov-slope', M.overlays.slope);
    vis('ov-wrz', M.overlays.wrz === true);
    M.legends();
    // Wintersport nur als Zusatz: Skigebiete und Pistenplan sind aus, bis man sie einschaltet
    vis('ov-pistes', winter && M.overlays.pistes === true && !fo);
    vis('ski-pt', winter && M.overlays.ski === true && !fo); vis('ski-txt', winter && M.overlays.ski === true && !fo);
    const sb = AP.$('#btnSki');
    if (sb) { sb.hidden = !winter; sb.classList.toggle('on', M.overlays.ski === true); sb.setAttribute('aria-pressed', String(M.overlays.ski === true)); }
    vis('oev', M.overlays.oev !== false && !fo);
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
    M.is3d = on;
    // Viele Zusatzebenen in 3D sind auf dem Handy schwer: kurz darauf hinweisen
    if (on && M.mobile) { const n = [M.overlays.slope, M.overlays.wrz === true, M.overlays.pistes === true, M.overlays.ski === true, AP.avalanche?.mapOn, AP.snow?.on, AP.radar?.on].filter(Boolean).length; if (n >= 2) AP.toast(`3D mit ${n} Zusatzebenen kann auf dem Handy ruckeln. Tipp: nicht benötigte Ebenen ausschalten.`, 5000); }
    AP.store.set('3d', on);
    AP.$('#btn3d').classList.toggle('on', on);
    AP.$('#btn3d').setAttribute('aria-pressed', String(!!on));
    AP.emit('3d', on);
    const go = () => {
      if (on) {
        map.setTerrain({ source: 'dem', exaggeration: 1.25 });
        if (map.getLayer('bld3d')) map.setLayoutProperty('bld3d', 'visibility', M.bldOn() ? 'visible' : 'none');
        globalThis.__apLodScale = MOBILE ? 1 : dpr >= 2 ? 1.3 : 1;
        if (map.getPitch() < 30) map.easeTo({ pitch: 58, duration: 700 });
      } else {
        map.setTerrain(null);
        if (map.getLayer('bld3d')) map.setLayoutProperty('bld3d', 'visibility', M.bldOn() ? 'visible' : 'none');
        globalThis.__apLodScale = 1;
        map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      }
    };
    if (M.kind() !== M.curKind) { AP.once('map:style', go); M.applyStyle(); }
    else go();
  };

  M.layerSheet = () => {
    const winter = AP.settings.season === 'winter';
    const bases = [['map', 'map', 'Landeskarte', 'swisstopo, viele Details'], ['modern', 'compass', 'Moderne Karte', 'klar, wie Maps'], ['photo', 'camera', 'Luftbild', 'wie Google Earth']];
    const chk = (id, on, ic, label) => `<label class="ltile"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="lt-ic">${AP.ic(ic, 22)}</span><span>${label}</span></label>`;
    const wrz = chk('lsWrz', M.overlays.wrz === true, 'shield', 'Wildruhezonen');
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Karte</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="base-pick" id="lsBase">${bases.map(([k, ic, t, s]) => `<button data-b="${k}" class="${M.base === k ? 'on' : ''}"><span class="bp-ic bp-${k}">${AP.ic(ic, 22)}</span><b>${t}</b><small>${s}</small></button>`).join('')}</div>
      ${winter ? `<div class="label" style="margin-top:14px">Im Winter wichtig</div><div class="ltiles">${chk('lsSlf', AP.avalanche?.mapOn, 'avalanche', 'Lawinen')}${wrz}${chk('lsSlope', M.overlays.slope, 'alert', 'Steile Hänge')}${chk('lsSki', M.overlays.ski === true, 'ski', 'Skigebiete')}${chk('lsPistes', M.overlays.pistes === true, 'ski', 'Pistenplan')}</div>` : ''}
      <div class="label" style="margin-top:14px">Auf der Karte zeigen</div>
      <div class="ltiles">
        ${chk('lsTrails', M.overlays.trails, winter ? 'snowshoe' : 'walk', winter ? 'Winterwege' : 'Wanderwege')}
        ${chk('lsOev', M.overlays.oev !== false, 'train', 'ÖV')}
        ${chk('lsSights', M.overlays.sights === true, 'star', 'Sehenswert')}
        ${chk('lsRadar', AP.radar?.on, 'radar', 'Regen')}
        ${chk('lsFog', AP.fog?.on, 'cloud', 'Nebel')}
        ${chk('lsSnow', AP.snow?.on, 'snow', 'Schnee')}
        ${chk('lsCams', AP.webcams?.on, 'camera', 'Webcams')}
        ${winter ? '' : chk('lsSlope', M.overlays.slope, 'alert', 'Steile Hänge') + wrz}
      </div>
      <div id="lsLegs">${M.legendHtml()}</div>
      ${!winter ? `<p class="muted" style="margin:10px 2px 0;font-size:12.5px"><span class="trail-key y"></span> Wanderweg <span class="trail-key r"></span> Bergweg <span class="trail-key b"></span> Alpinweg · sichtbar ab näherem Zoom</p>` : ''}
      <p class="muted" style="margin-top:12px">Karten © swisstopo · ÖV: opentransportdata.swiss · Radar: RainViewer · Messwerte: MeteoSchweiz</p>
    `, (c, close) => {
      AP.$$('#lsBase button', c).forEach((b) => (b.onclick = () => { M.setBase(b.dataset.b); AP.$$('#lsBase button', c).forEach((x) => x.classList.toggle('on', x === b)); }));
      const save = () => { AP.store.set('overlays4', M.overlays); M.applyOverlays(); };
      AP.$('#lsOev', c).onchange = (e) => { M.overlays.oev = e.target.checked; save(); };
      AP.$('#lsSights', c).onchange = (e) => { M.overlays.sights = e.target.checked; save(); };
      AP.$('#lsTrails', c).onchange = (e) => { M.overlays.trails = e.target.checked; save(); };
      AP.$('#lsSlope', c).onchange = (e) => { M.overlays.slope = e.target.checked; save(); AP.$('#lsLegs', c).innerHTML = M.legendHtml(); };
      AP.$('#lsWrz', c).onchange = (e) => { M.overlays.wrz = e.target.checked; save(); AP.$('#lsLegs', c).innerHTML = M.legendHtml(); if (e.target.checked && map.getZoom() < 8) map.easeTo({ zoom: 8.5, padding: M.padding() }); };
      AP.$('#lsRadar', c).onchange = (e) => { close(); if (e.target.checked) AP.app.go('radar'); else AP.radar.toggle(false); };
      AP.$('#lsCams', c).onchange = (e) => AP.webcams.toggle(e.target.checked);
      AP.$('#lsFog', c).onchange = (e) => AP.fog.toggle(e.target.checked);
      AP.$('#lsSnow', c).onchange = (e) => AP.snow.toggle(e.target.checked);
      const sf = AP.$('#lsSlf', c); if (sf) sf.onchange = (e) => AP.avalanche.toggleMap(e.target.checked);
      const sk = AP.$('#lsSki', c); if (sk) sk.onchange = (e) => { M.overlays.ski = e.target.checked; save(); };
      const pi = AP.$('#lsPistes', c); if (pi) pi.onchange = (e) => { M.overlays.pistes = e.target.checked; save(); AP.$('#lsLegs', c).innerHTML = M.legendHtml(); };
    });
  };

  // ---------- Touren ----------
  M.showTours = (tours, { numbered = [] } = {}) => M.whenReady(() => {
    M.setData('tours', fc(tours.map((t) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: t.g }, properties: { key: t.key, color: effortColor[t.effort] } }))));
    markers.forEach((m) => m.remove());
    markers = numbered.map((t, i) => {
      const el = document.createElement('div');
      el.className = 'mk num';
      el.textContent = i + 1;
      el.dataset.key = t.key;
      el.onclick = (e) => { e.stopPropagation(); if (AP.app.view === 'discover' && !el.classList.contains('sel')) { M.hlTour(t); AP.emit('tour:focus', t.key); } else AP.emit('tour:tap', t.key); };
      return new maplibregl.Marker({ element: el }).setLngLat(t.s).addTo(map);
    });
    // Nummern, die sich überdecken: nur die bessere Tour zeigen (beim Zoomen neu)
    if (!M._mkDecl) { M._mkDecl = true; map.on('moveend', () => M.declutter()); }
    M.declutter();
  });
  M.declutter = () => {
    const shown = [];
    markers.forEach((m) => { const p = map.project(m.getLngLat()); const hit = shown.some((q) => Math.abs(q.x - p.x) < 30 && Math.abs(q.y - p.y) < 30); m.getElement().classList.toggle('mk-hide', hit); if (!hit) shown.push(p); });
  };
  M.highlight = () => markers.forEach((m) => m.getElement().classList.remove('sel'));
  // Eine Tour hervorheben (Entdecken: die Karte zeigt immer, wo die Tour in der Liste liegt)
  M.hlKey = null;
  M.hlTour = (t, { pan = false } = {}) => M.whenReady(() => {
    const key = t?.key || null;
    if (key === M.hlKey && !pan) return;
    M.hlKey = key;
    M.setData('tourhl', t?.g ? fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: t.g }, properties: {} }]) : fc([]));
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

  M.showRoute = (coords, tour) => M.whenReady(() => {
    M.setData('route', coords ? fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }]) : fc([]));
    routeMarkers.forEach((m) => m.remove());
    routeMarkers = [];
    const f = !!coords;
    if (f !== M.focus) { M.focus = f; document.body.classList.toggle('route-focus', f); M.applyOverlays(); }
    if (!coords) return;
    const mk = (cls, txt, ll) => { const el = document.createElement('div'); el.className = 'mk ' + cls; el.textContent = txt; return new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map); };
    routeMarkers.push(mk('start', 'A', coords[0]));
    if (!tour?.loop) routeMarkers.push(mk('end', 'B', coords[coords.length - 1]));
  });
  M.clearRoute = () => M.showRoute(null);

  M.fit = (coords, opts = {}) => M.whenReady(() => {
    if (!coords?.length) return;
    const b = coords.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
    map.fitBounds(b, { padding: M.padding(), maxZoom: 15, duration: opts.instant ? 0 : 900, ...opts });
  });
  // Rand für Karte-Zentrieren: aus der echten Lage des Blatts (Handy unten, Computer links)
  M.padding = () => {
    const w = window.innerWidth, h = window.innerHeight;
    const r = AP.$('#panel')?.getBoundingClientRect();
    if (w >= 900) return { top: 80, bottom: 90, left: Math.max(60, Math.round((r?.right || 440) + 24)), right: 80 };
    const tb = AP.$('.tabbar')?.getBoundingClientRect().height || 64;
    // sichtbare Blattkante; bei «ganz offen» bleibt nur ein schmaler Kartenstreifen oben frei
    const top = r && r.height ? Math.min(r.top, h - tb) : h - tb - 128;
    const bottom = Math.round(h - top + 16);
    return { top: 76, bottom: Math.max(40, Math.min(bottom, h - 76 - 120)), left: 30, right: 74 };
  };
  M.flyTo = (ll, zoom = 13, opts = {}) => M.whenReady(() => map.flyTo({ center: ll, zoom, padding: M.padding(), duration: 1100, ...opts }));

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
    if (watchId == null) watchId = navigator.geolocation.watchPosition(onPos, (err) => {
      if (err.code === 1) { AP.toast('Standort nicht freigegeben'); M.setFollow(null); M.unwatch(); }
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
    return true;
  };
  M.unwatch = () => { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; };
  // Kompass des Handys
  function setHeading(h) {
    heading = (h + 360) % 360;
    const el = meMarker?.getElement(); if (el) el.classList.add('has-dir');
    meMarker?.setRotation(heading);
    if (M.follow === 'compass' && map && Math.abs(((heading - lastHead + 540) % 360) - 180) > 3) { lastHead = heading; map.easeTo({ bearing: heading, duration: 250, padding: M.padding() }); }
  }
  function onOrient(e) {
    let h = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && typeof e.alpha === 'number') h = 360 - e.alpha;
    if (h == null) return;
    const so = (screen.orientation && screen.orientation.angle) || 0;
    setHeading(h + so);
  }
  let orientOn = false;
  async function startCompass() {
    if (orientOn) return true;
    try { if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') { const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return false; } } catch (e) { return false; }
    if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onOrient);
    else window.addEventListener('deviceorientation', onOrient);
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
    const centered = M.me && (() => { const a = map.project(M.me.ll), c = map.project(map.getCenter()); return Math.hypot(a.x - c.x, a.y - c.y) < 40 && map.getZoom() >= 14; })();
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
    if (!M.watch()) return;
    M.setFollow('follow');
    // immer auf mich hineinzoomen: sofort zum letzten Punkt, dann zum frischen
    if (M.me) map.flyTo({ center: M.me.ll, zoom: Math.max(map.getZoom(), 16), padding: M.padding(), duration: 1200 });
    if (!M.me || Date.now() - M.me.t > 15000) { wantZoom = true; AP.toast('Standort wird gesucht…'); navigator.geolocation.getCurrentPosition(onPos, () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); }
  };
  // für andere Teile der App: einmal Standort holen (startet auch den blauen Punkt)
  M.locate = (fly) => new Promise((res) => {
    if (!navigator.geolocation) { AP.toast('Standort nicht verfügbar'); return res(null); }
    if (M.me && Date.now() - M.me.t < 30000) { if (fly) map.flyTo({ center: M.me.ll, zoom: Math.max(map.getZoom(), 14), padding: M.padding() }); return res(M.me); }
    navigator.geolocation.getCurrentPosition((p) => {
      onPos(p); M.watch();
      if (fly) map.flyTo({ center: M.me.ll, zoom: Math.max(map.getZoom(), 14), padding: M.padding() });
      res(M.me);
    }, () => { AP.toast('Standort nicht freigegeben'); res(null); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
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

  // Legenden für Steile Hänge und Wildruhezonen (im Ebenen-Blatt und als kleine Karte oben links)
  M.legendHtml = () => {
    let h = '';
    if (AP.avalanche?.mapOn) h += AP.avalanche.legendHtml();
    if (M.overlays.slope) h += `<div class="leg-box"><b>Steile Hänge</b><div class="leg-row">${[['#F0E208', '30–35°'], ['#F16D23', '35–40°'], ['#DC045A', '40–45°'], ['#C688B9', '45–50°'], ['#4A4A4A', 'über 50°']].map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div><small>swisstopo, ab Zoom 8 sichtbar. Hangneigung allein sagt nichts über die Lawinengefahr.</small></div>`;
    if (M.overlays.pistes === true && AP.settings.season === 'winter') h += `<div class="leg-box"><b>Pisten (OpenSnowMap)</b><div class="leg-row"><span><i class="ln" style="background:#2563EB"></i>leicht</span><span><i class="ln" style="background:#DC2626"></i>mittel</span><span><i class="ln" style="background:#111827"></i>schwer</span></div><small>Freiwillige Daten, ab Zoom 10 sichtbar. Massgebend ist der Pistenplan des Skigebiets.</small></div>`;
    if (M.overlays.wrz === true) h += `<div class="leg-box"><b>Wildruhezonen</b><div class="leg-row"><span><i style="background:#FF9B8D"></i>rechtsverbindlich</span><span><i style="background:#FFE680"></i>empfohlen</span><span><i class="ln" style="background:#139800"></i>erlaubter Weg</span><span><i class="ln dash" style="background:#139800"></i>Weg mit Einschränkung</span></div><small>BAFU und Kantone. In rechtsverbindlichen Zonen nur die eingezeichneten Wege benutzen. Zeiten und Regeln vor Ort beachten.</small></div>`;
    return h;
  };
  M.legends = () => {
    let el = document.getElementById('ovLeg');
    const html = M.legendHtml();
    if (!html) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'ovLeg'; el.className = 'map-leg ov-leg'; document.body.appendChild(el); }
    el.innerHTML = `<div class="ml-head"><b>${AP.ic('layers', 14)} Legende</b><button type="button" aria-label="Legende schliessen">${AP.ic('close', 14)}</button></div>${html}`;
    el.querySelector('button').onclick = () => { M.overlays.slope = false; M.overlays.wrz = false; M.overlays.pistes = false; AP.store.set('overlays4', M.overlays); if (AP.avalanche?.mapOn) AP.avalanche.toggleMap(false); M.applyOverlays(); };
  };

  M.addHtmlMarker = (el, ll) => new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map);
})();
