/* AlpenPfad: Nebel- und Schneekacheln im Hintergrund rechnen (Web Worker), damit die Karte flüssig bleibt */
'use strict';
const tLon = (x, z) => (x / 2 ** z) * 360 - 180;
const tLat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return (180 / Math.PI) * Math.atan(Math.sinh(n)); };
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const regionW = (lat, lon) => {
  const west = smooth(5.82, 6.28, lon);
  const east = smooth(10.58, 10.05, lon);
  const north = smooth(47.88, 47.46, lat);
  const crest = 46.18 + smooth(7.2, 9.8, lon) * 0.42;
  const south = smooth(crest - 0.24, crest + 0.22, lat);
  return west * east * north * south;
};
const demCache = new Map();
function dem(z, x, y) {
  const k = z + '/' + x + '/' + y;
  if (demCache.has(k)) { const v = demCache.get(k); demCache.delete(k); demCache.set(k, v); return v; }
  const p = (async () => {
    const r = await fetch(`https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`, { mode: 'cors' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = new OffscreenCanvas(bmp.width, bmp.height), cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0);
    const d = cx.getImageData(0, 0, bmp.width, bmp.height).data, w = bmp.width;
    // Höhen einmal entpacken (spart pro Kachel viel Rechenzeit)
    const e = new Float32Array(w * w);
    for (let i = 0; i < w * w; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    return { e, w };
  })();
  p.catch(() => demCache.delete(k));
  demCache.set(k, p);
  if (demCache.size > 30) demCache.delete(demCache.keys().next().value);
  return p;
}
let grid = null;
const G = { w: 5.8, e: 10.6, s: 45.75, n: 47.9, d: 0.05 };
const lineAt = (lat, lon) => {
  const { g, nx, ny } = grid;
  const fx = Math.max(0, Math.min(nx - 1.001, (lon - G.w) / G.d)), fy = Math.max(0, Math.min(ny - 1.001, (G.n - lat) / G.d));
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
  const a = g[j * nx + i] * (1 - tx) + g[j * nx + i + 1] * tx, b = g[(j + 1) * nx + i] * (1 - tx) + g[(j + 1) * nx + i + 1] * tx;
  return a * (1 - ty) + b * ty;
};
async function base(z, x, y) {
  const zz = Math.min(z, 12), k = 2 ** (z - zz), bx = Math.floor(x / k), by = Math.floor(y / k);
  const { e, w } = await dem(zz, bx, by);
  const sub = w / k;
  return { e, w, sub, ox0: (x - bx * k) * sub, oy0: (y - by * k) * sub, zz };
}
async function fog(z, x, y, top, S) {
  const { e, w, sub, ox0, oy0 } = await base(z, x, y);
  const img = new ImageData(S, S), D = img.data;
  const size = 40075016.7 / 2 ** z, pxM = size / S;
  // feines Muster nur, wenn ein Pixel klein genug ist (sonst entsteht ein grobes Punktmuster)
  const na = smooth(900, 150, pxM), nb = smooth(300, 60, pxM);
  const lats = new Float32Array(S); for (let py = 0; py < S; py++) lats[py] = tLat(y + (py + 0.5) / S, z);
  for (let py = 0; py < S; py++) {
    const lat = lats[py], fy = Math.min(w - 1.001, Math.max(0, oy0 + ((py + 0.5) / S) * sub - 0.5)), sy = Math.floor(fy), ty = fy - sy, sy1 = Math.min(w - 1, sy + 1);
    for (let px = 0; px < S; px++) {
      const lon = tLon(x + (px + 0.5) / S, z);
      const rw = regionW(lat, lon);
      if (rw <= 0) continue;
      // Höhe weich (bilinear) statt blockig aus der Höhenkachel
      const fx = Math.min(w - 1.001, Math.max(0, ox0 + ((px + 0.5) / S) * sub - 0.5)), sx = Math.floor(fx), tx = fx - sx, sx1 = Math.min(w - 1, sx + 1);
      const h = (e[sy * w + sx] * (1 - tx) + e[sy * w + sx1] * tx) * (1 - ty) + (e[sy1 * w + sx] * (1 - tx) + e[sy1 * w + sx1] * tx) * ty;
      const wx = (x + px / S) * size, wy = (y + py / S) * size;
      const n = 0.5 + na * 0.25 * Math.sin(wx * 0.00071 + wy * 0.00043) * Math.cos(wy * 0.00057 - wx * 0.00019) + nb * 0.12 * Math.sin(wx * 0.0021 - wy * 0.0016 + 1.3);
      const edge = top + (n - 0.5) * 80;
      const a = smooth(edge + 35, edge - 130, h) * rw;
      if (a <= 0.01) continue;
      const o = (py * S + px) * 4, depth = Math.min(1, Math.max(0, (edge - h) / 320));
      const c = 248 - depth * 18 + (n - 0.5) * 10;
      // Nach realer Nebeldicke: am Rand leicht durchscheinend, im tiefen Nebelmeer komplett blickdicht (255)!
      const thick = depth > 0.45 ? 255 : Math.round(165 + depth * 200);
      D[o] = c; D[o + 1] = c + 2; D[o + 2] = c + 5; D[o + 3] = Math.min(255, Math.round(a * thick));
    }
  }
  return img;
}
// Schneehöhe (cm) aus Grundwert d0 + Höhe: d = d0 + GR * h, eingefärbt wie die Messpunkte
const GR = 0.08;
const RAMP = [[0, 219, 234, 254, 0], [4, 219, 234, 254, 0.42], [30, 165, 205, 252, 0.52], [60, 96, 165, 250, 0.58], [100, 59, 130, 246, 0.62], [160, 109, 64, 230, 0.64], [260, 76, 29, 149, 0.68]];
function ramp(d) {
  if (d >= RAMP[RAMP.length - 1][0]) return RAMP[RAMP.length - 1];
  for (let i = 1; i < RAMP.length; i++) if (d < RAMP[i][0]) {
    const a = RAMP[i - 1], b = RAMP[i], t = (d - a[0]) / (b[0] - a[0]);
    return [d, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t];
  }
  return RAMP[0];
}
async function snow(z, x, y, S) {
  const { e, w, sub, ox0, oy0, zz } = await base(z, x, y);
  const img = new ImageData(S, S), D = img.data;
  const latC = tLat(y + 0.5, z), pxM = (40075016.7 * Math.cos((latC * Math.PI) / 180)) / (2 ** zz * w);
  const E = (sx, sy) => e[Math.max(0, Math.min(w - 1, sy)) * w + Math.max(0, Math.min(w - 1, sx))];
  const st = Math.max(1, Math.round(sub / S * 2));
  const N = 9, lg = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) lg[j * N + i] = lineAt(tLat(y + j / (N - 1), z), tLon(x + i / (N - 1), z));
  for (let py = 0; py < S; py++) {
    const v = py / S, fy = v * (N - 1), j0 = Math.min(N - 2, Math.floor(fy)), ty = fy - j0, sy = Math.floor(oy0 + v * sub);
    for (let px = 0; px < S; px++) {
      const u = px / S, fx = u * (N - 1), i0 = Math.min(N - 2, Math.floor(fx)), tx = fx - i0;
      const d0 = (lg[j0 * N + i0] * (1 - tx) + lg[j0 * N + i0 + 1] * tx) * (1 - ty) + (lg[(j0 + 1) * N + i0] * (1 - tx) + lg[(j0 + 1) * N + i0 + 1] * tx) * ty;
      const sx = Math.floor(ox0 + u * sub), h = E(sx, sy);
      if (h < 0 || d0 + GR * h < -10) continue;
      const dzdx = (E(sx + st, sy) - E(sx - st, sy)) / (2 * st * pxM), dzdy = (E(sx, sy - st) - E(sx, sy + st)) / (2 * st * pxM);
      const slope = Math.hypot(dzdx, dzdy), north = -dzdy / (slope + 1e-6);
      const d = Math.min(400, d0 + GR * h + north * Math.min(1, slope * 3) * 8);
      if (d < 1) continue;
      const c = ramp(d), rock = 1 - smooth(0.8, 1.3, slope);
      const a = c[4] * rock;
      if (a <= 0.02) continue;
      const inv = 1 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1), light = 0.78 + 0.32 * Math.min(1, Math.max(0, (-dzdx * 0.45 + dzdy * 0.55 + 0.7) * inv));
      const o = (py * S + px) * 4;
      D[o] = Math.min(255, c[1] * light); D[o + 1] = Math.min(255, c[2] * light); D[o + 2] = Math.min(255, c[3] * light); D[o + 3] = Math.round(a * 255);
    }
  }
  return img;
}
const canvas = {};
async function encode(img) {
  const S = img.width; const c = canvas[S] ||= new OffscreenCanvas(S, S);
  c.getContext('2d').putImageData(img, 0, 0);
  return (await c.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
self.onmessage = async (ev) => {
  const m = ev.data;
  if (m.grid) { grid = m.grid; return; }
  try {
    const img = m.kind === 'fog' ? await fog(m.z, m.x, m.y, m.top, m.S) : await snow(m.z, m.x, m.y, m.S);
    const buf = await encode(img);
    self.postMessage({ id: m.id, buf }, [buf]);
  } catch (e) { self.postMessage({ id: m.id, err: String(e) }); }
};
