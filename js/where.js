/* Wo wird es schön? Wetter pro Wandergebiet (ein Ort im Tal, einer am Berg) für die nächsten Tage:
   als farbige Schweizer Karte, als Rangliste und als Tagesreihe für ein Gebiet. */
(function () {
  'use strict';
  const AP = window.AP;
  const WH = (AP.where = { list: [], on: false });
  const OM = 'https://api.open-meteo.com/v1/forecast';
  const KEY = 'whereWx', DAYS = 10;

  // ---------- Gebiete ----------
  const byId = new Map();
  WH.ready = fetch('data/regions.json').then((r) => r.json()).then((j) => {
    j.r.forEach((r) => {
      const all = r.g.flat();
      r.bb = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
      r.lo = { ll: [r.low[0], r.low[1]], ele: r.low[2], name: r.low[3] };
      r.hi = { ll: [r.high[0], r.high[1]], ele: r.high[2], name: r.high[3] };
      byId.set(r.id, r);
    });
    WH.list = j.r;
    return j.r;
  }).catch(() => []);
  WH.get = (id) => byId.get(id) || null;
  const inRing = (ring, x, y) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const inReg = (r, ll) => ll[0] >= r.bb[0] && ll[0] <= r.bb[2] && ll[1] >= r.bb[1] && ll[1] <= r.bb[3] && r.g.some((g) => inRing(g, ll[0], ll[1]));
  // Gebiet zu einem Punkt. Knapp neben der vereinfachten Grenze (Seeufer, Landesgrenze) gilt das nächste, höchstens 6 km entfernt.
  WH.of = (ll) => {
    if (!ll) return null;
    const hit = WH.list.find((r) => inReg(r, ll));
    if (hit) return hit.id;
    let best = null, bd = 6000;
    for (const r of WH.list) {
      if (ll[0] < r.bb[0] - 0.09 || ll[0] > r.bb[2] + 0.09 || ll[1] < r.bb[1] - 0.06 || ll[1] > r.bb[3] + 0.06) continue;
      for (const g of r.g) for (const p of g) { const d = AP.dist(ll, p); if (d < bd) { bd = d; best = r.id; } }
    }
    return best;
  };
  // Touren behalten ihr Gebiet (Start zählt), sonst wird für tausende Touren immer neu gerechnet
  WH.ofTour = (t) => (t._reg !== undefined && WH.list.length ? t._reg : WH.list.length ? (t._reg = WH.of(t.s)) : null);
  WH.km = (a, b) => { const x = byId.get(a), y = byId.get(b); return x && y ? AP.dist(x.c, y.c) / 1000 : 1e9; };

  // ---------- Prognose ----------
  const V = ['weather_code', 'temperature_2m_max', 'precipitation_sum', 'precipitation_probability_max', 'snowfall_sum', 'wind_gusts_10m_max', 'sunshine_duration', 'daylight_duration', 'cloud_cover_mean'];
  let wx = null, loading = null;
  const fresh = () => wx && Date.now() - wx.at < 45 * 60e3 && wx.days[0] === AP.isoDate(new Date());
  WH.failed = false; // letzter Abruf ging nicht und es gibt keinen brauchbaren alten Stand
  WH.load = async () => {
    await WH.ready;
    if (!WH.list.length) throw new Error('Gebiete fehlen');
    if (fresh()) return wx;
    if (loading) return loading;
    loading = (async () => {
      const P = WH.list.flatMap((r) => [r.lo, r.hi]);
      const q = new URLSearchParams({
        latitude: P.map((p) => p.ll[1].toFixed(3)).join(','), longitude: P.map((p) => p.ll[0].toFixed(3)).join(','),
        elevation: P.map((p) => p.ele).join(','), daily: V.join(','), timezone: 'Europe/Zurich', forecast_days: String(DAYS), models: AP.weather.MODELS
      });
      try {
        const d = await AP.fetchJSON(`${OM}?${q}`, { ttl: 45 * 60e3, timeout: 20000 });
        const pick = (x) => { const m = AP.weather.mix(x.daily); return V.map((k) => (m[k] || []).map((v) => (v == null ? null : Math.round(v * 10) / 10))); };
        const o = { at: Date.now(), days: d[0].daily.time, d: {} };
        WH.list.forEach((r, i) => { o.d[r.id] = [pick(d[2 * i]), pick(d[2 * i + 1])]; });
        wx = o; cache.clear();
        AP.store.set(KEY, o);
      } catch (e) {
        // Ohne Netz gilt der letzte Stand, solange er nicht älter als zwei Tage ist
        const s = AP.store.get(KEY, null);
        if (s?.days && Date.now() - s.at < 48 * 3600e3 && s.days.includes(AP.isoDate(new Date()))) { wx = s; wx.stale = true; cache.clear(); }
        else {
          // 4.24 Fallback über MET Norway (api.met.no, gratis & CORS *), falls Open-Meteo kurz limitiert (429)
          try {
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
            const days = Array.from({ length: 7 }, (_, i) => { const dt = new Date(); dt.setHours(12, 0, 0, 0); dt.setDate(dt.getDate() + i); return AP.isoDate(dt); });
            const o = { at: Date.now(), days, d: {}, src: 'metno' };
            // 10 geografisch verteilte Ankerpunkte abfragen, dann jedes Gebiet dem nächsten Anker zuordnen (schnell & leicht)
            const step = Math.max(1, Math.floor(WH.list.length / 10));
            const anchors = WH.list.filter((_, idx) => idx % step === 0).slice(0, 12);
            const fetched = new Map();
            await Promise.all(anchors.map(async (r) => {
              const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${r.hi.ll[1].toFixed(3)}&lon=${r.hi.ll[0].toFixed(3)}`;
              const j = await AP.fetchJSON(url, { ttl: 45 * 60e3, timeout: 12000 }).catch(() => null);
              const ts = j?.properties?.timeseries;
              if (!ts?.length) return;
              const byDay = new Map();
              for (const it of ts) {
                const iso = String(it.time || '').slice(0, 10);
                if (!days.includes(iso)) continue;
                const inst = it.data?.instant?.details || {};
                const nxt = it.data?.next_6_hours || it.data?.next_1_hours || {};
                const det = nxt.details || {};
                const arr = byDay.get(iso) || [];
                arr.push({
                  t: inst.air_temperature,
                  cc: inst.cloud_area_fraction,
                  w: (inst.wind_speed || 0) * 3.6,
                  mm: det.precipitation_amount || 0,
                  code: symToWmo(nxt.summary?.symbol_code)
                });
                byDay.set(iso, arr);
              }
              const mk = (eleDiff) => {
                const out = V.map(() => []);
                for (const iso of days) {
                  const arr = byDay.get(iso) || [];
                  const temps = arr.map((x) => x.t).filter(Number.isFinite);
                  const tmax = temps.length ? Math.max(...temps) - eleDiff * 0.006 : 2;
                  const ccs = arr.map((x) => x.cc).filter(Number.isFinite);
                  const cc = ccs.length ? ccs.reduce((a, b) => a + b, 0) / ccs.length : 50;
                  const mm = arr.reduce((a, x) => a + x.mm, 0);
                  const gust = Math.max(15, ...arr.map((x) => x.w * 1.45));
                  const code = arr.length ? Math.max(...arr.map((x) => x.code)) : 2;
                  const snow = code >= 71 && code <= 77 && tmax < 3 ? mm : 0;
                  const sunH = Math.max(0, Math.min(9.5, (1 - cc / 100) * 9.5));
                  out[0].push(code);
                  out[1].push(Math.round(tmax * 10) / 10);
                  out[2].push(Math.round(mm * 10) / 10);
                  out[3].push(mm >= 1 ? 70 : mm > 0.1 ? 35 : 10);
                  out[4].push(Math.round(snow * 10) / 10);
                  out[5].push(Math.round(gust));
                  out[6].push(Math.round(sunH * 3600));
                  out[7].push(9.5 * 3600);
                  out[8].push(Math.round(cc));
                }
                return out;
              };
              fetched.set(r.id, [mk(-400), mk(0)]);
            }));
            if (!fetched.size) throw e;
            for (const r of WH.list) {
              let best = null, bd = Infinity;
              for (const a of anchors) {
                if (!fetched.has(a.id)) continue;
                const d0 = AP.dist(r.c, a.c);
                if (d0 < bd) { bd = d0; best = a.id; }
              }
              if (best) o.d[r.id] = fetched.get(best);
            }
            wx = o; cache.clear();
            AP.store.set(KEY, o);
          } catch {
            WH.failed = true; throw e;
          }
        }
      }
      WH.failed = false;
      return wx;
    })().finally(() => { loading = null; });
    return loading;
  };
  WH.has = (iso) => !!wx?.days.includes(iso);
  WH.stand = () => (wx ? { at: wx.at, stale: !!wx.stale } : null);

  const cache = new Map();
  const KIND = { sun: ['Sonnig', 0], fair: ['Recht sonnig', 1], mix: ['Sonne und Wolken', 2], grey: ['Meist bewölkt', 3], rain: ['Regen', 61], snow: ['Schneefall', 73], storm: ['Gewitter', 95] };
  const h1 = (s) => (s == null ? null : s / 3600);
  // Ein Gebiet an einem Tag. Der Berg zählt mehr als das Tal, dort ist man unterwegs.
  // Auswahl: keines, ein Gebiet (id) oder mehrere (Set)
  const isSel = (sel, id) => (sel instanceof Set ? sel.has(id) : !!sel && sel === id);
  const selIds = (sel) => (sel instanceof Set ? [...sel] : sel ? [sel] : []);
  WH.day = (id, iso) => {
    const k = id + iso; if (cache.has(k)) return cache.get(k);
    const i = wx ? wx.days.indexOf(iso) : -1, D = wx?.d[id];
    if (i < 0 || !D) return null;
    const pt = (a) => ({ code: a[0][i], tmax: a[1][i], mm: a[2][i] || 0, pp: a[3][i], snow: a[4][i] || 0, gust: a[5][i] || 0, sun: h1(a[6][i]), light: h1(a[7][i]) || 10, cc: a[8]?.[i] ?? null });
    const low = pt(D[0]), high = pt(D[1]);
    if (high.sun == null && low.sun == null) return null;
    const fr = (p) => Math.max(0, Math.min(1, (p.sun ?? 0) / Math.max(6, p.light * 0.93)));
    const f = low.sun == null ? fr(high) : high.sun == null ? fr(low) : fr(high) * 0.72 + fr(low) * 0.28;
    const pp = Math.max(low.pp || 0, high.pp || 0), mm = Math.max(low.mm, high.mm), snow = Math.max(low.snow, high.snow), gust = Math.max(low.gust, high.gust);
    const wet = mm >= 4 || (mm >= 1.2 && pp >= 55);
    const kind = low.code >= 95 || high.code >= 95 ? 'storm' : wet ? (snow >= 1 && high.tmax < 3 ? 'snow' : 'rain') : f >= 0.6 ? 'sun' : f >= 0.43 ? 'fair' : f >= 0.2 ? 'mix' : 'grey';
    // Gewitter, Sturm und viel Regen: nie «schön», auch bei Sonne (js/judge.js)
    const { score, risk, warn } = AP.judge.region(f, { code: Math.max(low.code ?? 0, high.code ?? 0), gust, pp, mm, snow, wet, tmax: high.tmax });
    // Unten grau und oben Sonne (Nebelmeer, Hochnebel) oder umgekehrt. Weniger Sonne allein genügt nicht: Im Winter liegen viele Täler im Schatten der Berge
    const greyer = (a, b) => (b.sun ?? 0) - (a.sun ?? 0) >= 3 && (a.sun ?? 0) <= 3 && (a.cc == null || b.cc == null || (a.cc >= 50 && a.cc - b.cc >= 20));
    const split = greyer(low, high) ? 'up' : greyer(high, low) ? 'low' : null;
    const sun = Math.max(low.sun ?? 0, high.sun ?? 0);
    const r = { id, iso, low, high, f, sun, kind, score, risk, warn, split, pp, mm, snow, gust, wet, gale: risk === 'r' && gust >= AP.judge.LIMIT.gale, code: KIND[kind][1], txt: KIND[kind][0] };
    cache.set(k, r);
    return r;
  };
  WH.rank = (iso) => WH.list.map((r) => ({ r, w: WH.day(r.id, iso) })).filter((x) => x.w).sort((a, b) => b.w.score - a.w.score);
  // Sonne mit Sturm darf nicht wie ein schöner Tag aussehen
  WH.icon = (w, cls = 'wxi') => (w?.gale ? `<span class="${cls} gale">${AP.ic('wind', 22)}</span>` : AP.wxIcon(w?.code, cls));
  const hrs = (h) => (h < 0.75 ? 'kaum Sonne' : `${Math.round(h)} h Sonne`);
  WH.hrs = hrs;
  // Der ganze Tag in einem Satz, für den Einstieg
  // short: ohne Tag, wenn er schon darüber steht
  WH.lead = (iso, only, area, short) => {
    const rk = WH.rank(iso).filter((x) => !only || only.has(x.r.id)), im = area ? ' ' + area : ''; if (!rk.length) return '';
    const n = rk.filter((x) => WH.nice(x.w)).length, b = rk[0], d = dayName(iso), bad = b.w.risk === 'r';
    // Viel Sonne und trotzdem nicht «schön»: Dann regnet oder schneit es dazwischen
    const [dull, near] = b.w.f >= 0.43 ? ['wechselhaft', 'Am ehesten'] : ['eher grau', 'Am ehesten Sonne'];
    const who = `<button type="button" data-lead="${b.r.id}">${AP.esc(b.r.n)}</button>`;
    if (rk.length === 1) return `${who}: ${b.w.wet ? b.w.txt : hrs(b.w.sun)}${WH.why(b.w) ? ', ' + AP.esc(WH.why(b.w)) : ''}.`;
    if (short) {
      const A = area ? area[0].toUpperCase() + area.slice(1) : '';
      return bad ? `${A ? A + ' überall' : 'Überall'} ungünstig. Am ehesten: ${who}.` : !n ? `${A || 'Überall'} ${dull}. ${near}: ${who}.` : n === rk.length ? `${A ? A + ' überall' : 'Überall'} schön, am besten: ${who}.` : `${A ? A + ' in' : 'In'} ${n} von ${rk.length} Gebieten schön, am besten: ${who}.`;
    }
    return bad ? `${d} ist das Wetter${im || ' überall'} ungünstig. Am ehesten: ${who}.` : !n ? `${d} wird es${im || ' überall'} ${dull}. ${near}: ${who}.`
      : n === rk.length ? `${d} wird es${im || ''} überall schön, am besten: ${who}.`
        : `${d} wird es ${area ? area + ' ' : ''}in ${n} von ${rk.length} Gebieten schön, am besten: ${who}.`;
  };
  // Ein Satz, der sagt was zählt
  WH.why = (w) => {
    if (!w) return '';
    const p = w.warn.map((x) => x[1]);
    if (w.split === 'up') p.push('unten grau, oben Sonne'); else if (w.split === 'low') p.push('im Tal mehr Sonne als oben');
    if (!p.length && w.mm < 0.3 && w.pp < 30) p.push(w.gust < 35 ? 'trocken, wenig Wind' : 'trocken');
    return p.join(', ');
  };
  WH.nice = (w) => !!w && w.score >= AP.judge.NICE;
  // Die wichtigste Warnung für ein Gebiet: Wetter zuerst, im Winter dazu die Lawinenstufe (wenn das Bulletin schon da ist)
  WH.alert = (id, iso) => {
    const w = WH.day(id, iso), r = byId.get(id); if (!w || !r) return null;
    const av = AP.settings.season === 'winter' ? AP.avalanche?.peek?.(r.hi.ll, r.hi.ele, iso) : null, a = av?.n >= 3 ? [av.n >= 4 ? 'r' : 'y', `Lawinengefahr Stufe ${av.n}${av.outside ? ', Stand heute' : ''}`] : null;
    const l = [...w.warn, ...(a ? [a] : [])].sort((x, y) => (y[0] === 'r') - (x[0] === 'r'));
    return l.length ? { l: l[0][0], x: l.slice(0, 2).map((x) => x[1]).join(', ') } : null;
  };
  // Nirgends schön? Dann der nächste Tag, an dem es das in mindestens jedem achten Gebiet ist. null = der gewählte Tag ist gut genug, oder keiner ist besser
  WH.betterDay = (iso, only) => {
    const nice = (x) => { const l = WH.rank(x).filter((r) => !only || only.has(r.r.id)); return { n: l.filter((r) => WH.nice(r.w)).length, of: l.length }; };
    if (!WH.has(iso) || nice(iso).n) return null;
    for (let i = new Date().getHours() >= 13 ? 1 : 0; i < 7; i++) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); const x = AP.isoDate(d); if (x === iso || !WH.has(x)) continue; const a = nice(x); if (a.n >= Math.max(1, a.of / 8)) return { i, iso: x, ...a }; }
    return null;
  };
  // Sonnig, aber gefährlich: diese Gebiete würde man sonst vermissen oder falsch wählen
  WH.sunnyBad = (iso, only) => WH.rank(iso).filter((x) => (!only || only.has(x.r.id)) && x.w.risk === 'r' && x.w.f >= 0.45).sort((a, b) => b.w.f - a.w.f);
  // Sonnigeres Gebiet in der Nähe, wenn es im gewählten grau wird
  WH.better = (id, iso, n = 3, maxKm = 130) => {
    const me = WH.day(id, iso); if (!me || WH.nice(me)) return [];
    return WH.rank(iso).filter((x) => x.r.id !== id && x.w.score >= Math.max(AP.judge.NICE, me.score + 25) && WH.km(id, x.r.id) <= maxKm).slice(0, n);
  };

  // ---------- Farben: grau (keine Sonne) bis kräftig gelb (viel Sonne), Regen blau, Schnee hellblau-violett ----------
  const RAMP = [[0, 148, 166, 184], [0.2, 183, 194, 200], [0.4, 240, 224, 160], [0.62, 255, 208, 82], [0.85, 255, 172, 32], [1, 255, 150, 10]];
  WH.color = (w) => {
    if (!w) return '#CBD5E1';
    if (w.kind === 'storm' || w.gale) return '#8B6FE8';
    if (w.kind === 'rain') return w.mm >= 10 ? '#2F6FD6' : '#6DA2EC';
    if (w.kind === 'snow') return '#A9B6F7';
    let i = 1; while (i < RAMP.length - 1 && w.f > RAMP[i][0]) i++;
    const a = RAMP[i - 1], b = RAMP[i], t = Math.max(0, Math.min(1, (w.f - a[0]) / (b[0] - a[0])));
    return `rgb(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * t)).join(',')})`;
  };
  WH.legend = () => {
    return `<div class="wh-leg" aria-hidden="true"><span><i style="background:linear-gradient(90deg,#94A6B8,#F0E0A0 45%,#FFB020 85%)"></i>grau bis sonnig</span><span><i style="background:#6DA2EC"></i>Regen</span><span><i style="background:#A9B6F7"></i>Schnee</span><span><i style="background:#8B6FE8"></i>Sturm</span></div>`;
  };

  // ---------- Kleine Schweizer Karte im Blatt (Handy) ----------
  const BB = [5.93, 45.8, 10.52, 47.83];
  const mY = (la) => Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360));
  const VW = 1000, KX = VW / (BB[2] - BB[0]), KY = (KX * 180) / Math.PI, VH = Math.round((mY(BB[3]) - mY(BB[1])) * KY);
  const px = (p) => [(p[0] - BB[0]) * KX, (mY(BB[3]) - mY(p[1])) * KY];
  const pathOf = (r) => r._d || (r._d = r.g.map((g) => 'M' + g.map((p) => px(p).map((v) => v.toFixed(0)).join(' ')).join('L') + 'Z').join(''));
  WH.mapHtml = (iso, sel, only) => {
    const isIn = (r) => !only || only.has(r.id);
    const L = WH.list, W = L.map((r) => WH.day(r.id, iso));
    const best = new Set(WH.rank(iso).filter((x) => isIn(x.r)).slice(0, 3).filter((x) => WH.nice(x.w)).map((x) => x.r.id));
    const vis = thin(iso, sel, (r) => px(r.c), 92, only);
    return `<div class="wh-map" style="aspect-ratio:${VW}/${VH}">
      <svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="Schweizer Karte mit dem Wetter pro Gebiet">
        ${L.map((r, i) => `<path d="${pathOf(r)}" fill="${WH.color(W[i])}" data-reg="${r.id}" class="${isSel(sel, r.id) ? 'sel' : ''}${isIn(r) ? '' : ' out'}"><title>${AP.esc(r.n)}</title></path>`).join('')}
        ${selIds(sel).filter((id) => byId.get(id)).map((id) => `<path d="${pathOf(byId.get(id))}" class="ring"/>`).join('')}
      </svg>
      ${L.map((r, i) => { const [x, y] = px(r.c), w = W[i]; return !vis.has(r.id) ? '' : `<span class="wh-dot ${isSel(sel, r.id) ? 'sel' : ''} ${best.has(r.id) ? 'best' : ''}" style="left:${((x / VW) * 100).toFixed(1)}%;top:${((y / VH) * 100).toFixed(1)}%">${w ? WH.icon(w) : ''}<b class="num">${w ? Math.round(w.high.tmax) + '°' : ''}</b></span>`; }).join('')}
    </div>`;
  };

  // Kurzbild eines Tages: für ein Gebiet oder für die ganze Schweiz (mittleres Gebiet, dazu als Balken, in wie viel der Schweiz es schön wird)
  WH.dayPic = (iso, id, only) => {
    if (!WH.has(iso)) return { html: '', title: '' };
    const rk = id ? [] : WH.rank(iso).filter((x) => !only || only.has(x.r.id)), w = id ? WH.day(id, iso) : rk[rk.length >> 1]?.w;
    if (!w) return { html: '', title: '' };
    const part = id ? w.f : rk.filter((x) => WH.nice(x.w)).length / rk.length;
    return { icon: WH.icon(w), html: WH.icon(w) + `<i class="wh-bar"><u style="width:${Math.round(part * 100)}%"></u></i>`, title: id ? hrs(w.sun) : `Schön in ${Math.round(part * rk.length)} von ${rk.length} Gebieten` };
  };
  // Karte eines Gebiets in der Rangliste
  WH.cardHtml = ({ r, w }, k, sel, foot, tag) => `<button type="button" class="wh-r ${sel ? 'on' : ''}" data-reg="${r.id}" aria-pressed="${!!sel}" style="--c:${WH.color(w)}">
      <span class="wh-top"><i class="num">${k + 1}</i>${WH.icon(w)}<strong class="num">${Math.round(w.high.tmax)}°</strong></span>
      <b>${AP.esc(r.n)}</b><small>${hrs(w.sun)}${WH.why(w) ? ', ' + AP.esc(WH.why(w)) : ''}</small>
      ${sel ? `<span class="wh-ck">${AP.ic('check', 13)}</span>` : ''}${foot ? `<em class="num">${foot}</em>` : ''}${tag ? `<em class="wh-in">${tag}</em>` : ''}</button>`;
  const dayName = (iso) => { const off = Math.round((new Date(iso + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5); return off === 0 ? 'Heute' : off === 1 ? 'Morgen' : 'Am ' + new Date(iso + 'T12:00').toLocaleDateString('de-CH', { weekday: 'long' }); };
  // Auf kleinen Karten nur so viele Symbole, dass sich keine überdecken. Wichtig zuerst: gewähltes Gebiet, die schönsten, dann der Rest.
  const thin = (iso, sel, pos, min, only) => {
    const rk = WH.rank(iso).filter((x) => !only || only.has(x.r.id)), ids = rk.map((x) => x.r.id), order = [...new Set([...selIds(sel), ...ids.slice(0, 3), ids[ids.length - 1], ...ids].filter((x) => x && ids.includes(x)))], keep = [];
    order.forEach((id) => { const [x, y] = pos(byId.get(id)); if (keep.every((k) => Math.hypot(k.x - x, k.y - y) >= min)) keep.push({ id, x, y }); });
    return new Set(keep.map((k) => k.id));
  };
  WH.title = (iso, rk) => {
    const d = dayName(iso);
    return !rk.length ? 'Gebiete' : rk[0].w.risk === 'r' ? `${d} überall ungünstig, am ehesten hier` : WH.nice(rk[0].w) ? `${d} am schönsten` : `${d} ${rk[0].w.f >= 0.43 ? 'wechselhaft' : 'eher grau'}, am ehesten hier`;
  };

  // ---------- Tagesreihe für ein Gebiet: Symbol, Sonnenstunden als Balken ----------
  WH.weekHtml = (id, cur, n = 7) => {
    if (!wx) return '';
    // Ein alter Stand (ohne Netz) beginnt mit gestern: Vergangene Tage gehören nicht in die Auswahl
    const D = wx.days.filter((d) => d >= AP.isoDate(new Date())).slice(0, n).map((iso) => WH.day(id, iso)).filter(Boolean); if (!D.length) return '';
    const top = Math.max(...D.map((d) => d.score));
    return `<div class="wh-week" role="group" aria-label="Wetter der nächsten Tage">${D.map((d) => {
      const dt = new Date(d.iso + 'T12:00'), off = Math.round((dt - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5);
      return `<button type="button" class="wh-d ${d.iso === cur ? 'on' : ''} ${d.score === top && WH.nice(d) ? 'top' : ''}" data-whd="${off}" aria-label="${AP.esc(AP.fmtDay(dt))}: ${d.txt}, ${hrs(d.sun)}${WH.why(d) ? ', ' + AP.esc(WH.why(d)) : ''}">
        <em>${off === 0 ? 'Heute' : dt.toLocaleDateString('de-CH', { weekday: 'short' }).replace('.', '')}</em>${WH.icon(d)}<b class="num">${Math.round(d.high.tmax)}°</b><i class="wh-bar"><u style="width:${Math.max(6, Math.round(d.f * 100))}%;background:${WH.color(d)}"></u></i><small class="num ${d.risk === 'r' ? 'bad' : ''}">${d.gale ? 'Sturm' : d.kind === 'storm' ? 'Gewitter' : d.sun < 0.75 ? '0 h' : Math.round(d.sun) + ' h'}</small></button>`;
    }).join('')}</div>`;
  };

  // ---------- Grosse Karte: Gebiete einfärben ----------
  const SRC = 'where', L = ['where-fill', 'where-line', 'where-sel'];
  let cfg = null, marks = [];
  const fcOf = () => AP.map.fc(WH.list.map((r) => ({ type: 'Feature', properties: { id: r.id, color: WH.color(WH.day(r.id, cfg.iso)), sel: isSel(cfg.sel, r.id) ? 1 : 0, out: cfg.only && !cfg.only.has(r.id) ? 1 : 0 }, geometry: { type: 'MultiPolygon', coordinates: r.g.map((g) => [g]) } })));
  function draw() {
    const g = AP.map.gl;
    if (!g || AP.map.noGL || !g.getStyle?.()) return;
    if (!cfg) { L.forEach((l) => g.getLayer(l) && g.removeLayer(l)); if (g.getSource(SRC)) g.removeSource(SRC); return; }
    if (g.getSource(SRC)) g.getSource(SRC).setData(fcOf());
    else {
      g.addSource(SRC, { type: 'geojson', data: fcOf() });
      const under = AP.map.underLabels(), top = g.getLayer('tours-casing') ? 'tours-casing' : undefined;
      g.addLayer({ id: 'where-fill', type: 'fill', source: SRC, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0 } }, under);
      g.addLayer({ id: 'where-line', type: 'line', source: SRC, layout: { 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 9, 2], 'line-opacity': 0 } }, under);
      g.addLayer({ id: 'where-sel', type: 'line', source: SRC, filter: ['==', ['get', 'sel'], 1], layout: { 'line-join': 'round' }, paint: { 'line-color': '#0B63E5', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 1, 11, 0.45], 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 3, 9, 3.5, 12, 3] } }, top);
    }
    // Beim Hineinzoomen wird die Farbe blasser, dann zählt die Karte
    const o = cfg.outline ? 0 : cfg.soft ? cfg.soft : 0.76;
    g.setPaintProperty('where-fill', 'fill-opacity', o ? ['interpolate', ['linear'], ['zoom'], 7.5, ['case', ['==', ['get', 'out'], 1], 0.14, ['==', ['get', 'sel'], 1], Math.min(0.9, o + 0.1), cfg.sel?.size ? o * 0.72 : o], 9, ['case', ['==', ['get', 'out'], 1], 0.08, ['==', ['get', 'sel'], 1], 0.1, 0.42], 10.5, ['case', ['==', ['get', 'out'], 1], 0.04, 0.2]] : 0);
    g.setPaintProperty('where-line', 'line-opacity', o ? 0.75 : 0);
  }
  function drawMarks() {
    marks.forEach((m) => m.remove()); marks = [];
    if (!cfg || cfg.outline || cfg.soft || !AP.map.gl || AP.map.noGL) return;
    const best = new Set(WH.rank(cfg.iso).filter((x) => !cfg.only || cfg.only.has(x.r.id)).slice(0, 3).filter((x) => WH.nice(x.w)).map((x) => x.r.id));
    marks = WH.list.map((r) => {
      const w = WH.day(r.id, cfg.iso), el = document.createElement('div');
      el.className = 'wh-mk';
      el.innerHTML = `<button type="button" class="wh-pin ${isSel(cfg.sel, r.id) ? 'sel' : ''} ${best.has(r.id) ? 'best' : ''}" aria-label="${AP.esc(r.n)}">${w ? WH.icon(w) : ''}<b class="num">${w ? Math.round(w.high.tmax) + '°' : ''}</b><small>${AP.esc(r.n.split(/ & |, /)[0])}</small></button>`;
      const b = el.firstElementChild;
      b.onclick = (e) => { e.stopPropagation(); pick(r.id); };
      el.dataset.id = r.id;
      return AP.map.addHtmlMarker(el, r.c, {});
    });
    thinMarks();
  }
  function thinMarks() {
    const g = AP.map.gl; if (!marks.length || !g?.project) return;
    const vis = AP.wide() ? null : thin(cfg.iso, cfg.sel, (r) => { const p = g.project(r.c); return [p.x, p.y]; }, 33, cfg.only);
    marks.forEach((m) => { const e = m.getElement(), id = e.dataset.id; e.classList.toggle('gone', (!!vis && !vis.has(id)) || (!!cfg.only && !cfg.only.has(id))); });
  }
  // Legende direkt auf der Karte, solange die Gebiete farbig sind
  function mapLegend() {
    let b = document.getElementById('whMapLeg');
    if (!cfg || cfg.outline) { b?.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'whMapLeg'; b.className = 'wh-mapleg'; b.innerHTML = WH.legend(); document.body.appendChild(b); }
  }
  // In der Landesübersicht auf dem PC stehen die Gebietsnamen da. Die Städtenamen der Grundkarte würden sich damit überlagern.
  let hid = [];
  function towns() {
    const g = AP.map.gl; if (!g || AP.map.noGL || !g.getStyle?.()) return;
    const off = !!cfg && !cfg.outline && !cfg.soft && AP.wide() && g.getZoom() < 8.7;
    if (off === !!hid.length) return;
    if (!off) { hid.forEach((l) => g.getLayer(l) && g.setLayoutProperty(l, 'visibility', 'visible')); hid = []; return; }
    hid = g.getStyle().layers.filter((l) => l.type === 'symbol' && ['place', 'aerodrome_label', 'park', 'mountain_peak'].includes(l['source-layer']) && !/country/.test(l.id) && l.source !== 'peaks' && l.layout?.visibility !== 'none' && !['peaks', 'huts', 'pois2'].includes(l.id)).map((l) => l.id);
    hid.forEach((l) => g.setLayoutProperty(l, 'visibility', 'none'));
  }
  // Umkreis als Kreis auf der Karte
  let circ = null;
  function drawCirc() {
    const g = AP.map.gl; if (!g || AP.map.noGL || !g.getStyle?.()) return;
    const CL = ['where-circ-b', 'where-circ'];
    if (!circ) { CL.forEach((l) => g.getLayer(l) && g.removeLayer(l)); if (g.getSource('where-circ')) g.removeSource('where-circ'); return; }
    const dy = circ.km / 111.2, dx = dy / Math.cos(circ.ll[1] * Math.PI / 180), pts = Array.from({ length: 97 }, (_, i) => { const a = i / 96 * 2 * Math.PI; return [circ.ll[0] + dx * Math.cos(a), circ.ll[1] + dy * Math.sin(a)]; });
    const data = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } };
    if (g.getSource('where-circ')) return g.getSource('where-circ').setData(data);
    g.addSource('where-circ', { type: 'geojson', data });
    g.addLayer({ id: 'where-circ-b', type: 'line', source: 'where-circ', paint: { 'line-color': '#fff', 'line-width': 5, 'line-opacity': 0.8 } });
    g.addLayer({ id: 'where-circ', type: 'line', source: 'where-circ', paint: { 'line-color': '#0B63E5', 'line-width': 2.5, 'line-dasharray': [3, 2] } });
  }
  WH.circle = (c) => { if (!c && !circ) return; circ = c || null; AP.map.whenReady(drawCirc); };
  AP.on('view', (v) => { if (!['discover', 'weather'].includes(v)) WH.circle(null); });
  const pick = (id) => { AP.haptic?.(6); cfg?.onPick?.(id); };
  // o: { iso, sel, outline (nur Rand des gewählten Gebiets), soft (blasser, ohne Symbole), onPick }
  WH.layer = (o) => {
    if (!o && !cfg) return;
    cfg = o ? { ...o, iso: o.iso || AP.isoDate(new Date()) } : null;
    WH.on = !!cfg && !cfg.outline;
    document.body.classList.toggle('where-on', WH.on);
    AP.map.whenReady(() => { draw(); drawMarks(); towns(); mapLegend(); if (!WH._z) { WH._z = 1; AP.map.gl?.on?.('zoomend', () => { if (cfg || hid.length) towns(); if (cfg) thinMarks(); }); } });
  };
  AP.on('map:style', () => { hid = []; if (cfg) { draw(); towns(); } if (circ) drawCirc(); });
  AP.on('view', (v) => { if (!['discover', 'weather'].includes(v)) WH.layer(null); });
  // Antippen der Karte: Gebiet wählen (nur in der Landesübersicht, weiter innen gelten Orte und Gipfel)
  WH.tap = (ll) => {
    if (!WH.on || !cfg?.onPick || AP.map.gl.getZoom() > 9.6) return false;
    const r = WH.list.find((x) => inReg(x, ll));
    if (!r) return false;
    pick(r.id); return true;
  };

  // ---------- Ein Gebiet im Detail ----------
  WH.detail = async (id, iso) => {
    const r = byId.get(id); if (!r) return;
    await WH.load().catch(() => {});
    if (!WH.day(id, iso)) return AP.toast('Die Prognose für dieses Gebiet ist gerade nicht erreichbar');
    const winter = AP.settings.season === 'winter';
    let cur = iso;
    const body = () => {
      const w = WH.day(id, cur), dt = new Date(cur + 'T12:00');
      const col = (p, q, lbl) => `<div class="wh-pt"><small>${lbl} · ${AP.esc(q.name)}, ${AP.fmtNum(q.ele)} m</small><b class="num">${Math.round(p.tmax)}°</b><span>${hrs(p.sun ?? 0)}${p.gust >= 40 ? ` · Böen ${Math.round(p.gust)} km/h` : ''}</span></div>`;
      return `<div class="wh-det-day"><span class="wh-det-ic" style="--c:${WH.color(w)}">${WH.icon(w, 'wxi lg')}</span><div class="grow"><b>${AP.esc(AP.fmtDay(dt))}: ${w.txt}${w.gale ? ', aber Sturm' : ''}</b><p class="muted">${AP.esc(WH.why(w)) || hrs(w.sun)}</p></div></div>
        <div class="wh-pts">${col(w.low, r.lo, 'Tal')}${col(w.high, r.hi, 'Berg')}</div>`;
    };
    AP.modal(`
      <div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:8px"><div><h2 style="margin:0">${AP.esc(r.n)}</h2><p class="muted" style="margin:2px 0 0">${AP.esc(r.s)}</p></div><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div id="whDetDay">${body()}</div>
      <div id="whDetWeek">${WH.weekHtml(id, cur)}</div>
      <div id="whDetSnow"></div>
      <button class="btn primary block" id="whDetGo" style="margin-top:14px">${AP.ic('compass', 18)} Touren in diesem Gebiet</button>
      <p class="muted" style="margin:10px 2px 0;font-size:12px">Prognose über Open-Meteo, Balken = Anteil Sonne am Tag.${WH.stand()?.stale ? ` ${AP.offTxt('Wetterdienst')}, letzter Stand ` + AP.fmtTime(WH.stand().at) + ' Uhr.' : ''}</p>`, (c, close) => {
      const bind = () => AP.$$('[data-whd]', c).forEach((b) => (b.onclick = () => { const d = new Date(); d.setDate(d.getDate() + +b.dataset.whd); cur = AP.isoDate(d); AP.haptic?.(5); AP.$('#whDetDay', c).innerHTML = body(); AP.$('#whDetWeek', c).innerHTML = WH.weekHtml(id, cur); bind(); }));
      bind();
      AP.$('#whDetGo', c).onclick = () => { const off = Math.round((new Date(cur + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5); close(); AP.discover.inRegion(id, off); };
      if (winter) AP.snow.near(r.hi.ll, 3, 30).then((a) => { const b = AP.$('#whDetSnow', c); if (b && a.length) b.innerHTML = `<div class="label">Schnee gemessen</div>${AP.snow.nearHtml(a)}`; }).catch(() => {});
    });
  };
})();
