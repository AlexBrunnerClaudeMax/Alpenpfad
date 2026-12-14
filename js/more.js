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
    const t = (id, on, ic, label) => `<label class="ltile"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="lt-ic">${AP.ic(ic, 22)}</span><span>${label}</span></label>`;
    el.innerHTML = `
      <div class="base-pick" id="mvBase">${bases.map(([k, ic, l]) => `<button data-b="${k}" class="${M.base === k ? 'on' : ''}"><span class="bp-ic bp-${k}">${AP.ic(ic, 22)}</span><b>${l}</b></button>`).join('')}</div>
      <div class="ltiles" style="margin-top:12px">
        ${t('mvTours', M.showAll, 'route', 'Touren')}
        ${t('mvTrails', M.overlays.trails, winter ? 'snowshoe' : 'walk', winter ? 'Winterwege' : 'Wanderwege')}
        ${t('mvRadar', AP.radar?.on, 'radar', 'Regen')}
        ${t('mvFog', AP.fog?.on, 'cloud', 'Nebel')}
        ${t('mvSnow', AP.snow?.on, 'snow', 'Schnee')}
        ${t('mvCams', AP.webcams?.on, 'camera', 'Webcams')}
        ${t('mvPhotos', AP.street?.on, 'globe', 'Fotos 360°')}
        ${winter ? t('mvSlf', AP.avalanche?.mapOn, 'avalanche', 'Lawinen') : ''}
        ${t('mvSlope', M.overlays.slope, 'alert', 'Steile Hänge')}
        ${t('mvOev', M.overlays.oev !== false, 'train', 'ÖV')}
        ${t('mvSights', M.overlays.sights === true, 'star', 'Sehenswert')}
      </div>
      <p class="muted" style="margin:10px 2px 0;font-size:12.5px">Lange auf die Karte drücken: Infos zu jedem Ort.</p>`;
    const showTours = async () => { await AP.data.ready; if (AP.app.view !== 'map') return; M.showTours(M.showAll ? AP.data.tours.filter((x) => x.winter === winter) : []); };
    const save = () => { AP.store.set('overlays4', M.overlays); M.applyOverlays(); };
    const on = (id, fn) => { const c = AP.$('#' + id, el); if (c) c.onchange = (e) => fn(e.target.checked); };
    AP.$$('#mvBase button', el).forEach((b) => (b.onclick = () => { M.setBase(b.dataset.b); AP.$$('#mvBase button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
    on('mvTours', (v) => { M.showAll = v; showTours(); });
    on('mvTrails', (v) => { M.overlays.trails = v; save(); });
    on('mvOev', (v) => { M.overlays.oev = v; save(); });
    on('mvSights', (v) => { M.overlays.sights = v; save(); });
    on('mvSlope', (v) => { M.overlays.slope = v; save(); });
    on('mvRadar', (v) => (v ? AP.app.go('radar') : AP.radar.toggle(false)));
    on('mvFog', (v) => AP.fog.toggle(v));
    on('mvSnow', (v) => AP.snow.toggle(v));
    on('mvCams', (v) => AP.webcams.toggle(v));
    on('mvPhotos', (v) => AP.street?.toggle(v));
    on('mvSlf', (v) => AP.avalanche.toggleMap(v));
    M.clearRoute();
    showTours();
  };

  MO.render = (el) => {
    const winter = AP.settings.season === 'winter';
    el.innerHTML = `
      <h1>Mehr</h1>
      <div class="grid2" style="margin-top:12px">
        <button class="tile" data-go="ai">${AP.ic('spark')}<div><b>Planungs-KI</b><small>Frag einfach</small></div></button>
        <button class="tile" data-go="webcams">${AP.ic('camera')}<div><b>Webcams</b><small>Live-Bilder</small></div></button>
        ${winter ? `<button class="tile" data-go="avalanche">${AP.ic('avalanche')}<div><b>Lawinenlage</b><small>SLF-Bulletin heute</small></div></button>` : ''}
      </div>
      <div class="label">App</div>
      <div class="card">
        <button class="list-item" id="mSeason"><div class="li-ic">${AP.ic(winter ? 'snow' : 'sun')}</div><div class="grow"><b>Saison: ${winter ? 'Winter' : 'Sommer'}</b><small>Antippen zum Wechseln</small></div></button>
        <button class="list-item" id="mOrigin"><div class="li-ic">${AP.ic('home')}</div><div class="grow"><b>Startort</b><small>${AP.esc(AP.settings.origin?.name || 'nicht gewählt')}</small></div></button>
        <button class="list-item" id="mInstall"><div class="li-ic">${AP.ic('down')}</div><div class="grow"><b>App installieren</b><small>Auf Startbildschirm oder Computer</small></div></button>
        <button class="list-item" id="mHelp"><div class="li-ic">${AP.ic('info')}</div><div class="grow"><b>So funktioniert's</b><small>Kurz erklärt</small></div></button>
      </div>
      <div class="label">Rechtliches</div>
      <div class="card">
        <button class="list-item" data-legal="impressum"><div class="grow"><b>Impressum</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="privacy"><div class="grow"><b>Datenschutz</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="disclaimer"><div class="grow"><b>Haftung und Eigenverantwortung</b></div>${AP.ic('next', 18)}</button>
        <button class="list-item" data-legal="sources"><div class="grow"><b>Datenquellen</b></div>${AP.ic('next', 18)}</button>
      </div>
      <p class="muted" style="text-align:center;margin-top:16px">AlpenPfad Schweiz ${AP.VERSION}</p>`;
    AP.$('#mSeason', el).onclick = () => { AP.settings.season = winter ? 'summer' : 'winter'; MO.render(el); };
    AP.$('#mOrigin', el).onclick = () => AP.discover.pickOrigin(() => MO.render(el));
    AP.$('#mInstall', el).onclick = MO.install;
    AP.$('#mHelp', el).onclick = MO.help;
    AP.$$('[data-legal]', el).forEach((b) => (b.onclick = () => MO.legal(b.dataset.legal)));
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
    AP.$('[data-back]', el).onclick = () => history.back();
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

  MO.install = () => {
    if (MO.deferred) { MO.deferred.prompt(); MO.deferred = null; return; }
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">App installieren</h2><button data-close>${AP.ic('close')}</button></div>
      <div class="card"><b>iPhone (Safari)</b><p class="muted">Teilen-Knopf antippen, dann «Zum Home-Bildschirm».</p></div>
      <div class="card"><b>Android (Chrome)</b><p class="muted">Menü ⋮ antippen, dann «App installieren».</p></div>
      <div class="card"><b>Computer (Chrome oder Edge)</b><p class="muted">Rechts in der Adresszeile auf das Installieren-Symbol klicken.</p></div>
      <p class="muted">Die installierte App holt sich neue Versionen automatisch.</p>`);
  };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); MO.deferred = e; });

  MO.help = () => AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">So funktioniert's</h2><button data-close>${AP.ic('close')}</button></div>
    <div class="card"><b>1 · Wohin?</b><p class="muted">Unter Entdecken Startort, Tag, Gehzeit und maximale Anreise wählen. Du siehst passende offizielle Wanderrouten, sortiert nach ÖV-Anreise und Wetter.</p></div>
    <div class="card"><b>2 · Strecke und Anreise prüfen</b><p class="muted">Höhenprofil, Sperrungen, schnellste Verbindung hin und zurück.</p></div>
    <div class="card"><b>3 · Wetter und Sicherheit</b><p class="muted">Stündliches Bergwetter im Zeitfenster deiner Wanderung, Nullgradgrenze, im Winter die Lawinenlage.</p></div>
    <div class="card"><b>4 · Packen und los</b><p class="muted">«Diese Tour machen» erstellt eine Packliste für genau diese Tour. Unterwegs zeigt die App, wie weit es noch ist.</p></div>
    <div class="notice danger" style="margin-top:10px">${AP.ic('sos')}<span>Der rote Notruf-Knopf unten ist immer da.</span></div>`);

  MO.legal = (k) => {
    const B = {
      impressum: ['Impressum', `<div class="card"><b>Verantwortlich</b><p class="muted" style="line-height:1.7">Alex Brunner<br>Breitistrasse 60, 8421 Dättlikon, Schweiz<br>E-Mail: <a href="mailto:alex.brunner464@gmail.com">alex.brunner464@gmail.com</a><br>Telefon: <a href="tel:+41774597708">+41 77 459 77 08</a></p></div>`],
      privacy: ['Datenschutz', `<div class="card"><p class="muted">AlpenPfad speichert Startort, gewählte Tour und Packliste nur lokal auf deinem Gerät. Es gibt kein Konto, kein Tracking und keine Werbung. Dein GPS-Standort verlässt das Gerät nicht, ausser du teilst ihn im Notruf-Fenster selbst.</p><p class="muted">Beim Laden von Karten, Routen, Wetter und Fahrplan wird deine IP-Adresse technisch bedingt an die Datenanbieter übermittelt (swisstopo/geo.admin.ch, Mapterhorn, Open-Meteo, transport.opendata.ch, SLF, RainViewer, bei Fotos Wikimedia Commons und Panoramax, mit eigenem Schlüssel auch Google und Mapillary). Für die ÖV-Suche wird der gewählte Startort übermittelt.</p><p class="muted">Kontakt und Auskunft: Alex Brunner, Breitistrasse 60, 8421 Dättlikon, <a href="mailto:alex.brunner464@gmail.com">alex.brunner464@gmail.com</a>. Daten löschen: Browserdaten dieser Seite löschen.</p></div>`],
      disclaimer: ['Haftung', `<div class="card"><p class="muted">Routen, Gehzeiten, Wetter, Fahrplan und Lawineninfos sind Planungshilfen. Sie ersetzen nicht die eigene Beurteilung vor Ort, offizielle Sperrungen, das SLF-Lawinenbulletin, Erfahrung und gute Ausrüstung. Keine Gewähr für Vollständigkeit und Aktualität.</p><p><b>Im Notfall: Rega 1414 oder 112.</b></p></div>`],
      sources: ['Datenquellen', `<div class="card"><p class="muted" style="line-height:1.7">Wanderrouten, Winterwander- und Schneeschuhwege, Sperrungen: SchweizMobil / ASTRA über geo.admin.ch<br>Karten, Höhenprofil, Haltestellen: swisstopo, BAV (geo.admin.ch)<br>3D-Gelände: Mapterhorn<br>Fahrplan: transport.opendata.ch<br>Wetter: Open-Meteo (CC BY 4.0)<br>Regenradar: RainViewer<br>Lawinenbulletin: WSL-Institut SLF (CC BY 4.0)<br>Hütten und Gipfel: Wikidata (CC0)<br>Fotos, 360°-Panoramen, Drohnenbilder: Wikimedia Commons (freie Lizenzen, Urheber steht beim Bild)<br>Strassenbilder: Panoramax (CC BY-SA), Mapillary (CC BY-SA, nur mit eigenem Schlüssel)<br>Google Street View: Google Maps Embed API (nur mit eigenem Schlüssel, sonst Link zu Google Maps)<br>Kartenbibliothek: MapLibre GL JS</p></div>`]
    }[k];
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${B[0]}</h2><button data-close>${AP.ic('close')}</button></div>${B[1]}`);
  };
})();
