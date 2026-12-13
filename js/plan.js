/* Eigene Route frei planen: Punkte antippen, Weg folgt den Wanderwegen (BRouter), Rundtour schliessen */
(function () {
  'use strict';
  const AP = window.AP;
  const PL = (AP.plan = { active: false, pts: [], segs: [], mode: 'path', step: 'goal', kind: 'loop', ss: null, es: null });
  let marks = [], prependNext = false, el = null, busy = 0;

  const SAC = { hiking: 1, mountain_hiking: 2, demanding_mountain_hiking: 3, alpine_hiking: 4, demanding_alpine_hiking: 5, difficult_alpine_hiking: 6 };
  const route = async (a, b) => {
    if (PL.mode === 'line') return { coords: [a, b], straight: true };
    const u = `https://brouter.de/brouter?lonlats=${a[0].toFixed(6)},${a[1].toFixed(6)}|${b[0].toFixed(6)},${b[1].toFixed(6)}&profile=hiking-mountain&alternativeidx=0&format=geojson`;
    try {
      const d = await AP.fetchJSON(u, { ttl: 36e5, timeout: 20000 });
      const f = d.features?.[0], c = f?.geometry?.coordinates;
      if (!c?.length) throw 0;
      // Schwierigkeit (SAC T1–T6) und Anteil markierter Wanderwege aus den OSM-Wegdaten
      const m = f.properties?.messages || [], h = m[0] || [], iD = h.indexOf('Distance'), iT = h.indexOf('WayTags');
      let T = 1, tot = 0, mk = 0;
      for (const r of m.slice(1)) { const dd = +r[iD] || 0, tags = r[iT] || ''; tot += dd; if (/route_hiking/.test(tags)) mk += dd; const s = (tags.match(/sac_scale=(\w+)/) || [])[1]; T = Math.max(T, SAC[s] || 1); }
      return { coords: c.map((x) => [x[0], x[1]]), T, marked: tot ? mk / tot : 0 };
    } catch { AP.toast('Kein Weg gefunden, gerade Linie'); return { coords: [a, b], straight: true }; }
  };
  const allCoords = () => PL.segs.flatMap((s, i) => (i ? s.coords.slice(1) : s.coords));
  const lenKm = (c) => c.reduce((a, p, i) => (i ? a + AP.dist(c[i - 1], p) : 0), 0) / 1000;

  function draw() {
    AP.map.setData('plan', AP.map.fc(PL.segs.map((s) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: s.coords }, properties: { straight: !!s.straight } }))));
    marks.forEach((m) => m.remove());
    marks = PL.pts.map((p, i) => {
      const e = document.createElement('div');
      e.className = 'mk plan-pt' + (i === 0 ? ' first' : i === PL.pts.length - 1 ? ' last' : '');
      e.textContent = i === 0 ? 'A' : i === PL.pts.length - 1 && PL.pts.length > 1 ? (PL.loop ? 'A' : 'B') : '';
      const m = new maplibregl.Marker({ element: e, draggable: true }).setLngLat(p).addTo(AP.map.gl);
      m.on('dragend', () => { const ll = m.getLngLat(); PL.pts[i] = [ll.lng, ll.lat]; rebuild(); });
      e.addEventListener('click', (ev) => { ev.stopPropagation(); if (i === 0 && PL.pts.length > 2) closeLoop(); });
      return m;
    });
    stats();
  }
  async function rebuild() {
    const my = ++busy;
    const segs = [];
    for (let i = 1; i < PL.pts.length; i++) segs.push(await route(PL.pts[i - 1], PL.pts[i]));
    if (my !== busy) return;
    PL.segs = segs;
    draw();
  }
  async function addPoint(ll) {
    if (prependNext) { PL.pts.unshift(ll); prependNext = false; return rebuild(); }
    if (PL.es && PL.pts.length >= 2) { PL.pts.splice(PL.pts.length - 1, 0, ll); return rebuild(); }
    PL.pts.push(ll);
    if (PL.pts.length > 1) PL.segs.push(await route(PL.pts[PL.pts.length - 2], ll));
    draw();
  }
  function closeLoop() {
    if (PL.pts.length < 2) return;
    PL.loop = true;
    addPoint(PL.pts[0].slice());
  }

  let profTok = 0, lastProf = null;
  async function stats() {
    if (!el || !AP.$('#plStats', el)) return;
    const c = allCoords();
    const box = AP.$('#plStats', el);
    AP.$('#plDone', el).disabled = c.length < 2;
    AP.$('#plUndo', el).disabled = !PL.pts.length;
    if (AP.$('#plLoop', el)) AP.$('#plLoop', el).disabled = PL.pts.length < 2 || PL.loop;
    if (PL.es) AP.$('#plHint', el).textContent = 'Tippe auf die Karte für einen Zwischenhalt, oder ziehe die Punkte. Der Weg folgt den Wanderwegen.';
    else AP.$('#plHint', el).textContent = !PL.pts.length ? 'Tippe auf der Karte den Startpunkt.' : prependNext ? 'Tippe jetzt den Startpunkt.' : PL.pts.length === 1 ? 'Tippe den nächsten Punkt. Der Weg folgt den Wanderwegen.' : 'Weitere Punkte antippen, Punkte verschieben oder fertig.';
    if (c.length < 2) { box.innerHTML = ''; return; }
    const km = lenKm(c);
    const T = Math.max(1, ...PL.segs.map((s) => s.T || 1));
    const mk = PL.segs.reduce((a, s) => a + (s.marked || 0) * lenKm(s.coords), 0) / Math.max(km, 0.01);
    const anyStraight = PL.segs.some((s) => s.straight);
    box.innerHTML = `<div class="stats num"><div class="stat"><b>${km.toFixed(1)}</b><small>km</small></div><div class="stat"><b id="plUp">…</b><small>m auf</small></div><div class="stat"><b id="plDn">…</b><small>m ab</small></div><div class="stat"><b id="plT">…</b><small>Gehzeit</small></div></div>
      <div class="card" style="padding:8px 10px;margin-top:8px"><canvas class="profile" id="plProf" style="height:110px"></canvas></div>
      <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">
        <span class="tag ${T >= 4 ? 'red' : T === 3 ? 'orange' : 'green'}">Schwierigkeit bis T${T}${T === 1 ? ' (Wanderweg)' : T <= 3 ? ' (Bergweg)' : ' (Alpinweg)'}</span>
        ${!anyStraight && km > 0.3 ? `<span class="tag">${Math.round(mk * 100)} % markierte Wanderwege</span>` : ''}
      </div>
      ${T >= 4 ? `<div class="notice warn" style="margin-top:8px">${AP.ic('alert')}<span>Abschnitte im Alpinbereich (T${T}). Nur mit Erfahrung, Trittsicherheit und guter Ausrüstung. Setze einen Zwischenpunkt, um einen leichteren Weg zu erzwingen.</span></div>` : ''}
      ${anyStraight ? `<div class="notice info" style="margin-top:8px">${AP.ic('ruler')}<span>Teilweise gerade Linie: dort gibt es keinen bekannten Weg.</span></div>` : ''}`;
    const my = ++profTok;
    try {
      const prof = await AP.tour.profile(c);
      if (my !== profTok) return;
      const cv = AP.$('#plProf', el); if (cv && prof.length > 2) AP.tour.drawProfile(cv, prof);
      let up = 0, dn = 0;
      for (let i = 1; i < prof.length; i++) { const d = prof[i].h - prof[i - 1].h; if (d > 0) up += d; else dn -= d; }
      const min = din(km, up, dn);
      lastProf = { prof, up: Math.round(up), dn: Math.round(dn), min, km };
      if (PL.es && !PL.tv) { PL.tv = true; travelHtml(); }
      AP.$('#plUp', el).textContent = AP.fmtNum(up); AP.$('#plDn', el).textContent = AP.fmtNum(dn); AP.$('#plT', el).textContent = AP.fmtMin(min * AP.settings.tempo);
    } catch { lastProf = null; if (PL.es && !PL.tv) { PL.tv = true; travelHtml(); } const m = din(km, 0, 0); AP.$('#plT', el).textContent = AP.fmtMin(m * AP.settings.tempo); }
  }
  // DIN 33466 wie im Katalog
  const din = (km, up, dn) => { const h = km / 4.2 * 60, v = up / 300 * 60 + dn / 500 * 60; return Math.round(Math.max(h, v) + Math.min(h, v) / 2); };

  PL.start = (opts = {}) => {
    PL.reset();
    PL.step = opts.free ? 'edit' : 'goal';
    AP.app.go('plan');
    if (opts.to) setTimeout(() => PL.auto(opts.to, opts.toName), 50);
  };
  PL.reset = () => { PL.editKey = null; PL.pts = []; PL.segs = []; PL.loop = false; prependNext = false; PL.ss = PL.es = null; PL.toName = null; PL.step = 'goal'; draw(); AP.map.setData('plan', AP.map.fc([])); };
  PL.tap = (ll) => {
    if (PL.step === 'goal') return PL.auto(ll, null);
    if (PL.loop && !PL.es) return;
    addPoint(ll);
  };

  // Geführt: Ziel wählen -> passende Haltestelle(n) -> Weg auf Wanderwegen -> Anreise und Rückreise
  PL.auto = async (to, name) => {
    if (!el) return;
    PL.step = 'busy';
    PL.toName = name || null;
    el.innerHTML = `<h2 style="margin:0">Route wird erstellt…</h2><p class="sub">Suche die nächste Haltestelle und den Weg${name ? ` zu ${AP.esc(name)}` : ''}.</p><div class="skeleton sk-card" style="height:90px"></div>`;
    AP.map.flyTo(to, 12.5);
    const st = (await AP.place.stations(to, 10)).filter((x) => x.d < 14000);
    if (!name) { const n = await AP.place.commune(to).catch(() => null); PL.toName = n ? n.replace(/ [A-Z]{2}$/, '') : 'Ziel'; }
    if (!st.length) { AP.toast('Keine Haltestelle in der Nähe. Zeichne die Route selbst.'); PL.step = 'edit'; PL.pts = [to]; PL.render(el); return; }
    const a = st[0];
    let b = a;
    if (PL.kind === 'loop') {
      const cand = st.slice(1).filter((x) => AP.dist(x.ll, a.ll) > 700 && x.d < Math.max(2500, a.d * 2.2));
      if (cand.length) b = cand.sort((x, y) => x.d - y.d)[0];
    }
    PL.ss = { id: a.id, name: a.name, ll: a.ll, d: 0, icon: a.icon };
    PL.es = { id: b.id, name: b.name, ll: b.ll, d: 0, icon: b.icon };
    PL.pts = AP.dist(a.ll, to) < 150 ? [a.ll, b.ll] : [a.ll, to, b.ll];
    PL.loop = b === a;
    PL.step = 'edit';
    PL.render(el);
    await rebuild();
    const c = allCoords();
    if (c.length > 1) AP.map.fit(c);
  };

  // Gespeicherte eigene Route wieder bearbeiten
  PL.edit = (t) => {
    PL.reset();
    PL.pts = (t.pts || [t.coords[0], t.coords[t.coords.length - 1]]).map((p) => p.slice());
    PL.ss = t.ss || null; PL.es = t.ss ? t.es : null; PL.toName = t.toName || null; PL.editKey = t.key;
    PL.loop = !PL.es && !!t.loop;
    PL.step = 'edit';
    AP.app.go('plan');
    rebuild().then(() => { const c = allCoords(); if (c.length > 1) AP.map.fit(c); });
  };
  // Richtung umdrehen (z. B. hinauf statt hinunter wandern)
  function reverse() {
    PL.pts.reverse();
    if (PL.es) { const a = PL.ss; PL.ss = PL.es; PL.es = a; }
    PL.render(el);
    rebuild();
  }

  async function travelHtml() {
    const box = el && AP.$('#plTravel', el);
    if (!box || !PL.ss) return;
    const o = AP.settings.origin;
    const day = AP.discover?.date ? AP.discover.date() : new Date();
    let time = AP.discover?.depTime?.() || '07:30';
    const now = new Date();
    let note = '';
    if (day.toDateString() === now.toDateString() && now.getHours() >= 14) { day.setDate(day.getDate() + 1); time = AP.discover?.depTime?.() || '07:30'; note = 'Für heute ist es zu spät. '; }
    else if (day.toDateString() === now.toDateString() && time < AP.fmtTime(now)) time = AP.fmtTime(now);
    const date = AP.isoDate(day);
    box.innerHTML = `<div class="label">Anreise und Rückreise</div><div class="card"><p class="muted" style="margin:0">Verbindungen werden gesucht…</p></div>`;
    if (!o) { box.innerHTML = `<div class="label">Anreise</div><div class="card"><p class="muted" style="margin:0">Lege unter Entdecken fest, wo du startest. Dann zeige ich hier die Verbindung bis ${AP.esc(PL.ss.name)}.</p></div>`; return; }
    try {
      const hin = (await AP.transit.connections(o.id || o.name, PL.ss.id, { date, time, limit: 2 }))[0];
      const walk = lastProf ? Math.round(lastProf.min * AP.settings.tempo) : 180;
      let back = null;
      if (hin) {
        const t2 = new Date(new Date(hin.arr).getTime() + (walk + 45) * 60e3);
        back = (await AP.transit.connections(PL.es.id, o.id || o.name, { date: AP.isoDate(t2), time: AP.fmtTime(t2), limit: 2 }).catch(() => []))[0];
      }
      box.innerHTML = `<div class="label">Anreise und Rückreise · ${AP.esc(AP.fmtDay ? AP.fmtDay(day) : date)}</div>${note ? `<p class="muted" style="margin:0 2px 6px">${note}Hier die Verbindungen für ${AP.esc(AP.fmtDay(day))}.</p>` : ''}
        <div class="card">
          <small class="muted">Hin: ${AP.esc(o.name)} → ${AP.esc(PL.ss.name)}</small>${hin ? AP.transit.connHtml(hin) : '<p class="muted">Keine Verbindung gefunden.</p>'}
          <small class="muted">Zurück: ${AP.esc(PL.es.name)} → ${AP.esc(o.name)}${hin ? ` (nach ca. ${AP.fmtMin(walk)} Wandern + Pause)` : ''}</small>${back ? AP.transit.connHtml(back) : '<p class="muted">Rückreise nach dem Erstellen in der Tour planen.</p>'}
          <a class="btn sm ghost" style="margin-top:6px" target="_blank" rel="noopener" href="${AP.transit.sbbLink(o.name, PL.ss.name, date, time)}">${AP.ic('external', 16)} Auf sbb.ch öffnen</a>
        </div>`;
    } catch { box.innerHTML = `<div class="label">Anreise</div><div class="card muted">Fahrplan gerade nicht erreichbar.</div>`; }
  }

  const KINDS = [['loop', 'route', 'Rundtour', 'Start und Ziel an verschiedenen Haltestellen'], ['back', 'back', 'Hin und zurück', 'gleicher Weg zurück'], ['free', 'ruler', 'Frei zeichnen', 'alle Punkte selbst setzen']];
  PL.render = (e) => {
    el = e;
    PL.active = true;
    document.body.classList.add('planning');
    AP.map.applyOverlays?.();
    if (PL.step === 'goal') {
      el.innerHTML = `
        <div class="row" style="justify-content:space-between"><h2 style="margin:0">Route planen</h2><button class="btn sm ghost" id="plCancel">${AP.ic('close', 16)} Abbrechen</button></div>
        <p class="sub" style="margin:6px 0 10px">Wähle dein Ziel. Ich suche die Haltestelle, den Weg auf Wanderwegen und die Verbindung dorthin.</p>
        <button class="search-like" id="plGoal">${AP.ic('search', 18)}<span>Ziel suchen: Gipfel, Hütte, See, Ort …</span></button>
        <p class="muted" style="margin:8px 2px 12px">oder tippe das Ziel direkt auf der Karte an</p>
        <div class="kind-pick">${KINDS.map(([k, ic, t, d]) => `<button data-k="${k}" class="${PL.kind === k ? 'on' : ''}">${AP.ic(ic, 18)}<b>${t}</b><small>${d}</small></button>`).join('')}</div>`;
      AP.$('#plCancel', el).onclick = () => { PL.reset(); history.back(); };
      setTimeout(() => AP.panel.set('half'), 60);
      AP.$('#plGoal', el).onclick = () => AP.search.pick('Wohin?', (r) => PL.auto(r.ll, r.name));
      AP.$$('.kind-pick button', el).forEach((b) => (b.onclick = () => {
        PL.kind = b.dataset.k;
        if (PL.kind === 'free') { PL.step = 'edit'; PL.render(el); return; }
        AP.$$('.kind-pick button', el).forEach((x) => x.classList.toggle('on', x === b));
      }));
      return;
    }
    const guided = !!PL.es;
    el.innerHTML = `
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">${guided && PL.toName ? 'Route zu ' + AP.esc(PL.toName) : 'Eigene Route'}</h2><button class="btn sm ghost" id="plCancel">${AP.ic('close', 16)} Abbrechen</button></div>
      ${guided ? `<div class="plan-stops"><span>${AP.map.oevSvg(AP.place.iconKind(PL.ss.icon), 18)} Start: <b>${AP.esc(PL.ss.name)}</b></span><span>${AP.map.oevSvg(AP.place.iconKind(PL.es.icon), 18)} Ende: <b>${AP.esc(PL.es.name)}</b></span></div>` : ''}
      <p class="sub" id="plHint" style="margin:6px 0 10px"></p>
      <div class="seg" id="plMode"><button data-m="path" class="${PL.mode === 'path' ? 'on' : ''}">${AP.ic('walk', 16)} Auf Wanderwegen</button><button data-m="line" class="${PL.mode === 'line' ? 'on' : ''}">${AP.ic('ruler', 16)} Gerade Linie</button></div>
      <div id="plStats" style="margin-top:10px"></div>
      <div class="row" style="gap:8px;margin-top:10px">
        <button class="btn grow" id="plUndo">${AP.ic('back', 16)} Rückgängig</button>
        ${guided ? `<button class="btn grow" id="plRev">${AP.ic('swap', 16)} Umdrehen</button>` : `<button class="btn grow" id="plLoop">${AP.ic('route', 16)} Zurück zum Start</button>`}
      </div>
      ${guided ? `<button class="btn ghost block" id="plNew" style="margin-top:8px">${AP.ic('search', 16)} Anderes Ziel</button>` : ''}
      <button class="btn primary block" id="plDone" style="margin-top:10px">${AP.ic('check', 18)} Route speichern · Wetter und Packliste</button>
      <div id="plTravel"></div>
      <p class="muted" style="margin-top:10px">So geht's: Punkte auf der Karte antippen, ziehen zum Verschieben. Der Weg folgt den Wanderwegen. Wegführung: BRouter mit OpenStreetMap-Wegen, Schwierigkeit aus OpenStreetMap (sac_scale). Höhen: swisstopo. Prüfe die Route auf der Landeskarte.</p>`;
    AP.$('#plCancel', el).onclick = () => { PL.reset(); history.back(); };
    AP.$$('#plMode button', el).forEach((b) => (b.onclick = () => { PL.mode = b.dataset.m; AP.$$('#plMode button', el).forEach((x) => x.classList.toggle('on', x === b)); if (PL.pts.length > 1) rebuild(); }));
    AP.$('#plUndo', el).onclick = () => {
      if (guided) { if (PL.pts.length > 3 || (PL.pts.length === 3 && !PL.toName)) { PL.pts.splice(PL.pts.length - 2, 1); rebuild(); } return; }
      if (PL.loop) PL.loop = false; PL.pts.pop(); PL.segs.pop(); draw();
    };
    if (AP.$('#plLoop', el)) AP.$('#plLoop', el).onclick = closeLoop;
    if (AP.$('#plRev', el)) AP.$('#plRev', el).onclick = reverse;
    if (AP.$('#plNew', el)) AP.$('#plNew', el).onclick = () => { const k = PL.kind; PL.reset(); PL.kind = k; PL.render(el); };
    AP.$('#plDone', el).onclick = finish;
    if (PL.pts.length && !guided) AP.map.flyTo(PL.pts[0], Math.max(AP.map.gl.getZoom(), 13));
    draw();
    PL.tv = false;
  };
  PL.leave = () => { PL.active = false; setTimeout(() => AP.map.applyOverlays?.(), 0); document.body.classList.remove('planning'); marks.forEach((m) => m.remove()); marks = []; AP.map.setData('plan', AP.map.fc([])); el = null; };

  async function finish() {
    const c = allCoords();
    if (c.length < 2) return;
    if (!lastProf) await stats();
    const pr = lastProf || { prof: [], up: 0, dn: 0, min: din(lenKm(c), 0, 0), km: lenKm(c) };
    const hs = pr.prof.map((p) => p.h);
    const step = Math.max(1, Math.floor(c.length / 120));
    const g = c.filter((_, i) => i % step === 0 || i === c.length - 1);
    const p40 = hs.length ? Array.from({ length: 40 }, (_, i) => Math.round(hs[Math.round((i / 39) * (hs.length - 1))])) : [0, 0];
    const own = AP.store.get('own', []);
    const n = own.length + 1;
    const loop = PL.loop || AP.dist(c[0], c[c.length - 1]) < 300;
    const t = {
      key: 'u:' + Date.now().toString(36), own: true, l: 'u', id: 'u' + n,
      name: PL.toName ? `Route zu ${PL.toName}` : `Meine Route ${n}`, fromTo: loop ? 'Eigene Rundtour' : 'Eigene Route',
      km: pr.km, up: pr.up, dn: pr.dn, min: pr.min, max: hs.length ? Math.max(...hs) : null, mn: hs.length ? Math.min(...hs) : null,
      p: p40, g, coords: c, s: c[0], e: c[c.length - 1], loop, kind: AP.settings.season === 'winter' ? 'winterhike' : 'hike', winter: AP.settings.season === 'winter', scope: '',
      lkm: pr.km + pr.up / 100 + pr.dn / 150
    };
    if (PL.ss) { t.ss = { ...PL.ss, d: Math.round(AP.dist(c[0], PL.ss.ll)) }; t.es = { ...PL.es, d: Math.round(AP.dist(c[c.length - 1], PL.es.ll)) }; t.fromTo = `${PL.ss.name} → ${PL.toName || 'Ziel'}${PL.es.id === PL.ss.id ? ' und zurück' : ' → ' + PL.es.name}`; t.loop = AP.dist(PL.ss.ll, PL.es.ll) < 3000; }
    t.effort = t.lkm < 10 ? 1 : t.lkm < 18 ? 2 : t.lkm < 26 ? 3 : 4;
    t.effortText = ['', 'leicht', 'mittel', 'anstrengend', 'sehr anstrengend'][t.effort];
    t.pts = PL.pts.map((p) => p.slice()); t.toName = PL.toName;
    if (PL.editKey) { const i = own.findIndex((x) => x.key === PL.editKey); if (i >= 0) { t.key = PL.editKey; t.name = own[i].name; own.splice(i, 1); } }
    own.unshift(t);
    AP.store.set('own', own.slice(0, 30));
    PL.reset();
    AP.tour.open(t.key);
  }
})();
