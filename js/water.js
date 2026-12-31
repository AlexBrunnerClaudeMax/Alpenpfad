/* Trinkwasser- & Brunnen-Layer (immer gratis):
   Findet alle öffentlichen Trinkwasserbrunnen, Dorfbrunnen, Quellen und Wasserstellen via OpenStreetMap/Overpass
   (mit 14-Tage-Lokalcache) sowie alle 1'023 Hütten & Berggasthäuser aus data/poi.json.
   Klare farbige Symbole + Beschriftung + Legende, damit sofort ersichtlich ist, wo man Wasser auffüllen kann. */
(function () {
  'use strict';
  const AP = window.AP;
  const W = (AP.water = { on: false });
  const CACHE_KEY = 'waterCells2';
  const TTL = 14 * 864e5;
  const cells = new Map();
  let busy = false, bound = false, legendEl = null;

  const loadCache = () => {
    const raw = AP.store.get(CACHE_KEY, null);
    if (!raw || typeof raw !== 'object') return;
    const now = Date.now();
    for (const [k, v] of Object.entries(raw)) {
      if (v && now - (v.at || 0) < TTL && Array.isArray(v.pts)) cells.set(k, v);
    }
  };
  const saveCache = () => {
    const arr = [...cells.entries()].sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 30);
    AP.store.set(CACHE_KEY, Object.fromEntries(arr));
  };
  loadCache();

  // Gestochen scharfe Karten-Symbole (Tropfen = Trinkwasser, Quelle = Türkis, Hütte = Einkehr)
  function makeIcon(bg, drawFn) {
    const sz = 64, cv = document.createElement('canvas');
    cv.width = sz; cv.height = sz;
    const x = cv.getContext('2d');
    x.beginPath(); x.arc(32, 32, 26, 0, Math.PI * 2);
    x.fillStyle = bg; x.fill();
    x.lineWidth = 4.5; x.strokeStyle = '#FFFFFF'; x.stroke();
    drawFn(x);
    return { width: sz, height: sz, data: new Uint8Array(x.getImageData(0, 0, sz, sz).data) };
  }

  function registerIcons(map) {
    if (!map.hasImage('ic-w-fountain')) {
      map.addImage('ic-w-fountain', makeIcon('#0284C7', (x) => {
        x.fillStyle = '#FFFFFF';
        x.beginPath();
        x.moveTo(32, 16);
        x.bezierCurveTo(32, 16, 44, 30, 44, 38);
        x.arc(32, 38, 12, 0, Math.PI, false);
        x.bezierCurveTo(20, 30, 32, 16, 32, 16);
        x.fill();
      }), { pixelRatio: 2 });
    }
    if (!map.hasImage('ic-w-spring')) {
      map.addImage('ic-w-spring', makeIcon('#0D9488', (x) => {
        x.strokeStyle = '#FFFFFF'; x.lineWidth = 4; x.lineCap = 'round';
        x.beginPath(); x.moveTo(18, 28); x.quadraticCurveTo(25, 22, 32, 28); x.quadraticCurveTo(39, 34, 46, 28); x.stroke();
        x.beginPath(); x.moveTo(18, 39); x.quadraticCurveTo(25, 33, 32, 39); x.quadraticCurveTo(39, 45, 46, 39); x.stroke();
      }), { pixelRatio: 2 });
    }
    if (!map.hasImage('ic-w-hut')) {
      map.addImage('ic-w-hut', makeIcon('#D97706', (x) => {
        x.fillStyle = '#FFFFFF';
        x.beginPath(); x.moveTo(32, 17); x.lineTo(47, 31); x.lineTo(43, 31); x.lineTo(43, 45); x.lineTo(21, 45); x.lineTo(21, 31); x.lineTo(17, 31); x.closePath(); x.fill();
      }), { pixelRatio: 2 });
    }
  }

  function showLegend(on) {
    if (legendEl) { legendEl.remove(); legendEl = null; }
    if (!on) return;
    legendEl = document.createElement('div');
    legendEl.id = 'waterLegend';
    legendEl.className = 'water-legend';
    legendEl.innerHTML = `
      <span class="wl-it"><i style="background:#0284C7"></i>Trinkwasserbrunnen</span>
      <span class="wl-it"><i style="background:#0D9488"></i>Naturquelle</span>
      <span class="wl-it"><i style="background:#D97706"></i>Hütte / Einkehr</span>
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
        minzoom: 9.8,
        layout: {
          visibility: W.on ? 'visible' : 'none',
          'icon-image': ['match', ['get', 'kind'], 'spring', 'ic-w-spring', 'hut', 'ic-w-hut', 'ic-w-fountain'],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 9.8, 0.55, 12.5, 0.82, 15, 1.0],
          'icon-allow-overlap': true,
          'text-field': ['step', ['zoom'], '', 12.4, ['get', 'label']],
          'text-font': ['Frutiger Neue Condensed Bold'],
          'text-size': 11.5,
          'text-anchor': 'top',
          'text-offset': [0, 1.25],
          'text-max-width': 10,
          'text-optional': true,
          'icon-pitch-alignment': 'viewport',
          'text-pitch-alignment': 'viewport'
        },
        paint: {
          'text-color': '#0F172A',
          'text-halo-color': 'rgba(255,255,255,0.96)',
          'text-halo-width': 1.8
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
    for (const v of cells.values()) {
      for (const p of v.pts) {
        const key = `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const kind = p[3] || 'fountain';
        const nm = p[2] || (kind === 'spring' ? 'Quelle' : 'Trinkwasserbrunnen');
        feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0], p[1]] }, properties: { name: nm, label: nm, kind, ele: p[4] || '' } });
      }
    }
    for (const h of (AP.data?.poi?.huts || [])) {
      if (!h || h[4] === 1) continue;
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [h[2], h[1]] }, properties: { name: h[0], label: h[0], kind: 'hut', ele: h[3] || '' } });
    }
    AP.map.setData('water', AP.map.fc(feats));
  };

  async function loadViewport() {
    if (!W.on || busy || !AP.map?.gl) return;
    const map = AP.map.gl;
    if (map.getZoom() < 10.5) return;
    const c = map.getCenter();
    const gx = Math.floor(c.lng * 10), gy = Math.floor(c.lat * 14);
    const ck = `${gx},${gy}`;
    if (cells.has(ck)) { render(); return; }
    if (navigator.onLine === false) { render(); return; }
    busy = true;
    const s = gy / 14, n = (gy + 1) / 14, w = gx / 10, e = (gx + 1) / 10;
    const q = `[out:json][timeout:12];(node["amenity"="drinking_water"](${s},${w},${n},${e});node["amenity"="fountain"]["drinking_water"!="no"](${s},${w},${n},${e});node["amenity"="water_point"](${s},${w},${n},${e});node["natural"="spring"]["drinking_water"!="no"](${s},${w},${n},${e}););out body 200;`;
    try {
      const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q) });
      if (r.ok) {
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
        render();
      }
    } catch {}
    busy = false;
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
        if (AP.map.gl.getZoom() < 10.5) AP.toast('Hütten sind sichtbar – für alle Brunnen & Quellen etwas näher zoomen.', 4500);
        else loadViewport();
      }
    });
    AP.emit('overlays');
  };
})();
