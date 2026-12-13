/* Strassenbilder wie bei Maps: Männchen antippen (oder auf die Karte ziehen), Ort antippen, Fotos von Leuten ansehen.
   Quelle: Panoramax (freie Strassen- und 360°-Fotos, CC-Lizenzen). Ohne Fotos: Google Street View als Ausweg. */
(function () {
  'use strict';
  const AP = window.AP;
  const API = 'https://api.panoramax.xyz/api';
  const S = (AP.street = { on: false, cur: null });
  const SRC = 'pmx', L_SEQ = 'pmx-seq', L_PIC = 'pmx-pic';
  const gmaps = (ll, h) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll[1].toFixed(6)},${ll[0].toFixed(6)}${Number.isFinite(h) ? '&heading=' + Math.round(h) : ''}`;

  // ---------- Karte: Linien, wo es Fotos gibt ----------
  function addLayers() {
    const g = AP.map.gl;
    if (AP.map.noGL || !g?.getStyle?.() || g.getSource(SRC)) return;
    g.addSource(SRC, { type: 'vector', tiles: [API + '/map/{z}/{x}/{y}.mvt'], minzoom: 0, maxzoom: 15, attribution: '<a href="https://panoramax.fr" target="_blank" rel="noopener">Panoramax</a>' });
    g.addLayer({ id: L_SEQ, type: 'line', source: SRC, 'source-layer': 'sequences', minzoom: 6.5, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
      paint: { 'line-color': ['match', ['get', 'type'], 'equirectangular', '#1565C0', '#1E88E5'], 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.5, 12, 3, 16, 6], 'line-opacity': 0.85 } });
    g.addLayer({ id: L_PIC, type: 'circle', source: SRC, 'source-layer': 'pictures', minzoom: 15.5, layout: { visibility: 'none' },
      paint: { 'circle-color': '#1E88E5', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 4, 19, 8], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    vis();
  }
  function vis() {
    const g = AP.map.gl;
    if (AP.map.noGL || !g?.getLayer?.(L_SEQ)) return;
    [L_SEQ, L_PIC].forEach((l) => g.setLayoutProperty(l, 'visibility', S.on ? 'visible' : 'none'));
  }

  // ---------- Modus ein/aus ----------
  S.toggle = (on = !S.on) => {
    S.on = on;
    AP.$('#btnStreet')?.classList.toggle('on', on);
    document.body.classList.toggle('street-mode', on);
    vis();
    const bar = AP.$('#streetBar');
    if (on) {
      bar.innerHTML = `<span class="sv-man">${MAN}</span><div class="grow"><b>Strassenbilder</b><small>Tippe auf eine blaue Linie oder irgendwo auf die Karte.</small></div><button class="map-btn sm" id="svBarX" aria-label="Schliessen">${AP.ic('close', 18)}</button>`;
      bar.classList.remove('hidden');
      AP.$('#svBarX').onclick = () => S.toggle(false);
      if (AP.panel?.get?.() !== 'peek') AP.panel?.set?.('peek');
      const g = AP.map.gl; if (g?.getZoom?.() < 12.5) g.easeTo({ zoom: 13.5, duration: 700 });
    } else { bar.classList.add('hidden'); }
  };

  // ---------- Fotos suchen ----------
  async function nearest(ll) {
    for (const r of [0.0012, 0.004, 0.012]) {
      const b = `${ll[0] - r},${ll[1] - r * 0.7},${ll[0] + r},${ll[1] + r * 0.7}`;
      const d = await AP.fetchJSON(`${API}/search?bbox=${b}&limit=60`, { ttl: 6e5, timeout: 12000 }).catch(() => null);
      const f = (d?.features || []).map((x) => ({ x, d: AP.dist(ll, x.geometry.coordinates) })).sort((a, b) => a.d - b.d)[0];
      if (f) return f.x;
    }
    return null;
  }
  S.at = async (ll) => {
    AP.toast('Suche Fotos …', 1500);
    const f = await nearest(ll);
    if (!f) {
      AP.modal(`<h2 style="margin:0 0 6px">Hier gibt es noch keine Fotos</h2><p class="muted" style="margin:0 0 14px">Freie Strassenbilder (Panoramax) gibt es vor allem in Orten und an Strassen. Die blauen Linien zeigen, wo es welche gibt.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn primary" href="${gmaps(ll)}" target="_blank" rel="noopener">${AP.ic('external', 18)} In Google Street View ansehen</a><button class="btn ghost" data-close>OK</button></div>`);
      return;
    }
    S.open(f);
  };

  // ---------- Betrachter ----------
  let viewer = null, marker = null;
  const MAN = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="4.6" r="2.9" fill="#F9A825" stroke="#8D5A00" stroke-width="1"/><path d="M8.2 9.2c0-1 .8-1.8 1.8-1.8h4c1 0 1.8.8 1.8 1.8v5.2h-1.7V22h-1.9v-6.2h-.4V22H9.9v-7.6H8.2z" fill="#F9A825" stroke="#8D5A00" stroke-width="1" stroke-linejoin="round"/></svg>';
  S.MAN = MAN;

  function ensureViewer() {
    if (viewer) return viewer;
    const el = document.createElement('div');
    el.className = 'sv hidden'; el.id = 'sv';
    el.innerHTML = `<canvas class="sv-gl"></canvas><img class="sv-img hidden" alt="Strassenbild">
      <div class="sv-top"><button class="sv-btn" id="svClose" aria-label="Zurück zur Karte">${AP.ic('back', 20)}</button><div class="sv-info grow" id="svInfo"></div><a class="sv-btn" id="svG" target="_blank" rel="noopener" title="In Google Street View öffnen">G</a></div>
      <div class="sv-load" id="svLoad"><span class="dots"><i></i><i></i><i></i></span></div>
      <div class="sv-nav"><button class="sv-btn big" id="svPrev" aria-label="Zurück">${AP.ic('back', 22)}</button><span class="sv-hint" id="svHint"></span><button class="sv-btn big" id="svNext" aria-label="Weiter">${AP.ic('next', 22)}</button></div>`;
    document.body.appendChild(el);
    viewer = { el, canvas: AP.$('.sv-gl', el), img: AP.$('.sv-img', el), yaw: 0, pitch: 0, fov: 1.35, pano: false };
    AP.$('#svClose', el).onclick = () => S.close();
    AP.$('#svPrev', el).onclick = () => step('prev');
    AP.$('#svNext', el).onclick = () => step('next');
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') S.close(); });
    document.addEventListener('keydown', (e) => { if (!el.classList.contains('hidden')) { if (e.key === 'Escape') S.close(); if (e.key === 'ArrowRight' && e.shiftKey) step('next'); if (e.key === 'ArrowLeft' && e.shiftKey) step('prev'); } });
    initGL(viewer);
    return viewer;
  }

  // Kleiner 360°-Betrachter (WebGL, ein Dreieck über den ganzen Schirm)
  function initGL(v) {
    const gl = v.canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) return;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision highp float;varying vec2 v;uniform sampler2D t;uniform float yaw,pitch,fov,asp;
      void main(){float f=tan(fov*.5);vec3 d=normalize(vec3(v.x*f*asp,v.y*f,-1.));
      float cp=cos(pitch),sp=sin(pitch);d=vec3(d.x,d.y*cp-d.z*sp,d.y*sp+d.z*cp);
      float cy=cos(yaw),sy=sin(yaw);d=vec3(d.x*cy-d.z*sy,d.y,d.x*sy+d.z*cy);
      float lon=atan(d.x,-d.z);float lat=asin(clamp(d.y,-1.,1.));
      gl_FragColor=texture2D(t,vec2(fract(lon/6.2831853+.5),.5-lat/3.1415927));}`));
    gl.linkProgram(pr); gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([k, x]) => gl.texParameteri(gl.TEXTURE_2D, k, x));
    v.gl = gl; v.u = ['yaw', 'pitch', 'fov', 'asp'].reduce((o, k) => ((o[k] = gl.getUniformLocation(pr, k)), o), {});
    v.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    let raf = 0;
    v.draw = () => { if (raf) return; raf = requestAnimationFrame(() => {
      raf = 0;
      const c = v.canvas, dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform1f(v.u.yaw, v.yaw); gl.uniform1f(v.u.pitch, v.pitch); gl.uniform1f(v.u.fov, v.fov); gl.uniform1f(v.u.asp, w / Math.max(1, h));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      dirMarker();
    }); };
    // Ziehen = umschauen, zwei Finger / Mausrad = zoomen
    const pts = new Map(); let pinch0 = 0, fov0 = 0;
    v.canvas.addEventListener('pointerdown', (e) => { v.canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); fov0 = v.fov; } });
    v.canvas.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 2) { pts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) { v.fov = Math.min(1.9, Math.max(0.45, fov0 * pinch0 / d)); v.draw(); } return; }
      const k = v.fov / v.canvas.clientHeight;
      v.yaw -= (e.clientX - p[0]) * k; v.pitch = Math.max(-1.45, Math.min(1.45, v.pitch + (e.clientY - p[1]) * k));
      pts.set(e.pointerId, [e.clientX, e.clientY]); v.draw();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; };
    v.canvas.addEventListener('pointerup', up); v.canvas.addEventListener('pointercancel', up);
    v.canvas.addEventListener('wheel', (e) => { e.preventDefault(); v.fov = Math.min(1.9, Math.max(0.45, v.fov * (1 + Math.sign(e.deltaY) * 0.08))); v.draw(); }, { passive: false });
    window.addEventListener('resize', () => v.pano && v.draw());
  }

  function loadImg(url, cors) {
    return new Promise((res, rej) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = url; });
  }

  function dirMarker() {
    const f = S.cur; if (!f) return;
    const el = marker?.getElement();
    if (el) el.style.setProperty('--dir', ((f.properties?.['view:azimuth'] || 0) + (viewer?.pano ? (viewer.yaw * 180) / Math.PI : 0)) + 'deg');
  }

  S.open = async (f) => {
    const v = ensureViewer();
    S.cur = f;
    v.el.classList.remove('hidden');
    document.body.classList.add('sv-open');
    AP.$('#svLoad', v.el).classList.remove('hidden');
    const p = f.properties || {}, ll = f.geometry.coordinates;
    const who = (f.providers || []).find((x) => (x.roles || []).includes('producer'))?.name || '';
    const dt = p.datetimetz || p.datetime;
    AP.$('#svInfo', v.el).innerHTML = `<b>${dt ? new Date(dt).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Foto'}</b><small>${who ? 'Foto: ' + AP.esc(who) + ' · ' : ''}${AP.esc(p.license || 'CC')} · Panoramax</small>`;
    AP.$('#svG', v.el).href = gmaps(ll, p['view:azimuth']);
    const links = f.links || [];
    const hasPrev = links.some((l) => l.rel === 'prev'), hasNext = links.some((l) => l.rel === 'next');
    AP.$('#svPrev', v.el).disabled = !hasPrev; AP.$('#svNext', v.el).disabled = !hasNext;
    // Karte: Position und Blickrichtung
    if (!marker) { const m = document.createElement('div'); m.className = 'sv-mk'; m.innerHTML = '<i></i>'; marker = AP.map.addHtmlMarker?.(m, ll); } else marker.setLngLat(ll);
    if (!AP.map.noGL) AP.map.gl.easeTo({ center: ll, zoom: Math.max(AP.map.gl.getZoom(), 16), duration: 500 });
    const a = f.assets || {};
    const sd = a.sd?.href || a.thumb?.href, hd = a.hd?.href;
    try {
      const img = await loadImg(sd, true);
      if (S.cur !== f) return;
      const pano = Math.abs(img.naturalWidth / img.naturalHeight - 2) < 0.08 && !!v.gl;
      v.pano = pano;
      v.canvas.classList.toggle('hidden', !pano); v.img.classList.toggle('hidden', pano);
      if (pano) {
        const gl = v.gl; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        if (!S._keepView) { v.yaw = 0; v.pitch = 0; v.fov = 1.35; }
        v.draw();
        AP.$('#svHint', v.el).textContent = 'Ziehen zum Umschauen';
        // Schärfer nachladen, wenn das Handy es kann
        if (hd && !AP.map.lowEnd) loadImg(hd, true).then((big) => { if (S.cur === f && big.naturalWidth <= v.maxTex) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, big); v.draw(); } }).catch(() => {});
      } else {
        v.img.src = sd;
        AP.$('#svHint', v.el).textContent = hasNext || hasPrev ? 'Pfeile: weitergehen' : '';
      }
    } catch {
      // Ohne CORS: als normales Bild zeigen
      v.pano = false; v.canvas.classList.add('hidden'); v.img.classList.remove('hidden'); v.img.src = sd;
      AP.$('#svHint', v.el).textContent = '';
    }
    AP.$('#svLoad', v.el).classList.add('hidden');
    dirMarker();
    S._keepView = false;
  };

  async function step(rel) {
    const l = (S.cur?.links || []).find((x) => x.rel === rel);
    if (!l) return;
    AP.$('#svLoad', viewer.el).classList.remove('hidden');
    const f = await AP.fetchJSON(l.href, { ttl: 6e5, timeout: 12000 }).catch(() => null);
    if (!f) { AP.$('#svLoad', viewer.el).classList.add('hidden'); AP.toast('Nächstes Foto nicht erreichbar'); return; }
    S._keepView = true;
    S.open(f);
  }

  S.close = () => {
    if (!viewer) return;
    viewer.el.classList.add('hidden');
    document.body.classList.remove('sv-open');
    S.cur = null;
    if (marker) { marker.remove(); marker = null; }
  };

  // Ein Strassenbild aus einer Ortsansicht öffnen (id bekannt)
  S.openId = async (id) => {
    const d = await AP.fetchJSON(`${API}/search?ids=${encodeURIComponent(id)}`, { ttl: 6e5, timeout: 12000 }).catch(() => null);
    const f = d?.features?.[0];
    if (f) S.open(f); else AP.toast('Foto nicht erreichbar');
  };

  // ---------- Knopf: antippen = Modus, ziehen = direkt fallen lassen ----------
  function initBtn() {
    const b = AP.$('#btnStreet'); if (!b) return;
    b.innerHTML = MAN; b.title = 'Strassenbilder';
    let drag = null;
    b.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false, ghost: null }; b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 10) {
        drag.moved = true; drag.ghost = document.createElement('div'); drag.ghost.className = 'sv-ghost'; drag.ghost.innerHTML = MAN; document.body.appendChild(drag.ghost);
        if (!S.on) S.toggle(true);
      }
      if (drag.ghost) { drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px'; }
    });
    b.addEventListener('pointerup', (e) => {
      const d = drag; drag = null; if (!d) return;
      if (d.ghost) {
        d.ghost.remove();
        const r = AP.$('#map').getBoundingClientRect();
        if (!AP.map.noGL && e.clientX > r.left && e.clientY > r.top) { const p = AP.map.gl.unproject([e.clientX - r.left, e.clientY - r.top]); S.at([p.lng, p.lat]); }
      } else S.toggle();
    });
    b.addEventListener('pointercancel', () => { if (drag?.ghost) drag.ghost.remove(); drag = null; });
  }

  AP.on('map:ready', () => {
    addLayers();
    if (!AP.map.noGL) AP.map.gl.on('style.load', addLayers);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBtn); else initBtn();
})();
