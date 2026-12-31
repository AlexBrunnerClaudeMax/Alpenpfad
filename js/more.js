/* Karte-Tab, Mehr-Menü, Info-Seiten */
(function () {
  'use strict';
  const AP = window.AP;
  const MO = (AP.more = {});

  // 4.10: Klare Legende für Wege, Touren-Farben (Rundtour / A-nach-B / Schneeschuh / Skitour) und schneefreie Talwege
  MO.legendNow = () => {
    const M = AP.map, winter = AP.settings.season === 'winter', ov = M.overlays, lk = M.base === 'map';
    const ln = (c, t, dash) => `<span><i style="border-top-color:${c}${dash ? ';border-top-style:dashed' : ''}"></i>${t}</span>`, dot = (c, t) => `<span><b class="lg-dot" style="background:${c}"></b>${t}</span>`;
    const lines = [], tourLines = [], dots = [];
    if (ov.trails || ov.skitours === true) {
      if (winter) {
        if (ov.trails && ov.wtrails !== false) lines.push(ln('#E044C2', 'Winterwege präpariert (Hellpink)'));
        if (ov.trails && ov.snowshoe !== false) lines.push(ln('#8C0A50', 'Schneeschuhrouten (Dunkelpink/Rot)'));
        if (ov.trails && ov.skitours !== false) lines.push(ln('#0033FF', 'Skitouren (Blau)'));
      } else {
        lines.push('<span><i class="tl-h"></i>Wanderweg (T1 · gelb durchgezogen)</span>', '<span><i class="tl-m"></i>Bergweg (T2–T3 · rot gestrichelt)</span>', '<span><i class="tl-a"></i>Alpinweg (T4–T6 · blau gepunktet)</span>');
      }
    }
    if (winter && ov.summerTrails === true) {
      lines.push(ln('#EE8A12', 'Nur durchgezogene Linie = schneefrei (Gelb/Rot/Blau)'), ln('#10201A', 'Gestrichelt = mit Schnee bedeckt', 1));
    }
    if (M.showAll || M.toursShown?.length) {
      if (winter) tourLines.push(ln('#7C3AED', 'Schneeschuh-Tour'), ln('#DB2777', 'Winterwandern'), ln('#0284C7', 'Skitour'), ln('#059669', 'Schneefrei wandern'));
      else tourLines.push(ln('#059669', 'Rundtour'), ln('#2563EB', 'A nach B (Streckentour)'), ln('#D97706', 'Hin & zurück'));
    }
    if (ov.oev !== false) dots.push(dot('#C8102E', 'Bahn'), dot('#7C3AED', 'Bergbahn'), dot('#2563EB', 'Bus'));
    if (!lk) dots.push(dot('#B45309', 'Hütte'), dot('#334155', 'Gipfel'));
    if (AP.webcams?.on) dots.push(dot('#7C3AED', 'Webcam'));
    if (AP.snow?.on) dots.push(dot('#2563EB', 'Schneehöhe'));
    return (tourLines.length ? `<div class="muted" style="font-size:11.5px;font-weight:700;margin-bottom:4px">Touren-Farben</div><div class="tleg">${tourLines.join('')}</div>` : '')
      + (lines.length ? `<div class="muted" style="font-size:11.5px;font-weight:700;margin:${tourLines.length ? '8px' : '0'} 0 4px">Wege auf der Karte</div><div class="tleg">${lines.join('')}</div>` : '')
      + (dots.length ? `<div class="tleg" style="margin-top:8px">${dots.join('')}</div>` : '')
      || '<p class="muted" style="margin:0">Schalte oben eine Ebene ein, dann erscheint hier die Erklärung dazu.</p>';
  };

  // ---------- Karten-Ebenen ----------
  // Jede steht einmal hier: Symbol, Name, Erklärung, eingeschaltet?, schalten. So heisst sie in «Karte» und «Wetter» gleich.
  const over = (k, hint, z) => (v) => { AP.map.overlays[k] = v; AP.store.set('overlays6', AP.map.overlays); AP.map.applyOverlays(); if (v && hint && AP.map.gl.getZoom() < z) AP.toast(hint); };
  const layers = () => {
    const winter = AP.settings.season === 'winter', V = AP.map.overlays;
    return {
      trails: [winter ? 'snowshoe' : 'walk', winter ? 'Winter\u00ADwege' : 'Wander\u00ADwege', winter ? 'Alle: Wandern, Schneeschuh & Ski' : 'Gelb, rot und blau', () => !!V.trails, (v) => { AP.map.overlays.trails = v; if (v) { AP.map.overlays.wtrails = true; AP.map.overlays.snowshoe = true; AP.map.overlays.skitours = true; } AP.store.set('overlays6', AP.map.overlays); AP.map.applyOverlays(); }],
      skitours: ['peak', 'Skitouren\u00ADrouten', 'Offizielle SAC-Routen (Blau)', () => !!V.trails && V.skitours !== false, (v) => { AP.map.overlays.skitours = v; if (v) AP.map.overlays.trails = true; AP.store.set('overlays6', AP.map.overlays); AP.map.applyOverlays(); }],
      summerTrails: ['walk', 'Sommer-Wander\u00ADwege', 'Nur durchgezogen = schneefrei, gestrichelt = Schnee', () => V.summerTrails === true, over('summerTrails', 'Für Sommerwege näher zoomen.', 9.5)],
      oev: ['train', 'Bahn und Bus', 'Haltestellen', () => V.oev !== false, over('oev')],
      ski: ['ski', 'Ski\u00ADgebiete', 'Lage und Grösse', () => V.ski === true, over('ski')],
      slf: ['avalanche', 'Lawinen', 'Bulletin des SLF', () => !!AP.avalanche.mapOn, (v) => AP.avalanche.toggleMap(v)],
      radar: ['radar', 'Regenradar', 'Jetzt und 48 Stunden', () => !!AP.radar.on, (v) => (v ? AP.app.go('radar') : AP.radar.toggle(false))],
      clouds: ['cloud', 'Wolken', 'Prognose 48 Stunden', () => !!AP.clouds.on, (v) => AP.clouds.toggle(v)],
      fog: ['fog', 'Nebel', 'Wo er liegt', () => !!AP.fog.on, (v) => AP.fog.toggle(v)],
      snow: ['snow', 'Schneehöhe', 'Gemessen und geschätzt', () => !!AP.snow.on, (v) => AP.snow.toggle(v)],
      slope: ['alert', 'Steile Hänge', 'Über 30 Grad', () => !!V.slope, over('slope', 'Steile Hänge siehst du, wenn du näher zoomst.', 8)],
      wrz: ['shield', 'Wildruhe\u00adzonen', 'Schutz für Wildtiere', () => V.wrz === true, over('wrz', 'Für Wildruhezonen näher zoomen.', 9)],
      pistes: ['ski', 'Pistenplan', 'Im Skigebiet', () => V.pistes === true, over('pistes', 'Pisten siehst du, wenn du in ein Skigebiet zoomst.', 12.2)],
      cams: ['camera', 'Webcams', `${AP.webcams.list?.length || 414} Kameras`, () => !!AP.webcams.on, (v) => AP.webcams.toggle(v)],
      water: ['drop', 'Trinkwasser', 'Brunnen & Quellen', () => !!AP.water?.on, (v) => AP.water?.toggle?.(v)],
      sun: ['sun', 'Sonne & Schatten', '3D-Sonnenstand-Slider', () => !!AP.sun?.on, (v) => AP.sun?.toggle?.(v)],
      pins: ['sun', 'Wetter\u00adsymbole', 'Bei den grossen Orten', () => AP.weather.pinPref(), (v) => AP.weather.pins(AP.weather.pinPref(v))],
      regs: ['map', 'Gebiete', 'In Wetterfarben', () => AP.store.get('wxReg', true), (v) => { AP.store.set('wxReg', v); AP.wxview.regions(); }]
    };
  };
  MO.setLayer = async (k, v) => { const L = layers()[k]; if (L && L[3]() !== v) await L[4](v); };
  const PRO_LAYERS = new Set(['radar', 'clouds', 'fog', 'snow', 'sun']);
  MO.layerTiles = (keys) => { const L = layers(); return `<div class="ml-grid">${keys.map((k) => { const [ic, n, s, on] = L[k]; const pb = PRO_LAYERS.has(k) && AP.pro ? AP.pro.badge(k) : ''; return `<label class="ml-card"><input type="checkbox" data-ly="${k}" ${on() ? 'checked' : ''}><span class="ml-ic">${AP.ic(ic, 19)}</span><span class="ml-txt"><b>${n}${pb}</b><small>${s}</small></span></label>`; }).join('')}</div>`; };
  // «Mehr Ebenen», zugeklappt: groups = [[Titel, [Ebenen]]]. Der Untertitel sagt, was davon eingeschaltet ist.
  const foldTxt = (groups) => { const L = layers(), on = groups.flatMap(([, l]) => l).filter((k) => L[k][3]()).map((k) => L[k][1].replace('\u00ad', '')); return on.length ? 'Ein: ' + on.join(', ') : groups.map(([t]) => t).join(', '); };
  MO.layerFold = (groups, open) => `<details class="fold" data-lyfold ${open ? 'open' : ''}>
      <summary>${AP.ic('layers', 18)}<span class="grow"><b>Mehr Ebenen</b><small>${foldTxt(groups)}</small></span><i class="ws-ch">${AP.ic('next', 16)}</i></summary>
      ${groups.map(([t, l]) => `${groups.length > 1 ? `<div class="label">${t}</div>` : ''}${MO.layerTiles(l)}`).join('')}
    </details>`;
  MO.syncLayers = (el, groups) => {
    const L = layers();
    AP.$$('[data-ly]', el).forEach((c) => (c.checked = L[c.dataset.ly][3]()));
    const s = AP.$('[data-lyfold] summary small', el); if (s && groups) s.textContent = foldTxt(groups);
  };
  MO.bindLayers = (el, done) => AP.$$('[data-ly]', el).forEach((c) => (c.onchange = async () => {
    const k = c.dataset.ly, on = c.checked;
    AP.haptic(5);
    if (on && PRO_LAYERS.has(k) && AP.pro && !AP.pro.isPro()) {
      c.checked = false;
      AP.pro.open(k, async () => { c.checked = true; await layers()[k][4](true); done?.(k, true); });
      return;
    }
    await layers()[k][4](on);
    done?.(k, on);
    // Handy: Was man einschaltet, soll man auf der Karte auch sehen
    if (on && !AP.wide() && AP.app.view !== 'radar') { if (k === 'clouds') { AP.panel.set('peek'); if (AP.map.gl?.getZoom?.() < 7.6) setTimeout(() => AP.map.showCH(500), 320); } else if (AP.panel.get() === 'full') AP.panel.set('half'); }
  }));

  /* Karte-Tab: Kartenbild, «Touren hier» und die vier wichtigsten Ebenen. Alles andere liegt unter «Mehr Ebenen». */
  let moreOpen = false;
  MO.mapView = async (el) => {
    const winter = AP.settings.season === 'winter', M = AP.map;
    const MAIN = winter ? ['trails', 'summerTrails', 'oev', 'slf'] : ['trails', 'oev', 'radar', 'cams'];
    const MORE = winter ? [['Wetter', ['snow', 'radar', 'clouds', 'fog', 'sun']], ['Wintersport & Gelände', ['ski', 'pistes', 'slope', 'wrz']], ['Orte & Wasser', ['cams', 'water']]]
      : [['Wetter & Licht', ['sun', 'clouds', 'fog', 'snow']], ['Unterwegs & Schutz', ['water', 'slope', 'wrz']]];
    const bases = [['modern', 'compass', 'Modern', 'Einfach und klar'], ['photo', 'camera', 'Luftbild', 'Foto von oben'], ['map', 'map', 'Landeskarte', 'Wanderkarte']];
    const keptT = AP.app.kept?.t || null;
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px">
        <h1 style="margin:0;font-size:22px">Karte</h1>
        <button class="icon-btn sm" id="mvToMap" aria-label="Nur die Karte zeigen" title="Nur die Karte zeigen">${AP.ic('close', 16)}</button>
      </div>
      ${keptT ? `<div class="ctx-link-card" id="mvKeptBox" style="margin:0 0 12px">
        <div class="grow" style="min-width:0"><small>Aktive Route auf der Karte</small><b>${AP.esc(keptT.name)}</b></div>
        <button type="button" class="chip sm" id="mvKept3d">${AP.ic('globe', 14)} 3D</button>
        <button type="button" class="chip sm" id="mvKeptBack">${AP.ic('route', 14)} Zur Tour</button>
        <button type="button" class="icon-btn sm" id="mvKeptDrop" title="Route von Karte entfernen" aria-label="Route von Karte entfernen">${AP.ic('close', 15)}</button>
      </div>` : ''}
      <div class="base-pick bp-clean" id="mvBase">${bases.map(([k, ic, l, s]) => `<button data-b="${k}" class="${M.base === k ? 'on' : ''}" aria-pressed="${M.base === k}"><i class="bp-ok">${AP.ic('check', 12)}</i><span class="bp-ic bp-${k}">${AP.ic(ic, 22)}</span><b>${l}</b><small>${s}</small></button>`).join('')}</div>
      <button type="button" class="btn block mv-tours" id="mvTours"></button>
      <div id="mvTourList"></div>
      <div class="label" style="margin-top:16px">Auf der Karte zeigen</div>
      ${MO.layerTiles(MAIN)}
      ${winter ? `<details class="fold" id="mvWinWays" style="margin-top:8px">
        <summary>${AP.ic('snowshoe', 18)}<span class="grow"><b>Winterwege einzeln wählen</b><small>Präpariert, Schneeschuh &amp; Skitouren</small></span><i class="ws-ch">${AP.ic('next', 16)}</i></summary>
        <div class="leg-col" style="padding:4px 2px 6px">
          <label class="leg-tog"><input type="checkbox" data-ww="wtrails" ${M.overlays.trails && M.overlays.wtrails !== false ? 'checked' : ''}><i class="ln" style="background:#E044C2"></i><span>Winterwege präpariert (Hellpink)</span></label>
          <label class="leg-tog"><input type="checkbox" data-ww="snowshoe" ${M.overlays.trails && M.overlays.snowshoe !== false ? 'checked' : ''}><i class="ln" style="background:#8C0A50"></i><span>Schneeschuhrouten (Dunkelpink/Rot)</span></label>
          <label class="leg-tog"><input type="checkbox" data-ww="skitours" ${M.overlays.trails && M.overlays.skitours !== false ? 'checked' : ''}><i class="ln" style="background:#0033FF"></i><span>Skitouren (Blau)</span></label>
        </div>
      </details>` : ''}
      ${MO.layerFold(MORE, moreOpen)}
      <details class="fold" id="mvLeg">
        <summary>${AP.ic('info', 18)}<span class="grow"><b>Was bedeuten die Farben?</b><small>Legende zur Karte</small></span><i class="ws-ch">${AP.ic('next', 16)}</i></summary>
        <div id="mvStatLeg"></div>
        <div id="mvDynLeg"></div>
      </details>
      <div class="mv-quick-grid">
        <button type="button" class="mv-qtile" id="mvPlan"><span class="me-ic">${AP.ic('pen', 20)}</span><b>Route zeichnen</b><small>Eigene Tour planen</small></button>
        <button type="button" class="mv-qtile" id="mvOff"><span class="me-ic">${AP.ic('dl', 20)}</span><b>Offline speichern${AP.pro ? AP.pro.badge('offline') : ''}</b><small>Diesen Ausschnitt</small></button>
      </div>`;
    // 3.63: Liste «Touren hier» zu den Linien: Zeigen/Antippen hebt die Linie hervor, andere werden blass
    const TCOL = M.TOUR_COL || [];
    const tourBtn = () => { const b = AP.$('#mvTours', el); if (!b) return; b.classList.toggle('primary', !M.showAll); b.setAttribute('aria-pressed', String(!!M.showAll)); b.innerHTML = M.showAll ? `${AP.ic('close', 17)} Touren ausblenden` : `${AP.ic('route', 18)} Touren hier zeigen`; };
    const tourList = () => {
      const box = AP.$('#mvTourList', el); if (!box || !el.isConnected) return;
      if (!M.showAll || !M.gl) { box.innerHTML = ''; return; }
      const b = M.visibleBounds?.() || M.gl.getBounds(), c = b.getCenter().toArray();
      const inView = (M.toursShown || []).filter((t) => (t.fg || t.g || []).some((q, i, a) => (i % 6 === 0 || i === a.length - 1) && b.contains(q)));
      inView.sort((x, y) => AP.dist(c, x.s) - AP.dist(c, y.s));
      const top = inView.slice(0, 40);
      box.innerHTML = `<div class="label" style="margin-top:14px;display:flex;align-items:center;gap:6px">Touren hier${AP.where.has(AP.trip.get().iso) ? `, Wetter ${AP.trip.when(AP.trip.get().iso)}` : ''} <span class="muted" style="font-weight:600">${inView.length > 40 ? '40 von ' + AP.fmtNum(inView.length) : inView.length}</span></div>
        ${top.length ? `<div class="tl-list">${top.map((t) => `<button type="button" class="tl-row" data-k="${AP.esc(t.key)}"><i style="background:${M.tourColor ? M.tourColor(t)[0] : (TCOL[t.effort] || '#0891B2')}"></i><span class="grow"><b>${AP.esc(t.name || t.t || '')}</b><small>${AP.fmtMin(AP.data.time(t))} · ${AP.data.grade(t).word} · ${AP.fmtKm(t.km)}${t.loop ? ' · Rundtour' : t.back ? ' · Hin & zurück' : ' · A → B'}</small></span>${AP.trip.wxFor(t)}${AP.ic('next', 15)}</button>`).join('')}</div>` : `<p class="muted" style="margin:4px 2px 0;font-size:13px">Hier keine Touren. Verschiebe oder zoome die Karte.</p>`}`;
      AP.$$('.tl-row', box).forEach((r) => {
        r.onmouseenter = () => M.tourFocus?.(r.dataset.k);
        r.onmouseleave = () => M.tourHoverOff?.();
        r.onfocus = () => M.tourFocus?.(r.dataset.k);
        r.onclick = () => { M.tourHoverOff?.(); AP.emit('tour:tap', r.dataset.k); };
      });
    };
    let tlT = 0;
    const tlLater = () => { clearTimeout(tlT); tlT = setTimeout(tourList, 250); };
    if (MO._tlOff) MO._tlOff();
    M.gl?.on('moveend', tlLater);
    if (!MO._hlBound) { MO._hlBound = true; AP.on('tour:hl', (k) => { document.querySelectorAll('#mvTourList .tl-row').forEach((r) => r.classList.toggle('hl', r.dataset.k === k)); }); }
    MO._tlOff = () => { M.gl?.off('moveend', tlLater); };
    const showTours = async () => { await AP.data.ready; if (winter && M.showAll) await AP.data.load('ski').catch(() => {}); if (AP.app.view !== 'map') return; M.showTours(M.showAll ? AP.data.tours.filter((x) => x.winter === winter) : []); setTimeout(tourList, 400); if (M.showAll) AP.where.load().then(tourList).catch(() => {}); };
    AP.$('#mvToMap', el).onclick = () => {
      if (!AP.wide()) AP.panel.set('hidden');
      else { document.body.classList.add('map-free'); setTimeout(() => M.gl?.resize?.(), 240); }
    };
    AP.$('#mvOff', el).onclick = () => AP.pro.require('offline', () => AP.offline.saveArea());
    AP.$('#mvPlan', el).onclick = () => AP.plan.start();
    if (keptT) {
      AP.$('#mvKeptBack', el).onclick = () => AP.tour.open(keptT.key);
      AP.$('#mvKept3d', el).onclick = () => { if (!AP.wide()) AP.panel.set('peek'); if (!M.is3d) { M.set3d(true); AP.$('#btn3d')?.classList.add('on'); } setTimeout(() => AP.app.kept && M.fit(AP.app.kept.coords, { pitch: 60, bearing: -18, duration: 1400 }), 320); };
      AP.$('#mvKeptDrop', el).onclick = () => { AP.haptic(6); AP.app.dropRoute(); AP.$('#mvKeptBox', el)?.remove(); };
    }
    AP.$('[data-lyfold]', el).ontoggle = (e) => { moreOpen = e.target.open; };
    const sync = () => {
      if (!el.isConnected || AP.app.view !== 'map') return;
      MO.syncLayers(el, MORE);
      AP.$$('#mvBase button', el).forEach((x) => { const on = x.dataset.b === M.base; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
      const dl = AP.$('#mvDynLeg', el); if (dl) dl.innerHTML = M.legendHtml?.() || '';
      const st = AP.$('#mvStatLeg', el); if (st) st.innerHTML = MO.legendNow();
      tourBtn();
      if (!M.showAll) tourList();
    };
    if (!MO._syncBound) {
      MO._syncBound = true;
      ['3d', 'overlays', 'fog', 'clouds', 'snow', 'snow:off', 'webcams', 'radar', 'avalanche', 'map:style'].forEach((ev) => AP.on(ev, () => MO._sync?.()));
      AP.on('season', () => { if (AP.app.view === 'map') MO.mapView(AP.$('#view')); });
    }
    MO._sync = sync;
    AP.$$('#mvBase button', el).forEach((b) => (b.onclick = () => { M.setBase(b.dataset.b); sync(); }));
    AP.$$('[data-ww]', el).forEach((inp) => (inp.onchange = () => {
      const k = inp.dataset.ww, on = inp.checked;
      AP.haptic(5);
      if (k === 'wtrails' || k === 'snowshoe' || k === 'skitours') {
        M.overlays[k] = on;
        if (on) M.overlays.trails = true;
        else if (M.overlays.wtrails === false && M.overlays.snowshoe === false && M.overlays.skitours === false) M.overlays.trails = false;
      } else M.overlays[k] = on;
      AP.store.set('overlays6', M.overlays);
      M.applyOverlays();
      sync();
    }));
    MO.bindLayers(el, sync);
    AP.$('#mvTours', el).onclick = () => { AP.haptic(6); M.showAll = !M.showAll; showTours(); sync(); AP.emit('overlays'); };
    sync();
    if (!AP.app.kept) M.clearRoute();
    M.showSights([]);
    showTours();
  };

  /* Einstellungen und Hilfe (unten auf «Profil») */
  MO.settingsHtml = () => {
    const winter = AP.settings.season === 'winter';
    const ai = AP.ai?.stateTxt?.() || '';
    const sw = (id, on, t, s) => `<label class="list-item switch-row" style="margin:0;border:0;border-radius:0"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span><b>${t}</b><small>${s}</small></span></label>`;
    const ph = AP.street?.gKey?.() ? 'Google Street View eingeschaltet' : 'Panoramax, Wikimedia Commons';
    const row = (id, ic, t, s) => `<button class="list-item" id="${id}"><div class="li-ic">${AP.ic(ic)}</div><div class="grow"><b>${t}</b><small>${s}</small></div>${AP.ic('next', 18)}</button>`;
    const isNative = !!window.Capacitor?.isNativePlatform?.();
    const proSt = AP.pro?.status?.() || { active: false, label: 'Gratis' };
    const authUser = AP.auth?.user?.();
    const sumCnt = AP.summits?.verified?.()?.length || 0;
    return `
        ${row('mPro', 'spark', proSt.active ? `All in Alps Pro (${proSt.label})` : 'All in Alps Pro', proSt.active ? 'Alle Pro-Funktionen aktiv · verwalten' : 'Offline-Karten, 3D, Profi-Wetter, KI · 7 Tage gratis')}
        ${row('mSummits', 'peak', 'Gipfelbuch & Badges (GPS-verifiziert)', sumCnt ? `${sumCnt} verifizierte Gipfel · Anti-Fake Peak-Collector` : 'Gipfel automatisch per GPS sammeln · kein manuelles Abhaken')}
        ${row('mAuth', 'user', authUser ? `Konto: ${AP.esc(authUser.email || 'Angemeldet')}` : 'Konto & Cloud-Sync (freiwillig)', authUser ? 'Pro-Status & Merkliste synchronisiert · verwalten' : 'Mit E-Mail, Google oder Apple anmelden – App geht auch ohne')}
        ${AP.i18n ? AP.i18n.pickerHtml() : ''}
        ${row('mOrigin', 'home', 'Startort', AP.esc(AP.home()?.name || 'nicht gewählt'))}
        ${row('mSetup', 'walk', 'Können und Anreise', AP.esc(AP.setup.brief()))}
        ${isNative ? '' : row('mInstall', 'dl', MO.deferred ? 'App jetzt installieren' : 'App aufs Handy', MO.deferred ? 'Ein Klick, dann ist die App auf dem Gerät' : `QR-Code, Android-APK ${AP.VERSION} oder iPhone`)}
        ${!isNative && MO.deferred ? row('mPhone', 'dl', 'App aufs Handy', `QR-Code, Android-APK ${AP.VERSION} oder iPhone`) : ''}
        ${row('mBack', 'share', 'Sichern und übertragen', 'Merkliste, Routen, Profil und Logbuch als Datei')}
      <details class="set-sub"><summary>Weitere Einstellungen<i class="ws-ch">${AP.ic('next', 16)}</i></summary>
        ${row('mAi', 'spark', 'Berg-KI', ai)}
        ${row('mPhotos', 'camera', 'Fotos und Street View', ph)}
        ${sw('mSharp', AP.map.sharp?.(), 'Hohe Kartenschärfe', 'Auch auf schwächeren Geräten, braucht mehr Akku')}
        ${sw('mWake', AP.mytour?.wakeOn?.(), 'Display wachhalten', 'Bildschirm bleibt an, solange du unterwegs bist')}
        ${row('mResetDef', 'sliders', 'Auf Standard-Einstellungen zurücksetzen', 'Wie frisch geöffnet (Filter, Ebenen & Karte zurücksetzen – Touren & Logbuch bleiben!)')}
        ${row('mWipe', 'trash', 'Alle Daten auf diesem Gerät löschen', 'Entfernt Merkliste, Routen, Profil, Logbuch, Verlauf und Offline-Karten')}
      </details>
      <details class="set-sub" open><summary>Impressum, Datenschutz, AGB &amp; Haftung<i class="ws-ch">${AP.ic('next', 16)}</i></summary>
        <button class="list-item" data-legal="impressum"><div class="grow"><b>Impressum</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="privacy"><div class="grow"><b>Datenschutz</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="agb"><div class="grow"><b>AGB &amp; Pro-Bedingungen</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="disclaimer"><div class="grow"><b>Haftung und Eigenverantwortung</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="sources"><div class="grow"><b>Datenquellen &amp; Open-Source-Lizenzen</b></div>${AP.ic('next', 18)}</button>
      </details>
      <p class="muted" id="mVerTap" style="text-align:center;margin:14px 0 2px;font-size:12.5px">All in Alps v${AP.VERSION}</p>`;
  };
  MO.bindSettings = (el, again) => {
    const on = (id, fn) => { const b = AP.$('#' + id, el); if (b) b.onclick = fn; };
    on('mPro', () => AP.pro?.open?.(null, again));
    on('mSummits', () => AP.summits?.open?.());
    on('mAuth', () => AP.auth?.open?.(again));
    AP.i18n?.bindPicker?.(el, again);
    on('mSetup', () => AP.setup.open('me'));
    on('mOrigin', () => AP.discover.pickOrigin(again));
    on('mAi', () => AP.ai.settings(again));
    on('mPhotos', () => AP.street.settings(again));
    on('mInstall', MO.install);
    on('mPhone', AP.setup.phone);
    const sh = AP.$('#mSharp', el); if (sh) sh.onchange = (e) => { AP.map.setSharp(e.target.checked); AP.toast(e.target.checked ? 'Karte in voller Schärfe' : 'Karte passt die Schärfe automatisch an'); };
    const wk = AP.$('#mWake', el); if (wk) wk.onchange = (e) => AP.mytour.setWake(e.target.checked);
    on('mBack', () => AP.help.backup());
    on('mResetDef', () => MO.resetDefaults());
    on('mWipe', () => MO.wipeAll());
    on('mHelp', () => AP.help.open());
    AP.$$('[data-legal]', el).forEach((b) => (b.onclick = () => MO.legal(b.dataset.legal)));
  };
  MO.resetDefaults = () => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Standard-Einstellungen?</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <p class="muted" style="margin:0 0 14px">Setzt Karte, Ebenen, Filter, 3D, Sonne/Schatten, Trinkwasser, Tempo und Start-Einstellungen so zurück, als würdest du die App neu öffnen. <b>Deine Merkliste, dein Profil, dein Logbuch und deine verifizierten Gipfel bleiben erhalten.</b></p>
    <div class="row" style="gap:8px"><button type="button" class="btn ghost grow" data-close>Abbrechen</button><button type="button" class="btn primary grow" id="defConfirm">Zurücksetzen</button></div>`, (c, close) => {
    AP.$('#defConfirm', c).onclick = () => {
      const resetKeys = ['disc', 'overlays6', 'base', 'sharp', 'wake', 'wxReg', 'wxPins', 'season', 'level', 'tempo', 'abo', 'travelMode', 'setupDone', 'intro38', 'bgHint'];
      for (const k of resetKeys) AP.store.set(k, null);
      try { AP.sun?.toggle?.(false); AP.water?.toggle?.(false); } catch {}
      close();
      AP.toast('Auf Standard-Einstellungen zurückgesetzt');
      setTimeout(() => location.reload(), 400);
    };
  });
  MO.wipeAll = () => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Alle Daten löschen?</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <p class="muted" style="margin:0 0 14px">Damit werden alle lokal gespeicherten Daten auf diesem Gerät unwiderruflich entfernt: Merkliste, eigene Routen, Profil, Touren-Logbuch, KI-Verlauf, eigene Schlüssel, Einstellungen und Offline-Karten.</p>
    <div class="row" style="gap:8px"><button type="button" class="btn ghost grow" data-close>Abbrechen</button><button type="button" class="btn danger grow" id="wipeConfirm">Jetzt alles löschen</button></div>`, (c, close) => {
    AP.$('#wipeConfirm', c).onclick = async () => {
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith('ap2_')) localStorage.removeItem(k);
        sessionStorage.clear();
        if (window.caches) {
          const ks = await caches.keys();
          await Promise.all(ks.filter((k) => /^ap2-(offline|img|geo|last|tiles|style)/.test(k)).map((k) => caches.delete(k)));
        }
        if (window.indexedDB?.deleteDatabase) indexedDB.deleteDatabase('ap2-logbook');
      } catch {}
      close();
      AP.toast('Alle lokalen Daten gelöscht');
      setTimeout(() => location.reload(), 450);
    };
  });
  MO.render = (el) => AP.mytour.render(el);

  /* Kurze Einführung, zu finden in der Hilfe */
  MO.intro = () => {
    // [Symbol, Titel, Text, worauf in der App gezeigt wird]
    const S = [
      ['compass', 'Entdecken', 'Wähle deinen Startort und den Tag. Zuoberst stehen die Touren, die an diesem Tag passen. Grün heisst Ja, Gelb heisst Mit Vorsicht, Rot heisst Eher nicht.', '[data-tab="discover"]'],
      ['map', 'Karte und Wetter', '«Karte» zeigt Wege, Bahn und Bus und die Touren rundherum. «Wetter» zeigt, wo es schön wird, und im Winter die Lawinengefahr.', '[data-tab="map"], [data-tab="weather"]'],
      ['user', 'Profil', 'Unter «Profil» findest du deine geplante Tour, Packliste, Live-Aufzeichnung, Touren-Sammlung mit Fotos und Story-Bildern sowie deine Einstellungen.', '[data-tab="mytour"]'],
      ['sos', 'Notruf', 'Der rote Knopf ist immer da. Er zeigt die Nummern der Rega (1414) und des Notrufs (112) und deinen Standort zum Vorlesen.', '#sosBtn'],
      ['spark', 'Fragen statt suchen', 'Tippe oben rechts auf den violetten Knopf und schreib, worauf du Lust hast. Die Berg-KI schlägt dir passende Touren vor.', '#sbAi']
    ];
    let i = 0;
    const prevFocus = document.activeElement;
    const ov = document.createElement('div');
    ov.className = 'intro';
    const draw = () => {
      const [ic, t, x] = S[i];
      ov.innerHTML = `<div class="intro-card" role="dialog" aria-modal="true" aria-label="Einführung">
        <div class="intro-ic">${AP.ic(ic, 40)}</div>
        <h2>${t}</h2><p>${x}</p>
        <div class="intro-dots">${S.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
        <div class="row" style="gap:8px;width:100%"><button class="btn ghost" id="inSkip">${i === S.length - 1 ? 'Zurück' : 'Überspringen'}</button><button class="btn primary grow" id="inNext">${i === S.length - 1 ? 'Los geht\'s' : 'Weiter'}</button></div>
      </div>`;
      AP.$('#inNext', ov).onclick = () => { if (i < S.length - 1) { i++; draw(); } else done(); };
      AP.$('#inSkip', ov).onclick = () => { if (i === S.length - 1) { i--; draw(); } else done(); };
      AP.$$('.intro-hl').forEach((b) => b.classList.remove('intro-hl'));
      AP.$$(S[i][3]).forEach((b) => b.classList.add('intro-hl'));
      AP.$('#inNext', ov)?.focus();
    };
    const done = (fromPop) => { AP.store.set('intro38', 1); ov.remove(); document.removeEventListener('keydown', key); AP.$$('.intro-hl').forEach((b) => b.classList.remove('intro-hl')); if (fromPop !== true) AP.layerDone(done); prevFocus?.focus?.(); };
    ov.addEventListener('intro:close', () => done());
    const key = (e) => {
      if (e.key === 'Escape') done();
      else if (e.key === 'ArrowRight' && i < S.length - 1) { i++; draw(); }
      else if (e.key === 'ArrowLeft' && i) { i--; draw(); }
      else if (e.key === 'Tab') {
        const fs = AP.$$('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', ov);
        if (fs.length) {
          if (e.shiftKey && document.activeElement === fs[0]) { e.preventDefault(); fs[fs.length - 1].focus(); }
          else if (!e.shiftKey && document.activeElement === fs[fs.length - 1]) { e.preventDefault(); fs[0].focus(); }
        }
      }
    };
    document.addEventListener('keydown', key);
    let sx = 0;
    ov.addEventListener('pointerdown', (e) => (sx = e.clientX));
    ov.addEventListener('pointerup', (e) => { const d = e.clientX - sx; if (Math.abs(d) > 60) { i = Math.max(0, Math.min(S.length - 1, i + (d < 0 ? 1 : -1))); draw(); } });
    document.body.appendChild(ov);
    AP.layerPush(done);
    draw();
  };

  /* Regenradar: Karte mit Radar + Prognose, darunter Regen für einen Ort (Standort, Startort oder angetippt) */
  let rainPin = null;
  MO.radarView = (el) => {
    const M = AP.map;
    const start = M.me?.ll ? { ll: M.me.ll, name: 'Dein Standort' } : AP.home() ? { ll: AP.home().ll, name: AP.home().name } : { ll: [8.23, 46.8], name: 'Mitte der Schweiz' };
    el.innerHTML = `<h1 class="sr">Regenradar</h1><div class="row" style="justify-content:space-between"><button class="back" data-back>${AP.ic('back', 18)} Zurück</button><span class="live"><i></i> Live</span></div>
      <div class="card nc" id="ncCard"><div class="skeleton" style="height:46px"></div></div>
      <div class="label">Springen zu</div>
      <div class="chips" id="rJump">${[['Jetzt', 0], ['+1 h', 1], ['+3 h', 3], ['+6 h', 6], ['+12 h', 12], ['Morgen', 'm'], ['+48 h', 47]].map(([l, h]) => `<button class="chip" data-h="${h}">${l}</button>`).join('')}</div>
      <div class="card" style="margin-top:12px"><div class="row">${AP.ic('pin')}<span class="muted" style="font-size:13px"><b style="color:var(--ink)">Karte antippen</b> und du siehst, wann es dort regnet. Ziehen am Regler oben zeigt Radar der letzten 2 Stunden und die Prognose bis 48 Stunden.</span></div></div>
      <p class="muted" style="margin-top:10px">Radar: RainViewer. Prognose: MeteoSchweiz-Modell ICON-CH über Open-Meteo. Punkte: MeteoSchweiz-Messstationen, an denen es gerade regnet.</p>`;
    AP.$('[data-back]', el).onclick = () => AP.back();
    if (!AP.radar.on) AP.radar.toggle(true);
    // Überblick über die Schweiz (Radar ist nur grob aufgelöst)
    if (M.gl?.getZoom?.() > 8.6) M.showCH(900);
    AP.panel.set(AP.wide() ? 'full' : 'peek');
    AP.$$('#rJump [data-h]', el).forEach((b) => (b.onclick = () => {
      AP.$$('#rJump .chip', el).forEach((x) => x.classList.toggle('on', x === b));
      const h = b.dataset.h;
      let t = Date.now() + (+h || 0) * 36e5;
      if (h === 'm') { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(12, 0, 0, 0); t = +d; }
      AP.radar.jump(t);
    }));
    let ncTok = 0;
    const load = async (p) => {
      const card = AP.$('#ncCard', el);
      if (!card) return;
      const my = ++ncTok;
      if (rainPin) rainPin.remove();
      const pe = document.createElement('div'); pe.className = 'rain-pin'; pe.innerHTML = AP.ic('drop', 16);
      rainPin = M.addHtmlMarker(pe, p.ll);
      card.innerHTML = `<div class="nc-where">${AP.ic('pin', 16)} ${AP.esc(p.name)}</div><div class="skeleton" style="height:46px"></div>`;
      try {
        const nc = await AP.weather.nowcast(p.ll);
        if (AP.app.view !== 'radar' || my !== ncTok) return;
        card.innerHTML = `<div class="nc-where">${AP.ic('pin', 16)} ${AP.esc(p.name)}</div>${AP.weather.nowcastHtml(nc)}`;
      } catch { if (my === ncTok) AP.failed(card, 'Vorhersage', () => load(p), `<div class="nc-where">${AP.ic('pin', 16)} ${AP.esc(p.name)}</div>`); }
    };
    MO._rainTap && AP.off?.('radar:tap', MO._rainTap);
    MO._rainTap = async (ll) => { if (AP.app.view !== 'radar') return; AP.panel.set(AP.wide() ? 'full' : 'half'); const pl = { ll, name: 'Gewählter Ort' }; load(pl); const mine = ncTok; const r = AP.place?.commune ? await AP.place.commune(ll).catch(() => null) : null; if (r && mine === ncTok && AP.app.view === 'radar') { pl.name = r; const w = AP.$('.nc-where', el); if (w) w.innerHTML = `${AP.ic('pin', 16)} ${AP.esc(r)}`; } };
    if (!MO._rainBound) { MO._rainBound = true; AP.on('radar:tap', (ll) => MO._rainTap(ll)); AP.on('view', (v) => { if (v !== 'radar' && rainPin) { rainPin.remove(); rainPin = null; } }); }
    load(start);
  };

  MO.install = async () => {
    if (MO.deferred) {
      const d = MO.deferred; MO.deferred = null;
      try { d.prompt(); const r = await d.userChoice; AP.toast(r?.outcome === 'accepted' ? 'App wird installiert' : 'Installation abgebrochen'); } catch { AP.toast('Installieren ging nicht. Im Browser-Menü «Zum Startbildschirm hinzufügen» wählen.', 6000); }
      return;
    }
    AP.setup.phone();
  };
  // 1-Klick-Installation: der Browser meldet, dass die App installierbar ist
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); MO.deferred = e; AP.emit('installable', true); });
  window.addEventListener('appinstalled', () => { MO.deferred = null; AP.toast('All in Alps ist installiert'); });

  MO.help = () => AP.help.open();

  MO.legal = (k) => {
    const B = {
      impressum: ['Impressum', `<div class="card"><b>Verantwortlich</b><p class="muted" style="line-height:1.7">Alex Brunner<br>Breitistrasse 60, 8421 Dättlikon, Schweiz<br>E-Mail: <a href="mailto:allinalps.ch@gmail.com">allinalps.ch@gmail.com</a></p></div>`],
      privacy: ['Datenschutz', `<div class="card"><p class="muted">All in Alps speichert Startort, gewählte Tour, Packliste, Merkliste, Profil und Logbuch (mit Fotos und GPS-Spuren) nur lokal auf deinem Gerät. Es gibt kein Tracking, keine Werbung, keine Marketing-Cookies und keine externen Google Fonts (Schriften sind lokal eingebunden). Ein Konto ist freiwillig, die App läuft ganz ohne. Dein GPS-Standort verlässt das Gerät nicht, ausser du teilst ihn im Notruf-Fenster selbst.</p><p class="muted"><b>Externe Datenanbieter:</b> Beim Laden von Karten, Routen, Wetter, Fahrplan, Webcams und Downloads wird deine IP-Adresse technisch bedingt übermittelt an: swisstopo/geo.admin.ch, BAFU, MeteoSchweiz, Mapterhorn, Open-Meteo, MET Norway (api.met.no), transport.opendata.ch, SLF, RainViewer, OpenSnowMap, Roundshot, BRouter.de, OSRM (routing.openstreetmap.de), Overpass API (overpass-api.de), Wikipedia, Wikimedia Commons, Wikidata (query.wikidata.org), Panoramax, Netlify und GitHub Pages (APK-Download); mit eigenem Schlüssel auch Google und Mapillary.</p><p class="muted"><b>Freiwilliges Konto &amp; Cloud-Sync:</b> Meldest du dich freiwillig über Supabase (E-Mail-Code, Google oder Apple) für Pro-Sync an, werden E-Mail, Pro-Status und synchronisierte Touren dort gespeichert. Beim optionalen Freunde-Konto (Netlify) werden Name, Benutzername, Code und verschlüsselte Sicherung gespeichert; GPS-Spuren, Startpunkt und Fotos werden nie an Freunde übertragen.</p><p class="muted"><b>All in Alps Pro:</b> Der Gratis-Test wird lokal vermerkt; spätere Käufe wickeln Google Play / Apple App Store ab, die App erhält keine Zahlungsdaten.</p><p class="muted"><b>Planungs-KI &amp; Missbrauchsschutz:</b> Deine Fragen und passende Touren-, Wetter- und Fahrplandaten gehen an Anthropic (Claude) über Netlify (oder mit eigenem Schlüssel direkt an Anthropic/Google). Für das Tages-/Monatslimit speichert Netlify Blobs einen täglich wechselnden, nicht rückführbaren SHA-256-Hash deiner IP-Adresse; ältere Tageseinträge werden automatisch gelöscht. Gib keine sensiblen Daten im Chat ein.</p><p class="muted"><b>Export &amp; Löschen:</b> Unter «Profil» kannst du alle Daten als Datei sichern oder unter «Weitere Einstellungen → Alle Daten auf diesem Gerät löschen» vollständig entfernen.</p><p class="muted">Kontakt und Auskunft (nDSG / DSGVO): Alex Brunner, Breitistrasse 60, 8421 Dättlikon, <a href="mailto:allinalps.ch@gmail.com">allinalps.ch@gmail.com</a>.</p></div>`],
      agb: ['AGB & Pro-Bedingungen', `<div class="card"><p class="muted"><b>Gratis &amp; Pro:</b> Sicherheitsrelevante Grundfunktionen (SLF-Lawinenbulletin, Tageswetter, Rega-Notfall-Koordinaten) bleiben immer gratis. All in Alps Pro ist als Jahresabo (CHF 29.90/Jahr, 7 Tage gratis testen), Monatsabo (CHF 4.90/Monat) oder Pro Lifetime (CHF 79.– einmalig) verfügbar.</p><p class="muted"><b>Kündigung &amp; Abrechnung:</b> Käufe und Kündigungen laufen über den jeweiligen Store (Google Play / Apple App Store). ÖV- und Bergbahn-Preise sind unverbindliche Schätzungen.</p><p class="muted"><b>Berg-KI Fair-Use:</b> Gratis bis 3 Fragen/Woche; in All in Alps Pro (inkl. Pro Lifetime) gilt zum Schutz vor Missbrauch ein Fair-Use-Limit von 150 Anfragen pro Monat.</p><p class="muted"><b>Eigenverantwortung:</b> Alle Angaben sind unverbindliche Planungshilfen. Es gilt schweizerisches Recht. <a href="./agb.html" target="_blank" rel="noopener">Vollständige AGB öffnen</a></p></div>`],
      disclaimer: ['Haftung', `<div class="card"><p class="muted">Routen, Gehzeiten, Wetter, Fahrplan und Lawineninfos sind Planungshilfen. Sie ersetzen nicht die eigene Beurteilung vor Ort, offizielle Sperrungen, das SLF-Lawinenbulletin, Erfahrung und gute Ausrüstung. Keine Gewähr für Vollständigkeit und Aktualität.</p><p><b>Im Notfall: Rega 1414 oder 112.</b></p></div>`],
      sources: ['Datenquellen & Lizenzen', `<div class="card"><p class="muted" style="line-height:1.7">Wanderrouten, Winterwander- und Schneeschuhwege, Sperrungen: SchweizMobil / ASTRA (geo.admin.ch) &amp; OpenStreetMap (ODbL)<br>Karten, Höhenprofil, Haltestellen, Steile Hänge: swisstopo, BAV (geo.admin.ch)<br>3D-Gelände: Mapterhorn<br>Fahrplan: transport.opendata.ch<br>Wildruhezonen: BAFU und Kantone (geo.admin.ch)<br>Skipisten: OpenSnowMap (ODbL)<br>Webcams: Roundshot<br>Routenplaner &amp; POIs: BRouter.de, OSRM (routing.openstreetmap.de) &amp; Overpass API mit OpenStreetMap-Daten (ODbL)<br>Wetter: Open-Meteo (CC BY 4.0, MeteoSchweiz ICON-CH) &amp; MET Norway (api.met.no)<br>Schneehöhen: MeteoSchweiz (geo.admin.ch)<br>Regenradar: RainViewer<br>Lawinenbulletin: WSL-Institut SLF (CC BY 4.0)<br>Ortsbilder &amp; Gipfel: Wikipedia (CC BY-SA), Wikidata (CC0)<br>Fotos, 360°-Panoramen: Wikimedia Commons (Urheber beim Bild), Panoramax (CC BY-SA), Mapillary (CC BY-SA, BYOK)<br>Planungs-KI: Anthropic (Claude) über Netlify oder eigener Schlüssel (Anthropic / Google)<br><b>Open-Source-Lizenzen:</b> Plus Jakarta Sans (SIL OFL 1.1), MapLibre GL JS (BSD-3-Clause), qrcode.js (MIT), @anthropic-ai/sdk (MIT), Capacitor Plugins (MIT). <a href="./LICENSES.txt" target="_blank" rel="noopener">LICENSES.txt</a></p></div>`]
    }[k];
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${B[0]}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>${B[1]}`);
  };
})();
