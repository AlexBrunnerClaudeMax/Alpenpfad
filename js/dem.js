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

  /* Grundrelief der ganzen Schweiz (data/relief.json, rund 210 m pro Punkt). Es ist in der App dabei, braucht also kein Netz
     und ist sofort da. Zurück: { z, x0, y0, w, h, cell(lat), H } im gleichen Raster wie die Kacheln der Zoomstufe z. */
  let baseP = null;
  D.base = () => (baseP ||= (async () => {
    const j = await fetch('./data/relief.json').then((r) => { if (!r.ok) throw new Error('relief'); return r.json(); });
    const bin = atob(j.png), b = new Uint8Array(bin.length); for (let i = 0; i < b.length; i++) b[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([b], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const cv = document.createElement('canvas'); cv.width = j.w; cv.height = j.h; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0); bmp.close?.();
    D.B = D.unpack(j, cx.getImageData(0, 0, j.w, j.h).data, 4); cv.width = cv.height = 1;
    return D.B;
  })().catch((e) => { baseP = null; throw e; }));
  // Jeder Punkt ist links + oben - links oben + Abweichung. Die Abweichung steht im Bild, unter 128 positiv, darüber negativ
  D.unpack = (j, px, step) => {
    const { w, h, q } = j, H = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      let r = px[i * step]; if (r > 127) r -= 256;
      H[i] = i ? r + (x ? H[i - 1] : 0) + (y ? H[i - w] : 0) - (x && y ? H[i - w - 1] : 0) : j.top;
    }
    for (let i = 0; i < H.length; i++) H[i] *= q;
    return { z: j.z, x0: j.x0, y0: j.y0, w, h, H };
  };
  // Halb so feines Raster, für die Übersicht über das ganze Land
  D.half = (G) => {
    if (G.half) return G.half; const w = G.w >> 1, h = G.h >> 1, H = new Float32Array(w * h), A = G.H, W = G.w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * W + 2 * x; H[y * w + x] = (A[i] + A[i + 1] + A[i + W] + A[i + W + 1]) / 4; }
    return (G.half = { z: G.z - 1, x0: G.x0 / 2, y0: G.y0 / 2, w, h, H });
  };
  D.cell = (G, lat) => (40075016.7 * Math.cos(lat * RAD)) / 2 ** G.z / SIZE;
  // Höhenfunktion (lon, lat) auf einem Raster, ausserhalb NaN
  D.reader = (G) => (lon, lat) => {
    const fx = mx(lon, G.z) * SIZE - 0.5 - G.x0, fy = my(lat, G.z) * SIZE - 0.5 - G.y0, x = Math.floor(fx), y = Math.floor(fy); if (x < 0 || y < 0 || x >= G.w - 1 || y >= G.h - 1) return NaN;
    const u = fx - x, v = fy - y, i = y * G.w + x, H = G.H; return (H[i] * (1 - u) + H[i + 1] * u) * (1 - v) + (H[i + G.w] * (1 - u) + H[i + G.w + 1] * u) * v;
  };
  /* Schatten mit weichem Rand. Wie D.cast, dazu:
     edge(x, y) liefert für Zellen am Rand [Höhe der Schattengrenze, Abstand zum Berg] aus einem grösseren Raster oder null.
     Die Sonne ist eine Scheibe von einem halben Grad: je weiter weg der Berg, desto breiter der Übergang.
     Zurück: f = Anteil Schatten 0 bis 1, S = Höhe der Schattengrenze, T = Abstand zum Berg, der den Schatten wirft */
  D.shade = (H, w, h, az, alt, cell, edge) => {
    const f = new Float32Array(w * h), S = new Float32Array(w * h), T = new Float32Array(w * h);
    const dx = Math.sin(az * RAD), dy = -Math.cos(az * RAD), tan = Math.tan(Math.max(0.3, alt) * RAD), cols = Math.abs(dx) >= Math.abs(dy), n = cols ? w : h, m = cols ? h : w, main = cols ? dx : dy, side = (cols ? dy : dx) / Math.abs(main);
    const len = cell * Math.hypot(1, side), step = len * tan, dir = main > 0 ? 1 : -1, ia = cols ? 1 : w, ib = cols ? w : 1, soft = Math.min(cell * tan * 0.6 + 0.8, step * 0.9), pen = 0.0047 * (1 + tan * tan);
    for (let k = 0; k < n; k++) {
      const a = dir > 0 ? n - 1 - k : k, p = a + dir;
      for (let b = 0; b < m; b++) {
        const i = a * ia + b * ib, g = H[i], z = b + side, j = Math.floor(z); let s = -1e9, t = 0;
        if (k > 0 && j >= 0 && j + 1 < m) { const u = z - j, q = p * ia + j * ib; s = S[q] * (1 - u) + S[q + ib] * u - step; t = T[q] * (1 - u) + T[q + ib] * u + len; }
        else if (edge) { const e = edge(cols ? a : b, cols ? b : a); if (e) { s = e[0]; t = e[1]; } }
        else if (k > 0) { const q = p * ia + Math.max(0, Math.min(m - 1, Math.round(z))) * ib; s = S[q] - step; t = T[q] + len; }
        const v = (s - g) / (2 * (soft + t * pen)) + 0.5; f[i] = v <= 0 ? 0 : v >= 1 ? 1 : v;
        if (s > g) { S[i] = s; T[i] = t; } else S[i] = g;
      }
    }
    return { f, S, T };
  };
  // Richtung, in die jeder Hang schaut (Einheitsvektor Ost, Nord, oben), nur im Rechteck x0..x1, y0..y1
  D.normals = (G, cell, N, x0 = 0, y0 = 0, x1 = G.w, y1 = G.h) => {
    const { w, h, H } = G, k = 1 / (2 * cell);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x, gx = (H[x < w - 1 ? i + 1 : i] - H[x ? i - 1 : i]) * k, gy = (H[y ? i - w : i] - H[y < h - 1 ? i + w : i]) * k, l = 1 / Math.sqrt(1 + gx * gx + gy * gy);
      N[i * 3] = -gx * l; N[i * 3 + 1] = -gy * l; N[i * 3 + 2] = l;
    }
    return N;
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
    const [near, far] = await Promise.all([D.area(D.bbox(pts, 4000), 11), D.base().then(D.reader, () => D.area(D.bbox(pts, 35000), 9))]);
    const out = [];
    for (let i = 0; i < pts.length; i++) { out.push(D.horizonAt(pts[i], near, far)); if (i % 8 === 7) await new Promise((r) => setTimeout(r)); }
    out.partial = near.miss + (far.miss || 0) > 0;
    return out;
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
