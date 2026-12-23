/* Schneehöhe auf dem Gelände: aus den Live-Messungen der MeteoSchweiz-Stationen geschätzt
   (Schnee nimmt mit der Höhe zu), jede Kachel aus dem Höhenmodell gerechnet, blau eingefärbt wie die Messpunkte. */
(function () {
  'use strict';
  const AP = window.AP;
  const SC = (AP.snowcover = { on: false, ver: 0, grid: null });
  const SRC = 'snowc-src', LAYER = 'snowc-layer';
  const G = { w: 5.8, e: 10.6, s: 45.75, n: 47.9, d: 0.05 };

  // Grundwert d0 je Station: Schneehöhe = d0 + GR * Höhe (rund 8 cm mehr pro 100 m)
  const GR = 0.08;
  function buildGrid(list) {
    const est = list.filter((s) => Number.isFinite(s.ele) && s.ele > 0).map((s) => ({
      ll: s.ll,
      v: s.cm >= 1 ? s.cm - GR * s.ele : -GR * (s.ele + 180),
      w: s.cm >= 1 ? 1.4 : 1
    }));
    if (!est.length) return null;
    const nx = Math.round((G.e - G.w) / G.d) + 1, ny = Math.round((G.n - G.s) / G.d) + 1;
    const g = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const lon = G.w + i * G.d, lat = G.n - j * G.d;
      let ws = 0, ls = 0;
      for (const e of est) {
        const dk = Math.hypot((e.ll[1] - lat) * 111, (e.ll[0] - lon) * 76);
        const w = e.w / (dk * dk + 64);
        ws += w; ls += w * e.v;
      }
      g[j * nx + i] = Math.max(-300, Math.min(150, ls / ws));
    }
    return { g, nx, ny };
  }
  const lineAt = (lat, lon) => {
    const { g, nx, ny } = SC.grid;
    const fx = Math.max(0, Math.min(nx - 1.001, (lon - G.w) / G.d)), fy = Math.max(0, Math.min(ny - 1.001, (G.n - lat) / G.d));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const a = g[j * nx + i] * (1 - tx) + g[j * nx + i + 1] * tx, b = g[(j + 1) * nx + i] * (1 - tx) + g[(j + 1) * nx + i + 1] * tx;
    return a * (1 - ty) + b * ty;
  };

  const RAMP = [[0, 219, 234, 254, 0], [4, 219, 234, 254, 0.42], [30, 165, 205, 252, 0.52], [60, 96, 165, 250, 0.58], [100, 59, 130, 246, 0.62], [160, 109, 64, 230, 0.64], [260, 76, 29, 149, 0.68]];
  const ramp = (d) => { for (let i = 1; i < RAMP.length; i++) if (d < RAMP[i][0]) { const a = RAMP[i - 1], b = RAMP[i], t = (d - a[0]) / (b[0] - a[0]); return a.map((v, k) => v + (b[k] - v) * t); } return RAMP[RAMP.length - 1]; };
  async function renderTile(z, x, y, signal) {
    const F = AP.fog, S = AP.map?.mobile ? 128 : 192;
    const out = document.createElement('canvas'); out.width = out.height = S;
    const ctx = out.getContext('2d'), img = ctx.createImageData(S, S);
    const zz = Math.min(z, 12), k = 2 ** (z - zz), bx = Math.floor(x / k), by = Math.floor(y / k);
    const { d, w } = await F.dem(zz, bx, by, signal);
    const sub = w / k, ox0 = (x - bx * k) * sub, oy0 = (y - by * k) * sub;
    const E = (sx, sy) => { sx = Math.max(0, Math.min(w - 1, sx)); sy = Math.max(0, Math.min(w - 1, sy)); const p = (sy * w + sx) * 4; return d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768; };
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const lat = F.tLat(y + py / S, z), lon = F.tLon(x + px / S, z);
      const h = E(Math.floor(ox0 + (px / S) * sub), Math.floor(oy0 + (py / S) * sub));
      const dd = Math.min(400, lineAt(lat, lon) + GR * h);
      if (dd < 1) continue;
      const c = ramp(dd), o = (py * S + px) * 4;
      img.data[o] = c[1]; img.data[o + 1] = c[2]; img.data[o + 2] = c[3]; img.data[o + 3] = Math.round(c[4] * 255);
    }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
    return blob.arrayBuffer();
  }
  let registered = false;
  function register() {
    if (registered) return;
    registered = true;
    maplibregl.addProtocol('apsnow', async (params, ctl) => {
      const m = /apsnow:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
      const S = AP.map?.mobile ? 128 : 192;
      if (AP.tw?.ok && SC.grid) { if (SC._sent !== SC.grid) { AP.tw.grid(SC.grid); SC._sent = SC.grid; } return { data: await AP.tw.run({ kind: 'snow', z: +m[1], x: +m[2], y: +m[3], S }, ctl?.signal) }; }
      return { data: await renderTile(+m[1], +m[2], +m[3], ctl?.signal) };
    });
  }
  function setLayer() {
    const map = AP.map.gl;
    if (!map) return;
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(SRC)) map.removeSource(SRC);
    if (!SC.on || !SC.grid) return;
    register();
    map.addSource(SRC, { type: 'raster', tiles: [`apsnow://{z}/{x}/{y}/${SC.ver}`], tileSize: 256, minzoom: 6, maxzoom: 14, bounds: [5.8, 45.75, 10.6, 47.9] });
    const before = ['fog-layer', 'tours-casing'].find((id) => map.getLayer(id));
    map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-opacity': 1, 'raster-fade-duration': 150 } }, before);
  }
  AP.on('map:style', () => { if (SC.on) setLayer(); });

  // Raster ohne Kartenebene bereitstellen (Schnee pro Tour in Liste und Tourseite)
  SC.prepare = async () => {
    const list = await AP.snow.fresh();
    if (!SC.grid || SC._list !== list) { SC.grid = buildGrid(list); SC._list = list; SC.res = null; SC.ver++; }
    return SC.grid;
  };

  SC.toggle = async (on) => {
    SC.on = on;
    if (!on) return setLayer();
    try {
      const list = AP.snow.list.length ? AP.snow.list : await AP.snow.load();
      SC.grid = buildGrid(list); SC._list = list; SC.res = null;
      SC.ver++;
      if (!SC.grid) AP.toast('Keine Schneemessungen, Schneedecke nicht darstellbar');
    } catch { SC.grid = null; AP.toast('Schneemessungen gerade nicht erreichbar'); }
    setLayer();
  };
  // geschätzte Schneehöhe an einem Ort mit Höhe (für Infos)
  // Schätzung an einem Punkt. Die Fläche ist bewusst weich (gut 8 km), darum zählt hier zusätzlich, was die nächsten
  // Stationen auf ähnlicher Höhe wirklich messen: direkt daneben gilt praktisch der Messwert.
  const base = (ll, ele) => lineAt(ll[1], ll[0]) + GR * ele;
  SC.depthAt = (ll, ele) => {
    if (!SC.grid || !Number.isFinite(ele)) return null;
    if (!SC.res) SC.res = (SC._list || []).filter((s) => Number.isFinite(s.ele) && s.ele > 0 && Number.isFinite(s.cm)).map((s) => ({ ll: s.ll, ele: s.ele, r: s.cm - Math.max(0, base(s.ll, s.ele)) }));
    let ws = 0.25, rs = 0;
    for (const s of SC.res) {
      const dy = (s.ll[1] - ll[1]) * 111; if (dy > 12 || dy < -12) continue;
      const dx = (s.ll[0] - ll[0]) * 76, d2 = dx * dx + dy * dy; if (d2 > 144) continue;
      const w = Math.exp(-d2 / 25 - ((s.ele - ele) / 300) ** 2); ws += w; rs += w * s.r;
    }
    return Math.max(0, Math.round(Math.max(0, base(ll, ele)) + rs / ws));
  };
})();
