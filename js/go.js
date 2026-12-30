/* Meine: gewählte Tour mit Packliste, Merkliste, eigene Routen und Unterwegs-Modus
   (Aufzeichnung bleibt bei Neuladen erhalten, Fortschritt gerichtet entlang der Route, Display wachhalten) */
(function () {
  'use strict';
  const AP = window.AP;
  const MT = (AP.mytour = {});
  MT.get = () => AP.store.get('plan', null);
  MT.save = (p) => { AP.store.set('plan', p); MT.dot(); };
  // Womit man zu dieser Tour fährt: Beim Wählen gemerkt, sonst gilt die letzte Wahl
  MT.mode = (p = MT.get()) => (p?.mode && AP.discover?.mode?.() === 'any' ? p.mode : AP.tour.usual());
  MT.modeFrom = (t, date, v) => { const p = MT.get(); if (p?.key === t.key && p.date === date && p.mode !== v) { p.mode = v; AP.store.set('plan', p); } };
  // Ist der Tag vorbei und die Tour gelaufen, ist sie erledigt: «Meine» zeigt dann den Track und Platz für die nächste
  MT.over = (p) => { const d = AP.store.get('trkDone', null); return !!p?.date && !MT.active && p.date < AP.isoDate(new Date()) && d?.key === p.key && d.pts?.length > 1 && AP.isoDate(new Date(d.start)) >= p.date; };
  MT.next = () => { const p = MT.get(); return p && !MT.over(p) ? p : null; };
  MT.dot = () => AP.$('#myTourDot').classList.toggle('hidden', !MT.next());
  Object.defineProperty(MT, 'active', { get: () => MT.watch != null });

  MT.choose = (t, date) => {
    const old = MT.get();
    // Läuft gerade eine andere Tour, nicht still deren Aufzeichnung verlieren
    if (MT.active && MT.t?.key !== t.key) {
      return AP.modal(`<h2 style="margin:0 0 8px">Du bist noch unterwegs</h2><p class="muted">Die Aufzeichnung von «${AP.esc(MT.t?.name || 'deiner Tour')}» läuft. Für eine neue Tour wird sie beendet, deine Spur bleibt unter «Meine» gespeichert.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Weiter unterwegs</button><button class="btn primary grow" id="chYes">Beenden und wählen</button></div>`, (c, close) => { AP.$('#chYes', c).onclick = () => { close(); MT.stop(); MT.choose(t, date); }; });
    }
    const plan = { key: t.key, name: t.name, date, items: AP.pack.build({ ...t, date: date ? new Date(date + 'T12:00') : undefined }, AP.tour.cur?.wx), packed: [], at: Date.now() };
    // Gleiche Tour nochmals gewählt (z. B. anderer Tag): eigene Gegenstände und Häkchen nach Namen behalten, nicht nach Position
    if (old && old.key === t.key) {
      const had = new Set((old.packed || []).map((i) => old.items?.[i]?.name).filter(Boolean));
      plan.items.push(...(old.items || []).filter((it) => it.own));
      plan.packed = plan.items.map((it, i) => (had.has(it.name) ? i : -1)).filter((i) => i >= 0);
    }
    if (t.trip?.date === date) plan.trip = t.trip;
    if (AP.tour.cur?.t === t && AP.tour.cur.date === date) plan.mode = AP.tour.travelMode();
    if (AP.tour.cur?.t === t && AP.tour.cur.way?.mode === 'auto' && AP.tour.cur.plan) plan.carAt = AP.fmtTime(AP.tour.cur.plan.leave);
    MT.save(plan);
    AP.haptic(12);
    AP.app.go('mytour');
    if (old && old.key !== t.key) {
      const nm = AP.data.get(old.key)?.name;
      setTimeout(() => AP.toast(`${nm ? `«${nm}»` : 'Die vorherige Tour'} ersetzt. Antippen holt sie zurück.`, 6000, () => { MT.save(old); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); }), 700);
    }
  };
  // Am Tag selber: Der Plan bleibt, wenn man schon unterwegs ist. Frischer Standort beim Start heisst, die Anreise ist vorbei
  const near = (ll, m) => { const me = AP.map.me; return !!(ll && me?.ll && Date.now() - me.t < 15 * 60e3 && AP.dist(me.ll, ll) < m); };
  MT.atStart = (t, date) => date === AP.isoDate(new Date()) && (near(t.s, 1200) || near(t.ss?.ll, 600));
  // p = gewählte Tour. Bis eine Stunde nach der geplanten Zeit am Start gilt man als unterwegs, ausser der Standort sagt «noch zu Hause»
  MT.onWay = (t, p) => {
    if (!p || p.key !== t.key || p.date !== AP.isoDate(new Date())) return false;
    if (MT.active || MT.atStart(t, p.date)) return true;
    const o = AP.home(), tr = p.trip?.date === p.date && (!o || p.trip.home === o.name) ? p.trip : null, car = MT.mode() === 'auto';
    const x = car ? o && p.carAt && AP.dayplan.byCar(t, o, p.date, p.carAt, AP.discover.estCar(o, t)) : tr && { leave: new Date(tr.out.dep), start: +new Date(tr.out.arr) + (tr.wIn || 0) * 60e3 };
    return !!x && x.leave <= Date.now() && Date.now() < +x.start + 60 * 60e3 && !near(o?.ll, 800);
  };
  // Schon gewählte Abfahrt für «Meine»: Die Tour-Seite nimmt sie auch, statt eine neue vorzuschlagen
  MT.kept = (t, date) => {
    const p = MT.get(), o = AP.home(); if (p?.key !== t.key || p.date !== date) return {};
    const dep = p.trip?.date === date && (!o || p.trip.home === o.name) ? p.trip.out.dep : null;
    return { dep: dep && (new Date(dep) > new Date() || MT.onWay(t, p)) ? dep : null, car: p.carAt || null };
  };
  MT.carFrom = (t, date, time) => { const p = MT.get(); if (time && p?.key === t.key && p.date === date) { p.carAt = time; AP.store.set('plan', p); } };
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
    if (!keys.length) return '<p class="muted" style="margin:0">Noch nichts gemerkt. Tippe bei einer Tour auf «Merken», dann findest du sie hier wieder.</p>';
    await Promise.all(keys.map((k) => AP.data.loadFor(k).catch(() => null)));
    const list = keys.map((k) => AP.data.get(k)).filter(Boolean), miss = keys.filter((k) => !AP.data.get(k)), off = miss.filter(AP.data.unloaded).length, gone = miss.length - off;
    const bar = (n, txt, attr, btn) => (n ? `<div class="late-bar soft" role="status"><span>${n === 1 ? 'Eine gemerkte Tour' : `${n} gemerkte Touren`} ${txt}</span><button type="button" ${attr}>${btn}</button></div>` : '');
    return `${bar(off, `${off === 1 ? 'ist' : 'sind'} gerade nicht erreichbar.`, 'data-favagain', 'Nochmals')}${bar(gone, 'gibt es nicht mehr.', 'data-favgone', 'Entfernen')}${AP.where.has(AP.trip.get().iso) ? `<p class="muted fav-day">Rechts steht für jede Tour der beste Tag der nächsten Woche.</p>` : ''}
      <div>${list.map((t) => `<div class="fav-row">${AP.discover.rowHtml(t, AP.trip.bestFor(t))}<button class="icon-btn" data-unfav="${AP.esc(t.key)}" aria-label="${AP.esc(t.name)} aus der Merkliste entfernen">${AP.ic('close', 16)}</button></div>`).join('')}</div>`;
  };

  MT.ownHtml = () => {
    const own = AP.data.own();
    return `${own.length ? own.map((t) => AP.discover.rowHtml(t)).join('') : '<p class="muted" style="margin:0 0 8px">Tippe Punkte auf der Karte an, der Weg folgt den Wanderwegen. Oder lade eine Route als GPX-Datei.</p>'}
      <div class="row" style="gap:8px;margin-top:8px"><button class="btn grow" data-plan>${AP.ic('plus', 18)} Neue Route</button><button class="btn grow" data-gpxin>${AP.ic('dl', 18)} GPX laden</button></div>`;
  };
  MT.bindOwn = (el) => {
    AP.$$('[data-tour]', el).forEach((b) => (b.onclick = () => AP.data.loadFor(b.dataset.tour).then(() => AP.tour.open(b.dataset.tour))));
    AP.$$('[data-plan]', el).forEach((b) => (b.onclick = () => AP.plan.start()));
    AP.$$('[data-gpxin]', el).forEach((b) => (b.onclick = () => AP.plan.importGpx(() => MT.render(el))));
    AP.$$('[data-favagain]', el).forEach((b) => (b.onclick = () => { b.disabled = true; AP.netReset(); MT.render(AP.$('#view')); }));
    AP.$$('[data-favgone]', el).forEach((b) => (b.onclick = () => { AP.store.set('fav', MT.favs().filter((k) => AP.data.get(k) || AP.data.unloaded(k))); MT.render(AP.$('#view')); }));
    AP.$$('[data-unfav]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const k = b.dataset.unfav, at = MT.favs().indexOf(k); MT.toggleFav(k); MT.render(el);
      AP.toast('Aus der Merkliste genommen. Antippen holt die Tour zurück.', 6000, () => { const f = MT.favs(); if (f.includes(k)) return; f.splice(Math.max(0, at), 0, k); AP.store.set('fav', f); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); }); }));
  };
  const lastTrackHtml = () => {
    const d = AP.store.get('trkDone', null);
    if (!d?.pts?.length) return '';
    const km = MT.trackKm(d.pts), at = d.pts[0][3] || d.start, min = Math.round(((d.pts[d.pts.length - 1][3] || 0) - (d.pts[0][3] || 0)) / 60e3);
    return `<div class="card" id="mtDone" style="margin-top:12px"><b class="mt-dh">${AP.ic('route', 18)} Zuletzt gelaufen</b><p class="muted" style="margin:4px 0 8px">${AP.esc(d.name || 'Tour')} · ${km.toFixed(1)} km${min > 0 ? ` · ${AP.fmtMin(min)} unterwegs` : ''} · ${AP.esc(new Date(at).toLocaleString('de-CH', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</p>
      <div class="row" style="gap:8px"><button class="btn grow" id="mtTrkGpx">${AP.ic('dl', 18)} Als GPX speichern</button><button class="btn ghost" id="mtTrkDel" aria-label="Spur löschen">${AP.ic('trash', 18)}</button></div></div>`;
  };
  const bindLastTrack = (el) => {
    const g = AP.$('#mtTrkGpx', el), d = AP.$('#mtTrkDel', el);
    if (g) g.onclick = () => { const x = AP.store.get('trkDone', null); if (x) MT.trackGpx(x); };
    if (d) d.onclick = () => { const x = AP.store.get('trkDone', null); AP.store.set('trkDone', null); MT.render(el); AP.toast('Spur gelöscht. Antippen holt sie zurück.', 7000, () => { AP.store.set('trkDone', x); if (AP.app.view === 'mytour') MT.render(el); }); };
  };

  // Tour aus dem Katalog oder (ohne Netz, nach einem App-Update) aus dem Offline-Paket
  MT.getTour = async (key) => {
    await AP.data.loadFor(key).catch(() => {});
    return AP.data.get(key) || (await AP.offline?.tourPack(key).catch(() => null))?.t || null;
  };
  // ---------- Abschnitte zum Aufklappen ----------
  // Die Seite zeigt zuerst die gewählte Tour, alles andere ist eine Zeile. Was man öffnet, bleibt offen, auch wenn neu gezeichnet wird.
  const folds = {};
  const fold = (id, ic, title, sub, body, open = false) => `<details class="fold" id="${id}" ${folds[id] ?? open ? 'open' : ''}><summary>${AP.ic(ic, 19)}<span class="grow"><b>${title}</b><small>${sub}</small></span><i class="ws-ch">${AP.ic('next', 16)}</i></summary>${body}</details>`;
  const bindFolds = (el) => AP.$$('.fold', el).forEach((d) => (d.ontoggle = () => { folds[d.id] = d.open; }));
  const nTxt = (n, one, many) => `${AP.fmtNum(n)} ${n === 1 ? one : many}`;
  // Merkliste, eigene Routen, Offline-Pakete, Einstellungen und Hilfe. Visuelle Schnell-Kacheln oben + aufklappbare Details
  const restHtml = (favs, first) => {
    const f = MT.favs().length, own = AP.store.get('own', []).length;
    return `<div class="me-grid" role="group" aria-label="Schnellzugriff">
        <button type="button" class="me-tile" data-me-open="mtFavF"><span class="me-ic">${AP.ic('heart', 20)}</span><b>Merkliste</b><small>${f ? nTxt(f, 'Tour', 'Touren') : 'Leer'}</small></button>
        <button type="button" class="me-tile" data-me-open="mtOwnF"><span class="me-ic">${AP.ic('route', 20)}</span><b>Eigene</b><small>${own ? nTxt(own, 'Route', 'Routen') : 'Zeichnen'}</small></button>
        <button type="button" class="me-tile" data-me-open="mtOffF"><span class="me-ic">${AP.ic('dl', 20)}</span><b>Offline</b><small>Karten</small></button>
        <button type="button" class="me-tile" data-me-open="mtSet"><span class="me-ic">${AP.ic('sliders', 20)}</span><b>Einstellungen</b><small>Start &amp; App</small></button>
      </div>`
      + fold('mtFavF', 'heart', 'Merkliste', f ? nTxt(f, 'Tour', 'Touren') : 'Noch nichts gemerkt', `<div id="mtFavs">${favs}</div>`, first && f > 0)
      + fold('mtOwnF', 'route', 'Eigene Routen', own ? nTxt(own, 'Route', 'Routen') : 'Selber zeichnen oder GPX laden', MT.ownHtml(), first && own > 0 && !f)
      + fold('mtOffF', 'dl', 'Offline gespeichert', AP.offline.sumTxt(), AP.offline.listHtml())
      + fold('mtSet', 'sliders', 'Einstellungen', 'Startort, Können, App aufs Handy', AP.more.settingsHtml())
      + `<button type="button" class="fold fold-btn" id="mHelp">${AP.ic('info', 19)}<span class="grow"><b>Hilfe</b><small>Fragen und Antworten, kurze Einführung</small></span>${AP.ic('next', 16)}</button>`;
  };
  const bindMeGrid = (el) => AP.$$('[data-me-open]', el).forEach((b) => (b.onclick = () => {
    AP.haptic(5);
    const d = AP.$('#' + b.dataset.meOpen, el);
    if (!d) return;
    d.open = true;
    folds[d.id] = true;
    d.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  // ---------- 3.64: Vor dem Start: Hin- und Rückfahrt, Karte offline, jemandem Bescheid geben ----------
  const row = (ic, title, sub, btn = '') => `<div class="mt-r"><span class="mt-ri">${AP.ic(ic, 18)}</span><div class="grow"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${btn}</div>`;
  // Kalendereintrag mit Abfahrt, Umkehrzeit und Link zur Tour
  const toCal = (t, plan) => AP.tour.download(t.name, AP.dayplan.ics(t, MT.day(t, plan), plan.date), 'ics', 'text/calendar').catch(() => AP.toast('Der Kalendereintrag liess sich nicht erstellen'));
  const isToday = (d) => d === AP.isoDate(new Date());
  const direct = (c) => (c.tr ? `${c.tr}× umsteigen` : 'direkt');
  const backAfter = (tr, at) => (tr?.back || []).find((c) => new Date(c.dep) >= at) || null;
  const endOf = (t, tr) => new Date(new Date(tr.out.arr).getTime() + ((tr.wIn || 0) + AP.data.time(t) * 1.2) * 60e3);
  const stopOf = (t, tr) => new Date(endOf(t, tr).getTime() + ((tr.wOut || 0) + AP.dayplan.GAP) * 60e3);
  const overnight = (t, date) => AP.dayplan.foot(t, MT.mode() === 'auto', date).over;
  // Tagesplan aus der gespeicherten Verbindung oder der Autofahrt (gleiche Rechnung wie auf der Tour-Seite)
  MT.day = (t, plan) => {
    const o = AP.home(); if (!t || !plan?.date) return null;
    // Schon am Start: ab jetzt rechnen, ohne Anreise. Wer früh dran ist, startet zur geplanten Zeit
    if (MT.atStart(t, plan.date)) {
      const tr = plan.trip?.date === plan.date ? plan.trip : null, set = tr ? +new Date(tr.out.arr) + (tr.wIn || 0) * 60e3 : 0, late = Date.now() - set;
      return AP.dayplan.fromHere(t, plan.date, new Date(late < 0 && late > -30 * 60e3 ? set : Date.now()), tr);
    }
    if (overnight(t, plan.date)) return null;
    if (MT.mode() === 'auto') return o ? AP.dayplan.byCar(t, o, plan.date, plan.carAt || null, AP.discover.estCar(o, t)) : null;
    return plan.trip?.date === plan.date && (!o || plan.trip.home === o.name) ? AP.dayplan.fromTrip(t, plan.trip) : null;
  };
  const drawBar = (el, t, plan) => {
    const b = AP.$('#mtBar', el), x = b && MT.day(t, plan); if (!b) return;
    const l = x && AP.dayplan.light(x);
    // Das Urteil in der Karte rechnet mit dem gleichen Plan
    if (x && plan.date >= AP.isoDate(new Date())) { AP.check.set(t, plan.date, { plan: x, noOv: false }); MT._fit?.(); }
    b.innerHTML = x ? `${AP.dayplan.bar(x)}<p class="dp-foot ${l.l === 'g' ? '' : l.l}">${AP.ic(l.l === 'r' ? 'alert' : 'clock', 17)}<span>${l.l === 'r' ? `${AP.dayplan.dark(x)} Fahr früher los oder wähle einen anderen Tag.` : `${x.turn && x.top ? `Spätestens um <b class="num">${AP.fmtTime(x.turn)}</b> umkehren. ` : ''}Sonnenuntergang um ${AP.fmtTime(x.set)}, am Ziel ${l.x.replace(/^nur/, 'nur noch')}.`}</span></p>` : AP.tour.nightRow(t, plan.date);
  };
  function drawTrip(el, t, plan, state) {
    drawBar(el, t, plan);
    const box = AP.$('#mtTrip', el); if (!box) return;
    const o = AP.home(), mode = MT.mode();
    const see = '<button type="button" class="btn sm" data-r="tour">Ansehen</button>';
    if (mode === 'auto' && MT.atStart(t, plan.date)) { box.innerHTML = ''; return; }
    if (overnight(t, plan.date) && !MT.atStart(t, plan.date)) { box.innerHTML = row('train', 'Hin und zurück an zwei Tagen', 'Die Verbindungen für jeden Tag einzeln ansehen.', see); AP.$('[data-r="tour"]', box).onclick = () => AP.$('#mtTour', el)?.click(); return; }
    if (mode === 'auto' && o) {
      box.innerHTML = row('car', `Hin: ca. ${AP.fmtMin(AP.discover.estCar(o, t))} Fahrt`, `ab ${AP.esc(o.name)}, geschätzt${AP.tour.carFree(t.s) ? ' · autofreier Ort, siehe Tour' : ''}`, `<a class="btn sm" href="https://www.google.com/maps/dir/?api=1&origin=${o.ll[1]},${o.ll[0]}&destination=${AP.data.door(t)[1]},${AP.data.door(t)[0]}&travelmode=driving" target="_blank" rel="noopener">Navigation</a>`)
        // Endet die Tour woanders, steht die passende Verbindung zurück zum Auto auf der Tour-Seite
        + (!AP.tour.endsAtStart(t) && t.es?.name ? row('train', 'Mit ÖV zurück zum Auto', `Die Tour endet in ${AP.esc(t.es.name)}`, see) : '');
      const b = AP.$('[data-r="tour"]', box); if (b) b.onclick = () => AP.$('#mtTour', el)?.click();
      return;
    }
    const tr = plan.trip?.date === plan.date && (!o || plan.trip.home === o.name) ? plan.trip : null;
    if (tr) {
      const here = MT.atStart(t, plan.date), x = here && MT.day(t, plan), gone = here || new Date(tr.out.dep) < new Date(), miss = !here && gone && new Date(tr.out.arr) > new Date(), last = tr.last;
      const b = here ? tr.back?.find((c) => +new Date(c.dep) === +x?.backDep) || null : backAfter(tr, stopOf(t, tr));
      // Früher am Start als geplant: Die gespeicherten Rückfahrten beginnen erst später, also die früheren nachladen
      if (here && x) moreBack(plan, x.end, (p) => { plan.trip = p.trip; if (AP.$('#mtTrip', el) === box) drawTrip(el, t, plan); });
      box.innerHTML = (miss ? row('train', `Abgefahren um ${AP.fmtTime(tr.out.dep)} ab ${AP.esc(tr.out.from || tr.home)}`, `an ${AP.fmtTime(tr.out.arr)} ${AP.esc(tr.out.to || '')}. Verpasst? Dann such die nächste.`, '<button type="button" class="btn sm" data-r="next">Nächste</button>') : gone ? '' : row('train', `Hin: ${AP.fmtTime(tr.out.dep)} ab ${AP.esc(tr.out.from || tr.home)}`, `an ${AP.fmtTime(tr.out.arr)} ${AP.esc(tr.out.to || '')} · ${direct(tr.out)}${tr.was ? `<br><b>Geplant war ${AP.fmtTime(tr.was)}</b>` : ''}`, `<a class="btn sm" href="${AP.transit.sbbLink({ id: tr.homeId, name: tr.home }, { id: tr.ssId, name: tr.out.to }, plan.date, AP.fmtTime(tr.out.dep))}" target="_blank" rel="noopener">Billett</a>`))
        + (b ? row('train', `Zurück: z. B. ${AP.fmtTime(b.dep)} ab ${AP.esc(b.from || '')}`, last ? `Letzte Verbindung des Tages: <b class="num">${AP.fmtTime(last.dep)}</b>` : direct(b), gone ? see : '')
          : row('alert', last ? `Letzte Verbindung zurück: ${AP.fmtTime(last.dep)}` : tr.backErr ? 'Rückfahrt nicht geprüft' : 'Rückfahrt am selben Tag nicht gefunden', !last && tr.backErr ? 'Der Fahrplan war nicht erreichbar. Vor dem Start nachsehen.' : 'Früher starten oder eine Übernachtung einplanen.', see));
    } else if (!o) box.innerHTML = row('train', 'Anreise', 'Wo startest du? Dann siehst du hier Abfahrt und Rückfahrt.', '<button type="button" class="btn sm" data-r="home">Startort</button>');
    else if (!mode) box.innerHTML = row('train', 'Anreise noch offen', 'Mit ÖV oder Auto? In der Tour wählen.', see);
    else if (state === 'load') box.innerHTML = row('train', 'Verbindungen werden gesucht …', `ab ${AP.esc(o.name)}`);
    else box.innerHTML = row('train', 'Verbindung', navigator.onLine === false ? 'Ohne Internet gerade nicht abrufbar.' : state === 'err' ? 'Der Fahrplan ist gerade nicht erreichbar.' : 'An diesem Tag keine gefunden.', '<button type="button" class="btn sm" data-r="again">Nochmals</button>');
    // Eine Bergbahn, die nicht im Fahrplan steht, muss man selber nachsehen
    const q = AP.data.lift(t) || AP.data.lift(t, true);
    if (q && !MT.atStart(t, plan.date)) box.innerHTML += row('cable', `Bergbahn ${AP.esc(AP.cost.nice(q[1]))}`, 'Steht nicht im Fahrplan. Betrieb und letzte Talfahrt selber ansehen.', `<a class="btn sm" href="${AP.cost.liftLink(q[1])}" target="_blank" rel="noopener">Ansehen</a>`);
    const hb = AP.$('[data-r="home"]', box); if (hb) hb.onclick = () => AP.discover.pickOrigin(() => { AP.discover.placedHome(); MT.render(el); });
    const a = AP.$('[data-r="again"]', box); if (a) a.onclick = () => { AP.netReset(); loadTrip(el, t, plan); };
    const nx = AP.$('[data-r="next"]', box); if (nx) nx.onclick = () => loadTrip(el, t, plan, true);
    const s = AP.$('[data-r="tour"]', box); if (s) s.onclick = () => AP.$('#mtTour', el)?.click();
  }
  async function loadTrip(el, t, plan, again) {
    const o = AP.home();
    if (!o || MT.mode() !== 'oev' || !plan.date || plan.date < AP.isoDate(new Date()) || (overnight(t, plan.date) && !MT.atStart(t, plan.date))) return drawTrip(el, t, plan);
    if (plan.trip?.date === plan.date && plan.trip.home === o.name && !again && (Date.now() - plan.trip.at < 12 * 3600e3 || MT.onWay(t, plan))) return drawTrip(el, t, plan);
    drawTrip(el, t, plan, 'load');
    let res = null;
    if (navigator.onLine !== false) {
      // Die gewählte Abfahrt bleibt, solange sie noch kommt. Sonst schlägt die App eine neue vor und sagt, was geplant war.
      const old = plan.trip?.date === plan.date && plan.trip.home === o.name ? plan.trip.out.dep : null, keep = old && new Date(old) > new Date() ? old : null;
      await AP.tour.stops(t).catch(() => {});
      if (t.ss && t.es) res = await AP.tour.trip(t, o, plan.date, keep ? AP.fmtTime(keep) : null, null, keep).catch(() => ({ netErr: true }));
      const p = MT.get();
      if (t.trip?.date === plan.date && p?.key === t.key && p.date === plan.date) { p.trip = plan.trip = t.trip; if (old && old !== t.trip.out.dep) p.trip.was = old; AP.store.set('plan', p); }
    }
    if (MT.get()?.key === t.key) drawTrip(AP.$('#view'), t, plan, res?.netErr && !res.first ? 'err' : '');
  }
  // Der erste Standort kann den Plan ändern: schon am Start, unterwegs oder noch zu Hause
  let where = '';
  AP.on('me', () => {
    const p = MT.get(), t = p && AP.app.view === 'mytour' && !MT.active && isToday(p.date) && AP.data.get(p.key); if (!t) return;
    const s = `${p.key} ${MT.atStart(t, p.date)} ${MT.onWay(t, p)}`; if (s !== where) { where = s; loadTrip(AP.$('#view'), t, p); }
  });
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
    return `Ich mache am ${day} die Tour «${t.name}»${t.fromTo ? ` (${t.fromTo})` : ''}: ${AP.fmtKm(t.km)}, ${AP.fmtMin(AP.data.time(t))} Gehzeit.${x ? ` Start etwa ${T(x.start)}, am Ziel etwa ${T(x.end)}${x.home ? `, zurück${AP.home() ? ` in ${AP.home().name}` : ''} etwa ${T(x.home)}` : ''}. Hörst du bis ${T(alarm)} nichts von mir und erreichst mich nicht, dann ruf die Rega (1414) oder 112 an.` : ` Falls ich mich bis am Abend${overnight(t, plan.date) ? ' des nächsten Tages' : ''} nicht melde, ruf mich bitte an.`}`;
  };
  const tell = async (t, plan) => {
    const text = MT.tellText(t, plan), url = AP.appUrl() + '#tour=' + encodeURIComponent(t.key) + (plan.date ? '&d=' + plan.date : '');
    const own = /^own/.test(String(t.key)); // eigene Routen liegen nur auf diesem Gerät, ein Link dazu ginge ins Leere
    if (navigator.share) { await AP.shareText(own ? { text } : { text, url }, own ? text : text + '\n' + url); return; }
    try { await navigator.clipboard.writeText(own ? text : text + '\n' + url); AP.toast('Text kopiert. In eine Nachricht einfügen.', 4000); } catch { AP.toast(text, 9000); }
  };

  // Merkliste neu zeichnen: Anderer Tag im Plan, oder Lawinenbulletin, Schnee und Sperrungen sind jetzt da
  const drawFavs = async () => { const h = AP.$('#mtFavs'); if (!h || !AP.$$('[data-unfav], [data-favagain]', h).length) return; h.innerHTML = await MT.favHtml(); MT.bindOwn(h); };
  AP.on('trip', drawFavs);
  const checkFavs = () => {
    const l = MT.favs().map((k) => AP.data.get(k)).filter(Boolean); if (!l.length || navigator.onLine === false) return;
    Promise.all([AP.check.base(l.some((t) => t.winter)), AP.closed.load(l.slice(0, 40)).catch(() => {})]).then(drawFavs);
  };

  let renderSeq = 0;
  // Geplante Tour als Linie: bleibt beim Wechsel zur Karte oder zum Wetter liegen
  MT.line = () => { const k = MT.get()?.key, t = k && AP.data.get(k), c = MT.coords?.length > 1 ? MT.coords : t?.g; return t && MT._lineKey === k && c?.length > 1 ? { t, coords: c } : null; };
  MT.render = async (el) => {
    const my = ++renderSeq;
    const plan = MT.next(), last0 = !plan && AP.store.get('trkDone', null)?.pts?.length;
    const t = plan ? await MT.getTour(plan.key) : null;
    if (MT.favs().length && navigator.onLine !== false) await Promise.race([AP.where.load().catch(() => {}), new Promise((r) => setTimeout(r, 1200))]);
    const favs = await MT.favHtml();
    if (my !== renderSeq) return;
    if (AP.app.view !== 'mytour' && AP.app.view !== 'more') return;
    if (!MT.active) checkFavs();
    if (!t) {
      // Geplant, aber die Datei der Tour lädt gerade nicht: Das ist nicht dasselbe wie «keine Tour gewählt»
      const off = plan && AP.data.unloaded(plan.key), nm = plan?.name ? `«${AP.esc(plan.name)}»` : 'Deine Tour';
      el.innerHTML = `<div class="row mt-head"><h1 class="grow" style="margin:0">Meine Touren</h1><button type="button" class="chip sm" id="mResetQuick" title="Ersteinrichtung neu starten">${AP.ic('undo', 14)} Neu starten</button></div>
        <div class="card mt-empty"><b>${off ? `${nm} ist gerade nicht erreichbar` : plan ? `${nm} gibt es nicht mehr` : last0 ? 'Wohin als Nächstes?' : 'Noch keine Tour gewählt'}</b><p class="muted">${off ? 'Dein Plan bleibt gespeichert.' : 'Such dir eine Tour aus und tippe auf «Tour machen». Dann stehen hier Abfahrt, Packliste und der Weg.'}</p>
        ${off ? '<button class="btn block" id="mtAgain">Nochmals versuchen</button>' : ''}<button class="btn primary block" id="mtFind"${off ? ' style="margin-top:8px"' : ''}>${AP.ic('compass', 18)} Passende Tour suchen</button></div>
        ${lastTrackHtml()}
        ${restHtml(favs, true)}`;
      if (off) AP.$('#mtAgain', el).onclick = (e) => { e.currentTarget.disabled = true; AP.netReset(); MT.render(el); };
      AP.$('#mtFind', el).onclick = () => { AP.haptic(6); AP.home() || AP.discover.regs().length ? AP.discover.showPlan() : AP.app.go('discover'); };
      MT.bindOwn(el); bindLastTrack(el); bindFolds(el); bindMeGrid(el); AP.offline.bindList(el, () => MT.render(el));
      AP.more.bindSettings(el, () => MT.render(el));
      return;
    }
    const going = MT.active;
    // Heute schon gelaufen: zuerst der Track, das Vorbereiten ist vorbei
    const past = !going && !!plan.date && plan.date < AP.isoDate(new Date()), dn = AP.store.get('trkDone', null), did = !going && dn?.key === plan.key && dn.pts?.length > 1 && isToday(AP.isoDate(new Date(dn.start)));
    const now0 = !going && !did && !past && isToday(plan.date), fin = did && MT.trackKm(dn.pts) >= t.km * 0.8; // grösster Teil gelaufen
    el.innerHTML = `
      <div class="row mt-head"><h2 class="grow">${going ? 'Unterwegs' : fin ? 'Geschafft' : did ? 'Unterwegs beendet' : 'Meine Tour'}</h2>${going ? '' : `<button type="button" class="chip sm" id="mResetQuick" title="Ersteinrichtung neu starten">${AP.ic('undo', 14)} Neu starten</button><button type="button" class="btn ghost sm" id="mtDrop" aria-label="Diese Tour entfernen">${AP.ic('trash', 16)} Entfernen</button>`}</div>
      ${going ? '<div id="mtLive"></div>' : ''}
      <button class="tcard" id="mtTour"${going ? ' style="margin-top:12px"' : ''}>
        <div class="t-title" style="padding-right:0">${AP.esc(t.name)}</div>
        <div class="t-from">${[AP.data.sub(t), AP.fmtDay(plan.date)].filter(Boolean).map(AP.esc).join(' · ')}</div>
        ${AP.tour.stats(t)}
        ${did ? '' : '<div id="mtWx"></div>'}
        <div class="muted" style="margin-top:8px">Antippen für Strecke, Anreise und Wetter</div>
      </button>
      ${now0 ? `<button class="btn primary block" id="mtGo" style="margin-top:12px">${AP.ic('walk', 18)} Los geht's</button>` : ''}
      ${going || did || past ? '' : '<div class="card mt-bar" id="mtBar"></div>'}
      ${going || did ? '' : '<div id="mtBetter"></div>'}
      ${past ? `<div class="notice warn" style="margin-top:8px">${AP.ic('clock')}<span>Der geplante Tag (${AP.esc(AP.fmtDay(plan.date))}) ist vorbei.</span></div>
      <div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn primary grow" id="mtDay">${AP.ic('calendar', 18)} Tag ändern</button><button type="button" class="btn" id="mtToday">Heute machen</button></div>` : ''}
      ${did ? '<div id="mtBack"></div>' + lastTrackHtml() : ''}
      ${going || did || past ? '' : `<h3>${AP.ic('flag')} Vor dem Start</h3>
      <div class="card mt-ready"><div id="mtTrip"></div><div id="mtOffRow"></div><div id="mtOffBox"></div>${row('share', 'Jemandem Bescheid geben', 'Tour, Rückkehr und wann man sich Sorgen machen soll', '<button type="button" class="btn sm" id="mtTell">Teilen</button>')}${row('clock', 'In den Kalender', overnight(t, plan.date) ? 'Tag und Tour' : 'Mit Abfahrt und Umkehrzeit', '<button type="button" class="btn sm" id="mtCal">Eintragen</button>')}</div>`}
      ${going ? `<label class="switch-row"><input type="checkbox" id="mtWake" ${MT.wakeOn() ? 'checked' : ''}><span><b>Display wachhalten</b><small>Bildschirm bleibt an, solange «Unterwegs» läuft</small></span></label>` : ''}
      ${going || did ? '' : lastTrackHtml()}
      ${going ? '' : (past ? '' : fold('mtPackF', 'backpack', 'Packliste', '', '<div id="mtPack"></div>')) + restHtml(favs)}
      ${fin ? `<button class="btn ghost block" id="mtGo" style="margin-top:12px">${AP.ic('walk', 18)} Doch weiter aufzeichnen</button>` : now0 || past ? '' : `<div class="cta-space" aria-hidden="true"></div>
      <div class="sticky-cta"><button class="btn ${going ? 'danger' : ''} block" id="mtGo">${going ? AP.ic('close', 18) + ' Unterwegs beenden' : AP.ic('walk', 18) + (did ? ' Weiter aufzeichnen' : ' Schon heute starten')}</button></div>`}`;
    AP.$('#mtTour', el).onclick = () => { const i = Math.round((new Date(plan.date + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5); if (i >= 0 && i < 10) AP.discover.setDay(i); AP.tour.open(t.key); };
    // Passt es am geplanten Tag? Gleiche Prüfung wie in der Liste und auf der Tour-Seite, dazu ein besserer Tag, wenn es einen gibt
    const CK = AP.check, showFit = () => {
      const b = AP.$('#mtWx', el), bb = AP.$('#mtBetter', el); if (my !== renderSeq || !b) return;
      b.innerHTML = AP.discover.verdictHtml(t, plan.date);
      if (!bb) return;
      bb.innerHTML = AP.trip.betterHtml(t, plan.date);
      const x = AP.$('[data-better]', bb); if (x) x.onclick = () => { const was = { ...plan }; plan.date = x.dataset.better; delete plan.mode; MT.save(plan); AP.discover.setDay(+x.dataset.bi); MT.render(el); AP.toast(`Verschoben auf ${AP.fmtDay(plan.date)}. Antippen macht es rückgängig.`, 6000, () => { MT.save(was); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); }); };
    };
    if (plan.date && plan.date >= AP.isoDate(new Date())) {
      MT._fit = showFit; showFit(); Promise.all([CK.load([t], plan.date), CK.base(t.winter), AP.where.load().catch(() => {})]).then(() => { CK.keep(t, plan.date); showFit(); });
    }
    const nd = AP.$('#mtDay', el); if (nd) nd.onclick = () => AP.tour.open(t.key);
    const td = AP.$('#mtToday', el); if (td) td.onclick = () => { plan.date = AP.isoDate(new Date()); delete plan.mode; MT.save(plan); MT.render(el); };
    if (AP.$('#mtTrip', el)) { loadTrip(el, t, plan); drawOff(el, t, plan); AP.$('#mtTell', el).onclick = () => tell(t, MT.get() || plan); AP.$('#mtCal', el).onclick = () => toCal(t, MT.get() || plan); }
    if (did) drawBack();
    bindFolds(el); bindMeGrid(el); if (!going) AP.more.bindSettings(el, () => MT.render(el));
    const ask = (title, yes, fn) => AP.modal(`<h2 style="margin:0 0 8px">${title}</h2><p class="muted">Die Aufzeichnung deiner Spur hört dann auf.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Weiter unterwegs</button><button class="btn danger grow" id="askYes">${yes}</button></div>`, (c, close) => { AP.$('#askYes', c).onclick = () => { close(); fn(); }; });
    // Aus Versehen beendet: am gleichen Track weiterschreiben
    const more = () => { track = dn.pts.slice(); along = null; MT.startAt = dn.start; AP.store.set('going', t.key); MT.start(t, true); };
    const gb = AP.$('#mtGo', el); if (gb) gb.onclick = () => (MT.active ? ask('Unterwegs beenden?', 'Beenden', () => MT.stop()) : did ? more() : begin());
    // Für einen anderen Tag geplant: kurz nachfragen, sonst stimmen Tag, Wetter und Rückfahrt nicht
    const begin = () => {
      const td0 = AP.isoDate(new Date());
      if (!plan.date || plan.date === td0) return MT.start(t);
      const end = new Date(Date.now() + AP.data.time(t) * 60e3), dk = end > AP.dayplan.sun(td0).set;
      AP.modal(`<h2 style="margin:0 0 8px">Heute schon starten?</h2><p class="muted">Geplant ist die Tour für ${AP.esc(new Date(plan.date + 'T12:00').toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long' }))}. Beim Start stelle ich sie auf heute um.</p>${dk ? `<div class="notice warn" style="margin-top:10px">${AP.ic('clock')}<span><b>Du kämst frühestens um ${AP.fmtTime(end)} an, dann ist es dunkel.</b> Sonnenuntergang ist um ${AP.fmtTime(AP.dayplan.sun(td0).set)}.</span></div>` : ''}<div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Noch nicht</button><button class="btn primary grow" id="stYes">Heute starten</button></div>`, (c, close) => { AP.$('#stYes', c).onclick = () => { close(); plan.date = td0; MT.save(plan); MT.start(t); }; });
    };
    const wk = AP.$('#mtWake', el); if (wk) wk.onchange = (e) => MT.setWake(e.target.checked);
    const dr = AP.$('#mtDrop', el); if (dr) dr.onclick = () => (MT.active ? ask('Tour entfernen?', 'Entfernen', drop) : drop());
    const drop = () => { MT.save(null); MT.stop(); AP.map.clearRoute(); AP.map.setData('track', AP.map.fc([])); MT.render(el); AP.toast('Tour entfernt. Antippen holt sie zurück.', 6000, () => { if (!MT.get()) { MT.save(plan); if (AP.app.view === 'mytour') MT.render(el); } }); };
    if (AP.$('#mtPack', el)) AP.pack.render(AP.$('#mtPack', el), plan);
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
    // Zug- oder Autofahrt zum Start gehört nicht in den gelaufenen Track: erst in der Nähe der Route aufzeichnen
    const c0 = MT.coords || MT.t?.g, near = along != null || !c0?.length || c0.reduce((m, q) => Math.min(m, AP.dist(q, last.ll)), Infinity) < 1500;
    const prev = track[track.length - 1];
    if (near && last.acc <= BAD_ACC && (!prev || AP.dist(prev, last.ll) > 4 || last.at - (prev[3] || 0) > 30000)) {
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
    AP.toast(resume ? 'Aufzeichnung läuft weiter' : 'Gute Tour! Deine Spur wird aufgezeichnet.');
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
    if (few && !silent) AP.toast('Unterwegs beendet. Für eine Spur war es zu kurz.', 4500);
    if (was && track.length > 1) AP.store.set('trkDone', { key: MT.t?.key, name: MT.t?.name, start: MT.startAt, pts: track });
    AP.store.set('trk', null);
    track = []; along = null;
    AP.map.setData('track', AP.map.fc([]));
    if (was && !silent && !few) AP.toast('Unterwegs beendet');
    if (AP.app.view === 'mytour') MT.render(AP.$('#view'));
  };
  MT.trackGpx = (d) => AP.tour.download((d.name || 'Tour') + ' gelaufen', AP.tour.gpxXml((d.name || 'Tour') + ' (gelaufen)', d.pts.map((p) => [p[0], p[1]]), d.pts.map((p) => (p[2] == null ? NaN : p[2])), d.pts.map((p) => p[3])));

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
  // Weitere Rückfahrten holen, höchstens alle 10 Minuten. Beim ersten Mal gleich die der nächsten Stunden, damit sie im Funkloch schon da sind
  function moreBack(plan, at, then) {
    const tr = plan.trip; if (navigator.onLine === false || !tr?.esId || Date.now() - backTry <= 600e3) return;
    const from = backTry ? at : new Date(), n = backTry ? 4 : 14; backTry = Date.now();
    AP.transit.connections(tr.esId, tr.homeId, { date: AP.isoDate(from), time: AP.fmtTime(from), limit: n }).then((r) => {
      const p = MT.get(); if (!p?.trip || p.key !== plan.key) return;
      const have = new Set(p.trip.back.map((c) => c.dep));
      p.trip.back = p.trip.back.concat(r.filter((c) => isToday(String(c.dep).slice(0, 10)) && !have.has(c.dep)).map((c) => ({ dep: c.dep, arr: c.arr, from: c.from, to: c.to, tr: c.transfers || 0 }))).sort((a, b) => (a.dep < b.dep ? -1 : 1));
      AP.store.set('plan', p); then(p);
    }).catch(() => {});
  }
  // Rückfahrt passend zur Ankunft: gespeicherte Verbindungen, mit Netz alle 10 Minuten nachgeführt
  function backLive(eta, done) {
    const plan = MT.get(), tr = plan?.trip, o = AP.home();
    if (MT.mode() === 'auto') return done && o ? `<div class="card mt-ready mt-back">${row('car', 'Nach Hause', `nach ${AP.esc(o.name)}`, `<a class="btn sm" href="https://www.google.com/maps/dir/?api=1&destination=${o.ll[1]},${o.ll[0]}&travelmode=driving" target="_blank" rel="noopener">Navigation</a>`)}</div>` : '';
    if (!tr || (MT.t && plan.key !== MT.t.key) || !isToday(tr.date)) return '';
    const at = new Date(eta.getTime() + (tr.wOut || 0) * 60e3), n = backAfter(tr, at), l = tr.last;
    moreBack(plan, at, () => { MT.updateLive(); drawBack(); });
    if (l && at > new Date(l.dep)) {
      if (!lateWarned && new Date(l.dep) > new Date()) { lateWarned = true; AP.haptic(200); }
      return `<div class="notice danger" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Die letzte Verbindung zurück fährt um ${AP.fmtTime(l.dep)}</b> ab ${AP.esc(l.from || '')}. Du bist erst etwa um ${AP.fmtTime(at)} dort. Abkürzen, umkehren oder eine Übernachtung suchen.</span></div>`;
    }
    if (!n) return '';
    const tight = l && new Date(l.dep) - at < 45 * 60e3;
    return `<div class="card mt-ready mt-back">${row('train', `${done ? 'Nächste Rückfahrt' : 'Rückfahrt'} ${AP.fmtTime(n.dep)} ab ${AP.esc(n.from || '')}`, `an ${AP.fmtTime(n.arr)} ${AP.esc(tr.home)} · ${direct(n)}${l ? ` · letzte <b class="num${tight ? ' mt-tight' : ''}">${AP.fmtTime(l.dep)}</b>` : ''}`)}</div>`;
  }
  // Nach dem Beenden bleibt die Rückfahrt stehen, bis man zu Hause ist
  const drawBack = () => { const b = AP.$('#mtBack'); if (b) b.innerHTML = backLive(new Date(), true); };
  // Vor der Tour: die Hinfahrt, solange sie noch bevorsteht oder läuft
  const outLive = () => {
    const p = MT.get(), tr = p?.trip; if (!tr || !isToday(tr.date) || MT.mode() === 'auto' || new Date(tr.out.arr) < new Date()) return '';
    return `<div class="card mt-ready mt-back">${row('train', `${new Date(tr.out.dep) > new Date() ? 'Abfahrt' : 'Abgefahren'} ${AP.fmtTime(tr.out.dep)} ab ${AP.esc(tr.out.from || tr.home)}`, `an ${AP.fmtTime(tr.out.arr)} ${AP.esc(tr.out.to || '')} · ${direct(tr.out)}`)}</div>`;
  };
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
    // Vor dem Start kommt der Weg dorthin dazu (Luftlinie, zu Fuss gerechnet), aber nur in der Nähe
    // Weit weg vom Start gilt der Tagesplan: die Fahrt dauert länger als die Luftlinie
    const far = before && toStart >= 3000, pe = far && MT.get()?.key === t.key ? MT.day(t, MT.get())?.end : null;
    // Mit Pausen gerechnet, gleich wie im Tagesplan
    const eta = new Date(Math.max(Date.now() + (minLeft * 1.2 + (before && !far ? toStart / 60 : 0)) * 60e3, +pe || 0)), dark = AP.discover.sunsetHour(eta), etaH = eta.getHours() + eta.getMinutes() / 60;
    const late = done / total < 0.98 && (etaH > dark || eta.toDateString() !== new Date().toDateString());
    const h = !before && pr.d <= 80 ? eleAt(done) : null, finished = done / total >= 0.98;
    // Umkehren: nur bei Touren, die wieder zum Start führen, und solange man noch nicht oben war
    const sh = AP.dayplan.topShare(t), lastB = MT.get()?.trip, l0 = lastB && isToday(lastB.date) && MT.mode() !== 'auto' && lastB.last ? new Date(lastB.last.dep).getTime() - ((lastB.wOut || 0) + 10) * 6e4 : Infinity;
    const minUp = sh ? minLeft - AP.data.time(t) * (1 - sh) : 0, turnAt = sh && AP.tour.endsAtStart(t) && minUp > 2 ? new Date(Math.min(AP.dayplan.sun(new Date()).set - 30 * 6e4, l0) - AP.dayplan.walk(t) * (1 - sh) * 6e4) : null;
    const topEta = turnAt && new Date(Date.now() + minUp * 1.2 * 6e4), turn = turnAt && !before && !off ? (Date.now() > +turnAt ? 'now' : topEta > turnAt ? 'soon' : 'ok') : '';
    if (turn === 'now' && !turnWarned) { turnWarned = true; AP.haptic(200); }
    if (off && !offWarned) { offWarned = true; AP.haptic(200); }
    if (!off) offWarned = false;
    const near = off ? AP.data.along(c, pr.along / total, cum) : null;
    const html = `
      ${finished ? `<div class="card mt-fin"><div class="notice ok">${AP.ic('flag')}<span><b>Ziel erreicht.</b> Gut gemacht!</span></div><button type="button" class="btn primary block" id="mtFin">${AP.ic('check', 18)} Tour beenden</button></div>` : ''}
      ${off ? `<div class="notice danger off-route" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Abseits der Route</b><br>Der Weg liegt etwa ${AP.fmtNum(Math.round(pr.d / 10) * 10)} m ${side(last.ll, near)} von dir. Geh am besten auf deiner Spur zurück, nicht quer durchs Gelände.<button type="button" class="btn sm" id="mtWay">${AP.ic('map', 16)} Weg auf der Karte zeigen</button></span></div>` : ''}
      ${rough ? `<div class="notice warn" style="margin-top:10px">${AP.ic('gps')}<span><b>GPS gerade ungenau</b> (etwa ${AP.fmtNum(Math.round(last.acc / 10) * 10)} m). Freie Sicht zum Himmel hilft.</span></div>` : ''}
      ${before ? `<div class="notice info" style="margin-top:10px">${AP.ic('flag')}<span><b>Noch ${toStart >= 1000 ? (toStart / 1000).toFixed(toStart < 10000 ? 1 : 0) + ' km' : AP.fmtNum(Math.round(toStart / 10) * 10) + ' m'} Luftlinie bis zum Start.</b> Sobald du auf der Route bist, zähle ich mit. <a href="https://www.google.com/maps/dir/?api=1&destination=${c[0][1]},${c[0][0]}" target="_blank" rel="noopener">Weg zum Start</a></span></div>` : ''}
      ${turn === 'now' ? `<div class="notice danger" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Jetzt umkehren.</b> Um ${AP.fmtTime(turnAt)} war die letzte gute Zeit dafür. Bis ganz nach oben brauchst du noch etwa ${AP.fmtMin(minUp)}.</span></div>` : turn === 'soon' ? `<div class="notice warn" style="margin-top:10px">${AP.ic('clock')}<span><b>Es wird knapp bis oben.</b> Kehr spätestens um ${AP.fmtTime(turnAt)} um, auch wenn du noch nicht oben bist.</span></div>` : ''}
      ${late && !turn.match(/now|soon/) ? `<div class="notice warn" style="margin-top:10px">${AP.ic('clock')}<span><b>Du ${before ? 'kämst' : 'kommst'} ${before ? 'frühestens' : 'etwa'} um ${AP.fmtTime(eta)} an, dann ist es dunkel.</b> ${before ? 'Besser an einem anderen Tag früher starten.' : 'Stirnlampe bereithalten oder abkürzen.'}</span></div>` : ''}
      ${(far && outLive()) || backLive(finished ? new Date() : eta, finished)}
      ${far ? '' : `<div class="stats num" style="grid-template-columns:repeat(${lc ? 4 : 3},1fr)">
        <div class="stat"><b>${(left / 1000).toFixed(1)}</b><small>km bis Ziel</small></div>
        <div class="stat"><b>${AP.fmtMin(minLeft)}</b><small>${before ? 'Gehzeit' : 'noch'} ca.</small></div>
        ${lc ? `<div class="stat"><b>${AP.fmtNum(lc.up)}</b><small>m Aufstieg</small></div>` : ''}
        <div class="stat"><b>${h != null ? AP.fmtNum(h) : last.alt ? AP.fmtNum(last.alt) : '–'}</b><small>${h != null ? 'm Höhe' : 'm (GPS)'}</small></div>
      </div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((done / total) * 100)}"><i style="width:${Math.round((done / total) * 100)}%"></i></div>
      <p class="muted" style="margin:6px 2px 0;font-size:13px">${Math.round((done / total) * 100)} % geschafft${before || finished ? '' : ` · Ankunft mit Pausen ca. ${AP.fmtTime(eta)}${turn === 'ok' ? ` · umkehren bis ${AP.fmtTime(turnAt)}` : ''}`}${Date.now() - last.at > 180e3 ? ` · Standort von ${AP.fmtTime(last.at)}` : ''}</p>`}`;
    // Am Ziel genügt der Knopf «Tour beenden»
    const stop = AP.$('#mtGo')?.closest('.sticky-cta'); if (stop) stop.hidden = finished;
    // nur neu zeichnen, wenn sich etwas ändert: sonst geht ein Tipp genau beim GPS-Takt verloren
    if (box._html !== html || !box.firstElementChild) { box._html = html; box.innerHTML = html; }
    const fin = AP.$('#mtFin', box); if (fin) fin.onclick = () => MT.stop();
    const way = AP.$('#mtWay', box); if (way) way.onclick = () => { AP.haptic(6); AP.map.setFollow(null); if (!AP.wide()) AP.panel.set('half'); setTimeout(() => AP.map.fit([last.ll, near, ...track.slice(-20).map((p) => [p[0], p[1]])], { maxZoom: 16 }), 60); };
  };
  // In welcher Richtung liegt b von a aus?
  const side = (a, b) => ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'][Math.round((Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 4) / Math.PI + 8) % 8];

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
