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
  C.rowHtml = (w) => `<a class="list-item" href="${AP.esc(w.url)}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit">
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
  C.open = (w) => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(w.name)}</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <p class="sub">${w.ele ? AP.fmtNum(w.ele) + ' m ü. M. · ' : ''}360°-Livebild, alle 10 Minuten neu.</p>
    <a class="btn primary block" href="${AP.esc(w.url)}" target="_blank" rel="noopener">${AP.ic('camera', 18)} Livebild öffnen</a>
    <div class="spacer"></div><button class="btn block" data-close id="camMap">${AP.ic('map', 18)} Auf der Karte zeigen</button>`, (c) => {
    AP.$('#camMap', c).addEventListener('click', () => AP.map.flyTo(w.ll, 12));
  });

  C.view = async (el) => {
    await ready;
    C.toggle(true);
    const me = AP.map.me?.ll || AP.settings.origin?.ll;
    const list = C.list.map((w) => ({ ...w, d: me ? AP.dist(me, w.ll) / 1000 : null })).sort((a, b) => (a.d ?? 0) - (b.d ?? 0) || a.name.localeCompare(b.name));
    el.innerHTML = `<button class="back" data-go="weather">${AP.ic('back', 18)} Wetter</button><h1>Webcams</h1>
      <p class="sub">${list.length} Livecams in der ganzen Schweiz${me ? ', die nächsten zuerst' : ''}. Auf der Karte das Kamera-Symbol antippen.</p>
      <input id="camQ" class="search" type="search" placeholder="Webcam suchen (Ort, Berg)" style="width:100%;margin:0 0 10px"><div class="card" id="camList">${list.slice(0, 60).map(C.rowHtml).join('')}</div>
      <div class="spacer"></div>
      <a class="btn block ghost" href="https://www.meteoschweiz.admin.ch/service-und-publikationen/applikationen/messwerte-und-messnetze.html#param=messnetz-webcams" target="_blank" rel="noopener">${AP.ic('external', 18)} Weitere Wetterkameras (MeteoSchweiz)</a>`;
    // Karte zeigt die gleichen (nächsten) Kameras wie die Liste
    const g = AP.map.gl, c0 = g?.getCenter?.();
    if (me && c0 && (AP.dist(me, [c0.lng, c0.lat]) > 25e3 || g.getZoom() < 8.5)) g.easeTo({ center: me, zoom: 10.2, pitch: 0, duration: 800 });
    const q = AP.$('#camQ', el), box = AP.$('#camList', el);
    q.oninput = () => { const t = q.value.trim().toLowerCase(); box.innerHTML = (t ? list.filter((w) => w.name.toLowerCase().includes(t)) : list).slice(0, 60).map(C.rowHtml).join('') || '<p class="muted" style="padding:12px">Keine Webcam gefunden.</p>'; };
  };
})();
