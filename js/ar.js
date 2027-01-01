/* Gipfel-Finder: zeigt, welche Gipfel in welcher Richtung stehen. Auf dem Handy über dem Kamerabild mit den Umrissen der Berge,
   am PC und ohne Kamera als 3D-Rundblick mit Luftbildern (js/rundblick.js), mit der Bahn der Sonne.
   Gipfel: data/peaks.json (Gipfelbuch) und data/gipfel.json (amtliche Namen und Koordinaten, swisstopo).
   Orte und Seen: data/orte.json (swisstopo), Hütten: data/poi.json. Beim Heranzoomen wird der Ausschnitt feiner nachgerechnet.
   Genauigkeit: Der Kompass wird auf Geografisch-Nord umgerechnet, die Drehung des Handys wird mitgerechnet, und das Kamerabild
   wird am Umriss der Berge ausgerichtet, sobald der Himmelsrand klar zu sehen ist. */
(function () {
  'use strict';
  const AP = window.AP;
  const AR = (AP.ar = { on: false });
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const DIRS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  const MAXD = 60000;

  let overlay = null, stream = null, raf = 0;
  let heading = 180, smoothH = 180, pitch = 0, smoothP = 0, offset = 0;
  let compass = false, absolute = false, dragging = false, dragX = 0, dragH = 0;
  let orte = null, sites = [], ground = null, eyeZ = 0, snowAt = null, near = null, nearT = 0, nearKey = ''; // Orte und Seen, Gelände, feiner Ausschnitt
  let here = null, all = [], vis = [], checked = false, seq = 0;
  let airLoad = false, mesh = null, scene = null, camOn = false, fov = 60, tilt = 0, dragY = 0, dragT = 0, dirty = true, sunDots = [], pick = null, moved = false;
  let roll = 0, smoothR = 0, camTilt = 0, fix = null, hold = 0, cam = null;

  const norm = (d) => ((d % 360) + 360) % 360;
  const diff = (a, b) => ((a - b + 540) % 360) - 180;
  AR.bearing = (a, b) => {
    const f1 = a[1] * RAD, f2 = b[1] * RAD, dl = (b[0] - a[0]) * RAD;
    return norm(Math.atan2(Math.sin(dl) * Math.cos(f2), Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl)) * DEG);
  };
  /* Wohin schaut die Rückkamera? Aus alpha, beta, gamma (Grad) wird die Blickrichtung (-z des Handys) in der Welt gerechnet.
     alpha allein stimmt nur, wenn das Handy flach liegt. Zurück kommen Himmelsrichtung und Neigung (0 = Horizont, + = nach oben). */
  AR.look = (alpha, beta, gamma) => {
    const a = alpha * RAD, b = beta * RAD, g = gamma * RAD, cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
    const x = -(cA * sG + sA * sB * cG), y = -(sA * sG - cA * sB * cG), z = -(cB * cG), so = (window.screen?.orientation?.angle ?? (window.orientation || 0)) * RAD;
    // r = wie schräg das Handy gehalten wird (0 = gerade), auf die Lage des Bildschirms bezogen
    const xz = -cB * sG, yz = sB, r = Math.atan2(Math.cos(so) * xz - Math.sin(so) * yz, Math.sin(so) * xz + Math.cos(so) * yz) * DEG;
    return { h: norm(Math.atan2(x, y) * DEG), p: Math.asin(Math.max(-1, Math.min(1, z))) * DEG, r };
  };
  /* Missweisung: Der Kompass zeigt nach Magnetisch-Nord. In der Schweiz liegt das rund 3 bis 4 Grad östlich von Geografisch-Nord.
     Vereinfacht aus dem Weltmagnetmodell WMM 2025, für die Schweiz auf 0.1 Grad genau, gültig bis Ende 2029 */
  AR.decl = (ll, date = new Date()) => 3.57 + 0.22 * (ll[0] - 8.2) + 0.038 * (ll[1] - 46.8) + 0.123 * (date.getFullYear() + date.getMonth() / 12 - 2027);

  async function load() {
    if (all.length) return all;
    const get = (f) => fetch('./data/' + f).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    const [a, b] = await Promise.all([get('peaks.json'), get('gipfel.json')]);
    all = a.map((p) => ({ id: p[0], name: p[1], ll: [p[3], p[2]], ele: p[4] }));
    b.forEach((p, i) => { const ll = [p[1], p[2]]; if (!all.some((q) => Math.abs(q.ll[0] - ll[0]) < 0.004 && Math.abs(q.ll[1] - ll[1]) < 0.003 && (q.name === p[0] || AP.dist(q.ll, ll) < 120))) all.push({ id: 'g' + i, name: p[0], ll, ele: p[3] }); });
    return all;
  }
  // Orte, Seen (amtliche Namen, swisstopo) und Hütten aus der App
  async function loadSites() {
    if (orte) return orte; const get = (f) => fetch('./data/' + f).then((r) => (r.ok ? r.json() : null)).catch(() => null), [a, b] = await Promise.all([get('orte.json'), get('poi.json')]);
    return (orte = [...(a || []).map((p) => ({ name: p[0].split(' / ').pop(), t: p[1], ll: [p[2], p[3]] })), ...(b?.huts || []).map((p) => ({ name: p[0], t: 'hütte', ll: [p[2], p[1]] }))]);
  }
  const REACH = { see: 50000, stadt: 40000, dorf: 14000, 'hütte': 12000 }, VAL = { see: 2.6, stadt: 2.2, dorf: 1, 'hütte': 1.5 };
  AR.sitesFrom = (ll, eye, h, list) => {
    const out = [], lakes = new Map();
    for (const p of list) { const mx = REACH[p.t]; if (Math.abs(p.ll[1] - ll[1]) > mx / 111000) continue; const d = AP.dist(ll, p.ll); if (d > mx || d < 250) continue; const q = AP.rund.point(ll, eye, h, p, p.t === 'see' ? 0 : 4); if (!q) continue; const s = { ...p, ...q, v: VAL[p.t] * 9000 / (d + 3000) }; if (p.t === 'see') { const o = lakes.get(p.name); if (!o || o.d > d) lakes.set(p.name, s); } else out.push(s); }
    return [...out, ...lakes.values()].sort((a, b) => b.v - a.v).slice(0, 220);
  };
  AR.peaksFrom = (ll, eye, list, max = MAXD) => {
    const out = [];
    for (const p of list) {
      if (Math.abs(p.ll[1] - ll[1]) > max / 111000 || !Number.isFinite(p.ele)) continue;
      const d = AP.dist(ll, p.ll); if (d < 200 || d > max) continue;
      out.push({ ...p, d, brg: AR.bearing(ll, p.ll), ang: Math.atan2(p.ele - eye - (d * d * 0.87) / 12742000, d) * DEG });
    }
    // Zuerst, was gross am Himmel steht, und die höheren Berge
    return out.sort((a, b) => b.ang * 160 + b.ele - b.d / 30 - (a.ang * 160 + a.ele - a.d / 30));
  };

  const say = (x) => { const e = overlay && AP.$('#arLoc', overlay); if (e) e.textContent = x; };
  const mobile = () => matchMedia('(pointer: coarse)').matches;
  // Ohne eigenen Standort und weit herausgezoomt sagt die Kartenmitte nichts: dann vom nächsten bekannten Gipfel aus schauen
  async function place() {
    const me = AP.map?.me, fresh = me?.ll && Date.now() - (me.t || 0) < 10 * 60e3;
    if (fresh) return { ll: me.ll, from: 'Ab deinem Standort', gps: true };
    const c = AP.map?.visCenter?.() || [8.23, 46.8];
    if ((AP.map?.gl?.getZoom?.() || 0) >= 11.5) return { ll: c, from: 'Ab der Kartenmitte' };
    const L = (await load()).filter((p) => !String(p.id).startsWith('g')); if (!L.length) return { ll: c, from: 'Ab der Kartenmitte' };
    return peakView(L.reduce((a, b) => (AP.dist(c, b.ll) < AP.dist(c, a.ll) ? b : a)));
  }
  const peakView = (p) => ({ ll: p.ll, from: `Aussicht vom Gipfel ${p.name}`, ele: p.ele, id: p.id });
  const toCanvas = (rgba, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0); return c; };

  const big = () => !mobile() && Math.max(innerWidth, innerHeight) > 900;
  async function snowFn() {
    if (!AP.snowcover?.prepare) return null;
    try { const g = await Promise.race([AP.snowcover.prepare(), new Promise((r) => setTimeout(() => r(null), 5000))]); return g ? (lon, lat, z) => (z > 300 ? Math.min(400, AP.snowgrid.at(g, lat, lon, z).cm) : 0) : null; } catch { return null; }
  }
  async function compute() {
    const my = ++seq, from = here.from, alive = () => my === seq && !!overlay, R = AP.rund;
    checked = false; vis = []; sites = []; ground = near = null; nearKey = ''; mesh = null; sunDots = []; dirty = true; tilt = lift = 0; byHand = false; fix = null; say(`${from}. Die Berge werden gezeichnet …`);
    AP.$('#arWait', overlay).hidden = false;
    await load(); let h, eye = NaN;
    const level = (f) => { const a = f(here.ll[0], here.ll[1], 0); return Number.isFinite(a) ? Math.max(a, here.ele || -1e9) + 2 : NaN; };
    const only = () => {
      // Ohne Gelände ist weder die eigene Höhe noch die Sicht bekannt: nur Richtungen zeigen, das auch sagen
      vis = AR.peaksFrom(here.ll, 0, all, 25000).map((p) => ({ ...p, ang: null })).slice(0, 60); AP.$('#arWait', overlay).hidden = true; say(`${from}. Nur Richtungen: Hier fehlt das Gelände.`);
    };
    try { h = await R.ground(here.ll, false); eye = level(h); } catch {} if (!alive()) return; if (!Number.isFinite(eye)) return only();
    // Zuerst das grobe Bild aus dem Gelände in der App, dann das genaue
    const look = async (snow) => {
      const list = AR.peaksFrom(here.ll, eye, all), out = []; let t = performance.now();
      for (const p of list) { if (p.id === here.id) continue; const q = R.spot(here.ll, eye, h, p); if (q?.sees) out.push({ ...p, ang: q.ang, brg: q.brg, clear: q.clear }); if (performance.now() - t > 20) { await new Promise((r) => setTimeout(r)); if (!alive()) return false; t = performance.now(); } }
      if (!alive()) return false; const m = await R.mesh(here.ll, eye, h, snow === undefined ? 720 : big() ? 2160 : 1440, { alive, snow: snow || null, step: snow === undefined ? 0.014 : 0.0068 }); if (!m || !alive()) return false;
      vis = out.slice(0, 320); checked = true; mesh = m; ground = h; eyeZ = eye; snowAt = snow || null; near = null; nearKey = ''; try { scene?.setMesh(m); } catch { dropScene(); } dirty = true; return true;
    };
    const tell = (x = '') => say(`${from}, ${AP.fmtNum(Math.round(eye - 2))} m. ${vis.length ? `${vis.length} Gipfel im Blick.` : 'Kein bekannter Gipfel ist zu sehen.'}${x}`);
    sunDots = sunPath(here.ll); setLight();
    if (!(await look())) return; if (!compass && !free0() && vis.length) { heading = smoothH = AR.best(vis, fov); offset = 0; } AP.$('#arWait', overlay).hidden = true; tell(' Wird schärfer …');
    const [fine, snow] = await Promise.all([R.ground(here.ll, true).catch(() => null), snowFn()]); if (!alive()) return;
    if (fine) { h = fine; const e = level(h); if (Number.isFinite(e)) eye = e; } if (!(await look(snow))) return;
    tell(fine && !fine.miss ? '' : ' Ohne Netz ist das Bild gröber.');
    loadSites().then((L) => { if (alive() && ground) { sites = AR.sitesFrom(here.ll, eyeZ, ground, L); dirty = true; } });
    snowOn = !!snow && mesh.V.length > 0 && anySnow(mesh); hint();
    if (scene && !camOn) await photos();
  }
  /* Herangezoomt und ruhig: den Ausschnitt mit feineren Höhen und einem scharfen Luftbild neu rechnen.
     Die Namen darin werden mit den gleichen feinen Höhen gesetzt, damit sie auf der Spitze bleiben */
  async function closer() {
    const m = mesh, w = innerWidth, h = innerHeight; if (!scene || !m || camOn || fov > 30 || !ground || !shot) return; const az = smoothH, half = fov * 0.95, key = [Math.round(az / (fov * 0.3)), Math.round(tilt / (fov * 0.3)), Math.round(Math.log2(fov) * 1.5)].join(); if (key === nearKey) return; nearKey = key;
    const ok = () => mesh === m && nearKey === key && !!overlay && !camOn, R = AP.rund, n = m.hz.length, hz = m.hz[Math.floor((norm(az) / 360) * n) % n], to = R.hit(here.ll, eyeZ, ground, az, Math.min(tilt, hz - fov * 0.06)); if (!to) return;
    try {
      const f = to.d > 2500 ? await R.closer(to.ll, to.d, ground) : ground; if (!ok()) return; const nA = Math.min(21600, Math.round(360 / (fov / (w < 700 ? 380 : 900)))), c = Math.round((az / 360) * nA), k = Math.ceil((half / 360) * nA);
      const g = await R.mesh(here.ll, eyeZ, f, nA, { alive: ok, snow: snowAt, step: 0.004, from: c - k || 1, to: c + k }); if (!g || !ok()) return;
      const inn = { in: (q) => Math.abs(diff(az, smoothH)) + Math.atan(q.w / 2 / q.f) * DEG < half }; scene.setMesh(g, inn); near = new Map(); near.in = inn.in;
      for (const p of vis) if (Math.abs(diff(p.brg, az)) < half) { const q = R.spot(here.ll, eyeZ, f, p); if (q) near.set(p.id, q); } dirty = true;
      await scene.close_up(to.ll, (to.d * fov * RAD) / w / Math.min(2, devicePixelRatio || 1), g, ok, () => { dirty = true; });
    } catch { if (nearKey === key) nearKey = ''; }
  }
  let snowOn = false, shot = null; const free0 = () => free && moved;
  const anySnow = (m) => { let n = 0; for (let i = 9; i < m.V.length; i += 500) if (m.V[i] > 5) n++; return n > 3; };
  // Luftbilder erst laden, wenn der Rundblick wirklich zu sehen ist, nicht hinter der Kamera
  async function photos() { const m = mesh; if (!scene || !m || shot === m) return; shot = m; airLoad = true; hint(); const r = await scene.photos(() => smoothH, () => mesh === m && !!overlay && !camOn, () => { dirty = true; }).catch(() => null); if (mesh === m) { airLoad = false; hint(); } if (camOn && shot === m) shot = null; if (r && r.bad > r.n / 2 && overlay) AP.toast('Die Luftbilder fehlen gerade. Der Rundblick geht trotzdem.', 3500); }
  function dropScene() { scene?.close(); scene = null; shot = null; }
  // Licht wie jetzt. Bei Dunkelheit neutrales Tageslicht, sonst sieht man nichts
  function setLight() {
    if (!scene) return; const now = AP.sun.pos(new Date(), here.ll[1], here.ll[0]), am = { az: 205, alt: 46 }, up = now.alt > 5; night = now.alt < -3;
    scene.light(up ? now.az : am.az, up ? now.alt : am.alt); const a = now.az * RAD, e = now.alt * RAD; scene.sky = now.alt > -0.5 ? [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)] : [0, 0, -1];
  }
  let night = false;
  // Richtung mit den meisten Gipfeln im Bild. Die auffälligsten stehen vorne in der Liste und zählen mehr
  AR.best = (list, f) => {
    let b = 0, top = -1; for (const p of list) { let s = 0; list.forEach((q, i) => { const d = Math.abs(diff(q.brg, p.brg)); if (d < f * 0.42) s += (1 - d / f) / (1 + i * 0.12); }); if (s > top) { top = s; b = p.brg; } } return b;
  };
  // Am Hang den Blick heben, bis der Grat im Bild ist. Wer selbst nach oben oder unten zieht, behält seine Höhe
  let lift = 0, byHand = false;
  function wantLift(h, f) {
    if (camOn || !mesh) return 0; let m = -90; const n = mesh.hz.length, half = Math.min(fov * 0.36, 40);
    for (let d = -half; d <= half; d += 1) m = Math.max(m, mesh.hz[Math.floor((norm(smoothH + d) / 360) * n) % n]);
    return Math.max(-14, Math.min(40, m - Math.atan((h * 0.5 - Math.max(250, h * 0.4)) / f) * DEG));
  }
  // Bahn der Sonne an diesem Tag, alle 10 Minuten
  function sunPath(ll) {
    const day = AP.sun?.day || AP.isoDate(new Date()), t0 = new Date(day + 'T00:00').getTime(), out = [];
    for (let m = 180; m < 1380; m += 10) { const p = AP.sun.pos(new Date(t0 + m * 60e3), ll[1], ll[0]); if (p.alt > -3) out.push({ m, ...p }); }
    return out;
  }

  function onOrient(e) {
    if (dragging && !camOn) return;
    const isAbs = e.type === 'deviceorientationabsolute' || e.absolute === true, dec = here ? AR.decl(here.ll) : 3.6;
    const got = (h, l) => { if (!camOn && !follow()) return; heading = norm(h + dec); pitch = l.p; roll = l.r; compass = true; if (!absolute) { absolute = true; dirty = true; hint(); } };
    if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading) && typeof e.beta === 'number') {
      // iPhone: der Kompasswert gilt für die obere Kante. Aufrecht gehalten ist das auch die Richtung der Kamera
      got(e.webkitCompassHeading + (window.orientation || 0), AR.look(0, e.beta, e.gamma || 0)); return;
    }
    if (typeof e.alpha !== 'number' || typeof e.beta !== 'number') return;
    const l = AR.look(e.alpha, e.beta, e.gamma || 0);
    // Android liefert teils nur Drehungen ohne Norden: damit stimmt die Richtung nicht, also nur die Neigung benutzen
    if (!isAbs) { if (!absolute) { pitch = l.p; roll = l.r; level = true; } return; }
    got(l.h, l);
  }

  // Im Rundblick dreht das Handy mit, bis jemand selbst wischt
  let free = false, up = null; const follow = () => !free;
  let level = false;
  /* Brennweite in Pixeln. Mit Kamera wie das Bild der Kamera (lange Seite rund 66 Grad, beim Ausrichten nachgestellt), im Rundblick frei zoombar */
  let zoomCam = 1;
  const focal = (w, h) => {
    if (camOn) { const v = AP.$('#arVideo', overlay), vw = v.videoWidth || 1280, vh = v.videoHeight || 720; return (Math.max(vw, vh) / 2 / Math.tan(33 * RAD)) * Math.max(w / vw, h / vh) * zoomCam; }
    return w / 2 / Math.tan((fov / 2) * RAD);
  };
  let lastKey = '';
  function frame() {
    if (!AR.on || !overlay) return;
    raf = requestAnimationFrame(frame);
    const aim = norm(heading + offset), w = innerWidth, h = innerHeight, f = focal(w, h); if (!byHand) { const to = wantLift(h, f); lift += (to - lift) * 0.15; if (!camOn && !dragging) tilt = lift; }
    // Ruhig halten, aber schnell folgen: kleine Zitterer werden stark geglättet, grosse Bewegungen kaum
    const e = diff(aim, smoothH), ease = (v) => Math.min(0.6, 0.07 + Math.abs(v) * 0.05); smoothH = norm(smoothH + e * (dragging ? 0.75 : ease(e)));
    const pa = camOn && (absolute || level) ? pitch : 0, ra = camOn && (absolute || level) ? roll : 0; smoothP += (pa - smoothP) * ease(pa - smoothP); smoothR += diff(ra, smoothR) * ease(diff(ra, smoothR));
    const key = [smoothH.toFixed(2), smoothP.toFixed(2), smoothR.toFixed(1), tilt.toFixed(2), camTilt.toFixed(2), f.toFixed(0), w, h, camOn, vis.length, pick?.id].join(); if (key === lastKey && !dirty) return; if (key !== lastKey) { clearTimeout(nearT); nearT = setTimeout(closer, 420); } lastKey = key; dirty = false;
    AP.$('#arDeg', overlay).textContent = `${Math.round(smoothH) % 360}°`; AP.$('#arDir', overlay).textContent = DIRS[Math.round(smoothH / 45) % 8];
    cam = camOn ? AP.rund.cam(smoothH, smoothP + camTilt, smoothR, f, w, h) : AP.rund.cam(smoothH, tilt, 0, f, w, h);
    const half = Math.atan(w / 2 / f) * DEG + 3, kx = f * RAD;
    let s = ''; const every = kx < 9 ? 45 : kx > 26 ? 5 : 15;
    for (let d = 0; d < 360; d += every) { const q = diff(d, smoothH); if (Math.abs(q) > half) continue; const big = d % 45 === 0, tx = w / 2 + Math.tan(q * RAD) * f; if (Math.abs(tx - w / 2) < (big ? 46 : 54)) continue; s += `<span class="ar-tick ${big ? 'maj' : ''}" style="left:${tx.toFixed(0)}px">${big ? DIRS[d / 45] : d + '°'}</span>`; }
    AP.$('#arStrip', overlay).innerHTML = s;
    if (scene && !camOn) try { scene.draw(cam, Math.min(2, devicePixelRatio || 1)); } catch { dropScene(); }
    draw(w, h, half);
    // Namen: die auffälligsten Gipfel zuerst, keiner über einem andern
    const stage = AP.$('#arStage', overlay), put = [], keep = new Set(), top0 = 124, lim = Math.max(6, Math.round((w * h) / 30000));
    const fine = near && !camOn && near.in(cam) ? near : null;
    for (const p of pick ? [vis.find((q) => q.id === pick.id), ...vis.filter((q) => q.id !== pick.id)].filter(Boolean) : vis) {
      if (Math.abs(diff(p.brg, smoothH)) > half) continue;
      const sp = fine?.get(p.id) || p, q = cam.at(sp.brg, sp.ang == null ? 0 : sp.ang); if (!q) continue; const [x, y] = q, hw = Math.max(54, p.name.length * 3.9 + 12); if (y < top0 + 30 || y > h - 90 || x < hw * 0.7 || x > w - hw * 0.7 - (camOn ? 0 : 56)) continue;
      let top = y - 26, ok = false;
      for (let n = 0; n < 8 && !ok; n++) { ok = top - 36 > top0 && !put.some((o) => Math.abs(o.x - x) < o.hw + hw && Math.abs(o.top - top) < 41); if (!ok) top -= 22; }
      if (!ok) continue;
      put.push({ x, y, top, hw, on: pick?.id === p.id }); keep.add(String(p.id));
      let el = stage.querySelector(`[data-arp="${p.id}"]`);
      if (!el) { el = document.createElement('button'); el.type = 'button'; el.className = 'ar-peak'; el.dataset.arp = p.id; el.innerHTML = `<b>${AP.esc(p.name)}</b><small>${AP.fmtNum(p.ele)} m · ${km(p.d)}</small>`; stage.appendChild(el); }
      el.style.transform = `translate(-50%,-100%) translate(${x.toFixed(1)}px,${top.toFixed(1)}px)`; el.classList.toggle('on', pick?.id === p.id);
      if (put.length >= lim) break;
    }
    marks(w, h, half, put);
    // Striche und Punkte zu den Gipfeln liegen unter den Namen
    const g = AP.$('#arView', overlay).getContext('2d'); g.lineWidth = 3; g.strokeStyle = 'rgba(12,28,44,.35)'; for (let n = 0; n < 2; n++) { g.beginPath(); for (const q of put) { g.moveTo(q.x, q.top); g.lineTo(q.x, q.y); } g.stroke(); g.lineWidth = 1.3; g.strokeStyle = '#fff'; }
    for (const q of put) { g.beginPath(); g.arc(q.x, q.y, q.on ? 5.5 : 3.6, 0, 7); g.fillStyle = q.on ? '#FFD84D' : '#fff'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(12,28,44,.7)'; g.stroke(); }
    AP.$$('.ar-peak', stage).forEach((e) => { if (!keep.has(e.dataset.arp)) e.remove(); });
    AP.$('#arEmpty', overlay).hidden = keep.size > 0 || !!mesh || !(checked || vis.length);
  }
  // Orte, Seen und Hütten: kleiner als die Gipfel und nur dort, wo Platz ist
  const ICO = { stadt: '#fff', dorf: '#fff', 'hütte': '#FFB36B' };
  function marks(w, h, half, put) {
    const g = AP.$('#arView', overlay).getContext('2d'), L = [], lim = Math.max(5, Math.round((w * h) / 45000)), foot = h - 120; g.textAlign = 'center'; g.lineJoin = 'round';
    for (const p of sites) {
      if (Math.abs(diff(p.brg, smoothH)) > half) continue; const q = cam.at(p.brg, p.ang); if (!q) continue; const [x, y] = q, lake = p.t === 'see'; g.font = lake ? 'italic 700 12.5px "Plus Jakarta Sans", sans-serif' : `700 ${p.t === 'stadt' ? 12.5 : 11.5}px "Plus Jakarta Sans", sans-serif`;
      const hw = g.measureText(p.name).width / 2 + 7; if (x < hw || x > w - hw - (camOn ? 0 : 58) || y < 170 || y > foot) continue;
      if (L.some((o) => Math.abs(o.x - x) < o.hw + hw && Math.abs(o.y - y) < 22) || put.some((o) => (Math.abs(o.x - x) < o.hw + hw && y - 10 < o.top + 6 && y + 20 > o.top - 42) || (Math.abs(o.x - x) < hw && y > o.top - 20 && y < o.y + 12))) continue;
      L.push({ x, y, hw }); g.lineWidth = 3.2; g.strokeStyle = 'rgba(8,24,40,.78)'; g.fillStyle = lake ? '#BFE6FF' : '#fff'; const ty = lake ? y + 4 : y + 16; g.strokeText(p.name, x, ty); g.fillText(p.name, x, ty);
      if (!lake) { g.beginPath(); if (p.t === 'hütte') { g.moveTo(x - 5, y + 3); g.lineTo(x - 5, y - 1); g.lineTo(x, y - 5); g.lineTo(x + 5, y - 1); g.lineTo(x + 5, y + 3); g.closePath(); } else g.arc(x, y, p.t === 'stadt' ? 3.4 : 2.6, 0, 7); g.lineWidth = 2.4; g.stroke(); g.fillStyle = ICO[p.t]; g.fill(); }
      if (L.length >= lim) break;
    }
  }
  const km = (d) => `${d < 10000 ? (d / 1000).toFixed(1) : Math.round(d / 1000)} km`;
  function draw(w, h, half) {
    const cv = AP.$('#arView', overlay), r = Math.min(2, devicePixelRatio || 1); if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
    const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); const at = cam.at, plain = !camOn && !scene;
    if (plain) { const q = g.createLinearGradient(0, 0, 0, h * 0.6); q.addColorStop(0, '#3E7FBF'); q.addColorStop(1, '#DCE9F2'); g.fillStyle = q; g.fillRect(0, 0, w, h); }
    const hz = mesh?.hz, n = hz?.length, top = (az) => hz[Math.floor((norm(az) / 360) * n) % n];
    // Bahn der Sonne. Was hinter den Bergen liegt, fehlt
    g.font = '700 12px "Plus Jakarta Sans", sans-serif'; g.textAlign = 'center'; g.lineCap = g.lineJoin = 'round';
    if (!camOn || absolute) {
      const pts = sunDots.filter((p) => Math.abs(diff(p.az, smoothH)) < half && (!hz || p.alt > top(p.az))).map((p) => ({ ...p, q: at(p.az, p.alt) })).filter((p) => p.q);
      g.strokeStyle = 'rgba(255,214,64,.95)'; g.lineWidth = 3; g.setLineDash([2, 7]); g.beginPath(); pts.forEach((p, i) => (i && p.m - pts[i - 1].m === 10 ? g.lineTo(...p.q) : g.moveTo(...p.q))); g.stroke(); g.setLineDash([]);
      for (const p of pts) if (p.m % 60 === 0) { const [x, y] = p.q; g.fillStyle = '#FFC61A'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(16,32,40,.75)'; g.strokeText(`${p.m / 60} Uhr`, x, y - 13); g.fillStyle = '#fff'; g.fillText(`${p.m / 60} Uhr`, x, y - 13); }
    }
    if (!mesh) return;
    if (plain) { g.fillStyle = '#7E95A8'; g.beginPath(); g.moveTo(-9, h + 9); for (let d = -half; d <= half; d += 0.25) { const q = at(smoothH + d, top(smoothH + d)); if (q) g.lineTo(...q); } g.lineTo(w + 9, h + 9); g.fill(); }
    if (!camOn && !plain) return;
    // Umrisse: nahe Grate kräftig, ferne fein
    const da = 360 / n, line = (pred, col, lw) => { g.beginPath(); for (const [c, a, b, q] of mesh.ridge) { const d = diff(c * da, smoothH); if (d < -half || d > half || !pred(q)) continue; const u = at(c * da, a), v = at((c + 1) * da, b); if (u && v) { g.moveTo(u[0], u[1]); g.lineTo(v[0], v[1]); } } g.strokeStyle = col; g.lineWidth = lw; g.stroke(); };
    g.lineCap = 'butt'; line((q) => q > 1500, 'rgba(8,24,40,.38)', 3.6); line((q) => q > 14000, 'rgba(255,255,255,.72)', 1.1); line((q) => q > 1500 && q <= 14000, 'rgba(255,255,255,.95)', 1.6);
    g.beginPath(); let pen = false; for (let c = 0; c <= n; c++) { const d = diff(c * da, smoothH); if (Math.abs(d) > half) { pen = false; continue; } const q = at(c * da, hz[c % n]); if (!q) { pen = false; continue; } if (pen) g.lineTo(...q); else g.moveTo(...q); pen = true; }
    g.strokeStyle = fix ? '#5CF2A6' : '#FFD84D'; g.lineWidth = 2.4; g.stroke();
  }

  /* Ausrichten: Himmelsrand im Kamerabild suchen und auf den gerechneten Horizont legen. Nur wenn das Handy ruhig ist
     und das Ergebnis eindeutig. by = von Hand angestossen, dann gibt es auch eine Meldung, wenn es nicht klappt */
  const small = document.createElement('canvas');
  AR.grab = (v, w, h) => {
    const W = 180, H = Math.round((W * h) / w), vw = v.videoWidth || v.width, vh = v.videoHeight || v.height; if (!vw) return null; small.width = W; small.height = H;
    const k = Math.max(w / vw, h / vh), sw = w / k, sh = h / k, c = small.getContext('2d', { willReadFrequently: true }); c.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H); return c.getImageData(0, 0, W, H);
  };
  AR.match = (im, c, hz, span) => {
    const sk = AP.rund.skyline(im.data, im.width, im.height), k = im.width / c.w; if (sk.q < 0.4) return null; let best = null;
    for (const z of [1, 0.94, 1.06]) { const r = AP.rund.fit(sk, AP.rund.cam(...c.pose, c.f * z * k, im.width, im.height), c.pose[0], hz, span); if (r && (!best || r.s > best.s * 1.06)) best = { ...r, z }; }
    return best;
  };
  let lastTry = 0;
  function align(by) {
    if (!camOn || !mesh || !cam || dragging) return false; const now = performance.now(); if (!by && (now - lastTry < 1300 || now < hold)) return false; lastTry = now;
    if (!by && (Math.abs(diff(norm(heading + offset), smoothH)) > 1.2 || Math.abs(pitch - smoothP) > 1)) return false;
    let r = null; try { const im = AR.grab(AP.$('#arVideo', overlay), innerWidth, innerHeight); cam.pose = [smoothH, smoothP + camTilt, smoothR]; r = im && AR.match(im, cam, mesh.hz, absolute ? 28 : 180); } catch {}
    if (r) { const first = !fix; offset += r.yaw; camTilt = Math.max(-15, Math.min(15, camTilt + r.pitch)); zoomCam = Math.max(0.85, Math.min(1.18, zoomCam * r.z)); fix = { t: now }; dirty = true; if (first) AP.haptic?.(12); hint(); }
    else if (by) AP.toast('Der Himmelsrand ist nicht klar zu sehen. Schieb die gelbe Linie mit dem Finger auf die Berge.', 4500);
    return !!r;
  }

  async function camera(video) {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (!AR.on) { s.getTracks().forEach((t) => t.stop()); return false; }
      stream = s; video.srcObject = s; await video.play().catch(() => {}); return true;
    } catch { return false; }
  }

  AR.close = (fromPop) => {
    if (!AR.on) return;
    AR.on = false; seq++; cancelAnimationFrame(raf);
    window.removeEventListener('deviceorientationabsolute', onOrient, true); window.removeEventListener('deviceorientation', onOrient, true); document.removeEventListener('keydown', onKey);
    stream?.getTracks().forEach((t) => { try { t.stop(); } catch {} }); stream = null;
    for (const x of ['pointerup', 'pointercancel']) window.removeEventListener(x, up);
    clearInterval(tryT); clearTimeout(nearT); dropScene(); overlay?.remove(); overlay = null; mesh = null; camOn = false;
    if (fromPop !== true) AP.layerDone(AR.close);
  };
  let tryT = 0;
  const zoom = (f) => { if (camOn) return; fov = Math.max(8, Math.min(100, fov * f)); };
  const turn = (d) => { free = true; offset += d; };
  const onKey = (e) => {
    if (e.key === 'Escape') { if (!AP.$('#arFind', overlay).hidden) find(false); else AR.close(); return; }
    if (e.target.closest?.('input')) return;
    const k = { ArrowLeft: () => turn(-fov / 6), ArrowRight: () => turn(fov / 6), ArrowUp: () => { byHand = true; tilt = Math.min(60, tilt + fov / 20); }, ArrowDown: () => { byHand = true; tilt = Math.max(-60, tilt - fov / 20); }, '+': () => zoom(0.8), '-': () => zoom(1.25) }[e.key]; if (k) { k(); e.preventDefault(); }
  };
  const hint = () => {
    if (!overlay) return;
    AP.$('#arHint', overlay).textContent = camOn ? (fix ? 'Am Umriss der Berge ausgerichtet. Die Namen sitzen auf den Gipfeln.' : absolute ? 'Halte das Handy ruhig auf die Berge. Die Linie legt sich selbst auf den Horizont, oder du schiebst sie mit dem Finger.' : 'Kein Kompass gefunden. Halte das Handy ruhig auf die Berge oder schieb die Linie mit dem Finger.')
      : `Ziehen zum Umsehen. Gelb ist die Bahn der Sonne. ${scene ? (airLoad ? 'Luftbild lädt …' : 'Luftbild vom Sommer') : 'Einfache Ansicht, dieses Gerät zeigt kein 3D-Bild'}${!scene ? '' : snowOn ? ', Schnee geschätzt aus Messungen' : ''}${scene && night && !airLoad ? ', gezeigt bei Tageslicht' : ''}.`.replace('….', '…');
    const b = AP.$('#arCam', overlay); b.innerHTML = camOn ? `${AP.ic('peak', 16)} Rundblick` : `${AP.ic('camera', 16)} Kamera`; b.hidden = !mobile() || !navigator.mediaDevices?.getUserMedia; AP.$('#arZoom', overlay).hidden = camOn; AP.$('#arFix', overlay).hidden = !camOn;
    const c = AP.$('#arState', overlay); c.hidden = !camOn; c.className = 'ar-state' + (fix ? ' ok' : ''); c.textContent = fix ? 'Ausgerichtet' : 'Sucht den Horizont …'; AP.$('#arGl', overlay).hidden = camOn || !scene;
  };
  async function setCam(on) {
    if (on) { camOn = await camera(AP.$('#arVideo', overlay)); if (!overlay) return; if (!camOn) AP.toast('Die Kamera ist nicht freigegeben. Der Rundblick geht trotzdem.', 4000); }
    else { stream?.getTracks().forEach((t) => t.stop()); stream = null; AP.$('#arVideo', overlay).srcObject = null; camOn = false; }
    free = false; tilt = lift = camTilt = 0; byHand = false; offset = 0; zoomCam = 1; fix = null; dirty = true; hint(); if (!camOn) photos();
  }
  AR._to = (y) => { free = moved = true; offset += diff(y, norm(heading + offset)); }; // für Prüfungen
  // Ein Gipfel angetippt: Name, Höhe, Distanz und was man damit tun kann
  function card(p) {
    pick = p; dirty = true; const c = AP.$('#arCard', overlay); c.hidden = !p; AP.$('#arFoot', overlay).hidden = !!p; if (!p) return;
    c.innerHTML = `<div class="grow" style="min-width:0"><b>${AP.esc(p.name)}</b><small>${AP.fmtNum(p.ele)} m, ${km(p.d)} entfernt im ${['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'][Math.round(p.brg / 45) % 8]}</small></div><button type="button" class="btn sm ar-btn" id="arFrom">Von dort schauen</button><button type="button" class="btn sm ar-btn" id="arMap">Karte</button><button type="button" class="icon-btn ar-btn" id="arNo" aria-label="Zurück zum Rundblick">${AP.ic('close', 16)}</button>`;
    AP.$('#arNo', c).onclick = () => card(null);
    AP.$('#arFrom', c).onclick = () => { card(null); goTo(peakView(p)); };
    AP.$('#arMap', c).onclick = () => { AR.close(); AP.map.gl?.flyTo({ center: p.ll, zoom: 13.2, duration: 1100 }); };
  }
  function goTo(h) { here = h; free = !h.gps; if (!h.gps && camOn) setCam(false); compute(); }
  function find(on) {
    const f = AP.$('#arFind', overlay); f.hidden = !on; if (!on) { AP.$('#arPick', overlay).focus({ preventScroll: true }); return; }
    const inp = AP.$('#arQ', f), out = AP.$('#arRes', f), norm2 = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const show = () => {
      const q = norm2(inp.value.trim()), L = (q ? all.filter((p) => norm2(p.name).includes(q)).sort((a, b) => (norm2(b.name).startsWith(q) ? 1 : 0) - (norm2(a.name).startsWith(q) ? 1 : 0) || b.ele - a.ele) : ['Säntis', 'Rigi Kulm', 'Pilatus (Tomlishorn)', 'Niesen', 'Gornergrat', 'Piz Nair', 'Titlis', 'Uetliberg', 'Monte Generoso', 'Chasseral'].map((n) => all.find((p) => p.name === n)).filter(Boolean)).slice(0, 12);
      out.innerHTML = L.map((p) => `<button type="button" data-v="${p.id}"><b>${AP.esc(p.name)}</b><small>${AP.fmtNum(p.ele)} m</small></button>`).join('') || '<p>Kein Gipfel mit diesem Namen in der Liste.</p>';
    };
    inp.value = ''; inp.oninput = show; load().then(show); setTimeout(() => inp.focus(), 50);
    out.onclick = (e) => { const b = e.target.closest('[data-v]'), p = b && all.find((x) => String(x.id) === b.dataset.v); if (p) { find(false); goTo(peakView(p)); } };
  }

  AR.open = async () => {
    if (AR.on) return;
    if (AP.pro && !AP.pro.isPro()) { AP.pro.open('ar', () => AR.open()); return; }
    AR.on = true; compass = absolute = free = camOn = dragging = level = moved = snowOn = false; offset = 0; tilt = pitch = smoothP = roll = smoothR = camTilt = 0; zoomCam = 1; fix = null; pick = null; fov = innerWidth < 700 ? 38 : 66; lastKey = ''; vis = []; mesh = shot = null; sunDots = []; checked = false;
    // iPhone: Die Erlaubnis für den Kompass muss direkt beim Antippen gefragt werden
    let motion = null; try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) motion = DeviceOrientationEvent.requestPermission().catch(() => {}); } catch {}
    overlay = document.createElement('div'); overlay.id = 'arOverlay'; overlay.className = 'ar-ov'; overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-label', 'Gipfel-Finder');
    overlay.innerHTML = `
      <video id="arVideo" class="ar-vid" playsinline muted autoplay></video>
 <canvas id="arGl" class="ar-view" aria-hidden="true"></canvas>
      <canvas id="arView" class="ar-view" aria-hidden="true"></canvas>
      <div class="ar-stage" id="arStage"></div>
      <div class="ar-top">
        <div class="ar-head"><div class="row" style="gap:8px;align-items:center;min-width:0">${AP.ic('peak', 18)}<div style="min-width:0"><b>Gipfel-Finder</b><small id="arLoc" aria-live="polite"></small></div></div>
          <button type="button" class="icon-btn ar-btn" id="arClose" aria-label="Gipfel-Finder schliessen">${AP.ic('close', 18)}</button></div>
        <div class="ar-compass"><div class="ar-strip" id="arStrip"></div><div class="ar-center-pill"><b id="arDir"></b> <span id="arDeg"></span></div></div>
        <div class="ar-state" id="arState" role="status" hidden></div>
      </div>
      <div class="ar-empty" id="arWait">Die Berge werden gezeichnet …</div>
      <div class="ar-empty" id="arEmpty" hidden>In dieser Richtung ist kein bekannter Gipfel zu sehen. Dreh dich oder wische zur Seite.</div>
      <div class="ar-zoom" id="arZoom"><button type="button" class="ar-btn" id="arIn" aria-label="Näher">+</button><button type="button" class="ar-btn" id="arOut" aria-label="Weiter weg">−</button></div>
      <div class="ar-foot" id="arFoot"><span id="arHint"></span><div class="ar-acts"><button type="button" class="btn sm ar-btn" id="arCam" hidden></button><button type="button" class="btn sm ar-btn" id="arFix" hidden>${AP.ic('compass', 16)} Ausrichten</button><button type="button" class="btn sm ar-btn" id="arPick">${AP.ic('search', 16)} Gipfel wählen</button><button type="button" class="btn sm ar-btn" id="arGps">${AP.ic('locate', 16)} Mein Standort</button></div></div>
      <div class="ar-foot ar-card" id="arCard" hidden></div>
      <div class="ar-find" id="arFind" hidden><div class="row" style="gap:8px"><input id="arQ" type="search" autocomplete="off" placeholder="Von welchem Gipfel schauen?" aria-label="Gipfel suchen"><button type="button" class="icon-btn ar-btn" id="arFx" aria-label="Suche schliessen">${AP.ic('close', 16)}</button></div><div class="ar-res" id="arRes"></div></div>`;
    document.body.appendChild(overlay); AP.layerPush(AR.close); document.addEventListener('keydown', onKey);
    AP.$('#arClose', overlay).onclick = () => AR.close(); AP.$('#arClose', overlay).focus({ preventScroll: true });
    window.addEventListener('deviceorientationabsolute', onOrient, true); window.addEventListener('deviceorientation', onOrient, true);
    // Ziehen dreht, zwei Finger oder das Mausrad zoomen
    const fingers = new Map(); let gap = 0;
    const ctl = (e) => e.target.closest('.ar-foot,.ar-find,.ar-zoom,.ar-head');
    overlay.addEventListener('pointerdown', (e) => { if (ctl(e)) return; fingers.set(e.pointerId, e); moved = false; dragging = true; dragX = e.clientX; dragY = e.clientY; dragH = offset; dragT = camOn ? camTilt : tilt; gap = 0; });
    overlay.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, e); const kx = focal(innerWidth, innerHeight) * RAD;
      if (fingers.size === 2) { const [a, b] = [...fingers.values()], g = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (gap) zoom(gap / g); gap = g; moved = true; return; }
      if (!moved && Math.hypot(e.clientX - dragX, e.clientY - dragY) < 6) return;
      if (!moved && !camOn && !free) { free = true; } moved = true;
      offset = dragH - (e.clientX - dragX) / kx;
      if (camOn) { fix = null; hold = performance.now() + 9000; camTilt = Math.max(-15, Math.min(15, dragT + (e.clientY - dragY) / kx)); hint(); }
      else if (byHand || Math.abs(e.clientY - dragY) > 40) { byHand = true; tilt = Math.max(-60, Math.min(60, dragT + (e.clientY - dragY) / kx)); }
    });
    up = (e) => { fingers.delete(e.pointerId); if (!fingers.size) dragging = false; else { const f = [...fingers.values()][0]; dragX = f.clientX; dragY = f.clientY; dragH = offset; dragT = camOn ? camTilt : tilt; } };
    for (const x of ['pointerup', 'pointercancel']) window.addEventListener(x, up);
    overlay.addEventListener('wheel', (e) => { if (!e.target.closest('.ar-find')) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.12 : 0.89); } }, { passive: false });
    AP.$('#arStage', overlay).onclick = (e) => { if (moved) return; const b = e.target.closest('[data-arp]'), p = b && vis.find((x) => String(x.id) === b.dataset.arp); if (p) card(p); };
    AP.$('#arIn', overlay).onclick = () => zoom(0.75); AP.$('#arOut', overlay).onclick = () => zoom(1.33); AP.$('#arPick', overlay).onclick = () => find(true); AP.$('#arFx', overlay).onclick = () => find(false);
    AP.$('#arCam', overlay).onclick = () => setCam(!camOn); AP.$('#arFix', overlay).onclick = () => { hold = 0; align(true); };
    try { scene = new AP.rund.Scene(AP.$('#arGl', overlay), big()); scene.light(140, 30); AP.$('#arGl', overlay).addEventListener('webglcontextlost', () => { if (scene && !scene.dead) { scene.dead = true; scene = null; dirty = true; hint(); } }); } catch { scene = null; }
    tryT = setInterval(() => align(), 700);
    AP.$('#arGps', overlay).onclick = async () => { say('Standort wird gesucht …'); const m = await Promise.resolve(AP.map.locate?.(false)).catch(() => null); if (!overlay) return; if (m?.ll) { free = false; goTo({ ll: m.ll, from: 'Ab deinem Standort', gps: true }); } else { say('Dein Standort wurde nicht gefunden.'); AP.toast('Standort nicht gefunden. Wähle einen Gipfel, dann geht es auch ohne.', 4500); } };
    hint(); raf = requestAnimationFrame(frame);
    here = await place(); if (!overlay) return;
    compute();
    // Kamera nur auf dem Handy und nur dort, wo man wirklich steht. Am PC zeigt die Webcam das eigene Gesicht, nicht die Berge
    if (mobile() && here.gps && navigator.mediaDevices?.getUserMedia) { camOn = await camera(AP.$('#arVideo', overlay)); if (!overlay) return; free = false; tilt = lift = 0; offset = 0; dirty = true; hint(); setTimeout(hint, 900); if (!camOn) photos(); }
  };
})();
