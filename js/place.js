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
  const CAT = { aussicht: 'Aussicht', wasser: 'Wasserfall', schlucht: 'Schlucht', see: 'See', kultur: 'Kultur', dorf: 'Dorf', natur: 'Natur' };
  P.CAT = CAT;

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
    const b = `${ll[0] - 0.001},${ll[1] - 0.001},${ll[0] + 0.001},${ll[1] + 0.001}`;
    try {
      const d = await AP.fetchJSON(`${API3}/api/MapServer/identify?geometryType=esriGeometryPoint&geometry=${ll[0]},${ll[1]}&imageDisplay=100,100,96&mapExtent=${b}&tolerance=0&layers=all:ch.swisstopo.swissboundaries3d-gemeinde-flaeche.fill&sr=4326&returnGeometry=false&limit=1`, { ttl: 864e5, timeout: 8000 });
      const r = (d.results || []).find((x) => x.attributes?.is_current_jahr) || d.results?.[0];
      return r ? `${r.attributes.gemname} ${r.attributes.kanton || ''}`.trim() : null;
    } catch { return null; }
  };
  P.stations = async (ll, n = 4) => {
    try {
      const d = await AP.fetchJSON(`${TP}/locations?x=${ll[1].toFixed(5)}&y=${ll[0].toFixed(5)}&type=station`, { ttl: 864e5, timeout: 10000 });
      return (d.stations || []).filter((s) => s.id && s.coordinate?.x).slice(0, n).map((s) => ({ id: s.id, name: s.name, icon: s.icon, ll: [s.coordinate.y, s.coordinate.x], d: AP.dist(ll, [s.coordinate.y, s.coordinate.x]) }));
    } catch { return []; }
  };
  // Strassenansicht: nächstes freies 360°/Strassenbild von Panoramax
  P.street = async (ll) => {
    for (const r of [0.0015, 0.005, 0.015]) {
      try {
        const d = await AP.fetchJSON(`https://api.panoramax.xyz/api/search?bbox=${ll[0] - r},${ll[1] - r * 0.7},${ll[0] + r},${ll[1] + r * 0.7}&limit=8`, { ttl: 36e5, timeout: 9000 });
        const f = (d.features || []).map((x) => ({ x, d: AP.dist(ll, x.geometry.coordinates) })).sort((a, b) => a.d - b.d)[0];
        if (f) return { id: f.x.id, thumb: f.x.assets?.thumb?.href, sd: f.x.assets?.sd?.href, d: f.d, date: f.x.properties?.datetime, ll: f.x.geometry.coordinates };
      } catch { return null; }
    }
    return null;
  };
  const gmaps = (ll) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll[1].toFixed(6)},${ll[0].toFixed(6)}`;
  const gearth = (ll, ele) => `https://earth.google.com/web/@${ll[1].toFixed(5)},${ll[0].toFixed(5)},${(ele || 1000)}a,2500d,35y,0h,65t,0r`;
  P.streetHtml = (s, ll) => `
    <div class="card street">
      ${s?.thumb ? `<a class="street-img" href="https://api.panoramax.xyz/#focus=pic&pic=${encodeURIComponent(s.id)}" target="_blank" rel="noopener" onclick="if(window.AP&&AP.street){event.preventDefault();AP.street.openId('${AP.esc(String(s.id).replace(/[^a-zA-Z0-9-]/g, ''))}')}"><img src="${AP.esc(s.thumb)}" alt="" loading="lazy" onerror="this.parentNode.style.display='none'"><span>${AP.ic('camera', 15)} Panoramax · ${Math.round(s.d)} m entfernt${s.date ? ' · ' + new Date(s.date).getFullYear() : ''}</span></a>` : `<p class="muted" style="margin:0 0 8px">Hier gibt es noch kein freies Strassenbild.</p>`}
      <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
        <a class="btn sm ghost" href="${gmaps(ll)}" target="_blank" rel="noopener">${AP.ic('external', 16)} Google Street View</a>
        <a class="btn sm ghost" href="${gearth(ll)}" target="_blank" rel="noopener">${AP.ic('globe', 16)} Google Earth</a>
      </div>
    </div>`;

  // Kurzes Wetter für einen Ort: jetzt + 3 Tage
  P.wxHtml = async (ll, ele) => {
    const q = new URLSearchParams({ latitude: ll[1].toFixed(3), longitude: ll[0].toFixed(3), current: 'temperature_2m,weather_code,wind_gusts_10m,snow_depth', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', timezone: 'Europe/Zurich', forecast_days: 4, models: 'meteoswiss_icon_seamless' });
    if (Number.isFinite(ele)) q.set('elevation', ele);
    let d;
    try { d = await AP.fetchJSON(`https://api.open-meteo.com/v1/forecast?${q}`, { ttl: 20 * 60e3 }); }
    catch { q.delete('models'); d = await AP.fetchJSON(`https://api.open-meteo.com/v1/forecast?${q}`, { ttl: 20 * 60e3 }); }
    const c = d.current, dd = d.daily;
    if (c?.temperature_2m == null) throw new Error('kein Wetter');
    return `<button class="card wx-mini" data-wx>
      <div class="wx-now">${AP.wxIcon(c.weather_code, 'wxi lg')}<div><b class="num">${Math.round(c.temperature_2m)}°</b><small>${AP.esc(AP.wxText(c.weather_code))}${c.wind_gusts_10m >= 40 ? ` · Böen ${Math.round(c.wind_gusts_10m)} km/h` : ''}${c.snow_depth > 0.02 ? ` · Schnee ca. ${Math.round(c.snow_depth * 100)} cm (Modell)` : ''}</small></div></div>
      <div class="wx-days">${dd.time.slice(0, 4).map((t, i) => `<div><small>${i ? AP.fmtDay(t).split(',')[0] : 'Heute'}</small>${AP.wxIcon(dd.weather_code[i])}<span class="num">${Math.round(dd.temperature_2m_max[i])}° <i>${Math.round(dd.temperature_2m_min[i])}°</i></span></div>`).join('')}</div>
    </button>`;
  };

  P.stationRow = (s) => `<button class="list-item" data-st="${AP.esc(s.id)}" data-name="${AP.esc(s.name)}" data-ll="${s.ll.join(',')}">
      <div class="li-ic oev">${AP.map.oevSvg(iconKind(s.icon), 26)}</div>
      <div class="grow"><b>${AP.esc(s.name)}</b><small>${s.d < 1000 ? Math.round(s.d / 10) * 10 + ' m' : (s.d / 1000).toFixed(1) + ' km'} Luftlinie${s.d < 1200 ? ` · ca. ${Math.max(1, Math.round(s.d / 75))} min zu Fuss` : ''}</small></div>${AP.ic('next', 18)}</button>`;
  const iconKind = P.iconKind = (icon) => ({ train: 'train', bus: 'bus', tram: 'tram', ship: 'boat', cableway: 'cable', funicular: 'funi' }[icon] || 'bus');

  function bindCommon(el, ll) {
    AP.$$('[data-st]', el).forEach((b) => (b.onclick = () => AP.app.go('station', { id: b.dataset.st, name: b.dataset.name, ll: b.dataset.ll.split(',').map(Number) })));
    AP.$$('[data-tour]', el).forEach((b) => (b.onclick = () => AP.tour.open(b.dataset.tour)));
    AP.$$('[data-sight]', el).forEach((b) => (b.onclick = () => AP.app.go('place', { sight: b.dataset.sight })));
    AP.$$('[data-wx]', el).forEach((b) => (b.onclick = () => AP.app.go('weather', { ll, name: el.dataset.name })));
  }

  // ---------- Ortsansicht ----------
  P.render = async (el, p) => {
    const myTok = (P.tok = (P.tok || 0) + 1);
    const live = () => AP.app.view === 'place' && P.tok === myTok;
    await AP.data.ready;
    const sight = p.sight ? AP.data.sightById.get(p.sight) : null;
    const ski = p.type === 'ski' ? (AP.map.skiList || []).find((r) => r[0] === p.name) : null;
    const ll = sight ? sight.ll : p.ll;
    if (!ll) return AP.app.go('map');
    P.setPin(ll);
    const zoomTo = sight ? 13.5 : Math.max(AP.map.gl.getZoom(), 12.5);
    if (!p.noFly) AP.map.flyTo(ll, zoomTo);
    let name = sight?.name || p.name || '';
    const typ = sight ? (CAT[sight.cat] || 'Sehenswert') : p.type === 'hut' ? ['Hütte (bewartet)', 'Biwak', 'Gasthaus'][p.typ] || 'Hütte' : (CLS[p.cls] || TYPE[p.type] || '');
    el.dataset.name = name;
    el.innerHTML = `
      <button class="back" data-back>${AP.ic('back', 18)} Zurück</button>
      <div class="place-head">
        <h1 id="plName">${AP.esc(name || 'Ausgewählter Punkt')}</h1>
        <p class="sub" id="plSub">${AP.esc(typ)}${sight ? ' · ' + AP.esc(sight.region) : ''}</p>
      </div>
      <div id="plHero"></div>
      <div class="actions">
        <button data-act="route">${AP.ic('route')}<span>Route hierhin</span></button>
        <button data-act="oev">${AP.ic('train')}<span>ÖV hierhin</span></button>
        <button data-act="orbit">${AP.ic('globe')}<span>3D-Rundflug</span></button>
        <button data-act="share">${AP.ic('share')}<span>Teilen</span></button>
      </div>
      ${sight ? `<div class="card"><p style="margin:0;line-height:1.55">${AP.esc(sight.desc)}</p>${sight.season !== 'alle' ? `<div class="tags" style="margin-top:8px"><span class="tag ${sight.season === 'sommer' ? 'green' : 'blue'}">${sight.season === 'sommer' ? 'vor allem Sommer' : 'Winter'}</span></div>` : ''}</div>` : ''}
      ${ski ? `<div class="card ski-card"><div class="row" style="gap:12px"><div class="li-ic" style="background:#E0F2FE;color:#0369A1">${AP.ic('ski')}</div><div class="grow"><b>${ski[5] ? `${AP.fmtNum(ski[4])} bis ${AP.fmtNum(ski[5])} m ü. M.` : `Skigebiet auf ca. ${AP.fmtNum(ski[4])} m ü. M.`}</b><small class="muted" style="display:block">${ski[6] ? ski[6] + ' km Pisten · ' : ''}${AP.esc(ski[1])} · Bahn ab ${AP.esc(ski[7])}</small></div></div>
        <div class="row" style="gap:8px;margin-top:10px">${AP.extA(ski[8], `${AP.ic('external', 16)} Pisten und Lifte`, 'btn sm grow')}<button class="btn sm grow" id="plSnow">${AP.ic('snow', 16)} Schnee auf Karte</button></div><div id="plSnowNear" style="margin-top:8px"></div></div>` : ''}
      <div id="plWx"><div class="skeleton sk-card" style="height:96px"></div></div>
      <div class="label">ÖV in der Nähe</div><div class="card" id="plOev"><div class="skeleton sk-line"></div></div>
      <div class="label">Strassenansicht</div><div id="plStreet"><div class="skeleton sk-card" style="height:120px"></div></div>
      <div id="plTours"></div><div id="plSights"></div><div id="plHuts"></div><div id="plCams"></div>
      <p class="muted coords" id="plCoords"></p>`;
    AP.$('[data-back]', el).onclick = () => AP.back();
    if (ski) {
      AP.$('#plSnow', el).onclick = () => { AP.panel.set('peek'); if (!AP.snow.on) AP.snow.toggle(true); AP.map.flyTo(ll, 10.5); };
      AP.snow?.near(ll, 3, 25).then((ns) => { const b = AP.$('#plSnowNear', el); if (b && ns.length) b.innerHTML = '<small class="muted">Schnee gemessen: ' + ns.map((n) => `<b>${Math.round(n.cm)} cm</b> ${AP.esc(n.name)} (${AP.fmtNum(n.ele)} m)`).join(' · ') + '</small>'; }).catch(() => {});
    }
    const [E, N] = AP.toLV95(ll[0], ll[1]);
    AP.$('#plCoords', el).innerHTML = `${ll[1].toFixed(5)}, ${ll[0].toFixed(5)} · LV95 ${AP.fmtNum(E)} / ${AP.fmtNum(N)}`;
    // Aktionen
    AP.$$('[data-act]', el).forEach((b) => (b.onclick = async () => {
      const a = b.dataset.act;
      if (a === 'route') AP.plan.start({ to: ll, toName: name });
      if (a === 'orbit') { AP.panel.set('peek'); AP.map.orbit(ll); }
      if (a === 'share') {
        AP.share(name || 'Ort', `#place=${ll[0].toFixed(5)},${ll[1].toFixed(5)}${name ? ',' + encodeURIComponent(name) : ''}`);
      }
      if (a === 'oev') {
        const st = (await P.stations(ll, 1))[0];
        if (st) AP.app.go('station', { id: st.id, name: st.name, ll: st.ll, connect: true });
        else AP.toast('Keine Haltestelle gefunden');
      }
    }));
    // Höhe, Gemeinde
    const [h, com] = await Promise.all([Number.isFinite(+p.ele) && +p.ele > 0 ? +p.ele : P.height(ll), P.commune(ll)]);
    if (!live()) return;
    if (!name) { name = com ? `Bei ${com.replace(/ [A-Z]{2}$/, '')}` : 'Ausgewählter Punkt'; AP.$('#plName', el).textContent = name; el.dataset.name = name; }
    AP.$('#plSub', el).textContent = [typ, ski ? (ski[5] ? `${AP.fmtNum(ski[4])}–${AP.fmtNum(ski[5])} m ü. M.` : `bei ${AP.fmtNum(ski[4])} m ü. M.`) : h ? AP.fmtNum(h) + ' m ü. M.' : '', com].filter(Boolean).join(' · ');
    // Wetter
    AP.weather.forecast(ll, h).then((f) => {
      const box = AP.$('#plWx', el); if (!box || !live()) return;
      box.innerHTML = '<div id="plAt"></div><button class="btn sm ghost" data-wx style="margin-top:8px">' + AP.ic('cloud', 16) + ' Mehr Wetter</button>';
      AP.wxat.mount(AP.$('#plAt', box), f, h);
      bindCommon(el, ll);
    }).catch(() => { if (live() && AP.$('#plWx', el)) AP.$('#plWx', el).innerHTML = `<div class="card muted">Wetter gerade nicht verfügbar. Später nochmals öffnen.</div>`; });
    // ÖV
    P.stations(ll).then((st) => { if (!live() || !AP.$('#plOev', el)) return; AP.$('#plOev', el).innerHTML = st.length ? st.map(P.stationRow).join('') : `<p class="muted" style="margin:0">Keine Haltestelle in der Nähe gefunden.</p>`; bindCommon(el, ll); });
    // Strassenansicht
    AP.street?.fillStrip(AP.$('#plHero', el), ll, '', { hero: true });
    P.street(ll).then((s) => { const b = AP.$('#plStreet', el); if (b) b.innerHTML = P.streetHtml(s, ll); });
    // Touren, die hier vorbeiführen oder starten
    const winter = AP.settings.season === 'winter';
    const tours = AP.data.tours.filter((t) => t.winter === winter).map((t) => ({ t, d: Math.min(...t.g.map((c) => AP.dist(ll, c))) })).filter((o) => o.d < 2500).sort((a, b) => (b.t.loop - a.t.loop) || a.d - b.d).slice(0, 5);
    if (tours.length) AP.$('#plTours', el).innerHTML = `<div class="label">Touren hier</div><div class="card">${tours.map(({ t }) => AP.discover.rowHtml(t)).join('')}</div>`;
    const sights = AP.data.near(ll, 15000, AP.data.sights).filter((o) => o.x !== sight).slice(0, 4);
    if (sights.length) AP.$('#plSights', el).innerHTML = `<div class="label">Sehenswert in der Nähe</div><div class="card">${sights.map((o) => `<button class="list-item" data-sight="${o.x.id}"><div class="li-ic sight">${AP.ic('star')}</div><div class="grow"><b>${AP.esc(o.x.name)}</b><small>${CAT[o.x.cat] || ''} · ${(o.d / 1000).toFixed(1)} km</small></div>${AP.ic('next', 18)}</button>`).join('')}</div>`;
    const huts = (AP.data.poi?.huts || []).map((x) => ({ x, d: AP.dist(ll, [x[2], x[1]]) })).filter((o) => o.d < 5000 && o.d > 30).sort((a, b) => a.d - b.d).slice(0, 3);
    if (huts.length) AP.$('#plHuts', el).innerHTML = `<div class="label">Hütten und Beizli</div><div class="card">${huts.map((o) => `<div class="list-item"><div class="li-ic" style="background:#FFEDD5;color:#C2410C">${AP.ic('hut')}</div><div class="grow"><b>${AP.esc(o.x[0])}</b><small>${o.x[3] ? AP.fmtNum(o.x[3]) + ' m · ' : ''}${(o.d / 1000).toFixed(1)} km Luftlinie</small></div>${AP.safeUrl(o.x[5]) ? `<a href="${AP.esc(AP.safeUrl(o.x[5]))}" target="_blank" rel="noopener noreferrer" class="btn sm ghost" aria-label="Webseite von ${AP.esc(o.x[0])}">${AP.ic('external', 16)}</a>` : ''}</div>`).join('')}</div>`;
    AP.webcams.nearby(ll, 20).then((cams) => { if (cams.length && AP.app.view === 'place') AP.$('#plCams', el).innerHTML = `<div class="label">Webcams</div><div class="card">${cams.map(AP.webcams.rowHtml).join('')}</div>`; });
    bindCommon(el, ll);
  };

  // ---------- Haltestelle: Abfahrten ----------
  P.station = async (el, p) => {
    P.setPin(null);
    if (p.ll) AP.map.flyTo(p.ll, Math.max(AP.map.gl.getZoom(), 15));
    const origin = AP.settings.origin;
    el.innerHTML = `
      <button class="back" data-back>${AP.ic('back', 18)} Zurück</button>
      <div class="row" style="gap:12px;align-items:center">${AP.map.oevSvg(p.kind || 'train', 40)}<div><h1 style="margin:0">${AP.esc(p.name)}</h1><p class="sub" style="margin:2px 0 0">Haltestelle</p></div></div>
      <div class="actions" style="margin-top:12px">
        <button data-act="to">${AP.ic('train')}<span>Verbindung hierhin</span></button>
        <button data-act="from">${AP.ic('route')}<span>Von hier nach …</span></button>
        <button data-act="place">${AP.ic('info')}<span>Infos zum Ort</span></button>
        <a href="https://www.sbb.ch/de?von=${encodeURIComponent(p.name)}" target="_blank" rel="noopener">${AP.ic('external')}<span>SBB</span></a>
      </div>
      <div id="stConn"></div>
      <div class="label">Nächste Abfahrten</div>
      <div class="card" id="stBoard"><div class="skeleton sk-line"></div><div class="skeleton sk-line"></div><div class="skeleton sk-line"></div></div>`;
    AP.$('[data-back]', el).onclick = () => AP.back();
    const showConn = async (from, to, title) => {
      const box = AP.$('#stConn', el);
      box.innerHTML = `<div class="label">${AP.esc(title)}</div><div class="card"><div class="skeleton sk-line"></div></div>`;
      try {
        const cs = await AP.transit.connections(from, to, { limit: 4 });
        box.innerHTML = `<div class="label">${AP.esc(title)}</div><div class="card">${cs.map(AP.transit.connHtml).join('') || '<p class="muted">Keine Verbindung gefunden.</p>'}<a class="btn sm ghost" style="margin-top:8px" href="${AP.transit.sbbLink(from, to)}" target="_blank" rel="noopener">${AP.ic('external', 16)} Im SBB-Fahrplan öffnen</a></div>`;
      } catch { box.innerHTML = `<div class="card muted">Fahrplan gerade nicht erreichbar.</div>`; }
    };
    AP.$('[data-act="to"]', el).onclick = () => origin ? showConn(origin.name, p.name, `Von ${origin.name} hierhin`) : AP.discover.pickOrigin(() => AP.app.go('station', p, { replace: true }));
    AP.$('[data-act="from"]', el).onclick = () => AP.search.pick('Wohin?', (r) => showConn(p.name, r.name, `Nach ${r.name}`), { stationsOnly: true });
    AP.$('[data-act="place"]', el).onclick = () => AP.app.go('place', { ll: p.ll, name: p.name, type: 'poi' });
    if (p.connect && origin) showConn(origin.name, p.name, `Von ${origin.name} hierhin`);
    try {
      const d = await AP.fetchJSON(`${TP}/stationboard?id=${encodeURIComponent(p.id)}&limit=16`, { ttl: 60e3, timeout: 15000 });
      const list = d.stationboard || [];
      AP.$('#stBoard', el).innerHTML = list.length ? list.map((j) => {
        const dep = j.stop?.departure, delay = j.stop?.delay;
        const cat = (j.category || '').toUpperCase();
        const kind = AP.transit.kind(cat);
        const line = (j.category || '') + (j.number && !/^\d{4,}$/.test(j.number) ? ' ' + j.number : '');
        return `<div class="dep"><span class="num dep-t">${AP.fmtTime(dep)}${delay ? `<small class="late">+${delay}</small>` : ''}</span><span class="line-badge ${kind}">${AP.esc(line.trim() || '?')}</span><span class="grow dep-to">${AP.esc(j.to || '')}</span>${j.stop?.platform ? `<span class="muted num">Gl. ${AP.esc(j.stop.platform)}</span>` : ''}</div>`;
      }).join('') : `<p class="muted" style="margin:0">Keine Abfahrten in nächster Zeit.</p>`;
    } catch { AP.$('#stBoard', el).innerHTML = `<p class="muted" style="margin:0">Abfahrten gerade nicht erreichbar.</p>`; }
  };
  AP.on('view', (v) => { if (v !== 'place') P.setPin(null); });
})();
