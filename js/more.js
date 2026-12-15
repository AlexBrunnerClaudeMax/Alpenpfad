/* Karte-Tab, Mehr-Menü, Info-Seiten */
(function () {
  'use strict';
  const AP = window.AP;
  const MO = (AP.more = {});

  /* Karte-Tab: alle Kartenfunktionen an einem Ort (Kartenart + Ebenen als Symbol-Kacheln) */
  MO.mapView = async (el) => {
    const winter = AP.settings.season === 'winter';
    const M = AP.map;
    const bases = [['map', 'map', 'Landeskarte'], ['modern', 'compass', 'Modern'], ['photo', 'camera', 'Luftbild']];
    const legOn = (b) => !winter && (b === 'modern' || (M.is3d && b !== 'photo'));
    const t = (id, on, ic, label) => `<label class="ltile"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="lt-ic">${AP.ic(ic, 22)}</span><span>${label}</span></label>`;
    el.innerHTML = `
      <div class="base-pick" id="mvBase">${bases.map(([k, ic, l]) => `<button data-b="${k}" class="${M.base === k ? 'on' : ''}"><span class="bp-ic bp-${k}">${AP.ic(ic, 22)}</span><b>${l}</b></button>`).join('')}</div>
      <div class="tools2">
        <button id="mvPlan"><span class="t2-ic">${AP.ic('pen', 20)}</span><b>Route planen</b></button>
        <button id="mvStreet" class="${AP.street?.on ? 'on' : ''}"><span class="t2-ic man">${AP.street?.MAN || ''}</span><b>Fotos und 360°</b></button>
        <button id="mv3d" class="${M.is3d ? 'on' : ''}" aria-pressed="${M.is3d}"><span class="t2-ic"><b>3D</b></span><b>3D-Ansicht</b></button>
        <button id="mvOff"><span class="t2-ic">${AP.ic('down', 20)}</span><b>Ausschnitt offline puffern</b></button>
      </div>
      <div class="label" style="margin-top:14px">Ebenen</div>
      <div class="ltiles">
        ${t('mvTours', M.showAll, 'route', 'Touren')}
        ${t('mvTrails', M.overlays.trails, winter ? 'snowshoe' : 'walk', winter ? 'Winterwege' : 'Wanderwege')}
        ${t('mvRadar', AP.radar?.on, 'radar', 'Regen')}
        ${t('mvFog', AP.fog?.on, 'cloud', 'Nebel')}
        ${t('mvSnow', AP.snow?.on, 'snow', 'Schnee')}
        ${t('mvCams', AP.webcams?.on, 'camera', 'Webcams')}
        ${winter ? t('mvSlf', AP.avalanche?.mapOn, 'avalanche', 'Lawinen') + t('mvWrz', M.overlays.wrz === true, 'shield', 'Wildruhezonen') : ''}
        ${winter ? t('mvSki', M.overlays.ski === true, 'ski', 'Skigebiete') + t('mvPistes', M.overlays.pistes === true, 'ski', 'Pistenplan') : ''}
        ${t('mvSlope', M.overlays.slope, 'alert', 'Steile Hänge')}
        ${t('mvOev', M.overlays.oev !== false, 'train', 'ÖV')}
        ${t('mvSights', M.overlays.sights === true, 'star', 'Sehenswert')}
        ${winter ? '' : t('mvWrz', M.overlays.wrz === true, 'shield', 'Wildruhezonen')}
      </div>
      ${M.base === 'map' && (M.gl?.getZoom?.() || 0) < 7 ? `<p class="muted" style="margin:8px 2px 0;font-size:12.5px">Landeskarte: Für Details hineinzoomen.</p>` : ''}
      <div class="tleg" id="mvLeg" ${legOn(M.base) ? '' : 'hidden'}><span><i class="tl-h"></i>Wanderweg</span><span><i class="tl-m"></i>Bergweg</span><span><i class="tl-a"></i>Alpinweg</span></div>
      <p class="muted" style="margin:10px 2px 0;font-size:12.5px">Lange auf die Karte drücken: Infos zu jedem Ort.</p>`;
    const showTours = async () => { await AP.data.ready; if (AP.app.view !== 'map') return; M.showTours(M.showAll ? AP.data.tours.filter((x) => x.winter === winter) : []); };
    const save = () => { AP.store.set('overlays4', M.overlays); M.applyOverlays(); };
    const on = (id, fn) => { const c = AP.$('#' + id, el); if (c) c.onchange = (e) => fn(e.target.checked); };
    AP.$('#mvPlan', el).onclick = () => AP.plan.start({ free: true });
    AP.$('#mvStreet', el).onclick = () => { AP.street.toggle(); };
    AP.$('#mv3d', el).onclick = () => { M.set3d(!M.is3d); };
    AP.$('#mvOff', el).onclick = () => AP.offline.saveArea();
    // Zustand in beide Richtungen gleich halten (Knopf oben rechts, Männchen, Wetter-Tab)
    const sync = () => {
      if (!el.isConnected || AP.app.view !== 'map') return;
      const b3 = AP.$('#mv3d', el); if (b3) { b3.classList.toggle('on', M.is3d); b3.setAttribute('aria-pressed', String(M.is3d)); }
      const st = AP.$('#mvStreet', el); if (st) st.classList.toggle('on', !!AP.street?.on);
      const sn = AP.$('#mvSnow', el); if (sn) sn.checked = !!AP.snow?.on;
      const sl = AP.$('#mvSlf', el); if (sl) sl.checked = !!AP.avalanche?.mapOn;
      const lg = AP.$('#mvLeg', el); if (lg) lg.hidden = !legOn(M.base);
      const sp = AP.$('#mvSlope', el); if (sp) sp.checked = !!M.overlays.slope;
      const wz = AP.$('#mvWrz', el); if (wz) wz.checked = M.overlays.wrz === true;
      const sk = AP.$('#mvSki', el); if (sk) sk.checked = M.overlays.ski === true;
      const pi = AP.$('#mvPistes', el); if (pi) pi.checked = M.overlays.pistes === true;
    };
    if (!MO._syncBound) { MO._syncBound = true; ['3d', 'street', 'snow', 'snow:off', 'overlays'].forEach((ev) => AP.on(ev, () => MO._sync?.())); }
    MO._sync = sync;
    AP.$$('#mvBase button', el).forEach((b) => (b.onclick = () => { M.setBase(b.dataset.b); AP.$$('#mvBase button', el).forEach((x) => x.classList.toggle('on', x === b)); AP.$('#mvLeg', el).hidden = !legOn(b.dataset.b); }));
    on('mvTours', (v) => { M.showAll = v; showTours(); });
    on('mvTrails', (v) => { M.overlays.trails = v; save(); });
    on('mvOev', (v) => { M.overlays.oev = v; save(); });
    on('mvSights', (v) => { M.overlays.sights = v; save(); });
    on('mvSki', (v) => { M.overlays.ski = v; save(); });
    on('mvPistes', (v) => { M.overlays.pistes = v; save(); if (v && AP.map.gl.getZoom() < 10.5) AP.toast('Den Pistenplan sieht man, wenn du auf ein Skigebiet zoomst'); });
    on('mvSlope', (v) => { M.overlays.slope = v; save(); if (v && M.gl.getZoom() < 8) AP.toast('Steile Hänge sieht man ab Zoom 8'); });
    on('mvWrz', (v) => { M.overlays.wrz = v; save(); if (v && M.gl.getZoom() < 9) AP.toast('Wildruhezonen: für Details hineinzoomen'); });
    on('mvRadar', (v) => (v ? AP.app.go('radar') : AP.radar.toggle(false)));
    on('mvFog', (v) => AP.fog.toggle(v));
    on('mvSnow', (v) => AP.snow.toggle(v));
    on('mvCams', (v) => AP.webcams.toggle(v));
    on('mvSlf', (v) => AP.avalanche.toggleMap(v));
    M.clearRoute();
    showTours();
  };

  /* Einstellungen und Hilfe (unten auf «Meine») */
  MO.settingsHtml = () => {
    const winter = AP.settings.season === 'winter';
    const ai = AP.ai?.mode?.() === 'claude' ? 'Claude (eigener Schlüssel)' : AP.ai?.mode?.() === 'server' ? 'Claude über den App-Server' : 'Gratis-KI';
    const sw = (id, on, t, s) => `<label class="list-item switch-row" style="margin:0;border:0;border-radius:0"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span><b>${t}</b><small>${s}</small></span></label>`;
    const ph = AP.street?.gKey?.() ? 'Google Street View eingeschaltet' : 'Panoramax, Wikimedia Commons';
    const row = (id, ic, t, s) => `<button class="list-item" id="${id}"><div class="li-ic">${AP.ic(ic)}</div><div class="grow"><b>${t}</b><small>${s}</small></div>${AP.ic('next', 18)}</button>`;
    return `
      <div class="label">Einstellungen</div>
      <div class="card">
        ${row('mSeason', winter ? 'snow' : 'sun', 'Saison: ' + (winter ? 'Winter' : 'Sommer'), 'Antippen zum Wechseln')}
        ${row('mOrigin', 'home', 'Startort', AP.esc(AP.settings.origin?.name || 'nicht gewählt'))}
        ${row('mAi', 'spark', 'Planungs-KI', ai)}
        ${row('mPhotos', 'camera', 'Fotos und Street View', ph)}
        ${sw('mSharp', AP.map.sharp?.(), 'Hohe Kartenschärfe', 'Volle Auflösung, auch auf schwächeren Geräten (braucht mehr Akku)')}
        ${sw('mWake', AP.mytour?.wakeOn?.(), 'Display wachhalten', 'Bildschirm bleibt an, solange «Unterwegs» läuft')}
        ${row('mInstall', 'down', MO.deferred ? 'App jetzt installieren' : 'App installieren', MO.deferred ? 'Ein Klick, dann ist die App auf dem Gerät' : 'Auf Startbildschirm oder Computer')}
        ${row('mHelp', 'info', 'So funktioniert die App', 'Kurze Einführung')}
      </div>
      <div class="label">Rechtliches</div>
      <div class="card">
        <button class="list-item" data-legal="impressum"><div class="grow"><b>Impressum</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="privacy"><div class="grow"><b>Datenschutz</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="disclaimer"><div class="grow"><b>Haftung und Eigenverantwortung</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="sources"><div class="grow"><b>Datenquellen</b></div>${AP.ic('next', 18)}</button>
      </div>
      <p class="muted" style="text-align:center;margin-top:16px">AlpenPfad Schweiz ${AP.VERSION}</p>`;
  };
  MO.bindSettings = (el, again) => {
    const on = (id, fn) => { const b = AP.$('#' + id, el); if (b) b.onclick = fn; };
    on('mSeason', () => { AP.settings.season = AP.settings.season === 'winter' ? 'summer' : 'winter'; again(); });
    on('mOrigin', () => AP.discover.pickOrigin(again));
    on('mAi', () => AP.ai.settings(again));
    on('mPhotos', () => AP.street.settings(again));
    on('mInstall', MO.install);
    const sh = AP.$('#mSharp', el); if (sh) sh.onchange = (e) => { AP.map.setSharp(e.target.checked); AP.toast(e.target.checked ? 'Karte in voller Schärfe' : 'Karte passt die Schärfe automatisch an'); };
    const wk = AP.$('#mWake', el); if (wk) wk.onchange = (e) => AP.mytour.setWake(e.target.checked);
    on('mHelp', () => MO.intro(true));
    AP.$$('[data-legal]', el).forEach((b) => (b.onclick = () => MO.legal(b.dataset.legal)));
  };
  MO.render = (el) => AP.mytour.render(el);

  /* Kurze Einführung beim ersten Start (und unter Meine > So funktioniert die App) */
  MO.intro = (force) => {
    if (!force && AP.store.get('intro38')) return;
    const S = [
      ['mountain', 'Willkommen bei AlpenPfad', 'Touren, Karte, Wetter und Sicherheit für die Schweizer Berge. So findest du dich in 30 Sekunden zurecht.'],
      ['compass', 'Entdecken', 'Passende Touren für heute, sortiert nach Anreise, Wetter und Dauer. Antippen zeigt Strecke, Anreise und Wetter. «Diese Tour machen» packt alles für unterwegs.'],
      ['map', 'Karte', 'Die Landkarte mit Wanderwegen. Oben rechts kannst du Regen, Nebel, Schnee und Webcams einblenden. Das Männchen zeigt Fotos vom Ort, «Route planen» zeichnet deinen eigenen Weg.'],
      ['cloud', 'Wetter', 'Wetter für jeden Ort, Regenradar mit Vorhersage, Webcams und im Winter die Lawinenlage.'],
      ['route', 'Meine', 'Deine gewählte Tour mit Packliste und eigenen Routen. Unten findest du die Einstellungen.'],
      ['sos', 'Notruf', 'Der rote Knopf unten rechts ist immer da. Ein Tipp zeigt die Nummern (Rega 1414, Notruf 112) zum direkten Anrufen und deinen Standort zum Vorlesen.'],
      ['spark', 'Fragen statt suchen', 'Tippe oben rechts auf den violetten Knopf und schreib einfach, worauf du Lust hast. Die App schlägt dir passende Touren vor.']
    ];
    let i = 0;
    const ov = document.createElement('div');
    ov.className = 'intro';
    const draw = () => {
      const [ic, t, x] = S[i];
      ov.innerHTML = `<div class="intro-card" role="dialog" aria-label="Einführung">
        <div class="intro-ic">${ic === 'mountain' ? '<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><path d="M2 20 9 8l4 6 3-4 6 10z" fill="currentColor" opacity=".9"/><path d="m9 8 1.6 2.7L9 12l-1.4-1.6z" fill="#fff"/></svg>' : AP.ic(ic, 40)}</div>
        <h2>${t}</h2><p>${x}</p>
        <div class="intro-dots">${S.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
        <div class="row" style="gap:8px;width:100%"><button class="btn ghost" id="inSkip">${i === S.length - 1 ? 'Zurück' : 'Überspringen'}</button><button class="btn primary grow" id="inNext">${i === S.length - 1 ? 'Los geht\'s' : 'Weiter'}</button></div>
      </div>`;
      AP.$('#inNext', ov).onclick = () => { if (i < S.length - 1) { i++; draw(); } else done(); };
      AP.$('#inSkip', ov).onclick = () => { if (i === S.length - 1) { i--; draw(); } else done(); };
      const tabs = { 1: 'discover', 2: 'map', 3: 'weather', 4: 'mytour' };
      AP.$$('.tabbar [data-tab]').forEach((b) => b.classList.toggle('intro-hl', b.dataset.tab === tabs[i]));
      AP.$('#sbAi')?.classList.toggle('intro-hl', i === 6);
      AP.$('#sosBtn')?.classList.toggle('intro-hl', i === 5);
    };
    const done = (fromPop) => { AP.store.set('intro38', 1); ov.remove(); AP.$$('.intro-hl').forEach((b) => b.classList.remove('intro-hl')); if (fromPop !== true) AP.layerDone(done); };
    ov.addEventListener('intro:close', () => done());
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
    const start = M.me?.ll ? { ll: M.me.ll, name: 'Dein Standort' } : AP.settings.origin ? { ll: AP.settings.origin.ll, name: AP.settings.origin.name } : { ll: [8.23, 46.8], name: 'Kartenmitte' };
    el.innerHTML = `<div class="row" style="justify-content:space-between"><button class="back" data-back>${AP.ic('back', 18)} Zurück</button><span class="live"><i></i> Live</span></div>
      <div class="card nc" id="ncCard"><div class="skeleton" style="height:46px"></div></div>
      <div class="label">Springen zu</div>
      <div class="chips" id="rJump">${[['Jetzt', 0], ['+1 h', 1], ['+3 h', 3], ['+6 h', 6], ['+12 h', 12], ['Morgen', 'm'], ['+48 h', 47]].map(([l, h]) => `<button class="chip" data-h="${h}">${l}</button>`).join('')}</div>
      <div class="card" style="margin-top:12px"><div class="row">${AP.ic('pin')}<span class="muted" style="font-size:13px"><b style="color:var(--ink)">Karte antippen</b> und du siehst, wann es dort regnet. Ziehen am Regler oben zeigt Radar der letzten 2 Stunden und die Prognose bis 48 Stunden.</span></div></div>
      <p class="muted" style="margin-top:10px">Radar: RainViewer. Prognose: MeteoSchweiz-Modell ICON-CH über Open-Meteo. Punkte: MeteoSchweiz-Messstationen, an denen es gerade regnet.</p>`;
    AP.$('[data-back]', el).onclick = () => AP.back();
    if (!AP.radar.on) AP.radar.toggle(true);
    // Überblick über die Schweiz (Radar ist nur grob aufgelöst)
    if (M.gl?.getZoom?.() > 8.6) M.gl.easeTo({ center: [8.23, 46.8], zoom: M.mobile ? 6.8 : 7.3, pitch: 0, bearing: 0, duration: 900 });
    AP.panel.set(window.innerWidth >= 900 ? 'full' : 'peek');
    AP.$$('#rJump [data-h]', el).forEach((b) => (b.onclick = () => {
      AP.$$('#rJump .chip', el).forEach((x) => x.classList.toggle('on', x === b));
      const h = b.dataset.h;
      let t = Date.now() + (+h || 0) * 36e5;
      if (h === 'm') { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(12, 0, 0, 0); t = +d; }
      AP.radar.jump(t);
    }));
    const load = async (p) => {
      const card = AP.$('#ncCard', el);
      if (!card) return;
      if (rainPin) rainPin.remove();
      const pe = document.createElement('div'); pe.className = 'rain-pin'; pe.innerHTML = AP.ic('drop', 16);
      rainPin = M.addHtmlMarker(pe, p.ll);
      card.innerHTML = `<div class="nc-where">${AP.ic('pin', 16)} ${AP.esc(p.name)}</div><div class="skeleton" style="height:46px"></div>`;
      try {
        const nc = await AP.weather.nowcast(p.ll);
        if (AP.app.view !== 'radar') return;
        card.innerHTML = `<div class="nc-where">${AP.ic('pin', 16)} ${AP.esc(p.name)}</div>${AP.weather.nowcastHtml(nc)}`;
      } catch { card.innerHTML = `<div class="nc-where">${AP.ic('pin', 16)} ${AP.esc(p.name)}</div><p class="muted">Vorhersage gerade nicht erreichbar. Bitte später nochmals versuchen.</p>`; }
    };
    MO._rainTap && AP.off?.('radar:tap', MO._rainTap);
    MO._rainTap = async (ll) => { if (AP.app.view !== 'radar') return; AP.panel.set(window.innerWidth >= 900 ? 'full' : 'half'); load({ ll, name: 'Gewählter Ort' }); const r = AP.place?.commune ? await AP.place.commune(ll).catch(() => null) : null; if (r && AP.app.view === 'radar') { const w = AP.$('.nc-where', el); if (w) w.innerHTML = `${AP.ic('pin', 16)} ${AP.esc(r)}`; } };
    if (!MO._rainBound) { MO._rainBound = true; AP.on('radar:tap', (ll) => MO._rainTap(ll)); AP.on('view', (v) => { if (v !== 'radar' && rainPin) { rainPin.remove(); rainPin = null; } }); }
    load(start);
  };

  MO.install = async () => {
    if (MO.deferred) {
      const d = MO.deferred; MO.deferred = null;
      try { d.prompt(); const r = await d.userChoice; AP.toast(r?.outcome === 'accepted' ? 'App wird installiert' : 'Installation abgebrochen'); } catch {}
      return;
    }
    if (matchMedia('(display-mode: standalone)').matches) return AP.toast('Die App ist schon installiert.');
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">App installieren</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="card"><b>iPhone (Safari)</b><p class="muted">Teilen-Knopf antippen, dann «Zum Home-Bildschirm».</p></div>
      <div class="card"><b>Android (Chrome)</b><p class="muted">Menü ⋮ antippen, dann «App installieren».</p></div>
      <div class="card"><b>Computer (Chrome oder Edge)</b><p class="muted">Rechts in der Adresszeile auf das Installieren-Symbol klicken.</p></div>
      <p class="muted">Die installierte App holt sich neue Versionen automatisch.</p>`);
  };
  // 1-Klick-Installation: der Browser meldet, dass die App installierbar ist
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); MO.deferred = e; AP.emit('installable', true); });
  window.addEventListener('appinstalled', () => { MO.deferred = null; AP.toast('AlpenPfad ist installiert'); });

  MO.help = () => MO.intro(true);

  MO.legal = (k) => {
    const B = {
      impressum: ['Impressum', `<div class="card"><b>Verantwortlich</b><p class="muted" style="line-height:1.7">Alex Brunner<br>Breitistrasse 60, 8421 Dättlikon, Schweiz<br>E-Mail: <a href="mailto:alex.brunner464@gmail.com">alex.brunner464@gmail.com</a><br>Telefon: <a href="tel:+41774597708">+41 77 459 77 08</a></p></div>`],
      privacy: ['Datenschutz', `<div class="card"><p class="muted">AlpenPfad speichert Startort, gewählte Tour und Packliste nur lokal auf deinem Gerät. Es gibt kein Konto, kein Tracking und keine Werbung. Dein GPS-Standort verlässt das Gerät nicht, ausser du teilst ihn im Notruf-Fenster selbst.</p><p class="muted">Beim Laden von Karten, Routen, Wetter und Fahrplan wird deine IP-Adresse technisch bedingt an die Datenanbieter übermittelt (swisstopo/geo.admin.ch, BAFU, Mapterhorn, Open-Meteo, transport.opendata.ch, SLF, RainViewer, OpenSnowMap, Roundshot bei Webcams, BRouter.de beim Route planen, bei Fotos Wikipedia, Wikimedia Commons und Panoramax, mit eigenem Schlüssel auch Google und Mapillary). Für die ÖV-Suche wird der gewählte Startort übermittelt, beim Route planen die gesetzten Punkte an BRouter.de.</p><p class="muted"><b>Planungs-KI:</b> Deine Fragen und die von der App gefundenen Touren, Wetter- und Fahrplandaten gehen an den gewählten KI-Dienst: ohne Schlüssel an Pollinations.ai (Gratis-KI), mit eigenem Schlüssel direkt an Anthropic (Claude), beim App-Server über Netlify an Anthropic. Der Verlauf bleibt nur auf deinem Gerät, «Neu» löscht ihn. Gib dort keine sensiblen Daten ein.</p><p class="muted"><b>Offline-Karten und Tracking:</b> Offline gespeicherte Karten, die aufgezeichnete Spur und der letzte Standort für den Notruf liegen nur auf deinem Gerät und lassen sich unter «Meine» löschen.</p><p class="muted">Kontakt und Auskunft: Alex Brunner, Breitistrasse 60, 8421 Dättlikon, <a href="mailto:alex.brunner464@gmail.com">alex.brunner464@gmail.com</a>. Daten löschen: Browserdaten dieser Seite löschen.</p></div>`],
      disclaimer: ['Haftung', `<div class="card"><p class="muted">Routen, Gehzeiten, Wetter, Fahrplan und Lawineninfos sind Planungshilfen. Sie ersetzen nicht die eigene Beurteilung vor Ort, offizielle Sperrungen, das SLF-Lawinenbulletin, Erfahrung und gute Ausrüstung. Keine Gewähr für Vollständigkeit und Aktualität.</p><p><b>Im Notfall: Rega 1414 oder 112.</b></p></div>`],
      sources: ['Datenquellen', `<div class="card"><p class="muted" style="line-height:1.7">Wanderrouten, Winterwander- und Schneeschuhwege, Sperrungen: SchweizMobil / ASTRA über geo.admin.ch<br>Karten, Höhenprofil, Haltestellen: swisstopo, BAV (geo.admin.ch)<br>3D-Gelände: Mapterhorn<br>Fahrplan: transport.opendata.ch<br>Wildruhezonen: BAFU und Kantone (geo.admin.ch)<br>Steile Hänge: swisstopo<br>Skipisten: OpenSnowMap (ODbL)<br>Webcams: Roundshot<br>Routenplaner: BRouter.de mit OpenStreetMap-Daten (ODbL)<br>Wetter: Open-Meteo (CC BY 4.0), MeteoSchweiz-Modell ICON-CH<br>Schneehöhen: MeteoSchweiz (geo.admin.ch)<br>Regenradar: RainViewer<br>Lawinenbulletin: WSL-Institut SLF (CC BY 4.0)<br>Ortsbilder: Wikipedia (CC BY-SA)<br>Planungs-KI: Pollinations.ai (gratis) oder Claude von Anthropic<br>Hütten und Gipfel: Wikidata (CC0)<br>Fotos, 360°-Panoramen, Drohnenbilder: Wikimedia Commons (freie Lizenzen, Urheber steht beim Bild)<br>Strassenbilder: Panoramax (CC BY-SA), Mapillary (CC BY-SA, nur mit eigenem Schlüssel)<br>Google Street View: Google Maps Embed API (nur mit eigenem Schlüssel, sonst Link zu Google Maps)<br>Kartenbibliothek: MapLibre GL JS</p></div>`]
    }[k];
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${B[0]}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>${B[1]}`);
  };
})();
