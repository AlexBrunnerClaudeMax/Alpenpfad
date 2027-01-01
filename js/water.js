/* Trinkwasser.
   Tour: Wo am Weg kann ich die Flasche füllen, wie weit ist es bis zum nächsten Wasser und wie viel nehme ich mit?
   Karte: alle eingetragenen Stellen. Sie liegen fest in der App (data/wasser.json, aus OpenStreetMap, gebaut mit tools/wasser-bauen.mjs),
   darum sind sie sofort da, auch ohne Internet. Hütten aus data/poi.json.
   Ehrlich bleiben: «Trinkwasser» heisst nur, was so eingetragen ist. Brunnen ohne Angabe sind «nicht bestätigt»,
   Quellen sind unbehandelt, und was als nicht trinkbar gilt, erscheint gar nicht. */
(function () {
  'use strict';
  const AP = window.AP;
  const W = (AP.water = { on: false });
  let bound = false, legendEl = null, failed = false;

  // ---------- Arten ----------
  W.KIND = {
    d: { n: 'Trinkwasser', s: 'Als Trinkwasser eingetragen.', c: '#0369A1', bg: '#E0F2FE', ic: 'drop' },
    f: { n: 'Brunnen, nicht bestätigt', s: 'Ob das Wasser trinkbar ist, ist nicht eingetragen. Schau auf das Schild am Brunnen. Steht dort «Kein Trinkwasser», trink nicht davon.', c: '#475569', bg: '#F1F5F9', ic: 'drop' },
    s: { n: 'Quelle', s: 'Unbehandeltes Wasser. Nur gefiltert oder abgekocht trinken, vor allem unterhalb von Weiden.', c: '#0F766E', bg: '#CCFBF1', ic: 'wind' },
    h: { n: 'Hütte oder Berggasthaus', s: 'Getränke gibt es, wenn offen ist. Ob gerade offen ist, weiss die App nicht.', c: '#B45309', bg: '#FFF1E6', ic: 'hut' }
  };
  // Aus einem OpenStreetMap-Eintrag eine Stelle machen, oder null, wenn man dort nicht trinken kann oder darf
  W.parse = (x) => {
    const g = x.tags || {}, lon = x.lon ?? x.center?.lon, lat = x.lat ?? x.center?.lat, dw = String(g.drinking_water || '').toLowerCase();
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    if (/^(no|not_|untreated_no)/.test(dw) || /^(private|no|customers)$/.test(g.access || '') || g.disused === 'yes' || g.abandoned === 'yes') return null;
    const sure = /^(yes|treated|conditional)$/.test(dw) || g['drinking_water:legal'] === 'yes';
    let k = '';
    if (g.natural === 'spring') k = sure ? 'd' : 's';
    else if (g.amenity === 'drinking_water' || sure) k = 'd';
    else if (g.amenity === 'fountain') { if (/splash|decorative|stone_block/.test(g.fountain || '')) return null; k = 'f'; }
    else if (g.amenity === 'water_point') k = 'f';
    if (!k) return null;
    const flag = /^(yes|summer|spring|autumn)$/.test(g.seasonal || '') || /off/.test(g.opening_hours || '') ? 1 : 0;
    return [+lon.toFixed(5), +lat.toFixed(5), k, String(g.name || '').slice(0, 60), parseInt(g.ele, 10) || 0, flag];
  };
  // Die Datei einmal lesen: { stand, bb, pts: [[lon, lat, Art, Name, Höhe, zeitweise]] }
  W.unpack = (d) => { let x = 0, y = 0; return { stand: d.stand, bb: d.bb, at: +new Date(d.stand + 'T12:00'), pts: d.p.map((r) => { x += r[0]; y += r[1]; return [x / 1e5, y / 1e5, 'dfs'[r[2]], r[3] || '', r[4] || 0, r[5] || 0]; }) }; };
  let data = null, loading = null;
  W.load = () => data ? Promise.resolve(data) : (loading = loading || fetch('./data/wasser.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => (data = W.unpack(d))).finally(() => { loading = null; }));

  // ---------- Entlang einer Route ----------
  const RADIUS = 250;
  // Wo kommt man an einer Stelle vorbei? Hin und zurück sind zwei Vorbeigänge. Meter ab Start und Abstand vom Weg
  W.passes = (ll, coords, cum, max = RADIUS) => {
    const k = 111320, cos = Math.cos((ll[1] * Math.PI) / 180), out = []; let cur = null;
    for (let i = 1; i < coords.length; i++) {
      const ax = (coords[i - 1][0] - ll[0]) * k * cos, ay = (coords[i - 1][1] - ll[1]) * k, bx = (coords[i][0] - ll[0]) * k * cos, by = (coords[i][1] - ll[1]) * k;
      const dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-9))), d = Math.hypot(ax + u * dx, ay + u * dy);
      if (d > max) { if (cur && cum[i] - cur.end > 400) { out.push(cur); cur = null; } continue; }
      const at = cum[i - 1] + u * (cum[i] - cum[i - 1]);
      if (!cur || d < cur.d) cur = { at, d, end: cum[i] }; else cur.end = cum[i];
    }
    if (cur) out.push(cur);
    return out.map(({ at, d }) => ({ at, d }));
  };
  // Alle Stellen in der Reihenfolge des Wegs, mehrere Einträge am gleichen Ort nur einmal (der verlässlichere zählt)
  const RANK = { d: 0, h: 1, f: 2, s: 3 };
  W.along = (raw, coords) => {
    const cum = AP.data.cum(coords), L = cum[cum.length - 1] || 1, all = [];
    for (const p of raw) { const v = W.passes(p, coords, cum, p[2] === 's' ? 80 : RADIUS); if (v.length) all.push({ ll: [p[0], p[1]], k: p[2], name: p[3] || '', ele: p[4] || 0, flag: p[5] || 0, d: Math.min(...v.map((q) => q.d)), v }); }
    all.sort((a, b) => RANK[a.k] - RANK[b.k] || a.d - b.d);
    const keep = [];
    for (const p of all) if (!keep.some((q) => AP.dist(q.ll, p.ll) < (q.k === p.k || p.k === 'f' ? 45 : p.k === 's' ? 60 : 0))) keep.push(p);
    const list = keep.flatMap((p) => p.v.map((v, i) => ({ ...p, v: undefined, at: v.at, d: v.d, again: i > 0 }))).sort((a, b) => a.at - b.at);
    list.total = L;
    return list;
  };
  /* Längste Strecke ohne sicheres Wasser. share(m) = Anteil der Gehzeit bis Meter m, walk = Gehzeit in Minuten.
     dry = im Winter: mit keiner Stelle rechnen. Als Faustregel gilt ein halber Liter pro Stunde. */
  W.plan = (list, share, walk, dry) => {
    const L = list.total, stops = [0, ...(dry ? [] : list.filter((p) => p.k === 'd' && !p.flag).map((p) => p.at)), L]; let best = [0, L, -1];
    for (let i = 1; i < stops.length; i++) { const m = (share(stops[i]) - share(stops[i - 1])) * walk; if (m > best[2]) best = [stops[i - 1], stops[i], m]; }
    return { from: best[0], to: best[1], min: Math.round(best[2]), litres: Math.max(0.5, Math.ceil((best[2] / 60) * 0.5 * 2) / 2) };
  };
  W.isDry = (date, t) => !!t?.winter || [11, 12, 1, 2, 3, 4].includes(+String(date || AP.isoDate(new Date())).slice(5, 7));

  // Wasser zu einer Tour. Ausserhalb des Gebiets der Datei weiss die App nichts, das ist nicht «kein Wasser»
  W.forTour = async (t, coords) => {
    try {
      const d = await W.load(); let a = 180, b = 90, c = -180, e = -90;
      for (const p of coords) { a = Math.min(a, p[0]); c = Math.max(c, p[0]); b = Math.min(b, p[1]); e = Math.max(e, p[1]); }
      if (a < d.bb[0] || b < d.bb[1] || c > d.bb[2] || e > d.bb[3]) return { pts: null, fail: false, out: true };
      return { pts: d.pts.filter((p) => p[0] > a - 0.005 && p[0] < c + 0.005 && p[1] > b - 0.004 && p[1] < e + 0.004), at: d.at };
    } catch {
      const pk = await AP.offline?.tourPack?.(String(t.key)).catch(() => null);
      return pk?.water?.pts ? { pts: pk.water.pts, at: pk.water.at } : { pts: null, fail: true };
    }
  };
  const huts = (coords) => (AP.data.hutsNear?.(coords.filter((_, i) => i % Math.max(1, Math.ceil(coords.length / 300)) === 0), 300) || []).filter((h) => h.type !== 1).map((h) => [h.lon, h.lat, 'h', h.name, h.ele || 0, 0]);
  W.list = async (t, coords, opt) => {
    const r = await W.forTour(t, coords, opt), list = W.along([...(r.pts || []), ...huts(coords)], coords);
    list.at = r.at || null; list.fail = !!r.fail; list.known = !!r.pts; list.out = !!r.out;
    return list;
  };
  // Nächste Stelle vor mir (mindestens 40 m weiter), für die Aufnahme
  W.next = (list, at) => list?.find((p) => p.k !== 's' && p.at > at + 40) || null;

  // ---------- Tour-Seite ----------
  const kmT = (m) => (m / 1000).toFixed(1);
  W.tourCard = async (box, t, coords, prof, date, force) => {
    if (!box) return;
    const my = (box._my = (box._my || 0) + 1);
    if (!box.firstElementChild || force) box.innerHTML = '<div class="skeleton" style="height:120px"></div>';
    const list = await W.list(t, coords);
    if (box._my !== my || !box.isConnected) return;
    const L = list.total, dry = W.isDry(date, t), pts = AP.sun.samples(coords, prof), walk = AP.data.time(t) * 1.2;
    const share = (m) => { const u = m / L; let i = 1; while (i < pts.length - 1 && pts[i].u < u) i++; const a = pts[i - 1], b = pts[i]; return !b ? u : a.share + (b.share - a.share) * Math.max(0, Math.min(1, (u - a.u) / (b.u - a.u || 1))); };
    const one = list.filter((p) => !p.again), sure = one.filter((p) => p.k === 'd'), maybe = one.filter((p) => p.k === 'f'), hut = one.filter((p) => p.k === 'h'), P = W.plan(list, share, walk, dry), whole = P.from < 1 && P.to > L - 1;
    const n = (x, a, b) => `${x} ${x === 1 ? a : b}`, l = P.litres % 1 ? P.litres.toFixed(1) : P.litres;
    const head = !list.known ? (list.out ? 'Hier kennt die App keine Brunnen' : 'Wasserstellen gerade nicht abrufbar') : sure.length ? `${n(sure.length, 'Stelle', 'Stellen')} mit Trinkwasser am Weg` : maybe.length ? 'Kein bestätigtes Trinkwasser am Weg' : 'Am Weg ist kein Trinkwasser eingetragen';
    const adv = !list.known ? `Rechne so, als gäbe es unterwegs kein Wasser: mindestens <b>${l} Liter</b> pro Person.`
      : whole ? `Nimm für die ganze Tour mindestens <b>${l} Liter</b> pro Person mit.`
      : `Längste Strecke ohne Wasser: <b>Kilometer ${kmT(P.from)} bis ${kmT(P.to)}</b>, etwa ${AP.fmtMin(Math.round(P.min / 5) * 5)}. Dafür brauchst du mindestens <b>${l} Liter</b> pro Person.`;
    const show = one.slice(0, 14);
    box.innerHTML = `<div class="card wa-card">
        <div class="wa-head"><span class="wa-ic">${AP.ic('drop', 20)}</span><div class="grow"><b>${head}</b><p>${adv}</p></div></div>
        ${list.known && one.length ? `<div class="wa-line" aria-hidden="true">${list.map((p) => `<i class="${p.k}" style="left:${((p.at / L) * 100).toFixed(1)}%"></i>`).join('')}</div><div class="su-km num"><span>Start</span><span>${kmT(L / 2)} km</span><span>${kmT(L)} km</span></div>` : ''}
        ${dry && list.known && (sure.length || maybe.length) ? `<div class="notice warn" style="margin-top:10px">${AP.ic('snow')}<span><b>Von November bis April sind viele Brunnen abgestellt.</b> Darum ist die Menge ohne Nachfüllen gerechnet.</span></div>` : ''}
        ${list.fail ? `<button type="button" class="btn sm" id="waAgain" style="margin-top:10px">Nochmals versuchen</button>` : ''}
      </div>
      ${show.length ? `<div class="card tight wa-list">${show.map((p, i) => `<button type="button" class="list-item" data-wa="${i}"><div class="li-ic" style="background:${W.KIND[p.k].bg};color:${W.KIND[p.k].c}">${AP.ic(W.KIND[p.k].ic)}</div><div class="grow"><b>${AP.esc(p.name || W.KIND[p.k].n)}</b><small>Kilometer ${kmT(p.at)}, ${p.d < 25 ? 'direkt am Weg' : `${Math.round(p.d / 10) * 10} m neben dem Weg`}${p.name ? ' · ' + W.KIND[p.k].n : ''}${p.flag ? ' · nur zeitweise' : ''}</small></div>${AP.ic('next', 18)}</button>`).join('')}</div>${one.length > 14 ? `<p class="muted su-note">Und ${one.length - 14} weitere, alle auf der Karte.</p>` : ''}` : ''}
      <p class="muted su-note">Faustregel: ein halber Liter pro Stunde, bei Hitze mehr. ${list.known ? `Quelle: OpenStreetMap${list.at ? `, Stand ${new Date(list.at).toLocaleDateString('de-CH')}` : ''}. Nicht jede Stelle ist eingetragen, und ein Brunnen kann abgestellt sein.` : hut.length ? 'Die Hütten sind in der App gespeichert, die Brunnen nicht.' : ''}</p>
      <button type="button" class="btn sm" id="waMap">${AP.ic('map', 16)} Wasser auf der Karte</button>`;
    AP.$$('[data-wa]', box).forEach((b) => (b.onclick = () => { const p = show[+b.dataset.wa]; AP.haptic?.(5); W.toggle(true); AP.map.gl?.flyTo({ center: p.ll, zoom: 15.5, padding: AP.map.padding(), duration: 900 }); W.info(p); }));
    const ag = AP.$('#waAgain', box); if (ag) ag.onclick = () => W.tourCard(box, t, coords, prof, date, true);
    AP.$('#waMap', box).onclick = () => { AP.haptic?.(6); W.toggle(true); setTimeout(() => AP.map.fit(coords), 340); };
    return { list, plan: P, text: !list.known ? (list.out ? 'hier nicht bekannt' : 'gerade nicht abrufbar') : sure.length ? n(sure.length, 'Stelle am Weg', 'Stellen am Weg') : `keines eingetragen, ${l} Liter mitnehmen` };
  };
  W.info = (p) => {
    const K = W.KIND[p.k] || W.KIND.f;
    AP.modal(`<div class="row" style="justify-content:space-between;gap:8px;margin-bottom:8px"><h2 style="margin:0">${AP.esc(p.name || K.n)}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="card"><b>${K.n}${p.ele ? `, ${AP.fmtNum(+p.ele)} m` : ''}</b><p class="muted" style="margin:6px 0 0">${K.s}${p.flag ? ' Laut Eintrag läuft das Wasser nur zu gewissen Zeiten.' : p.k === 'd' || p.k === 'f' ? ' Im Winter kann der Brunnen abgestellt sein.' : ''}</p></div>
      <a class="btn block" style="margin-top:10px" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${p.ll[1]},${p.ll[0]}">${AP.ic('walk', 17)} Weg dorthin</a>
      <p class="muted" style="margin:10px 2px 0;font-size:12.5px">Quelle: ${p.k === 'h' ? 'Hüttenverzeichnis der App' : 'OpenStreetMap'}. ${p.ll[1].toFixed(5)}, ${p.ll[0].toFixed(5)}</p>`);
  };

  // ---------- Karte ----------
  // Alte Zwischenspeicher der früheren Abfrage räumen
  for (const k of ['waterCells3', 'waterCells4', 'waterTours1']) if (AP.store.get(k, null)) AP.store.set(k, null);

  // Hochauflösende Medaillon-Symbole mit weichem Schatten & klarem Kontrast
  function makeIcon(c1, c2, drawFn) {
    const sz = 72, cv = document.createElement('canvas');
    cv.width = sz; cv.height = sz;
    const x = cv.getContext('2d');
    x.save();
    x.shadowColor = 'rgba(15, 23, 42, 0.34)';
    x.shadowBlur = 7;
    x.shadowOffsetY = 3;
    x.beginPath(); x.arc(36, 34, 26, 0, Math.PI * 2);
    x.fillStyle = '#FFFFFF'; x.fill();
    x.restore();
    const g = x.createLinearGradient(0, 8, 0, 60);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    x.beginPath(); x.arc(36, 34, 22, 0, Math.PI * 2);
    x.fillStyle = g; x.fill();
    drawFn(x);
    return { width: sz, height: sz, data: new Uint8Array(x.getImageData(0, 0, sz, sz).data) };
  }

  function registerIcons(map) {
    if (!map.hasImage('ic-w-fountain')) {
      map.addImage('ic-w-fountain', makeIcon('#0EA5E9', '#0369A1', (x) => {
        x.fillStyle = '#FFFFFF';
        x.beginPath();
        x.moveTo(36, 19);
        x.bezierCurveTo(36, 19, 47, 32, 47, 39);
        x.arc(36, 39, 11, 0, Math.PI, false);
        x.bezierCurveTo(25, 32, 36, 19, 36, 19);
        x.fill();
      }), { pixelRatio: 2 });
    }
    // Brunnen ohne Angabe: gleicher Tropfen, aber grau und nur umrandet
    if (!map.hasImage('ic-w-maybe')) {
      map.addImage('ic-w-maybe', makeIcon('#94A3B8', '#64748B', (x) => {
        x.strokeStyle = '#FFFFFF'; x.lineWidth = 3.4;
        x.beginPath(); x.moveTo(36, 20); x.bezierCurveTo(36, 20, 46, 32, 46, 39); x.arc(36, 39, 10, 0, Math.PI, false); x.bezierCurveTo(26, 32, 36, 20, 36, 20); x.stroke();
      }), { pixelRatio: 2 });
    }
    if (!map.hasImage('ic-w-spring')) {
      map.addImage('ic-w-spring', makeIcon('#14B8A6', '#0F766E', (x) => {
        x.strokeStyle = '#FFFFFF'; x.lineWidth = 4; x.lineCap = 'round';
        x.beginPath(); x.moveTo(22, 30); x.quadraticCurveTo(29, 24, 36, 30); x.quadraticCurveTo(43, 36, 50, 30); x.stroke();
        x.beginPath(); x.moveTo(22, 40); x.quadraticCurveTo(29, 34, 36, 40); x.quadraticCurveTo(43, 46, 50, 40); x.stroke();
      }), { pixelRatio: 2 });
    }
    if (!map.hasImage('ic-w-hut')) {
      map.addImage('ic-w-hut', makeIcon('#F59E0B', '#B45309', (x) => {
        x.fillStyle = '#FFFFFF';
        x.beginPath(); x.moveTo(36, 20); x.lineTo(50, 33); x.lineTo(46, 33); x.lineTo(46, 46); x.lineTo(26, 46); x.lineTo(26, 33); x.lineTo(22, 33); x.closePath(); x.fill();
      }), { pixelRatio: 2 });
    }
  }

  function updateLegendStatus(msg) {
    if (!legendEl) return;
    const st = AP.$('#wlStat', legendEl);
    if (st) st.innerHTML = msg || '';
  }

  function showLegend(on) {
    if (legendEl) { legendEl.remove(); legendEl = null; }
    if (!on) return;
    legendEl = document.createElement('div');
    legendEl.id = 'waterLegend';
    legendEl.className = 'water-legend';
    legendEl.innerHTML = `
      <div class="wl-row"><span class="wl-it"><i style="background:#0369A1"></i>Trinkwasser</span>
      <span class="wl-it"><i style="background:#64748B"></i>nicht bestätigt</span>
      <span class="wl-it"><i style="background:#0F766E"></i>Quelle</span>
      <span class="wl-it"><i style="background:#B45309"></i>Hütte</span></div>
      <button type="button" id="wlClose" aria-label="Trinkwasser ausblenden">${AP.ic('close', 18)}</button>
      <div id="wlStat" class="wl-stat" aria-live="polite"></div>`;
    document.body.appendChild(legendEl);
    AP.$('#wlClose', legendEl).onclick = () => W.toggle(false);
  }

  const ensureLayer = () => {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return false;
    registerIcons(map);
    if (!map.getSource('water')) map.addSource('water', { type: 'geojson', data: AP.map.fc([]) });
    if (!map.getLayer('water-pts')) {
      map.addLayer({
        id: 'water-pts',
        type: 'symbol',
        source: 'water',
        minzoom: 7.5,
        layout: {
          visibility: W.on ? 'visible' : 'none',
          'icon-image': ['match', ['get', 'kind'], 's', 'ic-w-spring', 'h', 'ic-w-hut', 'f', 'ic-w-maybe', 'ic-w-fountain'],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 7.5, 0.48, 10.5, 0.72, 13.5, 0.96],
          // Von weit weg nur so viele Symbole, wie Platz haben, sicheres Wasser zuerst. Nah alle
          'icon-allow-overlap': ['step', ['zoom'], false, 13, true],
          'icon-padding': 3,
          'symbol-sort-key': ['match', ['get', 'kind'], 'd', 1, 'h', 2, 'f', 3, 4],
          'text-field': ['step', ['zoom'], '', 11.4, ['get', 'label']],
          'text-font': ['Frutiger Neue Condensed Bold'],
          'text-size': 11.5,
          'text-anchor': 'top',
          'text-offset': [0, 1.3],
          'text-max-width': 11,
          'text-optional': true,
          'icon-pitch-alignment': 'viewport',
          'text-pitch-alignment': 'viewport'
        },
        paint: {
          'text-color': '#0F172A',
          'text-halo-color': 'rgba(255,255,255,0.96)',
          'text-halo-width': 2.0
        }
      });
      map.on('click', 'water-pts', (e) => {
        const f = e.features?.[0]; if (!f) return;
        const p = f.properties || {};
        const ll = f.geometry?.coordinates;
        W.info({ k: p.kind, name: p.name, ele: +p.ele || 0, flag: +p.flag || 0, ll });
      });
    }
    return true;
  };

  const render = () => {
    if (!ensureLayer()) return;
    const map = AP.map.gl;
    if (!W.on) {
      map.setLayoutProperty('water-pts', 'visibility', 'none');
      return;
    }
    map.setLayoutProperty('water-pts', 'visibility', 'visible');
    if (shown && map.getSource('water') === shown) return status(); // die Stellen sind schon auf der Karte
    const feats = [];
    for (const p of data?.pts || []) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0], p[1]] }, properties: { name: p[3], label: p[3], kind: p[2], ele: p[4], flag: p[5] } });
    for (const h of (AP.data?.poi?.huts || [])) {
      if (!h || h[4] === 1) continue;
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [h[2], h[1]] }, properties: { name: h[0], label: h[0], kind: 'h', ele: h[3] || 0, flag: 0 } });
    }
    AP.map.setData('water', AP.map.fc(feats));
    if (data && AP.data?.poi?.huts?.length) shown = map.getSource('water');
    status();
  };
  let shown = null;

  const status = () => {
    if (failed) {
      updateLegendStatus('Brunnen gerade nicht abrufbar. <button type="button" id="wlAgain">Nochmals</button>');
      const b = legendEl && AP.$('#wlAgain', legendEl); if (b) b.onclick = show;
    } else if (!data) updateLegendStatus('Brunnen werden geladen …');
    else updateLegendStatus([AP.map.gl.getZoom() < 13 ? 'Näher heranzoomen zeigt alle.' : '', W.isDry() ? 'Im Winter sind viele Brunnen abgestellt.' : ''].filter(Boolean).join(' '));
  };
  async function show() {
    failed = false; render();
    if (!data) { try { await W.load(); } catch { failed = true; } if (W.on) render(); }
  }

  W.toggle = (on) => {
    W.on = !!on;
    showLegend(W.on);
    AP.map.whenReady(() => {
      ensureLayer();
      if (!bound && AP.map.gl) {
        bound = true;
        AP.map.gl.on('moveend', () => { if (W.on) status(); });
        AP.on('map:style', () => { if (W.on) setTimeout(render, 240); });
      }
      if (W.on) { if (!AP.wide()) AP.panel.set('peek'); show(); } else render();
    });
    AP.emit('overlays');
  };
})();
