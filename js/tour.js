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
  // Grobe Linie (Klassiker, Ersatzlinie) genau auf die Wanderwege legen: über BRouter (Profil Bergwandern) durch Punkte der Linie, 30 Tage gemerkt
  const encPl = (pts) => { let o = '', la = 0, lo = 0; const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 0x20) { o += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } o += String.fromCharCode(v + 63); }; for (const [x, y] of pts) { const a = Math.round(y * 1e5), b = Math.round(x * 1e5); e(a - la); e(b - lo); la = a; lo = b; } return o; };
  const maxSeg = (g) => { let m = 0; for (let i = 1; i < g.length; i++) m = Math.max(m, AP.dist(g[i - 1], g[i])); return m; };
  T.snapTrail = async (t, line) => {
    if (!line || line.length < 2 || navigator.onLine === false) return line;
    const k = 'trail1_' + t.key, c = AP.store.get(k, null);
    if (c && c.t > Date.now() - 30 * 864e5) return AP.data.dec(c.p, 5);
    const cum = AP.data.cum(line), L = cum[cum.length - 1];
    if (L < 200) return line;
    const n = Math.min(30, Math.max(2, Math.round(L / 550) + 1));
    // echte Punkte der Linie nehmen (liegen auf dem Weg), keine Zwischenwerte auf geraden Stücken
    const pts = []; let q = 0;
    for (let i = 0; i < n; i++) { const d = (i / (n - 1)) * L; while (q < cum.length - 1 && cum[q + 1] <= d) q++; const j = q < cum.length - 1 && cum[q + 1] - d < d - cum[q] ? q + 1 : q; if (!pts.length || pts[pts.length - 1] !== line[j]) pts.push(line[j]); }
    try {
      const u = `https://brouter.de/brouter?lonlats=${pts.map((p) => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join('|')}&profile=hiking-mountain&alternativeidx=0&format=geojson`;
      const d = await AP.fetchJSON(u, { ttl: 864e5, timeout: 25000 });
      const r = (d?.features?.[0]?.geometry?.coordinates || []).map((q) => [q[0], q[1]]);
      if (r.length < 2) return line;
      const cr = AP.data.cum(r), Lr = cr[cr.length - 1];
      // nur übernehmen, wenn die Wanderweg-Linie zur Tour passt (keine Umwege)
      if (Lr < L * 0.85 || Lr > L * 1.5) return line;
      try { AP.store.set(k, { t: Date.now(), p: encPl(r) }); } catch {}
      return r;
    } catch { return line; }
  };
  async function geomRaw(t) {
    if (t.own) return t.coords || t.g;
    // Offline gespeichert oder kein Netz: sofort die gespeicherte Linie (kein Warten bei schwachem Empfang)
    const pk0 = await AP.offline?.tourPack(t.key).catch(() => null);
    if (pk0?.coords?.length > 1) return pk0.coords;
    if (!LAYER[t.l]) { const f = await AP.data.fine(t); return maxSeg(f) > 120 ? T.snapTrail(t, f) : f; }
    if (navigator.onLine === false) return AP.data.fine(t);
    try {
      const d = await AP.fetchJSON(`${API}/api/MapServer/${LAYER[t.l]}/${encodeURIComponent(t.id)}?geometryFormat=geojson&sr=4326&lang=de`, { ttl: 864e5 });
      const g = d.feature.geometry;
      const parts = linesOf(g);
      let line = chain(parts.map((p) => p.map((c) => [c[0], c[1]])));
      // Richtung wie im Katalog (Start A)
      if (line.length && AP.dist(line[0], t.s) > AP.dist(line[line.length - 1], t.s)) line.reverse();
      if (line.length > 1) return line;
      const f = await AP.data.fine(t);
      return maxSeg(f) > 120 ? T.snapTrail(t, f) : f;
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
  // «So läuft die Tour»: Anreise (mit welchem Verkehrsmittel), Wanderung, Rückreise – auf einen Blick
  const KIND_TXT = { train: 'Zug', tram: 'Tram', bus: 'Bus', boat: 'Schiff', cable: 'Luftseil-/Gondelbahn', funi: 'Standseilbahn', chair: 'Sesselbahn' };
  const fromPk = (pk) => (pk === 'cab' ? 'cable' : pk || null);
  const isMtn = (k) => k === 'cable' || k === 'funi' || k === 'chair';
  // 3.52: gewählte Anreise (Tour-Knopf > Entdecken-Filter > letzte Wahl)
  T.travelMode = () => T._picked || (['oev', 'auto'].includes(AP.discover?.mode?.()) ? AP.discover.mode() : AP.store.get('travelMode', null) || (AP.home() ? 'oev' : null));
  T.endsAtStart = (t) => !!(t.loop || t.back || t.retour || (t.e && t.s && AP.dist(t.s, t.e) <= 1000));
  // 3.76: Uhrzeiten aus dem Tagesplan vor jeder Zeile, dazu früher oder später losfahren
  const planOf = (t) => (T.cur?.t === t ? T.cur.plan : null);
  const tm = (p, d) => (p ? `<time>${d ? AP.fmtTime(d) : ''}</time>` : '');
  const stepRow = (p) => (p ? `<div class="dp-step"><button type="button" data-dep="-1" aria-label="Früher losfahren">${AP.ic('back', 15)} Früher</button><span aria-live="polite"><b class="num">${AP.fmtTime(p.leave)}</b>Abfahrt</span><button type="button" data-dep="1" aria-label="Später losfahren">Später ${AP.ic('next', 15)}</button></div>` : '');
  const topRow = (t, p) => (p?.top ? `<div class="fl">${tm(p, p.top)}<span class="fl-ic">${AP.ic('peak', 18)}</span><div><b>Oben${t.max ? ` auf ${AP.fmtNum(t.max)} m` : ''}</b><small>${p.turn ? `spätestens um ${AP.fmtTime(p.turn)} umkehren` : 'höchster Punkt der Tour'}</small></div></div>` : '');
  const endRow = (t, p) => (p ? `<div class="fl">${tm(p, p.end)}<span class="fl-ic">${AP.ic('flag', 18)}</span><div><b>Am Ziel</b><small>mit Pausen gerechnet, Sonnenuntergang ${AP.fmtTime(p.set)}</small></div></div>` : '');
  const homeRow = (p) => (p?.home ? `<div class="fl">${tm(p, p.home)}<span class="fl-ic">${AP.ic('home', 18)}</span><div><b>Wieder in ${AP.esc(AP.home()?.name || 'zu Hause')}</b><small>${AP.fmtMin(Math.round((p.home - p.leave) / 6e4))} von Tür zu Tür</small></div></div>` : '');
  const foot = (t, p) => {
    if (!p) return '';
    const l = AP.dayplan.light(p);
    if (l.l === 'r') return `<p class="dp-foot r">${AP.ic('alert', 17)}<span><b>Du kämst erst im Dunkeln an.</b> ${p.start - p.rise > 45 * 6e4 ? 'Fahr früher los oder wähle eine kürzere Tour.' : 'Wähle eine kürzere Tour oder einen längeren Tag.'}</span></p>`;
    return l.l === 'y' ? `<p class="dp-foot y">${AP.ic('clock', 17)}<span><b>Wenig Reserve:</b> ${AP.fmtMin(Math.max(1, p.spare))} bis zum Eindunkeln. Nimm eine Stirnlampe mit.</span></p>` : '';
  };
  // Mit dem Auto: keine Haltestellen, sondern Parkplatz beim Start und zurück zum Auto
  const carFlow = (t) => {
    const walkTxt = `${t.km.toFixed(1)} km · ${AP.fmtMin(AP.data.time(t))} · ${AP.fmtNum(t.up)} m hoch${t.dn ? `, ${AP.fmtNum(t.dn)} m runter` : ''}`;
    const back = T.endsAtStart(t);
    const shape = t.loop ? 'Rundweg, zurück zum Auto' : back ? 'Hin und auf dem gleichen Weg zurück zum Auto' : 'Von A nach B';
    const [lon, lat] = t.s, w = T.cur?.way, rd = w?.mode === 'auto' ? w.road : null, lift = w?.mode === 'auto' && w.legs?.length, vt = lift ? AP.cost.nice(w.lo[0].from) || w.lo[0].from : '';
    const p = planOf(t);
    return `<div class="tflow${p ? ' timed' : ''}">
      <div class="fl-h"><span>${p ? 'Dein Tagesplan' : 'So läuft die Tour'}</span><span class="tag ${lift ? 'orange' : back ? 'green' : 'orange'}">${lift ? 'Auto und Bergbahn' : `${AP.ic('car', 13)} mit dem Auto`}</span></div>
      ${stepRow(p)}<div class="fl">${tm(p, p?.leave)}<span class="fl-ic">${AP.ic('car', 18)}</span><div><b>${rd ? `${AP.fmtMin(rd.min)} mit dem Auto, ${Math.round(rd.km)} km` : 'Mit dem Auto zum Start'}</b><small>${lift ? `bis zur Talstation ${AP.esc(vt)}` : `Parkplatz in der Nähe des Starts · <a href="https://www.google.com/maps/search/Parkplatz/@${lat},${lon},15z" target="_blank" rel="noopener">Parkplatz suchen</a>`}</small></div></div>
      ${lift ? liftRows() : ''}
      <div class="fl">${tm(p, p?.start)}<span class="fl-ic">${AP.ic('walk', 18)}</span><div><b>${AP.esc(shape)}</b><small>${walkTxt}</small></div></div>
      ${topRow(t, p)}${endRow(t, p)}
      ${w?.mode === 'auto' && w.out ? liftRows(true) : ''}
      ${back && p && !lift ? '' : `<div class="fl">${tm(p, !back && w?.toCar ? new Date(w.toCar.dep) : null)}<span class="fl-ic">${AP.ic(back || w?.toCar ? 'car' : 'alert', 18)}</span><div><b>${back ? `Zurück beim ${lift ? 'Start, dann ins Tal zum Auto' : 'Auto'}` : w?.toCar ? 'Mit ÖV zurück zum Auto' : 'Endet nicht beim Auto'}</b><small>${back ? 'Ziel ist gleich beim Start' : w?.toCar ? `ab ${AP.esc(t.es.name)}, z. B. ${AP.fmtTime(w.toCar.dep)}, ${AP.fmtMin(w.toCar.min)}` : 'Für das Auto besser eine Rundtour wählen'}</small></div></div>`}
      ${homeRow(p)}
      ${costRow()}${foot(t, p)}
    </div>`;
  };
  // 3.73: Bergbahn mit Fahrzeiten und Preis, dazu die Kosten für den ganzen Ausflug
  const liftRow = (l, h, it) => {
    const C = AP.cost, half = C.abo() !== 'voll';
    const tm = !h ? '' : h.up?.n === 0 && h.down?.n === 0 ? '<b class="no">Fährt an diesem Tag nicht laut Fahrplan</b>' : [h.up?.n ? `erste Fahrt ${AP.fmtTime(h.up.first)}` : '', h.down?.n && h.down.last ? `letzte Talfahrt ${AP.fmtTime(h.down.last)}` : h.down?.n === 0 ? 'keine Talfahrt im Fahrplan' : ''].filter(Boolean).join(', ');
    const pr = it ? `${C.chf(it.v)} ${it.ret ? 'hin und zurück' : 'einfach'}${half && !it.noH ? (C.abo() === 'ga' ? ' (GA, zum halben Preis gerechnet)' : ' (Halbtax)') : it.noH ? ' (voller Preis, Ermässigung bei der Bahn prüfen)' : ''}` : `<a href="${C.liftLink(l.to)}" target="_blank" rel="noopener">Preis bei der Bahn ansehen</a>`;
    return `<div class="fl">${T.cur?.plan ? '<time></time>' : ''}<span class="fl-ic lift">${AP.ic('cable', 18)}</span><div><b>${AP.esc(C.kindTxt(l.parts[0]))} ${AP.esc(C.nice(l.from))} → ${AP.esc(C.nice(l.to))}</b><small>${tm ? tm + '<br>' : ''}${pr}</small></div></div>`;
  };
  const liftRows = (down) => { const w = T.cur?.way; if (!w) return ''; const s = AP.cost.sum(w.out, w.back, w.date, w.one), own = new Set(AP.cost.lifts(w.out).map((l) => l.fromId + l.toId)), seen = s.items.concat(s.open).filter((x) => own.has(x.l.fromId + x.l.toId) !== !!down); return seen.map((x) => liftRow(x.l, w.hrs?.get(x.l.fromId + x.l.toId), x.v != null ? x : null)).join(''); };
  const wayTotal = () => {
    const w = T.cur?.way, C = AP.cost; if (!w) return null;
    const s = w.out ? C.sum(w.out, w.back, w.date, w.one) : null, fuel = w.mode === 'auto' && w.road ? C.fuel(w.road.km) * 2 : 0;
    if (!s && !fuel) return null;
    return { s, fuel, total: (s?.total || 0) + fuel, miss: [s?.open.length ? `Bergbahn ${C.nice(s.open[0].l.from)}` : '', s?.boat ? 'Schiff' : '', w.mode === 'auto' ? 'Parkgebühr' : ''].filter(Boolean) };
  };
  const costRow = () => {
    const x = wayTotal(), C = AP.cost; if (!x) return '';
    const free = !x.total && C.abo() === 'ga';
    return `<div class="fl fl-sum">${T.cur?.plan ? '<time></time>' : ''}<span class="fl-ic">${AP.ic('ticket', 18)}</span><div><b>${free ? 'Mit dem GA inbegriffen' : `Kosten ca. ${C.chf(Math.round(x.total))} ${x.fuel ? (x.s ? 'für 1 Person mit Auto' : 'für das ganze Auto') : 'pro Person'}`}</b><small>${x.s?.one ? 'nur Hinfahrt' : 'für hin und zurück'}${x.miss.length ? `, ohne ${x.miss.join(' und ')}` : ''} · <button type="button" class="linkb" data-cost>Aufstellung</button></small></div></div>`;
  };
  const costCard = () => {
    const x = wayTotal(), C = AP.cost, w = T.cur?.way; if (!x) return '';
    const s = x.s, li = (a, b, n) => `<div class="co-r"><span>${a}${n ? `<small>${n}</small>` : ''}</span><b class="num">${b}</b></div>`;
    const rows = [];
    if (x.fuel) rows.push(li('Benzin', `ca. ${C.chf(Math.round(x.fuel))}`, `${Math.round(w.road.km * 2)} km hin und zurück, für das ganze Auto`));
    if (s && (w.mode === 'oev' || s.ride)) rows.push(li('Bahn und Bus', C.abo() === 'ga' ? 'inbegriffen' : `ca. ${C.chf(Math.round(s.ride * 10) / 10)}`, `${w.mode === 'auto' ? 'zurück zum Auto' : s.one ? 'nur Hinfahrt' : 'hin und zurück'}, 2. Klasse, geschätzt`));
    s?.items.forEach((q) => rows.push(li(`${AP.esc(C.kindTxt(q.l.parts[0]))} ${q.ret ? '' : AP.esc(C.nice(q.l.from)) + ' → '}${AP.esc(C.nice(q.l.to))}`, C.chf(q.v), `${q.ret ? 'hin und zurück' : 'einfach'} · ${AP.esc(q.p.src)}, ${AP.esc(q.p.as)}${q.noH ? ' · voller Preis' : ''}`)));
    s?.open.forEach((q) => rows.push(li(`${AP.esc(C.kindTxt(q.l.parts[0]))} ${q.ret ? '' : AP.esc(C.nice(q.l.from)) + ' → '}${AP.esc(C.nice(q.l.to))}`, `<a href="${C.liftLink(q.l.to)}" target="_blank" rel="noopener">Preis ansehen</a>`, 'nicht in der Summe')));
    if (s?.boat) rows.push(li('Schiff', 'nicht in der Summe'));
    return `<div class="card co-card" id="tCostCard"><b>Was kostet der Ausflug?</b>
      ${s ? `<div class="seg co-abo" role="group" aria-label="Billett">${C.ABO.map(([v, l]) => `<button type="button" data-abo="${v}" class="${C.abo() === v ? 'on' : ''}" aria-pressed="${C.abo() === v}">${l}</button>`).join('')}</div>` : ''}
      ${rows.join('')}<div class="co-r co-t"><span>Zusammen${x.miss.length ? `<small>ohne ${x.miss.join(' und ')}</small>` : ''}</span><b class="num">ca. ${C.chf(Math.round(x.total))}</b></div>
      <details class="more-conn"><summary>Wie ist das gerechnet?</summary><p class="muted" style="margin:4px 0 0">${s ? 'Bahn und Bus: geschätzt aus der Strecke und dem amtlichen Tarif ab 13.12.2026. Im Gebiet eines Tarifverbunds und mit Sparbillett kann es günstiger sein, den genauen Preis zeigt die SBB. Bergbahn: Preis der Betreiber, mit Halbtax und GA meist zum halben Preis. ' : ''}${x.fuel ? C.fuelTxt : ''}</p></details></div>`;
  };
  // Billettart gewechselt: Ablauf und Kosten neu zeigen, ohne etwas neu zu laden
  T.drawCost = (el, t) => {
    const b = AP.$('#tCost', el); if (!b || T.cur?.t !== t) return;
    b.innerHTML = costCard();
    AP.$$('[data-abo]', b).forEach((x) => (x.onclick = () => AP.cost.setAbo(x.dataset.abo)));
    T.drawFlow(el, t);
  };
  AP.on('abo', () => { if (AP.app.view === 'tour' && T.cur?.t) T.drawCost(AP.$('#view'), T.cur.t); });
  // Fahrzeiten der Bergbahnen am gewählten Tag nachladen
  const liftHours = async (el, t, way) => {
    const s = AP.cost.sum(way.out, way.back, way.date, way.one), ls = s.items.concat(s.open).slice(0, 4);
    if (!ls.length) return;
    way.hrs = new Map();
    await Promise.all(ls.map(async ({ l, ret }) => {
      const a = l.parts[0], b = l.parts[l.parts.length - 1], q = (id, o) => AP.cost.hours(id, o, way.date).catch(() => null), hike = !ret && way.back && AP.cost.lifts(way.back).some((z) => z.fromId === l.fromId && z.toId === l.toId);
      const [x, y] = await Promise.all([hike ? null : q(l.fromId, a.at), hike ? q(l.fromId, a.at) : ret ? q(l.toId, b.from) : null]);
      way.hrs.set(l.fromId + l.toId, { up: x, down: y });
    }));
    if (T.cur?.way === way) T.drawFlow(el, t);
  };
  T.flowHtml = (t) => {
    if (t.own && !planOf(t)) return '';
    if (T.travelMode() === 'auto') return carFlow(t);
    const fl = t.flow || {}, ss = t.ss, es = t.es;
    const up = fl.upKind || (ss ? AP.map.stopKind(ss.id) || AP.map.guessStop(ss.name) : null), dn = fl.downKind || (es ? AP.map.stopKind(es.id) || AP.map.guessStop(es.name) : null);
    const same = ss && es && ss.id === es.id;
    const mtn = isMtn(up) || isMtn(dn) || (fl.outKinds || []).some(isMtn) || (fl.backKinds || []).some(isMtn);
    const ic = (k) => (k ? AP.map.oevSvg(k, 30) : AP.ic('train', 18));
    const kindsTxt = (arr, fb) => { const a = [...new Set((arr || []).filter(Boolean))].map((k) => KIND_TXT[k] || k); return a.length ? a.join(' + ') : fb ? KIND_TXT[fb] : 'ÖV'; };
    const walkTxt = `${t.km.toFixed(1)} km · ${AP.fmtMin(AP.data.time(t))} · ${AP.fmtNum(t.up)} m hoch${t.dn ? `, ${AP.fmtNum(t.dn)} m runter` : ''}`;
    const shape = t.loop ? 'Rundweg, zurück zum Start' : t.back || t.retour ? 'Hin und auf dem gleichen Weg zurück' : `Von A nach B${es && !same ? ` bis ${es.name}` : ''}`;
    // Bergbahn hat eine eigene Zeile: die Zeilen davor und danach nennen nur Zug und Bus bis zur Talstation
    const w = T.cur?.way?.mode === 'oev' ? T.cur.way : null, C = AP.cost, noM = (a) => (a || []).filter((k) => k && !isMtn(k));
    const lo = w ? C.lifts(w.out)[0] : null, lb = w?.back ? C.lifts(w.back).pop() : null, oK = noM(fl.outKinds), bK = noM(fl.backKinds);
    const hin = lo && oK.length ? { k: oK, n: C.nice(lo.from), ic: oK[oK.length - 1] } : null, ret = lb && bK.length ? { k: bK, n: C.nice(lb.to), ic: bK[0] } : null;
    const p = planOf(t);
    return `<div class="tflow${p ? ' timed' : ''}">
      <div class="fl-h"><span>${p ? 'Dein Tagesplan' : 'So läuft die Tour'}</span>${T.cur?.noOv ? '<span class="tag orange">kein ÖV an diesem Tag</span>' : `<span class="tag ${mtn ? 'orange' : 'green'}">${mtn ? 'mit Bergbahn' : 'ohne Bergbahn'}</span>`}</div>
      ${stepRow(p)}${ss && T.cur?.noOv ? `<div class="fl"><span class="fl-ic">${AP.ic('alert', 18)}</span><div><b class="no">Kein ÖV bis ${AP.esc(ss.name)}</b><small>${T.cur.noOv.later ? `Die nächste Verbindung fährt am ${AP.transit.whenTxt(T.cur.noOv.later)}.` : 'Für diesen Tag steht nichts im Fahrplan. Manche Bergbahnen und Busse fahren nur in der Saison.'}${ss.d > 1000 ? ` Von dort wären es noch ${(ss.d / 1000).toFixed(1)} km bis zum Start.` : ''}</small></div></div>` : ss ? `<div class="fl">${tm(p, p?.leave)}<span class="fl-ic">${ic(hin ? hin.ic : up)}</span><div><b>Hin mit ${AP.esc(kindsTxt(hin ? hin.k : fl.outKinds, up))}</b><small>bis ${AP.esc(hin ? hin.n : ss.name)}${!hin && ss.d > 150 ? `, dann ${AP.fmtNum(ss.d)} m zu Fuss zum Start` : ''}${fl.outLine ? ` · ${AP.esc(fl.outLine)}` : ''}</small></div></div>` : `<div class="fl">${tm(p)}<span class="fl-ic">${AP.ic('car', 18)}</span><div><b>Keine ÖV-Haltestelle in der Nähe</b><small>Anreise mit dem Auto oder zu Fuss</small></div></div>`}
      ${T.cur?.way?.mode === 'oev' ? liftRows() : ''}
      <div class="fl">${tm(p, p?.start)}<span class="fl-ic">${AP.ic('walk', 18)}</span><div><b>${AP.esc(shape)}</b><small>${walkTxt}</small></div></div>
      ${topRow(t, p)}${endRow(t, p)}
      ${T.cur?.way?.mode === 'oev' ? liftRows(true) : ''}
      ${es && T.cur?.way?.mode === 'oev' && !T.cur.way.back ? `<div class="fl">${tm(p)}<span class="fl-ic">${AP.ic('alert', 18)}</span><div><b class="no">Zurück fährt dann nichts mehr</b><small>ab ${AP.esc(es.name)} gibt es an diesem Tag keine passende Verbindung, Näheres unter Anreise</small></div></div>` : es && !T.cur?.noOv ? `<div class="fl">${tm(p, p?.backDep)}<span class="fl-ic">${ic(ret ? ret.ic : dn)}</span><div><b>Zurück mit ${AP.esc(kindsTxt(ret ? ret.k : fl.backKinds, dn))}</b><small>ab ${AP.esc(ret ? ret.n : es.name)}${ret ? '' : same ? ' (gleiche Haltestelle wie beim Start)' : ''}${!ret && es.d > 150 && !same ? `, ${AP.fmtNum(es.d)} m vom Ziel` : ''}${fl.backLine && !p ? ` · ${AP.esc(ret ? `Talfahrt ${fl.backLine}` : fl.backLine)}` : ret && p?.backDep ? `, Talfahrt um ${AP.fmtTime(p.backDep)}` : ''}</small></div></div>` : ''}
      ${homeRow(p)}${T.cur?.way?.mode === 'oev' ? costRow() : ''}${foot(t, p)}
    </div>`;
  };
  // Kleine Routenkarte im Blatt (wenn die grosse Karte vom Blatt verdeckt ist): antippen = Karte zeigen
  T.miniMap = (t, c) => {
    c = (c || t.g || []).filter((p) => Array.isArray(p));
    if (c.length < 2) return '';
    const W = 320, H = 120, P = 14, kx = Math.cos((46.8 * Math.PI) / 180);
    const pr = (p) => [p[0] * kx, -Math.log(Math.tan(Math.PI / 4 + (p[1] * Math.PI) / 360)) * (180 / Math.PI)];
    const q0 = c.filter((_, i) => i % Math.max(1, Math.floor(c.length / 260)) === 0 || i === c.length - 1).map(pr);
    const xs = q0.map((p) => p[0]), ys = q0.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sc = Math.min((W - 2 * P) / (x1 - x0 || 1e-9), (H - 2 * P) / (y1 - y0 || 1e-9));
    const ox = (W - (x1 - x0) * sc) / 2, oy = (H - (y1 - y0) * sc) / 2;
    const q = q0.map((p) => [(ox + (p[0] - x0) * sc).toFixed(1), (oy + (p[1] - y0) * sc).toFixed(1)]);
    const d = 'M' + q.map((p) => p.join(',')).join('L'), a = q[0], b = q[q.length - 1];
    return `<button type="button" class="t-mini" id="tMini" aria-label="Route auf der Karte zeigen"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="${d}" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#e11d48" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${a[0]}" cy="${a[1]}" r="6" fill="#16a34a" stroke="#fff" stroke-width="2"/>${t.loop || t.back ? '' : `<circle cx="${b[0]}" cy="${b[1]}" r="6" fill="#dc2626" stroke="#fff" stroke-width="2"/>`}</svg><span class="air-tag">${AP.ic('map', 13)} Auf der Karte ansehen</span></button>`;
  };
  T.drawMini = (el, t, c) => { const b = AP.$('#tMiniBox', el); if (b && T.cur?.t === t) { b.innerHTML = T.miniMap(t, c); const m = AP.$('#tMini', b); if (m) m.onclick = () => { AP.panel.set(!AP.wide() ? 'peek' : 'full'); AP.map.fit(c || t.g, { maxZoom: 14 }); }; } };
  // ---------- Schnee auf der Route: Profil in Schneefarben, Urteil für die Sportart, Neuschnee bis zum gewählten Tag ----------
  const FOOT = { snowshoe: 'Schneeschuhe', skitour: 'eine Skitour', winterhike: 'einen Winterweg' };
  T.drawSnow = async (el, t) => {
    const box = AP.$('#tSnow', el); if (!box) return;
    const cur = T.cur, SN = AP.snow, sport = FOOT[t.kind];
    try { await AP.snowcover.prepare(); } catch { return T.glance(el, t, { snow: { l: 'q', x: 'keine Messwerte' } }); }
    if (T.cur !== cur || !box.isConnected) return;
    const s = SN.tour(t, cur.coords, cur.prof);
    if (!s) T.glance(el, t, { snow: { l: 'q', x: 'keine Messwerte' } });
    if (!s || (!sport && s.max < 5)) { box.innerHTML = ''; return; }
    const n = s.pts.length, c = SN.cmText, need = SN.need(t), part = (f) => Math.round(s.pts.filter(f).length / n * 20) * 5;
    const st = sport ? SN.state(t, s) : null;
    let head, txt, cls;
    if (sport) {
      cls = st.cls;
      head = cls === 'ok' ? 'genug Schnee' : cls === 'part' ? 'teilweise Schnee' : 'zu wenig Schnee';
      const pc = part((p) => p.cm >= need);
      T.glance(el, t, { snow: { l: cls === 'ok' ? 'g' : 'y', x: cls === 'ok' ? 'genug' : cls === 'part' ? `auf ${pc} % genug` : 'zu wenig' } });
      txt = `Für ${sport} braucht es etwa ${need} cm. ` + (cls === 'ok' ? (pc >= 100 ? 'Das reicht auf der ganzen Strecke.' : `Das reicht auf rund ${pc} % der Strecke.`)
        : cls === 'part' ? `Das reicht auf rund ${pc} % der Strecke${st.from ? `, meist ab ${AP.fmtNum(st.from)} m` : ''}. Weiter unten trägst du ${t.kind === 'snowshoe' ? 'die Schneeschuhe' : t.kind === 'skitour' ? 'die Ski' : 'gute Schuhe und rechnest mit Matsch'}.`
          : s.max >= need ? `Das reicht nur ganz oben, ab etwa ${AP.fmtNum(st.from)} m.` : 'So viel liegt hier im Moment nirgends auf der Route.');
    } else {
      const a = s.pts.filter((p) => p.cm >= 5), pc = part((p) => p.cm >= 5), from = Math.round(Math.min(...a.map((p) => p.h)) / 50) * 50;
      T.glance(el, t, { snow: { l: 'y', x: pc >= 95 ? 'Weg verschneit' : `auf ${Math.max(5, pc)} % des Wegs` } });
      cls = pc >= 40 ? 'low' : 'part'; head = pc >= 95 ? 'Weg verschneit' : 'Schnee auf dem Weg';
      txt = `Auf rund ${Math.max(5, pc)} % der Strecke liegt Schnee, ab etwa ${AP.fmtNum(from)} m. Rechne mit mehr Zeit, Rutschgefahr und verdeckten Markierungen.`;
    }
    // Profil: jede Strecke in der Farbe ihrer Schneehöhe
    const W = 320, H = 62, h0 = Math.min(...s.pts.map((p) => p.h)), h1 = Math.max(...s.pts.map((p) => p.h)), D = s.pts[n - 1].d || 1;
    const X = (p) => (p.d / D) * W, Y = (p) => H - 10 - ((p.h - h0) / Math.max(60, h1 - h0)) * (H - 18);
    const seg = s.pts.slice(1).map((p, i) => { const q = s.pts[i]; return `<path d="M${X(q).toFixed(1)} ${Y(q).toFixed(1)}L${(X(p) + 0.4).toFixed(1)} ${Y(p).toFixed(1)}V${H}H${X(q).toFixed(1)}Z" fill="${SN.color((p.cm + q.cm) / 2)}"/>`; }).join('');
    const line = 'M' + s.pts.map((p) => X(p).toFixed(1) + ' ' + Y(p).toFixed(1)).join('L');
    box.innerHTML = `<div class="card ts-card">
      <div class="ts-h"><span class="ts-ic">${AP.ic('snow', 20)}</span><b class="grow">Schnee auf der Route</b><em class="ts-v ${cls}">${head}</em></div>
      <div class="ts-n"><div><small>Start</small><b class="num">${c(s.start)}</b></div><div><small>Oben, ${AP.fmtNum(Math.round(s.topH))}\u00a0m</small><b class="num">${c(s.top)}</b></div><div id="tsNew"></div></div>
      <svg class="ts-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Höhenprofil in den Farben der Schneehöhe">${seg}<path d="${line}" fill="none" stroke="#1E3A5F" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>
      <div class="ts-leg" aria-hidden="true">${[[0, 'kein'], [10, 'bis 20'], [30, 'bis 50'], [70, 'bis 100'], [150, 'über 100 cm']].map(([v, l]) => `<span><i style="background:${SN.color(v)}"></i>${l}</span>`).join('')}</div>
      <p class="ts-t">${txt}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn sm" id="tsMap">${AP.ic('map', 16)} Auf der Karte zeigen</button></div>
      <p class="muted ts-src" id="tsSrc">Heute, aus Messstationen in der Umgebung und der Höhe geschätzt. Am Südhang und an windigen Stellen liegt oft weniger.<span></span></p></div>`;
    AP.$('#tsMap', box).onclick = () => T.layer('snow', true);
    const top = s.pts.reduce((a, p) => (p.h > a.h ? p : a), s.pts[0]), iso = AP.isoDate(cur.date || new Date());
    SN.near(top.ll, 2, 25).then((l) => { const b = AP.$('#tsSrc span', box); if (b && l.length) b.innerHTML = ` Gemessen: ${l.map((x) => `${AP.esc(x.name)}${x.ele ? ` (${AP.fmtNum(x.ele)} m)` : ''} ${Math.round(x.cm)} cm`).join(', ')}.`; }).catch(() => {});
    if (iso > AP.isoDate(new Date())) AP.weather.daily([{ ll: top.ll, ele: top.h }], iso, true).then(([w]) => {
      const b = AP.$('#tsNew', box); if (!b || !w || !Number.isFinite(w.snowSum)) return;
      b.innerHTML = `<small>Neu bis ${new Date(iso + 'T12:00').toLocaleDateString('de-CH', { weekday: 'short' }).replace('.', '')}</small><b class="num">${w.snowSum >= 1 ? '+ ' + Math.round(w.snowSum) + '\u00a0cm' : 'nichts'}</b>`;
    }).catch(() => {});
  };
  // Ebenen direkt aus der Tour: die Route bleibt im Bild
  const LAY = {
    snow: ['Schnee', 'snow', () => AP.snow.on, (v) => AP.snow.toggle(v)],
    fog: ['Nebel', 'fog', () => AP.fog.on, (v) => AP.fog.toggle(v)],
    clouds: ['Wolken', 'cloud', () => AP.clouds.on, (v) => AP.clouds.toggle(v)],
    slope: ['Steile Hänge über 30°', 'alert', () => !!AP.map.overlays.slope, (v) => { AP.map.overlays.slope = v; }],
    wrz: ['Wildruhezonen', 'shield', () => AP.map.overlays.wrz === true, (v) => { AP.map.overlays.wrz = v; }]
  };
  T.layer = async (k, on) => {
    const L = LAY[k]; if (!L) return;
    const v = on ?? !L[2]();
    if (v !== L[2]()) {
      L[3](v);
      if (k === 'slope' || k === 'wrz') { AP.store.set('overlays6', AP.map.overlays); AP.map.applyOverlays(); }
    }
    AP.$$('#tLayers [data-ov]').forEach((c) => { const o = LAY[c.dataset.ov][2](); c.classList.toggle('on', o); c.setAttribute('aria-pressed', String(o)); });
    if (v) { AP.panel.set('peek'); setTimeout(() => T.cur?.coords && AP.map.fit(T.cur.coords), 60); }
  };
  // ---------- Passt es an diesem Tag? Wetter, Schnee, Lawinen und Tageslicht in einer Karte. Fehlt ein Wert, steht das da. ----------
  const AVA = ['', 'gering', 'mässig', 'erheblich', 'gross', 'sehr gross'];
  T.glance = (el, t, part) => {
    const C = T.cur, box = AP.$('#tGlance', el); if (!box || C?.t !== t) return;
    const G = (C.gl = { ...(C.gl || {}), ...(part || {}) });
    const off = t.kind === 'skitour' || (t.kind === 'snowshoe' && t.sac), sport = !!FOOT[t.kind];
    // Tageslicht: aus Sonnenuntergang und Gehzeit, mit Reserve
    const d = new Date(C.date + 'T12:00'), lt = AP.dayplan.latest(t, C.date), late = lt.getHours() + lt.getMinutes() / 60, over = AP.dayplan.over(t);
    const light = C.plan ? AP.dayplan.light(C.plan) : { l: late >= 8.5 ? 'g' : late >= 7 ? 'y' : 'r', x: late < 5 ? 'zu lang für einen Tag' : `spätestens ${AP.fmtTime(lt)} los` };
    const ava = G.ava && (G.ava.x ? { l: 'q', x: 'nicht erreichbar' } : !G.ava.n ? { l: 'q', x: 'keine Stufe gemeldet' } : { l: G.ava.n >= 4 ? 'r' : G.ava.n === 3 || (off && G.ava.n === 2) ? 'y' : 'g', x: `Stufe ${G.ava.n}, ${AVA[G.ava.n]}` });
    const rows = [['Wetter', 'sun', '#tWx', G.wx], ...((t.winter && sport) || (G.snow && G.snow.l !== 'q') ? [['Schnee', 'snow', '#tSnow', G.snow]] : []), ...(t.winter ? [['Lawinen', 'avalanche', '#tAva', ava]] : []), ['Tageslicht', 'clock', '#tFlow', light], ['Können', 'walk', '#tsWay', over ? { l: over > 1 ? 'r' : 'y', x: AP.dayplan.needTxt(t) } : { l: 'g', x: 'passt zu dir' }]];
    const ls = rows.map((r) => r[3]?.l), wait = ls.includes(undefined), worst = ls.includes('r') ? 'r' : ls.includes('y') ? 'y' : wait || ls.includes('q') ? 'q' : 'g';
    const off0 = Math.round((d - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5), day = off0 === 0 ? 'heute' : off0 === 1 ? 'morgen' : 'am ' + d.toLocaleDateString('de-CH', { weekday: 'long' });
    const head = wait ? 'wird geprüft' : { g: 'Passt gut', y: 'Mit Vorsicht', r: 'Eher nicht', q: 'Nicht alles bekannt' }[worst];
    box.innerHTML = `<div class="tg-card ${wait ? 'q' : worst}"><div class="tg-h"><b class="grow">Passt es ${day}?</b><em>${head}</em></div>
      <div class="tg-g">${rows.map(([n, ic, to, v]) => `<button type="button" class="tg-r ${v?.l || 'w'}" data-to="${to}"><span>${AP.ic(ic, 17)}</span><i><small>${n}</small><b>${v ? AP.esc(v.x) : 'lädt …'}</b></i></button>`).join('')}</div>
      ${G.wx && G.wx.l !== 'g' ? AP.trip.betterHtml(t, C.date) : ''}</div>`;
    const bt = AP.$('[data-better]', box); if (bt) bt.onclick = () => { AP.haptic(6); AP.$(`#tDays [data-i="${bt.dataset.bi}"]`, el)?.click(); };
    AP.$$('[data-to]', box).forEach((b) => (b.onclick = () => { AP.haptic(5); if (!AP.wide()) AP.panel.set('full'); setTimeout(() => { const x = AP.$(b.dataset.to, el), sc = AP.$('#panelScroll'); if (!x || !sc) return; const y = x.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 46; sc.scrollTo({ top: Math.max(0, y), behavior: 'smooth' }); }, AP.wide() ? 0 : 280); }));
  };
  // Abschnitte: antippen springt hin, beim Blättern zieht die Markierung mit
  T.nav = (el) => {
    const nav = AP.$('#tNav', el), sc = AP.$('#panelScroll'); if (!nav || !sc) return;
    const bs = AP.$$('[data-ts]', nav), y = (id) => { const h = AP.$('#' + id, el); return h ? h.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop : 0; };
    let lock = 0, tick = false, fix = 0;
    // Oberhalb kann noch etwas nachladen (Fotos, Fahrplan, Wetter): Ziel nachführen, bis man selbst blättert
    const hold = (id) => { clearInterval(fix); let n = 0; fix = setInterval(() => { if (++n > 16 || !nav.isConnected) return clearInterval(fix); const want = Math.min(Math.max(0, y(id) - nav.offsetHeight - 8), sc.scrollHeight - sc.clientHeight); if (n > 2 && Math.abs(want - sc.scrollTop) > 12) { lock = Date.now() + 500; sc.scrollTo({ top: want, behavior: 'smooth' }); } }, 350); };
    const free = () => clearInterval(fix);
    const mark = (b) => { if (b.classList.contains('on')) return; bs.forEach((x) => x.classList.toggle('on', x === b)); nav.scrollTo?.({ left: b.offsetLeft - 60, behavior: 'smooth' }); };
    bs.forEach((b) => (b.onclick = () => { AP.haptic(5); mark(b); lock = Date.now() + 900; const go = () => { sc.scrollTo({ top: Math.max(0, y(b.dataset.ts) - nav.offsetHeight - 8), behavior: 'smooth' }); hold(b.dataset.ts); }; if (!AP.wide() && AP.panel.get() !== 'full') { AP.panel.set('full'); setTimeout(go, 300); } else go(); }));
    if (T._navOff) T._navOff();
    const on = () => { if (tick) return; tick = true; requestAnimationFrame(() => { tick = false; if (!nav.isConnected) return T._navOff?.(); if (Date.now() < lock) return; let cur = bs[0]; const at = sc.scrollTop + nav.offsetHeight + 40; bs.forEach((b) => { if (y(b.dataset.ts) <= at) cur = b; }); if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 6) cur = bs[bs.length - 1]; mark(cur); }); };
    sc.addEventListener('scroll', on, { passive: true });
    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((e) => sc.addEventListener(e, free, { passive: true, capture: true }));
    T._navOff = () => { free(); ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((e) => sc.removeEventListener(e, free, { capture: true })); sc.removeEventListener('scroll', on); T._navOff = null; };
  };
  T.drawFlow = (el, t) => { const b = AP.$('#tFlow', el); if (!b || T.cur?.t !== t) return; b.innerHTML = T.flowHtml(t); const c = AP.$('[data-cost]', b); if (c) c.onclick = () => AP.$('#tCostCard', el)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); AP.$$('[data-dep]', b).forEach((x) => (x.onclick = () => { AP.haptic(6); T._shift?.(+x.dataset.dep, x); })); };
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
    const o = AP.home();
    const noon = (iso) => new Date(iso + 'T12:00'), today = AP.isoDate(new Date());
    let date = AP.isoDate(AP.discover.date());
    // Für heute schon zu spät? Dann von Anfang an morgen zeigen (Tag, Wetter, Anreise und Lawinen passen zusammen)
    const late = date === today && AP.discover.tooLate(t, 60);
    if (late) { const tm = new Date(); tm.setDate(tm.getDate() + 1); date = AP.isoDate(tm); }
    T.cur = { t, coords: t.g, date };
    const winter = t.winter;
    const url = T.url(t);
    el.innerHTML = `
      <div class="t-top"><button class="back" id="tBack">${AP.ic('back', 18)} Zurück</button><span class="grow"></span>
        <button class="icon-btn ${AP.mytour.isFav(t.key) ? 'on' : ''}" id="tFav" aria-pressed="${AP.mytour.isFav(t.key)}" title="Merken">${AP.ic('heart', 19)}<span class="sr">${AP.mytour.isFav(t.key) ? 'Gemerkt' : 'Merken'}</span></button>
        <button class="icon-btn" id="tShare" title="Teilen">${AP.ic('share', 19)}<span class="sr">Teilen</span></button></div>
      <h1>${AP.esc(t.name)}</h1>
      <p class="sub">${AP.esc(t.fromTo)}</p>
      <div id="tHero"></div>
      <div class="stats num">
        <div class="stat"><b>${AP.fmtMin(AP.data.time(t))}</b><small>Gehzeit${AP.settings.tempo !== 1 ? (AP.settings.tempo < 1 ? ' (zügig)' : ' (gemütlich)') : ''}</small></div>
        <div class="stat"><b>${t.km.toFixed(1)}</b><small>km</small></div>
        <div class="stat"><b>${AP.fmtNum(t.up)}</b><small>m Aufstieg</small></div>
        <div class="stat"><b>${AP.fmtNum(t.dn)}</b><small>m Abstieg</small></div>
      </div>
      <nav class="t-nav" id="tNav" aria-label="Abschnitte dieser Tour">${[['tsDay', 'Tag'], ['tsWay', 'Strecke'], ['tsTravel', 'Anreise'], ['tsWx', 'Wetter'], ['tsMore', 'Mehr']].map(([id, l], i) => `<button type="button" class="${i ? '' : 'on'}" data-ts="${id}">${l}</button>`).join('')}</nav>

      <h3 id="tsDay">${AP.ic('clock')} Wann gehst du?</h3>
      <div class="day-strip t-days" id="tDays" role="group" aria-label="Tag wählen"></div>
      ${late ? `<div class="notice warn" id="tLate" style="margin-top:8px">${AP.ic('clock')}<span>Für heute ist es für diese Tour zu spät, du kämst erst im Dunkeln an. Wetter und Verbindungen gelten darum für <b>morgen</b>.</span></div>` : ''}
      <div id="tGlance"></div>
      <div id="tOffSeason">${AP.data.offSeason(t, noon(date)) ? `<div class="notice danger" style="margin-top:10px">${AP.ic('snow')}<span><b>Sommerweg in der Winterzeit.</b> Oft verschneit, vereist oder gesperrt, teils lawinengefährdet.<details class="nt-more"><summary>Was heisst das?</summary>Das gilt vor allem oberhalb von etwa 1'000 m. Bergbahnen sind teils ausser Betrieb. Besser einen signalisierten Winterwanderweg wählen, mit der Schneeflocke oben im Entdecken.</details></span></div>` : ''}</div>
      <div id="tClosures"></div>
      <div id="tWrz"></div>
      ${t.kind === 'skitour' ? `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span><b>Skitour abseits gesicherter Pisten.</b> Nur mit Lawinenkenntnissen, LVS, Schaufel und Sonde, am besten mit Bergführer. Lawinenbulletin unbedingt prüfen.</span></div>` : ''}
      ${t.kind === 'snowshoe' && t.sac ? `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span><b>Schneeschuhroute laut SAC, nicht signalisiert und nicht gesichert.</b> Lawinenbulletin prüfen, LVS, Schaufel und Sonde mitnehmen und damit umgehen können.</span></div>` : ''}
      <div id="tFlow"></div>

      <h3 id="tsWay">${AP.ic('route')} Strecke</h3>
      <div id="tMiniBox"></div>
      <div class="card"><canvas class="profile" id="tProfile"></canvas>
        ${Number.isFinite(t.mn) && Number.isFinite(t.max) ? `<div class="row muted" style="justify-content:space-between;margin-top:6px"><span>Tiefster Punkt ${AP.fmtNum(t.mn)} m</span><span>Höchster Punkt ${AP.fmtNum(t.max)} m</span></div>` : ''}</div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
        <span class="tag ${t.effort <= 1 ? 'green' : t.effort === 2 ? '' : 'orange'}">Kondition ${t.effortText}</span>
        ${t.loop ? '<span class="tag">Rundweg</span>' : t.back ? '<span class="tag">Hin und zurück</span>' : '<span class="tag">Von A nach B</span>'}

        ${t.tech ? `<span class="tag ${AP.data.techLevel(t) >= 3 ? 'red' : AP.data.techLevel(t) === 2 ? 'orange' : ''}">${AP.esc(AP.data.techText(t))}</span>` : ''}
      </div>
      <div id="tSnow"></div>
      <div id="tHuts"></div>
      ${!winter && (t.max || 0) >= 2400 && !AP.data.offSeason(t, noon(date)) ? `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span>Hoch gelegen (bis ${AP.fmtNum(t.max)} m): teils Bergwege mit weiss-rot-weisser Markierung. Trittsicherheit nötig, Schnee bis in den Frühsommer möglich.</span></div>` : ''}
      ${t.l === 'gw' && t.desc ? `<p class="muted" style="margin-top:10px">${AP.esc(t.desc)}</p>` : ''}
      ${t.ship ? `<div class="notice info" style="margin-top:10px">${AP.ic('info')}<span><b>Mit Schiff:</b> ${String(t.ship).replace('.', ',')} km dieser Etappe führen über den See. Prüfe den Schiffsfahrplan.</span></div>` : ''}
      ${t.sac ? `<div class="notice info" style="margin-top:10px">${AP.ic('clock')}<span>Aufstieg laut SAC: <b>${AP.fmtMin(t.ta)}</b>${t.ele ? ` bis ${AP.esc(t.name)} (${AP.fmtNum(t.ele)} m)` : ''}. ${t.back ? (t.kind === 'skitour' ? 'Die Abfahrt ist grob geschätzt.' : 'Der Rückweg ist grob geschätzt.') : ''}${t.retour ? ' <b>Auf- und Abstieg auf derselben Route:</b> Profil, GPX und Fortschritt unterwegs enthalten den Rückweg ins Tal.' : ''} Details im SAC-Tourenportal.</span></div>` : ''}
      ${t.l === 'kl' ? `<div class="notice info" style="margin-top:10px">${AP.ic('fire')}<span><b>Beliebter Klassiker.</b> ${AP.esc(t.desc || '')} ${/SchweizMobil/.test(t.src) ? 'Weg nach SchweizMobil.' : `Weg auf markierten Wanderwegen berechnet (OpenStreetMap), bis ${AP.esc(t.tech)}${t.tech === 'T3' ? ' (anspruchsvoller Bergweg)' : t.tech === 'T2' ? ' (Bergweg)' : ' (Wanderweg)'}.`} Wegweiser vor Ort folgen.</span></div>` : ''}
      ${t.own ? `<div class="notice info" style="margin-top:10px">${AP.ic('route')}<span>Eigene Route. Wege, Markierung und Schwierigkeit bitte auf der Karte prüfen.</span></div>` : ''}
      ${t.src ? `<p class="muted" style="margin:6px 2px 0;font-size:12.5px">Quelle: ${t.src}${t.scope ? ' · ' + t.scope + 'e Route' : ''}</p>` : ''}

      <h3 id="tsTravel">${AP.ic('route')} Anreise</h3>
      <div id="tTravel">${o ? '<div class="skeleton" style="height:150px"></div>' : `<div class="card"><p class="muted">Wähle einen Startort, dann zeige ich dir die schnellste Verbindung.</p><button class="btn" id="tPickOrigin">${AP.ic('home', 18)} Startort wählen</button></div>`}</div>

      <h3 id="tsWx">${AP.ic('sun')} Wetter · <span id="tWxDay">${AP.esc(AP.fmtDay(noon(date)))}</span></h3>
      <div id="tWx"><div class="skeleton" style="height:180px"></div></div>
      <div class="tl-box"><b>Auf der Karte dazu einblenden</b><div class="chips" id="tLayers">${Object.entries(LAY).filter(([k]) => winter || !['slope', 'wrz'].includes(k)).map(([k, [l, ic, get]]) => `<button type="button" class="chip ${get() ? 'on' : ''}" data-ov="${k}" aria-pressed="${!!get()}">${AP.ic(ic, 16)} ${l}</button>`).join('')}</div></div>
      ${winter ? `<div id="tAva" style="margin-top:10px"><div class="skeleton" style="height:90px"></div></div>` : ''}
      <div id="tCams"></div>

      <h3 id="tsMore">${AP.ic('backpack')} Mitnehmen und anpassen</h3>
      <div class="t-tools">
        <button class="btn" id="tOff">${AP.ic('dl', 18)} <span>Offline</span></button>
        <button class="btn" id="tGpx">${AP.ic('route', 18)} GPX</button>
        <button class="btn" id="tShowMap">${AP.ic('map', 18)} Karte</button>
        <button class="btn" id="t3d">${AP.ic('peak', 18)} 3D</button>
        ${AP.extA(url, `${AP.ic('external', 18)} Quelle`, 'btn')}
      </div>
      <div id="tOffBox"></div>
      <div class="tour-ai-box">
        <div class="tai-head"><span class="dz-ai-ic">${AP.ic('spark', 14)}</span><b>Route schnell mit KI anpassen</b></div>
        <div class="tai-chips">
          <button type="button" class="chip sm" data-tai="kürzer">Kürzer</button>
          <button type="button" class="chip sm" data-tai="leichter">Leichter</button>
          ${!t.loop ? '<button type="button" class="chip sm" data-tai="rundtour">Als Rundtour</button>' : ''}
          <button type="button" class="chip sm" data-tai="hütte">Mit Hütte</button>
          <button type="button" class="chip sm" data-tai="nebel">Über Nebelgrenze</button>
          <button type="button" class="chip sm" data-tai="fragen">KI fragen …</button>
        </div>
      </div>
      <div id="tStreet"></div>
      ${t.own ? `<div class="row" style="gap:8px;margin-top:14px">${t.gpx ? `<button class="btn grow" id="tRen">${AP.ic('edit', 18)} Umbenennen</button>` : `<button class="btn grow" id="tEdit">${AP.ic('route', 18)} Route bearbeiten</button>`}<button class="btn ghost grow" id="tDel">${AP.ic('trash', 18)} Löschen</button></div>` : ''}

      <div class="sticky-cta"><button class="btn primary block" id="tChoose">${AP.mytour.get()?.key === t.key ? (AP.mytour.active ? AP.ic('walk', 18) + ' Zurück zu «Unterwegs»' : AP.ic('check', 18) + ' Gewählt: Packliste und Start') : AP.ic('check', 18) + ` <span id="tChDay">Tour ${AP.trip.when(date)} machen</span>`}</button></div>`;
    T.nav(el);

    AP.$('#tBack', el).onclick = () => AP.back();
    const ed = AP.$('#tEdit', el); if (ed) ed.onclick = () => AP.plan.edit(t);
    const ren = AP.$('#tRen', el); if (ren) ren.onclick = () => T.rename(t);
    const del = AP.$('#tDel', el); if (del) del.onclick = () => {
      const plan = AP.mytour.get()?.key === t.key ? AP.mytour.get() : null, fav = AP.mytour.isFav(t.key);
      if (plan && AP.mytour.active) return AP.toast('Du bist gerade auf dieser Route unterwegs. Zuerst «Unterwegs beenden», dann löschen.', 5000);
      const all = AP.store.get('own', []), at = all.findIndex((x) => x.key === t.key), gone = all[at];
      AP.store.set('own', all.filter((x) => x.key !== t.key));
      if (fav) AP.mytour.toggleFav(t.key);
      if (plan) AP.mytour.save(null);
      AP.map.clearRoute();
      AP.app.go('mytour', {}, { replace: true });
      AP.toast('Route gelöscht. Antippen holt sie zurück.', 7000, () => { const o = AP.store.get('own', []); if (gone) o.splice(Math.max(0, at), 0, gone); AP.store.set('own', o); if (fav && !AP.mytour.isFav(t.key)) AP.mytour.toggleFav(t.key); if (plan && !AP.mytour.get()) AP.mytour.save(plan); if (AP.app.view === 'mytour') AP.app.go('mytour', {}, { replace: true }); });
    };
    {
      // Fotos von Start, Mitte, höchstem Punkt und Ziel (nahe beieinander liegende Punkte nur einmal)
      const g = T.cur.coords || t.g || [], mid = g[Math.floor(g.length / 2)];
      let hp = null;
      try { hp = AP.discover?.highPoint?.(t) || null; } catch { hp = null; }
      const pts = [];
      [t.s, mid, hp, g[g.length - 1]].forEach((p) => { if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && pts.every((q) => AP.dist(q, p) > 300)) pts.push([p[0], p[1]]); });
      AP.street?.fillStrip(AP.$('#tHero', el), pts, 'Fotos von unterwegs', { hero: true });
    }
    AP.place.street(t.s).then((sv) => { const b = AP.$('#tStreet', el); if (b && sv?.thumb) b.innerHTML = `<h3>${AP.ic('camera')} So sieht es am Start aus</h3>` + AP.place.streetHtml(sv, t.s); });
    AP.$('#tShowMap', el).onclick = () => { AP.panel.set('peek'); setTimeout(() => AP.map.fit(T.cur.coords), 350); };
    AP.$('#t3d', el).onclick = () => { AP.panel.set('peek'); if (!AP.map.is3d) { AP.map.set3d(true); AP.$('#btn3d').classList.add('on'); } setTimeout(() => AP.map.fit(T.cur.coords, { pitch: 62, bearing: -20, duration: 1600 }), 350); };
    AP.$('#tGpx', el).onclick = () => T.gpx(t, T.cur.coords, T.cur.prof);
    AP.$('#tShare', el).onclick = () => AP.share(t.name + (date !== today ? ' am ' + AP.fmtDay(noon(date)) : ''), '#tour=' + encodeURIComponent(t.key) + (date !== today ? '&d=' + date : ''));
    AP.$('#tFav', el).onclick = (e) => { const on = AP.mytour.toggleFav(t.key); const b = e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.querySelector('span').textContent = on ? 'Gemerkt' : 'Merken'; AP.toast(on ? 'In der Merkliste unter «Meine»' : 'Aus der Merkliste entfernt'); };
    AP.$('#tOff', el).onclick = () => AP.offline.saveTour(t, AP.$('#tOffBox', el));
    AP.$$('[data-tai]', el).forEach((b) => (b.onclick = () => {
      const m = b.dataset.tai;
      if (m === 'fragen') return AP.ai.open('', { tour: t });
      const prompts = {
        kürzer: `Mach diese Route kürzer als ${t.km.toFixed(1)} km`,
        leichter: `Mach diese Route leichter mit weniger Höhenmetern als ${AP.fmtNum(t.up)} m`,
        rundtour: `Ähnliche Gegend wie diese Route, aber als Rundtour`,
        hütte: `Führe diese Route über eine Hütte`,
        nebel: `Ähnliche Route aber höher über der Nebelgrenze`
      };
      AP.ai.open(prompts[m] || 'Berate mich zu dieser Route', { tour: t });
    }));
    AP.offline.tourState(t).then((s) => { const b = AP.$('#tOff span', el); if (b && s) b.textContent = 'Offline gespeichert'; });
    AP.$('#tChoose', el).onclick = () => {
      if (AP.mytour.active && AP.mytour.get()?.key === t.key) return AP.app.go('mytour');
      const v = T.cur.wx?.verdict, av = T.cur.ava, warn = [];
      if (av?.off && av.n >= 4) warn.push(`<b>Lawinengefahr Stufe ${av.n}.</b> Diese Tour führt durch ungesichertes Gelände. An diesem Tag besser verzichten.`);
      if (v?.level === 'r') warn.push(`<b>Wetter: eher verschieben.</b> ${AP.esc(v.reasons.join(' · '))}`);
      if (!warn.length) return AP.mytour.choose(t, date);
      AP.modal(`<h2 style="margin:0 0 8px">Wirklich diese Tour?</h2>${warn.map((w) => `<div class="notice danger" style="margin-top:8px">${AP.ic('alert')}<span>${w}</span></div>`).join('')}
        <div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Abbrechen</button><button class="btn primary grow" id="tChooseYes">Trotzdem wählen</button></div>`, (c, close) => { AP.$('#tChooseYes', c).onclick = () => { close(); AP.mytour.choose(t, date); }; });
    };
    AP.$$('#tLayers [data-ov]', el).forEach((c) => (c.onclick = () => { AP.haptic(5); T.layer(c.dataset.ov); }));
    const po = AP.$('#tPickOrigin', el); if (po) po.onclick = () => AP.discover.pickOrigin(() => { if (AP.app.view === 'tour' && T.cur?.t === t) T.render(el, { key }); });

    // Karte sofort mit Übersichtslinie, dann genaue Linie
    AP.map.showTours([]);
    AP.map.showRoute(t.g, t);
    AP.map.fit(t.g);
    T.drawFlow(el, t);
    T.drawMini(el, t, T.cur.coords || t.g);
    T.stops(t).then(() => { if (T.cur.t !== t) return; T.drawFlow(el, t); AP.map.showRoute(T.cur.coords || t.g, t); }).catch(() => {});
    // 3.73: Tag, Wetter und Anreise laden sofort, nicht erst wenn die genaue Linie da ist
    weather(el, t, date, null);
    if (o) chooseTravel(el, t, o, date);

    const avaCard = () => winter && AP.avalanche.along(t, { minEle: t.mn, maxEle: t.max, date }).catch(async (e) => { const pk = await AP.offline?.tourPack(t.key).catch(() => null); if (pk?.ava) return { ...pk.ava, offline: true }; throw e; }).then((res) => { const b = AP.$('#tAva', el); if (b) { b.innerHTML = AP.avalanche.cardHtml(res); AP.avalanche.bindCard?.(b, res); T.avaHint(el, t, res); } }).catch(() => { T.glance(el, t, { ava: { x: 1 } }); const b = AP.$('#tAva', el); if (b) b.innerHTML = `<div class="notice danger">${AP.ic('alert')}<span><b>Lawinenbulletin gerade nicht erreichbar.</b> Ohne aktuelles Bulletin keine Tour abseits gesicherter Wege planen. <a href="https://whiterisk.ch" target="_blank" rel="noopener noreferrer">Bulletin auf whiterisk.ch öffnen</a></span></div>`; });
    avaCard();
    // 3.64: Tag direkt in der Tour wählen (mit Wetter am höchsten Punkt pro Tag); Anreise, Wetter und Lawinen ziehen nach
    dayStrip(el, t, date, (d) => {
      date = d; T.cur.date = d; { const c = AP.$('#tChDay', el); if (c) c.textContent = `Tour ${AP.trip.when(d)} machen`; } T.cur.ava = null; T.cur.gl = { snow: T.cur.gl?.snow }; T.glance(el, t); T.drawSnow(el, t);
      AP.$('#tLate', el)?.remove();
      AP.$('#tWxDay', el).textContent = AP.fmtDay(noon(d));
      const os = AP.$('#tOffSeason .notice', el); if (os) os.hidden = !AP.data.offSeason(t, noon(d));
      AP.$('#tWx', el).innerHTML = '<div class="skeleton" style="height:180px"></div>';
      weather(el, t, date, null);
      if (o) chooseTravel(el, t, o, date);
      if (winter) { AP.$('#tAva', el).innerHTML = '<div class="skeleton" style="height:90px"></div>'; avaCard(); }
    });

    const coords = await T.geometry(t);
    if (AP.app.view !== 'tour' || T.cur.t !== t || !el.isConnected) return;
    T.cur.coords = coords;
    AP.map.showRoute(coords, t);
    AP.map.fit(coords);
    T.drawMini(el, t, coords);

    // Höhenprofil
    const cv = AP.$('#tProfile', el);
    const fallback = (t.p || []).map((h, i) => ({ d: (i / (t.p.length - 1)) * t.km * 1000, h, ll: t.g[Math.round((i / (t.p.length - 1)) * (t.g.length - 1))] }));
    if (fallback.length > 1) drawProfile(cv, fallback);
    const pkP = await AP.offline?.tourPack(t.key).catch(() => null);
    if (pkP?.prof?.length > 2 && T.cur.t === t) { T.cur.prof = pkP.prof; drawProfile(cv, pkP.prof); }
    (pkP?.prof?.length > 2 || navigator.onLine === false ? Promise.reject(new Error('offline')) : T.profile(coords)).then((prof) => { if (prof.length > 2) t.hpFine = prof.reduce((a, b) => (b.h > a.h ? b : a), prof[0]).ll; if (prof.length > 2 && T.cur.t === t) { T.cur.prof = prof; drawProfile(cv, prof); T.drawSnow(el, t); } }).catch(async () => {
      // offline: gespeichertes Profil aus dem Offline-Paket
      if (pkP?.prof?.length > 2 || T.cur.t !== t) return;
      const pk = await AP.offline.tourPack(t.key).catch(() => null);
      if (pk?.prof?.length > 2 && T.cur.t === t) { T.cur.prof = pk.prof; drawProfile(cv, pk.prof); T.drawSnow(el, t); }
    });

    T.glance(el, t);
    T.drawSnow(el, t);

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
      const marked = t.kind === 'winterhike' || (t.kind === 'snowshoe' && !t.sac);
      if (marked) { box.innerHTML = `<div class="notice info" style="margin-top:10px">${AP.ic('shield')}<span><b>Bleib auf dem markierten Weg.</b> Er führt durch ${list.length > 1 ? `${list.length} Wildruhezonen` : `die Wildruhezone ${AP.esc(String(list[0].wrz_name).replace(/\s*\(Nr\.[^)]*\)/, ''))}`}. Die Tiere brauchen im Winter Ruhe.</span></div>`; return; }
      box.innerHTML = `<div class="notice ${strict.length ? 'danger' : 'warn'}" style="margin-top:10px">${AP.ic('shield')}<span><b>Die Route führt durch ${list.length > 1 ? list.length + ' Wildruhezonen' : 'eine Wildruhezone'}.</b>
        ${list.slice(0, 4).map((a) => `<br>• ${AP.esc(String(a.wrz_name).replace(/\s*\(Nr\.[^)]*\)/, ''))} (${AP.esc(a.schutzs_de || '')}${a.schutzzeit ? ', ' + AP.esc(a.schutzzeit) : ''})${a.best_de && !/^andere bestimmung$/i.test(String(a.best_de).trim()) ? ': ' + AP.esc(a.best_de) : ''}`).join('')}
        <br>Nur die erlaubten Wege benutzen. Ebene «Wildruhezonen» unter Karte zeigt die Grenzen.</span></div>`;
    }).catch(() => {});

    // Hütten und Webcams
    const huts = AP.data.hutsNear(coords.filter((_, i) => i % Math.max(1, Math.ceil(coords.length / 300)) === 0), 350);
    if (huts.length) AP.$('#tHuts', el).innerHTML = `<h3>${AP.ic('hut')} Einkehren unterwegs</h3><div class="card">${huts.map((h) => `<div class="list-item"><div class="li-ic" style="background:#FFF1E6;color:#C2410C">${AP.ic('hut')}</div><div class="grow"><b>${AP.esc(h.name)}</b><small>${h.ele ? AP.fmtNum(h.ele) + ' m · ' : ''}${h.type === 1 ? 'Biwak, unbewartet' : 'Hütte / Berggasthaus'} · Öffnungszeiten prüfen</small></div>${AP.safeUrl(h.web) ? `<a href="${AP.esc(AP.safeUrl(h.web))}" target="_blank" rel="noopener noreferrer" aria-label="Webseite von ${AP.esc(h.name)}">${AP.ic('external', 18)}</a>` : ''}</div>`).join('')}</div>`;
    // 3.63: keine lange Webcam-Liste mehr, nur ein Knopf: Karte an der Route mit allen Webcams, selbst auswählen
    AP.webcams.nearby(AP.discover.highPoint(t), 20).then((cams) => {
      const box = AP.$('#tCams', el); if (!box || !cams.length) return;
      box.innerHTML = `<button type="button" class="t-cambtn" id="tCamBtn"><span class="tcb-ic">${AP.ic('camera', 20)}</span><span class="grow"><b>Webcams an der Route</b><small>${cams.length} Live-Kameras in der Nähe auf der Karte zeigen</small></span>${AP.ic('next', 16)}</button>`;
      AP.$('#tCamBtn', box).onclick = () => {
        AP.haptic?.(6);
        const line = coords && coords.length > 1 ? coords : [t.s, t.e];
        AP.app.go('map', { ll: AP.discover.highPoint(t) });
        setTimeout(() => {
          AP.map.showRoute?.(line, t);
          if (!AP.webcams.on) AP.webcams.toggle(true);
          if (!AP.wide()) AP.panel?.set?.('peek');
          // Ausschnitt so wählen, dass die Route und die nächsten Kameras sicher im Bild sind
          AP.map.fit?.([...line, ...cams.slice(0, 3).map((c) => c.ll)]);
          AP.toast('Tippe auf eine Kamera, um das Live-Bild zu sehen');
        }, 350);
      };
    });
  };

  function dayStrip(el, t, cur, onPick) {
    const box = AP.$('#tDays', el); if (!box) return;
    const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    const days = Array.from({ length: 10 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return { i, iso: AP.isoDate(d), top: i === 0 ? 'Heute' : i === 1 ? 'Morgen' : WD[d.getDay()], num: d.getDate() }; });
    let wx = [];
    // Für heute zu spät (ausser man ist mit dieser Tour schon unterwegs): der Tag bleibt sichtbar, ist aber als vorbei markiert
    const gone = AP.mytour.get()?.key !== t.key && AP.discover.tooLate(t, 0, 0);
    const draw = () => {
      if (!box.isConnected) return;
      const x0 = box.scrollLeft;
      box.innerHTML = days.map((d) => { const w = wx.find((x) => x.date === d.iso); return `<button type="button" class="day-card ${d.iso === cur ? 'on' : ''}${d.i === 0 && gone && d.iso !== cur ? ' gone' : ''}" data-i="${d.i}" aria-pressed="${d.iso === cur}"><em>${d.top}</em><b>${d.num}</b>${d.i === 0 && gone && d.iso !== cur ? '<small>zu spät</small>' : w && w.code != null ? `${AP.wxIcon(w.code, 'wxi sm')}<small class="num">${Math.round(w.tmax)}°</small><i class="td-dot ${w.risk}"></i>` : '<small class="muted">–</small>'}</button>`; }).join('');
      box.scrollLeft = x0;
      AP.$$('[data-i]', box).forEach((b) => (b.onclick = () => { const d = days[+b.dataset.i]; if (d.iso === cur) return; if (d.i === 0 && gone) return AP.toast(`Für heute ist es zu spät. Spätestens um ${AP.fmtTime(AP.dayplan.latest(t, d.iso))} hättest du losgehen müssen.`, 4500); AP.haptic(5); cur = d.iso; AP.discover.setDay(d.i); draw(); onPick(cur); }));
    };
    draw();
    const on = AP.$('.on', box); if (on) box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - 90);
    AP.weather.range(AP.discover.highPoint(t), t.max, 10).then((r) => { wx = r; draw(); }).catch(() => {});
  }

  // Anreise erst wählen: ÖV oder Auto (merkt sich die letzte Wahl)
  function chooseTravel(el, t, o, date) {
    const box = AP.$('#tTravel', el);
    if (!box) return;
    const mode = T.travelMode();
    if (T.cur?.t === t) { T.cur.way = null; T.cur.plan = null; T.cur.noOv = null; T._shift = null; }
    const seg = `<div class="seg" id="tMode" style="margin-bottom:10px"><button data-v="oev" class="${mode === 'oev' ? 'on' : ''}">${AP.ic('train', 16)} ÖV</button><button data-v="auto" class="${mode === 'auto' ? 'on' : ''}">${AP.ic('car', 16)} Auto</button></div>`;
    const bindSeg = () => AP.$$('#tMode button', box).forEach((b) => (b.onclick = () => { if (b.classList.contains('on')) return; AP.tour._picked = b.dataset.v; AP.store.set('travelMode', b.dataset.v); chooseTravel(el, t, o, date); if (T.cur?.t === t) { T.drawFlow(el, t); AP.map.showRoute(T.cur.coords || t.g, t); } }));
    if (!mode) { box.innerHTML = seg + `<p class="muted" style="margin:0">Wie kommst du hin? Wähle oben, dann zeige ich dir Verbindungen oder die Fahrt.</p>`; bindSeg(); return; }
    box.innerHTML = seg + '<div id="tTravelIn"><div class="skeleton" style="height:120px"></div></div>';
    bindSeg();
    const inner = AP.$('#tTravelIn', box);
    if (mode === 'auto') return car(inner, t, o, el, date);
    travel(el, t, o, date, inner).then((a) => {
      if (!inner.isConnected || !a?.arrive) return;
      // heute gewählt, aber zu spät: Anreise und Wetter sind von morgen, das muss auch so angeschrieben sein
      const wd = AP.$('#tWxDay', el); if (wd && a.date) wd.textContent = AP.fmtDay(new Date(a.date + 'T12:00'));
      weather(el, t, a.date || date, a);
    }).catch(() => { if (inner.isConnected) inner.innerHTML = '<div class="card muted">Verbindungen gerade nicht erreichbar. Bitte auf sbb.ch prüfen.</div>'; });
  }
  // Autofreie Ferienorte (Zufahrt nur mit Bahn oder Seilbahn)
  const CARFREE = [['Zermatt', 7.7491, 46.0207, 'Täsch'], ['Saas-Fee', 7.9273, 46.1083, 'Parkhaus am Dorfeingang'], ['Wengen', 7.9216, 46.6056, 'Lauterbrunnen'], ['Mürren', 7.8926, 46.559, 'Stechelberg oder Lauterbrunnen'], ['Gimmelwald', 7.8906, 46.5465, 'Stechelberg'], ['Rigi', 8.4851, 47.0567, 'Vitznau, Weggis oder Goldau'], ['Rigi Kaltbad', 8.4643, 47.0441, 'Weggis oder Vitznau'], ['Stoos', 8.6633, 46.9774, 'Schwyz-Schlattli oder Morschach'], ['Braunwald', 8.9998, 46.9406, 'Linthal'], ['Bettmeralp', 8.0626, 46.3909, 'Betten Talstation'], ['Riederalp', 8.0257, 46.3813, 'Mörel'], ['Fiescheralp', 8.1105, 46.4115, 'Fiesch'], ['Belalp', 7.9708, 46.3717, 'Blatten bei Naters'], ['Bettmeralp', 8.0626, 46.3909, 'Betten']];
  T.carFree = (ll) => CARFREE.find(([, x, y]) => AP.dist(ll, [x, y]) < 2500) || null;
  async function car(box, t, o, el, date) {
    const C = AP.cost, live = () => box.isConnected && T.cur?.t === t && T.travelMode() === 'auto', cur = T.cur;
    let rd = (await C.roads(o.ll, [t.s]).catch(() => [null]))[0], conn = null, base = null;
    if (!live() || T.cur !== cur) return;
    const cf = T.carFree(t.s), nocar = AP.discover.noCar?.(t), ab = !T.endsAtStart(t);
    // Start ohne Strasse: mit dem Auto bis zur Talstation, dann Bergbahn (Verbindung aus dem Fahrplan)
    if (cf || nocar || rd?.off > 400) {
      await T.stops(t);
      const from = t.ss && await AP.transit.originStop(o).catch(() => null);
      const cs = from ? await AP.transit.connections(from.id, t.ss.id, { date, time: '08:00', limit: 3 }).catch(() => []) : [];
      const c = cs.find((x) => C.lifts(x).length), l0 = c && C.lifts(c)[0];
      if (l0?.fromLl) { conn = { ...c, legs: c.legs.slice(c.legs.indexOf(l0.parts[0])) }; base = l0; rd = (await C.roads(o.ll, [l0.fromLl]).catch(() => [null]))[0]; }
    }
    let toCar = null;
    if (ab) {
      await T.stops(t);
      const tid = base?.fromId || t.ss?.id;
      if (tid && t.es && tid !== t.es.id) toCar = (await AP.transit.connections(t.es.id, tid, { date, time: '15:00', limit: 1 }).catch(() => []))[0] || null;
    }
    if (!live() || T.cur !== cur) return;
    const way = { mode: 'auto', date, road: rd, out: conn || (toCar ? { legs: [] } : null), back: toCar, one: ab, lo: conn ? C.lifts(conn) : [], legs: conn?.legs, toCar };
    T.cur.way = way;
    // Abfahrt und Ankunft mit dem Auto (samt Bergbahn, wenn es eine braucht), in halben Stunden verschiebbar
    {
      const ride = conn?.legs?.length ? Math.max(0, (new Date(conn.arr) - new Date(conn.legs[0].dep || conn.dep)) / 6e4) || 20 : 0, dr = Math.round((rd?.min || AP.discover.estCar(o, t)) + ride);
      const put = (time) => { cur.plan = AP.dayplan.byCar(t, o, date, time, dr); T.drawFlow(el, t); weather(el, t, date, { arrive: cur.plan.start }); };
      T._shift = (dir) => { const x = new Date(cur.plan.leave.getTime() + dir * 30 * 6e4); if (AP.isoDate(x) !== date || x.getHours() < 4) return AP.toast('Früher geht es an diesem Tag nicht'); if (x.getHours() > 20) return AP.toast('So spät lohnt sich die Fahrt nicht mehr'); put(AP.fmtTime(x)); };
      put(null);
    }
    const ll = base?.fromLl || t.s, [lon, lat] = ll, km = AP.discover.kmTo(o, t), min = AP.discover.estCar(o, t);
    const gm = `https://www.google.com/maps/dir/?api=1&origin=${o.ll[1]},${o.ll[0]}&destination=${lat},${lon}&travelmode=driving`;
    const park = `https://www.google.com/maps/search/Parkplatz/@${lat},${lon},15z`;
    box.innerHTML = `${(cf || nocar) && !base ? `<div class="notice warn" style="margin-bottom:8px">${AP.ic('alert')}<span><b>${cf ? `Autofreier Ort (${AP.esc(cf[0])}).` : 'Zum Start führt keine offene Strasse.'}</b> ${cf ? `Parkplatz bei der Talstation nutzen: ${AP.esc(cf[3])}. ` : ''}Weiter mit Bahn oder Seilbahn.</span></div>` : ''}<div class="card">
        <div class="row" style="gap:10px">${AP.ic('car', 22)}<div class="grow"><b>${rd ? `${AP.fmtMin(rd.min)} Fahrt, ${Math.round(rd.km)} km` : `Ca. ${AP.fmtMin(min)} Fahrt`}</b><div class="muted">${rd ? `ab ${AP.esc(o.name)}${base ? ` bis zur Talstation ${AP.esc(C.nice(base.from) || base.from)}` : ' bis zum Start'}, ohne Stau` : `${Math.round(km)} km Luftlinie ab ${AP.esc(o.name)}, geschätzt`}</div></div></div>
        <div class="row" style="gap:8px;margin-top:10px"><a class="btn sm grow" href="${gm}" target="_blank" rel="noopener">${AP.ic('route', 16)} Navigation</a><a class="btn sm grow" href="${park}" target="_blank" rel="noopener">${AP.ic('pin', 16)} Parkplatz suchen</a></div>
        <p class="muted" style="margin:8px 0 0">${ab ? (toCar ? `Die Tour endet in ${AP.esc(t.es.name)}. Zurück zum Auto fährst du mit ÖV, zum Beispiel um ${AP.fmtTime(toCar.dep)} in ${AP.fmtMin(toCar.min)}.` : 'Die Tour endet nicht beim Start. Für das Auto ist eine Rundtour oder Hin und zurück besser.') : base ? 'Die Bergbahn bringt dich wieder zum Auto hinunter.' : 'Start und Ziel am gleichen Ort: du kommst wieder bei deinem Auto an.'}</p>
      </div><div id="tCost"></div>`;
    T.drawCost(el, t);
    if (way.out) liftHours(el, t, way);
  }
  // Platz eines Datums in der Tagesleiste (0 = heute), -1 wenn es ausserhalb liegt
  const dayIdx = (d) => { const i = Math.round((new Date(AP.isoDate(new Date(d)) + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5); return i >= 0 && i < 10 ? i : -1; };
  // 3.64: Hin- und Rückfahrt zu einer Tour an einem Tag, dazu die letzte Verbindung zurück
  // before = Verbindung, vor der man fahren möchte («Früher»)
  T.trip = async (t, o, date, time, before) => {
    let netErr = false;
    const from = await AP.transit.originStop(o).catch(() => { netErr = true; return null; });
    const ask = (tm, limit) => AP.transit.connections(from.id, t.ss.id, { date, time: tm, limit }).catch(() => { netErr = true; return []; });
    let outC = [], none = false;
    if (from && before) {
      for (const h of [1, 2.5, 5]) {
        const b = new Date(before), x = new Date(b.getTime() - h * 36e5), t0 = AP.isoDate(x) === date ? AP.fmtTime(x) : '00:01';
        outC = (await ask(t0, 6)).filter((c) => c.dep < before && c.dep.slice(0, 10) === date).sort((p, q) => (p.dep < q.dep ? 1 : -1));
        if (outC.length || t0 === '00:01') break;
      }
      none = !outC.length;
    } else if (from) {
      outC = await ask(time, 4);
      const best = AP.dayplan.pick(outC), later = outC.later;
      if (best) { outC = [best, ...outC.filter((c) => c !== best)]; outC.later = later; }
    }
    if (none) return { none: true, netErr };
    const first = outC[0];
    const arrive = first ? new Date(first.arr) : null;
    // Ende der Wanderung: Ankunft + Weg zum Start + Gehzeit + 20 % Pausen; danach noch zur Haltestelle
    const wIn = AP.transit.walkMin(t.ss.d), wOut = AP.transit.walkMin(t.es.d);
    const endT = arrive ? new Date(arrive.getTime() + (wIn + AP.data.time(t) * 1.2) * 60e3) : null;
    const stopT = endT ? new Date(endT.getTime() + wOut * 60e3) : null;
    let back = [], late = [];
    if (endT) {
      [back, late] = await Promise.all([
        AP.transit.connections(t.es.id, from.id, { date: AP.isoDate(stopT), time: AP.fmtTime(stopT), limit: 3 }).catch(() => []),
        AP.transit.lastBack(t.es.id, from.id, date).catch(() => [])
      ]);
      // Nach der letzten Fahrt liefert der Fahrplan die erste vom nächsten Morgen: das ist keine Rückreise am selben Tag
      const nx = new Date(date + 'T12:00'); nx.setDate(nx.getDate() + 1);
      const end = AP.isoDate(nx) + 'T03:00', later = back.later;
      back = back.filter((c) => String(c.dep || '').slice(0, 16) < end);
      back.later = back.length ? null : later || null;
    }
    const last = late[late.length - 1] || null;
    const c = (x) => ({ dep: x.dep, arr: x.arr, from: x.from, to: x.to, tr: x.transfers || 0 });
    if (first) {
      const seen = new Set();
      t.trip = {
        date, home: o.name, homeId: from.id, homeLl: from.ll || o.ll, esId: t.es.id, ssId: t.ss.id, wIn, wOut, at: Date.now(), out: c(first),
        back: back.concat(late).filter((x) => (seen.has(x.dep) ? false : seen.add(x.dep))).sort((a, b) => (a.dep < b.dep ? -1 : 1)).map(c), last: last ? c(last) : null
      };
    }
    return { from, outC, first, arrive, endT, stopT, wOut, back, last, netErr };
  };
  async function travel(el, t, o, date, boxIn, opt = {}) {
    const box = boxIn || AP.$('#tTravel', el);
    await T.stops(t);
    if (!t.ss || !t.es) { box.innerHTML = `<div class="card muted">Keine ÖV-Haltestelle in der Nähe gefunden. Anreise bitte auf sbb.ch planen.</div>`; return { date }; }
    const now = new Date(), isToday = date === AP.isoDate(now);
    const est = AP.discover.estOev(o, t);
    let time = opt.time || AP.dayplan.leave(t, date, est);
    let lateToday = false;
    if (isToday && AP.discover.tooLate(t, 60, 0)) {
      lateToday = true;
      const tm = new Date(); tm.setDate(tm.getDate() + 1);
      date = AP.isoDate(tm); time = opt.time || AP.dayplan.leave(t, date, est);
    }
    const res = await T.trip(t, o, date, time, opt.before);
    if (res.none) { AP.toast(res.netErr ? 'Fahrplan gerade nicht erreichbar' : 'An diesem Tag fährt nichts früher'); return { none: true }; }
    if (!box.isConnected) return null;
    const { from, outC, first, arrive, endT, stopT, wOut, back, last, netErr } = res;
    if (T.cur?.t === t) {
      T.cur.plan = first ? AP.dayplan.fromTrip(t, t.trip) : null;
      T.cur.noOv = !first && !netErr ? { later: outC.later || null } : null;
      T._shift = async (dir, btn) => {
        if (!first || T.cur?.t !== t) return;
        AP.$$('[data-dep]', el).forEach((b) => (b.disabled = true));
        const x = new Date(new Date(first.dep).getTime() + 6e4);
        const a = await travel(el, t, o, date, box, dir < 0 ? { before: first.dep } : { time: AP.fmtTime(x) }).catch(() => null);
        if (a?.arrive) weather(el, t, a.date, a);
        else T.drawFlow(el, t);
      };
    }
    // Gewählte Tour unter «Meine»: Hin- und Rückfahrt dort auch ohne Netz zeigen
    AP.mytour.tripFrom(t, date);
    // letzte Verbindung: wie viel Reserve bleibt, und wann man spätestens loslaufen muss
    const spare = last && endT ? (new Date(last.dep) - stopT) / 60e3 : null;
    const goBy = last ? new Date(new Date(last.dep).getTime() - (AP.data.time(t) * 1.2 + wOut + 10) * 60e3) : null;
    // echte Verkehrsmittel für «So läuft die Tour» und die Haltestellen auf der Karte
    {
      const rides = (c) => (c?.legs || []).filter((l) => l.kind === 'ride');
      const oR = rides(first), bR = rides(back[0]);
      t.flow = {
        outKinds: oR.map((l) => fromPk(l.pk)), backKinds: bR.map((l) => fromPk(l.pk)),
        upKind: oR.length ? fromPk(oR[oR.length - 1].pk) : null, downKind: bR.length ? fromPk(bR[0].pk) : null,
        outLine: first ? `${AP.fmtTime(first.dep)} ab ${first.from || ''}, ${first.transfers ? first.transfers + '× umsteigen' : 'direkt'}` : '',
        backLine: back[0] ? `z. B. ${AP.fmtTime(back[0].dep)}` : ''
      };
      if (T.cur?.t === t) { T.drawFlow(el, t); AP.map.showRoute(T.cur.coords || t.g, t); T.drawMini(el, t, T.cur.coords || t.g); }
    }
    box.innerHTML = `
      ${lateToday ? `<div class="notice warn" style="margin-bottom:10px">${AP.ic('clock')}<span>Für heute ist diese Tour zu lang, du kämst erst im Dunkeln an. Hier die Verbindungen für <b>morgen früh</b>.</span></div>` : ''}
      <div class="card">
        <div class="row" style="justify-content:space-between"><b>Hin: ${AP.esc(o.name)} → ${AP.esc(t.ss.name)}</b></div>
        ${outC.length ? AP.transit.connHtml(outC[0]) + (outC.length > 1 ? `<details class="more-conn"><summary>Weitere Verbindungen</summary>${outC.slice(1, 4).map(AP.transit.connHtml).join('')}</details>` : '') : `<p class="muted">${netErr ? 'Fahrplan gerade nicht erreichbar. Unten kannst du direkt bei der SBB nachsehen.' : outC.later ? `<b>An diesem Tag fährt keine Verbindung mehr dorthin.</b> Die nächste fährt am ${AP.transit.whenTxt(outC.later)}.` : 'Keine Verbindung gefunden.'}</p>${outC.later && dayIdx(outC.later.dep) > 0 ? `<button type="button" class="btn sm primary" id="tLater" style="margin-top:8px">Diesen Tag wählen</button>` : ''}`}
        ${t.ss.d > 150 ? `<p class="muted" style="margin:6px 0 0">${AP.fmtNum(t.ss.d)} m von der Haltestelle bis zum Start.</p>` : ''}
        <a class="btn sm ghost" style="margin-top:8px" href="${AP.transit.sbbLink(from || o, t.ss, date, time)}" target="_blank" rel="noopener">${AP.ic('external', 16)} Billett bei SBB</a>
      </div>
      <div class="card">
        <b>Zurück: ${AP.esc(t.es.name)} → ${AP.esc(o.name)}</b>
        ${endT && (AP.isoDate(endT) !== date || endT.getHours() + endT.getMinutes() / 60 > AP.discover.sunsetHour(endT)) ? `<div class="notice danger" style="margin-top:8px">${AP.ic('alert')}<span>Mit dieser Verbindung wärst du erst nach dem Eindunkeln am Ziel. Früher starten oder einen anderen Tag wählen.</span></div>` : ''}
        ${endT ? `<p class="muted" style="margin:4px 0 0">Mit ${AP.fmtMin(AP.data.time(t))} Gehzeit und Pausen bist du etwa um ${AP.fmtTime(endT)} am Ziel${wOut ? `, um ${AP.fmtTime(stopT)} bei der Haltestelle (${AP.fmtNum(Math.round(t.es.d / 10) * 10)} m Luftlinie)` : ''}.</p>` : ''}
        ${back.length ? AP.transit.connHtml(back[0]) + (back.length > 1 ? `<details class="more-conn"><summary>Weitere Verbindungen</summary>${back.slice(1).map(AP.transit.connHtml).join('')}</details>` : '') : first ? `<div class="notice danger" style="margin-top:8px">${AP.ic('alert')}<span>${last ? `<b>Die letzte Verbindung fährt schon um ${AP.fmtTime(last.dep)}.</b> Früher starten oder eine Übernachtung einplanen.` : back.later ? `<b>An diesem Tag fährt nichts mehr zurück.</b> Die nächste Verbindung ab ${AP.esc(t.es.name)} fährt erst am ${AP.transit.whenTxt(back.later)}. Anderen Tag wählen oder zu einer anderen Haltestelle wandern.` : 'Zu dieser Zeit fährt keine Verbindung mehr zurück. Früher starten oder eine Übernachtung einplanen.'}</span></div>` : '<p class="muted">Die Rückreise erscheint, sobald die Hinfahrt bekannt ist.</p>'}
        ${back.length && last ? (spare < 60 ? `<div class="notice warn" style="margin-top:8px">${AP.ic('clock')}<span><b>Wenig Reserve:</b> Die letzte Verbindung fährt um ${AP.fmtTime(last.dep)}. Spätestens um ${AP.fmtTime(goBy)} loslaufen.</span></div>` : `<p class="muted" style="margin:8px 0 0">Letzte Verbindung des Tages: <b>${AP.fmtTime(last.dep)}</b>. Dafür spätestens um ${AP.fmtTime(goBy)} loslaufen.</p>`) : ''}
      </div>
      <div id="tCost"></div>`;
    if (first && box.isConnected && T.cur?.t === t && T.travelMode() === 'oev') { const way = (T.cur.way = { mode: 'oev', date, out: first, back: back[0] || null, one: !T.endsAtStart(t) }); T.drawCost(el, t); liftHours(el, t, way); }
    const lt = AP.$('#tLater', box); if (lt) lt.onclick = () => AP.$(`#tDays [data-i="${dayIdx(outC.later.dep)}"]`)?.click();
    return { arrive, endT, date, lateToday };
  }

  async function weather(el, t, date, a) {
    const box = AP.$('#tWx', el);
    if (!box) return;
    const hp = AP.discover.highPoint(t), tok = (box._tok = (box._tok || 0) + 1);
    let stale = null;
    try {
      const w = await AP.weather.hourly(hp, t.max, date).catch(async (e) => {
        // ohne Netz: letzter gespeicherter Stand aus dem Offline-Paket
        const pk = await AP.offline?.tourPack(t.key).catch(() => null);
        if (pk?.wx?.hours?.length) { stale = pk.wx; return pk.wx; }
        throw e;
      });
      const beg = a?.arrive || new Date(new Date(date + 'T' + AP.dayplan.leave(t, date, 0)).getTime() + 10 * 6e4), fin = new Date(beg.getTime() + AP.dayplan.walk(t) * 6e4);
      const fromHr = Math.max(5, Math.min(20, new Date(beg.getTime() + 15 * 6e4).getHours())), toHr = Math.max(fromHr, AP.isoDate(fin) !== AP.isoDate(beg) ? 21 : Math.min(21, fin.getHours()));
      if (box._tok !== tok) return; // inzwischen anderer Tag gewählt
      const v = AP.weather.verdict(w.hours, fromHr, toHr);
      if (!v) throw new Error('kein Wetter');
      if (AP.data.offSeason(t, date)) { if (v.level === 'g') v.level = 'y'; v.reasons.unshift('Sommerweg im Winter: Schnee und Eis möglich'); }
      if (!t.winter && v.fl < (t.max || 0) - 200) { if (v.level === 'g') v.level = 'y'; v.reasons.push('Nullgradgrenze unter dem höchsten Punkt'); }
      const lvl = { g: ['Wetter gut', 'g'], y: ['Wetter: mit Vorsicht', 'y'], r: ['Wetter: eher verschieben', 'r'] }[v?.level || 'y'];
      const sunrise = w.sunrise ? new Date(w.sunrise).getHours() + new Date(w.sunrise).getMinutes() / 60 : 7;
      const sunsetH = w.sunset ? new Date(w.sunset).getHours() + new Date(w.sunset).getMinutes() / 60 : 18;
      const mid = w.hours.find((h) => h.hr === Math.round((fromHr + toHr) / 2)) || w.hours[12];
      const sunset = w.sunset ? new Date(w.sunset) : null;
      const latest = AP.dayplan.latest(t, date);
      box.innerHTML = `
        <div class="card">
          <div class="wx-verdict">${AP.wxIcon(mid?.code)}<div class="grow"><div class="row" style="gap:8px"><span class="ampel ${lvl[1]}"></span><b>${lvl[0]}</b></div>
            <div class="muted">${AP.esc((v?.reasons || []).join(' · '))}</div></div></div>
          <div class="label">Stunden am höchsten Punkt${t.max ? ` (${AP.fmtNum(t.max)} m)` : ''} <span class="muted" style="font-weight:500">· markiert: deine Zeit ${AP.fmtTime(beg)} bis ${AP.fmtTime(fin)} · Wind = Böen in km/h</span></div>
          <div class="hours">${w.hours.filter((h) => h.hr >= 6 && h.hr <= 21).map((h) => `<div class="hour ${h.hr >= fromHr && h.hr <= toHr ? 'walk' : ''}"><span class="num">${h.hr} Uhr</span>${AP.wxIcon(h.code, h.hr + 0.5 < sunrise || h.hr + 0.5 > sunsetH ? 'wxi night' : 'wxi')}<b class="num">${Math.round(h.temp)}°</b><span class="num hr-pp">${AP.ic('drop', 12)}${Math.round(h.pp ?? 0)}%</span><span class="num muted hr-g">${AP.ic('wind', 12)}${Math.round(h.gust ?? 0)}</span></div>`).join('')}</div>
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
          <p class="muted" style="margin:10px 0 0">Prognose: MeteoSchweiz-Modell ICON-CH über Open-Meteo${t.max ? `, für ${AP.fmtNum(t.max)} m Höhe gerechnet` : ''}.</p>
        </div>`;
      if (T.cur?.t === t) T.cur.wx = { verdict: v, uv: w.uv, fl: v.fl };
      T.glance(el, t, { sun: sunset ? sunsetH : null, wx: { l: v.level, x: { g: 'gut', y: 'mit Vorsicht', r: 'eher schlecht' }[v.level] } });
      applyAva(el, t);
    } catch {
      if (box._tok !== tok) return;
      T.glance(el, t, { wx: { l: 'q', x: 'nicht erreichbar' } });
      box.innerHTML = `<div class="card muted">Wetter gerade nicht verfügbar. Bitte vor dem Start auf MeteoSchweiz prüfen.</div>`;
    }
  }

  // Lawinenstufe gehört zur Gesamtbeurteilung: Wetter-Ampel nie grün, wenn abseits gesicherter Wege Stufe 3+ gilt
  // (wird nach jedem Neuzeichnen des Wetters nochmals angewendet, sonst stand dort wieder «Wetter gut»)
  function applyAva(el, t) {
    const av = T.cur?.t === t ? T.cur.ava : null;
    if (!av || av.n < 3 || !av.off) return;
    const wx = AP.$('#tWx', el), amp = wx && AP.$('.ampel', wx);
    if (!amp || amp.dataset.ava) return;
    amp.dataset.ava = '1';
    const red = av.n >= 4 || amp.classList.contains('r');
    amp.className = 'ampel ' + (red ? 'r' : 'y');
    const lab = amp.nextElementSibling; if (lab) lab.textContent = red ? 'Eher verschieben' : 'Nur mit Erfahrung';
    const why = AP.$('.wx-verdict .muted', wx); if (why) why.textContent = `Lawinengefahr Stufe ${av.n} in deinen Höhen` + (why.textContent ? ' · ' + why.textContent : '');
  }
  T.avaHint = (el, t, res) => {
    const n = (res?.tr || (Number.isFinite(res?.maxEle) ? null : res?.r))?.n || 0;
    T.glance(el, t, { ava: { n } });
    if (t.kind === 'skitour' || (t.kind === 'snowshoe' && t.sac)) AP.$$('#tAva p.muted', el).forEach((p) => { if (/Signalisierte Winterwander/.test(p.textContent)) p.textContent = 'Quelle: SLF-Lawinenbulletin. Diese Route ist nicht signalisiert und nicht gesichert: Gelände, Hänge und Exposition selbst beurteilen.'; });
    if (n < 2) return;
    const off = t.kind === 'skitour' || (t.kind === 'snowshoe' && t.sac);
    if (T.cur?.t === t) T.cur.ava = { n, off };
    applyAva(el, t);
    if (n >= 3 && off) AP.$('#tAva', el)?.insertAdjacentHTML('afterbegin', `<div class="notice danger" style="margin-bottom:8px">${AP.ic('alert')}<span><b>Lawinengefahr ${n >= 4 ? 'gross' : 'erheblich'} (Stufe ${n}).</b> Auch bei gutem Wetter: Diese Tour führt durch ungesichertes Gelände. Nur mit Lawinenausbildung und Notfallausrüstung, sonst verzichten.</span></div>`);
  };

  // GPX: alle Punkte der Linie, Höhe je Punkt aus dem Profil (entlang der kumulierten Distanz)
  T.gpxXml = (name, coords, eles, times) => {
    const pts = coords.map((c, i) => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${eles && Number.isFinite(eles[i]) ? `<ele>${eles[i].toFixed(1)}</ele>` : ''}${times?.[i] ? `<time>${new Date(times[i]).toISOString()}</time>` : ''}</trkpt>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="All in Alps ${AP.VERSION}" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${AP.esc(name)}</name></metadata><trk><name>${AP.esc(name)}</name><trkseg>${pts.join('\n')}</trkseg></trk></gpx>`;
  };
  T.download = async (name, xml, ext = 'gpx', type = 'application/gpx+xml') => {
    const file = (String(name).replace(/[^\wäöüÄÖÜ -]/g, '').trim().replace(/\s+/g, '-') || 'Route') + '.' + ext;
    // 3.60: in der Android-App als Datei speichern und über «Teilen» weitergeben (Mail, WhatsApp, Drive, Uhr-App …)
    const C = window.Capacitor;
    if (AP.isNative && C?.registerPlugin && (!C.isPluginAvailable || (C.isPluginAvailable('Filesystem') && C.isPluginAvailable('Share')))) {
      try {
        const FS = C.registerPlugin('Filesystem'), SH = C.registerPlugin('Share');
        const w = await FS.writeFile({ path: file, data: xml, directory: 'CACHE', encoding: 'utf8' });
        await SH.share({ title: file, files: [w.uri], dialogTitle: ext === 'gpx' ? 'GPX teilen' : 'In den Kalender' }).catch((e) => { if (!/cancel/i.test(String(e?.message || e))) throw e; });
        return;
      } catch (e) { console.warn('GPX teilen:', e); }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xml], { type }));
    a.download = file;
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
