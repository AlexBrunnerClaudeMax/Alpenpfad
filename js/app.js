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
    webcams: { tab: 'weather', snap: 'half', render: (el) => AP.webcams.view(el) },
    place: { tab: null, snap: 'half', render: (el, p) => AP.place.render(el, p) },
    station: { tab: null, snap: 'half', render: (el, p) => AP.place.station(el, p) },
    plan: { tab: 'map', snap: 'peek', render: (el, p) => AP.plan.render(el, p) },
    weather: { tab: 'weather', snap: 'full', render: (el, p) => AP.wxview.render(el, p) },
    ai: { tab: null, snap: 'full', render: (el, p) => AP.ai.render(el, p) }
  };
  const hashFor = (view, p) => view === 'tour' ? `#tour=${encodeURIComponent(p.key)}` : view === 'place' && p.sight ? `#sight=${p.sight}` : view === 'place' && p.ll ? `#place=${p.ll[0].toFixed(5)},${p.ll[1].toFixed(5)}` : `#${view}`;

  A.go = (view, params = {}, opts = {}) => {
    const v = VIEWS[view] || VIEWS.discover;
    const safe = JSON.parse(JSON.stringify(params));
    if (opts.replace) history.replaceState({ view, params: safe }, '', hashFor(view, params));
    else if (!opts.fromHistory) history.pushState({ view, params: safe }, '', hashFor(view, params));
    if (A.view === 'plan' && view !== 'plan') AP.plan.leave();
    if (A.view === 'weather' && view !== 'weather' && AP.weather.pinsOn && !AP.radar.on) AP.weather.pins(false);
    AP.map.stopOrbit?.();
    A.view = view;
    AP.emit('view', view);
    document.body.dataset.view = view;
    if (v.tab) A.tab = v.tab;
    AP.$$('.tabbar [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === A.tab));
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
    v.render(el, params);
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
    AP.$$('.tabbar [data-tab]').forEach((b) => (b.onclick = () => { AP.haptic(5); A.go(b.dataset.tab); }));
    AP.$('#sosBtn').onclick = () => { AP.haptic(15); AP.sos.open(); };
    document.addEventListener('click', (e) => {
      const g = e.target.closest('[data-go]');
      if (g) { e.preventDefault(); A.go(g.dataset.go); }
    });
    AP.on('tour:tap', (key) => AP.tour.open(key));
    AP.on('season', () => { if (A.view === 'map') A.go('map', {}, { fromHistory: true }); });
    window.addEventListener('popstate', (e) => {
      const s = e.state;
      if (AP.$('#modal').classList.contains('hidden') === false) { AP.$('#modal').classList.add('hidden'); }
      A.go(s?.view || 'discover', s?.params || {}, { fromHistory: true });
    });
    const h = location.hash.slice(1);
    const start = h.startsWith('tour=') ? ['tour', { key: decodeURIComponent(h.slice(5)) }]
      : h.startsWith('sight=') ? ['place', { sight: h.slice(6) }]
      : h.startsWith('place=') ? ['place', { ll: h.slice(6).split(',').map(Number) }]
      : VIEWS[h] && !['station', 'place', 'plan', 'tour'].includes(h) ? [h, {}] : ['discover', {}];
    history.replaceState({ view: start[0], params: start[1] }, '', location.hash || '#discover');
    if (start[0] === 'tour' || start[0] === 'place') (start[0] === 'tour' ? AP.data.loadFor(start[1]?.key) : AP.data.ready).then(() => A.go(start[0], start[1], { fromHistory: true }));
    else A.go(start[0], start[1], { fromHistory: true });
    setTimeout(() => AP.more.intro(), 900);
    AP.on('panel', (snap) => { if (A.view === 'tour' && snap !== 'full' && AP.tour.cur?.coords) AP.map.fit(AP.tour.cur.coords); });

    if ('serviceWorker' in navigator && location.protocol === 'https:' && !AP.isApk) {
      // Neue Version im Hintergrund geladen: kurz nach dem Start gleich neu laden, später nur Hinweis zum Antippen
      const t0 = Date.now(), had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!had) return;
        if (Date.now() - t0 < 6000 && !AP.mytour?.watch) return location.reload();
        AP.toast('Neue Version bereit: hier tippen zum Laden', 9000);
        AP.$('#toast').onclick = () => location.reload();
      });
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  // Im Hintergrund keine Animationen (spart Akku)
  document.addEventListener('visibilitychange', () => { if (document.hidden) { AP.map?.stopOrbit?.(); AP.radar?.stop?.(); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
