/* Schneedecke auf dem Gelände: Schneegrenze aus den Live-Messungen der MeteoSchweiz-Stationen,
   jede Kachel aus dem Höhenmodell gerechnet (wie das Nebelmeer). Steile Felswände bleiben dunkel. */
(function () {
  'use strict';
  const AP = window.AP;
  const SC = (AP.snowcover = { on: false, ver: 0, grid: null });
  const SRC = 'snowc-src', LAYER = 'snowc-layer';
  const G = { w: 5.8, e: 10.6, s: 45.75, n: 47.9, d: 0.05 };

  // Schneegrenze je Station schätzen und auf ein feines Raster verteilen
  function buildGrid(list) {
    const est = list.filter((s) => Number.isFinite(s.ele)).map((s) => ({
      ll: s.ll,
      line: s.cm >= 5 ? s.ele - Math.min(300, s.cm * 4) : s.cm >= 1 ? s.ele + 60 : s.ele + 280,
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
        ws += w; ls += w * e.line;
      }
      g[j * nx + i] = Math.max(300, Math.min(3200, ls / ws));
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

  async function renderTile(z, x, y, signal) {
    const F = AP.fog, S = AP.map?.mobile ? 128 : 192;
    const out = document.createElement('canvas'); out.width = out.height = S;
    const ctx = out.getContext('2d'), img = ctx.createImageData(S, S);
    const zz = Math.min(z, 12), k = 2 ** (z - zz), bx = Math.floor(x / k), by = Math.floor(y / k);
    const { d, w } = await F.dem(zz, bx, by, signal);
    const sub = w / k, ox0 = (x - bx * k) * sub, oy0 = (y - by * k) * sub;
    const latC = F.tLat(y + 0.5, z), pxM = (40075016.7 * Math.cos((latC * Math.PI) / 180)) / (2 ** zz * w);
    const E = (sx, sy) => { sx = Math.max(0, Math.min(w - 1, sx)); sy = Math.max(0, Math.min(w - 1, sy)); const p = (sy * w + sx) * 4; return d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768; };
    const st = Math.max(1, Math.round(sub / S * 2));
    // Schneegrenze für die Kachel auf 9x9 Punkten vorrechnen
    const N = 9, lg = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) lg[j * N + i] = lineAt(F.tLat(y + j / (N - 1), z), F.tLon(x + i / (N - 1), z));
    for (let py = 0; py < S; py++) {
      const v = py / S, fy = v * (N - 1), j0 = Math.min(N - 2, Math.floor(fy)), ty = fy - j0;
      const sy = Math.floor(oy0 + v * sub);
      for (let px = 0; px < S; px++) {
        const u = px / S, fx = u * (N - 1), i0 = Math.min(N - 2, Math.floor(fx)), tx = fx - i0;
        const line = (lg[j0 * N + i0] * (1 - tx) + lg[j0 * N + i0 + 1] * tx) * (1 - ty) + (lg[(j0 + 1) * N + i0] * (1 - tx) + lg[(j0 + 1) * N + i0 + 1] * tx) * ty;
        const sx = Math.floor(ox0 + u * sub);
        const e = E(sx, sy);
        if (e < line - 150) continue;
        const dzdx = (E(sx + st, sy) - E(sx - st, sy)) / (2 * st * pxM), dzdy = (E(sx, sy - st) - E(sx, sy + st)) / (2 * st * pxM);
        const slope = Math.hypot(dzdx, dzdy);
        const north = -dzdy / (slope + 1e-6);
        const a = F.smooth(-60, 90, e - (line - north * 80)) * (1 - F.smooth(0.75, 1.2, slope));
        if (a <= 0.02) continue;
        const inv = 1 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
        const light = Math.max(0, (-dzdx * 0.45 + dzdy * 0.55 + 0.7) * inv);
        const o = (py * S + px) * 4, c = 205 + 50 * Math.min(1, light);
        img.data[o] = c - 6; img.data[o + 1] = c - 2; img.data[o + 2] = Math.min(255, c + 8); img.data[o + 3] = Math.round(a * 225);
      }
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
    map.addSource(SRC, { type: 'raster', tiles: [`apsnow://{z}/{x}/{y}/${SC.ver}`], tileSize: 256, minzoom: 7, maxzoom: 14, bounds: [5.8, 45.75, 10.6, 47.9] });
    const before = ['fog-layer', 'tours-casing'].find((id) => map.getLayer(id));
    map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-opacity': 0.9, 'raster-fade-duration': 150 } }, before);
  }
  AP.on('map:style', () => { if (SC.on) setLayer(); });

  SC.toggle = async (on) => {
    SC.on = on;
    if (!on) return setLayer();
    try {
      const list = AP.snow.list.length ? AP.snow.list : await AP.snow.load();
      SC.grid = buildGrid(list);
      SC.ver++;
      if (!SC.grid) AP.toast('Keine Schneemessungen, Schneedecke nicht darstellbar');
    } catch { SC.grid = null; AP.toast('Schneemessungen gerade nicht erreichbar'); }
    setLayer();
  };
  // Schneegrenze an einem Ort (für Infos)
  SC.lineAt = (ll) => (SC.grid ? Math.round(lineAt(ll[1], ll[0]) / 50) * 50 : null);
})();
