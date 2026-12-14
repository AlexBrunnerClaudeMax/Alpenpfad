/* Meine Tour (Schritt 4: Packliste) und Unterwegs-Modus */
(function () {
  'use strict';
  const AP = window.AP;
  const MT = (AP.mytour = {});
  MT.get = () => AP.store.get('plan', null);
  MT.save = (p) => { AP.store.set('plan', p); AP.$('#myTourDot').classList.toggle('hidden', !p); };

  MT.choose = (t, date) => {
    const old = MT.get();
    const plan = { key: t.key, date, items: AP.pack.build(t, AP.tour.cur?.wx), packed: [], at: Date.now() };
    if (old && old.key === t.key) plan.packed = old.packed || [];
    MT.save(plan);
    AP.haptic(12);
    AP.app.go('mytour');
  };


  MT.ownHtml = () => {
    const own = AP.store.get('own', []);
    return `<h3>${AP.ic('route')} Meine Routen</h3>
      <div class="card">${own.length ? own.map((t) => AP.discover.rowHtml(t)).join('') : '<p class="muted" style="margin:0 0 8px">Noch keine eigene Route. Plane frei auf der Karte, der Weg folgt den Wanderwegen.</p>'}
      ${own.length ? `<button class="btn block" data-plan style="margin-top:8px">${AP.ic('plus', 18)} Neue Route planen</button>` : ''}</div>`;
  };
  MT.bindOwn = (el) => {
    AP.$$('[data-tour]', el).forEach((b) => (b.onclick = () => AP.tour.open(b.dataset.tour)));
    AP.$$('[data-plan]', el).forEach((b) => (b.onclick = () => AP.plan.start()));
  };
  MT.render = async (el) => {
    const plan = MT.get();
    if (plan) await AP.data.loadFor(plan.key);
    const t = plan && AP.data.get(plan.key);
    if (!t) {
      el.innerHTML = `<h1>Meine Touren</h1><p class="sub">Noch keine Tour für unterwegs gewählt.</p>
        <div class="row" style="gap:8px"><button class="btn primary grow" data-go="discover">${AP.ic('compass', 18)} Tour finden</button><button class="btn grow" data-plan>${AP.ic('route', 18)} Selbst planen</button></div>
        ${MT.ownHtml()}
        <div class="card" style="margin-top:14px"><b>So geht's</b><ol class="muted" style="padding-left:18px;margin:8px 0 0;line-height:1.7">
          <li>Tour unter <b>Entdecken</b> wählen oder selbst planen</li><li>Strecke, Anreise und Wetter prüfen</li><li>«Diese Tour machen» antippen</li><li>Hier packen und losgehen</li></ol></div>
        ${AP.more.settingsHtml()}`;
      MT.bindOwn(el);
      AP.more.bindSettings(el, () => MT.render(el));
      return;
    }
    const going = !!MT.watch;
    el.innerHTML = `
      <h2 style="margin:0 0 10px">Meine Tour</h2>
      <button class="tcard" id="mtTour">
        <div class="t-title" style="padding-right:0">${AP.esc(t.name)}</div>
        <div class="t-from">${AP.esc(t.fromTo)} · ${AP.esc(AP.fmtDay(plan.date))}</div>
        <div class="t-stats num"><span>${AP.ic('clock')}${AP.fmtMin(AP.data.time(t))}</span><span>${AP.ic('ruler')}${AP.fmtKm(t.km)}</span><span>${AP.ic('up')}${AP.fmtNum(t.up)} m</span><span>${AP.ic('down')}${AP.fmtNum(t.dn)} m</span></div>
        <div class="muted" style="margin-top:8px">Antippen für Strecke, Anreise und Wetter</div>
      </button>
      <div id="mtLive"></div>
      ${going ? '' : `<h3>${AP.ic('backpack')} Packliste für diese Tour</h3><div id="mtPack"></div>`}
      ${going ? '' : MT.ownHtml()}
      <div class="spacer"></div>
      <button class="btn ghost block" id="mtDrop">${AP.ic('trash', 18)} Tour entfernen</button>
      ${going ? '' : AP.more.settingsHtml()}
      <div class="sticky-cta"><button class="btn ${going ? 'danger' : 'primary'} block" id="mtGo">${going ? AP.ic('close', 18) + ' Unterwegs beenden' : AP.ic('walk', 18) + ' Alles gepackt? Los geht\'s'}</button></div>`;
    AP.$('#mtTour', el).onclick = () => AP.tour.open(t.key);
    AP.more.bindSettings(el, () => MT.render(el));
    AP.$('#mtGo', el).onclick = () => (MT.watch ? MT.stop() : MT.start(t));
    AP.$('#mtDrop', el).onclick = () => { MT.stop(); MT.save(null); AP.store.set('plan', null); AP.$('#myTourDot').classList.add('hidden'); AP.map.clearRoute(); MT.render(el); };
    if (!going) AP.pack.render(AP.$('#mtPack', el), plan);
    MT.bindOwn(el);
    const coords = await AP.tour.geometry(t);
    MT.coords = coords;
    if (AP.app.view === 'mytour') { AP.map.showTours([]); AP.map.showRoute(coords, t); AP.map.fit(coords); }
    if (going) MT.updateLive();
  };

  // ---------- Unterwegs ----------
  let cum = null, track = [], last = null;
  MT.start = (t) => {
    if (!navigator.geolocation) return AP.toast('GPS nicht verfügbar');
    const c = MT.coords || t.g;
    cum = [0];
    for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + AP.dist(c[i - 1], c[i]));
    track = [];
    MT.t = t;
    MT.watch = navigator.geolocation.watchPosition((p) => {
      last = { ll: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, alt: p.coords.altitude, at: Date.now() };
      AP.map.setMe(last.ll);
      track.push(last.ll);
      AP.map.setData('track', AP.map.fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: track }, properties: {} }]));
      MT.updateLive();
    }, () => AP.toast('Kein GPS-Signal'), { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    try { navigator.wakeLock?.request('screen').then((l) => (MT.lock = l)).catch(() => {}); } catch {}
    AP.toast('Unterwegs-Modus aktiv');
    AP.app.go('mytour');
  };
  MT.stop = () => {
    if (MT.watch != null) navigator.geolocation.clearWatch(MT.watch);
    MT.watch = null;
    try { MT.lock?.release(); } catch {}
    if (AP.app.view === 'mytour') MT.render(AP.$('#view'));
  };
  MT.updateLive = () => {
    const box = AP.$('#mtLive');
    if (!box) return;
    const t = MT.t, c = MT.coords || t?.g;
    if (!last || !c) { box.innerHTML = `<div class="card muted" style="margin-top:10px">Warte auf GPS-Signal…</div>`; return; }
    let bi = 0, bd = Infinity;
    c.forEach((p, i) => { const d = AP.dist(last.ll, p); if (d < bd) { bd = d; bi = i; } });
    const total = cum[cum.length - 1], done = cum[bi], left = total - done;
    const minLeft = (left / total) * t.min;
    const off = bd > 120;
    box.innerHTML = `
      ${off ? `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span>Du bist etwa ${AP.fmtNum(bd)} m neben der Route.</span></div>` : ''}
      <div class="stats num" style="grid-template-columns:repeat(3,1fr)">
        <div class="stat"><b>${(left / 1000).toFixed(1)}</b><small>km bis Ziel</small></div>
        <div class="stat"><b>${AP.fmtMin(minLeft)}</b><small>noch ca.</small></div>
        <div class="stat"><b>${last.alt ? AP.fmtNum(last.alt) : '–'}</b><small>m Höhe (GPS)</small></div>
      </div>
      <div class="progress"><i style="width:${Math.round((done / total) * 100)}%"></i></div>`;
  };
})();
