/* Avatar, Teil 3: Fotos. Gesicht und echte Kleider aus einem Foto auf die Figur legen.
   Alles wird auf dem Gerät gerechnet, kein Foto wird gesendet. Gespeichert wird nur der zugeschnittene Teil (ap2_avatarPics). */
(function () {
  'use strict';
  const AP = window.AP;
  const F = (AP.avfoto = {});
  const KEY = 'avatarPics', OK = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/, N = 448;

  // ---------- Speicher: { face: Bild, k12ab: Bild, … } ----------
  let pics = null; const imgs = new Map(); let ver = 0;
  F.clean = (x) => { const o = {}; if (x && typeof x === 'object') for (const k of Object.keys(x)) if (/^(face|face-a|face-b|hair|k[a-z0-9]{3,12})$/.test(k) && typeof x[k] === 'string' && x[k].length < 400000 && OK.test(x[k])) o[k] = x[k]; return o; };
  const all = () => (pics = pics || F.clean(AP.store.get(KEY, null)));
  F.reset = () => { pics = null; imgs.clear(); ver++; };
  F.has = (k) => !!all()[k];
  F.put = (k, url) => { const o = { ...all() }; if (url) o[k] = url; else delete o[k]; if (AP.store.set(KEY, o) === false) { AP.toast('Der Speicher auf diesem Gerät ist voll.'); return false; } pics = o; imgs.delete(k); ver++; return true; };
  F.keep = (ids) => { const o = {}; for (const k of Object.keys(all())) if (k.startsWith('face') || k === 'hair' || ids.includes(k)) o[k] = all()[k]; if (Object.keys(o).length !== Object.keys(all()).length) { AP.store.set(KEY, o); pics = o; } };

  // ---------- Foto lesen ----------
  F.read = (file) => new Promise((res, rej) => {
    if (!file || !/^image\//.test(file.type || 'image/')) return rej(new Error('kein Bild'));
    const url = URL.createObjectURL(file), im = new Image();
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('nicht lesbar')); };
    im.onload = () => { const k = Math.min(1, 1100 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c); };
    im.src = url;
  });

  const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
  const med = (L) => { const s = [0, 1, 2].map((k) => L.map((p) => p[k]).sort((a, b) => a - b)); return s.map((v) => v[v.length >> 1]); };
  const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

  /* Drei Punkte im Foto (A links, B rechts, C unten) auf drei feste Stellen im Feld legen. Daraus folgen Lage, Grösse und Drehung. */
  const solve = (src, dst) => { // src: Punkte im Foto, dst: Ziel in Pixeln. Zurück: Matrix für setTransform
    const [a, b, c] = src, [p, q, r] = dst, d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(d) < 1) return null;
    const f = (k) => { const u = q[k] - p[k], v = r[k] - p[k], m = (u * (c[1] - a[1]) - v * (b[1] - a[1])) / d, n = (v * (b[0] - a[0]) - u * (c[0] - a[0])) / d; return [m, n, p[k] - m * a[0] - n * a[1]]; };
    const X = f(0), Y = f(1); return [X[0], Y[0], X[1], Y[1], X[2], Y[2]];
  };
  const fx = (x) => (0.5 + x / 2.3), fy = (y) => (0.5 - y / 2.3);
  // Wohin die drei Punkte gehören, als Anteil des Felds. Gleiche Masse wie in js/avatar3d.js
  F.KIND = {
    face: { pins: ['Auge links im Bild', 'Auge rechts im Bild', 'Mitte vom Mund'], to: [[fx(-0.45), fy(0.01)], [fx(0.45), fy(0.01)], [fx(0), fy(-0.58)]], hint: 'Zieh die drei Punkte auf die Augen und die Mitte vom Mund.', guess: [[0.4, 0.42], [0.6, 0.42], [0.5, 0.62]] },
    top: { pins: ['Schulter links im Bild', 'Schulter rechts im Bild', 'Saum unten, Mitte'], to: [[0.5 - 0.33, 0.17], [0.5 + 0.33, 0.17], [0.5, 0.97]], hint: 'Zieh die Punkte auf die zwei Schulternähte und unten auf die Mitte vom Saum.', guess: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.9]] },
    bottom: { pins: ['Bund links im Bild', 'Bund rechts im Bild', 'Unten, zwischen den Hosenbeinen'], to: [[0.07, 0.03], [0.93, 0.03], [0.5, 0.97]], hint: 'Zieh die Punkte auf den Bund links und rechts und unten in die Mitte zwischen die Hosenbeine.', guess: [[0.34, 0.08], [0.66, 0.08], [0.5, 0.94]] },
    pack: { pins: ['Ecke oben links', 'Ecke oben rechts', 'Unten, Mitte'], to: [[0.06, 0.08], [0.94, 0.08], [0.5, 0.97]], hint: 'Nimm ein Foto der Aussenseite. Zieh die Punkte auf die oberen Ecken und unten in die Mitte.', guess: [[0.3, 0.14], [0.7, 0.14], [0.5, 0.9]] }
  };

  /* Hintergrund finden: vom Bildrand her alles, was dort ähnlich aussieht. Klappt bei einfarbigem Grund (Produktfoto, Boden, Wand).
     Zurück: Maske (1 = Hintergrund) oder null, wenn kein klarer Grund da ist */
  F.background = (cv) => {
    const w = cv.width, h = cv.height, d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, edge = [];
    for (let x = 0; x < w; x += 4) edge.push(x, (h - 1) * w + x); for (let y = 0; y < h; y += 4) edge.push(y * w, y * w + w - 1);
    const at = (i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], bg = med(edge.map(at)), far = (i) => Math.abs(d[i * 4] - bg[0]) + Math.abs(d[i * 4 + 1] - bg[1]) + Math.abs(d[i * 4 + 2] - bg[2]);
    if (edge.filter((i) => far(i) < 70).length < edge.length * 0.6) return null;
    const m = new Uint8Array(w * h), st = []; for (const i of edge) if (!m[i] && far(i) < 70) { m[i] = 1; st.push(i); }
    let n = st.length;
    while (st.length) { const i = st.pop(), x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < m.length && !m[j] && far(j) < 70 && Math.abs(d[i * 4] - d[j * 4]) + Math.abs(d[i * 4 + 1] - d[j * 4 + 1]) + Math.abs(d[i * 4 + 2] - d[j * 4 + 2]) < 26) { m[j] = 1; n++; st.push(j); } }
    return n > w * h * 0.94 ? null : m;
  };
  // Punkte aus der freigestellten Form vorschlagen: Breite oben und unterste Mitte
  F.fromMask = (kind, m, w, h) => {
    const row = (y) => { let a = -1, b = -1; for (let x = 0; x < w; x++) if (!m[y * w + x]) { if (a < 0) a = x; b = x; } return a < 0 ? null : [a, b]; }; let t = 0, e = h - 1; while (t < h && !(row(t) && row(t)[1] - row(t)[0] > w * 0.04)) t++; while (e > t && !(row(e) && row(e)[1] - row(e)[0] > w * 0.04)) e--; if (e - t < h * 0.3) return null;
    const H = e - t, mid = row(Math.round(t + H * 0.75)) || [0, w], cx = (mid[0] + mid[1]) / 2, half = (mid[1] - mid[0]) / 2;
    if (kind === 'top') { const r = row(Math.round(t + H * 0.5)), c = [0.5, 0.62, 0.9].map((k) => row(Math.round(t + H * k))).filter(Boolean).reduce((s, q) => s + (q[0] + q[1]) / 2, 0) / 3, d = Math.min(half, H * 0.42, r ? (r[1] - r[0]) / 2 : half) * 0.86; return [[(c - d) / w, (t + H * 0.15) / h], [(c + d) / w, (t + H * 0.15) / h], [c / w, (e - H * 0.01) / h]]; }
    const up = row(Math.round(t + H * 0.05)) || mid; return [[up[0] / w, (t + H * 0.03) / h], [up[1] / w, (t + H * 0.03) / h], [cx / w, (e - H * 0.01) / h]];
  };
  // Die zwei bis drei häufigsten Farben im Stück, die häufigste zuerst
  F.colors = (cv, mask) => {
    const w = cv.width, h = cv.height, d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, px = [];
    for (let y = 2; y < h; y += 5) for (let x = 2; x < w; x += 5) { const i = y * w + x; if (mask ? mask[i] : Math.hypot((x - w / 2) / (w * 0.32), (y - h / 2) / (h * 0.36)) > 1) continue; px.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]); }
    if (px.length < 12) return [];
    const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; let K = [med(px)]; while (K.length < 4) K.push(px.reduce((b, p) => { const q = Math.min(...K.map((c) => dist(c, p))); return q > b[1] ? [p, q] : b; }, [px[0], -1])[0]);
    let G; for (let r = 0; r < 8; r++) { G = K.map(() => []); for (const p of px) { let b = 0; for (let k = 1; k < K.length; k++) if (dist(p, K[k]) < dist(p, K[b])) b = k; G[b].push(p); } K = K.map((c, k) => (G[k].length ? med(G[k]) : c)); }
    const L = K.map((c, k) => ({ c, n: G[k].length })).sort((a, b) => b.n - a.n), o = []; for (const x of L) if (x.n > px.length * 0.05 && !o.some((y) => dist(y, x.c) < 1500)) o.push(x.c); return o.slice(0, 3).map(hex);
  };

  // Aus Foto und Punkten das fertige Feld machen. fill = Farbe für alles ausserhalb
  F.warp = (kind, cv, pts, fill, mask) => {
    const M = solve(pts.map((p) => [p[0] * cv.width, p[1] * cv.height]), F.KIND[kind].to.map((p) => [p[0] * N, p[1] * N])); if (!M) return null;
    let src = cv; if (mask) { src = document.createElement('canvas'); src.width = cv.width; src.height = cv.height; const x = src.getContext('2d'); x.drawImage(cv, 0, 0); const im = x.getImageData(0, 0, cv.width, cv.height); for (let i = 0; i < mask.length; i++) if (mask[i]) im.data[i * 4 + 3] = 0; x.putImageData(im, 0, 0); }
    const o = document.createElement('canvas'); o.width = o.height = N; const x = o.getContext('2d', { willReadFrequently: true }); x.fillStyle = fill || '#888888'; x.fillRect(0, 0, N, N); x.imageSmoothingQuality = 'high'; x.setTransform(...M); x.drawImage(src, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0); return o;
  };
  /* Gesicht ab 4.16: gerade gedreht, aber nicht verzerrt, damit die Form stimmt. Augen auf festem Abstand */
  const S2 = 640, E2 = 0.27, EY = 0.42, alt = [0.45 / 1.15, 0.59 / 2.3]; // alt = Augenabstand und Weg bis zum Mund im Bild bis 4.15
  F.face2 = (cv, pts) => { const q = pts.map((p) => [p[0] * cv.width, p[1] * cv.height]), dx = q[1][0] - q[0][0], dy = q[1][1] - q[0][1], mx = (q[0][0] + q[1][0]) / 2, my = (q[0][1] + q[1][1]) / 2, d = Math.max(Math.hypot(dx, dy), Math.hypot(q[2][0] - mx, q[2][1] - my) * 0.9); if (d < 4) return null; const o = document.createElement('canvas'), k = (E2 * S2) / d; o.width = o.height = S2; const x = o.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#9A9A9A'; x.fillRect(0, 0, S2, S2); x.imageSmoothingQuality = 'high'; x.translate(S2 / 2, EY * S2); x.rotate(-Math.atan2(dy, dx)); x.scale(k, k); x.drawImage(cv, -mx, -my); return o; };
  // Punkte aus dem Ausschnitt von face2 zurück ins Foto rechnen
  F.back2 = (cv, q, P) => { const p = q.map((v) => [v[0] * cv.width, v[1] * cv.height]), dx = p[1][0] - p[0][0], dy = p[1][1] - p[0][1], mx = (p[0][0] + p[1][0]) / 2, my = (p[0][1] + p[1][1]) / 2, k = Math.max(Math.hypot(dx, dy), Math.hypot(p[2][0] - mx, p[2][1] - my) * 0.9) / E2, w = Math.atan2(dy, dx); return P.map(([u, v]) => { const X = (u - 0.5) * k, Y = (v - EY) * k; return [(mx + X * Math.cos(w) - Y * Math.sin(w)) / cv.width, (my + X * Math.sin(w) + Y * Math.cos(w)) / cv.height]; }); };
  // Von ungefähren Punkten aus genau werden. Zurück: { pts, m } oder null, wenn dort kein Gesicht ist
  F.track = (cv, q, n = 2) => { const GS = AP.gesicht; let m = null, at = q; for (let i = 0; i < n; i++) { const o = F.face2(cv, q); m = o && GS.find(o); if (!m || m.ok < 0.5) return null; at = q; q = F.back2(cv, q, GS.pins(m.p)); } return { pts: q, m, at }; };
  // Gesicht irgendwo im Foto finden: suchen, dann mit dem feinen Netz prüfen. Falsche Treffer fallen weg
  F.locate = (cv) => { const s = AP.gesicht?.ready && AP.gesicht.seek(cv); if (!s) return null; for (const c of s.all) { const t = F.track(cv, c.pins, 3); if (t && t.m.ok > 0.6) return { ...t, n: s.n }; } return null; };
  // Gespeicherte Seitenansichten: [{ cv }] oder { wait }
  F.sides = () => { const o = [], w = []; for (const k of ['face-a', 'face-b']) { const u = all()[k]; if (!u) continue; const q = load(k, u); if (!q.ok) { if (!q.bad) w.push(q.p); continue; } if (!q.v2) { const c = document.createElement('canvas'); c.width = c.height = S2; c.getContext('2d', { willReadFrequently: true }).drawImage(q.im, 0, 0, S2, S2); c._n = 's' + ++F.n; q.v2 = c; } o.push(q.v2); } return { cvs: o, wait: w.length ? Promise.all(w) : null }; };
  // Gespeichertes Gesicht in die neue Form bringen (v 1 = bis 4.15) und für die einfache Figur zurück
  F.faceImg = (v) => { const u = all().face; if (!u) return null; const o = load('face', u); if (!o.ok) return o.bad ? null : o; if (o.v2) return o; const c = document.createElement('canvas'); c.width = c.height = S2; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; if (v === 2) x.drawImage(o.im, 0, 0, S2, S2); else { const w = o.im.width, a = (E2 * S2) / (alt[0] * w), b = (E2 * S2) / (alt[1] * w); x.fillStyle = '#9A9A9A'; x.fillRect(0, 0, S2, S2); x.drawImage(o.im, S2 / 2 - 0.5 * w * a, EY * S2 - 0.4957 * w * b, w * a, w * b); } c._n = 'g' + ++F.n; o.v2 = c; return o; };
  // Gespeicherte Haarkarte: { cv } oder { wait }
  F.hairImg = () => { const u = all().hair; if (!u) return {}; const o = load('hair', u); if (!o.ok) return o.bad ? {} : { wait: o.p }; if (!o.v2) { const c = document.createElement('canvas'); c.width = o.im.width; c.height = o.im.height; c.getContext('2d', { willReadFrequently: true }).drawImage(o.im, 0, 0); c._n = 'm' + ++F.n; o.v2 = c; } return { cv: o.v2 }; };
  F.face1 = (c) => { const o = document.createElement('canvas'); o.width = o.height = N; const x = o.getContext('2d', { willReadFrequently: true }), a = (alt[0] * N) / (E2 * c.width), b = (alt[1] * N) / (E2 * c.width); x.drawImage(c, N / 2 - 0.5 * c.width * a, 0.4957 * N - EY * c.width * b, c.width * a, c.width * b); o._n = 'e' + c._n; return o; };
  // Farbe der Ärmel: das, was im Foto links und rechts neben dem Rumpf liegt
  F.sleeve = (o, fill) => { const d = o.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, N, N).data, f = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16)), a = []; let n = 0; for (let y = N * 0.3 | 0; y < N * 0.62; y += 4) for (const X of [[0, 0.13], [0.87, 1]]) for (let x = X[0] * N | 0; x < X[1] * N; x += 4) { const i = (y * N + x) * 4; n++; if (Math.abs(d[i] - f[0]) + Math.abs(d[i + 1] - f[1]) + Math.abs(d[i + 2] - f[2]) > 6) a.push([d[i], d[i + 1], d[i + 2]]); } return a.length > n * 0.12 ? hex(med(a)) : fill; };
  // Haut aus Wangen und Stirn, Haare von oben am Kopf
  F.faceColors = (o) => {
    const x = o.getContext('2d', { willReadFrequently: true }), pick = (L, r = 9) => { const a = []; for (const [u, v] of L) { const d = x.getImageData(Math.round(fx(u) * N) - r, Math.round(fy(v) * N) - r, 2 * r, 2 * r).data; for (let i = 0; i < d.length; i += 12) a.push([d[i], d[i + 1], d[i + 2]]); } return a; };
    const s = pick([[-0.48, -0.3], [0.48, -0.3], [-0.3, -0.33], [0.3, -0.33], [0, 0.3]]).sort((a, b) => lum(a) - lum(b)), skin = med(s.slice(s.length * 0.35 | 0, s.length * 0.9 | 0)), h = pick([[0, 0.84], [-0.35, 0.8], [0.35, 0.8], [-0.6, 0.66], [0.6, 0.66]], 7).sort((a, b) => lum(a) - lum(b)); return { skin: hex(skin), hair: hex(med(h.slice(h.length * 0.2 | 0, h.length * 0.7 | 0))) };
  };
  // Erster Vorschlag für die Punkte im Gesicht: Erkennung des Browsers, sonst die grösste hautfarbene Fläche
  F.guessFace = async (cv) => {
    try { if (window.FaceDetector) { const f = (await new window.FaceDetector({ maxDetectedFaces: 1 }).detect(cv))[0], e = (f?.landmarks || []).filter((l) => l.type === 'eye').map((l) => l.locations.reduce((a, p) => [a[0] + p.x / l.locations.length, a[1] + p.y / l.locations.length], [0, 0])).sort((a, b) => a[0] - b[0]), m = (f?.landmarks || []).find((l) => l.type === 'mouth'); if (e.length === 2 && m) { const q = m.locations.reduce((a, p) => [a[0] + p.x / m.locations.length, a[1] + p.y / m.locations.length], [0, 0]); return [e[0], e[1], q].map((p) => [p[0] / cv.width, p[1] / cv.height]); } } } catch {}
    const w = 90, h = Math.max(20, Math.round((w * cv.height) / cv.width)), c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); let best = [];
    for (let i = 0; i < m.length; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], cb = 128 - 0.169 * r - 0.331 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.419 * g - 0.081 * b; if (cr > 135 && cr < 180 && cb > 80 && cb < 130 && r > 50) m[i] = 1; }
    for (let i = 0; i < m.length; i++) if (m[i] === 1) { const L = [i]; m[i] = 2; for (let k = 0; k < L.length; k++) { const j = L[k], X = j % w; for (const n of [X ? j - 1 : -1, X < w - 1 ? j + 1 : -1, j - w, j + w]) if (n >= 0 && n < m.length && m[n] === 1) { m[n] = 2; L.push(n); } } if (L.length > best.length) best = L; }
    if (best.length < m.length * 0.02) return F.KIND.face.guess;
    const xs = best.map((i) => i % w).sort((a, b) => a - b), top = Math.min(...best.map((i) => i / w | 0)), cx = xs[xs.length >> 1] / w; let fw = (xs[xs.length * 0.93 | 0] - xs[xs.length * 0.07 | 0]) / w; fw = Math.max(0.1, Math.min(0.6, fw)); const k = (fw * cv.width) / cv.height, t = top / h;
    // Genauer: zwei dunkle Augen auf gleicher Höhe mit heller Haut darunter und dazwischen, darunter ein roter Mund
    const S = 260 / (fw * cv.width) * 0.5, gw = Math.round(cv.width * S), gh = Math.round(cv.height * S); if (gw < 1600 && gh < 1600) {
      const q = document.createElement('canvas'); q.width = gw; q.height = gh; const z = q.getContext('2d', { willReadFrequently: true }); z.drawImage(cv, 0, 0, gw, gh); const D = z.getImageData(0, 0, gw, gh).data, W1 = gw + 1, L = new Float64Array(W1 * (gh + 1)), R = new Float64Array(W1 * (gh + 1));
      for (let y = 0; y < gh; y++) { let a = 0, b = 0; for (let X = 0; X < gw; X++) { const i = (y * gw + X) * 4; a += lum([D[i], D[i + 1], D[i + 2]]); b += D[i] - D[i + 1]; L[(y + 1) * W1 + X + 1] = L[y * W1 + X + 1] + a; R[(y + 1) * W1 + X + 1] = R[y * W1 + X + 1] + b; } }
      const box = (A, X, Y, rw, rh) => { const x0 = Math.max(0, Math.round(X - rw)), x1 = Math.min(gw, Math.round(X + rw)), y0 = Math.max(0, Math.round(Y - rh)), y1 = Math.min(gh, Math.round(Y + rh)); return x1 <= x0 || y1 <= y0 ? 0 : (A[y1 * W1 + x1] - A[y0 * W1 + x1] - A[y1 * W1 + x0] + A[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0)); };
      const CX = cx * gw, T0 = t * gh; let b = null; for (let d = 42; d <= 84; d += 3) for (let Y = T0 + 18; Y < T0 + 190; Y += 2) for (let X = CX - 30; X <= CX + 30; X += 2) { const e = [-1, 1].map((s) => { const X2 = X + (s * d) / 2, eye = box(L, X2, Y, d * 0.15, d * 0.08); return Math.min(box(L, X2, Y + d * 0.36, d * 0.17, d * 0.1), box(L, X, Y + d * 0.1, d * 0.12, d * 0.14)) - eye; }); const s0 = Math.min(...e); if (s0 < 12 || (b && s0 + 30 < b.s)) continue; let mo = -1e9, mY = 0; for (let m = 0.9; m <= 1.3; m += 0.05) { const v = box(R, X, Y + d * m, d * 0.28, d * 0.07) - (box(R, X, Y + d * (m + 0.32), d * 0.2, d * 0.07) + box(R, X, Y + d * (m - 0.3), d * 0.26, d * 0.06)) / 2; if (v > mo) { mo = v; mY = Y + d * m; } } const s = s0 + Math.max(-20, Math.min(30, mo)) - Math.abs(X - CX) * 0.15 - Math.abs(e[0] - e[1]) * 0.25; if (!b || s > b.s) b = { s, p: [[X - d / 2, Y], [X + d / 2, Y], [X, mY]] }; }
      if (b) return b.p.map((p) => [p[0] / gw, p[1] / gh]);
    }
    return [[cx - fw * 0.24, t + k * 0.52], [cx + fw * 0.24, t + k * 0.52], [cx, t + k * 1.06]].map((p) => p.map((v) => Math.max(0.03, Math.min(0.97, v))));
  };

  // Ausschnitt rund um ein kleines Gesicht, damit man die Punkte genau setzen kann
  F.near = (cv, p) => {
    const d = Math.abs(p[1][0] - p[0][0]) * cv.width, s = Math.round(d * 5); if (s < 60 || s > Math.min(cv.width, cv.height) * 0.9) return null; const cx = (p[0][0] + p[1][0]) / 2 * cv.width, cy = (p[0][1] * cv.height + p[2][1] * cv.height) / 2, x = Math.round(Math.max(0, Math.min(cv.width - s, cx - s / 2))), y = Math.round(Math.max(0, Math.min(cv.height - s, cy - s * 0.52)));
    const o = document.createElement('canvas'), k = Math.max(1, 640 / s); o.width = o.height = Math.round(s * k); const z = o.getContext('2d', { willReadFrequently: true }); z.imageSmoothingQuality = 'high'; z.drawImage(cv, x, y, s, s, 0, 0, o.width, o.height); return { cv: o, pts: p.map((q) => [(q[0] * cv.width - x) / s, (q[1] * cv.height - y) / s]) };
  };
  // ---------- Punkte setzen ----------
  F.pinsHtml = (kind) => `<p class="av-p">${F.KIND[kind].hint}</p><div class="av-pins" id="avPins">${F.KIND[kind].pins.map((l, i) => `<button type="button" class="av-pin" data-pin="${i}" aria-label="${l}. Mit den Pfeiltasten verschieben."><i></i><span>${i + 1}</span></button>`).join('')}</div><ol class="av-pinl">${F.KIND[kind].pins.map((l) => `<li>${l}</li>`).join('')}</ol>`;
  F.pins = (root, cv, pts, onMove) => {
    const box = AP.$('#avPins', root), set = (b, p) => { b.style.left = p[0] * 100 + '%'; b.style.top = p[1] * 100 + '%'; }; cv.className = 'av-foto'; box.prepend(cv); let t = 0; const soon = () => { if (!t) t = setTimeout(() => { t = 0; if (box.isConnected) onMove(pts); }, 70); };
    AP.$$('[data-pin]', box).forEach((b, i) => {
      set(b, pts[i]); let id = null, off = [0, 0]; const mv = (x, y) => { pts[i] = [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]; set(b, pts[i]); soon(); };
      b.onpointerdown = (e) => { id = e.pointerId; try { b.setPointerCapture(id); } catch {} const r = cv.getBoundingClientRect(); off = [pts[i][0] - (e.clientX - r.left) / r.width, pts[i][1] - (e.clientY - r.top) / r.height]; };
      b.onpointermove = (e) => { if (e.pointerId !== id) return; const r = cv.getBoundingClientRect(); mv((e.clientX - r.left) / r.width + off[0], (e.clientY - r.top) / r.height + off[1]); }; b.onpointerup = b.onpointercancel = () => { id = null; };
      b.onkeydown = (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { const k = e.shiftKey ? 0.03 : 0.006; mv(pts[i][0] + d[0] * k, pts[i][1] + d[1] * k); e.preventDefault(); e.stopPropagation(); } };
    });
    soon();
  };

  // ---------- Das gemeinsame Bild für die Figur ----------
  const boards = new Map();
  const load = (k, url) => { if (imgs.has(k)) return imgs.get(k); const im = new Image(), o = { im, ok: false }; o.p = new Promise((r) => { im.onload = () => { o.ok = true; r(); }; im.onerror = () => { o.bad = true; r(); }; }); im.src = url; imgs.set(k, o); return o; };
  const ink = (c) => (lum([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))) > 140 ? '#1B2024' : '#FFFFFF');
  /* need = { face, top, bottom, pack: Schlüssel oder Bildfläche (Vorschau), texts: { ltop: [Text, Farbe darunter], … } }
     Zurück: { tx (was es gibt), cv, ver, wait (Versprechen, falls Bilder noch laden) } */
  F.board = (need) => {
    const tx = {}, wait = [], draw = []; let sig = String(ver);
    for (const k of ['face', 'top', 'bottom', 'pack']) { const s = need[k]; if (!s) continue; if (s.getContext) { draw.push([k, s]); tx[k] = true; sig += `|${k}:live${s._n || 0}`; continue; } const url = all()[s]; if (!url) continue; const o = load(s, url); if (o.ok) { draw.push([k, o.im]); tx[k] = true; sig += `|${k}:${s}`; } else if (!o.bad) wait.push(o.p); }
    for (const [k, v] of Object.entries(need.texts || {})) if (v?.[0]) { tx[k] = true; sig += `|${k}:${v.join('~')}`; }
    if (!Object.keys(tx).length) return { tx, wait: wait.length ? Promise.all(wait) : null };
    sig += need.big ? '|gross' : ''; const SZ = need.big ? 2048 : 1024; let b = boards.get(sig);
    if (!b) {
      const cv = document.createElement('canvas'); cv.width = cv.height = SZ; const x = cv.getContext('2d'), C = AP.av3d.CELL; for (const [k, im] of draw) { const c = C[k]; x.drawImage(im, c[0] * SZ, c[1] * SZ, c[2] * SZ, c[3] * SZ); }
      for (const [k, v] of Object.entries(need.texts || {})) if (v?.[0]) { const c = C[k], w = c[2] * SZ, h = c[3] * SZ; let px = 50 * SZ / 1024; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = ink(v[1]); do { x.font = `800 ${px}px "Plus Jakarta Sans", sans-serif`; px -= 2; } while (px > 14 && x.measureText(v[0]).width > w - 16); x.fillText(v[0], c[0] * SZ + w / 2, c[1] * SZ + h / 2 + 2, w - 12); }
      b = { cv, ver: ++F.n }; boards.set(sig, b); if (boards.size > 5) boards.delete(boards.keys().next().value);
    }
    return { tx, cv: b.cv, ver: b.ver, wait: wait.length ? Promise.all(wait) : null };
  };
  F.n = 0;
  F.N = N;
})();
