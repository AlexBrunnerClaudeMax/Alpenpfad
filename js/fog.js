/**
 * AlpenPfad 2.2 – Nebel und Nebelmeer
 * Die Obergrenze des Nebels wird aus der Prognose geschätzt (tiefe Wolken, Sichtweite und
 * Luftfeuchte in verschiedenen Höhen über dem Mittelland). Jede Kartenkachel wird dann aus dem
 * echten Höhenmodell berechnet: alles unter der Obergrenze ist weiss, Gipfel ragen heraus.
 */
(function () {
  'use strict';
  const AP = (window.AP = window.AP || {});
  const F = (AP.fog = { on: false, hours: [], idx: 0, top: null, manual: null });
  const OM = 'https://api.open-meteo.com/v1/forecast';
  const PTS = [[46.95, 7.44, 'Bern'], [47.38, 8.54, 'Zürich'], [47.05, 8.31, 'Luzern'], [47.56, 8.9, 'Frauenfeld'], [46.82, 6.94, 'Payerne'], [47.21, 7.54, 'Solothurn']];
  const LEV = [950, 925, 900, 850, 800, 750, 700];
  const SRC = 'fog-src', LAYER = 'fog-layer';

  // ---------- Prognose: Nebel ja/nein und Obergrenze pro Stunde ----------
  async function loadEstimate() {
    const hourly = ['cloud_cover_low', 'visibility', 'relative_humidity_2m', ...LEV.flatMap((l) => [`relative_humidity_${l}hPa`, `geopotential_height_${l}hPa`])].join(',');
    const q = new URLSearchParams({ latitude: PTS.map((p) => p[0]).join(','), longitude: PTS.map((p) => p[1]).join(','), hourly, forecast_hours: 48, timezone: 'UTC' });
    const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 40 * 60e3, timeout: 20000 });
    const arr = Array.isArray(d) ? d : [d];
    const times = arr[0].hourly.time.map((t) => Date.parse(t + 'Z'));
    return times.map((t, i) => {
      const tops = [];
      let foggy = 0;
      arr.forEach((x) => {
        const h = x.hourly;
        const low = h.cloud_cover_low?.[i] ?? 0, vis = h.visibility?.[i] ?? 99999;
        const isFog = low >= 70 || vis < 1500;
        if (!isFog) return;
        foggy++;
        let top = null;
        for (const l of LEV) {
          const rh = h[`relative_humidity_${l}hPa`]?.[i], gh = h[`geopotential_height_${l}hPa`]?.[i];
          if (rh == null || gh == null) break;
          if (rh >= 90) top = gh; else break;
        }
        const ground = x.elevation || 450;
        tops.push(top != null ? top + 80 : ground + 350);
      });
      const frac = foggy / arr.length;
      tops.sort((a, b) => a - b);
      const top = tops.length ? Math.max(600, Math.min(2600, tops[Math.floor(tops.length / 2)])) : null;
      return { t, frac, top: frac >= 0.34 ? Math.round(top / 50) * 50 : null };
    });
  }
  F.at = async (ts) => {
    const hs = await loadEstimate().catch(() => null);
    if (!hs) return null;
    let best = hs[0];
    hs.forEach((h) => { if (Math.abs(h.t - ts) < Math.abs(best.t - ts)) best = h; });
    return best;
  };

  // ---------- Kacheln aus dem Höhenmodell ----------
  const tLon = (x, z) => (x / 2 ** z) * 360 - 180;
  const tLat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return (180 / Math.PI) * Math.atan(Math.sinh(n)); };
  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Südlich der Alpen (Tessin, Misox, Puschlav) liegt das Nebelmeer der Alpennordseite nicht
  const regionW = (lat, lon) => (lon > 8.35 && lat < 46.42 ? smooth(46.22, 46.42, lat) : 1) * (lon > 9.7 && lat < 46.6 ? 0 : 1) * (lon < 7.4 && lat < 46.4 ? smooth(46.15, 46.4, lat) : 1);
  const noise = (wx, wy) => 0.5 + 0.25 * Math.sin(wx * 0.00071 + wy * 0.00043) * Math.cos(wy * 0.00057 - wx * 0.00019) + 0.12 * Math.sin(wx * 0.0021 - wy * 0.0016 + 1.3);
  let scratch = null;
  async function dem(z, x, y, signal) {
    const r = await fetch(`https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`, { signal, mode: 'cors' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const bmp = await createImageBitmap(await r.blob());
    scratch = scratch || document.createElement('canvas');
    scratch.width = bmp.width; scratch.height = bmp.height;
    const cx = scratch.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0);
    return { d: cx.getImageData(0, 0, bmp.width, bmp.height).data, w: bmp.width };
  }
  async function renderTile(z, x, y, top, signal) {
    const S = AP.map?.mobile ? 128 : 192, out = document.createElement('canvas');
    out.width = out.height = S;
    const ctx = out.getContext('2d'), img = ctx.createImageData(S, S);
    const zz = Math.min(z, 12), k = 2 ** (z - zz), bx = Math.floor(x / k), by = Math.floor(y / k);
    const { d, w } = await dem(zz, bx, by, signal);
    const sub = w / k, ox0 = (x - bx * k) * sub, oy0 = (y - by * k) * sub;
    const R = 6378137, size = (2 * Math.PI * R) / 2 ** z;
    for (let py = 0; py < S; py++) {
      const lat = tLat(y + py / S, z);
      for (let px = 0; px < S; px++) {
        const lon = tLon(x + px / S, z);
        const rw = regionW(lat, lon);
        if (rw <= 0) continue;
        const sx = Math.min(w - 1, Math.floor(ox0 + (px / S) * sub)), sy = Math.min(w - 1, Math.floor(oy0 + (py / S) * sub));
        const p = (sy * w + sx) * 4;
        const e = d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768;
        const wx = (x + px / S) * size, wy = (y + py / S) * size;
        const n = 0.5 + (noise(wx, wy) - 0.5) * smooth(600, 120, size / S);
        const edge = top + (n - 0.5) * 90;
        const a = smooth(edge + 40, edge - 110, e) * rw;
        if (a <= 0.01) continue;
        const o = (py * S + px) * 4, depth = Math.min(1, Math.max(0, (edge - e) / 600));
        const c = 246 - depth * 14 + (n - 0.5) * 10;
        img.data[o] = c; img.data[o + 1] = c + 2; img.data[o + 2] = c + 6; img.data[o + 3] = Math.round(a * (205 + n * 40));
      }
    }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
    return blob.arrayBuffer();
  }
  F.dem = dem; F.tLat = tLat; F.tLon = tLon; F.smooth = smooth;
  // Hintergrund-Rechner (Web Worker): hält die Karte flüssig; ohne Worker-Unterstützung wie bisher
  const TW = (AP.tw = { ok: typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' });
  if (TW.ok) {
    let w = null, seq = 0; const wait = new Map();
    TW.get = () => { if (!w) { w = new Worker(window.__AP_TW ? URL.createObjectURL(new Blob([window.__AP_TW], { type: 'text/javascript' })) : 'js/tilework.js'); w.onmessage = (e) => { const p = wait.get(e.data.id); if (!p) return; wait.delete(e.data.id); e.data.buf ? p.res(e.data.buf) : p.rej(new Error(e.data.err)); }; w.onerror = () => { TW.ok = false; }; } return w; };
    TW.run = (msg, signal) => new Promise((res, rej) => { const id = ++seq; wait.set(id, { res, rej }); TW.get().postMessage({ ...msg, id }); signal?.addEventListener('abort', () => { if (wait.delete(id)) rej(new DOMException('abort', 'AbortError')); }); });
    TW.grid = (g) => TW.get().postMessage({ grid: g });
  }
  let registered = false;
  function register() {
    if (registered || !window.maplibregl?.addProtocol) return;
    registered = true;
    maplibregl.addProtocol('apfog', async (params, ctl) => {
      const m = /apfog:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
      const S = AP.map?.mobile ? 128 : 192;
      const data = AP.tw.ok ? await AP.tw.run({ kind: 'fog', z: +m[1], x: +m[2], y: +m[3], top: +m[4], S }, ctl?.signal) : await renderTile(+m[1], +m[2], +m[3], +m[4], ctl?.signal);
      return { data };
    });
  }

  // ---------- Ebene und Leiste ----------
  const curTop = () => F.manual ?? F.hours[F.idx]?.top;
  function setLayer() {
    const map = AP.map.gl;
    if (!map || !map.isStyleLoaded?.() && !map.getStyle()) return;
    const top = curTop();
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(SRC)) map.removeSource(SRC);
    if (!F.on || !top) return;
    register();
    map.addSource(SRC, { type: 'raster', tiles: [`apfog://{z}/{x}/{y}/${top}`], tileSize: 256, minzoom: 6, maxzoom: 14, bounds: [5.8, 45.75, 10.6, 47.9] });
    map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-opacity': 0.92, 'raster-fade-duration': 150 } }, map.getLayer('tours-casing') ? 'tours-casing' : undefined);
  }
  AP.on('map:style', () => { if (F.on) setLayer(); });

  function bar() {
    const el = AP.$('#fogBar');
    const h = F.hours[F.idx], top = curTop();
    const d = h ? new Date(h.t) : new Date(), today = new Date().toDateString() === d.toDateString();
    const label = top ? `Nebelmeer bis ca. ${Number(top).toLocaleString('de-CH')} m` : 'Kein Nebelmeer erwartet';
    el.innerHTML = `
      <span class="fog-ic">${AP.ic('cloud', 20)}</span>
      <div class="grow">
        <div class="row" style="justify-content:space-between"><span class="rt num">${today ? 'Heute' : AP.fmtDay(d)} ${AP.fmtTime(d)}</span><b style="font-size:13px">${label}${F.manual ? ' (von Hand)' : ''}</b></div>
        <input type="range" id="fSlider" min="0" max="${Math.max(0, F.hours.length - 1)}" value="${F.idx}">
        <div class="row" style="gap:6px;margin-top:4px;align-items:center">
          <span class="muted" style="font-size:11.5px">Obergrenze</span>
          <button class="chip sm" id="fDown">−100 m</button><button class="chip sm" id="fUp">+100 m</button>
          ${F.manual ? '<button class="chip sm" id="fAuto">Prognose</button>' : ''}
        </div>
      </div>
      <button class="map-btn sm" id="fClose" aria-label="Schliessen">${AP.ic('close', 18)}</button>`;
    AP.$('#fSlider').oninput = (e) => { F.idx = +e.target.value; F.manual = null; bar(); clearTimeout(F.tm); F.tm = setTimeout(setLayer, 180); };
    const nudge = (dz) => { F.manual = Math.max(400, Math.min(3000, (curTop() || 900) + dz)); bar(); setLayer(); };
    AP.$('#fDown').onclick = () => nudge(-100);
    AP.$('#fUp').onclick = () => nudge(100);
    if (AP.$('#fAuto')) AP.$('#fAuto').onclick = () => { F.manual = null; bar(); setLayer(); };
    AP.$('#fClose').onclick = () => F.toggle(false);
  }

  F.toggle = async (on) => {
    F.on = on;
    const el = AP.$('#fogBar');
    if (!on) { el.classList.add('hidden'); setLayer(); AP.emit('fog'); return; }
    if (AP.radar?.on) AP.radar.toggle(false);
    el.classList.remove('hidden');
    el.innerHTML = '<span class="muted">Nebelprognose wird geladen…</span>';
    const hs = await loadEstimate().catch(() => null);
    if (!F.on) return;
    const now = Date.now();
    F.hours = (hs || []).filter((h) => h.t > now - 3600e3);
    F.idx = 0;
    if (!F.hours.length) { F.hours = [{ t: now, top: null }]; F.manual = 1000; AP.toast('Nebelprognose nicht erreichbar. Obergrenze von Hand einstellen.'); }
    bar(); setLayer(); AP.emit('fog');
  };
})();
