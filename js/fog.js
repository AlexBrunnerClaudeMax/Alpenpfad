/**
 * All in Alps – Nebel und Nebelmeer
 * Die Obergrenze des Nebels wird aus der Prognose geschätzt (tiefe Wolken, Sichtweite und
 * Luftfeuchte in verschiedenen Höhen über dem Mittelland). Jede Kartenkachel wird dann aus dem
 * echten Höhenmodell berechnet: alles unter der Obergrenze ist weiss, Gipfel ragen heraus.
 */
(function () {
  'use strict';
  const AP = (window.AP = window.AP || {});
  const F = (AP.fog = { on: false, hours: [], idx: 0, top: null, manual: null });
  const OM = 'https://api.open-meteo.com/v1/forecast';
  const MS_HUM = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-luftfeuchtigkeit-10min/ch.meteoschweiz.messwerte-luftfeuchtigkeit-10min_de.json';
  const MS_SUN = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-sonnenscheindauer-10min/ch.meteoschweiz.messwerte-sonnenscheindauer-10min_de.json';
  const PTS = [[46.95, 7.44, 'Bern'], [47.38, 8.54, 'Zürich'], [47.05, 8.31, 'Luzern'], [47.56, 8.9, 'Frauenfeld'], [46.82, 6.94, 'Payerne'], [47.21, 7.54, 'Solothurn']];
  const LEV = [950, 925, 900, 850, 800, 750, 700];
  const SRC = 'fog-src', LAYER = 'fog-layer';
  // 3.66: Nebel und Wolken lassen die Karte durchscheinen. Drei Stufen, für beide gemeinsam gemerkt.
  const SEE = [['Deckend', 0.95], ['Durchsichtig', 0.72], ['Sehr durchsichtig', 0.48]];
  AP.see = {
    get i() { const v = AP.store.get('see', 1); return SEE[v] ? v : 1; },
    get op() { return SEE[AP.see.i][1]; },
    next() { AP.store.set('see', (AP.see.i + 1) % SEE.length); AP.haptic?.(5); AP.emit('see'); AP.toast(SEE[AP.see.i][0], 1400); },
    btn: () => `<button type="button" class="lg-mini see" data-see aria-label="Durchsichtigkeit ändern, jetzt ${SEE[AP.see.i][0]}" title="Durchsichtigkeit"><i class="see-ic s${AP.see.i}"></i></button>`
  };
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-see]')) AP.see.next(); });
  AP.on('see', () => { const g = AP.map?.gl; if (F.on && g?.getLayer(LAYER)) g.setPaintProperty(LAYER, 'raster-opacity', AP.see.op); if (F.on) bar(); });

  // ---------- LIVE-Messung (MeteoSchweiz 10-Min-Stationen: Luftfeuchte + Sonne nach Höhe) ----------
  async function loadLiveFog() {
    const [humD, sunD] = await Promise.all([
      AP.fetchJSON(MS_HUM, { ttl: 5 * 60e3, timeout: 10000 }).catch(() => null),
      AP.fetchJSON(MS_SUN, { ttl: 5 * 60e3, timeout: 10000 }).catch(() => null)
    ]);
    if (!humD?.features?.length) return null;
    const sunByName = new Map();
    (sunD?.features || []).forEach((f) => {
      const n = f.properties?.station_name, v = parseFloat(f.properties?.value);
      if (n && Number.isFinite(v)) sunByName.set(n, v);
    });
    let ts = null;
    const st = [];
    for (const f of humD.features) {
      const p = f.properties || {};
      const rh = parseFloat(p.value), alt = parseFloat(p.altitude);
      let c = f.geometry?.coordinates;
      if (!Number.isFinite(rh) || !Number.isFinite(alt) || !c) continue;
      if (Math.abs(c[0]) > 1000) c = c[0] > 2e6 ? AP.fromLV95(c[0], c[1]) : AP.fromLV95(c[0] + 2e6, c[1] + 1e6);
      // Alpennordseite / Mittelland / Jura (ohne Tessin/Engadin)
      if (c[1] < 46.45 || c[0] > 9.75) continue;
      if (!ts && p.reference_ts) ts = Date.parse(p.reference_ts);
      const sun = sunByName.get(p.station_name);
      st.push({ name: p.station_name, alt, rh, sun });
    }
    const low = st.filter((x) => x.alt < 850);
    if (!low.length) return null;
    const hr = new Date().getHours();
    const isDay = hr >= 9 && hr <= 16;
    // Nachts ist die Luft am Boden oft auch ohne Nebel feucht: dann strenger messen
    const isFoggy = (x) => x.rh >= (isDay ? 92 : 96) && (!isDay || x.sun == null || x.sun <= 1);
    const none = { live: true, ts: ts || Date.now(), top: null };
    if (low.filter(isFoggy).length / low.length < (isDay ? 0.28 : 0.45)) return none;
    // 3.64: Obergrenze = Höhe, die «unten feucht» und «oben trocken» am besten trennt.
    // Vorher zählte die höchste feuchte Station; ein einzelner Gipfel in Wolken ergab dann «Nebel bis 2'500 m».
    const use = st.filter((x) => x.alt < 2600);
    let best = -1, tops = [];
    for (let T = 450; T <= 2300; T += 50) {
      const ok = use.filter((x) => isFoggy(x) === x.alt < T).length;
      if (ok > best) { best = ok; tops = [T]; } else if (ok === best) tops.push(T);
    }
    const est = tops.reduce((a, b) => a + b, 0) / tops.length;
    // darüber muss es mehrheitlich trocken sein, sonst sind es Wolken und kein Nebelmeer
    const above = use.filter((x) => x.alt > est && x.alt < est + 1500);
    if (above.length >= 3 && above.filter(isFoggy).length / above.length > 0.5) return none;
    return { live: true, ts: ts || Date.now(), top: Math.max(500, Math.round(est / 50) * 50) };
  }

  // ---------- Prognose: Nebel ja/nein und Obergrenze pro Stunde ----------
  async function loadEstimate() {
    const hourly = ['cloud_cover_low', 'visibility', 'relative_humidity_2m', ...LEV.flatMap((l) => [`relative_humidity_${l}hPa`, `geopotential_height_${l}hPa`])].join(',');
    const q = new URLSearchParams({ latitude: PTS.map((p) => p[0]).join(','), longitude: PTS.map((p) => p[1]).join(','), hourly, forecast_hours: 48, timezone: 'UTC' });
    const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 40 * 60e3, timeout: 20000 });
    const arr = Array.isArray(d) ? d : [d];
    const times = arr[0].hourly.time.map((t) => Date.parse(t + 'Z'));
    return times.map((t, i) => {
      const tops = [];
      let foggy = 0;
      arr.forEach((x) => {
        const h = x.hourly;
        const low = h.cloud_cover_low?.[i] ?? 0, vis = h.visibility?.[i] ?? 99999;
        const isFog = low >= 70 || vis < 1500;
        if (!isFog) return;
        foggy++;
        let top = null;
        for (const l of LEV) {
          const rh = h[`relative_humidity_${l}hPa`]?.[i], gh = h[`geopotential_height_${l}hPa`]?.[i];
          if (rh == null || gh == null) break;
          if (rh >= 90) top = gh; else break;
        }
        const ground = x.elevation || 450;
        tops.push(top != null ? top + 80 : ground + 350);
      });
      const frac = foggy / arr.length;
      tops.sort((a, b) => a - b);
      const top = tops.length ? Math.max(600, Math.min(2600, tops[Math.floor(tops.length / 2)])) : null;
      return { t, frac, top: frac >= 0.34 ? Math.round(top / 50) * 50 : null };
    });
  }
  F.at = async (ts) => {
    const hs = await loadEstimate().catch(() => null);
    if (!hs) return null;
    let best = hs[0];
    hs.forEach((h) => { if (Math.abs(h.t - ts) < Math.abs(best.t - ts)) best = h; });
    return best;
  };

  // ---------- Kacheln aus dem Höhenmodell ----------
  const tLon = (x, z) => (x / 2 ** z) * 360 - 180;
  const tLat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return (180 / Math.PI) * Math.atan(Math.sinh(n)); };
  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Sanfter, weicher Auslauf an allen 4 Landesrändern & am Alpenhauptkamm (nie harte Rechteck-Kanten!)
  const regionW = (lat, lon) => {
    const west = smooth(5.82, 6.28, lon);
    const east = smooth(10.58, 10.05, lon);
    const north = smooth(47.88, 47.46, lat);
    const crest = 46.18 + smooth(7.2, 9.8, lon) * 0.42;
    const south = smooth(crest - 0.24, crest + 0.22, lat);
    return west * east * north * south;
  };
  const noise = (wx, wy) => 0.5 + 0.25 * Math.sin(wx * 0.00071 + wy * 0.00043) * Math.cos(wy * 0.00057 - wx * 0.00019) + 0.12 * Math.sin(wx * 0.0021 - wy * 0.0016 + 1.3);
  let scratch = null;
  async function dem(z, x, y, signal) {
    const r = await fetch(`https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`, { signal, mode: 'cors' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const bmp = await createImageBitmap(await r.blob());
    scratch = scratch || document.createElement('canvas');
    scratch.width = bmp.width; scratch.height = bmp.height;
    const cx = scratch.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0);
    return { d: cx.getImageData(0, 0, bmp.width, bmp.height).data, w: bmp.width };
  }
  async function renderTile(z, x, y, top, signal, light = false) {
    const S = AP.map?.mobile ? 128 : 192, out = document.createElement('canvas');
    out.width = out.height = S;
    const ctx = out.getContext('2d'), img = ctx.createImageData(S, S);
    const zz = Math.min(z, 12), k = 2 ** (z - zz), bx = Math.floor(x / k), by = Math.floor(y / k);
    const { d, w } = await dem(zz, bx, by, signal);
    const sub = w / k, ox0 = (x - bx * k) * sub, oy0 = (y - by * k) * sub;
    const R = 6378137, size = (2 * Math.PI * R) / 2 ** z;
    for (let py = 0; py < S; py++) {
      const lat = tLat(y + py / S, z);
      for (let px = 0; px < S; px++) {
        const lon = tLon(x + px / S, z);
        const rw = regionW(lat, lon);
        if (rw <= 0) continue;
        const sx = Math.min(w - 1, Math.floor(ox0 + (px / S) * sub)), sy = Math.min(w - 1, Math.floor(oy0 + (py / S) * sub));
        const p = (sy * w + sx) * 4;
        const e = d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768;
        const wx = (x + px / S) * size, wy = (y + py / S) * size;
        const n = 0.5 + (noise(wx, wy) - 0.5) * smooth(600, 120, size / S);
        const edge = top + (n - 0.5) * 90;
        const a = smooth(edge + 35, edge - 130, e) * rw;
        if (a <= 0.01) continue;
        const o = (py * S + px) * 4, depth = Math.min(1, Math.max(0, (edge - e) / 320));
        const thick = depth > 0.45 ? 255 : Math.round(165 + depth * 200);
        if (light) {
          const r0 = 154 - depth * 36 + (n - 0.5) * 10;
          img.data[o] = r0; img.data[o + 1] = r0 + 16; img.data[o + 2] = r0 + 38; img.data[o + 3] = Math.min(255, Math.round(a * thick * 0.92));
        } else {
          const c = 248 - depth * 18 + (n - 0.5) * 10;
          img.data[o] = c; img.data[o + 1] = c + 2; img.data[o + 2] = c + 5; img.data[o + 3] = Math.min(255, Math.round(a * thick));
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
    return blob.arrayBuffer();
  }
  F.dem = dem; F.tLat = tLat; F.tLon = tLon; F.smooth = smooth;
  // Hintergrund-Rechner (Web Worker): hält die Karte flüssig; ohne Worker-Unterstützung wie bisher
  const TW = (AP.tw = { ok: typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' });
  if (TW.ok) {
    let w = null, seq = 0; const wait = new Map();
    TW.get = () => { if (!w) { w = new Worker(window.__AP_TW ? URL.createObjectURL(new Blob([window.__AP_TW], { type: 'text/javascript' })) : 'js/tilework.js'); w.onmessage = (e) => { const p = wait.get(e.data.id); if (!p) return; wait.delete(e.data.id); e.data.buf ? p.res(e.data.buf) : p.rej(new Error(e.data.err)); }; w.onerror = () => { TW.ok = false; }; } return w; };
    TW.run = (msg, signal) => new Promise((res, rej) => { const id = ++seq; wait.set(id, { res, rej }); TW.get().postMessage({ ...msg, id }); signal?.addEventListener('abort', () => { if (wait.delete(id)) rej(new DOMException('abort', 'AbortError')); }); });
  }
  let registered = false;
  function register() {
    if (registered || !window.maplibregl?.addProtocol) return;
    registered = true;
    maplibregl.addProtocol('apfog', async (params, ctl) => {
      const m = /apfog:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)(?:\/(\d+))?/.exec(params.url);
      const S = AP.map?.mobile ? 128 : 192, light = m[5] === '1';
      // Höhenkachel kurz nicht da: bis zu 3 Versuche, damit keine Löcher im Nebel bleiben
      for (let a = 0; ; a++) {
        try {
          const data = AP.tw.ok ? await AP.tw.run({ kind: 'fog', z: +m[1], x: +m[2], y: +m[3], top: +m[4], S, light }, ctl?.signal) : await renderTile(+m[1], +m[2], +m[3], +m[4], ctl?.signal, light);
          return { data };
        } catch (e) {
          if (a >= 2 || ctl?.signal?.aborted || e?.name === 'AbortError') throw e;
          await new Promise((r) => setTimeout(r, 700 * (a + 1)));
        }
      }
    });
  }

  // ---------- Ebene und Leiste ----------
  const curTop = () => F.manual ?? (F.idx === 0 && F.live ? (F.live.top ?? F.hours[0]?.top) : F.hours[F.idx]?.top);
  F.curTop = curTop;
  F.nudge = (dz) => { F.manual = Math.max(400, Math.min(3000, (curTop() || 900) + dz)); if (F.on) { bar(); setLayer(); } AP.emit('fog'); };
  F.resetManual = () => { F.manual = null; if (F.on) { bar(); setLayer(); } AP.emit('fog'); };
  function setLayer() {
    const map = AP.map.gl;
    if (!map || !map.isStyleLoaded?.() && !map.getStyle()) return;
    const top = curTop();
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(SRC)) map.removeSource(SRC);
    if (!F.on || !top) return;
    register();
    const light = AP.map?.base !== 'photo' ? 1 : 0;
    map.addSource(SRC, { type: 'raster', tiles: [`apfog://{z}/{x}/{y}/${top}/${light}`], tileSize: 256, minzoom: 6, maxzoom: AP.map.mobile ? 11 : 12, bounds: [5.8, 45.75, 10.6, 47.9] });
    // Über Zoom 11/12 werden die Nebelkacheln weich vergrössert statt neu gerechnet -> keine Kachelkanten und Lücken beim Reinzoomen
    map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-opacity': AP.see.op, 'raster-opacity-transition': { duration: 250 }, 'raster-fade-duration': 150, 'raster-resampling': 'linear' } }, AP.map.underLabels());
  }
  AP.on('map:style', () => { if (F.on) setLayer(); });

  function fogStop() { clearInterval(F.timer); F.timer = null; const b = AP.$('#fPlay'); if (b) b.innerHTML = AP.ic('play', 18); }
  F.stop = fogStop;
  function bar() {
    const el = AP.$('#fogBar');
    const isLive = F.idx === 0 && !F.manual && !!F.live;
    const h = F.hours[F.idx], top = curTop();
    const d = isLive ? new Date(F.live.ts) : h ? new Date(h.t) : new Date();
    const today = new Date().toDateString() === d.toDateString();
    const label = top ? `Nebel bis ca. ${Number(top).toLocaleString('de-CH')} m` : (isLive ? 'Kein Nebelmeer gemessen' : 'Kein Nebelmeer erwartet');
    const timeTag = isLive
      ? `<span class="live" style="font-size:11.5px"><i></i> Live ${AP.fmtTime(d)}</span>`
      : `<span class="rt num">${today ? 'Heute' : AP.fmtDay(d)} ${AP.fmtTime(d)}</span>`;
    el.innerHTML = `
      <div class="lg-bar-row">
        <button class="lg-orb primary" id="fPlay" aria-label="${F.timer ? 'Pause' : 'Abspielen'}">${AP.ic(F.timer ? 'pause' : 'play', 18)}</button>
        <div class="grow" style="min-width:0">
          <div class="row" style="justify-content:space-between;align-items:center;gap:6px">${timeTag}<span class="fog-badge">${label}${F.manual ? ' · Hand' : ''}</span></div>
          <input type="range" class="lg-range" id="fSlider" aria-label="Zeitpunkt der Nebelprognose" min="0" max="${Math.max(0, F.hours.length - 1)}" value="${F.idx}">
          <div class="row" style="gap:6px;margin-top:5px;align-items:center">
            <span class="muted fog-lbl" style="font-size:11px;font-weight:700">Obergrenze</span>
            <button type="button" class="lg-mini" id="fDown">−100 m</button>
            <button type="button" class="lg-mini" id="fUp">+100 m</button>
            ${F.manual || F.idx > 0 ? '<button type="button" class="lg-mini on" id="fAuto">Live</button>' : ''}
            <span class="grow"></span>${AP.see.btn()}
          </div>
        </div>
        <button class="lg-orb" id="fClose" aria-label="Schliessen">${AP.ic('close', 17)}</button>
      </div>`;
    AP.$('#fPlay').onclick = () => {
      if (F.timer) { fogStop(); return; }
      if (!F.hours.length) return;
      F.manual = null;
      AP.$('#fPlay').innerHTML = AP.ic('pause', 18);
      F.timer = setInterval(() => {
        if (!F.on || !F.hours.length) return fogStop();
        F.idx = (F.idx + 1) % F.hours.length;
        bar();
        setLayer();
      }, 650);
    };
    AP.$('#fSlider').oninput = (e) => { fogStop(); F.idx = +e.target.value; F.manual = null; bar(); clearTimeout(F.tm); F.tm = setTimeout(() => { setLayer(); AP.emit('fog'); }, 180); };
    const nudge = (dz) => { fogStop(); F.nudge(dz); };
    AP.$('#fDown').onclick = () => nudge(-100);
    AP.$('#fUp').onclick = () => nudge(100);
    if (AP.$('#fAuto')) AP.$('#fAuto').onclick = () => { fogStop(); F.idx = 0; F.resetManual(); };
    AP.$('#fClose').onclick = () => F.toggle(false);
  }

  let livePoll = null;
  F.toggle = async (on) => {
    F.on = on;
    if (on) F.manual = null;
    fogStop();
    clearInterval(livePoll); livePoll = null;
    const el = AP.$('#fogBar');
    if (!on) { el.classList.add('hidden'); setLayer(); AP.emit('fog'); return; }
    if (AP.radar?.on) AP.radar.toggle(false);
    if (AP.clouds?.on) AP.clouds.toggle(false);
    AP.emit('fog');
    el.classList.remove('hidden');
    el.innerHTML = '<span class="muted">Nebeldaten von MeteoSchweiz werden geladen …</span>';
    const [live, hs] = await Promise.all([loadLiveFog().catch(() => null), loadEstimate().catch(() => null)]);
    if (!F.on) return;
    F.live = live;
    const now = Date.now();
    F.hours = (hs || []).filter((h) => h.t > now - 3600e3);
    F.idx = 0;
    // Alle 10 Minuten live nachmessen (wie Schnee live!)
    livePoll = setInterval(async () => {
      if (!F.on) return;
      const fresh = await loadLiveFog().catch(() => null);
      if (fresh && F.on) { F.live = fresh; if (F.idx === 0 && !F.manual) { bar(); setLayer(); } }
    }, 10 * 60e3);
    if (!F.hours.length) { F.hours = [{ t: now, top: null }]; F.manual = 1000; AP.toast('Nebelprognose nicht erreichbar. Obergrenze von Hand einstellen.'); }
    bar(); setLayer(); AP.emit('fog');
  };
})();
