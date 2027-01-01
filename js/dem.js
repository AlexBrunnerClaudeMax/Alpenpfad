/* Geländehöhen aus dem Höhenmodell (Mapterhorn) für Schatten, Sonnenzeiten und Gipfel-Finder.
   Nur Gelände: Wald, Häuser und Wolken sind nicht drin. */
(function () {
  'use strict';
  const AP = window.AP;
  const D = (AP.dem = {});
  const RAD = Math.PI / 180, DEG = 180 / Math.PI, SIZE = 512;
  const mx = (lon, z) => ((lon + 180) / 360) * 2 ** z;
  const my = (lat, z) => { const s = Math.sin(lat * RAD); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
  D.mx = mx; D.my = my;
  D.lon = (x, z) => (x / 2 ** z) * 360 - 180;
  D.lat = (y, z) => Math.atan(Math.sinh(Math.PI - (2 * Math.PI * y) / 2 ** z)) * DEG;

  const cache = new Map();
  D.fetchTile = async (z, x, y) => {
    const r = await fetch(`https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`, { mode: 'cors' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const cv = document.createElement('canvas'); cv.width = cv.height = SIZE;
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingEnabled = false; cx.drawImage(bmp, 0, 0, SIZE, SIZE); bmp.close?.();
    const d = cx.getImageData(0, 0, SIZE, SIZE).data, e = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < e.length; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    return e;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const twice = (z, x, y) => D.fetchTile(z, x, y).catch((e) => { if (/HTTP 4/.test(e?.message)) throw e; return wait(500).then(() => D.fetchTile(z, x, y)); });
  // Fehlt eine Kachel, hilft die gröbere darüber: lieber etwas unscharf als ein Loch
  D.tileOr = async (z, x, y, up = 3) => {
    for (let k = 0; k <= up && z - k >= 4; k++) {
      let E; try { E = await D.tile(z - k, x >> k, y >> k); } catch { continue; }
      if (!k) return E;
      const n = 2 ** k, ox = (x % n) * (SIZE / n), oy = (y % n) * (SIZE / n), o = new Float32Array(SIZE * SIZE), top = SIZE - 1;
      for (let j = 0; j < SIZE; j++) { const fy = Math.max(0, oy + (j + 0.5) / n - 0.5), a = Math.floor(fy), v = fy - a, r0 = a * SIZE, r1 = Math.min(top, a + 1) * SIZE; for (let i = 0; i < SIZE; i++) { const fx = Math.max(0, ox + (i + 0.5) / n - 0.5), b = Math.floor(fx), u = fx - b, c = Math.min(top, b + 1); o[j * SIZE + i] = (E[r0 + b] * (1 - u) + E[r0 + c] * u) * (1 - v) + (E[r1 + b] * (1 - u) + E[r1 + c] * u) * v; } }
      return o;
    }
    throw new Error('Höhenmodell nicht erreichbar');
  };
  D.tile = (z, x, y) => {
    const k = `${z}/${x}/${y}`; let p = cache.get(k);
    if (p) { cache.delete(k); cache.set(k, p); return p; }
    p = twice(z, x, y); p.catch(() => cache.delete(k)); cache.set(k, p);
    if (cache.size > 64) cache.delete(cache.keys().next().value);
    return p;
  };
  // Alle Kacheln eines Rechtecks laden. Zurück kommt eine Funktion Höhe(lon, lat), ausserhalb NaN
  D.area = async (bb, z) => {
    const x0 = Math.floor(mx(bb[0], z)), x1 = Math.floor(mx(bb[2], z)), y0 = Math.floor(my(bb[3], z)), y1 = Math.floor(my(bb[1], z));
    const T = new Map(), jobs = []; let miss = 0;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(D.tile(z, x, y).then((e) => T.set(x * 1e6 + y, e)).catch(() => { miss++; }));
    await Promise.all(jobs);
    if (!T.size) throw new Error('Höhenmodell nicht erreichbar');
    const px = (gx, gy) => { const tx = Math.floor(gx / SIZE), ty = Math.floor(gy / SIZE), e = T.get(tx * 1e6 + ty); return e ? e[(gy - ty * SIZE) * SIZE + gx - tx * SIZE] : NaN; };
    const h = (lon, lat) => {
      const fx = mx(lon, z) * SIZE - 0.5, fy = my(lat, z) * SIZE - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
      return (px(ix, iy) * (1 - u) + px(ix + 1, iy) * u) * (1 - v) + (px(ix, iy + 1) * (1 - u) + px(ix + 1, iy + 1) * u) * v;
    };
    h.miss = miss; h.px = px; h.x0 = x0; h.y0 = y0; h.x1 = x1; h.y1 = y1; h.z = z;
    return h;
  };
  // Erdkrümmung und Lichtbrechung: so viel sinkt ein Punkt in der Entfernung d (Meter) unter die Waagrechte
  D.drop = (d) => (d * d * 0.87) / (2 * 6371000);
  D.bbox = (pts, m = 0) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const p of pts) { if (p[0] < a) a = p[0]; if (p[0] > c) c = p[0]; if (p[1] < b) b = p[1]; if (p[1] > d) d = p[1]; }
    const dy = m / 111320, dx = dy / Math.cos(((b + d) / 2) * RAD);
    return [a - dx, b - dy, c + dx, d + dy];
  };
  /* Horizont: für jeden Punkt der Winkel, unter dem das Gelände in jeder Richtung den Himmel verdeckt (Grad).
     near reicht bis 4 km mit feinen Höhen, far bis 35 km mit groben. */
  D.AZ = 72;
  D.horizonAt = (ll, near, far, reach = 35000) => {
    const out = new Float32Array(D.AZ), kx = 111320 * Math.cos(ll[1] * RAD), h0 = near(ll[0], ll[1]);
    if (!Number.isFinite(h0)) return null;
    for (let a = 0; a < D.AZ; a++) {
      const az = (a / D.AZ) * 2 * Math.PI, sx = Math.sin(az) / kx, sy = Math.cos(az) / 111320; let best = -0.02;
      for (let d = 60; d < reach; d += Math.max(35, d * 0.035)) {
        const lon = ll[0] + sx * d, lat = ll[1] + sy * d;
        let h = d < 4000 ? near(lon, lat) : far(lon, lat);
        if (!Number.isFinite(h)) { h = far(lon, lat); if (!Number.isFinite(h)) continue; }
        const t = (h - h0 - 2 - D.drop(d)) / d; if (t > best) best = t;
      }
      out[a] = Math.atan(best) * DEG;
    }
    out.h = h0;
    return out;
  };
  D.horizon = (hz, az) => { const f = (((az % 360) + 360) % 360) / (360 / D.AZ), i = Math.floor(f), u = f - i; return hz[i % D.AZ] * (1 - u) + hz[(i + 1) % D.AZ] * u; };
  D.horizons = async (pts) => {
    const [near, far] = await Promise.all([D.area(D.bbox(pts, 4000), 11), D.area(D.bbox(pts, 35000), 9)]);
    const out = [];
    for (let i = 0; i < pts.length; i++) { out.push(D.horizonAt(pts[i], near, far)); if (i % 8 === 7) await new Promise((r) => setTimeout(r)); }
    out.partial = near.miss + far.miss > 0;
    return out;
  };
  // Ist der Gipfel von hier aus zu sehen? eye und top sind Höhen in m, far eine Höhenfunktion
  D.sees = (ll, eye, to, top, h) => {
    const L = AP.dist(ll, to), a = (top - eye - D.drop(L)) / L;
    for (let d = 250; d < L - Math.max(400, L * 0.03); d += Math.max(80, d * 0.02)) {
      const u = d / L, g = h(ll[0] + (to[0] - ll[0]) * u, ll[1] + (to[1] - ll[1]) * u);
      if (Number.isFinite(g) && (g - eye - D.drop(d)) / d > a + 0.0015) return false;
    }
    return true;
  };
  /* Rundblick: zeichnet, was man von ll aus sieht, 360 Grad breit. Bild von Norden nach rechts, unten LO Grad, oben HI Grad.
     Jede Spalte geht vom Auge weg bis 60 km. Sichtbar ist nur, was höher am Himmel steht als alles davor.
     Zurück: rgba (Berge, Himmel leer), line (nur die Kanten), hz (Horizont je Spalte in Grad). Farben nach Höhe und Neigung, Schnee und Wald sind nicht drin. */
  D.LO = -22; D.HI = 42;
  D.view = async (ll, eye, near, mid, far, W = 3600, alive = () => true) => {
    const px = W / 360, H = Math.round((D.HI - D.LO) * px), rgba = new Uint8ClampedArray(W * H * 4), line = new Uint8ClampedArray(W * H * 4), hz = new Float32Array(W);
    const kx = 111320 * Math.cos(ll[1] * RAD), ds = []; for (let q = 30; q < 60000; q += Math.max(14, q * 0.014)) ds.push(q);
    const n = ds.length, side = new Float32Array(n).fill(NaN), dr = ds.map(D.drop), dA = 360 / W * RAD, L = [-0.58, -0.58, 0.57];
    const mix = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t)), row = (a) => Math.max(0, Math.min(H, Math.round((D.HI - a) * px)));
    for (let c = 0; c < W; c++) {
      const az = (c / W) * 2 * Math.PI, sa = Math.sin(az), ca = Math.cos(az), sx = sa / kx, sy = ca / 111320; let max = -1e9, y = H, lastD = 0, prev = eye - 2;
      for (let k = 0; k < n; k++) {
        const q = ds[k], lon = ll[0] + sx * q, lat = ll[1] + sy * q; let h = q < 1500 ? near(lon, lat) : q < 11000 ? mid(lon, lat) : far(lon, lat);
        if (!Number.isFinite(h)) { h = far(lon, lat); if (!Number.isFinite(h)) { side[k] = NaN; continue; } }
        const t = (h - eye - dr[k]) / q, was = side[k]; side[k] = h; const p0 = prev; prev = h;
        if (t <= max) continue;
        const top = row(Math.atan(t) * DEG);
        if (top < y) {
          // Licht von links hinten: radiale und seitliche Neigung ergeben, wie hell der Hang ist
          const gr = k ? (h - p0) / (q - ds[k - 1]) : 0, gt = Number.isFinite(was) ? (h - was) / (q * dA) : 0;
          const nx = -(gr * sa + gt * ca), ny = -(gr * ca - gt * sa), nl = Math.hypot(nx, ny, 1), lam = Math.max(0, (nx * L[0] + ny * L[1] + L[2]) / nl), br = 0.42 + 0.78 * lam, st = Math.hypot(gr, gt);
          const u = (h - 1500) / 700, v = Math.max((h - 2200) / 600, (st - 0.9) / 0.7), haze = 1 - Math.exp(-q / 30000);
          const r = mix(mix(mix(94, 142, u), 158, v) * br, 178, haze), g = mix(mix(mix(126, 146, u), 154, v) * br, 200, haze), b = mix(mix(mix(82, 110, u), 150, v) * br, 224, haze);
          const edge = lastD && q - lastD > Math.max(120, q * 0.05);
          for (let j = top; j < y; j++) { const o = (j * W + c) * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255; }
          if (edge && y < H) for (let j = y; j < Math.min(H, y + Math.max(1, Math.round(px / 9))); j++) { const o = (j * W + c) * 4; rgba[o] *= 0.5; rgba[o + 1] *= 0.5; rgba[o + 2] *= 0.55; line[o] = line[o + 1] = line[o + 2] = 255; line[o + 3] = 210; }
          y = top; lastD = q;
        } else if (q - lastD < q * 0.05) lastD = q;
        max = t;
      }
      hz[c] = Math.atan(max) * DEG;
      for (let j = y; j < Math.min(H, y + Math.max(2, Math.round(px / 5))); j++) { const o = (j * W + c) * 4; rgba[o] *= 0.5; rgba[o + 1] *= 0.5; rgba[o + 2] *= 0.55; line[o] = 255; line[o + 1] = 236; line[o + 2] = 120; line[o + 3] = 255; }
      if (c % 120 === 119) { await new Promise((r) => setTimeout(r)); if (!alive()) return null; }
    }
    return { W, H, px, rgba, line, hz };
  };
  /* Schattenwurf: Gitter H (w mal h Zellen, Zeile 0 im Norden), Sonne aus az und alt in Grad, cell = Meter pro Zelle.
     Von der Sonnenseite her wird die Höhe der Schattengrenze weitergegeben. Zurück kommt, wie viele Meter eine Zelle darunter liegt (0 = Sonne). */
  D.cast = (H, w, h, az, alt, cell) => {
    const out = new Float32Array(w * h), S = new Float32Array(w * h);
    const dx = Math.sin(az * RAD), dy = -Math.cos(az * RAD), tan = Math.tan(Math.max(0.3, alt) * RAD);
    const cols = Math.abs(dx) >= Math.abs(dy), n = cols ? w : h, m = cols ? h : w, main = cols ? dx : dy, side = (cols ? dy : dx) / Math.abs(main);
    const step = cell * Math.hypot(1, side) * tan, dir = main > 0 ? 1 : -1;
    const at = cols ? (a, b) => b * w + a : (a, b) => a * w + b;
    for (let k = 0; k < n; k++) {
      const a = dir > 0 ? n - 1 - k : k, p = a + dir;
      for (let b = 0; b < m; b++) {
        const i = at(a, b), g = H[i]; let s = -1e9;
        if (k > 0) {
          const f = b + side, j = Math.floor(f), u = f - j;
          if (j >= 0 && j + 1 < m) s = S[at(p, j)] * (1 - u) + S[at(p, j + 1)] * u - step;
          else if (j >= -1 && j < m) s = S[at(p, Math.max(0, Math.min(m - 1, Math.round(f))))] - step;
        }
        if (s > g) out[i] = s - g;
        S[i] = s > g ? s : g;
      }
    }
    return out;
  };
})();
