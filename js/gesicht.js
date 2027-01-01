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
    for (const e of [...j.net, ...(j.such?.net || [])]) { if (e.b) e.b = f16(e.b); if (e.a) e.a = f16(e.a); if (e.w) { const [o, n, so] = e.w, q = new Int8Array(u.buffer, o, n), [kh, kw, ci, co] = e.k, C = e.o === 'c' ? co : ci, m = kh * kw * (e.o === 'c' ? ci : 1), s = new Float32Array(u.buffer.slice(so, so + C * 4)), w = new Float32Array(C * m); for (let c = 0; c < C; c++) for (let i = 0; i < m; i++) w[c * m + i] = q[c * m + i] * s[c]; e.w = w; } }
    D = { ...j, w: null }; G.ready = true; return D;
  };
  /* Ein Netz rechnen. N: Schritte, d: S x S x 3, aus: gewünschte Schritte. Zurück: ihre Werte */
  const rechne = (N, d, S, aus) => {
    const T = [], left = N.map(() => 0); for (const e of N) { if (e.i !== undefined) left[e.i]++; if (e.j !== undefined) left[e.j]++; } for (const i of aus) left[i]++;
    N.forEach((e, id) => {
      let r; const A = e.i !== undefined ? T[e.i] : null, n = A ? A.d.length : 0, a = A?.d;
      if (e.o === 'in') r = { h: S, w: S, c: 3, d };
      else if (e.o === '+') { const b = T[e.j].d, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] + b[i]; r = { ...A, d: o }; }
      else if (e.o === 'r') { const c = A.c, al = e.a, o = new Float32Array(n); for (let i = 0; i < n; i += c) for (let k = 0; k < c; k++) { const x = a[i + k]; o[i + k] = x < 0 ? x * al[k] : x; } r = { ...A, d: o }; }
      else if (e.o === 'z') { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] > 0 ? a[i] : 0; r = { ...A, d: o }; }
      else if (e.o === 'm') { const h = A.h >> 1, w = A.w >> 1, c = A.c; r = { h, w, c, d: new Float32Array(h * w * c) }; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < c; k++) { const q = ((y * 2) * A.w + x * 2) * c + k, s = A.w * c; r.d[(y * w + x) * c + k] = Math.max(a[q], a[q + c], a[q + s], a[q + s + c]); } }
      else if (e.o === 'p') { const c = A.c + e.n; r = { h: A.h, w: A.w, c, d: new Float32Array(A.h * A.w * c) }; for (let i = 0; i < A.h * A.w; i++) for (let k = 0; k < A.c; k++) r.d[i * c + k] = a[i * A.c + k]; }
      else {
        const [kh, kw, ci, co] = e.k, s = e.s, AW = A.w, AH = A.h, h = e.p ? Math.ceil(AH / s) : Math.floor((AH - kh) / s) + 1, w = e.p ? Math.ceil(AW / s) : Math.floor((AW - kw) / s) + 1, pt = e.p ? Math.max(0, (h - 1) * s + kh - AH) >> 1 : 0, pl = e.p ? Math.max(0, (w - 1) * s + kw - AW) >> 1 : 0, dw = e.o === 'd', c = dw ? ci : co, o = new Float32Array(h * w * c), W = e.w, B = e.b;
        if (dw) { // Kanal für Kanal: die Gewichte liegen pro Kanal hintereinander
          const m = kh * kw; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y * w + x) * c; for (let j = 0; j < kh; j++) { const Y = y * s + j - pt; if (Y < 0 || Y >= AH) continue; for (let i = 0; i < kw; i++) { const X = x * s + i - pl; if (X < 0 || X >= AW) continue; const z = (Y * AW + X) * c; for (let k = 0, g = j * kw + i; k < c; k++, g += m) o[q + k] += W[g] * a[z + k]; } } }
        } else if (kh === 1 && kw === 1) {
          const c4 = ci & ~3; for (let y = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++) { const z = (y * s * AW + x * s) * ci; for (let k = 0, g = 0; k < co; k++, g += ci) { let v0 = 0, v1 = 0, v2 = 0, v3 = 0, i = 0; for (; i < c4; i += 4) { v0 += W[g + i] * a[z + i]; v1 += W[g + i + 1] * a[z + i + 1]; v2 += W[g + i + 2] * a[z + i + 2]; v3 += W[g + i + 3] * a[z + i + 3]; } for (; i < ci; i++) v0 += W[g + i] * a[z + i]; o[q++] = v0 + v1 + v2 + v3; } }
        } else { const row = kw * ci, m = kh * row; for (let y = 0, O = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = x * s - pl, i0 = X < 0 ? -X * ci : 0, i1 = X + kw > AW ? (AW - X) * ci : row; for (let k = 0; k < co; k++) { let v = 0; for (let j = 0; j < kh; j++) { const Y = y * s + j - pt; if (Y < 0 || Y >= AH) continue; const g = k * m + j * row, z = (Y * AW + X) * ci; for (let i = i0; i < i1; i++) v += W[g + i] * a[z + i]; } o[O++] = v; } } }
        const al = e.a, z = e.z; for (let i = 0; i < o.length; i += c) for (let k = 0; k < c; k++) { let v = o[i + k] + (B ? B[k] : 0); if (v < 0) v = z ? 0 : al ? v * al[k] : v; o[i + k] = v; }
        r = { h, w, c, d: o };
      }
      T[id] = r; for (const i of [e.i, e.j]) if (i !== undefined && --left[i] === 0) T[i] = null;
    });
    return aus.map((i) => T[i].d);
  };
  // d: 192 x 192 x 3, Werte 0 bis 1. Zurück: { p: 468 x (x, y, z) in Bildpunkten, ok: Sicherheit 0 bis 1 }
  G.run = (d) => { const [p, f] = rechne(D.net, d, SZ, [D.mesh, D.flag]); return { p, ok: 1 / (1 + Math.exp(-f[0])) }; };
  const bild = (cv, S, x0, y0, w, h, von, bis) => { const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(cv, x0, y0, w, h, 0, 0, S, S); const q = x.getImageData(0, 0, S, S).data, d = new Float32Array(S * S * 3); for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) d[i * 3 + k] = von + (q[i * 4 + k] / 255) * (bis - von); return d; };
  const anker = (() => { const o = []; for (const [n, k] of [[16, 2], [8, 6]]) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let i = 0; i < k; i++) o.push([(x + 0.5) / n, (y + 0.5) / n]); return o; })();
  // Gesichter in einem Ausschnitt: [{ s: Sicherheit, w: Breite, pins: [Auge, Auge, Mund] }] in Bildpunkten von cv
  const blick = (cv, x0, y0, S) => { const [a, b, c, e] = rechne(D.such.net, bild(cv, 256, x0, y0, S, S, -1, 1), 256, D.such.aus), out = []; for (let i = 0; i < 896; i++) { const g = i < 512, v = g ? a[i] : c[i - 512]; if (v < 0) continue; const R = g ? b : e, q = (g ? i : i - 512) * 16, [ax, ay] = anker[i], pt = (k) => [x0 + (R[q + k] / 256 + ax) * S, y0 + (R[q + k + 1] / 256 + ay) * S]; out.push({ s: 1 / (1 + Math.exp(-v)), w: (R[q + 2] / 256) * S, m: pt(0), pins: [pt(4), pt(6), pt(10)] }); } return out; };
  /* Gesicht irgendwo im Bild suchen, auch klein oder gedreht. live: nur ein schneller Blick auf das ganze Bild.
     Zurück: { pins: drei Punkte als Anteil, w: Breite als Anteil, n: Anzahl Gesichter, s } oder null */
  G.seek = (cv, live) => {
    const W = cv.width, H = cv.height, M = Math.max(W, H), L = blick(cv, (W - M) / 2, (H - M) / 2, M); let min = 0.5;
    if (!L.some((q) => q.s > 0.6) && !live) { const S = Math.min(W, H), bis = performance.now() + 2500, teil = (k) => { const s = S * k, nx = Math.max(1, Math.ceil(W / s * 1.35)), ny = Math.max(1, Math.ceil(H / s * 1.35)); for (let y = 0; y < ny; y++) for (let x = 0; x < nx && performance.now() < bis; x++) L.push(...blick(cv, nx > 1 ? ((W - s) * x) / (nx - 1) : (W - s) / 2, ny > 1 ? ((H - s) * y) / (ny - 1) : (H - s) / 2, s)); }; teil(1); if (!L.some((q) => q.s > 0.6)) teil(0.5); }
    L.sort((a, b) => b.s * Math.sqrt(b.w) - a.s * Math.sqrt(a.w)); const ok = []; for (const q of L) if (q.s > min && !ok.some((o) => Math.hypot(o.m[0] - q.m[0], o.m[1] - q.m[1]) < o.w * 0.6)) ok.push(q); const R = ok.map((q) => ({ pins: q.pins.map(([x, y]) => [x / W, y / H]), w: q.w / W, n: ok.length, s: q.s }));
    return R[0] ? { ...R[0], all: R.slice(0, 4) } : null;
  };
  // Punkte in einem quadratischen Bild suchen, Ergebnis als Anteil der Breite
  G.find = (cv) => { const r = G.run(bild(cv, SZ, 0, 0, cv.width, cv.height, 0, 1)); return { p: Float32Array.from(r.p, (v) => v / SZ), ok: r.ok }; };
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
    const S = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) S[i] = Q[i] + dl[i];
    return { i: I, d, ex, uv, S };
  };
  // Kopfdrehung in Grad, links und rechts: aus der Tiefe der beiden Wangen. Das Netz gibt die Tiefe etwa halb so gross an
  G.yaw = (p) => (Math.atan2(2 * (p[234 * 3 + 2] - p[454 * 3 + 2]), p[454 * 3] - p[234 * 3]) * 180) / Math.PI;
  G.pitch = (p) => (Math.atan2(p[10 * 3 + 2] - p[152 * 3 + 2], p[152 * 3 + 1] - p[10 * 3 + 1]) * 180) / Math.PI;
  /* Haut für den Kopf malen: Foto von vorne, dazu wenn vorhanden von beiden Seiten. Das Licht im Foto wird ausgeglichen.
     f: Ergebnis von G.fit, V: [{ cv, p }], das erste von vorne. Zurück: { cv: Bild in den Hautkoordinaten, bb, am: Anteil pro Körperpunkt } */
  G.paint = (f, V, fig, kopf, tone) => {
    const Z = 1024, n = 468, nb = fig.nb, P = Float32Array.from(fig.shape[kopf]), nr = new Float32Array(nb * 3), on = new Uint8Array(nb), pt = (A, v) => [A[v * 3], A[v * 3 + 1], A[v * 3 + 2]], T = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16));
    f.i.forEach((v, i) => { for (let k = 0; k < 3; k++) P[v * 3 + k] += f.d[i * 3 + k]; on[v] = 1; });
    const wt = fig.wt; for (let i = 0; i < wt.length; i += 3) { const [a, b, c] = [wt[i], wt[i + 1], wt[i + 2]]; if (!on[a] && !on[b] && !on[c]) continue; const A = pt(P, a), B = pt(P, b), C = pt(P, c), u = B.map((x, k) => x - A[k]), w = C.map((x, k) => x - A[k]), q = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) nr[v * 3 + k] += q[k]; }
    // Jede Ansicht: Stelle im Foto und Anteil für jeden Punkt am Kopf
    const am = new Float32Array(nb), L = V.map((w, vi) => {
      const W = w.cv.width, im = w.cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, W).data, uv = new Float32Array(nb * 3);
      if (!vi) for (const v of f.i) { uv[v * 3] = f.uv[v * 3]; uv[v * 3 + 1] = f.uv[v * 3 + 1]; uv[v * 3 + 2] = f.uv[v * 3 + 2]; }
      else { const l = up(w.p), t1 = align(l, f.S, n), re = new Float32Array(n * 2); for (let j = 0; j < n; j++) { const b = t1.back(pt(f.S, j)); re[j * 2] = l[j * 3] - b[0]; re[j * 2 + 1] = l[j * 3 + 1] - b[1]; }
        for (const v of f.i) { const q = pt(P, v), b = t1.back(q); let s = 0, a = 0, c = 0, m = 9; for (let j = 0; j < n; j++) { const e = (q[0] - f.S[j * 3]) ** 2 + (q[1] - f.S[j * 3 + 1]) ** 2 + (q[2] - f.S[j * 3 + 2]) ** 2, g = 1 / (e + 2e-5) ** 2; if (e < m) m = e; s += g; a += g * re[j * 2]; c += g * re[j * 2 + 1]; } m = Math.sqrt(m); const k = 1 - ss(m, 0.01, 0.05), o = t1.back([q[0] + nr[v * 3], q[1] + nr[v * 3 + 1], q[2] + nr[v * 3 + 2]]), N = [0, 1, 2].map((i) => o[i] - b[i]), ln = Math.hypot(...N) || 1;
          uv[v * 3] = b[0] + (a / s) * k; uv[v * 3 + 1] = -(b[1] + (c / s) * k); uv[v * 3 + 2] = ss(N[2] / ln, 0.25, 0.75) * (1 - ss(m, 0.018, 0.045)); } }
      // grob verwischt: wie hell ist welcher Teil des Gesichts
      const S = 20, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(w.cv, 0, 0, S, S); const g = x.getImageData(0, 0, S, S).data, low = new Float32Array(S * S); for (let i = 0; i < S * S; i++) low[i] = 0.3 * g[i * 4] + 0.59 * g[i * 4 + 1] + 0.11 * g[i * 4 + 2];
      return { W, im, uv, low, S, side: vi > 0, gain: [1, 1, 1] };
    });
    const bil = (a, W, u, v, k, C) => { const x = Math.max(0, Math.min(W - 1.001, u * W - 0.5)), y = Math.max(0, Math.min(W - 1.001, v * W - 0.5)), i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j, o = (j * W + i) * C + k; return (a[o] * (1 - s) + a[o + C] * s) * (1 - t) + (a[o + W * C] * (1 - s) + a[o + W * C + C] * s) * t; }, tl = 0.3 * T[0] + 0.59 * T[1] + 0.11 * T[2];
    // Seitenfotos in Helligkeit und Farbe an das vordere angleichen
    for (const q of L.slice(1)) { const s = [[0, 0], [0, 0], [0, 0]]; for (const v of f.i) { const a = L[0].uv[v * 3 + 2], b = q.uv[v * 3 + 2]; if (a < 0.5 || b < 0.5) continue; for (let k = 0; k < 3; k++) { s[k][0] += bil(L[0].im, L[0].W, L[0].uv[v * 3], L[0].uv[v * 3 + 1], k, 4); s[k][1] += bil(q.im, q.W, q.uv[v * 3], q.uv[v * 3 + 1], k, 4); } } q.gain = s.map(([a, b]) => (b > 1 ? Math.max(0.5, Math.min(2, a / b)) : 1)); }
    for (const v of f.i) am[v] = Math.min(1, L.reduce((s, q) => s + q.uv[v * 3 + 2], 0));
    // weicher Übergang zur übrigen Haut: den Anteil über die Nachbarpunkte verteilen
    for (let r = 0; r < 7; r++) { const s = new Float32Array(nb), c = new Uint16Array(nb); for (let i = 0; i < wt.length; i += 3) { const A = am[wt[i]], B = am[wt[i + 1]], C = am[wt[i + 2]]; if (!(A + B + C)) continue; s[wt[i]] += B + C; s[wt[i + 1]] += A + C; s[wt[i + 2]] += A + B; c[wt[i]] += 2; c[wt[i + 1]] += 2; c[wt[i + 2]] += 2; } for (let v = 0; v < nb; v++) if (c[v]) am[v] = Math.max(am[v], s[v] / c[v]); }
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; fig.rv.forEach((v, i) => { if (!am[v]) return; const x = fig.uv[i * 2], y = fig.uv[i * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }); const bb = [x0 - 0.004, y0 - 0.004, x1 - x0 + 0.008, y1 - y0 + 0.008];
    const out = document.createElement('canvas'); out.width = out.height = Z; const ox = out.getContext('2d'), I = ox.createImageData(Z, Z), O = I.data; for (let i = 0; i < Z * Z; i++) { for (let k = 0; k < 3; k++) O[i * 4 + k] = T[k]; O[i * 4 + 3] = 255; }
    const tri = fig.tri, px = (r) => [((fig.uv[r * 2] - bb[0]) / bb[2]) * Z, ((fig.uv[r * 2 + 1] - bb[1]) / bb[3]) * Z];
    for (let i = 0; i < tri.length; i += 3) {
      const R = [tri[i], tri[i + 1], tri[i + 2]], v = R.map((r) => fig.rv[r]); if (!am[v[0]] && !am[v[1]] && !am[v[2]]) continue; const [A, B, C] = R.map(px), det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); if (Math.abs(det) < 1e-6) continue;
      const X0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]) - 1)), X1 = Math.min(Z - 1, Math.ceil(Math.max(A[0], B[0], C[0]) + 1)), Y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]) - 1)), Y1 = Math.min(Z - 1, Math.ceil(Math.max(A[1], B[1], C[1]) + 1)); if (X1 - X0 > 300 || Y1 - Y0 > 300) continue; const U = L.map((q) => v.map((w) => [q.uv[w * 3], q.uv[w * 3 + 1], q.uv[w * 3 + 2]])), e = 1.2 / Math.sqrt(Math.abs(det));
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
        const b = ((x + 0.5 - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y + 0.5 - A[1])) / det, c = ((B[0] - A[0]) * (y + 0.5 - A[1]) - (x + 0.5 - A[0]) * (B[1] - A[1])) / det, a = 1 - b - c; if (a < -e || b < -e || c < -e) continue;
        let s = 0, r0 = 0, g0 = 0, b0 = 0; for (let j = 0; j < L.length; j++) { const q = L[j], [p0, p1, p2] = U[j]; let w = p0[2] * a + p1[2] * b + p2[2] * c; if (w <= 0.002) continue; const u = p0[0] * a + p1[0] * b + p2[0] * c, h = p0[1] * a + p1[1] * b + p2[1] * c, l = 1 / (1 + 0.6 * (Math.max(0.62, Math.min(1.4, bil(q.low, q.S, u, h, 0, 1) / tl * (0.3 * q.gain[0] + 0.59 * q.gain[1] + 0.11 * q.gain[2]))) - 1)); let cr = bil(q.im, q.W, u, h, 0, 4) * q.gain[0] * l, cg = bil(q.im, q.W, u, h, 1, 4) * q.gain[1] * l, cb = bil(q.im, q.W, u, h, 2, 4) * q.gain[2] * l;
          if (q.side) { w *= 1 - ss(Math.hypot(cr - T[0], cg - T[1], cb - T[2]), 70, 120); w *= 1 - 0.92 * ss(L[0].uv[v[0] * 3 + 2], 0.35, 0.95); } s += w; r0 += w * cr; g0 += w * cg; b0 += w * cb; }
        if (s < 0.002) continue; const k = Math.min(1, s), o = (y * Z + x) * 4; O[o] = T[0] + (r0 / s - T[0]) * k; O[o + 1] = T[1] + (g0 / s - T[1]) * k; O[o + 2] = T[2] + (b0 / s - T[2]) * k;
      }
    }
    ox.putImageData(I, 0, 0); return { cv: out, bb, am };
  };
  /* Haare im Foto: Farbe und grob die Länge. len: 'lang', 'kurz', 'ohne' oder null, wenn man es nicht sicher sieht */
  G.hair = (cv, p) => {
    const W = cv.width, H = cv.height, d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, at = (i) => [p[i * 3] * W, p[i * 3 + 1] * W], T = at(10), B = at(152), fh = Math.hypot(T[0] - B[0], T[1] - B[1]), u = [(T[0] - B[0]) / fh, (T[1] - B[1]) / fh], r = [-u[1], u[0]], fw = Math.hypot(at(234)[0] - at(454)[0], at(234)[1] - at(454)[1]);
    const get = (O, a0, a1, b0, b1) => { const o = []; for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) { const a = (a0 + ((a1 - a0) * i) / 8) * fw, b = (b0 + ((b1 - b0) * j) / 8) * fh, x = Math.round(O[0] + r[0] * a + u[0] * b), y = Math.round(O[1] + r[1] * a + u[1] * b); if (x < 0 || y < 0 || x >= W || y >= H) continue; const k = (y * W + x) * 4; o.push([d[k], d[k + 1], d[k + 2]]); } return o; }, med = (L) => [0, 1, 2].map((k) => L.map((q) => q[k]).sort((a, b) => a - b)[L.length >> 1]), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), part = (L, c, e) => (L.length ? L.filter((q) => dist(q, c) < e).length / L.length : 0);
    const skin = med([...get(at(50), -0.05, 0.05, -0.04, 0.04), ...get(at(280), -0.05, 0.05, -0.04, 0.04), ...get(at(151), -0.1, 0.1, -0.02, 0.02)]), top = get(T, -0.24, 0.24, 0.07, 0.2), bg = [...get([W * 0.06, H * 0.08], -0.05, 0.05, -0.05, 0.05), ...get([W * 0.94, H * 0.08], -0.05, 0.05, -0.05, 0.05)]; if (top.length < 30) return { c: null, len: null };
    const hx = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase(); if (part(top, skin, 48) > 0.7) return { c: null, len: 'ohne' }; const c = med(top.filter((q) => dist(q, skin) > 40)), low = [...get(B, -0.66, -0.44, -0.3, 0.1), ...get(B, 0.44, 0.66, -0.3, 0.1)], sure = bg.length < 20 || dist(med(bg), c) > 45;
    return { c: hx(c), len: !sure || low.length < 60 ? null : part(low, c, 52) > 0.42 ? 'lang' : 'kurz' };
  };
  // Hautfarbe an Wangen und Stirn, Irisfarbe rund um die Mitte der Augen
  G.colors = (cv, p) => { const x = cv.getContext('2d', { willReadFrequently: true }), W = cv.width, med = (L) => [0, 1, 2].map((k) => L.map((q) => q[k]).sort((a, b) => a - b)[L.length >> 1]), lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], at = (u, v, r) => { const q = x.getImageData(Math.round(u * W - r), Math.round(v * W - r), 2 * r + 1, 2 * r + 1).data, o = []; for (let i = 0; i < q.length; i += 4) o.push([q[i], q[i + 1], q[i + 2]]); return o; }; let s = []; for (const j of [50, 280, 205, 425, 101, 330, 118, 347, 151]) s.push(...at(p[j * 3], p[j * 3 + 1], 4)); s.sort((a, b) => lum(a) - lum(b)); s = s.slice(s.length * 0.25 | 0, s.length * 0.9 | 0); const e = []; for (const E of EYE) { const c = [0, 1].map((k) => E.reduce((m, i) => m + p[i * 3 + k], 0) / E.length), r = Math.abs(p[E[0] * 3] - p[E[1] * 3]) * 0.16; for (let i = 0; i < 16; i++) { const w = (i / 16) * 2 * Math.PI; if (Math.abs(Math.sin(w)) < 0.75) e.push(...at(c[0] + r * 0.8 * Math.cos(w), c[1] + r * 0.6 * Math.sin(w), 1)); } } const hx = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase(); return { skin: hx(med(s)), eye: hx(med(e)) }; };
})();
