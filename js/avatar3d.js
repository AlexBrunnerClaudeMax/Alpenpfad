/* Avatar, Teil 1: die 3D-Figur. Alles wird aus einfachen Formen gerechnet (WebGL, ohne Bibliothek und ohne Bilder aus dem Netz).
   AP.av3d.build(a) macht aus den Einstellungen die Figur, AP.av3d.draw zeichnet sie. Masse ungefähr in Metern, die Figur schaut nach +z. */
(function () {
  'use strict';
  const AP = window.AP;
  const V3 = (AP.av3d = {});
  const PI = Math.PI, R = PI / 180, sin = Math.sin, cos = Math.cos;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]), nor = (a) => mul(a, 1 / (len(a) || 1)), lerp = (a, b, t) => add(a, mul(sub(b, a), t));
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), dark = (c, k) => mul(c, k), mix = (a, b, t) => lerp(a, b, Math.max(0, Math.min(1, t)));
  const INK = hex('#23282C'), STEEL = hex('#B9C2CA'), WHITE = hex('#F4F6F7'), SOLE = hex('#2B2A2C'), WOOD = hex('#B9824A'), RED = hex('#D62F2F');

  let P, N, C, I, T; // Punkte, Normalen, Farben mit Glanz, Dreiecke, Bildstelle (x, y, Anteil)

  /* Fläche aus einem Gitter. col: Farbe oder Funktion(u, v, Punkt). ref: Punkt im Innern, damit die Normalen nach aussen zeigen */
  function grid(fn, nu, nv, col, o = {}) {
    const b = P.length / 3, pts = []; let cx = [0, 0, 0];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = fn(i / nu, j / nv); pts.push(p); cx = add(cx, p); }
    cx = o.ref || mul(cx, 1 / pts.length); const ns = pts.map(() => [0, 0, 0]), tri = []; let vol = 0; const w = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) for (const t of [[j * w + i, j * w + i + 1, (j + 1) * w + i], [j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i]]) {
      const n = cross(sub(pts[t[1]], pts[t[0]]), sub(pts[t[2]], pts[t[0]])); if (dot(n, n) < 1e-16) continue;
      vol += dot(n, sub(pts[t[0]], cx)); for (const k of t) ns[k] = add(ns[k], n); tri.push(t);
    }
    if (o.wrap) for (let j = 0; j <= nv; j++) { const s = add(ns[j * w], ns[j * w + nu]); ns[j * w] = ns[j * w + nu] = s; }
    for (const j of [0, nv]) { let s = [0, 0, 0], one = true; for (let i = 0; i <= nu; i++) { s = add(s, ns[j * w + i]); if (len(sub(pts[j * w + i], pts[j * w])) > 1e-5) one = false; } if (one) for (let i = 0; i <= nu; i++) ns[j * w + i] = s; }
    const f = vol < 0 ? -1 : 1, sh = o.shine || 0;
    pts.forEach((p, k) => { const n = mul(nor(ns[k]), f), c = typeof col === 'function' ? col((k % w) / nu, Math.floor(k / w) / nv, p) : col; P.push(...p); N.push(...n); C.push(c[0], c[1], c[2], sh); const q = o.uv ? o.uv((k % w) / nu, Math.floor(k / w) / nv, p) : null; if (q) T.push(q[0], q[1], q[2]); else T.push(0, 0, 0); });
    for (const t of tri) I.push(b + t[0], b + t[1], b + t[2]);
  }
  const spow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
  const turn = (p, r) => { let [x, y, z] = p; if (r[0]) [y, z] = [y * cos(r[0]) - z * sin(r[0]), y * sin(r[0]) + z * cos(r[0])]; if (r[2]) [x, y] = [x * cos(r[2]) - y * sin(r[2]), x * sin(r[2]) + y * cos(r[2])]; if (r[1]) [x, z] = [x * cos(r[1]) + z * sin(r[1]), -x * sin(r[1]) + z * cos(r[1])]; return [x, y, z]; };
  // Kugel, Ei oder (e < 1) Kiste mit runden Kanten
  const ell = (c, r, col, o = {}) => { const e = o.e || 1, big = Math.max(...r) > 0.05; grid((u, v) => { const a = u * 2 * PI, b = (v - 0.5) * PI; return add(c, turn([r[0] * spow(cos(b), e) * spow(sin(a), e), r[1] * spow(sin(b), e), r[2] * spow(cos(b), e) * spow(cos(a), e)], o.rot || [0, 0, 0])); }, o.n || (big ? 28 : 14), o.m || (big ? 18 : 10), col, { wrap: 1, shine: o.shine, uv: o.uv }); };
  const frame = (d, up) => { const t = nor(d), x = nor(cross(up || (Math.abs(t[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0]), t)); return [x, cross(t, x), t]; };
  // Arm, Bein, Stock: von a nach b mit runden Enden. rip = Wülste (Daunenjacke)
  const limb = (a, b, r0, r1, col, o = {}) => {
    const d = sub(b, a), L = len(d), [x, y, t] = frame(d), nv = o.m || 16;
    grid((u, v) => { const s = v * (L + r0 + r1) - r0; let r = s < 0 ? Math.sqrt(Math.max(0, r0 * r0 - s * s)) : s > L ? Math.sqrt(Math.max(0, r1 * r1 - (s - L) ** 2)) : r0 + (r1 - r0) * (s / L); if (o.rip && s > 0 && s < L) r += o.rip * Math.abs(sin((s / L) * PI * (o.k || 4))); const w = u * 2 * PI; return add(add(a, mul(t, s)), add(mul(x, r * cos(w)), mul(y, r * sin(w)))); }, o.n || 16, nv, typeof col === 'function' ? (u, v) => col(Math.max(0, Math.min(1, (v * (L + r0 + r1) - r0) / L)), u) : col, { wrap: 1, shine: o.shine, uv: o.uv });
  };
  // Schlauch entlang von Punkten. flat: [Breite, Höhe] statt rund, up: wohin die flache Seite zeigt
  // Weiche Kurve durch wenige Punkte
  const soft = (p, k) => { const o = [], g = (i) => p[Math.max(0, Math.min(p.length - 1, i))]; for (let i = 0; i < p.length - 1; i++) for (let j = 0; j < k; j++) { const f = j / k, A = g(i - 1), B = g(i), D = g(i + 1), E = g(i + 2); o.push(B.map((b, q) => b + 0.5 * f * (D[q] - A[q] + f * (2 * A[q] - 5 * b + 4 * D[q] - E[q] + f * (3 * (b - D[q]) + E[q] - A[q]))))); } o.push(p[p.length - 1]); return o; };
  const tube = (pts, r, col, o = {}) => {
    if (!o.closed && pts.length > 2 && pts.length < 11) pts = soft(pts, pts.length > 6 ? 3 : 5);
    const n = pts.length, cl = o.closed, at = (i) => pts[cl ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]; let px = null; const fr = [];
    for (let i = 0; i < n + (cl ? 1 : 0); i++) { const d = sub(at(i + 1), at(i - 1)); if (o.up) fr.push(frame(d, typeof o.up === 'function' ? o.up(at(i)) : o.up)); else { const t = nor(d); let x = px ? sub(px, mul(t, dot(px, t))) : frame(d)[0]; x = nor(x); px = x; fr.push([x, cross(t, x), t]); } }
    const m = fr.length, ends = cl ? 0 : 1;
    grid((u, v) => { const q = Math.round(v * (m - 1 + 2 * ends)) - ends, i = Math.max(0, Math.min(m - 1, q)), cap = q < 0 || q > m - 1 ? 0 : 1, w = u * 2 * PI, k = (typeof r === 'function' ? r(i / (m - 1)) : 1) * cap, a = o.flat ? o.flat[0] * spow(cos(w), 0.5) : (typeof r === 'number' ? r : 1) * cos(w), b = o.flat ? o.flat[1] * spow(sin(w), 0.5) : (typeof r === 'number' ? r : 1) * sin(w); return add(at(i), add(mul(fr[i][0], a * k), mul(fr[i][1], b * k))); }, o.n || 10, m - 1 + 2 * ends, typeof col === 'function' ? (u, v) => col(v, u) : col, { wrap: 1, shine: o.shine });
  };
  // Körper aus Ringen [Höhe, Breite, Tiefe, Verschiebung nach vorn]
  const loft = (rg, col, o = {}) => {
    const at = (t) => { const k = t * (rg.length - 1), i = Math.min(rg.length - 2, Math.floor(k)), f = k - i, g = (j) => rg[Math.max(0, Math.min(rg.length - 1, j))]; return [0, 1, 2, 3].map((q) => { const a = g(i - 1)[q] || 0, b = g(i)[q] || 0, c = g(i + 1)[q] || 0, d = g(i + 2)[q] || 0; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }); };
    const nv = o.m || 30; grid((u, v) => { const q = Math.max(0, Math.min(1, (v * (nv + 2) - 1) / nv)), s = at(q), cap = v === 0 || v === 1 ? 0 : 1, w = u * 2 * PI, e = o.e || 0.86, k = o.rip ? o.rip * Math.abs(sin(q * PI * (o.k || 6))) : 0; return [(o.x || 0) + cap * (s[1] + k) * spow(sin(w), e), s[0], s[3] + cap * (s[2] + k) * spow(cos(w), e)]; }, 36, nv + 2, typeof col === 'function' ? (u, v, p) => col(u, v, p) : col, { wrap: 1, shine: o.shine, uv: o.uv });
  };
  // Gelenk zwischen a und b, Längen l1 und l2, hint zeigt, wohin Knie oder Ellbogen ausweicht
  const ik = (a, b, l1, l2, hint) => { const d = sub(b, a), L = Math.min(len(d), (l1 + l2) * 0.999), t = nor(d), x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), q = nor(sub(hint, mul(t, dot(hint, t)))); return add(add(a, mul(t, x)), mul(q, h)); };
  const ring = (c, rx, rz, n, tilt) => Array.from({ length: n }, (_, i) => { const w = (i / n) * 2 * PI; return [c[0] + rx * sin(w), c[1] + (tilt ? tilt(w) : 0), c[2] + rz * cos(w)]; });

  /* Bilder auf der Figur: ein gemeinsames Bild mit festen Feldern (x, y, Breite, Höhe als Anteil). Gesicht, Oberteil, Hose, Rucksack, dazu vier Schriftzüge */
  V3.CELL = { face: [0, 0, 0.5, 0.5], top: [0.5, 0, 0.5, 0.5], bottom: [0, 0.5, 0.5, 0.5], pack: [0.5, 0.5, 0.375, 0.375], ltop: [0.5, 0.875, 0.25, 0.0625], lhead: [0.75, 0.875, 0.25, 0.0625], lpack: [0.5, 0.9375, 0.25, 0.0625], lgear: [0.75, 0.9375, 0.25, 0.0625] };
  const cell = (k, x, y, m) => { const c = V3.CELL[k], e = 0.004; return [c[0] + c[2] * Math.max(e, Math.min(1 - e, x)), c[1] + c[3] * Math.max(e, Math.min(1 - e, y)), m]; };
  const ss = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Schriftzug: kleine Fläche, sichtbar sind nur die Buchstaben
  const label = (k, fn, ref) => grid((u, v) => fn(u, v), 14, 3, [1, 1, 1], { ref, uv: (u, v) => cell(k, u, v, 2) });
  let TX = {}; // welche Bilder und Schriftzüge es gibt

  // ---------- Kopf ----------
  let H = [0, 1.57, 0.01]; let HR = [0.17, 0.192, 0.178];
  // Punkt auf dem Kopf: az 0 = vorne, 90 = links der Figur, el = Höhe in Grad, s = Abstand (1 = Haut)
  const hp = (az, el, s = 1) => { const a = az * R, e = el * R, lo = Math.max(0, -sin(e)) ** 1.6; return [H[0] + s * HR[0] * sin(a) * cos(e) * (1 - 0.2 * lo), H[1] + s * HR[1] * sin(e), H[2] + s * HR[2] * cos(a) * cos(e) * (1 - 0.06 * lo)]; };
  // Schale auf dem Kopf von oben bis zur Kante low(az)
  const shell = (s, low, col, o = {}) => grid((u, v) => { const az = u * 360 - 180, l = typeof low === 'function' ? low(az) : low, top = o.top || 90, el = top - (top - l) * v, k = (typeof s === 'function' ? s(az, el, v) : s) * (v > 0.97 && !o.cut ? 0.97 : 1); return hp(az, el, k); }, o.n || 48, o.m || 18, col, { wrap: 1, ref: H, shine: o.shine });
  const LOW = (az) => { const a = Math.abs(az); return a < 48 ? 41 - (a / 48) ** 2 * 7 : a < 78 ? 34 - ((a - 48) / 30) * 30 : a < 105 ? 4 - ((a - 78) / 27) * 12 : -8 - Math.sin(Math.min(1, (a - 105) / 32) * 1.5708) * 18; };

  // Kopfbedeckung: passt sich H und HR an
  function hats(a, hat) {
    const hc = hex(a.hatC), h2 = a.hat2 ? hex(a.hat2) : mix(hc, WHITE, 0.82);
    if (TX.lhead && hat !== 'ohne') { const cuff = hat === 'muetze', e0 = { cap: 50, hut: 48, skihelm: 52, stirnband: 27 }[hat] || 46, sc = { cap: 1.185, hut: 1.18, skihelm: 1.262, stirnband: 1.145 }[hat] || 1.26; label('lhead', (u, v) => { const w = (u - 0.5) * (cuff ? 46 : 44) + (hat === 'kletterhelm' ? 46 : 0); if (cuff) return [H[0] + (HR[0] * 1.13 + 0.016) * sin(w * R), H[1] + 0.083 - v * 0.03, H[2] - 0.002 + (HR[2] * 1.13 + 0.016) * cos(w * R)]; return hp(w, e0 - v * 11, sc); }, H); }
    if (hat === 'muetze') { shell((az, el) => 1.15 + 0.05 * Math.max(0, sin(el * R)) + 0.006 * cos(az * R * 40), 20, (u, v, p) => { const y = (p[1] - H[1]) / HR[1]; return y > 0.66 && y < 0.82 ? h2 : y > 0.58 && y < 0.63 ? h2 : hc; }); tube(ring([H[0], H[1] + 0.066, H[2] - 0.002], HR[0] * 1.13, HR[2] * 1.13, 48, (w) => -0.012 * (1 - cos(w)) * 0.8), 1, (v) => dark(hc, 0.86 + 0.1 * (Math.round(v * 96) % 2)), { closed: 1, flat: [0.034, 0.013], up: (p) => nor([p[0], 0, p[2]]), n: 12 }); if (!a.real) ell([H[0], H[1] + HR[1] * 1.26, H[2] - 0.01], [0.05, 0.05, 0.05], h2); if (!a.real) for (let i = 0; i < 40; i++) { const y = 1 - (i / 39) * 2, q = Math.sqrt(1 - y * y), w = i * 2.4; ell([H[0] + 0.045 * q * sin(w), H[1] + HR[1] * 1.26 + 0.045 * y, H[2] - 0.01 + 0.045 * q * cos(w)], [0.015, 0.015, 0.015], mix(h2, hc, i % 3 ? 0 : 0.35), { n: 7, m: 5 }); } }
    if (hat === 'cap' || hat === 'hut') {
      shell((az, el) => 1.13 + 0.04 * Math.max(0, sin(el * R)) ** 2, hat === 'cap' ? (az) => (a.real ? 6 : 14) + 11 * cos(az * R) : (az) => (a.real ? 8 : 16) + 6 * cos(az * R), (u, v, p) => (hat === 'hut' && v > 0.78 ? dark(hc, 0.55) : hc), { cut: 1 });
      if (hat === 'cap') { grid((u, v) => { const az = (u - 0.5) * 128, q = hp(az, (a.real ? 6 : 14) + 11 * cos(az * R), 1.13), k = Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2)); return [q[0] * (1 + 0.05 * v), q[1] - v * 0.03 * k - 0.014 * (u * 2 - 1) ** 2 * v, q[2] + v * 0.13 * k]; }, 26, 8, dark(hc, 0.84), { ref: [0, H[1] - 0.2, 0.15] }); ell(hp(0, 90, 1.17), [0.012, 0.008, 0.012], h2); ell(hp(0, 42, 1.155), TX.lhead ? [0.001, 0.001, 0.001] : [0.03, 0.022, 0.006], h2, { rot: [-0.55, 0, 0] }); }
      else grid((u, v) => { const az = u * 360, q = hp(az, (a.real ? 8 : 16) + 6 * cos(az * R), 1.12), f = 1 + v * 0.56; return [q[0] * f, q[1] - 0.03 * v + 0.05 * v * v * sin(az * R) ** 2, H[2] + (q[2] - H[2]) * f]; }, 48, 6, hc, { wrap: 1, ref: [0, H[1] - 1, 0] });
    }
    if (hat === 'stirnband') { const b = (k) => grid((u, v) => hp(u * 360 - 180, 26 + k - v * (20 + k * 2) + 5 * cos((u * 360 - 180) * R), 1.125 - 0.02 * Math.abs(v - 0.5)), 48, 6, (u, v) => (!TX.lhead && v > 0.38 && v < 0.62 ? h2 : hc), { wrap: 1, ref: H }); b(0); }
    if (hat === 'skihelm' || hat === 'kletterhelm' || hat === 'velohelm') {
      const ski = hat === 'skihelm', velo = hat === 'velohelm', hs = velo ? 1.24 : ski ? 1.22 : 1.2;
      shell((az, el) => hs + (velo ? 0.03 * (Math.abs(sin(az * R * 1.0 + 1.57)) - 0.5) : 0) + 0.02 * sin(el * R), ski ? (az) => { const A = Math.abs(az); const f = a.real ? 21 : 33; return A < 52 ? f : A < 72 ? f - ((A - 52) / 20) * (f + 13) : A < 118 ? -13 : -13 + ((A - 118) / 62) * 4; } : velo ? (az) => 27 - 9 * (1 - cos(az * R)) : (az) => (a.real ? 20 : 25) - 8 * (1 - cos(az * R)), (u, v, p) => {
        const x = Math.abs(p[0] - H[0]) / HR[0], y = (p[1] - H[1]) / HR[1], z = (p[2] - H[2]) / HR[2];
        const bump = (q, m, w) => Math.max(0, Math.min(1, (w - Math.abs(q - m)) * 40)); if (velo) return mix(hc, [0.1, 0.11, 0.13], Math.max(bump(x, 0.3, 0.075), bump(x, 0.7, 0.07), bump(x, 0, 0.05)) * bump(y, 0.95, 0.38) * bump(z, 0, 0.9));
        if (ski) { if (v > 0.95) return INK; return mix(mix(hc, h2, y > 0 && !TX.lhead ? bump(x, 0, 0.13) : 0), [0.12, 0.13, 0.15], bump(x, 0.42, 0.06) * bump(y, 1, 0.3) * bump(z, 0.1, 0.5)); }
        return v > 0.95 ? dark(hc, 0.5) : hc;
      }, { shine: 0.55, n: 132, m: 44, cut: 1 });
      if (!ski) for (const s of [-1, 1]) tube([hp(72 * s, 20, 1.14), hp(66 * s, -14, 1.07), hp(50 * s, -48, 1.03), hp(10 * s, -76, 1.03)], 1, INK, { flat: [0.007, 0.003], up: (p) => nor(sub(p, H)), n: 8 });
      if (hat === 'kletterhelm') { ell(hp(0, 36, 1.27), [0.028, 0.021, 0.018], [0.16, 0.17, 0.19], { e: 0.6 }); ell(hp(0, 36, 1.37), [0.015, 0.015, 0.006], [1, 0.97, 0.78], { shine: 1 }); tube(Array.from({ length: 33 }, (_, i) => hp(i * 11.25 - 180, (a.real ? 26 : 31) - 7 * (1 - cos((i * 11.25 - 180) * R)) , 1.235)), 1, [0.93, 0.45, 0.1], { flat: [0.009, 0.003], up: (p) => nor(sub(p, H)) }); }
    }
  }
  function head(a, g, skin, hair) {
    const noseC = mix(skin, [0.86, 0.36, 0.3], 0.16), lip = mix(skin, [0.66, 0.18, 0.2], 0.55), beardy = a.beard === 'stoppel';
    const photo = !!TX.face;
    if (photo) {
      // Echtes Gesicht: Das Foto liegt vorne auf dem Kopf, zur Seite geht es weich in die Hautfarbe über. Nase, Lippen und Kinn sind leicht geformt
      const bump = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
      grid((u, v) => { const p = hp(u * 360 - 180, v * 180 - 90), x = (p[0] - H[0]) / HR[0], y = (p[1] - H[1]) / HR[1], f = ss((p[2] - H[2]) / HR[2], 0.2, 0.7);
        const nose = y < 0.06 ? Math.exp(-((x / (0.1 + 0.1 * ss(-y, 0.1, 0.34))) ** 2)) * ss(-y, -0.06, 0.34) * (1 - ss(-y, 0.34, 0.45)) : 0;
        return [p[0], p[1], p[2] + f * (0.026 * nose - 0.007 * (bump(x, y, 0.43, 0.02, 0.2, 0.1) + bump(x, y, -0.43, 0.02, 0.2, 0.1)) + 0.005 * bump(x, y, 0, -0.6, 0.26, 0.09) + 0.007 * bump(x, y, 0, -0.86, 0.26, 0.12) + 0.004 * bump(x, y, 0, 0.16, 0.5, 0.09))]; }, 96, 72, skin, { wrap: 1, uv: (u, v, p) => { const x = (p[0] - H[0]) / HR[0], y = (p[1] - H[1]) / HR[1], z = (p[2] - H[2]) / HR[2]; return cell('face', 0.5 + x / 2.3, 0.5 - y / 2.3, Math.min(ss(z, 0.3, 0.66), ss(y, -1, -0.9), 1 - ss(y, 0.62, 0.8))); } });
    } else
    grid((u, v) => hp(u * 360 - 180, v * 180 - 90), 44, 30, (u, v, p) => {
      const az = Math.abs(u * 360 - 180), el = v * 180 - 90, ch = Math.exp(-(((az - 38) / 15) ** 2 + ((el + 17) / 11) ** 2)); let c = mix(skin, [0.93, 0.42, 0.38], ch * 0.3);
      if (beardy && el < -12 && az < 100) c = mix(c, hair, 0.34 * Math.min(1, (-12 - el) / 12) * Math.min(1, (100 - az) / 20)); return c;
    }, { wrap: 1 });
    limb([0, H[1] - 0.26, H[2] - 0.016], [0, H[1] - 0.11, H[2] - 0.012], 0.064, 0.062, dark(skin, 0.94));
    for (const s of [-1, 1]) {
      ell(hp(90 * s, -2, 1.02), [0.018, 0.038, 0.026], skin, { rot: [0, 0, -0.12 * s] }); if (photo) continue;
      const yaw = [-0.02, s * 21 * R, 0];
      ell(hp(21 * s, -1, 0.972), [0.031, 0.031, 0.0135], WHITE, { rot: yaw, shine: 0.3, n: 18, m: 12 }); ell(hp(20 * s, -1, 1.02), [0.0225, 0.0255, 0.009], hex(a.eyeC), { rot: yaw, shine: 0.6, n: 16, m: 10 }); ell(hp(19.8 * s, -1, 1.05), [0.0135, 0.0158, 0.006], [0.05, 0.05, 0.07], { rot: yaw, n: 14 }); ell(hp(19.8 * s + 2.8, 3, 1.078), [0.0062, 0.0062, 0.003], [1, 1, 1], { rot: yaw }); grid((u, v) => { const w = (u - 0.5) * PI; return hp(21 * s + 11.6 * sin(w), 2.6 + 9.4 * cos(w) * (1 - v * 0.55) - v * 0.5, 1.045 + 0.018 * sin(v * PI * 0.6)); }, 14, 5, dark(skin, 0.93), { ref: H });
      tube([10, 15, 21, 27, 32.5].map((z, i) => hp(z * s, [1.5, 6, 7.4, 5.8, 1][i], 1.062)), (t) => 0.0046 * (0.5 + sin(t * PI)), [0.13, 0.09, 0.09], { n: 6 });
      tube([9, 15, 22, 29, 35].map((z, i) => hp(z * s, [19.5, 22.5, 23.6, 22.2, 18.5][i], 1.03)), (t) => 0.0092 * (0.55 + 0.5 * sin(t * PI)), dark(hair, 0.8), { n: 8 });
    }
    if (!photo) {
    ell(hp(0, -9, 1.06), [0.02, 0.018, 0.02], noseC); ell(hp(0, -2, 1.0), [0.013, 0.03, 0.016], skin);
    const open = a.mouth === 'lachen', flat = a.mouth === 'ruhig', mz = [-17, -11, -5.5, 0, 5.5, 11, 17], my = (z) => -30 + (flat ? 0.3 : 1.5) * (Math.abs(z) / 17) ** 2 * 4.4;
    if (open) { grid((u, v) => { const z = (u - 0.5) * 32, e = my(z); return hp(z, e - v * 10.5 * Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2)), 1.012 + 0.012 * sin(v * PI)); }, 16, 6, (u, v) => (v < 0.34 ? WHITE : v > 0.7 ? [0.86, 0.4, 0.42] : [0.42, 0.1, 0.12]), { ref: H }); }
    tube(mz.map((z) => hp(z, my(z), 1.012)), (t) => 0.0052 * (0.45 + 0.75 * sin(t * PI)), lip, { n: 7 });
    }

    // Bart
    if (a.beard === 'voll') grid((u, v) => { const az = (u - 0.5) * 196, A = Math.abs(az), hi = A < 24 ? -35 - (1 - A / 24) * 4 : A < 50 ? -35 + ((A - 24) / 26) * 24 : -11 + ((A - 50) / 48) * 13, e = hi - (hi + 84) * v; return hp(az, e, 1 + 0.13 * sin(Math.min(1, v * 2.4) * PI / 2) * (1 - 0.72 * Math.max(0, (A - 60) / 38)) + 0.006 * sin(u * 120) * sin(v * 9)); }, 50, 14, hair, { ref: H });
    if (a.beard === 'voll' || a.beard === 'schnauz') for (const s of [-1, 1]) tube([0.5, 6, 12, 18, 23].map((z, i) => hp(z * s, [-19, -20, -21.5, -25, -31][i], 1.045)), (t) => 0.0145 * (0.95 - 0.62 * t), hair, { n: 9 });
    if (a.beard === 'kinn') ell(hp(0, -58, 1.07), [0.036, 0.04, 0.03], hair);

    // Haare. Unter einer Kopfbedeckung nur, was darunter hervorschaut
    const hat = g.head, cover = !['ohne', 'stirnband'].includes(hat), st = a.hair, hd = (k) => dark(hair, k), strand = (u, v) => hd(0.9 + 0.13 * sin(u * 150) * 0.6 + 0.1 * (1 - v));
    if (st !== 'glatze') {
      const puff = { kurz: 0.1, scheitel: 0.115, locken: 0.07, lang: 0.11, schwanz: 0.075, dutt: 0.075, zopf: 0.085, buzz: 0.028, wild: 0.1 }[st] || 0.1, kx = cover ? 0.035 : puff;
      shell((az, el, v) => 1 + kx * Math.min(1, (1 - v) * 5) ** 0.5 + (cover || st === 'buzz' ? 0 : 0.012 * cos(az * R * 17) * sin(el * 0.16)) + (st === 'scheitel' && !cover ? 0.06 * Math.exp(-(((az - 20) / 50) ** 2)) * Math.max(0, sin(el * R)) : 0), LOW, strand, { m: 22, shine: 0.18 });
      if (st === 'scheitel' && !cover) for (let i = 0; i < 6; i++) tube([0, 0.25, 0.5, 0.75, 1].map((t) => hp(-32 + i * 5 + t * (62 + i * 6), 52 + 14 * sin(t * PI) - t * (16 + i), 1.13 + 0.02 * sin(t * PI))), (t) => 0.024 * (0.5 + 0.6 * sin(t * PI)), hd(0.92 + 0.03 * i), { n: 8, shine: 0.18 });
      if (st === 'kurz' && !cover && !TX.face) for (let i = 0; i < 9; i++) { const z = -40 + i * 10; tube([0, 0.5, 1].map((t) => hp(z + t * 9, 74 - t * 31, 1.1 + 0.03 * sin(t * PI))), (t) => 0.021 * (1 - 0.6 * t), hd(0.9 + 0.1 * (i % 2)), { n: 7, shine: 0.18 }); }
      if (st === 'wild' && !cover) for (let i = 0; i < 46; i++) { const el = 20 + 66 * ((i * 0.618) % 1), az = (i * 137.5) % 360 - 180; if (el < LOW(az) + 6) continue; tube([hp(az, el, 1.02), hp(az + 5, el + 4, 1.17), hp(az + 14, el + 9, 1.3)], (t) => 0.026 * (1 - 0.85 * t), hd(0.86 + 0.05 * (i % 4)), { n: 6, shine: 0.18 }); }
      if (st === 'locken') for (let i = 0; i < 150; i++) { const e = 88 - 125 * (i / 150) ** 0.8, az = (i * 137.5) % 360 - 180; if (e < LOW(az) + 1 || (cover && e > 2)) continue; ell(hp(az, e, 1.1), [0.034, 0.033, 0.034], hd(0.86 + 0.06 * (i % 4)), { n: 9, m: 7, shine: 0.15 }); }
      if (st === 'lang') { grid((u, v) => { const az = 72 + u * 216, k = Math.abs(u - 0.5) * 2, a2 = az * R, e = v < 0.35 ? 30 - (v / 0.35) * 48 : -18, q = hp(az, e, 1.1); if (v <= 0.35) return q; const f = (v - 0.35) / 0.65; return [q[0] * (1 + 0.14 * f), q[1] - f * (0.25 - 0.05 * k * k), q[2] - 0.03 * f * (1 - k) + 0.02 * f * k + 0.006 * sin(u * 60)]; }, 50, 18, (u, v) => hd(0.9 + 0.1 * sin(u * 70) * 0.7 - 0.06 * v), { ref: [0, 1.5, 0.05], shine: 0.2 }); for (const s of [-1, 1]) { const q = hp(82 * s, -24, 1.13); tube([hp(70 * s, 38, 1.06), hp(74 * s, 14, 1.1), q, add(q, [s * 0.006, -0.1, 0.004]), add(q, [s * 0.002, -0.19, 0])], (t) => 0.034 * Math.min(1, 0.55 + t) * Math.min(1, (1.06 - t) * 4), hd(0.95), { n: 12, shine: 0.2 }); } }
      if (st === 'schwanz') { const b = hp(180, cover ? -14 : 22, 1.1); ell(b, [0.026, 0.026, 0.026], hex(a.hatC)); tube([b, add(b, [0, 0.01, -0.06]), add(b, [0, -0.06, -0.1]), add(b, [0.01, -0.16, -0.095]), add(b, [0.015, -0.25, -0.07])], (t) => 0.042 * (0.55 + 0.9 * sin(Math.min(1, t * 1.15) * PI) ** 0.7) * (1 - 0.35 * t), strand, { n: 12, shine: 0.2 }); }
      if (st === 'dutt' && !cover) { ell(hp(180, 62, 1.28), [0.066, 0.06, 0.066], strand, { shine: 0.2 }); }
      if (st === 'dutt' && cover) ell(hp(180, -18, 1.2), [0.045, 0.042, 0.04], strand);
      if (st === 'zopf') for (const s of [-1, 1]) { const b = hp(100 * s, -12, 1.1); for (let i = 0; i < 8; i++) ell(add(b, [s * (0.008 + 0.012 * sin(i * 0.5)) + (i % 2 ? 0.006 : -0.006), -0.032 * i, 0.012 * i]), [0.027 - i * 0.0012, 0.024, 0.026], hd(i % 2 ? 0.86 : 1), { shine: 0.2 }); ell(add(b, [s * 0.01, -0.262, 0.09]), [0.013, 0.01, 0.013], hex(a.hatC)); ell(add(b, [s * 0.01, -0.288, 0.095]), [0.014, 0.026, 0.014], hd(0.95)); }
    }

    hats(a, hat);
    const over = hat === 'skihelm' ? 1.25 : ['muetze', 'cap', 'hut', 'kletterhelm', 'velohelm'].includes(hat) ? 1.09 : 1.12;

    // Brillen
    const e = g.eyes, gc = hex(a.glassC), g2 = a.glass2 && hex(a.glass2);
    if (e === 'skibrille') {
      const B = (u, v, k) => { const az = (u - 0.5) * 124, w = Math.abs(u - 0.5) * 2, top = 22 - 5 * w ** 4, bot = -17 + 7 * Math.max(0, 1 - w * 4) + 5 * w ** 4; return hp(az, top + (bot - top) * v, k); };
      grid((u, v) => B(u, v, 1.17 + 0.05 * sin(v * PI) * sin(u * PI)), 34, 12, (u, v) => g2 ? mix(g2, [1, 1, 1], (1 - v) * 0.28) : mix(mix(gc, [1, 0.72, 0.25], 1 - v), [0.35, 0.16, 0.5], Math.abs(u - 0.35) * 0.8), { ref: H, shine: 1 });
      const fr = []; for (let i = 0; i <= 20; i++) fr.push(B(i / 20, 0, 1.165)); for (let i = 1; i < 6; i++) fr.push(B(1, i / 6, 1.165)); for (let i = 20; i >= 0; i--) fr.push(B(i / 20, 1, 1.165)); for (let i = 5; i > 0; i--) fr.push(B(0, i / 6, 1.165)); tube(fr, 0.0115, INK, { closed: 1, n: 9 });
      tube(Array.from({ length: 27 }, (_, i) => hp(60 + i * (240 / 26), 3, i < 3 || i > 23 ? 1.14 + (over - 1.14) * (i < 3 ? i / 3 : (26 - i) / 3) : over)), 1, (v) => (Math.abs(v - 0.5) < 0.06 ? WHITE : gc), { flat: [0.019, 0.004], up: (p) => nor([p[0], 0, p[2] - H[2]]), n: 10 });
    } else if (e !== 'ohne') {
      const sun = e !== 'brille', gl = e === 'gletscher', fc = sun ? gc : INK;
      for (const s of [-1, 1]) {
        const c = hp((photo ? 27 : 20.5) * s, photo ? 1 : -0.5, photo ? 1.19 : 1.15), yaw = s * 17 * R, rx = (sun ? 0.043 : 0.041) * (photo ? 0.88 : 1), ry = gl ? 0.04 : sun ? 0.033 : 0.038, rim = Array.from({ length: 24 }, (_, i) => { const w = (i / 24) * 2 * PI; return add(c, turn([rx * spow(cos(w), 0.8), ry * spow(sin(w), 0.8), 0], [0, yaw, 0])); });
        if (sun) ell(c, [rx, ry, 0.006], (u, v) => g2 ? mix(dark(g2, 0.45), g2, v) : mix([0.09, 0.1, 0.13], gl ? [0.5, 0.3, 0.12] : [0.28, 0.36, 0.5], v), { rot: [0, yaw, 0], shine: 1, e: 0.85 });
        tube(rim, sun ? 0.0052 : 0.0042, fc, { closed: 1, n: 7, shine: 0.5 }); tube([add(c, turn([rx * s, 0.01, 0], [0, yaw, 0])), hp(66 * s, 4, 1.09), hp(92 * s, 3, 1.06), hp(103 * s, -3, 1.05)], 0.0045, fc, { n: 6 });
        if (gl) ell(hp(48 * s, 0, 1.08), [0.008, 0.026, 0.024], fc, { rot: [0, 48 * s * R, 0] });
      }
      tube([hp(-6, 3, 1.14), hp(0, 5, 1.16), hp(6, 3, 1.14)], 0.0045, fc, { n: 6 });
    }
  }

  // ---------- Körper und Ausrüstung ----------
  V3.build = (a) => {
    P = []; N = []; C = []; I = []; T = []; TX = a._tx || {}; HR = TX.face ? [0.126, 0.18, 0.158] : [0.17, 0.192, 0.178]; const g = a.fits[a.sport], W = { schmal: 0.9, mittel: 1, kraeftig: 1.16 }[a.body] || 1, skin = hex(a.skin), hair = hex(a.hairC), top = hex(g.topC), bot = hex(g.botC), sc = hex(g.shoeC), pc = hex(g.packC), ac = hex(g.gearC);
    const c2 = (k, d) => (g.c2?.[k] ? hex(g.c2[k]) : d);
    const A = { ...a, hatC: g.hatC, glassC: g.glassC, hat2: g.c2?.hatC, glass2: g.c2?.glassC }, on = g.feet, ski = ['ski', 'tourenski', 'langlauf'].includes(on), board = on === 'snowboard', stand = (board ? 0.085 : ski ? 0.045 : on === 'schneeschuh' ? 0.045 : on === 'steigeisen' ? 0.034 : 0) + 0.0, bend = board ? 0.11 : ski ? 0.06 : 0.012, dy = stand - bend, lean = ski || board ? 0.035 : 0;
    H = [0, (TX.face ? 1.562 : 1.555) + dy, 0.012 + lean];
    const Y = (y) => y + dy, hipY = Y(0.84), fx = board ? 0.23 : on === 'schneeschuh' ? 0.15 : ski ? 0.105 : 0.115 * (0.6 + 0.4 * W), skb = g.shoes === 'skischuh';
    // Beine
    const legs = [-1, 1].map((s) => { const hip = [0.088 * W * s, hipY, 0], ank = [fx * s, stand + 0.1, ski ? -0.01 : board ? 0 : s * 0.012]; return { s, hip, ank, knee: ik(hip, ank, 0.395, 0.385, [board ? s * 0.55 : s * 0.1, 0, 1]), yaw: board ? s * 0.25 : ski || on === 'schneeschuh' ? 0 : s * 0.16 }; });
    const b2 = c2('botC', null), s2 = c2('shoeC', null), a2 = c2('gearC', null);
    const kind = g.bottom, wideLeg = kind === 'skihose' ? 1.24 : kind === 'legging' ? 0.84 : 1;
    for (const L of legs) {
      const { s, hip, ank, knee } = L, r = (x) => x * (0.55 + 0.45 * W) * wideLeg, puv = TX.bottom ? (A0, B0, t0, t1, q) => (u, v, p) => { const d = sub(B0, A0), t = Math.max(0, Math.min(1, dot(sub(p, A0), d) / dot(d, d))), ax = A0[0] + d[0] * t; return cell('bottom', 0.5 + s * 0.25 + ((p[0] - ax) / q) * 0.23, t0 + (t1 - t0) * t, 1); } : () => undefined;
      if (kind === 'shorts') { const mid = lerp(hip, knee, 0.8); limb(hip, knee, 0.072, 0.052, skin); limb(knee, ank, 0.052, 0.037, skin); limb(hip, mid, r(0.09), r(0.085), (t) => (t > 0.93 ? b2 || dark(bot, 0.8) : bot), { uv: puv(hip, mid, 0.3, 0.98, r(0.09)) }); limb(lerp(knee, ank, 0.72), ank, 0.043, 0.044, mix(WHITE, sc, 0.25), { m: 8 }); }
      else {
        const end = skb || kind === 'skihose' ? lerp(knee, ank, 0.94) : ank; limb(hip, knee, r(0.08), r(0.064), bot, { uv: puv(hip, knee, 0.17, 0.6, r(0.08)) }); limb(knee, end, r(0.066), r(kind === 'trekking' ? 0.052 : kind === 'skihose' ? 0.068 : 0.046), (t, u) => (kind === 'skihose' && t > 0.9 ? b2 || dark(bot, 0.65) : bot), { uv: puv(knee, end, 0.6, 0.98, r(0.066)) });
        if (kind === 'trekking' && !TX.bottom) { ell(add(knee, [0, 0.0, 0.016]), [0.056, 0.07, 0.056], b2 || dark(bot, 0.72)); ell(add(lerp(hip, knee, 0.5), [s * 0.07, 0, 0.012]), [0.024, 0.06, 0.045], b2 || dark(bot, 0.86), { e: 0.5 }); }
        if (kind === 'skihose' && !TX.bottom) tube([0.12, 0.35, 0.6, 0.9].map((t) => add(lerp(hip, knee, t), [s * r(0.084 - t * 0.02), 0, 0])), 1, b2 || dark(bot, 0.6), { flat: [b2 ? 0.014 : 0.008, 0.004], up: [s, 0, 0] });
      }
      // Schuhe
      const fo = (x, y, z) => add([ank[0], stand, ank[2]], turn([x, y, z], [0, L.yaw, 0])), rot = [0, L.yaw, 0], k = g.shoes;
      if (skb) { ell(fo(0, 0.02, 0.035), [0.056, 0.022, 0.155], SOLE, { rot, e: 0.45 }); ell(fo(0, 0.062, 0.05), [0.056, 0.05, 0.135], sc, { rot, e: 0.55, shine: 0.6 }); limb(fo(0, 0.08, -0.012), add(lerp(ank, knee, 0.42), [0, 0, 0.004]), 0.064, 0.07, (t) => (t > 0.9 ? INK : s2 && t > 0.35 ? s2 : sc), { shine: 0.6 }); for (const y of [0.07, 0.12, 0.17, 0.215]) { const z = y < 0.1 ? 0.085 : 0.048 + (y - 0.1) * 0.22; tube([fo(-0.056 * s, y, z * 0.5), fo(0, y + 0.006, z + 0.03), fo(0.058 * s, y, z * 0.5)], 1, STEEL, { flat: [0.008, 0.004], up: [0, 0.3, 1], shine: 0.8 }); ell(fo(0.062 * s, y, z * 0.55), [0.006, 0.01, 0.02], WHITE, { rot }); } }
      else { const hi = k === 'trail' ? 0 : k === 'bergschuh' ? 0.1 : 0.062; ell(fo(0, 0.016, 0.034), [0.05, 0.018, 0.138], k === 'trail' ? s2 || mix(WHITE, sc, 0.15) : SOLE, { rot, e: 0.5 }); ell(fo(0, 0.052, 0.04), [0.047, 0.046, 0.124], (u, v, p) => sc, { rot, e: 0.72 }); ell(fo(0, 0.036, 0.122), [0.044, 0.03, 0.04], s2 || (k === 'bergschuh' ? INK : dark(sc, 0.66)), { rot, e: 0.7 }); limb(fo(0, 0.06, -0.022), fo(0, 0.082 + hi, -0.022), 0.05, 0.05, (t) => (t > 0.75 ? s2 || dark(sc, 0.6) : sc), { m: 10 }); for (let i = 0; i < 4; i++) tube([fo(-0.022, 0.088 + i * 0.011, 0.094 - i * 0.021), fo(0, 0.097 + i * 0.012, 0.096 - i * 0.021), fo(0.022, 0.088 + i * 0.011, 0.094 - i * 0.021)], 0.0038, i % 2 ? RED : WHITE, { n: 5 }); }
      // An den Füssen
      if (ski) { const nar = on === 'langlauf', hw = nar ? 0.023 : on === 'tourenski' ? 0.045 : 0.049, n = 26, pts = Array.from({ length: n }, (_, i) => { const t = i / (n - 1), z = -0.74 + 1.72 * t; return [ank[0], 0.014 + 0.1 * Math.max(0, (t - 0.84) / 0.16) ** 2 + 0.018 * Math.max(0, (0.07 - t) / 0.07), z]; }); tube(pts, (t) => (t > 0.93 ? Math.sqrt(Math.max(0.05, 1 - ((t - 0.93) / 0.07) ** 2)) : 1), (v) => (v > 0.88 || v < 0.06 ? WHITE : v > 0.68 && v < 0.74 ? WHITE : v > 0.3 && v < 0.62 ? a2 || dark(ac, 0.55) : ac), { flat: [hw, 0.011], up: [0, 1, 0], n: 14, shine: 0.6 }); if (TX.lgear) label('lgear', (u, v) => [ank[0] - hw * 0.72 + v * hw * 1.44, 0.0275, 0.62 - u * 0.36], [ank[0], -1, 0.4]); ell([ank[0], 0.034, ank[2] + 0.17], [0.034, 0.018, 0.03], INK, { e: 0.5 }); if (!nar) ell([ank[0], 0.04, ank[2] - 0.12], [0.034, 0.026, 0.034], INK, { e: 0.5 }); if (on === 'tourenski') ell([ank[0], 0.045, ank[2] - 0.12], [0.012, 0.034, 0.012], RED); }
      if (on === 'schneeschuh') { const o = Array.from({ length: 30 }, (_, i) => { const w = (i / 30) * 2 * PI, z = cos(w), x = sin(w) * (0.1 + 0.018 * z); return [ank[0] + x, 0.024 + (z > 0.5 ? (z - 0.5) * 0.06 : 0), 0.035 + z * 0.3]; }); tube(o, 0.0105, STEEL, { closed: 1, n: 8, shine: 0.6 }); grid((u, v) => { const z = v * 2 - 1, x = (u * 2 - 1) * Math.sqrt(1 - z * z) * (0.094 + 0.018 * z); return [ank[0] + x, 0.022 + (z > 0.5 ? (z - 0.5) * 0.06 : 0), 0.035 + z * 0.29]; }, 8, 16, ac, { ref: [ank[0], -1, 0] }); tube([[ank[0] - 0.055, 0.03, 0.06], [ank[0], 0.13, 0.065], [ank[0] + 0.055, 0.03, 0.06]], 1, INK, { flat: [0.014, 0.004], up: [0, 0.5, 1] }); }
      if (on === 'steigeisen') { for (const [x, z] of [[-0.036, 0.13], [0.036, 0.13], [-0.042, 0.07], [0.042, 0.07], [-0.034, -0.05], [0.034, -0.05]]) limb(fo(x, 0.004, z), fo(x * 1.05, -0.03, z), 0.011, 0.003, STEEL, { n: 7, m: 6, shine: 0.7 }); for (const x of [-0.018, 0.018]) limb(fo(x, 0.01, 0.15), fo(x, -0.008, 0.2), 0.007, 0.002, STEEL, { n: 7, m: 6, shine: 0.7 }); tube([fo(-0.05, 0.02, 0.07), fo(0, 0.1, 0.075), fo(0.05, 0.02, 0.07)], 1, ac, { flat: [0.01, 0.004], up: [0, 0.4, 1] }); tube([fo(-0.05, 0.02, -0.05), fo(-0.05, 0.11, 0), fo(0, 0.13, 0.035), fo(0.05, 0.11, 0), fo(0.05, 0.02, -0.05)], 1, ac, { flat: [0.01, 0.004], up: [0, 0.4, 1] }); }
    }
    if (board) { const n = 30; tube(Array.from({ length: n }, (_, i) => { const t = (i / (n - 1)) * 2 - 1; return [t * 0.76, 0.03 + 0.07 * Math.max(0, (Math.abs(t) - 0.78) / 0.22) ** 2, 0.03]; }), (t) => { const q = Math.abs(t * 2 - 1); return (1 - 0.1 * (1 - q * q)) * (q > 0.8 ? Math.sqrt(Math.max(0.03, 1 - ((q - 0.8) / 0.2) ** 2)) : 1); }, (v) => (Math.abs(v - 0.5) < 0.12 ? a2 || WHITE : Math.abs(v - 0.5) < 0.16 ? INK : ac), { flat: [0.135, 0.012], up: [0, 1, 0], n: 16, shine: 0.6 }); for (const s of [-1, 1]) { ell([fx * s, 0.06, 0.03], [0.065, 0.02, 0.13], INK, { e: 0.5, rot: [0, s * 0.25, 0] }); tube([[fx * s - 0.065, 0.07, 0.05], [fx * s, 0.2, 0.06], [fx * s + 0.065, 0.07, 0.05]], 1, INK, { flat: [0.016, 0.005], up: [0, 0.4, 1] }); } }

    if (board && TX.lgear) label('lgear', (u, v) => [-0.14 + u * 0.28, 0.0435, -0.005 + v * 0.07], [0, -1, 0]);
    // Becken und Oberkörper
    const X = (r) => r.map(([y, x, z, c]) => [Y(y), x * W, z * (0.45 + 0.55 * W), (c || 0) + lean * Math.max(0, (y - 0.8) / 0.6)]);
    loft(X([[0.76, 0.06, 0.06], [0.79, 0.135, 0.1], [0.86, 0.158, 0.113], [0.94, 0.147, 0.106], [0.99, 0.14, 0.1]]), bot, { m: 16, uv: TX.bottom ? (u, v, p) => cell('bottom', 0.5 + (p[0] / (0.16 * W)) * 0.48, (0.99 - (p[1] - dy)) / 0.89, 1) : undefined });
    const t = g.top, puffy = t === 'daunen', shellJ = t === 'hardshell', long = t !== 'shirt', vest = t === 'weste', t2 = vest ? c2('topC', hex('#E9ECEE')) : top, fat = puffy || vest ? 0.022 : shellJ ? 0.014 : t === 'fleece' ? 0.008 : 0, wide = shellJ && g.bottom === 'skihose' ? 0.014 : 0, hem = shellJ ? (wide ? 0.8 : 0.76) : puffy || vest ? 0.82 : 0.84;
    const two = c2('topC', dark(top, 0.66)), lite = c2('topC', mix(top, WHITE, 0.72)), tp = TX.top;
    loft(X([[hem, 0.172 + fat + wide + (shellJ ? 0.014 : 0), 0.118 + fat + wide + (shellJ ? 0.03 : 0)], [hem + 0.06, 0.168 + fat + wide * 0.8 + (shellJ ? 0.008 : 0), 0.117 + fat + wide * 0.8 + (shellJ ? 0.016 : 0)], [1.0, 0.147 + fat, 0.106 + fat], [1.12, 0.168 + fat, 0.117 + fat, 0.004], [1.22, 0.186 + fat, 0.12 + fat, 0.004], [1.295, 0.168 + fat * 0.8, 0.1 + fat * 0.7], [1.34, 0.105, 0.078], [1.37, 0.066, 0.064]]), (u, v, p) => {
      const y = p[1] - dy; if (tp && p[2] - lean > -0.02) return top; if (shellJ) return y > 1.215 ? top : y > 1.2 ? WHITE : y < hem + 0.02 ? two : y > 1.0 ? top : mix(top, two, 0.25);
      if (puffy || vest) return y < hem + 0.025 ? two : top; if (t === 'fleece') return y > 1.18 ? top : y > 1.155 ? lite : two; return y < hem + 0.02 ? dark(top, 0.85) : y > 1.345 ? dark(top, 0.8) : Math.abs(y - 1.13) < 0.018 ? lite : top;
    }, { rip: puffy || vest ? 0.014 : 0, k: 7, m: puffy || vest ? 56 : 34, shine: shellJ ? 0.18 : puffy ? 0.25 : 0, uv: tp ? (u, v, p) => { const y = p[1] - dy, z = p[2] - lean * Math.max(0, (y - 0.8) / 0.6); return cell('top', 0.5 + p[0] / (0.5 * W), (1.4 - y) / (1.4 - hem + 0.02), ss(z, 0.012, 0.05)); } : undefined });
    // Marke auf der Brust, auf der linken Seite der Figur
    if (TX.ltop && !tp) label('ltop', (u, v) => { const x = (0.035 + u * 0.082) * W, y = 1.18 - v * 0.0205, rx = (0.178 + fat) * W, rz = (0.12 + fat + (puffy || vest ? 0.013 : 0)) * (0.45 + 0.55 * W); return [x, Y(y), lean * ((y - 0.8) / 0.6) + 0.008 + rz * Math.max(0, 1 - (x / rx) ** 2.33) ** 0.43]; }, [0, Y(1.17), 0]);
    if (long && !tp) { const zs = [[hem + 0.01, 0.118], [hem + 0.08, 0.1165], [1.0, 0.107], [1.12, 0.1185], [1.22, 0.1215], [1.295, 0.1], [1.34, 0.08]].filter((q) => t !== 'fleece' || q[0] > 1.05); tube(zs.map(([y, z]) => [0, Y(y), (z + fat * (y > 1.25 ? 0.75 : 1) + (puffy || vest ? 0.012 : 0)) * (0.45 + 0.55 * W) + lean * Math.max(0, (y - 0.8) / 0.6) + (y > 1.1 && y < 1.25 ? 0.004 : 0)]), 1, INK, { flat: [0.007, 0.0035], up: [0, 0, 1], n: 8 }); }
    if (long) tube(ring([0, Y(1.375), lean], 0.07, 0.07, 24), 1, shellJ || puffy || vest ? dark(top, 0.9) : t2, { closed: 1, flat: [0.028, 0.011], up: (p) => nor([p[0], 0, p[2] - lean]), n: 10 });
    if (shellJ) { grid((u, v) => { const w = (110 + u * 140) * R; return [0.1 * sin(w) * (1 + 0.15 * sin(v * PI)), Y(1.4 - v * 0.1), lean - 0.02 + 0.105 * cos(w) * (1 + 0.35 * sin(v * PI))]; }, 20, 8, two, { ref: [0, Y(1.35), 0] }); if (!tp) for (const s of [-1, 1]) tube([[0.07 * s, Y(TX.ltop && s > 0 ? 1.145 : 1.17), 0.131 + lean], [0.085 * s, Y(1.08), 0.126 + lean]], 0.004, INK, { n: 6 }); }

    // Arme
    const held = g.hand, sled = g.mate === 'schlitten', hands = { 1: [0.27 * W + 0.03, 0.8, 0.07], [-1]: [-0.27 * W - 0.03, 0.8, 0.07] };
    if (held === 'stoecke') { hands[1] = [0.33 * W + 0.02, 0.99, 0.2]; hands[-1] = [-0.33 * W - 0.02, 0.99, 0.2]; } if (held === 'skistoecke') { hands[1] = [0.33 * W + 0.03, 0.98, 0.2]; hands[-1] = [-0.33 * W - 0.03, 0.98, 0.2]; }
    if (held === 'winken') hands[-1] = [-0.4 * W, 1.6, 0.1]; if (held === 'pickel') hands[-1] = [-0.36 * W, 0.93, 0.16]; if (held === 'karte') { hands[1] = [0.12, 1.06, 0.31]; hands[-1] = [-0.12, 1.06, 0.31]; } if (sled && held !== 'karte') hands[1] = [0.32 * W, 0.78, -0.02];
    for (const s of [-1, 1]) {
      const sh = [0.178 * W * s, Y(1.262), lean], hd = add(hands[s], [0, dy, 0]), el = ik(sh, hd, 0.268, 0.262, held === 'winken' && s < 0 ? [-1, -0.5, 0] : [s * 0.45, -0.5, -0.9]), wr = lerp(el, hd, 0.94), q = 0.5 + 0.5 * W, r0 = (0.055 + fat * 0.6) * q, r1 = (0.044 + fat * 0.5) * q, glove = g.gloves !== 'ohne', gl = hex(g.gloveC), sl = vest ? t2 : top;
      if (long && tp) { const c = c2('sleeveC', top); limb(sh, el, r0 + 0.006, r1 + 0.004, c, { rip: puffy ? 0.011 : 0, k: 4, m: puffy ? 30 : 14, shine: shellJ ? 0.18 : puffy ? 0.25 : 0 }); limb(el, wr, r1 + 0.004, r1 * 0.86, (x) => (x > 0.9 ? dark(c, 0.7) : c), { rip: puffy ? 0.01 : 0, k: 4, m: puffy ? 30 : 14, shine: puffy ? 0.25 : 0 }); }
      else if (long) { limb(sh, el, r0 + 0.006, r1 + 0.004, (x) => (shellJ && x < 0.35 ? top : shellJ ? mix(top, two, 0.25) : t === 'fleece' ? (x < 0.5 ? top : two) : sl), { rip: puffy ? 0.011 : 0, k: 4, m: puffy ? 30 : 14, shine: shellJ ? 0.18 : puffy ? 0.25 : 0 }); limb(el, wr, r1 + 0.004, r1 * 0.86, (x) => (x > 0.9 ? dark(sl, 0.7) : shellJ ? mix(top, two, 0.25) : t === 'fleece' ? two : sl), { rip: puffy ? 0.01 : 0, k: 4, m: puffy ? 30 : 14, shine: puffy ? 0.25 : 0 }); }
      else { limb(sh, el, 0.044 * q, 0.038 * q, skin); limb(el, wr, 0.038 * q, 0.029 * q, skin); limb(sh, lerp(sh, el, 0.58), 0.062 * q, 0.06 * q, (x) => (x > 0.88 ? dark(top, 0.85) : top)); }
      const dir = nor(sub(hd, el)), hc = glove ? gl : skin, big = glove ? (g.gloves === 'faust' ? 1.3 : 1.14) : 1, grip = held !== 'ohne' && held !== 'winken';
      if (glove) limb(lerp(el, hd, 0.84), lerp(el, hd, 0.97), 0.042, 0.044, c2('gloveC', dark(gl, 0.7)), { m: 8 });
      const hc0 = add(hd, mul(dir, 0.012)); ell(hc0, [0.034 * big, 0.042 * big, 0.036 * big], hc); if (!grip) { if (held === 'winken' && s < 0) { for (let i = 0; i < 4; i++) limb(add(hd, [(i - 1.5) * 0.017, 0.03, 0]), add(hd, [(i - 1.5) * 0.027, 0.095 - Math.abs(i - 1.4) * 0.008, 0.004]), 0.0105 * big, 0.0095 * big, hc, { n: 8, m: 8 }); limb(add(hd, [0.03, 0.01, 0]), add(hd, [0.062, 0.042, 0.01]), 0.011 * big, 0.01 * big, hc, { n: 8, m: 8 }); } else { ell(add(hc0, mul(dir, 0.038)), [0.026 * big, 0.036 * big, 0.03 * big], hc); limb(add(hc0, [-s * 0.01, 0, 0.026]), add(hc0, [-s * 0.014, -0.035, 0.042]), 0.0105 * big, 0.01 * big, hc, { n: 8, m: 8 }); } } else { for (let i = 0; i < 4; i++) ell(add(hc0, [0, 0.024 - i * 0.017, 0.03 * big]), [0.03 * big, 0.0095 * big, 0.014 * big], dark(hc, 0.96), { n: 9, m: 7 }); ell(add(hc0, [-s * 0.026, 0.028, 0.012]), [0.012 * big, 0.019 * big, 0.016 * big], hc); }
      hands[s] = hc0;
      if ((held === 'stoecke' || held === 'skistoecke')) { const f = held === 'stoecke' ? [hc0[0] + s * 0.035, 0.0, hc0[2] + 0.07] : [hc0[0] + s * 0.05, 0.0, hc0[2] - 0.34], up = add(hc0, mul(nor(sub(hc0, f)), 0.085)), low = lerp(f, hc0, 0.07); limb(up, lerp(up, f, 0.16), 0.0165, 0.013, INK, { n: 10 }); limb(lerp(up, f, 0.16), lerp(up, f, 0.97), 0.0078, 0.006, (x) => (x > 0.28 && x < 0.33 ? INK : x > 0.58 && x < 0.62 ? INK : x < 0.58 ? ac : STEEL), { n: 9, m: 24, shine: 0.6 }); limb(lerp(up, f, 0.97), f, 0.005, 0.002, STEEL, { n: 7, m: 6 }); ell(low, held === 'stoecke' ? [0.024, 0.005, 0.024] : [0.046, 0.005, 0.046], INK); tube([add(up, [0, -0.02, 0]), add(hc0, [s * 0.046, 0, -0.005]), add(hc0, [0, -0.055, -0.02])], 1, INK, { flat: [0.008, 0.002], up: [s, 0, 0] }); }
    }
    if (held === 'pickel') { const h = hands[-1], b = add(h, [0.01, -0.5, 0.05]), u = add(h, [0, 0.13, -0.012]); limb(u, b, 0.0115, 0.0105, (x) => (x > 0.72 ? INK : ac), { n: 10, m: 20, shine: 0.5 }); limb(b, add(b, [0, -0.06, 0.005]), 0.008, 0.002, STEEL, { n: 8, m: 6 }); tube([[0, -0.035, 0.17], [0, -0.008, 0.11], [0, 0.008, 0.05], [0, 0.01, 0], [0, 0.004, -0.06], [0, 0.0, -0.1]].map((q) => add(u, q)), (k) => (k < 0.5 ? 0.35 + 1.2 * k : 1), STEEL, { flat: [0.011, 0.007], up: [1, 0, 0], shine: 0.9 }); ell(add(u, [0, 0, -0.11]), [0.032, 0.007, 0.022], STEEL, { shine: 0.9, e: 0.5 }); }
    if (held === 'karte') grid((u, v) => [(u - 0.5) * 0.3, Y(1.165) - v * 0.2, 0.35 - v * 0.055 + 0.016 * Math.abs(((u * 4) % 1) - 0.5) * 2], 24, 10, (u, v) => { const k = sin(u * 9 + 2) + cos(v * 8); return Math.abs(v - 0.35 - 0.2 * sin(u * 7)) < 0.045 ? RED : k > 0.9 ? hex('#8CC7EA') : k < -0.5 ? hex('#9CCB84') : hex('#EFE9D2'); }, { ref: [0, Y(1), 1] });

    // Rucksack
    const pk = g.pack; if (pk !== 'ohne') {
      const big = pk === 'gross', run = pk === 'weste', lvs = pk === 'lawinen', zb = lean - 0.118 - fat, hh = big ? 0.24 : run ? 0.12 : 0.18, dd = big ? 0.1 : run ? 0.032 : 0.072, cy = Y(big ? 1.13 : run ? 1.17 : 1.1), ww = (run ? 0.115 : 0.135) * (0.6 + 0.4 * W), p2 = c2('packC', dark(pc, 0.68)), kp = TX.pack && !run;
      ell([0, cy, zb - dd], [ww, hh, dd], (u, v, p) => (p[1] < cy - hh * 0.55 && !kp ? p2 : pc), { e: 0.48, shine: 0.1, n: 36, m: 24, uv: kp ? (u, v, p) => cell('pack', 0.5 - p[0] / (ww * 2.1), (cy + hh - p[1]) / (hh * 2), ss(-(p[2] - zb + dd), 0, dd * 0.5)) : undefined });
      if (TX.lpack && !kp && !run) label('lpack', (u, v) => [0.07 - u * 0.14, cy - hh * (lvs ? 0.68 : 0.12) - v * 0.035, zb - dd * 2.02 - 0.0285], [0, cy, 0]);
      if (!run && kp) { /* Foto statt Deckel und Aussentasche */ } else if (!run) { ell([0, cy - hh * 0.28, zb - dd * 2.02], [ww * 0.78, hh * 0.44, 0.026], p2, { e: 0.5 }); ell([0, cy + hh * 0.93, zb - dd * 0.95], [ww * 0.96, 0.042, dd * 1.06], dark(pc, 0.84), { e: 0.55 }); tube([[0, cy + hh * 0.62, zb - dd * 2.02], [0, cy + hh * 0.2, zb - dd * 2.12]], 1, INK, { flat: [0.008, 0.003], up: [0, 0, 1] }); for (const s of [-1, 1]) ell([s * ww * 1.02, cy - hh * 0.5, zb - dd], [0.018, hh * 0.42, dd * 0.66], p2, { e: 0.55 }); limb([ww * 1.05 + 0.018, cy - hh * 0.55, zb - dd], [ww * 1.05 + 0.018, cy + 0.02, zb - dd], 0.03, 0.028, hex('#3FA9C9'), { shine: 0.7 }); limb([ww * 1.05 + 0.018, cy + 0.045, zb - dd], [ww * 1.05 + 0.018, cy + 0.068, zb - dd], 0.019, 0.019, INK, { m: 8 }); }
      if (big) { limb([-ww * 0.95, cy - hh - 0.045, zb - dd], [ww * 0.95, cy - hh - 0.045, zb - dd], 0.05, 0.05, (x) => (Math.abs(x - 0.25) < 0.035 || Math.abs(x - 0.75) < 0.035 ? INK : hex('#E0A63A'))); }
      if (lvs) { limb([-0.06, cy - hh * 0.5, zb - dd * 2 - 0.036], [-0.06, cy + hh * 1.25, zb - dd * 2 - 0.02], 0.0105, 0.0105, STEEL, { shine: 0.7, n: 9 }); ell([-0.06, cy + hh * 1.45, zb - dd * 2 - 0.016], [0.058, 0.07, 0.014], RED, { e: 0.6, shine: 0.4 }); tube([[0.05, cy - hh * 0.5, zb - dd * 2 - 0.034], [0.05, cy + hh * 1.2, zb - dd * 2 - 0.02]], 0.011, hex('#F2C230'), { n: 8 }); }
      for (const s of [-1, 1]) { const pf = puffy || vest ? 0.014 : 0, z = 0.123 + fat + lean + pf, sx = 0.092 * (0.5 + 0.5 * W); tube([[s * sx * 0.95, cy + hh * 0.55, zb], [s * sx, Y(1.3) + fat, lean - 0.075], [s * sx, Y(1.337) + fat + pf, lean - 0.005], [s * sx * 1.02, Y(1.3) + fat + pf, lean + 0.088 + pf], [s * sx * 1.06, Y(1.21), z + 0.006], [s * sx * 1.2, Y(1.1), z - 0.002], [s * sx * 1.55, Y(1.01), lean + 0.07 + fat + pf], [s * (0.155 + fat) * W, Y(0.97), lean - 0.03], [s * ww, cy - hh * 0.6, zb]], 1, p2, { flat: [0.021, 0.008], up: (p) => nor([p[0] * 0.7, p[1] > Y(1.28) ? 0.14 : 0, p[2] - lean]), n: 10 }); if (run) limb([s * sx * 1.1, Y(1.1), z + 0.018], [s * sx * 1.1, Y(1.19), z + 0.018], 0.021, 0.02, hex('#D9EEF5'), { shine: 0.6 }); }
      tube([[-0.09, Y(1.2), 0.13 + fat + lean], [0, Y(1.196), 0.139 + fat + lean], [0.09, Y(1.2), 0.13 + fat + lean]], 1, INK, { flat: [0.007, 0.003], up: [0, 0, 1] }); if (lvs) ell([0.098, Y(1.16), 0.146 + fat + lean], [0.014, 0.036, 0.013], RED, { e: 0.6 });
      if (!run) { tube(ring([0, Y(0.92), lean * 0.4], (0.162 + fat) * W, (0.117 + fat) * (0.45 + 0.55 * W), 40), 1, p2, { closed: 1, flat: [0.017, 0.006], up: (p) => nor([p[0], 0, p[2]]), n: 10 }); ell([0, Y(0.92), (0.123 + fat) * (0.45 + 0.55 * W) + lean * 0.4], [0.024, 0.016, 0.008], INK, { e: 0.5 }); }
    }
    // Am Körper
    const ex = g.extra || [], bz = 0.126 + fat + lean;
    if (ex.includes('gurt')) { const gy = Y(0.875), o = fat + 0.012; tube(ring([0, gy, 0], (0.16 + o) * W, (0.116 + o) * (0.45 + 0.55 * W), 40), 1, ac, { closed: 1, flat: [0.02, 0.007], up: (p) => nor([p[0], 0, p[2]]), n: 10 }); for (const L of legs) { const c = lerp(L.hip, L.knee, 0.3); tube(ring(c, 0.07 * (0.55 + 0.45 * W) * wideLeg + 0.016, 0.07 * (0.55 + 0.45 * W) * wideLeg + 0.016, 26, (w) => 0.02 * sin(w) * L.s), 1, ac, { closed: 1, flat: [0.015, 0.006], up: (p) => nor([p[0] - c[0], 0, p[2] - c[2]]), n: 9 }); } tube([[0, gy + 0.02, 0.14 + o], [0, gy - 0.03, 0.158 + o], [0, gy - 0.08, 0.13 + o]], 0.008, INK); for (const [s, n] of [[-1, 4], [1, 4]]) for (let i = 0; i < n; i++) { const w = s * (62 + i * 15) * R, x = (0.178 + o) * W * sin(w), z = (0.13 + o) * cos(w); tube(Array.from({ length: 14 }, (_, k) => { const q = (k / 14) * 2 * PI; return [x + 0.004 * s, gy - 0.052 + 0.03 * cos(q), z + 0.017 * sin(q)]; }), 0.0045, [RED, hex('#2E7DD1'), hex('#F2B824'), STEEL][i], { closed: 1, n: 6, shine: 0.8 }); } }
    if (ex.includes('seil')) for (let k = 0; k < 6; k++) { const o = fat + 0.022 + (k % 2) * 0.012 + (pk !== 'ohne' ? 0.01 : 0), sh = (k - 2.5) * 0.013, n = 44; tube(Array.from({ length: n }, (_, i) => { const w = (i / n) * 2 * PI, y = 1.1 + 0.235 * cos(w) + sh * 0.5, x = -(0.16 + 0.03) * W * 0.86 * cos(w) * -1 + sh, back = (pk === 'ohne' ? 0.118 : 0.3) + o; return [x, Y(y), lean + (sin(w) > 0 ? (0.122 + o) * sin(w) ** 0.6 : -back * Math.abs(sin(w)) ** 0.6)]; }), 0.0095, (v) => (Math.round(v * 60) % 5 === 0 ? WHITE : ac), { closed: 1, n: 8 }); }
    if (ex.includes('lvs')) { ell([0.045, Y(1.06), bz + 0.012], [0.032, 0.048, 0.016], hex('#F2C230'), { e: 0.5, shine: 0.3 }); ell([0.045, Y(1.072), bz + 0.028], [0.021, 0.018, 0.003], INK, { e: 0.5 }); tube([[0.045, Y(1.1), bz + 0.006], [0.09, Y(1.22), bz - 0.006], [0.1, Y(1.31), lean + 0.07]], 1, INK, { flat: [0.009, 0.003], up: [0, 0, 1] }); tube([[0.014, Y(1.06), bz + 0.004], [-0.1, Y(1.06), bz - 0.014], [-0.16 * W, Y(1.05), lean + 0.05]], 1, INK, { flat: [0.009, 0.003], up: [0, 0, 1] }); }
    if (ex.includes('kamera')) { const cz = bz + 0.03; for (const s of [-1, 1]) tube([[s * 0.046, Y(1.085), cz], [s * 0.07, Y(1.22), bz + 0.006], [s * 0.066, Y(1.34), lean + 0.05], [s * 0.05, Y(1.365), lean - 0.05]], 1, INK, { flat: [0.009, 0.003], up: [0, 0, 1] }); ell([0, Y(1.065), cz], [0.055, 0.036, 0.024], [0.17, 0.18, 0.2], { e: 0.4, shine: 0.3 }); ell([0, Y(1.1), cz], [0.018, 0.012, 0.018], [0.17, 0.18, 0.2], { e: 0.5 }); limb([0, Y(1.063), cz + 0.02], [0, Y(1.063), cz + 0.045], 0.026, 0.025, INK, { m: 10 }); ell([0, Y(1.063), cz + 0.069], [0.018, 0.018, 0.004], [0.2, 0.32, 0.55], { shine: 1 }); }
    head(A, g, skin, hair);

    // Begleitung
    if (g.mate === 'hund') dog(-0.56, 0.06);
    if (sled) sledge(hands[1]);
    ground(a.sport, g);
    V3.count = P.length / 3;
    return { p: new Float32Array(P), n: new Float32Array(N), c: new Float32Array(C), t: new Float32Array(T), i: P.length / 3 > 65535 ? new Uint32Array(I) : new Uint16Array(I) };
  };

  // Berner Sennenhund, sitzend
  function dog(x, z) {
    const B = [0.1, 0.095, 0.1], Br = hex('#A5592A'), Wh = WHITE, at = (a, b, c) => [x + a, b, z + c];
    ell(at(0, 0.19, -0.1), [0.115, 0.15, 0.15], B); limb(at(0, 0.2, -0.06), at(0, 0.4, 0.04), 0.115, 0.085, B); ell(at(0, 0.3, 0.085), [0.062, 0.12, 0.05], Wh);
    for (const s of [-1, 1]) { limb(at(s * 0.062, 0.3, 0.06), at(s * 0.066, 0.045, 0.095), 0.042, 0.032, (t) => (t > 0.72 ? Wh : t > 0.5 ? Br : B)); ell(at(s * 0.066, 0.026, 0.118), [0.036, 0.026, 0.05], Wh); ell(at(s * 0.108, 0.1, -0.05), [0.05, 0.085, 0.1], B); ell(at(s * 0.12, 0.025, 0.04), [0.036, 0.025, 0.06], Br); ell(at(s * 0.1, 0.545, 0.035), [0.024, 0.072, 0.045], B, { rot: [0.1, 0, s * 0.35] }); ell(at(s * 0.038, 0.6, 0.118), [0.0125, 0.0135, 0.008], [0.1, 0.06, 0.04], { shine: 1 }); ell(at(s * 0.035, 0.604, 0.127), [0.0035, 0.0035, 0.002], [1, 1, 1]); ell(at(s * 0.04, 0.63, 0.1), [0.014, 0.01, 0.01], Br); ell(at(s * 0.055, 0.55, 0.095), [0.03, 0.028, 0.04], Br); }
    ell(at(0, 0.57, 0.04), [0.092, 0.092, 0.095], B); ell(at(0, 0.61, 0.105), [0.016, 0.055, 0.03], Wh); ell(at(0, 0.54, 0.145), [0.045, 0.036, 0.055], Wh); ell(at(0, 0.557, 0.196), [0.019, 0.014, 0.012], [0.06, 0.05, 0.05], { shine: 1 }); ell(at(0, 0.5, 0.165), [0.018, 0.022, 0.008], [0.9, 0.42, 0.45]);
    tube([at(0, 0.09, -0.2), at(0.04, 0.05, -0.3), at(0.12, 0.045, -0.33), at(0.2, 0.06, -0.29)], (t) => 0.04 * (1 - 0.45 * t), (v) => (v > 0.8 ? Wh : B), { n: 10 }); tube(ring(at(0, 0.44, 0.045), 0.088, 0.085, 26, (w) => -0.022 * cos(w)), 1, RED, { closed: 1, flat: [0.013, 0.006], up: (p) => nor([p[0] - x, 0, p[2] - z - 0.045]) }); ell(at(0, 0.402, 0.142), [0.015, 0.017, 0.008], hex('#F2C230'), { shine: 1 });
  }
  function sledge(h) {
    const x = 0.5, z0 = -0.12; for (const s of [-1, 1]) { tube([[x + s * 0.13, 0.03, z0 - 0.36], [x + s * 0.13, 0.016, z0 - 0.2], [x + s * 0.13, 0.014, z0 + 0.2], [x + s * 0.13, 0.05, z0 + 0.36], [x + s * 0.125, 0.15, z0 + 0.45], [x + s * 0.12, 0.24, z0 + 0.42]], 1, WOOD, { flat: [0.014, 0.011], up: [0, 1, 0], n: 10 }); for (const z of [-0.24, 0.02, 0.27]) limb([x + s * 0.13, 0.02, z0 + z], [x + s * 0.115, 0.22, z0 + z], 0.013, 0.013, WOOD, { n: 8 }); }
    for (let i = 0; i < 6; i++) ell([x - 0.125 + i * 0.05, 0.245, z0], [0.021, 0.01, 0.36], i % 2 ? WOOD : mix(WOOD, WHITE, 0.15), { e: 0.4 }); for (const z of [-0.24, 0.02, 0.27]) ell([x, 0.226, z0 + z], [0.15, 0.011, 0.018], dark(WOOD, 0.8), { e: 0.4 }); limb([x - 0.14, 0.22, z0 + 0.43], [x + 0.14, 0.22, z0 + 0.43], 0.012, 0.012, WOOD);
    tube([[x - 0.1, 0.22, z0 + 0.44], lerp([x - 0.1, 0.22, z0 + 0.44], h, 0.35), lerp([x - 0.1, 0.22, z0 + 0.44], h, 0.7), h].map((p, i) => (i === 1 ? add(p, [0, -0.06, 0.03]) : p)), 0.006, RED, { n: 6 });
  }
  const SNOW = ['ski', 'skitour', 'snowboard', 'schneeschuh', 'winterwandern'];
  V3.snowy = (s) => SNOW.includes(s);
  function ground(sport, g) {
    const snow = SNOW.includes(sport), rock = sport === 'klettern' || sport === 'klettersteig', c = snow ? hex('#F2F7FB') : rock ? hex('#A9A69E') : hex('#86B85C'), side = snow ? hex('#C6D8E6') : rock ? hex('#77736B') : hex('#8A6A45'), rad = g.mate === 'velo' || ['ski', 'tourenski', 'langlauf'].includes(g.feet) ? 1.02 : g.mate !== 'ohne' ? 0.95 : 0.86;
    // Dunkler Fleck unter den Füssen statt gerechnetem Schatten
    const sh = (x, z) => 1 - 0.42 * Math.exp(-((x / 0.26) ** 2 + ((z - 0.02) / 0.22) ** 2)) - (g.mate !== 'ohne' ? 0.3 * Math.exp(-(((x - (g.mate === 'hund' ? -0.56 : 0.5)) / (g.mate === 'velo' ? 0.1 : 0.17)) ** 2 + ((z + 0.02) / (g.mate === 'velo' ? 0.6 : 0.3)) ** 2)) : 0);
    grid((u, v) => { const w = u * 2 * PI, r = rad * v; return [r * sin(w), -0.002 - 0.02 * v ** 8, r * cos(w)]; }, 64, 22, (u, v, p) => mul(mix(c, mul(c, 0.93), (sin(p[0] * 23) * cos(p[2] * 19) + 1) / 2), sh(p[0], p[2])), { wrap: 1, ref: [0, -5, 0] });
    grid((u, v) => { const w = u * 2 * PI, r = rad * (1 - 0.1 * v * v) + (v === 0 ? 0 : 0.006); return [r * sin(w), -0.022 - v * 0.1, r * cos(w)]; }, 64, 4, (u, v) => mix(snow ? WHITE : c, side, v * 3), { wrap: 1, ref: [0, -0.05, 0] });
    const pine = (x, z, s) => { limb([x, 0, z], [x, 0.1 * s, z], 0.02 * s, 0.018 * s, hex('#6B4A2E'), { n: 8, m: 6 }); for (let i = 0; i < 3; i++) grid((u, v) => { const w = u * 2 * PI, r = (0.12 - i * 0.03) * s * v; return [x + r * sin(w), (0.24 + i * 0.1 - v * 0.15 + 0.01 * sin(w * 7) * v) * s, z + r * cos(w)]; }, 18, 5, (u, v) => (snow && v < 0.55 ? WHITE : mix(hex('#3C7A4B'), hex('#27573A'), v)), { wrap: 1, ref: [x, 0.1, z] }); };
    const stone = (x, z, s) => ell([x, 0.3 * s, z], [s, 0.62 * s, 0.8 * s], rock || snow ? hex('#8F8C86') : hex('#A5A29A'), { e: 0.75, rot: [0.2, x * 9, 0.1] });
    const k = rad / 0.86; if (g.mate !== 'hund') pine(-0.68 * k, -0.24 * k, 0.95); if (g.mate !== 'schlitten') pine(0.66 * k, -0.36 * k, 0.7); stone(0.62 * k, 0.3 * k, 0.05); stone(-0.52 * k, 0.5 * k, 0.035);
    if (!snow && !rock) for (let i = 0; i < 22; i++) { const w = i * 2.4, r = rad * (0.6 + 0.3 * ((i * 0.37) % 1)), x = r * sin(w), z = r * cos(w); if (i % 3) limb([x, 0, z], [x + 0.008, 0.034, z], 0.005, 0.001, hex('#5E9440'), { n: 5, m: 4 }); else ell([x, 0.03, z], [0.011, 0.008, 0.011], [hex('#F6E05E'), WHITE, hex('#E86A92')][i % 9 / 3], { n: 7, m: 5 }); }
  }

  // Bausteine für die echte Figur (js/figurzeug.js)
  V3.kit = { begin: (tx) => { P = []; N = []; C = []; I = []; T = []; TX = tx || {}; }, mark: () => P.length, move: (s, f, g) => { for (let i = s; i < P.length; i += 3) { const p = f([P[i], P[i + 1], P[i + 2]]), n = g([N[i], N[i + 1], N[i + 2]]); for (let k = 0; k < 3; k++) { P[i + k] = p[k]; N[i + k] = n[k]; } } }, end: () => ({ p: new Float32Array(P), n: new Float32Array(N), c: new Float32Array(C), t: new Float32Array(T), i: new Uint32Array(I) }), head: (h, r) => { H = h; HR = r; }, grid, ell, limb, tube, ring, label, cell, hats, dog, sledge, snow: SNOW };

  // ---------- Zeichnen ----------
  const VS = 'attribute vec3 p,n;attribute vec4 c;attribute vec3 t;varying vec3 vt;uniform mat4 m;uniform vec3 eye;varying vec3 vn,vv;varying vec4 vc;varying float vy;void main(){vn=n;vc=c;vt=t;vv=eye-p;vy=p.y;gl_Position=m*vec4(p,1.);}';
  const FS = 'precision mediump float;varying vec3 vn,vv;varying vec4 vc;varying float vy;uniform vec3 L;varying vec3 vt;uniform sampler2D tx;void main(){vec3 base=vc.rgb;float am=0.;if(vt.z>.004){vec4 q=texture2D(tx,vt.xy);if(vt.z>1.5){if(q.a<.4)discard;base=q.rgb;}else{am=vt.z*q.a;base=mix(base,q.rgb,am);}}vec3 n=normalize(vn),v=normalize(vv);if(dot(n,v)<-.12)n=-n;float d=dot(n,L),k=smoothstep(-.35,1.,d),h=n.y*.5+.5;vec3 amb=mix(vec3(.56,.53,.57),vec3(.66,.72,.8),h);vec3 li=amb*.78+vec3(1.,.95,.86)*k*.62;li=mix(li,vec3(1.02),am*.42);vec3 col=base*li;float f=pow(1.-max(dot(n,v),0.),3.2);col+=f*.2*vec3(.75,.88,1.)*(.35+h*.65);vec3 r=normalize(L+v);col+=vc.a*(pow(max(dot(n,r),0.),48.)*.75+pow(max(dot(n,r),0.),9.)*.12);gl_FragColor=vec4(col,1.);}';
  // Eine Zeichenfläche mit eigener Grafik-Verbindung: { cv, load(Figur), draw(Kamera, Breite, Höhe), lost() }. null = das Gerät kann kein WebGL
  V3.view = () => {
  let cnt = 0, typ, lost = false; const cv = document.createElement('canvas'); cv.className = 'av-cv';
  const gl = cv.getContext('webgl', { antialias: true, alpha: true, powerPreference: 'low-power' }); if (!gl) return null;
  cv.addEventListener('webglcontextlost', () => { lost = true; }); gl.getExtension('OES_element_index_uint');
  const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, prog = gl.createProgram(); gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const bufs = [0, 1, 2, 3, 4].map(() => gl.createBuffer()), at = (n) => gl.getUniformLocation(prog, n), U = { m: at('m'), eye: at('eye'), L: at('L') }; gl.useProgram(prog); gl.enable(gl.DEPTH_TEST);
  const tex = gl.createTexture(); let ver = -1; gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.generateMipmap(gl.TEXTURE_2D);
  // pic = { cv, ver }: das Bild mit Gesicht, Kleidern und Schriftzügen, nur neu laden, wenn es sich geändert hat
  const load = (m, pic) => {
    if (pic && pic.ver !== ver) { ver = pic.ver; gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic.cv); gl.generateMipmap(gl.TEXTURE_2D); }
    [[m.p, 'p', 3], [m.n, 'n', 3], [m.c, 'c', 4], [m.t, 't', 3]].forEach(([d, nm, k], i) => { gl.bindBuffer(gl.ARRAY_BUFFER, bufs[i === 3 ? 4 : i]); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); const l = gl.getAttribLocation(prog, nm); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[3]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.i, gl.DYNAMIC_DRAW); cnt = m.i.length; typ = m.i instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  };
  /* cam: yaw (Drehung), pitch, y (Blickhöhe), h (sichtbare Höhe), x, w (Mindestbreite im Bild) */
  const draw = (cam, w, h) => {
    if (lost) return; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const fov = 24 * R, asp = w / h, vis = Math.max(cam.h, (cam.w || 0) / asp), D = vis / 2 / Math.tan(fov / 2), cp = cos(cam.pitch), tg = [cam.x || 0, cam.y, 0], eye = add(tg, [D * sin(cam.yaw) * cp, D * sin(cam.pitch), D * cos(cam.yaw) * cp]), z = nor(sub(eye, tg)), x = nor(cross([0, 1, 0], z)), y = cross(z, x), f = 1 / Math.tan(fov / 2), n = 0.2, F = D + 6, a = -(F + n) / (F - n), b = (-2 * F * n) / (F - n);
    const t = [-dot(x, eye), -dot(y, eye), -dot(z, eye)], s = f / asp, m = new Float32Array([s * x[0], f * y[0], a * z[0], -z[0], s * x[1], f * y[1], a * z[1], -z[1], s * x[2], f * y[2], a * z[2], -z[2], s * t[0], f * t[1], a * t[2] + b, -t[2]]);
    // Das Licht dreht mit der Kamera, damit das Gesicht nie im Dunkeln liegt
    const L = nor(add(add(mul(x, -0.55), mul(y, 0.75)), mul(z, 0.75)));
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(U.m, false, m); gl.uniform3fv(U.eye, eye); gl.uniform3fv(U.L, L); gl.drawElements(gl.TRIANGLES, cnt, typ, 0);
  };
  return { cv, load, draw, lost: () => lost };
  };
})();
