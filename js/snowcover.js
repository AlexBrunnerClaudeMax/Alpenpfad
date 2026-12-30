/* Schneehöhe auf dem Gelände: aus den Live-Messungen der MeteoSchweiz-Stationen geschätzt
   (Schnee nimmt mit der Höhe zu), jede Kachel aus dem Höhenmodell gerechnet, blau eingefärbt wie die Messpunkte. */
(function () {
  'use strict';
  const AP = window.AP;
  const SC = (AP.snowcover = { on: false, ver: 0, grid: null });
  const SRC = 'snowc-src', LAYER = 'snowc-layer';
  // Schätzung zwischen den Stationen: js/snowgrid.js. Karte, Liste und Tour-Seite lesen alle aus dem gleichen Raster.
  const SG = AP.snowgrid, buildGrid = (list) => SG.build(list);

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
      const dd = Math.min(400, SG.at(SC.grid, lat, lon, h).cm);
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
      if (AP.tw?.ok && SC.grid) {
        const F = AP.fog, z = +m[1], x = +m[2], y = +m[3], N = 9, at = Array.from({ length: N }, (_, i) => i / (N - 1)), g = SC.grid;
        const lg = SG.tile(g, at.map((f) => F.tLat(y + f, z)), at.map((f) => F.tLon(x + f, z)));
        return { data: await AP.tw.run({ kind: 'snow', z, x, y, S, lg, N, K: g.nh, h0: g.h0, dh: g.dh }, ctl?.signal) };
      }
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
    if (!SC.grid || SC._list !== list) { SC.grid = buildGrid(list); SC._list = list; SC.ver++; }
    return SC.grid;
  };

  SC.toggle = async (on) => {
    SC.on = on;
    if (!on) return setLayer();
    try {
      const list = AP.snow.list.length ? AP.snow.list : await AP.snow.load();
      SC.grid = buildGrid(list); SC._list = list;
      SC.ver++;
      if (!SC.grid) AP.toast('Keine Schneemessungen, Schneedecke nicht darstellbar');
    } catch { SC.grid = null; AP.toast('Schneemessungen gerade nicht erreichbar'); }
    setLayer();
  };
  // Geschätzte Schneehöhe an einem Ort: { cm, u } mit u = Unsicherheit
  SC.at = (ll, ele) => (SC.grid && Number.isFinite(ele) ? SG.at(SC.grid, ll[1], ll[0], ele) : null);
})();
