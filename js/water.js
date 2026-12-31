/* Trinkwasser- & Brunnen-Layer (immer gratis): öffentliche Brunnen & Quellen via OpenStreetMap/Overpass
   mit 14-Tage-Zwischenspeicher pro Kartenkachel, plus Hütten/Berggasthäuser aus data/poi.json. */
(function () {
  'use strict';
  const AP = window.AP;
  const W = (AP.water = { on: false });
  const CACHE_KEY = 'waterCells1';
  const TTL = 14 * 864e5;
  const cells = new Map();
  let busy = false, bound = false;

  // Lokalen Zwischenspeicher laden (höchstens 25 Kacheln)
  const loadCache = () => {
    const raw = AP.store.get(CACHE_KEY, null);
    if (!raw || typeof raw !== 'object') return;
    const now = Date.now();
    for (const [k, v] of Object.entries(raw)) {
      if (v && now - (v.at || 0) < TTL && Array.isArray(v.pts)) cells.set(k, v);
    }
  };
  const saveCache = () => {
    const arr = [...cells.entries()].sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 25);
    AP.store.set(CACHE_KEY, Object.fromEntries(arr));
  };
  loadCache();

  const ensureLayer = () => {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return false;
    if (!map.getSource('water')) map.addSource('water', { type: 'geojson', data: AP.map.fc([]) });
    if (!map.getLayer('water-pts')) {
      map.addLayer({
        id: 'water-pts',
        type: 'circle',
        source: 'water',
        minzoom: 10.5,
        layout: { visibility: W.on ? 'visible' : 'none' },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10.5, 4.5, 13, 6.5, 16, 8.5],
          'circle-color': ['match', ['get', 'kind'], 'spring', '#0284C7', 'hut', '#0D9488', '#0EA5E9'],
          'circle-stroke-color': '#FFFFFF',
          'circle-stroke-width': 2
        }
      });
      map.on('click', 'water-pts', (e) => {
        const f = e.features?.[0]; if (!f) return;
        const p = f.properties || {};
        const ll = f.geometry?.coordinates;
        const typ = p.kind === 'spring' ? 'Quelle (Wasserqualität vor Ort prüfen)' : p.kind === 'hut' ? 'Einkehr / Hütte' : 'Öffentlicher Trinkwasserbrunnen';
        const sub = [typ, p.ele ? `${AP.fmtNum(+p.ele)} m` : '', p.note || ''].filter(Boolean).join(' · ');
        AP.modal(`
          <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(p.name || 'Trinkwasser')}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
          <div class="card"><p class="muted" style="margin:0">${AP.esc(sub)}</p>
          ${ll ? `<p class="muted" style="margin:8px 0 0;font-size:12.5px">Koordinaten: ${ll[1].toFixed(5)}, ${ll[0].toFixed(5)}</p>` : ''}</div>
          <p class="muted" style="margin:8px 2px 0;font-size:12px">Quelle: OpenStreetMap / Overpass. Im Winter sind viele Dorf- und Alpbrunnen abgestellt.</p>`);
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
        feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0], p[1]] }, properties: { name: p[2] || 'Brunnen', kind: p[3] || 'fountain', ele: p[4] || '' } });
      }
    }
    // Hütten/Berggasthäuser als zusätzliche Einkehrpunkte
    for (const h of (AP.data?.poi?.huts || [])) {
      if (!h || h[4] === 1) continue;
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [h[2], h[1]] }, properties: { name: h[0], kind: 'hut', ele: h[3] || '' } });
    }
    AP.map.setData('water', AP.map.fc(feats));
  };

  async function loadViewport() {
    if (!W.on || busy || !AP.map?.gl) return;
    const map = AP.map.gl;
    if (map.getZoom() < 11.2) return;
    const c = map.getCenter();
    const gx = Math.floor(c.lng * 12), gy = Math.floor(c.lat * 18);
    const ck = `${gx},${gy}`;
    if (cells.has(ck)) { render(); return; }
    if (navigator.onLine === false) { render(); return; }
    busy = true;
    const s = gy / 18, n = (gy + 1) / 18, w = gx / 12, e = (gx + 1) / 12;
    const q = `[out:json][timeout:10];(node["amenity"="drinking_water"](${s},${w},${n},${e});node["natural"="spring"]["drinking_water"!="no"](${s},${w},${n},${e}););out body 120;`;
    try {
      const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q) });
      if (r.ok) {
        const d = await r.json();
        const pts = (d.elements || []).filter((x) => Number.isFinite(x.lon) && Number.isFinite(x.lat)).map((x) => [
          +x.lon.toFixed(5),
          +x.lat.toFixed(5),
          x.tags?.name || (x.tags?.natural === 'spring' ? 'Quelle' : 'Trinkwasserbrunnen'),
          x.tags?.natural === 'spring' ? 'spring' : 'fountain',
          x.tags?.ele ? parseInt(x.tags.ele, 10) || '' : ''
        ]);
        cells.set(ck, { at: Date.now(), pts });
        saveCache();
        render();
      }
    } catch {}
    busy = false;
  }

  W.toggle = (on) => {
    W.on = !!on;
    AP.map.whenReady(() => {
      ensureLayer();
      if (!bound && AP.map.gl) {
        bound = true;
        AP.map.gl.on('moveend', () => { if (W.on) loadViewport(); });
        AP.on('map:style', () => { if (W.on) setTimeout(render, 200); });
      }
      render();
      if (W.on) {
        if (AP.map.gl.getZoom() < 11.2) AP.toast('Für Brunnen und Quellen näher in ein Tal oder Gebiet zoomen.', 4500);
        else loadViewport();
      }
    });
    AP.emit('overlays');
  };
})();
