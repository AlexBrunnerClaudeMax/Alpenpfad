/* Avatar, Teil 6: Gesichtsform aus dem Foto. Ein kleines Netz (data/gesicht.json) findet 468 Punkte im Gesicht. Danach werden die Köpfe
   aus js/figur.js so verformt, dass Kiefer, Nase, Mund und Augen wie im Foto liegen. Alles auf dem Gerät, nichts wird gesendet. */
(function () {
  'use strict';
  const AP = window.AP;
  const G = (AP.gesicht = { ready: false });
  let D = null, loading = null; const SZ = 192;
  G.load = () => (D ? Promise.resolve(true) : (loading = loading || fetch('./data/gesicht.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((j) => { G.unpack(j); return true; }).finally(() => { loading = null; })));
  const raw = (s) => { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < o.length; i++) o[i] = b.charCodeAt(i); return o; };
  const half = (h) => { const s = h & 32768 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e ? s * 2 ** (e - 15) * (1 + f / 1024) : s * 2 ** -14 * (f / 1024); };
  G.unpack = (j) => {
    const u = raw(j.w), f16 = ([o, n]) => Float32Array.from(new Uint16Array(u.buffer.slice(o, o + n)), half);
    for (const e of j.net) { if (e.b) e.b = f16(e.b); if (e.a) e.a = f16(e.a); if (e.w) { const [o, n, so] = e.w, q = new Int8Array(u.buffer, o, n), [kh, kw, ci, co] = e.k, C = e.o === 'c' ? co : ci, m = kh * kw * (e.o === 'c' ? ci : 1), s = new Float32Array(u.buffer.slice(so, so + C * 4)), w = new Float32Array(C * m); for (let c = 0; c < C; c++) for (let i = 0; i < m; i++) w[c * m + i] = q[c * m + i] * s[c]; e.w = w; } }
    D = { ...j, w: null }; G.ready = true; return D;
  };
  /* Das Netz rechnen. d: 192 x 192 x 3, Werte 0 bis 1. Zurück: { p: 468 x (x, y, z) in Bildpunkten, ok: Sicherheit 0 bis 1 } */
  G.run = (d) => {
    const T = [], left = D.net.map(() => 0); for (const e of D.net) { if (e.i !== undefined) left[e.i]++; if (e.j !== undefined) left[e.j]++; } left[D.mesh]++; left[D.flag]++;
    D.net.forEach((e, id) => {
      let r; const A = e.i !== undefined ? T[e.i] : null;
      if (e.o === 'in') r = { h: SZ, w: SZ, c: 3, d };
      else if (e.o === '+') { const B = T[e.j]; r = { ...A, d: new Float32Array(A.d.length) }; for (let i = 0; i < A.d.length; i++) r.d[i] = A.d[i] + B.d[i]; }
      else if (e.o === 'r') { const c = A.c; r = { ...A, d: new Float32Array(A.d.length) }; for (let i = 0; i < A.d.length; i++) { const x = A.d[i]; r.d[i] = x < 0 ? x * e.a[i % c] : x; } }
      else if (e.o === 'm') { const h = A.h >> 1, w = A.w >> 1, c = A.c; r = { h, w, c, d: new Float32Array(h * w * c) }; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < c; k++) { const q = ((y * 2) * A.w + x * 2) * c + k, s = A.w * c; r.d[(y * w + x) * c + k] = Math.max(A.d[q], A.d[q + c], A.d[q + s], A.d[q + s + c]); } }
      else if (e.o === 'p') { const c = A.c + e.n; r = { h: A.h, w: A.w, c, d: new Float32Array(A.h * A.w * c) }; for (let i = 0; i < A.h * A.w; i++) for (let k = 0; k < A.c; k++) r.d[i * c + k] = A.d[i * A.c + k]; }
      else {
        const [kh, kw, ci, co] = e.k, s = e.s, h = e.p ? Math.ceil(A.h / s) : Math.floor((A.h - kh) / s) + 1, w = e.p ? Math.ceil(A.w / s) : Math.floor((A.w - kw) / s) + 1, pt = e.p ? Math.max(0, (h - 1) * s + kh - A.h) >> 1 : 0, pl = e.p ? Math.max(0, (w - 1) * s + kw - A.w) >> 1 : 0, dw = e.o === 'd', c = dw ? ci : co, m = kh * kw * (dw ? 1 : ci), o = new Float32Array(h * w * c), W = e.w, a = A.d;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < c; k++) { let v = e.b ? e.b[k] : 0, q = k * m; if (!dw && kh === 1) { const z = (y * s * A.w + x * s) * ci; for (let i = 0; i < ci; i++) v += W[q + i] * a[z + i]; } else for (let j = 0; j < kh; j++) { const Y = y * s + j - pt; if (Y < 0 || Y >= A.h) { q += kw * (dw ? 1 : ci); continue; } for (let i = 0; i < kw; i++) { const X = x * s + i - pl; if (X < 0 || X >= A.w) { q += dw ? 1 : ci; continue; } const z = (Y * A.w + X) * ci; if (dw) v += W[q++] * a[z + k]; else for (let n = 0; n < ci; n++) v += W[q++] * a[z + n]; } } o[(y * w + x) * c + k] = e.a && v < 0 ? v * e.a[k] : v; }
        r = { h, w, c, d: o };
      }
      T[id] = r; for (const i of [e.i, e.j]) if (i !== undefined && --left[i] === 0) T[i] = null;
    });
    return { p: T[D.mesh].d, ok: 1 / (1 + Math.exp(-T[D.flag].d[0])) };
  };
  // Punkte in einem quadratischen Bild suchen, Ergebnis als Anteil der Breite
  G.find = (cv) => { const c = document.createElement('canvas'); c.width = c.height = SZ; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(cv, 0, 0, SZ, SZ); const q = x.getImageData(0, 0, SZ, SZ).data, d = new Float32Array(SZ * SZ * 3); for (let i = 0; i < SZ * SZ; i++) for (let k = 0; k < 3; k++) d[i * 3 + k] = q[i * 4 + k] / 255; const r = G.run(d); return { p: Float32Array.from(r.p, (v) => v / SZ), ok: r.ok }; };
  G.data = () => D;

  // ---------- Vom Foto auf den Kopf ----------
  const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109], ss = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const EYE = [[33, 133, 159, 145, 160, 158, 153, 144], [263, 362, 386, 374, 387, 385, 380, 373]];
  // Die drei Punkte für die Anzeige: Augen und Mitte vom Mund
  G.pins = (p) => { const m = (L) => [0, 1].map((k) => L.reduce((s, i) => s + p[i * 3 + k], 0) / L.length); return [m(EYE[0]), m(EYE[1]), m([13, 14, 61, 291])]; };
  // Beste Lage, Drehung und Grösse, damit a auf b liegt (Horn, mit Quaternion)
  const align = (a, b, n) => {
    const c = (q) => { const s = [0, 0, 0]; for (let i = 0; i < n * 3; i++) s[i % 3] += q[i] / n; return s; }, A = c(a), B = c(b), S = Array(9).fill(0); let va = 0, vb = 0; for (let i = 0; i < n; i++) { for (let x = 0; x < 3; x++) { va += (a[i * 3 + x] - A[x]) ** 2; vb += (b[i * 3 + x] - B[x]) ** 2; for (let y = 0; y < 3; y++) S[x * 3 + y] += (a[i * 3 + x] - A[x]) * (b[i * 3 + y] - B[y]); } }
    const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S, N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]], sh = Math.sqrt(va * vb) * 2; let q = [1, 0.01, 0.01, 0.01]; for (let k = 0; k < 400; k++) { const v = N.map((r, i) => r.reduce((s, x, j) => s + x * q[j], 0) + sh * q[i]), l = Math.hypot(...v); q = v.map((x) => x / l); }
    const [w, x, y, z] = q, R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)], k = Math.sqrt(vb / va); return { to: (p) => { const d = [p[0] - A[0], p[1] - A[1], p[2] - A[2]]; return [0, 1, 2].map((i) => B[i] + k * (R[i * 3] * d[0] + R[i * 3 + 1] * d[1] + R[i * 3 + 2] * d[2])); }, back: (p) => { const d = [p[0] - B[0], p[1] - B[1], p[2] - B[2]]; return [0, 1, 2].map((i) => A[i] + (R[i] * d[0] + R[i + 3] * d[1] + R[i + 6] * d[2]) / k); } };
  };
  const up = (p) => Float32Array.from(p, (v, i) => (i % 3 ? -v : v)); // Bild: y nach unten, z nach hinten. Figur: y nach oben, z nach vorne
  /* p: 468 Punkte im Foto (Anteil), fig: Daten aus js/figur.js, kopf: Nummer der Körperform.
     Zurück: { i: Körperpunkte, d: Verschiebung, ex: Verschiebung der Hilfspunkte, uv: pro Körperpunkt Stelle im Foto und Anteil } */
  G.fit = (p, fig, kopf, cv) => {
    // Haare, die im Foto über die Stirn hängen, gehören nicht auf die Haut: von den Brauen nach oben suchen, bis die Farbe wechselt
    let line = () => -1; if (cv) { const B = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300].map((j) => [p[j * 3], p[j * 3 + 1]]).sort((a, b) => a[0] - b[0]), x = cv.getContext('2d', { willReadFrequently: true }), W = cv.width, im = x.getImageData(0, 0, W, W).data, fh = p[152 * 3 + 1] - p[10 * 3 + 1], px = (u, v) => { const o = [0, 0, 0]; let n = 0; for (let a = -2; a <= 2; a++) for (let b = -1; b <= 1; b++) { const X = Math.round(u * W) + a, Y = Math.round(v * W) + b; if (X < 0 || Y < 0 || X >= W || Y >= W) continue; const q = (Y * W + X) * 4; for (let c = 0; c < 3; c++) o[c] += im[q + c]; n++; } return o.map((c) => c / (n || 1)); };
      const mid = px(p[151 * 3], p[9 * 3 + 1]), T = [], n = 41, x0 = B[0][0], x1 = B[9][0]; for (let i = 0; i < n; i++) { const u = x0 + ((x1 - x0) * i) / (n - 1); let j = 0; while (j < 8 && B[j + 1][0] < u) j++; const f = (u - B[j][0]) / (B[j + 1][0] - B[j][0] || 1), by = B[j][1] + (B[j + 1][1] - B[j][1]) * f - 0.035 * fh; let ref = px(u, by), y = by; const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (d(ref, mid) > 95) ref = mid; for (; y > p[10 * 3 + 1] - 0.05; y -= 0.004) { const c = px(u, y); if (d(c, ref) > 62 + 0.1 * mid[0]) break; ref = ref.map((v, k) => v * 0.94 + c[k] * 0.06); } T.push(y + 0.012); }
      for (let m = 0; m < 2; m++) { const q = [...T]; for (let i = 0; i < n; i++) T[i] = (Math.max(q[Math.max(0, i - 1)], q[i]) + Math.max(q[i], q[Math.min(n - 1, i + 1)])) / 2; } line = (u) => { const f = Math.max(0, Math.min(n - 1.001, ((u - x0) / (x1 - x0)) * (n - 1))), i = Math.floor(f); return T[i] + (T[i + 1] - T[i]) * (f - i); }; }
    const K = D.kopf[kopf >= 3 ? 1 : 0], P = fig.shape[kopf], X = fig.ex[kopf], n = 468, Q = new Float32Array(n * 3); for (let j = 0; j < n; j++) { const [a, b, c, u, v] = K.at[j], w = 1 - u - v; for (let k = 0; k < 3; k++) Q[j * 3 + k] = P[a * 3 + k] * w + P[b * 3 + k] * u + P[c * 3 + k] * v; }
    const L0 = up(K.p), L1 = up(p), T0 = align(L0, Q, n), M = new Float32Array(n * 3); for (let j = 0; j < n; j++) M.set(T0.to(L0.subarray(j * 3, j * 3 + 3)), j * 3); const T1 = align(L1, M, n), dl = new Float32Array(n * 3), re = new Float32Array(n * 2);
    for (let j = 0; j < n; j++) { const q = T1.to(L1.subarray(j * 3, j * 3 + 3)); for (let k = 0; k < 3; k++) dl[j * 3 + k] = Math.max(-0.022, Math.min(0.022, (q[k] - M[j * 3 + k]) * (k === 2 ? 0.7 : 1))); const b = T1.back([0, 1, 2].map((k) => Q[j * 3 + k] + dl[j * 3 + k])); re[j * 2] = L1[j * 3] - b[0]; re[j * 2 + 1] = L1[j * 3 + 1] - b[1]; }
    const mix = (x, y, z) => { let s = 0, m = 9; const o = [0, 0, 0, 0, 0]; for (let j = 0; j < n; j++) { const e = (x - Q[j * 3]) ** 2 + (y - Q[j * 3 + 1]) ** 2 + (z - Q[j * 3 + 2]) ** 2, w = 1 / (e + 6e-6) ** 2; if (e < m) m = e; s += w; o[0] += w * dl[j * 3]; o[1] += w * dl[j * 3 + 1]; o[2] += w * dl[j * 3 + 2]; o[3] += w * re[j * 2]; o[4] += w * re[j * 2 + 1]; } return [o.map((v) => v / s), Math.sqrt(m)]; };
    const poly = OVAL.map((j) => [p[j * 3], p[j * 3 + 1]]), fh = Math.hypot(poly[0][0] - poly[18][0], poly[0][1] - poly[18][1]), inside = (x, y) => { let c = false, m = 9; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; const e = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((x - a[0]) * e[0] + (y - a[1]) * e[1]) / (e[0] ** 2 + e[1] ** 2))); m = Math.min(m, Math.hypot(a[0] + e[0] * t - x, a[1] + e[1] * t - y)); } return c ? m : -m; };
    const I = [], d = [], uv = new Float32Array(fig.nb * 3); for (let v = 0; v < fig.nb; v++) { if (fig.part[v * 6 + 4] < 0.02) continue; const q = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], [o, m] = mix(...q), f = 1 - ss(m, 0.012, 0.085); if (f <= 0) continue; I.push(v); d.push(o[0] * f, o[1] * f, o[2] * f); const b = T1.back(q.map((x, k) => x + o[k] * f)), x = b[0] + o[3] * f, y = -(b[1] + o[4] * f); uv[v * 3] = x; uv[v * 3 + 1] = y; uv[v * 3 + 2] = q[2] > K.z ? ss(inside(x, y) / fh, 0.0, 0.085) * ss(y - line(x), 0, 0.035) * (1 - ss(m, 0.014, 0.03)) : 0; }
    const ex = new Float32Array(X.length); for (let v = 0; v < X.length; v += 3) { const [o, m] = mix(X[v], X[v + 1], X[v + 2]), f = 1 - ss(m, 0.03, 0.1); for (let k = 0; k < 3; k++) ex[v + k] = o[k] * f; }
    return { i: I, d, ex, uv };
  };
  // Hautfarbe an Wangen und Stirn, Irisfarbe rund um die Mitte der Augen
  G.colors = (cv, p) => { const x = cv.getContext('2d', { willReadFrequently: true }), W = cv.width, med = (L) => [0, 1, 2].map((k) => L.map((q) => q[k]).sort((a, b) => a - b)[L.length >> 1]), lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], at = (u, v, r) => { const q = x.getImageData(Math.round(u * W - r), Math.round(v * W - r), 2 * r + 1, 2 * r + 1).data, o = []; for (let i = 0; i < q.length; i += 4) o.push([q[i], q[i + 1], q[i + 2]]); return o; }; let s = []; for (const j of [50, 280, 205, 425, 101, 330, 118, 347, 151]) s.push(...at(p[j * 3], p[j * 3 + 1], 4)); s.sort((a, b) => lum(a) - lum(b)); s = s.slice(s.length * 0.25 | 0, s.length * 0.9 | 0); const e = []; for (const E of EYE) { const c = [0, 1].map((k) => E.reduce((m, i) => m + p[i * 3 + k], 0) / E.length), r = Math.abs(p[E[0] * 3] - p[E[1] * 3]) * 0.16; for (let i = 0; i < 16; i++) { const w = (i / 16) * 2 * Math.PI; if (Math.abs(Math.sin(w)) < 0.75) e.push(...at(c[0] + r * 0.8 * Math.cos(w), c[1] + r * 0.6 * Math.sin(w), 1)); } } const hx = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase(); return { skin: hx(med(s)), eye: hx(med(e)) }; };
})();
