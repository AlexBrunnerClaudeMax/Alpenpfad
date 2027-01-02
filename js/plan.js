/* Eigene Route zeichnen & planen: klarer Start-/Stopp-Modus, Undo/Redo, Einzelpunkt löschen/verschieben, Live-Daten & Speichern */
(function () {
  'use strict';
  const AP = window.AP;
  const PL = (AP.plan = {
    active: false,
    drawing: true,
    pts: [],
    segs: [],
    mode: 'path',
    step: 'edit',
    kind: 'loop',
    ss: null,
    es: null,
    loop: false,
    selIdx: -1,
    customName: '',
    autoName: ''
  });

  let marks = [], el = null, busy = 0, hist = [], future = [], toolbarEl = null;
  const segCache = new Map();
  const ptEleCache = new Map();

  const cloneSnap = () => ({
    pts: PL.pts.map((p) => p.slice()),
    loop: !!PL.loop,
    selIdx: PL.selIdx,
    customName: PL.customName || ''
  });
  const snap = (clearRedo = true) => {
    hist.push(cloneSnap());
    if (hist.length > 80) hist.shift();
    if (clearRedo) future = [];
  };
  PL.canUndo = () => hist.length > 0;
  PL.canRedo = () => future.length > 0;

  const SAC = { hiking: 1, mountain_hiking: 2, demanding_mountain_hiking: 3, alpine_hiking: 4, demanding_alpine_hiking: 5, difficult_alpine_hiking: 6 };
  let slowAt = 0;

  const segKey = (a, b, mode = PL.mode) => `${mode}:${a[0].toFixed(5)},${a[1].toFixed(5)}>${b[0].toFixed(5)},${b[1].toFixed(5)}`;

  const route = async (a, b) => {
    if (PL.mode === 'line') return { coords: [a.slice(), b.slice()], straight: true };
    const key = segKey(a, b, 'path');
    if (segCache.has(key)) return segCache.get(key);
    const u = `https://brouter.de/brouter?lonlats=${a[0].toFixed(6)},${a[1].toFixed(6)}|${b[0].toFixed(6)},${b[1].toFixed(6)}&profile=hiking-mountain&alternativeidx=0&format=geojson`;
    try {
      const main = (async () => {
        for (let k = 0; ; k++) {
          try { return await AP.fetchJSON(u, { ttl: 36e5, timeout: 10000 }); }
          catch (e) { if (k >= 1 || navigator.onLine === false) throw e; await new Promise((r) => setTimeout(r, 700)); }
        }
      })();
      main.then(() => { slowAt = 0; }, () => {});
      const wait = (ms) => new Promise((r) => setTimeout(r, ms, null));
      const recent = Date.now() - slowAt < 3 * 6e4;
      let d = await Promise.race([main, wait(recent ? 1800 : 3500)]);
      if (!d) {
        const alt = await Promise.race([main, route2(a, b)]);
        if (alt?.alt) { slowAt = Date.now(); segCache.set(key, alt); return alt; }
        d = alt || await main;
      }
      const f = d.features?.[0], c = f?.geometry?.coordinates;
      if (!c?.length) throw 0;
      const m = f.properties?.messages || [], h = m[0] || [], iD = h.indexOf('Distance'), iT = h.indexOf('WayTags');
      let T = 1, tot = 0, mk = 0, ferry = 0;
      for (const r of m.slice(1)) {
        const dd = +r[iD] || 0, tags = r[iT] || '';
        tot += dd;
        if (/route=ferry/.test(tags)) ferry += dd;
        if (/route_hiking/.test(tags)) mk += dd;
        const s = (tags.match(/sac_scale=(\w+)/) || [])[1];
        T = Math.max(T, SAC[s] || 1);
      }
      const ele = c.map((x) => (Number.isFinite(x[2]) ? x[2] : null));
      const res = { coords: c.map((x) => [x[0], x[1]]), ele, T, marked: tot ? mk / tot : 0, ferry };
      segCache.set(key, res);
      return res;
    } catch (e) {
      const alt = await route2(a, b);
      if (alt) { segCache.set(key, alt); return alt; }
      return { coords: [a.slice(), b.slice()], straight: true, fallbackLine: true, off: !(e === 0 || (e?.status >= 400 && e.status < 500 && e.status !== 429)) };
    }
  };

  // Ersatz über OSM-Fusswege
  const route2 = async (a, b) => {
    if (navigator.onLine === false) return null;
    try {
      const d = await AP.fetchJSON(`${AP.osrm}/routed-foot/route/v1/foot/${a[0].toFixed(6)},${a[1].toFixed(6)};${b[0].toFixed(6)},${b[1].toFixed(6)}?overview=full&geometries=geojson`, { ttl: 36e5, timeout: 8000 });
      const c = d.routes?.[0]?.geometry?.coordinates;
      if (!(c?.length > 1) || (d.waypoints || []).some((w) => w.distance > 450)) return null;
      return { coords: c.map((x) => [x[0], x[1]]), alt: true };
    } catch { return null; }
  };
  PL.route2 = route2;

  const allCoords = () => {
    if (PL.segs.length && PL.segs.length === PL.pts.length - 1) {
      return PL.segs.flatMap((s, i) => (i ? s.coords.slice(1) : s.coords));
    }
    return PL.pts.slice();
  };
  const lenKm = (c) => (c.length < 2 ? 0 : c.reduce((a, p, i) => (i ? a + AP.dist(c[i - 1], p) : 0), 0) / 1000);

  const onPath = (i) => {
    if (!PL.pts[i]) return null;
    const s = PL.segs[i - 1], n = PL.segs[i];
    const q = s && !s.straight && !s.provisional ? s.coords[s.coords.length - 1] : n && !n.straight && !n.provisional ? n.coords[0] : null;
    return q && AP.dist(q, PL.pts[i]) < 900 ? q : PL.pts[i];
  };

  // Schnelle Punkthöhe für sofortige Live-Höhenmeter schon während des Tippens
  const ptKey = (ll) => `${ll[0].toFixed(4)},${ll[1].toFixed(4)}`;
  const fetchPtEle = (ll) => {
    if (!ll) return;
    const k = ptKey(ll);
    if (ptEleCache.has(k)) return;
    ptEleCache.set(k, null);
    AP.place?.height?.(ll).then((h) => {
      if (Number.isFinite(h)) {
        ptEleCache.set(k, Math.round(h));
        if (PL.active) updateLiveMetrics(false);
      }
    }).catch(() => {});
  };

  // Automatischer Routenname aus Start-/Zielort, solange der Nutzer keinen eigenen Namen eingibt
  let nameTok = 0;
  async function refreshAutoName() {
    if (!PL.pts.length) { PL.autoName = ''; syncNameInput(); return; }
    const my = ++nameTok;
    const p0 = PL.pts[0], pEnd = PL.pts[PL.pts.length - 1];
    const isClosed = PL.pts.length >= 3 && AP.dist(p0, pEnd) < 300;
    const midPt = isClosed ? PL.pts[Math.floor(PL.pts.length / 2)] : null;
    const labelFor = async (ll) => {
      if (!ll) return '';
      const s = (AP.data.sights || []).find((x) => AP.dist(x.ll, ll) < 650);
      if (s) return s.name;
      const h = (AP.data.poi?.huts || []).find((x) => AP.dist([x[2], x[1]], ll) < 550);
      if (h) return h[0];
      const st = await AP.place?.stations?.(ll, 1).then((a) => (a?.[0]?.d < 900 ? a[0].name.split(',')[0] : ''), () => '');
      if (st) return st;
      const cm = await AP.place?.commune?.(ll).then((n) => (n ? n.replace(/ [A-Z]{2}$/, '') : ''), () => '');
      return cm || '';
    };
    const [n0, nMid, nEnd] = await Promise.all([labelFor(p0), midPt ? labelFor(midPt) : '', !isClosed && PL.pts.length > 1 ? labelFor(pEnd) : '']);
    if (my !== nameTok || !PL.active) return;
    if (PL.toName && PL.ss) PL.autoName = titleOf();
    else if (isClosed && n0) PL.autoName = nMid && nMid !== n0 ? `Rundtour ${n0} – ${nMid}` : `Rundtour ab ${n0}`;
    else if (n0 && nEnd && n0 !== nEnd) PL.autoName = `${n0} – ${nEnd}`;
    else if (n0) PL.autoName = `Route ab ${n0}`;
    else PL.autoName = `Eigene Route ${(AP.store.get('own', []).length || 0) + 1}`;
    syncNameInput();
  }

  function syncNameInput() {
    if (!el) return;
    const inp = AP.$('#plName', el);
    if (!inp) return;
    inp.placeholder = PL.autoName || 'Name deiner Route eingeben …';
    if (!PL.customName && document.activeElement !== inp) inp.value = '';
  }

  // Schwebende Matte-Glass Zeichen-Toolbar direkt über der Karte
  function ensureToolbar() {
    if (!PL.active || PL.step !== 'edit') {
      removeToolbar();
      return;
    }
    if (typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body?.appendChild) return;
    if (!toolbarEl) {
      toolbarEl = document.createElement('div');
      toolbarEl.id = 'drawToolbar';
      toolbarEl.className = 'draw-toolbar';
      toolbarEl.setAttribute('role', 'toolbar');
      toolbarEl.setAttribute('aria-label', 'Routen-Zeichnen Werkzeugleiste');
      document.body.appendChild(toolbarEl);
    }
    const hasPts = PL.pts.length > 0;
    const canSave = PL.pts.length >= 2;
    const delLbl = PL.selIdx >= 0 && PL.selIdx < PL.pts.length ? `Punkt ${ptLabel(PL.selIdx)} löschen` : 'Letzten Punkt löschen';
    toolbarEl.innerHTML = `
      <div class="dt-top">
        <button type="button" class="dt-mode ${PL.drawing ? 'on' : 'paused'}" id="plDrawToggle" aria-pressed="${PL.drawing}" title="${PL.drawing ? 'Zeichnen pausieren, um die Karte frei zu verschieben' : 'Zeichnen fortsetzen'}">
          <i class="dt-dot"></i>
          <span>${PL.drawing ? 'Zeichnen aktiv' : 'Zeichnen pausiert'}</span>
        </button>
        <div class="dt-live num" id="dtLive">${liveBadgeText()}</div>
        <button type="button" class="dt-ic dt-close" id="dtClose" title="Zeichnen beenden" aria-label="Zeichnen beenden">${AP.ic('close', 16)}</button>
      </div>
      <div class="dt-actions">
        <button type="button" class="dt-btn" id="plTbUndo" ${PL.canUndo() ? '' : 'disabled'} title="Rückgängig (Ctrl+Z)" aria-label="Rückgängig">${AP.ic('undo', 16)}<span>Undo</span></button>
        <button type="button" class="dt-btn" id="plTbRedo" ${PL.canRedo() ? '' : 'disabled'} title="Wiederholen (Ctrl+Y)" aria-label="Wiederholen">${AP.ic('redo', 16)}<span>Redo</span></button>
        <button type="button" class="dt-btn ${PL.selIdx >= 0 ? 'sel' : ''}" id="plTbDelPt" ${hasPts ? '' : 'disabled'} title="${delLbl}" aria-label="${delLbl}">${AP.ic('trash', 16)}<span>${PL.selIdx >= 0 ? `Pkt. ${ptLabel(PL.selIdx)}` : 'Punkt'}</span></button>
        <button type="button" class="dt-btn" id="plTbClear" ${hasPts ? '' : 'disabled'} title="Komplett zurücksetzen" aria-label="Komplett zurücksetzen">${AP.ic('reset', 16)}<span>Reset</span></button>
        <button type="button" class="dt-btn primary" id="plTbSave" ${canSave ? '' : 'disabled'} title="Route benennen und speichern">${AP.ic('check', 16)}<span>Speichern</span></button>
      </div>`;
    document.body.classList.toggle('drawing-on', !!PL.drawing);
    if (AP.map?.gl && !AP.map.noGL) AP.map.gl.getCanvas().style.cursor = PL.drawing ? 'crosshair' : '';

    AP.$('#plDrawToggle', toolbarEl).onclick = () => { AP.haptic(6); PL.setDrawing(!PL.drawing); };
    AP.$('#dtClose', toolbarEl).onclick = () => { AP.haptic(6); PL.cancel(); };
    AP.$('#plTbUndo', toolbarEl).onclick = () => { AP.haptic(5); PL.undo(); };
    AP.$('#plTbRedo', toolbarEl).onclick = () => { AP.haptic(5); PL.redo(); };
    AP.$('#plTbDelPt', toolbarEl).onclick = () => { AP.haptic(6); PL.deletePoint(PL.selIdx >= 0 ? PL.selIdx : PL.pts.length - 1); };
    AP.$('#plTbClear', toolbarEl).onclick = () => { AP.haptic(8); PL.clearAll(); };
    AP.$('#plTbSave', toolbarEl).onclick = () => {
      AP.haptic(8);
      if (!AP.wide() && AP.panel.get() === 'peek') {
        AP.panel.set('half');
        setTimeout(() => AP.$('#plName', el)?.focus(), 180);
        return;
      }
      PL.save();
    };
  }

  function removeToolbar() {
    if (toolbarEl) { toolbarEl.remove(); toolbarEl = null; }
    document.body?.classList?.remove('drawing-on');
    if (AP.map?.gl && !AP.map.noGL && AP.map.gl.getCanvas) AP.map.gl.getCanvas().style.cursor = '';
  }

  const ptLabel = (i) => (i === 0 ? 'A' : i === PL.pts.length - 1 && PL.pts.length > 1 ? (PL.loop ? 'A' : 'B') : String(i + 1));

  function estClimbFromPts() {
    if (PL.pts.length < 2) return { up: 0, dn: 0, known: false };
    // Falls BRouter 3D-Höhen in den Segmenten geliefert hat, diese sofort nutzen
    const segEles = PL.segs.flatMap((s, i) => (s.ele ? (i ? s.ele.slice(1) : s.ele) : [])).filter(Number.isFinite);
    if (segEles.length >= 4) {
      const { up, dn } = PL.climb(segEles, 5);
      return { up: Math.round(up), dn: Math.round(dn), known: true };
    }
    const hs = PL.pts.map((p) => ptEleCache.get(ptKey(p))).filter(Number.isFinite);
    if (hs.length >= 2) {
      const { up, dn } = PL.climb(hs, 2);
      return { up: Math.round(up), dn: Math.round(dn), known: true };
    }
    return { up: 0, dn: 0, known: false };
  }

  let profTok = 0, lastProf = null, profTimer = 0;

  function currentMetrics() {
    const c = allCoords();
    const km = lenKm(c);
    if (c.length < 2) return { km: 0, up: 0, dn: 0, min: 0, T: 1, hasEle: false };
    const est = lastProf && Math.abs(lastProf.km - km) < 0.08 ? { up: lastProf.up, dn: lastProf.dn, known: true } : estClimbFromPts();
    const up = est.up, dn = est.dn;
    const min = Math.round(din(km, up, dn) * (AP.settings.tempo || 1));
    const T = Math.max(1, ...PL.segs.map((s) => s.T || 1));
    return { km, up, dn, min, T, hasEle: est.known || !!lastProf };
  }

  function liveBadgeText() {
    if (!PL.pts.length) return PL.drawing ? 'Tippe Startpunkt auf Karte' : 'Pausiert · keine Punkte';
    if (PL.pts.length === 1) return 'Start A gesetzt · nächsten Punkt tippen';
    const m = currentMetrics();
    return `${m.km.toFixed(1)} km · ${m.hasEle ? `<span class="dt-up">↑ ${AP.fmtNum(m.up)} m · </span>` : ''}<b>${AP.fmtMin(m.min)}</b>`;
  }

  PL.setDrawing = (on) => {
    PL.drawing = !!on;
    ensureToolbar();
    syncStudioControls();
  };

  function updateMapLines() {
    if (!PL.active) {
      marks.forEach((m) => m?.remove());
      marks = [];
      AP.map.setData('plan', AP.map.fc([]));
      return;
    }
    const feats = PL.segs.map((s) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: s.coords },
      properties: { straight: !!s.straight, provisional: !!s.provisional }
    }));
    AP.map.setData('plan', AP.map.fc(feats));
  }

  function draw() {
    if (!PL.active) {
      removeToolbar();
      marks.forEach((m) => m?.remove());
      marks = [];
      AP.map.setData('plan', AP.map.fc([]));
      return;
    }
    if (PL.selIdx >= PL.pts.length) PL.selIdx = PL.pts.length - 1;
    updateMapLines();
    marks.forEach((m) => m?.remove());
    marks = [];
    if (AP.map.gl && !AP.map.noGL) {
      marks = PL.pts.map((p, i) => {
        if (PL.loop && i === PL.pts.length - 1 && PL.pts.length > 2 && AP.dist(PL.pts[0], p) < 60) return null;
        const e = document.createElement('div');
        const isFirst = i === 0, isLast = !PL.loop && i === PL.pts.length - 1 && PL.pts.length > 1;
        e.className = 'mk plan-pt' + (isFirst ? ' first' : isLast ? ' last' : ' mid') + (PL.selIdx === i ? ' selected' : '');
        e.textContent = ptLabel(i);
        e.title = `Punkt ${ptLabel(i)}: Antippen zum Auswählen, Ziehen zum Verschieben`;
        const m = new maplibregl.Marker({ element: e, draggable: true }).setLngLat(onPath(i)).addTo(AP.map.gl);
        m.on('dragstart', () => {
          snap();
          PL.selIdx = i;
        });
        m.on('drag', () => {
          const ll = m.getLngLat();
          PL.pts[i] = [ll.lng, ll.lat];
          if (i > 0) PL.segs[i - 1] = { coords: [PL.pts[i - 1], PL.pts[i]], straight: true, provisional: true };
          if (i < PL.pts.length - 1) PL.segs[i] = { coords: [PL.pts[i], PL.pts[i + 1]], straight: true, provisional: true };
          lastProf = null;
          updateMapLines();
          updateLiveMetrics(false);
        });
        m.on('dragend', () => {
          const ll = m.getLngLat();
          PL.pts[i] = [ll.lng, ll.lat];
          fetchPtEle(PL.pts[i]);
          refreshAutoName();
          rebuild();
        });
        e.addEventListener('click', (ev) => {
          ev.stopPropagation();
          AP.haptic(5);
          if (i === 0 && PL.pts.length >= 3 && !PL.loop && PL.selIdx === 0) {
            closeLoop();
            return;
          }
          PL.selectPoint(PL.selIdx === i ? -1 : i);
        });
        return m;
      });
    }
    ensureToolbar();
    syncStudioControls();
    updateLiveMetrics(true);
  }

  function syncStudioControls() {
    if (!el) return;
    const setDis = (sel, dis) => { const b = AP.$(sel, el); if (b) b.disabled = dis; };
    setDis('#plDone', PL.pts.length < 2);
    setDis('#plUndo', !PL.canUndo());
    setDis('#plRedo', !PL.canRedo());
    setDis('#plDelPt', !PL.pts.length);
    setDis('#plClear', !PL.pts.length);
    setDis('#plLoop', PL.pts.length < 2 || PL.loop);
    setDis('#plRev', PL.pts.length < 2);

    const modeB = AP.$('#plStudioDrawBtn', el);
    if (modeB) {
      modeB.className = `pl-draw-pill ${PL.drawing ? 'on' : 'paused'}`;
      modeB.setAttribute('aria-pressed', String(PL.drawing));
      modeB.innerHTML = `<i class="dt-dot"></i><span>${PL.drawing ? 'Zeichnen aktiv (Karte antippen)' : 'Pausiert (Karte frei verschieben)'}</span>`;
    }

    const hint = AP.$('#plHint', el);
    if (hint) {
      if (PL.selIdx >= 0 && PL.pts[PL.selIdx]) {
        const lbl = ptLabel(PL.selIdx);
        hint.textContent = `Punkt ${lbl} ausgewählt: Auf der Karte ziehen zum Verschieben oder «Punkt löschen» wählen.${PL.selIdx === 0 && PL.pts.length >= 3 && !PL.loop ? ' Nochmals auf A tippen schliesst die Rundtour.' : ''}`;
      } else if (!PL.drawing) {
        hint.textContent = 'Zeichnen pausiert: Du kannst die Karte frei verschieben und zoomen. Tippe oben auf «Zeichnen pausiert», um weiterzuzeichnen.';
      } else if (!PL.pts.length) {
        hint.textContent = 'Tippe direkt auf die Karte, um den Startpunkt A zu setzen.';
      } else if (PL.pts.length === 1) {
        hint.textContent = 'Startpunkt A sitzt. Tippe den nächsten Punkt auf der Karte an – die Linie und Distanz aktualisieren sofort.';
      } else if (PL.loop) {
        hint.textContent = 'Rundtour geschlossen. Du kannst jeden Punkt ziehen, neue einfügen oder die Route benennen und speichern.';
      } else {
        hint.textContent = 'Weitere Punkte antippen, bestehende Punkte ziehen oder einen Punkt antippen zum Löschen.';
      }
    }

    const strip = AP.$('#plPtsStrip', el);
    if (strip) {
      strip.innerHTML = PL.pts.length ? PL.pts.map((p, i) => {
        if (PL.loop && i === PL.pts.length - 1 && PL.pts.length > 2 && AP.dist(PL.pts[0], p) < 60) return '';
        const lbl = ptLabel(i);
        const ele = ptEleCache.get(ptKey(p));
        return `<div class="pl-pt-chip ${PL.selIdx === i ? 'on' : ''}" data-sel-pt="${i}">
          <button type="button" class="pl-pt-sel" data-pt-i="${i}"><b>${lbl}</b><span>${i === 0 ? 'Start' : i === PL.pts.length - 1 && PL.pts.length > 1 ? (PL.loop ? 'Ziel=Start' : 'Ziel') : `Punkt ${i + 1}`}${Number.isFinite(ele) ? ` · ${AP.fmtNum(ele)} m` : ''}</span></button>
          <button type="button" class="pl-pt-x" data-del-i="${i}" aria-label="Punkt ${lbl} löschen" title="Punkt ${lbl} löschen">${AP.ic('close', 12)}</button>
        </div>`;
      }).join('') : '';
      AP.$$('[data-pt-i]', strip).forEach((b) => (b.onclick = () => {
        AP.haptic(5);
        const idx = +b.dataset.ptI;
        PL.selectPoint(PL.selIdx === idx ? -1 : idx);
        if (PL.pts[idx] && AP.map?.gl && !AP.map.noGL) AP.map.gl.easeTo({ center: onPath(idx), duration: 450 });
      }));
      AP.$$('[data-del-i]', strip).forEach((b) => (b.onclick = (ev) => {
        ev.stopPropagation();
        AP.haptic(6);
        PL.deletePoint(+b.dataset.delI);
      }));
    }
  }

  function updateLiveMetrics(fetchDem = true) {
    const tbLive = toolbarEl && AP.$('#dtLive', toolbarEl);
    if (tbLive) tbLive.innerHTML = liveBadgeText();
    if (!el) return;
    const sum = AP.$('#plSum', el), box = AP.$('#plStats', el);
    if (!sum || !box) return;
    const c = allCoords();
    if (c.length < 2) {
      sum.innerHTML = `<div class="stats num pl-sum"><div class="stat"><b id="plKm">0.0</b><small>km</small></div><div class="stat"><b id="plUp">0</b><small>m hoch</small></div><div class="stat"><b id="plDn">0</b><small>m runter</small></div><div class="stat"><b id="plT">0 min</b><small>Dauer</small></div></div>`;
      box.innerHTML = '';
      return;
    }
    const m = currentMetrics();
    const isRouting = PL.segs.some((s) => s.provisional);
    sum.innerHTML = `<div class="stats num pl-sum">
      <div class="stat"><b id="plKm">${m.km.toFixed(1)}</b><small>km</small></div>
      <div class="stat"><b id="plUp">${m.hasEle ? AP.fmtNum(m.up) : '…'}</b><small>m hoch</small></div>
      <div class="stat"><b id="plDn">${m.hasEle ? AP.fmtNum(m.dn) : '…'}</b><small>m runter</small></div>
      <div class="stat"><b id="plT">${AP.fmtMin(m.min)}</b><small>Dauer</small></div>
    </div>`;

    const anyStraight = PL.segs.some((s) => s.straight && !s.provisional);
    const anyAlt = PL.segs.some((s) => s.alt);
    const mk = PL.segs.reduce((a, s) => a + (s.marked || 0) * lenKm(s.coords), 0) / Math.max(m.km, 0.01);
    const T = m.T;
    const winter = AP.settings.season === 'winter';
    const sacTag = PL.mode === 'line'
      ? '<span class="tag">Freie Linie (Gelände prüfen)</span>'
      : anyAlt
      ? '<span class="tag">Wanderweg (OSM)</span>'
      : `<span class="tag ${T >= 4 ? 'red' : T === 3 ? 'orange' : 'green'}">SAC T${T}${T === 1 ? ' · Wanderweg' : T <= 3 ? ' · Bergweg' : ' · Alpinweg'}</span>`;

    if (!AP.$('#plProf', box)) {
      box.innerHTML = `<div class="card pl-prof-card"><canvas class="profile" id="plProf" style="height:104px"></canvas></div><div class="row" id="plBadges" style="gap:6px;margin-top:8px;flex-wrap:wrap"></div><div id="plNotes"></div>`;
    }
    const bdg = AP.$('#plBadges', box);
    if (bdg) {
      bdg.innerHTML = `${isRouting ? `<span class="pl-wait">${AP.ic('walk', 14)} Wanderweg wird berechnet …</span>` : sacTag}
        ${!anyStraight && !anyAlt && !isRouting && m.km > 0.3 ? `<span class="tag">${Math.round(mk * 100)} % markierte Wege</span>` : ''}
        <span class="tag">${PL.shape(c) === 'loop' ? 'Rundtour' : PL.shape(c) === 'back' ? 'Hin & zurück' : 'Streckentour'}</span>`;
    }
    const notesEl = AP.$('#plNotes', box);
    if (notesEl) {
      notesEl.innerHTML = [
        T >= 4 ? `<div class="notice warn" style="margin-top:8px">${AP.ic('alert')}<span>Alpine Abschnitte (T${T}): Trittsicherheit und alpine Erfahrung erforderlich.</span></div>` : '',
        winter && T >= 2 ? `<div class="notice warn" style="margin-top:8px">${AP.ic('snow')}<span>Winter: Sommer-Bergwege (T${T}) können verschneit und lawinengefährdet sein.</span></div>` : '',
        anyStraight && PL.mode !== 'line' ? `<div class="notice info" style="margin-top:8px">${AP.ic('info')}<span>Ein Abschnitt verläuft weglos als direkte Linie (kein markierter Pfad in den Kartendaten).</span></div>` : ''
      ].join('');
    }
    if (lastProf?.prof?.length > 2) {
      const cv = AP.$('#plProf', box);
      if (cv) AP.tour.drawProfile(cv, lastProf.prof);
    }

    if (!fetchDem || isRouting) return;
    clearTimeout(profTimer);
    const my = ++profTok;
    profTimer = setTimeout(async () => {
      const coordsNow = allCoords();
      if (my !== profTok || !PL.active || coordsNow.length < 2) return;
      shut(coordsNow, () => my !== profTok || !PL.active);
      try {
        const prof = await AP.tour.profile(coordsNow);
        if (my !== profTok || !PL.active) return;
        const hs = prof.map((p) => p.h).filter(Number.isFinite);
        if (hs.length >= 2) {
          const { up, dn } = PL.climb(prof.map((p) => p.h));
          const kmNow = lenKm(coordsNow);
          const minNow = din(kmNow, up, dn);
          PL.maxEle = Math.max(...hs);
          lastProf = { prof, up: Math.round(up), dn: Math.round(dn), min: minNow, km: kmNow };
          const cv = el && AP.$('#plProf', el);
          if (cv && prof.length > 2) AP.tour.drawProfile(cv, prof);
          if (el && AP.$('#plUp', el)) AP.$('#plUp', el).textContent = AP.fmtNum(lastProf.up);
          if (el && AP.$('#plDn', el)) AP.$('#plDn', el).textContent = AP.fmtNum(lastProf.dn);
          if (el && AP.$('#plT', el)) AP.$('#plT', el).textContent = AP.fmtMin(Math.round(minNow * (AP.settings.tempo || 1)));
          const tb2 = toolbarEl && AP.$('#dtLive', toolbarEl);
          if (tb2) tb2.innerHTML = liveBadgeText();
        }
      } catch {
        // Punkt-Schätzung bleibt stehen
      }
    }, 180);
  }

  async function rebuild() {
    const my = ++busy;
    lastProf = null;
    if (PL.pts.length < 2) {
      PL.segs = [];
      draw();
      return;
    }
    // Sofort provisorische Segmente für noch nicht gecachte Paare setzen -> 0 ms Verzögerung
    PL.segs = [];
    for (let i = 1; i < PL.pts.length; i++) {
      const a = PL.pts[i - 1], b = PL.pts[i];
      if (PL.mode === 'line') PL.segs.push({ coords: [a.slice(), b.slice()], straight: true });
      else if (segCache.has(segKey(a, b, 'path'))) PL.segs.push(segCache.get(segKey(a, b, 'path')));
      else PL.segs.push({ coords: [a.slice(), b.slice()], straight: true, provisional: true });
    }
    draw();
    if (PL.mode === 'line') return;
    const segs = await Promise.all(PL.pts.slice(1).map((b, i) => route(PL.pts[i], b)));
    if (my !== busy || !PL.active) return;
    PL.segs = segs;
    draw();
  }

  PL.addPoint = async (ll, noSnap = false) => {
    if (!Array.isArray(ll) || ll.length < 2) return;
    const pt = [+ll[0], +ll[1]];
    if (!noSnap) snap();
    fetchPtEle(pt);
    if (PL.es && PL.pts.length >= 2) {
      const P = PL.pts, more = (i) => AP.dist(P[i - 1], pt) + AP.dist(pt, P[i]) - AP.dist(P[i - 1], P[i]);
      let k = 1; for (let i = 2; i < P.length; i++) if (more(i) < more(k) - 1) k = i;
      P.splice(k, 0, pt);
      PL.selIdx = k;
      refreshAutoName();
      return rebuild();
    }
    if (PL.loop && PL.pts.length >= 3) {
      // Punkt vor dem schliessenden Endpunkt einfügen, sodass die Rundtour geschlossen bleibt
      PL.pts.splice(PL.pts.length - 1, 0, pt);
      PL.selIdx = PL.pts.length - 2;
      refreshAutoName();
      return rebuild();
    }
    PL.pts.push(pt);
    PL.selIdx = -1;
    refreshAutoName();
    return rebuild();
  };

  PL.movePoint = async (idx, ll) => {
    if (idx < 0 || idx >= PL.pts.length || !Array.isArray(ll)) return;
    snap();
    PL.pts[idx] = [+ll[0], +ll[1]];
    fetchPtEle(PL.pts[idx]);
    refreshAutoName();
    return rebuild();
  };

  PL.selectPoint = (idx) => {
    PL.selIdx = idx >= 0 && idx < PL.pts.length ? idx : -1;
    marks.forEach((m, i) => m?.getElement().classList.toggle('selected', i === PL.selIdx));
    ensureToolbar();
    syncStudioControls();
  };

  PL.deletePoint = async (idx) => {
    if (!PL.pts.length) return;
    const i = idx >= 0 && idx < PL.pts.length ? idx : PL.pts.length - 1;
    snap();
    PL.pts.splice(i, 1);
    if (PL.pts.length < 3) PL.loop = false;
    else if (PL.loop && i === 0) PL.pts[PL.pts.length - 1] = PL.pts[0].slice();
    else if (PL.loop && i === PL.pts.length) PL.loop = false;
    PL.selIdx = -1;
    refreshAutoName();
    return rebuild();
  };

  PL.clearAll = () => {
    if (!PL.pts.length) return;
    snap();
    PL.pts = [];
    PL.segs = [];
    PL.loop = false;
    PL.selIdx = -1;
    PL.ss = PL.es = null;
    PL.toName = null;
    lastProf = null;
    busy++;
    refreshAutoName();
    draw();
  };

  function closeLoop() {
    if (PL.pts.length < 2 || PL.loop) return;
    snap();
    PL.loop = true;
    if (AP.dist(PL.pts[0], PL.pts[PL.pts.length - 1]) > 50) {
      PL.pts.push(PL.pts[0].slice());
    }
    PL.selIdx = -1;
    refreshAutoName();
    rebuild();
  }
  PL.closeLoop = closeLoop;

  PL.undo = () => {
    const prev = hist.pop();
    if (!prev) return;
    future.push(cloneSnap());
    PL.pts = prev.pts.map((p) => p.slice());
    PL.loop = prev.loop;
    PL.selIdx = prev.selIdx;
    PL.customName = prev.customName || PL.customName;
    refreshAutoName();
    rebuild();
  };

  PL.redo = () => {
    const nxt = future.pop();
    if (!nxt) return;
    hist.push(cloneSnap());
    PL.pts = nxt.pts.map((p) => p.slice());
    PL.loop = nxt.loop;
    PL.selIdx = nxt.selIdx;
    PL.customName = nxt.customName || PL.customName;
    refreshAutoName();
    rebuild();
  };

  PL.setName = (nm) => {
    PL.customName = String(nm || '').trim().slice(0, 80);
    if (el) {
      const inp = AP.$('#plName', el);
      if (inp && inp.value !== PL.customName) inp.value = PL.customName;
    }
  };

  // Tastaturkürzel im Zeichen-Modus: Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo), Delete (gewählten Punkt löschen)
  window.addEventListener('keydown', (e) => {
    if (!PL.active || PL.step !== 'edit') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      PL.undo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
      e.preventDefault();
      PL.redo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && PL.selIdx >= 0) {
      e.preventDefault();
      PL.deletePoint(PL.selIdx);
    }
  });

  // Entwurf speichern, falls Tab/Ansicht zwischendurch gewechselt wird
  const DRAFT = 'planDraft';
  const keepDraft = () => {
    if (PL.pts.length > 1 && !PL.done) {
      AP.store.set(DRAFT, { pts: PL.pts, loop: PL.loop, ss: PL.ss, es: PL.es, toName: PL.toName, customName: PL.customName, editKey: PL.editKey, mode: PL.mode, at: Date.now() });
    }
  };
  PL.draft = () => {
    const d = AP.store.get(DRAFT, null);
    return d?.pts?.length > 1 && Date.now() - (d.at || 0) < 7 * 864e5 ? d : null;
  };
  PL.resume = () => {
    const d = PL.draft(); if (!d || !el) return;
    PL.pts = d.pts.map((p) => p.slice());
    PL.loop = !!d.loop;
    PL.ss = d.ss || null;
    PL.es = d.es || null;
    PL.toName = d.toName || null;
    PL.customName = d.customName || '';
    PL.editKey = d.editKey || null;
    PL.mode = d.mode || 'path';
    PL.step = 'edit';
    PL.drawing = true;
    hist = []; future = [];
    PL.pts.forEach(fetchPtEle);
    PL.render(el);
    refreshAutoName();
    rebuild().then(() => { const c = allCoords(); if (c.length > 1) AP.map.fitRoute(c); });
  };
  const draftHtml = () => {
    const d = PL.draft();
    return d ? `<button type="button" class="list-item plan-draft" id="plDraft"><div class="li-ic">${AP.ic('edit')}</div><div class="grow"><b>Entwurf weiterzeichnen</b><small>${d.customName || (d.toName ? 'Zu ' + AP.esc(d.toName) : `${d.pts.length} Punkte`)} · ${AP.esc(new Date(d.at).toLocaleString('de-CH', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</small></div>${AP.ic('next', 18)}</button>` : '';
  };

  /* Höhen nachträglich ergänzen, falls beim Speichern offline */
  PL.fixEle = async (t) => {
    const prof = await AP.tour.profile(t.coords || t.g), hs = prof.map((p) => p.h); if (hs.length < 3) throw new Error('keine Höhen');
    const { up, dn } = PL.climb(hs), x = { up: Math.round(up), dn: Math.round(dn), min: din(t.km, up, dn), max: Math.max(...hs), mn: Math.min(...hs), p: Array.from({ length: 40 }, (_, i) => Math.round(hs[Math.round((i / 39) * (hs.length - 1))])), lkm: t.km + up / 100 + dn / 150, noEle: undefined };
    x.effort = x.lkm < 10 ? 1 : x.lkm < 18 ? 2 : x.lkm < 26 ? 3 : 4; x.effortText = ['', 'leicht', 'mittel', 'anstrengend', 'sehr anstrengend'][x.effort];
    const own = AP.store.get('own', []), o = own.find((a) => a.key === t.key); if (!o) throw new Error('nicht gespeichert');
    Object.assign(o, x); AP.store.set('own', own); Object.assign(t, x);
  };

  async function shut(c, gone) {
    if (!PL.segs.length || PL.segs.every((s) => s.straight)) return;
    const o = { l: 'u' }, iso = AP.trip.get().iso;
    await AP.closed.load([o], () => c).catch(() => {});
    const box = gone() ? null : el && AP.$('#plShut', el), r = AP.closed.of(o, iso);
    if (!box) return;
    box.innerHTML = r?.on.length
      ? `<div class="notice danger" style="margin:0 0 10px">${AP.ic('alert')}<span><b>Weg-Sperrung auf der Route:</b> ${AP.esc(r.on[0].title)}${r.on[0].dur ? ` (${AP.esc(r.on[0].dur)})` : ''}. Verschiebe einen Punkt oder setze einen Zwischenpunkt.</span></div>`
      : '';
  }

  PL.climb = (hs, th = 4) => {
    let up = 0, dn = 0, ref = null;
    for (const h of hs) {
      if (!Number.isFinite(h)) continue;
      if (ref == null) { ref = h; continue; }
      if (h - ref >= th) { up += h - ref; ref = h; } else if (ref - h >= th) { dn += ref - h; ref = h; }
    }
    return { up, dn };
  };

  PL.smoothEle = (hs, cum, half = 30) => {
    const out = new Array(hs.length);
    let a = 0, b = 0, sum = 0, n = 0;
    for (let i = 0; i < hs.length; i++) {
      while (b < hs.length && cum[b] <= cum[i] + half) { if (Number.isFinite(hs[b])) { sum += hs[b]; n++; } b++; }
      while (cum[a] < cum[i] - half) { if (Number.isFinite(hs[a])) { sum -= hs[a]; n--; } a++; }
      out[i] = Number.isFinite(hs[i]) && n ? sum / n : null;
    }
    return out;
  };

  PL.shape = (c) => {
    if (c.length < 3) return 'ab';
    const closed = AP.dist(c[0], c[c.length - 1]) < 300;
    if (!closed) return 'ab';
    const cum = AP.data.cum(c), L = cum[cum.length - 1];
    if (L < 200) return 'ab';
    const half = cum.findIndex((d) => d >= L / 2);
    const out = c.slice(0, half + 1), back = c.slice(half).filter((_, i) => i % 2 === 0);
    const step = Math.max(1, Math.floor(out.length / 400)), o = out.filter((_, i) => i % step === 0);
    const near = back.filter((p) => o.some((q) => AP.dist(p, q) < 40)).length / Math.max(1, back.length);
    return near > 0.7 ? 'back' : 'loop';
  };

  const din = (km, up, dn) => {
    const h = (km / 4.2) * 60, v = (up / 300) * 60 + (dn / 500) * 60;
    return Math.round(Math.max(h, v) + Math.min(h, v) / 2);
  };
  PL.din = din;

  PL.start = (opts = {}) => {
    PL.reset();
    PL.step = opts.to && !opts.free ? 'goal' : 'edit';
    PL.drawing = true;
    AP.app.go('plan');
    if (opts.to) setTimeout(() => PL.auto(opts.to, opts.toName), 50);
    else if (opts.from) setTimeout(() => PL.setStart(opts.from, opts.fromName), 50);
    else if (AP.map?.gl && !AP.map.noGL && AP.map.gl.getZoom() < 8.4) {
      const target = AP.home()?.ll || AP.map.gl.getCenter().toArray();
      AP.map.flyTo(target, 11.4, { duration: 750 });
    }
  };

  PL.reset = () => {
    if (PL.active) keepDraft();
    PL.done = false;
    PL.maxEle = 0;
    hist = [];
    future = [];
    busy++;
    PL.editKey = null;
    PL.pts = [];
    PL.segs = [];
    PL.loop = false;
    PL.selIdx = -1;
    PL.customName = '';
    PL.autoName = '';
    PL.ss = PL.es = null;
    PL.toName = null;
    PL.step = 'edit';
    PL.drawing = true;
    lastProf = null;
    draw();
    AP.map.setData('plan', AP.map.fc([]));
  };

  PL.tap = (ll) => {
    if (!PL.active || PL.step === 'busy') return;
    if (PL.step === 'goal') return PL.auto(ll, null);
    if (!PL.drawing) {
      if (PL.selIdx >= 0) PL.selectPoint(-1);
      return;
    }
    AP.haptic?.(5);
    if (PL.awaitingStart) return PL.setStart(ll, '');
    PL.addPoint(ll);
  };

  // 4.00: Direkt-Routing «Route hierhin»: Von meinem Standort (oder gewähltem Startort) -> zum Ziel (kein aufgezwungener ÖV-Rundkurs!)
  let autoTok = 0;
  PL.setStart = async (ll, label) => {
    if (!Array.isArray(ll) || ll.length < 2) return;
    const pt = [+ll[0], +ll[1]];
    snap();
    PL.ss = PL.es = null;
    PL.fromName = label || null;
    if (!PL.pts.length) PL.pts = [pt];
    else if (PL.pts.length === 1 && PL.awaitingStart) { PL.pts = [pt, PL.pts[0]]; PL.awaitingStart = false; }
    else PL.pts[0] = pt;
    fetchPtEle(pt);
    PL.loop = false;
    PL.selIdx = -1;
    refreshAutoName();
    await rebuild();
    const c = allCoords();
    if (c.length > 1) AP.map.fitRoute(c);
    else AP.map.flyTo(pt, 13);
  };

  PL.setGoal = async (ll, label) => {
    if (!Array.isArray(ll) || ll.length < 2) return;
    const pt = [+ll[0], +ll[1]];
    snap();
    PL.ss = PL.es = null;
    PL.toName = label || null;
    PL.awaitingStart = false;
    if (!PL.pts.length) {
      const from = AP.map.me?.ll || AP.home()?.ll || null;
      if (from && AP.dist(from, pt) > 80) {
        PL.fromName = AP.map.me?.ll ? 'Mein Standort' : AP.home()?.name || null;
        PL.pts = [from.slice(), pt];
      } else {
        PL.pts = [pt];
        PL.awaitingStart = true;
      }
    } else if (PL.pts.length === 1) {
      PL.pts.push(pt);
    } else {
      PL.pts[PL.pts.length - 1] = pt;
    }
    PL.pts.forEach(fetchPtEle);
    PL.loop = false;
    PL.selIdx = -1;
    refreshAutoName();
    await rebuild();
    const c = allCoords();
    if (c.length > 1) AP.map.fitRoute(c);
    else AP.map.flyTo(pt, 13);
  };

  PL.useGpsStart = async () => {
    if (AP.map.me?.ll) {
      PL.setStart(AP.map.me.ll, 'Mein Standort');
      AP.toast('Startpunkt: Mein Standort');
      return;
    }
    if (!navigator.geolocation) return AP.toast('Standort auf diesem Gerät nicht verfügbar');
    if (!(await AP.hinweis.geo())) return;
    AP.toast('Standort wird gesucht …');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ll = [pos.coords.longitude, pos.coords.latitude];
        AP.map.setMe?.(ll);
        PL.setStart(ll, 'Mein Standort');
        AP.toast('Startpunkt: Mein Standort');
      },
      () => AP.toast('Standort nicht gefunden. Bitte GPS erlauben oder Startort suchen.', 5000),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  PL.auto = async (to, name) => {
    if (!el) return;
    const my = ++autoTok, stale = () => my !== autoTok || !PL.active || !el || !el.isConnected;
    PL.step = 'busy';
    PL.toName = name || null;
    PL.ss = PL.es = null;
    PL.note = '';
    removeToolbar();
    el.innerHTML = `<h2 style="margin:0">Route wird berechnet …</h2><p class="sub">Suche den Wanderweg${name ? ` nach ${AP.esc(name)}` : ' zum Ziel'}.</p><div class="skeleton sk-card" style="height:90px"></div>`;
    if (!name) {
      const n = await AP.place.commune(to).catch(() => null);
      if (stale()) return;
      PL.toName = n ? n.replace(/ [A-Z]{2}$/, '') : 'Ziel';
    }
    // Startpunkt bestimmen: 1) aktueller GPS-Standort, 2) gewählter Startort, sonst Ziel setzen und Start frei wählen lassen
    let startLl = AP.map.me?.ll || null, startNm = startLl ? 'Mein Standort' : '';
    if (!startLl && AP.home()?.ll) { startLl = AP.home().ll; startNm = AP.home().name || 'Startort'; }
    PL.fromName = startNm || null;
    if (startLl && AP.dist(startLl, to) > 80) {
      PL.pts = [startLl.slice(), to.slice()];
      PL.awaitingStart = false;
      PL.note = `Route von ${startNm} nach ${PL.toName || 'Ziel'}. Du kannst Start oder Zwischenpunkte jederzeit anpassen.`;
    } else {
      PL.pts = [to.slice()];
      PL.awaitingStart = true;
      PL.note = `Ziel «${PL.toName || 'Ziel'}» gesetzt. Tippe oben auf «Von meinem Standort» oder «Start suchen» (oder direkt auf die Karte).`;
    }
    PL.pts.forEach(fetchPtEle);
    PL.loop = false;
    PL.step = 'edit';
    PL.drawing = true;
    hist = []; future = [];
    PL.autoName = PL.fromName && PL.toName ? `${PL.fromName} – ${PL.toName}` : (PL.toName ? `Nach ${PL.toName}` : '');
    PL.render(el);
    await rebuild();
    if (stale()) return;
    const c = allCoords();
    if (c.length > 1) AP.map.fitRoute(c);
    else AP.map.flyTo(to, 12.8);
  };

  const titleOf = () => (PL.ss && PL.toName && !String(PL.ss.name).startsWith(PL.toName) ? `${PL.toName} ab ${PL.ss.name}` : PL.toName || '');

  // Gespeicherte eigene Route wieder im Zeichen-Studio bearbeiten
  PL.edit = (t) => {
    if (t.gpx && (!t.pts || t.pts.length < 2)) return AP.tour.rename(t);
    PL.reset();
    const srcPts = t.pts?.length >= 2 ? t.pts : (t.coords || t.g || []);
    const step = srcPts.length > 14 ? Math.max(1, Math.floor(srcPts.length / 10)) : 1;
    PL.pts = srcPts.filter((_, i) => i % step === 0 || i === srcPts.length - 1).map((p) => p.slice());
    PL.pts.forEach(fetchPtEle);
    PL.ss = t.ss || null;
    PL.es = t.ss ? t.es : null;
    PL.toName = t.toName || null;
    PL.editKey = t.key;
    PL.customName = t.name || '';
    PL.loop = !PL.es && !!t.loop;
    PL.step = 'edit';
    PL.drawing = true;
    AP.app.go('plan');
    setTimeout(() => AP.panel.set('half'), 60);
    rebuild().then(() => { const c = allCoords(); if (c.length > 1) AP.map.fitRoute(c); });
  };

  function reverse() {
    if (PL.pts.length < 2) return;
    snap();
    PL.pts.reverse();
    if (PL.es) { const a = PL.ss; PL.ss = PL.es; PL.es = a; }
    refreshAutoName();
    rebuild();
  }

  let shown = '';
  PL.render = (e) => {
    el = e;
    PL.active = true;
    if (PL.step !== 'goal' && PL.step !== 'busy') PL.step = 'edit';
    document.body.classList.add('planning');
    AP.map.applyOverlays?.();
    if (shown !== PL.step) { shown = PL.step; const sc = el.closest('.panel-scroll'); if (sc) sc.scrollTop = 0; }

    const guided = !!PL.es;
    el.innerHTML = `
      <div class="pl-head">
        <div>
          <h2 style="margin:0">${PL.editKey ? 'Route bearbeiten' : 'Route zeichnen'}</h2>
          <small class="muted">Punkte direkt auf der Karte setzen, verschieben und speichern</small>
        </div>
        <button type="button" class="btn sm ghost" id="plCancel">${AP.ic('close', 16)} Beenden</button>
      </div>

      <button type="button" class="pl-draw-pill ${PL.drawing ? 'on' : 'paused'}" id="plStudioDrawBtn" aria-pressed="${PL.drawing}">
        <i class="dt-dot"></i>
        <span>${PL.drawing ? 'Zeichnen aktiv (Karte antippen)' : 'Pausiert (Karte frei verschieben)'}</span>
      </button>

      <div class="row" style="gap:6px;margin:0 0 10px;flex-wrap:wrap">
        <button type="button" class="btn sm grow" id="plFromGps">${AP.ic('gps', 15)} Von meinem Standort</button>
        <button type="button" class="btn sm grow" id="plFromPick">${AP.ic('pin', 15)} Start suchen</button>
        <button type="button" class="btn sm grow" id="plToPick">${AP.ic('flag', 15)} Ziel suchen</button>
      </div>

      <div class="pl-name-box">
        <label class="pl-name-lbl" for="plName">Routen-Name</label>
        <input id="plName" class="pl-name-in" type="text" maxlength="80" autocomplete="off" placeholder="${AP.esc(PL.autoName || 'z. B. Rundtour Oeschinensee …')}" value="${AP.esc(PL.customName || '')}" />
      </div>

      <div id="plSum"></div>
      <div id="plShut"></div>

      ${PL.note ? `<div class="notice info" style="margin-top:8px">${AP.ic('info')}<span>${AP.esc(PL.note)}</span></div>` : ''}
      ${!guided && !PL.pts.length ? draftHtml() : ''}

      <p class="plan-hint" id="plHint" role="status"></p>
      <div class="pl-pts-strip" id="plPtsStrip"></div>

      <div class="seg" id="plMode" role="group" aria-label="Linienführung">
        <button type="button" data-m="path" class="${PL.mode === 'path' ? 'on' : ''}">${AP.ic('walk', 16)} Wanderwege</button>
        <button type="button" data-m="line" class="${PL.mode === 'line' ? 'on' : ''}">${AP.ic('ruler', 16)} Direkte Linie</button>
      </div>

      <div class="pl-tools-grid" id="plTools">
        <button type="button" class="btn sm" id="plUndo">${AP.ic('undo', 16)}<span>Undo</span></button>
        <button type="button" class="btn sm" id="plRedo">${AP.ic('redo', 16)}<span>Redo</span></button>
        <button type="button" class="btn sm" id="plDelPt">${AP.ic('trash', 16)}<span>Punkt weg</span></button>
        <button type="button" class="btn sm" id="plClear">${AP.ic('reset', 16)}<span>Reset</span></button>
        <button type="button" class="btn sm" id="plLoop">${AP.ic('route', 16)}<span>Rundtour</span></button>
        <button type="button" class="btn sm" id="plRev">${AP.ic('swap', 16)}<span>Umkehren</span></button>
      </div>

      <div id="plStats"></div>

      <div class="row pl-extra-row" style="gap:8px;margin-top:10px">
        <button type="button" class="btn sm ghost grow" id="plGoalPick">${AP.ic('search', 15)} Ziel-Assistent</button>
        <button type="button" class="btn sm ghost grow" id="plGpx">${AP.ic('dl', 15)} GPX importieren</button>
      </div>

      <div class="go-dock stick">
        <button type="button" class="btn primary block" id="plDone">${AP.ic('check', 18)} Route speichern & öffnen</button>
      </div>`;

    AP.$('#plCancel', el).onclick = () => PL.cancel();
    AP.$('#plStudioDrawBtn', el).onclick = () => { AP.haptic(6); PL.setDrawing(!PL.drawing); };
    const nmIn = AP.$('#plName', el);
    if (nmIn) nmIn.oninput = () => { PL.customName = nmIn.value.slice(0, 80); };
    AP.$$('#plMode button', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      PL.mode = b.dataset.m;
      AP.$$('#plMode button', el).forEach((x) => x.classList.toggle('on', x === b));
      if (PL.pts.length > 1) rebuild();
      else updateLiveMetrics(false);
    }));
    if (AP.$('#plDraft', el)) AP.$('#plDraft', el).onclick = PL.resume;
    AP.$('#plUndo', el).onclick = (ev) => { ev.preventDefault(); AP.haptic(5); PL.undo(); };
    AP.$('#plRedo', el).onclick = (ev) => { ev.preventDefault(); AP.haptic(5); PL.redo(); };
    AP.$('#plDelPt', el).onclick = () => { AP.haptic(6); PL.deletePoint(PL.selIdx >= 0 ? PL.selIdx : PL.pts.length - 1); };
    AP.$('#plClear', el).onclick = () => { AP.haptic(8); PL.clearAll(); };
    AP.$('#plLoop', el).onclick = () => { AP.haptic(6); closeLoop(); };
    AP.$('#plRev', el).onclick = () => { AP.haptic(6); reverse(); };
    AP.$('#plFromGps', el).onclick = () => { AP.haptic(6); PL.useGpsStart(); };
    AP.$('#plFromPick', el).onclick = () => AP.search.pick('Startort wählen', (r) => PL.setStart(r.ll, r.name), { noTours: true });
    AP.$('#plToPick', el).onclick = () => AP.search.pick('Ziel wählen', (r) => PL.setGoal(r.ll, r.name), { noTours: true });
    AP.$('#plGoalPick', el).onclick = () => AP.search.pick('Ziel für Route wählen', (r) => PL.setGoal(r.ll, r.name), { noTours: true });
    AP.$('#plGpx', el).onclick = () => PL.importGpx();
    AP.$('#plDone', el).onclick = () => PL.save();

    draw();
  };

  PL.cancel = () => { PL.reset(); removeToolbar(); AP.back(); };
  PL.leave = () => {
    keepDraft();
    PL.done = false;
    PL.active = false;
    profTok++;
    autoTok++;
    clearTimeout(profTimer);
    lastProf = null;
    PL.pts = [];
    PL.segs = [];
    PL.loop = false;
    PL.selIdx = -1;
    PL.ss = PL.es = null;
    PL.editKey = null;
    busy++;
    hist = [];
    future = [];
    removeToolbar();
    document.body?.classList?.remove('planning');
    marks.forEach((m) => m?.remove());
    marks = [];
    AP.map.setData('plan', AP.map.fc([]));
    setTimeout(() => AP.map.applyOverlays?.(), 0);
    el = null;
  };

  const MAX_OWN = 60;
  function keepOwn(own) {
    if (!AP.store.set('own', own.slice(0, MAX_OWN))) return false;
    if (own.length > MAX_OWN) AP.toast(`Platz für ${MAX_OWN} eigene Routen: die älteste («${own[MAX_OWN].name}») wurde entfernt`, 6000);
    return true;
  }

  // ---------- GPX laden ----------
  PL.parseGpx = (text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Keine gültige GPX-Datei');
    const pick = (tag, root = doc) => [...root.getElementsByTagName(tag)];
    const segs = pick('trkseg').map((sg) => pick('trkpt', sg)).filter((a) => a.length >= 2);
    const good = segs.filter((a) => a.length >= 5);
    let pts = segs.length > 1 && good.length ? good.flat() : pick('trkpt');
    const parts = segs.length > 1 ? Math.max(1, good.length) : 1;
    if (pts.length < 2) pts = pick('rtept'); if (pts.length < 2) pts = pick('wpt');
    const out = [];
    for (const p of pts) {
      const lat = parseFloat(p.getAttribute('lat')), lon = parseFloat(p.getAttribute('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const e = p.getElementsByTagName('ele')[0], tm = p.getElementsByTagName('time')[0];
      const ele = e ? parseFloat(e.textContent) : NaN;
      const prev = out[out.length - 1];
      if (prev && prev.c[0] === lon && prev.c[1] === lat) continue;
      out.push({ c: [lon, lat], ele: Number.isFinite(ele) ? ele : null, t: tm ? Date.parse(tm.textContent) || null : null });
    }
    if (out.length < 2) throw new Error('Keine Wegpunkte in der Datei');
    const nameEl = doc.querySelector('trk > name') || doc.querySelector('rte > name') || doc.querySelector('metadata > name');
    return { name: (nameEl?.textContent || '').trim().slice(0, 80), pts: out, parts };
  };

  PL.fromGpx = async (gpx, fileName) => {
    let pts = gpx.pts;
    if (pts.length > 4000) {
      const lv = pts.map((p, i) => { const q = AP.toLV95(p.c[0], p.c[1]); return [q[0], q[1], i]; });
      pts = AP.closed.simplify(lv, 2).map((q) => pts[q[2]]);
    }
    const c = pts.map((p) => p.c);
    const cum = AP.data.cum(c), km = cum[cum.length - 1] / 1000;
    const withEle = pts.filter((p) => p.ele != null).length / pts.length > 0.8;
    let prof;
    if (withEle) {
      const step = Math.max(1, Math.floor(pts.length / 220));
      prof = AP.tour.smooth(pts.map((p, i) => ({ d: cum[i], h: p.ele, ll: p.c })).filter((p, i) => p.h != null && (i % step === 0 || i === pts.length - 1)));
    } else prof = await AP.tour.profile(c).catch(() => []);
    const hs = prof.map((p) => p.h).filter(Number.isFinite);
    const { up, dn } = withEle ? PL.climb(PL.smoothEle(pts.map((p) => p.ele), cum), 5) : PL.climb(hs);
    const min = din(km, up, dn);
    const shape = PL.shape(c);
    const own = AP.store.get('own', []);
    const step = Math.max(1, Math.floor(c.length / 120));
    const regName = AP.where?.get?.(AP.where?.of?.(c[0]))?.n || 'Eigene Route';
    const t = {
      key: 'u:' + Date.now().toString(36), own: true, l: 'u', id: 'u' + (own.length + 1), gpx: true,
      name: gpx.name || String(fileName || 'Importierte Route').replace(/\.gpx$/i, '').slice(0, 80),
      r: regName,
      fromTo: 'Aus GPX-Datei' + (shape === 'loop' ? ', Rundtour' : shape === 'back' ? ', hin und zurück' : '') + (gpx.parts > 1 ? `, ${gpx.parts} Teilstücke` : ''),
      km, up: Math.round(up), dn: Math.round(dn), min, max: hs.length ? Math.max(...hs) : null, mn: hs.length ? Math.min(...hs) : null,
      p: hs.length ? Array.from({ length: 40 }, (_, i) => Math.round(hs[Math.round((i / 39) * (hs.length - 1))])) : [0, 0],
      g: c.filter((_, i) => i % step === 0 || i === c.length - 1), coords: c, s: c[0], e: c[c.length - 1], loop: shape === 'loop', back: shape === 'back',
      kind: AP.settings.season === 'winter' ? 'winterhike' : 'hike', winter: AP.settings.season === 'winter', scope: '',
      lkm: km + up / 100 + dn / 150, pts: [c[0], c[c.length - 1]], ...(hs.length ? {} : { noEle: 1 })
    };
    t.effort = t.lkm < 10 ? 1 : t.lkm < 18 ? 2 : t.lkm < 26 ? 3 : 4;
    t.effortText = ['', 'leicht', 'mittel', 'anstrengend', 'sehr anstrengend'][t.effort];
    own.unshift(t);
    if (!keepOwn(own)) throw new Error('Speicher voll. Bitte alte eigene Routen löschen.');
    if (!AP.store.get('own', []).some((x) => x.key === t.key)) throw new Error('Speicher voll. Bitte alte eigene Routen löschen.');
    AP.data.own?.();
    return t;
  };

  PL.importGpx = (cb) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.gpx,application/gpx+xml,application/xml,text/xml';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = async () => {
      const f = inp.files?.[0]; inp.remove();
      if (!f) return;
      if (f.size > 15 * 1048576) return AP.toast('Datei zu gross (max. 15 MB)');
      try {
        const t = await PL.fromGpx(PL.parseGpx(await f.text()), f.name);
        AP.toast(`«${t.name}» geladen: ${t.km.toFixed(1)} km${t.noEle ? '' : `, ${AP.fmtNum(t.up)} m hoch`}`);
        cb && cb(t);
        AP.tour.open(t.key);
      } catch (e) { AP.toast('GPX laden: ' + (e.message || 'Datei nicht lesbar'), 5000); }
    };
    inp.click();
  };

  function inferTrCode(stops) {
    let tr = '';
    for (const st of stops) {
      if (!st) continue;
      const ic = st.icon || '', nm = st.name || '', k = AP.map?.guessStop?.(nm) || '';
      if (ic === 'ship' || k === 'boat' || /\((see|lago|lac|schiff)\)/i.test(nm)) tr += 'b';
      else if (ic === 'cableway' || /cable|funi|chair/.test(k)) tr += 'c';
      else if (ic === 'train' || k === 'train' || /\b(bahnhof|bhf|stazione|gare)\b/i.test(nm)) tr += 't';
      else tr += 'u';
    }
    return [...new Set(tr.split(''))].join('');
  }

  PL.save = async () => {
    if (PL.pts.length < 2) return null;
    // Falls noch provisorische Segmente offen sind, kurz fertig routen
    if (PL.segs.length !== PL.pts.length - 1 || PL.segs.some((s) => s.provisional)) {
      await Promise.race([rebuild(), new Promise((r) => setTimeout(r, 3200))]);
    }
    const c = allCoords();
    if (c.length < 2) return null;
    const btn = el && AP.$('#plDone', el);
    if (btn) { if (btn.dataset.busy) return null; btn.dataset.busy = '1'; btn.disabled = true; }

    let pr = lastProf;
    if (!pr) {
      try {
        const prof = await Promise.race([AP.tour.profile(c), new Promise((_, rej) => setTimeout(rej, 2800))]);
        const hs = prof.map((p) => p.h).filter(Number.isFinite);
        if (hs.length >= 2) {
          const { up, dn } = PL.climb(prof.map((p) => p.h));
          const km = lenKm(c);
          pr = { prof, up: Math.round(up), dn: Math.round(dn), min: din(km, up, dn), km };
        }
      } catch {}
    }
    if (!pr) {
      const km = lenKm(c), est = estClimbFromPts();
      pr = { prof: [], up: est.up, dn: est.dn, min: din(km, est.up, est.dn), km, hasEst: est.known };
    }
    if (btn) { delete btn.dataset.busy; btn.disabled = false; }

    const hs = pr.prof.map((p) => p.h).filter(Number.isFinite);
    const ptHs = PL.pts.map((p) => ptEleCache.get(ptKey(p))).filter(Number.isFinite);
    const allHs = hs.length ? hs : ptHs;
    const step = Math.max(1, Math.floor(c.length / 120));
    const g = c.filter((_, i) => i % step === 0 || i === c.length - 1);
    const p40 = allHs.length >= 2
      ? Array.from({ length: 40 }, (_, i) => Math.round(allHs[Math.round((i / 39) * (allHs.length - 1))]))
      : [0, 0];

    // Eigene Routen: keine ÖV-Haltestellen erzwingen (User will einfach Distanz & Wanderzeit zum Ziel)
    const ss = PL.ss || null, es = PL.es || null;

    const own = AP.store.get('own', []);
    const n = own.length + 1;
    const shape = PL.shape(c);
    const loop = shape === 'loop';
    const typedName = (el && AP.$('#plName', el)?.value.trim()) || PL.customName.trim();
    const finalName = (typedName || PL.autoName || (PL.toName ? titleOf() : '') || `Eigene Route ${n}`).slice(0, 80);
    const regName = AP.where?.get?.(AP.where?.of?.(c[0]))?.n || 'Eigene Route';
    const TT = Math.max(1, ...PL.segs.filter((s) => !s.straight).map((s) => s.T || 1));
    const winter = AP.settings.season === 'winter';
    const tech = !PL.segs.some((s) => s.straight || s.alt) ? (winter ? 'WT' + Math.min(4, TT) : 'T' + TT) : (winter ? 'WT2' : 'T2');
    const tr = inferTrCode([ss, es]);

    const t = {
      key: PL.editKey || ('u:' + Date.now().toString(36)),
      own: true,
      l: 'u',
      id: 'u' + n,
      name: finalName,
      r: regName,
      from: ss?.name?.split(',')[0] || regName,
      to: (es || ss)?.name?.split(',')[0] || regName,
      fromTo: ss && es
        ? (ss.id === es.id ? `Rundtour ab ${ss.name.split(',')[0]}` : `${ss.name.split(',')[0]} → ${es.name.split(',')[0]}`)
        : (loop ? `Eigene Rundtour · ${regName}` : shape === 'back' ? `Hin und zurück · ${regName}` : `Eigene Streckentour · ${regName}`),
      back: shape === 'back',
      km: +pr.km.toFixed(2),
      up: pr.up,
      dn: pr.dn,
      min: Math.max(15, pr.min),
      max: allHs.length ? Math.max(...allHs) : null,
      mn: allHs.length ? Math.min(...allHs) : null,
      p: p40,
      g,
      coords: c,
      s: c[0],
      e: c[c.length - 1],
      loop,
      ss: ss || null,
      es: es || null,
      tr,
      tech,
      sacScale: tech,
      tg: (loop ? 'a' : '') + ((allHs.length && Math.max(...allHs) >= 1800) ? 'g' : ''),
      kind: winter ? 'winterhike' : 'hike',
      winter,
      scope: '',
      lkm: pr.km + pr.up / 100 + pr.dn / 150,
      pts: PL.pts.map((p) => p.slice()),
      toName: PL.toName || null,
      ...(allHs.length >= 2 ? {} : { noEle: 1 }),
      ...(PL.segs.some((s) => s.straight) ? { line: 1 } : {})
    };
    t.effort = t.lkm < 10 ? 1 : t.lkm < 18 ? 2 : t.lkm < 26 ? 3 : 4;
    t.effortText = ['', 'leicht', 'mittel', 'anstrengend', 'sehr anstrengend'][t.effort];

    if (PL.editKey) {
      const idx = own.findIndex((x) => x.key === PL.editKey);
      if (idx >= 0) own.splice(idx, 1);
    }
    own.unshift(t);
    if (!keepOwn(own)) {
      AP.toast('Speicher voll: Route nicht gespeichert. Bitte zuerst alte eigene Routen löschen.', 6000);
      return null;
    }
    AP.data.own?.();
    PL.done = true;
    AP.store.set(DRAFT, null);
    const savedKey = t.key;
    PL.leave();
    AP.toast(`«${t.name}» gespeichert (${t.km.toFixed(1)} km)`);
    AP.tour.open(savedKey);
    return AP.data.get(savedKey) || t;
  };
})();
