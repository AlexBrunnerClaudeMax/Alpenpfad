/* Wetter (MeteoSchweiz-Modell über Open-Meteo), Regenradar + 48-h-Prognose */
(function () {
  'use strict';
  const AP = window.AP;
  const W = (AP.weather = {});
  const OM = 'https://api.open-meteo.com/v1/forecast';

  // ---------- Zwei Modelle, eine Prognose ----------
  /* Jede Anfrage holt MeteoSchweiz (ICON-CH, 1 bis 2 km, 5 Tage) und das beste andere Modell zusammen.
     Verglichen mit den Messstationen der MeteoSchweiz (Oktober und Dezember 2026, Zahlen in UEBERARBEITUNG.md):
     Sonne: MeteoSchweiz trifft es im Schnitt genau. Alle anderen versprechen 2 bis 4 Stunden zu viel, sie werden darum gedämpft.
     Böen und Niederschlag: Jedes Modell allein verpasst etwa jeden dritten starken Tag. Darum zählt der höhere Wert. */
  const CH = 'meteoswiss_icon_seamless', BM = 'best_match', HIGH = /^(wind_gusts|precipitation|snowfall|cape)/;
  W.MODELS = `${CH},${BM}`;
  // Sonnenstunden der anderen Modelle auf das Gemessene bringen. Beide Werte in Sekunden
  W.sunFix = (s, light) => { const L = (light || 43200) * 0.93, f = Math.min(1, Math.max(0, s / L)); return 0.75 * f ** 2.5 * L; };
  // sec = «hourly» oder «daily» einer Antwort mit beiden Modellen. Zurück: ein Wert pro Zeit, Namen wie bei einem Modell
  W.mix = (sec) => {
    if (!sec?.time || !Object.keys(sec).some((k) => k.endsWith('_' + CH) || k.endsWith('_' + BM))) return sec || {};
    const names = [...new Set(Object.keys(sec).map((k) => k.replace(`_${CH}`, '').replace(`_${BM}`, '')))], out = {};
    const of = (k, m, i) => sec[`${k}_${m}`]?.[i] ?? null, rain = sec[`precipitation_sum_${BM}`] || sec[`precipitation_${BM}`], least = sec[`precipitation_sum_${BM}`] ? 1 : 0.1;
    names.forEach((k) => {
      out[k] = k === 'time' ? sec.time : sec.time.map((t, i) => {
        const a = of(k, CH, i), b = of(k, BM, i) ?? sec[k]?.[i] ?? null;
        if (k === 'sunshine_duration') return a ?? (b == null || !sec[`daylight_duration_${BM}`] ? b : W.sunFix(b, of('daylight_duration', BM, i)));
        if (a == null || b == null) return a ?? b;
        if (HIGH.test(k)) return Math.max(a, b);
        // Wetterbild: Gewitter in einem der beiden zählt. Regen im anderen Modell auch, sobald es mehr als ein paar Tropfen sind
        if (k === 'weather_code') return Math.max(a, b) >= 95 ? Math.max(a, b) : a < 51 && b >= 51 && rain?.[i] >= least ? b : a;
        return a;
      });
    });
    return out;
  };

  // Tageswetter für viele Punkte in einer Anfrage
  // snow = true: dazu der Neuschnee von heute bis zu diesem Tag (snowSum)
  W.daily = async (points, date, snow) => {
    if (!points.length) return [];
    const q = new URLSearchParams({
      latitude: points.map((p) => p.ll[1].toFixed(3)).join(','),
      longitude: points.map((p) => p.ll[0].toFixed(3)).join(','),
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_gusts_10m_max,snowfall_sum',
      timezone: 'Europe/Zurich',
      start_date: snow ? AP.isoDate(new Date()) : date,
      end_date: date, models: W.MODELS
    });
    if (points.some((p) => Number.isFinite(p.ele))) q.set('elevation', points.map((p) => (Number.isFinite(p.ele) ? Math.round(p.ele) : 'nan')).join(','));
    const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 30 * 60e3 });
    const arr = Array.isArray(d) ? d : [d];
    return arr.map((x) => {
      const dd = W.mix(x.daily), i = snow ? Math.max(0, (dd.time || []).indexOf(date)) : 0;
      return {
        code: dd.weather_code?.[i],
        tmax: dd.temperature_2m_max?.[i],
        tmin: dd.temperature_2m_min?.[i],
        pp: dd.precipitation_probability_max?.[i],
        gust: dd.wind_gusts_10m_max?.[i],
        mm: dd.precipitation_sum?.[i],
        snow: dd.snowfall_sum?.[i],
        ...(snow ? { snowSum: (dd.snowfall_sum || []).slice(0, i + 1).reduce((a, v) => a + (v || 0), 0) } : {})
      };
    });
  };

  // 3.64: Tagesübersicht für einen Punkt über mehrere Tage (Tagwahl in der Tour), mit Ampel
  W.risk = (d) => (!d || d.code == null ? null : AP.judge.wx(d).l);
  W.range = async (ll, ele, n = 8) => {
    const q = new URLSearchParams({
      latitude: ll[1].toFixed(3), longitude: ll[0].toFixed(3),
      daily: 'weather_code,temperature_2m_max,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_gusts_10m_max,uv_index_max',
      timezone: 'Europe/Zurich', forecast_days: String(n), models: W.MODELS
    });
    if (Number.isFinite(ele)) q.set('elevation', Math.round(ele));
    try {
      const d = W.mix((await AP.fetchJSON(`${OM}?${q}`, { ttl: 30 * 60e3 })).daily);
      return (d.time || []).map((date, i) => { const x = { date, code: d.weather_code?.[i], tmax: d.temperature_2m_max?.[i], pp: d.precipitation_probability_max?.[i], gust: d.wind_gusts_10m_max?.[i], mm: d.precipitation_sum?.[i], snow: d.snowfall_sum?.[i], uv: d.uv_index_max?.[i] }; return { ...x, risk: W.risk(x) }; });
    } catch {
      const f = await W.forecast(ll, ele);
      return (f.days || []).slice(0, n).map((dd) => { const x = { date: dd.date, code: dd.code, tmax: dd.tmax, pp: dd.pp, gust: dd.gust, mm: dd.prec, snow: dd.snow, uv: dd.uv }; return { ...x, risk: W.risk(x) }; });
    }
  };

  // Stündlich für einen Punkt (Tour: höchster Punkt)
  W.hourly = async (ll, ele, date) => {
    const q = new URLSearchParams({
      latitude: ll[1].toFixed(3), longitude: ll[0].toFixed(3),
      hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,freezing_level_height,cape,snowfall',
      daily: 'sunrise,sunset,weather_code,uv_index_max',
      timezone: 'Europe/Zurich', start_date: date, end_date: date, models: W.MODELS
    });
    if (Number.isFinite(ele)) q.set('elevation', Math.round(ele));
    try {
      const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 30 * 60e3 }), h = W.mix(d.hourly), day = W.mix(d.daily);
      const hours = (h.time || []).map((t, i) => ({ _d: t.slice(0, 10),
        t, hr: +t.slice(11, 13),
        temp: h.temperature_2m?.[i], feel: h.apparent_temperature?.[i],
        pp: h.precipitation_probability?.[i], prec: h.precipitation?.[i],
        code: h.weather_code?.[i], wind: h.wind_speed_10m?.[i], gust: h.wind_gusts_10m?.[i],
        fl: h.freezing_level_height?.[i], cape: h.cape?.[i], snow: h.snowfall?.[i]
      }));
      const sameDay = hours.filter((x) => x._d === date);
      return { hours: sameDay.length ? sameDay : hours, sunrise: day.sunrise?.[0], sunset: day.sunset?.[0], uv: day.uv_index_max?.[0] };
    } catch {
      const f = await W.forecast(ll, ele);
      const sameDay = (f.hours || []).filter((x) => x.day === date);
      const dd = (f.days || []).find((x) => x.date === date) || f.days?.[0] || {};
      return { hours: sameDay.length ? sameDay : (f.hours || []).slice(0, 24), sunrise: dd.sunrise, sunset: dd.sunset, uv: dd.uv };
    }
  };

  // Stündlich für viele Punkte in einer Anfrage (Trefferliste). Gleiche Modelle wie auf der Tour-Seite, damit beide dasselbe sagen.
  // Punkte, die näher als rund 1 km und 100 Höhenmeter liegen, teilen sich einen Wert. Zurück: Stunden pro Punkt, null wenn es dort nichts gibt.
  W.many = async (points, date) => {
    const key = (p) => [(p.ll[1] * 100).toFixed(0), (p.ll[0] * 75).toFixed(0), Math.round((p.ele || 0) / 100)].join('|');
    const uniq = new Map(); points.forEach((p) => { const k = key(p); if (!uniq.has(k)) uniq.set(k, p); });
    const out = new Map();
    const ask = async (L) => {
      const q = new URLSearchParams({
        latitude: L.map(([, p]) => p.ll[1].toFixed(3)).join(','), longitude: L.map(([, p]) => p.ll[0].toFixed(3)).join(','),
        elevation: L.map(([, p]) => (Number.isFinite(p.ele) ? Math.round(p.ele) : 'nan')).join(','),
        hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,wind_gusts_10m,freezing_level_height,cape,snowfall',
        timezone: 'Europe/Zurich', start_date: date, end_date: date, models: W.MODELS
      });
      const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 30 * 60e3 }), arr = Array.isArray(d) ? d : [d];
      L.forEach(([k], i) => {
        const h = W.mix(arr[i]?.hourly); if (h.temperature_2m?.[12] == null) return;
        out.set(k, h.time.map((t, j) => ({ t, _d: t.slice(0, 10), hr: +t.slice(11, 13), temp: h.temperature_2m[j], pp: h.precipitation_probability?.[j], prec: h.precipitation?.[j], code: h.weather_code?.[j], gust: h.wind_gusts_10m?.[j], fl: h.freezing_level_height?.[j], cape: h.cape?.[j], snow: h.snowfall?.[j] })).filter((x) => x._d === date));
      });
    };
    const L = [...uniq];
    for (let i = 0; i < L.length; i += 50) await ask(L.slice(i, i + 50));
    return points.map((p) => out.get(key(p)) || null);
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
    // Gleiche Grenzen wie überall in der App (js/judge.js), hier für die Stunden, in denen man unterwegs ist
    const sum = (k) => win.reduce((a, h) => a + (h[k] || 0), 0), seen = (k) => win.some((h) => h[k] != null);
    const temps = win.map((h) => h.temp).filter(Number.isFinite), mm = seen('prec') ? sum('prec') : null;
    const j = AP.judge.wx({ code: max('code'), thunder, pp: max('pp'), gust: max('gust'), mm, snow: sum('snow'), tmax: temps.length ? Math.max(...temps) : null });
    // Bild für den Tag: Niederschlag, sobald er zählt, sonst die Bewölkung in der Mitte
    const cs = win.map((h) => h.code).filter(Number.isFinite).sort((a, b) => a - b), wet = max('code') >= 51 && (mm >= 0.5 || max('pp') >= 40);
    return { level: j.l, warn: j.warn.map((x) => x[1]), pen: j.pen, code: wet ? max('code') : cs[cs.length >> 1], gust: max('gust'), mm, tmin: Math.min(...temps), tmax: Math.max(...temps), fl: Math.min(...win.map((h) => h.fl ?? 9999)) };
  };

  // ---------- MeteoSchweiz-Modell ----------
  // Open-Meteo liefert das MeteoSchweiz-Modell ICON-CH1/CH2 (1–2 km) bis 5 Tage, danach das beste globale Modell.
  // 3.59: jede Prognose bekommt ihre Abrufzeit (f.at). Die letzten 5 Orte bleiben gespeichert;
  // ohne Netz kommt der gespeicherte Stand mit f.stale = true (die Anzeige warnt dann).
  const WX_KEY = 'wxLast';
  const wxKey = (ll, ele) => ll[1].toFixed(2) + ',' + ll[0].toFixed(2) + (Number.isFinite(ele) ? '@' + Math.round(ele / 100) : '');
  W.forecast = async (ll, ele) => {
    const k = wxKey(ll, ele);
    try {
      const f = await fetchForecast(ll, ele);
      f.at = Date.now();
      try {
        const all = (AP.store.get(WX_KEY, []) || []).filter((x) => x && x.k !== k);
        all.unshift({ k, f });
        AP.store.set(WX_KEY, all.slice(0, 5));
      } catch {}
      return f;
    } catch (e) {
      const hit = (AP.store.get(WX_KEY, []) || []).find((x) => x && x.k === k)
        || (AP.store.get(WX_KEY, []) || []).find((x) => { if (!x?.k) return false; const [la, lo] = x.k.split('@')[0].split(',').map(Number); return Math.abs(la - ll[1]) < 0.06 && Math.abs(lo - ll[0]) < 0.08; });
      if (hit?.f?.hours?.length && Date.now() - (hit.f.at || 0) < 4 * 864e5) return { ...hit.f, stale: true };
      throw e;
    }
  };
  // Stand der Prognose: immer Uhrzeit, ab 6 h gelb, ab 24 h rot
  W.standHtml = (f) => {
    if (!f?.at) return '';
    const age = Date.now() - f.at, d = new Date(f.at);
    const when = (AP.isoDate(d) === AP.isoDate(new Date()) ? 'heute' : d.toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' })) + ', ' + AP.fmtTime(d) + ' Uhr';
    if (f.stale || age > 6 * 3600e3) {
      const lvl = age > 24 * 3600e3 ? 'danger' : 'warn';
      return `<div class="notice ${lvl} wx-stale" role="status">${AP.ic('alert')}<span><b>${f.stale ? `${AP.offTxt('Wetterdienst')}: gespeicherte Prognose` : 'Prognose nicht mehr aktuell'}</b>, Stand ${when}. ${age > 24 * 3600e3 ? 'Älter als 24 Stunden, das Wetter kann sich stark geändert haben.' : 'Vor der Tour mit Netz neu laden.'}</span></div>`;
    }
    return `<p class="muted wx-stand" style="margin:6px 0 0;font-size:13px">Stand ${when}</p>`;
  };
  const fetchForecast = async (ll, ele) => {
    const base = {
      latitude: ll[1].toFixed(3), longitude: ll[0].toFixed(3), timezone: 'Europe/Zurich',
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,is_day,snow_depth',
      hourly: 'temperature_2m,apparent_temperature,precipitation,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height,snowfall,sunshine_duration,is_day,cloud_cover,cloud_cover_low,visibility,cape,wind_speed_700hPa,wind_direction_700hPa',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset,sunshine_duration,daylight_duration,snowfall_sum,uv_index_max',
      forecast_days: 16
    };
    if (Number.isFinite(ele)) base.elevation = Math.round(ele);
    const q = new URLSearchParams(base);
    const qs = new URLSearchParams({ ...base, models: 'meteoswiss_icon_seamless', forecast_days: 5 });
    let g, ch = null;
    try {
      [g, ch] = await Promise.all([
        AP.fetchJSON(`${OM}?${q}`, { ttl: 20 * 60e3 }),
        AP.fetchJSON(`${OM}?${qs}`, { ttl: 20 * 60e3 }).catch(() => null)
      ]);
    } catch {
      // 4.30 Fallback über MET Norway (api.met.no, gratis & CORS *), falls Open-Meteo kurz limitiert (429)
      const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${ll[1].toFixed(3)}&lon=${ll[0].toFixed(3)}`;
      const mj = await AP.fetchJSON(url, { ttl: 30 * 60e3, timeout: 12000 });
      const ts = mj?.properties?.timeseries || [];
      if (!ts.length) throw new Error('Wetter nicht verfügbar');
      const symToWmo = (sym) => {
        const x = String(sym || '');
        if (/thunder/.test(x)) return 95;
        if (/snow|sleet/.test(x)) return 73;
        if (/heavyrain/.test(x)) return 63;
        if (/rain|drizzle/.test(x)) return 61;
        if (/fog/.test(x)) return 45;
        if (/cloudy/.test(x) && !/partly/.test(x)) return 3;
        if (/partly|fair/.test(x)) return 1;
        return 0;
      };
      const hours = ts.slice(0, 72).map((it) => {
        const d0 = new Date(it.time);
        const iso = AP.isoDate(d0), hr = d0.getHours();
        const inst = it.data?.instant?.details || {};
        const nxt = it.data?.next_1_hours || it.data?.next_6_hours || {};
        const det = nxt.details || {};
        const temp = inst.air_temperature ?? 0;
        const prec = det.precipitation_amount || 0;
        const code = symToWmo(nxt.summary?.symbol_code);
        const wind = (inst.wind_speed || 0) * 3.6;
        const cc = inst.cloud_area_fraction ?? 50;
        return {
          t: `${iso}T${String(hr).padStart(2, '0')}:00`, hr, day: iso, temp,
          prec, pp: prec >= 0.5 ? 70 : prec > 0.05 ? 35 : 10, code,
          wind, gust: wind * 1.45, fl: Math.max(400, Math.round((ele || 800) + temp * 155)),
          snow: code >= 71 && code <= 77 && temp < 2.5 ? prec : 0,
          sun: Math.round((1 - cc / 100) * 3600), day1: hr >= 7 && hr <= 18 ? 1 : 0,
          feel: temp - wind * 0.12, wdir: inst.wind_from_direction ?? 0, cc, ccl: cc, vis: 15000, cape: 0, w700: wind, d700: inst.wind_from_direction ?? 0
        };
      });
      const byD = new Map();
      for (const h0 of hours) { const a = byD.get(h0.day) || []; a.push(h0); byD.set(h0.day, a); }
      const days = [...byD.entries()].slice(0, 7).map(([date, arr]) => ({
        date,
        code: Math.max(...arr.map((x) => x.code)),
        tmax: Math.max(...arr.map((x) => x.temp)),
        tmin: Math.min(...arr.map((x) => x.temp)),
        prec: arr.reduce((a, x) => a + x.prec, 0),
        pp: Math.max(...arr.map((x) => x.pp)),
        gust: Math.max(...arr.map((x) => x.gust)),
        sunrise: date + 'T07:55', sunset: date + 'T17:15',
        sun: arr.reduce((a, x) => a + (x.day1 ? x.sun : 0), 0),
        snow: arr.reduce((a, x) => a + x.snow, 0),
        uv: 2
      }));
      const c0 = hours[0] || {};
      return {
        model: 'MET Norway (Ersatzdienst, da Open-Meteo gerade limitiert ist)',
        cur: { time: c0.t, temperature_2m: c0.temp, apparent_temperature: c0.feel, weather_code: c0.code, wind_speed_10m: c0.wind, wind_gusts_10m: c0.gust, wind_direction_10m: c0.wdir, is_day: c0.day1, precipitation: c0.prec, snow_depth: 0 },
        hours,
        days
      };
    }
    // Beide auf die gleiche Zeitachse legen, dann mischen wie überall
    const merge = (sec) => {
      const a = g[sec] || {}, b = ch?.[sec] || {}, at = new Map((b.time || []).map((t, i) => [t, i])), o = { time: a.time || [] };
      for (const k of Object.keys(a)) if (k !== 'time') { o[`${k}_${BM}`] = a[k]; o[`${k}_${CH}`] = o.time.map((t) => b[k]?.[at.get(t)] ?? null); }
      return W.mix(o);
    };
    const h = merge('hourly'), d = merge('daily');
    const cur = ch?.current?.temperature_2m != null ? { ...g.current, ...Object.fromEntries(Object.entries(ch.current).filter(([, v]) => v != null)) } : g.current;
    return {
      model: ch ? 'MeteoSchweiz (ICON-CH) und ein zweites Modell, bei Wind und Niederschlag gilt der höhere Wert. Ab Tag 6 ungenauer' : 'bestes verfügbares Modell',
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
    // Mengen gelten für den Zeitraum VOR dem Zeitstempel: Beginn = Stempel minus 15 Min. bzw. 1 h
    const q15 = (m.time || []).map((t, i) => ({ t: Date.parse(t + 'Z') - 15 * 60e3, rate: (m.precipitation?.[i] ?? NaN) * 4, snow: (m.snowfall?.[i] || 0) > 0 })).filter((x) => Number.isFinite(x.rate) && x.t > now - 15 * 60e3).slice(0, 16);
    const hrs0 = (h.time || []).map((t, i) => ({ t: Date.parse(t + 'Z') - 36e5, p: h.precipitation?.[i] || 0, pp: h.precipitation_probability?.[i], snow: (h.snowfall?.[i] || 0) > 0 })).filter((x) => x.t > now - 60 * 60e3).slice(0, 24);
    // Die feinen 15-Minuten-Werte gehen vor, sonst steht oben «Regen in 20 Min.» und darunter «Kein Regen erwartet»
    const hrs = hrs0.map((x) => { const q = q15.filter((y) => y.t >= x.t && y.t < x.t + 36e5); const p = q.length === 4 ? q.reduce((a, y) => a + y.rate / 4, 0) : Math.max(x.p, q.reduce((a, y) => a + y.rate / 4, 0)); return { ...x, p, snow: x.snow || (p > 0 && q.some((y) => y.snow)) }; });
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
  // Radar-scharfes MeteoSchweiz ICON-CH Raster (24 x 15 = 360 Punkte schweizweit!) für Regen, Schnee & Wolken
  const GRID = { w: 5.3, e: 11.05, s: 45.4, n: 48.2, dx: 0.25, dy: 0.20 };
  const IMG_ID = 'fc-img';
  const CLD_ID = 'cld-img';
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
    const CH = 100, parts = [];
    for (let k = 0; k < lats.length; k += CH) parts.push([lats.slice(k, k + CH), lons.slice(k, k + CH)]);
    const params = (la, lo, model) => new URLSearchParams({ latitude: la.join(','), longitude: lo.join(','), hourly: 'precipitation,snowfall,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high', forecast_hours: 48, timezone: 'UTC', ...(model ? { models: model } : {}) });
    const one = async ([la, lo]) => {
      let d;
      try { d = await AP.fetchJSON(`${OM}?${params(la, lo, 'meteoswiss_icon_seamless')}`, { timeout: 25000, ttl: 15 * 60e3 }); }
      catch (e) { if (e?.status === 429) throw e; d = await AP.fetchJSON(`${OM}?${params(la, lo, '')}`, { timeout: 25000, ttl: 15 * 60e3 }); }
      return Array.isArray(d) ? d : [d];
    };
    const arr = (await Promise.all(parts.map(one))).flat();
    const times = arr[0].hourly.time.map((t) => Date.parse(t + 'Z'));
    gridCache = {
      t: Date.now(), nx, ny, times,
      p: arr.map((x) => x.hourly.precipitation),
      s: arr.map((x) => x.hourly.snowfall),
      c: arr.map((x) => x.hourly.cloud_cover),
      cl: arr.map((x) => x.hourly.cloud_cover_low || x.hourly.cloud_cover),
      cm: arr.map((x) => x.hourly.cloud_cover_mid || x.hourly.cloud_cover),
      ch: arr.map((x) => x.hourly.cloud_cover_high || [])
    };
    return gridCache;
  }
  // Exakte SRF-Meteo-Niederschlags-Farbskala nach Intensität (mm/h) – bis hinunter zu feinstem 0.05-mm-Niesel!
  const STOPS = [
    [0.04, [140, 224, 255, 0]],
    [0.10, [125, 211, 252, 165]],
    [0.35, [56, 182, 255, 198]],
    [0.9,  [29, 116, 245, 218]],
    [2.0,  [21, 62, 144, 230]],
    [4.2,  [250, 204, 21, 238]],
    [8.0,  [249, 115, 22, 244]],
    [14.0, [220, 38, 38, 248]],
    [22.0, [162, 28, 175, 252]]
  ];
  // Wolken nach echter optischer Dicke: dünne Schleier durchscheinend, dichte Wolkendecke (90–100%) komplett blickdicht!
  const CLD_STOPS = [
    [18, [255, 255, 255, 0]],
    [35, [250, 253, 255, 78]],
    [55, [242, 247, 252, 152]],
    [74, [228, 236, 245, 218]],
    [88, [212, 222, 235, 248]],
    [96, [196, 208, 224, 255]],
    [100, [182, 196, 214, 255]]
  ];
  const SNOW = [[0.1, [235, 225, 255, 0]], [0.2, [225, 210, 255, 160]], [1, [190, 160, 250, 200]], [3, [150, 100, 235, 220]]];
  function ramp(v, stops) {
    if (v < stops[0][0]) return null;
    for (let i = 1; i < stops.length; i++) if (v < stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i]; const f = (v - a) / (b - a); return ca.map((c, k) => c + (cb[k] - c) * f); }
    return stops[stops.length - 1][1];
  }
  // Wiederverwendbarer Offscreen-Canvas (kein GC-Stottern bei Play/Slider!) + lokale HD-Auflösung beim Reinzoomen
  let gridCanvas = null, localGrid = null, localBounds = null, localZoomT = 0, localTok = 0;
  // Wolken fein gezeichnet: feste Struktur (Rauschen an Ort gebunden, schwimmt nicht), Licht von oben links, dichte Wolken grauer
  const nHash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const vNoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = nHash(xi, yi), b = nHash(xi + 1, yi), c = nHash(xi, yi + 1), d = nHash(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const fbm = (x, y) => vNoise(x, y) * 0.5 + vNoise(x * 2.03, y * 2.03) * 0.25 + vNoise(x * 4.1, y * 4.1) * 0.15 + vNoise(x * 8.3, y * 8.3) * 0.1;
  // Bildzeilen in Mercator verteilen (wie die Karte), sonst wirkt das Wetterbild leicht verzogen
  const mY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const rowLat = (py, H2) => { const a = mY(GRID.n), b = mY(GRID.s), y = a + (py / (H2 - 1)) * (b - a); return (360 / Math.PI) * Math.atan(Math.exp(y)) - 90; };
  const sstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Feines Ortsraster (ab Zoom 7.8) wird weich in das Landesbild eingeblendet -> ein einziges, nahtloses Bild statt eines sichtbaren Ausschnitts
  function locS(ti) {
    const L = localGrid, B = localBounds; if (!L || !B) return null;
    const w = B[0][0], e = B[1][0], s = B[2][1], n = B[0][1];
    const t0 = Math.floor(ti), t1 = Math.min(L.times.length - 1, t0 + 1), tf = ti - t0;
    const mx = (e - w) * 0.14, my = (n - s) * 0.14;
    return (lon, lat, arr) => {
      if (!arr || !arr.length || lon <= w || lon >= e || lat <= s || lat >= n) return null;
      const wt = sstep(0, mx, lon - w) * sstep(0, mx, e - lon) * sstep(0, my, lat - s) * sstep(0, my, n - lat);
      const fx = ((lon - w) / (e - w)) * (L.nx - 1), fy = ((n - lat) / (n - s)) * (L.ny - 1), i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
      const v = (ii, jj) => { const a = arr[Math.min(L.ny - 1, jj) * L.nx + Math.min(L.nx - 1, ii)]; return a ? (a[t0] || 0) * (1 - tf) + (a[t1] || 0) * tf : 0; };
      return [(v(i, j) * (1 - tx) + v(i + 1, j) * tx) * (1 - ty) + (v(i, j + 1) * (1 - tx) + v(i + 1, j + 1) * tx) * ty, wt];
    };
  }
  let cloudBuf = null;
  function renderClouds(g, ti, x, img, W2, H2) {
    const t0 = Math.floor(ti), t1 = Math.min(g.times.length - 1, t0 + 1), tf = ti - t0;
    const val = (arr, i, j) => { const a = arr[Math.min(g.ny - 1, j) * g.nx + Math.min(g.nx - 1, i)]; return a ? (a[t0] || 0) * (1 - tf) + (a[t1] || 0) * tf : 0; };
    const bb = [GRID.w, GRID.e, GRID.s, GRID.n], ls = locS(ti), L = localGrid;
    const N = W2 * H2;
    if (!cloudBuf || cloudBuf.d.length !== N) cloudBuf = { d: new Float32Array(N), h: new Float32Array(N) };
    const D = cloudBuf.d, Hh = cloudBuf.h;
    for (let py = 0; py < H2; py++) {
      const lat = rowLat(py, H2), fy = Math.max(0, Math.min(g.ny - 1, ((GRID.n - lat) / (GRID.n - GRID.s)) * (g.ny - 1))), j = Math.floor(fy), ty0 = fy - j, ty = ty0 * ty0 * (3 - 2 * ty0);
      for (let px = 0; px < W2; px++) {
        const fx = (px / (W2 - 1)) * (g.nx - 1), i = Math.floor(fx), tx0 = fx - i, tx = tx0 * tx0 * (3 - 2 * tx0);
        const bil = (arr) => val(arr, i, j) * (1 - tx) * (1 - ty) + val(arr, i + 1, j) * tx * (1 - ty) + val(arr, i, j + 1) * (1 - tx) * ty + val(arr, i + 1, j + 1) * tx * ty;
        let dense = g.cl && g.cm ? Math.max(bil(g.cl), bil(g.cm) * 0.92) : bil(g.c);
        const lon = bb[0] + (px / (W2 - 1)) * (bb[1] - bb[0]);
        let lh = null;
        if (ls) {
          const a = ls(lon, lat, L.cl), b = ls(lon, lat, L.cm);
          if (a && a[1] > 0) { const dl = Math.max(a[0], b ? b[0] * 0.92 : 0); dense = dense * (1 - a[1]) + dl * a[1]; lh = ls(lon, lat, L.ch); }
        }
        const n = fbm(lon * 9, lat * 12.5);
        // Struktur vor allem am Wolkenrand (mittlere Dichte), geschlossene Decke bleibt geschlossen
        const amp = 46 * (1 - Math.min(1, Math.abs(dense - 52) / 62));
        const k = py * W2 + px;
        D[k] = dense + (n - 0.5) * amp;
        let hv = g.ch?.length ? bil(g.ch) : 0;
        if (lh && lh[1] > 0) hv = hv * (1 - lh[1]) + lh[0] * lh[1];
        Hh[k] = hv * (0.55 + 0.9 * fbm(lon * 3 + lat * 7, lat * 30));
      }
    }
    const data = img.data;
    const lightMap = AP.map?.base !== 'photo';
    for (let py = 0; py < H2; py++) {
      const ny0 = (py / (H2 - 1)) * 2 - 1;
      for (let px = 0; px < W2; px++) {
        const k = py * W2 + px, d = D[k], hi = Hh[k];
        let a = sstep(24, 82, d), r, gg, b;
        if (a > 0.004) {
          // Licht von oben links: Kante zur Sonne heller, Unterseite grauer -> plastische Wolken
          const dl = D[Math.max(0, py - 2) * W2 + Math.max(0, px - 2)], dr = D[Math.min(H2 - 1, py + 2) * W2 + Math.min(W2 - 1, px + 2)];
          const lit = Math.max(-1, Math.min(1, (dr - dl) / 26));
          const thick = sstep(62, 100, d);
          if (lightMap) {
            // Auf heller Modern-/Landeskarte: klares Schiefer-/Blaugrau für hohen Kontrast
            r = 160 - thick * 66; gg = 176 - thick * 62; b = 200 - thick * 52;
            const sh = lit * 20; r += sh; gg += sh; b += sh * 0.85;
            a = a * 0.86;
          } else {
            r = 252 - thick * 70; gg = 253 - thick * 62; b = 255 - thick * 50;
            const sh = lit * 22; r += sh; gg += sh; b += sh * 0.8;
            a = a * 0.93;
          }
        }
        // hohe Schleierwolken: zarte, streifige Bahnen
        const ha = sstep(22, 100, hi) * (lightMap ? 0.38 : 0.42);
        if (ha > 0.01) {
          if (a <= 0.004) {
            if (lightMap) { r = 148; gg = 168; b = 196; } else { r = 247; gg = 250; b = 255; }
            a = ha;
          } else { a = a + ha * (1 - a) * 0.6; }
        }
        if (!(a > 0.004)) continue;
        const nx0 = (px / (W2 - 1)) * 2 - 1;
        const rad = Math.pow(Math.pow(Math.abs(nx0), 6) + Math.pow(Math.abs(ny0), 6), 1 / 6);
        const edge = rad > 0.82 ? sstep(0, 1, (1 - rad) / 0.18) : 1;
        if (edge <= 0.01) continue;
        const o = k * 4;
        data[o] = Math.max(0, Math.min(255, r)); data[o + 1] = Math.max(0, Math.min(255, gg)); data[o + 2] = Math.max(0, Math.min(255, b)); data[o + 3] = Math.round(255 * a * edge);
      }
    }
    x.putImageData(img, 0, 0);
    return gridCanvas.toDataURL();
  }
  function renderGrid(g, ti, mode = 'rain') {
    const W2 = AP.map?.mobile ? 520 : 800, H2 = Math.round(W2 * 0.64);
    if (!gridCanvas || gridCanvas.width !== W2 || gridCanvas.height !== H2) {
      gridCanvas = document.createElement('canvas'); gridCanvas.width = W2; gridCanvas.height = H2;
    }
    const t0 = Math.floor(ti), t1 = Math.min(g.times.length - 1, t0 + 1), tf = ti - t0;
    const x = gridCanvas.getContext('2d'), img = x.createImageData(W2, H2);
    if (mode === 'clouds') return renderClouds(g, ti, x, img, W2, H2);
    const val = (arr, i, j) => { const a = arr[Math.min(g.ny - 1, j) * g.nx + Math.min(g.nx - 1, i)]; return a ? (a[t0] || 0) * (1 - tf) + (a[t1] || 0) * tf : 0; };
    const ls = locS(ti), L = localGrid;
    for (let py = 0; py < H2; py++) {
      const lat = rowLat(py, H2), fy = Math.max(0, Math.min(g.ny - 1, ((GRID.n - lat) / (GRID.n - GRID.s)) * (g.ny - 1))), j = Math.floor(fy), ty0 = fy - j, ty = ty0 * ty0 * (3 - 2 * ty0);
      const ny0 = (py / (H2 - 1)) * 2 - 1;
      for (let px = 0; px < W2; px++) {
        const fx = (px / (W2 - 1)) * (g.nx - 1), i = Math.floor(fx), tx0 = fx - i, tx = tx0 * tx0 * (3 - 2 * tx0);
        const bil = (arr) => val(arr, i, j) * (1 - tx) * (1 - ty) + val(arr, i + 1, j) * tx * (1 - ty) + val(arr, i, j + 1) * (1 - tx) * ty + val(arr, i + 1, j + 1) * tx * ty;
        let col = null;
        if (mode === 'clouds') {
          const dense = g.cl && g.cm ? Math.max(bil(g.cl), bil(g.cm) * 0.92) : bil(g.c);
          const high = g.ch?.length ? bil(g.ch) : 0;
          col = ramp(dense, CLD_STOPS);
          // Feine, luftige Schleierwolken (Cirrus / hohe Bewölkung) als zarter silberweisser Schleier darüber!
          if (high > 18) {
            const wisp = 0.72 + 0.28 * Math.sin(px * 0.17 + py * 0.09);
            const ha = Math.round(Math.min(108, ((high - 18) / 82) * 102 * wisp));
            if (!col) col = [246, 250, 255, ha];
            else if (col[3] < 245) col = [Math.min(255, col[0] + 10), Math.min(255, col[1] + 10), Math.min(255, col[2] + 12), Math.min(255, col[3] + Math.round(ha * 0.65))];
          }
        }
        else {
          let p = bil(g.p), sn = bil(g.s);
          if (ls) { const lon = GRID.w + (px / (W2 - 1)) * (GRID.e - GRID.w), a = ls(lon, lat, L.p); if (a && a[1] > 0) { const b = ls(lon, lat, L.s); p = p * (1 - a[1]) + a[0] * a[1]; if (b) sn = sn * (1 - b[1]) + b[0] * b[1]; } }
          col = sn > 0.05 && sn / 0.7 >= p * 0.5 ? ramp(p, SNOW) : ramp(p, STOPS); }
        if (!col) continue;
        // Weich abgerundeter Rand-Auslauf (Superellipse), damit Radar & Wolken nie hart rechteckig abgehackt wirken
        const nx0 = (px / (W2 - 1)) * 2 - 1;
        const rad = Math.pow(Math.pow(Math.abs(nx0), 6) + Math.pow(Math.abs(ny0), 6), 1 / 6);
        let edge = 1;
        if (rad > 0.82) {
          const t = Math.max(0, Math.min(1, (1 - rad) / 0.18));
          edge = t * t * (3 - 2 * t);
        }
        if (edge <= 0.01) continue;
        const o = (py * W2 + px) * 4;
        img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = Math.round(col[3] * edge);
      }
    }
    x.putImageData(img, 0, 0);
    return gridCanvas.toDataURL();
  }
  // Lokales Ultra-HD ICON-CH1 1-km-Raster (13 x 10 = 130 Punkte, Radar-Genauigkeit!) für REGEN & WOLKEN ab Zoom 7.8
  async function loadLocalGrid() {
    const map = AP.map.gl;
    if ((!R.on && !CL.on) || !map || AP.map.noGL || map.getZoom() < 7.8) { localGrid = null; localBounds = null; return; }
    const b = map.getBounds();
    const w = Math.max(5.5, b.getWest() - 0.05), e = Math.min(10.8, b.getEast() + 0.05);
    const s = Math.max(45.6, b.getSouth() - 0.04), n = Math.min(48.0, b.getNorth() + 0.04);
    if (e - w < 0.04 || n - s < 0.03) return;
    const tok = ++localTok;
    const nx = 13, ny = 10, lats = [], lons = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      lats.push((n - (j / (ny - 1)) * (n - s)).toFixed(3));
      lons.push((w + (i / (nx - 1)) * (e - w)).toFixed(3));
    }
    const parts = [[lats.slice(0, 65), lons.slice(0, 65)], [lats.slice(65), lons.slice(65)]];
    const req = ([la, lo]) => {
      const q = new URLSearchParams({ latitude: la.join(','), longitude: lo.join(','), hourly: 'precipitation,snowfall,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high', forecast_hours: 48, timezone: 'UTC', models: 'meteoswiss_icon_seamless' });
      return AP.fetchJSON(`${OM}?${q}`, { ttl: 15 * 60e3, timeout: 15000 }).then((d) => (Array.isArray(d) ? d : [d]));
    };
    const res = await Promise.all(parts.map(req)).catch(() => null);
    if (!res || tok !== localTok || (!R.on && !CL.on)) return;
    const arr = res.flat();
    localGrid = {
      nx, ny,
      times: arr[0].hourly.time.map((t) => Date.parse(t + 'Z')),
      p: arr.map((x) => x.hourly.precipitation),
      s: arr.map((x) => x.hourly.snowfall),
      c: arr.map((x) => x.hourly.cloud_cover),
      cl: arr.map((x) => x.hourly.cloud_cover_low || x.hourly.cloud_cover),
      cm: arr.map((x) => x.hourly.cloud_cover_mid || x.hourly.cloud_cover),
      ch: arr.map((x) => x.hourly.cloud_cover_high || [])
    };
    localBounds = [[w, n], [e, n], [e, s], [w, s]];
    Object.keys(dataUrls).forEach((k) => delete dataUrls[k]);
    Object.keys(cldUrls).forEach((k) => delete cldUrls[k]);
    if (R.on && R.frames[R.idx]?.future) R.show(R.idx);
    if (CL.on && CL.frames[CL.idx]) CL.show(CL.idx);
  }
  const fcCoords = () => [[GRID.w, GRID.n], [GRID.e, GRID.n], [GRID.e, GRID.s], [GRID.w, GRID.s]];

  function addFrameLayers() {
    const map = AP.map.gl;
    R.frames.forEach((f) => {
      if (f.future || map.getSource(f.id)) return;
      // RainViewer maxzoom: 7 verhindert das "Zoom Level Not Supported"-Wasserzeichen zu 100%!
      map.addSource(f.id, { type: 'raster', tiles: [f.url], tileSize: 256, maxzoom: 7 });
      map.addLayer({ id: f.id, type: 'raster', source: f.id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 180 }, 'raster-fade-duration': 0 } }, 'tours-casing');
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
    if (on && AP.clouds?.on) AP.clouds.toggle(false);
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
      // auf der Wetter-Seite bleiben die Wetter-Symbole stehen, wenn sie dort eingeschaltet sind
      W.pins(AP.app.view === 'weather' && W.pinPref());
      AP.emit('radar', false);
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML = `<span class="muted">Regen wird geladen…</span>`;
    AP.emit('radar', true);
    const [rv, grid] = await Promise.all([
      AP.fetchJSON('https://api.rainviewer.com/public/weather-maps.json', { ttl: 5 * 60e3 }).catch(() => null),
      loadGrid().catch(() => null)
    ]);
    if (!R.on) return;
    const past = (rv?.radar?.past || []).slice(-13).map((f, i) => ({ id: 'radar-' + i, time: f.time * 1000, url: `${rv.host}${f.path}/512/{z}/{x}/{y}/4/1_1.png`, future: false }));
    const now = Date.now();
    // Prognose in 20-Minuten-Schritten (zwischen den Stunden weich überblendet) -> flüssige Animation
    const fut = grid ? grid.times.flatMap((t, i) => [0, 1, 2].filter((k) => k === 0 || i < grid.times.length - 1).map((k) => ({ id: 'fc-' + i + '-' + k, time: t - 30 * 60e3 + k * 20 * 60e3, ti: i + k / 3, future: true }))).filter((f) => f.time > now - 10 * 60e3 && f.time < now + 49 * 36e5) : [];
    // Prognose erst nach dem letzten Radarbild (keine Rückwärtssprünge in der Zeit)
    const lastPast = past.length ? past[past.length - 1].time : 0;
    R.frames = past.concat(fut.filter((f) => f.time > lastPast));
    if (!R.frames.length) {
      R.on = false; // so klappt ein neuer Versuch beim nächsten Antippen
      bar.innerHTML = `<span class="grow">${AP.offTxt('Regenradar')}</span><button type="button" class="btn sm" id="rAgain">Nochmals</button><button type="button" class="map-btn sm" id="rClose" aria-label="Schliessen">${AP.ic('close', 16)}</button>`;
      AP.$('#rClose').onclick = closeR; AP.$('#rAgain').onclick = () => R.toggle(true);
      return;
    }
    R.grid = grid;
    localGrid = null; localBounds = null;
    Object.keys(dataUrls).forEach((k) => delete dataUrls[k]);
    addFrameLayers();
    if (!R._zoomBound && map && !AP.map.noGL) {
      R._zoomBound = true;
      map.on('moveend', () => {
        if (!R.on && !CL.on) return;
        clearTimeout(localZoomT);
        localZoomT = setTimeout(() => {
          if (map.getZoom() >= 7.8) loadLocalGrid();
          else if (localGrid) {
            localGrid = null; localBounds = null;
            Object.keys(dataUrls).forEach((k) => delete dataUrls[k]);
            Object.keys(cldUrls).forEach((k) => delete cldUrls[k]);
            if (R.on && R.frames[R.idx]?.future) R.show(R.idx);
            if (CL.on && CL.frames[CL.idx]) CL.show(CL.idx);
          }
        }, 400);
      });
    }
    if (map?.getZoom?.() >= 7.8) loadLocalGrid();
    loadObs().then((fs) => { R.obs = AP.map.fc(fs); if (!R.on) return; addObsLayer(map); map.getSource('rainobs').setData(R.obs); }).catch(() => {});
    R.idx = past.length ? past.length - 1 : 0;
    R.stamp = past.length ? past[past.length - 1].time : Date.now();
    renderBar();
    R.show(R.idx);
    W.pins(W.pinPref());
  };
  const dataUrls = {};
  // Schliessen auf der Radar-Seite heisst: Seite verlassen (sonst bliebe eine Seite ohne Radar stehen)
  const closeR = () => { const page = AP.app.view === 'radar'; R.toggle(false); if (page) AP.back(); };
  // Tag in der Leiste kurz halten, damit sie immer gleich hoch ist
  const barDay = (d) => { const n = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return n === 0 ? '' : n === 1 ? 'Morgen ' : `${d.toLocaleDateString('de-CH', { weekday: 'short' })} `; };
  R.show = (i) => {
    const map = AP.map.gl;
    R.idx = i;
    const f = R.frames[i];
    if (!f) return;
    R.frames.forEach((g) => { if (!g.future && map.getLayer(g.id)) map.setPaintProperty(g.id, 'raster-opacity', g === f ? 0.8 : 0); });
    if (map.getLayer(IMG_ID)) {
      if (f.future) {
        const useLocal = !!(localGrid && localBounds);
        const key = (useLocal ? 'L:' : 'G:') + f.ti;
        const url = dataUrls[key] || (dataUrls[key] = renderGrid(R.grid, f.ti, 'rain'));
        map.getSource(IMG_ID).updateImage({ url, coordinates: fcCoords() });
        map.setPaintProperty(IMG_ID, 'raster-opacity', 0.86);
      } else map.setPaintProperty(IMG_ID, 'raster-opacity', 0);
    }
    const t = AP.$('#rTime');
    if (t) {
      const d = new Date(f.time), today = new Date().toDateString() === d.toDateString();
      t.innerHTML = `${barDay(d)}${AP.fmtTime(f.time)} ${f.future ? '<small class="tag blue">Prognose</small>' : '<small class="tag green">Radar</small>'}`;
    }
    const s = AP.$('#rSlider'); if (s) s.value = i;
  };
  function renderBar() {
    const bar = AP.$('#radarBar');
    const nPast = R.frames.filter((f) => !f.future).length;
    const pct = (nPast / R.frames.length) * 100;
    bar.innerHTML = `
      <div class="lg-bar-row">
        <button class="lg-orb primary" id="rPlay" aria-label="Abspielen">${AP.ic('play', 18)}</button>
        <div class="grow" style="min-width:0">
          <div class="row" style="justify-content:space-between;align-items:center;gap:6px"><span class="rt num" id="rTime"></span><div class="row" style="gap:4px"><button type="button" class="lg-mini" data-rj="0">Jetzt</button><button type="button" class="lg-mini" data-rj="3">+3h</button><button type="button" class="lg-mini" data-rj="12">+12h</button></div></div>
          <input type="range" class="lg-range" id="rSlider" aria-label="Zeitpunkt des Regenradars" min="0" max="${R.frames.length - 1}" value="${R.idx}" style="--past:${pct}%">
          <div class="r-axis">${(() => { const N = R.frames.length - 1 || 1; const at = (ms) => { let bi = 0, bd = 1e15; R.frames.forEach((f, i) => { const dd = Math.abs(f.time - ms); if (dd < bd) { bd = dd; bi = i; } }); return (bi / N) * 100; }; const now = Date.now(); const L = []; const jn = at(now); if (nPast && jn > 14) L.push([0, `−${Math.round((now - R.frames[0].time) / 36e5)} h`]); L.push([jn, 'jetzt']); if (R.frames.length > nPast) { if (AP.wide()) L.push([at(now + 12 * 36e5), '+12 h']); L.push([at(now + 24 * 36e5), '+24 h']); L.push([at(now + 48 * 36e5), '+48 h']); } return L.map(([p, t]) => `<span style="left:${p}%">${t}</span>`).join(''); })()}</div>
          <div class="radar-legend"><i style="flex:1;background:#7DD3FC"></i><i style="flex:1;background:#38B6FF"></i><i style="flex:1;background:#1D74F5"></i><i style="flex:1;background:#153E90"></i><i style="flex:1;background:#FACC15"></i><i style="flex:1;background:#F97316"></i><i style="flex:1;background:#DC2626"></i><i style="flex:.9;background:#A21CAF"></i></div>
          <div class="row muted" style="justify-content:space-between;font-size:11px;margin-top:2px"><span>schwach</span><span>mässig</span><span>stark</span><span>heftig</span></div>
        </div>
        <button class="lg-orb" id="rClose" aria-label="Schliessen">${AP.ic('close', 17)}</button>
      </div>`;
    AP.$('#rSlider').oninput = (e) => { stop(); R.show(+e.target.value); };
    AP.$('#rClose').onclick = closeR;
    AP.$('#rPlay').onclick = () => (R.timer ? stop() : play());
    AP.$$('[data-rj]', bar).forEach((b) => (b.onclick = () => { AP.haptic(6); R.jump(Date.now() + (+b.dataset.rj) * 36e5); }));
  }
  function play() {
    AP.$('#rPlay').innerHTML = AP.ic('pause', 18);
    // Nächste Frames leise vorwärmen, damit die Animation ohne Stocken läuft!
    let pre = 0;
    const warm = () => {
      if (!R.on || !R.grid) return;
      const f = R.frames[pre++];
      if (f?.future) { const useLocal = !!(localGrid && localBounds); const k = (useLocal ? 'L:' : 'G:') + f.ti; if (!dataUrls[k]) dataUrls[k] = renderGrid(R.grid, f.ti, 'rain'); }
      if (pre < Math.min(R.frames.length, R.idx + 18)) setTimeout(warm, 40);
    };
    warm();
    R.timer = setInterval(() => R.show((R.idx + 1) % R.frames.length), R.frames[R.idx]?.future ? 220 : 380);
  }
  R.jump = (ms) => {
    if (!R.frames.length) return;
    let bi = 0, bd = 1e15;
    R.frames.forEach((f, i) => { const dd = Math.abs(f.time - ms); if (dd < bd) { bd = dd; bi = i; } });
    stop(); R.show(bi);
  };
  R.stop = () => stop();
  function stop() { clearInterval(R.timer); R.timer = null; const b = AP.$('#rPlay'); if (b) b.innerHTML = AP.ic('play', 18); }

  // ---------- Neues Feature: Hochauflösende Wolken-Ebene (MeteoSchweiz ICON-CH, 48h Prognose) ----------
  const CL = (AP.clouds = { on: false, frames: [], idx: 0, timer: null });
  const cldUrls = {};
  function addCloudLayer() {
    const map = AP.map.gl;
    if (!map || !map.getStyle?.()) return;
    if (!map.getSource(CLD_ID)) {
      map.addSource(CLD_ID, { type: 'image', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', coordinates: fcCoords() });
      map.addLayer({ id: CLD_ID, type: 'raster', source: CLD_ID, paint: { 'raster-opacity': 0, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, AP.map.underLabels());
    }
  }
  AP.on('map:style', () => { if (CL.on) { addCloudLayer(); CL.show(CL.idx); } });
  function cldStop() { clearInterval(CL.timer); CL.timer = null; const b = AP.$('#cPlay'); if (b) b.innerHTML = AP.ic('play', 18); }
  CL.stop = () => cldStop();
  AP.on('see', () => { const g = AP.map?.gl; if (CL.on && g?.getLayer(CLD_ID)) { g.setPaintProperty(CLD_ID, 'raster-opacity', AP.see.op); const b = AP.$('.cloud-bar [data-see]'); if (b) b.outerHTML = AP.see.btn(); } });
  CL.show = (i) => {
    const map = AP.map.gl;
    CL.idx = i;
    const f = CL.frames[i];
    if (!f || !CL.grid) return;
    if (map.getLayer(CLD_ID)) {
      const useLocal = !!(localGrid?.c && localBounds);
      const theme = AP.map?.base !== 'photo' ? 'LT:' : 'DK:';
      const key = theme + (useLocal ? 'L:' : 'G:') + f.ti;
      const url = cldUrls[key] || (cldUrls[key] = renderGrid(CL.grid, f.ti, 'clouds'));
      map.getSource(CLD_ID).updateImage({ url, coordinates: fcCoords() });
      map.setPaintProperty(CLD_ID, 'raster-opacity', AP.see.op);
    }
    const t = AP.$('#cTime');
    if (t) {
      const d = new Date(f.time), today = new Date().toDateString() === d.toDateString();
      t.innerHTML = `${today ? 'Heute ' : barDay(d)}${AP.fmtTime(f.time)} <small class="tag">Wolken</small>`;
    }
    const s = AP.$('#cSlider'); if (s) s.value = i;
  };
  CL.jump = (ms) => {
    if (!CL.frames.length) return;
    let bi = 0, bd = 1e15;
    CL.frames.forEach((f, i) => { const dd = Math.abs(f.time - ms); if (dd < bd) { bd = dd; bi = i; } });
    cldStop(); CL.show(bi);
  };
  function renderCloudBar() {
    const bar = AP.$('#cloudBar');
    if (!bar) return;
    bar.innerHTML = `
      <div class="lg-bar-row">
        <button class="lg-orb primary" id="cPlay" aria-label="Abspielen">${AP.ic('play', 18)}</button>
        <div class="grow" style="min-width:0">
          <div class="row" style="justify-content:space-between;align-items:center;gap:6px"><span class="rt num" id="cTime"></span><div class="row" style="gap:4px"><button type="button" class="lg-mini" data-cj="0">Jetzt</button><button type="button" class="lg-mini" data-cj="3">+3h</button><button type="button" class="lg-mini" data-cj="12">+12h</button></div></div>
          <input type="range" class="lg-range" id="cSlider" aria-label="Zeitpunkt der Wolkenprognose" min="0" max="${Math.max(0, CL.frames.length - 1)}" value="${CL.idx}">
          <div class="row muted" style="justify-content:space-between;font-size:11px;margin-top:2px"><span>klar</span><span>aufgelockert</span><span>dicht</span>${AP.see.btn()}</div>
        </div>
        <button class="lg-orb" id="cClose" aria-label="Schliessen">${AP.ic('close', 17)}</button>
      </div>`;
    AP.$('#cSlider', bar).oninput = (e) => { cldStop(); CL.show(+e.target.value); };
    AP.$('#cClose', bar).onclick = () => CL.toggle(false);
    AP.$('#cPlay', bar).onclick = () => {
      if (CL.timer) return cldStop();
      AP.$('#cPlay', bar).innerHTML = AP.ic('pause', 18);
      CL.timer = setInterval(() => CL.show((CL.idx + 1) % CL.frames.length), 240);
    };
    AP.$$('[data-cj]', bar).forEach((b) => (b.onclick = () => { AP.haptic(6); CL.jump(Date.now() + (+b.dataset.cj) * 36e5); }));
  }
  CL.toggle = async (on = !CL.on) => {
    CL.on = on;
    if (on && AP.radar?.on) AP.radar.toggle(false);
    if (on && AP.fog?.on) AP.fog.toggle(false);
    const map = AP.map.gl, bar = AP.$('#cloudBar');
    if (!on) {
      cldStop();
      if (map?.getLayer?.(CLD_ID)) map.removeLayer(CLD_ID);
      if (map?.getSource?.(CLD_ID)) map.removeSource(CLD_ID);
      bar?.classList.add('hidden');
      AP.emit('clouds', false);
      return;
    }
    if (bar) { bar.classList.remove('hidden'); bar.innerHTML = `<span class="muted">Wolkenprognose (ICON-CH) wird geladen…</span>`; }
    const grid = await loadGrid().catch(() => null);
    if (!CL.on) return;
    if (!grid?.c) {
      CL.on = false; AP.emit('clouds', false);
      if (bar) { bar.innerHTML = `<span class="grow">${AP.offTxt('Wolkenprognose')}</span><button type="button" class="btn sm" id="cAgain">Nochmals</button><button type="button" class="lg-orb" id="cClose" aria-label="Schliessen">${AP.ic('close', 16)}</button>`; AP.$('#cClose', bar).onclick = () => CL.toggle(false); AP.$('#cAgain', bar).onclick = () => CL.toggle(true); }
      return;
    }
    CL.grid = grid;
    Object.keys(cldUrls).forEach((k) => delete cldUrls[k]);
    const now = Date.now();
    CL.frames = grid.times.flatMap((t, i) => [0, 1].filter((k) => k === 0 || i < grid.times.length - 1).map((k) => ({ time: t + k * 30 * 60e3, ti: i + k * 0.5 }))).filter((f) => f.time >= now - 30 * 60e3 && f.time <= now + 48 * 36e5);
    addCloudLayer();
    if (!R._zoomBound && map && !AP.map.noGL) {
      R._zoomBound = true;
      map.on('moveend', () => {
        if (!R.on && !CL.on) return;
        clearTimeout(localZoomT);
        localZoomT = setTimeout(() => {
          if (map.getZoom() >= 7.8) loadLocalGrid();
          else if (localGrid) {
            localGrid = null; localBounds = null;
            Object.keys(dataUrls).forEach((k) => delete dataUrls[k]);
            Object.keys(cldUrls).forEach((k) => delete cldUrls[k]);
            if (R.on && R.frames[R.idx]?.future) R.show(R.idx);
            if (CL.on && CL.frames[CL.idx]) CL.show(CL.idx);
          }
        }, 400);
      });
    }
    if (map?.getZoom?.() >= 7.8) loadLocalGrid();
    CL.idx = 0;
    renderCloudBar();
    CL.show(0);
    AP.emit('clouds', true);
  };

  // Zoom-adaptive Wetter-Pins: weit draussen grobe Hauptorte, beim Hineinzoomen immer mehr & feinere lokale Orte/Gipfel/Hütten!
  const SPOTS_MAIN = [
    ['Zürich', 8.542, 47.377, 408], ['Bern', 7.447, 46.948, 542], ['Basel', 7.589, 47.559, 260],
    ['Genf', 6.143, 46.204, 375], ['Luzern', 8.309, 47.050, 436], ['St. Gallen', 9.376, 47.424, 675],
    ['Chur', 9.532, 46.851, 593], ['Lugano', 8.951, 46.004, 273], ['Sion', 7.360, 46.233, 512],
    ['Interlaken', 7.863, 46.686, 568], ['Zermatt', 7.749, 46.021, 1608], ['Davos', 9.836, 46.803, 1560],
    ['St. Moritz', 9.838, 46.498, 1822], ['Säntis', 9.343, 47.249, 2502]
  ];
  const SPOTS_REG = [
    ['Winterthur', 8.724, 47.500, 439], ['Schaffhausen', 8.635, 47.696, 403], ['Aarau', 8.044, 47.392, 384],
    ['Baden', 8.308, 47.473, 381], ['Olten', 7.903, 47.350, 396], ['Solothurn', 7.537, 47.208, 432],
    ['Frauenfeld', 8.898, 47.557, 417], ['Wil SG', 9.045, 47.461, 571], ['Uster', 8.720, 47.347, 464],
    ['Wädenswil', 8.672, 47.230, 407], ['Rapperswil', 8.818, 47.227, 409], ['Ricken', 9.0458, 47.2618, 790],
    ['Einsiedeln', 8.749, 47.128, 882], ['Zug', 8.517, 47.172, 425], ['Schwyz', 8.654, 47.021, 516],
    ['Stoos', 8.663, 46.976, 1306], ['Altdorf', 8.644, 46.880, 458], ['Sarnen', 8.246, 46.896, 473],
    ['Biel', 7.247, 47.137, 434], ['Fribourg', 7.162, 46.806, 610], ['Lausanne', 6.632, 46.519, 495],
    ['Montreux', 6.911, 46.431, 390], ['Neuenburg', 6.929, 46.990, 430], ['Thun', 7.628, 46.758, 560],
    ['Meiringen', 8.186, 46.728, 595], ['Grindelwald', 8.034, 46.624, 1034], ['Kandersteg', 7.672, 46.494, 1174],
    ['Adelboden', 7.559, 46.493, 1353], ['Lenk', 7.444, 46.458, 1068], ['Gstaad', 7.284, 46.475, 1050],
    ['Engelberg', 8.406, 46.821, 1000], ['Titlis', 8.4259, 46.7702, 3020], ['Andermatt', 8.594, 46.636, 1447],
    ['Glarus', 9.067, 47.040, 472], ['Flumserberg', 9.286, 47.092, 1390], ['Appenzell', 9.409, 47.331, 780],
    ['Brig', 7.988, 46.315, 691], ['Visp', 7.882, 46.294, 651], ['Sierre', 7.535, 46.292, 533],
    ['Martigny', 7.072, 46.103, 471], ['Verbier', 7.228, 46.096, 1500], ['Saas-Fee', 7.927, 46.108, 1800],
    ['Arosa', 9.679, 46.779, 1775], ['Lenzerheide', 9.557, 46.728, 1473], ['Flims', 9.283, 46.835, 1081],
    ['Ilanz', 9.206, 46.774, 698], ['Disentis', 8.855, 46.705, 1130], ['Scuol', 10.298, 46.797, 1290],
    ['Poschiavo', 10.058, 46.326, 1014], ['Locarno', 8.799, 46.171, 200], ['Ascona', 8.773, 46.156, 196],
    ['Bellinzona', 9.024, 46.195, 238], ['Mendrisio', 8.986, 45.870, 354], ['Pilatus', 8.2564, 46.9797, 2128],
    ['Rigi Kulm', 8.485, 47.057, 1798], ['Chasseral', 7.059, 47.133, 1607], ['Jungfraujoch', 7.985, 46.547, 3466]
  ];
  const pinMap = new Map(); // key -> Marker (Diffing statt Blinken!)
  const pinWxCache = new Map(); // key -> { w, t }
  const pinDx = new Map(); // key -> seitlicher Versatz in Pixeln
  const pinMove = (k, m) => { const dx = pinDx.get(k) || 0; if (m._dx === dx || !m.setOffset) return; m._dx = dx; m.setOffset([dx, -7]); m.getElement().style.setProperty('--dx', -dx + 'px'); };
  let pinTok = 0, pinMoveT = 0, pinBound = false, pinDate = null;
  const spotKey = (s) => `${s[1].toFixed(2)},${s[2].toFixed(2)}`;
  function pickWeatherSpots() {
    const g = AP.map.gl;
    const z = g && !AP.map.noGL ? g.getZoom() : 7.2;
    const b = g && !AP.map.noGL && g.getBounds ? g.getBounds() : null;
    const inB = (ll) => !b || b.contains(ll);
    let cand = [...SPOTS_MAIN];
    if (z >= 7.8) cand = cand.concat(SPOTS_REG);
    if (z >= 9.2 && b) {
      // Beim Reinzoomen automatisch lokale Orte, Gipfel, Seen, Hütten & Touren-Startorte dazunehmen!
      const sights = (AP.data?.sights || []).filter((s) => s.ll && inB(s.ll)).slice(0, 24).map((s) => [s.name, s.ll[0], s.ll[1], null]);
      const huts = (AP.data?.poi?.huts || []).filter((h) => inB([h[2], h[1]])).slice(0, 18).map((h) => [h[0], h[2], h[1], h[3] || null]);
      const tStarts = (AP.data?.tours || []).filter((t) => t.s && t.from && inB(t.s)).slice(0, 20).map((t) => [t.from.split(',')[0].trim(), t.s[0], t.s[1], t.mn || null]);
      cand = cand.concat(sights, huts, tStarts);
    }
    if (b && z >= 8.0) cand = cand.filter((s) => inB([s[1], s[2]]));
    // Platz pro Symbol nach echter Breite (Name) rechnen. Stösst es nur knapp an ein anderes, an den Bildrand oder an die
    // Kartenknöpfe, rückt es ein paar Pixel zur Seite, die Spitze zeigt weiter auf den Ort
    const small = !AP.wide(), wOf = (n) => (small ? 38 : 45) + Math.min(82, Math.max(22, n.length * 5.7));
    const W0 = g && !AP.map.noGL ? g.getContainer().clientWidth : innerWidth;
    const ctl = AP.$('.map-ctrls')?.getBoundingClientRect(), MAX = 16, L0 = small ? 6 : (AP.$('#panel')?.getBoundingClientRect().right || 0) + 6;
    // Unten nicht unter die Tagesleiste oder das Blatt
    const barY = small ? Math.min(...['.wx-days-bar', '#panel'].map((q) => { const r = AP.$(q)?.getBoundingClientRect(); return r?.height ? r.top : 1e4; })) : 1e4;
    const picked = [], pts = [], seen = new Set();
    pinDx.clear();
    for (const s of cand) {
      const k = spotKey(s);
      if (seen.has(k) || !s[0]) continue;
      if (g && !AP.map.noGL && g.project) {
        const p = g.project([s[1], s[2]]);
        if (p.y > barY) continue;
        const w = wOf(s[0]) / 2, near = pts.filter((q) => Math.abs(q.y - p.y) < 40);
        let dx = 0;
        if (p.x > L0 - 16 && p.x < W0 + 10) {
          const right = ctl && small && p.y - 44 < ctl.bottom && p.y > ctl.top ? ctl.left - 4 : W0 - 6;
          if (p.x - w < L0) dx = L0 + w - p.x; else if (p.x + w > right) dx = right - w - p.x;
          if (Math.abs(dx) > 34) dx = 0;
        }
        for (const q of near) { const o = q.w + w + 3 - Math.abs(q.x - (p.x + dx)); if (o > 0) dx += (p.x >= q.x0 ? 1 : -1) * o; }
        if (Math.abs(dx) > (near.length ? MAX : 34) || near.some((q) => q.w + w + 2 > Math.abs(q.x - (p.x + dx)))) continue;
        pts.push({ x: p.x + dx, x0: p.x, y: p.y, w });
        pinDx.set(k, Math.round(dx));
      }
      seen.add(k);
      picked.push(s);
      if (picked.length >= (AP.map.mobile ? 20 : 28)) break;
    }
    return picked;
  }
  function paintPin(s, w) {
    const k = spotKey(s);
    if (pinMap.has(k)) return pinMove(k, pinMap.get(k));
    if (!w || w.code == null) return;
    // Root-Element bleibt 100% frei von CSS-transform/animation (MapLibre positioniert es per transform!)
    const wrap = document.createElement('div');
    wrap.className = 'wx-pin-wrap';
    wrap.innerHTML = `<button type="button" class="wx-pin">${AP.wxIcon(w.code)}<span><b>${Math.round(w.tmax)}°</b><small>${AP.esc(s[0])}</small></span></button>`;
    wrap.querySelector('button').onclick = (e) => { e.stopPropagation(); AP.haptic(6); AP.app.go('weather', { ll: [s[1], s[2]], name: s[0], day: pinDate }); };
    // Pin sitzt mit Spitze über dem Ort -> der Ortsname der Karte bleibt lesbar
    pinMap.set(k, AP.map.addHtmlMarker(wrap, [s[1], s[2]], { anchor: 'bottom', offset: [0, -7] }));
    pinMove(k, pinMap.get(k));
  }
  // Merkt sich, ob man die Wetter-Symbole auf der Karte sehen will
  // 3.96: Bei aktivem Nebel, Wolken, Schnee oder Regenradar Wetter-Symbole ausblenden, damit die Karte übersichtlich bleibt
  const overlayBlocksPins = () => !!(AP.fog?.on || AP.clouds?.on || AP.snow?.on || AP.radar?.on);
  W.syncPins = () => {
    if (overlayBlocksPins()) {
      if (W.pinsOn) W.pins(false);
    } else if (AP.app?.view === 'weather' && W.pinPref() && !W.pinsOn) {
      W.pins(true);
    }
  };
  ['fog', 'clouds', 'snow', 'snow:off', 'radar'].forEach((ev) => AP.on(ev, () => W.syncPins()));

  W.pinPref = (v) => { if (v !== undefined) AP.store.set('wxPins', !!v); return AP.store.get('wxPins', true) !== false; };
  W.pins = async (on, date) => {
    const nextDate = date || pinDate || AP.isoDate(new Date());
    if (nextDate !== pinDate) { pinWxCache.clear(); pinMap.forEach((m) => m.remove()); pinMap.clear(); }
    pinDate = nextDate;
    if (on && overlayBlocksPins()) on = false;
    W.pinsOn = on;
    if (!on) {
      pinTok++;
      pinMap.forEach((m) => m.remove()); pinMap.clear();
      return;
    }
    if (!pinBound && AP.map.gl && !AP.map.noGL) {
      pinBound = true;
      AP.map.gl.on('moveend', () => {
        if (!W.pinsOn) return;
        clearTimeout(pinMoveT);
        pinMoveT = setTimeout(() => W.pinsOn && W.pins(true, pinDate), 240);
      });
    }
    const tok = ++pinTok;
    const spots = pickWeatherSpots();
    const keep = new Set(spots.map(spotKey));
    // Nur Pins entfernen, die nicht mehr im Ausschnitt/Declutter sind (kein Blinken!)
    for (const [k, m] of pinMap) if (!keep.has(k)) { m.remove(); pinMap.delete(k); }
    const now = Date.now(), need = [];
    for (const s of spots) {
      const c = pinWxCache.get(spotKey(s));
      if (c && now - c.t < 20 * 60e3) paintPin(s, c.w);
      else need.push(s);
    }
    if (!need.length) return;
    try {
      const res = await W.daily(need.map((s) => ({ ll: [s[1], s[2]], ele: s[3] })), pinDate);
      if (!W.pinsOn || tok !== pinTok) return;
      need.forEach((s, i) => {
        const w = res[i];
        if (!w || w.code == null) return;
        pinWxCache.set(spotKey(s), { w, t: Date.now() });
        paintPin(s, w);
      });
    } catch {
      // 4.23 Fallback: falls Open-Meteo kurz limitiert (429), regionale Wetterdaten (AP.where) erst nachladen und dann die Wetter-Symbole auf der Karte anzeigen
      if (!W.pinsOn || tok !== pinTok) return;
      if (AP.where?.load && !AP.where?.has?.(pinDate)) await AP.where.load().catch(() => {});
      if (!W.pinsOn || tok !== pinTok) return;
      let painted = 0;
      if (AP.where?.get && AP.where?.of) {
        for (const s of need) {
          const rid = AP.where.of([s[1], s[2]]), rw = rid && AP.where.day?.(rid, pinDate);
          if (rw && rw.code != null) {
            const tmax = s[3] >= 1200 ? (rw.high?.tmax ?? rw.low?.tmax ?? 0) : (rw.low?.tmax ?? rw.high?.tmax ?? 0);
            const w = { code: rw.code, tmax };
            paintPin(s, w);
            painted++;
          }
        }
      }
      if (!painted && !pinMap.size && AP.app.view === 'weather' && Date.now() - (W._pinMsg || 0) > 20e3) { W._pinMsg = Date.now(); AP.toast(navigator.onLine === false ? 'Kein Internet: Wetterkarte nicht verfügbar' : 'Wetterkarte gerade nicht erreichbar'); }
    }
  };
})();
