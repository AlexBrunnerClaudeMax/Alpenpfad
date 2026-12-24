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

  // 3.64: Tag für die Wetterkarte wählen («wo scheint am Samstag die Sonne?»)
  const dayList = (n = 7) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return { iso: AP.isoDate(d), lbl: i === 0 ? 'Heute' : i === 1 ? 'Morgen' : d.toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric' }) }; });
  // Der in «Entdecken» gewählte Tag gilt auch hier, und umgekehrt
  const mapDay = () => { const L = dayList(), d = WV.day || (AP.discover?.date ? AP.isoDate(AP.discover.date()) : null); return (WV.day = L.find((x) => x.iso === d) ? d : L[0].iso); };
  const dayChips = () => dayList().map((d) => `<button type="button" class="chip sm ${d.iso === mapDay() ? 'on' : ''}" data-wd="${d.iso}">${AP.where.dayPic(d.iso).icon || ''}<span>${d.lbl}</span></button>`).join('');
  const dayCards = () => dayList().map((d) => { const dt = new Date(d.iso + 'T12:00'); return `<button type="button" class="day-card ${d.iso === mapDay() ? 'on' : ''} ${[0, 6].includes(dt.getDay()) ? 'we' : ''}" data-wd="${d.iso}"><em>${/Heute|Morgen/.test(d.lbl) ? d.lbl : dt.toLocaleDateString('de-CH', { weekday: 'short' }).replace('.', '')}</em><b>${dt.getDate()}</b><span class="dc-wx" title="${AP.where.dayPic(d.iso).title}">${AP.where.dayPic(d.iso).html}</span></button>`; }).join('');
  const bindDays = (root) => AP.$$('[data-wd]', root).forEach((b) => (b.onclick = () => {
    AP.haptic(5);
    WV.day = b.dataset.wd;
    AP.discover?.setDay?.(Math.round((new Date(WV.day + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5));
    AP.$$('[data-wd]').forEach((x) => x.classList.toggle('on', x.dataset.wd === WV.day));
    if (AP.weather.pinPref()) AP.weather.pins(true, WV.day); else if (!AP.store.get('wxReg', true)) AP.weather.pins(AP.weather.pinPref(true), WV.day);
    WV.regions(); WV._sync?.();
  }));
  // schwebende Tagesreihe über dem eingeklappten Blatt (nur Handy, nur Wetterkarte)
  WV.dayBar = (on) => {
    let b = document.getElementById('wxDays');
    if (!on) { b?.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'wxDays'; b.className = 'wx-days-bar chips scroll'; document.body.appendChild(b); }
    b.innerHTML = dayChips();
    bindDays(b);
  };
  AP.on('view', (v) => { if (v !== 'weather') WV.dayBar(false); });
  AP.on('trip', () => { if (AP.app.view === 'weather' && !WV.cur) WV.regions(); });
  // Gebiete in Wetterfarben hinter den Orten: man sieht auf einen Blick, wo es schön wird.
  // Wolken, Nebel und Schnee haben eigene Farben, darum treten die Gebiete dann zurück.
  WV.regions = () => {
    const el = AP.$('#view'), W = AP.where;
    if (AP.app.view !== 'weather') return;
    W.circle(WV.cur ? null : AP.discover.ring());
    if (WV.cur || !AP.store.get('wxReg', true) || AP.clouds?.on || AP.fog?.on || AP.snow?.on) W.layer(null);
    else W.layer(W.has(mapDay()) ? { iso: mapDay(), soft: 0.58 } : null);
    const box = AP.$('#wvRank', el); if (!box || !W.has(mapDay())) return;
    const rk = W.rank(mapDay()).slice(0, 10), inR = AP.discover.regionsIn();
    box.innerHTML = `<div class="wh-head"><b>${W.title(mapDay(), rk)}</b>${inR ? '<small class="muted">Ganze Schweiz</small>' : ''}</div><div class="wh-strip">${rk.map((x, k) => W.cardHtml(x, k, false, '', inR?.has(x.r.id) ? (AP.discover.ring() ? 'In deinem Umkreis' : 'Deine Region') : '')).join('')}</div>`;
    AP.$$('[data-reg]', box).forEach((b) => (b.onclick = () => { AP.haptic(5); W.detail(b.dataset.reg, mapDay()); }));
  };

  // Alte Standard-Ort-Speicherung einmalig entfernen, damit kein Ort voreingestellt ist
  try { localStorage.removeItem('ap2_wxPlace'); } catch {}
  WV.cur = null;

  WV.render = async (el, p = {}) => {
    const tok = (WV._tok = (WV._tok || 0) + 1);
    const stale = () => tok !== WV._tok || !el.isConnected;
    if (p.clear) WV.cur = null;
    const place = p.ll ? { ll: p.ll, name: p.name || 'Gewählter Ort' } : null;
    WV.cur = place;
    let ele = null;
    const layersHtml = `
      <div class="label">Auf der Karte zeigen</div>
      <div class="wx-tools-grid" id="wvLayers" style="margin-top:0">
        <button class="wx-tool" data-go="radar"><span class="wt-ic">${AP.ic('radar', 20)}</span><b>Regenradar</b><small>Live & Prognose</small></button>
        <label class="wx-tool ${AP.clouds?.on ? 'on' : ''}"><input type="checkbox" id="wvCloudsOn" ${AP.clouds?.on ? 'checked' : ''}><span class="wt-ic">${AP.ic('cloud', 20)}</span><b>Wolken</b><small>${AP.clouds?.on ? 'Auf Karte aktiv' : 'Bewölkung 48 h'}</small></label>
        <label class="wx-tool ${AP.fog?.on ? 'on' : ''}"><input type="checkbox" id="wvFogOn" ${AP.fog?.on ? 'checked' : ''}><span class="wt-ic">${AP.ic('fog', 20)}</span><b>Nebel</b><small>${AP.fog?.on ? 'Auf Karte aktiv' : 'Wo er liegt'}</small></label>
        <label class="wx-tool ${AP.snow?.on ? 'on' : ''}"><input type="checkbox" id="wvSnowOn" ${AP.snow?.on ? 'checked' : ''}><span class="wt-ic">${AP.ic('snow', 20)}</span><b>Schnee live</b><small>${AP.snow?.on ? 'Auf Karte aktiv' : 'Messstationen'}</small></label>
        <label class="wx-tool ${AP.weather.pinPref() ? 'on' : ''}"><input type="checkbox" id="wvPinsOn" ${AP.weather.pinPref() ? 'checked' : ''}><span class="wt-ic">${AP.ic('sun', 20)}</span><b>Wetter-Symbole</b><small>${AP.weather.pinPref() ? 'Auf Karte sichtbar' : 'Ausgeblendet'}</small></label>
        ${!place ? `<label class="wx-tool ${AP.store.get('wxReg', true) ? 'on' : ''}"><input type="checkbox" id="wvRegOn" ${AP.store.get('wxReg', true) ? 'checked' : ''}><span class="wt-ic">${AP.ic('map', 20)}</span><b>Gebiete</b><small>In Wetterfarben</small></label>` : ''}
        ${!place ? `<label class="wx-tool ${AP.webcams?.on ? 'on' : ''}"><input type="checkbox" id="wvCamsOn" ${AP.webcams?.on ? 'checked' : ''}><span class="wt-ic">${AP.ic('camera', 20)}</span><b>Webcams</b><small>${AP.webcams?.on ? 'Auf Karte aktiv' : 'Auf Karte zeigen'}</small></label>` : ''}
        <button class="wx-tool" data-go="avalanche"><span class="wt-ic">${AP.ic('avalanche', 20)}</span><b>Lawinen</b><small>SLF Bulletin</small></button>
      </div>
      <div id="wvFogCtrl" class="card wx-fog-box ${AP.fog?.on ? '' : 'hidden'}"></div>`;
    const bindCommon = () => {
      const renderFogCtrl = () => {
        const box = AP.$('#wvFogCtrl', el); if (!box) return;
        const on = !!AP.fog?.on;
        box.classList.toggle('hidden', !on);
        if (!on) return;
        const top = AP.fog?.curTop?.();
        const rel = top && ele ? (ele > top + 80 ? ' · dein Ort liegt darüber' : ele < top - 80 ? ' · dein Ort liegt im Nebel' : ' · nahe der Nebelgrenze') : '';
        box.innerHTML = `<div class="muted" style="font-size:12.5px;margin-bottom:6px">${top ? `Obergrenze ca. <b>${AP.fmtNum(top)} m</b>${AP.fog.manual ? ' (von Hand)' : ''}${rel}` : 'Nebelprognose wird geladen…'}</div>
          <div class="row" style="gap:6px;flex-wrap:wrap"><button class="chip sm" id="wvFDown">−100 m</button><button class="chip sm" id="wvFUp">+100 m</button>${AP.fog.manual ? '<button class="chip sm" id="wvFAuto">Prognose</button>' : ''}<button class="chip sm" id="wvFMap">${AP.ic('map', 13)} Karte zeigen</button></div>`;
        AP.$('#wvFDown', box).onclick = () => AP.fog.nudge(-100);
        AP.$('#wvFUp', box).onclick = () => AP.fog.nudge(100);
        const fa = AP.$('#wvFAuto', box); if (fa) fa.onclick = () => AP.fog.resetManual();
        AP.$('#wvFMap', box).onclick = () => AP.panel.set('peek');
      };
      const syncWxLayers = () => {
        if (!el.isConnected || AP.app.view !== 'weather') return;
        const cl = AP.$('#wvCloudsOn', el), fg = AP.$('#wvFogOn', el), sn = AP.$('#wvSnowOn', el), cm = AP.$('#wvCamsOn', el);
        if (cl) { cl.checked = !!AP.clouds?.on; cl.closest('.wx-tool')?.classList.toggle('on', !!AP.clouds?.on); const s = cl.closest('.wx-tool')?.querySelector('small'); if (s) s.textContent = AP.clouds?.on ? 'Auf Karte aktiv' : 'Bewölkung 48 h'; }
        if (fg) { fg.checked = !!AP.fog?.on; fg.closest('.wx-tool')?.classList.toggle('on', !!AP.fog?.on); const s = fg.closest('.wx-tool')?.querySelector('small'); if (s) s.textContent = AP.fog?.on ? 'Auf Karte aktiv' : 'Wo er liegt'; }
        if (sn) { sn.checked = !!AP.snow?.on; sn.closest('.wx-tool')?.classList.toggle('on', !!AP.snow?.on); const s = sn.closest('.wx-tool')?.querySelector('small'); if (s) s.textContent = AP.snow?.on ? 'Auf Karte aktiv' : 'Messstationen'; }
        if (cm) { cm.checked = !!AP.webcams?.on; cm.closest('.wx-tool')?.classList.toggle('on', !!AP.webcams?.on); const s = cm.closest('.wx-tool')?.querySelector('small'); if (s) s.textContent = AP.webcams?.on ? 'Auf Karte aktiv' : 'Auf Karte zeigen'; }
        const pn = AP.$('#wvPinsOn', el), pOn = AP.weather.pinPref();
        if (pn) { pn.checked = pOn; pn.closest('.wx-tool')?.classList.toggle('on', pOn); const s = pn.closest('.wx-tool')?.querySelector('small'); if (s) s.textContent = pOn ? 'Auf Karte sichtbar' : 'Ausgeblendet'; }
        WV.regions();
        renderFogCtrl();
      };
      if (!WV._syncBound) {
        WV._syncBound = true;
        ['fog', 'clouds', 'snow', 'snow:off', 'webcams'].forEach((ev) => AP.on(ev, () => WV._sync?.()));
      }
      WV._sync = syncWxLayers;
      AP.$('#wvCloudsOn', el).onchange = async (e) => { await AP.clouds.toggle(e.target.checked); if (e.target.checked && !AP.wide()) AP.panel.set('peek'); };
      AP.$('#wvFogOn', el).onchange = async (e) => { await AP.fog.toggle(e.target.checked); renderFogCtrl(); };
      AP.$('#wvSnowOn', el).onchange = async (e) => {
        await AP.snow.toggle(e.target.checked);
        if (e.target.checked && place) {
          AP.snow.near(place.ll).then((arr) => { const b = AP.$('#wvSnow', el); if (b && arr.length) b.innerHTML = `<div class="label">Schnee in der Nähe</div>${AP.snow.nearHtml(arr)}`; }).catch(() => {});
        }
      };
      renderFogCtrl();
      const wvCams = AP.$('#wvCamsOn', el);
      if (wvCams) wvCams.onchange = (e) => { AP.webcams.toggle(e.target.checked); syncWxLayers(); if (e.target.checked && !AP.wide()) AP.panel.set('peek'); };
      const wvReg = AP.$('#wvRegOn', el);
      if (wvReg) wvReg.onchange = (e) => { AP.store.set('wxReg', e.target.checked); wvReg.closest('.wx-tool')?.classList.toggle('on', e.target.checked); WV.regions(); if (e.target.checked && !AP.wide()) AP.panel.set('peek'); };
      const wvPins = AP.$('#wvPinsOn', el);
      if (wvPins) wvPins.onchange = (e) => { AP.weather.pins(AP.weather.pinPref(e.target.checked)); syncWxLayers(); };
      AP.$('#wvSearch', el).onclick = () => AP.search.pick('Wetter für …', (r) => AP.app.go('weather', { ll: r.ll, name: r.name }));
      AP.$('#wvGps', el).onclick = async () => { const me = await AP.map.locate(false); if (me && AP.app.view === 'weather') AP.app.go('weather', { ll: me.ll, name: 'Mein Standort' }); };
      return renderFogCtrl;
    };

    // Zuerst direkt die Schweizer Wetterkarte mit den grossen Orten zeigen – Blatt sauber unten zum Hochziehen (ohne Regionen-Raster)
    if (!place) {
      WV.day = null; // gleicher Tag wie in «Entdecken»
      el.innerHTML = `
        <div class="row" style="justify-content:space-between;align-items:center">
          <div><h1 style="margin:0;font-size:22px">Wetter</h1><p class="sub" style="margin:2px 0 0">Ort auf der Karte antippen oder suchen</p></div>
          <button class="icon-btn sm" id="wvPull" aria-label="Einstellungen öffnen" title="Hochziehen">${AP.ic('sliders', 16)}</button>
        </div>
        <div class="row" style="gap:8px;margin:12px 0 10px">
          <button class="btn primary grow" id="wvGps">${AP.ic('gps', 18)} Mein Standort</button>
          <button class="btn grow" id="wvSearch">${AP.ic('search', 18)} Ort suchen</button>
        </div>
        <div class="day-strip wh-days" id="wvDays">${dayCards()}</div>
        <div id="wvTrip" style="margin-top:12px"></div>
        <div id="wvRank" class="wv-rank"></div>
        ${layersHtml}`;
      bindCommon();
      bindDays(AP.$('#wvDays', el));
      WV.dayBar(!AP.wide());
      AP.trip.card(AP.$('#wvTrip', el), { day: false });
      AP.$('#wvPull', el).onclick = () => AP.panel.set(AP.panel.get() === 'peek' ? 'half' : 'peek');
      AP.map.showCH?.(600);
      AP.weather.pins(AP.weather.pinPref(), mapDay());
      WV.regions();
      // Prognose der Gebiete laden, dann Tagesreihe und Rangliste füllen
      AP.where.load().then(() => { if (stale()) return; const d = AP.$('#wvDays', el); if (d) { d.innerHTML = dayCards(); bindDays(d); } if (document.getElementById('wxDays')) WV.dayBar(true); WV.regions(); }).catch(() => {});
      return;
    }
    AP.weather.pins(AP.weather.pinPref());
    AP.where.layer(null);

    WV.dayBar(false);
    if (!AP.wide() && AP.panel.get() === 'peek') AP.panel.set('half');
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px">
        <div class="grow" style="min-width:0"><button class="back" id="wvAll" style="margin:0 0 2px">${AP.ic('back', 16)} Wetterkarte</button><h1 style="margin:0" id="wvName">${AP.esc(place.name)}</h1><p class="sub" id="wvSub" style="margin:2px 0 0">Wetter</p></div>
        <div class="row" style="gap:6px;flex:none"><button class="btn sm ghost" id="wvGps" aria-label="Mein Standort">${AP.ic('gps', 18)}</button><button class="btn sm ghost" id="wvSearch">${AP.ic('search', 18)} Ort</button></div>
      </div>
      <div id="wvBody" style="margin-top:10px"><div class="skeleton sk-card" style="height:120px"></div><div class="skeleton sk-card" style="height:200px"></div></div>
      ${layersHtml}`;
    const renderFogCtrl = bindCommon();
    AP.$('#wvAll', el).onclick = () => AP.app.go('weather', {});
    AP.map.flyTo(place.ll, 9.5);
    // Höhe und Wetter parallel laden -> doppelt so schnell!
    const [eleRes, fRes] = await Promise.all([
      AP.place.height(place.ll).catch(() => null),
      AP.weather.forecast(place.ll, null).catch(() => null)
    ]);
    if (stale()) return;
    ele = eleRes;
    renderFogCtrl();
    let f = fRes;
    if (!f) { AP.$('#wvBody', el).innerHTML = `<div class="card muted">${navigator.onLine === false ? 'Kein Internet: Wetter kann nicht geladen werden.' : 'Wetter gerade nicht verfügbar.'}<div style="margin-top:10px"><button class="btn sm" id="wvAgain">Nochmals versuchen</button></div></div>`; AP.$('#wvAgain', el).onclick = () => WV.render(el, p); return; }
    if (AP.app.view !== 'weather') return;
    WV._stand = AP.weather.standHtml(f);
    AP.$('#wvSub', el).textContent = ele ? `${AP.fmtNum(ele)} m ü. M.` : 'Wetter';
    const c = f.cur || {};
    const today = f.days[0];
    // Stunden der Prognose sind Schweizer Ortszeit (timezone=Europe/Zurich), also auch «jetzt» in Schweizer Zeit vergleichen
    const nowIso = (f.stale ? AP.zrh().iso : (c.time || AP.zrh().iso)).slice(0, 13);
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

    // Visuelles Wetter-Thema wie SRF Meteo / Apple Weather
    const skyCls = c.is_day === 0 ? 'sky-night' : c.weather_code >= 71 && c.weather_code <= 86 ? 'sky-snow' : c.weather_code >= 51 ? 'sky-rain' : c.weather_code <= 2 ? 'sky-sun' : 'sky-cloud';
    const flDay = (() => { const v = f.hours.filter((h) => h.day === today.date && h.hr >= 10 && h.hr <= 16).map((h) => h.fl).filter(Number.isFinite); return v.length ? Math.round(Math.max(...v) / 50) * 50 : null; })();
    const sunH = today.sun != null ? +(today.sun / 3600).toFixed(1) : null;
    // Ab dem Abend zählt der nächste Tag: Zusammenfassung und Tageszeiten gelten dann für morgen
    const eve = AP.zrh().hr >= 18 && f.days[1] ? f.days[1] : null, refDay = eve || today;
    const summary = (() => {
      // Das Tages-Symbol zeigt das «schlimmste» Wetter des Tages; fällt fast nichts, zählt das Wetter am Mittag
      const dry = (refDay.pp || 0) < 25 && (refDay.prec || 0) < 0.5 && (refDay.snow || 0) < 0.5;
      const noon = f.hours.find((h) => h.day === refDay.date && h.hr === 13);
      const code = refDay.code >= 51 && dry && noon && noon.code < 51 ? noon.code : refDay.code;
      const parts = [`${eve ? 'Morgen' : 'Heute'}: ${AP.wxText(code)}, höchstens ${Math.round(refDay.tmax)}°`];
      if (dry) { if (code < 51) parts.push('meist trocken'); }
      else if ((refDay.snow || 0) >= 1) parts.push(`ca. ${Math.round(refDay.snow)} cm Schnee`);
      else if ((refDay.prec || 0) >= 0.5) parts.push(`ca. ${refDay.prec.toFixed(1)} mm Niederschlag`);
      else parts.push(`Niederschlag möglich (${Math.round(refDay.pp || 0)} %)`);
      if (flDay && !eve) parts.push(`Nullgradgrenze um ${AP.fmtNum(flDay)} m`);
      return parts.join(', ') + '.';
    })();
    // Tageszeiten-Karten: immer die nächsten drei (abends also schon morgen), nie vergangene Stunden
    const slots = [f.days[0], f.days[1]].filter(Boolean).flatMap((d, k) => [9, 13, 18].map((hr) => ({ h: f.hours.find((x) => x.day === d.date && x.hr === hr), lbl: `${k ? 'Morgen' : 'Heute'} ${hr} Uhr` }))).filter((x) => x.h && x.h.t.slice(0, 13) >= nowIso).slice(0, 3);
    const slot = ({ h, lbl }) => {
      return `<div class="srf-slot"><small>${lbl}</small>${AP.wxIcon(h.code, 'wxi' + (h.day1 === 0 ? ' night' : ''))}<b class="num">${Math.round(h.temp)}°</b><span>${h.prec >= 0.1 ? `${h.prec.toFixed(1)} mm` : `${Math.round(h.wind || 0)} km/h`}</span></div>`;
    };
    AP.$('#wvBody', el).innerHTML = `${f.stale || Date.now() - (f.at || Date.now()) > 6 * 3600e3 ? WV._stand : ''}
      <div class="wx-srf-hero ${skyCls}">
        <div class="row" style="align-items:center;gap:14px">
          ${AP.wxIcon(c.weather_code, 'wxi xl' + (c.is_day === 0 ? ' night' : ''))}
          <div class="grow">
            <div class="srf-temp num">${Math.round(c.temperature_2m)}°</div>
            <div class="srf-cond">${AP.esc(AP.wxText(c.weather_code, c.is_day === 0))}</div>
            <div class="srf-meta">Gefühlt ${Math.round(c.apparent_temperature)}° · Wind ${Math.round(c.wind_speed_10m)} km/h ${DIR[Math.round((c.wind_direction_10m || 0) / 45) % 8]}</div>
          </div>
          <div class="srf-hl num"><span>Max <b>${Math.round(today.tmax)}°</b></span><span>Min <b>${Math.round(today.tmin)}°</b></span></div>
        </div>
        <p class="srf-sum">${AP.esc(summary)}</p>
      </div>
      ${warn.map(([k, ic, t]) => `<div class="notice ${k}" style="margin-top:8px">${AP.ic(ic)}<span>${t}</span></div>`).join('')}
      <div class="srf-slots">${slots.map(slot).join('')}</div>
      <div class="label">Regen & Schnee genau</div>
      <div class="card nc" id="wvRain"><div class="skeleton" style="height:46px"></div></div>
      <div class="label">Nächste 12 Stunden</div>
      <div class="card rain12" id="wvRain12">${(() => {
        // Der Stundenwert ist die Summe der Stunde davor: Wert von 15 Uhr = Regen von 14 bis 15 Uhr
        const h12 = f.hours.slice(nowIdx + 1, nowIdx + 13).map((h) => ({ ...h, hr: (h.hr + 23) % 24 }));
        const wet = h12.find((h) => (h.prec || 0) >= 0.1), ppTop = Math.max(0, ...h12.map((h) => h.pp || 0));
        const tot = h12.reduce((a, h) => a + (h.prec || 0), 0);
        const snowTot = h12.reduce((a, h) => a + (h.snow || 0), 0);
        const intensity = (mm) => mm >= 4 ? 'stark' : mm >= 1.2 ? 'mässig' : 'leicht';
        const sum = !wet ? (ppTop >= 40 ? `Einzelne Schauer möglich (bis ${Math.round(ppTop)} %), aber kaum Niederschlag.` : 'In den nächsten 12 Stunden bleibt es voraussichtlich trocken.')
          : `${(wet.snow || 0) > 0 ? 'Schneefall' : 'Regen'} erwartet ab ca. <b>${String(wet.hr).padStart(2, '0')}:00 Uhr</b> (${intensity(Math.max(...h12.map((x) => x.prec || 0)))}, gesamt ${tot.toFixed(1)} mm${snowTot > 0.2 ? `, ${(wet.snow || 0) > 0 ? '' : 'später '}rund ${snowTot.toFixed(1)} cm Schnee` : ''}).`;
        return `<p id="wv12Sum" ${wet ? '' : 'data-dry="1" '}style="margin:0 0 10px;font-size:13.5px;line-height:1.4">${sum}</p>
          <div class="r12-bars">${h12.map((h) => {
            const mm = h.prec || 0, pct = Math.min(100, Math.round((mm / 5) * 100));
            const isSnow = (h.snow || 0) >= mm * 0.35 && (h.snow || 0) > 0.05;
            return `<div class="r12-col"><small class="num">${mm >= 0.1 ? (mm < 1 ? mm.toFixed(1) : Math.round(mm)) : ''}</small><div class="r12-bar"><i style="height:${mm >= 0.05 ? Math.max(10, pct) : 0}%;background:${isSnow ? '#8B5CF6' : '#2563EB'}"></i></div><span class="num">${String(h.hr).padStart(2, '0')}</span><em class="num">${h.pp >= 15 ? Math.round(h.pp) + '%' : '·'}</em></div>`;
          }).join('')}</div>`;
      })()}</div>
      <div class="label">Vorschau <span class="muted" style="text-transform:none;font-weight:500">· Antippen für Stundenwerte</span></div>
      <div class="card days16">${f.days.map((d, i) => {
        const all = f.days, lo = Math.min(...all.map((x) => x.tmin)), hi = Math.max(...all.map((x) => x.tmax)), span = Math.max(1, hi - lo);
        return `<div class="d16 ${i > 9 ? 'far' : ''} ${i >= 5 ? 'd16-extra hidden' : ''}" data-day="${d.date}" role="button"><span class="dn">${i === 0 ? 'Heute' : i === 1 ? 'Morgen' : new Date(d.date + 'T12:00').toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric' })}</span>${AP.wxIcon(d.code)}<span class="pp num">${d.pp >= 20 ? Math.round(d.pp) + '%' : ''}</span><span class="num lo">${Math.round(d.tmin)}°</span><span class="bar"><i style="left:${((d.tmin - lo) / span) * 100}%;right:${100 - ((d.tmax - lo) / span) * 100}%"></i></span><span class="num hi">${Math.round(d.tmax)}°</span></div>`;
      }).join('')}${f.days.length > 5 ? `<button type="button" class="wx-more-btn" id="wvMoreDays">Alle ${f.days.length} Tage aufklappen ▾</button>` : ''}<p class="muted d16-extra hidden" style="margin:6px 0 0;font-size:11.5px">Ab Tag 10 nur noch Tendenz.</p></div>

      <details class="wx-acc">
        <summary><span>48-Stunden-Verlauf</span><small>Temperatur & Regen</small></summary>
        <div class="wx-acc-body" style="padding:8px 0 6px">${chart(next)}</div>
      </details>

      <details class="wx-acc" id="wvAtAcc">
        <summary><span>Stunden-Detail</span><small>Tag & Uhrzeit frei wählen</small></summary>
        <div class="wx-acc-body"><div id="wvAt"></div></div>
      </details>

      <details class="wx-acc">
        <summary><span>Berg- & Outdoor-Werte</span><small>Nullgrad, Sonne, Böen, Gewitter</small></summary>
        <div class="wx-acc-body">
          <div class="grid2">
            <div class="card mini"><small>Nullgradgrenze</small><b class="num">${flDay ? AP.fmtNum(flDay) + ' m' : '–'}</b><div class="mini-bar"><i style="width:${flDay ? Math.min(100, Math.round((flDay / 4500) * 100)) : 0}%;background:#38BDF8"></i></div></div>
            <div class="card mini"><small>Sonne heute</small><b class="num">${sunH != null ? sunH + ' h' : '–'}</b><div class="mini-bar"><i style="width:${sunH != null ? Math.min(100, Math.round((sunH / 12) * 100)) : 0}%;background:#F59E0B"></i></div></div>
            <div class="card mini"><small>Sonnenauf- / -untergang</small><b class="num">${AP.fmtTime(today.sunrise)} / ${AP.fmtTime(today.sunset)}</b></div>
            <div class="card mini"><small>UV-Index</small><b class="num">${today.uv != null ? Math.round(today.uv) : '–'}</b></div>
            ${(() => {
              const day = f.hours.filter((h) => h.day === today.date && h.hr >= 8 && h.hr <= 20);
              const g = Math.max(0, ...day.map((h) => h.gust || 0));
              const w = day.map((h) => h.w700).filter(Number.isFinite), wm = w.length ? Math.max(...w) : null;
              const wi = wm != null ? day.find((h) => h.w700 === wm) : null;
              const th = AP.weather.thunder(day);
              return `<div class="card mini ${g >= 60 ? 'warn' : ''}"><small>Böen heute (bis)</small><b class="num">${Math.round(g)} km/h</b></div>
                <div class="card mini ${wm >= 60 ? 'warn' : ''}"><small>Höhenwind 3'000 m</small><b class="num">${wm != null ? `${Math.round(wm)} km/h ${DIR[Math.round((wi?.d700 || 0) / 45) % 8]}` : '–'}</b></div>
                <div class="card mini ${th.lvl >= 2 ? 'warn' : ''}" style="grid-column:1 / -1"><small>Gewitterrisiko heute</small><b>${th.text}</b><span class="muted" style="font-size:12px">${th.code ? 'Gewitter in der Prognose. ' : ''}CAPE bis ${AP.fmtNum(th.cape)} J/kg${th.lvl >= 2 ? '. Touren früh beenden, Grate und Gipfel am Nachmittag meiden.' : ''}</span></div>`;
            })()}
          </div>
        </div>
      </details>
      <div id="wvSnow"></div>
      <div class="row" style="gap:8px;margin-top:10px"><button class="btn block" data-go="radar">${AP.ic('radar', 18)} Regenradar</button><button class="btn block" id="wvMap">${AP.ic('map', 18)} Wetter der Regionen</button></div>
      <p class="muted" style="margin-top:12px">Prognose: ${AP.esc(f.model)} über Open-Meteo${f.at ? ', Stand ' + AP.fmtTime(f.at) + ' Uhr' : ''}. Offizielle Warnungen: <a href="https://www.meteoschweiz.admin.ch" target="_blank" rel="noopener">MeteoSchweiz</a>.</p>`;
    AP.wxat.mount(AP.$('#wvAt', el), f, ele);
    const mdBtn = AP.$('#wvMoreDays', el);
    if (mdBtn) mdBtn.onclick = () => {
      const open = !mdBtn.dataset.open;
      mdBtn.dataset.open = open ? '1' : '';
      AP.$$('.d16-extra', el).forEach((x) => x.classList.toggle('hidden', !open));
      mdBtn.textContent = open ? 'Weniger Tage anzeigen ▴' : `Alle ${f.days.length} Tage aufklappen ▾`;
    };
    AP.$$('[data-day]', el).forEach((b) => (b.onclick = () => { const acc = AP.$('#wvAtAcc', el); if (acc) acc.open = true; AP.wxat.select(b.dataset.day, 'all'); acc?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }); }));
    // Von der Wetterkarte eines anderen Tages kommend: diesen Tag gleich zuoberst zeigen
    if (p.day && p.day !== today.date && f.days.some((d) => d.date === p.day)) {
      const acc = AP.$('#wvAtAcc', el);
      acc.open = true; AP.$('#wvBody', el).prepend(acc);
      AP.wxat.select(p.day, 'all', true);
    }
    AP.$('#wvMap', el).onclick = () => { AP.panel.set('peek'); setTimeout(() => AP.map.showCH(), 260); WV.day = null; AP.weather.pins(AP.weather.pinPref(true), mapDay()); WV._sync?.(); AP.toast('Wetter heute in den Regionen'); };
    AP.weather.nowcast(place.ll).then((nc) => { const b = AP.$('#wvRain', el); if (b) b.innerHTML = AP.weather.nowcastHtml(nc);
      // Meldet die Kurzfrist Regen, darf darunter nicht «bleibt trocken» stehen
      const s12 = AP.$('#wv12Sum', el), nt = AP.weather.nowcastText(nc); if (s12?.dataset.dry && nt.wet) s12.textContent = `${nt.head}, siehe oben. Für danach zeigt die Stundenprognose kaum Niederschlag.`; }).catch(() => { const b = AP.$('#wvRain', el); if (b) b.innerHTML = '<p class="muted">Gerade nicht erreichbar.</p>'; });
    if (winter || AP.snow?.on) AP.snow.near(place.ll).then((arr) => { const b = AP.$('#wvSnow', el); if (b && arr.length) b.innerHTML = `<div class="label">Schnee in der Nähe</div>${AP.snow.nearHtml(arr)}`; }).catch(() => {});
  };
})();
