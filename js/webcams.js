/* Webcams: 360°-Livecams der Bergbahnen (roundshot) auf Karte und bei Touren */
(function () {
  'use strict';
  const AP = window.AP;
  const C = (AP.webcams = { on: false, list: [] });
  let marks = [];
  // Liste laden; hat es nicht geklappt, beim nächsten Mal nochmals versuchen
  let readyP = null;
  const ready = () => (readyP ||= fetch('data/webcams.json').then((r) => r.json()).then((a) => (C.list = a.map((w) => ({ name: w[0], ll: [w[2], w[1]], ele: w[3], url: w[4] })))).catch(() => { readyP = null; return []; }));
  ready();

  C.nearby = async (ll, maxKm = 25, limit = 16) => {
    await ready();
    return C.list.map((w) => ({ ...w, d: AP.dist(ll, w.ll) / 1000 })).filter((w) => w.d <= maxKm).sort((a, b) => a.d - b.d).slice(0, limit);
  };
  // Zeile mit direktem Vorschaubild: öffnet das Livebild immer direkt in der App (kein App-Wechsel)
  C.rowHtml = (w, active) => `<button type="button" class="list-item cam-row ${active ? 'on' : ''}" data-cam="${AP.esc(w.url)}">
      <div class="cam-th" data-cthumb="${AP.esc(w.url)}">${AP.ic('camera', 18)}</div>
      <div class="grow"><b>${AP.esc(w.name)}</b><small>${w.ele ? AP.fmtNum(w.ele) + ' m' : ''}${w.d != null ? ` · ${w.d.toFixed(w.d < 10 ? 1 : 0)} km entfernt` : ''}</small></div>
      <span class="cam-play">${AP.ic('next', 16)}</span></button>`;
  C.loadThumbs = (root) => {
    if (!root) return;
    const loadOne = (box) => {
      if (!box || box.dataset.loaded) return;
      box.dataset.loaded = '1';
      const w = C.list.find((x) => x.url === box.dataset.cthumb);
      if (!w) return;
      AP.street?.thumbFor?.(w.ll, w.name, { seed: 'cam:' + w.name }).then((url) => {
        if (!url || !box.isConnected || box.querySelector('img')) return;
        const img = document.createElement('img');
        img.src = url; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('ok');
        box.appendChild(img);
      });
    };
    const boxes = AP.$$('[data-cthumb]', root);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); loadOne(e.target); } }); }, { rootMargin: '220px' });
      boxes.forEach((b) => io.observe(b));
    } else boxes.slice(0, 12).forEach(loadOne);
  };

  /* Viele Kameras: nur sichtbare zeigen, pro ~68 px höchstens eine; aktive Kamera immer sichtbar & scharf */
  const pins = new Map();
  let activeCam = null;
  let onSelectCam = null;
  const mk = (w) => {
    const el = document.createElement('div');
    el.className = 'cam-pin' + (activeCam && activeCam.url === w.url ? ' sel' : '');
    el.title = w.name;
    el.innerHTML = AP.ic('camera');
    el.onclick = (e) => {
      e.stopPropagation();
      if (AP.app.view === 'webcams' && onSelectCam) onSelectCam(w);
      else C.open(w);
    };
    return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(w.ll).addTo(AP.map.gl);
  };
  const syncPins = () => {
    for (const [w, m] of pins) m.getElement().classList.toggle('sel', !!(activeCam && activeCam.url === w.url));
  };
  const refresh = () => {
    const gl = AP.map.gl;
    if (!C.on || !gl) return;
    const b = gl.getBounds(), cell = 68, keep = new Set(), used = new Set();
    if (activeCam && b.contains(activeCam.ll)) {
      keep.add(activeCam);
      const p = gl.project(activeCam.ll);
      used.add(Math.floor(p.x / cell) + ':' + Math.floor(p.y / cell));
    }
    for (const w of C.list) {
      if (w === activeCam || !b.contains(w.ll)) continue;
      const p = gl.project(w.ll), k = Math.floor(p.x / cell) + ':' + Math.floor(p.y / cell);
      if (used.has(k)) continue;
      used.add(k); keep.add(w);
    }
    for (const [w, m] of pins) if (!keep.has(w)) { m.remove(); pins.delete(w); }
    for (const w of keep) if (!pins.has(w)) pins.set(w, mk(w));
    syncPins();
  };
  let bound = false;
  C.toggle = async (on) => {
    C.on = on;
    AP.emit('webcams', !!on);
    if (!on) { activeCam = null; pins.forEach((m) => m.remove()); pins.clear(); return; }
    await ready();
    if (!C.on) return;
    if (!C.list.length) { C.on = false; AP.emit('webcams', false); AP.toast('Webcams gerade nicht erreichbar'); return; }
    const gl = AP.map.gl;
    if (gl && !bound) { bound = true; gl.on('moveend', refresh); }
    refresh();
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-cam]');
    if (!a || a.closest('#camList')) return;
    const w = C.list.find((x) => x.url === a.dataset.cam);
    if (!w) return;
    e.preventDefault();
    C.open(w);
  });
  function frameHtml(w, tall) {
    const url = AP.safeUrl(w.url);
    return `<div class="cam-prev ${tall ? 'tall' : ''}" id="camPrev">${url && navigator.onLine !== false ? `<iframe src="${AP.esc(url)}" title="Livebild ${AP.esc(w.name)}" loading="eager" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups" allow="fullscreen"></iframe>` : ''}<div class="cam-fb" id="camFb">${navigator.onLine === false ? 'Kein Netz. Das Livebild braucht Internet.' : '360°-Livebild wird geladen …'}</div></div>`;
  }
  function bindFrame(root) {
    const f = AP.$('iframe', root), fb = AP.$('#camFb', root);
    if (!f || !fb) return;
    const t = setTimeout(() => { if (fb.isConnected) fb.textContent = 'Lädt langsam … Du kannst unten auch die Vollansicht oder den Direktlink nutzen.'; }, 12000);
    f.addEventListener('load', () => { clearTimeout(t); fb.remove(); });
    f.addEventListener('error', () => { clearTimeout(t); fb.textContent = 'Das Livebild lässt sich gerade nicht einbetten.'; });
  }

  // Vollbild-Betrachter direkt in der App (kein Verlassen der App, mit Vor/Zurück zwischen nahen Kameras)
  C.open = (w, list) => {
    const cams = (list && list.length ? list : C.list.map((x) => ({ ...x, d: AP.dist(w.ll, x.ll) / 1000 })).sort((a, b) => a.d - b.d).slice(0, 12));
    let idx = Math.max(0, cams.findIndex((x) => x.url === w.url));
    const draw = (c, close) => {
      const cur = cams[idx] || w;
      c.innerHTML = `
        <div class="row" style="justify-content:space-between;gap:8px;margin-bottom:6px">
          <div class="grow" style="min-width:0"><h2 style="margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${AP.esc(cur.name)}</h2>
            <p class="muted" style="margin:2px 0 0">${cur.ele ? AP.fmtNum(cur.ele) + ' m ü. M. · ' : ''}360°-Livebild direkt in der App</p></div>
          <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
        </div>
        ${frameHtml(cur, true)}
        <div class="row" style="gap:8px;margin-top:8px">
          ${cams.length > 1 ? `<button class="btn sm" id="camPrevBtn" aria-label="Vorherige Webcam">${AP.ic('back', 16)}</button><button class="btn sm" id="camNextBtn" aria-label="Nächste Webcam">${AP.ic('next', 16)}</button>` : ''}
          <button class="btn sm grow" id="camMap">${AP.ic('map', 16)} Auf Karte</button>
          ${AP.extA(cur.url, `${AP.ic('external', 15)} Extern`, 'btn sm ghost')}
        </div>`;
      bindFrame(c);
      AP.$('[data-close]', c).onclick = close;
      AP.$('#camMap', c).onclick = () => { close(); AP.panel.set('peek'); AP.map.flyTo(cur.ll, 12); };
      const pb = AP.$('#camPrevBtn', c), nb = AP.$('#camNextBtn', c);
      if (pb) pb.onclick = () => { idx = (idx - 1 + cams.length) % cams.length; draw(c, close); };
      if (nb) nb.onclick = () => { idx = (idx + 1) % cams.length; draw(c, close); };
    };
    return AP.modal('', (c, close) => { c.classList.add('cam-modal'); draw(c, close); });
  };

  // Bezugspunkt: übergebener Ort (Ort, Tour), sonst Kartenmitte (nah dran), Standort, Startort, zuletzt der Wetter-Ort
  let viewTok = 0;
  C.view = async (el, p = {}) => {
    const my = ++viewTok;
    await ready();
    if (my !== viewTok || AP.app.view !== 'webcams') return;
    if (!C.on) { C.auto = true; C.toggle(true); }
    // Karte nah dran: Mitte des sichtbaren Teils. Ganze Schweiz im Bild: lieber Standort oder Startort als ein zufälliger Punkt
    const near = !AP.map.noGL && AP.map.gl?.getZoom?.() >= 8.5, ctr = AP.map.gl?.getZoom && !AP.map.noGL ? AP.map.visCenter() : null, home = AP.home?.();
    const wx = AP.store.get('wxPlace', null);
    const ref = p.ll ? { ll: p.ll, name: p.name || 'gewähltem Ort' } : near && ctr ? { ll: ctr, name: 'Kartenmitte' } : AP.map.me?.ll ? { ll: AP.map.me.ll, name: 'deinem Standort' } : home?.ll ? { ll: home.ll, name: home.name } : wx?.ll ? { ll: wx.ll, name: wx.name } : ctr ? { ll: ctr, name: 'Kartenmitte' } : null;
    const me = ref?.ll;
    const list = C.list.map((w) => ({ ...w, d: me ? AP.dist(me, w.ll) / 1000 : null })).sort((a, b) => (a.d ?? 0) - (b.d ?? 0) || a.name.localeCompare(b.name));
    let cur = list[0] || null;
    el.innerHTML = `<button class="back" data-back>${AP.ic('back', 18)} Zurück</button><h1>Webcams live</h1>
      <p class="sub">${list.length} Livecams direkt in der App${ref ? ` · nächste bei ${AP.esc(ref.name)}` : ''}.</p>
      <div class="card cam-stage" id="camStage"></div>
      <div class="row" style="gap:8px;margin:10px 0">${ref && ref.name !== 'Kartenmitte' ? `<button class="chip" id="camCtr">${AP.ic('map', 14)} Nach Kartenmitte</button>` : ''}</div>
      <input id="camQ" class="search" type="search" placeholder="Webcam suchen (Ort, Berg)" style="width:100%;margin:0 0 10px"><div class="card" id="camList"></div>`;
    const stage = AP.$('#camStage', el), q = AP.$('#camQ', el), box = AP.$('#camList', el);
    let shown = list;
    const drawStage = (w) => {
      cur = w;
      activeCam = w;
      syncPins();
      if (!w) { stage.innerHTML = '<p class="muted">Keine Webcam gewählt.</p>'; return; }
      const idx = shown.findIndex((x) => x.url === w.url);
      stage.innerHTML = `
        <div class="row" style="justify-content:space-between;gap:8px;margin-bottom:4px">
          <div class="grow" style="min-width:0"><b style="display:block;font-size:15.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${AP.esc(w.name)}</b>
            <small class="muted">${w.ele ? AP.fmtNum(w.ele) + ' m ü. M.' : ''}${w.d != null ? ` · ${w.d.toFixed(w.d < 10 ? 1 : 0)} km` : ''}</small></div>
          <span class="live"><i></i> Live</span>
        </div>
        ${frameHtml(w, false)}
        <div class="row" style="gap:6px">
          <button class="btn sm" id="stPrev" aria-label="Vorherige">${AP.ic('back', 15)}</button>
          <button class="btn sm" id="stNext" aria-label="Nächste">${AP.ic('next', 15)}</button>
          <button class="btn sm primary grow" id="stBig">${AP.ic('grid', 15)} Gross ansehen</button>
          <button class="btn sm" id="stMap" aria-label="Auf Karte">${AP.ic('map', 15)}</button>
        </div>`;
      bindFrame(stage);
      AP.$('#stBig', stage).onclick = () => C.open(w, shown.slice(0, 20));
      AP.$('#stMap', stage).onclick = () => { AP.panel.set('peek'); AP.map.flyTo(w.ll, 12); };
      AP.$('#stPrev', stage).onclick = () => { if (!shown.length) return; selectCam(shown[(idx - 1 + shown.length) % shown.length]); };
      AP.$('#stNext', stage).onclick = () => { if (!shown.length) return; selectCam(shown[(idx + 1) % shown.length]); };
    };
    const syncListActive = () => {
      AP.$$('.cam-row', box).forEach((b) => b.classList.toggle('on', !!(cur && b.dataset.cam === cur.url)));
    };
    const selectCam = (w) => {
      if (!w) return;
      drawStage(w);
      syncListActive();
      refresh();
      AP.map.flyTo(w.ll, 11.5);
    };
    onSelectCam = (w) => { selectCam(w); stage.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    const drawList = () => {
      box.innerHTML = shown.slice(0, 60).map((w) => C.rowHtml(w, cur && w.url === cur.url)).join('') || '<p class="muted" style="padding:12px">Keine Webcam gefunden.</p>';
      AP.$$('[data-cam]', box).forEach((b) => (b.onclick = () => {
        const w = shown.find((x) => x.url === b.dataset.cam);
        if (!w) return;
        selectCam(w);
        stage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }));
      C.loadThumbs(box);
    };
    drawStage(cur);
    drawList();
    // Karte zeigt die gleichen (nächsten) Kameras wie die Liste
    if (me && ctr && (AP.dist(me, ctr) > 25e3 || !near)) AP.map.flyTo(me, 10.2);
    const cc = AP.$('#camCtr', el); if (cc) cc.onclick = () => { const c = AP.map.visCenter?.(); if (c) C.view(el, { ll: c, name: 'Kartenmitte' }); };
    q.oninput = () => { const t = q.value.trim().toLowerCase(); shown = t ? list.filter((w) => w.name.toLowerCase().includes(t)) : list; drawList(); };
  };
})();
