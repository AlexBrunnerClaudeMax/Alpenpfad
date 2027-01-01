/* Ort antippen: alle wichtigen Infos zu einem Punkt, und Abfahrten an Haltestellen */
(function () {
  'use strict';
  const AP = window.AP;
  const P = (AP.place = {});
  const API3 = 'https://api3.geo.admin.ch/rest/services';
  const TP = 'https://transport.opendata.ch/v1';
  let pin = null;

  const CLS = { wilderness_hut: 'Unterstand / Biwak', alpine_hut: 'Hütte', inn: 'Gasthaus / Hotel', waterfall: 'Wasserfall', camp_site: 'Camping', caravan_site: 'Camping', observatory: 'Sehenswürdigkeit', viewpoint: 'Aussichtspunkt', main_hill: 'Hügel', hill: 'Hügel', saddle: 'Pass / Sattel' };
  const TYPE = { mountain_peak: 'Gipfel', place: 'Ort', water_name: 'Gewässer', poi: 'Ort', park: 'Schutzgebiet', area_name: 'Gebiet', aerodrome_label: 'Flugplatz', hut: 'Hütte', ski: 'Skigebiet' };
  const CAT = { speziell: 'Speziell', aussicht: 'Aussicht', wasser: 'Wasserfall', schlucht: 'Schlucht', see: 'See', kultur: 'Kultur', dorf: 'Dorf', natur: 'Natur' };
  P.CAT = CAT;
  const SKI_SHOPS = {
    'flumserberg': 'https://shop.flumserberg.ch/',
    'pizol': 'https://www.pizol.com/tickets',
    'chaeserrugg': 'https://www.chaeserrugg.ch/de/tickets',
    'hoch-ybrig': 'https://www.hoch-ybrig.ch/winter/tickets/',
    'stoos': 'https://www.stoos.ch/de/tickets',
    'mythenregion': 'https://www.mythenregion.ch/winter/tickets/',
    'titlis': 'https://www.titlis.ch/de/tickets',
    'andermatt-sedrun-disentis': 'https://www.andermatt-sedrun-disentis.ch/de/tickets',
    'jungfrau': 'https://www.jungfrau.ch/de-ch/jungfrau-ski-region/skipaesse/',
    'adelboden-lenk': 'https://www.adelboden-lenk.ch/de/Tickets',
    'flimslaax': 'https://www.flimslaax.com/tickets',
    'arosalenzerheide': 'https://arosalenzerheide.swiss/de/Skigebiet/Tickets',
    'davos': 'https://www.davos.ch/erleben/berge/tickets-tarife',
    'engadin': 'https://www.engadin.ch/de/skipaesse/',
    'matterhornparadise': 'https://www.matterhornparadise.ch/de/buchen/skipass',
    'saas-fee': 'https://www.saas-fee.ch/de/skipass',
    'aletscharena': 'https://www.aletscharena.ch/tickets',
    'verbier': 'https://www.verbier.ch/winter/prepare/skipass/',
    'crans-montana': 'https://www.crans-montana.ch/de/skipaesse/'
  };
  P.skiTicketUrl = (name, url) => {
    const u = AP.safeUrl(url);
    if (u) {
      const hit = Object.entries(SKI_SHOPS).find(([k]) => u.toLowerCase().includes(k));
      if (hit) return hit[1];
      return u;
    }
    return `https://www.google.com/search?q=${encodeURIComponent((name || 'Skigebiet') + ' Skipass Ticket kaufen Schweiz')}`;
  };

  P.setPin = (ll) => {
    if (pin) pin.remove();
    pin = null;
    if (!ll) return;
    const el = document.createElement('div');
    el.className = 'mk place-pin';
    el.innerHTML = `<span></span>`;
    pin = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(ll).addTo(AP.map.gl);
  };

  P.height = async (ll) => {
    const [E, N] = AP.toLV95(ll[0], ll[1]);
    try { const d = await AP.fetchJSON(`${API3}/height?easting=${E}&northing=${N}&sr=2056`, { ttl: 864e5, timeout: 8000 }); return Math.round(+d.height); } catch { return null; }
  };
  P.commune = async (ll) => {
    // ohne Jahr liefert swisstopo zuerst die Gemeinden von 1850: immer das laufende Jahr fragen, sonst das letzte
    const Y = new Date().getFullYear(), b = `${ll[0] - 0.001},${ll[1] - 0.001},${ll[0] + 0.001},${ll[1] + 0.001}`;
    for (const y of [Y, Y - 1]) try {
      const d = await AP.fetchJSON(`${API3}/api/MapServer/identify?geometryType=esriGeometryPoint&geometry=${ll[0]},${ll[1]}&imageDisplay=100,100,96&mapExtent=${b}&tolerance=0&layers=all:ch.swisstopo.swissboundaries3d-gemeinde-flaeche.fill&sr=4326&returnGeometry=false&timeInstant=${y}`, { ttl: 864e5, timeout: 8000 });
      const r = d.results?.[0];
      if (r) return `${r.attributes.gemname} ${r.attributes.kanton || ''}`.trim();
    } catch { return null; }
    return null;
  };
  // Leer = in der Nähe gibt es keine. Antwortet der Dienst nicht, kommt ein Fehler, damit niemand «keine Haltestelle» liest.
  P.stations = async (ll, n = 4) => {
    const d = await AP.fetchJSON(`${TP}/locations?x=${ll[1].toFixed(5)}&y=${ll[0].toFixed(5)}&type=station`, { ttl: 864e5, timeout: 10000 });
    return (d.stations || []).filter((s) => s.id && s.coordinate?.x).slice(0, n).map((s) => ({ id: s.id, name: s.name, icon: s.icon, ll: [s.coordinate.y, s.coordinate.x], d: AP.dist(ll, [s.coordinate.y, s.coordinate.x]) }));
  };
  // Strassenansicht: nächstes freies 360°/Strassenbild von Panoramax
  P.street = async (ll) => {
    for (const r of [0.0015, 0.005, 0.015]) {
      try {
        const d = await AP.fetchJSON(`https://api.panoramax.xyz/api/search?bbox=${ll[0] - r},${ll[1] - r * 0.7},${ll[0] + r},${ll[1] + r * 0.7}&limit=8`, { ttl: 36e5, timeout: 9000 });
        const f = (d.features || []).map((x) => ({ x, d: AP.dist(ll, x.geometry.coordinates) })).sort((a, b) => a.d - b.d)[0];
        if (f) return { id: f.x.id, thumb: f.x.assets?.thumb?.href, sd: f.x.assets?.sd?.href, d: f.d, date: f.x.properties?.datetime, ll: f.x.geometry.coordinates };
      } catch { return { off: true }; }
    }
    return null;
  };
  const gmaps = (ll) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll[1].toFixed(6)},${ll[0].toFixed(6)}`;
  const gearth = (ll, ele) => `https://earth.google.com/web/@${ll[1].toFixed(5)},${ll[0].toFixed(5)},${(ele || 1000)}a,2500d,35y,0h,65t,0r`;
  P.streetHtml = (s, ll) => `
    <div class="card street">
      ${s?.thumb ? `<a class="street-img" href="https://api.panoramax.xyz/#focus=pic&pic=${encodeURIComponent(s.id)}" target="_blank" rel="noopener" data-pmx="${AP.esc(String(s.id).replace(/[^a-zA-Z0-9-]/g, ''))}"><img src="${AP.esc(s.thumb)}" alt="" loading="lazy" data-err="hidep"><span>${AP.ic('camera', 15)} Panoramax · ${Math.round(s.d)} m entfernt${s.date ? ' · ' + new Date(s.date).getFullYear() : ''}</span></a>` : `<p class="muted" style="margin:0 0 8px">Hier gibt es noch kein freies Strassenbild.</p>`}
      <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
        <a class="btn sm ghost" href="${gmaps(ll)}" target="_blank" rel="noopener">${AP.ic('external', 16)} Google Street View</a>
        <a class="btn sm ghost" href="${gearth(ll)}" target="_blank" rel="noopener">${AP.ic('globe', 16)} Google Earth</a>
      </div>
    </div>`;

  // Kurzes Wetter für einen Ort: jetzt + 3 Tage
  P.stationRow = (s) => `<button class="list-item" data-st="${AP.esc(s.id)}" data-ic="${AP.esc(s.icon || '')}" data-name="${AP.esc(s.name)}" data-ll="${s.ll.join(',')}">
      <div class="li-ic oev">${AP.map.oevSvg(iconKind(s.icon), 26)}</div>
      <div class="grow"><b>${AP.esc(s.name)}</b><small>${s.d < 40 ? 'Direkt hier' : s.d < 1000 ? Math.round(s.d / 10) * 10 + ' m Luftlinie' : (s.d / 1000).toFixed(1) + ' km Luftlinie'}${s.d >= 40 && s.d < 1200 ? ` · ca. ${Math.max(1, Math.round(s.d / 75))} min zu Fuss` : ''}</small></div>${AP.ic('next', 18)}</button>`;
  const iconKind = P.iconKind = (icon) => ({ train: 'train', bus: 'bus', tram: 'tram', ship: 'boat', cableway: 'cable', funicular: 'funi' }[icon] || 'bus');

  // 3.64: Touren, die an diesem Punkt vorbeiführen oder in der Nähe starten (aktuelle Saison)
  P.toursNear = async (ll, { startM = 2500, passM = 350, name = '' } = {}) => {
    await AP.data.ready;
    const winter = AP.settings.season === 'winter';
    if (winter) await AP.data.load('ski').catch(() => {});
    const out = [];
    for (const t of AP.data.tours) {
      if (!!t.winter !== winter) continue;
      const ds = AP.dist(ll, t.s);
      if (ds > 25e3) continue;
      let pass = Infinity;
      const g = t.g || [];
      for (let i = 0; i < g.length; i++) { const d = AP.dist(ll, g[i]); if (d < pass) pass = d; }
      // die Tour, die wie der Ort heisst, führt genau dorthin
      const same = name.length > 3 && pass <= passM && String(t.name).split(' ab ')[0] === name;
      const goal = same || (Array.isArray(t.top) && AP.dist(ll, t.top) < passM);
      if (goal || pass <= passM || ds <= startM) out.push({ t, ds, pass, goal, same });
    }
    // was zum eigenen Können passt zuerst, sehr lange und zu schwere Touren nach hinten
    const pop = (o) => (o.t.l === 'kl' ? -2 : 0) + AP.dayplan.over(o.t) * 3 + (AP.data.time(o.t) > 360 ? 1 : 0);
    const rank = (o) => (o.same ? -3 : o.goal ? 0 : o.ds < 600 ? 1 : o.pass <= passM ? 2 : 3) + pop(o);
    return out.sort((a, b) => rank(a) - rank(b) || a.ds - b.ds);
  };
  P.toursHtml = (list, name, max = 5) => {
    if (!list.length) return '';
    // gleiche Namen (verschiedene Startorte) nicht wiederholen
    const seen = new Set(), top = [];
    for (const o of list) { const k = String(o.t.name).split(' ab ')[0]; if (seen.has(k)) continue; seen.add(k); top.push(o); if (top.length >= max) break; }
    const COL = AP.map.TOUR_COL || [];
    const where = (o) => (o.ds < 400 ? 'startet hier' : o.goal ? 'Ziel dieser Tour' : o.pass <= 350 ? 'führt hier vorbei' : `Start ${(o.ds / 1000).toFixed(1)} km entfernt`);
    const what = (t) => [AP.settings.season === 'winter' ? { skitour: 'Skitour', snowshoe: 'Schneeschuh', winterhike: 'Winterwandern' }[t.kind] : '', AP.dayplan.over(t) ? AP.dayplan.needTxt(t) : ''].filter(Boolean).map((x) => x + ' · ').join('');
    return `<div class="label">Touren hier <span class="muted" style="font-weight:600">${AP.fmtNum(list.length)}</span></div>
      <div class="tl-list">${top.map((o) => `<button type="button" class="tl-row" data-tour="${AP.esc(o.t.key)}"><i style="background:${COL[o.t.effort] || '#0891B2'}"></i><span class="grow"><b>${AP.esc(o.t.name)}</b><small>${what(o.t)}${AP.fmtKm(o.t.km)} · ↑ ${AP.fmtNum(o.t.up)} m · ${AP.fmtMin(AP.data.time(o.t))} · ${where(o)}</small></span>${AP.ic('next', 16)}</button>`).join('')}</div>
      ${list.length > top.length ? `<button type="button" class="btn sm ghost" data-around style="margin-top:8px">${AP.ic('route', 16)} Alle Touren rund um ${AP.esc(name || 'diesen Ort')}</button>` : ''}`;
  };
  const fillTours = (el, sel, ll, name, live) => P.toursNear(ll, { name: name || '' }).then((list) => {
    const b = AP.$(sel, el); if (!b || !live()) return;
    b.innerHTML = P.toursHtml(list, name);
    AP.$$('[data-tour]', b).forEach((x) => (x.onclick = () => AP.tour.open(x.dataset.tour)));
    const all = AP.$('[data-around]', b); if (all) all.onclick = () => AP.discover.around(ll, name);
  }).catch(() => {});

  // Bahnhof oder Bergbahn vor der Bushaltestelle, wenn sie fast gleich nahe liegt
  P.bestStop = (ss) => {
    const n = ss.filter((s) => s.d < 6000).sort((a, b) => a.d - b.d);
    const t = n.find((s) => /^(train|cableway|funicular)$/.test(s.icon || '') && s.d < Math.max(900, n[0].d + 250));
    return t || n[0] || null;
  };
  // 3.77: Hinkommen wie bei den Touren: ÖV mit Preis, Auto mit Kilometern, letzte Rückfahrt
  P.trip = async (box, ll, name, live, sight) => {
    const sst = sight?.st, up = !!sight?.up;
    if (!box) return;
    const C = AP.cost, o = AP.home(), row = (ic, a, b, cls = '') => `<div class="tw-r ${cls}">${AP.ic(ic, 17)}<span>${a}${b ? `<small>${b}</small>` : ''}</span></div>`;
    if (!o) {
      box.innerHTML = `<div class="label">Hinkommen</div><button type="button" class="list-item card" data-home><div class="li-ic">${AP.ic('home')}</div><div class="grow"><b>Startort wählen</b><small>Dann siehst du Fahrzeit und Kosten bis hierhin</small></div>${AP.ic('next', 18)}</button>`;
      AP.$('[data-home]', box).onclick = () => AP.discover.pickOrigin(() => { if (live()) P.trip(box, ll, name, live, sight); });
      return;
    }
    if (AP.dist(o.ll, ll) < 1200) { box.innerHTML = ''; return; }
    const sel = AP.discover.date ? AP.discover.date() : new Date(), now = new Date(), today = AP.isoDate(sel) === AP.isoDate(now);
    if (today && now.getHours() >= 15) sel.setDate(sel.getDate() + 1);
    const date = AP.isoDate(sel), day = AP.fmtDay(date), isNow = date === AP.isoDate(now);
    const est = AP.discover.estOev(o, { s: ll });
    let time = AP.fmtTime(new Date(new Date(date + 'T10:00').getTime() - (est + 10) * 60e3));
    if (isNow && time < AP.fmtTime(now)) time = AP.fmtTime(now);
    const cf = AP.tour.carFree?.(ll);
    const draw = (ov, car, det) => { box.innerHTML = `<div class="label">Hinkommen ab ${AP.esc(o.name)} · ${AP.esc(day)}</div><div class="card pl-trip"><div class="t-way">${ov}${car}</div>${det || ''}</div>`; };
    const wait = row('train', `ca. <b class="num">${AP.fmtMin(est)}</b> ÖV`, 'Fahrplan wird geladen …', 'loading');
    // Wintersperre: auch dann sagen, wenn der Strassendienst nicht antwortet
    const shut = sight?.p && C.shutOn({ z: { p: sight.p } }, date);
    let car = shut ? row('car', `${AP.esc(shut)} gesperrt`, 'im Winter meist keine Zufahrt mit dem Auto', 'warn') : row('car', `ca. <b class="num">${AP.fmtMin(AP.discover.estCar(o, { s: ll }))}</b> Auto`, 'geschätzt'), ov = wait, det = '';
    draw(ov, car);
    let noLift = null, noRoad = false;
    const lift = sight?.q; // Bergbahn, die nicht im Fahrplan steht: [Name, Talstation]
    const carJob = shut ? Promise.resolve() : C.roads(o.ll, [lift ? lift.slice(1) : ll]).then(([r]) => {
      if (up) { car = noLift || row('car', 'Auto bis zur Talstation', 'dann mit der Bergbahn'); return; }
      if (!r) return;
      if (lift && r.min != null) { car = row('car', `<b class="num">${AP.fmtMin(r.min)}</b> Auto`, `${Math.round(r.km)} km bis zur Talstation, dann mit der ${AP.esc(lift[0])}`); return; }
      noRoad = r.off > 700; // langsamer als 35 km/h im Schnitt: das ist ein Alpweg, keine Zufahrt
      if (r.min == null && !cf) { car = row('car', `${AP.esc(r.via || 'Strasse')} gesperrt`, 'im Winter meist keine Zufahrt mit dem Auto', 'warn'); return; }
      car = cf ? row('car', 'Ort ist autofrei', `Parkieren: ${AP.esc(cf[3])}`, 'warn') : r.off > 700 ? row('car', 'Keine Strasse bis hierhin', `Nächste Strasse ${(r.off / 1000).toFixed(1)} km entfernt${r.km / r.min > 0.6 ? `, <b class="num">${AP.fmtMin(r.min)}</b> Fahrt` : ''}`, 'warn') : row('car', `<b class="num">${AP.fmtMin(r.min)}</b> Auto`, `${Math.round(r.km)} km${r.via ? `, Umweg: ${AP.esc(r.via)} gesperrt` : ''} · Benzin <b class="num">${C.chf(Math.round(C.fuel(r.km) * 2))}</b> retour`);
    }).catch(() => {});
    const ovJob = (async () => {
      const st = sst ? { id: sst[0], name: sst[1], d: sst[2] } : P.bestStop(await P.stations(ll, 8));
      if (!st) { ov = row('train', 'Keine Haltestelle in der Nähe', cf ? '' : 'besser mit dem Auto', 'warn'); return; }
      const from = await AP.transit.originStop(o);
      const cs = from ? await AP.transit.connections(from.id, st.id, { date, time, limit: 3 }) : [];
      const c = AP.dayplan.pick(AP.dayplan.byDay(cs, date, time)), eve = !c && AP.dayplan.pick(cs);
      if (eve) { ov = row('train', 'Tagsüber fährt nichts', `bis ${AP.esc(st.name)}, erst um ${AP.fmtTime(eve.dep)}`, 'warn'); return; }
      if (!c && up) car = noLift = row('car', 'Bergbahn fährt wohl nicht', 'Auf der Webseite der Bahn nachsehen', 'warn');
      if (!c) { ov = row('train', 'An diesem Tag kein ÖV gefunden', `bis ${AP.esc(st.name)}`, 'warn'); return; }
      const s = C.sum(c, null, date, false), abo = C.abo();
      const pr = abo === 'ga' && !s.items.length ? 'mit GA inbegriffen' : `ca. <b class="num">${C.chf(Math.round(s.total))}</b> retour${abo === 'halb' ? ' (Halbtax)' : abo === 'ga' ? ' (GA)' : ''}${s.sure ? '' : ', nicht alles bekannt'}`;
      ov = row('train', `<b class="num">${AP.fmtMin(c.min)}</b> ÖV`, pr);
      const walk = lift ? `<p style="margin:8px 0 0">Ab ${AP.esc(st.name.split(',')[0])} weiter mit der <b>${AP.esc(lift[0])}</b>. Ihr Preis ist nicht dabei. Ob sie fährt, steht auf ihrer Webseite.</p>` : st.d > 250 ? `<p class="muted" style="margin:8px 0 0">Ab ${AP.esc(st.name)} noch ${st.d < 1000 ? Math.round(st.d / 10) * 10 + ' m' : (st.d / 1000).toFixed(1) + ' km'} Luftlinie.</p>` : '';
      // Mit dem Auto bis zur Talstation: Strecke aus der Bergbahn in der Verbindung
      const l0 = C.lifts(c)[0];
      if (l0?.fromLl) carJob.then(() => (up || cf || noRoad) && C.roads(o.ll, [l0.fromLl])).then((rs) => { const r = rs && rs[0]; if (r?.min == null) return; car = row('car', `<b class="num">${AP.fmtMin(r.min)}</b> Auto`, `bis ${AP.esc(C.nice(l0.from))}, dann Bergbahn<br>${Math.round(r.km)} km · Benzin <b class="num">${C.chf(Math.round(C.fuel(r.km) * 2))}</b> retour`); again(); }).catch(() => {});
      det = `${walk}<div style="margin-top:8px">${AP.transit.connHtml(c)}</div>`;
      const last = (await AP.transit.connections(st.id, from.id, { date, time: '23:30', arrival: true, limit: 4 }).catch(() => [])).filter((x) => AP.isoDate(new Date(x.dep)) === date && new Date(x.dep) > new Date(c.arr)).sort((a, b) => (a.dep < b.dep ? 1 : -1))[0];
      if (last) det += `<p class="muted" style="margin:8px 0 0">Zurück: um <b class="num">${AP.fmtTime(last.dep)}</b> fährt eine der letzten Verbindungen, dann bist du um ${AP.fmtTime(last.arr)} in ${AP.esc(o.name)}.</p>`;
    })().catch(() => { ov = row('train', `ca. <b class="num">${AP.fmtMin(est)}</b> ÖV`, 'geschätzt, Fahrplan nicht erreichbar'); });
    const again = () => { if (live() && box.isConnected) draw(ov, car, det); };
    carJob.then(again); ovJob.then(again);
  };

  function bindCommon(el, ll) {
    AP.$$('[data-st]', el).forEach((b) => (b.onclick = () => AP.app.go('station', { id: b.dataset.st, name: b.dataset.name, ll: b.dataset.ll.split(',').map(Number), kind: b.dataset.ic ? iconKind(b.dataset.ic) : undefined })));
    AP.$$('[data-tour]', el).forEach((b) => (b.onclick = () => AP.tour.open(b.dataset.tour)));
    AP.$$('[data-sight]', el).forEach((b) => (b.onclick = () => AP.app.go('place', { sight: b.dataset.sight })));
    AP.$$('[data-wx]', el).forEach((b) => (b.onclick = () => AP.app.go('weather', { ll, name: el.dataset.name, day: AP.wxat.day?.() })));
  }

  // ---------- Ortsansicht ----------
  P.render = async (el, p) => {
    const myTok = (P.tok = (P.tok || 0) + 1);
    const live = () => AP.app.view === 'place' && P.tok === myTok;
    await AP.data.ready;
    const sight = p.sight ? AP.data.sightById.get(p.sight) : null;
    const ski = p.type === 'ski' ? (await AP.data.skiAreas().catch(() => [])).find((r) => r[0] === p.name) : null;
    // Hütte über den Namen oder die Lage erkennen, auch wenn sie als Gebäude oder Punkt geöffnet wurde
    const hutRec = !p.sight && p.ll && p.type !== 'ski' ? (AP.data.poi?.huts || []).find((x) => (p.type === 'hut' && x[0] === p.name) || AP.dist(p.ll, [x[2], x[1]]) < (p.type === 'hut' ? 200 : 40)) || null : null;
    if (hutRec && p.type !== 'hut') p = { ...p, type: 'hut', name: p.name || hutRec[0] };
    const ll = sight ? sight.ll : p.ll;
    if (!ll) return AP.app.go('map');
    P.setPin(ll);
    const zoomTo = sight ? 13.5 : Math.max(AP.map.gl.getZoom(), 12.5);
    if (!p.noFly) AP.map.flyTo(ll, zoomTo);
    let name = sight?.name || p.name || '';
    const hutT = hutRec ? hutRec[4] : p.typ, hutTyp = AP.HUT[hutT] || AP.HUT[0];
    const hutUrl = AP.safeUrl(hutRec?.[5] || p.url || '');
    const typ = sight ? (CAT[sight.cat] || 'Sehenswert') : p.type === 'hut' ? hutTyp : (CLS[p.cls] || TYPE[p.type] || '');
    const hutLink = hutUrl || `https://www.google.com/search?q=${encodeURIComponent(name + ' Öffnungszeiten')}`;
    el.dataset.name = name;
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
        <button class="back" data-back style="margin:0">${AP.ic('back', 18)} Zurück</button>
        <button type="button" class="chip sm" id="plZoom">${AP.ic('pin', 14)} Auf Karte zeigen</button>
      </div>
      <div class="place-head">
        <h1 id="plName">${AP.esc(name || 'Ausgewählter Punkt')}</h1>
        <p class="sub" id="plSub">${AP.esc(typ)}${sight ? ' · ' + AP.esc(sight.region) : ''}</p>
      </div>
      <div id="plHero"></div>
      <div id="plDirectCam"></div>
      <div class="actions actions-5">
        <button data-act="route" class="main">${AP.ic('route')}<span>Route hierhin</span></button>
        <button data-act="oev">${AP.ic('train')}<span>ÖV</span></button>
        <button data-act="orbit">${AP.ic('globe')}<span>3D-Blick</span></button>
        <button data-act="ai">${AP.ic('spark')}<span>Berg-KI</span></button>
        <button data-act="report">${AP.ic('flag')}<span>Weg melden</span></button>
        <button data-act="share">${AP.ic('share')}<span>Teilen</span></button>
      </div>
      ${p.type === 'hut' ? `<div class="card hut-data">
        <b>${hutT === 1 ? 'Hier ist kein Hüttenteam' : 'Ist offen?'}</b>
        <p style="margin:4px 0 10px">${hutT === 1 ? 'Nimm Essen und genug zu trinken mit.' : AP.settings.season === 'winter' ? 'Im Winter sind viele Hütten und Berggasthäuser geschlossen. Frag vor dem Start nach.' : 'Frag vor dem Start nach, ob offen ist und ob es Platz hat.'}</p>
        ${AP.extA(hutLink, `${AP.ic('external', 15)} ${hutUrl ? 'Webseite der Hütte' : hutT === 1 ? 'Infos suchen' : 'Öffnungszeiten suchen'}`, 'btn sm')}
        <p id="plHutWiki" class="muted" style="font-size:13px;line-height:1.48;margin:10px 0 0" hidden></p>
      </div>` : ''}
      ${sight ? `<div class="card"><p style="margin:0;line-height:1.55">${AP.esc(sight.desc)}</p>${sight.season !== 'alle' ? `<div class="tags" style="margin-top:8px"><span class="tag ${sight.season === 'sommer' ? 'green' : 'blue'}">${sight.season === 'sommer' ? 'vor allem Sommer' : 'Winter'}</span></div>` : ''}</div>` : ''}
      ${ski ? (() => {
        const buyUrl = AP.place.skiTicketUrl ? AP.place.skiTicketUrl(ski[0], ski[8]) : (ski[8] || `https://www.google.com/search?q=${encodeURIComponent(ski[0] + ' Skipass kaufen')}`);
        return `<div class="card ski-card"><div class="row" style="gap:12px"><div class="li-ic" style="background:#E0F2FE;color:#0369A1">${AP.ic('ski')}</div><div class="grow"><b>${ski[5] ? `${AP.fmtNum(ski[4])} bis ${AP.fmtNum(ski[5])} m ü. M.` : `Skigebiet auf ca. ${AP.fmtNum(ski[4])} m ü. M.`}</b><small class="muted" style="display:block">${ski[6] ? ski[6] + ' km Pisten · ' : ''}${AP.esc(AP.data.skiReg(ski))} · Bahn ab ${AP.esc(ski[7])}</small></div></div>
        <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">${AP.extA(buyUrl, `${AP.ic('external', 16)} Ticket kaufen`, 'btn sm primary grow')}${ski[8] ? AP.extA(ski[8], `${AP.ic('ski', 16)} Pisten & Lifte`, 'btn sm grow') : ''}<button class="btn sm grow" id="plSnow">${AP.ic('snow', 16)} Schnee</button></div><div id="plSnowNear" style="margin-top:8px"></div></div>`;
      })() : ''}
      <div id="plWx"><div class="skeleton sk-card" style="height:96px"></div></div>
      <div id="plTrip"></div>
      <div id="plTours"></div>
      <div id="plStops"></div>
      <div class="label">Strassenansicht</div><div id="plStreet"><div class="skeleton sk-card" style="height:120px"></div></div>
      <button type="button" class="coords coords-copy" id="plCoords" title="Koordinaten kopieren"></button>`;
    AP.$('[data-back]', el).onclick = () => AP.back();
    const pz = AP.$('#plZoom', el);
    if (pz) pz.onclick = () => { AP.haptic(6); P.setPin(ll); if (!AP.wide()) AP.panel.set('peek'); AP.map.flyTo(ll, 13.8, { duration: 750 }); };
    if (ski) {
      AP.$('#plSnow', el).onclick = () => { AP.panel.set('peek'); if (!AP.snow.on) AP.snow.toggle(true); AP.map.flyTo(ll, 10.5); };
      AP.snow?.near(ll, 3, 25).then((ns) => { const b = AP.$('#plSnowNear', el); if (b && ns.length) b.innerHTML = '<small class="muted">Schnee gemessen: ' + ns.map((n) => `<b>${Math.round(n.cm)} cm</b> ${AP.esc(n.name)} (${AP.fmtNum(n.ele)} m)`).join(' · ') + '</small>'; }).catch(() => {});
    }
    const [E, N] = AP.toLV95(ll[0], ll[1]);
    const coordTxt = `${ll[1].toFixed(5)}, ${ll[0].toFixed(5)} · LV95 ${AP.fmtNum(E)} / ${AP.fmtNum(N)}`;
    const cBtn = AP.$('#plCoords', el);
    cBtn.innerHTML = `${AP.ic('copy', 13)}<span>${coordTxt}</span>`;
    cBtn.onclick = () => { navigator.clipboard?.writeText?.(coordTxt).then(() => AP.toast('Koordinaten kopiert')).catch(() => {}); };
    // Wenn genau an diesem Berg, Pass, Skigebiet oder Ausflugsziel (<= 1.1 km) eine Live-Webcam steht: direkt einblenden (keine Stadt-Listen!)
    if (sight || ski || p.fromCam || p.type === 'hut' || p.type === 'mountain_peak' || (+p.ele >= 1200)) {
      AP.webcams?.nearby?.(ll, 1.1, 1).then((cams) => {
        const b = AP.$('#plDirectCam', el);
        if (!b || !live() || !cams.length) return;
        b.innerHTML = `<div class="card tight" style="margin:0 0 10px">${AP.webcams.rowHtml(cams[0])}</div>`;
        AP.webcams.loadThumbs(b);
      }).catch(() => {});
    }
    // Fotos & Strassenansicht sofort parallel starten (nicht erst auf Gemeinde-Abfrage warten)
    AP.street?.fillStrip(AP.$('#plHero', el), ll, (sight?.name || name || 'Fotos hier').replace(/\s*360°.*$/, '').trim(), { hero: true, names: [sight?.name || name || ''] });
    P.street(ll).then((s) => { const b = AP.$('#plStreet', el); if (b && live()) b.innerHTML = P.streetHtml(s, ll); });
    // Aktionen
    AP.$$('[data-act]', el).forEach((b) => (b.onclick = async () => {
      const a = b.dataset.act;
      if (a === 'report') return AP.reports.openCreate(ll);
      if (a === 'route') AP.plan.start({ to: ll, toName: name });
      if (a === 'orbit') { AP.panel.set('peek'); AP.map.orbit(ll); }
      if (a === 'ai') AP.ai.open(`Welche Touren rund um ${name || 'diesen Ort'} passen am besten?`, { place: { ll, name, ele: p.ele || null } });
      if (a === 'share') {
        AP.share(name || 'Ort', `#place=${ll[0].toFixed(5)},${ll[1].toFixed(5)}${name ? ',' + encodeURIComponent(name) : ''}`);
      }
      if (a === 'oev') {
        const near = await P.stations(ll, 8).catch(() => null); if (!near) return live() && AP.toast(AP.offTxt('Haltestellen'));
        const st = near.find((s) => s.id === sight?.st?.[0]) || P.bestStop(near) || near[0];
        if (!live()) return;
        if (st) AP.app.go('station', { id: st.id, name: st.name, ll: st.ll, kind: st.icon ? iconKind(st.icon) : undefined, connect: true });
        else AP.toast('Keine Haltestelle gefunden');
      }
    }));
    P.trip(AP.$('#plTrip', el), ll, name, live, sight);
    fillTours(el, '#plTours', ll, name || 'diesem Punkt', live);
    const stops = () => P.stations(ll, 8).then((ss) => {
      const b = AP.$('#plStops', el); if (!b || !live()) return;
      const near = ss.filter((s) => s.d < 6000).slice(0, 2);
      b.innerHTML = near.length ? `<div class="label">Nächste Haltestellen</div><div class="card tight">${near.map(P.stationRow).join('')}</div>` : '';
      bindCommon(b, ll);
    }).catch(() => { if (live()) AP.failed(AP.$('#plStops', el), 'Haltestellen', stops, '<div class="label">Nächste Haltestellen</div>'); });
    stops();
    // Höhe, Gemeinde
    const [h, com] = await Promise.all([Number.isFinite(+p.ele) && +p.ele > 0 ? +p.ele : P.height(ll), P.commune(ll)]);
    if (!live()) return;
    if (!name) { name = com ? `Bei ${com.replace(/ [A-Z]{2}$/, '')}` : 'Ausgewählter Punkt'; AP.$('#plName', el).textContent = name; el.dataset.name = name; }
    AP.$('#plSub', el).textContent = [typ, ski ? (ski[5] ? `${AP.fmtNum(ski[4])}–${AP.fmtNum(ski[5])} m ü. M.` : `bei ${AP.fmtNum(ski[4])} m ü. M.`) : h ? AP.fmtNum(h) + ' m ü. M.' : '', com].filter(Boolean).join(' · ');
    // Wetter
    const wx = () => AP.weather.forecast(ll, h).then((f) => {
      const box = AP.$('#plWx', el); if (!box || !live()) return;
      box.innerHTML = `<div id="plAt"></div><div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn sm ghost" data-wx>${AP.ic('cloud', 16)} Stunde für Stunde</button><button class="btn sm ghost" data-radar>${AP.ic('radar', 16)} Regenradar</button></div>`;
      AP.wxat.mount(AP.$('#plAt', box), f, h, { short: true });
      const rb = AP.$('[data-radar]', box); if (rb) rb.onclick = () => AP.app.go('radar');
      bindCommon(el, ll);
    }).catch(() => { if (live()) AP.failed(AP.$('#plWx', el), 'Wetter', wx); });
    wx();
    // Für Hütten: echte Fakten (Schlafplätze, Sektion, Zustieg) direkt aus Wikipedia nachladen
    if (p.type === 'hut' && name) {
      const own = AP.i18n.get(), lang = own !== 'de' ? own : ll[0] < 7.2 && ll[1] < 47 ? 'fr' : ll[1] < 46.45 && ll[0] > 8.4 && ll[0] < 9.3 ? 'it' : 'de';
      const wu = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'search', gsrsearch: name + ' Hütte Schweiz', gsrlimit: '2', prop: 'extracts', exintro: '1', explaintext: '1', exsentences: '4' });
      AP.fetchJSON(wu, { ttl: 864e5, timeout: 5500 }).then((d) => {
        const wb = AP.$('#plHutWiki', el);
        if (!wb || !live()) return;
        // nur ein Artikel, der wirklich diese Hütte beschreibt (nicht der nächstbeste Treffer)
        const core = name.replace(/\b(SAC|CAS|CAAI|Hütte|Cabane|Capanna|Berggasthaus|Biwak|Refuge|Rifugio)\b/gi, '').trim() || name;
        const txt = (d?.query?.pages || []).filter((x) => AP.search.score(core, x.title || '') >= 0.6 || AP.search.score(x.title || '', name) >= 0.6).sort((a, b) => (a.index || 9) - (b.index || 9))[0]?.extract?.trim();
        if (txt) { wb.textContent = `${txt} (Wikipedia)`; wb.hidden = false; }
      }).catch(() => {}); // nur eine Zugabe, der Hinweis und der Link stehen schon da
    }
    bindCommon(el, ll);
  };

  // ---------- Haltestelle: Abfahrten ----------
  P.station = async (el, p) => {
    P.setPin(null);
    const myTok = (P.stTok = (P.stTok || 0) + 1);
    const live = () => AP.app.view === 'station' && P.stTok === myTok && el.isConnected;
    if (p.ll) AP.map.flyTo(p.ll, Math.max(AP.map.gl.getZoom(), 15));
    let origin = AP.home();
    // Man steht schon hier (Startort = diese Haltestelle): dann nach dem Abfahrtsort fragen
    if (origin && p.ll && origin.ll && AP.dist(origin.ll, p.ll) < 700) origin = null;
    const sameHome = !origin && !!AP.home();
    const kind = p.kind || AP.map.stopKind?.(p.id) || AP.map.guessStop?.(p.name) || 'train';
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
        <button class="back" data-back style="margin:0">${AP.ic('back', 18)} Zurück</button>
        <button type="button" class="chip sm" id="plZoom">${AP.ic('pin', 14)} Auf Karte zeigen</button>
      </div>
      <div class="row" style="gap:12px;align-items:center">${AP.map.oevSvg(kind, 40)}<div><h1 style="margin:0">${AP.esc(p.name)}</h1><p class="sub" style="margin:2px 0 0">Haltestelle</p></div></div>
      <div class="actions actions-5" style="margin-top:12px">
        <button data-act="to">${AP.ic('train')}<span>Hierhin</span></button>
        <button data-act="from">${AP.ic('swap')}<span>Von hier</span></button>
        <button data-act="plan">${AP.ic('pen')}<span>Route planen</span></button>
        <button data-act="place">${AP.ic('info')}<span>Zum Ort</span></button>
        <a href="https://www.sbb.ch/de?von=${encodeURIComponent(p.name)}" target="_blank" rel="noopener">${AP.ic('external')}<span>SBB</span></a>
      </div>
      <div id="stConn"></div>
      <div class="label">Nächste Abfahrten</div>
      <div class="card" id="stBoard"><div class="skeleton sk-line"></div><div class="skeleton sk-line"></div><div class="skeleton sk-line"></div></div>
      <div id="stTours"></div>`;
    if (p.ll) fillTours(el, '#stTours', p.ll, p.name, live);
    AP.$('[data-back]', el).onclick = () => AP.back();
    const pz = AP.$('#plZoom', el);
    if (pz) pz.onclick = () => { AP.haptic(6); P.setPin(ll); if (!AP.wide()) AP.panel.set('peek'); AP.map.flyTo(ll, 13.8, { duration: 750 }); };
    const showConn = async (from, to, title) => {
      const box = AP.$('#stConn', el);
      if (!box) return;
      box.innerHTML = `<div class="label">${AP.esc(title)}</div><div class="card"><div class="skeleton sk-line"></div></div>`;
      try {
        from = from.id ? from : (await AP.transit.originStop(from)) || from;
        const cs = await AP.transit.connections(from.id || from.name, to.id || to.name, { limit: 4 });
        if (!live()) return;
        box.innerHTML = `<div class="label">${AP.esc(title)}</div><div class="card">${cs.map(AP.transit.connHtml).join('') || '<p class="muted">Keine Verbindung gefunden.</p>'}<a class="btn sm ghost" style="margin-top:8px" href="${AP.transit.sbbLink(from, to)}" target="_blank" rel="noopener">${AP.ic('external', 16)} Im SBB-Fahrplan öffnen</a></div>`;
      } catch { if (live()) AP.failed(box, 'Fahrplan', () => showConn(from, to, title), `<div class="label">${AP.esc(title)}</div>`); }
    };
    AP.$('[data-act="to"]', el).onclick = () => origin ? showConn(origin, p, `Von ${origin.name} hierhin`) : sameHome ? AP.search.pick('Von wo?', (r) => showConn(r, p, `Von ${r.name} hierhin`), { stationsOnly: true }) : AP.discover.pickOrigin(() => { if (live() && AP.home()) AP.app.go('station', { ...p, connect: true }, { replace: true }); });
    AP.$('[data-act="from"]', el).onclick = () => AP.search.pick('Wohin?', (r) => showConn(p, r, `Nach ${r.name}`), { stationsOnly: true });
    AP.$('[data-act="plan"]', el).onclick = () => AP.plan.start(p.ll ? { from: p.ll, fromName: p.name } : {});
    AP.$('[data-act="place"]', el).onclick = () => AP.app.go('place', { ll: p.ll, name: p.name, type: 'poi' });
    if (p.connect && origin) showConn(origin, p, `Von ${origin.name} hierhin`);
    const inMin = (dep, delay) => { const m = Math.round((new Date(dep) - Date.now()) / 60000) + (+delay || 0); return m < 0 ? '' : m === 0 ? 'jetzt' : m < 60 ? `in ${m} min` : ''; };
    const board = async (again) => { try {
      const d = await AP.fetchJSON(`${TP}/stationboard?id=${encodeURIComponent(p.id)}&limit=16`, { ttl: 45e3, timeout: 15000 });
      if (!live()) return;
      const list = (d.stationboard || []).filter((j) => !j.stop?.departure || new Date(j.stop.departure).getTime() + (+j.stop.delay || 0) * 60000 > Date.now() - 60000);
      AP.$('#stBoard', el).innerHTML = list.length ? list.map((j) => {
        const dep = j.stop?.departure, delay = j.stop?.delay;
        const cat = (j.category || '').toUpperCase();
        const kind = AP.transit.kind(cat);
        const line = (j.category || '') + (j.number && !/^\d{4,}$/.test(j.number) ? ' ' + j.number : '');
        return `<div class="dep"><span class="num dep-t">${AP.fmtTime(dep)}${delay ? `<small class="late">+${delay}</small>` : ''}</span><span class="line-badge ${kind}">${AP.esc(line.trim() || '?')}</span><span class="grow dep-to"><span class="dep-nm">${AP.esc(j.to || '')}</span><small class="dep-in">${inMin(dep, delay)}</small></span>${j.stop?.platform ? `<span class="muted num">Gl. ${AP.esc(j.stop.platform)}</span>` : ''}</div>`;
      }).join('') : `<p class="muted" style="margin:0">Keine Abfahrten in nächster Zeit.</p>`;
    } catch { const sb = AP.$('#stBoard', el); if (sb && live() && !again) { AP.failed(sb, 'Abfahrten', board); } } };
    await board();
    // Tafel aktuell halten, solange die Haltestelle offen ist
    clearInterval(P._stTm);
    P._stTm = setInterval(() => { if (!live()) return clearInterval(P._stTm); if (!document.hidden) board(true); }, 60e3);
  };
  AP.on('view', (v) => { if (v !== 'place') P.setPin(null); });
})();
