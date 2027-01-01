/* Webcams: 360°-Livecams der Bergbahnen (roundshot) auf Karte und bei Touren */
(function () {
  'use strict';
  const AP = window.AP;
  const C = (AP.webcams = { on: false, list: [] });
  let marks = [];
  // Liste laden; hat es nicht geklappt, beim nächsten Mal nochmals versuchen
  let readyP = null;
  const ready = () => (readyP ||= fetch('data/webcams.json').then((r) => r.json()).then((a) => (C.list = a.map((w) => ({ name: w[0], ll: [w[2], w[1]], ele: w[3], url: w[4], camId: w[5] || null })))).catch(() => { readyP = null; return []; }));
  ready();

  C.thumbUrl = (w) => {
    try { return w?.camId && w.url ? `${new URL(w.url).origin}/cams/${w.camId}/thumbnail` : null; } catch { return null; }
  };

  C.nearby = async (ll, maxKm = 25, limit = 16) => {
    await ready();
    return C.list.map((w) => ({ ...w, d: AP.dist(ll, w.ll) / 1000 })).filter((w) => w.d <= maxKm).sort((a, b) => a.d - b.d).slice(0, limit);
  };

  C.along = async (coords, maxKm = 5.5, limit = 4) => {
    await ready();
    const pts = Array.isArray(coords) && coords.length ? coords.filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 80)) === 0 || i === a.length - 1) : [];
    if (!pts.length) return [];
    return C.list.map((w) => {
      let best = Infinity;
      for (const p of pts) { const d = AP.dist(p, w.ll); if (d < best) best = d; }
      return { ...w, d: best / 1000 };
    }).filter((w) => w.d <= maxKm).sort((a, b) => a.d - b.d).slice(0, limit);
  };

  // Zeile mit echtem Live-Vorschaubild (Roundshot) direkt in der App
  C.rowHtml = (w, active) => `<button type="button" class="list-item cam-row ${active ? 'on' : ''}" data-cam="${AP.esc(w.url)}">
      <div class="cam-th" data-cthumb="${AP.esc(w.url)}">${AP.ic('camera', 18)}</div>
      <div class="grow"><b>${AP.esc(w.name)}</b><small>${w.ele ? AP.fmtNum(w.ele) + ' m' : ''}${w.d != null ? ` · ${w.d < 1 ? Math.max(50, Math.round(w.d * 20) * 50) + ' m' : w.d.toFixed(w.d < 10 ? 1 : 0) + ' km'} entfernt` : ''}</small></div>
      <span class="cam-play">${AP.ic('next', 16)}</span></button>`;
  C.loadThumbs = (root) => {
    if (!root) return;
    const loadFallback = (box, w) => {
      AP.street?.thumbFor?.(w.ll, w.name, { seed: 'cam:' + w.name }).then((url) => {
        if (!url || !box.isConnected || box.querySelector('img')) return;
        const img = document.createElement('img');
        img.src = url; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('ok');
        img.onerror = () => img.remove();
        box.appendChild(img);
      });
    };
    const loadOne = (box) => {
      if (!box || box.dataset.loaded) return;
      box.dataset.loaded = '1';
      const w = C.list.find((x) => x.url === box.dataset.cthumb);
      if (!w) return;
      const liveUrl = navigator.onLine !== false ? C.thumbUrl(w) : null;
      if (liveUrl) {
        const img = document.createElement('img');
        img.alt = ''; img.loading = 'eager'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('ok');
        img.onerror = () => { img.remove(); loadFallback(box, w); };
        img.src = liveUrl;
        box.appendChild(img);
        return;
      }
      loadFallback(box, w);
    };
    const boxes = AP.$$('[data-cthumb]', root);
    boxes.slice(0, 10).forEach(loadOne);
    const rest = boxes.slice(10);
    if (rest.length && 'IntersectionObserver' in window) {
      const scroller = root.closest?.('#view') || null;
      const io = new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); loadOne(e.target); } }); }, { root: scroller, rootMargin: '320px' });
      rest.forEach((b) => io.observe(b));
    } else rest.slice(0, 10).forEach(loadOne);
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
    const url = AP.safeUrl(w.url), th = C.thumbUrl(w), on = navigator.onLine !== false;
    return `<div class="cam-prev ${tall ? 'tall' : ''}" id="camPrev">${url && on ? `<iframe src="${AP.esc(url)}" title="Livebild ${AP.esc(w.name)}" loading="eager" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups" allow="fullscreen"></iframe>` : ''}<div class="cam-fb ${th && on ? 'has-th' : ''}" id="camFb">${th && on ? `<img src="${AP.esc(th)}" alt="Webcam ${AP.esc(w.name)}" loading="eager" decoding="async" referrerpolicy="no-referrer">` : ''}<span>${!on ? 'Kein Netz. Das Livebild braucht Internet.' : '360°-Livebild wird geladen …'}</span></div></div>`;
  }
  function bindFrame(root) {
    const f = AP.$('iframe', root), fb = AP.$('#camFb', root);
    if (!f || !fb) return;
    const sp = AP.$('span', fb) || fb;
    const t = setTimeout(() => { if (fb.isConnected && sp) sp.textContent = 'Live-Vorschau · 360°-Ansicht lädt …'; }, 10000);
    f.addEventListener('load', () => { clearTimeout(t); fb.remove(); });
    f.addEventListener('error', () => { clearTimeout(t); if (sp) sp.textContent = 'Live-Vorschau (360° gerade nicht einbettbar)'; });
  }

  /* Wo steht die Kamera? Kleine Landeskarte über dem Livebild, erst auf Wunsch, damit das Bild gross bleibt.
     Ziehen verschiebt, + und − zoomen, nochmals antippen zeigt wieder das Bild */
  C.where = (box, w, btn, toBig) => {
    const old = AP.$('.cam-where', box); if (btn) { btn.setAttribute('aria-pressed', String(!old)); btn.classList.toggle('on', !old); AP.$('span', btn).textContent = old ? 'Wo ist das?' : 'Livebild'; } if (old) { old.remove(); return; }
    const el = document.createElement('div'); el.className = 'cam-where'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', `Karte, Standort der Webcam ${w.name}`);
    el.innerHTML = `<div class="cw-t"></div><div class="cw-pin">${AP.ic('camera', 16)}</div><div class="cw-n"><b>${AP.esc(w.name)}</b>${w.ele ? `<small>${AP.fmtNum(w.ele)} m ü. M.</small>` : ''}</div><div class="cw-z"><button type="button" aria-label="Näher">+</button><button type="button" aria-label="Weiter weg">−</button></div><button type="button" class="btn sm cw-big">${AP.ic('map', 15)} Grosse Karte</button><small class="cw-c">© swisstopo</small>`; box.appendChild(el);
    const T = AP.$('.cw-t', el), pin = AP.$('.cw-pin', el), px = (z) => { const s = 128 * 2 ** z, f = (w.ll[1] * Math.PI) / 180; return [((w.ll[0] + 180) / 360) * s, ((1 - Math.asinh(Math.tan(f)) / Math.PI) / 2) * s]; }; let z = 13, dx = 0, dy = 0, drag = null;
    const draw = () => {
      const W = el.clientWidth, H = el.clientHeight, [cx, cy] = px(z), x0 = cx - W / 2 - dx, y0 = cy - H / 2 - dy, keep = new Set();
      for (let x = Math.floor(x0 / 128); x <= (x0 + W) / 128; x++) for (let y = Math.floor(y0 / 128); y <= (y0 + H) / 128; y++) { const k = `${z}-${x}-${y}`; keep.add(k); let i = T.querySelector(`[data-k="${k}"]`); if (!i) { i = new Image(); i.dataset.k = k; i.alt = ''; i.draggable = false; i.src = `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/${z}/${x}/${y}.jpeg`; i.onerror = () => i.remove(); T.appendChild(i); } i.style.transform = `translate(${Math.round(x * 128 - x0)}px,${Math.round(y * 128 - y0)}px)`; }
      for (const i of [...T.children]) if (!keep.has(i.dataset.k)) i.remove(); pin.style.transform = `translate(-50%,-100%) translate(${Math.round(W / 2 + dx)}px,${Math.round(H / 2 + dy)}px)`;
    };
    const [a, b] = el.querySelectorAll('.cw-z button'), zoom = (d) => { const n = Math.max(9, Math.min(18, z + d)), k = 2 ** (n - z); z = n; dx *= k; dy *= k; draw(); }; a.onclick = () => zoom(1); b.onclick = () => zoom(-1); AP.$('.cw-big', el).onclick = toBig;
    el.onpointerdown = (e) => { if (e.target.closest('button')) return; drag = [e.clientX - dx, e.clientY - dy]; el.setPointerCapture(e.pointerId); }; el.onpointermove = (e) => { if (drag) { dx = e.clientX - drag[0]; dy = e.clientY - drag[1]; draw(); } }; el.onpointerup = el.onpointercancel = () => { drag = null; };
    el.addEventListener('wheel', (e) => { e.preventDefault(); if (Date.now() - (el._w || 0) > 160) { el._w = Date.now(); zoom(e.deltaY < 0 ? 1 : -1); } }, { passive: false }); draw();
  };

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
        <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">
          ${cams.length > 1 ? `<button class="btn sm" id="camPrevBtn" aria-label="Vorherige Webcam">${AP.ic('back', 16)}</button><button class="btn sm" id="camNextBtn" aria-label="Nächste Webcam">${AP.ic('next', 16)}</button>` : ''}
          <button class="btn sm" id="camMap" aria-pressed="false">${AP.ic('pin', 15)} <span>Wo ist das?</span></button>
          <button class="btn sm" id="cam3d">${AP.ic('globe', 15)} 3D-Blick</button>
          <button class="btn sm" id="camWx">${AP.ic('cloud', 15)} Wetter</button>
          <button class="btn sm" id="camTours">${AP.ic('route', 15)} Routen hier</button>
          ${AP.extA(cur.url, `${AP.ic('external', 15)} Extern`, 'btn sm ghost')}
        </div>`;
      bindFrame(c);
      AP.$('[data-close]', c).onclick = close;
      AP.$('#camMap', c).onclick = (e) => C.where(AP.$('#camPrev', c), cur, e.currentTarget, () => { close(); AP.panel.set('peek'); AP.map.flyTo(cur.ll, 12.6); });
      AP.$('#cam3d', c).onclick = () => { close(); AP.panel.set('peek'); AP.map.orbit(cur.ll, { zoom: 13.4, pitch: 66 }); };
      AP.$('#camWx', c).onclick = () => { close(); AP.app.go('weather', { ll: cur.ll, name: cur.name }); };
      AP.$('#camTours', c).onclick = () => { close(); AP.discover.around(cur.ll, cur.name, 6); };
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
          <button class="btn sm primary grow" id="stBig">${AP.ic('grid', 15)} Gross</button>
          <button class="btn sm" id="stMap" aria-pressed="false">${AP.ic('pin', 15)} <span>Wo ist das?</span></button>
        </div>
        <div class="cam-links">
          <button type="button" class="chip sm" id="st3d">${AP.ic('globe', 14)} 3D-Blick</button>
          <button type="button" class="chip sm" id="stWx">${AP.ic('cloud', 14)} Wetter</button>
          <button type="button" class="chip sm" id="stTours">${AP.ic('route', 14)} Routen</button>
          <button type="button" class="chip sm" id="stPlace">${AP.ic('pin', 14)} Zum Ort</button>
        </div>`;
      bindFrame(stage);
      AP.$('#stBig', stage).onclick = () => C.open(w, shown.slice(0, 20));
      AP.$('#stMap', stage).onclick = (e) => C.where(AP.$('#camPrev', stage), w, e.currentTarget, () => { AP.panel.set('peek'); AP.map.flyTo(w.ll, 12.6); });
      AP.$('#st3d', stage).onclick = () => { AP.panel.set('peek'); AP.map.orbit(w.ll, { zoom: 13.4, pitch: 66 }); };
      AP.$('#stWx', stage).onclick = () => AP.app.go('weather', { ll: w.ll, name: w.name });
      AP.$('#stTours', stage).onclick = () => AP.discover.around(w.ll, w.name, 6);
      AP.$('#stPlace', stage).onclick = () => {
        const nearSight = AP.data?.sights?.find((s) => AP.dist(s.ll, w.ll) < 550);
        if (nearSight) AP.app.go('place', { sight: nearSight.id });
        else AP.app.go('place', { ll: w.ll, name: w.name.replace(/\s*360°.*$/, '').trim() || w.name, ele: w.ele, fromCam: true });
      };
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
