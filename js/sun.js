/* Sonne und Schatten.
   Karte: Der Schatten der Berge wird aus dem Höhenmodell gerechnet (js/dem.js), für jede Uhrzeit neu.
   Tour: Wo gehst du in der Sonne, wo im Schatten, und mit welcher Startzeit ändert sich das?
   Gerechnet sind nur die Berge. Wald, Häuser und Wolken sind nicht drin, das steht auch in der App. */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.sun = { on: false, mins: 12 * 60 });
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  let bar = null, playId = null, bound = false, grid = null, seq = 0, dot = null;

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
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
  const SQ = [[8, 47], [8.01, 47], [8.01, 46.99], [8, 46.99]];

  function ensureLayer() {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return false;
    const beforeId = map.getLayer('tours-casing') ? 'tours-casing' : undefined;
    if (!map.getSource('sun-cast')) map.addSource('sun-cast', { type: 'canvas', canvas, coordinates: SQ, animate: false });
    if (!map.getLayer('sun-cast')) map.addLayer({ id: 'sun-cast', type: 'raster', source: 'sun-cast', paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, beforeId);
    if (!map.getLayer('sun-night')) map.addLayer({ id: 'sun-night', type: 'background', paint: { 'background-color': '#06132B', 'background-opacity': 0 } }, beforeId);
    return true;
  }

  // Höhengitter für den sichtbaren Ausschnitt laden, mit Rand, damit auch Berge ausserhalb Schatten werfen
  const RAND = 8000, MAXC = Math.min(window.screen?.width || 999, window.screen?.height || 999) < 700 ? 0.8e6 : 1.7e6;
  /* down = so viele Stufen gröber. Das grobe Bild ist schnell da und deckt alles, das feine ersetzt es danach.
     Gerechnet wird rundum etwas mehr als sichtbar, damit beim Verschieben kein Rand ins Bild kommt. */
  async function loadGrid(down = 0) {
    const map = AP.map.gl, b = map.getBounds(), c = AP.map.visCenter() || map.getCenter().toArray();
    // Bei schräger Karte reicht der Blick bis zum Horizont: dort hört die Rechnung mit einem weichen Rand auf
    const el = map.getContainer(), deg = 360 / 2 ** map.getZoom() / 512, lim = (a, z, m, k) => { const p = (z - a) * 0.18; return [Math.max(a - p, m - k), Math.min(z + p, m + k)]; };
    const far = Math.hypot(el.clientWidth, el.clientHeight) * deg * (map.getPitch() > 20 ? 1.5 : 1), [w, e] = lim(b.getWest(), b.getEast(), c[0], far), [s, n] = lim(b.getSouth(), b.getNorth(), c[1], far * 0.75);
    const D = AP.dem, cos = Math.cos(c[1] * RAD), SZ = 512;
    let z = Math.max(8, Math.min(12, Math.round(map.getZoom()))) - down, g;
    for (; ; z--) {
      const cell = (40075016.7 * cos) / 2 ** z / SZ, r = Math.ceil(RAND / cell);
      const vx0 = Math.floor(D.mx(w, z) * SZ), vx1 = Math.ceil(D.mx(e, z) * SZ), vy0 = Math.floor(D.my(n, z) * SZ), vy1 = Math.ceil(D.my(s, z) * SZ);
      g = { z, cell, r, vx0, vy0, vw: vx1 - vx0, vh: vy1 - vy0, w: vx1 - vx0 + 2 * r, h: vy1 - vy0 + 2 * r, x0: vx0 - r, y0: vy0 - r };
      if (g.w * g.h <= (down ? MAXC / 4 : MAXC) || z <= 5) break;
    }
    g.H = new Float32Array(g.w * g.h).fill(-1000);
    const jobs = []; g.miss = 0;
    for (let tx = Math.floor(g.x0 / SZ); tx <= Math.floor((g.x0 + g.w - 1) / SZ); tx++) for (let ty = Math.floor(g.y0 / SZ); ty <= Math.floor((g.y0 + g.h - 1) / SZ); ty++) {
      jobs.push(D.tileOr(z, tx, ty).then((E) => {
        const ax = Math.max(g.x0, tx * SZ), bx = Math.min(g.x0 + g.w, (tx + 1) * SZ), ay = Math.max(g.y0, ty * SZ), by = Math.min(g.y0 + g.h, (ty + 1) * SZ);
        for (let y = ay; y < by; y++) g.H.set(E.subarray((y - ty * SZ) * SZ + ax - tx * SZ, (y - ty * SZ) * SZ + bx - tx * SZ), (y - g.y0) * g.w + ax - g.x0);
      }).catch(() => { g.miss++; }));
    }
    await Promise.all(jobs);
    g.none = g.miss === jobs.length;
    const gx = (v) => Math.round(D.mx(v, z) * SZ) - g.vx0, gy = (v) => Math.round(D.my(v, z) * SZ) - g.vy0; g.see = [gx(b.getWest()), gy(b.getNorth()), gx(b.getEast()), gy(b.getSouth())];
    const la = (y) => D.lat(y / SZ, z), lo = (x) => D.lon(x / SZ, z);
    g.box = [[lo(vxy(g, 0)), la(g.vy0)], [lo(vxy(g, 1)), la(g.vy0)], [lo(vxy(g, 1)), la(g.vy0 + g.vh)], [lo(vxy(g, 0)), la(g.vy0 + g.vh)]];
    return g;
  }
  const vxy = (g, k) => g.vx0 + k * g.vw;

  /* Farbe je Punkt: im Schatten dunkelblau, in der Sonne gelb. Je gerader die Sonne auf den Hang trifft, desto kräftiger das Gelb.
     Zurück: Anteil der Fläche in der Sonne, 0 bis 1 */
  function paint(az, alt, fast) {
    const g = (fast && rough) || grid, map = AP.map.gl; if (!g || !map.getSource('sun-cast')) return null;
    const d = AP.dem.cast(g.H, g.w, g.h, az, alt, g.cell), H = g.H, w = g.w, k = 1 / (2 * g.cell);
    canvas.width = g.vw; canvas.height = g.vh;
    const cx = canvas.getContext('2d'), im = cx.createImageData(g.vw, g.vh), A = im.data, soft = Math.max(6, g.cell * 0.35);
    const edge = Math.max(4, Math.min(g.vw, g.vh) * 0.07), [v0, u0, v1, u1] = g.see; let all = 0;
    const se = Math.sin(az * RAD) * Math.cos(alt * RAD), sn = Math.cos(az * RAD) * Math.cos(alt * RAD), su = Math.sin(alt * RAD); let lit = 0;
    for (let y = 0; y < g.vh; y++) for (let x = 0; x < g.vw; x++) {
      const p = (y + g.r) * w + x + g.r, v = d[p], o = (y * g.vw + x) * 4; if (H[p] < -900 || H[p + 1] < -900 || H[p + w] < -900 || H[p - 1] < -900 || H[p - w] < -900) continue; // hier fehlt die Höhe: nichts behaupten
      const ed = Math.min(1, (x + 1) / edge, (g.vw - x) / edge, (y + 1) / edge, (g.vh - y) / edge), inn = x >= v0 && x < v1 && y >= u0 && y < u1; if (inn) all++;
      const gx = (H[p + 1] - H[p - 1]) * k, gy = (H[p - w] - H[p + w]) * k, q = (su - gx * se - gy * sn) / Math.sqrt(1 + gx * gx + gy * gy);
      if (v > 0 || q <= 0) { A[o] = 14; A[o + 1] = 26; A[o + 2] = 74; A[o + 3] = ed * 156 * (q <= 0 ? 1 : Math.max(0.35, Math.min(1, v / soft))); continue; }
      if (inn) lit++; A[o] = 255; A[o + 1] = 206 - 52 * q; A[o + 2] = 20; A[o + 3] = ed * (46 + 104 * q);
    }
    cx.putImageData(im, 0, 0);
    const src = map.getSource('sun-cast'); src.setCoordinates(g.box); src.play(); map.triggerRepaint(); setTimeout(() => { try { src.pause(); } catch {} }, 60);
    return all ? lit / all : null;
  }

  // Freie Mitte der Karte: neben der Leiste und über dem Sonnen-Kasten. Dort liegt der Sonnenring
  function focus() {
    const map = AP.map.gl, m = map.getContainer().getBoundingClientRect(), b = bar?.getBoundingClientRect(), wide = AP.wide(), low = innerHeight <= 520;
    const p = wide && AP.$('#panel')?.getBoundingClientRect(), x0 = Math.max(m.left, p && p.width && p.right < innerWidth * 0.7 ? p.right : 0) + 8, x1 = m.right - 64, y0 = m.top + (low ? 8 : 128), y1 = (b && !low ? b.top : m.bottom - 60) - 8;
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

  // fast = beim Schieben und Abspielen: das grobe Gitter reicht und läuft flüssig
  let rough = null;
  function apply(fresh, fast) {
    const map = AP.map?.gl;
    if (!S.on || !map || AP.map.noGL || !ensureLayer()) return;
    const f = focus(), c = f.ll, dt = currentDate(), { az, alt } = S.pos(dt, c[1], c[0]), day = AP.dayplan.sun(AP.isoDate(dt));
    const night = alt >= 4 ? 0 : alt <= -8 ? 0.52 : +(((4 - alt) / 12) * 0.52).toFixed(3);
    try {
      map.setPaintProperty('sun-night', 'background-opacity', night);
      map.setPaintProperty('sun-cast', 'raster-opacity', alt > 0 && grid ? 1 : 0);
      // Das Relief der Karte ist sonst immer von Nordwesten beleuchtet, das würde der echten Sonne widersprechen
      if (map.getLayer('relief')) map.setPaintProperty('relief', 'hillshade-illumination-direction', alt > 0 ? Math.round(az) % 360 : 315);
    } catch {}
    const lit = alt > 0 && grid ? paint(az, alt, fast) : null; ring(f, az, alt, day);
    if (bar) {
      AP.$('#sunTime', bar).textContent = `${fmtHm(S.mins)} Uhr`;
      const rng = AP.$('#sunRange', bar); if (+rng.value !== S.mins) rng.value = String(S.mins);
      const len = 10 / Math.tan(Math.max(1, alt) * RAD);
      AP.$('#sunWay', bar).innerHTML = alt > 0 ? `Die Sonne scheint von <b>${dir8(az)}</b>, der Schatten fällt nach <b>${dir8((az + 180) % 360)}</b>.` : `Die Sonne ist ${dt < day.rise ? 'noch nicht aufgegangen' : 'untergegangen'}.`;
      AP.$('#sunLit', bar).textContent = lit == null ? 'Sonne' : `Sonne ${Math.round(lit * 100)} %`; AP.$('#sunDim', bar).textContent = lit == null ? 'Schatten' : `Schatten ${100 - Math.round(lit * 100)} %`;
      AP.$('#sunInfo', bar).textContent = `${AP.fmtDay(dt)}. Aufgang ${AP.fmtTime(day.rise)}, Untergang ${AP.fmtTime(day.set)}.${alt > 0 ? ` Ein 10 m hoher Baum wirft jetzt ${AP.fmtNum(len < 20 ? Math.round(len) : Math.round(len / 5) * 5)} m Schatten.` : ''} Wald, Häuser und Wolken sind auf der Karte nicht dabei.`;
    }
    if (fresh) reload();
  }
  // Neuer Ausschnitt: Höhen laden, dann malen. Dazu die Sonnenzeiten für die Kartenmitte
  let hereT = 0;
  async function reload() {
    const my = ++seq, st = bar && AP.$('#sunState', bar);
    if (AP.map.gl.getZoom() < 8) { grid = null; try { AP.map.gl.setPaintProperty('sun-cast', 'raster-opacity', 0); } catch {} if (st) st.textContent = 'Zoome näher heran, dann siehst du den Schatten der Berge.'; return; }
    if (st) st.textContent = 'Schatten wird gerechnet …';
    let g = null, fine = false;
    const fineP = loadGrid().catch(() => null).then((x) => { fine = true; return x; });
    // Zuerst das grobe Bild, falls das feine noch lädt
    rough = null; loadGrid(1).then((x) => { if (my === seq && !x.miss) rough = x; if (my === seq && S.on && !fine && !x.none) { grid = x; apply(); } }).catch(() => {});
    g = await fineP;
    if (my !== seq || !S.on) return;
    if (!g || g.none) { grid = null; if (st) st.textContent = 'Höhenmodell nicht erreichbar. Ohne Internet gibt es hier keinen Schatten.'; return; }
    grid = g; apply(); if (st && g.miss) st.textContent = 'Ein Teil der Höhen fehlt gerade. Dort ist die Karte ohne Farbe.';
    clearTimeout(hereT); hereT = setTimeout(async () => {
      const c = focus().ll; if (my !== seq) return;
      try {
        const [hz] = await AP.dem.horizons([c]); if (my !== seq || !S.on || !bar) return;
        const w = S.windows(hz, c, AP.isoDate(currentDate()));
        AP.$('#sunState', bar).textContent = `In der Mitte des Rings: ${w.length ? 'Sonne ' + span(w) : span(w)}.`;
      } catch { if (my === seq && bar) AP.$('#sunState', bar).textContent = ''; }
    }, 350);
  }
  function hideLayer() {
    const map = AP.map?.gl; if (!map || AP.map.noGL) return;
    for (const id of ['sun-cast', 'sun-night']) try { if (map.getLayer(id)) map.removeLayer(id); } catch {}
    try { if (map.getSource('sun-cast')) map.removeSource('sun-cast'); } catch {}
    try { if (map.getLayer('relief')) map.setPaintProperty('relief', 'hillshade-illumination-direction', 315); } catch {}
    dot?.remove(); dot = null; grid = rough = null; seq++;
  }

  function stopPlay() {
    if (playId) { clearInterval(playId); playId = null; if (S.on && grid) setTimeout(() => S.on && apply()); }
    const b = bar && AP.$('#sunPlay', bar);
    if (b) b.innerHTML = `${AP.ic('play', 15)} Tag abspielen`;
  }

  function renderBar() {
    if (bar) bar.remove();
    if (!S.on) return;
    const day = AP.dayplan.sun(AP.isoDate(currentDate())), mOf = (d) => d.getHours() * 60 + d.getMinutes(), lo = Math.floor(mOf(day.rise) / 10) * 10 - 20, hi = Math.ceil(mOf(day.set) / 10) * 10 + 20;
    S.mins = Math.max(lo, Math.min(hi, S.mins));
    bar = document.createElement('div');
    bar.id = 'sunBar'; bar.className = 'sun-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Sonne und Schatten');
    bar.innerHTML = `
      <div class="row sun-top">
        <span class="row grow" style="gap:6px">${AP.ic('sun', 18)}<b id="sunTime" class="num">${fmtHm(S.mins)} Uhr</b></span>
        <button type="button" class="btn sm ghost" id="sunPlay">${AP.ic('play', 15)} Tag abspielen</button>
        <button type="button" class="icon-btn" id="sunClose" aria-label="Sonne und Schatten ausschalten">${AP.ic('close', 18)}</button>
      </div>
      <input type="range" id="sunRange" min="${lo}" max="${hi}" step="5" value="${S.mins}" aria-label="Uhrzeit für den Schatten" />
      <p id="sunWay" class="sun-way" aria-live="polite"></p>
      <div class="sun-key"><span><i class="a"></i><span id="sunLit">Sonne</span></span><span><i class="b"></i><span id="sunDim">Schatten</span></span></div>
      <div id="sunState" class="sun-state"></div>
      <div id="sunInfo" class="muted sun-info"></div>`;
    document.body.appendChild(bar);
    let raf = 0, calm = 0; const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => apply(false, true)); clearTimeout(calm); calm = setTimeout(() => S.on && apply(), 260); };
    AP.$('#sunRange', bar).oninput = (e) => { stopPlay(); S.mins = +e.target.value; soon(); };
    AP.$('#sunRange', bar).onchange = () => apply();
    AP.$('#sunPlay', bar).onclick = () => {
      if (playId) return stopPlay();
      AP.$('#sunPlay', bar).innerHTML = `${AP.ic('pause', 15)} Anhalten`;
      if (S.mins >= hi - 20) S.mins = lo;
      playId = setInterval(() => { S.mins += 10; if (S.mins >= hi) { S.mins = hi; stopPlay(); } apply(false, !!playId); }, 160);
    };
    AP.$('#sunClose', bar).onclick = () => S.toggle(false);
    apply(true);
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
      if (!Number.isFinite(mins)) S.day = null;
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
