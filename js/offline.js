/* AlpenPfad: Offline-Karten und -Touren
   Lädt für eine Tour (Korridor) oder einen Kartenausschnitt die Kartenkacheln, Höhenkacheln,
   die genaue Linie, das Höhenprofil und den letzten Wetter- und Lawinenstand in den Speicher 'ap2-offline'.
   Der Service Worker liefert Kacheln zuerst aus diesem Speicher. Er wird nie automatisch gelöscht. */
(() => {
  const O = (AP.offline = {});
  const CACHE = 'ap2-offline';
  const IDX = 'offIdx';
  const HOSTS = /^(wmts\d*\.geo\.admin\.ch|tiles\.mapterhorn\.com|vectortiles\d?\.geo\.admin\.ch|tiles\.opensnowmap\.org)$/;
  const MAX_TILES = 6000;
  const PAR = 6;
  let job = null;

  O.supported = () => typeof caches !== 'undefined' && window.isSecureContext && /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator && !AP.isApk;
  const packUrl = (id) => new URL(`__offline__/${id}.json`, location.href).href;
  const idx = () => AP.store.get(IDX, []);
  const setIdx = (l) => AP.store.set(IDX, l);
  const mb = (b) => (b / 1048576).toFixed(b > 104857600 ? 0 : 1).replace('.', ',') + ' MB';

  // ---------- Kachelrechnung ----------
  const tx = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const ty = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
  const inBounds = (b, x, y, z) => {
    if (!b) return true;
    const n = 2 ** z, lonL = (x / n) * 360 - 180, lonR = ((x + 1) / n) * 360 - 180;
    const latT = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI, latB = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
    return lonR >= b[0] && lonL <= b[2] && latT >= b[1] && latB <= b[3];
  };
  // Kacheln einer Zoomstufe entlang der Linie (Korridor mit Puffer in Metern)
  function corridor(coords, z, buf) {
    const out = new Set();
    const dLat = buf / 111320;
    for (let i = 0; i < coords.length; i++) {
      const a = coords[i], b = coords[i + 1] || a;
      const steps = Math.max(1, Math.ceil(AP.dist(a, b) / Math.max(60, buf / 2)));
      for (let s = 0; s <= steps; s++) {
        const lon = a[0] + ((b[0] - a[0]) * s) / steps, lat = a[1] + ((b[1] - a[1]) * s) / steps;
        const dLon = buf / (111320 * Math.cos((lat * Math.PI) / 180));
        const x0 = tx(lon - dLon, z), x1 = tx(lon + dLon, z), y0 = ty(lat + dLat, z), y1 = ty(lat - dLat, z);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.add(`${z}/${x}/${y}`);
      }
    }
    return out;
  }
  function box(bb, z) {
    const out = new Set();
    for (let x = tx(bb[0], z); x <= tx(bb[2], z); x++) for (let y = ty(bb[3], z); y <= ty(bb[1], z); y++) out.add(`${z}/${x}/${y}`);
    return out;
  }
  const bboxOf = (coords) => coords.reduce((b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])], [180, 90, -180, -90]);

  // Quellen, die gerade sichtbar sind (Grundkarte, Wanderwege, Relief, Gelände)
  function sources() {
    const gl = AP.map.gl;
    if (!gl?.getStyle) return [];
    const st = gl.getStyle();
    const used = new Set(st.layers.filter((l) => l.source && l.layout?.visibility !== 'none').map((l) => l.source));
    // Wanderwege der Saison immer mitnehmen, auch wenn sie bei offener Tour (Fokus) gerade ausgeblendet sind
    if (AP.map.overlays?.trails !== false) (AP.settings.season === 'winter' ? ['wtrails', 'snowshoe'] : ['trails']).forEach((id) => st.sources[id] && used.add(id));
    // Höhendaten immer mitnehmen: für 3D, Relief und Profil auch ohne Netz
    for (const [id, s] of Object.entries(st.sources)) if (s.type === 'raster-dem') used.add(id);
    if (st.terrain?.source) used.add(st.terrain.source);
    const out = [];
    for (const id of used) {
      const s = st.sources[id];
      if (!s?.tiles?.length || !['raster', 'raster-dem', 'vector'].includes(s.type)) continue;
      let host = '';
      try { host = new URL(s.tiles[0]).host; } catch { continue; }
      if (!HOSTS.test(host)) continue;
      // Kachelgrösse 256 braucht eine Stufe mehr als die Kartenzoomstufe, 512 (Gelände) die gleiche
      out.push({ id, tpl: s.tiles[0], min: s.minzoom ?? 0, max: s.maxzoom ?? 18, bounds: s.bounds, dem: s.type === 'raster-dem', vector: s.type === 'vector' });
    }
    return out;
  }
  function tileUrls(shape, zMin, zMax, opt = {}) {
    const urls = new Set();
    for (const s of sources()) {
      const top = Math.min(zMax, s.max, s.dem ? (opt.demMax || zMax - 2) : s.vector ? 14 : zMax);
      for (let z = Math.max(zMin, s.min); z <= top; z++) {
        const set = shape(z, s);
        for (const k of set) {
          const [zz, x, y] = k.split('/').map(Number);
          if (!inBounds(s.bounds, x, y, zz)) continue;
          urls.add(s.tpl.replace('{z}', zz).replace('{x}', x).replace('{y}', y));
        }
      }
    }
    return [...urls];
  }

  // Stil, Schriften und Symbole der Vektorkarte (sonst bleiben Namen und Symbole offline leer)
  function styleUrls() {
    const gl = AP.map.gl; const st = gl?.getStyle?.(); if (!st) return [];
    const out = new Set();
    try {
      if (st.sprite) { const sp = Array.isArray(st.sprite) ? st.sprite.map((x) => x.url) : [st.sprite]; sp.forEach((u) => { if (/^https?:/.test(u)) ['.json', '.png', '@2x.json', '@2x.png'].forEach((x) => out.add(u + x)); }); }
      if (st.glyphs && /^https?:/.test(st.glyphs)) {
        const stacks = new Set(); st.layers.forEach((l) => { const f = l.layout?.['text-font']; if (Array.isArray(f) && f.every((x) => typeof x === 'string')) stacks.add(f.join(',')); });
        stacks.forEach((fs) => ['0-255', '256-511', '8192-8447'].forEach((r) => out.add(st.glyphs.replace('{fontstack}', encodeURIComponent(fs)).replace('{range}', r))));
      }
      (AP.map.styleUrls?.() || []).forEach((u) => out.add(u));
    } catch {}
    return [...out].filter((u) => { try { return HOSTS.test(new URL(u).host); } catch { return false; } });
  }

  // ---------- Herunterladen ----------
  async function download(urls, onProg, signal) {
    const c = await caches.open(CACHE);
    let done = 0, bytes = 0, fail = 0, i = 0;
    const worker = async () => {
      while (i < urls.length) {
        if (signal.aborted) return;
        const u = urls[i++];
        try {
          const hit = await c.match(u, { ignoreVary: true });
          if (hit) { bytes += +(hit.headers.get('x-ap-bytes') || 0); }
          else {
            const r = await fetch(u, { cache: 'no-store', mode: 'cors', signal });
            if (r.ok) {
              const b = await r.blob();
              bytes += b.size;
              await c.put(u, new Response(b, { status: 200, headers: { 'content-type': r.headers.get('content-type') || '', 'x-ap-bytes': String(b.size) } }));
            } else if (r.status !== 404 && r.status !== 204) fail++;
          }
        } catch (e) { if (signal.aborted) return; fail++; }
        done++;
        onProg(done, urls.length, bytes, fail);
      }
    };
    await Promise.all(Array.from({ length: PAR }, worker));
    return { done, bytes, fail };
  }

  const progHtml = (title) => `<div class="card off-prog" role="status" aria-live="polite">
      <div class="row" style="gap:8px"><b class="grow">${AP.esc(title)}</b><button class="btn sm ghost" data-offcancel>Abbrechen</button></div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" style="margin:10px 0 6px"><i style="width:0%"></i></div>
      <div class="muted num" data-offtxt>Kacheln werden berechnet …</div></div>`;
  function showProg(el, n, total, bytes, fail) {
    const pct = total ? Math.round((n / total) * 100) : 0;
    const bar = AP.$('.progress', el), i = AP.$('.progress i', el), txt = AP.$('[data-offtxt]', el);
    if (bar) bar.setAttribute('aria-valuenow', pct);
    if (i) i.style.width = pct + '%';
    if (txt) txt.textContent = `${AP.fmtNum(n)} von ${AP.fmtNum(total)} Kacheln · ${mb(bytes)}${fail ? ` · ${fail} fehlgeschlagen` : ''}`;
  }

  async function persist() { try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {} }

  // Paket speichern (Liste der Kacheln + Tourdaten), Verzeichnis nachführen
  async function savePack(entry, pack) {
    const c = await caches.open(CACHE);
    await c.put(packUrl(entry.id), new Response(JSON.stringify(pack), { headers: { 'content-type': 'application/json' } }));
    setIdx([entry, ...idx().filter((e) => e.id !== entry.id)]);
    AP.emit('offline', entry);
  }
  async function readPack(id) {
    if (!O.supported()) return null;
    const r = await (await caches.open(CACHE)).match(packUrl(id));
    return r ? r.json() : null;
  }

  async function run(el, title, urls, extra) {
    if (job) { AP.toast('Es läuft schon ein Download.'); return null; }
    const ctl = new AbortController();
    job = ctl;
    el.innerHTML = progHtml(title);
    AP.$('[data-offcancel]', el).onclick = () => ctl.abort();
    persist();
    try {
      if (urls.length > MAX_TILES) throw Object.assign(new Error('zu gross'), { big: true });
      showProg(el, 0, urls.length, 0, 0);
      const [res, more] = await Promise.all([download(urls, (n, t, b, f) => showProg(el, n, t, b, f), ctl.signal), extra ? extra().catch(() => ({})) : {}]);
      if (ctl.signal.aborted) { el.innerHTML = `<div class="card muted">Abgebrochen. Bereits geladene Kacheln bleiben gespeichert, bis du sie unter «Meine» löschst.</div>`; return null; }
      return { ...res, more };
    } catch (e) {
      el.innerHTML = `<div class="notice warn">${AP.ic('alert')}<span>${e.big ? `Zu viele Kacheln (${AP.fmtNum(urls.length)}). Bitte einen kleineren Ausschnitt wählen.` : 'Offline speichern hat nicht geklappt. Bitte mit Internet nochmals versuchen.'}</span></div>`;
      return null;
    } finally { job = null; }
  }

  // ---------- Tour offline speichern ----------
  O.tourState = async (t) => idx().find((e) => e.kind === 'tour' && e.key === t?.key) || null;
  O.tourPack = async (key) => {
    const e = idx().find((x) => x.kind === 'tour' && x.key === key);
    if (!e) return null;
    return readPack(e.id);
  };
  O.saveTour = async (t, el) => {
    if (!el) return;
    if (!O.supported()) { el.innerHTML = `<div class="notice warn">${AP.ic('info')}<span>Offline speichern geht über die Online-Adresse (auch als App auf dem Home-Bildschirm) oder am PC über den lokalen Start, nicht in der Einzeldatei und nicht über das Heim-WLAN.</span></div>`; return; }
    if (!navigator.onLine) { AP.toast('Zum Speichern braucht es Internet.'); return; }
    const T = AP.tour;
    const coords = (T.cur?.t === t && T.cur.coords) || (await T.geometry(t).catch(() => t.g));
    if (!coords?.length) return;
    const bb = bboxOf(coords);
    const pad = 0.02;
    // Höhen (3D, Relief): ganzes Tal als Box bis Zoom 12. Karte: Korridor, ganz nah (Zoom 17) nur 150 m um die Linie.
    const vb = [bb[0] - 0.05, bb[1] - 0.04, bb[2] + 0.05, bb[3] + 0.04];
    const urls = tileUrls((z, s) => (s.dem ? box(z <= 12 ? vb : bb, z) : z <= 10 ? box([bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad], z) : corridor(coords, z, z >= 17 ? 150 : z >= 15 ? 250 : 400)), 8, 17, { demMax: 12 }).concat(styleUrls());
    // Wetter für den gewählten Tourentag, nicht immer für heute
    const date = AP.isoDate(AP.discover.date());
    const hp = AP.discover.highPoint(t);
    const extra = async () => {
      const [prof, wx, ava] = await Promise.all([
        (T.cur?.t === t && T.cur.prof) || T.profile(coords).catch(() => null),
        AP.weather.hourly(hp, t.max, date).catch(() => null),
        t.winter || /^(ww|sn|sx|sk)/.test(String(t.key)) ? AP.avalanche.along(t, { minEle: t.mn, maxEle: t.max, date }).catch(() => null) : null
      ]);
      return { prof, wx, ava };
    };
    const res = await run(el, `«${t.name}» offline speichern`, urls, extra);
    if (!res) return;
    const id = 'tour-' + String(t.key).replace(/[^\w-]/g, '_');
    const tc = JSON.parse(JSON.stringify({ ...t, g: t.g }));
    const entry = { id, kind: 'tour', key: t.key, name: t.name, at: Date.now(), tiles: urls.length, bytes: res.bytes, bbox: bb, fail: res.fail };
    await savePack(entry, { v: 1, t: tc, coords, prof: res.more.prof || null, wx: res.more.wx ? { ...res.more.wx, date, at: Date.now() } : null, ava: res.more.ava || null, urls, at: Date.now() });
    el.innerHTML = `<div class="notice ok">${AP.ic('check')}<span><b>Offline gespeichert:</b> ${AP.fmtNum(urls.length)} Kacheln, ${mb(res.bytes)}${res.fail ? ` (${res.fail} nicht erreichbar)` : ''}. Karte, Linie und Profil gehen jetzt auch ohne Netz. Wetter und Lawinen: Stand ${AP.fmtTime(new Date())} Uhr.</span></div>`;
    const b = AP.$('#tOff span'); if (b) b.textContent = 'Offline gespeichert';
    AP.toast('Tour offline gespeichert');
  };

  // ---------- Kartenausschnitt offline puffern ----------
  O.saveArea = () => {
    if (!O.supported()) return AP.toast('Offline speichern geht über die Online-Adresse oder am PC über den lokalen Start, nicht in der Einzeldatei.');
    const gl = AP.map.gl; if (!gl) return;
    const b = gl.getBounds(), bb = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const z0 = Math.max(7, Math.floor(gl.getZoom()));
    const count = (zMax) => tileUrls((z) => box(bb, z), z0, zMax);
    let zMax = Math.min(16, z0 + 4), urls = count(zMax);
    while (urls.length > MAX_TILES && zMax > z0 + 1) urls = count(--zMax);
    const names = { 16: 'sehr genau', 15: 'genau', 14: 'mittel', 13: 'grob' };
    AP.modal(`<div class="row" style="gap:8px"><h2 class="grow" style="margin:0">Kartenausschnitt offline puffern</h2><button class="icon-btn" data-close>${AP.ic('close')}</button></div>
      <p class="muted">Der sichtbare Ausschnitt wird mit allen sichtbaren Ebenen gespeichert, bis Detailstufe ${names[zMax] || 'grob'} (Zoom ${zMax - 1}).</p>
      <div class="grid2" style="margin:10px 0"><div><div class="muted">Kacheln</div><b class="num">${AP.fmtNum(urls.length)}</b></div><div><div class="muted">Grösse etwa</div><b class="num">${mb(urls.length * 22000)}</b></div></div>
      ${urls.length > MAX_TILES ? `<div class="notice warn">${AP.ic('alert')}<span>Zu gross. Bitte näher hineinzoomen.</span></div>` : ''}
      <div id="offAreaBox"></div>
      <button class="btn primary block" id="offAreaGo" ${urls.length > MAX_TILES ? 'disabled' : ''}>${AP.ic('down', 18)} Jetzt speichern</button>`, (c, close) => {
      AP.$('#offAreaGo', c).onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const res = await run(AP.$('#offAreaBox', c), 'Ausschnitt wird gespeichert', urls.concat(styleUrls()));
        if (!res) { if (btn.isConnected) btn.disabled = false; return; }
        const id = 'area-' + Date.now().toString(36);
        const ctr = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
        const near = (AP.data.sights || []).filter((s) => s.ll).reduce((a, s) => (!a || AP.dist(s.ll, ctr) < AP.dist(a.ll, ctr) ? s : a), null);
        const name = near && AP.dist(near.ll, ctr) < 15000 ? `Ausschnitt bei ${near.name}` : `Ausschnitt vom ${new Date().toLocaleDateString('de-CH')}`;
        await savePack({ id, kind: 'area', name, at: Date.now(), tiles: urls.length, bytes: res.bytes, bbox: bb, fail: res.fail }, { v: 1, urls, bbox: bb, at: Date.now() });
        AP.$('#offAreaBox', c).innerHTML = `<div class="notice ok">${AP.ic('check')}<span>Gespeichert: ${AP.fmtNum(urls.length)} Kacheln, ${mb(res.bytes)}. Übersicht unter «Meine».</span></div>`;
        AP.$('#offAreaGo', c).remove();
        AP.toast('Ausschnitt offline gespeichert');
        setTimeout(close, 2500);
      };
    });
  };

  // ---------- Löschen (Kacheln, die ein anderes Paket noch braucht, bleiben) ----------
  O.remove = async (id) => {
    const list = idx(), e = list.find((x) => x.id === id);
    if (!e) return;
    const c = await caches.open(CACHE);
    const pack = await readPack(id).catch(() => null);
    const keep = new Set();
    for (const o of list) if (o.id !== id) { const p = await readPack(o.id).catch(() => null); (p?.urls || []).forEach((u) => keep.add(u)); }
    for (const u of pack?.urls || []) if (!keep.has(u)) await c.delete(u, { ignoreVary: true });
    await c.delete(packUrl(id));
    setIdx(list.filter((x) => x.id !== id));
    AP.emit('offline', null);
  };

  // ---------- Übersicht unter «Meine» ----------
  O.listHtml = () => {
    const list = idx();
    const total = list.reduce((a, e) => a + (e.bytes || 0), 0);
    return `<h3>${AP.ic('down')} Offline gespeichert</h3>
      <div class="card" id="offList">
        ${list.length ? list.map((e) => `<div class="list-item">
            <div class="li-ic" style="background:#E8F1FB;color:#1D4ED8">${AP.ic(e.kind === 'tour' ? 'route' : 'map')}</div>
            <button class="grow linkish" data-offopen="${AP.esc(e.id)}" style="text-align:left"><b>${AP.esc(e.name)}</b><small>${new Date(e.at).toLocaleDateString('de-CH')} · ${AP.fmtNum(e.tiles)} Kacheln · ${mb(e.bytes || 0)}</small></button>
            <button class="icon-btn" data-offdel="${AP.esc(e.id)}" aria-label="${AP.esc(e.name)} offline löschen">${AP.ic('trash', 18)}</button></div>`).join('')
          + `<p class="muted" style="margin:8px 0 0">Zusammen ${mb(total)}. <span data-offquota></span></p>`
          : `<p class="muted" style="margin:0">Noch nichts gespeichert. Auf einer Tour «Offline» antippen oder unter Karte «Kartenausschnitt offline puffern». Dann gehen Karte, Linie und Profil auch ohne Netz.</p>`}
      </div>`;
  };
  O.bindList = (el, again) => {
    AP.$$('[data-offdel]', el).forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      await O.remove(b.dataset.offdel).catch(() => {});
      AP.toast('Offline-Daten gelöscht');
      again && again();
    }));
    AP.$$('[data-offopen]', el).forEach((b) => (b.onclick = () => {
      const e = idx().find((x) => x.id === b.dataset.offopen); if (!e) return;
      if (e.kind === 'tour') return AP.app.go('tour', { key: e.key });
      AP.app.go('map');
      AP.panel.set('peek');
      setTimeout(() => AP.map.gl?.fitBounds([[e.bbox[0], e.bbox[1]], [e.bbox[2], e.bbox[3]]], { padding: 30, duration: 900 }), 300);
    }));
    const q = AP.$('[data-offquota]', el);
    if (q && navigator.storage?.estimate) navigator.storage.estimate().then((s) => { if (s?.quota) q.textContent = `Speicher frei: etwa ${mb(Math.max(0, s.quota - (s.usage || 0)))}.`; }).catch(() => {});
  };
})();
