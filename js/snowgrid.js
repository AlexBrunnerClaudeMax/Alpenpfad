/* Schneehöhe zwischen den Messstationen schätzen: reine Rechnung, geprüft in tests/ mit echten Messwerten.
   Zwei Regeln: Nahe Stationen zählen mehr, und Stationen auf ähnlicher Höhe zählen viel mehr. Dazu gibt es immer die
   Unsicherheit (cm), nämlich wie stark sich die Stationen in der Umgebung widersprechen. */
(function () {
  'use strict';
  const SG = (window.AP.snowgrid = {});
  // Raster: rund 6 km Maschenweite, dazu Höhenstufen alle 300 m
  const G = { w: 5.8, n: 47.9, dx: 0.08, dy: 0.055, nx: 61, ny: 40, h0: 300, dh: 300, nh: 12 };
  // Schnee nimmt im Mittel um 8 cm pro 100 m zu. An Orten ohne Schnee liegt die Schneegrenze mindestens 180 m höher.
  const GR = (SG.GR = 0.08), BARE = 180, NEAR = 64, DH = 200;
  SG.stations = (list) => list.filter((s) => Number.isFinite(s.ele) && s.ele > 0 && Number.isFinite(s.cm))
    .map((s) => ({ x: s.ll[0] * 76, y: s.ll[1] * 111, ele: s.ele, v: s.cm >= 1 ? s.cm - GR * s.ele : -GR * (s.ele + BARE) }));
  // Schätzung an einem Punkt: v = Grundwert (Schneehöhe = v + GR * Höhe), u = Unsicherheit in cm
  let W = new Float64Array(0);
  SG.point = (st, lon, lat, h) => {
    const x = lon * 76, y = lat * 111; let ws = 0, ls = 0; if (W.length < st.length) W = new Float64Array(st.length);
    for (let i = 0; i < st.length; i++) {
      const e = st[i], dx = e.x - x, dy = e.y - y, q = (e.ele - h) / DH, a = (dx * dx + dy * dy + NEAR) * (1 + q * q), w = 1 / (a * Math.sqrt(a));
      W[i] = w; ws += w; ls += w * e.v;
    }
    const v = ls / ws, cm = Math.max(0, v + GR * h); let s = 0;
    for (let i = 0; i < st.length; i++) { const d = Math.max(0, st[i].v + GR * h) - cm; s += W[i] * d * d; }
    return { v, cm, u: Math.sqrt(s / ws) };
  };
  // Das Raster ist zuerst leer. Jeder Knoten wird gerechnet, wenn ihn jemand braucht: Für alle auf einmal steht ein Handy sekundenlang still.
  SG.build = (list) => {
    const st = SG.stations(list), n = G.nx * G.ny * G.nh;
    return st.length ? { st, g: new Float32Array(n).fill(NaN), u: new Float32Array(n), ...G } : null;
  };
  const val = (r, a, o) => {
    if (r.g[o] !== r.g[o]) { // NaN = noch nicht gerechnet
      const L = r.nx * r.ny, k = (o / L) | 0, j = ((o - k * L) / r.nx) | 0, i = o - k * L - j * r.nx;
      const p = SG.point(r.st, r.w + i * r.dx, r.n - j * r.dy, r.h0 + k * r.dh); r.g[o] = p.v; r.u[o] = p.u;
    }
    return a[o];
  };
  const mixAt = (a, r, lat, lon, h) => {
    const f = (v, n) => Math.max(0, Math.min(n - 1.001, v)), x = f((lon - r.w) / r.dx, r.nx), y = f((r.n - lat) / r.dy, r.ny), z = f((h - r.h0) / r.dh, r.nh);
    const i = x | 0, j = y | 0, k = z | 0, tx = x - i, ty = y - j, tz = z - k, L = r.nx * r.ny;
    const lay = (o) => (val(r, a, o) * (1 - tx) + val(r, a, o + 1) * tx) * (1 - ty) + (val(r, a, o + r.nx) * (1 - tx) + val(r, a, o + r.nx + 1) * tx) * ty;
    const o = k * L + j * r.nx + i;
    return lay(o) * (1 - tz) + lay(o + L) * tz;
  };
  // Schneehöhe und Unsicherheit aus dem Raster
  SG.at = (r, lat, lon, h) => ({ cm: Math.max(0, mixAt(r.g, r, lat, lon, h) + GR * h), u: mixAt(r.u, r, lat, lon, h) });
  // Grundwerte für eine Kartenkachel: n mal n Orte, je alle Höhenstufen (für js/tilework.js)
  SG.tile = (r, lats, lons) => {
    const out = new Float32Array(lats.length * lons.length * r.nh); let o = 0;
    for (const la of lats) for (const lo of lons) for (let k = 0; k < r.nh; k++) out[o++] = mixAt(r.g, r, la, lo, r.h0 + k * r.dh);
    return out;
  };
  // Vorsichtiger Wert für die Frage «reicht der Schnee?»
  SG.safe = (cm, u) => Math.max(0, cm - 0.3 * u);
})();
