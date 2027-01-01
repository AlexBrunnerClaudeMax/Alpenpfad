/* Gipfel-Finder: zeigt, welche Gipfel in welcher Richtung stehen. Auf dem Handy über dem Kamerabild mit den Umrissen der Berge,
   am PC und ohne Kamera als gezeichneter Rundblick aus dem Höhenmodell, mit der Bahn der Sonne.
   Gipfel: data/peaks.json (Gipfelbuch) und data/gipfel.json (amtliche Namen und Koordinaten, swisstopo).
   Ob ein Gipfel hinter einem andern Berg steht, prüft das Höhenmodell (js/dem.js). */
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
  let here = null, all = [], vis = [], checked = false, seq = 0;
  let pano = null, art = null, edges = null, camOn = false, fov = 60, tilt = 0, dragY = 0, dragT = 0, dirty = true, sunDots = [], pick = null, moved = false;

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
    const x = -(cA * sG + sA * sB * cG), y = -(sA * sG - cA * sB * cG), z = -(cB * cG);
    return { h: norm(Math.atan2(x, y) * DEG), p: Math.asin(Math.max(-1, Math.min(1, z))) * DEG };
  };

  async function load() {
    if (all.length) return all;
    const get = (f) => fetch('./data/' + f).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    const [a, b] = await Promise.all([get('peaks.json'), get('gipfel.json')]);
    all = a.map((p) => ({ id: p[0], name: p[1], ll: [p[3], p[2]], ele: p[4] }));
    b.forEach((p, i) => { const ll = [p[1], p[2]]; if (!all.some((q) => Math.abs(q.ll[0] - ll[0]) < 0.004 && Math.abs(q.ll[1] - ll[1]) < 0.003 && (q.name === p[0] || AP.dist(q.ll, ll) < 120))) all.push({ id: 'g' + i, name: p[0], ll, ele: p[3] }); });
    return all;
  }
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

  async function compute() {
    const my = ++seq, from = here.from;
    checked = false; vis = []; pano = art = edges = null; sunDots = []; dirty = true; tilt = lift = 0; byHand = false; say(`${from}. Die Berge werden gezeichnet …`);
    if (overlay) AP.$('#arWait', overlay).hidden = false;
    await load();
    const D = AP.dem; let eye = NaN, near, mid, far;
    try { [near, mid, far] = await Promise.all([D.area(D.bbox([here.ll], 1600), 12), D.area(D.bbox([here.ll], 11500), 11), D.area(D.bbox([here.ll], MAXD), 9)]); eye = Math.max(near(here.ll[0], here.ll[1]), here.ele || -1e9) + 2; } catch {}
    if (my !== seq || !overlay) return;
    if (!Number.isFinite(eye)) {
      // Ohne Höhenmodell ist weder die eigene Höhe noch die Sicht bekannt: nur Richtungen zeigen, das auch sagen
      vis = AR.peaksFrom(here.ll, 0, all, 25000).map((p) => ({ ...p, ang: null })).slice(0, 60); AP.$('#arWait', overlay).hidden = true;
      say(`${from}. Nur Richtungen: Das Bild der Berge braucht Internet.`); return;
    }
    const list = AR.peaksFrom(here.ll, eye, all);
    vis = list.filter((p) => p.id !== here.id && D.sees(here.ll, eye, p.ll, p.ele, far)).slice(0, 140); checked = true;
    if (!compass && vis.length) { heading = smoothH = AR.best(vis, fov); offset = 0; }
    sunDots = sunPath(here.ll);
    say(`${from}, ${AP.fmtNum(Math.round(eye - 2))} m. ${vis.length ? `${vis.length} Gipfel sind von hier aus zu sehen.` : 'Von hier aus ist kein bekannter Gipfel zu sehen.'}`);
    const p = await D.view(here.ll, eye, near, mid, far, mobile() ? 2400 : 3600, () => my === seq && AR.on);
    if (!p || my !== seq || !overlay) return;
    pano = p; art = toCanvas(p.rgba, p.W, p.H); edges = toCanvas(p.line, p.W, p.H); p.rgba = p.line = null; dirty = true; AP.$('#arWait', overlay).hidden = true;
  }
  // Richtung mit den meisten Gipfeln im Bild. Die auffälligsten stehen vorne in der Liste und zählen mehr
  AR.best = (list, f) => {
    let b = 0, top = -1; for (const p of list) { let s = 0; list.forEach((q, i) => { const d = Math.abs(diff(q.brg, p.brg)); if (d < f * 0.42) s += (1 - d / f) / (1 + i * 0.12); }); if (s > top) { top = s; b = p.brg; } } return b;
  };
  // Am Hang den Blick heben, bis der Grat im Bild ist. Wer selbst nach oben oder unten zieht, behält seine Höhe
  let lift = 0, byHand = false;
  function wantLift(h, ky) {
    if (camOn || !pano) return 0; let m = -90; const px = pano.W / 360, half = Math.min(fov * 0.36, 40);
    for (let d = -half; d <= half; d += 1) m = Math.max(m, pano.hz[Math.floor(norm(smoothH + d) * px) % pano.W]);
    return Math.max(0, Math.min(40, m - (h * 0.6 - Math.max(210, h * 0.4)) / ky));
  }
  // Bahn der Sonne an diesem Tag, alle 10 Minuten
  function sunPath(ll) {
    const day = AP.sun?.day || AP.isoDate(new Date()), t0 = new Date(day + 'T00:00').getTime(), out = [];
    for (let m = 180; m < 1380; m += 10) { const p = AP.sun.pos(new Date(t0 + m * 60e3), ll[1], ll[0]); if (p.alt > -3) out.push({ m, ...p }); }
    return out;
  }

  function onOrient(e) {
    if (dragging) return;
    const isAbs = e.type === 'deviceorientationabsolute' || e.absolute === true;
    if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading) && typeof e.beta === 'number') {
      // iPhone: der Kompasswert gilt für die obere Kante. Aufrecht gehalten ist das auch die Richtung der Kamera
      if (!camOn && !follow()) return; heading = norm(e.webkitCompassHeading + (window.orientation || 0)); pitch = AR.look(0, e.beta, e.gamma || 0).p; compass = true; if (!absolute) { absolute = true; dirty = true; hint(); } return;
    }
    if (typeof e.alpha !== 'number' || typeof e.beta !== 'number') return;
    // Android liefert teils nur Drehungen ohne Norden: damit stimmt die Richtung nicht, also nicht als Kompass benutzen
    if (!isAbs) { if (!absolute) pitch = AR.look(e.alpha, e.beta, e.gamma || 0).p; return; }
    if (!camOn && !follow()) return;
    const l = AR.look(e.alpha, e.beta, e.gamma || 0); heading = l.h; pitch = l.p; compass = true; if (!absolute) { absolute = true; dirty = true; hint(); }
  }

  // Im Rundblick dreht das Handy mit, bis jemand selbst wischt
  let free = false, up = null; const follow = () => !free;
  /* Massstab: Pixel pro Grad. Mit Kamera wie das Bild der Kamera (lange Seite rund 66 Grad), im Rundblick frei zoombar und in der Höhe etwas überzeichnet */
  function scale(w, h) {
    if (camOn) { const v = AP.$('#arVideo', overlay), vw = v.videoWidth || 1280, vh = v.videoHeight || 720, f = Math.max(vw, vh) / 2 / Math.tan(33 * RAD), k = Math.max(w / vw, h / vh); const q = f * k * RAD; return { kx: q, ky: q, mid: h / 2 }; }
    const kx = w / fov; return { kx, ky: kx * (w < 700 ? 1.8 : 1.4), mid: h * 0.6 };
  }
  let lastKey = '';
  function frame() {
    if (!AR.on || !overlay) return;
    raf = requestAnimationFrame(frame);
    const aim = norm(heading + offset), w = innerWidth, h = innerHeight; if (!byHand) { const to = wantLift(h, scale(w, h).ky); lift += (to - lift) * 0.15; if (!camOn && !dragging) tilt = lift; }
    smoothH = norm(smoothH + diff(aim, smoothH) * (dragging ? 0.75 : 0.18)); smoothP += ((camOn && absolute ? pitch : 0) - smoothP) * 0.18;
    const key = [smoothH.toFixed(2), smoothP.toFixed(2), tilt.toFixed(2), fov.toFixed(1), w, h, camOn, vis.length, pick?.id].join(); if (key === lastKey && !dirty) return; lastKey = key; dirty = false;
    AP.$('#arDeg', overlay).textContent = `${Math.round(smoothH) % 360}°`; AP.$('#arDir', overlay).textContent = DIRS[Math.round(smoothH / 45) % 8];
    const { kx, ky, mid } = scale(w, h), P = camOn ? smoothP + tilt : tilt, X = (az) => w / 2 + diff(az, smoothH) * kx, Y = (ang) => mid - (ang - P) * ky, half = w / 2 / kx + 4;
    let s = ''; const every = kx < 9 ? 45 : 15;
    for (let d = 0; d < 360; d += every) { if (Math.abs(diff(d, smoothH)) > half) continue; const big = d % 45 === 0; s += `<span class="ar-tick ${big ? 'maj' : ''}" style="left:${X(d).toFixed(0)}px">${big ? DIRS[d / 45] : d + '°'}</span>`; }
    AP.$('#arStrip', overlay).innerHTML = s;
    draw(w, h, kx, ky, X, Y, half);
    // Namen: die auffälligsten Gipfel zuerst, keiner über einem andern
    const stage = AP.$('#arStage', overlay), put = [], keep = new Set(), top0 = 128, lim = Math.max(5, Math.round((w * h) / 42000));
    for (const p of vis) {
      if (Math.abs(diff(p.brg, smoothH)) > half) continue;
      const x = X(p.brg), y = p.ang == null ? mid : Y(p.ang), hw = Math.max(46, p.name.length * 3.9 + 14); if (y < top0 + 40 || y > h - 90 || x < hw * 0.7 || x > w - hw * 0.7 - (camOn ? 0 : 56)) continue;
      let top = y - 22, ok = false;
      for (let n = 0; n < 7 && !ok; n++) { ok = top - 40 > top0 && !put.some((q) => Math.abs(q.x - x) < q.hw + hw && Math.abs(q.top - top) < 44); if (!ok) top -= 24; }
      if (!ok) continue;
      put.push({ x, y, top, hw }); keep.add(p.id);
      let el = stage.querySelector(`[data-arp="${p.id}"]`);
      if (!el) { el = document.createElement('button'); el.type = 'button'; el.className = 'ar-peak'; el.dataset.arp = p.id; el.innerHTML = `<b>${AP.esc(p.name)}</b><small>${AP.fmtNum(p.ele)} m · ${km(p.d)}</small>`; stage.appendChild(el); }
      el.style.left = x.toFixed(0) + 'px'; el.style.top = top.toFixed(0) + 'px'; el.classList.toggle('on', pick?.id === p.id);
      if (put.length >= lim) break;
    }
    // Striche zu den Gipfeln liegen unter den Namen
    const g = AP.$('#arView', overlay).getContext('2d'); g.lineWidth = 3; g.strokeStyle = 'rgba(12,28,44,.45)'; for (let n = 0; n < 2; n++) { g.beginPath(); for (const q of put) { g.moveTo(q.x, q.top); g.lineTo(q.x, q.y); } g.stroke(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; }
    AP.$$('.ar-peak', stage).forEach((e) => { if (!keep.has(e.dataset.arp)) e.remove(); });
    AP.$('#arEmpty', overlay).hidden = keep.size > 0 || !!art || !(checked || vis.length);
  }
  const km = (d) => `${d < 10000 ? (d / 1000).toFixed(1) : Math.round(d / 1000)} km`;
  function draw(w, h, kx, ky, X, Y, half) {
    const cv = AP.$('#arView', overlay), r = Math.min(2, devicePixelRatio || 1); if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
    const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
    if (!camOn) {
      const q = g.createLinearGradient(0, 0, 0, Math.max(60, Y(-1))); q.addColorStop(0, '#3E7FBF'); q.addColorStop(0.7, '#9CC6E8'); q.addColorStop(1, '#DCE9F2'); g.fillStyle = q; g.fillRect(0, 0, w, h);
      if (!art) { g.fillStyle = '#7E95A8'; g.fillRect(0, Y(0), w, h); }
    }
    // Sonnenbahn zuerst, die Berge decken zu, was dahinter liegt
    g.font = '700 12px "Plus Jakarta Sans", sans-serif'; g.textAlign = 'center';
    const pts = sunDots.filter((p) => Math.abs(diff(p.az, smoothH)) < half);
    if (!camOn || absolute) {
      g.strokeStyle = 'rgba(255,214,64,.95)'; g.lineWidth = 3; g.setLineDash([2, 7]); g.lineCap = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p.az), Y(p.alt)) : g.moveTo(X(p.az), Y(p.alt)))); g.stroke(); g.setLineDash([]);
      for (const p of pts) if (p.m % 60 === 0) { const x = X(p.az), y = Y(p.alt); g.fillStyle = '#FFC61A'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(16,32,40,.75)'; g.strokeText(`${p.m / 60} Uhr`, x, y - 13); g.fillStyle = '#fff'; g.fillText(`${p.m / 60} Uhr`, x, y - 13); }
    }
    const img = camOn ? edges : art; if (!img) return;
    const D = AP.dem, y0 = Y(D.HI), y1 = Y(D.LO), full = 360 * kx, x0 = w / 2 - smoothH * kx; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalAlpha = camOn ? 0.85 : 1;
    for (let n = -1; n <= 1; n++) { const x = x0 + n * full; if (x < w && x + full > 0) g.drawImage(img, x, y0, full, y1 - y0); }
    g.globalAlpha = 1; if (!camOn && y1 < h) { g.fillStyle = '#4C5A48'; g.fillRect(0, y1 - 1, w, h - y1 + 1); }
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
    overlay?.remove(); overlay = null; art = edges = pano = null; camOn = false;
    if (fromPop !== true) AP.layerDone(AR.close);
  };
  const zoom = (f) => { if (camOn) return; fov = Math.max(18, Math.min(130, fov * f)); };
  const turn = (d) => { free = true; offset += d; };
  const onKey = (e) => {
    if (e.key === 'Escape') { if (!AP.$('#arFind', overlay).hidden) find(false); else AR.close(); return; }
    if (e.target.closest?.('input')) return;
    const k = { ArrowLeft: () => turn(-fov / 6), ArrowRight: () => turn(fov / 6), ArrowUp: () => { byHand = true; tilt = Math.min(40, tilt + 2); }, ArrowDown: () => { byHand = true; tilt = Math.max(-20, tilt - 2); }, '+': () => zoom(0.8), '-': () => zoom(1.25) }[e.key]; if (k) { k(); e.preventDefault(); }
  };
  const hint = () => { if (!overlay) return; AP.$('#arHint', overlay).textContent = camOn ? (absolute ? 'Die gelbe Linie ist der Horizont. Passt sie nicht auf die Berge, schieb sie mit dem Finger zurecht.' : 'Kein Kompass gefunden. Schieb die gelbe Linie mit dem Finger auf die Berge.') : 'Ziehen zum Umsehen. Gelb ist die Bahn der Sonne heute. Höhen leicht überzeichnet, ohne Wald und Schnee.'; const b = AP.$('#arCam', overlay); b.innerHTML = camOn ? `${AP.ic('peak', 16)} Rundblick` : `${AP.ic('camera', 16)} Kamera`; b.hidden = !mobile() || !navigator.mediaDevices?.getUserMedia; AP.$('#arZoom', overlay).hidden = camOn; };
  async function setCam(on) {
    if (on) { camOn = await camera(AP.$('#arVideo', overlay)); if (!overlay) return; if (!camOn) AP.toast('Die Kamera ist nicht freigegeben. Der Rundblick geht trotzdem.', 4000); }
    else { stream?.getTracks().forEach((t) => t.stop()); stream = null; AP.$('#arVideo', overlay).srcObject = null; camOn = false; }
    free = false; tilt = lift = 0; byHand = false; offset = 0; dirty = true; hint();
  }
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
    AR.on = true; compass = absolute = free = camOn = dragging = false; offset = 0; tilt = pitch = smoothP = 0; pick = null; fov = innerWidth < 700 ? 50 : 80; lastKey = ''; vis = []; art = edges = pano = null; sunDots = []; checked = false;
    // iPhone: Die Erlaubnis für den Kompass muss direkt beim Antippen gefragt werden
    let motion = null; try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) motion = DeviceOrientationEvent.requestPermission().catch(() => {}); } catch {}
    overlay = document.createElement('div'); overlay.id = 'arOverlay'; overlay.className = 'ar-ov'; overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-label', 'Gipfel-Finder');
    overlay.innerHTML = `
      <video id="arVideo" class="ar-vid" playsinline muted autoplay></video>
      <canvas id="arView" class="ar-view" aria-hidden="true"></canvas>
      <div class="ar-stage" id="arStage"></div>
      <div class="ar-top">
        <div class="ar-head"><div class="row" style="gap:8px;align-items:center;min-width:0">${AP.ic('peak', 18)}<div style="min-width:0"><b>Gipfel-Finder</b><small id="arLoc" aria-live="polite"></small></div></div>
          <button type="button" class="icon-btn ar-btn" id="arClose" aria-label="Gipfel-Finder schliessen">${AP.ic('close', 18)}</button></div>
        <div class="ar-compass"><div class="ar-strip" id="arStrip"></div><div class="ar-center-pill"><b id="arDir"></b> <span id="arDeg"></span></div></div>
      </div>
      <div class="ar-empty" id="arWait">Die Berge werden gezeichnet …</div>
      <div class="ar-empty" id="arEmpty" hidden>In dieser Richtung ist kein bekannter Gipfel zu sehen. Dreh dich oder wische zur Seite.</div>
      <div class="ar-zoom" id="arZoom"><button type="button" class="ar-btn" id="arIn" aria-label="Näher">+</button><button type="button" class="ar-btn" id="arOut" aria-label="Weiter weg">−</button></div>
      <div class="ar-foot" id="arFoot"><span id="arHint"></span><div class="ar-acts"><button type="button" class="btn sm ar-btn" id="arCam" hidden></button><button type="button" class="btn sm ar-btn" id="arPick">${AP.ic('search', 16)} Gipfel wählen</button><button type="button" class="btn sm ar-btn" id="arGps">${AP.ic('locate', 16)} Mein Standort</button></div></div>
      <div class="ar-foot ar-card" id="arCard" hidden></div>
      <div class="ar-find" id="arFind" hidden><div class="row" style="gap:8px"><input id="arQ" type="search" autocomplete="off" placeholder="Von welchem Gipfel schauen?" aria-label="Gipfel suchen"><button type="button" class="icon-btn ar-btn" id="arFx" aria-label="Suche schliessen">${AP.ic('close', 16)}</button></div><div class="ar-res" id="arRes"></div></div>`;
    document.body.appendChild(overlay); AP.layerPush(AR.close); document.addEventListener('keydown', onKey);
    AP.$('#arClose', overlay).onclick = () => AR.close(); AP.$('#arClose', overlay).focus({ preventScroll: true });
    window.addEventListener('deviceorientationabsolute', onOrient, true); window.addEventListener('deviceorientation', onOrient, true);
    // Ziehen dreht, zwei Finger oder das Mausrad zoomen
    const fingers = new Map(); let gap = 0;
    const ctl = (e) => e.target.closest('.ar-foot,.ar-find,.ar-zoom,.ar-head');
    overlay.addEventListener('pointerdown', (e) => { if (ctl(e)) return; fingers.set(e.pointerId, e); moved = false; dragging = true; dragX = e.clientX; dragY = e.clientY; dragH = offset; dragT = tilt; gap = 0; });
    overlay.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, e); const s = scale(innerWidth, innerHeight);
      if (fingers.size === 2) { const [a, b] = [...fingers.values()], g = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (gap) zoom(gap / g); gap = g; moved = true; return; }
      if (!moved && Math.hypot(e.clientX - dragX, e.clientY - dragY) < 6) return;
      if (!moved && !camOn && !free) { free = true; } moved = true;
      offset = dragH - (e.clientX - dragX) / s.kx; if (camOn || byHand || Math.abs(e.clientY - dragY) > 40) { byHand = byHand || !camOn; tilt = Math.max(-20, Math.min(40, dragT + (e.clientY - dragY) / s.ky)); }
    });
    up = (e) => { fingers.delete(e.pointerId); if (!fingers.size) dragging = false; else { const f = [...fingers.values()][0]; dragX = f.clientX; dragY = f.clientY; dragH = offset; dragT = tilt; } };
    for (const x of ['pointerup', 'pointercancel']) window.addEventListener(x, up);
    overlay.addEventListener('wheel', (e) => { if (!e.target.closest('.ar-find')) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.12 : 0.89); } }, { passive: false });
    AP.$('#arStage', overlay).onclick = (e) => { if (moved) return; const b = e.target.closest('[data-arp]'), p = b && vis.find((x) => String(x.id) === b.dataset.arp); if (p) card(p); };
    AP.$('#arIn', overlay).onclick = () => zoom(0.75); AP.$('#arOut', overlay).onclick = () => zoom(1.33); AP.$('#arPick', overlay).onclick = () => find(true); AP.$('#arFx', overlay).onclick = () => find(false);
    AP.$('#arCam', overlay).onclick = () => setCam(!camOn);
    AP.$('#arGps', overlay).onclick = async () => { say('Standort wird gesucht …'); const m = await Promise.resolve(AP.map.locate?.(false)).catch(() => null); if (!overlay) return; if (m?.ll) { free = false; goTo({ ll: m.ll, from: 'Ab deinem Standort', gps: true }); } else { say('Dein Standort wurde nicht gefunden.'); AP.toast('Standort nicht gefunden. Wähle einen Gipfel, dann geht es auch ohne.', 4500); } };
    hint(); raf = requestAnimationFrame(frame);
    here = await place(); if (!overlay) return;
    compute();
    // Kamera nur auf dem Handy und nur dort, wo man wirklich steht. Am PC zeigt die Webcam das eigene Gesicht, nicht die Berge
    if (mobile() && here.gps && navigator.mediaDevices?.getUserMedia) { camOn = await camera(AP.$('#arVideo', overlay)); if (!overlay) return; free = false; dirty = true; hint(); setTimeout(hint, 900); }
  };
})();
