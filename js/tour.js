/* Tour-Detail: 1 Strecke, 2 Anreise und Rückreise, 3 Wetter und Sicherheit, dann Packliste */
(function () {
  'use strict';
  const AP = window.AP;
  const T = (AP.tour = { cur: null });
  const API = 'https://api3.geo.admin.ch/rest/services';
  const LAYER = { w: 'ch.astra.wanderland', ww: 'ch.astra.winterwanderwege', sn: 'ch.astra.schneeschuhwanderwege', sk: 'ch.swisstopo-karto.skitouren', sx: 'ch.swisstopo-karto.schneeschuhrouten', gw: 'ch.swisstopo.geologie-geowege' };
  const linesOf = (g) => g.type === 'GeometryCollection' ? g.geometries.flatMap(linesOf) : g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : [];

  // Lückenlose Linie aus Teilstücken
  function chain(parts) {
    parts = parts.filter((p) => p.length >= 2).sort((a, b) => b.length - a.length);
    if (!parts.length) return [];
    let line = parts.shift().slice();
    const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
    while (parts.length) {
      let best = null;
      parts.forEach((p, i) => {
        [[false, true], [true, true], [false, false], [true, false]].forEach(([rev, atEnd]) => {
          const q = rev ? p.slice().reverse() : p;
          const d = d2(atEnd ? line[line.length - 1] : line[0], atEnd ? q[0] : q[q.length - 1]);
          if (!best || d < best.d) best = { d, i, rev, atEnd };
        });
      });
      const p = parts.splice(best.i, 1)[0];
      const q = best.rev ? p.slice().reverse() : p;
      if (best.d > 0.0016) continue; // > ca. 3 km Lücke: Stück auslassen
      line = best.atEnd ? line.concat(q) : q.concat(line);
    }
    return line;
  }
  // Hin-und-zurück-SAC-Touren enden im Katalog am Gipfel: Rückweg auf derselben Route anhängen
  T.withReturn = (t, c) => (t.retour && c?.length > 1 && AP.dist(c[0], c[c.length - 1]) > 300 ? c.concat(c.slice(0, -1).reverse()) : c);
  T.geometry = async (t) => T.withReturn(t, await geomRaw(t));
  async function geomRaw(t) {
    if (t.own) return t.coords || t.g;
    // Offline gespeichert oder kein Netz: sofort die gespeicherte Linie (kein Warten bei schwachem Empfang)
    const pk0 = await AP.offline?.tourPack(t.key).catch(() => null);
    if (pk0?.coords?.length > 1) return pk0.coords;
    if (!LAYER[t.l]) return AP.data.fine(t);
    if (navigator.onLine === false) return AP.data.fine(t);
    try {
      const d = await AP.fetchJSON(`${API}/api/MapServer/${LAYER[t.l]}/${encodeURIComponent(t.id)}?geometryFormat=geojson&sr=4326&lang=de`, { ttl: 864e5 });
      const g = d.feature.geometry;
      const parts = linesOf(g);
      let line = chain(parts.map((p) => p.map((c) => [c[0], c[1]])));
      // Richtung wie im Katalog (Start A)
      if (line.length && AP.dist(line[0], t.s) > AP.dist(line[line.length - 1], t.s)) line.reverse();
      return line.length > 1 ? line : AP.data.fine(t);
    } catch {
      // ohne Netz: genaue Linie aus dem Offline-Paket
      return AP.data.fine(t);
    }
  }
  T.profile = async (coords) => {
    const step = Math.max(1, Math.ceil(coords.length / 900));
    const lv = coords.filter((_, i) => i % step === 0 || i === coords.length - 1).map((c) => AP.toLV95(c[0], c[1]));
    // geo.admin.ch nimmt POST nur als JSON an (Formular mit charset gibt 415)
    const body = JSON.stringify({ type: 'LineString', coordinates: lv.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]) });
    const d = await AP.fetchJSON(`${API}/profile.json?sr=2056&nb_points=220&distinct_points=true`, { ttl: 864e5, init: { method: 'POST', body, headers: { 'Content-Type': 'application/json' } } });
    return T.smooth(d.map((p) => ({ d: p.dist, h: p.alts.COMB ?? p.alts.DTM25, ll: AP.fromLV95(p.easting, p.northing) })).filter((p) => Number.isFinite(p.h)));
  };
  // Einzelne Ausreisser im Höhenmodell (Brücken, Felskanten) sanft glätten: nur Punkte, die stark vom Median der Nachbarn abweichen
  T.smooth = (prof) => {
    if (prof.length < 5) return prof;
    const h = prof.map((p) => p.h);
    return prof.map((p, i) => {
      const w = h.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b), m = w[w.length >> 1];
      return Math.abs(p.h - m) > 25 ? { ...p, h: m } : p;
    });
  };
  // Höhe an jedem Punkt der Linie: aus dem Profil entlang der kumulierten Distanz
  T.elevations = (coords, prof) => {
    if (!prof?.length || !coords?.length) return null;
    const cum = AP.data.cum(coords), L = cum[cum.length - 1] || 1, P0 = prof[prof.length - 1].d || 1;
    let k = 0;
    return cum.map((c) => {
      const d = (c / L) * P0;
      while (k < prof.length - 2 && prof[k + 1].d < d) k++;
      const a = prof[k], b = prof[Math.min(k + 1, prof.length - 1)], u = b.d > a.d ? Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d))) : 0;
      return a.h + (b.h - a.h) * u;
    });
  };
  // Linie vereinfachen (Douglas-Peucker in LV95, Toleranz in m)
  T.simplify = (lv, tol) => {
    if (lv.length < 3) return lv;
    const keep = new Uint8Array(lv.length); keep[0] = keep[lv.length - 1] = 1;
    const st = [[0, lv.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = 0, mi = -1;
      const [x1, y1] = lv[a], [x2, y2] = lv[b], dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
      for (let i = a + 1; i < b; i++) { const t = Math.max(0, Math.min(1, ((lv[i][0] - x1) * dx + (lv[i][1] - y1) * dy) / L2)); const d = Math.hypot(lv[i][0] - x1 - t * dx, lv[i][1] - y1 - t * dy); if (d > md) { md = d; mi = i; } }
      if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return lv.filter((_, i) => keep[i]);
  };
  // Ebene entlang einer Linie abfragen: in Stücke geteilt, damit keine Adresse zu lang wird (max. ca. 4000 Zeichen)
  T.identifyLine = async (coords, layer, tol = 8) => {
    let lv = T.simplify(coords.map((c) => AP.toLV95(c[0], c[1])), 12);
    const parts = [];
    for (let i = 0; i < lv.length - 1; i += 70) parts.push(lv.slice(i, i + 71));
    const seen = new Set(), out = [];
    for (let i = 0; i < parts.length; i += 4) {
      const rs = await Promise.all(parts.slice(i, i + 4).map((path) => {
        const xs = path.map((p) => p[0]), ys = path.map((p) => p[1]);
        const ext = [Math.min(...xs) - 500, Math.min(...ys) - 500, Math.max(...xs) + 500, Math.max(...ys) + 500];
        const q = new URLSearchParams({ geometryType: 'esriGeometryPolyline', geometry: JSON.stringify({ paths: [path], spatialReference: { wkid: 2056 } }), imageDisplay: '1000,1000,96', mapExtent: ext.join(','), tolerance: String(tol), sr: '2056', returnGeometry: 'false', lang: 'de', layers: 'all:' + layer });
        return AP.fetchJSON(`${API}/api/MapServer/identify?${q}`, { ttl: 30 * 60e3, timeout: 12000 }).then((d) => d.results || []).catch(() => []);
      }));
      for (const r of rs.flat()) { const k = r.featureId ?? r.id ?? JSON.stringify(r.attributes || r.properties); if (!seen.has(k)) { seen.add(k); out.push(r.attributes || r.properties || {}); } }
    }
    return out;
  };
  T.closures = (coords) => T.identifyLine(coords, 'ch.astra.wanderland-sperrungen_umleitungen');
  // Wildruhezonen (BAFU) entlang der Route
  T.wildlife = async (coords) => (await T.identifyLine(coords, 'ch.bafu.wrz-wildruhezonen_portal', 4)).filter((a) => a.wrz_name);

  // Haltestellen an Start und Ziel (falls im Katalog keine nahe genug war: live suchen)
  T.stops = async (t) => {
    if (!t.ss) t.ss = await AP.transit.nearest(t.s).then((x) => x && { ...x, d: Math.round(AP.dist(t.s, x.ll)) }).catch(() => null);
    if (t.retour || ((t.loop || t.back) && t.ss)) t.es = t.ss;
    if (!t.es) t.es = t.loop || t.back ? t.ss : await AP.transit.nearest(t.e).then((x) => x && { ...x, d: Math.round(AP.dist(t.e, x.ll)) }).catch(() => null);
    return t;
  };
  T.url = (t) => {
    if (t.url) return t.url;
    if (t.l !== 'w') return null;
    const [nr, seg] = String(t.id).split('.');
    return seg && Number(seg) > 0 ? `https://schweizmobil.ch/de/wanderland/route-${nr}/etappe-${Number(seg)}` : `https://schweizmobil.ch/de/wanderland/route-${nr}`;
  };

  // ---------- Höhenprofil (Canvas, mit Fingerspur auf der Karte) ----------
  let hoverMarker = null;
  T.drawProfile = (c, p) => drawProfile(c, p);
  function drawProfile(canvas, prof) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const W = canvas.clientWidth, H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
    const hs = prof.map((p) => p.h), mn = Math.min(...hs), mx = Math.max(...hs), r = Math.max(80, mx - mn);
    const L = 38, B = 18, total = prof[prof.length - 1].d || 1;
    const x = (d) => L + (d / total) * (W - L - 6), y = (h) => 8 + (1 - (h - mn) / r) * (H - B - 12);
    const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#1F8A55';
    const draw = (hi) => {
      ctx.clearRect(0, 0, W, H);
      ctx.font = '600 10.5px system-ui'; ctx.fillStyle = '#7A8781'; ctx.strokeStyle = '#E3E8E5'; ctx.lineWidth = 1;
      [mn, mn + r / 2, mn + r].forEach((h) => { ctx.beginPath(); ctx.moveTo(L, y(h)); ctx.lineTo(W, y(h)); ctx.stroke(); ctx.fillText(AP.fmtNum(h), 0, y(h) + 3); });
      const km = total / 1000, stepKm = km > 16 ? 5 : km > 6 ? 2 : 1;
      for (let k = 0; k <= km; k += stepKm) { const lab = k + ' km', tw = ctx.measureText(lab).width; ctx.fillText(lab, Math.min(W - tw - 1, x(k * 1000) - (k ? 10 : 0)), H - 3); }
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, accent + '55'); g.addColorStop(1, accent + '08');
      ctx.beginPath(); ctx.moveTo(x(0), H - B); prof.forEach((p) => ctx.lineTo(x(p.d), y(p.h))); ctx.lineTo(x(total), H - B); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
      ctx.beginPath(); prof.forEach((p, i) => (i ? ctx.lineTo(x(p.d), y(p.h)) : ctx.moveTo(x(p.d), y(p.h)))); ctx.strokeStyle = accent; ctx.lineWidth = 2.2; ctx.stroke();
      if (hi) {
        ctx.strokeStyle = '#10201A'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x(hi.d), 4); ctx.lineTo(x(hi.d), H - B); ctx.stroke();
        ctx.fillStyle = '#10201A'; ctx.beginPath(); ctx.arc(x(hi.d), y(hi.h), 4.5, 0, 7); ctx.fill();
        const txt = `${(hi.d / 1000).toFixed(1)} km · ${AP.fmtNum(hi.h)} m`; ctx.font = '700 12px system-ui';
        const tw = ctx.measureText(txt).width; const tx = Math.min(W - tw - 8, Math.max(L, x(hi.d) - tw / 2));
        ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.fillRect(tx - 4, 0, tw + 8, 17); ctx.fillStyle = '#10201A'; ctx.fillText(txt, tx, 13);
      }
    };
    draw(null);
    const pick = (cx) => {
      const rect = canvas.getBoundingClientRect(); const d = ((cx - rect.left - L) / (W - L - 6)) * total;
      let best = prof[0]; for (const p of prof) if (Math.abs(p.d - d) < Math.abs(best.d - d)) best = p;
      return best;
    };
    const show = (cx) => {
      const p = pick(cx); draw(p);
      if (!hoverMarker) { const el = document.createElement('div'); el.className = 'mk me'; el.style.background = '#10201A'; hoverMarker = AP.map.addHtmlMarker(el, p.ll); }
      else hoverMarker.setLngLat(p.ll);
    };
    const hide = () => { draw(null); hoverMarker?.remove(); hoverMarker = null; };
    canvas.onpointermove = (e) => show(e.clientX);
    canvas.onpointerdown = (e) => show(e.clientX);
    canvas.onpointerleave = hide;
    canvas.onpointerup = (e) => { if (e.pointerType !== 'mouse') setTimeout(hide, 1600); };
  }

  // ---------- Ansicht ----------
  T.open = (key, opts = {}) => {
    const t = AP.data.get(key);
    if (!t) return;
    T.cur = { t, coords: t.g, prof: null };
    AP.app.go('tour', { key }, { keepTab: true });
  };

  T.render = async (el, { key }) => {
    const t = AP.data.get(key);
    if (!t) { el.innerHTML = '<p>Tour nicht gefunden.</p>'; return; }
    T.cur = { t, coords: t.g };
    const o = AP.settings.origin;
    const date = AP.isoDate(AP.discover.date());
    const winter = t.winter;
    const url = T.url(t);
    el.innerHTML = `
      <button class="back" id="tBack">${AP.ic('back', 18)} Zurück</button>
      <h1>${AP.esc(t.name)}</h1>
      <p class="sub">${AP.esc(t.fromTo)}</p>
      <div id="tHero"></div>
      <div class="stats num">
        <div class="stat"><b>${AP.fmtMin(AP.data.time(t))}</b><small>Gehzeit${AP.settings.tempo !== 1 ? (AP.settings.tempo < 1 ? ' (zügig)' : ' (gemütlich)') : ''}</small></div>
        <div class="stat"><b>${t.km.toFixed(1)}</b><small>km</small></div>
        <div class="stat"><b>${AP.fmtNum(t.up)}</b><small>m Aufstieg</small></div>
        <div class="stat"><b>${AP.fmtNum(t.dn)}</b><small>m Abstieg</small></div>
      </div>
      <div class="card"><canvas class="profile" id="tProfile"></canvas>
        <div class="row muted" style="justify-content:space-between;margin-top:6px"><span>Tiefster Punkt ${AP.fmtNum(t.mn)} m</span><span>Höchster Punkt ${AP.fmtNum(t.max)} m</span></div></div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
        <span class="tag ${t.effort <= 1 ? 'green' : t.effort === 2 ? '' : 'orange'}">Kondition ${t.effortText}</span>
        ${t.loop ? '<span class="tag">Rundweg</span>' : t.back ? '<span class="tag">Hin und zurück</span>' : '<span class="tag">Von A nach B</span>'}

        ${t.tech ? `<span class="tag ${AP.data.techLevel(t) >= 3 ? 'red' : AP.data.techLevel(t) === 2 ? 'orange' : ''}">${AP.esc(AP.data.techText(t))}</span>` : ''}
      </div>
      ${t.src ? `<p class="muted" style="margin:6px 2px 0;font-size:12.5px">Quelle: ${t.src}${t.scope ? ' · ' + t.scope + 'e Route' : ''}</p>` : ''}
      ${AP.data.offSeason(t, AP.discover.date()) ? `<div class="notice danger" style="margin-top:10px">${AP.ic('snow')}<span><b>Sommerweg in der Winterzeit.</b> Oberhalb von etwa 1'000 m oft verschneit oder vereist, Bergwege können gesperrt oder lawinengefährdet sein, Bergbahnen teils ausser Betrieb. Besser einen signalisierten Winterwanderweg wählen (Schneeflocke oben im Entdecken).</span></div>` : ''}
      ${!winter && (t.max || 0) >= 2400 && !AP.data.offSeason(t, AP.discover.date()) ? `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span>Hoch gelegen (bis ${AP.fmtNum(t.max)} m): teils Bergwege mit weiss-rot-weisser Markierung. Trittsicherheit nötig, Schnee bis in den Frühsommer möglich.</span></div>` : ''}
      ${t.l === 'gw' && t.desc ? `<p class="muted" style="margin-top:10px">${AP.esc(t.desc)}</p>` : ''}
      ${t.sac ? `<div class="notice info" style="margin-top:10px">${AP.ic('clock')}<span>Aufstieg laut SAC: <b>${AP.fmtMin(t.ta)}</b>${t.ele ? ` bis ${AP.esc(t.name)} (${AP.fmtNum(t.ele)} m)` : ''}. ${t.back ? (t.kind === 'skitour' ? 'Die Abfahrt ist grob geschätzt.' : 'Der Rückweg ist grob geschätzt.') : ''}${t.retour ? ' <b>Auf- und Abstieg auf derselben Route:</b> Profil, GPX und Fortschritt unterwegs enthalten den Rückweg ins Tal.' : ''} Details im SAC-Tourenportal.</span></div>` : ''}
      ${t.l === 'kl' ? `<div class="notice info" style="margin-top:10px">${AP.ic('fire')}<span><b>Beliebter Klassiker.</b> ${AP.esc(t.desc || '')} ${/SchweizMobil/.test(t.src) ? 'Weg nach SchweizMobil.' : `Weg auf markierten Wanderwegen berechnet (OpenStreetMap), bis ${AP.esc(t.tech)}${t.tech === 'T3' ? ' (anspruchsvoller Bergweg)' : t.tech === 'T2' ? ' (Bergweg)' : ' (Wanderweg)'}.`} Wegweiser vor Ort folgen.</span></div>` : ''}
      ${t.kind === 'skitour' ? `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span><b>Skitour abseits gesicherter Pisten.</b> Nur mit Lawinenkenntnissen, LVS, Schaufel und Sonde, am besten mit Bergführer. Lawinenbulletin unbedingt prüfen.</span></div>` : ''}
      ${t.kind === 'snowshoe' && t.sac ? `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span><b>Schneeschuhroute laut SAC, nicht signalisiert und nicht gesichert.</b> Lawinenbulletin prüfen, LVS, Schaufel und Sonde mitnehmen und damit umgehen können.</span></div>` : ''}
      ${t.own ? `<div class="notice info" style="margin-top:10px">${AP.ic('route')}<span>Eigene Route. Wege, Markierung und Schwierigkeit bitte auf der Karte prüfen.</span></div>` : ''}
      <div id="tClosures"></div>
      <div id="tWrz"></div>
      <div class="row" style="gap:8px;margin-top:12px">
        <button class="btn grow" id="tShowMap">${AP.ic('map', 18)} Karte</button>
        <button class="btn grow" id="t3d">3D</button>
        <button class="btn grow" id="tGpx">${AP.ic('down', 18)} GPX</button>
        ${AP.extA(url, `${AP.ic('external', 18)} Info`, 'btn grow')}
      </div>
      <div class="row" style="gap:8px;margin-top:8px">
        <button class="btn grow" id="tShare">${AP.ic('share', 18)} Teilen</button>
        <button class="btn grow ${AP.mytour.isFav(t.key) ? 'on' : ''}" id="tFav" aria-pressed="${AP.mytour.isFav(t.key)}">${AP.ic('heart', 18)} <span>${AP.mytour.isFav(t.key) ? 'Gemerkt' : 'Merken'}</span></button>
        <button class="btn grow" id="tOff">${AP.ic('down', 18)} <span>Offline</span></button>
      </div>
      <div id="tOffBox"></div>

      <h3>${AP.ic('route')} Anreise</h3>
      <div id="tTravel">${o ? '<div class="skeleton" style="height:150px"></div>' : `<div class="card"><p class="muted">Wähle einen Startort, dann zeige ich dir die schnellste Verbindung.</p><button class="btn" id="tPickOrigin">${AP.ic('home', 18)} Startort wählen</button></div>`}</div>

      <h3>${AP.ic('sun')} Wetter · ${AP.esc(AP.fmtDay(AP.discover.date()))}</h3>
      <div id="tWx"><div class="skeleton" style="height:180px"></div></div>
      ${winter ? `<div class="chips" id="tLayers" style="margin-top:10px"><button class="chip ${AP.map.overlays.slope ? 'on' : ''}" data-ov="slope" aria-pressed="${!!AP.map.overlays.slope}">${AP.ic('alert', 16)} Steile Hänge über 30°</button><button class="chip ${AP.map.overlays.wrz === true ? 'on' : ''}" data-ov="wrz" aria-pressed="${AP.map.overlays.wrz === true}">${AP.ic('shield', 16)} Wildruhezonen</button></div>` : ''}
      ${winter ? `<div id="tAva" style="margin-top:10px"><div class="skeleton" style="height:90px"></div></div>` : ''}
      <div id="tHuts"></div>
      <div id="tCams"></div>
      <div id="tStreet"></div>
      ${t.own ? `<div class="row" style="gap:8px;margin-top:14px">${t.gpx ? `<button class="btn grow" id="tRen">${AP.ic('edit', 18)} Umbenennen</button>` : `<button class="btn grow" id="tEdit">${AP.ic('route', 18)} Route bearbeiten</button>`}<button class="btn ghost grow" id="tDel">${AP.ic('trash', 18)} Löschen</button></div>` : ''}

      <div class="sticky-cta"><button class="btn primary block" id="tChoose">${AP.ic('check', 18)} Diese Tour machen</button></div>`;

    AP.$('#tBack', el).onclick = () => AP.back();
    const ed = AP.$('#tEdit', el); if (ed) ed.onclick = () => AP.plan.edit(t);
    const ren = AP.$('#tRen', el); if (ren) ren.onclick = () => T.rename(t);
    const del = AP.$('#tDel', el); if (del) del.onclick = () => { AP.store.set('own', AP.store.get('own', []).filter((x) => x.key !== t.key)); AP.toast('Route gelöscht'); AP.app.go('mytour'); };
    { const g = T.cur.coords || t.g || [], mid = g[Math.floor(g.length / 2)]; AP.street?.fillStrip(AP.$('#tHero', el), [t.s, mid, g[g.length - 1]].filter(Boolean), 'Fotos von unterwegs', { hero: true }); }
    AP.place.street(t.s).then((sv) => { const b = AP.$('#tStreet', el); if (b && sv?.thumb) b.innerHTML = `<h3>${AP.ic('camera')} So sieht es am Start aus</h3>` + AP.place.streetHtml(sv, t.s); });
    AP.$('#tShowMap', el).onclick = () => { AP.panel.set('peek'); setTimeout(() => AP.map.fit(T.cur.coords), 350); };
    AP.$('#t3d', el).onclick = () => { AP.panel.set('peek'); if (!AP.map.is3d) { AP.map.set3d(true); AP.$('#btn3d').classList.add('on'); } setTimeout(() => AP.map.fit(T.cur.coords, { pitch: 62, bearing: -20, duration: 1600 }), 350); };
    AP.$('#tGpx', el).onclick = () => T.gpx(t, T.cur.coords, T.cur.prof);
    AP.$('#tShare', el).onclick = () => AP.share(t.name + (AP.discover.state.day ? ' am ' + AP.fmtDay(AP.discover.date()) : ''), '#tour=' + encodeURIComponent(t.key) + (AP.discover.state.day ? '&d=' + date : ''));
    AP.$('#tFav', el).onclick = (e) => { const on = AP.mytour.toggleFav(t.key); const b = e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.querySelector('span').textContent = on ? 'Gemerkt' : 'Merken'; AP.toast(on ? 'In der Merkliste unter «Meine»' : 'Aus der Merkliste entfernt'); };
    AP.$('#tOff', el).onclick = () => AP.offline.saveTour(t, AP.$('#tOffBox', el));
    AP.offline.tourState(t).then((s) => { const b = AP.$('#tOff span', el); if (b && s) b.textContent = 'Offline gespeichert'; });
    AP.$('#tChoose', el).onclick = () => {
      const v = T.cur.wx?.verdict;
      if (v?.level !== 'r') return AP.mytour.choose(t, date);
      AP.modal(`<h2 style="margin:0 0 8px">Wirklich diese Tour?</h2><div class="notice danger">${AP.ic('alert')}<span><b>Wetter: eher verschieben.</b> ${AP.esc(v.reasons.join(' · '))}</span></div>
        <div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Abbrechen</button><button class="btn primary grow" id="tChooseYes">Trotzdem wählen</button></div>`, (c, close) => { AP.$('#tChooseYes', c).onclick = () => { close(); AP.mytour.choose(t, date); }; });
    };
    AP.$$('#tLayers [data-ov]', el).forEach((c) => (c.onclick = () => {
      const k = c.dataset.ov, on = !(k === 'wrz' ? AP.map.overlays.wrz === true : AP.map.overlays[k]);
      AP.map.overlays[k] = on; AP.store.set('overlays4', AP.map.overlays); AP.map.applyOverlays();
      c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on));
      if (on) { AP.panel.set('peek'); AP.map.fit(T.cur.coords); AP.toast(k === 'slope' ? 'Steile Hänge eingeblendet (Legende unter Karte > Ebenen)' : 'Wildruhezonen eingeblendet'); }
    }));
    const po = AP.$('#tPickOrigin', el); if (po) po.onclick = () => AP.discover.pickOrigin(() => T.render(el, { key }));

    // Karte sofort mit Übersichtslinie, dann genaue Linie
    AP.map.showTours([]);
    AP.map.showRoute(t.g, t);
    AP.map.fit(t.g);
    const coords = await T.geometry(t);
    if (AP.app.view !== 'tour' || T.cur.t !== t) return;
    T.cur.coords = coords;
    AP.map.showRoute(coords, t);
    AP.map.fit(coords);

    // Höhenprofil
    const cv = AP.$('#tProfile', el);
    const fallback = t.p.map((h, i) => ({ d: (i / (t.p.length - 1)) * t.km * 1000, h, ll: t.g[Math.round((i / (t.p.length - 1)) * (t.g.length - 1))] }));
    drawProfile(cv, fallback);
    const pkP = await AP.offline?.tourPack(t.key).catch(() => null);
    if (pkP?.prof?.length > 2 && T.cur.t === t) { T.cur.prof = pkP.prof; drawProfile(cv, pkP.prof); }
    (pkP?.prof?.length > 2 || navigator.onLine === false ? Promise.reject(new Error('offline')) : T.profile(coords)).then((prof) => { if (prof.length > 2) t.hpFine = prof.reduce((a, b) => (b.h > a.h ? b : a), prof[0]).ll; if (prof.length > 2 && T.cur.t === t) { T.cur.prof = prof; drawProfile(cv, prof); } }).catch(async () => {
      // offline: gespeichertes Profil aus dem Offline-Paket
      if (pkP?.prof?.length > 2 || T.cur.t !== t) return;
      const pk = await AP.offline.tourPack(t.key).catch(() => null);
      if (pk?.prof?.length > 2 && T.cur.t === t) { T.cur.prof = pk.prof; drawProfile(cv, pk.prof); }
    });

    // Sperrungen (offizielle Meldungen SchweizMobil)
    T.closures(coords).then((list) => {
      const box = AP.$('#tClosures', el); if (!box || !list.length) return;
      // Mehrere Meldungen in einer Karte zusammenfassen (nicht drei grosse Warnungen untereinander)
      const closed = list.some((c) => c.sperrungen_type === 'closure');
      box.innerHTML = `<div class="notice ${closed ? 'danger' : 'warn'}" style="margin-top:10px">${AP.ic('alert')}<span><b>${list.length > 1 ? `${list.length} Meldungen auf dieser Strecke` : AP.esc(list[0].sperrungen_type_de || 'Hinweis')}</b>
        ${list.slice(0, 5).map((c) => `<br>• ${AP.esc(c.title_de || '')}${c.reason_de ? `: ${AP.esc(c.reason_de)}` : ''}${c.duration_de ? ` (${AP.esc(c.duration_de)})` : ''}`).join('')}</span></div>`;
    }).catch(() => {});
    // Wildruhezonen: im Winter bei Winterwanderung, Schneeschuh- und Skitouren
    if (winter) T.wildlife(coords).then((list) => {
      const box = AP.$('#tWrz', el); if (!box || !list.length) return;
      const strict = list.filter((a) => /rechtsverbindlich/i.test(a.schutzs_de || ''));
      box.innerHTML = `<div class="notice ${strict.length ? 'danger' : 'warn'}" style="margin-top:10px">${AP.ic('shield')}<span><b>Die Route führt durch ${list.length > 1 ? list.length + ' Wildruhezonen' : 'eine Wildruhezone'}.</b>
        ${list.slice(0, 4).map((a) => `<br>• ${AP.esc(String(a.wrz_name).replace(/\s*\(Nr\.[^)]*\)/, ''))} (${AP.esc(a.schutzs_de || '')}${a.schutzzeit ? ', ' + AP.esc(a.schutzzeit) : ''})${a.best_de && !/^andere bestimmung$/i.test(String(a.best_de).trim()) ? ': ' + AP.esc(a.best_de) : ''}`).join('')}
        <br>Nur die erlaubten Wege benutzen. Ebene «Wildruhezonen» unter Karte zeigt die Grenzen.</span></div>`;
    }).catch(() => {});

    // Anreise und Rückreise
    let arrive = null;
    weather(el, t, date, null);
    if (o) chooseTravel(el, t, o, date);

    if (winter) AP.avalanche.along(t, { minEle: t.mn, maxEle: t.max, date }).catch(async (e) => { const pk = await AP.offline?.tourPack(t.key).catch(() => null); if (pk?.ava) return { ...pk.ava, offline: true }; throw e; }).then((res) => { const b = AP.$('#tAva', el); if (b) { b.innerHTML = AP.avalanche.cardHtml(res); AP.avalanche.bindCard?.(b, res); T.avaHint(el, t, res); } }).catch(() => { const b = AP.$('#tAva', el); if (b) b.innerHTML = `<div class="notice danger">${AP.ic('alert')}<span><b>Lawinenbulletin gerade nicht erreichbar.</b> Ohne aktuelles Bulletin keine Tour abseits gesicherter Wege planen. <a href="https://whiterisk.ch" target="_blank" rel="noopener noreferrer">Bulletin auf whiterisk.ch öffnen</a></span></div>`; });

    // Hütten und Webcams
    const huts = AP.data.hutsNear(coords.filter((_, i) => i % Math.max(1, Math.ceil(coords.length / 300)) === 0), 350);
    if (huts.length) AP.$('#tHuts', el).innerHTML = `<h3>${AP.ic('hut')} Einkehren unterwegs</h3><div class="card">${huts.map((h) => `<div class="list-item"><div class="li-ic" style="background:#FFF1E6;color:#C2410C">${AP.ic('hut')}</div><div class="grow"><b>${AP.esc(h.name)}</b><small>${h.ele ? AP.fmtNum(h.ele) + ' m · ' : ''}${h.type === 1 ? 'Biwak, unbewartet' : 'Hütte / Berggasthaus'} · Öffnungszeiten prüfen</small></div>${AP.safeUrl(h.web) ? `<a href="${AP.esc(AP.safeUrl(h.web))}" target="_blank" rel="noopener noreferrer" aria-label="Webseite von ${AP.esc(h.name)}">${AP.ic('external', 18)}</a>` : ''}</div>`).join('')}</div>`;
    AP.webcams.nearby(AP.discover.highPoint(t), 20).then((cams) => {
      if (cams.length && AP.$('#tCams', el)) AP.$('#tCams', el).innerHTML = `<h3>${AP.ic('camera')} Live-Webcams in der Nähe</h3><div class="card">${cams.map(AP.webcams.rowHtml).join('')}</div>`;
    });
  };

  // Anreise erst wählen: ÖV oder Auto (merkt sich die letzte Wahl)
  function chooseTravel(el, t, o, date) {
    const box = AP.$('#tTravel', el);
    const mode = AP.tour._picked || (['oev', 'auto'].includes(AP.discover.mode?.()) ? AP.discover.mode() : AP.store.get('travelMode', null));
    const seg = `<div class="seg" id="tMode" style="margin-bottom:10px"><button data-v="oev" class="${mode === 'oev' ? 'on' : ''}">${AP.ic('train', 16)} ÖV</button><button data-v="auto" class="${mode === 'auto' ? 'on' : ''}">${AP.ic('car', 16)} Auto</button></div>`;
    const bindSeg = () => AP.$$('#tMode button', box).forEach((b) => (b.onclick = () => { AP.tour._picked = b.dataset.v; AP.store.set('travelMode', b.dataset.v); chooseTravel(el, t, o, date); }));
    if (!mode) { box.innerHTML = seg + `<p class="muted" style="margin:0">Wie kommst du hin? Wähle oben, dann zeige ich dir Verbindungen oder die Fahrt.</p>`; bindSeg(); return; }
    box.innerHTML = seg + '<div id="tTravelIn"><div class="skeleton" style="height:120px"></div></div>';
    bindSeg();
    const inner = AP.$('#tTravelIn', box);
    if (mode === 'auto') return car(inner, t, o);
    travel({ querySelector: () => inner }, t, o, date, inner).then((a) => { if (a?.arrive) weather(el, t, a.date || date, a); }).catch(() => {});
  }
  // Autofreie Ferienorte (Zufahrt nur mit Bahn oder Seilbahn)
  const CARFREE = [['Zermatt', 7.7491, 46.0207, 'Täsch'], ['Saas-Fee', 7.9273, 46.1083, 'Parkhaus am Dorfeingang'], ['Wengen', 7.9216, 46.6056, 'Lauterbrunnen'], ['Mürren', 7.8926, 46.559, 'Stechelberg oder Lauterbrunnen'], ['Gimmelwald', 7.8906, 46.5465, 'Stechelberg'], ['Rigi', 8.4851, 47.0567, 'Vitznau, Weggis oder Goldau'], ['Rigi Kaltbad', 8.4643, 47.0441, 'Weggis oder Vitznau'], ['Stoos', 8.6633, 46.9774, 'Schwyz-Schlattli oder Morschach'], ['Braunwald', 8.9998, 46.9406, 'Linthal'], ['Bettmeralp', 8.0626, 46.3909, 'Betten Talstation'], ['Riederalp', 8.0257, 46.3813, 'Mörel'], ['Fiescheralp', 8.1105, 46.4115, 'Fiesch'], ['Belalp', 7.9708, 46.3717, 'Blatten bei Naters'], ['Bettmeralp', 8.0626, 46.3909, 'Betten']];
  T.carFree = (ll) => CARFREE.find(([, x, y]) => AP.dist(ll, [x, y]) < 2500) || null;
  async function car(box, t, o) {
    const km = AP.discover.kmTo(o, t), min = AP.discover.estCar(o, t);
    const [lon, lat] = t.s, gm = `https://www.google.com/maps/dir/?api=1&origin=${o.ll[1]},${o.ll[0]}&destination=${lat},${lon}&travelmode=driving`;
    const park = `https://www.google.com/maps/search/Parkplatz/@${lat},${lon},15z`;
    const ab = !t.loop && !t.back && t.e && AP.dist(t.s, t.e) > 800;
    const cf = T.carFree(t.s);
    box.innerHTML = `${cf ? `<div class="notice warn" style="margin-bottom:8px">${AP.ic('alert')}<span><b>Autofreier Ort (${AP.esc(cf[0])})</b> – Parkplatz bei der Talstation nutzen: ${AP.esc(cf[3])}. Weiter mit Bahn oder Seilbahn.</span></div>` : ''}<div class="card">
        <div class="row" style="gap:10px">${AP.ic('car', 22)}<div class="grow"><b>Ca. ${AP.fmtMin(min)} Fahrt</b><div class="muted">${Math.round(km)} km Luftlinie ab ${AP.esc(o.name)}, geschätzt</div></div></div>
        <div class="row" style="gap:8px;margin-top:10px"><a class="btn sm grow" href="${gm}" target="_blank" rel="noopener">${AP.ic('route', 16)} Navigation</a><a class="btn sm grow" href="${park}" target="_blank" rel="noopener">${AP.ic('pin', 16)} Parkplatz suchen</a></div>
        ${ab ? `<p class="muted" style="margin:8px 0 0">Die Tour endet nicht beim Start. Zurück zum Auto am besten mit dem ÖV${t.es && t.ss ? ` von ${AP.esc(t.es.name)} nach ${AP.esc(t.ss.name)}` : ''}.</p>` : ''}
      </div>`;
  }
  async function travel(el, t, o, date, boxIn) {
    const box = boxIn || AP.$('#tTravel', el);
    await T.stops(t);
    if (!t.ss || !t.es) { box.innerHTML = `<div class="card muted">Keine ÖV-Haltestelle in der Nähe gefunden. Anreise bitte auf sbb.ch planen.</div>`; return { date }; }
    const dc = AP.discover.state;
    const now = new Date();
    let time = AP.discover.depTime() || (dc.day === 0 && now.getHours() >= 7 ? AP.fmtTime(now) : '07:30');
    if (dc.day === 0 && +time.slice(0, 2) < now.getHours()) time = AP.fmtTime(now);
    let lateToday = false;
    if (dc.day === 0 && AP.discover.tooLate(t, 60)) {
      lateToday = true;
      const tm = new Date(); tm.setDate(tm.getDate() + 1);
      date = AP.isoDate(tm); time = '07:30';
    }
    const outC = await AP.transit.connections(o.id || o.name, t.ss.id, { date, time, limit: 4 }).catch(() => []);
    const first = outC[0];
    const arrive = first ? new Date(first.arr) : null;
    // Ende der Wanderung: Ankunft + Gehzeit + 20 % Pausen
    const endT = arrive ? new Date(arrive.getTime() + AP.data.time(t) * 1.2 * 60e3) : null;
    let back = [];
    if (endT) back = await AP.transit.connections(t.es.id, o.id || o.name, { date: AP.isoDate(endT), time: AP.fmtTime(endT), limit: 3 }).catch(() => []);
    box.innerHTML = `
      ${lateToday ? `<div class="notice warn" style="margin-bottom:10px">${AP.ic('clock')}<span>Für heute ist diese Tour zu lang, du kämst erst im Dunkeln an. Hier die Verbindungen für <b>morgen früh</b>.</span></div>` : ''}
      <div class="card">
        <div class="row" style="justify-content:space-between"><b>Hin: ${AP.esc(o.name)} → ${AP.esc(t.ss.name)}</b></div>
        ${outC.length ? AP.transit.connHtml(outC[0]) + (outC.length > 1 ? `<details class="more-conn"><summary>Weitere Verbindungen</summary>${outC.slice(1, 4).map(AP.transit.connHtml).join('')}</details>` : '') : '<p class="muted">Keine Verbindung gefunden.</p>'}
        ${t.ss.d > 150 ? `<p class="muted" style="margin:6px 0 0">${AP.fmtNum(t.ss.d)} m von der Haltestelle bis zum Start.</p>` : ''}
        <a class="btn sm ghost" style="margin-top:8px" href="${AP.transit.sbbLink(o, t.ss, date, time)}" target="_blank" rel="noopener">${AP.ic('external', 16)} Billett bei SBB</a>
      </div>
      <div class="card">
        <b>Zurück: ${AP.esc(t.es.name)} → ${AP.esc(o.name)}</b>
        ${endT && endT.getHours() + endT.getMinutes() / 60 > AP.discover.sunsetHour(endT) ? `<div class="notice danger" style="margin-top:8px">${AP.ic('alert')}<span>Mit dieser Verbindung wärst du erst nach dem Eindunkeln am Ziel. Früher starten oder einen anderen Tag wählen.</span></div>` : ''}
        ${endT ? `<p class="muted" style="margin:4px 0 0">Mit ${AP.fmtMin(AP.data.time(t))} Gehzeit und Pausen bist du etwa um ${AP.fmtTime(endT)} am Ziel.</p>` : ''}
        ${back.length ? AP.transit.connHtml(back[0]) + (back.length > 1 ? `<details class="more-conn"><summary>Weitere Verbindungen</summary>${back.slice(1).map(AP.transit.connHtml).join('')}</details>` : '') : '<p class="muted">Rückreise erst sichtbar, wenn die Hinfahrt bekannt ist.</p>'}
      </div>
      ${first && back[0] ? `<div class="card row" style="gap:10px">${AP.ic('clock', 20)}<div class="grow"><b>Ganzer Ausflug: ${AP.fmtTime(first.dep)} bis ${AP.fmtTime(back[0].arr)}</b><div class="muted">ca. ${AP.fmtMin(Math.round((new Date(back[0].arr) - new Date(first.dep)) / 60000))} von Tür zu Tür, mit Anreise, Gehzeit und Pausen</div></div></div>` : ''}`;
    return { arrive, endT, date, lateToday };
  }

  async function weather(el, t, date, a) {
    const box = AP.$('#tWx', el);
    const hp = AP.discover.highPoint(t);
    let stale = null;
    try {
      const w = await AP.weather.hourly(hp, t.max, date).catch(async (e) => {
        // ohne Netz: letzter gespeicherter Stand aus dem Offline-Paket
        const pk = await AP.offline?.tourPack(t.key).catch(() => null);
        if (pk?.wx?.hours?.length) { stale = pk.wx; return pk.wx; }
        throw e;
      });
      let fromHr = a?.arrive ? a.arrive.getHours() : 9;
      if (fromHr > 14 || fromHr < 6) fromHr = 9;
      const toHr = Math.min(21, fromHr + Math.ceil((AP.data.time(t) * 1.2) / 60));
      const v = AP.weather.verdict(w.hours, fromHr, toHr);
      if (!v) throw new Error('kein Wetter');
      if (AP.data.offSeason(t, date)) { if (v.level === 'g') v.level = 'y'; v.reasons.unshift('Sommerweg im Winter: Schnee und Eis möglich'); }
      if (!t.winter && v.fl < (t.max || 0) - 200) { if (v.level === 'g') v.level = 'y'; v.reasons.push('Nullgradgrenze unter dem höchsten Punkt'); }
      const lvl = { g: ['Wetter gut', 'g'], y: ['Wetter: mit Vorsicht', 'y'], r: ['Wetter: eher verschieben', 'r'] }[v?.level || 'y'];
      const sunrise = w.sunrise ? new Date(w.sunrise).getHours() + new Date(w.sunrise).getMinutes() / 60 : 7;
      const sunsetH = w.sunset ? new Date(w.sunset).getHours() + new Date(w.sunset).getMinutes() / 60 : 18;
      const mid = w.hours.find((h) => h.hr === Math.round((fromHr + toHr) / 2)) || w.hours[12];
      const sunset = w.sunset ? new Date(w.sunset) : null;
      const latest = sunset ? new Date(sunset.getTime() - AP.data.time(t) * 1.2 * 60e3 - 30 * 60e3) : null;
      box.innerHTML = `
        <div class="card">
          <div class="wx-verdict">${AP.wxIcon(mid?.code)}<div class="grow"><div class="row" style="gap:8px"><span class="ampel ${lvl[1]}"></span><b>${lvl[0]}</b></div>
            <div class="muted">${AP.esc((v?.reasons || []).join(' · '))}</div></div></div>
          <div class="label">Stunden am höchsten Punkt (${AP.fmtNum(t.max)} m) <span class="muted" style="font-weight:500">· markiert: deine Zeit ${fromHr}–${toHr} Uhr · Wind = Böen in km/h</span></div>
          <div class="hours">${w.hours.filter((h) => h.hr >= 6 && h.hr <= 21).map((h) => `<div class="hour ${h.hr >= fromHr && h.hr <= toHr ? 'walk' : ''}"><span class="num">${h.hr} Uhr</span>${AP.wxIcon(h.code, h.hr + 0.5 < sunrise || h.hr + 0.5 > sunsetH ? 'wxi night' : 'wxi')}<b class="num">${Math.round(h.temp)}°</b><span class="num hr-pp">${AP.ic('drop', 12)}${Math.round(h.pp ?? 0)}%</span><span class="num muted hr-g">${AP.ic('wind', 12)}${Math.round(h.gust ?? 0)} km/h</span></div>`).join('')}</div>
          <div class="grid2" style="margin-top:12px">
            <div><div class="muted">Temperatur</div><b class="num">${Math.round(v.tmin)}° bis ${Math.round(v.tmax)}°</b></div>
            <div><div class="muted">Nullgradgrenze</div><b class="num">${v.fl < 9000 ? AP.fmtNum(Math.round(v.fl / 50) * 50) + ' m' : '–'}</b></div>
            <div><div class="muted">Sonnenuntergang</div><b class="num">${sunset ? AP.fmtTime(sunset) : '–'}</b></div>
            <div><div class="muted">Spätestens los</div><b class="num">${latest ? AP.fmtTime(latest) : '–'}</b></div>
          </div>
          ${w.uv >= 6 ? `<div class="notice warn" style="margin-top:10px">${AP.ic('sun')}<span>Hoher UV-Index (${Math.round(w.uv)}): Sonnenschutz und Hut mitnehmen.</span></div>` : ''}
          ${!t.winter && v.fl < (t.max || 0) + 200 ? `<div class="notice warn" style="margin-top:10px">${AP.ic('snow')}<span>${v.fl < (t.max || 0) - 200 ? 'Die Nullgradgrenze liegt unter dem höchsten Punkt: oben Frost, Schnee oder Eis wahrscheinlich.' : 'Die Nullgradgrenze liegt nahe am höchsten Punkt. Glatte Stellen oder Schnee möglich.'}</span></div>` : ''}
          ${t.winter && v.fl < 9000 && v.fl > (t.max || 0) + 300 ? `<div class="notice warn" style="margin-top:10px">${AP.ic('snow')}<span>Tauwetter bis über den höchsten Punkt (Nullgradgrenze ${AP.fmtNum(Math.round(v.fl / 50) * 50)} m): ${t.kind === 'winterhike' ? 'Schnee wird nass und rutschig, gute Schuhe nötig.' : 'Schnee wird nass und schwer. Im steilen Gelände Nass- und Gleitschneelawinen möglich.'}</span></div>` : ''}
          ${stale ? `<div class="notice warn" style="margin-top:10px">${AP.ic('info')}<span>Kein Netz: gespeicherter Stand vom ${new Date(stale.at).toLocaleDateString('de-CH')}, ${AP.fmtTime(stale.at)} Uhr${stale.date && stale.date !== AP.isoDate(new Date(stale.at)) ? ` (Vorhersage für den ${new Date(stale.date + 'T12:00').toLocaleDateString('de-CH')})` : ''}.</span></div>` : ''}
          <p class="muted" style="margin:10px 0 0">Prognose: MeteoSchweiz-Modell ICON-CH über Open-Meteo, für ${AP.fmtNum(t.max)} m Höhe gerechnet.</p>
        </div>`;
      T.cur.wx = { verdict: v, uv: w.uv, fl: v.fl };
    } catch {
      box.innerHTML = `<div class="card muted">Wetter gerade nicht verfügbar. Bitte vor dem Start auf MeteoSchweiz prüfen.</div>`;
    }
  }

  // Lawinenstufe gehört zur Gesamtbeurteilung: Wetter-Ampel nie grün, wenn abseits gesicherter Wege Stufe 3+ gilt
  T.avaHint = (el, t, res) => {
    const n = (res?.tr || (Number.isFinite(res?.maxEle) ? null : res?.r))?.n || 0;
    if (t.kind === 'skitour' || (t.kind === 'snowshoe' && t.sac)) AP.$$('#tAva p.muted', el).forEach((p) => { if (/Signalisierte Winterwander/.test(p.textContent)) p.textContent = 'Quelle: SLF-Lawinenbulletin. Diese Route ist nicht signalisiert und nicht gesichert: Gelände, Hänge und Exposition selbst beurteilen.'; });
    if (n < 2) return;
    const off = t.kind === 'skitour' || (t.kind === 'snowshoe' && t.sac);
    const apply = () => {
      const wx = AP.$('#tWx', el); const amp = wx && AP.$('.ampel', wx); if (!amp) return false;
      if (n >= 3 && off) {
        amp.className = 'ampel ' + (n >= 4 ? 'r' : 'y'); const lab = amp.nextElementSibling; if (lab) lab.textContent = n >= 4 ? 'Eher verschieben' : 'Nur mit Erfahrung';
        const why = AP.$('.wx-verdict .muted', wx); if (why) why.textContent = `Lawinengefahr Stufe ${n} in deinen Höhen · ` + why.textContent;
      }
      return true;
    };
    if (!apply()) setTimeout(apply, 2500);
    if (n >= 3 && off) AP.$('#tAva', el)?.insertAdjacentHTML('afterbegin', `<div class="notice danger" style="margin-bottom:8px">${AP.ic('alert')}<span><b>Lawinengefahr ${n >= 4 ? 'gross' : 'erheblich'} (Stufe ${n}).</b> Auch bei gutem Wetter: Diese Tour führt durch ungesichertes Gelände. Nur mit Lawinenausbildung und Notfallausrüstung, sonst verzichten.</span></div>`);
  };

  // GPX: alle Punkte der Linie, Höhe je Punkt aus dem Profil (entlang der kumulierten Distanz)
  T.gpxXml = (name, coords, eles, times) => {
    const pts = coords.map((c, i) => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${eles && Number.isFinite(eles[i]) ? `<ele>${eles[i].toFixed(1)}</ele>` : ''}${times?.[i] ? `<time>${new Date(times[i]).toISOString()}</time>` : ''}</trkpt>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="AlpenPfad Schweiz ${AP.VERSION}" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${AP.esc(name)}</name></metadata><trk><name>${AP.esc(name)}</name><trkseg>${pts.join('\n')}</trkseg></trk></gpx>`;
  };
  T.download = (name, xml) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xml], { type: 'application/gpx+xml' }));
    a.download = (String(name).replace(/[^\wäöüÄÖÜ -]/g, '').trim().replace(/\s+/g, '-') || 'Route') + '.gpx';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  // Importierte GPX-Spur: nur den Namen ändern (Neu-Berechnen mit BRouter würde die echte Spur ersetzen)
  T.rename = (t) => AP.modal(`<h2>Route umbenennen</h2><p class="sub">Die importierte GPS-Spur bleibt unverändert.</p>
    <input id="renQ" class="search" type="text" maxlength="80" style="width:100%;margin:6px 0 12px" value="${AP.esc(t.name)}" aria-label="Name der Route">
    <div class="row" style="gap:8px"><button class="btn ghost grow" data-close>Abbrechen</button><button class="btn primary grow" id="renOk">Speichern</button></div>`, (c, close) => {
      const q = AP.$('#renQ', c);
      const ok = () => {
        const name = q.value.trim().slice(0, 80);
        if (!name) return q.focus();
        const own = AP.store.get('own', []), o = own.find((x) => x.key === t.key);
        if (o) { o.name = name; AP.store.set('own', own); }
        t.name = name;
        const h = AP.$('#view h1'); if (h) h.textContent = name;
        close(); AP.toast('Name gespeichert');
      };
      AP.$('#renOk', c).onclick = ok;
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
      setTimeout(() => q.select(), 50);
    });
  T.gpx = async (t, coords, prof) => {
    coords = coords?.length ? coords : t.g;
    if (!prof || prof.length < 3) prof = await T.profile(coords).catch(() => null) || (await AP.offline.tourPack(t.key).catch(() => null))?.prof || null;
    T.download(t.name, T.gpxXml(t.name, coords, T.elevations(coords, prof)));
  };
})();
