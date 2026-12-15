/* Meine: gewählte Tour mit Packliste, Merkliste, eigene Routen und Unterwegs-Modus
   (Aufzeichnung bleibt bei Neuladen erhalten, Fortschritt gerichtet entlang der Route, Display wachhalten) */
(function () {
  'use strict';
  const AP = window.AP;
  const MT = (AP.mytour = {});
  MT.get = () => AP.store.get('plan', null);
  MT.save = (p) => { AP.store.set('plan', p); AP.$('#myTourDot').classList.toggle('hidden', !p); };
  Object.defineProperty(MT, 'active', { get: () => MT.watch != null });

  MT.choose = (t, date) => {
    const old = MT.get();
    const plan = { key: t.key, date, items: AP.pack.build({ ...t, date: date ? new Date(date + 'T12:00') : undefined }, AP.tour.cur?.wx), packed: [], at: Date.now() };
    if (old && old.key === t.key) { plan.packed = old.packed || []; plan.extra = old.extra || []; }
    MT.save(plan);
    AP.haptic(12);
    AP.app.go('mytour');
  };

  // ---------- Merkliste (mehrere Katalog-Touren, zusätzlich zur einen Tour für unterwegs) ----------
  MT.favs = () => AP.store.get('fav', []);
  MT.isFav = (key) => MT.favs().includes(key);
  MT.toggleFav = (key) => { const f = MT.favs(); const i = f.indexOf(key); if (i >= 0) f.splice(i, 1); else f.unshift(key); AP.store.set('fav', f.slice(0, 200)); return i < 0; };
  MT.favHtml = async () => {
    const keys = MT.favs();
    if (!keys.length) return `<h3>${AP.ic('heart')} Merkliste</h3><div class="card"><p class="muted" style="margin:0">Noch nichts gemerkt. Auf einer Tour «Merken» antippen, dann erscheint sie hier.</p></div>`;
    await Promise.all(keys.map((k) => AP.data.loadFor(k).catch(() => null)));
    const list = keys.map((k) => AP.data.get(k)).filter(Boolean);
    return `<h3>${AP.ic('heart')} Merkliste <span class="muted" style="font-weight:600">(${list.length})</span></h3>
      <div class="card">${list.map((t) => `<div class="fav-row">${AP.discover.rowHtml(t)}<button class="icon-btn" data-unfav="${AP.esc(t.key)}" aria-label="${AP.esc(t.name)} aus der Merkliste entfernen">${AP.ic('close', 16)}</button></div>`).join('')}</div>`;
  };

  MT.ownHtml = () => {
    const own = AP.store.get('own', []);
    return `<h3>${AP.ic('route')} Meine Routen</h3>
      <div class="card">${own.length ? own.map((t) => AP.discover.rowHtml(t)).join('') : '<p class="muted" style="margin:0 0 8px">Noch keine eigene Route. Plane frei auf der Karte (der Weg folgt den Wanderwegen) oder lade eine GPX-Datei.</p>'}
      <div class="row" style="gap:8px;margin-top:8px"><button class="btn grow" data-plan>${AP.ic('plus', 18)} Neue Route planen</button><button class="btn grow" data-gpxin>${AP.ic('down', 18)} GPX importieren</button></div></div>`;
  };
  MT.bindOwn = (el) => {
    AP.$$('[data-tour]', el).forEach((b) => (b.onclick = () => AP.data.loadFor(b.dataset.tour).then(() => AP.tour.open(b.dataset.tour))));
    AP.$$('[data-plan]', el).forEach((b) => (b.onclick = () => AP.plan.start()));
    AP.$$('[data-gpxin]', el).forEach((b) => (b.onclick = () => AP.plan.importGpx(() => MT.render(el))));
    AP.$$('[data-unfav]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); MT.toggleFav(b.dataset.unfav); MT.render(el); }));
  };
  const lastTrackHtml = () => {
    const d = AP.store.get('trkDone', null);
    if (!d?.pts?.length) return '';
    const km = MT.trackKm(d.pts);
    return `<div class="card" id="mtDone" style="margin-top:12px"><b>${AP.ic('route', 18)} Gelaufener Track</b><p class="muted" style="margin:4px 0 8px">${AP.esc(d.name || 'Tour')} · ${km.toFixed(1)} km · ${d.pts.length} Punkte · ${AP.esc(new Date(d.start).toLocaleString('de-CH', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</p>
      <div class="row" style="gap:8px"><button class="btn primary grow" id="mtTrkGpx">${AP.ic('down', 18)} Gelaufenen Track als GPX speichern</button><button class="btn ghost" id="mtTrkDel" aria-label="Track verwerfen">${AP.ic('trash', 18)}</button></div></div>`;
  };
  const bindLastTrack = (el) => {
    const g = AP.$('#mtTrkGpx', el), d = AP.$('#mtTrkDel', el);
    if (g) g.onclick = () => { const x = AP.store.get('trkDone', null); if (x) MT.trackGpx(x); };
    if (d) d.onclick = () => { AP.store.set('trkDone', null); MT.render(el); };
  };

  // Tour aus dem Katalog oder (ohne Netz, nach einem App-Update) aus dem Offline-Paket
  MT.getTour = async (key) => {
    await AP.data.loadFor(key).catch(() => {});
    return AP.data.get(key) || (await AP.offline?.tourPack(key).catch(() => null))?.t || null;
  };
  let renderSeq = 0;
  MT.render = async (el) => {
    const my = ++renderSeq;
    const plan = MT.get();
    const t = plan ? await MT.getTour(plan.key) : null;
    const favs = await MT.favHtml();
    if (my !== renderSeq) return;
    if (AP.app.view !== 'mytour' && AP.app.view !== 'more') return;
    if (!t) {
      el.innerHTML = `<h1>Meine Touren</h1><p class="sub">Noch keine Tour für unterwegs gewählt.</p>
        <div class="row" style="gap:8px"><button class="btn primary grow" data-go="discover">${AP.ic('compass', 18)} Tour finden</button><button class="btn grow" data-plan>${AP.ic('route', 18)} Selbst planen</button></div>
        ${lastTrackHtml()}
        ${favs}
        ${MT.ownHtml()}
        ${AP.offline.listHtml()}
        <div class="card" style="margin-top:14px"><b>So geht's</b><ol class="muted" style="padding-left:18px;margin:8px 0 0;line-height:1.7">
          <li>Tour unter <b>Entdecken</b> wählen oder selbst planen</li><li>Strecke, Anreise und Wetter prüfen</li><li>«Diese Tour machen» antippen</li><li>Hier packen und losgehen</li></ol></div>
        ${AP.more.settingsHtml()}`;
      MT.bindOwn(el); bindLastTrack(el); AP.offline.bindList(el, () => MT.render(el));
      AP.more.bindSettings(el, () => MT.render(el));
      return;
    }
    const going = MT.active;
    el.innerHTML = `
      <h2 style="margin:0 0 10px">Meine Tour</h2>
      <button class="tcard" id="mtTour">
        <div class="t-title" style="padding-right:0">${AP.esc(t.name)}</div>
        <div class="t-from">${AP.esc(t.fromTo)} · ${AP.esc(AP.fmtDay(plan.date))}</div>
        <div class="t-stats num"><span>${AP.ic('clock')}${AP.fmtMin(AP.data.time(t))}</span><span>${AP.ic('ruler')}${AP.fmtKm(t.km)}</span><span>${AP.ic('up')}${AP.fmtNum(t.up)} m</span><span>${AP.ic('down')}${AP.fmtNum(t.dn)} m</span></div>
        <div class="muted" style="margin-top:8px">Antippen für Strecke, Anreise und Wetter</div>
      </button>
      <button class="btn ghost sm" id="mtDrop" style="margin-top:6px">${AP.ic('trash', 16)} Diese Tour entfernen</button>
      <div id="mtLive"></div>
      ${going ? `<label class="switch-row"><input type="checkbox" id="mtWake" ${MT.wakeOn() ? 'checked' : ''}><span><b>Display wachhalten</b><small>Bildschirm bleibt an, solange «Unterwegs» läuft</small></span></label>` : ''}
      ${going ? '' : lastTrackHtml()}
      ${going ? '' : `<h3>${AP.ic('backpack')} Packliste für diese Tour</h3><div id="mtPack"></div>`}
      ${going ? '' : favs}
      ${going ? '' : MT.ownHtml()}
      ${going ? '' : AP.offline.listHtml()}
      <div class="spacer"></div>
      ${going ? '' : AP.more.settingsHtml()}
      <div class="cta-space" aria-hidden="true"></div>
      <div class="sticky-cta"><button class="btn ${going ? 'danger' : 'primary'} block" id="mtGo">${going ? AP.ic('close', 18) + ' Unterwegs beenden' : AP.ic('walk', 18) + ' Alles gepackt? Los geht\'s'}</button></div>`;
    AP.$('#mtTour', el).onclick = () => AP.tour.open(t.key);
    AP.more.bindSettings(el, () => MT.render(el));
    const ask = (title, yes, fn) => AP.modal(`<h2 style="margin:0 0 8px">${title}</h2><p class="muted">Die Aufzeichnung deiner Spur hört dann auf.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Weiter unterwegs</button><button class="btn danger grow" id="askYes">${yes}</button></div>`, (c, close) => { AP.$('#askYes', c).onclick = () => { close(); fn(); }; });
    AP.$('#mtGo', el).onclick = () => (MT.active ? ask('Unterwegs beenden?', 'Beenden', () => MT.stop()) : MT.start(t));
    const wk = AP.$('#mtWake', el); if (wk) wk.onchange = (e) => MT.setWake(e.target.checked);
    AP.$('#mtDrop', el).onclick = () => (MT.active ? ask('Tour entfernen?', 'Entfernen', drop) : drop());
    const drop = () => { MT.save(null); MT.stop(); AP.map.clearRoute(); AP.map.setData('track', AP.map.fc([])); AP.toast('Tour entfernt'); MT.render(el); };
    if (!going) AP.pack.render(AP.$('#mtPack', el), plan);
    MT.bindOwn(el); bindLastTrack(el); AP.offline.bindList(el, () => MT.render(el));
    const coords = await AP.tour.geometry(t);
    if (my !== renderSeq) return;
    MT.coords = coords;
    // Linie neu geladen: Distanzen neu rechnen (sonst «NaN km»)
    if (MT.active && MT.t?.key === t.key) prep(MT.t);
    if (AP.app.view === 'mytour') { AP.map.showTours([]); AP.map.showRoute(coords, t); if (!going) AP.map.fit(coords); }
    if (going) MT.updateLive();
  };

  // ---------- Unterwegs ----------
  let cum = null, track = [], last = null, along = null, offWarned = false, eles = null, lastSave = 0;
  MT.trackKm = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += AP.dist(pts[i - 1], pts[i]); return s / 1000; };
  MT.wakeOn = () => AP.store.get('wake', true) !== false;
  MT.setWake = (on) => { AP.store.set('wake', !!on); if (on && MT.active) lockScreen(); else { try { MT.lock?.release(); } catch {} MT.lock = null; } };
  async function lockScreen() {
    if (!MT.wakeOn() || !MT.active || document.hidden) return;
    try { if (navigator.wakeLock && !MT.lock) { MT.lock = await navigator.wakeLock.request('screen'); MT.lock.addEventListener?.('release', () => { MT.lock = null; }); } } catch { MT.lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && MT.active) lockScreen(); });

  const drawTrack = () => AP.map.setData('track', AP.map.fc(track.length > 1 ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: track.map((p) => [p[0], p[1]]) }, properties: {} }] : []));
  const persist = (force) => {
    if (!force && Date.now() - lastSave < 10000) return;
    lastSave = Date.now();
    AP.store.set('trk', { key: MT.t?.key, name: MT.t?.name, start: MT.startAt, pts: track, along });
  };
  function prep(t) {
    const c = MT.coords || t.g;
    cum = AP.data.cum(c);
    // Höhen entlang der Route für die verbleibenden Höhenmeter
    eles = null;
    const pr = AP.tour.cur?.t?.key === t.key ? AP.tour.cur.prof : null;
    if (pr) eles = AP.tour.elevations(c, pr);
    else AP.tour.profile(c).then((p) => { if (MT.t === t) eles = AP.tour.elevations(c, p); }).catch(() => AP.offline.tourPack(t.key).then((pk) => { if (pk?.prof && MT.t === t) eles = AP.tour.elevations(c, pk.prof); }).catch(() => {}));
  }
  function onFix(p) {
    last = { ll: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, alt: p.coords.altitude, at: Date.now() };
    AP.map.setMe(last.ll);
    const prev = track[track.length - 1];
    if (!prev || AP.dist(prev, last.ll) > 4 || last.at - (prev[3] || 0) > 30000) {
      track.push([+last.ll[0].toFixed(6), +last.ll[1].toFixed(6), last.alt != null ? Math.round(last.alt) : null, last.at]);
      drawTrack(); persist(track.length <= 2);
    }
    MT.updateLive();
  }
  MT.start = (t, resume) => {
    if (!navigator.geolocation) return AP.toast('GPS nicht verfügbar');
    MT.t = t;
    if (!resume) { track = []; along = null; MT.startAt = Date.now(); AP.store.set('going', t.key); }
    prep(t);
    offWarned = false;
    MT.watch = navigator.geolocation.watchPosition(onFix, (e) => { if (e.code === 1) { AP.toast('Standort nicht freigegeben'); } else AP.toast('Kein GPS-Signal'); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    lockScreen();
    persist(true);
    drawTrack();
    AP.toast(resume ? 'Aufzeichnung läuft weiter' : 'Unterwegs-Modus aktiv');
    if (!resume) AP.app.go('mytour');
    else if (AP.app.view === 'mytour') MT.render(AP.$('#view'));
  };
  MT.stop = () => {
    const was = MT.active;
    if (MT.watch != null) navigator.geolocation.clearWatch(MT.watch);
    MT.watch = null;
    try { MT.lock?.release(); } catch {}
    MT.lock = null;
    AP.store.set('going', null);
    if (was && track.length === 1) AP.toast('Nur 1 GPS-Punkt aufgezeichnet: zu wenig für einen Track.');
    if (was && track.length > 1) AP.store.set('trkDone', { key: MT.t?.key, name: MT.t?.name, start: MT.startAt, pts: track });
    AP.store.set('trk', null);
    track = []; along = null;
    AP.map.setData('track', AP.map.fc([]));
    if (was) AP.toast('Unterwegs beendet');
    if (AP.app.view === 'mytour') MT.render(AP.$('#view'));
  };
  MT.trackGpx = (d) => AP.tour.download((d.name || 'Track') + ' gelaufen', AP.tour.gpxXml((d.name || 'Track') + ' (gelaufen)', d.pts.map((p) => [p[0], p[1]]), d.pts.map((p) => (p[2] == null ? NaN : p[2])), d.pts.map((p) => p[3])));

  // Punkt auf die Route legen. Gewählt wird die Stelle, die zum bisherigen Fortschritt passt
  // (bei Hin-und-zurück ist man am Start also bei 0 %, nicht bei 95 %).
  MT.project = (ll, c, cumArr, prevAlong) => {
    const k = 111320, cos = Math.cos((ll[1] * Math.PI) / 180);
    const X = (p) => [(p[0] - ll[0]) * k * cos, (p[1] - ll[1]) * k];
    const cands = [];
    for (let i = 1; i < c.length; i++) {
      const a = X(c[i - 1]), b = X(c[i]), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
      const u = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / L2));
      const d = Math.hypot(a[0] + u * dx, a[1] + u * dy);
      cands.push({ d, a: cumArr[i - 1] + u * (cumArr[i] - cumArr[i - 1]) });
    }
    const dmin = Math.min(...cands.map((x) => x.d));
    const near = cands.filter((x) => x.d <= dmin + 40);
    let best;
    if (prevAlong == null) best = near.reduce((p, q) => (q.a < p.a ? q : p));
    else best = near.reduce((p, q) => { const cost = (x) => x.d + Math.abs(x.a - prevAlong) * (x.a < prevAlong ? 0.6 : 0.15); return cost(q) < cost(p) ? q : p; });
    return { d: dmin, along: best.a };
  };
  // verbleibende Auf- und Abstiegsmeter (mit 4 m Hysterese)
  function leftClimb(fromAlong) {
    if (!eles || !cum) return null;
    let up = 0, dn = 0, ref = null;
    for (let i = 0; i < eles.length; i++) {
      if (cum[i] < fromAlong) continue;
      if (ref == null) { ref = eles[i]; continue; }
      const dh = eles[i] - ref;
      if (dh >= 4) { up += dh; ref = eles[i]; } else if (dh <= -4) { dn -= dh; ref = eles[i]; }
    }
    return { up, dn };
  }
  MT.updateLive = () => {
    const box = AP.$('#mtLive');
    if (!box) return;
    const t = MT.t, c = MT.coords || t?.g;
    if (cum && c && cum.length !== c.length && MT.t) prep(MT.t);
    if (!last || !c || !cum) { box.innerHTML = `<div class="card muted" style="margin-top:10px">Warte auf GPS-Signal…</div>`; return; }
    const pr = MT.project(last.ll, c, cum, along);
    // nur weiterzählen, wenn man auf der Route ist (sonst bleibt der Fortschritt stehen)
    if (pr.d <= 80) along = pr.along;
    const total = cum[cum.length - 1] || 1, done = along ?? 0, left = Math.max(0, total - done);
    const lc = leftClimb(done);
    // Gesamt und Rest aus derselben Höhenquelle rechnen, sonst passen die Verhältnisse nicht
    const lc0 = lc ? leftClimb(0) : null;
    const lkmTotal = lc0 ? total / 1000 + lc0.up / 100 + lc0.dn / 150 : t.km + t.up / 100 + t.dn / 150;
    const lkmLeft = left / 1000 + (lc ? lc.up / 100 + lc.dn / 150 : ((t.up / 100 + t.dn / 150) * left) / total);
    const minLeft = Math.min(AP.data.time(t), lkmTotal > 0 ? (lkmLeft / lkmTotal) * AP.data.time(t) : (left / total) * AP.data.time(t));
    const off = pr.d > 80;
    if (off && !offWarned) { offWarned = true; AP.haptic(200); }
    if (!off) offWarned = false;
    box.innerHTML = `
      ${off ? `<div class="notice danger off-route" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Abseits der Route</b><br>Du bist etwa ${AP.fmtNum(Math.round(pr.d / 10) * 10)} m neben der geplanten Strecke. Zurück zum Weg oder Karte prüfen.</span></div>` : ''}
      <div class="stats num" style="grid-template-columns:repeat(3,1fr)">
        <div class="stat"><b>${(left / 1000).toFixed(1)}</b><small>km bis Ziel</small></div>
        <div class="stat"><b>${AP.fmtMin(minLeft)}</b><small>noch ca.${lc ? ` · ${AP.fmtNum(lc.up)} m ↑` : ''}</small></div>
        <div class="stat"><b>${last.alt ? AP.fmtNum(last.alt) : '–'}</b><small>m Höhe (GPS)</small></div>
      </div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((done / total) * 100)}"><i style="width:${Math.round((done / total) * 100)}%"></i></div>
      <p class="muted" style="margin:6px 2px 0;font-size:12px">${done / total >= 0.98 ? '<b>Ziel erreicht.</b> ' : ''}${Math.round((done / total) * 100)} % geschafft · ${track.length} ${track.length === 1 ? 'Punkt' : 'Punkte'} aufgezeichnet</p>`;
  };

  // Nach Neuladen: laufende Aufzeichnung fortsetzen
  MT.resume = async () => {
    const key = AP.store.get('going', null), saved = AP.store.get('trk', null);
    if (!key || !saved) return;
    const t = await MT.getTour(key);
    // Tour gerade nicht ladbar (z. B. offline nach Update): Aufzeichnung NICHT verwerfen, später nochmals versuchen
    if (!t) { setTimeout(MT.resume, 20000); return; }
    track = Array.isArray(saved.pts) ? saved.pts : [];
    along = Number.isFinite(saved.along) ? saved.along : null;
    MT.startAt = saved.start || Date.now();
    MT.coords = await AP.tour.geometry(t).catch(() => t.g);
    MT.start(t, true);
  };
  if (document.readyState === 'complete') setTimeout(MT.resume, 1500); else window.addEventListener('load', () => setTimeout(MT.resume, 1500));
})();
