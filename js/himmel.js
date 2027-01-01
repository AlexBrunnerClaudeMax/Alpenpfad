/* Nebel und Wolken auf der Karte zeichnen.
   Nebel: Höhe aus dem Grundrelief der App (ganze Schweiz, sofort da), im Bild danach genauer aus den feinen Kacheln.
   Alles unter der Obergrenze liegt im Nebel, der Rand ist hell nachgezogen, darüber ist das Land warm getönt.
   Wolken: Die Menge kommt aus der Prognose, die Form ist nur gezeichnet. Halb bewölkt heisst: halb bedeckt.
   Solange eine der beiden Ebenen an ist, wird die Karte darunter ruhiger. */
(function () {
  'use strict';
  const AP = window.AP, K = (AP.sky = {}), SZ = 512;
  const cv = { 'sky-far': null, 'sky-near': null }, SQ = [[8, 47], [8.01, 47], [8.01, 46.99], [8, 46.99]];
  const ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const gl = () => AP.map?.gl, photo = () => AP.map.base === 'photo';
  let far = null, near = null, token = 0, top = null, moveT = 0, bound = false;

  function layer(id) {
    const map = gl(); if (!map || AP.map.noGL || !map.getStyle?.()) return false; cv[id] ||= document.createElement('canvas'); if (!map.getSource(id)) { if (cv[id].width < 2) cv[id].width = cv[id].height = 2; map.addSource(id, { type: 'canvas', canvas: cv[id], coordinates: SQ, animate: false }); }
    if (!map.getLayer(id)) map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear', 'raster-opacity-transition': { duration: 0 } } }, AP.map.underLabels());
    return true;
  }
  const push = (id, c) => { const map = gl(), s = map.getSource(id); if (!s) return; if (c) s.setCoordinates(c); s.play(); map.triggerRepaint(); setTimeout(() => { try { s.pause(); } catch {} }, 60); };
  const seen = (id, on) => { try { gl().setPaintProperty(id, 'raster-opacity', on ? AP.see.op : 0); } catch {} };
  K.off = () => { token++; top = null; near = null; const map = gl(); if (map?.getStyle?.()) for (const id of ['sky-near', 'sky-far']) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); } K.calm(false); };
  K.see = () => { seen('sky-far', true); if (near || !AP.fog?.on) seen('sky-near', !!near); };

  // ---------- Karte darunter ruhiger: weniger Schatten im Relief, keine Höhenlinien, blassere Farben ----------
  let was = null;
  K.calm = (on) => {
    const map = gl(); if (!map?.getStyle?.()) return;
    const set = (id, k, v) => { if (!map.getLayer(id)) return; const old = map.getPaintProperty(id, k); was.push([id, k, old]); map.setPaintProperty(id, k, v); };
    if (on) {
      if (was && was.style === AP.map.curKind) return; was = []; was.style = AP.map.curKind;
      set('relief', 'hillshade-exaggeration', 0.2); set('contour_line', 'line-opacity', 0);
      for (const l of map.getStyle().layers) if (l.type === 'raster' && !/^(ov-|sky|sun|radar|fc-|snow|slf)/.test(l.id)) { set(l.id, 'raster-saturation', -0.55); set(l.id, 'raster-contrast', -0.15); }
    } else if (was) { for (const [id, k, v] of was.reverse()) try { if (map.getLayer(id)) map.setPaintProperty(id, k, v); } catch {} was = null; }
  };
  AP.on('map:style', () => { was = null; });

  // ---------- Nebel ----------
  /* Gilt nur nördlich der Alpen: An den Rändern läuft der Nebel weich aus */
  const region = (lat, lon) => { const crest = 46.18 + ss(7.2, 9.8, lon) * 0.42; return ss(5.82, 6.28, lon) * ss(10.58, 10.05, lon) * ss(47.88, 47.46, lat) * ss(crest - 0.24, crest + 0.22, lat); };
  K.inRegion = (ll) => region(ll[1], ll[0]) > 0.5;
  // Einmal pro Gitter: Gewicht der Region. Nach jeder neuen Höhenkachel bleibt es gültig
  function weigh(g) {
    const D = AP.dem, W = (g.W = new Uint8Array(g.w * g.h)), lon = new Float32Array(g.w), st = 4; for (let x = 0; x < g.w; x++) lon[x] = D.lon((g.x0 + x + 0.5) / SZ, g.z);
    for (let y = 0; y < g.h; y += st) { const lat = D.lat((g.y0 + y + 0.5) / SZ, g.z), n = Math.min(st, g.h - y); for (let x = 0; x < g.w; x += st) { const v = Math.round(region(lat, lon[x]) * 255); if (v) for (let j = 0; j < n; j++) W.fill(v, (y + j) * g.w + x, Math.min((y + j) * g.w + x + st, (y + j + 1) * g.w)); } }
    return g;
  }
  // Farbe nach Abstand zur Obergrenze: -400 m (weit darüber) bis +600 m (tief im Nebel), in 1-m-Stufen
  function palette() {
    const P = new Uint8Array(1000 * 4), ph = photo();
    for (let i = 0; i < 1000; i++) {
      const d = i - 400, o = i * 4; let c, a;
      if (d < 0) { c = [255, 196, 84]; a = (ph ? 0.1 : 0.2) * ss(-25, -60, d); if (d > -25) { c = [255, 255, 255]; a = ss(-25, 0, d) * 0.95; } }
      else { const t = ss(0, 60, d), u = ss(60, 520, d), deep = ph ? [226 - 20 * u, 233 - 18 * u, 241 - 14 * u] : [158 - 30 * u, 168 - 30 * u, 184 - 28 * u]; c = deep.map((v) => 255 + (v - 255) * t); a = 0.95; }
      P[o] = c[0]; P[o + 1] = c[1]; P[o + 2] = c[2]; P[o + 3] = a * 255;
    }
    return P;
  }
  function mist(id, g, hole) {
    const c = cv[id], { w, h, H, W } = g, P = palette(); if (c.width !== w) c.width = w; if (c.height !== h) c.height = h; const cx = c.getContext('2d'), im = cx.createImageData(w, h), A = im.data;
    for (let y = 0; y < h; y++) { const iny = hole && y > hole[1] && y < hole[3] - 1; for (let x = 0, i = y * w; x < w; x++, i++) {
      if (iny && x > hole[0] && x < hole[2] - 1) { const skip = Math.floor(hole[2] - 2 - x); if (skip > 0) { x += skip; i += skip; } continue; }
      const r = W[i]; if (!r) continue; let d = (top - H[i] + 400) | 0; d = d < 0 ? 0 : d > 999 ? 999 : d; const p = d * 4, o = i * 4; A[o] = P[p]; A[o + 1] = P[p + 1]; A[o + 2] = P[p + 2]; A[o + 3] = (P[p + 3] * r) / 255;
    } }
    cx.putImageData(im, 0, 0);
  }
  const paintFog = () => { if (top == null || !far || !gl().getSource('sky-far')) return; const G = AP.sun.grid; mist('sky-far', far, near && G.hole(far, near)); push('sky-far', G.corners(far)); if (near) { mist('sky-near', near); push('sky-near', G.corners(near)); } seen('sky-far', true); seen('sky-near', !!near); };
  // Feiner Ausschnitt, sobald man nahe ist. Das grobe Bild bleibt stehen, bis der neue bereit ist
  function detail() {
    const map = gl(), G = AP.sun.grid, z = map.getZoom(), my = ++token; if (z < 9.3) { if (near) { near = null; paintFog(); } return; }
    const b = map.getBounds(), g = weigh(G.near([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getCenter().toArray(), z, true)); let t = 0;
    const show = () => { t = 0; if (my !== token || top == null) return; near = g; paintFog(); };
    show(); G.sharpen(g, () => my === token && top != null, () => { t ||= setTimeout(show, 130); }).catch(() => {});
  }
  K.fog = async (m) => {
    if (m == null) { K.off(); return; } top = m; K.calm(true); if (!layer('sky-far') || !layer('sky-near')) return;
    if (!far) { const D = AP.dem; try { await D.base(); } catch { AP.toast('Das Höhenmodell fehlt noch. Mit Internet nochmals versuchen.'); return; } const B = AP.map.mobile ? D.half(D.B) : D.B; far = weigh({ z: B.z, x0: B.x0, y0: B.y0, w: B.w, h: B.h, H: B.H }); }
    if (top == null || !AP.fog.on) return; paintFog();
    if (!bound) { bound = true; gl().on('moveend', () => { if (top == null) return; clearTimeout(moveT); moveT = setTimeout(detail, 140); }); }
    if (!near) detail();
  };
  K.reset = () => { near = null; };

  // ---------- Wolken ----------
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = ss(0, 1, x - i), v = ss(0, 1, y - j), a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  let form = null; // Form der Wolken, am Ort fest
  const shape = (w, h, B) => { if (form?.w === w) return form; const N = new Float32Array(w * h); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const a = B.w + (x / w) * (B.e - B.w), b = (y / h) * (h / w) * (B.e - B.w), q = noise(a * 1.3 + 9, b * 1.3) * 1.5; N[i] = noise(a * 3.4 + q, b * 4.4 + q) * 0.48 + noise(a * 8.1 + q, b * 10) * 0.27 + noise(a * 18, b * 22) * 0.16 + noise(a * 41, b * 47) * 0.09 - 0.5; } return (form = { w, N }); };
  /* F = { nx, ny, lo, hi }: Bewölkung 0 bis 100 tief und hoch, Zeilen von Norden nach Süden wie auf der Karte. B = Rand in Grad, day = Sonne am Himmel */
  K.cover = (F, B, day) => {
    K.calm(true); if (!layer('sky-far')) return; const w = AP.map.mobile ? 560 : 820, h = Math.round(w * 0.71), { N } = shape(w, h, B), c = cv['sky-far'], V = new Float32Array(w * h), T = new Float32Array(w * h), ph = photo();
    const X = new Int16Array(w), U = new Float32Array(w); for (let x = 0; x < w; x++) { const f = (x / (w - 1)) * (F.nx - 1.001); X[x] = f; U[x] = f - X[x]; }
    for (let y = 0, i = 0; y < h; y++) { const f = (y / (h - 1)) * (F.ny - 1.001), j = Math.floor(f), v = f - j, a = j * F.nx; for (let x = 0; x < w; x++, i++) { const k = a + X[x], u = U[x], m = (A) => (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + F.nx] * (1 - u) + A[k + F.nx + 1] * u) * v; V[i] = m(F.lo) * 0.0112 - 0.56 + N[i] * 1.5; T[i] = m(F.hi) * 0.01; } }
    if (c.width !== w) c.width = w; if (c.height !== h) c.height = h; const cx = c.getContext('2d'), im = cx.createImageData(w, h), A = im.data, sx = 5, sy = 6, ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const v = V[i], a = ease((v + 0.06) / 0.2), edge = Math.min(1, Math.min(x, w - 1 - x) / 60, Math.min(y, h - 1 - y) / 50), o = i * 4; let r = 255, g = 205, b = 90, al = day ? (ph ? 0.05 : 0.15) : 0;
      // Schatten der Wolke auf dem Land, damit weisse Wolken auf der hellen Karte klar zu sehen sind
      const q = x >= sx && y >= sy ? ease((V[i - sy * w - sx] + 0.06) / 0.2) * (1 - a) : 0; if (q > 0) { const s = q * 0.34; r = r * (1 - q) + 40 * q; g = g * (1 - q) + 58 * q; b = b * (1 - q) + 92 * q; al = al * (1 - q) + s; }
      const hi = T[i] * 0.3 * (1 - a) * ease(N[i] * 2.4 + 0.62); if (hi > 0.01) { const n = hi + al * (1 - hi), k = hi / n; r = r * (1 - k) + 226 * k; g = g * (1 - k) + 234 * k; b = b * (1 - k) + 246 * k; al = n; }
      if (a > 0) { const d = Math.max(-1, Math.min(1, (V[i + (x + 3 < w ? 3 : 0) + (y + 3 < h ? 3 * w : 0)] - V[i - (x >= 3 ? 3 : 0) - (y >= 3 ? 3 * w : 0)]) * 2.6)), t = ease((v - 0.16) / 0.5), lit = 246 - 62 * t + d * 24, n = a * 0.97 + al * (1 - a * 0.97), k = (a * 0.97) / n; r = r * (1 - k) + Math.min(255, lit) * k; g = g * (1 - k) + Math.min(255, lit + 5 + 3 * t) * k; b = b * (1 - k) + Math.min(255, lit + 10 + 12 * t) * k; al = n; }
      A[o] = r; A[o + 1] = g; A[o + 2] = b; A[o + 3] = al * edge * 255;
    }
    cx.putImageData(im, 0, 0); push('sky-far', [[B.w, B.n], [B.e, B.n], [B.e, B.s], [B.w, B.s]]); seen('sky-far', true); seen('sky-near', false);
  };
})();
