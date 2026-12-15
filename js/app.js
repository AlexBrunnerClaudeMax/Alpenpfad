/* App-Steuerung: Ansichten, Tabs, Zurück-Taste */
(function () {
  'use strict';
  const AP = window.AP;
  const A = (AP.app = { view: null, tab: 'discover' });
  const VIEWS = {
    discover: { tab: 'discover', snap: 'half', render: (el) => AP.discover.render(el) },
    tour: { tab: null, snap: 'half', render: (el, p) => AP.tour.render(el, p) },
    mytour: { tab: 'mytour', snap: 'half', render: (el) => AP.mytour.render(el) },
    map: { tab: 'map', snap: 'half', render: (el) => AP.more.mapView(el) },
    more: { tab: 'mytour', snap: 'full', render: (el) => AP.mytour.render(el) },
    radar: { tab: 'weather', snap: 'peek', render: (el) => AP.more.radarView(el) },
    avalanche: { tab: 'weather', snap: 'half', render: (el) => AP.avalanche.view(el) },
    webcams: { tab: 'weather', snap: 'half', render: (el, p) => AP.webcams.view(el, p) },
    place: { tab: null, snap: 'half', render: (el, p) => AP.place.render(el, p) },
    station: { tab: null, snap: 'half', render: (el, p) => AP.place.station(el, p) },
    plan: { tab: 'map', snap: 'peek', render: (el, p) => AP.plan.render(el, p) },
    weather: { tab: 'weather', snap: 'full', render: (el, p) => AP.wxview.render(el, p) },
    ai: { tab: null, snap: 'full', render: (el, p) => AP.ai.render(el, p) }
  };
  const hashFor = (view, p) => view === 'tour' ? `#tour=${encodeURIComponent(p.key)}`
    : view === 'place' && p.sight ? `#sight=${encodeURIComponent(p.sight)}`
    : view === 'place' && p.ll ? `#place=${(+p.ll[0]).toFixed(5)},${(+p.ll[1]).toFixed(5)}${p.name ? ',' + encodeURIComponent(p.name) : ''}`
    : view === 'station' && p.id ? `#station=${encodeURIComponent(p.id)}`
    : `#${view}`;
  // Adresse (#tour=..., #place=..., #station=..., #weather ...) in Ansicht + Parameter übersetzen
  A.parseHash = (hash) => {
    const h = String(hash || '').replace(/^#/, '');
    const val = (n) => decodeURIComponent(h.slice(n));
    if (h.startsWith('tour=')) {
      // geteilter Link mit Tag: #tour=<key>&d=YYYY-MM-DD
      const [k, d] = h.slice(5).split('&d=');
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && AP.discover?.state) {
        const diff = Math.round((new Date(d + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5);
        if (diff >= 0 && diff <= 15) AP.discover.state.day = diff;
      }
      return ['tour', { key: decodeURIComponent(k) }];
    }
    if (h.startsWith('sight=')) return ['place', { sight: val(6) }];
    if (h.startsWith('place=')) {
      const [lo, la, ...nm] = h.slice(6).split(',');
      const ll = [+lo, +la];
      return ll.every(Number.isFinite) ? ['place', { ll, ...(nm.length ? { name: decodeURIComponent(nm.join(',')) } : {}) }] : ['discover', {}];
    }
    if (h.startsWith('station=')) return ['station', { id: val(8) }];
    if (h === 'plan') return ['map', {}];
    return VIEWS[h] && !['station', 'place', 'tour'].includes(h) ? [h, {}] : ['discover', {}];
  };
  // Fehlende Daten vor dem Anzeigen holen (Kaltstart über einen Link, Zurück-Taste)
  async function prepare(view, p) {
    if (view === 'tour') {
      await AP.data.loadFor(p.key).catch(() => {});
      if (!AP.data.get(p.key)) await AP.data.all.catch(() => {});
      // ohne Netz: Tour aus dem Offline-Paket
      if (!AP.data.get(p.key)) { const pk = await AP.offline?.tourPack(p.key).catch(() => null); if (pk?.t) AP.data.byKey.set(p.key, pk.t); }
      return !!AP.data.get(p.key);
    }
    if (view === 'place') { await AP.data.ready.catch(() => {}); return !!(p.ll || (p.sight && AP.data.sightById?.get(p.sight))); }
    if (view === 'station' && p.id && (!p.ll || !p.name)) {
      const d = await AP.fetchJSON(`https://transport.opendata.ch/v1/stationboard?id=${encodeURIComponent(p.id)}&limit=1`, { ttl: 6e5, timeout: 9000 }).catch(() => null);
      const s = d?.station;
      if (!s?.coordinate?.x) return false;
      p.name = s.name; p.ll = [s.coordinate.y, s.coordinate.x];
      return true;
    }
    return true;
  }
  const needsPrep = (view, p) => (view === 'tour' && !AP.data.get(p.key)) || (view === 'station' && (!p.ll || !p.name)) || (view === 'place' && p.sight && !AP.data.sightById?.get(p.sight));
  let goTok = 0;

  A.go = (view, params = {}, opts = {}) => {
    if (!VIEWS[view]) view = 'discover';
    if (!opts.fromHistory && AP.whenSettled(() => A.go(view, params, opts))) return;
    const v = VIEWS[view];
    const my = ++goTok;
    if (needsPrep(view, params)) {
      // Erst laden, dann anzeigen; in der Zwischenzeit keine andere Ansicht darüberlegen
      const el = AP.$('#view');
      el.innerHTML = `<p class="muted" style="padding:18px 4px">${AP.ic('clock', 16)} Lade …</p>`;
      prepare(view, params).then((ok) => {
        if (my !== goTok) return;
        if (!ok) { AP.toast(view === 'tour' ? 'Diese Tour gibt es nicht mehr.' : view === 'station' ? 'Haltestelle nicht gefunden.' : 'Ort nicht gefunden.'); return A.go('discover', {}, { replace: true }); }
        A.go(view, params, opts);
      });
      return;
    }
    const tab = opts.tab || v.tab || (view === 'tour' && !opts.fromHistory && A.view === 'discover' ? 'discover' : A.tab);
    const safe = JSON.parse(JSON.stringify(params));
    const depth = history.state?.n || 0;
    if (opts.replace) history.replaceState({ view, params: safe, tab, n: depth }, '', hashFor(view, params));
    else if (!opts.fromHistory) history.pushState({ view, params: safe, tab, n: depth + 1 }, '', hashFor(view, params));
    if (A.view === 'plan' && view !== 'plan') AP.plan.leave();
    if (A.view === 'weather' && view !== 'weather' && AP.weather.pinsOn && !AP.radar.on) AP.weather.pins(false);
    AP.map.stopOrbit?.();
    A.view = view;
    AP.emit('view', view);
    document.body.dataset.view = view;
    A.tab = tab;
    AP.$$('.tabbar [data-tab]').forEach((b) => { const on = b.dataset.tab === A.tab; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (!['tour', 'mytour'].includes(view)) AP.map.clearRoute?.();
    // Zusatzebenen nur dort, wo sie hingehören
    if (!['map', 'radar', 'weather', 'place'].includes(view) && AP.radar.on) AP.radar.toggle(false);
    if (!['map', 'weather', 'place', 'station', 'tour'].includes(view) && AP.fog?.on) AP.fog.toggle(false);
    if (!['map', 'webcams', 'place', 'station'].includes(view) && AP.webcams.on) AP.webcams.toggle(false);
    if (!['map', 'weather', 'place', 'station'].includes(view) && AP.snow.on) AP.snow.toggle(false);
    if (!['map', 'avalanche'].includes(view) && AP.avalanche.mapOn) AP.avalanche.toggleMap(false);
    const el = AP.$('#view');
    el.innerHTML = '';
    AP.panel.scrollTop();
    const snap = window.innerWidth >= 900 ? 'full' : v.snap;
    if (AP.panel.get() !== snap && !(view === 'tour' && AP.panel.get() === 'full')) AP.panel.set(snap);
    // Sanfter Übergang zwischen den Seiten
    el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    // Nie ein leeres Blatt stehen lassen: Fehler beim Aufbau abfangen
    const fail = (e) => { console.error(e); if (my === goTok && !el.textContent.trim()) el.innerHTML = `<button class="back" data-go="discover">${AP.ic('back', 18)} Zurück</button><p class="muted">Diese Seite konnte nicht geladen werden.</p>`; };
    try { const r = v.render(el, params); if (r && r.catch) r.catch(fail); } catch (e) { fail(e); }
  };

  function init() {
    AP.hydrateIcons();
    AP.settings.season = AP.settings.season; // Klassen setzen
    AP.panel.init();
    AP.map.init();
    AP.search.init();
    AP.$('#sbAi').innerHTML = AP.ic('spark', 20);
    AP.$('#sbAi').onclick = () => AP.ai.open();
    AP.$('#myTourDot').classList.toggle('hidden', !AP.mytour.get());
    AP.$$('.tabbar [data-tab]').forEach((b) => (b.onclick = () => { AP.haptic(5); AP.closeModal?.(true); A.go(b.dataset.tab); }));
    // Notruf geht immer, auch aus offener Einführung oder offenem Dialog
    AP.$('#sosBtn').onclick = () => { AP.haptic(15); document.querySelector('.intro')?.dispatchEvent(new Event('intro:close')); AP.sos.open(); };
    document.addEventListener('click', (e) => {
      const g = e.target.closest('[data-go]');
      if (g) { e.preventDefault(); A.go(g.dataset.go); }
    });
    AP.on('tour:tap', (key) => (String(key).startsWith('ski:') ? AP.discover.openSki(AP.discover.skiItem(key)?.r) : AP.tour.open(key)));
    AP.on('view', (v) => { if (v !== 'discover') AP.map.hlTour?.(null); });
    AP.on('season', (v) => {
      // Winter-Ebenen nicht in den Sommer mitnehmen
      if (v !== 'winter' && (AP.map.overlays.slope || AP.map.overlays.ski || AP.map.overlays.pistes)) { AP.map.overlays.slope = false; AP.map.overlays.ski = false; AP.map.overlays.pistes = false; AP.store.set('overlays4', AP.map.overlays); AP.map.applyOverlays?.(); }
      if (v !== 'winter' && AP.avalanche?.mapOn) AP.avalanche.toggleMap(false);
      if (A.view === 'map') A.go('map', {}, { fromHistory: true });
    });
    window.addEventListener('popstate', (e) => {
      const s = e.state;
      // Zurück schliesst zuerst ein offenes Fenster (Dialog, Einführung), ohne die Seite zu wechseln
      if (AP.layerPop()) return;
      AP.closeModal(true);
      // Ohne gespeicherten Zustand (Adresse von Hand geändert): aus der Adresse lesen
      const [view, params] = s?.view ? [s.view, s.params || {}] : A.parseHash(location.hash);
      A.go(view, params, { fromHistory: true, tab: s?.tab });
    });
    const start = A.parseHash(location.hash);
    history.replaceState({ view: start[0], params: start[1], tab: VIEWS[start[0]]?.tab || 'discover', n: 0 }, '', location.hash || '#discover');
    A.go(start[0], start[1], { fromHistory: true, tab: VIEWS[start[0]]?.tab || 'discover' });
    setTimeout(() => AP.more.intro(), 900);
    AP.on('panel', (snap) => { if (A.view === 'tour' && snap !== 'full' && AP.tour.cur?.coords) AP.map.fit(AP.tour.cur.coords); });

    // https oder localhost/127.0.0.1 (sicherer Kontext): Offline-Speicher und schneller Start
    if ('serviceWorker' in navigator && window.isSecureContext && /^https?:$/.test(location.protocol) && !AP.isApk) {
      // Neue Version im Hintergrund geladen: kurz nach dem Start gleich neu laden, später nur Hinweis zum Antippen
      const t0 = Date.now(), had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!had) return;
        if (Date.now() - t0 < 6000 && !AP.mytour?.watch) return location.reload();
        AP.toast('Neue Version bereit: hier tippen zum Laden', 9000, () => location.reload());
      });
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  // Im Hintergrund keine Animationen (spart Akku)
  document.addEventListener('visibilitychange', () => { if (document.hidden) { AP.map?.stopOrbit?.(); AP.radar?.stop?.(); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
