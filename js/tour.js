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
  const lenOf = (g) => { const c = AP.data.cum(g); return c[c.length - 1] || 0; };
  /* Passt die live geholte Linie zur geprüften Linie im Katalog? In den SAC-Daten hängen oft Varianten am selben Eintrag.
     Aneinandergereiht gab das Sprünge von 1 bis 3 km und bis zur doppelten Länge, im Profil, im GPX und unterwegs. */
  T.fits = (line, f) => line?.length > 1 && f?.length > 1 && Math.abs(lenOf(line) - lenOf(f)) <= lenOf(f) * 0.06 + 150 && maxSeg(line) <= Math.max(200, maxSeg(f) * 1.2) && AP.dist(line[0], f[0]) < 300;
  // Rundweg in derselben Richtung wie im Katalog, damit Profil und Schritte stimmen
  const sameWay = (line, f) => { const a = AP.data.along(line, 0.25), b = AP.data.along(f, 0.25), c = AP.data.along(f, 0.75); return a && b && c && AP.dist(a, c) + 50 < AP.dist(a, b) ? line.slice().reverse() : line; };
  async function geomRaw(t) {
    if (t.own) return t.coords || t.g;
    // Offline gespeichert oder kein Netz: sofort die gespeicherte Linie (kein Warten bei schwachem Empfang)
    const pk0 = await AP.offline?.tourPack(t.key).catch(() => null);
    if (pk0?.coords?.length > 1) return pk0.coords;
    if (!LAYER[t.l]) { const f = await AP.data.fine(t); return maxSeg(f) > 120 ? T.snapTrail(t, f) : f; }
    const f = await AP.data.fine(t);
    if (navigator.onLine === false) return f;
    try {
      const d = await AP.fetchJSON(`${API}/api/MapServer/${LAYER[t.l]}/${encodeURIComponent(t.id)}?geometryFormat=geojson&sr=4326&lang=de`, { ttl: 864e5 });
      const g = d.feature.geometry;
      const parts = linesOf(g);
      let line = chain(parts.map((p) => p.map((c) => [c[0], c[1]])));
      // Richtung wie im Katalog (Start A)
      if (line.length && AP.dist(line[0], t.s) > AP.dist(line[line.length - 1], t.s)) line.reverse();
      // Bei Hin-und-zurück ohne genaue Linie enthält der Katalog schon den Rückweg
      const ref = t.retour && f?.length > 2 && AP.dist(f[0], f[f.length - 1]) < 300 ? f.slice(0, (f.length + 1) >> 1) : f;
      return T.fits(line, ref) ? sameWay(line, ref) : f;
    } catch {
      return f; // ohne Netz: die Linie aus dem Katalog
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
  // Wildruhezonen (BAFU) entlang der Route, auf 10 m genau
  T.wildlife = async (coords) => {
    const lv = AP.closed.simplify(coords.map((c) => AP.toLV95(c[0], c[1])), 8), hit = new Map(); let failed = false;
    for (let i = 0; i < lv.length - 1; i += 139) await AP.closed.identify(lv.slice(i, i + 140), 'ch.bafu.wrz-wildruhezonen_portal', 10).then((rs) => rs.forEach((r) => r.p.wrz_name && hit.set(r.id, r.p))).catch(() => { failed = true; });
    return Object.assign([...hit.values()], { failed });
  };

  // Haltestellen an Start und Ziel (falls im Katalog keine nahe genug war: live suchen)
  T.stops = async (t) => {
    // Aus der amtlichen Liste kommt, ob dort ein Bus, Zug oder eine Bahn hält, auch ohne Netz
    if (!AP.map.stopKinds) await AP.map.loadStops?.().catch(() => {});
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
  /* Reihenfolge: für diese Tour und diesen Tag gewählt, dann der gemerkte Plan, dann die letzte Wahl.
     T._mode setzt auch travel(): Geht es an diesem Tag mit dem ÖV nicht auf, mit dem Auto aber schon, nimmt der Plan das Auto. */
  const dayId = (t, date) => t.key + '|' + date;
  T.travelMode = () => {
    const C = T.cur, p = C && AP.mytour?.get?.();
    if (C && T._mode?.id === dayId(C.t, C.date)) return T._mode.v;
    if (p?.mode && p.key === C.t.key && p.date === C.date && AP.discover?.mode?.() === 'any') return p.mode;
    return T.usual();
  };
  T.usual = () => T._picked || (['oev', 'auto'].includes(AP.discover?.mode?.()) ? AP.discover.mode() : AP.store.get('travelMode', null) || (AP.home() ? 'oev' : null));
  T.endsAtStart = AP.data.atStart;
  // 3.76: Uhrzeiten aus dem Tagesplan vor jeder Zeile, dazu früher oder später losfahren
  const planOf = (t) => (T.cur?.t === t && !onFoot(t).over ? T.cur.plan : null);
  const onFoot = (t, date = T.cur?.t === t ? T.cur.date : null) => AP.dayplan.foot(t, T.travelMode() === 'auto', date);
  const nightRow = (T.nightRow = (t, date) => { const f = onFoot(t, date); return f.long ? `<p class="dp-foot y">${AP.ic('clock', 17)}<span><b>Zu lang für einen Tag.</b> Mit Pausen sind es ca. ${AP.fmtMin(f.min)} zu Fuss.${t.l === 'ht' ? ' Übernachte in der Hütte und geh am nächsten Tag zurück. Ob sie offen ist und Platz hat, vorher anfragen.' : ''}</span></p>` : f.night ? `<p class="dp-foot y">${AP.ic('clock', 17)}<span><b>Nur mit Übernachtung.</b> ${t.z?.h ? 'Der Start ist bei der Hütte: am Vortag hinauf, am Morgen los.' : t.z?.eh ? 'Das Ziel ist die Hütte: zurück geht es am nächsten Tag.' : `Mit dem Weg zum Start und zurück sind es ca. ${AP.fmtMin(f.min)} zu Fuss, zu viel für einen Tag.`}</span></p>` : ''; });
  const tm = (p, d) => (p ? `<time>${d ? AP.fmtTime(d) : ''}</time>` : '');
  const stepRow = (p) => (p ? `<div class="dp-step"><button type="button" data-dep="-1" aria-label="Früher losfahren">${AP.ic('back', 15)} Früher</button><label class="dp-time-lbl" title="Abfahrtszeit antippen zum manuellen Ändern"><input type="time" class="dp-time-in num" id="depTimeIn" value="${AP.fmtTime(p.leave)}" aria-label="Abfahrtszeit manuell einstellen" /><span>Abfahrt (tippen)</span></label><button type="button" data-dep="1" aria-label="Später losfahren">Später ${AP.ic('next', 15)}</button></div>` : '');
  const topRow = (t, p) => (p?.top ? `<div class="fl">${tm(p, p.top)}<span class="fl-ic">${AP.ic('peak', 18)}</span><div><b>Oben${t.max ? ` auf ${AP.fmtNum(t.max)} m` : ''}</b><small>${p.turn ? (p.turn < p.top ? 'dafür reicht der Tag nicht' : `spätestens um ${AP.fmtTime(p.turn)} umkehren`) : 'höchster Punkt der Tour'}</small></div></div>` : '');
  const endRow = (t, p) => (p ? `<div class="fl">${tm(p, p.end)}<span class="fl-ic">${AP.ic('flag', 18)}</span><div><b>Am Ziel</b><small>mit Pausen gerechnet, Sonnenuntergang ${AP.fmtTime(p.set)}</small></div></div>` : '');
  // Langer Fussweg zwischen Haltestelle oder Auto und der Tour: eigene Zeilen, damit man ihn nicht übersieht
  // Bergbahnen ohne Fahrplan haben eine eigene Zeile, auch wenn die Fahrt kurz ist
  const liftAsk = (q) => `<br>Steht nicht im Fahrplan. <a href="${AP.cost.liftLink(q[1])}" target="_blank" rel="noopener">Betrieb und Preis ansehen</a>`;
  const innRow = (t, p, car) => {
    const m = AP.data.inn(t, car), z = t.z || {}, q = AP.data.lift(t), nm = (x) => AP.esc(AP.cost.nice(x));
    if (q) return `<div class="fl">${tm(p, p && new Date(p.start - m * 6e4))}<span class="fl-ic lift">${AP.ic('cable', 18)}</span><div><b>Mit der Bergbahn nach ${nm(q[1])}</b><small>ab ${nm(q[0])}, mit Wegen ca. ${AP.fmtMin(m)}${liftAsk(q)}</small></div></div>`;
    if (m < 15) return '';
    return `<div class="fl">${tm(p, p && new Date(p.start - m * 6e4))}<span class="fl-ic">${AP.ic('walk', 18)}</span><div><b>${z.h ? 'Zustieg zur Hütte' : 'Zu Fuss zum Start'}</b><small>ca. ${AP.fmtMin(m)}${z.h ? ` bis ${AP.esc(z.h)}` : ''}${z.k && AP.data.get(z.k) ? ` · <button type="button" class="linkb" data-appr="${z.k}">Zustieg ansehen</button>` : ''}</small></div></div>`;
  };
  const outRow = (t, p, car, lift) => {
    const m = AP.data.out(t, car), z = t.z || {}, q = AP.data.lift(t, true), nm = (x) => AP.esc(AP.cost.nice(x));
    if (q) return `<div class="fl">${tm(p, p?.end)}<span class="fl-ic lift">${AP.ic('cable', 18)}</span><div><b>${z.b ? 'Auf dem gleichen Weg zurück, dann mit der Bergbahn' : 'Mit der Bergbahn hinunter'}</b><small>${nm(q[1])} bis ${nm(q[0])}, mit Wegen ca. ${AP.fmtMin(m)}. Letzte Talfahrt nicht verpassen.${q === AP.data.lift(t) ? '' : liftAsk(q)}</small></div></div>`;
    if (m < 15) return '';
    return `<div class="fl">${tm(p, p?.end)}<span class="fl-ic">${AP.ic('walk', 18)}</span><div><b>${lift ? 'Zu Fuss zurück zur Bergbahn' : car ? 'Zu Fuss zurück zum Auto' : 'Zu Fuss zur Haltestelle'}</b><small>ca. ${AP.fmtMin(m)}${z.b ? ' auf dem gleichen Weg' : !car && t.es?.name ? ` bis ${AP.esc(t.es.name)}` : ''}</small></div></div>`;
  };
  const homeRow = (p) => (p?.home ? `<div class="fl">${tm(p, p.home)}<span class="fl-ic">${AP.ic('home', 18)}</span><div><b>Wieder in ${AP.esc(AP.home()?.name || 'zu Hause')}</b><small>${AP.fmtMin(Math.round((p.home - p.leave) / 6e4))} von Tür zu Tür</small></div></div>` : '');
  const foot = (t, p) => {
    if (!p) return '';
    const l = AP.dayplan.light(p);
    if (l.l === 'r') return `<p class="dp-foot r">${AP.ic('alert', 17)}<span>${AP.dayplan.dark(p)} ${p.oev && AP.check.carOnly(t, T.cur?.date) ? 'Mit dem Auto reicht es.' : p.start - p.rise < 45 * 6e4 ? 'Wähle eine kürzere Tour oder einen längeren Tag.' : p.leave.getHours() < 6 ? 'Wähle eine kürzere Tour.' : 'Fahr früher los oder wähle eine kürzere Tour.'}</span></p>`;
    return l.l === 'y' ? `<p class="dp-foot y">${AP.ic('clock', 17)}<span><b>Wenig Reserve:</b> ${AP.fmtMin(Math.max(1, p.spare))} bis zum Eindunkeln. Nimm eine Stirnlampe mit.</span></p>` : '';
  };
  // Mit dem Auto: keine Haltestellen, sondern Parkplatz beim Start und zurück zum Auto
  // «Beides»: Im Kopf des Plans wechselt man zwischen ÖV und Auto. Sonst steht dort nur, womit gerechnet wird
  const wayTag = (tag) => {
    const m = T.travelMode(); if (AP.discover.mode() !== 'any' || !AP.home() || !m) return tag;
    return `<span class="fl-way" role="group" aria-label="Anreise">${[['oev', 'train', 'ÖV'], ['auto', 'car', 'Auto']].map(([v, ic, n]) => `<button type="button" data-by="${v}" class="${m === v ? 'on' : ''}" aria-pressed="${m === v}">${AP.ic(ic, 15)}${n}</button>`).join('')}</span>`;
  };
  // Endet die Tour nicht beim Auto: mit ÖV zurück, passend zur Ankunft am Ziel
  const toCarRow = (t, p, w) => {
    const c = w?.toCar, r = w ? w.ride : t.es ? 'wait' : '';
    const [h, x] = c ? ['Mit ÖV zurück zum Auto', `ab ${AP.esc(t.es.name)}${p ? '' : `, z. B. ${AP.fmtTime(c.dep)}`}, ${AP.fmtMin(c.min)}`]
      : r === 'none' ? ['Kein ÖV zurück zum Auto', 'Nach deiner Ankunft fährt an diesem Tag nichts mehr. Fahr früher los oder wähle eine Rundtour.']
      : r === 'err' ? ['Mit ÖV zurück zum Auto', 'Fahrplan gerade nicht erreichbar. Prüfe die Rückfahrt vorher auf sbb.ch.']
      : r === 'near' ? ['Zurück beim Auto', 'Die Tour endet bei der Talstation']
      : r === 'wait' ? ['Mit ÖV zurück zum Auto', 'Verbindung wird gesucht'] : ['Endet nicht beim Auto', 'Für das Auto besser eine Rundtour wählen'];
    return `${c ? outRow(t, p, false) + (w.out ? liftRows(true) : '') : ''}<div class="fl">${tm(p, c ? new Date(c.dep) : null)}<span class="fl-ic">${AP.ic(c || r === 'wait' || r === 'near' ? 'car' : 'alert', 18)}</span><div><b>${h}</b><small>${x}</small></div></div>`;
  };
  const carFlow = (t) => {
    const walkTxt = `${AP.fmtKm(t.km)}, ${T.hm(t)}`;
    const back = T.endsAtStart(t);
    const shape = t.loop ? 'Rundtour, zurück zum Auto' : back ? 'Hin und auf dem gleichen Weg zurück zum Auto' : 'Von A nach B';
    const [lon, lat] = AP.data.door(t), w = T.cur?.way, rd = w?.mode === 'auto' && w.road?.min != null ? w.road : null, lift = w?.mode === 'auto' && w.legs?.length, vt = lift ? AP.cost.nice(w.lo[0].from) || w.lo[0].from : '';
    // Keine Strasse bis zum Start und auch keine Bergbahn im Fahrplan: das ehrlich sagen statt einen Parkplatz am Start zu versprechen
    const noRd = !lift && !AP.data.lift(t) && !!AP.discover.noCar?.(t), cf = noRd && T.carFree(t.s);
    const p = planOf(t);
    return `<div class="tflow${p ? ' timed' : ''}">
      <div class="fl-h"><span>${p ? 'Dein Tagesplan' : 'So läuft die Tour'}</span>${wayTag(`<span class="tag ${lift ? 'orange' : back ? 'green' : 'orange'}">${lift ? 'Auto und Bergbahn' : `${AP.ic('car', 13)} mit dem Auto`}</span>`)}</div>
      ${stepRow(p) || nightRow(t)}<div class="fl">${tm(p, p?.leave)}<span class="fl-ic">${AP.ic('car', 18)}</span><div><b>${rd && !noRd ? `${AP.fmtMin(rd.min)} mit dem Auto, ${Math.round(rd.km)} km` : noRd ? (w ? 'Mit dem Auto nicht bis zum Start' : cf ? 'Mit dem Auto zum Parkplatz' : 'Mit dem Auto zur Talstation') : 'Mit dem Auto zum Start'}</b><small>${lift ? `bis zur Talstation ${AP.esc(vt)}` : noRd ? (cf ? `Autofreier Ort. Parkieren: ${AP.esc(cf[3])}, dann mit der Bahn` : w ? 'nur bis zur Talstation, dann mit der Bergbahn. Für diesen Tag steht keine Fahrt im Fahrplan' : 'dann mit der Bergbahn') : `${AP.data.lift(t) ? `bis zur Talstation ${AP.esc(AP.cost.nice(AP.data.lift(t)[0]))}` : AP.data.inn(t, true) >= 15 ? 'bis zum Ende der Strasse' : 'Parkplatz in der Nähe des Starts'} · <a href="https://www.google.com/maps/search/Parkplatz/@${lat},${lon},15z" target="_blank" rel="noopener">Parkplatz suchen</a>`}</small></div></div>
      ${lift ? liftRows() : ''}${innRow(t, p, true)}
      <div class="fl">${tm(p, p?.start)}<span class="fl-ic">${AP.ic('walk', 18)}</span><div><b>${AP.esc(shape)}</b><small>${walkTxt}</small></div></div>
      ${topRow(t, p)}${endRow(t, p)}${back ? outRow(t, p, true, lift) : ''}
      ${back && w?.mode === 'auto' && w.out ? liftRows(true) : ''}
      ${!back ? toCarRow(t, p, w) : p && !lift ? '' : `<div class="fl">${tm(p, null)}<span class="fl-ic">${AP.ic('car', 18)}</span><div><b>${lift ? 'Mit der Bergbahn hinunter zum Auto' : 'Zurück beim Auto'}</b><small>${lift ? `bis ${AP.esc(vt)}` : 'Ziel ist gleich beim Start'}</small></div></div>`}
      ${homeRow(p)}
      ${costRow()}${foot(t, p)}
    </div>`;
  };
  // 3.73: Bergbahn mit Fahrzeiten und Preis, dazu die Kosten für den ganzen Ausflug
  const liftRow = (l, h, it) => {
    const C = AP.cost, half = C.abo() !== 'voll';
    const runs = !h ? '' : h.up?.n === 0 && h.down?.n === 0 ? '<b class="no">Fährt an diesem Tag nicht laut Fahrplan</b>' : [h.up?.n ? `erste Fahrt ${AP.fmtTime(h.up.first)}` : '', h.down?.n && h.down.last ? `letzte Talfahrt ${AP.fmtTime(h.down.last)}` : h.down?.n === 0 ? 'keine Talfahrt im Fahrplan' : ''].filter(Boolean).join(', ');
    const pr = it ? `${C.chf(it.v)} ${it.ret ? 'hin und zurück' : 'einfach'}${half && !it.noH ? (C.abo() === 'ga' ? ' (GA, zum halben Preis gerechnet)' : ' (Halbtax)') : it.noH ? ' (voller Preis, Ermässigung bei der Bahn prüfen)' : ''}` : `<a href="${C.liftLink(l.to)}" target="_blank" rel="noopener">Preis bei der Bahn ansehen</a>`;
    return `<div class="fl">${tm(T.cur && planOf(T.cur.t))}<span class="fl-ic lift">${AP.ic('cable', 18)}</span><div><b>${AP.esc(C.kindTxt(l.parts[0]))} ${AP.esc(C.nice(l.from))} → ${AP.esc(C.nice(l.to))}</b><small>${runs ? runs + '<br>' : ''}${pr}</small></div></div>`;
  };
  const liftRows = (down) => { const w = T.cur?.way; if (!w) return ''; const s = AP.cost.sum(w.out, w.back, w.date, w.one), own = new Set(AP.cost.lifts(w.out).map((l) => l.fromId + l.toId)), seen = s.items.concat(s.open).filter((x) => own.has(x.l.fromId + x.l.toId) !== !!down); return seen.map((x) => liftRow(x.l, w.hrs?.get(x.l.fromId + x.l.toId), x.v != null ? x : null)).join(''); };
  const wayTotal = () => {
    const w = T.cur?.way, C = AP.cost; if (!w) return null;
    const s = w.out ? C.sum(w.out, w.back, w.date, w.one) : null, fuel = w.mode === 'auto' && w.road ? C.fuel(w.road.km) * 2 : 0;
    if (!s && !fuel) return null;
    return { s, fuel, total: (s?.total || 0) + fuel, miss: [s?.open.length ? `Bergbahn ${C.nice(s.open[0].l.from)}` : '', (AP.data.lift(T.cur.t) || AP.data.lift(T.cur.t, true)) ? `Bergbahn ${C.nice((AP.data.lift(T.cur.t) || AP.data.lift(T.cur.t, true))[1])}` : '', s?.boat ? 'Schiff' : '', w.mode === 'auto' && !w.road ? 'Benzin' : '', w.mode === 'auto' ? 'Parkgebühr' : ''].filter(Boolean) };
  };
  const costRow = () => {
    const x = wayTotal(), C = AP.cost; if (!x) return '';
    const free = !x.total && C.abo() === 'ga';
    return `<div class="fl fl-sum">${tm(T.cur && planOf(T.cur.t))}<span class="fl-ic">${AP.ic('ticket', 18)}</span><div><b>${free ? 'Mit dem GA inbegriffen' : !x.total ? 'Kosten noch nicht bekannt' : `Kosten ca. ${C.chf(Math.round(x.total))} ${x.fuel ? (x.s ? 'für 1 Person mit Auto' : 'für das ganze Auto') : 'pro Person'}`}</b><small>${x.s?.one ? 'nur Hinfahrt' : 'für hin und zurück'}${x.miss.length ? `, ohne ${x.miss.join(' und ')}` : ''} · <button type="button" class="linkb" data-cost>Aufstellung</button></small></div></div>`;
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
      ${rows.join('')}<div class="co-r co-t"><span>Zusammen${x.miss.length ? `<small>ohne ${x.miss.join(' und ')}</small>` : ''}</span><b class="num">${x.total || C.abo() === 'ga' ? `ca. ${C.chf(Math.round(x.total))}` : 'nicht bekannt'}</b></div>
      <details class="more-conn"><summary>Wie ist das gerechnet?</summary><p class="muted" style="margin:4px 0 0">${s ? 'Bahn und Bus: geschätzt aus der Strecke und dem amtlichen Tarif ab 13.12.2026. Im Gebiet eines Tarifverbunds und mit Sparbillett kann es günstiger sein, den genauen Preis zeigt die SBB. Bergbahn: Preis der Betreiber, mit Halbtax und GA meist zum halben Preis. ' : ''}${x.fuel ? C.fuelTxt : ''}</p></details></div>`;
  };
  // Billettart gewechselt: Ablauf und Kosten neu zeigen, ohne etwas neu zu laden
  T.drawCost = (el, t) => {
    const b = AP.$('#tCost', el); if (!b || T.cur?.t !== t) return;
    b.innerHTML = costCard();
    const w = T.cur.way, x = w?.mode === 'oev' && w.back && wayTotal(); if (x) t.paid = { date: w.date, abo: AP.cost.abo(), chf: x.total };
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
    const up = fl.upKind || (ss ? AP.map.stopKind(ss.id) : null), dn = fl.downKind || (es ? AP.map.stopKind(es.id) : null);
    const same = ss && es && ss.id === es.id;
    const mtn = !!AP.data.lift(t) || !!AP.data.lift(t, true) || isMtn(up) || isMtn(dn) || (fl.outKinds || []).some(isMtn) || (fl.backKinds || []).some(isMtn);
    const ic = (k) => (k ? AP.map.oevSvg(k, 30) : AP.ic('train', 18));
    const kindsTxt = (arr, fb) => { const a = [...new Set((arr || []).filter(Boolean))].map((k) => KIND_TXT[k] || k); return a.length ? a.join(' + ') : fb ? KIND_TXT[fb] : 'ÖV'; };
    const walkTxt = `${AP.fmtKm(t.km)}, ${T.hm(t)}`;
    const shape = t.loop ? 'Rundtour, zurück zum Start' : t.back || t.retour ? 'Hin und auf dem gleichen Weg zurück' : `Von A nach B${es && !same && AP.data.out(t, false) < 10 ? ` bis ${es.name}` : ''}`;
    // Bergbahn hat eine eigene Zeile: die Zeilen davor und danach nennen nur Zug und Bus bis zur Talstation
    const w = T.cur?.way?.mode === 'oev' ? T.cur.way : null, C = AP.cost, noM = (a) => (a || []).filter((k) => k && !isMtn(k));
    const lo = w ? C.lifts(w.out)[0] : null, lb = w?.back ? C.lifts(w.back).pop() : null, oK = noM(fl.outKinds), bK = noM(fl.backKinds);
    const hin = lo && oK.length ? { k: oK, n: C.nice(lo.from), ic: oK[oK.length - 1] } : null, ret = lb && bK.length ? { k: bK, n: C.nice(lb.to), ic: bK[0] } : null;
    const p = planOf(t);
    return `<div class="tflow${p ? ' timed' : ''}">
      <div class="fl-h"><span>${p ? 'Dein Tagesplan' : 'So läuft die Tour'}</span>${wayTag(T.cur?.noOv ? '<span class="tag orange">kein ÖV an diesem Tag</span>' : `<span class="tag ${mtn ? 'orange' : 'green'}">${mtn ? 'ÖV und Bergbahn' : `${AP.ic('train', 13)} mit ÖV`}</span>`)}</div>
      ${stepRow(p) || nightRow(t)}${ss && T.cur?.noOv ? `<div class="fl"><span class="fl-ic">${AP.ic('alert', 18)}</span><div><b class="no">Kein ÖV bis ${AP.esc(ss.name)}</b><small>${T.cur.noOv.later ? `Die nächste Verbindung fährt am ${AP.transit.whenTxt(T.cur.noOv.later)}.` : 'Für diesen Tag steht nichts im Fahrplan. Manche Bergbahnen und Busse fahren nur in der Saison.'}${AP.data.inn(t, false) >= 15 ? ` Von dort wären es noch ca. ${AP.fmtMin(AP.data.inn(t, false))} zu Fuss bis zum Start.` : ''}</small></div></div>` : ss ? `<div class="fl">${tm(p, p?.leave)}<span class="fl-ic">${ic(hin ? hin.ic : up)}</span><div><b>Hin mit ${AP.esc(kindsTxt(hin ? hin.k : fl.outKinds, up))}</b><small>bis ${AP.esc(hin ? hin.n : ss.name)}${!hin && ss.d > 150 && AP.data.inn(t, false) < 15 ? `, dann ${AP.fmtNum(ss.d)} m zu Fuss zum Start` : ''}${fl.outLine ? `, ${AP.esc(p || onFoot(t).over ? fl.outLine.replace(/^.*, /, '') : fl.outLine)}` : ''}</small></div></div>` : `<div class="fl">${tm(p)}<span class="fl-ic">${AP.ic('car', 18)}</span><div><b>Keine ÖV-Haltestelle in der Nähe</b><small>Anreise mit dem Auto oder zu Fuss</small></div></div>`}
      ${T.cur?.way?.mode === 'oev' ? liftRows() : ''}${innRow(t, p, false)}
      <div class="fl">${tm(p, p?.start)}<span class="fl-ic">${AP.ic('walk', 18)}</span><div><b>${AP.esc(shape)}</b><small>${walkTxt}</small></div></div>
      ${topRow(t, p)}${endRow(t, p)}${outRow(t, p, false)}
      ${T.cur?.way?.mode === 'oev' ? liftRows(true) : ''}
      ${es && T.cur?.way?.mode === 'oev' && !T.cur.way.back && !onFoot(t).over ? `<div class="fl">${tm(p)}<span class="fl-ic">${AP.ic('alert', 18)}</span><div><b class="no">${T.cur.way.backErr ? 'Rückfahrt nicht geprüft' : 'Zurück fährt dann nichts mehr'}</b><small>${T.cur.way.backErr ? 'Der Fahrplan ist gerade nicht erreichbar.' : `ab ${AP.esc(es.name)} gibt es an diesem Tag keine passende Verbindung, Näheres unter Anreise`}</small></div></div>` : es && !T.cur?.noOv ? `<div class="fl">${tm(p, p?.backDep)}<span class="fl-ic">${ic(ret ? ret.ic : dn)}</span><div><b>Zurück mit ${AP.esc(kindsTxt(ret ? ret.k : fl.backKinds, dn))}</b><small>ab ${AP.esc(ret ? ret.n : es.name)}${ret ? '' : same ? ' (gleiche Haltestelle wie beim Start)' : ''}${!ret && es.d > 150 && !same && AP.data.out(t, false) < 15 ? `, ${AP.fmtNum(es.d)} m vom Ziel` : ''}${fl.backLine && !p ? ` · ${AP.esc(ret ? `Talfahrt ${fl.backLine}` : fl.backLine)}` : ret && p?.backDep ? `, Talfahrt um ${AP.fmtTime(p.backDep)}` : ''}</small></div></div>` : ''}
      ${homeRow(p)}${T.cur?.way?.mode === 'oev' ? costRow() : ''}${foot(t, p)}
      ${T.cur?.t === t && T.cur.ovErr ? `<p class="dp-foot y">${AP.ic('alert', 17)}<span><b>Der Fahrplan ist gerade nicht erreichbar.</b> Darum fehlen hier die Uhrzeiten. <button type="button" class="linkb" data-again>Nochmals versuchen</button></span></p>` : ''}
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
  const FOOT = { snowshoe: 'Schneeschuhe', skitour: 'eine Skitour', winterhike: 'einen Winterwanderweg' };
  T.drawSnow = async (el, t) => {
    const box = AP.$('#tSnow', el); if (!box) return;
    const cur = T.cur, SN = AP.snow, sport = FOOT[t.kind];
    await AP.check.base(t.winter);
    if (T.cur !== cur || !box.isConnected) return;
    T.glance(el, t);
    // Bild und Zahlen aus der genauen Linie. Das Urteil kommt überall aus derselben Rechnung wie in der Liste.
    const s = SN.tour(t, cur.coords, cur.prof), s0 = SN.tour(t) || s;
    if (!s || (!sport && s.max < 5)) { box.innerHTML = ''; return; }
    const n = s.pts.length, need = SN.need(t), part = (f) => Math.round(s.pts.filter(f).length / n * 20) * 5;
    const st = sport ? SN.state(t, s0) : null;
    let head, txt, cls;
    if (t.kind === 'winterhike') {
      const pc = Math.round(st.share * 20) * 5;
      cls = st.cls === 'ok' ? 'ok' : 'foot'; head = { ok: 'verschneit', part: 'teils Schnee', low: 'kaum Schnee' }[st.cls];
      txt = st.cls === 'ok' ? 'Der Weg liegt im Schnee. Schuhe mit gutem Profil anziehen, bei Eis auch Gleitschutz.'
        : st.cls === 'part' ? `Auf rund ${pc} % der Strecke liegt Schnee${st.from ? `, meist ab ${AP.fmtNum(st.from)} m` : ''}. Weiter unten kann der Weg nass oder matschig sein.`
          : 'Der Weg ist wahrscheinlich schneefrei, nass oder matschig. Gute Schuhe genügen.';
    } else if (sport) {
      cls = st.cls;
      head = cls === 'ok' ? 'genug Schnee' : cls === 'part' ? 'teilweise Schnee' : 'zu wenig Schnee';
      const pc = Math.round(st.share * 20) * 5;
      txt = `Für ${sport} braucht es etwa ${need} cm. ` + (cls === 'ok' ? (pc >= 100 ? 'Das reicht auf der ganzen Strecke.' : `Das reicht auf rund ${pc} % der Strecke.`)
        : cls === 'part' ? `Das reicht auf rund ${pc} % der Strecke${st.from ? `, meist ab ${AP.fmtNum(st.from)} m` : ''}. Weiter unten trägst du ${t.kind === 'snowshoe' ? 'die Schneeschuhe' : t.kind === 'skitour' ? 'die Ski' : 'gute Schuhe und rechnest mit Matsch'}.`
          : s.max >= need ? `Das reicht nur ganz oben, ab etwa ${AP.fmtNum(st.from)} m.` : 'So viel liegt hier im Moment nirgends auf der Route.');
    } else {
      const a = s.pts.filter((p) => p.cm >= 5), pc = part((p) => p.cm >= 5), from = Math.round(Math.min(...a.map((p) => p.h)) / 50) * 50;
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
      <div class="ts-n"><div><small>Start</small><b class="num">${s0.startT}</b></div><div><small>Oben, ${AP.fmtNum(Math.round(s0.topH))}\u00a0m</small><b class="num">${s0.topT}</b></div><div id="tsNew"></div></div>
      <svg class="ts-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Höhenprofil in den Farben der Schneehöhe">${seg}<path d="${line}" fill="none" stroke="#1E3A5F" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>
      <div class="ts-leg" aria-hidden="true">${[[0, 'kein'], [10, 'bis 20'], [30, 'bis 50'], [70, 'bis 100'], [150, 'über 100 cm']].map(([v, l]) => `<span><i style="background:${SN.color(v)}"></i>${l}</span>`).join('')}</div>
      <p class="ts-t">${txt}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn sm" id="tsMap">${AP.ic('map', 16)} Auf der Karte zeigen</button></div>
      <p class="muted ts-src" id="tsSrc">Heute, geschätzt aus den Messstationen in der Umgebung und der Höhe. Die Spanne zeigt, wie unsicher das ist. Am Südhang und an windigen Stellen liegt oft weniger.<span></span></p></div>`;
    AP.$('#tsMap', box).onclick = () => T.layer('snow');
    const top = s.pts.reduce((a, p) => (p.h > a.h ? p : a), s.pts[0]), iso = AP.isoDate(cur.date || new Date());
    // Gemessen in der Nähe: die Stationen, die am besten zur Höhe der Tour passen
    const midH = (s.pts[0].h + s.topH) / 2;
    SN.near(s.pts[0].ll, 40, 25).then((l0) => { const l = l0.sort((a, b) => a.d + Math.abs((a.ele || 0) - midH) / 60 - b.d - Math.abs((b.ele || 0) - midH) / 60).slice(0, 3); const b = AP.$('#tsSrc span', box); if (b && l.length) b.innerHTML = ` Gemessen: ${l.map((x) => `${AP.esc(x.name)}${x.ele ? ` (${AP.fmtNum(x.ele)} m)` : ''} ${Math.round(x.cm)} cm`).join(', ')}.`; }).catch(() => {});
    if (iso > AP.isoDate(new Date())) AP.weather.daily([{ ll: top.ll, ele: top.h }], iso, true).then(([w]) => {
      const b = AP.$('#tsNew', box); if (!b || !w || !Number.isFinite(w.snowSum)) return;
      b.innerHTML = `<small>Neu bis ${new Date(iso + 'T12:00').toLocaleDateString('de-CH', { weekday: 'short' }).replace('.', '')}</small><b class="num">${w.snowSum >= 1 ? '+ ' + Math.round(w.snowSum) + '\u00a0cm' : 'nichts'}</b>`;
    }).catch(() => {});
  };
  // Ebenen aus dem Karte-Tab direkt von der Tour aus einschalten: die Route bleibt im Bild
  T.layer = async (...keys) => {
    for (const k of keys) await AP.more.setLayer(k, true);
    AP.panel.set('peek'); setTimeout(() => T.cur?.coords && AP.map.fit(T.cur.coords), 60);
  };
  // ---------- Passt es an diesem Tag? Dieselbe Prüfung wie in der Trefferliste (js/check.js) ----------
  T.glance = (el, t) => {
    const C = T.cur, box = AP.$('#tGlance', el); if (!box || C?.t !== t) return;
    const J = AP.judge, CK = AP.check, iso = C.date, p = CK.parts(t, iso), v0 = J.sum(p), old = CK.kept(t, iso, v0), v = old || v0, esc = AP.esc;
    const rows = [['Sperrungen', 'alert', p.closed && p.closed.l !== 'g' && p.closed.l !== 'q' ? 'tClosures' : 'tClosed', p.closed], ['Anreise', 'train', 'tFlow', p.way], ['Lawinen', 'avalanche', 'tAva', p.ava], ['Wetter', 'sun', 'tWx', p.wx], ['Tageslicht', 'clock', 'tFlow', p.light], ['Schnee', 'snow', 'tSnow', p.snow], ['Können', 'walk', 'tSkill', p.skill]].filter((r) => r[3] !== null);
    // Oben nur, was Aufmerksamkeit braucht (das Wichtigste zuerst). Was in Ordnung ist, steht in einer Zeile zum Aufklappen.
    const RK = { r: 0, y: 1, q: 2 }, bad = rows.filter((r) => r[3] && r[3].l !== 'g' && !old).sort((x, y) => RK[x[3].l] - RK[y[3].l]), ok = rows.filter((r) => r[3]?.l === 'g'), wait = rows.filter((r) => !r[3]);
    const AS = { Wetter: 'Wetter', Tageslicht: 'Tageslicht', Schnee: 'Schnee', Lawinen: 'Lawinenlage', Anreise: 'Anreise', Können: 'Können', Sperrungen: 'keine Sperrung' }, names = (l) => Object.keys(AS).filter((k) => l.some((r) => r[0] === k)).map((k) => AS[k]).join(', '), row = ([n, ic, to, x]) => `<button type="button" class="tg-r ${x.l}" data-to="${to}"><span>${AP.ic(ic, 17)}</span><i><small>${n}</small><b>${esc((x.why?.length ? x.why.join(', ') : x.x).replace(/^./, (c) => c.toUpperCase()))}</b></i>${AP.ic('next', 14)}</button>`;
    const g = AP.data.grade(t), why = old ? old.why : CK.reason(v, p.wx), note = J.note(t, CK.avaN(t, iso)), b = v.l === 'y' || v.l === 'r' ? CK.better(t, iso) : null;
    const html = `<div class="tg-card ${v.wait && v.l === 'q' ? 'q' : v.l}"><div class="tg-h"><b class="grow">Passt es ${AP.trip.when(iso)}?</b><em>${v.head}</em></div>
      ${why && !bad.length ? `<p class="tg-why">${esc(why.replace(/^./, (c) => c.toUpperCase()))}.</p>` : ''}
      ${bad.length ? `<div class="tg-g">${bad.map(row).join('')}</div>` : ''}
      ${old ? `<p class="tg-note">${AP.ic('info', 16)}<span><b>${AP.offTxt()}. Stand ${AP.agoDay(old.at)}, ${AP.fmtTime(old.at)} Uhr.</b> Jetzt nicht geprüft: ${rows.filter((r) => !r[3] || r[3].l === 'q').map((r) => r[0]).join(', ')}.</span></p>` : ''}
      ${g.note && !/T1$/.test(g.code) ? `<p class="tg-note">${AP.ic('walk', 16)}<span><b>${esc(g.code)}:</b> ${esc(g.note)}</span></p>` : ''}
      ${note ? `<p class="tg-note">${AP.ic(J.off(t) ? 'alert' : 'info', 16)}<span>${note}</span></p>` : ''}
      ${AP.data.offSeason(t, new Date(iso + 'T12:00')) ? `<p class="tg-note">${AP.ic('snow', 16)}<span>Oft vereist oder gesperrt, Bergbahnen teils zu. Sicherer ist ein signalisierter Winterwanderweg. <button type="button" class="linkbtn" data-winter>Wintertouren zeigen</button></span></p>` : ''}
      ${wait.length && !old ? `<p class="tg-wait">${AP.ic('clock', 16)}<span>Wird noch geprüft: ${names(wait)}</span></p>` : ''}
      ${ok.length ? `<details class="tg-ok" ${box._ok ? 'open' : ''}><summary>${AP.ic('check', 16)}<span class="grow">In Ordnung: ${names(ok)}</span>${AP.ic('next', 14)}</summary><div class="tg-g">${ok.map(row).join('')}</div></details>` : ''}
      ${b ? `<button type="button" class="trip-better" data-bi="${b.i}">${AP.ic('calendar', 18)}<span class="grow"><b>${b.txt} passt es besser</b><small>${esc(b.why)}</small></span>${AP.ic('next', 16)}</button>` : ''}</div>`;
    C.strip?.(); T.sums(el, t); T.cta(el, t, v);
    if (box._html === html) return;
    box._html = html; box.innerHTML = html; CK.keep(t, iso);
    const od = AP.$('.tg-ok', box); if (od) od.ontoggle = () => { box._ok = od.open; };
    const bt = AP.$('[data-bi]', box); if (bt) bt.onclick = () => { AP.haptic(6); AP.$(`#tDays [data-i="${bt.dataset.bi}"]`, el)?.click(); };
    const wb = AP.$('[data-winter]', box); if (wb) wb.onclick = () => { AP.setup.season('winter'); AP.discover.showPlan(); };
    AP.$$('[data-to]', box).forEach((x) => (x.onclick = () => { AP.haptic(5); T.jump(el, x.dataset.to); }));
  };
  /* Der grosse Knopf unten. Rät die App ab, lädt er nicht zu dieser Tour ein, sondern hilft beim Suchen.
     Wählen geht trotzdem, nach einer Rückfrage. */
  T.cta = (el, t, v) => {
    const b = AP.$('#tCta', el), C = T.cur; if (!b || C?.t !== t) return;
    const plan = AP.mytour.get(), mine = plan?.key === t.key, kind = going(t) ? 'go' : mine && plan.date === C.date ? 'mine' : v?.l === 'r' ? 'no' : 'pick', k = kind + C.date;
    if (b._k === k) return;
    b._k = k;
    b.innerHTML = kind === 'no' ? `<div class="row" style="gap:8px"><button class="btn primary grow" id="tOther">Passende Tour suchen</button><button class="btn" id="tChoose">Trotzdem</button></div>`
      : `<button class="btn primary block" id="tChoose">${kind === 'go' ? AP.ic('walk', 18) + ' Zurück zu «Unterwegs»' : AP.ic('check', 18) + (kind === 'mine' ? ' Gewählt: Packliste und Start' : ` Tour ${AP.trip.when(C.date)} machen`)}</button>`;
    AP.$('#tChoose', b).onclick = () => T.choose(el, t);
    const o = AP.$('#tOther', b); if (o) o.onclick = () => { AP.haptic(6); AP.home() || AP.discover.regs().length ? AP.discover.showPlan() : AP.app.go('discover'); };
  };
  T.choose = (el, t) => {
    const CK = AP.check, date = T.cur.date;
    if (going(t)) return AP.app.go('mytour');
    const now = CK.sum(t, date), v = CK.kept(t, date, now) || now, b = v.l === 'r' && CK.better(t, date);
    if (v.l !== 'r') return AP.mytour.choose(t, date);
    AP.modal(`<h2 style="margin:0 0 8px">Wirklich ${AP.trip.when(date)}?</h2><div class="notice danger">${AP.ic('alert')}<span><b>Die App rät ab.</b> ${AP.esc([].concat(v.why).join(', ').replace(/^./, (c) => c.toUpperCase()))}.</span></div>
        ${b ? `<button class="btn primary block" id="tChooseDay" style="margin-top:12px">${b.txt} machen</button>` : ''}
        <div class="row" style="gap:8px;margin-top:10px"><button class="btn grow" data-close>Abbrechen</button><button class="btn ghost grow" id="tChooseYes">Trotzdem wählen</button></div>`, (c, close) => {
      AP.$('#tChooseYes', c).onclick = () => { close(); AP.mytour.choose(t, date); };
      const d = AP.$('#tChooseDay', c); if (d) d.onclick = () => { close(); AP.$(`#tDays [data-i="${b.i}"]`, el)?.click(); };
    });
  };
  // Zu einer Stelle der Tour-Seite: Abschnitt aufklappen und hinblättern (Blatt bleibt auf halber Höhe, Karte bleibt sichtbar!)
  T.jump = (el, id) => {
    if (!AP.wide() && AP.panel.get() === 'peek') AP.panel.set('half');
    const x = AP.$('#' + id, el), sc = AP.$('#panelScroll'); if (!x || !sc) return;
    const d = x.closest('details'); if (d) d.open = true;
    setTimeout(() => sc.scrollTo({ top: Math.max(0, (d && !x.offsetHeight ? d : x).getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 14), behavior: 'smooth' }), 60);
  };
  // Das Wichtigste steht schon in der geschlossenen Zeile
  T.sums = (el, t) => {
    const C = T.cur, CK = AP.check, put = (id, x) => { const e = AP.$(`#${id} > summary small`, el); if (e && x != null && e.textContent !== x) e.textContent = x; };
    const w = C.way, x = wayTotal(), min = w?.mode === 'auto' ? w.road?.min : w?.out?.min, wx = CK.wx(t, C.date), v = wx?.v, sn = t.winter && AP.snowcover?.grid ? AP.snow.tour(t) : null, av = CK.ava(t, C.date);
    put('tsTravel', !AP.home() ? 'Startort wählen' : min ? `${AP.fmtMin(min)} ${w.mode === 'auto' ? 'Auto' : 'ÖV'}${x?.total ? `, ca. ${AP.cost.chf(Math.round(x.total))}${w.mode === 'auto' ? ' Benzin' : ''}` : ''}` : C.noOv ? 'an diesem Tag kein ÖV' : 'Verbindungen, Auto, Kosten');
    put('tsWx', v ? `${Math.round(v.tmin)}° bis ${Math.round(v.tmax)}°, ${wx.s || 'trocken'}` : wx ? 'nicht erreichbar' : 'lädt …');
    put('tsSnow', [sn ? `Schnee oben ${sn.topT}` : '', av ? `Lawinen ${/^Stufe \d/.exec(av.x)?.[0] || av.x}` : ''].filter(Boolean).join(', '));
  };
  T.drawFlow = (el, t) => {
    const b = AP.$('#tFlow', el); if (!b || T.cur?.t !== t) return;
    const skiBox = t.kind === 'skitour' ? `<div class="notice info" style="margin:0 0 10px">${AP.ic('ski', 18)}<span><b>Aufstieg &amp; Abfahrt:</b> ${t.down ? 'Diese Route ist eine Abfahrt ins Tal (Aufstieg separat oder per Bergbahn).' : t.loop ? 'Ski-Rundtour: Aufstieg und Abfahrt bilden eine geschlossene Runde zurück zum Start.' : t.back ? `Aufstieg bis ${t.max ? AP.fmtNum(t.max) + ' m' : 'zum Ziel'} und <b>Abfahrt entlang derselben Route wieder zurück ins Tal zum Start</b>.` : `Überschreitung (A → B): Aufstieg ab ${AP.esc(t.ss?.name || 'Start')} und Abfahrt ins Tal nach ${AP.esc((t.es && typeof t.es === 'object' ? t.es.name : '') || 'Ziel')}.`}</span></div>` : '';
    const flow = T.flowHtml(t);
    // Rückfahrt, letzte Talfahrt und Umkehrzeit gehören zur Sicherheit: immer gratis
    b.innerHTML = skiBox + flow;
    AP.$$('[data-by]', b).forEach((x) => (x.onclick = () => T._pick?.(x.dataset.by)));
    const c = AP.$('[data-cost]', b); if (c) c.onclick = () => AP.$('#tCostCard', el)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    AP.$$('[data-dep]', b).forEach((x) => (x.onclick = () => { AP.haptic(6); T._shift?.(+x.dataset.dep, x); }));
    const di = AP.$('#depTimeIn', b); if (di) di.onchange = () => { if (/^\d\d:\d\d$/.test(di.value)) { AP.haptic(6); T._setDep?.(di.value); } };
    const ap = AP.$('[data-appr]', b); if (ap) ap.onclick = () => AP.tour.open(ap.dataset.appr);
    const ag = AP.$('[data-again]', b); if (ag) ag.onclick = () => { ag.disabled = true; ag.textContent = 'Wird geladen …'; AP.netReset(); chooseTravel(el, t, AP.home(), T.cur.date); };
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
      for (let k = 0; k <= km; k += stepKm) { const lab = k + (k + stepKm > km ? ' km' : ''), tw = ctx.measureText(lab).width; ctx.fillText(lab, Math.min(W - tw - 1, x(k * 1000) - (k ? tw / 2 : 0)), H - 3); }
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

  // Die vier wichtigsten Zahlen in einer Zeile, auf der Tour-Seite und in «Profil» gleich
  T.hm = (t) => (t.noEle ? 'Aufstieg nicht bekannt' : `${AP.fmtM(t.up)} hoch${t.dn ? `, ${AP.fmtM(t.dn)} runter` : ''}`);
  T.stats = (t) => `<div class="t-stats num">${[['Gehzeit', 'clock', (t.noEle ? 'mind. ' : '') + AP.fmtMin(AP.data.time(t))], ['Strecke', 'ruler', AP.fmtKm(t.km)], t.dn > t.up * 2 + 200 ? ['Abstieg', 'down', AP.fmtM(t.dn)] : ['Aufstieg', 'up', t.noEle ? 'Aufstieg unbekannt' : AP.fmtM(t.up)], ['Schwierigkeit', 'walk', AP.data.grade(t).word.replace(/^unbekannt$/, 'Schwierigkeit unbekannt')]].map(([n, ic, x]) => `<span title="${n}">${AP.ic(ic)}${x.startsWith(n) ? '' : `<i class="sr">${n}: </i>`}${AP.esc(x)}</span>`).join('')}</div>`;

  // ---------- Ansicht ----------
  T.open = (key, opts = {}) => {
    const t = AP.data.get(key);
    if (!t) return;
    T.cur = { t, coords: t.g, prof: null };
    AP.app.go('tour', { key }, { keepTab: true });
  };

  // Ein Abschnitt zum Aufklappen. Das Wichtigste steht schon in der geschlossenen Zeile (T.sums).
  const sec = (id, ic, title, sum, body) => `<details class="t-sec" id="${id}"><summary><span class="t-si">${AP.ic(ic, 19)}</span><span class="grow"><b>${title}</b><small>${sum}</small></span>${AP.ic('next', 16)}</summary><div class="t-in">${body}</div></details>`;
  // Mit dieser Tour gerade unterwegs?
  const going = (t) => AP.mytour.active && AP.mytour.get()?.key === t.key;
  // Heute zu spät? Gleiche Regel wie im Urteil
  const tooLate = (t) => !going(t) && AP.check.light(t, AP.isoDate(new Date())).l === 'r';

  T.render = async (el, { key }) => {
    const t = AP.data.get(key);
    if (!t) { el.innerHTML = '<p>Tour nicht gefunden.</p>'; return; }
    const o = AP.home(), CK = AP.check, winter = t.winter, url = T.url(t), g = AP.data.grade(t);
    const noon = (iso) => new Date(iso + 'T12:00'), today = AP.isoDate(new Date());
    let date = AP.isoDate(AP.discover.date());
    // Für heute schon zu spät? Dann von Anfang an morgen zeigen (Tag, Wetter, Anreise und Lawinen passen zusammen)
    const late = date === today && tooLate(t);
    if (late) { const tm = new Date(); tm.setDate(tm.getDate() + 1); date = AP.isoDate(tm); }
    const C = (T.cur = { t, coords: t.g, date }), live = () => T.cur === C && el.isConnected && AP.app.view === 'tour';
    const tempo = AP.settings.tempo === 1 ? '' : ` in deinem Tempo (${AP.settings.tempo < 1 ? 'zügig' : 'gemütlich'})`;
    // «Anger - Grimmialp» unter «Winterwanderweg Anger – Grimmialp» sagt nichts Neues
    const sub = AP.data.sub(t);
    const info = (ic, html) => `<p class="t-p">${AP.ic(ic, 17)}<span>${html}</span></p>`;
    el.innerHTML = `
      <div class="t-top"><button class="back" id="tBack">${AP.ic('back', 18)} Zurück</button><span class="grow"></span>
        <button class="icon-btn ${AP.mytour.isFav(t.key) ? 'on' : ''}" id="tFav" aria-pressed="${AP.mytour.isFav(t.key)}" title="Merken">${AP.ic('heart', 19)}<span class="sr">${AP.mytour.isFav(t.key) ? 'Gemerkt' : 'Merken'}</span></button>
        <button class="icon-btn" id="tShare" title="Teilen">${AP.ic('share', 19)}<span class="sr">Teilen</span></button>
        <button class="icon-btn" id="tClose" title="Route schliessen und abwählen" aria-label="Route schliessen und abwählen">${AP.ic('close', 19)}</button></div>
      <h1>${AP.esc(t.name)}</h1>
      ${sub ? `<p class="sub">${AP.esc(sub)}</p>` : ''}
      ${T.stats(t)}
      ${AP.pace?.badgeHtml ? AP.pace.badgeHtml(t) : ''}
      ${(() => { const w = AP.data.wayInfo?.(t); return w ? `<div class="t-waybox ${w.cls}"><span class="wb-sign"><i class="wm-bar"></i></span><div class="grow"><b>${AP.esc(w.title)}</b><small>${AP.esc(w.desc)}</small></div></div>` : ''; })()}
      <div class="t-quick" role="toolbar" aria-label="Schnellzugriff zur Route">
        <button type="button" class="tq-pill" id="tQuickMap">${AP.ic('map', 15)}<span>Karte</span></button>
        <button type="button" class="tq-pill" id="tQuick3d">${AP.ic('globe', 15)}<span>3D-Blick</span></button>
        <button type="button" class="tq-pill" id="tQuickWx">${AP.ic('cloud', 15)}<span>Wetter</span></button>
        <button type="button" class="tq-pill" id="tQuickCam">${AP.ic('camera', 15)}<span>Webcams</span></button>
        <button type="button" class="tq-pill" id="tQuickAi">${AP.ic('spark', 15)}<span>Berg-KI</span></button>
      </div>
      <div class="day-strip t-days" id="tDays" role="group" aria-label="Tag wählen"></div>
      ${late ? `<p class="t-late" id="tLate">${AP.ic('clock', 16)}<span>Für heute ist es zu spät, du kämst erst im Dunkeln an. Alles gilt darum für <b>morgen</b>.</span></p>` : ''}
      <div id="tGlance"></div>
      <div id="tClosures"></div><div id="tReps"></div>
      <div id="tFlow"></div>
      ${sec('tsWay', 'route', 'Strecke', `${t.loop ? 'Rundtour' : t.back || t.retour ? 'Hin und zurück' : 'Von A nach B'}, ${T.hm(t)}`, `
        <div id="tMiniBox"></div>
        <div class="card"><canvas class="profile" id="tProfile"></canvas>
          ${Number.isFinite(t.mn) && Number.isFinite(t.max) ? `<p class="muted" style="margin:6px 0 0">Tiefster Punkt ${AP.fmtM(t.mn)}, höchster ${AP.fmtM(t.max)}.</p>` : ''}</div>
        <div id="tSkill">${info('walk', `<b>Schwierigkeit: ${AP.esc(g.code)}.</b> ${g.note ? `Skala: ${g.scale}.` : t.own ? `${t.line ? 'Ein Teil der Route ist eine gerade Linie, dort gibt es keinen Weg. ' : ''}Prüfe auf der Karte, wie der Weg markiert ist.` : 'Wegweiser vor Ort folgen.'}`)}
          ${info('clock', `<b>${AP.fmtMin(AP.data.time(t))} Gehzeit${tempo}, ohne Pausen.</b>${g.effort ? ` Die Tour ist ${AP.esc(g.effort)}.` : ''}`)}
          ${!winter && !t.tech && (t.max || 0) >= 2400 ? info('alert', `Hoch gelegen, bis ${AP.fmtNum(t.max)} m. Teils Bergwege mit weiss-rot-weisser Markierung: Trittsicherheit nötig, Schnee bis in den Frühsommer möglich.`) : ''}</div>
        ${t.l === 'gw' && t.desc ? info('info', AP.esc(t.desc)) : ''}
        ${t.ship ? info('info', `<b>Mit Schiff:</b> ${String(t.ship).replace('.', ',')} km dieser Etappe führen über den See. Prüfe den Schiffsfahrplan.`) : ''}
        ${t.down ? info('clock', 'Das ist nur die Abfahrt, ihre Zeit ist grob geschätzt. Einzelheiten im Tourenportal des SAC.') : t.sac ? info('clock', `Aufstieg laut SAC: <b>${AP.fmtMin(t.ta)}</b>${t.ele ? ` bis ${AP.esc(t.name)} (${AP.fmtNum(t.ele)} m)` : ''}. ${t.back ? (t.kind === 'skitour' ? 'Die Abfahrt ist grob geschätzt.' : 'Der Rückweg ist grob geschätzt.') : ''}${t.retour ? ' Auf- und Abstieg auf derselben Route.' : ''} Einzelheiten im Tourenportal des SAC.`) : ''}
        ${t.l === 'kl' ? info('fire', `<b>Beliebter Klassiker.</b> ${AP.esc(t.desc || '')} ${/SchweizMobil/.test(t.src) ? 'Weg nach SchweizMobil.' : 'Weg auf markierten Wanderwegen berechnet (OpenStreetMap).'}`) : ''}
        <div id="tClosed"></div>
        <div id="tHuts"></div>
        ${t.src || url ? `<p class="muted t-src">${t.src ? `Quelle: ${t.src}${t.scope ? ' · ' + t.scope + 'e Route' : ''}` : ''} ${url ? AP.extA(url, 'Beschreibung ansehen', '') : ''}</p>` : ''}`)}
      ${sec('tsTravel', 'train', 'Anreise und Kosten', '', `<div id="tTravel">${o ? '<div class="skeleton" style="height:150px"></div>' : `<p class="muted">Mit einem Startort siehst du Verbindungen, Fahrzeit und Kosten.</p><button class="btn" id="tPickOrigin">${AP.ic('home', 18)} Startort wählen</button>`}</div>`)}
      ${sec('tsWx', 'sun', 'Wetter', 'lädt …', `<div id="tWx"><div class="skeleton" style="height:180px"></div></div>${winter ? '' : '<div id="tSnow"></div>'}`)}
      ${winter ? sec('tsSnow', 'avalanche', 'Schnee und Lawinen', 'lädt …', `<div id="tAva"><div class="skeleton" style="height:90px"></div></div><div id="tSnow"></div><div id="tWrz"></div>${AP.judge.off(t) ? `<button type="button" class="btn sm" id="tSlope" style="margin-top:10px">${AP.ic('map', 16)} Steile Hänge auf der Karte zeigen</button>` : ''}`) : ''}
      ${sec('tsWater', 'drop', 'Trinkwasser', 'Wo am Weg und wie viel mitnehmen', '<div id="tWater"></div>')}
      ${sec('tsSun', 'sun', 'Sonne und Schatten', 'Wo und wann auf dem Weg', '<div id="tSun"></div>')}
      ${sec('tsPics', 'camera', 'Fotos und Webcams', 'So sieht es dort aus', '<div id="tHero"></div><div id="tStreet"></div><div id="tCams"></div>')}
      ${sec('tsMore', 'dl', 'Speichern und anpassen', 'Offline, GPX, 3D, ähnliche Tour', `
        <div class="t-tools">
          <button class="btn" id="tOff">${AP.ic('dl', 18)} <span>Offline</span></button>
          <button class="btn" id="tDone">${AP.ic('check', 18)} Als gemacht eintragen</button>
          <button class="btn" id="tGpx">${AP.ic('route', 18)} GPX-Datei</button>
          <button class="btn" id="tShowMap">${AP.ic('map', 18)} Karte</button>
          <button class="btn" id="t3d">${AP.ic('peak', 18)} 3D</button>
        </div>
        <p class="muted t-src">Offline speichert Karte, Route und Wetter für unterwegs ohne Netz. Die GPX-Datei ist für Sportuhren und GPS-Geräte.</p>
        <div id="tOffBox"></div>
        <div class="tl-box"><b>Ähnliche Tour von der Berg-KI</b><div class="chips">${[['kürzer', 'Kürzer'], ['leichter', 'Leichter'], !t.loop && ['rundtour', 'Als Rundtour'], ['hütte', 'Mit Hütte'], ['nebel', 'Über dem Nebel'], ['fragen', 'Etwas fragen']].filter(Boolean).map(([k, l]) => `<button type="button" class="chip" data-tai="${k}">${l}</button>`).join('')}</div></div>`)}
      ${t.own ? `<div class="row" style="gap:8px;margin-top:14px">${t.gpx ? `<button class="btn grow" id="tRen">${AP.ic('edit', 18)} Umbenennen</button>` : `<button class="btn grow" id="tEdit">${AP.ic('route', 18)} Route bearbeiten</button>`}<button class="btn ghost grow" id="tDel">${AP.ic('trash', 18)} Löschen</button></div>` : ''}

      <div class="sticky-cta" id="tCta"></div>`;

    AP.$('#tBack', el).onclick = () => AP.back();
    AP.$('#tClose', el).onclick = () => {
      AP.haptic(6);
      T.cur = null;
      AP.app.kept = null;
      if (AP.discover?._saved) AP.discover._saved.hlKey = null;
      AP.map.clearRoute?.();
      AP.map.hlTour?.(null);
      AP.map.showTours?.([]);
      AP.app.go('map', {}, { replace: true, stayCam: true });
    };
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
    AP.$('#tShowMap', el).onclick = () => { AP.panel.set('peek'); setTimeout(() => AP.map.fitRoute(C.coords), 340); };
    AP.$('#t3d', el).onclick = () => AP.map.flyover(C.coords || t.g);
    AP.$('#tQuickMap', el).onclick = () => { AP.haptic(5); if (!AP.wide()) AP.panel.set('peek'); setTimeout(() => AP.map.fitRoute(C.coords || t.g), 220); };
    AP.$('#tQuick3d', el).onclick = () => { AP.haptic(6); AP.map.flyover(C.coords || t.g); };
    AP.$('#tQuickWx', el).onclick = () => { AP.haptic(5); T.jump(el, 'tsWx'); };
    const qCam = AP.$('#tQuickCam', el); if (qCam) qCam.onclick = () => { AP.haptic(5); T.jump(el, 'tsPics'); };
    AP.$('#tQuickAi', el).onclick = () => { AP.haptic(5); AP.ai.open('', { tour: t }); };
    AP.$('#tDone', el).onclick = () => AP.logbook.addTour(t);
    AP.$('#tGpx', el).onclick = () => AP.pro.require('gpx', () => T.gpx(t, C.coords, C.prof));
    AP.$('#tShare', el).onclick = () => AP.share(t.name + (date !== today ? ' am ' + AP.fmtDay(noon(date)) : ''), '#tour=' + encodeURIComponent(t.key) + (date !== today ? '&d=' + date : ''));
    AP.$('#tFav', el).onclick = (e) => { const on = AP.mytour.toggleFav(t.key); const b = e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.querySelector('span').textContent = on ? 'Gemerkt' : 'Merken'; AP.toast(on ? 'In der Merkliste unter «Profil»' : 'Aus der Merkliste entfernt'); };
    AP.$('#tOff', el).onclick = () => AP.pro.require('offline', () => AP.offline.saveTour(t, AP.$('#tOffBox', el)));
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
    AP.offline.tourState(t).then((s) => { const b = AP.$('#tOff span', el); if (b && s) b.textContent = 'Gespeichert'; });
    const sl = AP.$('#tSlope', el); if (sl) sl.onclick = () => { AP.haptic(5); T.layer('slope', 'wrz'); };
    const po = AP.$('#tPickOrigin', el); if (po) po.onclick = () => AP.discover.pickOrigin(() => { if (live()) T.render(el, { key }); });

    // Karte sofort mit Übersichtslinie und ruhigem Smooth-Zoom fokussieren
    AP.map.showTours([]);
    AP.map.showRoute(t.g, t);
    AP.map.fitRoute(t.g);
    T.drawFlow(el, t);
    T.glance(el, t);
    const hadStops = !!(t.ss && t.es);
    T.stops(t).then(() => { if (!live()) return; T.drawFlow(el, t); if (!hadStops) AP.map.showRoute(C.coords || t.g, t); }).catch(() => {});

    // ---------- Was erst beim Aufklappen gebraucht wird ----------
    const onOpen = (id, fn) => { const d = AP.$('#' + id, el); d?.addEventListener('toggle', () => { if (d.open && !d._ran) { d._ran = true; fn(); } }); };
    const geo = T.geometry(t);
    if (t.noEle) AP.plan.fixEle(t).then(() => live() && AP.app.go('tour', { key }, { keepTab: true, replace: true })).catch(() => {}); // sonst bleibt «Aufstieg nicht bekannt»
    // Genaues Höhenprofil (oder das gespeicherte), sonst das grobe aus dem Katalog
    let profP = null;
    const profile = () => (profP = profP || (async () => {
      const pk = await AP.offline?.tourPack(t.key).catch(() => null);
      const p = pk?.prof?.length > 2 ? pk.prof : await T.profile(await geo).catch(() => null);
      if (!(p?.length > 2)) { profP = null; return; }
      t.hpFine = t.hpFine || p.reduce((a, b) => (b.h > a.h ? b : a), p[0]).ll;
      if (live()) C.prof = p;
    })());
    const drawWay = () => { const cv = AP.$('#tProfile', el), n = (t.p || []).length, p = C.prof || (n > 1 ? t.p.map((h, i) => ({ d: (i / (n - 1)) * t.km * 1000, h, ll: t.g[Math.round((i / (n - 1)) * (t.g.length - 1))] })) : null); if (p && cv.clientWidth) drawProfile(cv, p); };
    onOpen('tsWay', () => { T.drawMini(el, t, C.coords); drawWay(); profile().then(() => live() && drawWay()); });
    if (winter) onOpen('tsSnow', () => profile().then(() => live() && T.drawSnow(el, t)));
    // Trinkwasser und Schatten: beim Aufklappen, danach bei jedem anderen Tag neu
    const line = () => (C.coords?.length > 1 ? C.coords : t.g), small = (id, x) => { const s = AP.$(`#${id} > summary small`, el); if (s && x) s.textContent = x; };
    // Wasser sofort zeigen, das genaue Höhenprofil verfeinert danach nur die Gehzeit
    const waterNow = () => live() && AP.water.tourCard(AP.$('#tWater', el), t, line(), C.prof, date).then((x) => live() && small('tsWater', x?.text));
    const water = () => { const had = C.prof?.length > 2; waterNow(); if (!had) profile().then(() => C.prof?.length > 2 && waterNow()); };
    const shade = () => profile().then(() => live() && AP.sun.tourCard(AP.$('#tSun', el), t, line(), C.prof, date, C.plan?.date === date ? C.plan.start : null));
    onOpen('tsWater', () => geo.then(water, water)); onOpen('tsSun', () => geo.then(shade, shade));
    const byDay = () => { if (AP.$('#tsWater', el)?._ran) water(); if (AP.$('#tsSun', el)?._ran) shade(); };
    onOpen('tsPics', () => pictures(el, t, () => C.coords));

    // ---------- Wetter, Sperrungen, Anreise, Schnee und Lawinen für den gewählten Tag ----------
    const avaCard = async () => {
      const b = AP.$('#tAva', el), day = date; if (!b) return;
      let res = await AP.avalanche.along(t, { minEle: t.mn, maxEle: t.max, date: day }).then((x) => { CK.avaFail = false; return x; }, () => false);
      if (res === false) {
        // Ohne Netz: das Bulletin aus dem Offline-Paket, mit seinem Stand
        const pk = (await AP.offline?.tourPack(t.key).catch(() => null))?.ava, end = pk?.props?.validTime?.endTime;
        if (pk) { res = { ...pk, offline: true, date: day, outside: !!end && day > AP.isoDate(new Date(end)) }; CK.set(t, day, { ava: { n: (pk.tr || pk.r)?.n || 0, outside: res.outside } }); } else CK.avaFail = true;
      }
      if (!live() || date !== day) return;
      b.innerHTML = res === false ? `<div class="notice danger">${AP.ic('alert')}<span><b>Lawinenbulletin gerade nicht erreichbar.</b> Ohne aktuelles Bulletin keine Tour abseits gesicherter Wege planen. <a href="https://whiterisk.ch" target="_blank" rel="noopener noreferrer">Bulletin auf whiterisk.ch öffnen</a></span></div>` : AP.avalanche.cardHtml(res && { ...res, off: AP.judge.off(t) });
      AP.avalanche.bindCard(b); T.glance(el, t);
    };
    const load = () => { weather(el, t, date); if (o) chooseTravel(el, t, o, date); if (winter) avaCard(); T.drawSnow(el, t); };
    dayStrip(el, t, (d) => {
      date = C.date = d; C.plan = null; T.glance(el, t);
      AP.$('#tLate', el)?.remove(); load(); byDay();
    });
    load();

    const coords = await geo; if (!live()) return;
    const needRefit = !t.g?.length || (coords?.length > 1 && (AP.dist(coords[0], t.g[0]) > 350 || AP.dist(coords[coords.length - 1], t.g[t.g.length - 1]) > 350));
    C.coords = coords;
    AP.map.showRoute(coords, t);
    if (needRefit) AP.map.fitRoute(coords);
    if (AP.$('#tsWay', el).open) T.drawMini(el, t, coords);
    const thin = coords.filter((_, i) => i % Math.max(1, Math.ceil(coords.length / 300)) === 0);
    let huts = AP.data.hutsNear(thin, 350);
    const twoDayCand = !!(t.l === 'ht' || (t.days || 0) >= 2 || AP.data.time(t) >= 300 || (t.km || 0) >= 15 || (t.up || 0) >= 950);
    if (!huts.length && twoDayCand) huts = AP.data.hutsNear(thin, 1200);
    // In der Reihenfolge des Wegs: at = 0 beim Start, 1 am Ziel
    huts.forEach((h) => { h.at = thin.reduce((m, c, i) => { const d = AP.dist([h.lon, h.lat], c); return d < m[0] ? [d, i] : m; }, [Infinity, 0])[1] / Math.max(1, thin.length - 1); });
    huts.sort((a, b) => a.at - b.at);
    if (huts.length) {
      const hb = AP.$('#tHuts', el);
      // 2-Tages-Hüttenvorschlag (max. 2 Tage): wählt die am besten gelegene Hütte nahe Mitte/Gipfel als Übernachtungsort
      let twoDayHtml = '';
      if (twoDayCand) {
        const sleep = huts.slice().sort((a, b) => Math.abs((a.at || 0.5) - 0.52) - Math.abs((b.at || 0.5) - 0.52))[0];
        if (sleep) {
          // Aufstieg pro Tag nur aus dem Höhenprofil. Fehlt es, stehen nur Kilometer und Zeit da
          const frac = sleep.at, totMin = AP.data.time(t), totKm = t.km || 0;
          const pr = T.cur?.t === t ? T.cur.prof : null, L = pr?.length ? pr[pr.length - 1].d : 0;
          const climb = (a, b) => { if (!L) return ''; let up = 0, ref = null; for (const q of pr) { const u = q.d / L; if (u < a || u > b) continue; if (ref == null) ref = q.h; const d = q.h - ref; if (d >= 4) { up += d; ref = q.h; } else if (d <= -4) ref = q.h; } return ` · ↑ ${AP.fmtNum(Math.round(up / 10) * 10)} m`; };
          if (frac >= 0.2 && frac <= 0.8) twoDayHtml = `<div class="card" style="margin-bottom:10px;border-left:3px solid var(--accent)">
            <b>Idee: auf zwei Tage verteilen</b>
            <p class="muted" style="margin:4px 0 8px">Übernachten: <b>${AP.esc(sleep.name)}</b>${sleep.ele ? ` (${AP.fmtNum(sleep.ele)} m)` : ''}</p>
            <div class="muted" style="font-size:13px;line-height:1.55">
              <div><b>Tag 1 bis zur Hütte:</b> etwa ${(totKm * frac).toFixed(1)} km${climb(0, frac)} · ${AP.fmtDur(Math.round(totMin * frac / 10) * 10)}</div>
              <div><b>Tag 2 ab der Hütte:</b> etwa ${(totKm * (1 - frac)).toFixed(1)} km${climb(frac, 1)} · ${AP.fmtDur(Math.round(totMin * (1 - frac) / 10) * 10)}</div>
            </div>
            <p class="muted" style="font-size:12.5px;margin:8px 0 0">Grob geschätzt. Ob die Hütte offen ist und Schlafplätze hat, weiss die App nicht. Frag dort nach und reserviere.</p>
          </div>`;
        }
      }
      hb.innerHTML = `<h3>${AP.ic('hut')} ${twoDayHtml ? 'Hütten & 2-Tage-Plan' : 'Einkehren unterwegs'}</h3>${twoDayHtml}<div class="card">${huts.map((h, i) => `<button type="button" class="list-item" data-hut="${i}"><div class="li-ic" style="background:#FFF1E6;color:#C2410C">${AP.ic('hut')}</div><div class="grow"><b>${AP.esc(h.name)}</b><small>${[h.ele ? AP.fmtNum(h.ele) + ' m' : '', AP.HUT[h.type] || AP.HUT[0], h.type === 1 ? 'ohne Hüttenteam' : ''].filter(Boolean).join(' · ')}</small></div>${AP.ic('next', 18)}</button>`).join('')}</div><p class="muted" style="font-size:13px;margin:6px 2px 0">${winter ? 'Im Winter sind viele geschlossen. Frag vor dem Start nach.' : 'Frag vor dem Start nach, ob offen ist.'}</p>`;
      AP.$$('[data-hut]', hb).forEach((b) => (b.onclick = () => { const h = huts[+b.dataset.hut]; AP.app.go('place', { ll: [h.lon, h.lat], name: h.name, ele: h.ele || null, typ: h.type, url: h.web || '', type: 'hut' }); }));
    }
    // Wer einkehren will, sieht den Namen schon, ohne aufzuklappen
    const open = huts.filter((h) => h.type !== 1 && h.d <= 200), inn = open.find((h) => h.at > 0.08 && h.at < 0.92) || open[0], sm = AP.$('#tsWay > summary small', el); if (inn && sm) sm.textContent += `, am Weg: ${inn.name}`;
    if (winter) wildlife(el, t, coords);
  };

  // Eigene Wegmeldungen auf dieser Route, der Reihe nach mit Kilometer ab Start
  async function reps(el, t) {
    const box = AP.$('#tReps', el), cur = T.cur; if (!box || !AP.reports) return;
    await AP.data.fineLoad([t]).catch(() => {}); if (T.cur !== cur || !box.isConnected) return;
    const line = AP.data.fineNow(t) || t.g || [], L = AP.reports.along(line), bad = L.filter((o) => o.x.cat !== 'good'), no = bad.some((o) => o.x.pass === 2);
    box.innerHTML = !L.length ? '' : `<div class="card rep-on ${no ? 'r' : bad.length ? 'y' : 'g'}"><b>${no ? 'Auf dieser Route kommt man nach deiner Meldung nicht durch' : bad.length === 1 ? 'Auf dieser Route hast du eine Stelle gemeldet' : bad.length ? `Auf dieser Route hast du ${bad.length} Stellen gemeldet` : 'Du hast diese Route als gut begehbar gemeldet'}</b>${L.slice(0, 6).map((o) => AP.reports.row(o.x, `Kilometer ${(o.at / 1000).toFixed(1)}. `)).join('')}</div>`;
    AP.reports.bindRows(box);
  }
  AP.on('reports', () => { if (T.cur?.t) reps(AP.$('#view'), T.cur.t); });

  // Meldungen zu Sperrungen: was auf der Route liegt, steht oben. Was nur in der Nähe ist, steht klein bei der Strecke.
  function closures(el, t) {
    const top = AP.$('#tClosures', el), low = AP.$('#tClosed', el), c = AP.closed.of(t, T.cur.date); if (!top || !low || !c) return;
    const line = (x) => `<b>${AP.esc(x.title)}</b>${x.reason ? `, ${AP.esc(x.reason)}` : ''}${x.dur ? ` (${AP.esc(x.dur)})` : ''}`, sm = 'https://schweizmobil.ch/de/wanderland';
    top.innerHTML = !c.on.length ? '' : `<div class="notice ${c.on.some((x) => !x.detour) && !t.winter ? 'danger' : 'warn'}">${AP.ic('alert')}<span><b>${c.on.some((x) => !x.detour) ? 'Gesperrt auf dieser Route' : 'Umleitung auf dieser Route'}</b>${c.on.slice(0, 4).map((x) => `<br>${line(x)}`).join('')}${t.winter ? '<br>Die Meldung gilt für den Sommerweg. Frag vor Ort nach, ob der Winterweg offen ist.' : ''}<br>${AP.extA(sm, 'Einzelheiten bei SchweizMobil', '')}</span></div>`;
    low.innerHTML = `<p class="t-p">${AP.ic(c.failed ? 'info' : c.on.length ? 'alert' : 'check', 17)}<span>${c.failed ? `<b>Sperrungen konnten nicht geprüft werden.</b> Schau vor dem Start auf ${AP.extA(sm, 'schweizmobil.ch', '')} und auf die Tafeln am Weg.`
      : `${c.on.length ? 'Die Sperrung steht oben auf dieser Seite.' : '<b>Auf dieser Route ist keine Sperrung gemeldet.</b>'}${c.near.length ? ` In der Nähe gesperrt, aber nicht auf deiner Route: ${c.near.slice(0, 2).map((x) => AP.esc(x.title)).join(', ')}.` : ''} Achte auf die Tafeln am Weg.`}</span></p>`;
  }

  // Wildruhezonen (Winter). Im ungesicherten Gelände steht der Hinweis auch oben, denn dort gelten Betretverbote.
  async function wildlife(el, t, coords) {
    const cur = T.cur, list = await T.wildlife(coords), box = AP.$('#tWrz', el); if (T.cur !== cur || !box) return;
    const off = AP.judge.off(t), nm = (a) => AP.esc(String(a.wrz_name).replace(/\s*\(Nr\.[^)]*\)/, '')), note = (c, h) => `<div class="notice ${c}" style="margin-top:10px">${AP.ic('shield')}<span>${h}</span></div>`;
    if (!list.length) { if (list.failed && off) box.innerHTML = note('warn', '<b>Wildruhezonen konnten nicht geprüft werden.</b> Sieh auf der Karte unter «Wildruhezonen» nach, bevor du den Weg verlässt.'); return; }
    if (!off) { box.innerHTML = note('info', `<b>Bleib auf dem markierten Weg.</b> Er führt durch ${list.length > 1 ? `${list.length} Wildruhezonen` : `die Wildruhezone ${nm(list[0])}`}. Die Tiere brauchen im Winter Ruhe.`); return; }
    const strict = list.filter((a) => /rechtsverbindlich/i.test(a.schutzs_de || '')), head = `Die Route führt durch ${list.length > 1 ? list.length + ' Wildruhezonen' : 'eine Wildruhezone'}.`;
    box.innerHTML = note(strict.length ? 'danger' : 'warn', `<b>${head}</b>${list.slice(0, 4).map((a) => `<br>• ${nm(a)} (${AP.esc(a.schutzs_de || '')}${a.schutzzeit ? ', ' + AP.esc(a.schutzzeit) : ''})${a.best_de && !/^andere bestimmung$/i.test(String(a.best_de).trim()) ? ': ' + AP.esc(a.best_de) : ''}`).join('')}<br>Nur die erlaubten Wege benutzen. Die Ebene «Wildruhezonen» zeigt die Grenzen.`);
    if (!strict.length) return;
    const top = AP.$('#tClosures', el), n = document.createElement('div'); n.innerHTML = note('warn', `<b>${head}</b> Im Winter sind dort nur die erlaubten Wege offen. <button type="button" class="linkbtn">Einzelheiten</button>`);
    top.after(n); AP.$('button', n).onclick = () => T.jump(el, 'tWrz');
  }

  // Fotos von Start, Mitte, höchstem Punkt und Ziel, Strassenbild am Start und Webcams
  function pictures(el, t, line) {
    const g = line() || t.g || [], mid = g[Math.floor(g.length / 2)], pts = [];
    let hp = null; try { hp = AP.discover.highPoint(t); } catch {}
    [t.s, mid, hp, g[g.length - 1]].forEach((p) => { if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && pts.every((q) => AP.dist(q, p) > 300)) pts.push([p[0], p[1]]); });
    AP.street?.fillStrip(AP.$('#tHero', el), pts, 'Fotos von unterwegs', { hero: true, names: [t.name] });
    AP.place.street(t.s).then((sv) => { const b = AP.$('#tStreet', el); if (b && sv?.thumb) b.innerHTML = `<h3>${AP.ic('camera')} So sieht es am Start aus</h3>` + AP.place.streetHtml(sv, t.s); }).catch(() => {});
    // Geprüfte Live-Webcams entlang der Route (echte Roundshot-Standorte + Live-Vorschau)
    (AP.webcams.along ? AP.webcams.along(g.length ? g : [t.s, t.e].filter(Boolean), 6, 4) : AP.webcams.nearby(hp || t.s, 8, 3)).then(async (alongCams) => {
      const cams = alongCams.length ? alongCams : await AP.webcams.nearby(hp || t.s, 10, 3);
      const box = AP.$('#tCams', el); if (!box) return;
      if (!cams.length) { box.innerHTML = '<p class="muted">Entlang dieser Route gibt es keine Live-Webcam.</p>'; return; }
      box.innerHTML = `<h3>${AP.ic('camera')} Live-Webcams an der Route</h3>
        <div class="card tight">${cams.slice(0, 3).map((w) => AP.webcams.rowHtml(w)).join('')}</div>
        <button type="button" class="btn sm ghost" id="tCamBtn" style="margin-top:8px">${AP.ic('map', 15)} Alle Webcams an der Route auf der Karte zeigen</button>`;
      AP.webcams.loadThumbs(box);
      AP.$('#tCamBtn', box).onclick = () => {
        AP.haptic?.(6);
        const c = line()?.length > 1 ? line() : [t.s, t.e];
        AP.app.go('map', { ll: hp || t.s });
        setTimeout(() => {
          AP.map.showRoute?.(c, t);
          if (!AP.webcams.on) AP.webcams.toggle(true);
          if (!AP.wide()) AP.panel?.set?.('peek');
          AP.map.fit?.([...c, ...cams.slice(0, 3).map((x) => x.ll)]);
          AP.toast('Tippe auf eine Kamera, um das Live-Bild zu sehen');
        }, 350);
      };
    }).catch(() => {});
  }

  // Tag direkt in der Tour wählen. Der Punkt zeigt das vorläufige Urteil für jeden Tag, gleiche Rechnung wie in der Liste.
  function dayStrip(el, t, onPick) {
    const C = T.cur, box = AP.$('#tDays', el), CK = AP.check; if (!box) return;
    const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], NAME = { g: 'passt', y: 'mit Vorsicht', r: 'eher nicht', q: 'noch offen' };
    const days = Array.from({ length: 10 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return { i, iso: AP.isoDate(d), top: i === 0 ? 'Heute' : i === 1 ? 'Morgen' : WD[d.getDay()], num: d.getDate() }; });
    // Für heute zu spät (ausser man ist mit dieser Tour schon unterwegs): der Tag bleibt sichtbar, ist aber als vorbei markiert
    const gone = tooLate(t);
    const draw = (C.strip = () => {
      if (!box.isConnected || T.cur !== C) return;
      const html = days.map((d) => {
        const w = CK.facts(t, d.iso).day, on = d.iso === C.date, past = d.i === 0 && gone && !on, l = past ? 'q' : (on && CK.kept(t, d.iso, CK.sum(t, d.iso)) || CK.guess(t, d.iso)).l;
        return `<button type="button" class="day-card ${on ? 'on' : ''}${past ? ' gone' : ''}" data-i="${d.i}" aria-pressed="${on}" aria-label="${AP.fmtDay(new Date(d.iso + 'T12:00'))}, ${past ? 'zu spät' : NAME[l]}"><em>${d.top}</em><b>${d.num}</b>${past ? '<small>zu spät</small>' : w && w.code != null ? `${AP.wxIcon(w.code, 'wxi sm')}<i class="td-dot ${l}"></i>` : '<small class="muted">–</small>'}</button>`;
      }).join('');
      if (box._html === html) return;
      const x0 = box.scrollLeft; box._html = html; box.innerHTML = html; box.scrollLeft = x0;
      AP.$$('[data-i]', box).forEach((b) => (b.onclick = () => { const d = days[+b.dataset.i]; if (d.iso === C.date) return; if (d.i === 0 && gone) return AP.toast(`Für heute ist es zu spät. Spätestens um ${AP.fmtTime(AP.dayplan.latest(t, d.iso))} hättest du loslaufen müssen.`, 4500); AP.haptic(5); AP.discover.setDay(d.i); onPick(d.iso); draw(); }));
    });
    draw();
    const on = AP.$('.on', box); if (on) box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - 90);
    C.days = () => AP.weather.range(AP.discover.highPoint(t), t.max, 10).then((r) => { C.days = null; r.forEach((x) => CK.set(t, x.date, { day: x })); draw(); if (T.cur === C) T.glance(el, t); }).catch(() => {});
    C.days();
    AP.where.load().then(() => { draw(); if (T.cur === C) T.glance(el, t); }).catch(() => {});
  }

  // Anreise erst wählen: ÖV oder Auto (merkt sich die letzte Wahl)
  function chooseTravel(el, t, o, date) {
    const box = AP.$('#tTravel', el);
    if (!box) return;
    const mode = T.travelMode();
    if (T.cur?.t === t) { T.cur.way = null; T.cur.plan = null; T.cur.noOv = null; T.cur.ovErr = false; T._shift = null; }
    T.drawFlow(el, t);
    const seg = `<div class="seg" id="tMode" style="margin-bottom:10px"><button data-v="oev" class="${mode === 'oev' ? 'on' : ''}">${AP.ic('train', 16)} ÖV</button><button data-v="auto" class="${mode === 'auto' ? 'on' : ''}">${AP.ic('car', 16)} Auto</button></div>`;
    T._pick = (v) => {
      if (v === T.travelMode() || T.cur?.t !== t) return;
      AP.haptic(5); T._picked = v; T._mode = { id: dayId(t, date), v }; AP.store.set('travelMode', v); AP.mytour.modeFrom(t, date, v);
      AP.check.set(t, date, { only: v === 'auto' ? AP.check.carOnly(t, date) : '' });
      chooseTravel(el, t, o, date); AP.map.showRoute(T.cur.coords || t.g, t);
    };
    const bindSeg = () => AP.$$('#tMode button', box).forEach((b) => (b.onclick = () => T._pick(b.dataset.v)));
    if (!mode) { box.innerHTML = seg + `<p class="muted" style="margin:0">Wie kommst du hin? Wähle oben, dann zeige ich dir Verbindungen oder die Fahrt.</p>`; bindSeg(); return; }
    box.innerHTML = seg + '<div id="tTravelIn"><div class="skeleton" style="height:120px"></div></div>';
    bindSeg();
    const inner = AP.$('#tTravelIn', box);
    if (mode === 'auto') return car(inner, t, o, el, date);
    travel(el, t, o, date, inner).catch(() => { if (inner.isConnected) inner.innerHTML = '<div class="card muted">Verbindungen gerade nicht erreichbar. Bitte auf sbb.ch prüfen.</div>'; });
  }
  // Autofreie Ferienorte (Zufahrt nur mit Bahn oder Seilbahn), mit dem Umkreis in Metern: Die Talstation darunter gehört nicht dazu
  const CARFREE = [['Zermatt', 7.7491, 46.0207, 'Täsch', 2500], ['Saas-Fee', 7.9273, 46.1083, 'Parkhaus am Dorfeingang', 1300], ['Wengen', 7.9216, 46.6056, 'Lauterbrunnen', 1000], ['Mürren', 7.8926, 46.559, 'Stechelberg oder Lauterbrunnen', 700], ['Gimmelwald', 7.8906, 46.5465, 'Stechelberg', 600], ['Rigi', 8.4851, 47.0567, 'Vitznau, Weggis oder Goldau', 1700], ['Rigi Kaltbad', 8.4643, 47.0441, 'Weggis oder Vitznau', 1200], ['Stoos', 8.6633, 46.9774, 'Schwyz-Schlattli oder Morschach', 1300], ['Braunwald', 8.9998, 46.9406, 'Linthal', 1200], ['Bettmeralp', 8.0626, 46.3909, 'Betten Talstation', 1400], ['Riederalp', 8.0257, 46.3813, 'Mörel', 1000], ['Fiescheralp', 8.1105, 46.4115, 'Fiesch', 1200], ['Belalp', 7.9708, 46.3717, 'Blatten bei Naters', 1200]];
  T.carFree = (ll) => CARFREE.find(([, x, y, , r]) => AP.dist(ll, [x, y]) < r) || null;
  async function car(box, t, o, el, date) {
    const C = AP.cost, live = () => box.isConnected && T.cur?.t === t && T.travelMode() === 'auto', cur = T.cur;
    const door = AP.data.door(t);
    // Antwortet der Strassendienst nicht in fünf Sekunden, gilt vorerst die Schätzung. Kommt die Antwort später, wird neu gezeichnet.
    const road = async (ll) => {
      const job = C.roads(o.ll, [ll]).catch(() => [null]), r = await Promise.race([job, new Promise((ok) => setTimeout(ok, 5000))]);
      if (!r) job.then(([x]) => { if (x && live() && T.cur === cur && (cur.date || date) === date) car(box, t, o, el, date); });
      return r ? r[0] : null;
    };
    const cf = T.carFree(t.s), nocar = AP.discover.noCar?.(t), ab = !T.endsAtStart(t);
    // Führt keine Strasse zum Start, zählt nur die Fahrt bis zur Talstation
    let rd = cf || nocar ? null : await road(door), conn = null, base = null;
    if (!live() || T.cur !== cur) return;
    // Start ohne Strasse: mit dem Auto bis zur Talstation, dann Bergbahn (Verbindung aus dem Fahrplan)
    if (cf || nocar || rd?.off > 400) {
      await T.stops(t);
      const from = t.ss && await AP.transit.originStop(o).catch(() => null);
      const cs = from ? await AP.transit.connections(from.id, t.ss.id, { date, time: '08:00', limit: 3 }).catch(() => []) : [];
      // Fährt an diesem Tag nichts mehr hinauf, nennt der Fahrplan die erste Fahrt an einem späteren Tag
      const day = cs.filter((x) => String(x.dep).slice(0, 10) === date), c = day.find((x) => C.lifts(x).length), l0 = c && C.lifts(c)[0];
      if (l0?.fromLl) { conn = { ...c, legs: c.legs.slice(c.legs.indexOf(l0.parts[0])) }; base = l0; rd = await road(l0.fromLl); }
      if (!base && !rd) rd = await road(door);
      AP.check.set(t, date, { noLift: cs.length > 0 && !day.length });
    }
    // Endet die Tour nicht beim Auto, geht es mit ÖV zurück: gefragt wird ab der geplanten Ankunft am Ziel
    if (ab) await T.stops(t);
    // Führt nur eine Bergbahn zum Start, steht das Auto bei ihrer Talstation. Ohne Fahrt im Fahrplan ist sie nicht bekannt
    const carStop = !ab || (nocar && !cf && !base) ? null : base?.fromId || t.ss?.id, byCarPark = !!(ab && base?.fromLl && AP.dist(t.e, base.fromLl) < 600), byOv = !byCarPark && !!(carStop && t.es && carStop !== t.es.id);
    const rideBack = async (p, again) => {
      const off = AP.data.out(t, false), at = new Date(+p.end + (off + AP.dayplan.GAP) * 6e4);
      if (AP.isoDate(at) !== date) return null;
      const c = (await AP.transit.connections(t.es.id, carStop, { date, time: AP.fmtTime(at), limit: 1 }))[0] || null;
      // Gilt eine andere Haltestelle als gedacht, ist der Weg dorthin etwas länger
      return !again && AP.data.out(t, false) > off ? rideBack(p, true) : c;
    };
    if (!live() || T.cur !== cur) return;
    // toCar = Verbindung zurück zum Auto. ride: 'wait' lädt, 'ok' gefunden, 'none' nach der Ankunft fährt nichts mehr, 'err' Fahrplan nicht erreichbar, 'near' endet bei der Talstation, '' nicht bekannt
    const way = { mode: 'auto', date, road: rd, out: conn, back: null, one: ab, lo: conn ? C.lifts(conn) : [], legs: conn?.legs, toCar: null, ride: byOv ? 'wait' : byCarPark ? 'near' : '' };
    T.cur.way = way;
    const endTxt = () => (!ab ? (base ? 'Die Bergbahn bringt dich wieder zum Auto hinunter.' : 'Start und Ziel am gleichen Ort: du kommst wieder bei deinem Auto an.')
      : byCarPark ? 'Die Tour endet bei der Talstation, dort steht dein Auto.'
      : !byOv ? 'Die Tour endet nicht beim Start. Für das Auto ist eine Rundtour oder Hin und zurück besser.'
      : `Die Tour endet in ${t.es.name}. ${way.toCar ? `Zurück zum Auto fährst du mit ÖV, zum Beispiel um ${AP.fmtTime(way.toCar.dep)} in ${AP.fmtMin(way.toCar.min)}.` : way.ride === 'none' ? 'Nach deiner Ankunft fährt an diesem Tag nichts mehr zurück zum Auto.' : way.ride === 'err' ? 'Der Fahrplan ist gerade nicht erreichbar. Prüfe die Rückfahrt zum Auto vorher auf sbb.ch.' : 'Die Rückfahrt zum Auto wird gesucht.'}`);
    // Abfahrt und Ankunft mit dem Auto (samt Bergbahn, wenn es eine braucht), in halben Stunden verschiebbar
    {
      const ride = conn?.legs?.length ? Math.max(0, (new Date(conn.arr) - new Date(conn.legs[0].dep || conn.dep)) / 6e4) || 20 : 0, dr = Math.round((rd?.min ?? AP.discover.estCar(o, t)) + ride);
      const show = () => { AP.check.set(t, date, { plan: cur.plan, noOv: false, noBack: false, noToCar: way.ride === 'none' }); T.drawFlow(el, t); T.glance(el, t); drawWx(el, t, date); };
      const put = async (time) => {
        AP.mytour.carFrom(t, date, time);
        const p = (cur.plan = AP.dayplan.byCar(t, o, date, time, dr)), drive = (rd?.min ?? AP.discover.estCar(o, t)) + 10;
        if (byCarPark) p.home = new Date(+p.end + drive * 6e4);
        if (byOv) { way.toCar = way.back = null; way.out = conn; way.ride = 'wait'; }
        show();
        if (!byOv) return;
        const c = await rideBack(p).catch(() => undefined);
        if (!live() || T.cur !== cur || cur.way !== way || cur.plan !== p) return;
        way.toCar = way.back = c || null; way.out = conn || (c ? { legs: [] } : null); way.ride = c ? 'ok' : c === null ? 'none' : 'err';
        if (c) { p.backDep = new Date(c.dep); p.home = new Date(+new Date(c.arr) + drive * 6e4); }
        const e = AP.$('#tCarEnd', box); if (e) e.textContent = endTxt();
        if (AP.$('#tCost', el)) T.drawCost(el, t);
        show();
        // Führt der Rückweg über eine Bergbahn, gehören ihre Fahrzeiten dazu
        if (c && C.lifts(c).length) liftHours(el, t, way);
      };
      T._shift = (dir) => { const x = new Date(cur.plan.leave.getTime() + dir * 30 * 6e4); if (AP.isoDate(x) !== date || x.getHours() < 4) return AP.toast('Früher geht es an diesem Tag nicht'); if (x.getHours() > 20) return AP.toast('So spät lohnt sich die Fahrt nicht mehr'); put(AP.fmtTime(x)); };
      T._setDep = (hhmm) => { const h = +hhmm.slice(0, 2); if (h < 3 || h > 21) return AP.toast('Bitte eine Abfahrtszeit zwischen 03:00 und 21:59 wählen'); put(hhmm); };
      put(AP.mytour.kept(t, date).car);
    }
    const shut = C.shutOn(t, date) || (rd && rd.min == null ? rd.via : '');
    const ll = base?.fromLl || door, [lon, lat] = ll, km = AP.discover.kmTo(o, t), min = AP.discover.estCar(o, t);
    const gm = `https://www.google.com/maps/dir/?api=1&origin=${o.ll[1]},${o.ll[0]}&destination=${lat},${lon}&travelmode=driving`;
    const park = `https://www.google.com/maps/search/Parkplatz/@${lat},${lon},15z`;
    const pass = `<a href="${C.passLink}" target="_blank" rel="noopener">Stand der Pässe beim TCS</a>`;
    box.innerHTML = `${shut ? `<div class="notice warn" style="margin-bottom:8px">${AP.ic('alert')}<span><b>${AP.esc(shut)} im Winter meist gesperrt.</b> Mit dem Auto kommst du dann nicht zum Start. ${pass}</span></div>` : rd?.via ? `<div class="notice info" style="margin-bottom:8px">${AP.ic('info')}<span><b>Fahrzeit mit Umweg.</b> ${AP.esc(rd.via)} ist im Winter meist gesperrt. ${pass}</span></div>` : ''}${(cf || nocar) && !base ? `<div class="notice warn" style="margin-bottom:8px">${AP.ic('alert')}<span><b>${cf ? `Autofreier Ort (${AP.esc(cf[0])}).` : 'Zum Start führt keine offene Strasse.'}</b> ${cf ? `Parkplatz bei der Talstation nutzen: ${AP.esc(cf[3])}. ` : ''}Weiter mit Bahn oder Seilbahn.</span></div>` : ''}<div class="card">
        <div class="row" style="gap:10px">${AP.ic('car', 22)}<div class="grow"><b>${rd?.min != null ? `${AP.fmtMin(rd.min)} Fahrt, ${Math.round(rd.km)} km` : `Ca. ${AP.fmtMin(min)} Fahrt`}</b><div class="muted">${rd?.min != null ? `ab ${AP.esc(o.name)}${base ? ` bis zur Talstation ${AP.esc(C.nice(base.from) || base.from)}` : AP.data.lift(t) ? ` bis zur Talstation ${AP.esc(C.nice(AP.data.lift(t)[0]))}, dann mit der Bergbahn` : AP.data.inn(t, true) >= 15 ? ` bis zum Ende der Strasse, dann ca. ${AP.fmtMin(AP.data.inn(t, true))} zu Fuss` : ' bis zum Start'}, ohne Stau` : `${Math.round(km)} km Luftlinie ab ${AP.esc(o.name)}, geschätzt`}</div></div></div>
        <div class="row" style="gap:8px;margin-top:10px"><a class="btn sm grow" href="${gm}" target="_blank" rel="noopener">${AP.ic('route', 16)} Navigation</a><a class="btn sm grow" href="${park}" target="_blank" rel="noopener">${AP.ic('pin', 16)} Parkplatz suchen</a></div>
        <p class="muted" id="tCarEnd" style="margin:8px 0 0">${AP.esc(endTxt())}</p>
      </div><div id="tCost"></div>`;
    T.drawCost(el, t);
    if (way.out) liftHours(el, t, way);
  }
  // Platz eines Datums in der Tagesleiste (0 = heute), -1 wenn es ausserhalb liegt
  const dayIdx = (d) => { const i = Math.round((new Date(AP.isoDate(new Date(d)) + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5); return i >= 0 && i < 10 ? i : -1; };
  // 3.64: Hin- und Rückfahrt zu einer Tour an einem Tag, dazu die letzte Verbindung zurück
  // before = Verbindung, vor der man fahren möchte («Früher»), keep = schon gewählte Abfahrt, die bleiben soll
  // Hin- und Rückfahrt. time = gewünschte Abfahrt; ohne wählt die App selber, passend zur Länge der Tour und zur letzten Rückfahrt
  T.trip = async (t, o, date, time, before, keep) => {
    let netErr = false;
    const own = !time && !before; if (!time) time = AP.dayplan.leave(t, date, AP.discover.oevAll(o, t), AP.data.out(t, false));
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
      const best = (keep && outC.find((c) => c.dep === keep)) || AP.dayplan.pick(outC), later = outC.later;
      if (best) { outC = [best, ...outC.filter((c) => c !== best)]; outC.later = later; }
    }
    if (none) return { none: true, netErr };
    const wIn = AP.data.inn(t, false); let wOut = AP.data.out(t, false);
    // Ende der Wanderung: Ankunft + Weg zum Start + Gehzeit + 20 % Pausen; danach noch zur Haltestelle
    const ends = (c) => new Date(+new Date(c.arr) + (wIn + AP.data.time(t) * 1.2) * 60e3), atStop = (e) => new Date(+e + (wOut + AP.dayplan.GAP) * 60e3);
    // backErr: Fahrplan für den Rückweg nicht erreichbar. Das ist nicht dasselbe wie «es fährt nichts mehr»
    let back = [], late = [], backErr = false, lateErr = false;
    // Nach der letzten Fahrt liefert der Fahrplan den Nachtbus oder die erste vom nächsten Morgen: das ist keine Rückreise am selben Tag
    const nx = new Date(date + 'T12:00'); nx.setDate(nx.getDate() + 1);
    const night = AP.isoDate(nx) + 'T03:00', askBack = async (at) => {
      const l = await AP.transit.connections(t.es.id, from.id, { date: AP.isoDate(at), time: AP.fmtTime(at), limit: 3 }).catch(() => { backErr = true; return []; });
      const ok = l.filter((c) => String(c.dep || '').slice(0, 16) < night && String(c.arr || '').slice(0, 16) <= night);
      ok.later = ok.length ? null : l.later || null; return ok;
    };
    if (outC[0]) [back, late] = await Promise.all([askBack(atStop(ends(outC[0]))), AP.transit.lastBack(t.es.id, from.id, date).catch(() => { lateErr = true; return []; })]);
    // Gilt für die Rückfahrt eine andere Haltestelle als gedacht, ist der Weg dorthin etwas länger
    if (outC[0] && AP.data.out(t, false) > wOut) { wOut = AP.data.out(t, false); back = await askBack(atStop(ends(outC[0]))); }
    const last = late[late.length - 1] || null;
    if (own && last && atStop(ends(outC[0])) > new Date(last.dep)) {
      const c = await AP.transit.sooner(t, from.id, date, last).catch(() => null);
      if (c) { outC = [c, ...outC]; backErr = false; back = await askBack(atStop(ends(c))); }
    }
    const first = outC[0], arrive = first ? new Date(first.arr) : null, endT = first ? ends(first) : null, stopT = first ? atStop(endT) : null;
    const c = (x) => ({ dep: x.dep, arr: x.arr, from: x.from, to: x.to, tr: x.transfers || 0 });
    if (first) {
      const seen = new Set();
      t.trip = {
        date, home: o.name, homeId: from.id, homeLl: from.ll || o.ll, esId: t.es.id, ssId: t.ss.id, wIn, wOut, at: Date.now(), out: c(first),
        back: back.concat(late).filter((x) => (seen.has(x.dep) ? false : seen.add(x.dep))).sort((a, b) => (a.dep < b.dep ? -1 : 1)).map(c), last: last ? c(last) : null, backErr: backErr || lateErr
      };
    }
    return { from, outC, first, arrive, endT, stopT, wOut, back, last, netErr, backErr, lateErr, time };
  };
  async function travel(el, t, o, date, boxIn, opt = {}) {
    const box = boxIn || AP.$('#tTravel', el);
    await T.stops(t);
    if (!t.ss || !t.es) { box.innerHTML = `<div class="card muted">Keine ÖV-Haltestelle in der Nähe gefunden. Anreise bitte auf sbb.ch planen.</div>`; T.glance(el, t); return null; }
    const kept = opt.time || opt.before ? null : AP.mytour.kept(t, date).dep;
    const res = await T.trip(t, o, date, opt.time || (kept ? AP.fmtTime(kept) : null), opt.before, kept);
    if (res.none) { AP.toast(res.netErr ? 'Fahrplan gerade nicht erreichbar' : 'An diesem Tag fährt nichts früher'); return { none: true }; }
    if (!box.isConnected) return null;
    const { from, outC, first, arrive, endT, stopT, wOut, back, last, netErr, backErr, lateErr } = res;
    if (T.cur?.t === t) {
      T.cur.plan = first ? AP.dayplan.fromTrip(t, t.trip) : null;
      T.cur.noOv = !first && !netErr ? { later: outC.later || null } : null;
      T.cur.ovErr = !first && netErr;
      // Fährt nach der Tour nichts mehr, gehört das ins Urteil
      AP.check.set(t, date, { plan: T.cur.plan, noOv: !!T.cur.noOv, noBack: first && !back.length && !backErr ? (last ? AP.fmtTime(last.dep) : true) : false, ovErr: T.cur.ovErr ? 'out' : first && !back.length && backErr ? 'back' : false });
      // Mit dem ÖV geht es an diesem Tag nicht auf, mit dem Auto schon: Der Plan zeigt das Auto, der Grund bleibt im Urteil
      const only = opt.time || opt.before || kept || T._mode?.id === dayId(t, date) ? '' : AP.check.carOnly(t, date);
      if (only) { AP.check.set(t, date, { only }); T._mode = { id: dayId(t, date), v: 'auto' }; AP.mytour.modeFrom(t, date, 'auto'); chooseTravel(el, t, o, date); return null; }
      T.glance(el, t); drawWx(el, t, date);
      T._shift = async (dir, btn) => {
        if (!first || T.cur?.t !== t) return;
        AP.$$('[data-dep]', el).forEach((b) => (b.disabled = true));
        const x = new Date(new Date(first.dep).getTime() + 6e4);
        const a = await travel(el, t, o, date, box, dir < 0 ? { before: first.dep } : { time: AP.fmtTime(x) }).catch(() => null);
        if (!a?.first) T.drawFlow(el, t);
      };
      T._setDep = async (hhmm) => {
        if (T.cur?.t !== t) return;
        AP.$$('[data-dep]', el).forEach((b) => (b.disabled = true));
        const a = await travel(el, t, o, date, box, { time: hhmm }).catch(() => null);
        if (!a?.first) { AP.toast(`Um ${hhmm} keine Verbindung gefunden`); T.drawFlow(el, t); }
      };
    }
    // Gewählte Tour unter «Profil»: Hin- und Rückfahrt dort auch ohne Netz zeigen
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
        outLine: first ? `${AP.fmtTime(first.dep)} ab ${first.from || ''}, ${first.transfers ? first.transfers + '×\u00a0umsteigen' : 'direkt'}` : '',
        backLine: back[0] ? `z. B. ${AP.fmtTime(back[0].dep)}` : ''
      };
      if (T.cur?.t === t) { T.drawFlow(el, t); AP.map.showRoute(T.cur.coords || t.g, t); T.drawMini(el, t, T.cur.coords || t.g); }
    }
    box.innerHTML = `
      <div class="card">
        <div class="row" style="justify-content:space-between"><b>Hin: ${AP.esc(o.name)} → ${AP.esc(t.ss.name)}</b></div>
        ${outC.length ? AP.transit.connHtml(outC[0]) + (outC.length > 1 ? `<details class="more-conn"><summary>Weitere Verbindungen</summary>${outC.slice(1, 4).map(AP.transit.connHtml).join('')}</details>` : '') : `<p class="muted">${netErr ? 'Der Fahrplan ist gerade nicht erreichbar. Sieh direkt bei der SBB nach oder versuche es später nochmals.' : outC.later ? `<b>An diesem Tag fährt keine Verbindung mehr dorthin.</b> Die nächste fährt am ${AP.transit.whenTxt(outC.later)}.` : 'Keine Verbindung gefunden.'}</p>${outC.later && dayIdx(outC.later.dep) > 0 ? `<button type="button" class="btn sm primary" id="tLater" style="margin-top:8px">Diesen Tag wählen</button>` : ''}`}
        ${AP.data.lift(t) ? `<p class="muted" style="margin:6px 0 0">Von hier mit der Bergbahn nach ${AP.esc(AP.cost.nice(AP.data.lift(t)[1]))}. Sie steht nicht im Fahrplan.</p>` : t.ss.d > 150 ? `<p class="muted" style="margin:6px 0 0">${AP.fmtNum(t.ss.d)} m von der Haltestelle bis zum Start.</p>` : ''}
        <a class="btn sm ghost" style="margin-top:8px" href="${AP.transit.sbbLink(from || o, t.ss, date, first ? AP.fmtTime(first.dep) : res.time)}" target="_blank" rel="noopener">${AP.ic('external', 16)} Billett bei SBB</a>
      </div>
      <div class="card">
        <b>Zurück: ${AP.esc(t.es.name)} → ${AP.esc(o.name)}</b>
        ${endT && (AP.isoDate(endT) !== date || endT.getHours() + endT.getMinutes() / 60 > AP.discover.sunsetHour(endT)) ? `<div class="notice danger" style="margin-top:8px">${AP.ic('alert')}<span>Mit dieser Verbindung wärst du erst nach dem Eindunkeln am Ziel. Früher starten oder einen anderen Tag wählen.</span></div>` : ''}
        ${endT ? `<p class="muted" style="margin:4px 0 0">Mit ${AP.fmtMin(AP.data.time(t))} Gehzeit und Pausen bist du etwa um ${AP.fmtTime(endT)} am Ziel${wOut ? `, um ${AP.fmtTime(stopT)} bei der Haltestelle${AP.data.lift(t, true) ? '' : ` (${AP.fmtNum(Math.round(t.es.d / 10) * 10)} m Luftlinie)`}` : ''}.</p>` : ''}
        ${back.length ? AP.transit.connHtml(back[0]) + (back.length > 1 ? `<details class="more-conn"><summary>Weitere Verbindungen</summary>${back.slice(1).map(AP.transit.connHtml).join('')}</details>` : '') : first && backErr ? `<div class="notice warn" style="margin-top:8px">${AP.ic('alert')}<span><b>Die Rückfahrt konnte nicht geprüft werden.</b> Der Fahrplan ist gerade nicht erreichbar.${last ? ` Die letzte Verbindung fährt um ${AP.fmtTime(last.dep)}.` : ' Sieh vor dem Start bei der SBB nach.'}</span></div><button type="button" class="btn sm" id="tBackAgain" style="margin-top:8px">Nochmals versuchen</button>` : first ? `<div class="notice danger" style="margin-top:8px">${AP.ic('alert')}<span>${last ? `<b>Die letzte Verbindung fährt schon um ${AP.fmtTime(last.dep)}.</b> Früher starten oder eine Übernachtung einplanen.` : back.later ? `<b>An diesem Tag fährt nichts mehr zurück.</b> Die nächste Verbindung ab ${AP.esc(t.es.name)} fährt erst am ${AP.transit.whenTxt(back.later)}. Anderen Tag wählen oder zu einer anderen Haltestelle wandern.` : 'Zu dieser Zeit fährt keine Verbindung mehr zurück. Früher starten oder eine Übernachtung einplanen.'}</span></div>` : '<p class="muted">Die Rückreise erscheint, sobald die Hinfahrt bekannt ist.</p>'}
        ${back.length && last ? (spare < 60 ? `<div class="notice warn" style="margin-top:8px">${AP.ic('clock')}<span><b>Wenig Reserve:</b> Die letzte Verbindung fährt um ${AP.fmtTime(last.dep)}. Spätestens um ${AP.fmtTime(goBy)} loslaufen.</span></div>` : `<p class="muted" style="margin:8px 0 0">Letzte Verbindung des Tages: <b>${AP.fmtTime(last.dep)}</b>. Dafür spätestens um ${AP.fmtTime(goBy)} loslaufen.</p>`) : back.length && lateErr ? '<p class="muted" style="margin:8px 0 0">Die letzte Verbindung des Tages konnte nicht geprüft werden.</p>' : ''}
      </div>
      <div id="tCost"></div>`;
    if (first && box.isConnected && T.cur?.t === t && T.travelMode() === 'oev') { const way = (T.cur.way = { mode: 'oev', date, out: first, back: back[0] || null, backErr, one: !T.endsAtStart(t) }); T.drawCost(el, t); liftHours(el, t, way); }
    const ba = AP.$('#tBackAgain', box); if (ba) ba.onclick = () => { ba.disabled = true; AP.netReset(); travel(el, t, o, date, box, opt); };
    const lt = AP.$('#tLater', box); if (lt) lt.onclick = () => AP.$(`#tDays [data-i="${dayIdx(outC.later.dep)}"]`)?.click();
    return { first };
  }

  // Stundenwetter und Sperrungen holen (gleiche Werte wie in der Liste). Ohne Netz: der Stand aus dem Offline-Paket, aber nur für den gleichen Tag
  async function weather(el, t, date) {
    const cur = T.cur, CK = AP.check, box = AP.$('#tWx', el); if (!box) return;
    if (!CK.facts(t, date).hours) box.innerHTML = '<div class="skeleton" style="height:180px"></div>';
    const { wxErr } = await CK.load([t], date);
    if (!CK.facts(t, date).hours) { const w = (await AP.offline?.tourPack(t.key).catch(() => null))?.wx; if (w?.hours?.length && w.date === date) CK.set(t, date, { hours: w.hours, at: w.at, stale: w.at }); }
    if (T.cur !== cur || cur.date !== date || !box.isConnected) return;
    drawWx(el, t, date); closures(el, t); reps(el, t); T.glance(el, t);
    // War der Wetterdienst nur ausgelastet, geht es von allein weiter, sobald er wieder antwortet (höchstens dreimal)
    if (!CK.facts(t, date).hours && wxErr?.wait && (cur.tries = (cur.tries || 0) + 1) <= 3) setTimeout(() => { if (T.cur === cur && cur.date === date) wxAgain(el); }, wxErr.wait + 800);
    else if (CK.facts(t, date).hours) cur.days?.();
  }
  const wxAgain = (el) => { const C = T.cur; if (C && AP.$('#tWxAgain', el)) { AP.check.facts(C.t, C.date).wxErr = false; weather(el, C.t, C.date); } };
  // Kommt das Netz zurück, holt die offene Tour das Wetter von allein
  window.addEventListener('online', () => setTimeout(() => { if (AP.app.view === 'tour') wxAgain(AP.$('#view')); }, 1200));
  function drawWx(el, t, date) {
    const box = AP.$('#tWx', el), CK = AP.check, f = CK.facts(t, date), r = CK.wx(t, date); if (!box || !r || T.cur?.date !== date) return;
    const v = r.v, note = (ic, x) => `<div class="notice warn" style="margin-top:10px">${AP.ic(ic)}<span>${x}</span></div>`;
    if (!v) {
      T.cur.wx = null;
      const a = CK.area(t, date);
      box.innerHTML = `<p class="t-p">${AP.ic('info', 17)}<span><b>Das genaue Wetter ist gerade nicht erreichbar.</b> ${a ? `Im Gebiet: ${AP.esc(CK.reason({ l: a.l, why: a.why }, a) || a.x)}, bis ${Math.round(a.v.tmax)}°. ` : ''}Prüfe es vor dem Start bei MeteoSchweiz.</span></p><button type="button" class="btn sm" id="tWxAgain">Nochmals versuchen</button>`;
      AP.$('#tWxAgain', box).onclick = () => { AP.netReset(); wxAgain(el); };
      return;
    }
    const { beg, fin } = CK.time(t, date), w = CK.window(t, date), sun = AP.dayplan.sun(date), hr = (d) => d.getHours() + d.getMinutes() / 60, uv = f.day?.uv, top = t.max || 0;
    box.innerHTML = `
      <div class="wx-verdict">${AP.wxIcon(v.code)}<div class="grow"><b>${AP.esc((r.why.join(', ') || CK.reason({ l: 'g', why: [] }, r)).replace(/^./, (c) => c.toUpperCase()))}</b>
        <div class="muted">in deiner Zeit, etwa ${AP.fmtTime(beg)} bis ${AP.fmtTime(fin)} Uhr${top ? `, auf ${AP.fmtNum(top)} m` : ''}</div></div></div>
      <div class="hours">${f.hours.filter((h) => h.hr >= 6 && h.hr <= 21).map((h) => `<div class="hour ${h.hr >= w.from && h.hr <= w.to ? 'walk' : ''}"><span class="num">${h.hr} Uhr</span>${AP.wxIcon(h.code, h.hr + 0.5 < hr(sun.rise) || h.hr + 0.5 > hr(sun.set) ? 'wxi night' : 'wxi')}<b class="num">${Math.round(h.temp)}°</b><span class="num hr-pp">${AP.ic('drop', 12)}${Math.round(h.pp ?? 0)}%</span><span class="num muted hr-g">${AP.ic('wind', 12)}${Math.round(h.gust ?? 0)}</span></div>`).join('')}</div>
      <p class="muted t-src">Blau ist deine Zeit, mit einer Stunde Spielraum. Wind: stärkste Böen in km/h.</p>
      <div class="grid2" style="margin-top:10px">
        <div><div class="muted">Temperatur</div><b class="num">${Math.round(v.tmin)}° bis ${Math.round(v.tmax)}°</b></div>
        <div><div class="muted">Frost ab</div><b class="num">${v.fl < 9000 ? AP.fmtNum(Math.round(v.fl / 50) * 50) + ' m' : 'nicht bekannt'}</b></div>
      </div>
      ${uv >= 6 ? note('sun', `Starke Sonne (UV-Index ${Math.round(uv)}): Sonnencreme und Hut mitnehmen.`) : ''}
      ${!t.winter && v.fl < top + 200 ? note('snow', v.fl < top - 200 ? 'Oben ist es unter null Grad: Frost, Schnee oder Eis wahrscheinlich.' : 'Am höchsten Punkt ist es nahe bei null Grad. Glatte Stellen oder Schnee möglich.') : ''}
      ${t.winter && v.fl < 9000 && v.fl > top + 300 ? note('snow', `Tauwetter bis über den höchsten Punkt: ${t.kind === 'winterhike' ? 'Der Schnee wird nass und rutschig, gute Schuhe nötig.' : 'Der Schnee wird nass und schwer. Im steilen Gelände sind Nass- und Gleitschneelawinen möglich.'}`) : ''}
      ${f.stale ? note('info', `${AP.offTxt('Wetterdienst')}: Prognose vom ${new Date(f.stale).toLocaleDateString('de-CH')}, ${AP.fmtTime(f.stale)} Uhr.`) : ''}
      <p class="muted t-src">Prognose: MeteoSchweiz (ICON-CH) und ein zweites Modell, über Open-Meteo. Bei Wind und Niederschlag gilt der höhere Wert.</p>`;
    T.cur.wx = { verdict: { level: r.l, reasons: r.why, tmin: v.tmin, tmax: v.tmax }, uv, fl: v.fl };
  }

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
