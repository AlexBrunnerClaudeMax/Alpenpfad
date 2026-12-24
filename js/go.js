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
    // Läuft gerade eine andere Tour, nicht still deren Aufzeichnung verlieren
    if (MT.active && MT.t?.key !== t.key) {
      return AP.modal(`<h2 style="margin:0 0 8px">Du bist noch unterwegs</h2><p class="muted">Die Aufzeichnung von «${AP.esc(MT.t?.name || 'deiner Tour')}» läuft. Für eine neue Tour wird sie beendet, der gelaufene Track bleibt unter «Meine».</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Weiter unterwegs</button><button class="btn primary grow" id="chYes">Beenden und wählen</button></div>`, (c, close) => { AP.$('#chYes', c).onclick = () => { close(); MT.stop(); MT.choose(t, date); }; });
    }
    const plan = { key: t.key, date, items: AP.pack.build({ ...t, date: date ? new Date(date + 'T12:00') : undefined }, AP.tour.cur?.wx), packed: [], at: Date.now() };
    // Gleiche Tour nochmals gewählt (z. B. anderer Tag): eigene Gegenstände und Häkchen nach Namen behalten, nicht nach Position
    if (old && old.key === t.key) {
      const had = new Set((old.packed || []).map((i) => old.items?.[i]?.name).filter(Boolean));
      plan.items.push(...(old.items || []).filter((it) => it.own));
      plan.packed = plan.items.map((it, i) => (had.has(it.name) ? i : -1)).filter((i) => i >= 0);
    }
    if (t.trip?.date === date) plan.trip = t.trip;
    if (AP.tour.cur?.t === t && AP.tour.cur.way?.mode === 'auto' && AP.tour.cur.plan) plan.carAt = AP.fmtTime(AP.tour.cur.plan.leave);
    MT.save(plan);
    AP.haptic(12);
    AP.app.go('mytour');
    if (old && old.key !== t.key) {
      const nm = AP.data.get(old.key)?.name;
      setTimeout(() => AP.toast(`${nm ? `«${nm}»` : 'Die vorherige Tour'} ersetzt. Antippen holt sie zurück.`, 6000, () => { MT.save(old); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); }), 700);
    }
  };
  // Verbindungen von der Tour-Seite übernehmen (sie kommen oft erst nach dem Wählen an)
  MT.tripFrom = (t, date) => {
    const p = MT.get();
    if (!p || p.key !== t.key || p.date !== date || t.trip?.date !== date) return;
    p.trip = t.trip; AP.store.set('plan', p);
    if (AP.app.view === 'mytour') { if (MT.active) MT.updateLive(); else drawTrip(AP.$('#view'), t, p); }
  };

  // ---------- Merkliste (mehrere Katalog-Touren, zusätzlich zur einen Tour für unterwegs) ----------
  MT.favs = () => AP.store.get('fav', []);
  MT.isFav = (key) => MT.favs().includes(key);
  MT.toggleFav = (key) => { const f = MT.favs(); const i = f.indexOf(key); if (i >= 0) f.splice(i, 1); else f.unshift(key); AP.store.set('fav', f.slice(0, 200)); return i < 0; };
  MT.favHtml = async () => {
    const keys = MT.favs();
    if (!keys.length) return `<h3 id="mtFavH">${AP.ic('heart')} Merkliste</h3><div class="card"><p class="muted" style="margin:0">Noch nichts gemerkt. Auf einer Tour «Merken» antippen, dann erscheint sie hier.</p></div>`;
    await Promise.all(keys.map((k) => AP.data.loadFor(k).catch(() => null)));
    const list = keys.map((k) => AP.data.get(k)).filter(Boolean);
    return `<h3 id="mtFavH">${AP.ic('heart')} Merkliste <span class="muted" style="font-weight:600">(${list.length})</span></h3>${AP.where.has(AP.trip.get().iso) ? `<p class="muted fav-day">Rechts steht der schönste Tag der nächsten Woche für jede Tour.</p>` : ''}
      <div class="card">${list.map((t) => `<div class="fav-row">${AP.discover.rowHtml(t, AP.trip.bestFor(t))}<button class="icon-btn" data-unfav="${AP.esc(t.key)}" aria-label="${AP.esc(t.name)} aus der Merkliste entfernen">${AP.ic('close', 16)}</button></div>`).join('')}</div>`;
  };

  MT.ownHtml = () => {
    const own = AP.store.get('own', []);
    return `<h3 id="mtOwnH">${AP.ic('route')} Meine Routen</h3>
      <div class="card">${own.length ? own.map((t) => AP.discover.rowHtml(t)).join('') : '<p class="muted" style="margin:0 0 8px">Noch keine eigene Route. Plane frei auf der Karte (der Weg folgt den Wanderwegen) oder lade eine GPX-Datei.</p>'}
      <div class="row" style="gap:8px;margin-top:8px"><button class="btn grow" data-plan>${AP.ic('plus', 18)} Neue Route planen</button><button class="btn grow" data-gpxin>${AP.ic('dl', 18)} GPX importieren</button></div></div>`;
  };
  MT.bindOwn = (el) => {
    AP.$$('[data-tour]', el).forEach((b) => (b.onclick = () => AP.data.loadFor(b.dataset.tour).then(() => AP.tour.open(b.dataset.tour))));
    AP.$$('[data-plan]', el).forEach((b) => (b.onclick = () => AP.plan.start()));
    AP.$$('[data-gpxin]', el).forEach((b) => (b.onclick = () => AP.plan.importGpx(() => MT.render(el))));
    AP.$$('[data-unfav]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const k = b.dataset.unfav, at = MT.favs().indexOf(k); MT.toggleFav(k); MT.render(el);
      AP.toast('Aus der Merkliste genommen. Antippen holt die Tour zurück.', 6000, () => { const f = MT.favs(); if (f.includes(k)) return; f.splice(Math.max(0, at), 0, k); AP.store.set('fav', f); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); }); }));
  };
  const lastTrackHtml = () => {
    const d = AP.store.get('trkDone', null);
    if (!d?.pts?.length) return '';
    const km = MT.trackKm(d.pts), min = Math.round(((d.pts[d.pts.length - 1][3] || 0) - (d.pts[0][3] || 0)) / 60e3);
    return `<div class="card" id="mtDone" style="margin-top:12px"><b>${AP.ic('route', 18)} Gelaufener Track</b><p class="muted" style="margin:4px 0 8px">${AP.esc(d.name || 'Tour')} · ${km.toFixed(1)} km${min > 0 ? ` · ${AP.fmtMin(min)} unterwegs` : ''} · ${AP.esc(new Date(d.start).toLocaleString('de-CH', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</p>
      <div class="row" style="gap:8px"><button class="btn primary grow" id="mtTrkGpx">${AP.ic('dl', 18)} Gelaufenen Track als GPX speichern</button><button class="btn ghost" id="mtTrkDel" aria-label="Track verwerfen">${AP.ic('trash', 18)}</button></div></div>`;
  };
  const bindLastTrack = (el) => {
    const g = AP.$('#mtTrkGpx', el), d = AP.$('#mtTrkDel', el);
    if (g) g.onclick = () => { const x = AP.store.get('trkDone', null); if (x) MT.trackGpx(x); };
    if (d) d.onclick = () => { const x = AP.store.get('trkDone', null); AP.store.set('trkDone', null); MT.render(el); AP.toast('Track verworfen. Antippen holt ihn zurück.', 7000, () => { AP.store.set('trkDone', x); if (AP.app.view === 'mytour') MT.render(el); }); };
  };

  // Tour aus dem Katalog oder (ohne Netz, nach einem App-Update) aus dem Offline-Paket
  MT.getTour = async (key) => {
    await AP.data.loadFor(key).catch(() => {});
    return AP.data.get(key) || (await AP.offline?.tourPack(key).catch(() => null))?.t || null;
  };
  // Sprungleiste: die Seite wird mit Packliste und Merkliste lang
  const jumpHtml = (pack) => {
    const n = (k) => { const l = AP.store.get(k, []).length; return l ? ` ${l}` : ''; };
    return `<div class="chips mt-jump" role="navigation" aria-label="Zu Abschnitt springen">${[pack ? ['mtPackH', 'Packliste', ''] : null, ['mtFavH', 'Merkliste', n('fav')], ['mtOwnH', 'Routen', n('own')], ['offH', 'Offline', n('offIdx')], ['setH', 'Einstellungen', '']].filter(Boolean).map(([id, l, c]) => `<button type="button" class="chip sm" data-jump="${id}">${l}<span class="num muted">${c}</span></button>`).join('')}</div>`;
  };
  const bindJump = (el) => AP.$$('[data-jump]', el).forEach((b) => (b.onclick = () => {
    if (!AP.wide() && AP.panel.get() !== 'full') AP.panel.set('full');
    const fold = b.dataset.jump === 'setH' && AP.$('#mtSet', el); if (fold) fold.open = true;
    setTimeout(() => (fold || AP.$('#' + b.dataset.jump, el))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }));

  // ---------- 3.64: Vor dem Start: Hin- und Rückfahrt, Karte offline, jemandem Bescheid geben ----------
  const row = (ic, title, sub, btn = '') => `<div class="mt-r"><span class="mt-ri">${AP.ic(ic, 18)}</span><div class="grow"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${btn}</div>`;
  // Kalendereintrag mit Abfahrt, Umkehrzeit und Link zur Tour
  const toCal = (t, plan) => AP.tour.download(t.name, AP.dayplan.ics(t, MT.day(t, plan), plan.date), 'ics', 'text/calendar').catch(() => AP.toast('Der Kalendereintrag liess sich nicht erstellen'));
  const isToday = (d) => d === AP.isoDate(new Date());
  const direct = (c) => (c.tr ? `${c.tr}× umsteigen` : 'direkt');
  const backAfter = (tr, at) => (tr?.back || []).find((c) => new Date(c.dep) >= at) || null;
  const endOf = (t, tr) => new Date(new Date(tr.out.arr).getTime() + ((tr.wIn || 0) + AP.data.time(t) * 1.2) * 60e3);
  const stopOf = (t, tr) => new Date(endOf(t, tr).getTime() + (tr.wOut || 0) * 60e3);
  // Tagesplan aus der gespeicherten Verbindung oder der Autofahrt (gleiche Rechnung wie auf der Tour-Seite)
  MT.day = (t, plan) => {
    const o = AP.home(); if (!t || !plan?.date) return null;
    if (AP.tour.travelMode() === 'auto') return o ? AP.dayplan.byCar(t, o, plan.date, plan.carAt || null, AP.cost.road(o.ll, t.s)?.min || AP.discover.estCar(o, t)) : null;
    return plan.trip?.date === plan.date && (!o || plan.trip.home === o.name) ? AP.dayplan.fromTrip(t, plan.trip) : null;
  };
  const drawBar = (el, t, plan) => {
    const b = AP.$('#mtBar', el), x = b && MT.day(t, plan); if (!b) return;
    const l = x && AP.dayplan.light(x);
    b.innerHTML = x ? `${AP.dayplan.bar(x)}<p class="dp-foot ${l.l === 'g' ? '' : l.l}">${AP.ic(l.l === 'r' ? 'alert' : 'clock', 17)}<span>${l.l === 'r' ? '<b>Du kämst erst im Dunkeln an.</b> Fahr früher los oder wähle einen anderen Tag.' : `${x.turn && x.top ? `Spätestens um <b class="num">${AP.fmtTime(x.turn)}</b> umkehren. ` : ''}Sonnenuntergang um ${AP.fmtTime(x.set)}, am Ziel ${l.x.replace(/^nur/, 'nur noch')}.`}</span></p>` : '';
  };
  function drawTrip(el, t, plan, state) {
    drawBar(el, t, plan);
    const box = AP.$('#mtTrip', el); if (!box) return;
    const o = AP.home(), mode = AP.tour.travelMode();
    const see = '<button type="button" class="btn sm" data-r="tour">Ansehen</button>';
    if (mode === 'auto' && o) {
      box.innerHTML = row('car', `Hin: ca. ${AP.fmtMin(AP.discover.estCar(o, t))} Fahrt`, `ab ${AP.esc(o.name)}, geschätzt${AP.tour.carFree(t.s) ? ' · autofreier Ort, siehe Tour' : ''}`, `<a class="btn sm" href="https://www.google.com/maps/dir/?api=1&origin=${o.ll[1]},${o.ll[0]}&destination=${t.s[1]},${t.s[0]}&travelmode=driving" target="_blank" rel="noopener">Navigation</a>`);
      return;
    }
    const tr = plan.trip?.date === plan.date && (!o || plan.trip.home === o.name) ? plan.trip : null;
    if (tr) {
      const gone = new Date(tr.out.dep) < new Date(), b = backAfter(tr, stopOf(t, tr)), last = tr.last;
      box.innerHTML = (gone ? '' : row('train', `Hin: ${AP.fmtTime(tr.out.dep)} ab ${AP.esc(tr.out.from || tr.home)}`, `an ${AP.fmtTime(tr.out.arr)} ${AP.esc(tr.out.to || '')} · ${direct(tr.out)}`, `<a class="btn sm" href="${AP.transit.sbbLink({ id: tr.homeId, name: tr.home }, { id: tr.ssId, name: tr.out.to }, plan.date, AP.fmtTime(tr.out.dep))}" target="_blank" rel="noopener">Billett</a>`))
        + (b ? row('train', `Zurück: z. B. ${AP.fmtTime(b.dep)} ab ${AP.esc(b.from || '')}`, last ? `Letzte Verbindung des Tages: <b class="num">${AP.fmtTime(last.dep)}</b>` : direct(b), gone ? see : '')
          : row('alert', last ? `Letzte Verbindung zurück: ${AP.fmtTime(last.dep)}` : 'Rückfahrt am selben Tag nicht gefunden', 'Früher starten oder eine Übernachtung einplanen.', see));
    } else if (!o) box.innerHTML = row('train', 'Anreise', 'Wähle in Entdecken deinen Startort, dann siehst du hier die Verbindung.');
    else if (!mode) box.innerHTML = row('train', 'Anreise noch offen', 'Mit ÖV oder Auto? In der Tour wählen.', see);
    else if (state === 'load') box.innerHTML = row('train', 'Verbindungen werden gesucht …', `ab ${AP.esc(o.name)}`);
    else box.innerHTML = row('train', 'Verbindung', navigator.onLine === false ? 'Ohne Internet gerade nicht abrufbar.' : 'Gerade nicht gefunden.', '<button type="button" class="btn sm" data-r="again">Nochmals</button>');
    const a = AP.$('[data-r="again"]', box); if (a) a.onclick = () => loadTrip(el, t, plan);
    const s = AP.$('[data-r="tour"]', box); if (s) s.onclick = () => AP.$('#mtTour', el)?.click();
  }
  async function loadTrip(el, t, plan) {
    const o = AP.home();
    if (!o || AP.tour.travelMode() !== 'oev' || !plan.date || plan.date < AP.isoDate(new Date())) return drawTrip(el, t, plan);
    if (plan.trip?.date === plan.date && plan.trip.home === o.name && Date.now() - plan.trip.at < 12 * 3600e3) return drawTrip(el, t, plan);
    drawTrip(el, t, plan, 'load');
    if (navigator.onLine !== false) {
      const now = new Date();
      await AP.tour.stops(t).catch(() => {});
      if (t.ss && t.es) await AP.tour.trip(t, o, plan.date, plan.trip?.date === plan.date && !isToday(plan.date) ? AP.fmtTime(plan.trip.out.dep) : AP.dayplan.leave(t, plan.date, AP.discover.estOev(o, t))).catch(() => {});
      const p = MT.get();
      if (t.trip?.date === plan.date && p?.key === t.key && p.date === plan.date) { p.trip = plan.trip = t.trip; AP.store.set('plan', p); }
    }
    if (MT.get()?.key === t.key) drawTrip(AP.$('#view'), t, plan);
  }
  async function drawOff(el, t, plan) {
    const box = AP.$('#mtOffRow', el); if (!box) return;
    if (!AP.offline.supported()) { box.innerHTML = ''; return; }
    const e = await AP.offline.tourState(t);
    box.innerHTML = e ? row('check', 'Karte offline gespeichert', `Stand ${new Date(e.at).toLocaleDateString('de-CH')}, ${AP.fmtTime(e.at)} Uhr`, '<button type="button" class="btn sm" data-r="off">Erneuern</button>')
      : row('dl', 'Karte offline speichern', 'In den Bergen fehlt oft das Netz.', '<button type="button" class="btn sm" data-r="off">Speichern</button>');
    AP.$('[data-r="off"]', box).onclick = async (ev) => { ev.currentTarget.disabled = true; await AP.offline.saveTour(t, AP.$('#mtOffBox', el), plan.date >= AP.isoDate(new Date()) ? plan.date : undefined); drawOff(el, t, plan); };
  }
  // Text zum Weitergeben: Tour, Tag, ungefähre Zeiten (nur, was bekannt ist)
  MT.tellText = (t, plan) => {
    const day = new Date((plan.date || AP.isoDate(new Date())) + 'T12:00').toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long' });
    const x = MT.day(t, plan), T = AP.fmtTime;
    // Zwei Stunden Reserve nach der geplanten Rückkehr, auf die Viertelstunde gerundet
    const alarm = x && new Date(Math.ceil(((x.home || x.end).getTime() + 2 * 36e5) / 9e5) * 9e5);
    return `Ich mache am ${day} die Tour «${t.name}»${t.fromTo ? ` (${t.fromTo})` : ''}: ${AP.fmtKm(t.km)}, ${AP.fmtMin(AP.data.time(t))} Gehzeit.${x ? ` Start etwa ${T(x.start)}, am Ziel etwa ${T(x.end)}${x.home ? `, zurück${AP.home() ? ` in ${AP.home().name}` : ''} etwa ${T(x.home)}` : ''}. Hörst du bis ${T(alarm)} nichts von mir und erreichst mich nicht, dann ruf die Rega (1414) oder 112 an.` : ' Falls ich mich bis am Abend nicht melde, ruf mich bitte an.'}`;
  };
  const tell = async (t, plan) => {
    const text = MT.tellText(t, plan), url = AP.appUrl() + '#tour=' + encodeURIComponent(t.key) + (plan.date ? '&d=' + plan.date : '');
    const own = /^own/.test(String(t.key)); // eigene Routen liegen nur auf diesem Gerät, ein Link dazu ginge ins Leere
    if (navigator.share) { try { await navigator.share(own ? { text } : { text, url }); } catch {} return; }
    try { await navigator.clipboard.writeText(own ? text : text + '\n' + url); AP.toast('Text kopiert. In eine Nachricht einfügen.', 4000); } catch { AP.toast(text, 9000); }
  };

  // Anderer Tag im Plan: das Wetter in der Merkliste zieht mit
  AP.on('trip', async () => { const h = AP.$('#mtFavs'); if (!h || !AP.$$('[data-unfav]', h).length) return; h.innerHTML = await MT.favHtml(); MT.bindOwn(h); });

  let renderSeq = 0;
  // Geplante Tour als Linie: bleibt beim Wechsel zur Karte oder zum Wetter liegen
  MT.line = () => { const k = MT.get()?.key, t = k && AP.data.get(k), c = MT.coords?.length > 1 ? MT.coords : t?.g; return t && MT._lineKey === k && c?.length > 1 ? { t, coords: c } : null; };
  MT.render = async (el) => {
    const my = ++renderSeq;
    const plan = MT.get();
    const t = plan ? await MT.getTour(plan.key) : null;
    if (MT.favs().length && navigator.onLine !== false) await Promise.race([AP.where.load().catch(() => {}), new Promise((r) => setTimeout(r, 1200))]);
    const favs = await MT.favHtml();
    if (my !== renderSeq) return;
    if (AP.app.view !== 'mytour' && AP.app.view !== 'more') return;
    if (!t) {
      el.innerHTML = `<h1>Meine Touren</h1><p class="sub">Noch keine Tour gewählt. Das ist dein Plan:</p>
        <div id="mtPlan"></div>
        <div class="row" style="gap:8px;margin-top:10px"><button class="btn grow" data-plan>${AP.ic('route', 18)} Route selbst zeichnen</button></div>
        ${jumpHtml()}
        ${lastTrackHtml()}
        <div id="mtFavs">${favs}</div>
        ${MT.ownHtml()}
        ${AP.offline.listHtml()}
        ${AP.more.settingsHtml()}`;
      AP.trip.card(AP.$('#mtPlan', el));
      MT.bindOwn(el); bindLastTrack(el); bindJump(el); AP.offline.bindList(el, () => MT.render(el));
      AP.more.bindSettings(el, () => MT.render(el));
      return;
    }
    const going = MT.active;
    // Heute schon gelaufen: zuerst der Track, das Vorbereiten ist vorbei
    const dn = AP.store.get('trkDone', null), did = !going && dn?.key === plan.key && dn.pts?.length > 1 && isToday(AP.isoDate(new Date(dn.start)));
    el.innerHTML = `
      <div class="row mt-head"><h2 class="grow">${going ? 'Unterwegs' : 'Meine Tour'}</h2>${going ? '' : `<button type="button" class="btn ghost sm" id="mtDrop" aria-label="Diese Tour entfernen">${AP.ic('trash', 16)} Entfernen</button>`}</div>
      ${going ? '' : jumpHtml(true)}
      ${going ? '<div id="mtLive"></div>' : ''}
      <button class="tcard" id="mtTour"${going ? ' style="margin-top:12px"' : ''}>
        <div class="t-title" style="padding-right:0">${AP.esc(t.name)}</div>
        <div class="t-from">${AP.esc(t.fromTo)} · ${AP.esc(AP.fmtDay(plan.date))}</div>
        <div class="t-stats num"><span>${AP.ic('clock')}${AP.fmtMin(AP.data.time(t))}</span><span>${AP.ic('ruler')}${AP.fmtKm(t.km)}</span><span>${AP.ic('up')}${AP.fmtNum(t.up)} m</span><span>${AP.ic('down')}${AP.fmtNum(t.dn)} m</span></div>
        <div id="mtWx"></div>
        <div class="muted" style="margin-top:8px">Antippen für Strecke, Anreise und Wetter</div>
      </button>
      ${going || did || (plan.date && plan.date < AP.isoDate(new Date())) ? '' : '<div class="card mt-bar" id="mtBar"></div>'}
      ${going ? '' : '<div id="mtBetter"></div>'}
      ${!going && plan.date && plan.date < AP.isoDate(new Date()) ? `<div class="notice warn" style="margin-top:8px">${AP.ic('clock')}<span>Der geplante Tag (${AP.esc(AP.fmtDay(plan.date))}) ist vorbei. <button type="button" class="linkbtn" id="mtToday">Auf heute setzen</button> oder in der Tour einen neuen Tag wählen.</span></div>` : ''}
      ${did ? lastTrackHtml() : ''}
      ${going || did || (plan.date && plan.date < AP.isoDate(new Date())) ? '' : `<h3>${AP.ic('flag')} Vor dem Start</h3>
      <div class="card mt-ready"><div id="mtTrip"></div><div id="mtOffRow"></div><div id="mtOffBox"></div>${row('share', 'Jemandem Bescheid geben', 'Tour, Rückkehr und wann man sich Sorgen machen soll', '<button type="button" class="btn sm" id="mtTell">Teilen</button>')}${row('clock', 'In den Kalender', 'Mit Abfahrt und Umkehrzeit', '<button type="button" class="btn sm" id="mtCal">Eintragen</button>')}</div>`}
      ${going ? `<label class="switch-row"><input type="checkbox" id="mtWake" ${MT.wakeOn() ? 'checked' : ''}><span><b>Display wachhalten</b><small>Bildschirm bleibt an, solange «Unterwegs» läuft</small></span></label>` : ''}
      ${going || did ? '' : lastTrackHtml()}
      ${going ? '' : `<h3 id="mtPackH">${AP.ic('backpack')} Packliste für diese Tour</h3><div id="mtPack"></div>`}
      ${going ? '' : `<div id="mtFavs">${favs}</div>`}
      ${going ? '' : MT.ownHtml()}
      ${going ? '' : AP.offline.listHtml()}
      ${going ? '' : `<details class="mt-fold" id="mtSet"><summary>${AP.ic('sliders', 18)}<span class="grow">Einstellungen und Hilfe</span>${AP.ic('next', 16)}</summary>${AP.more.settingsHtml()}</details>`}
      <div class="cta-space" aria-hidden="true"></div>
      <div class="sticky-cta"><button class="btn ${going ? 'danger' : 'primary'} block" id="mtGo">${going ? AP.ic('close', 18) + ' Unterwegs beenden' : AP.ic('walk', 18) + (did ? ' Nochmals starten' : ' Alles gepackt? Los geht\'s')}</button></div>`;
    AP.$('#mtTour', el).onclick = () => { const i = Math.round((new Date(plan.date + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5); if (i >= 0 && i < 10) AP.discover.setDay(i); AP.tour.open(t.key); };
    // Schlechtes Wetter am geplanten Tag, aber bald ein guter: Verschieben anbieten
    const bb = AP.$('#mtBetter', el);
    if (bb && plan.date >= AP.isoDate(new Date())) AP.where.load().then(() => { if (!bb.isConnected) return; bb.innerHTML = AP.trip.betterHtml(t, plan.date); const b = AP.$('[data-better]', bb); if (b) b.onclick = () => { const was = { ...plan }; plan.date = b.dataset.better; MT.save(plan); AP.discover.setDay(+b.dataset.bi); MT.render(el); AP.toast(`Verschoben auf ${AP.fmtDay(plan.date)}. Antippen macht es rückgängig.`, 6000, () => { MT.save(was); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); }); }; }).catch(() => {});
    const td = AP.$('#mtToday', el); if (td) td.onclick = () => { plan.date = AP.isoDate(new Date()); MT.save(plan); MT.render(el); };
    if (AP.$('#mtTrip', el)) { loadTrip(el, t, plan); drawOff(el, t, plan); AP.$('#mtTell', el).onclick = () => tell(t, MT.get() || plan); AP.$('#mtCal', el).onclick = () => toCal(t, MT.get() || plan); }
    bindJump(el); if (!going) AP.more.bindSettings(el, () => MT.render(el));
    if (plan.date && plan.date >= AP.isoDate(new Date())) AP.weather.range(AP.discover.highPoint(t), t.max, 10).then((r) => {
      const w = r.find((x) => x.date === plan.date), b = AP.$('#mtWx', el);
      if (b && w && w.code != null) b.innerHTML = `<div class="mt-wx">${AP.wxIcon(w.code, 'wxi sm')}<b class="num">${Math.round(w.tmax)}°</b><span class="muted">Regen ${Math.round(w.pp ?? 0)} % · Böen ${Math.round(w.gust ?? 0)} km/h am höchsten Punkt</span><i class="td-dot ${w.risk}"></i></div>`;
    }).catch(() => {});
    const ask = (title, yes, fn) => AP.modal(`<h2 style="margin:0 0 8px">${title}</h2><p class="muted">Die Aufzeichnung deiner Spur hört dann auf.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Weiter unterwegs</button><button class="btn danger grow" id="askYes">${yes}</button></div>`, (c, close) => { AP.$('#askYes', c).onclick = () => { close(); fn(); }; });
    AP.$('#mtGo', el).onclick = () => (MT.active ? ask('Unterwegs beenden?', 'Beenden', () => MT.stop()) : begin());
    // Für einen anderen Tag geplant: kurz nachfragen, sonst stimmen Tag, Wetter und Rückfahrt nicht
    const begin = () => {
      const td0 = AP.isoDate(new Date());
      if (!plan.date || plan.date === td0) return MT.start(t);
      AP.modal(`<h2 style="margin:0 0 8px">Heute schon starten?</h2><p class="muted">Geplant ist die Tour für ${AP.esc(new Date(plan.date + 'T12:00').toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long' }))}. Beim Start stelle ich sie auf heute um.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Noch nicht</button><button class="btn primary grow" id="stYes">Heute starten</button></div>`, (c, close) => { AP.$('#stYes', c).onclick = () => { close(); plan.date = td0; MT.save(plan); MT.start(t); }; });
    };
    const wk = AP.$('#mtWake', el); if (wk) wk.onchange = (e) => MT.setWake(e.target.checked);
    const dr = AP.$('#mtDrop', el); if (dr) dr.onclick = () => (MT.active ? ask('Tour entfernen?', 'Entfernen', drop) : drop());
    const drop = () => { MT.save(null); MT.stop(); AP.map.clearRoute(); AP.map.setData('track', AP.map.fc([])); MT.render(el); AP.toast('Tour entfernt. Antippen holt sie zurück.', 6000, () => { if (!MT.get()) { MT.save(plan); if (AP.app.view === 'mytour') MT.render(el); } }); };
    if (!going) AP.pack.render(AP.$('#mtPack', el), plan);
    MT.bindOwn(el); bindLastTrack(el); AP.offline.bindList(el, () => MT.render(el));
    const coords = await AP.tour.geometry(t);
    if (my !== renderSeq) return;
    MT.coords = coords; MT._lineKey = t.key;
    // Linie neu geladen: Distanzen neu rechnen (sonst «NaN km»)
    if (MT.active && MT.t?.key === t.key) prep(MT.t);
    if (AP.app.view === 'mytour') { AP.map.showTours([]); AP.map.showRoute(coords, t); if (!going) AP.map.fit(coords); }
    if (going) MT.updateLive();
  };

  // ---------- 3.59: Plugins der Android-App (Capacitor) ----------
  // BackgroundGeolocation: GPS über einen Vordergrund-Dienst mit Benachrichtigung, läuft auch bei
  // gesperrtem Bildschirm weiter. KeepAwake: «Bildschirm anlassen» (die Wake-Lock-API gibt es in der WebView nicht).
  // Im Browser bleibt alles wie bisher (navigator.geolocation, Wake Lock).
  const plug = (name) => { try { const C = window.Capacitor; if (!AP.isNative || !C?.registerPlugin) return null; if (C.isPluginAvailable && !C.isPluginAvailable(name)) return null; return C.registerPlugin(name); } catch { return null; } };
  MT.bgGeo = () => (MT._bg !== undefined ? MT._bg : (MT._bg = plug('BackgroundGeolocation')));
  MT.keepAwake = () => (MT._ka !== undefined ? MT._ka : (MT._ka = plug('KeepAwake')));

  // ---------- Unterwegs ----------
  let gpsMsg = 0, cum = null, track = [], last = null, along = null, offWarned = false, eles = null, lastSave = 0;
  let gpsErr = '', tick = null, wantFollow = false, backTry = 0, lateWarned = false, turnWarned = false;
  MT.trackKm = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += AP.dist(pts[i - 1], pts[i]); return s / 1000; };
  MT.wakeOn = () => AP.store.get('wake', true) !== false;
  const releaseWake = () => { try { MT.lock?.release(); } catch {} MT.lock = null; try { MT.keepAwake()?.allowSleep(); } catch {} };
  MT.setWake = (on) => { AP.store.set('wake', !!on); if (on && MT.active) lockScreen(); else releaseWake(); };
  async function lockScreen() {
    if (!MT.wakeOn() || !MT.active || document.hidden) return;
    const ka = MT.keepAwake();
    if (ka) { try { await ka.keepAwake(); return; } catch {} }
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
  const BAD_ACC = 80; // schlechter als ±80 m: zeigen, aber nicht aufzeichnen und nicht als «abseits» werten
  function onFix(p) {
    last = { ll: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, alt: p.coords.altitude, at: Date.now() };
    gpsErr = '';
    AP.map.setMe(last.ll);
    // Beim Losgehen folgt die Karte dir, sobald du in der Nähe der Route bist (von zu Hause aus bleibt die Route im Bild)
    if (wantFollow && last.acc <= BAD_ACC && MT.t && AP.app.view === 'mytour') {
      const c = MT.coords || MT.t.g;
      if (c && c.reduce((m, q) => Math.min(m, AP.dist(q, last.ll)), Infinity) < 1500) {
        wantFollow = false;
        if (AP.map.follow || !AP.map.watch()) return MT.updateLive();
        AP.map.setFollow('follow');
        AP.map.gl?.flyTo({ center: last.ll, zoom: Math.max(AP.map.gl.getZoom(), 15), padding: AP.map.padding(), duration: 1200 });
      }
    }
    const prev = track[track.length - 1];
    if (last.acc <= BAD_ACC && (!prev || AP.dist(prev, last.ll) > 4 || last.at - (prev[3] || 0) > 30000)) {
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
    offWarned = false; lateWarned = false; turnWarned = false; gpsErr = ''; backTry = 0; wantFollow = !resume || AP.app.view === 'mytour';
    // Restzeit, Ankunft und Rückfahrt laufen weiter, auch wenn du Pause machst und kein neuer Punkt kommt
    clearInterval(tick); tick = setInterval(() => { if (!document.hidden && AP.app.view === 'mytour') MT.updateLive(); }, 30e3);
    const webWatch = () => navigator.geolocation.watchPosition(onFix, (e) => {
      if (e.code === 1) { gpsErr = 'denied'; MT.updateLive(); return; }
      // im Funkloch oder Tunnel nicht alle 30 s dieselbe Meldung
      if (Date.now() - gpsMsg > 180000 && (!last || Date.now() - last.at > 60000)) { gpsMsg = Date.now(); AP.toast('Gerade kein GPS-Signal. Ich versuche es weiter.'); }
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    const bg = MT.bgGeo();
    if (bg) {
      // 3.59: Vordergrund-Dienst, Android beendet die Aufzeichnung so nicht bei gesperrtem Bildschirm
      const w = (MT.watch = { bg: null });
      bg.addWatcher({ backgroundTitle: 'All in Alps zeichnet deine Tour auf', backgroundMessage: 'Antippen öffnet die App. Beenden unter «Meine».', requestPermissions: true, stale: false, distanceFilter: 5 }, (loc, err) => {
        if (err) {
          if (err.code === 'NOT_AUTHORIZED') { gpsErr = 'denied'; MT.updateLive(); AP.toast('Standort nicht freigegeben: in den Einstellungen «Genauer Standort» erlauben', 9000, () => { try { bg.openSettings(); } catch {} }); }
          return;
        }
        if (loc && MT.watch === w) onFix({ coords: { longitude: loc.longitude, latitude: loc.latitude, accuracy: loc.accuracy, altitude: loc.altitude } });
      }).then((id) => { if (MT.watch === w) w.bg = id; else bg.removeWatcher({ id }).catch(() => {}); })
        .catch(() => { if (MT.watch === w) MT.watch = webWatch(); });
      if (!AP.store.get('bgHint', false)) { AP.store.set('bgHint', true); setTimeout(() => AP.toast('Tipp: In den Android-Einstellungen bei All in Alps «Akku: nicht eingeschränkt» wählen, damit die Aufzeichnung nie stoppt.', 10000), 2500); }
    } else MT.watch = webWatch();
    lockScreen();
    persist(true);
    drawTrack();
    AP.toast(resume ? 'Aufzeichnung läuft weiter' : 'Unterwegs-Modus aktiv');
    if (!resume) AP.app.go('mytour');
    else if (AP.app.view === 'mytour') MT.render(AP.$('#view'));
  };
  MT.stop = (silent) => {
    const was = MT.active;
    clearInterval(tick); tick = null; wantFollow = false;
    if (was && AP.map.follow) AP.map.setFollow(null);
    if (MT.watch != null && typeof MT.watch === 'object') { const id = MT.watch.bg; if (id) MT.bgGeo()?.removeWatcher({ id }).catch(() => {}); }
    else if (MT.watch != null) navigator.geolocation.clearWatch(MT.watch);
    MT.watch = null;
    releaseWake();
    AP.store.set('going', null);
    const few = was && track.length === 1;
    if (few && !silent) AP.toast('Unterwegs beendet. Nur 1 GPS-Punkt aufgezeichnet: zu wenig für einen Track.', 4500);
    if (was && track.length > 1) AP.store.set('trkDone', { key: MT.t?.key, name: MT.t?.name, start: MT.startAt, pts: track });
    AP.store.set('trk', null);
    track = []; along = null;
    AP.map.setData('track', AP.map.fc([]));
    if (was && !silent && !few) AP.toast('Unterwegs beendet');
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
  // Höhe auf der Route aus dem Höhenprofil: genauer als die GPS-Höhe (auf Android liegt sie rund 50 m daneben)
  const eleAt = (a) => {
    if (!eles || !cum || eles.length !== cum.length) return null;
    for (let i = 1; i < cum.length; i++) if (cum[i] >= a) { const f = (a - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]), h = eles[i - 1] + (eles[i] - eles[i - 1]) * f; return Number.isFinite(h) ? h : null; }
    return eles[eles.length - 1];
  };
  // Rückfahrt passend zur Ankunft: gespeicherte Verbindungen, mit Netz alle 10 Minuten nachgeführt
  function backLive(eta, done) {
    const plan = MT.get(), tr = plan?.trip;
    if (!tr || plan.key !== MT.t?.key || !isToday(tr.date) || AP.tour.travelMode() === 'auto') return '';
    const at = new Date(eta.getTime() + (tr.wOut || 0) * 60e3), n = backAfter(tr, at), l = tr.last;
    if (navigator.onLine !== false && tr.esId && Date.now() - backTry > 600e3) {
      // beim Start gleich die Abfahrten der nächsten Stunden holen, damit sie im Funkloch schon da sind
      const from = backTry ? at : new Date(), n0 = backTry ? 4 : 14;
      backTry = Date.now();
      AP.transit.connections(tr.esId, tr.homeId, { date: AP.isoDate(from), time: AP.fmtTime(from), limit: n0 }).then((r) => {
        const p = MT.get(); if (!p?.trip || p.key !== plan.key) return;
        const have = new Set(p.trip.back.map((c) => c.dep));
        p.trip.back = p.trip.back.concat(r.filter((c) => isToday(String(c.dep).slice(0, 10)) && !have.has(c.dep)).map((c) => ({ dep: c.dep, arr: c.arr, from: c.from, to: c.to, tr: c.transfers || 0 }))).sort((a, b) => (a.dep < b.dep ? -1 : 1));
        AP.store.set('plan', p); MT.updateLive();
      }).catch(() => {});
    }
    if (l && at > new Date(l.dep)) {
      if (!lateWarned && new Date(l.dep) > new Date()) { lateWarned = true; AP.haptic(200); }
      return `<div class="notice danger" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Die letzte Verbindung zurück fährt um ${AP.fmtTime(l.dep)}</b> ab ${AP.esc(l.from || '')}. Du bist erst etwa um ${AP.fmtTime(at)} dort. Abkürzen, umkehren oder eine Übernachtung suchen.</span></div>`;
    }
    if (!n) return '';
    const tight = l && new Date(l.dep) - at < 45 * 60e3;
    return `<div class="card mt-ready mt-back">${row('train', `${done ? 'Nächste Rückfahrt' : 'Rückfahrt'} ${AP.fmtTime(n.dep)} ab ${AP.esc(n.from || '')}`, `an ${AP.fmtTime(n.arr)} ${AP.esc(tr.home)} · ${direct(n)}${l ? ` · letzte <b class="num${tight ? ' mt-tight' : ''}">${AP.fmtTime(l.dep)}</b>` : ''}`)}</div>`;
  }
  MT.retryGps = () => { const t = MT.t; if (!t || !MT.active) return; if (typeof MT.watch === 'number') navigator.geolocation.clearWatch(MT.watch); else if (MT.watch?.bg) MT.bgGeo()?.removeWatcher({ id: MT.watch.bg }).catch(() => {}); MT.watch = null; MT.start(t, true); };
  MT.updateLive = () => {
    const box = AP.$('#mtLive');
    if (!box) return;
    if (gpsErr === 'denied') {
      box.innerHTML = `<div class="notice danger" role="alert" style="margin-top:10px">${AP.ic('gps')}<span><b>Der Standort ist nicht freigegeben.</b> Erlaube ihn in den Einstellungen (${AP.isNative ? 'Android: Apps, All in Alps, Berechtigungen, Standort' : 'Schloss-Symbol neben der Adresse, Standort'}). Ohne Standort kann ich deinen Weg nicht aufzeichnen.<br><button type="button" class="btn sm" id="mtGps" style="margin-top:8px">Nochmals versuchen</button></span></div>`;
      AP.$('#mtGps', box).onclick = MT.retryGps;
      return;
    }
    const t = MT.t, c = MT.coords || t?.g;
    if (cum && c && cum.length !== c.length && MT.t) prep(MT.t);
    if (!last || !c || !cum) { box.innerHTML = `<div class="card muted" style="margin-top:10px">${AP.ic('gps', 18)} Warte auf GPS-Signal …${Date.now() - (MT.startAt || 0) > 25e3 ? ' Draussen mit freier Sicht zum Himmel geht es schneller.' : ''}</div>`; return; }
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
    const rough = last.acc > BAD_ACC;
    // Noch nicht am Start (zu Hause, im Zug, vom Parkplatz her): kein Alarm, sondern der Weg zum Start
    const before = along == null && pr.d > 80;
    const off = pr.d > 80 && !before && !rough;
    const toStart = before ? AP.dist(last.ll, c[0]) : 0;
    // Ankunftszeit und Dunkelheit
    const eta = new Date(Date.now() + minLeft * 60e3), dark = AP.discover.sunsetHour(eta), etaH = eta.getHours() + eta.getMinutes() / 60;
    const late = !before && done / total < 0.98 && (etaH > dark || eta.toDateString() !== new Date().toDateString());
    const h = !before && pr.d <= 80 ? eleAt(done) : null, finished = done / total >= 0.98;
    // Umkehren: nur bei Touren, die wieder zum Start führen, und solange man noch nicht oben war
    const sh = AP.dayplan.topShare(t), lastB = MT.get()?.trip, l0 = lastB && isToday(lastB.date) && AP.tour.travelMode() !== 'auto' && lastB.last ? new Date(lastB.last.dep).getTime() - ((lastB.wOut || 0) + 10) * 6e4 : Infinity;
    const minUp = sh ? minLeft - AP.data.time(t) * (1 - sh) : 0, turnAt = sh && AP.tour.endsAtStart(t) && minUp > 2 ? new Date(Math.min(AP.dayplan.sun(new Date()).set - 30 * 6e4, l0) - AP.dayplan.walk(t) * (1 - sh) * 6e4) : null;
    const topEta = turnAt && new Date(Date.now() + minUp * 6e4), turn = turnAt && !before && !off ? (Date.now() > +turnAt ? 'now' : topEta > turnAt ? 'soon' : 'ok') : '';
    if (turn === 'now' && !turnWarned) { turnWarned = true; AP.haptic(200); }
    if (off && !offWarned) { offWarned = true; AP.haptic(200); }
    if (!off) offWarned = false;
    box.innerHTML = `
      ${off ? `<div class="notice danger off-route" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Abseits der Route</b><br>Du bist etwa ${AP.fmtNum(Math.round(pr.d / 10) * 10)} m neben der geplanten Strecke. Zurück zum Weg oder Karte prüfen.</span></div>` : ''}
      ${rough ? `<div class="notice warn" style="margin-top:10px">${AP.ic('gps')}<span><b>GPS gerade ungenau</b> (etwa ${AP.fmtNum(Math.round(last.acc / 10) * 10)} m). Freie Sicht zum Himmel hilft.</span></div>` : ''}
      ${before ? `<div class="notice info" style="margin-top:10px">${AP.ic('flag')}<span><b>Noch ${toStart >= 1000 ? (toStart / 1000).toFixed(toStart < 10000 ? 1 : 0) + ' km' : AP.fmtNum(Math.round(toStart / 10) * 10) + ' m'} Luftlinie bis zum Start.</b> Sobald du auf der Route bist, zähle ich mit. <a href="https://www.google.com/maps/dir/?api=1&destination=${c[0][1]},${c[0][0]}" target="_blank" rel="noopener">Weg zum Start</a></span></div>` : ''}
      ${turn === 'now' ? `<div class="notice danger" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Jetzt umkehren.</b> Um ${AP.fmtTime(turnAt)} war die letzte gute Zeit dafür. Bis ganz nach oben brauchst du noch etwa ${AP.fmtMin(minUp)}.</span></div>` : turn === 'soon' ? `<div class="notice warn" style="margin-top:10px">${AP.ic('clock')}<span><b>Es wird knapp bis oben.</b> Kehr spätestens um ${AP.fmtTime(turnAt)} um, auch wenn du noch nicht oben bist.</span></div>` : ''}
      ${late && !turn.match(/now|soon/) ? `<div class="notice warn" style="margin-top:10px">${AP.ic('clock')}<span><b>Du kommst etwa um ${AP.fmtTime(eta)} an, dann ist es dunkel.</b> Stirnlampe bereithalten oder abkürzen.</span></div>` : ''}
      ${backLive(finished ? new Date() : eta, finished)}
      <div class="stats num" style="grid-template-columns:repeat(${lc ? 4 : 3},1fr)">
        <div class="stat"><b>${(left / 1000).toFixed(1)}</b><small>km bis Ziel</small></div>
        <div class="stat"><b>${AP.fmtMin(minLeft)}</b><small>${before ? 'Gehzeit' : 'noch'} ca.</small></div>
        ${lc ? `<div class="stat"><b>${AP.fmtNum(lc.up)}</b><small>m Aufstieg</small></div>` : ''}
        <div class="stat"><b>${h != null ? AP.fmtNum(h) : last.alt ? AP.fmtNum(last.alt) : '–'}</b><small>${h != null ? 'm Höhe' : 'm (GPS)'}</small></div>
      </div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((done / total) * 100)}"><i style="width:${Math.round((done / total) * 100)}%"></i></div>
      <p class="muted" style="margin:6px 2px 0;font-size:12px">${finished ? '<b>Ziel erreicht.</b> ' : ''}${Math.round((done / total) * 100)} % geschafft${before || finished ? '' : ` · Ankunft ca. ${AP.fmtTime(eta)}${turn === 'ok' ? ` · umkehren bis ${AP.fmtTime(turnAt)}` : ''}`} · ${track.length} ${track.length === 1 ? 'Punkt' : 'Punkte'} aufgezeichnet${Date.now() - last.at > 180e3 ? ` · Standort von ${AP.fmtTime(last.at)}` : ''}</p>`;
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
