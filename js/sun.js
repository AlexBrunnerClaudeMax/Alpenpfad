/* Sonne und Schatten.
   Karte: Der Schatten der Berge wird aus dem Höhenmodell gerechnet (js/dem.js), für jede Uhrzeit neu.
   Tour: Wo gehst du in der Sonne, wo im Schatten, und mit welcher Startzeit ändert sich das?
   Gerechnet sind nur die Berge. Wald, Häuser und Wolken sind nicht drin, das steht auch in der App. */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.sun = { on: false, mins: 12 * 60, mode: 'now' });
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  let bar = null, playId = null, bound = false, seq = 0, dot = null;

  // Kompakte astronomische Sonnenposition (Genauigkeit ~0.5°, 100 % offline)
  S.pos = (date, lat, lon) => {
    const d = (date.getTime() / 864e5) - 10957.5;
    const g = (357.529 + 0.98560028 * d) * RAD;
    const q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    const e = (23.439 - 0.00000036 * d) * RAD;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    const ha = ((gmst * 15 + lon) * RAD) - ra;
    const phi = lat * RAD;
    const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * DEG;
    const cosAz = (Math.sin(dec) - Math.sin(phi) * sinAlt) / (Math.cos(phi) * Math.cos(alt * RAD) || 1e-9);
    let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) * DEG;
    if (Math.sin(ha) > 0) az = 360 - az;
    return { az: (az + 360) % 360, alt };
  };

  const DIRS = ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'];
  const dir8 = (az) => DIRS[Math.round(az / 45) % 8];
  const fmtHm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const MIN = 60e3;

  // ---------- Rechnen: ein Punkt, eine Route ----------
  // Zeiten mit Sonne an einem Punkt: [[von, bis], …], hz = Horizont aus AP.dem
  S.windows = (hz, ll, date, step = 5) => {
    const day = new Date(date + 'T00:00').getTime(), out = []; let from = null;
    for (let m = 180; m <= 1380; m += step) {
      const d = new Date(day + m * MIN), p = S.pos(d, ll[1], ll[0]), on = p.alt > 0 && p.alt > AP.dem.horizon(hz, p.az);
      if (on && from == null) from = d; else if (!on && from != null) { if (d - from >= 10 * MIN) out.push([from, d]); from = null; }
    }
    return out;
  };
  /* Unterwegs: pts = [{ ll, share (0 bis 1 der Gehzeit), hz }], start = Date, walk = Minuten mit Pausen.
     state je Punkt: s Sonne, b Schatten der Berge, n vor Sonnenaufgang oder nach Sonnenuntergang */
  S.walk = (pts, start, walk) => {
    const r = { s: 0, b: 0, n: 0, st: [] };
    pts.forEach((p, i) => {
      const d = new Date(+start + p.share * walk * MIN), q = S.pos(d, p.ll[1], p.ll[0]);
      const st = q.alt <= -0.3 ? 'n' : p.hz && q.alt <= AP.dem.horizon(p.hz, q.az) ? 'b' : 's';
      const a = i ? (pts[i - 1].share + p.share) / 2 : 0, z = i < pts.length - 1 ? (p.share + pts[i + 1].share) / 2 : 1;
      r[st] += (z - a) * walk; r.st.push([st, a, z]);
    });
    return r;
  };
  // Punkte entlang der Linie mit ihrem Anteil an der Gehzeit: bergauf dauert länger. prof = [{ d, h }] oder null
  S.samples = (coords, prof) => {
    const cum = AP.data.cum(coords), L = cum[cum.length - 1]; if (!(L > 50)) return [];
    const n = Math.max(12, Math.min(60, Math.round(L / 250))), P0 = prof?.length > 2 ? prof[prof.length - 1].d : 0, out = [];
    const hAt = (u) => { if (!P0) return null; const d = u * P0; let k = 1; while (k < prof.length - 1 && prof[k].d < d) k++; const a = prof[k - 1], b = prof[k]; return a.h + (b.h - a.h) * Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d || 1))); };
    let w = 0, prev = null;
    for (let i = 0; i <= n; i++) {
      const u = i / n, h = hAt(u); let j = 1; while (j < cum.length - 1 && cum[j] < u * L) j++;
      const f = Math.max(0, Math.min(1, (u * L - cum[j - 1]) / (cum[j] - cum[j - 1] || 1))), a = coords[j - 1], b = coords[j];
      if (i) { const dh = h != null && prev != null ? h - prev : 0; w += L / n / 1000 + (dh > 0 ? dh / 100 : -dh / 150); }
      out.push({ ll: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], u, km: (u * L) / 1000, h, w }); prev = h;
    }
    out.forEach((p) => (p.share = p.w / (w || 1)));
    return out;
  };
  // Beste Startzeit für Sonne oder Schatten, bei Licht am Start und mit Reserve am Abend
  S.scan = (pts, date, walk, latest) => {
    const rise = AP.dayplan.sun(date).rise, now = date === AP.isoDate(new Date()) ? Date.now() : 0, out = [];
    const day = new Date(date + 'T00:00').getTime();
    for (let m = 5 * 60; m <= 20 * 60; m += 30) { const st = day + m * MIN; if (st < +rise - 15 * MIN || st > +latest || st < now) continue; const r = S.walk(pts, st, walk); out.push({ start: new Date(st), ...r }); }
    return out;
  };

  // ---------- Tour-Seite ----------
  const mem = new Map();
  S.forTour = async (t, coords, prof) => {
    const k = t.key + ':' + coords.length + (prof ? 'p' : ''); if (mem.has(k)) return mem.get(k);
    const pts = S.samples(coords, prof); if (!pts.length) return null;
    const hz = await AP.dem.horizons(pts.map((p) => p.ll));
    pts.forEach((p, i) => (p.hz = hz[i]));
    const r = { pts, partial: hz.partial || hz.some((x) => !x) };
    if (!r.partial) { mem.set(k, r); if (mem.size > 12) mem.delete(mem.keys().next().value); }
    return r;
  };
  const dur = (m) => (m < 3 ? 'nie' : AP.fmtMin(Math.max(5, Math.round(m / 5) * 5)));
  const span = (w) => (w.length ? w.slice(0, 3).map(([a, b]) => `${AP.fmtTime(a)} bis ${AP.fmtTime(b)}`).join(' und ') : 'den ganzen Tag keine Sonne');
  S.tourCard = async (box, t, coords, prof, date, planned) => {
    if (!box) return;
    const my = (box._my = (box._my || 0) + 1);
    if (!box.firstElementChild) box.innerHTML = '<div class="skeleton" style="height:150px"></div>';
    let r = null; try { r = await S.forTour(t, coords, prof); } catch {}
    if (box._my !== my || !box.isConnected) return;
    if (!r) { box.innerHTML = `<div class="notice warn">${AP.ic('info')}<span><b>Schatten gerade nicht berechenbar.</b> Das Höhenmodell ist nicht erreichbar.<br><button type="button" class="btn sm" id="suAgain" style="margin-top:8px">Nochmals versuchen</button></span></div>`; AP.$('#suAgain', box).onclick = () => { box.innerHTML = ''; S.tourCard(box, t, coords, prof, date, planned); }; return; }
    const walk = AP.dayplan.walk(t), sun = AP.dayplan.sun(date), latest = AP.dayplan.latest(t, date), day = new Date(date + 'T00:00').getTime();
    const list = S.scan(r.pts, date, walk, latest), shade = list.slice().sort((a, b) => b.b - a.b || a.start - b.start)[0], light = list.slice().sort((a, b) => b.s - a.s || a.start - b.start)[0];
    const lo = Math.ceil((+sun.rise - day) / MIN / 15) * 15 - 15, hi = Math.max(lo + 60, Math.floor((+latest - day) / MIN / 15) * 15);
    let m = Math.max(lo, Math.min(hi, Math.round(((+(planned || (light && light.start) || sun.rise)) - day) / MIN / 15) * 15));
    const top = r.pts.reduce((a, b) => ((b.h ?? -1) > (a.h ?? -1) ? b : a)), end = r.pts[r.pts.length - 1], ends = AP.dist(r.pts[0].ll, end.ll) > 300;
    const place = [['Am Start', r.pts[0]], top.h != null && top.u > 0.05 && top.u < 0.95 && ['Zuoberst', top], ends && ['Am Ziel', end]].filter(Boolean).filter(([, p]) => p.hz);
    const differ = shade && light && Math.abs(light.s - shade.s) >= 15;
    box.innerHTML = `<div class="card su-card">
        <div class="su-now" aria-live="polite"><b id="suHead"></b><span id="suTxt"></span></div>
        <div class="su-bar" id="suBar" role="img"></div>
        <div class="su-km num"><span>Start</span><span>${(end.km / 2).toFixed(1)} km</span><span>${end.km.toFixed(1)} km</span></div>
        <div class="su-leg"><span><i class="s"></i>Sonne</span><span><i class="b"></i>Schatten der Berge</span><span><i class="n"></i>Dunkel</span></div>
        <label class="su-rng"><span>Startzeit</span><input type="range" id="suStart" min="${lo}" max="${hi}" step="15" value="${m}" aria-label="Startzeit für Sonne und Schatten"></label>
        ${differ ? `<div class="row su-best"><button type="button" class="btn sm grow" data-su="${(+shade.start - day) / MIN}">Mehr Schatten: ${AP.fmtTime(shade.start)}</button><button type="button" class="btn sm grow" data-su="${(+light.start - day) / MIN}">Mehr Sonne: ${AP.fmtTime(light.start)}</button></div>` : list.length ? '<p class="muted su-note">Die Startzeit ändert an diesem Tag kaum etwas.</p>' : ''}
      </div>
      <div class="card su-places">${place.map(([l, p]) => `<div><b>${l}${p.h != null ? ` <small>${AP.fmtNum(Math.round(p.h))} m</small>` : ''}</b><span class="num">${span(S.windows(p.hz, p.ll, date))}</span></div>`).join('')}</div>
      <p class="muted su-note">Gerechnet sind nur die Berge, die Zeiten sind ungefähr. Wald, Häuser und Wolken sind nicht dabei.${r.partial ? ' Ein Teil des Geländes fehlt gerade, es kann mehr Schatten geben.' : ''}${prof ? '' : ' Das Höhenprofil fehlt, die Zeiten unterwegs sind darum gröber.'}</p>
      <button type="button" class="btn sm" id="suMap">${AP.ic('map', 16)} Schatten auf der Karte</button>`;
    const draw = () => {
      const st = new Date(day + m * MIN), x = S.walk(r.pts, st, walk);
      AP.$('#suHead', box).textContent = `Start um ${AP.fmtTime(st)}`;
      AP.$('#suTxt', box).textContent = ` Sonne: ${dur(x.s)}. Schatten der Berge: ${dur(x.b)}.${x.n >= 5 ? ` Dunkel: ${dur(x.n)}.` : ''}`;
      const b = AP.$('#suBar', box); let last = ''; const seg = [];
      // Der Balken zeigt die Strecke in Kilometern, wie das Höhenprofil
      x.st.forEach(([s], i) => { const a = i ? (r.pts[i - 1].u + r.pts[i].u) / 2 : 0, z = i < r.pts.length - 1 ? (r.pts[i].u + r.pts[i + 1].u) / 2 : 1; if (s === last) seg[seg.length - 1][2] = z; else seg.push([s, a, z]); last = s; });
      b.innerHTML = seg.map(([s, a, z]) => `<i class="${s}" style="width:${((z - a) * 100).toFixed(2)}%"></i>`).join('');
      b.setAttribute('aria-label', seg.map(([s, a, z]) => `Kilometer ${(a * end.km).toFixed(1)} bis ${(z * end.km).toFixed(1)}: ${s === 's' ? 'Sonne' : s === 'b' ? 'Schatten' : 'dunkel'}`).join(', '));
      AP.$('#suStart', box).setAttribute('aria-valuetext', AP.fmtTime(st) + ' Uhr');
    };
    AP.$('#suStart', box).oninput = (e) => { m = +e.target.value; draw(); };
    AP.$$('[data-su]', box).forEach((b) => (b.onclick = () => { AP.haptic?.(5); m = +b.dataset.su; AP.$('#suStart', box).value = String(m); draw(); }));
    AP.$('#suMap', box).onclick = () => { AP.haptic?.(6); S.day = date; S.toggle(true, m); };
    draw();
    return { sun: light, shade, list, r };
  };

  // ---------- Karte ----------
  S.day = null;
  function currentDate() {
    const base = S.day ? new Date(S.day + 'T12:00') : AP.discover?.date ? new Date(AP.discover.date()) : new Date();
    base.setHours(Math.floor(S.mins / 60), S.mins % 60, 0, 0);
    return base;
  }
  /* Zwei Bilder liegen übereinander auf der Karte:
     «sun-far» kommt aus dem Grundrelief der ganzen Schweiz. Es ist in der App dabei, darum ist es sofort da und deckt alles.
     «sun-cast» ist der sichtbare Ausschnitt mit feinen Höhen. Jede Kachel, die ankommt, macht ihn schärfer. Ein Loch gibt es nie.
     Lange Schatten von Bergen ausserhalb des Ausschnitts kommen aus dem groben Bild herein. */
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = 2; return c; };
  const canvas = mk(), farCv = mk(), SQ = [[8, 47], [8.01, 47], [8.01, 46.99], [8, 46.99]], LAY = [['sun-far', farCv], ['sun-cast', canvas]];
  const SZ = 512, FAR = 45000, MAXC = Math.min(window.screen?.width || 999, window.screen?.height || 999) < 700 ? 0.9e6 : 2.8e6;
  let far = null, near = null;

  function ensureLayer() {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return false;
    const beforeId = map.getLayer('tours-casing') ? 'tours-casing' : undefined;
    for (const [id, cv] of LAY) {
      if (!map.getSource(id)) map.addSource(id, { type: 'canvas', canvas: cv, coordinates: SQ, animate: false });
      if (!map.getLayer(id)) map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, beforeId);
    }
    if (!map.getLayer('sun-night')) map.addLayer({ id: 'sun-night', type: 'background', paint: { 'background-color': '#06132B', 'background-opacity': 0 } }, beforeId);
    return true;
  }
  const corners = (g) => { const D = AP.dem, la = (y) => D.lat(y / SZ, g.z), lo = (x) => D.lon(x / SZ, g.z), x1 = g.x0 + g.w, y1 = g.y0 + g.h; return [[lo(g.x0), la(g.y0)], [lo(x1), la(g.y0)], [lo(x1), la(y1)], [lo(g.x0), la(y1)]]; };
  const dress = (g, lat) => { g.cell = AP.dem.cell(g, lat); g.N = AP.dem.normals(g, g.cell, new Float32Array(g.w * g.h * 3)); return g; };

  // Grobes Gitter: Ausschnitt des Grundreliefs rund um das Bild. Aus der Ferne reicht die halbe Auflösung
  function farGrid(b, lat, zoom) {
    const D = AP.dem, G = zoom < 8.7 ? D.half(D.B) : D.B, m = FAR / D.cell(G, lat);
    const x0 = Math.max(0, Math.floor(D.mx(b[0], G.z) * SZ - G.x0 - m)), x1 = Math.min(G.w, Math.ceil(D.mx(b[2], G.z) * SZ - G.x0 + m)), y0 = Math.max(0, Math.floor(D.my(b[3], G.z) * SZ - G.y0 - m)), y1 = Math.min(G.h, Math.ceil(D.my(b[1], G.z) * SZ - G.y0 + m));
    if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    const key = [G.z, x0, y0, x1, y1].join(); if (far?.key === key) return far;
    const w = x1 - x0, h = y1 - y0, H = new Float32Array(w * h); for (let y = 0; y < h; y++) H.set(G.H.subarray((y + y0) * G.w + x0, (y + y0) * G.w + x1), y * w);
    return dress({ key, z: G.z, x0: G.x0 + x0, y0: G.y0 + y0, w, h, H }, lat);
  }
  // Feines Gitter für den sichtbaren Ausschnitt: zuerst aus dem Grundrelief gefüllt, dann Kachel für Kachel genauer
  function nearGrid(b, c, zoom) {
    const D = AP.dem; let z = Math.max(9, Math.min(14, Math.round(zoom + 0.15))), g;
    for (; ; z--) { const X0 = Math.floor(D.mx(b[0], z) * SZ), X1 = Math.ceil(D.mx(b[2], z) * SZ), Y0 = Math.floor(D.my(b[3], z) * SZ), Y1 = Math.ceil(D.my(b[1], z) * SZ); g = { z, x0: X0, y0: Y0, w: X1 - X0, h: Y1 - Y0 }; if (g.w * g.h <= MAXC || z <= 9) break; }
    const B = D.B, k = 2 ** (B.z - z), H = (g.H = new Float32Array(g.w * g.h));
    for (let y = 0; y < g.h; y++) {
      const fy = Math.max(0, Math.min(B.h - 1.001, (g.y0 + y + 0.5) * k - 0.5 - B.y0)), j = Math.floor(fy), v = fy - j;
      for (let x = 0; x < g.w; x++) { const fx = Math.max(0, Math.min(B.w - 1.001, (g.x0 + x + 0.5) * k - 0.5 - B.x0)), i = Math.floor(fx), u = fx - i, q = j * B.w + i; H[y * g.w + x] = (B.H[q] * (1 - u) + B.H[q + 1] * u) * (1 - v) + (B.H[q + B.w] * (1 - u) + B.H[q + B.w + 1] * u) * v; }
    }
    return dress(g, c[1]);
  }
  // Kacheln holen: zuerst eine viermal gröbere, dann die feinen, von der Mitte nach aussen. tick() nach jeder
  async function sharpen(g, alive, tick) {
    const D = AP.dem, done = new Set(); let left = 0, miss = 0;
    const put = (dz, tx, ty, E) => {
      const n = 2 ** dz, sz = SZ * n, ax = Math.max(0, tx * sz - g.x0), bx = Math.min(g.w, (tx + 1) * sz - g.x0), ay = Math.max(0, ty * sz - g.y0), by = Math.min(g.h, (ty + 1) * sz - g.y0); if (bx <= ax || by <= ay) return;
      for (let y = ay; y < by; y++) {
        const gy = y + g.y0;
        if (!dz) { const o = (gy - ty * SZ) * SZ + g.x0 - tx * SZ; g.H.set(E.subarray(o + ax, o + bx), y * g.w + ax); continue; }
        const fy = Math.max(0, Math.min(SZ - 1.001, (gy - ty * sz + 0.5) / n - 0.5)), j = Math.floor(fy), v = fy - j;
        for (let x = ax; x < bx; x++) { const gx = x + g.x0; if (done.has(Math.floor(gx / SZ) + ',' + Math.floor(gy / SZ))) { x += SZ - 1 - (gx % SZ); continue; } const fx = Math.max(0, Math.min(SZ - 1.001, (gx - tx * sz + 0.5) / n - 0.5)), i = Math.floor(fx), u = fx - i, q = j * SZ + i; g.H[y * g.w + x] = (E[q] * (1 - u) + E[q + 1] * u) * (1 - v) + (E[q + SZ] * (1 - u) + E[q + SZ + 1] * u) * v; }
      }
      D.normals(g, g.cell, g.N, Math.max(0, ax - 1), Math.max(0, ay - 1), Math.min(g.w, bx + 1), Math.min(g.h, by + 1)); tick();
    };
    const tiles = (dz) => { const sz = SZ * 2 ** dz, mx = (g.x0 + g.w / 2) / sz - 0.5, my = (g.y0 + g.h / 2) / sz - 0.5, L = []; for (let x = Math.floor(g.x0 / sz); x <= Math.floor((g.x0 + g.w - 1) / sz); x++) for (let y = Math.floor(g.y0 / sz); y <= Math.floor((g.y0 + g.h - 1) / sz); y++) L.push([x, y]); return L.sort((p, q) => Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my)); };
    const get = (dz, [x, y]) => D.tile(g.z - dz, x, y).then((E) => { if (alive()) { if (!dz) done.add(x + ',' + y); put(dz, x, y, E); } });
    const fine = tiles(0); left = fine.length;
    const jobs = [...(g.z >= 11 && left > 1 ? tiles(2).map((t) => get(2, t).catch(() => {})) : []), ...fine.map((t) => get(0, t).catch(() => { miss++; }))];
    await Promise.all(jobs); return miss;
  }

  /* Farben: Sonne warm (tief stehend orange, hoch stehend gelb), am kräftigsten, wo sie gerade auf den Hang trifft.
     Schatten blau. Hänge, die nur gestreift werden, liegen dazwischen. hole = Rechteck, das das feine Bild deckt.
     see = sichtbarer Teil. Zurück: Anteil der sichtbaren Fläche in der Sonne */
  function colour(cv, g, sh, az, alt, hole, see) {
    const { w, h, N } = g, f = sh.f; if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h;
    const cx = cv.getContext('2d'), im = cx.createImageData(w, h), A = im.data, ca = Math.cos(alt * RAD), se = Math.sin(az * RAD) * ca, sn = Math.cos(az * RAD) * ca, su = Math.sin(alt * RAD), warm = Math.max(0, Math.min(1, (alt - 1) / 20)), G1 = 150 + 62 * warm, B1 = 46 + 34 * warm, norm = 1 / (su + 0.42); let lit = 0, all = 0;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      let k = 1; if (hole) { const e = Math.min(x - hole[0], hole[2] - x, y - hole[1], hole[3] - y); if (e > 1) continue; if (e > 0) k = 1 - e; }
      const q = N[i * 3] * se + N[i * 3 + 1] * sn + N[i * 3 + 2] * su, gr = q <= 0 ? 1 : q < 0.11 ? 1 - q / 0.11 : 0, s = Math.max(f[i], gr), o = i * 4, as = 0.55 + 0.17 * (1 - N[i * 3 + 2]), al = 0.2 + 0.36 * Math.min(1, Math.max(0, q) * norm), a = as * s + al * (1 - s), t = (as * s) / a;
      A[o] = 20 * t + 255 * (1 - t); A[o + 1] = 32 * t + G1 * (1 - t); A[o + 2] = 78 * t + B1 * (1 - t); A[o + 3] = a * k * 255;
      if (see && x >= see[0] && x < see[2] && y >= see[1] && y < see[3]) { all++; lit += 1 - s; }
    }
    cx.putImageData(im, 0, 0); return all ? lit / all : null;
  }
  // Stunden Sonne am Tag: dunkelblau = keine, violett, orange, gelb = am meisten
  const HEAT = [[0, 24, 38, 82], [0.18, 78, 66, 118], [0.4, 186, 92, 92], [0.62, 242, 142, 60], [0.82, 255, 190, 60], [1, 255, 224, 110]];
  const LUT = (() => { const o = new Uint8Array(256 * 3); for (let i = 0; i < 256; i++) { const t = i / 255; let k = 1; while (k < HEAT.length - 1 && HEAT[k][0] < t) k++; const a = HEAT[k - 1], b = HEAT[k], u = (t - a[0]) / (b[0] - a[0]); for (let c = 0; c < 3; c++) o[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * u; } return o; })();
  function heat(cv, g, sum, max, hole) {
    const { w, h } = g; cv.width = w; cv.height = h; const cx = cv.getContext('2d'), im = cx.createImageData(w, h), A = im.data;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let k = 1; if (hole) { const e = Math.min(x - hole[0], hole[2] - x, y - hole[1], hole[3] - y); if (e > 1) continue; if (e > 0) k = 1 - e; } const c = Math.min(255, Math.round((sum[i] / max) * 255)) * 3, o = i * 4; A[o] = LUT[c]; A[o + 1] = LUT[c + 1]; A[o + 2] = LUT[c + 2]; A[o + 3] = 176 * k; }
    cx.putImageData(im, 0, 0);
  }
  const push = (id, g) => { const map = AP.map.gl, src = map.getSource(id); if (!src) return; if (g) { const c = corners(g); src.setCoordinates(c); } src.play(); map.triggerRepaint(); setTimeout(() => { try { src.pause(); } catch {} }, 60); };
  const holeOf = (g, n) => { const k = 2 ** (g.z - n.z); return [n.x0 * k - g.x0, n.y0 * k - g.y0, (n.x0 + n.w) * k - g.x0, (n.y0 + n.h) * k - g.y0]; };
  // Schattengrenze am Rand des feinen Gitters aus dem groben
  const edgeOf = (g, F, sh) => { const k = 2 ** (F.z - g.z), r = [0, 0]; return (x, y) => { const X = Math.floor((g.x0 + x + 0.5) * k - F.x0), Y = Math.floor((g.y0 + y + 0.5) * k - F.y0), i = Y * F.w + X; if (X < 0 || Y < 0 || X >= F.w || Y >= F.h || sh.f[i] < 0.5) return null; r[0] = sh.S[i]; r[1] = sh.T[i]; return r; }; };
  // Halb so feines Gitter fürs Schieben, Abspielen und die Tagessumme
  function light(g) { if (g.lt && g.ltV === g.v) return g.lt; const q = AP.dem.half({ ...g, half: null }); q.cell = g.cell * 2; q.N = AP.dem.normals(q, q.cell, new Float32Array(q.w * q.h * 3)); g.lt = q; g.ltV = g.v; return q; }
  const seeOf = (g) => { const D = AP.dem, b = AP.map.visibleBounds?.() || AP.map.gl.getBounds(); return [D.mx(b.getWest(), g.z) * SZ - g.x0, D.my(b.getNorth(), g.z) * SZ - g.y0, D.mx(b.getEast(), g.z) * SZ - g.x0, D.my(b.getSouth(), g.z) * SZ - g.y0]; };

  S._t = () => ({ far, near });
  S.grid = { near: nearGrid, sharpen, corners, hole: holeOf }; // auch für Nebel (js/himmel.js)
  function paint(az, alt, fast) {
    if (!far || !AP.map.gl.getSource('sun-far')) return null; const D = AP.dem;
    const fs = D.shade(far.H, far.w, far.h, az, alt, far.cell), n = near && (fast && near.w * near.h > 3e5 ? light(near) : near);
    const a = colour(farCv, far, fs, az, alt, n && holeOf(far, n), n ? null : seeOf(far)); push('sun-far', far);
    if (!n) return a;
    const r = colour(canvas, n, D.shade(n.H, n.w, n.h, az, alt, n.cell, edgeOf(n, far, fs)), az, alt, null, seeOf(n)); push('sun-cast', n); return r;
  }
  // Ganzer Tag: alle 20 Minuten rechnen und die Sonne zusammenzählen, in kleinen Stücken, damit nichts stockt
  async function dayMap(alive, tell) {
    const D = AP.dem, c = focus().ll, day = AP.dayplan.sun(AP.isoDate(currentDate())), n = near && light(near), F = far, sf = new Float32Array(F.w * F.h), sn = n && new Float32Array(n.w * n.h), T = []; let max = 0;
    const add = (sum, g, sh, p) => { const ca = Math.cos(p.alt * RAD), se = Math.sin(p.az * RAD) * ca, so = Math.cos(p.az * RAD) * ca, su = Math.sin(p.alt * RAD), N = g.N, f = sh.f; for (let i = 0; i < sum.length; i++) { const q = N[i * 3] * se + N[i * 3 + 1] * so + N[i * 3 + 2] * su; if (q > 0) sum[i] += (1 - f[i]) * (q < 0.06 ? q / 0.06 : 1) / 3; } };
    for (let t = +day.rise + 6e5; t < +day.set; t += 12e5) { const p = S.pos(new Date(t), c[1], c[0]); if (p.alt > 0.4) T.push(p); }
    let t0 = performance.now(); max = T.length / 3;
    for (let k = 0; k < T.length; k++) {
      const p = T[k], fs = D.shade(F.H, F.w, F.h, p.az, p.alt, F.cell); add(sf, F, fs, p); if (n) add(sn, n, D.shade(n.H, n.w, n.h, p.az, p.alt, n.cell, edgeOf(n, F, fs)), p);
      if (performance.now() - t0 > 40) { tell((k + 1) / T.length); await new Promise((r) => setTimeout(r)); if (!alive()) return null; t0 = performance.now(); }
    }
    heat(farCv, F, sf, max, n && holeOf(F, n)); push('sun-far', F); if (n) { heat(canvas, n, sn, max); push('sun-cast', n); }
    const g = n || F, x = Math.floor(D.mx(c[0], g.z) * SZ - g.x0), y = Math.floor(D.my(c[1], g.z) * SZ - g.y0); return { max, here: (n ? sn : sf)[y * g.w + x] };
  }

  // Freie Mitte der Karte: neben der Leiste und über dem Sonnen-Kasten. Dort liegt der Sonnenring
  function focus() {
    const map = AP.map.gl, m = map.getContainer().getBoundingClientRect(), b = bar?.getBoundingClientRect(), wide = AP.wide(), low = innerHeight <= 520;
    const p = wide && AP.$('#panel')?.getBoundingClientRect(), x0 = Math.max(m.left, p && p.width && p.right < innerWidth * 0.7 ? p.right : 0) + 8, x1 = m.right - 64, lg = !wide && !low && AP.$('#ovLeg')?.getBoundingClientRect().bottom, y0 = m.top + (low ? 8 : Math.max(wide ? 128 : 72, (lg || 0) - m.top)), y1 = (b && !low ? b.top : m.bottom - 60) - 8;
    const x = (x0 + x1) / 2 - m.left, y = (y0 + y1) / 2 - m.top, r = Math.max(80, Math.min(250, (x1 - x0) / 2 - 6, (y1 - y0) / 2 - 6)), q = map.unproject([x, y]);
    return { ll: [q.lng, q.lat], r };
  }
  /* Sonnenring: Die Sonne steht am Rand, wo sie wirklich steht. Gelbe Pfeile zeigen das Licht, der dunkle Pfeil zeigt, wohin der Schatten fällt.
     Das gelbe Band ist der Weg der Sonne von Aufgang bis Untergang. */
  function ring(f, az, alt, day) {
    if (!dot) { const el = document.createElement('div'); el.className = 'sun-ring'; el.setAttribute('aria-hidden', 'true'); dot = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(f.ll).addTo(AP.map.gl); } else dot.setLngLat(f.ll);
    const R = f.r, rr = R - 24, at = (a, r) => [Math.sin(a * RAD) * r, -Math.cos(a * RAD) * r], P = (a, r) => at(a, r).map((v) => v.toFixed(1)).join(' '), azOf = (t) => S.pos(t, f.ll[1], f.ll[0]).az;
    const a0 = azOf(day.rise), a1 = azOf(day.set), up = alt > 0; let ticks = '';
    for (let h = 6; h <= 20; h += 2) { const t = new Date(day.rise); t.setHours(h, 0, 0, 0); if (t <= day.rise || t >= day.set) continue; const a = azOf(t), near = up && Math.abs(((a - az + 540) % 360) - 180) < 17; ticks += `<path d="M${P(a, rr - 5)}L${P(a, rr + 5)}" stroke="#7A4A00" stroke-width="2.5"/>${near ? '' : `<text x="${at(a, rr - 17)[0].toFixed(1)}" y="${(at(a, rr - 17)[1] + 4).toFixed(1)}">${h}</text>`}`; }
    let light = '', shade = '', sun = '';
    if (up) {
      const back = az + 180, side = (o, r) => { const [x, y] = at(az, r), [ox, oy] = at(az + 90, o); return `${(x + ox).toFixed(1)} ${(y + oy).toFixed(1)}`; };
      for (const o of [-26, 0, 26]) { const e = rr * 0.24 + Math.abs(o) * 0.3; light += `<path d="M${side(o, rr - 30)}L${side(o, e + 10)}" /><path class="h" d="M${side(o, e)}L${side(o - 8, e + 15)}L${side(o + 8, e + 15)}Z" />`; }
      const len = Math.max(rr * 0.3, Math.min(rr * 0.8, (rr * 0.24) / Math.tan(alt * RAD))), hd = (o, r) => { const [x, y] = at(back, r), [ox, oy] = at(back + 90, o); return `${(x + ox).toFixed(1)} ${(y + oy).toFixed(1)}`; };
      shade = `<path class="s" d="M${hd(-7, 0)}L${hd(-7, len - 20)}L${hd(-17, len - 20)}L${hd(0, len)}L${hd(17, len - 20)}L${hd(7, len - 20)}L${hd(7, 0)}Z"/>`;
      const [sx, sy] = at(az, rr); sun = `<g transform="translate(${sx.toFixed(1)} ${sy.toFixed(1)})"><g stroke="#F59E0B" stroke-width="4" stroke-linecap="round">${[...Array(12)].map((_, n) => `<path d="M${P(n * 30, 18)}L${P(n * 30, 23)}"/>`).join('')}</g><circle r="15" fill="#FFD21F" stroke="#fff" stroke-width="3"/><circle r="15" fill="none" stroke="#D97706" stroke-width="1.5"/></g>`;
    }
    dot.getElement().innerHTML = `<svg width="${2 * R}" height="${2 * R}" viewBox="${-R} ${-R} ${2 * R} ${2 * R}"><circle r="${rr}" fill="none" stroke="#fff" stroke-width="9" opacity=".75"/><circle r="${rr}" fill="none" stroke="#1E2B5E" stroke-width="5" opacity=".55"/>
      <path d="M${P(a0, rr)}A${rr} ${rr} 0 ${(a1 - a0 + 360) % 360 > 180 ? 1 : 0} 1 ${P(a1, rr)}" fill="none" stroke="#FFC61A" stroke-width="8" stroke-linecap="round"/><g class="t">${ticks}<text class="n" x="0" y="${-rr + 6}">N</text></g><g class="l">${light}</g>${shade}<circle r="7" fill="#fff" stroke="#14204A" stroke-width="3"/>${sun}</svg>`;
  }

  // fast = beim Schieben und Abspielen: das halbe Gitter reicht und läuft flüssig
  const show = (on) => { for (const [id] of LAY) try { AP.map.gl.setPaintProperty(id, 'raster-opacity', on && (id === 'sun-far' ? far : near) ? 1 : 0); } catch {} };
  const wxText = (dt) => {
    const f = S.fc, h = f && f.key === hereKey && f.hours?.find((x) => x.day === AP.isoDate(dt) && x.hr === dt.getHours()); if (!h || !Number.isFinite(h.sun)) return '';
    const m = Math.round(h.sun / 60); return ` Prognose mit Wolken: ${m >= 50 ? 'meist sonnig' : m >= 20 ? 'teils sonnig' : 'kaum Sonne'} (${m} von 60 Minuten).`;
  };
  function apply(fresh, fast) {
    const map = AP.map?.gl;
    if (!S.on || !map || AP.map.noGL || !ensureLayer()) return;
    const f = focus(), c = f.ll, dt = currentDate(), { az, alt } = S.pos(dt, c[1], c[0]), day = AP.dayplan.sun(AP.isoDate(dt)), all = S.mode === 'day';
    const night = all || alt >= 4 ? 0 : alt <= -8 ? 0.52 : +(((4 - alt) / 12) * 0.52).toFixed(3);
    try {
      map.setPaintProperty('sun-night', 'background-opacity', night);
      // Das Relief der Karte ist sonst immer von Nordwesten beleuchtet, das würde der echten Sonne widersprechen
      if (map.getLayer('relief')) map.setPaintProperty('relief', 'hillshade-illumination-direction', alt > 0 && !all ? Math.round(az) % 360 : 315);
    } catch {}
    const lit = alt > 0 && far && !all ? paint(az, alt, fast) : null; if (!all) show(alt > 0);
    ring(f, az, all ? -1 : alt, day);
    if (bar) {
      AP.$('#sunTime', bar).textContent = all ? 'Ganzer Tag' : `${fmtHm(S.mins)} Uhr`;
      const rng = AP.$('#sunRange', bar); if (+rng.value !== S.mins) rng.value = String(S.mins); rng.setAttribute('aria-valuetext', fmtHm(S.mins) + ' Uhr');
      if (!all) {
        AP.$('#sunWay', bar).innerHTML = alt > 0 ? `${lit == null ? '' : `<b>${Math.round(lit * 100)} %</b> im Bild haben Sonne. `}Sie steht im <b>${dir8(az)}</b>, ${Math.max(1, Math.round(alt))}° hoch.` : `Die Sonne ist ${dt < day.rise ? 'noch nicht aufgegangen' : 'untergegangen'}.`;
        AP.$('#sunInfo', bar).textContent = `Aufgang ${AP.fmtTime(day.rise)}, Untergang ${AP.fmtTime(day.set)}.${wxText(dt)} Gerechnet sind nur die Berge, ohne Wald, Häuser und Wolken.`;
      }
    }
    if (fresh) reload();
  }
  // Neuer Ausschnitt: das Grundrelief malt sofort, dann wird es mit jeder Kachel schärfer
  let hereT = 0, hereKey = '', busy = 0;
  const say = (x) => { const e = bar && AP.$('#sunState', bar); if (e) e.textContent = x; };
  async function sumDay(my) {
    const r = await dayMap(() => my === seq && S.on && S.mode === 'day', (p) => say(`Der Tag wird zusammengezählt: ${Math.round(p * 100)} %`)); if (!r || my !== seq || !bar) return; show(true); say('');
    AP.$('#sunWay', bar).innerHTML = `In der Mitte des Rings: rund <b>${r.here < 0.2 ? 'keine Sonne' : AP.fmtMin(Math.round(r.here * 6) * 10)}</b>${r.here < 0.2 ? '' : ' Sonne'}. Möglich wären ${AP.fmtMin(Math.round(r.max * 6) * 10)}.`;
    AP.$('#sunInfo', bar).textContent = 'Je gelber, desto länger scheint die Sonne. Gerechnet sind nur die Berge, ohne Wald, Häuser und Wolken.';
  }
  async function reload() {
    const my = ++seq, map = AP.map.gl, alive = () => my === seq && S.on;
    if (!AP.dem.B) say('Das Gelände wird geladen …');
    try { await AP.dem.base(); } catch { if (alive()) { far = near = null; show(false); say('Das Gelände konnte nicht geladen werden. Schalte die Ebene aus und wieder ein.'); } return; }
    if (!alive()) return;
    const b = map.getBounds(), c = AP.map.visCenter() || map.getCenter().toArray(), zoom = map.getZoom(), el = map.getContainer(), deg = 360 / 2 ** zoom / 512, reach = Math.hypot(el.clientWidth, el.clientHeight) * deg * (map.getPitch() > 20 ? 1.1 : 0.9);
    const lim = (a, z, m, k) => { const p = (z - a) * 0.06; return [Math.max(a - p, m - k), Math.min(z + p, m + k)]; }, [w, e] = lim(b.getWest(), b.getEast(), c[0], reach), [s, n] = lim(b.getSouth(), b.getNorth(), c[1], reach * 0.72);
    far = farGrid([w, s, e, n], c[1], zoom); near = far && zoom >= 9.4 ? nearGrid([w, s, e, n], c, zoom) : null;
    if (!far) { show(false); say('Hier fehlt das Gelände. Sonne und Schatten gibt es nur für die Schweiz und ihren Rand.'); return; }
    if (near) near.v = 0;
    const all = S.mode === 'day'; if (!all) apply(); else await sumDay(my); if (!alive()) return;
    if (near) {
      const g = near; let t = 0, last = 0; say(all ? '' : 'Wird schärfer …');
      // Nach jeder Kachel neu malen, aber höchstens etwa fünfmal pro Sekunde
      const tick = () => { g.v++; if (t || all) return; t = setTimeout(() => { t = 0; if (alive() && !playId && !busy) { last = performance.now(); apply(); } }, Math.max(30, 200 - (performance.now() - last))); };
      const miss = await sharpen(g, alive, tick); if (!alive()) return; clearTimeout(t); if (all) await sumDay(my); else if (!playId) apply(); if (!alive()) return;
      say(miss ? 'Ohne Netz ist das Gelände hier gröber. Der Schatten stimmt dann nur ungefähr.' : '');
    } else say('');
    clearTimeout(hereT); hereT = setTimeout(async () => {
      const c = focus().ll; if (!alive()) return;
      try {
        const [hz] = await AP.dem.horizons([c]); if (!alive() || !bar) return;
        const w = S.windows(hz, c, AP.isoDate(currentDate())); say(`In der Mitte des Rings: ${w.length ? 'Sonne ' + span(w) : span(w)}.`);
      } catch {}
      hereKey = c.map((v) => v.toFixed(1)).join(); if (S.fc?.key === hereKey) return;
      try { const f = await AP.weather.forecast(c); S.fc = { key: hereKey, hours: f?.hours || [] }; if (alive() && S.mode !== 'day' && !playId) apply(); } catch {}
    }, 500);
  }
  function hideLayer() {
    const map = AP.map?.gl; if (!map || AP.map.noGL) return;
    for (const id of ['sun-cast', 'sun-far', 'sun-night']) try { if (map.getLayer(id)) map.removeLayer(id); } catch {}
    for (const id of ['sun-cast', 'sun-far']) try { if (map.getSource(id)) map.removeSource(id); } catch {}
    try { if (map.getLayer('relief')) map.setPaintProperty('relief', 'hillshade-illumination-direction', 315); } catch {}
    dot?.remove(); dot = null; far = near = null; seq++; canvas.width = canvas.height = farCv.width = farCv.height = 2;
  }

  function stopPlay() {
    if (playId) { cancelAnimationFrame(playId); playId = null; if (S.on && far) setTimeout(() => S.on && apply()); }
    const b = bar && AP.$('#sunPlay', bar);
    if (b) b.innerHTML = `${AP.ic('play', 15)} Abspielen`;
  }

  function renderBar() {
    if (bar) bar.remove();
    if (!S.on) return;
    const iso = AP.isoDate(currentDate()), day = AP.dayplan.sun(iso), mOf = (d) => d.getHours() * 60 + d.getMinutes(), lo = Math.floor(mOf(day.rise) / 10) * 10 - 20, hi = Math.ceil(mOf(day.set) / 10) * 10 + 20, all = S.mode === 'day';
    S.mins = Math.max(lo, Math.min(hi, S.mins));
    bar = document.createElement('div');
    bar.id = 'sunBar'; bar.className = 'sun-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Sonne und Schatten');
    bar.innerHTML = `
      <div class="row sun-top">
        <span class="row grow" style="gap:6px">${AP.ic('sun', 18)}<b id="sunTime" class="num">${fmtHm(S.mins)} Uhr</b></span>
        <button type="button" class="btn sm ghost" id="sunPlay" ${all ? 'hidden' : ''}>${AP.ic('play', 15)} Abspielen</button>
        <button type="button" class="icon-btn" id="sunClose" aria-label="Sonne und Schatten ausschalten">${AP.ic('close', 18)}</button>
      </div>
      <div class="sun-sl" ${all ? 'hidden' : ''}><span class="num">${AP.fmtTime(day.rise)}</span><input type="range" id="sunRange" min="${lo}" max="${hi}" step="5" value="${S.mins}" aria-label="Uhrzeit für den Schatten" /><span class="num">${AP.fmtTime(day.set)}</span></div>
      <div class="row sun-opt"><div class="sun-seg" role="group" aria-label="Was die Karte zeigt"><button type="button" data-sm="now" aria-pressed="${!all}">Uhrzeit</button><button type="button" data-sm="day" aria-pressed="${all}">Ganzer Tag</button></div><label class="sun-day"><input type="date" id="sunDay" value="${iso}" aria-label="Datum"></label></div>
      <p id="sunWay" class="sun-way" aria-live="polite"></p>
      <div id="sunState" class="sun-state"></div>
      <div id="sunInfo" class="muted sun-info"></div>`;
    document.body.appendChild(bar);
    let raf = 0, calm = 0; const soon = () => { busy = 1; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => apply(false, true)); clearTimeout(calm); calm = setTimeout(() => { busy = 0; if (S.on) apply(); }, 240); };
    AP.$('#sunRange', bar).oninput = (e) => { stopPlay(); S.mins = +e.target.value; soon(); };
    AP.$('#sunPlay', bar).onclick = () => {
      if (playId) return stopPlay();
      AP.$('#sunPlay', bar).innerHTML = `${AP.ic('pause', 15)} Anhalten`;
      if (S.mins >= hi - 20) S.mins = lo;
      // Ein Tag dauert rund 14 Sekunden, egal wie schnell das Gerät rechnet
      let m = S.mins, t = performance.now(); const go = (n) => { m += ((n - t) / 14000) * (hi - lo); t = n; if (m >= hi) { S.mins = hi; return stopPlay(); } const q = Math.round(m / 2) * 2; if (q !== S.mins) { S.mins = q; apply(false, true); } playId = requestAnimationFrame(go); }; playId = requestAnimationFrame(go);
    };
    AP.$$('[data-sm]', bar).forEach((b) => (b.onclick = () => { if (S.mode === b.dataset.sm) return; AP.haptic?.(5); stopPlay(); S.mode = b.dataset.sm; renderBar(); AP.$(`[data-sm="${S.mode}"]`, bar).focus({ preventScroll: true }); AP.emit('overlays'); }));
    AP.$('#sunDay', bar).onchange = (e) => { if (!/^\d{4}-\d\d-\d\d$/.test(e.target.value)) return; stopPlay(); S.day = e.target.value; renderBar(); };
    AP.$('#sunClose', bar).onclick = () => S.toggle(false);
    apply(true); AP.legende?.soon(200);
  }

  S.toggle = (on, mins) => {
    if (on && AP.pro && !AP.pro.isPro()) {
      AP.pro.open('sun', () => S.toggle(true, mins));
      return;
    }
    S.on = !!on;
    stopPlay();
    if (S.on) {
      const now = new Date();
      S.mins = Number.isFinite(mins) ? mins : now.getHours() * 60 + Math.round(now.getMinutes() / 5) * 5;
      if (!Number.isFinite(mins)) S.day = null; else S.mode = 'now';
      AP.map.whenReady(() => {
        if (!bound && AP.map.gl) {
          bound = true;
          AP.map.gl.on('moveend', () => { if (S.on && !playId) apply(true); });
          AP.on('map:style', () => { if (S.on) setTimeout(() => apply(true), 260); });
        }
        renderBar();
        if (!AP.wide()) AP.panel.set('peek');
      });
    } else {
      if (bar) { bar.remove(); bar = null; }
      S.day = null; hideLayer();
    }
    AP.emit('overlays');
  };
})();
