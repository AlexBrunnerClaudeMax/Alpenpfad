/* Trinkwasser- & Brunnen-Layer (immer gratis):
   Lädt schnell & früh (schon ab Zoom 8.8!) alle öffentlichen Trinkwasserbrunnen, Dorfbrunnen,
   Naturquellen und Wasserstellen via OpenStreetMap/Overpass (mit 14-Tage-Cache & Fallback-Server)
   sowie alle 1'023 Schweizer Hütten & Berggasthäuser aus data/poi.json. */
(function () {
  'use strict';
  const AP = window.AP;
  const W = (AP.water = { on: false });
  const CACHE_KEY = 'waterCells3';
  const TTL = 14 * 864e5;
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  const cells = new Map();
  let busy = false, bound = false, legendEl = null, loadedCount = 0;

  const loadCache = () => {
    const raw = AP.store.get(CACHE_KEY, null);
    if (!raw || typeof raw !== 'object') return;
    const now = Date.now();
    for (const [k, v] of Object.entries(raw)) {
      if (v && now - (v.at || 0) < TTL && Array.isArray(v.pts)) cells.set(k, v);
    }
  };
  const saveCache = () => {
    const arr = [...cells.entries()].sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 40);
    AP.store.set(CACHE_KEY, Object.fromEntries(arr));
  };
  loadCache();

  // Hochauflösende Medaillon-Symbole mit weichem Schatten & klarem Kontrast
  function makeIcon(c1, c2, drawFn) {
    const sz = 72, cv = document.createElement('canvas');
    cv.width = sz; cv.height = sz;
    const x = cv.getContext('2d');
    x.save();
    x.shadowColor = 'rgba(15, 23, 42, 0.34)';
    x.shadowBlur = 7;
    x.shadowOffsetY = 3;
    x.beginPath(); x.arc(36, 34, 26, 0, Math.PI * 2);
    x.fillStyle = '#FFFFFF'; x.fill();
    x.restore();
    const g = x.createLinearGradient(0, 8, 0, 60);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    x.beginPath(); x.arc(36, 34, 22, 0, Math.PI * 2);
    x.fillStyle = g; x.fill();
    drawFn(x);
    return { width: sz, height: sz, data: new Uint8Array(x.getImageData(0, 0, sz, sz).data) };
  }

  function registerIcons(map) {
    if (!map.hasImage('ic-w-fountain')) {
      map.addImage('ic-w-fountain', makeIcon('#0EA5E9', '#0369A1', (x) => {
        x.fillStyle = '#FFFFFF';
        x.beginPath();
        x.moveTo(36, 19);
        x.bezierCurveTo(36, 19, 47, 32, 47, 39);
        x.arc(36, 39, 11, 0, Math.PI, false);
        x.bezierCurveTo(25, 32, 36, 19, 36, 19);
        x.fill();
      }), { pixelRatio: 2 });
    }
    if (!map.hasImage('ic-w-spring')) {
      map.addImage('ic-w-spring', makeIcon('#14B8A6', '#0F766E', (x) => {
        x.strokeStyle = '#FFFFFF'; x.lineWidth = 4; x.lineCap = 'round';
        x.beginPath(); x.moveTo(22, 30); x.quadraticCurveTo(29, 24, 36, 30); x.quadraticCurveTo(43, 36, 50, 30); x.stroke();
        x.beginPath(); x.moveTo(22, 40); x.quadraticCurveTo(29, 34, 36, 40); x.quadraticCurveTo(43, 46, 50, 40); x.stroke();
      }), { pixelRatio: 2 });
    }
    if (!map.hasImage('ic-w-hut')) {
      map.addImage('ic-w-hut', makeIcon('#F59E0B', '#B45309', (x) => {
        x.fillStyle = '#FFFFFF';
        x.beginPath(); x.moveTo(36, 20); x.lineTo(50, 33); x.lineTo(46, 33); x.lineTo(46, 46); x.lineTo(26, 46); x.lineTo(26, 33); x.lineTo(22, 33); x.closePath(); x.fill();
      }), { pixelRatio: 2 });
    }
  }

  function updateLegendStatus(msg) {
    if (!legendEl) return;
    const st = AP.$('#wlStat', legendEl);
    if (st) st.innerHTML = msg || '';
  }

  function showLegend(on) {
    if (legendEl) { legendEl.remove(); legendEl = null; }
    if (!on) return;
    legendEl = document.createElement('div');
    legendEl.id = 'waterLegend';
    legendEl.className = 'water-legend';
    legendEl.innerHTML = `
      <span class="wl-it"><i style="background:#0284C7"></i>Brunnen</span>
      <span class="wl-it"><i style="background:#0D9488"></i>Quelle</span>
      <span class="wl-it"><i style="background:#D97706"></i>Hütte</span>
      <span id="wlStat" class="wl-it" style="color:var(--accent);font-weight:700"></span>
      <button type="button" id="wlClose" aria-label="Trinkwasser ausblenden">×</button>`;
    document.body.appendChild(legendEl);
    AP.$('#wlClose', legendEl).onclick = () => W.toggle(false);
  }

  const ensureLayer = () => {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return false;
    registerIcons(map);
    if (!map.getSource('water')) map.addSource('water', { type: 'geojson', data: AP.map.fc([]) });
    if (!map.getLayer('water-pts')) {
      map.addLayer({
        id: 'water-pts',
        type: 'symbol',
        source: 'water',
        minzoom: 7.5,
        layout: {
          visibility: W.on ? 'visible' : 'none',
          'icon-image': ['match', ['get', 'kind'], 'spring', 'ic-w-spring', 'hut', 'ic-w-hut', 'ic-w-fountain'],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 7.5, 0.48, 10.5, 0.72, 13.5, 0.96],
          'icon-allow-overlap': true,
          'symbol-sort-key': ['match', ['get', 'kind'], 'fountain', 1, 'spring', 2, 3],
          'text-field': ['step', ['zoom'], '', 11.4, ['get', 'label']],
          'text-font': ['Frutiger Neue Condensed Bold'],
          'text-size': 11.5,
          'text-anchor': 'top',
          'text-offset': [0, 1.3],
          'text-max-width': 11,
          'text-optional': true,
          'icon-pitch-alignment': 'viewport',
          'text-pitch-alignment': 'viewport'
        },
        paint: {
          'text-color': '#0F172A',
          'text-halo-color': 'rgba(255,255,255,0.96)',
          'text-halo-width': 2.0
        }
      });
      map.on('click', 'water-pts', (e) => {
        const f = e.features?.[0]; if (!f) return;
        const p = f.properties || {};
        const ll = f.geometry?.coordinates;
        const info = p.kind === 'spring'
          ? { title: 'Naturquelle', badge: 'Vor Ort prüfen', cls: '', desc: 'Natürliche Quelle am Weg. Wasserqualität, Flussmenge und Sauberkeit vor dem Trinken prüfen (bei Weidevieh besser filtern oder abkochen).' }
          : p.kind === 'hut'
            ? { title: 'Hütte / Berggasthaus', badge: 'Einkehr', cls: 'green', desc: 'Hier kannst du während der Öffnungszeiten Getränke kaufen oder deine Trinkflasche auffüllen.' }
            : { title: 'Öffentlicher Trinkwasserbrunnen', badge: 'Trinkwasser', cls: 'green', desc: 'Öffentlicher Schweizer Brunnen oder Wasserhahn – ideal zum kostenlosen Auffüllen der Trinkflasche. Im Winter können Dorf- und Alpbrunnen abgestellt sein.' };
        AP.modal(`
          <div class="row" style="justify-content:space-between;margin-bottom:8px">
            <div class="row" style="gap:8px;align-items:center"><h2 style="margin:0">${AP.esc(p.name || info.title)}</h2><span class="tag ${info.cls}">${info.badge}</span></div>
            <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
          </div>
          <div class="card">
            <b>${info.title}${p.ele ? ` · ${AP.fmtNum(+p.ele)} m ü. M.` : ''}</b>
            <p class="muted" style="margin:6px 0 0">${info.desc}</p>
            ${ll ? `<p class="muted" style="margin:8px 0 0;font-size:12.5px">Koordinaten: ${ll[1].toFixed(5)}, ${ll[0].toFixed(5)}</p>` : ''}
          </div>
          <p class="muted" style="margin:8px 2px 0;font-size:12px">Quelle: OpenStreetMap / Overpass &amp; Schweizer Hüttenverzeichnis.</p>`);
      });
    }
    return true;
  };

  const render = () => {
    if (!ensureLayer()) return;
    const map = AP.map.gl;
    if (!W.on) {
      map.setLayoutProperty('water-pts', 'visibility', 'none');
      return;
    }
    map.setLayoutProperty('water-pts', 'visibility', 'visible');
    const feats = [];
    const seen = new Set();
    let fCount = 0;
    for (const v of cells.values()) {
      for (const p of v.pts) {
        const key = `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        fCount++;
        const kind = p[3] || 'fountain';
        const nm = p[2] || (kind === 'spring' ? 'Naturquelle' : 'Trinkwasserbrunnen');
        feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0], p[1]] }, properties: { name: nm, label: nm, kind, ele: p[4] || '' } });
      }
    }
    loadedCount = fCount;
    for (const h of (AP.data?.poi?.huts || [])) {
      if (!h || h[4] === 1) continue;
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [h[2], h[1]] }, properties: { name: h[0], label: h[0], kind: 'hut', ele: h[3] || '' } });
    }
    AP.map.setData('water', AP.map.fc(feats));
    if (!busy && map.getZoom() >= 8.8) {
      updateLegendStatus(loadedCount ? `${loadedCount} Brunnen & Quellen` : 'Hütten geladen');
    }
  };

  async function fetchCell(gx, gy) {
    const ck = `${gx},${gy}`;
    if (cells.has(ck)) return;
    const s = gy / 7, n = (gy + 1) / 7, w = gx / 5, e = (gx + 1) / 5;
    const q = `[out:json][timeout:12];(node["amenity"="drinking_water"](${s},${w},${n},${e});node["amenity"="fountain"]["drinking_water"!="no"](${s},${w},${n},${e});node["amenity"="water_point"](${s},${w},${n},${e});node["natural"="spring"]["drinking_water"!="no"](${s},${w},${n},${e}););out body 350;`;
    for (const url of OVERPASS) {
      try {
        const ac = new AbortController();
        const tm = setTimeout(() => ac.abort(), 9500);
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ac.signal });
        clearTimeout(tm);
        if (!r.ok) continue;
        const d = await r.json();
        const pts = (d.elements || []).filter((x) => Number.isFinite(x.lon) && Number.isFinite(x.lat)).map((x) => {
          const isSpring = x.tags?.natural === 'spring';
          const fallback = isSpring ? 'Naturquelle' : x.tags?.amenity === 'fountain' ? 'Dorf-/Alpbrunnen' : 'Trinkwasserbrunnen';
          return [
            +x.lon.toFixed(5),
            +x.lat.toFixed(5),
            x.tags?.name || fallback,
            isSpring ? 'spring' : 'fountain',
            x.tags?.ele ? parseInt(x.tags.ele, 10) || '' : ''
          ];
        });
        cells.set(ck, { at: Date.now(), pts });
        saveCache();
        return;
      } catch {}
    }
  }

  async function loadViewport() {
    if (!W.on || !AP.map?.gl) return;
    const map = AP.map.gl;
    if (map.getZoom() < 8.8) {
      updateLegendStatus('<button type="button" id="wlZoom" style="font-size:11.5px;font-weight:700;color:var(--accent);text-decoration:underline">Für Brunnen näher zoomen</button>');
      const zb = legendEl && AP.$('#wlZoom', legendEl);
      if (zb) zb.onclick = () => map.easeTo({ zoom: 10.2, duration: 550 });
      return;
    }
    if (busy || navigator.onLine === false) { render(); return; }
    const b = map.getBounds();
    const x0 = Math.floor(b.getWest() * 5), x1 = Math.floor(b.getEast() * 5);
    const y0 = Math.floor(b.getSouth() * 7), y1 = Math.floor(b.getNorth() * 7);
    const todo = [];
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        if (!cells.has(`${gx},${gy}`)) todo.push([gx, gy]);
      }
    }
    if (!todo.length) { render(); return; }
    busy = true;
    updateLegendStatus('Suche Brunnen …');
    // Bis zu 4 sichtbare Zellen laden (immer die zentralsten zuerst)
    const c = map.getCenter();
    todo.sort((a, b2) => Math.hypot((a[0] + 0.5) / 5 - c.lng, (a[1] + 0.5) / 7 - c.lat) - Math.hypot((b2[0] + 0.5) / 5 - c.lng, (b2[1] + 0.5) / 7 - c.lat));
    await Promise.all(todo.slice(0, 4).map(([gx, gy]) => fetchCell(gx, gy)));
    busy = false;
    render();
  }

  W.toggle = (on) => {
    W.on = !!on;
    showLegend(W.on);
    AP.map.whenReady(() => {
      ensureLayer();
      if (!bound && AP.map.gl) {
        bound = true;
        AP.map.gl.on('moveend', () => { if (W.on) loadViewport(); });
        AP.on('map:style', () => { if (W.on) setTimeout(render, 240); });
      }
      render();
      if (W.on) {
        if (!AP.wide()) AP.panel.set('peek');
        loadViewport();
      }
    });
    AP.emit('overlays');
  };
})();
