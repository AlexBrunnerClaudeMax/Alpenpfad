/* App-Steuerung: Ansichten, Tabs, Zurück-Taste */
(function () {
  'use strict';
  const AP = window.AP;
  const A = (AP.app = { view: null, params: {}, tab: 'discover', snaps: {}, eid: null });
  // 3.64: Zurück-Knopf und Handy-Zurück gehen denselben Weg (sonst sprang die Handy-Taste danach nochmals auf dieselbe Seite)
  A.back = () => {
    if (AP.whenSettled(() => A.back())) return;
    if (history.state?.n > 0) return history.back();
    return A.go('discover', {}, { replace: true });
  };
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return String(s); } };
  const VIEWS = {
    discover: { tab: 'discover', snap: 'half', render: (el, p) => AP.discover.render(el, p) },
    tour: { tab: null, snap: 'half', render: (el, p) => AP.tour.render(el, p) },
    mytour: { tab: 'mytour', snap: 'half', render: (el) => AP.mytour.render(el) },
    // Karte: am Handy zuerst die Karte sehen, die Ebenen kommen mit einem Tipp
    map: { tab: 'map', snap: 'peek', render: (el) => AP.more.mapView(el) },
    more: { tab: 'mytour', snap: 'full', render: (el) => AP.mytour.render(el) },
    radar: { tab: 'weather', snap: 'peek', render: (el) => AP.more.radarView(el) },
    avalanche: { tab: 'weather', snap: 'half', render: (el) => AP.avalanche.view(el) },
    webcams: { tab: 'weather', snap: 'half', render: (el, p) => AP.webcams.view(el, p) },
    place: { tab: null, snap: 'half', render: (el, p) => AP.place.render(el, p) },
    station: { tab: null, snap: 'half', render: (el, p) => AP.place.station(el, p) },
    plan: { tab: 'map', snap: 'peek', render: (el, p) => AP.plan.render(el, p) },
    weather: { tab: 'weather', snap: 'half', render: (el, p) => AP.wxview.render(el, p) },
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
    const val = (n) => dec(h.slice(n));
    if (h.startsWith('tour=')) {
      // geteilter Link mit Tag: #tour=<key>&d=YYYY-MM-DD
      const [k, d] = h.slice(5).split('&d=');
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && AP.discover?.state) {
        const diff = Math.round((new Date(d + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5);
        if (diff >= 0 && diff <= 15) AP.discover.setDay(diff);
      }
      return ['tour', { key: dec(k) }];
    }
    if (h.startsWith('sight=')) return ['place', { sight: val(6) }];
    if (h.startsWith('place=')) {
      const [lo, la, ...nm] = h.slice(6).split(',');
      const ll = [+lo, +la];
      return ll.every(Number.isFinite) ? ['place', { ll, ...(nm.length ? { name: dec(nm.join(',')) } : {}) }] : ['discover', {}];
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
  /* 3.73: Jeder Schritt im Verlauf hat eine eigene Momentaufnahme: Kartenausschnitt, Stelle in der Liste, Blatthöhe,
     liegen gebliebene Route und eingeschaltete Ebenen. Zurück und Vorwärts landen damit genau dort, wo man war,
     auch nach dem Neuladen der Seite. */
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const camNow = () => { const g = AP.map?.gl; return g && !AP.map.noGL && g.getCenter ? { center: g.getCenter().toArray(), zoom: g.getZoom(), pitch: g.getPitch(), bearing: g.getBearing() } : null; };
  const LAY = ['snow', 'fog', 'clouds', 'radar', 'webcams'];
  const capture = () => ({
    at: Date.now(), view: A.view, cam: camNow(), scroll: AP.$('#panelScroll')?.scrollTop || 0, snap: AP.panel.get(), wide: AP.wide(),
    free: document.body.classList.contains('map-free'), kept: A.kept ? A.kept.t.key : null,
    lay: LAY.filter((k) => AP[k]?.on), disc: A.view === 'discover' ? AP.discover._saved : null
  });
  const keepSnap = () => {
    if (!A.view || !A.eid) return;
    A.snaps[A.eid] = capture();
    const ids = Object.keys(A.snaps); if (ids.length > 40) ids.sort((a, b) => A.snaps[a].at - A.snaps[b].at).slice(0, ids.length - 40).forEach((i) => delete A.snaps[i]);
  };
  // Liegen gebliebene Route: Linie im Speicher, damit sie auch nach mehreren Schritten wieder da ist
  const lines = new Map();
  const keepRoute = (c) => { if (!c?.t || !(c.coords?.length > 1)) return null; const k = { t: c.t, coords: c.coords }; lines.set(c.t.key, k); if (lines.size > 12) lines.delete(lines.keys().next().value); return k; };
  A.dropRoute = () => {
    const k = A.kept; if (!k) return;
    A.kept = null; AP.map.clearRoute?.(); AP.emit('kept');
    AP.toast('Route von der Karte genommen. Antippen holt sie zurück.', 5000, () => { if (A.kept || A.view === 'tour') return; A.kept = k; if (STAY.includes(A.view)) AP.map.showRoute(k.coords, k.t, { keep: true }); AP.emit('kept'); });
  };
  const STAY = ['map', 'weather', 'avalanche', 'radar', 'webcams', 'place', 'station'];
  // Stelle in der Seite wiederfinden, auch wenn der Inhalt erst nach und nach erscheint; eigenes Scrollen hat Vorrang
  const backTo = (top, my) => {
    const sc = AP.$('#panelScroll'); if (!sc || !top) return;
    let stop = false; const free = () => { stop = true; };
    ['touchstart', 'wheel', 'pointerdown', 'keydown'].forEach((e) => sc.addEventListener(e, free, { once: true, passive: true }));
    const t0 = Date.now();
    const step = () => { if (stop || my !== goTok) return; if (Math.abs(sc.scrollTop - top) > 2) sc.scrollTop = top; if (Date.now() - t0 < 2600 && Math.abs(sc.scrollTop - top) > 2) setTimeout(step, 120); };
    requestAnimationFrame(step);
  };

  A.go = (view, params = {}, opts = {}) => {
    if (!VIEWS[view]) view = 'discover';
    // Offener Foto-Betrachter und Offline-Rahmen gehören zur alten Ansicht
    if (!opts.fromHistory && document.body.classList.contains('sv-open')) AP.street?.close?.();
    if (!opts.fromHistory && AP.offline?._closeFrame) AP.offline._closeFrame();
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
    const same = view === A.view && JSON.stringify(safe) === JSON.stringify(A.params);
    // Ort, Haltestelle oder Tour öffnen: Karte fliegt hin. Wieder weg (egal wie): zurück dahin, wo man vorher war.
    const DETAIL = ['place', 'station', 'tour'];
    let backHome = null, homeCam = null, flyBack = null;
    const fromDetail = DETAIL.includes(A.view) && !DETAIL.includes(view);
    if (!DETAIL.includes(A.view) && DETAIL.includes(view)) {
      const g = AP.map?.gl;
      A.home = { view: A.view, cam: g && !AP.map.noGL && g.getCenter ? { center: g.getCenter().toArray(), zoom: g.getZoom(), pitch: g.getPitch(), bearing: g.getBearing() } : null };
    } else if (DETAIL.includes(A.view) && !DETAIL.includes(view)) {
      if (A.home && !opts.restoreCam && !params.ll && !['plan', 'ai', 'mytour', 'more'].includes(view)) { homeCam = A.home.cam; if (A.home.view === view) backHome = view; }
      // 3.57: egal wie man die Tour/den Ort verlässt (Zurück-Knopf, Handy-Zurück, Wischen, Tab): sanft zurückfliegen
      if (!params.ll && !['plan', 'ai', 'mytour', 'more'].includes(view)) flyBack = opts.restoreCam || (A.home && A.home.cam) || null;
      A.home = null;
    }
    // Beim Verlassen von Entdecken Scroll-Position & Kartenkamera merken
    if (A.view === 'discover' && (view !== 'discover' || opts.fromHistory)) AP.discover.saveView?.();
    // Momentaufnahme der alten Ansicht für Zurück und Vorwärts
    if (!same || opts.fromHistory) keepSnap();
    if (opts.fromHistory && view === 'discover') { if (opts.back?.disc) AP.discover.resume(opts.back.disc); else { AP.discover._saved = null; if (params.step) AP.discover.state.step = params.step; } }
    const depth = history.state?.n || 0;
    if (opts.replace || (same && !opts.fromHistory)) history.replaceState({ view, params: safe, tab, n: depth, id: (A.eid = A.eid || newId()) }, '', hashFor(view, params));
    else if (!opts.fromHistory) history.pushState({ view, params: safe, tab, n: depth + 1, id: (A.eid = newId()) }, '', hashFor(view, params));
    if (opts.fromHistory) A.eid = opts.id || A.eid || newId();
    if (A.view === 'plan' && view !== 'plan') AP.plan.leave();
    if (A.view === 'weather' && view !== 'weather' && AP.weather.pinsOn && !AP.radar.on) AP.weather.pins(false);
    AP.map.stopOrbit?.();
    const fromView = A.view;
    A.view = view;
    A.params = safe;
    AP.emit('view', view);
    document.body.dataset.view = view; document.body.dataset.snap ||= AP.panel.get();
    A.tab = tab;
    AP.$$('.tabbar [data-tab]').forEach((b) => { const on = view !== 'ai' && b.dataset.tab === A.tab; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    A.syncLens?.(true);
    // Von der Tour in einen anderen Bereich: die Route bleibt liegen, bis man sie wegtippt oder eine andere Tour öffnet.
    // Auf Entdecken, beim Planen und in der KI ist sie nur ausgeblendet. Mit Zurück gilt der Stand von damals.
    if (view === 'tour') A.kept = null;
    else {
      if (opts.fromHistory) A.kept = opts.back ? lines.get(opts.back.kept) || null : A.kept || null;
      else if (fromView === 'tour' && AP.tour?.cur) A.kept = keepRoute(AP.tour.cur) || A.kept || null;
      else if (fromView === 'mytour' && !A.kept) A.kept = keepRoute(AP.mytour.line?.());
      if (view === 'mytour') { /* zeigt die eigene Route selbst */ }
      else if (A.kept && STAY.includes(view)) AP.map.showRoute(A.kept.coords, A.kept.t, { keep: true });
      else AP.map.clearRoute?.();
    }
    // Zusatzebenen nur dort, wo sie hingehören
    if (!['map', 'radar', 'weather', 'place'].includes(view) && AP.radar.on) AP.radar.toggle(false);
    if (!['map', 'weather', 'place', 'station', 'tour', 'mytour'].includes(view) && AP.clouds?.on) AP.clouds.toggle(false);
    if (!['map', 'weather', 'place', 'station', 'tour', 'mytour'].includes(view) && AP.fog?.on) AP.fog.toggle(false);
    if (!['map', 'webcams', 'place', 'station'].includes(view) && AP.webcams.on) AP.webcams.toggle(false);
    if (!['map', 'weather', 'place', 'station', 'tour', 'mytour', 'discover', 'avalanche'].includes(view) && AP.snow.on) AP.snow.toggle(false);
    if (!['map', 'avalanche'].includes(view) && AP.avalanche.mapOn) AP.avalanche.toggleMap(false);
    // Ebenen, die nur ihre eigene Seite eingeschaltet hat, gehen mit der Seite wieder weg
    if (view !== 'avalanche' && AP.avalanche.auto) { AP.avalanche.auto = false; if (AP.avalanche.mapOn) AP.avalanche.toggleMap(false); }
    if (view !== 'webcams' && AP.webcams.auto) { AP.webcams.auto = false; if (AP.webcams.on) AP.webcams.toggle(false); }
    const el = AP.$('#view');
    el.innerHTML = '';
    const isRestore = !!(view === 'discover' && AP.discover.canResume?.());
    if (isRestore && flyBack && !opts.restoreCam) flyBack = AP.discover._saved.cam || flyBack;
    if (AP.wide()) { const f = !!opts.back?.free; if (document.body.classList.contains('map-free') !== f) { document.body.classList.toggle('map-free', f); setTimeout(() => AP.map.gl?.resize?.(), 240); } }
    if (!isRestore) AP.panel.scrollTop();
    const old = opts.back && !opts.back.wide && opts.back.snap;
    const snap = AP.wide() ? 'full' : old && (old !== 'hidden' || view === 'map') ? old : v.snap;
    if (AP.panel.get() !== snap && !(view === 'tour' && !old && AP.panel.get() === 'full')) AP.panel.set(snap);
    // Sanfter Übergang zwischen den Seiten
    el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    // Nie ein leeres Blatt stehen lassen: Fehler beim Aufbau abfangen
    const fail = (e) => { console.error(e); if (my === goTok && !el.textContent.trim()) el.innerHTML = `<button class="back" data-go="discover">${AP.ic('back', 18)} Zurück</button><p class="muted">Diese Seite konnte nicht geladen werden.</p>`; };
    try { const r = v.render(el, isRestore ? { ...params, restore: true } : params); if (r && r.catch) r.catch(fail); } catch (e) { fail(e); }
    // 3.64: War vorher die ganze Schweiz im Bild (Wetter), passt diese Kamera nicht zu einem Blatt mit anderer Höhe:
    // dann neu einpassen, sonst liegt das Land unter dem Blatt und man sieht nur dunkle Fläche.
    const wide = (z) => z != null && z < (AP.map.minZ || 6) + 1;
    // Die Route liegt noch auf der Karte: dort bleiben, nicht zur Landesübersicht fliegen
    const keepCam = !!A.kept && !opts.restoreCam && ['tour', 'weather', 'discover', 'mytour'].includes(fromView) && ['map', 'radar', 'webcams', 'avalanche'].includes(view) && !params.ll;
    if (keepCam) { flyBack = homeCam = null; A.camHandled = Date.now(); setTimeout(() => { if (A.view === view && A.kept) AP.map.fit(A.kept.coords); }, fromView === 'tour' ? 380 : 120); }
    else if ((flyBack && wide(flyBack.zoom)) || (!flyBack && homeCam && wide(homeCam.zoom))) { flyBack = homeCam = null; A.camHandled = Date.now(); AP.map.showCH(900); }
    else if (['map', 'radar', 'mytour'].includes(view) && !flyBack && !homeCam && !opts.restoreCam && AP.map.gl?.getZoom && !AP.map.noGL && wide(AP.map.gl.getZoom())) AP.map.showCH(600);
    // Beim Zurückgehen von Ort/Haltestelle/Hütte/Tour: Karte sanft genau dorthin zurückführen, wo man vorher war!
    if (flyBack) {
      A.camHandled = Date.now();
      setTimeout(() => { if (A.view === view && AP.map.gl && !AP.map.noGL) AP.map.gl.flyTo({ ...flyBack, duration: AP.map.glideMs ? AP.map.glideMs(flyBack.center, flyBack.zoom) : 900, curve: 1.3, essential: true }); }, 80);
    } else if (opts.fromBack && opts.restoreCam && view !== 'discover' && !wide(opts.restoreCam.zoom)) {
      const cam = opts.restoreCam;
      setTimeout(() => { if (A.view === view && AP.map.gl && !AP.map.noGL) AP.map.gl.easeTo({ ...cam, duration: 420 }); }, 60);
    }
    if (!flyBack && homeCam && (view !== 'discover' || !(isRestore && AP.discover._saved?.cam && AP.settings.origin))) setTimeout(() => { if (A.view === view && AP.map.gl && !AP.map.noGL) AP.map.gl.flyTo({ ...homeCam, duration: AP.map.glideMs ? AP.map.glideMs(homeCam.center, homeCam.zoom) : 900, curve: 1.3, essential: true }); }, 60);
    if (opts.fromBack && opts.restoreScroll && view !== 'discover') backTo(opts.restoreScroll, my);
    // Angefangene Route: mit Zurück direkt weiterzeichnen
    if (opts.fromBack && view === 'plan' && AP.plan.draft?.()) setTimeout(() => A.view === 'plan' && !AP.plan.pts.length && AP.plan.resume(), 60);
    // Ebenen, die auf der Karte an waren
    if (opts.fromBack && view === 'map') (opts.back?.lay || []).forEach((k) => { if (AP[k] && !AP[k].on) AP[k].toggle(true); });
  };

  function init() {
    AP.hydrateIcons();
    AP.settings.season = AP.settings.season; // Klassen setzen
    // 3.59: jeder Startschritt einzeln abgesichert, damit ein Fehler (z. B. kein WebGL) nicht die ganze App lahmlegt
    const safe = (name, fn) => { try { fn(); } catch (e) { console.error('Start: ' + name, e); } };
    safe('panel', () => AP.panel.init());
    safe('map', () => AP.map.init());
    safe('search', () => AP.search.init());
    safe('setup', () => AP.setup.init());
    AP.$('#sbAi').innerHTML = AP.ic('spark', 20);
    AP.$('#sbAi').onclick = () => AP.ai.open();
    AP.$('#myTourDot').classList.toggle('hidden', !AP.mytour.get());
    // Gleitende + per Finger verschiebbare Liquid-Glass-Linse im unteren Balken (iOS 26 / Wizz Stil)
    {
      const tb = AP.$('#tabbar');
      if (tb && !AP.$('#tabLens', tb)) {
        const lens = document.createElement('i');
        lens.id = 'tabLens';
        lens.className = 'tab-lens';
        lens.setAttribute('aria-hidden', 'true');
        tb.prepend(lens);
        const tabs = AP.$$('button[data-tab]', tb);
        let glideT = 0;
        A.syncLens = (animate) => {
          const act = AP.$('button.active[data-tab]', tb);
          if (!act) { lens.style.opacity = '0'; return; }
          const x = act.offsetLeft + 4, w = Math.max(44, act.offsetWidth - 8);
          lens.style.opacity = '1';
          lens.style.setProperty('--lx', x + 'px');
          lens.style.setProperty('--lw', w + 'px');
          if (animate) {
            lens.classList.add('gliding');
            clearTimeout(glideT);
            glideT = setTimeout(() => lens.classList.remove('gliding'), 260);
          }
        };
        // Finger-Schieben über den unteren Balken (wie Wizz / iOS 26): Linse folgt live dem Finger!
        let drag = null;
        const tabAt = (clientX) => {
          const r = tb.getBoundingClientRect();
          const x = clientX - r.left;
          let best = tabs[0], bd = 1e9;
          for (const b of tabs) {
            const cx = b.offsetLeft + b.offsetWidth / 2;
            const d = Math.abs(x - cx);
            if (d < bd) { bd = d; best = b; }
          }
          return best;
        };
        tb.addEventListener('pointerdown', (e) => {
          if (e.target.closest('#sosBtn')) return;
          const b = e.target.closest('button[data-tab]');
          if (!b) return;
          drag = { id: e.pointerId, x0: e.clientX, moved: false, cur: b };
        });
        tb.addEventListener('pointermove', (e) => {
          if (!drag || e.pointerId !== drag.id) return;
          if (!drag.moved && Math.abs(e.clientX - drag.x0) > 4) {
            drag.moved = true;
            try { tb.setPointerCapture(e.pointerId); } catch {}
            lens.classList.add('dragging');
            tabs.forEach((b) => b.classList.toggle('hover-drag', b === drag.cur));
          }
          if (!drag.moved) return;
          const r = tb.getBoundingClientRect();
          const minX = tabs[0].offsetLeft + 4;
          const last = tabs[tabs.length - 1];
          const w = Math.max(52, last.offsetWidth - 6);
          const maxX = last.offsetLeft + last.offsetWidth - w - 4;
          const lx = Math.max(minX, Math.min(maxX, e.clientX - r.left - w / 2));
          lens.style.opacity = '1';
          lens.style.setProperty('--lx', lx.toFixed(1) + 'px');
          lens.style.setProperty('--lw', w + 'px');
          const hit = tabAt(e.clientX);
          if (hit && hit !== drag.cur) {
            drag.cur = hit;
            AP.haptic(4);
            tabs.forEach((b) => b.classList.toggle('hover-drag', b === hit));
          }
        });
        const endDrag = (e) => {
          if (!drag || (e.pointerId != null && e.pointerId !== drag.id)) return;
          const d = drag; drag = null;
          lens.classList.remove('dragging');
          tabs.forEach((b) => b.classList.remove('hover-drag'));
          if (d.moved && d.cur) {
            d.cur.dataset.skipClick = '1';
            setTimeout(() => delete d.cur.dataset.skipClick, 120);
            const t = d.cur.dataset.tab;
            AP.haptic(8);
            AP.closeModal?.();
            document.body.classList.remove('map-free');
            if (A.weatherOff(t)) return;
            if (t !== A.tab || A.view !== t) A.go(t);
            else A.syncLens(true);
          }
        };
        tb.addEventListener('pointerup', endDrag);
        tb.addEventListener('pointercancel', endDrag);
        window.addEventListener('resize', () => A.syncLens(false), { passive: true });
        requestAnimationFrame(() => A.syncLens(false));
      }
    }
    // Wetter nochmals antippen: Wetter-Ebenen aus und zurück zur normalen Karte
    A.weatherOff = (t) => {
      if (t !== 'weather' || A.view !== 'weather') return false;
      try { if (AP.radar?.on) AP.radar.toggle(false); } catch (e) {}
      try { if (AP.clouds?.on) AP.clouds.toggle(false); } catch (e) {}
      try { if (AP.fog?.on) AP.fog.toggle(false); } catch (e) {}
      try { if (AP.snow?.on) AP.snow.toggle(false); } catch (e) {}
      // wie bei den anderen Knöpfen: danach ist nichts mehr ausgewählt, nur noch die freie Karte
      A.go('map');
      A.tab = null;
      AP.$$('.tabbar [data-tab]').forEach((b) => { b.classList.remove('active'); b.removeAttribute('aria-current'); });
      A.syncLens?.(true);
      if (!AP.wide()) AP.panel.set('hidden');
      else { document.body.classList.add('map-free'); setTimeout(() => AP.map.gl?.resize?.(), 240); }
      return true;
    };
    AP.$$('.tabbar [data-tab]').forEach((b) => (b.onclick = () => {
      if (b.dataset.skipClick) return;
      AP.haptic(6);
      AP.closeModal?.();
      const t = b.dataset.tab;
      if (A.weatherOff(t)) return;
      // Karte-Tab (oder aktiver Tab) kippt sauber zwischen freier Karte und Blatt hin & her
      if (t === A.tab && A.view === t) {
        if (!AP.wide()) {
          const sn = AP.panel.get();
          AP.panel.set(sn === 'hidden' || sn === 'peek' ? 'half' : 'hidden');
        } else {
          document.body.classList.toggle('map-free');
          setTimeout(() => AP.map.gl?.resize?.(), 240);
        }
        return;
      }
      document.body.classList.remove('map-free');
      A.go(t);
    }));
    // Notruf: erneutes Tippen schliesst Notruf sofort wieder (genau wie bei den anderen Tabs!)
    // 3.59: Der Notruf-Knopf wird in sos.js gebunden, unabhängig davon, ob der Rest des Starts klappt
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-back]');
      if (b && !b.onclick) { e.preventDefault(); AP.back(); return; }
      const g = e.target.closest('[data-go]');
      if (g) { e.preventDefault(); A.go(g.dataset.go); }
    });
    AP.on('tour:tap', (key) => (String(key).startsWith('ski:') ? AP.discover.openSki(AP.discover.skiItem(key)?.r) : AP.tour.open(key)));
    AP.on('view', (v) => { if (v !== 'discover') { AP.map.hlTour?.(null); AP.map.showHuts?.([]); } if (['weather', 'mytour', 'more', 'radar', 'avalanche'].includes(v)) { AP.map.showTours([]); AP.map.showSights([]); } });

    // Aktive Karten-Ebenen als dezente, aufpoppende Liquid-Glass-Pills oben links anzeigen (1 Tipp = aus)
    const pillBox = document.createElement('div');
    pillBox.id = 'activePills';
    pillBox.className = 'active-pills';
    document.body.appendChild(pillBox);
    const renderActivePills = () => {
      const M = AP.map; if (!M) return;
      const items = [];
      if (A.kept && [...STAY, 'discover'].includes(A.view)) items.push(['route', AP.esc(A.kept.t.name), A.dropRoute]);
      if (M.is3d) items.push(['3d', '3D', () => M.set3d(false)]);
      if (AP.snow?.on && !document.querySelector('.map-leg')) items.push(['snow', 'Schnee live', () => AP.snow.toggle(false)]);
      if (AP.webcams?.on) items.push(['cams', 'Webcams', () => AP.webcams.toggle(false)]);
      if (M.overlays?.pistes) items.push(['pistes', 'Bahnen & Pisten', () => { M.overlays.pistes = false; AP.store.set('overlays6', M.overlays); M.applyOverlays(); }]);
      if (M.overlays?.slope) items.push(['slope', 'Steile Hänge', () => { M.overlays.slope = false; AP.store.set('overlays6', M.overlays); M.applyOverlays(); }]);
      if (M.overlays?.wrz) items.push(['wrz', 'Wildruhezonen', () => { M.overlays.wrz = false; AP.store.set('overlays6', M.overlays); M.applyOverlays(); }]);
      if (AP.avalanche?.mapOn) items.push(['ava', 'Lawinen', () => AP.avalanche.toggleMap(false)]);
      if (M.showAll && A.view === 'map') items.push(['tours', 'Alle Touren', () => { M.showAll = false; M.showTours([]); renderActivePills(); }]);
      // 3.59: bei «Alle Touren» kleine Legende, damit klar ist, welche Farbe was heisst
      const tl = M.showAll && A.view === 'map' ? `<div class="tour-leg" role="note"><span><i style="background:#0891B2"></i>leicht</span><span><i style="background:#7C3AED"></i>mittel</span><span><i style="background:#DB2777"></i>anstrengend</span><span><i style="background:#1F2937"></i>sehr</span><em>${M.mobile ? 'Linie antippen' : 'Maus auf Linie'} = Name</em></div>` : '';
      pillBox.innerHTML = items.map(([id, lbl]) => `<button type="button" class="act-pill" data-ap="${id}"><i></i><span>${lbl}</span><b>×</b></button>`).join('') + tl;
      pillBox.classList.toggle('hidden', !items.length);
      // Die liegen gebliebene Route: Name führt zurück zur Tour, nur das Kreuz nimmt sie weg
      const rp = pillBox.querySelector('[data-ap="route"]');
      if (rp) { rp.classList.add('route'); rp.title = 'Zurück zur Tour'; }
      items.forEach(([id, , fn]) => { const b = pillBox.querySelector(`[data-ap="${id}"]`); if (b) b.onclick = (e) => { AP.haptic(5); if (id === 'route' && !e.target.closest('b')) return AP.tour.open(A.kept.t.key); fn(); renderActivePills(); }; });
    };
    ['3d', 'overlays', 'snow', 'snow:off', 'fog', 'clouds', 'webcams', 'avalanche', 'view', 'kept'].forEach((ev) => AP.on(ev, () => setTimeout(renderActivePills, 30)));
    setTimeout(renderActivePills, 600);
    AP.on('season', (v) => {
      // Winter-Ebenen nicht in den Sommer mitnehmen
      if (v !== 'winter' && (AP.map.overlays.slope || AP.map.overlays.ski || AP.map.overlays.pistes)) { AP.map.overlays.slope = false; AP.map.overlays.ski = false; AP.map.overlays.pistes = false; AP.store.set('overlays6', AP.map.overlays); AP.map.applyOverlays?.(); }
      if (v !== 'winter' && AP.avalanche?.mapOn) AP.avalanche.toggleMap(false);
    });
    window.addEventListener('popstate', (e) => {
      const s = e.state;
      // Zurück schliesst zuerst ein offenes Fenster (Dialog, Einführung), ohne die Seite zu wechseln
      if (AP.layerPop()) return;
      AP.closeModal(true);
      // Ohne gespeicherten Zustand (Adresse von Hand geändert): aus der Adresse lesen
      const [view, params] = s?.view ? [s.view, s.params || {}] : A.parseHash(location.hash);
      const back = (s?.id && A.snaps[s.id]) || null;
      A.go(view, params, { fromHistory: true, tab: s?.tab, id: s?.id, ...(back ? { back, fromBack: true, restoreCam: back.cam, restoreScroll: back.scroll } : {}) });
    });
    const start = A.parseHash(location.hash);
    // Neu geladen (auch nach einem Update): gleicher Schritt im Verlauf, gleiche Stelle, gleiche Karte
    const hs = history.state, again = hs?.view === start[0] && hs.id ? hs : null;
    try { A.snaps = JSON.parse(sessionStorage.getItem('ap_steps') || '{}') || {}; } catch { A.snaps = {}; }
    const back0 = again && A.snaps[again.id];
    A.eid = again?.id || newId();
    history.replaceState({ view: start[0], params: again ? again.params : start[1], tab: again?.tab || VIEWS[start[0]]?.tab || 'discover', n: again?.n || 0, id: A.eid }, '', location.hash || '#discover');
    const saveSteps = () => { keepSnap(); try { sessionStorage.setItem('ap_steps', JSON.stringify(A.snaps)); } catch {} };
    window.addEventListener('pagehide', saveSteps);
    document.addEventListener('visibilitychange', () => document.hidden && saveSteps());
    A.go(start[0], again ? again.params : start[1], { fromHistory: true, id: A.eid, tab: again?.tab || VIEWS[start[0]]?.tab || 'discover', ...(back0 ? { back: back0, fromBack: true, restoreCam: back0.cam, restoreScroll: back0.scroll } : {}) });
    // Noch kein Startort: die ganze Schweiz im freien Teil der Karte zeigen (neben oder über dem Blatt)
    if (!AP.home() && ['discover', 'map'].includes(start[0])) AP.map.showCH?.(0);
    if (AP.setup.needed()) setTimeout(() => { if (!document.querySelector('#modal:not(.hidden)')) AP.setup.open(); }, 700);
    // Handy drehen: Blatt und Seitenleiste wechseln, die Karte passt sich dem neuen Platz an
    let wide0 = AP.wide(), layT = 0;
    window.addEventListener('resize', () => {
      const w = AP.wide(); if (w === wide0) return; wide0 = w;
      const sn = AP.panel.get();
      if (w) { if (sn !== 'hidden') AP.panel.set('full'); } else { document.body.classList.remove('map-free'); if (sn === 'full') AP.panel.set(VIEWS[A.view]?.snap || 'half'); }
      A.syncLens?.(true);
      clearTimeout(layT);
      layT = setTimeout(() => {
        const g = AP.map.gl; if (!g?.getZoom || AP.map.noGL) return;
        g.resize();
        if (A.view === 'tour' && AP.tour.cur?.coords) AP.map.fit(AP.tour.cur.coords);
        else if (g.getZoom() < (AP.map.minZ || 6) + 1) AP.map.showCH(400);
      }, 450);
    }, { passive: true });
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
