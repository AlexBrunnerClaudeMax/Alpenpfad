/* Avatar, Teil 6: Bewegung. Der Körper wird nicht neu gerechnet, sondern an seinen Gelenken bewegt: 47 Gelenke, jeder Punkt
   hängt an bis zu vier davon (rig), die Grafikkarte rechnet die Punkte. Geplant wird mit einfacher Physik:
   Füsse und Stockspitzen stehen fest am Boden, das Becken sitzt nie höher, als das Standbein reicht, in der Kurve
   passt die Neigung zu Tempo und Radius, Haare und Rucksack pendeln nach. */
(function () {
  'use strict';
  const AP = window.AP, F = AP.figur; if (!F) return;
  const { add, sub, mul, dot, cross, nor, lerp, ss, clamp, mv, tr, axis, mm } = F.m, PI = Math.PI, R = PI / 180, sin = Math.sin, cos = Math.cos, max = Math.max, min = Math.min, abs = Math.abs, hyp = Math.hypot;
  const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1], arc = (a, b) => { a = nor(a); b = nor(b); const k = cross(a, b), s = hyp(...k); return s < 1e-7 ? ID : axis(k, Math.atan2(s, dot(a, b))); };
  const X = (w) => axis([1, 0, 0], w), Y = (w) => axis([0, 1, 0], w), Z = (w) => axis([0, 0, 1], w), at = (m, p) => add(mv(m.r, p), m.t), about = (r, p, q = p) => ({ r, t: sub(q, mv(r, p)) }), com = (a, b) => ({ r: mm(a.r, b.r), t: at(a, b.t) });
  const part = (r, f) => { const c = clamp((r[0] + r[4] + r[8] - 1) / 2, -1, 1), w = Math.acos(c); return w < 1e-5 ? ID : axis([r[7] - r[5], r[2] - r[6], r[3] - r[1]], w * f); };
  const knee = (a, b, l1, l2, hint) => { const d = sub(b, a), L = min(hyp(...d), (l1 + l2) * 0.9995), t = nor(d), x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(max(0, l1 * l1 - x * x)), q = nor(sub(hint, mul(t, dot(hint, t)))); return add(add(a, mul(t, x)), mul(q, h)); };

  // ---------- Gelenke: 36 echte und 11 für Schuhe, Ski, Augen, Haare, Rucksack, Hund ----------
  const EXTRA = ['fix', 'eye1', 'eye-1', 'toe1', 'toe-1', 'deck1', 'deck-1', 'hair', 'pack', 'dogA', 'dogB'];
  let MAP = null; // Knochen im Körper -> Platz in der Liste. Finger gehen mit der Hand mit
  const map = (D) => { if (MAP) return MAP; const ix = {}, of = []; let n = 0; D.bones.forEach((b, i) => { if (/^finger/.test(b)) of[i] = ix['wrist' + b.slice(-2)]; else { ix[b] = n; of[i] = n++; } }); EXTRA.forEach((e) => { ix[e] = n++; }); return (MAP = { ix, of, n }); };
  F.joints = () => 47;

  // Anteile für locker sitzende Kleider: über die Nachbarn geglättet, damit nichts knickt
  let soft = null;
  const softW = (D) => {
    if (soft) return soft; const M = map(D), n = D.nb, C = 36; let a = new Float32Array(n * C), b = new Float32Array(n * C); for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) a[v * C + M.of[D.bi[v * 4 + k]]] += D.bw[v * 4 + k];
    for (let it = 0; it < 6; it++) { for (let v = 0; v < n; v++) { const s = D.no[v], e = D.no[v + 1], o = v * C; for (let c = 0; c < C; c++) { let x = 0; for (let i = s; i < e; i++) x += a[D.nl[i] * C + c]; b[o + c] = a[o + c] * 0.4 + (x / (e - s)) * 0.6; } } [a, b] = [b, a]; }
    const ji = new Uint8Array(n * 4), jw = new Float32Array(n * 4); for (let v = 0; v < n; v++) top4(a, v * C, C, ji, jw, v * 4); return (soft = { ji, jw });
  };
  const top4 = (a, o, C, ji, jw, q) => { let s = 0; for (let k = 0; k < 4; k++) { let m = 0, c = 0; for (let i = 0; i < C; i++) { if (a[o + i] <= m) continue; let used = false; for (let z = 0; z < k; z++) if (ji[q + z] === i && jw[q + z] > 0) used = true; if (!used) { m = a[o + i]; c = i; } } ji[q + k] = c; jw[q + k] = m; s += m; } for (let k = 0; k < 4; k++) jw[q + k] /= s || 1; };

  /* Jeden Punkt an Gelenke hängen. m: Ergebnis von F.build */
  F.rig = (m) => {
    if (m.rigged) return m; const D = F.data(), M = map(D), ix = M.ix, W = m.W, n = D.nb, S = softW(D), tmp = new Float32Array(36), P = W.pos;
    // Nächste Stelle am Körper, ohne Arme: für Träger, Gurte und lange Säume
    const G = 0.05, grid = new Map(), key = (x, y, z) => (Math.floor(x / G) + 64) + (Math.floor(y / G) + 64) * 128 + (Math.floor(z / G) + 64) * 16384; for (let v = 0; v < n; v++) { if (D.part[v * 6] + D.part[v * 6 + 1] > 0.3 || D.part[v * 6 + 4] > 0.6) continue; const k = key(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(v); }
    const near = (x, y, z, ji, jw, q) => { let best = [], r = 1; for (; r < 7; r++) { best = []; const c = [Math.floor(x / G) + 64, Math.floor(y / G) + 64, Math.floor(z / G) + 64]; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let d = -r; d <= r; d++) { const L = grid.get(c[0] + a + (c[1] + b) * 128 + (c[2] + d) * 16384); if (L) for (const v of L) { const e = (P[v * 3] - x) ** 2 + (P[v * 3 + 1] - y) ** 2 + (P[v * 3 + 2] - z) ** 2; if (best.length < 6) { best.push([e, v]); best.sort((s, t) => s[0] - t[0]); } else if (e < best[5][0]) { best[5] = [e, v]; best.sort((s, t) => s[0] - t[0]); } } } if (best.length > 3) break; }
      tmp.fill(0); for (const [e, v] of best) { const w = 1 / (e + 2e-4); for (let k = 0; k < 4; k++) tmp[S.ji[v * 4 + k]] += w * S.jw[v * 4 + k]; } if (!best.length) tmp[ix.spine02] = 1; top4(tmp, 0, 36, ji, jw, q); };
    const A = {}; for (const L of W.legs) A[L.s] = L; const chin = at(W.M[D.B.head], W.hd('head'))[1], low = (t, s) => (s > 0 ? t + '.L' : t + '.R'), zone = (b, v) => { let r = 'near'; for (const g of b.rg) { if (g[0] > v) break; r = g[1]; } return r; };
    const dog = (x, y, z) => { const u = clamp((0.27 - y) / 0.1, 0, 1); return [[(x + 0.62) * (z - 0.02) > 0 ? 'dogA' : 'dogB', u], ['fix', 1 - u]]; };
    for (const b of m.B) {
      const c = b.p.length / 3, ji = new Uint8Array(c * 4), jw = new Float32Array(c * 4), set = (v, L) => { L.forEach(([k, w], i) => { ji[v * 4 + i] = ix[k]; jw[v * 4 + i] = w; }); };
      const boot = (v, s) => { const L = A[s], y = b.p[v * 3 + 1] - L.ank[1], dx = b.p[v * 3] - L.ank[0], dz = b.p[v * 3 + 2] - L.ank[2], z = dz * cos(L.yaw) + dx * sin(L.yaw), t = W.ski ? 0 : ss(z, W.ball - 0.03, W.ball + 0.03), u = W.ski ? ss(y, 0.0, 0.1) * 0.85 : ss(y, -0.01, 0.06); set(v, [[low('foot', s), (1 - t) * (1 - u)], ['toe' + s, t * (1 - u)], [low('lowerleg02', s), u]]); };
      if (b.src) { const s = b.src, hard = b.tight; for (let v = 0; v < c; v++) { const a = s[v * 3]; if (a < 0) { near(b.p[v * 3], b.p[v * 3 + 1], b.p[v * 3 + 2], ji, jw, v * 4); continue; } const q = s[v * 3 + 1], f = s[v * 3 + 2]; tmp.fill(0); for (const [o, w] of [[a, 1 - f], [q, f]]) if (w > 0) for (let k = 0; k < 4; k++) { if (hard) tmp[M.of[D.bi[o * 4 + k]]] += w * D.bw[o * 4 + k]; else tmp[S.ji[o * 4 + k]] += w * S.jw[o * 4 + k]; } top4(tmp, 0, 36, ji, jw, v * 4); } }
      else if (b.kind === 1) { for (let v = 0; v < c; v++) { const o = D.rv[v]; tmp.fill(0); for (let k = 0; k < 4; k++) tmp[M.of[D.bi[o * 4 + k]]] += D.bw[o * 4 + k]; top4(tmp, 0, 36, ji, jw, v * 4); } }
      else if (b.kind === 4) for (let v = 0; v < c; v++) set(v, [[b.p[v * 3] > W.eyeC[0][0] * 0.5 + W.eyeC[1][0] * 0.5 ? 'eye1' : 'eye-1', 1]]);
      else if (b.kind === 6 && b.hang) for (let v = 0; v < c; v++) { const h = ss(chin + 0.005 - b.p[v * 3 + 1], 0, 0.16); set(v, [['head', 1 - h], ['hair', h * 0.55], ['spine01', h * 0.45]]); }
      else if (b.kind === 6 || b.kind === 3 || b.rb === 'head') for (let v = 0; v < c; v++) set(v, [['head', 1]]);
      else if (b.rb === 'dog') for (let v = 0; v < c; v++) { const o = b.kind === 5 ? b.r : b.p; set(v, dog(o[v * 3], o[v * 3 + 1], o[v * 3 + 2])); }
      else if (b.rb === 'fix' || !b.rg) for (let v = 0; v < c; v++) set(v, [['fix', 1]]);
      else { let gi = -1, z = 'near'; for (let v = 0; v < c; v++) { while (gi + 1 < b.rg.length && b.rg[gi + 1][0] <= v) z = b.rg[++gi][1]; if (z === 'near') near(b.p[v * 3], b.p[v * 3 + 1], b.p[v * 3 + 2], ji, jw, v * 4); else if (z === 'boot1' || z === 'boot-1') boot(v, z === 'boot1' ? 1 : -1); else if (z === 'hand1') set(v, [['wrist.L', 1]]); else if (z === 'hand-1') set(v, [['wrist.R', 1]]); else if (z === 'foot1') set(v, [['foot.L', 1]]); else if (z === 'foot-1') set(v, [['foot.R', 1]]); else if (z === 'map') { const u = clamp(0.5 + b.p[v * 3] * 3, 0, 1); set(v, [['wrist.L', u], ['wrist.R', 1 - u]]); } else set(v, [[z, 1]]); } }
      b.jb = ji; b.jw = jw; if (b.kind === 1 || (b.kind === 3 && b.small)) b.bl = lids(b, W);
    }
    m.rigged = true; return m;
  };
  // Lidschlag: das Oberlid dreht sich über den Augapfel, bis es auf dem Unterlid liegt
  const lids = (b, W) => {
    const o = new Float32Array(b.p.length), I3 = tr(W.headM.r), Re = W.eyeR, N = 9, A = 52 * R; if (!W.lid) { const sk = W.pos, D = F.data(); W.lid = W.eyeC.map((E) => { const up = new Array(N).fill(9), lo = new Array(N).fill(-9); for (let v = 0; v < D.nb; v++) { if (D.part[v * 6 + 4] < 0.5) continue; const q = mv(I3, sub([sk[v * 3], sk[v * 3 + 1], sk[v * 3 + 2]], E)), r = hyp(...q); if (r > Re * 1.2 || r < Re * 0.9 || q[2] < Re * 0.25) continue; const e = Math.atan2(q[1], q[2]), i = Math.round(((Math.asin(clamp(q[0] / r, -1, 1)) + A) / (2 * A)) * (N - 1)); if (i < 0 || i >= N) continue; if (e > 0.02) up[i] = min(up[i], e); else lo[i] = max(lo[i], e); } const fill = (x, bad, d) => { const ok = x.map((y, i) => [y, i]).filter((y) => abs(y[0]) < 2); return x.map((y, i) => (abs(y) < 2 ? y : ok.length ? ok.reduce((p, q) => (abs(q[1] - i) < abs(p[1] - i) ? q : p))[0] * 0.75 : d)); }; const sm = (x) => x.map((y, i) => (x[max(0, i - 1)] + 2 * y + x[min(N - 1, i + 1)]) / 4); return { up: sm(fill(up, 9, 0.35)), lo: sm(fill(lo, -9, -0.3)) }; }); }
    for (let v = 0; v < b.p.length / 3; v++) { const p = [b.p[v * 3], b.p[v * 3 + 1], b.p[v * 3 + 2]]; for (let s = 0; s < 2; s++) { const E = W.eyeC[s], q = mv(I3, sub(p, E)), r = hyp(...q), lash = b.kind === 3; if (r > Re * 2.3 || q[2] < 0) continue; const a = Math.asin(clamp(q[0] / r, -1, 1)), u = clamp(((a + A) / (2 * A)) * (N - 1), 0, N - 1.001), i = Math.floor(u), L = W.lid[s], g = (x) => x[i] + (x[i + 1] - x[i]) * (u - i), eu = g(L.up), el = g(L.lo), e = Math.atan2(q[1], q[2]), md = (eu + el) / 2, side = 1 - ss(abs(a), A * 1.15, A * 1.75), far = lash ? 1 : 1 - ss(r, Re * 1.1, Re * 1.6); if (e < md) { if (!lash && e > el - 0.5) { const w = -0.1 * (eu - el) * (1 - ss(el - e, 0, 0.5)) * side * far; turn(w, 0); } break; }
      turn((eu - el) * 1.05 * (lash ? 1 : 1 - ss(e, eu + 0.04, eu + 0.62)) * side * far, 0.0006); break;
      function turn(w, out) { const y = q[1] * cos(w) - q[2] * sin(w), z = q[1] * sin(w) + q[2] * cos(w), k = max(1, (Re * 1.02 + out) / max(1e-4, hyp(q[0], y, z))), d = mv(W.headM.r, sub([q[0] * k, y * k, z * k], q)), f = min(1, abs(w) / 0.05); for (let c = 0; c < 3; c++) o[v * 3 + c] = d[c] * f; } } }
    return o;
  };

  // ---------- Gangarten. T Dauer eines Doppelschritts, st Anteil am Boden, S Weg eines Fusses am Boden ----------
  const GAIT = {
    gehen: { T: 1.14, st: 0.63, S: 0.66, lift: 0.055, hs: 17, to: 42, lean: 3.5, arm: 21, elb: 20, fx: 0.085, br: 2.7 },
    steigen: { T: 1.42, st: 0.66, S: 0.52, lift: 0.085, hs: 7, to: 34, lean: 8, arm: 15, elb: 26, fx: 0.1, br: 2.3 },
    laufen: { T: 0.72, st: 0.36, S: 0.72, lift: 0.2, hs: 6, to: 52, lean: 8, arm: 33, elb: 88, fx: 0.05, br: 1.7, run: true },
    schuhe: { T: 1.5, st: 0.65, S: 0.5, lift: 0.1, hs: 3, to: 26, lean: 5, arm: 15, elb: 25, fx: 0.15, br: 2.4 },
    tour: { T: 1.5, st: 0.62, S: 0.62, lift: 0.004, hs: 0, to: 30, lean: 7, arm: 15, elb: 30, fx: 0.105, br: 2.4, slide: true }
  };
  F.gaitOf = (a) => { const g = a.fits[a.sport]; return g.feet === 'ski' ? 'ski' : g.feet === 'snowboard' ? 'board' : g.feet === 'tourenski' ? 'tour' : g.feet === 'schneeschuh' ? 'schuhe' : g.shoes === 'trail' && g.hand !== 'pickel' ? 'laufen' : g.feet === 'steigeisen' || g.shoes === 'bergschuh' || g.pack === 'gross' ? 'steigen' : 'gehen'; };
  F.gaits = GAIT;
  const spring = (s, x, w, z, dt) => { const n = max(1, Math.ceil(dt / 0.012)); for (let i = 0; i < n; i++) { const h = dt / n; s.v += (w * w * (x - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; } return s.x; };

  /* Bewegung für eine fertige Figur. step(dt, { yaw: Blickrichtung des Betrachters, go: in Bewegung }) gibt alle Gelenke als Zahlenreihe */
  F.motion = (m, a, old) => {
    const D = F.data(), M = map(D), ix = M.ix, W = m.W, g = a.fits[a.sport], out = new Float32Array(M.n * 12), jp = (n) => at(W.M[D.B[n]], W.hd(n)), J = {}; for (const n of D.bones) if (!/^finger/.test(n)) J[n] = jp(n);
    const kind = F.gaitOf(a), G = GAIT[kind], carve = kind === 'ski' || kind === 'board', poles = g.hand === 'stoecke' || g.hand === 'skistoecke', hold = g.hand, sled = g.mate === 'schlitten', flex = { trail: 0.95, wanderschuh: 0.8, bergschuh: 0.45, skischuh: 0 }[g.shoes] ?? 0.7;
    const LG = W.legs.map((L) => { const fy = L.yaw, sole = L.ank[1] - (W.stand - W.boot), B = W.feet?.[L.s] || { zb: -0.06, zf: 0.2 }; return { s: L.s, e: L.s > 0 ? '.L' : '.R', hip: L.hip, kn: L.knee, ank: L.ank, yaw: fy, l1: hyp(...sub(L.knee, L.hip)), l2: hyp(...sub(L.ank, L.knee)), base: W.stand - W.boot, h: sole, zb: B.zb + 0.012, zf: B.zf - 0.012, ball: W.ball, fx: L.ank[0] }; });
    const AR = [1, -1].map((s) => { const e = s > 0 ? '.L' : '.R', S = W['sh' + s], el = W['elb' + s], w = W['wr' + s], h = W.hands[s], up = mul(W['side' + s], W['side' + s][1] < 0 ? -1 : 1), L = up[1] > 0.2 ? (h[1] - 0.004) / up[1] : 1; return { s, e, S, el, w, h, up, L, tip: sub(h, mul(up, L)), l1: hyp(...sub(el, S)), l2: hyp(...sub(w, el)), bend: sub(el, lerp(S, w, 0.5)), lag: { x: 0, v: 0 }, lagz: { x: 0, v: 0 } }; });
    const ch = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'], nk = ['neck01', 'neck02', 'neck03', 'head'], hc = mul(add(LG[0].hip, LG[1].hip), 0.5), cst = J.spine02, H0 = W.headM.r;
    const s = old || { t: 0, ph: 0, g: 0, go: { x: 0, v: 0 }, side: { x: 0, v: 0 }, sT: 0, sN: 3, yaw: { x: 0, v: 0 }, pit: { x: 0, v: 0 }, ey: 0, ep: 0, gz: [0, 0], gT: 2.5, bl: -1, bT: 1.4, hx: { x: 0, v: 0 }, hz: { x: 0, v: 0 }, pk: { x: 0, v: 0 }, br: 0, belt: [0, 0], lp: null, lv: null, fx: LG.map((l) => l.fx), turn: 0 }; if (s.kind !== kind) { s.fx = LG.map((l) => l.fx); s.kind = kind; }
    const rnd = (a, b) => a + Math.random() * (b - a), put = (k, d) => { const o = ix[k] * 12; out[o] = d.r[0]; out[o + 1] = d.r[1]; out[o + 2] = d.r[2]; out[o + 3] = d.t[0]; out[o + 4] = d.r[3]; out[o + 5] = d.r[4]; out[o + 6] = d.r[5]; out[o + 7] = d.t[1]; out[o + 8] = d.r[6]; out[o + 9] = d.r[7]; out[o + 10] = d.r[8]; out[o + 11] = d.t[2]; };

    // Ein Fuss im Ablauf des Schritts: Ort des Knöchels, Neigung, Neigung der Zehen. u = 0 beim Aufsetzen der Ferse
    const foot = (L, i, u, k) => {
      const S = G.S * k, v = S / (G.st * G.T), hs = G.hs * R * k, to = -G.to * R * k; let z, y = 0, p = 0, air = 0;
      if (u < G.st) { const q = u / G.st; z = S / 2 - S * q; p = q < 0.16 ? hs * (1 - ss(q, 0, 0.16)) : to * 0.86 * ss(q, 0.56, 1) ** 1.25; }
      else { const q = (u - G.st) / (1 - G.st), ts = (1 - G.st) * G.T, h = (a0, b0, va, vb) => { const q2 = q * q, q3 = q2 * q; return a0 * (2 * q3 - 3 * q2 + 1) + va * ts * (q3 - 2 * q2 + q) + b0 * (-2 * q3 + 3 * q2) + vb * ts * (q3 - q2); }; z = h(-S / 2, S / 2, -v, -v); air = 16 * q * q * (1 - q) * (1 - q); y = G.lift * k * (G.run ? air * (1 - 0.45 * q) * 1.35 : air); p = q < 0.25 ? to * (0.86 + 0.14 * ss(q, 0, 0.25)) : to + (hs - to) * ss(q, 0.25, 0.94); s.fx[i] += ((1 - k) * L.fx + k * G.fx * L.s - s.fx[i]) * min(1, 0.12 * k); }
      // Abrollen: hinten auf der Ferse, vorne auf dem Ballen, steife Sohle auf der Schuhspitze
      const Rp = X(-p), fl = p < 0 ? flex : 0, tp = p * (1 - fl), piv = G.slide ? L.zf - 0.01 : p > 0 ? L.zb : L.zf + (L.ball - L.zf) * fl, yw = L.yaw * (1 - 0.45 * k); let an = add([0, 0, piv], mv(Rp, [0, L.h, -piv])); const lowP = [L.zb, L.ball].map((zz) => add(an, mv(Rp, [0, -L.h, zz]))[1]), tip = add(add(an, mv(Rp, [0, -L.h, L.ball])), mv(X(-tp), [0, 0, L.zf - L.ball]))[1], dn = min(0, ...lowP, tip);
      an = [0, an[1] - dn + y, an[2]]; const Ry = Y(yw); return { an: add(mv(Ry, an), [s.fx[i], L.base, L.ank[2] + z]), r: mm(mm(Ry, Rp), Y(-L.yaw)), toe: mm(mm(Ry, X(-tp)), Y(-L.yaw)), p, flat: mm(Ry, Y(-L.yaw)), y, z, down: u < G.st };
    };
    const noise = (t, a, b, c) => 0.5 * sin(t * a) + 0.3 * sin(t * b + 1.7) + 0.2 * sin(t * c + 4.1);

    const step = (dt, o = {}) => {
      dt = min(0.05, dt); s.t += dt; const t = s.t, k = clamp(spring(s.go, o.go ? 1 : 0, 4.2, 1, dt), 0, 1), idle = 1 - k; s.g = k;
      const brT = 4.3 + (((G?.br || 2.6) - 4.3) * k); s.br += (dt / brT) * 2 * PI; const br = sin(s.br) * 0.5 + 0.5, brA = 0.75 + 0.5 * k;
      // Gewicht wechselt im Stehen ab und zu das Bein
      s.sT += dt; if (s.sT > s.sN) { s.sT = 0; s.sN = rnd(5, 11); s.sd = (s.sd || 1) > 0 ? -rnd(0.35, 1) : rnd(0.35, 1); } const sd = spring(s.side, (s.sd || 0.5) * idle, 1.7, 1, dt);
      const wide = W.board || W.ski ? 0.4 : 1; let root = null, px = sd * 0.034 * wide + noise(t, 0.9, 1.7, 2.9) * 0.005, py = -0.006 * abs(sd) - 0.003, pz = noise(t, 0.7, 1.3, 2.3) * 0.006, rx = 0, ry = sd * -2.2 * R * wide, rz = sd * 2.8 * R * wide, lean = noise(t, 0.6, 1.1, 2) * 0.5 * R, cy = sd * 2.5 * R, cz = -rz * 1.45, lift = [0, 0], hx = 0, hz = 0, feet = null, edge = 0, hd = 0, armUp = [1, 1], hpx = 0, air = 0, tuck = 0;
      const st0 = { px, py, rx, rz, cy }; pose0();
      /* Haltungen mit eigener Bewegung. Der Luftsprung rechnet mit der echten Fallzeit: in die Knie, abstossen, fliegen, federn */
      function pose0() {
        if (hold === 'freiheit') { const q = 0.5 + 0.5 * sin(t * 0.8); lean -= (5 + 3 * q) * R; hpx = -(0.16 + 0.08 * q); cz += sin(t * 0.55) * 2 * R; armUp = [1, 1]; }
        else if (hold === 'ausblick') { const q = sin(t * 0.42) * 0.8 + 0.2 * sin(t * 0.17); cy += q * 16 * R; ry += q * 5 * R; lean += 3 * R; }
        else if (hold === 'zeigen') { lean += 2 * R; cy += sin(t * 0.5) * 3 * R - 3 * R; }
        else if (hold === 'dehnen') { const q = sin(t * 0.75), e = Math.sign(q) * abs(q) ** 0.7; cz += e * 15 * R; rz += e * 4 * R; px -= e * 0.03; lean -= 2 * R; }
        else if (hold === 'fels') { px = -0.03 + noise(t, 0.9, 1.7, 2.9) * 0.004; pz += 0.03; py = -0.012; rz = 2 * R; ry = -3 * R; lean += 8 * R; cz = -2 * R; cy = 0; }
        else if (hold === 'tanz') { const w = t * 2 * PI * 0.95, b = abs(sin(w)); px = sin(w) * 0.045; py = -0.025 - 0.045 * b; rz = -sin(w) * 6 * R; ry = cos(w) * 6 * R; cz = sin(w) * 9 * R; cy = -cos(w) * 10 * R; lift = [max(0, -sin(w)) * 0.05, max(0, sin(w)) * 0.05]; armUp = [0.82 + 0.18 * sin(w * 2), 0.82 - 0.18 * sin(w * 2)]; hpx = 0.05 * sin(w * 2); }
        else if (hold === 'sprung') {
          const T = 3.6, u = (s.jt = ((s.jt ?? 2.2) + dt) % T), v0 = 2.45, t0 = 0.62, tf = (2 * v0) / 9.81, a = u - t0, l = a - tf; px *= 0.3; rz *= 0.3; cz *= 0.3; cy *= 0.3; ry *= 0.3;
          if (a < 0) { const q = ss(u, 0, 0.42), e = ss(u, 0.42, t0); py = -0.24 * q * (1 - e); lean += 26 * R * q * (1 - e); armUp = [0, 0].fill(0.02 * (1 - e) + e * 0.8); armUp = armUp.map((x) => x - 0.14 * q * (1 - e)); pz -= 0.05 * q * (1 - e); }
          else if (l < 0) { const q = a / tf; air = v0 * a - 4.905 * a * a; tuck = sin(PI * q) ** 1.3; py = air; lift = [air, air]; armUp = [0.8 + 0.2 * ss(q, 0, 0.3), 0.8 + 0.2 * ss(q, 0, 0.3)]; lean -= 7 * R * tuck; hpx = -0.12 * tuck; }
          else { const q = Math.exp(-l * 4.6) * sin(min(PI, l * 8.5)); py = -0.2 * max(0, q); lean += 16 * R * max(0, q); armUp = [0, 0].fill(1 - ss(l, 0.5, 1.5)); }
        }
      }
      if (k > 0) { px = st0.px + (px - st0.px) * idle; if (hold !== 'sprung' || air <= 0) py = st0.py + (py - st0.py) * idle; rz = st0.rz + (rz - st0.rz) * idle; }
      const ph = (s.ph = k > 0.002 ? (s.ph + dt / (G?.T || 3)) % 1 : carve ? 0 : 0.2);
      if (carve && k > 0.002) { // Kurven: Neigung und Richtungswechsel gehören über die Fliehkraft zusammen
        const w = (2 * PI) / 3, V = 5, al = 17 * R * k, e = sin(ph * 2 * PI) * al, h0 = (9.81 * Math.tan(17 * R)) / (V * w) * k, c = abs(sin(ph * 2 * PI)) * k; hd = (kind === 'ski' ? -1 : 1) * h0 * cos(ph * 2 * PI); edge = e; py -= 0.035 * k + 0.045 * c; const hw = kind === 'ski' ? 0.05 : 0.132;
        if (kind === 'ski') { const mx = 0.5 * (LG[0].fx + LG[1].fx); lift = LG.map((L) => (L.fx - mx) * Math.tan(e)); root = com(about(Y(hd), [0, 0, 0]), com({ r: ID, t: [0, hw * sin(abs(e)), 0] }, about(Z(-e), [0, 0, 0]))); cz += e * 0.5; cy -= hd * 0.55; lean += (5 + 5 * (c / max(k, 0.01))) * R * k; pz += 0.015 * k; s.belt[0] += V * dt * k * sin(hd); s.belt[1] += V * dt * k * cos(hd); }
        else { const zc = LG[0].ank[2] + 0.06; root = com(about(Y(hd), [0, 0, zc]), com({ r: ID, t: [0, hw * sin(abs(e)), 0] }, about(X(e), [0, 0, zc]))); pz -= e * 0.28; lean += e < 0 ? -e * 1.15 : e * 0.1; ry += 0.14 * k; cy += 0.3 * k; s.belt[0] += V * dt * k * cos(hd); s.belt[1] -= V * dt * k * sin(hd); } }
      else if (G && k > 0.002) {
        const u = [ph, (ph + 0.5) % 1], w = 2 * PI * ph, mid = G.st / 2, c1 = cos(w - 2 * PI * mid); feet = LG.map((L, i) => foot(L, i, u[i], k)); s.belt[1] += (G.S * k / (G.st * G.T)) * dt;
        px += k * c1 * (G.run ? 0.012 : 0.024); rz += k * c1 * (G.run ? 4 : 3) * R * -1; ry += k * -cos(w) * (G.run ? 7 : 5) * R; cy += k * cos(w) * (G.run ? 15 : 9) * R; cz += k * c1 * 3.4 * R; lean += G.lean * R * k; pz += 0.012 * k; py += k * (G.run ? -0.05 - 0.032 * cos(2 * w - 4 * PI * mid) : 0.004);
      }
      // Becken: so hoch wie gewünscht, aber nie höher, als die Beine reichen
      const Rp = mm(Y(ry), mm(Z(rz), X(rx))), hips = LG.map((L) => add(mv(Rp, sub(L.hip, hc)), hc)), fa = LG.map((L, i) => (feet ? feet[i] : (hold === 'fels' && !i && k < 0.5 ? { an: [L.ank[0] + 0.035, L.ank[1] + F.ROCK.h - W.stand + W.boot, F.ROCK.z - 0.06], r: Y(0.12), toe: Y(0.12), flat: ID, p: 0, down: true } : air > 0 ? { an: add(L.ank, [0, lift[i] + 0.19 * tuck * (i ? 1 : 0.8), -(W.board || W.ski ? 0.05 : 0.2) * tuck]), r: X((W.board || W.ski ? 8 : 42) * R * tuck), toe: X((W.board || W.ski ? 8 : 42) * R * tuck), flat: ID, p: 0, down: true } : { an: add(L.ank, [0, lift[i], 0]), r: ID, toe: ID, flat: ID, p: 0, down: true })));
      let ym = py; LG.forEach((L, i) => { if (feet && !fa[i].down && G.run) return; const q = fa[i].an, dx = q[0] - hips[i][0] - px, dz = q[2] - hips[i][2] - pz, l = (L.l1 + L.l2) * 0.9965, lim = q[1] + Math.sqrt(max(0.01, l * l - dx * dx - dz * dz)) - hips[i][1], d = ym - lim, e = 0.008; ym = d > e ? lim : d < -e ? ym : ym - ((d + e) ** 2) / (4 * e); });
      const P = com({ r: ID, t: [px, ym, pz] }, about(Rp, hc)); put('root', P); put('pelvis.L', P); put('pelvis.R', P);
      // Wirbelsäule
      let C = P; const chestR = [lean - (br - 0.5) * 1.3 * R * brA, cy - ry, cz]; ch.forEach((n, i) => { const f = 0.2, Rr = mm(Y(chestR[1] * f), mm(Z(chestR[2] * f), X(chestR[0] * f))); C = com(C, about(Rr, J[n])); let E = C; if (i > 2) { const q = (br - 0.4) * brA * (i === 3 ? 1 : 0.6), sc = [1 + 0.006 * q, 0, 0, 0, 1, 0, 0, 0, 1 + 0.02 * q], cc = [0, cst[1], cst[2] - 0.05]; E = com(C, { r: sc, t: sub(cc, mv(sc, cc)) }); } put(n, E); });
      // Beine
      let Lk = []; LG.forEach((L, i) => { const q = fa[i], h = at(P, L.hip), hint = mv(feet ? q.flat : ID, [W.board ? L.s * 0.6 : L.s * (0.12 + 0.05 * abs(sd) * idle), 0, 1]), kn = knee(h, q.an, L.l1, L.l2, hint), r0 = P.r, v1 = mv(r0, sub(L.kn, L.hip)), U = about(mm(arc(v1, sub(kn, h)), r0), L.hip, h), v2 = mv(U.r, sub(L.ank, L.kn)), K = about(mm(arc(v2, sub(q.an, kn)), U.r), L.kn, kn), Ft = about(q.r, L.ank, q.an); const bl = add(L.ank, [L.ball * sin(L.yaw), -L.h, L.ball * cos(L.yaw)]), Te = about(q.toe, bl, at(Ft, bl));
        put('upperleg01' + L.e, U); put('upperleg02' + L.e, U); put('lowerleg01' + L.e, K); put('lowerleg02' + L.e, K); put('foot' + L.e, Ft); put('toe' + L.s, Te);
        const dk = G?.slide || kind === 'schuhe' ? (() => { const zt = kind === 'schuhe' ? L.ball : L.zf - 0.01, a0 = add(L.ank, [zt * sin(L.yaw), -L.h, zt * cos(L.yaw)]), a1 = at(Ft, a0), tail = kind === 'schuhe' && !q.down ? 0.35 : 0; return about(mm(q.flat, X(-q.p * tail)), a0, [a1[0], max(a1[1], a0[1] - 0.001), a1[2]]); })() : Ft; put('deck' + L.s, W.board ? (i ? Ft : { r: ID, t: [0, 0, 0] }) : dk); Lk.push({ hip: h, kn, an: q.an, miss: hyp(...sub(q.an, h)) - L.l1 - L.l2, ang: Math.acos(clamp(dot(nor(sub(h, kn)), nor(sub(q.an, kn))), -1, 1)) / R, foot: q }); });
      // Arme
      const info = { hands: [] }; AR.forEach((A) => {
        const i = A.s > 0 ? 0 : 1, sh = (br - 0.5) * 0.005 * brA, cla = com(C, about(Z(A.s * (br - 0.5) * 0.9 * R), J['clavicle' + A.e])); put('clavicle' + A.e, cla); put('shoulder01' + A.e, cla); const S = add(at(cla, A.S), [0, sh * 0.3, 0]); let w, Rh, hint = mv(C.r, A.bend); const up0 = A.up;
        const pole = (hand, tip) => { const d = nor(sub(hand, tip)), h = add(tip, mul(d, A.L)); Rh = arc(up0, d); w = add(h, mv(Rh, sub(A.w, A.h))); };
        const ride = () => { Rh = C.r; w = at(C, A.w); };
        if (sled && A.s > 0 && hold !== 'karte') { w = A.w; Rh = ID; }
        else if (poles) {
          const stand = at(C, A.h); if (!carve) { let hand = stand, tip = A.tip; if (k > 0.002 && G) { const u = (ph + (A.s > 0 ? 0.5 : 0)) % 1, pd = G.st * 0.9, v = (G.S * k) / (G.st * G.T), z0 = A.tip[2] + k * (G.run ? 0.02 : -0.02) + (G.S * k) * 0.36, zz = pd * G.T * v, sw = (u - pd) / (1 - pd), q = u < pd ? 0 : sw * sw * (3 - 2 * sw); const tz = u < pd ? z0 - u * G.T * v : z0 - zz + zz * q, ty = u < pd ? 0 : sin(sw * PI) * 0.075 * k; tip = [A.tip[0], A.tip[1] + ty, tz]; const fw = cos(2 * PI * (u - 0.02)); hand = [stand[0] - A.s * 0.015 * k, stand[1] + k * (-0.02 + 0.015 * fw), A.h[2] * 1 + C.t[2] * 0 + k * (fw * G.S * 0.3 - 0.01) + (stand[2] - A.h[2])]; } pole(hand, tip); }
          else { const Rx = mm(C.r, X((hold === 'skistoecke' ? 34 : 30) * R * k)); if (k > 0.002) { const h = add(stand, mv(C.r, [0, 0.015 * k, 0.03 * k])); const a0 = nor(sub(stand, A.tip)), a1 = mv(Rx, up0), d = nor(lerp(a0, a1, k)); Rh = arc(up0, d); w = add(h, mv(Rh, sub(A.w, A.h))); } else pole(stand, A.tip); }
        } else if (hold === 'winken' && A.s < 0) { const wv = ss(sin(t * 0.9), -0.35, 0.1), q = wv * sin(t * 9.5) * 17 * R, el = at(C, A.el), Rw = mm(C.r, Z(q)); w = add(el, mv(Rw, sub(A.w, A.el))); Rh = Rw; }
        else if (hold === 'jubel') { const q = max(0, sin(t * 5.2)) ** 2 * ss(sin(t * 0.8), -0.5, 0) * 0.035; Rh = C.r; w = add(at(C, A.w), [0, -q, 0]); }
        else if (hold === 'huefte' || ((hold === 'ausblick' || hold === 'sieg' || hold === 'fels') && (hold === 'fels' ? A.s < 0 : A.s > 0))) { Rh = P.r; w = at(P, A.w); }
        else if (hold === 'fels') { const q = Lk[0]; w = add(q.kn, [-0.015, 0.085, -0.075]); Rh = Y(0.25); }
        else if (hold === 'sieg') { const q = max(0, sin(t * 4.6)) ** 2 * ss(sin(t * 0.7), -0.6, -0.1); Rh = C.r; w = add(at(C, A.w), [0, -0.1 * q, 0.02 * q]); }
        else if (hold === 'daumen' && A.s < 0) { const q = ss(sin(t * 1.1), 0.5, 1); Rh = C.r; w = add(at(C, A.w), [0, 0.02 * q, 0.03 * q]); }
        else if (hold === 'sprung' || hold === 'tanz') { const up = armUp[i], wd = X((1 - up) * 168 * R), r = mm(C.r, wd), d = mv(r, sub(A.w, A.S)); w = add(S, mul(d, 1 - 0.12 * sin(PI * up))); w = add(w, [A.s * 0.1 * sin(PI * up), 0, 0]); Rh = r; hint = add(mv(r, A.bend), [A.s * 0.1, 0, -0.15]); }
        else if (['freiheit', 'traeger', 'dehnen', 'ausblick'].includes(hold) || (hold === 'zeigen' && A.s < 0)) { ride(); if (hold === 'freiheit') w = add(w, [0, sin(t * 0.8) * 0.02, 0]); }
        else if (hold === 'karte' || (hold === 'pickel' && A.s < 0)) ride();
        else { // Hängende Arme: Pendel, das dem Oberkörper nachläuft
          const acc = s.lv ? [clamp(s.acc?.[0] || 0, -3, 3), clamp(s.acc?.[2] || 0, -3, 3)] : [0, 0], lx = spring(A.lag, -acc[0] * 0.012, 4.2, 0.45, dt), lz = spring(A.lagz, -acc[1] * 0.012 * idle, 4.2, 0.45, dt); let d = sub(A.w, A.S), sw = 0, eb = 0; if (G && k > 0.002) { sw = -A.s * cos(2 * PI * (ph - 0.02)) * G.arm * R * k - (G.run ? 9 : -2) * R * k; eb = (G.elb - 14) * R * k + (G.run ? 9 : 7) * R * k * (-A.s * cos(2 * PI * (ph - 0.02)) + 1); }
          if (carve) { sw = 24 * R * k; eb = 30 * R * k; } const Ru = mm(Z(lx), X(-sw - lz)), u = mv(Ru, sub(A.el, A.S)), fr = mm(Ru, mm(Y(A.s * -0.3 * min(1, eb)), X(-eb))), f = mv(fr, sub(A.w, A.el)); w = add(add(S, u), f); if (carve) w[0] += A.s * 0.12 * k; hint = add(mv(Ru, A.bend), mul([A.s * 0.2, 0, -1], eb * 0.3)); Rh = fr; }
        // Nicht weiter greifen, als der Arm lang ist
        const dd = sub(w, S), ln = hyp(...dd), mx = (A.l1 + A.l2) * 0.9985; if (ln > mx) { w = add(S, mul(dd, mx / ln)); info.reach = max(info.reach || 0, ln - mx); } const el = knee(S, w, A.l1, A.l2, hint), U = about(mm(arc(mv(cla.r, sub(A.el, A.S)), sub(el, S)), cla.r), A.S, S), lo = about(mm(arc(mv(U.r, sub(A.w, A.el)), sub(w, el)), U.r), A.el, el), H = about(Rh, A.w, w), ax = nor(sub(w, el)), rel = mm(Rh, tr(lo.r)), ref = nor(cross(ax, abs(ax[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0])), rr = mv(rel, ref), fl = sub(rr, mul(ax, dot(rr, ax))), tw = Math.atan2(dot(cross(ref, fl), ax), dot(ref, fl));
        put('upperarm01' + A.e, U); put('upperarm02' + A.e, U); put('lowerarm01' + A.e, about(mm(axis(ax, tw * 0.25), lo.r), A.el, el)); put('lowerarm02' + A.e, about(mm(axis(ax, tw * 0.7), lo.r), A.el, el)); put('wrist' + A.e, H); info.hands.push({ w, el, S, tip: at(H, A.tip) });
      });
      // Blick: Augen zuerst, der Kopf folgt. Meist zum Betrachter, ab und zu in die Ferne
      const vy = Math.atan2(sin(o.yaw || 0), cos(o.yaw || 0)) - hd * (root ? 1 : 0), see = abs(vy) < 1.45; s.gT -= dt; if (s.gT < 0) { s.away = !s.away && Math.random() < (k > 0.5 ? 0.75 : 0.45); s.gT = s.away ? rnd(1.2, 2.8) : rnd(3, 7); s.gz = s.away ? [rnd(-0.55, 0.55), rnd(-0.12, 0.1)] : [0, 0]; if (Math.random() < 0.5 && s.bl < 0) s.bl = 0; }
      const gy = s.away || !see ? s.gz[0] : vy, gp = s.away || !see ? s.gz[1] : -clamp(o.pitch || 0, -0.1, 0.35) * 0.6, cyaw = Math.atan2(C.r[2], C.r[8]), hy = spring(s.yaw, clamp(gy * 0.72, cyaw - 0.85, cyaw + 0.85) * (1 - 0.35 * k), 5.2, 1, dt) + noise(t, 0.8, 1.9, 3.1) * 0.012, hp = spring(s.pit, gp * 0.6 + 0.03 * k + hpx, 5.2, 1, dt) + noise(t, 1, 2.1, 3.3) * 0.009; const ew = min(1, dt * 22); s.ey += (clamp(gy - hy, -0.42, 0.42) - s.ey) * ew; s.ep += (clamp(gp - hp, -0.25, 0.25) - s.ep) * ew;
      const want = mm(mm(Y(hy), X(hp)), Z(-sd * 0.02 + (root && kind === 'ski' ? edge * 0.55 : 0))), rel = mm(tr(C.r), want); let Nn = C; nk.forEach((n, i) => { Nn = com(Nn, about(part(rel, 0.25), J[n])); put(n, Nn); }); const Hd = Nn;
      LG.forEach((L, i) => { const E = W.eyeC[i], Re = mm(H0, mm(mm(Y(s.ey), X(s.ep)), tr(H0))); put('eye' + L.s, com(Hd, about(Re, E))); });
      // Lidschlag
      s.bT -= dt; if (s.bT < 0 && s.bl < 0) { s.bl = 0; s.bT = rnd(2.2, 6); } let blink = 0; if (s.bl >= 0) { s.bl += dt; blink = s.bl < 0.08 ? s.bl / 0.08 : s.bl < 0.11 ? 1 : max(0, 1 - (s.bl - 0.11) / 0.14); if (s.bl > 0.26) s.bl = -1; }
      // Nachpendeln: Haare, Rucksack
      const hp0 = at(Hd, J.head), cp = at(C, cst), vel = s.lp ? mul(sub(cp, s.lp), 1 / max(dt, 0.004)) : [0, 0, 0]; s.acc = s.lv ? lerp(s.acc || [0, 0, 0], mul(sub(vel, s.lv), 1 / max(dt, 0.004)), 0.35) : [0, 0, 0]; s.lp = cp; s.lv = vel; const ac = s.acc, px1 = spring(s.hx, clamp(ac[2] * 0.02, -0.25, 0.25), 7, 0.3, dt), pz1 = spring(s.hz, clamp(-ac[0] * 0.03, -0.25, 0.25) - s.yaw.v * 0.05, 7, 0.3, dt), pk = clamp(spring(s.pk, clamp(-ac[1] * 0.0012, -0.006, 0.006), 20, 0.35, dt), -0.008, 0.008);
      put('hair', com(com({ r: ID, t: sub(hp0, at(C, J.head)) }, C), about(mm(X(clamp(px1, -0.3, 0.12)), Z(clamp(pz1, -0.3, 0.3))), J.head))); put('pack', com({ r: ID, t: [0, pk, 0] }, C)); put('fix', { r: ID, t: [0, 0, 0] });
      const dg = k * 20 * R * sin(ph * 4 * PI), dy = [0, 0.27, 0.02]; put('dogA', about(X(dg), dy)); put('dogB', about(X(-dg), dy));
      if (root) for (let b = 0; b < M.n; b++) { if (b === ix.fix || b === ix.dogA || b === ix.dogB) continue; const q = b * 12, r = mm(root.r, [out[q], out[q + 1], out[q + 2], out[q + 4], out[q + 5], out[q + 6], out[q + 8], out[q + 9], out[q + 10]]), z = at(root, [out[q + 3], out[q + 7], out[q + 11]]); out.set([r[0], r[1], r[2], z[0], r[3], r[4], r[5], z[1], r[6], r[7], r[8], z[2]], q); }
      return { bones: out, blink, belt: s.belt, k, info: { ...info, legs: Lk, pel: P, chest: C, head: Hd, root, ph } };
    };
    return { step, state: s, kind, carve };
  };
  /* Ein Felsblock für die Haltung «Fuss auf dem Fels»: unregelmässige Kugel, oben flach abgeschliffen, mit Rissen und Flechten */
  F.ROCK = { h: 0.27, z: 0.34 };
  F.rock = (snow) => {
    const nu = 72, nv = 40, N = nu * nv, p = new Float32Array(N * 3), n = new Float32Array(N * 3), c = new Float32Array(N * 4), ix = [], h = F.ROCK.h, H = (x, y, z) => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }, vn = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t)); let s = 0; for (let a = 0; a < 8; a++) s += H(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2)) * (a & 1 ? f[0] : 1 - f[0]) * (a & 2 ? f[1] : 1 - f[1]) * (a & 4 ? f[2] : 1 - f[2]); return s; };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const u = (i / (nu - 1)) * 2 * PI, v = (j / (nv - 1)) * PI * 0.62, d = [sin(v) * cos(u), cos(v), sin(v) * sin(u)], q = vn(d[0] * 2.1 + 5, d[1] * 2.1 + 3, d[2] * 2.1), q2 = vn(d[0] * 7 + 1, d[1] * 7, d[2] * 7 + 4), r = 0.8 + 0.42 * (Math.round(q * 5) / 5 * 0.5 + q * 0.5) + 0.07 * q2, o = (j * nu + i) * 3; p[o] = d[0] * r * 0.24 + 0.16; p[o + 1] = min(h - 0.002 + (q2 - 0.5) * 0.004, max(0, d[1] * r * 0.42 + 0.02)); p[o + 2] = d[2] * r * 0.27 + F.ROCK.z; }
    for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) { const a = j * nu + i; ix.push(a, a + 1, a + nu, a + 1, a + nu + 1, a + nu); }
    const P = (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]; for (let t = 0; t < ix.length; t += 3) { const a = P(ix[t]), m = cross(sub(P(ix[t + 1]), a), sub(P(ix[t + 2]), a)); for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) n[ix[t + k] * 3 + q] += m[q]; } for (let j = 0; j < nv; j++) for (let q = 0; q < 3; q++) { const a = j * nu * 3 + q, b = a + (nu - 1) * 3, s = n[a] + n[b]; n[a] = n[b] = s; }
    for (let i = 0; i < N; i++) { let q = nor([n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]); if (dot(q, sub(P(i), [0.15, 0, F.ROCK.z])) < 0) q = mul(q, -1); n.set(q, i * 3); const [x, y, z] = P(i), g = 0.44 + 0.2 * vn(x * 30, y * 30, z * 30) - 0.12 * ss(vn(x * 9, y * 50, z * 9), 0.55, 0.8), l = ss(vn(x * 22 + 9, y * 22, z * 22), 0.6, 0.75) * ss(q[1], 0, 0.6) * 0.6, s = snow ? ss(q[1] + (vn(x * 25, 0, z * 25) - 0.5) * 0.5, 0.55, 0.8) : 0; c.set([lerp([g], [0.6], l)[0], lerp([g * 0.98], [0.62], l)[0], lerp([g * 0.94], [0.36], l)[0], 0.02].map((v, k) => (k < 3 ? v + (0.95 - v) * s : v)), i * 4); }
    return { kind: 0, rb: 'fix', c1: [1, 1, 1], p, n, c, t: new Float32Array(N * 3), i: new Uint32Array(ix) };
  };
  // Steinchen oder Schneekörner, die unter den Füssen durchziehen, damit man das Tempo sieht
  F.belt = (snow) => { const k = AP.av3d.kit; k.begin({}); const c = []; let n = 0, x = 7; const r = () => ((x = (x * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 46; i++) { const p = [(r() * 2 - 1) * 1.1, 0.002, (r() * 2 - 1) * 1.1], q = 0.005 + 0.011 * r() ** 2, g = snow ? 0.78 + 0.16 * r() : 0.3 + 0.22 * r(); k.ell(p, [q * (1 + r()), q * 0.6, q * (1 + r())], snow ? [g * 0.96, g, g * 1.04] : [g * 1.04, g, g * 0.94], { n: 8, m: 6, rot: [0, r() * 3, 0] }); for (; n < k.mark() / 3; n++) c.push(...p); } return { kind: 0, belt: true, rb: 'fix', c1: [1, 1, 1], r: new Float32Array(c), ...k.end() }; };
})();
