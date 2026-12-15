/* Wetter-Seite im Stil von MeteoSchweiz: Ort, jetzt, 48-h-Verlauf, 16 Tage, Bergwetter, Schnee, Karten */
(function () {
  'use strict';
  const AP = window.AP;
  const WV = (AP.wxview = {});
  const DIR = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];

  function chart(hours) {
    // Stündlicher Verlauf: Temperaturkurve, Regenbalken, Symbole
    const H = hours.slice(0, 48), cw = 46, w = H.length * cw, top = 30, ch = 70, rb = 34;
    const ts = H.map((h) => h.temp), mn = Math.min(...ts), mx = Math.max(...ts), r = Math.max(4, mx - mn);
    const y = (t) => top + (1 - (t - mn) / r) * ch;
    const pts = H.map((h, i) => [i * cw + cw / 2, y(h.temp)]);
    const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const area = `${path} L ${pts[pts.length - 1][0]} ${top + ch + 8} L ${pts[0][0]} ${top + ch + 8} Z`;
    const bars = H.map((h, i) => { const mm = Math.min(6, h.prec || 0); if (mm < 0.05) return ''; const bh = Math.max(2, (mm / 6) * rb); return `<rect x="${i * cw + 9}" y="${top + ch + 30 + rb - bh}" width="${cw - 18}" height="${bh}" rx="2" fill="${h.snow > 0.05 ? '#A78BFA' : '#3B82F6'}" opacity="${0.35 + Math.min(0.6, (h.pp ?? 50) / 160)}"/>`; }).join('');
    const days = H.map((h, i) => (h.hr === 0 && i ? `<line x1="${i * cw}" y1="0" x2="${i * cw}" y2="${top + ch + 30 + rb + 18}" stroke="#CBD5E1" stroke-dasharray="3 3"/><text x="${i * cw + 4}" y="12" class="cd">${AP.esc(AP.fmtDay(h.t))}</text>` : '')).join('');
    return `<div class="wx-chart"><div style="width:${w}px"><div class="wx-icons">${H.map((h) => `<span style="width:${cw}px">${AP.wxIcon(h.code, 'wxi sm' + (h.day1 === 0 ? ' night' : ''))}</span>`).join('')}</div><svg width="${w}" height="${top + ch + 30 + rb + 22}" viewBox="0 0 ${w} ${top + ch + 30 + rb + 22}">
      ${days}
      <path d="${area}" fill="url(#tg)"/><path d="${path}" fill="none" stroke="#F97316" stroke-width="2.4" stroke-linejoin="round"/>
      <defs><linearGradient id="tg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#FDBA74" stop-opacity=".45"/><stop offset="1" stop-color="#FDBA74" stop-opacity="0"/></linearGradient></defs>
      ${H.map((h, i) => `<text x="${i * cw + cw / 2}" y="${y(h.temp) - 8}" class="ct">${Math.round(h.temp)}°</text>`).join('')}
      ${bars}
      ${H.map((h, i) => `<text x="${i * cw + cw / 2}" y="${top + ch + 30 + rb + 16}" class="ch">${String(h.hr).padStart(2, '0')}</text>${h.prec >= 0.1 ? `<text x="${i * cw + cw / 2}" y="${top + ch + 26}" class="cp">${h.prec < 1 ? h.prec.toFixed(1) : Math.round(h.prec)}</text>` : ''}`).join('')}
    </svg></div></div>`;
  }

  WV.render = async (el, p = {}) => {
    const saved = AP.store.get('wxPlace', null);
    let place = p.ll ? { ll: p.ll, name: p.name || 'Gewählter Ort' } : saved || (AP.settings.origin ? { ll: AP.settings.origin.ll, name: AP.settings.origin.name } : { ll: [7.4474, 46.948], name: 'Bern' });
    if (p.ll) AP.store.set('wxPlace', place);
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:flex-start">
        <div><h1 style="margin:0" id="wvName">${AP.esc(place.name)}</h1><p class="sub" id="wvSub" style="margin:2px 0 0">Wetter</p></div>
        <div class="row" style="gap:6px"><button class="btn sm ghost" id="wvGps" aria-label="Mein Standort">${AP.ic('gps', 18)}</button><button class="btn sm ghost" id="wvSearch">${AP.ic('search', 18)} Ort</button></div>
      </div>
      <div class="qtiles">
        <button data-go="radar"><span class="qt-ic">${AP.ic('radar', 20)}</span><b>Regenradar</b></button>
        <button id="qtCams"><span class="qt-ic">${AP.ic('camera', 20)}</span><b>Webcams</b></button>
        <button data-go="avalanche"><span class="qt-ic">${AP.ic('avalanche', 20)}</span><b>Lawinen</b></button><button id="qtSnow"><span class="qt-ic">${AP.ic('snow', 20)}</span><b>Schnee</b></button>
      </div>
      <div id="wvBody"><div class="skeleton sk-card" style="height:120px"></div><div class="skeleton sk-card" style="height:200px"></div></div>`;
    const qs = AP.$('#qtSnow', el); if (qs) qs.onclick = () => { AP.app.go('map'); setTimeout(() => { AP.panel.set('peek'); AP.snow.toggle(true); }, 300); };
    AP.$('#qtCams', el).onclick = () => AP.app.go('webcams', { ll: place.ll, name: place.name });
    AP.$('#wvSearch', el).onclick = () => AP.search.pick('Wetter für …', (r) => WV.render(el, { ll: r.ll, name: r.name }));
    AP.$('#wvGps', el).onclick = async () => { const me = await AP.map.locate(false); if (me) WV.render(el, { ll: me.ll, name: 'Mein Standort' }); };
    AP.map.flyTo(place.ll, 9.5);
    const ele = await AP.place.height(place.ll);
    let f;
    try { f = await AP.weather.forecast(place.ll, ele); }
    catch { AP.$('#wvBody', el).innerHTML = `<div class="card muted">${navigator.onLine === false ? 'Kein Internet: Wetter kann nicht geladen werden.' : 'Wetter gerade nicht verfügbar. Bitte später nochmals versuchen.'}</div>`; return; }
    if (AP.app.view !== 'weather') return;
    AP.$('#wvSub', el).textContent = ele ? `${AP.fmtNum(ele)} m ü. M.` : 'Wetter';
    const c = f.cur || {};
    const today = f.days[0];
    // Stunden der Prognose sind Schweizer Ortszeit (timezone=Europe/Zurich), also auch «jetzt» in Schweizer Zeit vergleichen
    const nowIso = (c.time || AP.zrh().iso).slice(0, 13);
    const nowIdx = Math.max(0, f.hours.findIndex((h) => h.t.slice(0, 13) >= nowIso));
    const next = f.hours.slice(nowIdx, nowIdx + 48);
    const winter = AP.settings.season === 'winter' || (c.snow_depth || 0) > 0.02;
    const warn = [];
    const n24 = next.slice(0, 24);
    if (n24.some((h) => h.code >= 95)) warn.push(['danger', 'alert', 'Gewitter möglich in den nächsten 24 Stunden']);
    const g = Math.max(...n24.map((h) => h.gust || 0));
    if (g >= 70) warn.push(['danger', 'wind', `Sturmböen bis ${Math.round(g)} km/h`]); else if (g >= 50) warn.push(['warn', 'wind', `Starke Böen bis ${Math.round(g)} km/h`]);
    const sn = n24.reduce((a, h) => a + (h.snow || 0), 0);
    if (sn >= 5) warn.push(['info', 'snow', `${Math.round(sn)} cm Neuschnee in 24 h erwartet`]);
    AP.$('#wvBody', el).innerHTML = `
      <div class="wx-hero">
        ${AP.wxIcon(c.weather_code, 'wxi xl' + (c.is_day === 0 ? ' night' : ''))}
        <div class="grow"><div class="wx-temp num">${Math.round(c.temperature_2m)}°</div><div>${AP.esc(AP.wxText(c.weather_code))}</div>
        <div class="muted">gefühlt ${Math.round(c.apparent_temperature)}° · Wind ${Math.round(c.wind_speed_10m)} km/h ${DIR[Math.round((c.wind_direction_10m || 0) / 45) % 8]}${c.wind_gusts_10m >= 30 ? `, Böen ${Math.round(c.wind_gusts_10m)}` : ''}</div></div>
        <div class="wx-hl num"><b>${Math.round(today.tmax)}°</b><span>${Math.round(today.tmin)}°</span></div>
      </div>
      ${warn.map(([k, ic, t]) => `<div class="notice ${k}" style="margin-top:8px">${AP.ic(ic)}<span>${t}</span></div>`).join('')}
      <div class="label">Genaue Prognose <span class="muted" style="text-transform:none;font-weight:500">· Tag und Uhrzeit wählen</span></div>
      <div id="wvAt"></div>
      <div class="label">Nächste 48 Stunden <span class="muted" style="text-transform:none;font-weight:500">· Regen in mm</span></div>
      <div class="card" style="padding:10px 0 8px">${chart(next)}</div>
      <div class="label">16 Tage</div>
      <div class="card days16">${f.days.map((d, i) => {
        const all = f.days, lo = Math.min(...all.map((x) => x.tmin)), hi = Math.max(...all.map((x) => x.tmax)), span = Math.max(1, hi - lo);
        return `<div class="d16 ${i > 9 ? 'far' : ''}" data-day="${d.date}" role="button"><span class="dn">${i === 0 ? 'Heute' : i === 1 ? 'Morgen' : new Date(d.date).toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric' })}</span>${AP.wxIcon(d.code)}<span class="pp num">${d.pp >= 20 ? Math.round(d.pp) + '%' : ''}</span><span class="num lo">${Math.round(d.tmin)}°</span><span class="bar"><i style="left:${((d.tmin - lo) / span) * 100}%;right:${100 - ((d.tmax - lo) / span) * 100}%"></i></span><span class="num hi">${Math.round(d.tmax)}°</span></div>`;
      }).join('')}<p class="muted" style="margin:8px 0 0">Ab Tag 10 nur noch Tendenz.</p></div>
      <div class="label">Für Berg und Tour</div>
      <div class="grid2">
        <div class="card mini"><small>Nullgradgrenze heute</small><b class="num">${(() => { const v = f.hours.filter((h) => h.day === today.date && h.hr >= 10 && h.hr <= 16).map((h) => h.fl).filter(Number.isFinite); return v.length ? AP.fmtNum(Math.round(Math.max(...v) / 50) * 50) + ' m' : '–'; })()}</b></div>
        <div class="card mini"><small>Sonne heute</small><b class="num">${today.sun != null ? (today.sun / 3600).toFixed(1) + ' h' : '–'}</b></div>
        <div class="card mini"><small>Sonnenaufgang / -untergang</small><b class="num">${AP.fmtTime(today.sunrise)} / ${AP.fmtTime(today.sunset)}</b></div>
        <div class="card mini"><small>UV-Index</small><b class="num">${today.uv != null ? Math.round(today.uv) : '–'}</b></div>
        ${(() => {
          const day = f.hours.filter((h) => h.day === today.date && h.hr >= 8 && h.hr <= 20);
          const g = Math.max(0, ...day.map((h) => h.gust || 0));
          const w = day.map((h) => h.w700).filter(Number.isFinite), wm = w.length ? Math.max(...w) : null;
          const wi = wm != null ? day.find((h) => h.w700 === wm) : null;
          const th = AP.weather.thunder(day);
          return `<div class="card mini ${g >= 60 ? 'warn' : ''}"><small>Böen heute (bis)</small><b class="num">${Math.round(g)} km/h</b></div>
            <div class="card mini ${wm >= 60 ? 'warn' : ''}"><small>Höhenwind ca. 3000 m</small><b class="num">${wm != null ? `${Math.round(wm)} km/h ${DIR[Math.round((wi?.d700 || 0) / 45) % 8]}` : '–'}</b></div>
            <div class="card mini ${th.lvl >= 2 ? 'warn' : ''}" style="grid-column:1 / -1"><small>Gewitterrisiko heute</small><b>${th.text}</b><span class="muted" style="font-size:12px">${th.code ? 'Gewitter in der Prognose. ' : ''}CAPE bis ${AP.fmtNum(th.cape)} J/kg${th.lvl >= 2 ? '. Touren früh beenden, Grate und Gipfel am Nachmittag meiden.' : ''}</span></div>`;
        })()}
      </div>
      <div id="wvSnow"></div>
      <div class="label">Regen in den nächsten Stunden</div>
      <div class="card nc" id="wvRain"><div class="skeleton" style="height:46px"></div></div>
      <div class="row" style="gap:8px;margin-top:10px"><button class="btn block" data-go="radar">${AP.ic('radar', 18)} Regenradar</button><button class="btn block" id="wvMap">${AP.ic('map', 18)} Wetter der Regionen</button></div>
      <p class="muted" style="margin-top:12px">Prognose: ${AP.esc(f.model)} über Open-Meteo. Offizielle Warnungen: <a href="https://www.meteoschweiz.admin.ch" target="_blank" rel="noopener">MeteoSchweiz</a>.</p>`;
    AP.wxat.mount(AP.$('#wvAt', el), f, ele);
    AP.$$('[data-day]', el).forEach((b) => (b.onclick = () => AP.wxat.select(b.dataset.day, 12)));
    AP.$('#wvMap', el).onclick = () => { AP.panel.set('peek'); AP.map.gl.easeTo({ center: [8.23, 46.8], zoom: 7.2, pitch: 0, bearing: 0 }); AP.weather.pins(true); AP.toast('Wetter heute in den Regionen'); };
    AP.weather.nowcast(place.ll).then((nc) => { const b = AP.$('#wvRain', el); if (b) b.innerHTML = AP.weather.nowcastHtml(nc); }).catch(() => { const b = AP.$('#wvRain', el); if (b) b.innerHTML = '<p class="muted">Gerade nicht erreichbar.</p>'; });
    if (winter) AP.snow.near(place.ll).then((arr) => { const b = AP.$('#wvSnow', el); if (b && arr.length) b.innerHTML = `<div class="label">Schnee in der Nähe</div>${AP.snow.nearHtml(arr)}`; }).catch(() => {});
  };
})();
