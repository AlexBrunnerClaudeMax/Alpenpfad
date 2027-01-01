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
  // Ist der Tag vorbei und die Tour gelaufen, ist sie erledigt: «Profil» zeigt dann den Track und Platz für die nächste
  MT.over = (p) => { const d = AP.store.get('trkDone', null); return !!p?.date && !MT.active && p.date < AP.isoDate(new Date()) && d?.key === p.key && d.pts?.length > 1 && AP.isoDate(new Date(d.start)) >= p.date; };
  MT.next = () => { const p = MT.get(); return p && !MT.over(p) ? p : null; };
  MT.dot = () => AP.$('#myTourDot').classList.toggle('hidden', !MT.next());
  Object.defineProperty(MT, 'active', { get: () => MT.watch != null && !MT.armed });

  MT.choose = (t, date) => {
    const old = MT.get();
    // Läuft gerade eine andere Tour, nicht still deren Aufzeichnung verlieren
    if (MT.active && MT.t?.key !== t.key) {
      return AP.modal(`<h2 style="margin:0 0 8px">Du bist noch unterwegs</h2><p class="muted">Die Aufzeichnung von «${AP.esc(MT.t?.name || 'deiner Tour')}» läuft. Für eine neue Tour wird sie beendet, deine Spur bleibt unter «Profil» gespeichert.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Weiter unterwegs</button><button class="btn primary grow" id="chYes">Beenden und wählen</button></div>`, (c, close) => { AP.$('#chYes', c).onclick = () => { close(); MT.stop(); MT.choose(t, date); }; });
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
    MT.profTab = 'active';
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
  // Schon gewählte Abfahrt für «Profil»: Die Tour-Seite nimmt sie auch, statt eine neue vorzuschlagen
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
    if (true) return '';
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

  // ---------- 4.00: Touren-Sammlung (Logbuch mit Fotos, Story-Bild & Strava/Uhr-Export) ----------
  MT.trackClimb = (pts) => {
    let up = 0, ref = null;
    for (const p of pts || []) {
      const h = p?.[2];
      if (!Number.isFinite(h)) continue;
      if (ref == null) { ref = h; continue; }
      if (h - ref >= 5) { up += h - ref; ref = h; }
      else if (ref - h >= 5) ref = h;
    }
    return Math.round(up);
  };
  // Das Logbuch selbst steht in js/logbuch.js
  const LB = AP.logbook;
  MT.history = () => LB.all();
  setTimeout(() => LB.start(), 0);
  AP.on('logbook', () => { if (AP.app?.view === 'mytour' && MT.profTab !== 'settings' && MT.profTab !== 'friends') MT.render(AP.$('#view')); });
  // ---------- 4.40: Ausgebautes Profil (Avatar, Name, Alpen-Rang, Aktivität, Abzeichen, Regionen, Monats-Chart & GPX-Import) ----------
  MT.profTab = 'stats';
  const ACT_OPTS = ['Alles', 'Wandern', 'Bergwandern', 'Schneeschuh', 'Skitour'];
  MT.profile = () => ({ name: 'Mein Alpen-Profil', bio: 'Unterwegs in den Schweizer Bergen', goal: 20, avatar: '', favAct: 'Alles', ...(AP.store.get('userProfile', {}) || {}) });
  MT.saveProfile = (p) => AP.store.set('userProfile', p);
  MT.rankInfo = (h) => {
    const pts = h.length * 100 + h.reduce((a, x) => a + (+x.up || 0) * 0.25 + (+x.km || 0) * 8, 0);
    const ranks = [
      [0, 'Tal-Entdecker'],
      [250, 'Hügel-Wanderer'],
      [800, 'Berg-Kenner'],
      [2000, 'Gipfelstürmer'],
      [5000, 'Alpin-Profi'],
      [12000, 'Alpen-Legende']
    ];
    let idx = 0;
    for (let i = 0; i < ranks.length; i++) if (pts >= ranks[i][0]) idx = i;
    const cur = ranks[idx], nxt = ranks[idx + 1] || null;
    const pct = nxt ? Math.min(100, Math.round(((pts - cur[0]) / (nxt[0] - cur[0])) * 100)) : 100;
    return { name: cur[1], next: nxt ? nxt[1] : null, pct, pts: Math.round(pts), lvl: idx + 1, nextPts: nxt ? nxt[0] : null };
  };
  MT.badges = (h, goal) => {
    const totKm = h.reduce((a, x) => a + (+x.km || 0), 0);
    const totUp = h.reduce((a, x) => a + (+x.up || 0), 0);
    const maxKm = h.reduce((a, x) => Math.max(a, +x.km || 0), 0);
    const totPh = h.reduce((a, x) => a + (x.photos?.length || 0), 0);
    return [
      { ic: 'flag', n: 'Erster Schritt', d: '1 Tour im Logbuch', cur: h.length, target: 1 },
      { ic: 'walk', n: 'Bergfreund', d: '5 Touren abgeschlossen', cur: h.length, target: 5 },
      { ic: 'peak', n: 'Gipfelstürmer', d: "1'000 Höhenmeter gesamt", cur: Math.round(totUp), target: 1000 },
      { ic: 'peak', n: "5'000er Club", d: "5'000 Höhenmeter gesamt", cur: Math.round(totUp), target: 5000 },
      { ic: 'route', n: 'Kilometer-Sammler', d: '50 km unterwegs', cur: Math.round(totKm), target: 50 },
      { ic: 'compass', n: 'Langstrecke', d: 'Eine Tour über 15 km', cur: Math.round(maxKm), target: 15 },
      { ic: 'camera', n: 'Foto-Tagebuch', d: '3 Tourfotos gespeichert', cur: totPh, target: 3 },
      { ic: 'check', n: 'Jahresziel', d: `${goal} Touren in diesem Jahr`, cur: LB.of(LB.thisYear()).length, target: Math.max(1, goal) }
    ].map((b) => ({ ...b, ok: b.cur >= b.target, pct: Math.min(100, Math.round((b.cur / Math.max(1, b.target)) * 100)) }));
  };
  MT.visitedRegions = (h) => {
    const ids = new Set();
    if (AP.where?.of && AP.where?.list?.length) {
      for (const it of h) {
        const p0 = it.pts?.[0] || it.s;
        if (p0?.length >= 2) { const rid = AP.where.of([p0[0], p0[1]]); if (rid) ids.add(rid); }
      }
    }
    return [...ids].map((id) => AP.where.get(id)).filter(Boolean);
  };
  MT.importGpxToCollection = (cb) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.gpx,application/gpx+xml,text/xml'; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = async () => {
      const f = inp.files?.[0]; inp.remove(); if (!f) return;
      try {
        const txt = await f.text();
        const doc = new DOMParser().parseFromString(txt, 'text/xml');
        const trkpts = [...doc.querySelectorAll('trkpt, rtept')];
        if (trkpts.length < 2) return AP.toast('Keine gültigen GPS-Punkte in der GPX-Datei gefunden');
        const pts = [];
        for (const el of trkpts) {
          const lat = parseFloat(el.getAttribute('lat')), lon = parseFloat(el.getAttribute('lon'));
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const eleEl = el.querySelector('ele'), timeEl = el.querySelector('time');
          const ele = eleEl ? parseFloat(eleEl.textContent) : null;
          const ts = timeEl ? Date.parse(timeEl.textContent) : NaN;
          pts.push([lon, lat, Number.isFinite(ele) ? Math.round(ele) : null, Number.isFinite(ts) ? ts : null]);
        }
        if (pts.length < 2) return AP.toast('Zu wenige GPS-Punkte in der GPX-Datei');
        const t0 = pts.find((p) => p[3])?.[3], t1 = [...pts].reverse().find((p) => p[3])?.[3], timed = t0 && t1 > t0;
        const nm = (doc.querySelector('trk > name, metadata > name, rte > name')?.textContent || f.name.replace(/\.gpx$/i, '')).trim().slice(0, 60) || 'Importierte Uhr-Tour';
        const step = Math.max(1, Math.floor(pts.length / 800));
        const slim = pts.filter((_, i) => i === 0 || i === pts.length - 1 || i % step === 0);
        // Ohne Zeiten in der Datei wird nichts erfunden: Datum und Dauer fragt die App nach
        const item = { id: LB.newId(), key: null, name: nm, kind: '', start: timed ? t0 : Date.now(), end: timed ? t1 : Date.now(), km: MT.trackKm(pts), up: MT.trackClimb(pts), min: timed ? Math.max(1, Math.round((t1 - t0) / 60e3)) : 0, pts: slim, photos: [], src: 'GPX', noTime: !timed };
        const twin = timed ? LB.twin(item) : MT.history().find((x) => x.src === 'GPX' && Math.abs(x.km - item.km) < 0.02 && x.pts?.[0]?.[0] === slim[0][0] && x.pts[0][1] === slim[0][1]);
        if (twin) return AP.toast(`Diese Tour ist schon im Logbuch: «${twin.name}»`, 5000);
        if (!(await LB.put(item))) return AP.toast('Speichern ging nicht. Auf dem Gerät ist zu wenig Platz frei.', 5000);
        cb?.();
        LB.edit(LB.get(item.id), null, () => cb?.());
      } catch { AP.toast('GPX-Datei konnte nicht gelesen werden'); }
    };
    inp.click();
  };
  const MOTIV_OPTS = ['Gipfelglück & Aussicht', 'Fitness & Höhenmeter', 'Ruhe & Natur', 'Fotografie & Sonnenaufgänge', 'Genuss & Hütten'];
  MT.editProfile = (cb) => {
    const p = MT.profile();
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Profil &amp; Ziele bearbeiten</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="pl-name-box"><label class="pl-name-lbl" for="pfName">Wer bin ich? (Name)</label><input id="pfName" class="pl-name-in" maxlength="40" value="${AP.esc(p.name || '')}" placeholder="Dein Name" /></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl" for="pfBio">Motto / Kurzbeschreibung</label><input id="pfBio" class="pl-name-in" maxlength="90" value="${AP.esc(p.bio || '')}" placeholder="z. B. Am liebsten früh morgens auf Schweizer Gipfeln" /></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl">Was motiviert mich?</label><div class="chips" id="pfMotChips" style="margin-top:4px">${MOTIV_OPTS.map((m) => `<button type="button" class="chip sm ${p.motiv === m ? 'on' : ''}" data-mot="${m}">${m}</button>`).join('')}</div></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl">Lieblings-Aktivität</label><div class="chips" id="pfActChips" style="margin-top:4px">${ACT_OPTS.map((a) => `<button type="button" class="chip sm ${p.favAct === a ? 'on' : ''}" data-act="${a}">${a}</button>`).join('')}</div></div>
      <div class="label" style="margin-top:12px">Meine Jahresziele</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div class="pl-name-box"><label class="pl-name-lbl" for="pfGoal">Touren</label><input id="pfGoal" class="pl-name-in" type="number" min="1" max="365" value="${+p.goal || 20}" /></div>
        <div class="pl-name-box"><label class="pl-name-lbl" for="pfGoalUp">Höhenmeter (m)</label><input id="pfGoalUp" class="pl-name-in" type="number" min="500" max="200000" step="500" value="${+p.goalUp || 15000}" /></div>
        <div class="pl-name-box"><label class="pl-name-lbl" for="pfGoalKm">Distanz (km)</label><input id="pfGoalKm" class="pl-name-in" type="number" min="10" max="5000" step="10" value="${+p.goalKm || 200}" /></div>
        <div class="pl-name-box"><label class="pl-name-lbl" for="pfGoalPk">Gipfel (GPS)</label><input id="pfGoalPk" class="pl-name-in" type="number" min="1" max="200" value="${+p.goalPk || 10}" /></div>
      </div>
      <p class="muted" style="margin:10px 2px 0;font-size:13px">Dein Profil liegt nur auf diesem Gerät. Freunde sehen nur, was du im Konto selbst freigibst.</p>
      <div class="row" style="gap:8px;margin-top:12px">
        <button type="button" class="btn grow" id="pfPhoto">${AP.ic('camera', 16)} Profilbild wählen</button>
        ${p.avatar ? `<button type="button" class="btn ghost" id="pfPhotoDel" aria-label="Profilbild entfernen">${AP.ic('trash', 15)}</button>` : ''}
      </div>
      <button type="button" class="btn primary block" id="pfSave" style="margin-top:12px">${AP.ic('check', 17)} Speichern</button>`, (c, close) => {
      let chosenAct = p.favAct || 'Alles';
      let chosenMot = p.motiv || '';
      AP.$$('[data-act]', c).forEach((b) => (b.onclick = () => { chosenAct = b.dataset.act; AP.$$('[data-act]', c).forEach((x) => x.classList.toggle('on', x.dataset.act === chosenAct)); }));
      AP.$$('[data-mot]', c).forEach((b) => (b.onclick = () => { chosenMot = chosenMot === b.dataset.mot ? '' : b.dataset.mot; AP.$$('[data-mot]', c).forEach((x) => x.classList.toggle('on', x.dataset.mot === chosenMot)); }));
      AP.$('#pfPhoto', c).onclick = () => {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none'; document.body.appendChild(inp);
        inp.onchange = async () => {
          const f = inp.files?.[0]; inp.remove(); if (!f) return;
          try {
            const url = await MT.compressPhoto(f);
            p.avatar = url; MT.saveProfile(p); AP.toast('Profilbild aktualisiert'); close(); cb?.();
          } catch { AP.toast('Bild konnte nicht geladen werden'); }
        };
        inp.click();
      };
      const del = AP.$('#pfPhotoDel', c);
      if (del) del.onclick = () => { p.avatar = ''; MT.saveProfile(p); close(); cb?.(); };
      AP.$('#pfSave', c).onclick = () => {
        p.name = (AP.$('#pfName', c).value || '').trim().slice(0, 40) || 'Mein Alpen-Profil';
        p.bio = (AP.$('#pfBio', c).value || '').trim().slice(0, 90);
        p.motiv = chosenMot;
        p.goal = Math.max(1, Math.min(365, Math.round(+AP.$('#pfGoal', c).value || 20)));
        p.goalUp = Math.max(500, Math.min(200000, Math.round(+AP.$('#pfGoalUp', c).value || 15000)));
        p.goalKm = Math.max(10, Math.min(5000, Math.round(+AP.$('#pfGoalKm', c).value || 200)));
        p.goalPk = Math.max(1, Math.min(200, Math.round(+AP.$('#pfGoalPk', c).value || 10)));
        p.favAct = chosenAct;
        MT.saveProfile(p); AP.toast('Profil & Ziele gespeichert'); close(); cb?.();
      };
    });
  };

  MT.showHeatmap = () => {
    const h = MT.history().filter((x) => x.pts?.length > 1);
    if (!h.length) return AP.toast('Noch keine aufgezeichneten Touren für deine Schweiz-Karte');
    const feats = h.map((x) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: x.pts.map((p) => [p[0], p[1]]) }, properties: {} }));
    AP.map.setData('track', AP.map.fc(feats));
    const allPts = h.flatMap((x) => x.pts.map((p) => [p[0], p[1]]));
    if (!AP.wide()) AP.panel.set('peek');
    AP.map.fit(allPts);
    AP.toast(`Meine Schweiz: ${h.length} ${h.length === 1 ? 'Tour' : 'Touren'} auf der Karte`);
  };
  // Die vier Zahlen oben im Profil und auf der Profilkarte
  MT.heroStats = (h) => { const s = (k) => h.reduce((a, x) => a + (+x[k] || 0), 0), km = s('km'), min = s('min'); return [[AP.fmtNum(h.length), h.length === 1 ? 'Tour' : 'Touren'], [km >= 1000 ? AP.fmtNum(Math.round(km)) : km.toFixed(1), 'km'], [AP.fmtNum(s('up')), 'Hm'], [min >= 60 ? Math.round(min / 60) + ' h' : min + ' min', 'unterwegs']]; };
  MT.profileHeadHtml = (slim) => {
    const p = MT.profile(), h = MT.history();
    const rk = MT.rankInfo(h);
    const acc = AP.social?.account?.(), frCount = AP.social?.friends?.()?.length || 0, ask = AP.social?.open?.() || 0;
    const tab = (id, ic, lbl, cnt) => `<button type="button" class="prof-tab ${MT.profTab === id ? 'on' : ''}" data-ptab="${id}">${AP.ic(ic, 15)}<span>${lbl}${cnt ? ` (${cnt})` : ''}</span></button>`;
    const proSt = AP.pro?.status?.() || { active: false, label: 'Gratis' };
    const tabs = `<div class="prof-tabs prof-tabs-5" role="tablist" aria-label="Profil-Bereiche">
      ${tab('stats', 'compass', 'Übersicht', '')}
      ${tab('active', 'walk', 'Unterwegs', MT.busy ? '●' : '')}
      ${tab('collection', 'flag', 'Logbuch', h.length || '')}
      ${tab('friends', 'user', 'Freunde', ask ? `${ask} neu` : frCount || '')}
      ${tab('settings', 'sliders', 'App', '')}
    </div>`;
    if (slim) return tabs;
    const big = MT.profTab === 'stats' && !!AP.avatar?.cardHtml, C = 2 * Math.PI * 30, pic = p.avatar || AP.avatar?.photo?.();
    const top = `<div class="pr-top">
        <button type="button" class="prof-av pr-av ${proSt.active ? 'pro-ring' : ''}" id="pfEditAv" aria-label="Profil bearbeiten. Stufe ${rk.lvl}, ${rk.pct} % bis zur nächsten"><svg viewBox="0 0 68 68" aria-hidden="true"><circle cx="34" cy="34" r="30"/><circle cx="34" cy="34" r="30" class="v" stroke-dasharray="${((rk.pct / 100) * C).toFixed(1)} ${C.toFixed(1)}"/></svg>${pic ? `<img src="${pic}" alt="" />` : AP.ic('user', 24)}<i class="num">${rk.lvl}</i></button>
        <div class="pr-nm"><h1>${p.name && p.name !== 'Mein Alpen-Profil' ? `<span translate="no">${AP.esc(p.name)}</span>` : 'Mein Alpen-Profil'}${proSt.active ? ' <span class="pro-tag on">PRO</span>' : ''}</h1><div>${AP.esc([acc?.handle, rk.name].filter(Boolean).join(' · '))}</div></div>
        <button type="button" class="hero-soc-pill" id="pfLangPill" aria-label="Sprache">${(AP.i18n?.get?.() || 'de').toUpperCase()}</button>
        <button type="button" class="hero-soc-pill pr-ed" id="pfEditBtn" aria-label="Profil bearbeiten">${AP.ic('edit', 16)}</button>
      </div>`;
    const stats = `<div class="prof-stats prof-stats-4 hero-stats num">${MT.heroStats(h).map(([b, s]) => `<div class="ps-box"><b>${b}</b><small>${s}</small></div>`).join('')}</div>`;
    return `${big ? AP.avatar.cardHtml(top + stats) : `<div class="prof-head prof-hero prof-compact">${top}${stats}</div>`}
    ${tabs}`;
  };
  MT.statsTabHtml = (sheet) => {
    const p = MT.profile(), h = MT.history(), goal = Math.max(1, +p.goal || 20), y = LB.sel(), ly = LB.of(y), sum = LB.sum(ly), kinds = LB.byKind(ly);
    const rk = MT.rankInfo(h), bdgs = MT.badges(h, goal), regs = MT.visitedRegions(ly);
    const acc = AP.social?.account?.(), proSt = AP.pro?.status?.() || { active: false, label: 'Gratis' };
    const aboMap = { ga: 'GA', halb: 'Halbtax', voll: 'Ohne Abo' };
    const aboLbl = aboMap[AP.cost?.abo?.()] || 'Halbtax', homeNm = AP.home()?.name || 'Nicht gewählt';
    const totUpAll = h.reduce((a, x) => a + (+x.up || 0), 0), mhorn = (totUpAll / 4478).toFixed(totUpAll >= 4478 ? 1 : 2);
    // Ein Jahr: zwölf Monate. Alle Jahre: ein Balken pro Jahr
    const bars = y ? LB.months(y) : LB.years().slice(0, 12).reverse().map((q) => ({ lbl: String(q), full: String(q), ...LB.sum(LB.of(q)) })), top = Math.max(1, ...bars.map((m) => m.km));
    const best = (k) => ly.reduce((a, x) => ((x[k] || 0) > (a?.[k] || 0) ? x : a), null), rec = [['Längste Tour', best('km'), (x) => x.km.toFixed(1) + ' km'], ['Grösster Aufstieg', best('up'), (x) => '↑ ' + AP.fmtNum(x.up) + ' m'], ['Längste Zeit', best('min'), (x) => LB.dur(x.min)]].filter((r) => r[1]);
    const nY = LB.of(LB.thisYear()).length;
    const thisY = LB.sum(LB.of(LB.thisYear()));
    const gUp = Math.max(500, +p.goalUp || 15000), gKm = Math.max(10, +p.goalKm || 200), gPk = Math.max(1, +p.goalPk || 10);
    const pkNow = AP.summits?.verified?.()?.length || 0;
    const PR = AP.profil, yc = y || LB.thisYear(), ring = (l, cur, goalV, unit, col) => PR.ring((cur / goalV) * 100, l, AP.fmtNum(Math.round(cur)), `von ${AP.fmtNum(goalV)}${unit ? ' ' + unit : ''}`, col), st = PR.streak(h), nx = PR.next(rk, bdgs);
    // Alles Ausführliche steckt in eigenen Blättern, die Übersicht passt auf einen Bildschirm
    const SHEET = {
      ziele: ['Ziele und Nächstes', () => `<div class="card pr-sec">
        <div class="pr-h"><h2>Meine Ziele ${LB.thisYear()}</h2><button type="button" class="btn sm" id="stGoal">${AP.ic('edit', 15)} Anpassen</button></div>
        <div class="pr-rings">${ring('Touren', nY, goal, '', '#0E8A5F')}${ring('Aufstieg', thisY.up || 0, gUp, 'm', '#E0662B')}${ring('Distanz', thisY.km || 0, gKm, 'km', '#2A78D0')}${ring('Gipfel', pkNow, gPk, '', '#8A56C9')}</div>
        ${p.bio || p.motiv || (p.favAct && p.favAct !== 'Alles') ? `<p class="pr-bio">${p.bio ? AP.esc(p.bio) : ''}${p.favAct && p.favAct !== 'Alles' ? ` <span class="tag green">${AP.esc(p.favAct)}</span>` : ''}${p.motiv ? ` <span class="tag">${AP.esc(p.motiv)}</span>` : ''}</p>` : ''}
      </div>
      ${nx.length ? `<div class="card pr-sec"><div class="pr-h"><h2>Als Nächstes</h2></div><div class="pr-next">${nx.map((n) => `<div><span class="ov-qic">${AP.ic(n.ic, 20)}</span><div><b>${AP.esc(n.t)}</b><small class="num">${AP.esc(n.d)}</small><div class="progress"><i style="width:${n.pct}%"></i></div></div></div>`).join('')}</div></div>` : ''}`],
      kalender: ['Kalender', () => `${yearChips(false)}
      <div class="card pr-sec">
        <div class="pr-h"><h2>Kalender ${yc}</h2></div>
        <div class="pr-facts num"><div><b>${st.days}</b><small>${st.days === 1 ? 'aktiver Tag' : 'aktive Tage'} insgesamt</small></div><div><b>${st.weeks}</b><small>${st.weeks === 1 ? 'Woche' : 'Wochen'} in Folge</small></div><div><b>${st.best}</b><small>längste Serie in Wochen</small></div></div>
        ${PR.calHtml(yc, LB.of(yc))}
      </div>`],
      bilanz: ['Bilanz und Bestwerte', () => `${yearChips()}
      <div class="card ov-card">
        <b style="font-size:16px">Bilanz ${y || 'aller Jahre'}</b>
        <div class="ov-kv-grid num">
          <div class="ov-kv"><small>Touren &amp; Distanz</small><b>${AP.fmtNum(sum.n)} ${sum.n === 1 ? 'Tour' : 'Touren'} · ${AP.fmtNum(Math.round(sum.km))} km</b></div>
          <div class="ov-kv"><small>Aufstieg &amp; Zeit</small><b>↑ ${AP.fmtNum(sum.up)} m · ${AP.fmtNum(Math.round(sum.min / 60))} h</b></div>
          <div class="ov-kv"><small>Matterhorn (4'478 m)</small><b>${mhorn}× erklommen</b></div>
          <div class="ov-kv"><small>Startort &amp; Abo</small><b>${AP.esc(homeNm)} · ${aboLbl}</b></div>
        </div>
      </div>
      <div class="card ov-card">
        <div class="row" style="justify-content:space-between;margin-bottom:8px"><b style="font-size:14px">${y ? 'Monate ' + y : 'Alle Jahre'}</b><small class="muted">Kilometer</small></div>
        <div class="prof-bars lb-bars num" style="grid-template-columns:repeat(${bars.length},1fr)" role="img" aria-label="${AP.esc(bars.filter((m) => m.n).map((m) => `${m.full}: ${m.km.toFixed(0)} km`).join(', ') || 'Noch keine Touren')}">${bars.map((m) => `<div class="pb-col" title="${m.full}: ${m.n} ${m.n === 1 ? 'Tour' : 'Touren'}, ${m.km.toFixed(1)} km"><span class="pb-val">${m.km ? m.km.toFixed(0) : ''}</span><div class="pb-track"><i style="height:${m.km ? Math.max(6, Math.round((m.km / top) * 100)) : 0}%" class="${m.km ? 'on' : ''}"></i></div><small>${m.lbl}</small></div>`).join('')}</div>
      </div>
      ${kinds.length ? `<div class="card ov-card"><b style="font-size:14px">Nach Art</b><div class="lb-kinds num">${kinds.map((k) => `<div><span>${AP.esc(LB.kindName(k.k))}</span><span class="muted">${nTxt(k.n, 'Tour', 'Touren')}, ${k.km.toFixed(0)} km, ↑ ${AP.fmtNum(k.up)} m</span></div>`).join('')}</div></div>` : ''}
      ${rec.length ? `<div class="card ov-card"><b style="font-size:14px">Bestwerte ${y || 'aller Jahre'}</b><div class="lb-kinds num">${rec.map(([l, x, f]) => `<div><span>${l}<small class="muted">${AP.esc(x.name)}</small></span><b>${f(x)}</b></div>`).join('')}</div></div>` : ''}`],
      stufe: ['Stufe und Abzeichen', () => `<div class="card ov-card">
        <div class="row" style="justify-content:space-between;align-items:center">
          <div><b style="font-size:14.5px">Stufe ${rk.lvl}: ${AP.esc(rk.name)}</b><div class="muted" style="font-size:12px">${rk.next ? `Nächste Stufe: ${AP.esc(rk.next)} (${rk.pct} %)` : 'Höchste Stufe erreicht'}</div></div>
          <span class="tag green num">${AP.fmtNum(rk.pts)} Punkte</span>
        </div>
        <div class="progress" style="margin-top:8px"><i style="width:${rk.pct}%"></i></div>
        <p class="muted" style="margin:8px 0 0;font-size:12px">100 Punkte pro Tour, 8 pro Kilometer und 25 pro 100 m Aufstieg. Zählt alle Jahre.</p>
      </div>
      <div class="prof-sec-head"><b>Abzeichen (${bdgs.filter((b) => b.ok).length} von ${bdgs.length})</b><small class="muted">Alle Jahre</small></div>
      <div class="ach-grid">${bdgs.map((b) => `<div class="ach-card ${b.ok ? 'ok' : ''}">
        <div class="ach-ic">${AP.ic(b.ic, 18)}</div>
        <div class="ach-tx"><b>${AP.esc(b.n)}</b><small>${AP.esc(b.d)}</small><small class="num">${b.ok ? 'Erreicht' : `${AP.fmtNum(b.cur)} von ${AP.fmtNum(b.target)}`}</small>
          <div class="progress" style="margin-top:5px;height:5px"><i style="width:${b.pct}%"></i></div>
        </div>
      </div>`).join('')}</div>`],
      gebiete: ['Besuchte Wandergebiete', () => `<div class="card ov-card">
        <div class="row" style="justify-content:space-between;margin-bottom:8px"><b style="font-size:14px">Besuchte Wandergebiete</b>${AP.where?.list?.length ? `<small class="muted num">${regs.length} von ${AP.where.list.length}</small>` : ''}</div>
        ${regs.length ? `<div class="prof-badges">${regs.map((r) => `<span class="prof-bdg">${AP.esc(r.n)}</span>`).join('')}</div>` : '<p class="muted" style="margin:0;font-size:12.5px">Hier erscheinen die Gebiete deiner Touren, sobald eine Tour mit Ort im Logbuch steht.</p>'}
      </div>`]
    };
    if (sheet) return SHEET[sheet] && { title: SHEET[sheet][0], html: SHEET[sheet][1]() };
    const okB = bdgs.filter((b) => b.ok).length, n0 = nx[0], all = LB.sum(h), regAll = MT.visitedRegions(h).length, tile = (id, ic, t, v, sub, pct) => `<button type="button" class="pr-tile" data-sheet="${id}"><span class="ov-qic">${AP.ic(ic, 18)}</span><b>${t}</b><strong class="num">${v}</strong><small>${sub}</small>${pct == null ? '' : `<span class="progress" aria-hidden="true"><i style="width:${Math.min(100, Math.round(pct))}%"></i></span>`}</button>`;
    return `
      <div class="ov-quick-grid">
        <button type="button" class="ov-qcard" id="ovRecFree"><span class="ov-qic">${AP.ic('gps', 20)}</span><b>Aufzeichnen</b><small>GPS starten</small></button>
        <button type="button" class="ov-qcard" id="pfHeatmap"><span class="ov-qic">${AP.ic('map', 20)}</span><b>Meine Schweiz</b><small>Alle Spuren</small></button>
        <button type="button" class="ov-qcard" id="pfLoginPill"><span class="ov-qic">${AP.ic('user', 20)}</span><b>${acc ? 'Konto aktiv' : 'Konto'}</b><small>${acc ? AP.esc(acc.handle || 'Sicherung') : 'Freiwillig'}</small></button>
      </div>
      ${n0 ? `<button type="button" class="pr-nx" data-sheet="ziele"><span class="ov-qic">${AP.ic(n0.ic, 18)}</span><span><small>Als Nächstes</small><b>${AP.esc(n0.t)}</b></span>${AP.ic('next', 16)}</button>` : ''}
      <div class="pr-tiles">
        ${tile('ziele', 'flag', `Ziele ${LB.thisYear()}`, `${AP.fmtNum(nY)} von ${AP.fmtNum(goal)}`, 'Touren dieses Jahr', (nY / goal) * 100)}
        ${tile('stufe', 'star', `Stufe ${rk.lvl}`, `${okB} von ${bdgs.length}`, 'Abzeichen erreicht', rk.pct)}
        ${tile('kalender', 'calendar', 'Kalender', AP.fmtNum(st.days), st.days === 1 ? 'aktiver Tag' : 'aktive Tage')}
        ${tile('bilanz', 'ruler', 'Bilanz', `${AP.fmtNum(Math.round(all.km))} km`, `↑ ${AP.fmtNum(all.up)} m`)}
        ${tile('gebiete', 'map', 'Gebiete', AP.where?.list?.length ? `${regAll} von ${AP.where.list.length}` : AP.fmtNum(regAll), 'schon besucht')}
        ${tile('gipfel', 'peak', 'Gipfelbuch', AP.fmtNum(pkNow), 'mit GPS bestätigt')}
      </div>
      ${proSt.active ? '' : `<button type="button" class="prof-pro-bar ${proSt.active ? 'on' : ''}" id="pfProBtn" style="margin-top:12px">
        <span class="ppb-ic">${AP.ic('spark', 16)}</span>
        <span class="grow"><b>${proSt.active ? `All in Alps Pro aktiv · ${AP.esc(proSt.label)}` : 'All in Alps Pro · 7 Tage gratis testen'}</b><small>${proSt.active ? 'Offline-Karten, 7 Tage, 3D-Flug & Profi-Wetter aktiv' : 'Offline-Karten, 7-Tage-Planer, 3D-Flug & Profi-Wetter'}</small></span>
        ${AP.ic('next', 15)}
      </button>`}`;
  };
  // Ein Blatt mit allen Einzelheiten öffnen. Jahreswahl und Ziele wirken sofort
  MT.openSheet = (id, el) => {
    if (id === 'gipfel') { AP.summits?.open?.(); return; } const d = MT.statsTabHtml(id); if (!d) return;
    AP.modal('<div class="pr-sheet"></div>', (c, close) => {
      const draw = () => { const q = MT.statsTabHtml(id), b = AP.$('.pr-sheet', c); b.innerHTML = `<div class="pr-h"><h2>${q.title}</h2><button type="button" class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>${q.html}`; AP.$('[data-close]', b).onclick = close; AP.$$('[data-lbyear]', b).forEach((x) => (x.onclick = () => { AP.haptic?.(5); LB.year = +x.dataset.lbyear; draw(); })); AP.$$('[data-mon]', b).forEach((x) => (x.onclick = () => { const y = LB.sel() || LB.thisYear(); AP.profil.openMonth(y, +x.dataset.mon, LB.of(y)); })); const g = AP.$('#stGoal', b); if (g) g.onclick = () => MT.editProfile(() => MT.render(el)); }; draw();
    });
  };
  const bindProfileHead = (el) => {
    const eb = AP.$('#pfEditBtn', el), av = AP.$('#pfEditAv', el), pb = AP.$('#pfProBtn', el);
    const hm = AP.$('#pfHeatmap', el), gf = AP.$('#pfGoFriends', el), lp = AP.$('#pfLoginPill', el);
    AP.avatar?.bindCard?.(el, () => MT.render(el), () => { const h = MT.history(), rk = MT.rankInfo(h); return { name: MT.profile().name || 'Mein Alpen-Profil', sub: `Stufe ${rk.lvl}: ${rk.name}`, stats: MT.heroStats(h) }; });
    AP.$$('[data-sheet]', el).forEach((b) => (b.onclick = () => { AP.haptic?.(5); MT.openSheet(b.dataset.sheet, el); }));
    if (eb) eb.onclick = () => MT.editProfile(() => MT.render(el));
    if (av) av.onclick = () => MT.editProfile(() => MT.render(el));
    if (pb) pb.onclick = () => AP.pro?.open?.(null, () => MT.render(el));
    if (hm) hm.onclick = () => MT.showHeatmap();
    const lg = AP.$('#pfLangPill', el);
    if (lg && AP.i18n) lg.onclick = () => {
      AP.modal(`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px"><h2 style="margin:0">Sprache</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>${AP.i18n.pickerHtml()}`, (c, close) => {
        AP.i18n.bindPicker(c, () => { close(); MT.render(el); });
      });
    };
    const ovr = AP.$('#ovRecFree', el); if (ovr) ovr.onclick = () => { MT.profTab = 'active'; MT.startFree(); };
    if (gf) gf.onclick = () => { MT.profTab = 'friends'; MT.render(el); };
    if (lp) lp.onclick = () => AP.social?.openLogin?.(() => MT.render(el));
    AP.$$('[data-ptab]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      MT.profTab = b.dataset.ptab;
      MT.render(el);
    }));
  };
  AP.on('social', () => { if (AP.app.view === 'mytour' || AP.app.view === 'more') MT.render(AP.$('#view')); });
  AP.on('pro', () => { if (AP.app.view === 'mytour' || AP.app.view === 'more') MT.render(AP.$('#view')); if (AP.app.view === 'map') AP.more.mapView(AP.$('#view')); AP.map?.applyOverlays?.(); });
  MT.compressPhoto = (file) => new Promise((res, rej) => {
    const reader = new FileReader();
    reader.onerror = rej;
    reader.onload = () => {
      const img = new Image();
      img.onerror = rej;
      img.onload = () => {
        const max = 960;
        let w = img.width, h = img.height;
        if (w > max || h > max) { const s = max / Math.max(w, h); w = Math.round(w * s); h = Math.round(h * s); }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        res(cv.toDataURL('image/jpeg', 0.72));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
  // Kompakter EXIF-Leser (GPS-Koordinate + Aufnahmezeit aus JPEG, 0 Bibliotheken)
  MT.readPhotoMeta = async (file) => {
    try {
      const buf = await file.slice(0, 131072).arrayBuffer();
      const v = new DataView(buf);
      if (v.byteLength < 12 || v.getUint16(0, false) !== 0xFFD8) return { ll: null, t: file.lastModified || null };
      let off = 2;
      while (off + 4 < v.byteLength) {
        const mk = v.getUint16(off, false); off += 2;
        if (mk === 0xFFE1) {
          const len = v.getUint16(off, false);
          if (v.getUint32(off + 2, false) === 0x45786966) {
            const tiff = off + 8;
            const le = v.getUint16(tiff, false) === 0x4949;
            const u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le);
            const rat = (p) => { const d = u32(p + 4); return d ? u32(p) / d : 0; };
            const str = (p, n) => { let s = ''; for (let i = 0; i < n && p + i < v.byteLength; i++) { const c = v.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); } return s; };
            const ifd0 = tiff + u32(tiff + 4);
            let gpsOff = 0, exifOff = 0, dtStr = '';
            const n0 = u16(ifd0);
            for (let i = 0; i < n0; i++) {
              const e = ifd0 + 2 + i * 12;
              const tag = u16(e), cnt = u32(e + 4), val = u32(e + 8);
              if (tag === 0x8825) gpsOff = tiff + val;
              else if (tag === 0x8769) exifOff = tiff + val;
              else if (tag === 0x0132 && cnt >= 19) dtStr = str(tiff + val, 19);
            }
            if (exifOff && exifOff + 2 < v.byteLength) {
              const ne = u16(exifOff);
              for (let i = 0; i < ne; i++) {
                const e = exifOff + 2 + i * 12;
                if (u16(e) === 0x9003) dtStr = str(tiff + u32(e + 8), 19);
              }
            }
            let ll = null;
            if (gpsOff && gpsOff + 2 < v.byteLength) {
              let latRef = 'N', lonRef = 'E', lat = null, lon = null;
              const ng = u16(gpsOff);
              for (let i = 0; i < ng; i++) {
                const e = gpsOff + 2 + i * 12;
                const tag = u16(e), val = u32(e + 8);
                if (tag === 1) latRef = String.fromCharCode(v.getUint8(e + 8));
                else if (tag === 3) lonRef = String.fromCharCode(v.getUint8(e + 8));
                else if (tag === 2) { const p = tiff + val; lat = rat(p) + rat(p + 8) / 60 + rat(p + 16) / 3600; }
                else if (tag === 4) { const p = tiff + val; lon = rat(p) + rat(p + 8) / 60 + rat(p + 16) / 3600; }
              }
              if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) {
                ll = [+(lonRef === 'W' ? -lon : lon).toFixed(5), +(latRef === 'S' ? -lat : lat).toFixed(5)];
              }
            }
            let t = file.lastModified || null;
            const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(dtStr);
            if (m) t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
            return { ll, t };
          }
          off += len;
        } else if ((mk & 0xFF00) !== 0xFF00) break;
        else off += v.getUint16(off, false);
      }
    } catch {}
    return { ll: null, t: file.lastModified || null };
  };

  // Passende GPS-Koordinate für ein Foto auf dem Track bestimmen (zuerst der Ort im Bild, sonst die Aufnahmezeit)
  function matchPhotoLoc(meta, pts) {
    if (meta?.ll) return meta.ll;
    if (Array.isArray(pts) && pts.length) {
      if (meta?.t) {
        let best = null, bestD = Infinity;
        for (const p of pts) {
          if (!p[3]) continue;
          const d = Math.abs(p[3] - meta.t);
          if (d < bestD) { bestD = d; best = p; }
        }
        if (best && bestD < 10 * 60e3) return [best[0], best[1]];
      }
    }
    return null; // Ort nicht bekannt: lieber keinen Ort zeigen als einen erfundenen
  }

  let photoPins = [];
  MT.clearPhotoPins = () => { photoPins.forEach((m) => m.remove()); photoPins = []; };
  MT.showPhotoPins = (it) => {
    MT.clearPhotoPins();
    const map = AP.map?.gl;
    if (!map || !it?.photos?.length) return;
    const locs = Array.isArray(it.photoLocs) ? it.photoLocs : [];
    it.photos.forEach((src, i) => {
      const ll = locs[i];
      if (!ll) return;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'photo-pin';
      el.setAttribute('aria-label', `Tour-Foto ${i + 1} anzeigen`);
      el.innerHTML = `<img src="${src}" alt="Tour-Foto ${i + 1}" />`;
      el.onclick = (e) => {
        e.stopPropagation();
        AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(it.name || 'Tour-Foto')}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div><img src="${src}" alt="${AP.esc(it.name || 'Tour-Foto')}" style="width:100%;border-radius:14px;display:block;max-height:70vh;object-fit:contain;background:#000" />`);
      };
      photoPins.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(ll).addTo(map));
    });
  };

  MT.addPhoto = (id, cb) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = async () => {
      const f = inp.files?.[0]; inp.remove();
      if (!f) return;
      try {
        const [dataUrl, meta] = await Promise.all([MT.compressPhoto(f), MT.readPhotoMeta(f)]);
        const it = LB.get(id);
        if (!it) return;
        if ((it.photos?.length || 0) >= 6) return AP.toast('Pro Tour haben 6 Fotos Platz. Entferne zuerst eines.', 4500);
        const loc = matchPhotoLoc(meta, it.pts);
        const prevLocs = Array.isArray(it.photoLocs) ? it.photoLocs.slice() : new Array(it.photos?.length || 0).fill(null);
        prevLocs.push(loc);
        if (!(await LB.put({ ...it, photos: [...(it.photos || []), dataUrl], photoLocs: prevLocs }))) return AP.toast('Speicher voll. Lösche bitte ältere Fotos oder Touren.', 5000);
        AP.toast(loc ? 'Foto gespeichert, mit Ort auf der Karte' : 'Foto gespeichert. Im Bild steht kein Ort, darum fehlt es auf der Karte.');
        cb?.();
      } catch { AP.toast('Foto konnte nicht geladen werden'); }
    };
    inp.click();
  };
  MT.storyCard = async (id) => {
    const it = MT.history().find((x) => x.id === id);
    if (!it) return;
    const W = 1080, H = 1920;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const drawContent = () => {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath(); ctx.roundRect(72, 110, 310, 58, 29); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('ALL IN ALPS', 108, 149);
      const dt = new Date(it.start || Date.now()).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' });
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.font = '600 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(AP.i18n.t(dt), 76, 232);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 66px system-ui, -apple-system, sans-serif';
      const title = String(it.name || 'Alpentour').slice(0, 36);
      ctx.fillText(title, 72, 316, W - 144);

      const pts = it.pts || [];
      if (pts.length > 1) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of pts) {
          if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
        }
        const cos = Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
        const spanX = Math.max(1e-5, (maxX - minX) * cos), spanY = Math.max(1e-5, maxY - minY);
        const boxW = W - 220, boxH = 760, ox = 110, oy = 460;
        const sc = Math.min(boxW / spanX, boxH / spanY);
        const dx = ox + (boxW - spanX * sc) / 2, dy = oy + (boxH - spanY * sc) / 2;
        const px = (p) => [dx + (p[0] - minX) * cos * sc, dy + (maxY - p[1]) * sc];
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 22;
        ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = px(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
        ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 12;
        ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = px(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
        const [sx, sy] = px(pts[0]), [ex, ey] = px(pts[pts.length - 1]);
        ctx.fillStyle = '#22C55E'; ctx.beginPath(); ctx.arc(sx, sy, 18, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 5; ctx.stroke();
        ctx.fillStyle = '#F97316'; ctx.beginPath(); ctx.arc(ex, ey, 18, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 5; ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath(); ctx.roundRect(64, 1410, W - 128, 340, 42); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 3; ctx.stroke();
      const kmH = it.min > 0 ? ((it.km / it.min) * 60).toFixed(1) : '–';
      const stats = [
        [it.km.toFixed(1) + ' km', 'DISTANZ'],
        [(it.up ? AP.fmtNum(it.up) + ' m' : '–'), 'AUFSTIEG'],
        [it.min ? AP.fmtMin(it.min) : '–', 'DAUER'],
        [kmH + ' km/h', 'SCHNITT']
      ];
      stats.forEach(([v, l], idx) => {
        const col = idx % 2, r = Math.floor(idx / 2);
        const x = 120 + col * 460, y = 1515 + r * 145;
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 58px system-ui, -apple-system, sans-serif';
        ctx.fillText(v, x, y);
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.font = '700 24px system-ui, -apple-system, sans-serif';
        ctx.fillText(AP.i18n.t(l), x, y + 38);
      });
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = '600 26px system-ui, -apple-system, sans-serif';
      ctx.fillText(AP.i18n.t(it.pts?.length > 1 ? 'GPS aufgezeichnet mit All in Alps · Schweiz' : 'All in Alps · Schweiz'), 76, 1835);

      const url = cv.toDataURL('image/png');
      AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Story-Bild (9:16)</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
        <div class="story-prev"><img src="${url}" alt="Story-Vorschau" /></div>
        <div class="row" style="gap:8px;margin-top:12px">
          <button type="button" class="btn primary grow" id="stShare">${AP.ic('share', 17)} Teilen / Speichern</button>
          <button type="button" class="btn" id="stDl">${AP.ic('dl', 17)} PNG</button>
        </div>`, (c) => {
        const dl = () => { const a = document.createElement('a'); a.href = url; a.download = (it.name || 'all-in-alps-story').replace(/[^\w-]+/g, '_') + '.png'; a.click(); AP.toast('Story-Bild gespeichert'); };
        AP.$('#stDl', c).onclick = dl;
        AP.$('#stShare', c).onclick = async () => {
          try {
            const blob = await (await fetch(url)).blob();
            const file = new File([blob], 'all-in-alps-story.png', { type: 'image/png' });
            if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: it.name || 'Meine Tour' }); return; }
          } catch {}
          dl();
        };
      });
    };

    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0B253A'); g.addColorStop(0.55, '#133C55'); g.addColorStop(1, '#081822');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (it.photos?.length) {
      const img = new Image();
      img.onload = () => {
        const s = Math.max(W / img.width, H / img.height);
        const dw = img.width * s, dh = img.height * s;
        ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
        const ov = ctx.createLinearGradient(0, 0, 0, H);
        ov.addColorStop(0, 'rgba(6,18,28,0.68)'); ov.addColorStop(0.45, 'rgba(6,18,28,0.28)'); ov.addColorStop(1, 'rgba(6,18,28,0.82)');
        ctx.fillStyle = ov; ctx.fillRect(0, 0, W, H);
        drawContent();
      };
      img.onerror = drawContent;
      img.src = it.photos[it.photos.length - 1];
    } else drawContent();
  };

  let colMax = 20;
  // Jahr wählen: gilt für Logbuch und Erfolge
  const yearChips = (all = true) => { const ys = LB.years(), s = LB.sel(); return ys.length > 1 || LB.of(0).length ? `<div class="chips lb-years" role="group" aria-label="Jahr">${ys.map((y) => `<button type="button" class="chip sm ${s === y ? 'on' : ''}" aria-pressed="${s === y}" data-lbyear="${y}">${y}</button>`).join('')}${all ? `<button type="button" class="chip sm ${s === 0 ? 'on' : ''}" aria-pressed="${s === 0}" data-lbyear="0">Alle</button>` : ''}</div>` : ''; };
  MT.collectionHtml = () => {
    const y = LB.sel(), list = LB.of(y), all = LB.of(0).length, s = LB.sum(list);
    const add = `<div class="row lb-add"><button type="button" class="btn grow" id="colAdd">${AP.ic('plus', 17)} Tour eintragen</button><button type="button" class="btn grow" id="colImpGpx">${AP.ic('dl', 17)} GPX von Uhr laden</button></div>`;
    if (!all) return `${add}<p class="muted" style="margin:0 0 6px">Hier sammelst du deine gemachten Touren. Zeichne unterwegs mit GPS auf, trag eine Tour von Hand ein oder lade die GPX-Datei deiner Uhr. Auf jeder Tour-Seite gibt es dafür auch «Als gemacht eintragen».</p>`;
    return `${add}${yearChips()}
      <p class="muted num lb-sum">${list.length ? `${nTxt(s.n, 'Tour', 'Touren')}, ${s.km.toFixed(1)} km, ↑ ${AP.fmtNum(s.up)} m, ${LB.dur(s.min)}` : `${y}: noch keine Tour im Logbuch.`}</p>` + list.slice(0, colMax).map((it) => `
      <div class="col-card" data-hid="${AP.esc(it.id)}">
        <div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px">
          <div class="grow" style="min-width:0">
            <b class="col-name">${AP.esc(it.name || 'Tour')}</b>
            <div class="muted num" style="font-size:12.5px;margin-top:2px">${it.noTime ? 'Datum offen' : AP.esc(new Date(it.start).toLocaleDateString('de-CH', { day: 'numeric', month: 'short', year: 'numeric' }))} · ${it.km.toFixed(1)} km${it.up ? ` · ↑ ${AP.fmtNum(it.up)} m` : ''} · ${LB.dur(it.min)}</div>
            <div class="lb-tags">${LB.kindName(it.kind) ? `<span class="tag">${LB.kindName(it.kind)}</span>` : ''}<span class="tag ${it.src === 'hand' ? '' : 'green'}">${LB.srcName(it)}</span></div>
          </div>
          <button type="button" class="icon-btn" data-hedit="${AP.esc(it.id)}" aria-label="${AP.esc(it.name)} bearbeiten">${AP.ic('edit', 16)}</button>
        </div>
        ${it.note ? `<p class="lb-note" translate="no">${AP.esc(it.note)}</p>` : ''}
        ${it.photos?.length ? `<div class="col-photos">${it.photos.map((src, pi) => `<div class="col-ph"><img src="${AP.esc(src)}" alt="Tourfoto ${pi + 1}" /><button type="button" class="col-ph-x" data-hphdel="${AP.esc(it.id)}:${pi}" aria-label="Foto ${pi + 1} entfernen">${AP.ic('close', 12)}</button></div>`).join('')}</div>` : ''}
        <div class="col-acts">
          <button type="button" class="btn sm" data-hphoto="${AP.esc(it.id)}">${AP.ic('camera', 14)} Foto</button>
          <button type="button" class="btn sm" data-hshare="${AP.esc(it.id)}">${AP.ic('user', 14)} ${AP.social?.shared?.(it.id) ? 'Geteilt' : 'Freunden zeigen'}</button>
          <button type="button" class="btn sm" data-hstory="${AP.esc(it.id)}">${AP.ic('image', 14)} Story-Bild</button>
          ${it.pts?.length > 1 ? `<button type="button" class="btn sm" data-hfly="${AP.esc(it.id)}" title="3D-Flyover mit Höhenprofil">${AP.ic('globe', 14)} 3D-Replay</button>
          <button type="button" class="btn sm" data-hgpx="${AP.esc(it.id)}" title="Für Strava, Garmin, Apple Watch, Polar und Suunto">${AP.ic('watch', 14)} Strava / Uhr</button>
          <button type="button" class="icon-btn" data-hmap="${AP.esc(it.id)}" aria-label="${AP.esc(it.name)} auf der Karte zeigen">${AP.ic('map', 16)}</button>` : ''}
          ${it.key ? `<button type="button" class="icon-btn" data-tour="${AP.esc(it.key)}" aria-label="${AP.esc(it.name)} öffnen">${AP.ic('compass', 16)}</button>` : ''}
          <button type="button" class="icon-btn" data-hdel="${AP.esc(it.id)}" aria-label="${AP.esc(it.name)} aus dem Logbuch löschen">${AP.ic('trash', 16)}</button>
        </div>
      </div>`).join('') + (list.length > colMax ? `<button type="button" class="btn block" id="colMore">Weitere ${list.length - colMax} Touren zeigen</button>` : '');
  };
  const bindCollection = (el) => {
    const imp = AP.$('#colImpGpx', el);
    if (imp) imp.onclick = () => AP.pro.require('gpx', () => MT.importGpxToCollection(() => MT.render(el)));
    AP.$$('[data-hphoto]', el).forEach((b) => (b.onclick = () => MT.addPhoto(b.dataset.hphoto, () => MT.render(el))));
    AP.$$('[data-hstory]', el).forEach((b) => (b.onclick = () => AP.pro.require('story', () => MT.storyCard(b.dataset.hstory))));
    AP.$$('[data-hfly]', el).forEach((b) => (b.onclick = () => {
      const it = LB.get(b.dataset.hfly);
      if (!it?.pts?.length) return;
      AP.flyover?.play({ name: it.name, coords: it.pts, km: it.km, up: it.up, trackItem: it });
    }));
    AP.$$('[data-hgpx]', el).forEach((b) => (b.onclick = () => AP.pro.require('gpx', () => {
      const it = LB.get(b.dataset.hgpx);
      if (it?.pts?.length > 1) { MT.trackGpx(it); AP.toast('GPX gespeichert – bereit für Strava & Sportuhr'); }
    })));
    AP.$$('[data-hmap]', el).forEach((b) => (b.onclick = () => {
      const it = MT.history().find((x) => x.id === b.dataset.hmap);
      if (!it?.pts?.length) return;
      const coords = it.pts.map((p) => [p[0], p[1]]);
      AP.map.setData('track', AP.map.fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }]));
      MT.showPhotoPins(it);
      if (!AP.wide()) AP.panel.set('peek');
      AP.map.fit(coords);
    }));
    const ad = AP.$('#colAdd', el), mo = AP.$('#colMore', el);
    if (ad) ad.onclick = () => LB.edit(null, { kind: AP.settings.season === 'winter' ? 'winterhike' : 'hike' }, (r) => { LB.year = new Date(r.start).getFullYear(); MT.render(el); });
    if (mo) mo.onclick = () => { colMax += 40; MT.render(el); };
    AP.$$('[data-lbyear]', el).forEach((b) => (b.onclick = () => { AP.haptic(5); LB.year = +b.dataset.lbyear; colMax = 20; MT.render(el); }));
    AP.$$('[data-hedit]', el).forEach((b) => (b.onclick = () => { const it = LB.get(b.dataset.hedit); if (it) LB.edit(it, null, () => MT.render(el)); }));
    AP.$$('[data-hshare]', el).forEach((b) => (b.onclick = () => { const it = LB.get(b.dataset.hshare); if (it) AP.social.shareTour(it, () => MT.render(el)); }));
    AP.$$('[data-hphdel]', el).forEach((b) => (b.onclick = async () => {
      const [id, pi] = b.dataset.hphdel.split(':'), it = LB.get(id);
      if (!it?.photos) return;
      const back = it.photos.slice();
      const backLocs = Array.isArray(it.photoLocs) ? it.photoLocs.slice() : null;
      const nextLocs = backLocs ? backLocs.filter((_, i) => i !== +pi) : undefined;
      if (!(await LB.put({ ...it, photos: it.photos.filter((_, i) => i !== +pi), ...(nextLocs ? { photoLocs: nextLocs } : {}) }))) return AP.toast('Das Foto liess sich nicht entfernen');
      MT.render(el);
      AP.toast('Foto entfernt. Antippen holt es zurück.', 6000, async () => { const cur = LB.get(id); if (cur) { await LB.put({ ...cur, photos: back }); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); } });
    }));
    AP.$$('[data-hdel]', el).forEach((b) => (b.onclick = async () => {
      const rem = await LB.del(b.dataset.hdel);
      if (!rem) return AP.toast('Die Tour liess sich nicht löschen');
      MT.render(el);
      AP.toast('Tour gelöscht. Antippen holt sie zurück.', 6000, async () => { await LB.put(rem); if (AP.app.view === 'mytour') MT.render(AP.$('#view')); });
    }));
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
  // Reiter-Inhalte im ausgebauten Profil (sauber getrennt statt langer Liste)
  const restHtml = (favs, first) => {
    const h = MT.history().length, f = MT.favs().length, own = AP.store.get('own', []).length;
    if (MT.profTab === 'collection') {
      return MT.collectionHtml()
        + `<div style="margin-top:12px">${fold('mtFavF', 'heart', 'Merkliste', f ? nTxt(f, 'Tour', 'Touren') : 'Noch nichts gemerkt', `<div id="mtFavs">${favs}</div>`, !h)}`
        + fold('mtOwnF', 'route', 'Eigene Routen', own ? nTxt(own, 'Route', 'Routen') : 'Selber zeichnen oder GPX laden', MT.ownHtml(), false)
        + fold('mtOffF', 'dl', 'Für Funkloch gespeichert', AP.offline.sumTxt(), AP.offline.listHtml(), false) + '</div>';
    }
    if (MT.profTab === 'stats') {
      return MT.statsTabHtml();
    }
    if (MT.profTab === 'friends') {
      return AP.social ? AP.social.tabHtml() : '';
    }
    if (MT.profTab === 'settings') {
      return `<div class="card" style="padding:8px 12px">${AP.more.settingsHtml()}</div>`
        + `<button type="button" class="fold fold-btn" id="mHelp" style="margin-top:10px">${AP.ic('info', 19)}<span class="grow"><b>Hilfe</b><small>Fragen und Antworten, kurze Einführung</small></span>${AP.ic('next', 16)}</button>`;
    }
    return '';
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
    box.innerHTML = e ? row('check', 'Für Funkloch gespeichert', `Karte, Strecke & Profil · Stand ${new Date(e.at).toLocaleDateString('de-CH')}`, '<button type="button" class="btn sm" data-r="off">Erneuern</button>')
      : row('dl', 'Für Funkloch speichern', 'Sichert Karte, Strecke & Profil komplett ohne Netz.', '<button type="button" class="btn sm" data-r="off">Speichern</button>');
    AP.$('[data-r="off"]', box).onclick = (ev) => { const b = ev.currentTarget; AP.pro.require('offline', async () => { b.disabled = true; await AP.offline.saveTour(t, AP.$('#mtOffBox', el), plan.date >= AP.isoDate(new Date()) ? plan.date : undefined); drawOff(el, t, plan); }); };
  }
  // Text zum Weitergeben: Tour, Tag, ungefähre Zeiten (nur, was bekannt ist)
  MT.tellText = (t, plan) => {
    const day = new Date((plan.date || AP.isoDate(new Date())) + 'T12:00').toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long' });
    const x = MT.day(t, plan), T = AP.fmtTime;
    // Zwei Stunden Reserve nach der geplanten Rückkehr, auf die Viertelstunde gerundet
    const alarm = x && new Date(Math.ceil(((x.home || x.end).getTime() + 2 * 36e5) / 9e5) * 9e5);
    return AP.i18n.t(`Ich mache am ${day} die Tour «${t.name}»${t.fromTo ? ` (${t.fromTo})` : ''}: ${AP.fmtKm(t.km)}, ${AP.fmtMin(AP.data.time(t))} Gehzeit.${x ? ` Start etwa ${T(x.start)}, am Ziel etwa ${T(x.end)}${x.home ? `, zurück${AP.home() ? ` in ${AP.home().name}` : ''} etwa ${T(x.home)}` : ''}. Hörst du bis ${T(alarm)} nichts von mir und erreichst mich nicht, dann ruf die Rega (1414) oder 112 an.` : ` Falls ich mich bis am Abend${overnight(t, plan.date) ? ' des nächsten Tages' : ''} nicht melde, ruf mich bitte an.`}`);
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
  // Laufende Aufnahme auf der Profil-Seite: Stand, Knöpfe und der Weg zurück zur grossen Ansicht
  const liveCard = () => `<div class="card mt-live-head"><span class="live ${MT.armed ? 'armed' : MT.paused || MT.auto ? 'paused' : ''}"><i></i> ${MT.armed ? 'Bereit' : MT.paused ? 'Pause' : MT.auto ? 'Angehalten' : 'Aufnahme läuft'}</span><div id="mtLive"></div>
    <button type="button" class="btn primary block" id="mtOpenRec" style="margin-top:12px">${AP.ic('map', 17)} Zur Aufnahme</button>
    <div class="row" style="gap:8px;margin-top:8px">${MT.armed ? '' : `<button type="button" class="btn grow" id="mtPause">${MT.paused ? AP.ic('play', 16) + ' Weiter' : AP.ic('pause', 16) + ' Pause'}</button>`}<button type="button" class="btn grow" id="mtEnd">${MT.armed ? 'Abbrechen' : AP.ic('flag', 16) + ' Beenden'}</button></div></div>`;
  const bindLive = (el) => { AP.$('#mtOpenRec', el).onclick = () => { AP.haptic(6); MT.openRec(); }; const p = AP.$('#mtPause', el); if (p) p.onclick = () => MT.setPause(!MT.paused); AP.$('#mtEnd', el).onclick = () => MT.askStop(); MT.updateLive(); };
  MT.render = async (el) => {
    const my = ++renderSeq;
    const plan = MT.next(), last0 = !plan && AP.store.get('trkDone', null)?.pts?.length;
    const t = plan ? await MT.getTour(plan.key) : null;
    if (MT.favs().length && navigator.onLine !== false) await Promise.race([AP.where.load().catch(() => {}), new Promise((r) => setTimeout(r, 1200))]);
    const favs = await MT.favHtml();
    if (my !== renderSeq) return;
    if (AP.app.view !== 'mytour' && AP.app.view !== 'more') return;
    if (!MT.active) checkFavs();
    if (MT.profTab !== 'active') {
      el.innerHTML = `${MT.profileHeadHtml()}${restHtml(favs, true)}`;
      bindProfileHead(el); MT.bindOwn(el); bindCollection(el); bindFolds(el); AP.social?.bindTab?.(el, () => MT.render(el)); AP.offline.bindList(el, () => MT.render(el)); AP.more.bindSettings(el, () => MT.render(el));
      return;
    }
    if (!t) {
      if (MT.busy && MT.t?.free) {
        el.innerHTML = `${MT.profileHeadHtml(true)}${liveCard()}`;
        bindProfileHead(el); bindLive(el);
        return;
      }
      const off = plan && AP.data.unloaded(plan.key), nm = plan?.name ? `«${AP.esc(plan.name)}»` : 'Deine Tour';
      el.innerHTML = `${MT.profileHeadHtml()}
        <div class="card mt-empty"><b>${off ? `${nm} ist gerade nicht erreichbar` : plan ? `${nm} gibt es nicht mehr` : 'Unterwegs &amp; Aufzeichnen'}</b><p class="muted">${off ? 'Dein Plan bleibt gespeichert.' : 'Starte direkt eine freie GPS-Aufzeichnung oder wähle eine Tour mit Packliste und Routenführung.'}</p>
        ${off ? '<button class="btn block" id="mtAgain">Nochmals versuchen</button>' : ''}<div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn primary grow" id="mtRecFree">${AP.ic('gps', 17)} Tour aufzeichnen</button><button class="btn grow" id="mtFind">${AP.ic('compass', 17)} Tour suchen</button></div></div>`;
      if (off) AP.$('#mtAgain', el).onclick = (e) => { e.currentTarget.disabled = true; AP.netReset(); MT.render(el); };
      AP.$('#mtRecFree', el).onclick = () => { AP.haptic(8); MT.startFree(); };
      AP.$('#mtFind', el).onclick = () => { AP.haptic(6); AP.home() || AP.discover.regs().length ? AP.discover.showPlan() : AP.app.go('discover'); };
      bindProfileHead(el); MT.bindOwn(el); bindCollection(el); bindFolds(el);
      return;
    }
    const going = MT.busy;
    const past = !going && !!plan.date && plan.date < AP.isoDate(new Date()), dn = AP.store.get('trkDone', null), did = !going && dn?.key === plan.key && dn.pts?.length > 1 && isToday(AP.isoDate(new Date(dn.start)));
    const now0 = !going && !did && !past && isToday(plan.date), fin = did && MT.trackKm(dn.pts) >= t.km * 0.8;
    el.innerHTML = `${MT.profileHeadHtml(going)}
      <div class="row mt-head"><h2 class="grow">${going ? 'Unterwegs' : fin ? 'Geschafft' : did ? 'Tour gespeichert' : 'Nächste Tour'}</h2>${going ? '' : `<button type="button" class="btn ghost sm" id="mtDrop" aria-label="Diese Tour entfernen">${AP.ic('trash', 16)} Entfernen</button>`}</div>
      ${going ? liveCard() : ''}
      <button class="tcard" id="mtTour"${going ? ' style="margin-top:12px"' : ''}>
        <div class="t-title" style="padding-right:0">${AP.esc(t.name)}</div>
        <div class="t-from">${[AP.data.sub(t), AP.fmtDay(plan.date)].filter(Boolean).map(AP.esc).join(' · ')}</div>
        ${AP.tour.stats(t)}
        ${did ? '' : '<div id="mtWx"></div>'}
        <div class="muted" style="margin-top:8px">Antippen für Strecke, Anreise und Wetter</div>
      </button>
      ${now0 ? `<button class="btn primary block" id="mtGo" style="margin-top:12px">${AP.ic('walk', 18)} Tour starten</button>` : ''}
      ${going || did || past ? '' : '<div class="card mt-bar" id="mtBar"></div>'}
      ${going || did ? '' : '<div id="mtBetter"></div>'}
      ${past ? `<div class="notice warn" style="margin-top:8px">${AP.ic('clock')}<span>Der geplante Tag (${AP.esc(AP.fmtDay(plan.date))}) ist vorbei.</span></div>
      <div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn primary grow" id="mtDay">${AP.ic('calendar', 18)} Tag ändern</button><button type="button" class="btn" id="mtToday">Heute machen</button></div>` : ''}
      ${did ? '<div id="mtBack"></div>' : ''}
      ${going || did || past ? '' : `<h3>${AP.ic('flag')} Vorbereitung</h3>
      <div class="card mt-ready"><div id="mtTrip"></div><div id="mtOffRow"></div><div id="mtOffBox"></div>${row('watch', 'Auf Sportuhr / GPX', 'Für Garmin, Apple Watch, Polar & Suunto', '<button type="button" class="btn sm" id="mtWatchGpx">GPX laden</button>')}${row('share', 'Jemandem Bescheid geben', 'Tour, Rückkehr und Notfall-Zeit', '<button type="button" class="btn sm" id="mtTell">Teilen</button>')}${row('clock', 'In den Kalender', overnight(t, plan.date) ? 'Tag und Tour' : 'Mit Abfahrt und Umkehrzeit', '<button type="button" class="btn sm" id="mtCal">Eintragen</button>')}</div>`}
      ${going ? `<label class="switch-row"><input type="checkbox" id="mtWake" ${MT.wakeOn() ? 'checked' : ''}><span><b>Display wachhalten</b><small>Bildschirm bleibt an, solange «Unterwegs» läuft</small></span></label>` : ''}
      ${going ? '' : (past ? '' : fold('mtPackF', 'backpack', 'Packliste', '', '<div id="mtPack"></div>', true)) + (going ? '' : restHtml(favs))}
      ${fin ? `<button class="btn ghost block" id="mtGo" style="margin-top:12px">${AP.ic('walk', 18)} Doch weiter aufzeichnen</button>` : now0 || past || going ? '' : `<div class="cta-space" aria-hidden="true"></div>
      <div class="sticky-cta"><button class="btn block" id="mtGo">${AP.ic('walk', 18) + (did ? ' Weiter aufnehmen' : ' Schon heute starten')}</button></div>`}`;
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
    if (AP.$('#mtTrip', el)) {
      loadTrip(el, t, plan); drawOff(el, t, plan);
      AP.$('#mtTell', el).onclick = () => tell(t, MT.get() || plan);
      AP.$('#mtCal', el).onclick = () => toCal(t, MT.get() || plan);
      const wg = AP.$('#mtWatchGpx', el);
      if (wg) wg.onclick = () => AP.pro.require('gpx', async () => { const c = MT.coords || (await AP.tour.geometry(t).catch(() => t.g)); if (c?.length > 1) { AP.tour.download(t.name, AP.tour.gpxXml(t.name, c)); AP.toast('GPX für Sportuhr geladen'); } });
    }
    if (going) bindLive(el);
    if (did) drawBack();
    bindProfileHead(el); bindFolds(el); bindMeGrid(el); bindCollection(el); if (!going) AP.more.bindSettings(el, () => MT.render(el));
    const ask = (title, yes, fn) => AP.modal(`<h2 style="margin:0 0 8px">${title}</h2><p class="muted">Die Aufzeichnung deiner Spur hört dann auf.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Weiter unterwegs</button><button class="btn danger grow" id="askYes">${yes}</button></div>`, (c, close) => { AP.$('#askYes', c).onclick = () => { close(); fn(); }; });
    // Aus Versehen beendet: am gleichen Track weiterschreiben
    const more = () => { track = dn.pts.map((p) => p.slice()); along = null; const z = track[track.length - 1][3] || Date.now(); MT.startAt = track[0][3] || dn.start; MT.gapMs = R.pauseMs(track) + Math.max(0, Date.now() - z); MT.armed = MT.paused = false; MT.auto = ''; MT.pausedAt = 0; fed = z; gapNext = true; AP.store.set('going', t.key); MT.start(t, true); };
    const gb = AP.$('#mtGo', el); if (gb) gb.onclick = () => (did ? more() : begin());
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

  // ---------- 3.59 / 4.00: Plugins der Android-App (Capacitor) ----------
  const plug = (name) => { try { const C = window.Capacitor; if (!AP.isNative || !C?.registerPlugin) return null; if (C.isPluginAvailable && !C.isPluginAvailable(name)) return null; return C.registerPlugin(name); } catch { return null; } };
  MT.nativeTracker = () => (MT._nt !== undefined ? MT._nt : (MT._nt = plug('NativeTracker')));
  MT.bgGeo = () => (MT._bg !== undefined ? MT._bg : (MT._bg = plug('BackgroundGeolocation')));
  MT.keepAwake = () => (MT._ka !== undefined ? MT._ka : (MT._ka = plug('KeepAwake')));

  const slimBar = (cls, txt, go) => {
    let bar = document.getElementById('liveTrackBar');
    document.body.classList.toggle('rec-bar', !!cls);
    if (!cls) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('button'); bar.id = 'liveTrackBar'; bar.type = 'button';
      bar.innerHTML = '<i class="ltb-dot"></i><span class="ltb-txt"></span><span class="ltb-go"></span>';
      bar.onclick = () => { AP.haptic?.(6); MT.openRec(); };
      document.body.appendChild(bar);
    }
    bar.className = 'live-track-bar ' + cls;
    bar.children[1].textContent = txt; bar.children[2].textContent = go;
    bar.setAttribute('aria-label', `${txt}. Aufnahme öffnen`);
  };
  let shownTitle = document.title;
  function updateNativeBanner(subtitle, alertLvl) {
    // 1. Android-Statusleiste: sichtbar, auch wenn die App zu ist
    const nt = MT.nativeTracker(), name = MT.t?.name && !MT.t.free ? MT.t.name : '';
    if (nt && MT.busy) nt.update({ title: MT.armed ? `Bereit${name ? ': ' + name : ''}` : `Aufnahme läuft${name ? ': ' + name : ''}`, subtitle }).catch(() => {});
    // 2. Titel des Browser-Tabs
    if (MT.busy) { if (!/^[●○]/.test(document.title)) shownTitle = document.title; document.title = `${MT.armed ? '○' : '●'} ${subtitle}`; }
    else if (/^[●○]/.test(document.title)) document.title = shownTitle || 'All in Alps';
    // 3. Balken in der App, wenn die Aufnahme verkleinert ist
    if (!MT.busy || MT.recOpen) slimBar(); else slimBar((MT.armed ? 'armed' : MT.paused || MT.auto ? 'paused' : 'live') + (alertLvl ? ' ' + alertLvl : ''), subtitle, 'Öffnen');
  }

  // ---------- Unterwegs ----------
  const R = AP.rec;
  let gpsMsg = 0, cum = null, track = [], last = null, along = null, offWarned = false, eles = null, lastSave = 0;
  let gpsErr = '', tick = null, clockT = null, wantFollow = false, backTry = 0, lateWarned = false, turnWarned = false, offN = 0;
  let armSt = {}, armInfo = null, win = [], gapNext = false, fed = 0, noDrive = false, water = null, driveSt = {};
  Object.defineProperty(MT, 'busy', { get: () => MT.watch != null });
  MT.armed = false; MT.recOpen = false; MT.auto = '';
  MT.trackKm = (pts) => R.km(pts);
  MT.wakeOn = () => AP.store.get('wake', true) !== false;
  const releaseWake = () => { try { MT.lock?.release(); } catch {} MT.lock = null; try { MT.keepAwake()?.allowSleep(); } catch {} };
  MT.setWake = (on) => { AP.store.set('wake', !!on); if (on && MT.active) lockScreen(); else releaseWake(); };
  async function lockScreen() {
    if (!MT.wakeOn() || !MT.active || document.hidden) return;
    const ka = MT.keepAwake();
    if (ka) { try { await ka.keepAwake(); return; } catch {} }
    try { if (navigator.wakeLock && !MT.lock) { MT.lock = await navigator.wakeLock.request('screen'); MT.lock.addEventListener?.('release', () => { MT.lock = null; }); } } catch { MT.lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && MT.busy) { lockScreen(); syncNativePoints(true); MT.updateLive(); } });

  const drawTrack = () => AP.map.setData('track', AP.map.fc(R.segs(track).map((s) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: s }, properties: {} }))));
  MT.redrawTrack = drawTrack;
  const persist = (force) => {
    if (!force && Date.now() - lastSave < 10000) return;
    lastSave = Date.now();
    AP.store.set('trk', { key: MT.t?.key, name: MT.t?.name, free: !!MT.t?.free, start: MT.startAt, pts: track, along, armed: MT.armed, paused: MT.paused, pausedAt: MT.pausedAt || 0, gapMs: MT.gapMs || 0, auto: MT.auto, noDrive, at: Date.now() });
  };
  // Dauer ohne Pausen
  MT.recMs = () => Math.max(0, (MT.paused || MT.auto ? MT.pausedAt || Date.now() : Date.now()) - (MT.startAt || Date.now()) - (MT.gapMs || 0));
  function prep(t) {
    // Die genaue Linie dieser Tour holen, falls sie noch nicht da ist (nie die einer anderen Tour nehmen)
    if (MT._lineKey !== t.key) {
      MT.coords = null;
      AP.tour.geometry(t).then((g) => { if (MT.t !== t || !(g?.length > 1)) return; MT.coords = g; MT._lineKey = t.key; prep(t); if (MT.recOpen) AP.map.showRoute(g, t); MT.updateLive(); }).catch(() => {});
    }
    const c = MT.coords?.length > 1 ? MT.coords : t.g;
    cum = AP.data.cum(c);
    // Höhen entlang der Route für die verbleibenden Höhenmeter
    eles = null;
    const pr = AP.tour.cur?.t?.key === t.key ? AP.tour.cur.prof : null;
    if (pr) eles = AP.tour.elevations(c, pr);
    else AP.tour.profile(c).then((p) => { if (MT.t === t) eles = AP.tour.elevations(c, p); }).catch(() => AP.offline.tourPack(t.key).then((pk) => { if (pk?.prof && MT.t === t) eles = AP.tour.elevations(c, pk.prof); }).catch(() => {}));
    // Wasserstellen am Weg gleich jetzt holen, solange es noch Empfang gibt
    if (!water || water.key !== t.key) { water = null; if (!AP.water?.isDry(null, t)) AP.water?.list(t, c).then((l) => { if (MT.t === t) { l.key = t.key; water = l; MT.updateLive(); } }).catch(() => {}); }
  }
  const BAD_ACC = R.BAD; // schlechter als ±80 m: zeigen, aber nicht aufzeichnen und nicht als «abseits» werten
  const routeOf = () => (MT.t?.free ? null : MT.coords?.length > 1 ? MT.coords : MT.t?.g);

  // Jeder neue Standort läuft hier durch, ob vom Browser oder vom Android-Dienst
  function feed(q) {
    if (q.at <= fed) return false;
    fed = q.at;
    if (MT.armed) {
      armInfo = R.arm(armSt, q, routeOf());
      if (armInfo.go) goLive(armInfo.pts);
      return true;
    }
    if (MT.paused || !(q.acc <= BAD_ACC)) return false;
    if (MT.auto) { // nach einer Fahrt: weiter, sobald wieder zu Fuss
      const a = R.arm(driveSt, q, null); if (!a.go) return false;
      endPause(a.pts[0].at); AP.haptic(120); AP.toast('Du gehst wieder zu Fuss. Die Aufnahme läuft weiter.', 4500);
      gapNext = true; a.pts.forEach(put); return true;
    }
    win.push(q); while (win.length > 2 && q.at - win[0].at > 150e3) win.shift();
    if (!noDrive) {
      const since = R.drive(win);
      if (since) {
        if (R.fast(MT.t)) { if (MT.t.free && !MT.askDrive) { MT.askDrive = since; AP.haptic(120); } }
        else { pauseDrive(since); return true; }
      }
    }
    return put(q);
  }
  const put = (q) => {
    const ok = R.add(track, [+q.ll[0].toFixed(6), +q.ll[1].toFixed(6), q.alt != null ? Math.round(q.alt) : null, q.at], q.acc, gapNext);
    if (ok) gapNext = false;
    return ok;
  };
  function pauseDrive(since) {
    track = track.filter((p) => p[3] < since || p === track[0]);
    MT.auto = 'drive'; MT.askDrive = 0; MT.pausedAt = since; driveSt = {}; win = [];
    AP.haptic(200); drawTrack(); persist(true);
  }
  const endPause = (at) => { if (MT.pausedAt) MT.gapMs = (MT.gapMs || 0) + Math.max(0, at - MT.pausedAt); MT.pausedAt = 0; MT.auto = ''; MT.paused = false; win = []; persist(true); };
  MT.setPause = (on) => {
    if (!MT.active || MT.paused === on) return;
    AP.haptic(12);
    if (on) { MT.paused = true; if (!MT.auto) MT.pausedAt = Date.now(); MT.auto = ''; } else { endPause(Date.now()); gapNext = track.length > 0; }
    persist(true); MT.updateLive(); if (AP.app.view === 'mytour' && !MT.recOpen) MT.render(AP.$('#view'));
  };
  // Aus «Bereit» wird «Aufnahme läuft»
  function goLive(pts) {
    MT.armed = false; armInfo = null; armSt = {}; win = [];
    MT.startAt = pts?.length ? pts[0].at : Date.now(); MT.gapMs = 0; MT.pausedAt = 0; track = []; along = null; gapNext = false;
    pts?.forEach(put);
    AP.store.set('going', MT.t.key);
    AP.haptic(200); AP.toast('Los geht es. Die Aufnahme läuft.', 4000);
    wantFollow = true; lockScreen(); drawTrack(); persist(true); setTicks();
    if (AP.app.view === 'mytour' && !MT.recOpen) MT.render(AP.$('#view'));
    MT.updateLive();
  }
  MT.recordNow = () => { if (MT.armed) goLive(last && Date.now() - last.at < 60e3 && last.acc <= BAD_ACC ? [last] : null); };

  let syncing = null, nativeAt = 0, syncAt = 0;
  function syncNativePoints(force) {
    const nt = MT.nativeTracker();
    if (!nt || !MT.busy) return Promise.resolve();
    if (syncing) return syncing;
    if (!force && Date.now() - syncAt < 4000) return Promise.resolve();
    syncAt = Date.now();
    syncing = nt.getPoints().then((res) => {
      let ch = false, l = null;
      for (const p of res?.points || []) {
        if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat) || !p.t) continue;
        nativeAt = Math.max(nativeAt, p.t); if (p.t <= fed) continue;
        l = { ll: [p.lon, p.lat], acc: p.acc ?? 25, alt: Number.isFinite(p.alt) ? p.alt : null, at: p.t };
        ch = feed(l) || ch;
      }
      if (l && (!last || l.at >= last.at)) last = l;
      if (ch && MT.active) { drawTrack(); persist(true); }
      if (l) MT.updateLive();
    }).catch(() => {}).finally(() => { syncing = null; });
    return syncing;
  }
  async function onFix(p) {
    const q = { ll: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, alt: p.coords.altitude, at: Math.min(Date.now(), p.timestamp > 1e12 ? p.timestamp : Date.now()) };
    if (last && q.at < last.at) q.at = Date.now();
    last = q; gpsErr = '';
    AP.map.setMe(last.ll);
    if (AP.map.me) { AP.map.me.ll = last.ll; AP.map.me.acc = last.acc; AP.map.me.t = Date.now(); }
    if (wantFollow && last.acc <= BAD_ACC && MT.t && MT.recOpen && !MT.armed) {
      wantFollow = false;
      if (AP.map.follow || AP.map.watch()) { AP.map.setFollow('follow'); AP.map.gl?.flyTo({ center: last.ll, zoom: Math.max(AP.map.gl.getZoom(), 15), padding: AP.map.padding(), duration: 1200 }); }
    }
    // In der Android-App zählen die Punkte des Dienstes: Er läuft auch bei gesperrtem Bildschirm. Der Browser springt nur ein, wenn von dort nichts kommt
    if (MT.nativeTracker()) { await syncNativePoints(); if (!MT.busy) return; if (Date.now() - nativeAt < 45e3) { MT.updateLive(); return; } }
    if (feed(q) && MT.active) { drawTrack(); persist(track.length <= 2); }
    MT.updateLive();
  }
  const setTicks = () => {
    clearInterval(tick); clearInterval(clockT);
    tick = setInterval(() => { if (!document.hidden) MT.updateLive(); syncNativePoints(true); }, 15e3);
    clockT = setInterval(() => { if (document.hidden || !MT.recOpen || !MT.active) return; const e = AP.$('#rvClock'); if (e) e.textContent = R.clock(MT.recMs()); }, 1000);
  };
  MT.startFree = () => {
    const dt = new Date().toLocaleDateString('de-CH', { day: 'numeric', month: 'short' });
    MT.start({ key: 'free:' + Date.now().toString(36), name: `Wanderung ${dt}`, free: true, g: [], km: 0, up: 0, dn: 0, min: 0 });
  };
  /* Start heisst zuerst «Bereit»: Die Aufnahme beginnt von allein, sobald jemand am Start der Tour losgeht.
     resume = eine Aufnahme (oder das Warten) weiterführen, zum Beispiel nach dem Neuladen. */
  MT.start = (t, resume) => {
    if (!navigator.geolocation && !MT.nativeTracker()) return AP.toast('GPS nicht verfügbar');
    if (MT.busy && !resume) { MT.openRec(); return; }
    MT.t = t;
    if (!resume) { track = []; along = null; MT.startAt = 0; MT.gapMs = 0; MT.pausedAt = 0; MT.paused = false; MT.auto = ''; MT.askDrive = 0; noDrive = false; MT.armed = true; armSt = {}; armInfo = null; fed = 0; AP.store.set('going', t.key); }
    MT.profTab = 'active';
    if (!t.free) prep(t); else { cum = null; water = null; }
    offWarned = false; lateWarned = false; turnWarned = false; offN = 0; gpsErr = ''; backTry = 0; win = []; wantFollow = true;
    setTicks();
    const webWatch = () => navigator.geolocation.watchPosition(onFix, (e) => {
      if (e.code === 1) { gpsErr = 'denied'; MT.updateLive(); return; }
      if (Date.now() - gpsMsg > 180000 && (!last || Date.now() - last.at > 60000)) { gpsMsg = Date.now(); MT.updateLive(); }
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    const nt = MT.nativeTracker();
    const bg = MT.bgGeo();
    if (nt) {
      const w = (MT.watch = { nt: true, web: null });
      nt.start({ title: MT.armed ? `Bereit: ${t.free ? 'Aufnahme' : t.name}` : `Aufnahme läuft: ${t.name || 'Tour'}`, subtitle: MT.armed ? 'Beginnt, sobald du losgehst' : 'Antippen öffnet die App' }).catch(() => {});
      w.web = webWatch();
    } else if (bg) {
      const w = (MT.watch = { bg: null });
      bg.addWatcher({ backgroundTitle: 'All in Alps zeichnet deine Tour auf', backgroundMessage: 'Antippen öffnet die App. Beenden in der Aufnahme.', requestPermissions: true, stale: false, distanceFilter: 5 }, (loc, err) => {
        if (err) {
          if (err.code === 'NOT_AUTHORIZED') { gpsErr = 'denied'; MT.updateLive(); AP.toast('Standort nicht freigegeben: in den Einstellungen «Genauer Standort» erlauben', 9000, () => { try { bg.openSettings(); } catch {} }); }
          return;
        }
        if (loc && MT.watch === w) onFix({ timestamp: loc.time, coords: { longitude: loc.longitude, latitude: loc.latitude, accuracy: loc.accuracy, altitude: loc.altitude } });
      }).then((id) => { if (MT.watch === w) w.bg = id; else bg.removeWatcher({ id }).catch(() => {}); })
        .catch(() => { if (MT.watch === w) MT.watch = webWatch(); });
      if (!AP.store.get('bgHint', false)) { AP.store.set('bgHint', true); setTimeout(() => AP.toast('Tipp: In den Android-Einstellungen bei All in Alps «Akku: nicht eingeschränkt» wählen, damit die Aufzeichnung nie stoppt.', 10000), 2500); }
    } else MT.watch = webWatch();
    lockScreen();
    persist(true);
    drawTrack();
    MT.openRec();
    // Der letzte bekannte Standort zeigt sofort, wie weit es noch ist
    if (MT.armed && !last && AP.map.me && Date.now() - AP.map.me.t < 60e3) last = { ll: AP.map.me.ll, acc: AP.map.me.acc, alt: null, at: AP.map.me.t };
    MT.updateLive();
  };
  // discard = nicht speichern (auch, wenn noch gar nichts begonnen hat)
  MT.stop = async (silent, discard) => {
    const was = MT.active, wasArmed = MT.armed;
    if (was && MT.nativeTracker()) await syncNativePoints(true);
    clearInterval(tick); clearInterval(clockT); tick = clockT = null; wantFollow = false;
    if (MT.busy && AP.map.follow) AP.map.setFollow(null);
    if (MT.watch != null && typeof MT.watch === 'object') {
      if (MT.watch.nt) MT.nativeTracker()?.stop().catch(() => {});
      if (MT.watch.web != null) navigator.geolocation.clearWatch(MT.watch.web);
      if (MT.watch.bg) MT.bgGeo()?.removeWatcher({ id: MT.watch.bg }).catch(() => {});
    }
    else if (MT.watch != null) navigator.geolocation.clearWatch(MT.watch);
    MT.watch = null; MT.armed = false; MT.paused = false; MT.auto = ''; MT.askDrive = 0; MT.pausedAt = 0; armInfo = null; last = null;
    releaseWake();
    AP.store.set('going', null);
    const few = was && track.length <= 1;
    let saved = null, kept = false;
    if (few && !silent && !discard) AP.toast('Aufnahme beendet. Für eine Spur war es zu kurz.', 4500);
    if (was && !discard && track.length > 1) {
      const doneRec = { key: MT.t?.key, name: MT.t?.name, start: MT.startAt, pts: track };
      kept = AP.store.set('trkDone', doneRec);
      saved = await LB.addTrack(doneRec);
      AP.pace?.invalidate?.();
      AP.summits?.verifyTrack?.(track);
      if (!saved) AP.toast(kept ? 'Das Logbuch ist voll. Antippen speichert die Spur als GPX-Datei.' : 'Speichern ging nicht. Antippen sichert die Spur als GPX-Datei.', 20000, () => MT.trackGpx(doneRec));
    }
    // Die laufende Spur erst löschen, wenn sie woanders sicher liegt
    if (!was || few || saved || kept || discard) AP.store.set('trk', null);
    track = []; along = null; water = null;
    closeRec();
    updateNativeBanner('');
    AP.map.setData('track', AP.map.fc([]));
    if (saved && !silent) { LB.year = null; AP.toast('Tour im Logbuch gespeichert'); }
    if (wasArmed && !silent) AP.toast('Aufnahme abgebrochen');
    if (AP.app.view === 'mytour') MT.render(AP.$('#view')); else if (was && !silent) AP.app.go('mytour');
  };
  MT.askStop = () => {
    if (MT.armed) return MT.stop();
    const km = R.km(track);
    AP.modal(`<h2 style="margin:0 0 6px">Aufnahme beenden?</h2><p class="muted" style="margin:0">${km.toFixed(1)} km in ${AP.fmtMin(Math.max(1, Math.round(MT.recMs() / 60e3)))}. Deine Spur kommt ins Logbuch, nur auf diesem Gerät.</p>
      <button type="button" class="btn primary block" id="stSave" style="margin-top:14px">${AP.ic('check', 18)} Beenden und speichern</button>
      <button type="button" class="btn block" data-close style="margin-top:8px">Weiter aufnehmen</button>
      <button type="button" class="btn ghost block" id="stDrop" style="margin-top:8px">Nicht speichern</button>`, (c, close) => {
      AP.$('#stSave', c).onclick = () => { close(); MT.stop(); };
      const d = AP.$('#stDrop', c); d.onclick = () => { if (d._sure) { close(); MT.stop(false, true); return; } d._sure = 1; d.textContent = 'Wirklich verwerfen? Nochmals antippen'; d.classList.add('danger'); };
    });
  };

  // ---------- Aufnahme-Ansicht: Karte, drei Zahlen, sonst nichts ----------
  MT.openRec = () => {
    if (!MT.busy || MT.recOpen) return;
    MT.recOpen = true; document.body.classList.add('rec-on');
    let v = AP.$('#recView');
    if (!v) { v = document.createElement('section'); v.id = 'recView'; v.setAttribute('aria-label', 'Aufnahme'); document.body.appendChild(v); }
    v.innerHTML = ''; v._k = '';
    AP.layerPush(MT.minRec);
    const c = routeOf(); AP.map.showTours?.([]); if (c?.length > 1) AP.map.showRoute(c, MT.t);
    slimBar(); MT.updateLive(); setTimeout(() => { AP.map.gl?.resize?.(); if (MT.armed && c?.length > 1) AP.map.fit(last && AP.dist(last.ll, c[0]) < 8000 ? [last.ll, ...c.slice(0, 2)] : c, { maxZoom: 15.5 }); }, 60);
  };
  const closeRec = (fromPop) => { if (!MT.recOpen) return; MT.recOpen = false; document.body.classList.remove('rec-on'); AP.$('#recView')?.remove(); if (fromPop !== true) AP.layerDone(MT.minRec); setTimeout(() => AP.map.gl?.resize?.(), 60); };
  MT.minRec = (fromPop) => { closeRec(fromPop); if (MT.busy) MT.updateLive(); };
  // «Mehr»: die ausführliche Seite mit Rückfahrt, Umkehrzeit und Einstellungen
  MT.moreRec = () => { MT.profTab = 'active'; closeRec(); const go = () => (AP.app.view === 'mytour' ? MT.render(AP.$('#view')) : AP.app.go('mytour')); if (!AP.whenSettled(go)) go(); if (!AP.wide()) AP.panel.set('half'); };

  // x = { cls, clock, state, sub, vals: [[Zahl, Wort]], bar, note, alert: { l, ic, t, x, b: [Text, Funktion] }, main: [Text, Symbol, Funktion], stop }
  function drawRec(x) {
    const v = AP.$('#recView'); if (!v || !MT.recOpen) return;
    const k = x.cls;
    if (v._k !== k) {
      v._k = k; v.className = k;
      v.innerHTML = `<div class="rv-top">
          <div class="rv-state" role="status"><i class="rv-dot"></i><span id="rvState"></span>${k === 'armed' ? '' : '<b class="num" id="rvClock"></b>'}</div>
          <button type="button" class="rv-min" id="rvMin" aria-label="Aufnahme verkleinern, die App benutzen"><span class="rv-chev">${AP.ic('next', 24)}</span></button>
          <div class="rv-alert" id="rvAlert" aria-live="assertive"></div>
        </div>
        <div class="rv-sheet"><div class="rv-sub" id="rvSub"></div><div class="rv-vals num" id="rvVals"></div><div id="rvBar"></div><p class="rv-note" id="rvNote"></p>
          <div class="rv-btns"><button type="button" class="btn rv-main" id="rvMain"></button><button type="button" class="btn rv-stop" id="rvStop"></button></div>
          <div class="rv-foot"><button type="button" class="rv-sos" id="rvSos">${AP.ic('sos', 18)} Notruf</button><button type="button" id="rvLoc" aria-label="Mein Standort">${AP.ic('locate', 18)} Standort</button><button type="button" id="rvRep" aria-label="Weg melden">${AP.ic('flag', 18)} Melden</button><button type="button" id="rvMore">${AP.ic('sliders', 18)} Mehr</button></div></div>`;
      AP.$('#rvMin', v).onclick = () => { AP.haptic(6); MT.minRec(); };
      AP.$('#rvSos', v).onclick = () => AP.sos.open();
      AP.$('#rvLoc', v).onclick = () => { AP.haptic(6); if (!last) return AP.toast('Standort wird noch gesucht'); if (!AP.map.follow && AP.map.watch()) AP.map.setFollow('follow'); AP.map.gl?.flyTo({ center: last.ll, zoom: Math.max(AP.map.gl.getZoom(), 15.5), padding: AP.map.padding(), duration: 700 }); };
      AP.$('#rvRep', v).onclick = () => { AP.haptic(6); AP.reports.openCreate(last?.ll); };
      AP.$('#rvMore', v).onclick = () => { AP.haptic(6); MT.moreRec(); };
    }
    const put = (id, h) => { const e = AP.$('#' + id, v); if (e && e._h !== h) { e._h = h; e.innerHTML = h; } };
    put('rvState', AP.esc(x.state)); if (AP.$('#rvClock', v)) AP.$('#rvClock', v).textContent = R.clock(MT.recMs());
    put('rvSub', AP.esc(x.sub || '')); put('rvVals', (x.vals || []).map(([n, w]) => `<div><b>${n}</b><small>${w}</small></div>`).join(''));
    put('rvBar', x.bar == null ? '' : `<div class="progress" role="progressbar" aria-label="Geschafft" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${x.bar}"><i style="width:${x.bar}%"></i></div>`);
    put('rvNote', x.note || '');
    const a = x.alert; put('rvAlert', a ? `<div class="notice ${a.l}">${AP.ic(a.ic)}<span><b>${a.t}</b>${a.x ? ' ' + a.x : ''}${(a.b || []).map(([l], i) => `<button type="button" class="btn sm" data-ra="${i}">${l}</button>`).join('')}</span></div>` : '');
    AP.$$('[data-ra]', v).forEach((b) => (b.onclick = () => a?.b?.[+b.dataset.ra]?.[1]()));
    put('rvMain', `${AP.ic(x.main[1], 20)} ${x.main[0]}`); AP.$('#rvMain', v).onclick = x.main[2]; AP.$('#rvMain', v).classList.toggle('primary', !!x.main[3]);
    document.body.style.setProperty('--rv-h', `${Math.round(AP.$('.rv-sheet', v)?.offsetHeight || 260)}px`);
    put('rvStop', x.stop || `${AP.ic('flag', 18)} Beenden`); AP.$('#rvStop', v).onclick = () => { AP.haptic(8); MT.askStop(); };
  }
  const denied = () => ({ l: 'danger', ic: 'gps', t: 'Der Standort ist nicht freigegeben.', x: `Erlaube ihn in den Einstellungen (${AP.isNative ? 'Android: Apps, All in Alps, Berechtigungen, Standort' : 'Schloss-Symbol neben der Adresse, Standort'}).`, b: [['Nochmals versuchen', () => MT.retryGps()]] });
  const driveAlert = () => (MT.auto === 'drive' ? { l: 'warn', ic: 'pause', t: 'Du fährst gerade. Die Aufnahme ist angehalten.', x: 'Sie läuft weiter, sobald du wieder zu Fuss gehst.', b: [['Trotzdem aufnehmen', () => { noDrive = true; endPause(Date.now()); gapNext = true; MT.updateLive(); }]] }
    : MT.askDrive ? { l: 'warn', ic: 'alert', t: 'Fährst du mit Auto, Bus oder Bahn?', x: 'Dann zählt diese Strecke nicht als Tour.', b: [['Ja, anhalten', () => { pauseDrive(MT.askDrive); MT.updateLive(); }], ['Nein', () => { MT.askDrive = 0; noDrive = true; persist(true); MT.updateLive(); }]] } : null);
  function drawArmed() {
    const t = MT.t, a = armInfo, c = routeOf(), far = !t.free && last && c?.length ? AP.dist(last.ll, c[0]) : 0, near = t.free ? !!last : a ? a.near : last && far <= R.START;
    const place = AP.esc(t.ss?.name || ''), ok = near || t.free;
    const txt = !last ? 'Bereit. Standort wird gesucht.' : ok ? 'Bereit. Geh einfach los.' : `Bereit. Noch ${R.m(far)} bis zum Start.`;
    updateNativeBanner(gpsErr === 'denied' ? 'Standort nicht freigegeben' : !last ? 'Bereit, Standort wird gesucht' : ok ? 'Bereit, geh einfach los' : `Bereit, noch ${R.m(far)} bis zum Start`, gpsErr === 'denied' ? 'danger' : '');
    drawRec({
      cls: 'armed', state: 'Bereit', sub: t.free ? 'Freie Aufnahme' : t.name,
      vals: !last ? [['–', 'Standort wird gesucht']] : ok ? [['Los', t.free ? 'Geh, wohin du willst' : 'Du bist beim Start']] : [[R.m(far).replace(' ', '\u00a0'), `bis zum Start${place ? ' ' + place : ''} (Luftlinie)`]],
      note: `${ok && last ? 'Die Aufnahme beginnt von allein nach etwa 30 Metern zu Fuss.' : t.free ? 'Die Aufnahme beginnt von allein, sobald du zu Fuss losgehst.' : 'Die Aufnahme beginnt von allein, sobald du dort zu Fuss losgehst. Die Anreise zählt nicht.'}${MT.nativeTracker() || MT.bgGeo() ? '' : ' Lass die App dabei offen. Mit gesperrtem Bildschirm kann der Browser nicht aufnehmen.'}`,
      alert: gpsErr === 'denied' ? denied() : last && last.acc > BAD_ACC ? { l: 'warn', ic: 'gps', t: 'GPS gerade ungenau.', x: 'Freie Sicht zum Himmel hilft.' } : null,
      main: ok || !last ? ['Jetzt aufnehmen', 'play', () => { AP.haptic(12); MT.recordNow(); }, ok] : ['Weg zum Start', 'walk', () => window.open(`https://www.google.com/maps/dir/?api=1&destination=${c[0][1]},${c[0][0]}`, '_blank', 'noopener'), true],
      stop: 'Abbrechen'
    });
    const v = AP.$('#rvNote'); if (v && !ok && last && !AP.$('#rvForce')) { const b = document.createElement('button'); b.type = 'button'; b.id = 'rvForce'; b.className = 'linkbtn'; b.textContent = 'Trotzdem jetzt aufnehmen'; b.onclick = () => { AP.haptic(12); MT.recordNow(); }; v.after(b); } else if (ok) AP.$('#rvForce')?.remove();
    const box = AP.$('#mtLive'); if (box) box.innerHTML = `<p class="muted" style="margin:8px 0 0">${txt}</p>`;
  }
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
  MT.retryGps = () => { const t = MT.t; if (!t || !MT.busy) return; if (typeof MT.watch === 'number') navigator.geolocation.clearWatch(MT.watch); else { if (MT.watch?.web != null) navigator.geolocation.clearWatch(MT.watch.web); if (MT.watch?.bg) MT.bgGeo()?.removeWatcher({ id: MT.watch.bg }).catch(() => {}); } MT.watch = null; MT.start(t, true); };
  MT.updateLive = () => {
    const box = AP.$('#mtLive');
    const t = MT.t;
    if (!MT.busy || !t) return;
    if (MT.armed) return drawArmed();
    const clock = Math.max(1, Math.round(MT.recMs() / 60e3)), state = MT.paused ? 'Pause' : MT.auto ? 'Angehalten' : 'Aufnahme läuft';
    const main = MT.paused ? ['Weiter', 'play', () => MT.setPause(false), true] : ['Pause', 'pause', () => MT.setPause(true)];
    const walkedKm = MT.trackKm(track), upNow = MT.trackClimb(track), cls = MT.paused || MT.auto ? 'paused' : 'runs', quiet = last && Date.now() - last.at > 90e3 && !MT.paused;
    const common = gpsErr === 'denied' ? denied() : null, noGps = !last || quiet ? { l: 'warn', ic: 'gps', t: last ? `Seit ${Math.round((Date.now() - last.at) / 60e3) || 1} Min. kein GPS-Signal.` : 'Warte auf GPS-Signal.', x: 'Draussen mit freier Sicht zum Himmel geht es am besten. Die Aufnahme läuft weiter.' } : last.acc > BAD_ACC ? { l: 'warn', ic: 'gps', t: 'GPS gerade ungenau', x: `(etwa ${AP.fmtNum(Math.round(last.acc / 10) * 10)} m). Freie Sicht zum Himmel hilft.` } : null;
    if (box && gpsErr === 'denied') {
      box.innerHTML = `<div class="notice danger" role="alert" style="margin-top:10px">${AP.ic('gps')}<span><b>${common.t}</b> ${common.x}<br><button type="button" class="btn sm" id="mtGps" style="margin-top:8px">Nochmals versuchen</button></span></div>`;
      AP.$('#mtGps', box).onclick = MT.retryGps;
    }
    if (t.free) {
      updateNativeBanner(`${state}: ${walkedKm.toFixed(1)} km, ${AP.fmtMin(clock)}`, gpsErr === 'denied' ? 'danger' : '');
      drawRec({ cls, state, sub: 'Freie Aufnahme', vals: [[walkedKm.toFixed(2), 'km'], [AP.fmtNum(upNow), 'm hinauf'], [last?.alt != null ? AP.fmtNum(Math.round(last.alt)) : '–', 'm Höhe (GPS)']], alert: common || driveAlert() || AP.reports?.alertFor?.(last?.ll) || noGps, main });
      if (!box || gpsErr === 'denied') return;
      box.innerHTML = `<div class="stats num" style="grid-template-columns:repeat(4,1fr)">
        <div class="stat"><b>${walkedKm.toFixed(1)}</b><small>km</small></div>
        <div class="stat"><b>${AP.fmtMin(clock)}</b><small>Dauer</small></div>
        <div class="stat"><b>${AP.fmtNum(upNow)}</b><small>m hoch</small></div>
        <div class="stat"><b>${last?.alt != null ? AP.fmtNum(Math.round(last.alt)) : '–'}</b><small>m (GPS)</small></div>
      </div>${last?.acc ? `<p class="muted" style="margin:6px 2px 0;font-size:12.5px">GPS auf etwa ${Math.round(last.acc)} m genau</p>` : ''}`;
      return;
    }
    const c = routeOf();
    if (cum && c && cum.length !== c.length && MT.t) prep(MT.t);
    if (!last || !(c?.length > 1) || !cum) {
      updateNativeBanner(`${state}, warte auf GPS-Signal`);
      drawRec({ cls, state, sub: t.name, vals: [[walkedKm.toFixed(1), 'km gelaufen']], alert: common || driveAlert() || AP.reports?.alertFor?.(last?.ll) || noGps, main });
      if (box && gpsErr !== 'denied') box.innerHTML = `<div class="card muted" style="margin-top:10px">${AP.ic('gps', 18)} Warte auf GPS-Signal.</div>`;
      return;
    }
    const pr = MT.project(last.ll, c, cum, along);
    // nur weiterzählen, wenn man auf der Route ist (sonst bleibt der Fortschritt stehen)
    if (pr.d <= 80 && last.acc <= BAD_ACC && !MT.auto) along = pr.along;
    const total = cum[cum.length - 1] || 1, done = along ?? 0, left = Math.max(0, total - done);
    const lc = leftClimb(done);
    // Gesamt und Rest aus derselben Höhenquelle rechnen, sonst passen die Verhältnisse nicht
    const lc0 = lc ? leftClimb(0) : null;
    const lkmTotal = lc0 ? total / 1000 + lc0.up / 100 + lc0.dn / 150 : t.km + t.up / 100 + t.dn / 150;
    const lkmLeft = left / 1000 + (lc ? lc.up / 100 + lc.dn / 150 : ((t.up / 100 + t.dn / 150) * left) / total);
    const minLeft = Math.min(AP.data.time(t), lkmTotal > 0 ? (lkmLeft / lkmTotal) * AP.data.time(t) : (left / total) * AP.data.time(t));
    const rough = last.acc > BAD_ACC;
    // Noch nicht am Start (von Hand früher begonnen): kein Alarm, sondern der Weg zum Start
    const before = along == null && pr.d > 80;
    // Zwei Messungen hintereinander, damit ein einzelner Ausreisser keinen Alarm auslöst
    const offNow = pr.d > 80 + Math.max(0, last.acc - 20) && !before && !rough && !MT.auto; if (offNow) { if (MT._offAt !== last.at) { offN++; MT._offAt = last.at; } } else offN = 0;
    const off = offNow && (offN >= 2 || offWarned);
    const toStart = before ? AP.dist(last.ll, c[0]) : 0;
    const finished = done / total >= 0.98;
    // Letzte Fahrt: auch in der Statusleiste, wenn die App zu ist
    const planNow = MT.get(), trNow = planNow?.trip;
    let bus = null;
    if (!finished && trNow && isToday(trNow.date) && MT.mode() !== 'auto' && trNow.last?.dep) {
      const buf = Math.round((new Date(trNow.last.dep) - Date.now()) / 60e3 - minLeft * 1.2 - (trNow.wOut || 0)), at = AP.fmtTime(trNow.last.dep);
      bus = buf < 0 ? { l: 'danger', t: `Die letzte Fahrt um ${at} reicht wohl nicht.`, s: `Letzte Fahrt ${at} ist zu knapp` } : buf <= 45 ? { l: 'warn', t: `Letzte Fahrt um ${at}.`, x: `Du hast nur etwa ${AP.fmtMin(Math.max(5, Math.round(buf / 5) * 5))} Reserve.`, s: `Letzte Fahrt ${at}, wenig Reserve` } : null;
    }
    // Ankunftszeit und Dunkelheit
    // Vor dem Start kommt der Weg dorthin dazu (Luftlinie, zu Fuss gerechnet), aber nur in der Nähe
    // Weit weg vom Start gilt der Tagesplan: die Fahrt dauert länger als die Luftlinie
    const far = before && toStart >= 3000, pe = far && MT.get()?.key === t.key ? MT.day(t, MT.get())?.end : null;
    // Mit Pausen gerechnet, gleich wie im Tagesplan
    const eta = new Date(Math.max(Date.now() + (minLeft * 1.2 + (before && !far ? toStart / 60 : 0)) * 60e3, +pe || 0)), dark = AP.discover.sunsetHour(eta), etaH = eta.getHours() + eta.getMinutes() / 60;
    const late = done / total < 0.98 && (etaH > dark || eta.toDateString() !== new Date().toDateString());
    const h = !before && pr.d <= 80 ? eleAt(done) : null;
    // Umkehren: nur bei Touren, die wieder zum Start führen, und solange man noch nicht oben war
    const sh = AP.dayplan.topShare(t), lastB = MT.get()?.trip, l0 = lastB && isToday(lastB.date) && MT.mode() !== 'auto' && lastB.last ? new Date(lastB.last.dep).getTime() - ((lastB.wOut || 0) + 10) * 6e4 : Infinity;
    const minUp = sh ? minLeft - AP.data.time(t) * (1 - sh) : 0, turnAt = sh && AP.tour.endsAtStart(t) && minUp > 2 ? new Date(Math.min(AP.dayplan.sun(new Date()).set - 30 * 6e4, l0) - AP.dayplan.walk(t) * (1 - sh) * 6e4) : null;
    const topEta = turnAt && new Date(Date.now() + minUp * 1.2 * 6e4), turn = turnAt && !before && !off ? (Date.now() > +turnAt ? 'now' : topEta > turnAt ? 'soon' : 'ok') : '';
    if (turn === 'now' && !turnWarned) { turnWarned = true; AP.haptic(200); }
    if (off && !offWarned) { offWarned = true; AP.haptic(200); }
    if (!offNow) offWarned = false;
    const near = off ? AP.data.along(c, pr.along / total, cum) : null, offM = AP.fmtNum(Math.round(pr.d / 10) * 10);
    const showWay = () => { AP.haptic(6); AP.map.setFollow(null); if (!MT.recOpen && !AP.wide()) AP.panel.set('half'); setTimeout(() => AP.map.fit([last.ll, near, ...track.slice(-20).map((p) => [p[0], p[1]])], { maxZoom: 16 }), 60); };
    const banner = off ? `Abseits der Route, ${offM} m` : MT.paused || MT.auto ? `${state}: ${walkedKm.toFixed(1)} km` : finished ? 'Ziel erreicht' : bus?.l === 'danger' ? bus.s : `${before ? `${walkedKm.toFixed(1)} km gelaufen` : `Noch ${(left / 1000).toFixed(1)} km`}, ${AP.fmtMin(clock)} unterwegs${bus ? '. ' + bus.s : ''}`;
    updateNativeBanner(banner, off || bus?.l === 'danger' || gpsErr === 'denied' ? 'danger' : bus ? 'warn' : '');
    // Auf dem Aufnahme-Bildschirm steht immer nur die wichtigste Meldung
    const alert = common || (finished ? { l: 'ok', ic: 'flag', t: 'Ziel erreicht. Gut gemacht!', b: [['Tour beenden', () => MT.stop()]] } : null) || driveAlert()
      || (off ? { l: 'danger', ic: 'alert', t: 'Abseits der Route.', x: `Der Weg liegt etwa ${offM} m ${side(last.ll, near)} von dir. Geh am besten auf deiner Spur zurück.`, b: [['Auf der Karte zeigen', showWay]] } : null)
      || (turn === 'now' ? { l: 'danger', ic: 'alert', t: 'Jetzt umkehren.', x: `Bis ganz nach oben brauchst du noch etwa ${AP.fmtMin(minUp)}. Danach reicht die Zeit nicht mehr.` } : null)
      || AP.reports?.alertFor?.(last?.ll)
      || (bus?.l === 'danger' ? { l: 'danger', ic: 'train', t: bus.t, x: 'Kürze ab oder kehr um.' } : null) || noGps
      || (before ? { l: 'info', ic: 'flag', t: `Noch ${R.m(toStart)} bis zum Start (Luftlinie).` } : null)
      || (late ? { l: 'warn', ic: 'clock', t: `Du kommst etwa um ${AP.fmtTime(eta)} an, dann ist es dunkel.`, x: 'Stirnlampe bereithalten oder abkürzen.' } : null)
      || (turn === 'soon' ? { l: 'warn', ic: 'clock', t: `Kehr spätestens um ${AP.fmtTime(turnAt)} um.`, x: 'Auch wenn du noch nicht oben bist.' } : null)
      || (bus ? { l: 'warn', ic: 'train', t: bus.t, x: bus.x } : null);
    const wn = !before && !finished && AP.water.next(water, done), pct = Math.round((done / total) * 100);
    drawRec({
      cls, state, sub: t.name, alert, main, bar: before ? null : pct,
      vals: before ? [[walkedKm.toFixed(1), 'km gelaufen'], [AP.fmtKm(total / 1000), 'Route'], [AP.fmtMin(minLeft), 'Gehzeit']]
        : [[(left / 1000).toFixed(1), 'km bis Ziel'], [AP.fmtMin(minLeft), 'noch etwa'], lc ? [AP.fmtNum(Math.round(lc.up / 10) * 10), 'm hinauf'] : [h != null ? AP.fmtNum(Math.round(h)) : last.alt != null ? AP.fmtNum(Math.round(last.alt)) : '–', h != null ? 'm Höhe' : 'm Höhe (GPS)']],
      note: before || finished ? '' : [`Ankunft etwa ${AP.fmtTime(eta)}`, wn && `${wn.k === 'h' ? AP.esc(wn.name || 'Hütte') : wn.k === 'd' ? 'Trinkwasser' : 'Brunnen (nicht bestätigt)'} in ${R.m(wn.at - done)}`].filter(Boolean).join('. ') + '.'
    });
    if (!box || gpsErr === 'denied') return;
    const html = `
      ${finished ? `<div class="card mt-fin"><div class="notice ok">${AP.ic('flag')}<span><b>Ziel erreicht.</b> Gut gemacht!</span></div><button type="button" class="btn primary block" id="mtFin">${AP.ic('check', 18)} Tour beenden</button></div>` : ''}
      ${off ? `<div class="notice danger off-route" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Abseits der Route</b><br>Der Weg liegt etwa ${offM} m ${side(last.ll, near)} von dir. Geh am besten auf deiner Spur zurück, nicht quer durchs Gelände.<button type="button" class="btn sm" id="mtWay">${AP.ic('map', 16)} Weg auf der Karte zeigen</button></span></div>` : ''}
      ${rough ? `<div class="notice warn" style="margin-top:10px">${AP.ic('gps')}<span><b>GPS gerade ungenau</b> (etwa ${AP.fmtNum(Math.round(last.acc / 10) * 10)} m). Freie Sicht zum Himmel hilft.</span></div>` : ''}
      ${before ? `<div class="notice info" style="margin-top:10px">${AP.ic('flag')}<span><b>Noch ${R.m(toStart)} Luftlinie bis zum Start.</b> Sobald du auf der Route bist, zähle ich mit. <a href="https://www.google.com/maps/dir/?api=1&destination=${c[0][1]},${c[0][0]}" target="_blank" rel="noopener">Weg zum Start</a></span></div>` : ''}
      ${turn === 'now' ? `<div class="notice danger" role="alert" style="margin-top:10px">${AP.ic('alert')}<span><b>Jetzt umkehren.</b> Um ${AP.fmtTime(turnAt)} war die letzte gute Zeit dafür. Bis ganz nach oben brauchst du noch etwa ${AP.fmtMin(minUp)}.</span></div>` : turn === 'soon' ? `<div class="notice warn" style="margin-top:10px">${AP.ic('clock')}<span><b>Es wird knapp bis oben.</b> Kehr spätestens um ${AP.fmtTime(turnAt)} um, auch wenn du noch nicht oben bist.</span></div>` : ''}
      ${late && !turn.match(/now|soon/) ? `<div class="notice warn" style="margin-top:10px">${AP.ic('clock')}<span><b>Du ${before ? 'kämst' : 'kommst'} ${before ? 'frühestens' : 'etwa'} um ${AP.fmtTime(eta)} an, dann ist es dunkel.</b> ${before ? 'Besser an einem anderen Tag früher starten.' : 'Stirnlampe bereithalten oder abkürzen.'}</span></div>` : ''}
      ${(far && outLive()) || backLive(finished ? new Date() : eta, finished)}
      ${far ? '' : `<div class="stats num" style="grid-template-columns:repeat(${lc ? 4 : 3},1fr)">
        <div class="stat"><b>${(left / 1000).toFixed(1)}</b><small>km bis Ziel</small></div>
        <div class="stat"><b>${AP.fmtMin(minLeft)}</b><small>${before ? 'Gehzeit' : 'noch'} ca.</small></div>
        ${lc ? `<div class="stat"><b>${AP.fmtNum(lc.up)}</b><small>m Aufstieg</small></div>` : ''}
        <div class="stat"><b>${h != null ? AP.fmtNum(h) : last.alt ? AP.fmtNum(last.alt) : '–'}</b><small>${h != null ? 'm Höhe' : 'm (GPS)'}</small></div>
      </div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
      <p class="muted" style="margin:6px 2px 0;font-size:13px">${pct} % geschafft, ${walkedKm.toFixed(1)} km gelaufen${before || finished ? '' : ` · Ankunft mit Pausen ca. ${AP.fmtTime(eta)}${turn === 'ok' ? ` · umkehren bis ${AP.fmtTime(turnAt)}` : ''}`}${Date.now() - last.at > 180e3 ? ` · Standort von ${AP.fmtTime(last.at)}` : ''}</p>
      ${water?.length ? `<div class="label" style="margin-top:12px">Wasser und Hütten vor dir</div>${water.filter((p) => p.at > done + 40).slice(0, 4).map((p) => `<p class="mt-wa"><b class="num">${R.m(p.at - done)}</b> ${AP.esc(p.name || AP.water.KIND[p.k].n)}${p.name ? ` <small>${AP.water.KIND[p.k].n}</small>` : ''}</p>`).join('') || '<p class="muted" style="margin:0 2px;font-size:13px">Bis zum Ziel ist nichts mehr eingetragen.</p>'}` : ''}`}`;
    // Am Ziel genügt der Knopf «Tour beenden»
    const stop = AP.$('#mtGo')?.closest('.sticky-cta'); if (stop) stop.hidden = finished;
    // nur neu zeichnen, wenn sich etwas ändert: sonst geht ein Tipp genau beim GPS-Takt verloren
    if (box._html !== html || !box.firstElementChild) { box._html = html; box.innerHTML = html; }
    const fin = AP.$('#mtFin', box); if (fin) fin.onclick = () => MT.stop();
    const way = AP.$('#mtWay', box); if (way) way.onclick = showWay;
  };
  // In welcher Richtung liegt b von a aus?
  const side = (a, b) => ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'][Math.round((Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 4) / Math.PI + 8) % 8];

  // Nach Neuladen: laufende Aufzeichnung fortsetzen
  MT.resume = async () => {
    const key = AP.store.get('going', null), saved = AP.store.get('trk', null);
    if (!key || !saved) return;
    const t = saved.free || /^free:/.test(key) ? { key, name: saved.name || 'Freie Aufnahme', free: true, g: [], km: 0, up: 0, dn: 0, min: 0 } : await MT.getTour(key);
    // Tour gerade nicht ladbar (z. B. offline nach Update): Aufzeichnung NICHT verwerfen, später nochmals versuchen
    if (!t) { setTimeout(MT.resume, 20000); return; }
    track = Array.isArray(saved.pts) ? saved.pts : [];
    along = Number.isFinite(saved.along) ? saved.along : null;
    MT.startAt = saved.start || Date.now();
    MT.armed = !!saved.armed; MT.paused = !!saved.paused; MT.auto = saved.auto || ''; MT.pausedAt = saved.pausedAt || 0; MT.gapMs = saved.gapMs || 0; noDrive = !!saved.noDrive; armSt = {}; driveSt = {};
    fed = track.length ? track[track.length - 1][3] || 0 : 0;
    // Wer vor mehr als 18 Stunden «Bereit» war und nie losging: nicht ewig weiter suchen
    if (MT.armed && Date.now() - (saved.at || 0) > 18 * 36e5) { MT.armed = false; AP.store.set('going', null); AP.store.set('trk', null); return; }
    MT.coords = t.free ? null : await AP.tour.geometry(t).catch(() => t.g);
    MT.start(t, true);
  };
  if (document.readyState === 'complete') setTimeout(MT.resume, 1500); else window.addEventListener('load', () => setTimeout(MT.resume, 1500));
})();
