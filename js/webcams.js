/* Webcams: 360°-Livecams der Bergbahnen (roundshot) auf Karte und bei Touren */
(function () {
  'use strict';
  const AP = window.AP;
  const C = (AP.webcams = { on: false, list: [] });
  let marks = [];
  const ready = fetch('data/webcams.json').then((r) => r.json()).then((a) => (C.list = a.map((w) => ({ name: w[0], ll: [w[2], w[1]], ele: w[3], url: w[4] })))).catch(() => []);

  C.nearby = async (ll, maxKm = 25) => {
    await ready;
    return C.list.map((w) => ({ ...w, d: AP.dist(ll, w.ll) / 1000 })).filter((w) => w.d <= maxKm).sort((a, b) => a.d - b.d).slice(0, 4);
  };
  // Zeile: öffnet die Vorschau in der App (ohne JavaScript: direkt die Kamera-Seite)
  C.rowHtml = (w) => `<a class="list-item" data-cam="${AP.esc(w.url)}" href="${AP.esc(AP.safeUrl(w.url) || '#')}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:inherit">
      <div class="li-ic" style="background:#F1EAFE;color:#7C3AED">${AP.ic('camera')}</div>
      <div class="grow"><b>${AP.esc(w.name)}</b><small>${w.ele ? AP.fmtNum(w.ele) + ' m' : ''}${w.d != null ? ` · ${w.d.toFixed(w.d < 10 ? 1 : 0)} km entfernt` : ''}</small></div>${AP.ic('external', 18)}</a>`;

  /* Viele Kameras: nur sichtbare zeigen, pro ~72 px höchstens eine (keine Punktwolke) */
  const pins = new Map();
  const mk = (w) => {
    const el = document.createElement('div');
    el.className = 'cam-pin';
    el.title = w.name;
    el.innerHTML = AP.ic('camera');
    el.onclick = (e) => { e.stopPropagation(); C.open(w); };
    return AP.map.addHtmlMarker(el, w.ll);
  };
  const refresh = () => {
    const gl = AP.map.gl;
    if (!C.on || !gl) return;
    const b = gl.getBounds(), cell = 72, keep = new Set(), used = new Set();
    for (const w of C.list) {
      if (!b.contains(w.ll)) continue;
      const p = gl.project(w.ll), k = Math.floor(p.x / cell) + ':' + Math.floor(p.y / cell);
      if (used.has(k)) continue;
      used.add(k); keep.add(w);
    }
    for (const [w, m] of pins) if (!keep.has(w)) { m.remove(); pins.delete(w); }
    for (const w of keep) if (!pins.has(w)) pins.set(w, mk(w));
  };
  let bound = false;
  C.toggle = async (on) => {
    C.on = on;
    if (!on) { pins.forEach((m) => m.remove()); pins.clear(); return; }
    await ready;
    const gl = AP.map.gl;
    if (gl && !bound) { bound = true; gl.on('moveend', refresh); }
    refresh();
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-cam]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const w = C.list.find((x) => x.url === a.dataset.cam);
    if (!w) return;
    e.preventDefault();
    C.open(w);
  });
  // Vorschau: Livebild der Kamera direkt im Fenster. Lädt es nicht (offline, blockiert), bleibt der Link zur Kamera-Seite.
  C.open = (w) => {
    const url = AP.safeUrl(w.url);
    return AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(w.name)}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <p class="sub">${w.ele ? AP.fmtNum(w.ele) + ' m ü. M. · ' : ''}360°-Livebild, alle 10 Minuten neu.</p>
    <div class="cam-prev" id="camPrev">${url && navigator.onLine !== false ? `<iframe src="${AP.esc(url)}" title="Livebild ${AP.esc(w.name)}" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups" allow="fullscreen"></iframe>` : ''}<div class="cam-fb" id="camFb">${navigator.onLine === false ? 'Kein Netz. Das Livebild braucht Internet.' : 'Livebild wird geladen …'}</div></div>
    ${AP.extA(w.url, `${AP.ic('external', 18)} Livebild gross öffnen`, 'btn primary block')}
    <div class="spacer"></div><button class="btn block" data-close id="camMap">${AP.ic('map', 18)} Auf der Karte zeigen</button>`, (c) => {
      AP.$('#camMap', c).addEventListener('click', () => AP.map.flyTo(w.ll, 12));
      const f = AP.$('iframe', c), fb = AP.$('#camFb', c);
      if (!f) return;
      const t = setTimeout(() => { if (fb.isConnected) fb.textContent = 'Das Livebild lädt hier nicht. Bitte unten «Livebild gross öffnen» antippen.'; }, 12000);
      f.addEventListener('load', () => { clearTimeout(t); fb.remove(); });
      f.addEventListener('error', () => { clearTimeout(t); fb.textContent = 'Das Livebild lädt hier nicht. Bitte unten «Livebild gross öffnen» antippen.'; });
    });
  };

  // Bezugspunkt: übergebener Ort (Wetter, Ort, Tour), sonst Wetter-Ort, sonst Kartenmitte, sonst Standort
  C.view = async (el, p = {}) => {
    await ready;
    C.toggle(true);
    const g0 = AP.map.gl?.getCenter?.();
    const wx = AP.store.get('wxPlace', null);
    const ref = p.ll ? { ll: p.ll, name: p.name || 'gewähltem Ort' } : wx?.ll ? { ll: wx.ll, name: wx.name } : g0 ? { ll: [g0.lng, g0.lat], name: 'Kartenmitte' } : AP.map.me?.ll ? { ll: AP.map.me.ll, name: 'deinem Standort' } : null;
    const me = ref?.ll;
    const list = C.list.map((w) => ({ ...w, d: me ? AP.dist(me, w.ll) / 1000 : null })).sort((a, b) => (a.d ?? 0) - (b.d ?? 0) || a.name.localeCompare(b.name));
    el.innerHTML = `<button class="back" data-go="weather">${AP.ic('back', 18)} Wetter</button><h1>Webcams</h1>
      <p class="sub">${list.length} Livecams in der ganzen Schweiz${ref ? `, die nächsten bei ${AP.esc(ref.name)} zuerst` : ''}. Antippen zeigt das Livebild.</p>
      ${ref && ref.name !== 'Kartenmitte' ? `<button class="chip" id="camCtr" style="margin-bottom:10px">${AP.ic('map', 14)} Nach Kartenmitte sortieren</button>` : ''}
      <input id="camQ" class="search" type="search" placeholder="Webcam suchen (Ort, Berg)" style="width:100%;margin:0 0 10px"><div class="card" id="camList">${list.slice(0, 60).map(C.rowHtml).join('')}</div>
      <div class="spacer"></div>
      <a class="btn block ghost" href="https://www.meteoschweiz.admin.ch/service-und-publikationen/applikationen/messwerte-und-messnetze.html#param=messnetz-webcams" target="_blank" rel="noopener">${AP.ic('external', 18)} Weitere Wetterkameras (MeteoSchweiz)</a>`;
    // Karte zeigt die gleichen (nächsten) Kameras wie die Liste
    const g = AP.map.gl, c0 = g?.getCenter?.();
    if (me && c0 && (AP.dist(me, [c0.lng, c0.lat]) > 25e3 || g.getZoom() < 8.5)) g.easeTo({ center: me, zoom: 10.2, pitch: 0, duration: 800 });
    const q = AP.$('#camQ', el), box = AP.$('#camList', el);
    const cc = AP.$('#camCtr', el); if (cc) cc.onclick = () => { const c = AP.map.gl?.getCenter?.(); if (c) C.view(el, { ll: [c.lng, c.lat], name: 'Kartenmitte' }); };
    q.oninput = () => { const t = q.value.trim().toLowerCase(); box.innerHTML = (t ? list.filter((w) => w.name.toLowerCase().includes(t)) : list).slice(0, 60).map(C.rowHtml).join('') || '<p class="muted" style="padding:12px">Keine Webcam gefunden.</p>'; };
  };
})();
