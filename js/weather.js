/* Wetter (MeteoSchweiz-Modell über Open-Meteo), Regenradar + 48-h-Prognose */
(function () {
  'use strict';
  const AP = window.AP;
  const W = (AP.weather = {});
  const OM = 'https://api.open-meteo.com/v1/forecast';

  // Tageswetter für viele Punkte in einer Anfrage
  W.daily = async (points, date) => {
    if (!points.length) return [];
    const q = new URLSearchParams({
      latitude: points.map((p) => p.ll[1].toFixed(3)).join(','),
      longitude: points.map((p) => p.ll[0].toFixed(3)).join(','),
      elevation: points.map((p) => (Number.isFinite(p.ele) ? Math.round(p.ele) : 'nan')).join(','),
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_gusts_10m_max',
      timezone: 'Europe/Zurich',
      start_date: date,
      end_date: date
    });
    const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 30 * 60e3 });
    const arr = Array.isArray(d) ? d : [d];
    return arr.map((x) => {
      const dd = x.daily || {};
      return {
        code: dd.weather_code?.[0],
        tmax: dd.temperature_2m_max?.[0],
        tmin: dd.temperature_2m_min?.[0],
        pp: dd.precipitation_probability_max?.[0],
        gust: dd.wind_gusts_10m_max?.[0]
      };
    });
  };

  // Stündlich für einen Punkt (Tour: höchster Punkt)
  W.hourly = async (ll, ele, date) => {
    const q = new URLSearchParams({
      latitude: ll[1].toFixed(3), longitude: ll[0].toFixed(3),
      hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,freezing_level_height,cape,snowfall',
      daily: 'sunrise,sunset,weather_code,uv_index_max',
      timezone: 'Europe/Zurich', start_date: date, end_date: date
    });
    const within5 = (new Date(date) - new Date(AP.isoDate(new Date()))) / 864e5 <= 4;
    if (within5) q.set('models', 'meteoswiss_icon_seamless');
    if (Number.isFinite(ele)) q.set('elevation', Math.round(ele));
    let d;
    try { d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 30 * 60e3 }); if (d.hourly?.temperature_2m?.[12] == null) throw 0; }
    catch { q.delete('models'); d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 30 * 60e3 }); }
    const h = d.hourly || {};
    const hours = (h.time || []).map((t, i) => ({ _d: t.slice(0, 10),
      t, hr: +t.slice(11, 13),
      temp: h.temperature_2m?.[i], feel: h.apparent_temperature?.[i],
      pp: h.precipitation_probability?.[i], prec: h.precipitation?.[i],
      code: h.weather_code?.[i], wind: h.wind_speed_10m?.[i], gust: h.wind_gusts_10m?.[i],
      fl: h.freezing_level_height?.[i], cape: h.cape?.[i], snow: h.snowfall?.[i]
    }));
    const sameDay = hours.filter((x) => x._d === date);
    return { hours: sameDay.length ? sameDay : hours, sunrise: d.daily?.sunrise?.[0], sunset: d.daily?.sunset?.[0], uv: d.daily?.uv_index_max?.[0] };
  };

  // Gewitterrisiko aus Wettercode (95–99 = Gewitter) und CAPE (Energie für aufsteigende Luft, J/kg)
  W.thunder = (hours) => {
    const code = hours.some((h) => h.code >= 95);
    const cape = Math.max(0, ...hours.map((h) => h.cape || 0));
    const lvl = code || cape >= 1500 ? 3 : cape >= 800 ? 2 : cape >= 300 ? 1 : 0;
    return { lvl, cape: Math.round(cape), code, text: ['gering', 'leicht erhöht', 'erhöht', 'hoch'][lvl] };
  };
  // Einschätzung für das Zeitfenster der Wanderung
  W.verdict = (hours, fromHr, toHr) => {
    const win = hours.filter((h) => h.hr >= fromHr && h.hr <= toHr);
    if (!win.length) return null;
    const max = (k) => Math.max(...win.map((h) => h[k] ?? 0));
    const thunder = win.some((h) => h.code >= 95) || max('cape') > 800;
    const pp = max('pp'), gust = max('gust'), rain = win.reduce((a, h) => a + (h.prec || 0), 0);
    const reasons = [];
    let level = 'g';
    if (thunder) { level = 'r'; reasons.push('Gewitter möglich'); }
    if (gust >= 70) { level = 'r'; reasons.push(`Sturmböen bis ${Math.round(gust)} km/h`); }
    else if (gust >= 50) { if (level === 'g') level = 'y'; reasons.push(`Böen bis ${Math.round(gust)} km/h`); }
    if (pp >= 70 && rain >= 3) { level = level === 'r' ? 'r' : 'y'; reasons.push(`Regen wahrscheinlich (${Math.round(rain)} mm)`); }
    else if (pp >= 40) { if (level === 'g') level = 'y'; reasons.push(`Schauer möglich (${Math.round(pp)} %)`); }
    if (!reasons.length) reasons.push('kein Gewitter, wenig Wind und Regen in deiner Zeit');
    return { level, reasons, tmin: Math.min(...win.map((h) => h.temp)), tmax: Math.max(...win.map((h) => h.temp)), fl: Math.min(...win.map((h) => h.fl ?? 9999)) };
  };

  // ---------- MeteoSchweiz-Modell ----------
  // Open-Meteo liefert das MeteoSchweiz-Modell ICON-CH1/CH2 (1–2 km) bis 5 Tage, danach das beste globale Modell.
  W.forecast = async (ll, ele) => {
    const base = {
      latitude: ll[1].toFixed(3), longitude: ll[0].toFixed(3), timezone: 'Europe/Zurich',
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,is_day,snow_depth',
      hourly: 'temperature_2m,apparent_temperature,precipitation,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height,snowfall,sunshine_duration,is_day,cloud_cover,cloud_cover_low,visibility,cape,wind_speed_700hPa,wind_direction_700hPa',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset,sunshine_duration,snowfall_sum,uv_index_max',
      forecast_days: 16
    };
    if (Number.isFinite(ele)) base.elevation = Math.round(ele);
    const q = new URLSearchParams(base);
    const qs = new URLSearchParams({ ...base, models: 'meteoswiss_icon_seamless', forecast_days: 5 });
    const [g, ch] = await Promise.all([
      AP.fetchJSON(`${OM}?${q}`, { ttl: 20 * 60e3 }),
      AP.fetchJSON(`${OM}?${qs}`, { ttl: 20 * 60e3 }).catch(() => null)
    ]);
    // MeteoSchweiz-Werte bevorzugen, wo vorhanden
    const merge = (sec) => {
      const a = g[sec] || {}, b = ch?.[sec] || {};
      const out = { time: a.time || [] };
      for (const k of Object.keys(a)) {
        if (k === 'time') continue;
        out[k] = a[k].map((v, i) => { const bi = b.time ? b.time.indexOf(a.time[i]) : -1; const bv = bi >= 0 ? b[k]?.[bi] : null; return bv ?? v; });
      }
      return out;
    };
    const h = merge('hourly'), d = merge('daily');
    const cur = ch?.current?.temperature_2m != null ? { ...g.current, ...Object.fromEntries(Object.entries(ch.current).filter(([, v]) => v != null)) } : g.current;
    return {
      model: ch ? 'MeteoSchweiz ICON-CH (1–2 km), ab Tag 6 globales Modell' : 'Open-Meteo (bestes verfügbares Modell)',
      cur,
      hours: h.time.map((t, i) => ({ t, hr: +t.slice(11, 13), day: t.slice(0, 10), temp: h.temperature_2m[i], prec: h.precipitation[i], pp: h.precipitation_probability[i], code: h.weather_code[i], wind: h.wind_speed_10m[i], gust: h.wind_gusts_10m[i], fl: h.freezing_level_height[i], snow: h.snowfall[i], sun: h.sunshine_duration?.[i], day1: h.is_day?.[i], feel: h.apparent_temperature?.[i], wdir: h.wind_direction_10m?.[i], cc: h.cloud_cover?.[i], ccl: h.cloud_cover_low?.[i], vis: h.visibility?.[i], cape: h.cape?.[i], w700: h.wind_speed_700hPa?.[i], d700: h.wind_direction_700hPa?.[i] })),
      days: d.time.map((t, i) => ({ date: t, code: d.weather_code[i], tmax: d.temperature_2m_max[i], tmin: d.temperature_2m_min[i], prec: d.precipitation_sum[i], pp: d.precipitation_probability_max[i], gust: d.wind_gusts_10m_max[i], sunrise: d.sunrise[i], sunset: d.sunset[i], sun: d.sunshine_duration?.[i], snow: d.snowfall_sum?.[i], uv: d.uv_index_max?.[i] }))
    };
  };


  // ---------- Regen bei einem Ort: nächste 4 Stunden (15 Minuten) und 24 Stunden ----------
  W.nowcast = async (ll) => {
    const q = new URLSearchParams({ latitude: ll[1].toFixed(3), longitude: ll[0].toFixed(3), minutely_15: 'precipitation,snowfall', forecast_minutely_15: 20, hourly: 'precipitation,precipitation_probability,snowfall', forecast_hours: 30, timezone: 'UTC' });
    const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 10 * 60e3, timeout: 14000 });
    const now = Date.now();
    const m = d.minutely_15 || {}, h = d.hourly || {};
    const q15 = (m.time || []).map((t, i) => ({ t: Date.parse(t + 'Z'), rate: (m.precipitation?.[i] ?? NaN) * 4, snow: (m.snowfall?.[i] || 0) > 0 })).filter((x) => Number.isFinite(x.rate) && x.t > now - 15 * 60e3).slice(0, 16);
    const hrs = (h.time || []).map((t, i) => ({ t: Date.parse(t + 'Z'), p: h.precipitation?.[i] || 0, pp: h.precipitation_probability?.[i], snow: (h.snowfall?.[i] || 0) > 0 })).filter((x) => x.t > now - 60 * 60e3).slice(0, 24);
    return { q15, hrs, at: now };
  };
  const word = (r) => (r < 1 ? 'leichter' : r < 4 ? 'mässiger' : 'starker');
  W.nowcastText = (nc) => {
    const S = nc.q15.length >= 8 ? nc.q15 : nc.hrs.slice(0, 5).map((x) => ({ t: x.t, rate: x.p, snow: x.snow }));
    if (!S.length) return { icon: 'cloud', head: 'Keine Daten', sub: '' };
    const wet = (x) => x.rate >= 0.15;
    const kind = (x) => (x.snow ? 'Schnee' : 'Regen');
    const peak = (arr) => arr.reduce((a, x) => Math.max(a, x.rate), 0);
    if (wet(S[0])) {
      const end = S.findIndex((x) => !wet(x));
      const now = S.slice(0, end < 0 ? S.length : end);
      return { wet: true, icon: 'drop', head: `Jetzt ${word(peak(now))} ${kind(S[0])}`, sub: end < 0 ? 'Hält mindestens die nächsten 4 Stunden an.' : `Voraussichtlich trocken ab ${AP.fmtTime(S[end].t)}.` };
    }
    const st = S.findIndex(wet);
    if (st >= 0) {
      const rest = S.slice(st), end = rest.findIndex((x) => !wet(x));
      const mins = Math.max(5, Math.round((S[st].t - Date.now()) / 60e3 / 5) * 5);
      return { wet: true, soon: true, icon: 'drop', head: `${kind(S[st])} in ca. ${mins < 60 ? mins + ' Min.' : Math.round(mins / 6) / 10 + ' h'}`, sub: `Ab ${AP.fmtTime(S[st].t)} ${word(peak(rest))} ${kind(S[st])}${end > 0 ? `, bis etwa ${AP.fmtTime(rest[end].t)}` : ''}.` };
    }
    const later = nc.hrs.find((x) => x.t > S[S.length - 1].t && x.p >= 0.3);
    return { icon: 'sun', head: 'Die nächsten 4 Stunden trocken', sub: later ? `Später ${later.snow ? 'Schnee' : 'Regen'} ab etwa ${AP.fmtTime(later.t)}.` : 'Auch danach bis morgen kein nennenswerter Regen.' };
  };
  W.nowcastHtml = (nc) => {
    const s = W.nowcastText(nc);
    const bars = (arr, key, max, lab) => arr.every((x) => !(x[key] >= 0.05)) ? `<div class="nc-none">${AP.ic('sun', 16)} Kein Regen und kein Schnee erwartet</div>` : `<div class="nc-bars">${arr.map((x, i) => { const v = x[key]; const hgt = v >= 0.05 ? Math.max(8, Math.min(100, (Math.sqrt(v) / Math.sqrt(max)) * 100)) : 2; return `<i class="${x.snow ? 'sn' : ''} ${v >= 4 ? 'st' : ''}" style="height:${hgt}%" title="${AP.fmtTime(x.t)}: ${v.toFixed(1)} mm/h"></i>`; }).join('')}</div><div class="nc-ax">${lab}</div>`;
    const q = nc.q15.length >= 8 ? nc.q15 : null;
    const ax15 = q ? [0, 4, 8, 12].map((i) => `<span>${q[i] ? AP.fmtTime(q[i].t) : ''}</span>`).join('') : '';
    const axH = [0, 6, 12, 18].map((i) => `<span>${nc.hrs[i] ? String(new Date(nc.hrs[i].t).getHours()).padStart(2, '0') + ' Uhr' : ''}</span>`).join('');
    return `<div class="nc-head ${s.wet ? 'wet' : 'dry'}">${AP.ic(s.icon, 26)}<div class="grow"><b>${AP.esc(s.head)}</b><small>${AP.esc(s.sub)}</small></div></div>
      ${q ? `<div class="nc-t">Nächste 4 Stunden</div>${bars(q, 'rate', 6, ax15)}` : ''}
      <div class="nc-t">Nächste 24 Stunden</div>${bars(nc.hrs.map((x) => ({ ...x, rate: x.p })), 'rate', 6, axH)}`;
  };

  // ---------- Regen: Radar (letzte 2 Stunden) + Prognose (48 h) ----------
  const R = (AP.radar = { on: false, frames: [], idx: 0, timer: null });
  // Feineres Raster (ca. 9 x 9 km) als vorher (15 km); Abfrage in Teilen, damit die Adresse kurz bleibt
  // Grobraster 7 x 5 = 35 Punkte in einer einzigen Anfrage (vorher 41 x 26 = 1066 Punkte in 6 Anfragen -> HTTP 429).
  // Dazwischen wird weich (bilinear) interpoliert. 15 Minuten im Speicher und in der Sitzung gemerkt.
  const GRID = { w: 5.8, e: 10.6, s: 45.75, n: 47.85, dx: 0.8, dy: 0.525 };
  const IMG_ID = 'fc-img';
  let gridCache = null;

  async function loadGrid() {
    if (gridCache && Date.now() - gridCache.t < 15 * 60e3) return gridCache;
    if (gridLoading) return gridLoading;
    gridLoading = loadGrid2().finally(() => { gridLoading = null; });
    return gridLoading;
  }
  let gridLoading = null;
  async function loadGrid2() {
    const lats = [], lons = [];
    const nx = Math.round((GRID.e - GRID.w) / GRID.dx) + 1, ny = Math.round((GRID.n - GRID.s) / GRID.dy) + 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { lats.push((GRID.n - j * GRID.dy).toFixed(2)); lons.push((GRID.w + i * GRID.dx).toFixed(2)); }
    const CH = 180, parts = [];
    for (let k = 0; k < lats.length; k += CH) parts.push([lats.slice(k, k + CH), lons.slice(k, k + CH)]);
    const params = (la, lo, model) => new URLSearchParams({ latitude: la.join(','), longitude: lo.join(','), hourly: 'precipitation,snowfall', forecast_hours: 48, timezone: 'UTC', ...(model ? { models: model } : {}) });
    const one = async ([la, lo]) => {
      let d;
      try { d = await AP.fetchJSON(`${OM}?${params(la, lo, 'meteoswiss_icon_seamless')}`, { timeout: 25000, ttl: 15 * 60e3 }); }
      catch (e) { if (e?.status === 429) throw e; d = await AP.fetchJSON(`${OM}?${params(la, lo, '')}`, { timeout: 25000, ttl: 15 * 60e3 }); }
      return Array.isArray(d) ? d : [d];
    };
    const arr = (await Promise.all(parts.map(one))).flat();
    const times = arr[0].hourly.time.map((t) => Date.parse(t + 'Z'));
    gridCache = { t: Date.now(), nx, ny, times, p: arr.map((x) => x.hourly.precipitation), s: arr.map((x) => x.hourly.snowfall) };
    return gridCache;
  }
  // Farbskala wie Radar (mm/h)
  const STOPS = [[0.1, [155, 225, 255, 0]], [0.2, [155, 225, 255, 150]], [0.6, [47, 155, 255, 185]], [1.5, [31, 91, 214, 205]], [4, [246, 215, 67, 215]], [8, [240, 138, 36, 225]], [16, [214, 32, 32, 235]]];
  const SNOW = [[0.1, [235, 225, 255, 0]], [0.2, [225, 210, 255, 160]], [1, [190, 160, 250, 200]], [3, [150, 100, 235, 220]]];
  function ramp(v, stops) {
    if (v < stops[0][0]) return null;
    for (let i = 1; i < stops.length; i++) if (v < stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i]; const f = (v - a) / (b - a); return ca.map((c, k) => c + (cb[k] - c) * f); }
    return stops[stops.length - 1][1];
  }
  function renderGrid(g, ti) {
    const W2 = AP.map?.mobile ? 320 : 420, H2 = Math.round(W2 * 0.64);
    const t0 = Math.floor(ti), t1 = Math.min(g.times.length - 1, t0 + 1), tf = ti - t0;
    const c = document.createElement('canvas'); c.width = W2; c.height = H2;
    const x = c.getContext('2d'), img = x.createImageData(W2, H2);
    const val = (arr, i, j) => { const a = arr[Math.min(g.ny - 1, j) * g.nx + Math.min(g.nx - 1, i)]; return a ? (a[t0] || 0) * (1 - tf) + (a[t1] || 0) * tf : 0; };
    for (let py = 0; py < H2; py++) {
      const fy = (py / (H2 - 1)) * (g.ny - 1), j = Math.floor(fy), ty = fy - j;
      for (let px = 0; px < W2; px++) {
        const fx = (px / (W2 - 1)) * (g.nx - 1), i = Math.floor(fx), tx = fx - i;
        const bil = (arr) => val(arr, i, j) * (1 - tx) * (1 - ty) + val(arr, i + 1, j) * tx * (1 - ty) + val(arr, i, j + 1) * (1 - tx) * ty + val(arr, i + 1, j + 1) * tx * ty;
        const p = bil(g.p), sn = bil(g.s);
        const col = sn > 0.05 && sn / 0.7 >= p * 0.5 ? ramp(p, SNOW) : ramp(p, STOPS);
        if (!col) continue;
        const o = (py * W2 + px) * 4;
        img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = col[3];
      }
    }
    x.putImageData(img, 0, 0);
    return c.toDataURL();
  }
  const fcCoords = () => [[GRID.w, GRID.n], [GRID.e, GRID.n], [GRID.e, GRID.s], [GRID.w, GRID.s]];

  function addFrameLayers() {
    const map = AP.map.gl;
    R.frames.forEach((f) => {
      if (f.future || map.getSource(f.id)) return;
      map.addSource(f.id, { type: 'raster', tiles: [f.url], tileSize: 256, maxzoom: 7 });
      map.addLayer({ id: f.id, type: 'raster', source: f.id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 200 }, 'raster-fade-duration': 0 } }, 'tours-casing');
    });
    if (!map.getSource(IMG_ID)) {
      map.addSource(IMG_ID, { type: 'image', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', coordinates: fcCoords() });
      map.addLayer({ id: IMG_ID, type: 'raster', source: IMG_ID, paint: { 'raster-opacity': 0, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, 'tours-casing');
    }
  }
  // Live: gemessener Regen der MeteoSchweiz-Stationen (10 Minuten)
  const OBS = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-niederschlag-10min/ch.meteoschweiz.messwerte-niederschlag-10min_de.json';
  async function loadObs() {
    const gj = await AP.fetchJSON(OBS, { ttl: 5 * 60e3, timeout: 12000 });
    return (gj.features || []).map((f) => {
      let c = f.geometry?.coordinates; if (!c) return null;
      if (Math.abs(c[0]) > 1000) c = c[0] > 2e6 ? AP.fromLV95(c[0], c[1]) : AP.fromLV95(c[0] + 2e6, c[1] + 1e6);
      const v = parseFloat(String(f.properties?.value ?? '').replace(',', '.'));
      return Number.isFinite(v) && v > 0 ? { type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { mm: v, label: (v * 6).toFixed(1) } } : null;
    }).filter(Boolean);
  }
  function addObsLayer(map) {
    if (!map.getSource('rainobs')) map.addSource('rainobs', { type: 'geojson', data: R.obs || AP.map.fc([]) });
    if (!map.getLayer('rainobs')) map.addLayer({ id: 'rainobs', type: 'circle', source: 'rainobs', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'mm'], 0, 4, 2, 9], 'circle-color': '#1D4ED8', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-opacity': 0.9 } });
  }
  AP.on('map:style', () => { if (R.on) { addFrameLayers(); addObsLayer(AP.map.gl); R.show(R.idx); } });

  R.toggle = async (on) => {
    R.on = on;
    if (on && AP.fog?.on) AP.fog.toggle(false);
    const map = AP.map.gl;
    const bar = AP.$('#radarBar');
    if (!on) {
      stop();
      R.frames.forEach((f) => { if (map.getLayer(f.id)) map.removeLayer(f.id); if (map.getSource(f.id)) map.removeSource(f.id); });
      if (map.getLayer('rainobs')) map.removeLayer('rainobs');
      if (map.getSource('rainobs')) map.removeSource('rainobs');
      if (map.getLayer(IMG_ID)) map.removeLayer(IMG_ID);
      if (map.getSource(IMG_ID)) map.removeSource(IMG_ID);
      R.frames = [];
      bar.classList.add('hidden');
      W.pins(false);
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML = `<span class="muted">Regen wird geladen…</span>`;
    const [rv, grid] = await Promise.all([
      AP.fetchJSON('https://api.rainviewer.com/public/weather-maps.json', { ttl: 5 * 60e3 }).catch(() => null),
      loadGrid().catch(() => null)
    ]);
    if (!R.on) return;
    const past = (rv?.radar?.past || []).slice(-13).map((f, i) => ({ id: 'radar-' + i, time: f.time * 1000, url: `${rv.host}${f.path}/512/{z}/{x}/{y}/2/1_1.png`, future: false }));
    const now = Date.now();
    // Prognose in 20-Minuten-Schritten (zwischen den Stunden weich überblendet) -> flüssige Animation
    const fut = grid ? grid.times.flatMap((t, i) => [0, 1, 2].filter((k) => k === 0 || i < grid.times.length - 1).map((k) => ({ id: 'fc-' + i + '-' + k, time: t - 30 * 60e3 + k * 20 * 60e3, ti: i + k / 3, future: true }))).filter((f) => f.time > now - 10 * 60e3 && f.time < now + 49 * 36e5) : [];
    // Prognose erst nach dem letzten Radarbild (keine Rückwärtssprünge in der Zeit)
    const lastPast = past.length ? past[past.length - 1].time : 0;
    R.frames = past.concat(fut.filter((f) => f.time > lastPast));
    if (!R.frames.length) {
      bar.innerHTML = `<span>Regen gerade nicht erreichbar</span><button class="map-btn sm" id="rClose">${AP.ic('close', 16)}</button>`;
      AP.$('#rClose').onclick = () => R.toggle(false);
      return;
    }
    R.grid = grid;
    Object.keys(dataUrls).forEach((k) => delete dataUrls[k]);
    addFrameLayers();
    loadObs().then((fs) => { R.obs = AP.map.fc(fs); if (!R.on) return; addObsLayer(map); map.getSource('rainobs').setData(R.obs); }).catch(() => {});
    R.idx = past.length ? past.length - 1 : 0;
    R.stamp = past.length ? past[past.length - 1].time : Date.now();
    renderBar();
    R.show(R.idx);
    W.pins(true);
  };
  const dataUrls = {};
  R.show = (i) => {
    const map = AP.map.gl;
    R.idx = i;
    const f = R.frames[i];
    if (!f) return;
    R.frames.forEach((g) => { if (!g.future && map.getLayer(g.id)) map.setPaintProperty(g.id, 'raster-opacity', g === f ? 0.8 : 0); });
    if (map.getLayer(IMG_ID)) {
      if (f.future) {
        const url = dataUrls[f.ti] || (dataUrls[f.ti] = renderGrid(R.grid, f.ti));
        map.getSource(IMG_ID).updateImage({ url, coordinates: fcCoords() });
        map.setPaintProperty(IMG_ID, 'raster-opacity', 0.85);
      } else map.setPaintProperty(IMG_ID, 'raster-opacity', 0);
    }
    const t = AP.$('#rTime');
    if (t) {
      const d = new Date(f.time), today = new Date().toDateString() === d.toDateString();
      t.innerHTML = `${today ? '' : AP.fmtDay(d) + ' '}${AP.fmtTime(f.time)} ${f.future ? '<small class="tag blue">Prognose</small>' : '<small class="tag green">Radar</small>'}`;
    }
    const s = AP.$('#rSlider'); if (s) s.value = i;
  };
  function renderBar() {
    const bar = AP.$('#radarBar');
    const nPast = R.frames.filter((f) => !f.future).length;
    const pct = (nPast / R.frames.length) * 100;
    bar.innerHTML = `
      <button class="map-btn sm" id="rPlay" aria-label="Abspielen">${AP.ic('play', 18)}</button>
      <div class="grow">
        <div class="row" style="justify-content:space-between"><span class="rt num" id="rTime"></span><span class="muted" style="font-size:11.5px">${nPast ? 'Radar ' : ''}${R.frames.length > nPast ? '+ 48 h Prognose' : ''}</span></div>
        <input type="range" id="rSlider" min="0" max="${R.frames.length - 1}" value="${R.idx}" style="--past:${pct}%">
        <div class="r-axis">${(() => { const N = R.frames.length - 1 || 1; const at = (ms) => { let bi = 0, bd = 1e15; R.frames.forEach((f, i) => { const dd = Math.abs(f.time - ms); if (dd < bd) { bd = dd; bi = i; } }); return (bi / N) * 100; }; const now = Date.now(); const L = []; const jn = at(now); if (nPast && jn > 14) L.push([0, `−${Math.round((now - R.frames[0].time) / 36e5)} h`]); L.push([jn, 'jetzt']); if (R.frames.length > nPast) { L.push([at(now + 12 * 36e5), '+12 h']); L.push([at(now + 24 * 36e5), '+24 h']); L.push([at(now + 48 * 36e5), '+48 h']); } return L.map(([p, t]) => `<span style="left:${p}%">${t}</span>`).join(''); })()}</div>
        <div class="radar-legend"><i style="flex:1;background:#9BE1FF"></i><i style="flex:1;background:#2F9BFF"></i><i style="flex:1;background:#1F5BD6"></i><i style="flex:1;background:#F6D743"></i><i style="flex:1;background:#F08A24"></i><i style="flex:1;background:#D62020"></i><i style="flex:.8;background:#B9A0FA"></i></div>
        <div class="row muted" style="justify-content:space-between;font-size:10.5px;margin-top:2px"><span>schwach</span><span>stark</span><span>Schnee</span></div>
        <div class="muted" style="font-size:10.5px;margin-top:2px"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#1D4ED8"></i> Messstation: es regnet jetzt</div>
      </div>
      <button class="map-btn sm" id="rClose" aria-label="Schliessen">${AP.ic('close', 18)}</button>`;
    AP.$('#rSlider').oninput = (e) => { stop(); R.show(+e.target.value); };
    AP.$('#rClose').onclick = () => R.toggle(false);
    AP.$('#rPlay').onclick = () => (R.timer ? stop() : play());
  }
  function play() {
    AP.$('#rPlay').innerHTML = AP.ic('pause', 18);
    R.timer = setInterval(() => R.show((R.idx + 1) % R.frames.length), R.frames[R.idx]?.future ? 160 : 420);
  }
  R.jump = (ms) => {
    if (!R.frames.length) return;
    let bi = 0, bd = 1e15;
    R.frames.forEach((f, i) => { const dd = Math.abs(f.time - ms); if (dd < bd) { bd = dd; bi = i; } });
    stop(); R.show(bi);
  };
  R.stop = () => stop();
  function stop() { clearInterval(R.timer); R.timer = null; const b = AP.$('#rPlay'); if (b) b.innerHTML = AP.ic('play', 18); }

  // Gut lesbare Wetter-Pins für Bergregionen (heute)
  const SPOTS = [
    ['Säntis', 9.343, 47.249, 2502], ['Pilatus', 8.255, 46.979, 2128], ['Grindelwald', 8.034, 46.624, 1034],
    ['Jungfraujoch', 7.985, 46.547, 3466], ['Zermatt', 7.749, 46.021, 1608], ['Saas-Fee', 7.927, 46.108, 1800],
    ['Davos', 9.836, 46.802, 1560], ['St. Moritz', 9.838, 46.498, 1822], ['Engelberg', 8.406, 46.821, 1000],
    ['Andermatt', 8.594, 46.636, 1447], ['Gstaad', 7.284, 46.475, 1050], ['Verbier', 7.228, 46.096, 1500],
    ['Arosa', 9.679, 46.779, 1775], ['Lugano', 8.952, 46.004, 273], ['Chasseral', 7.059, 47.133, 1607], ['Glarus', 9.067, 47.04, 472]
  ];
  let pinEls = [];
  W.pins = async (on, date) => {
    pinEls.forEach((m) => m.remove()); pinEls = [];
    W.pinsOn = on;
    if (!on) return;
    try {
      const res = await W.daily(SPOTS.map((s) => ({ ll: [s[1], s[2]], ele: s[3] })), date || AP.isoDate(new Date()));
      if (!W.pinsOn) return;
      pinEls = SPOTS.map((s, i) => {
        const w = res[i];
        if (!w || w.code == null) return null;
        const el = document.createElement('div');
        el.className = 'wx-pin';
        el.innerHTML = `${AP.wxIcon(w.code)}<span>${Math.round(w.tmax)}°<small>${AP.esc(s[0])}</small></span>`;
        return AP.map.addHtmlMarker(el, [s[1], s[2]]);
      }).filter(Boolean);
    } catch {}
  };
})();
