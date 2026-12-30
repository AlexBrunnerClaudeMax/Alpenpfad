/* Genaue Prognose für einen Ort zu einer gewählten Zeit (Tag + Stunde), mit Nebelmeer-Hinweis */
(function () {
  'use strict';
  const AP = window.AP;
  const WA = (AP.wxat = {});
  const DIR = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  const pad = (n) => String(n).padStart(2, '0');

  // el: Container, f: Ergebnis von AP.weather.forecast, ele: Höhe des Ortes, opt.at: gewünschte Zeit (Date)
  // opt.short: nur Tage wählen, die Stunden stehen auf der Wetterseite
  WA.mount = (el, f, ele, opt = {}) => {
    if (!f?.hours?.length) { el.innerHTML = ''; return; }
    const standTop = AP.weather?.standHtml ? AP.weather.standHtml(f) : '';
    const days = [...new Set(f.hours.map((h) => h.day))];
    const z = AP.zrh(opt.at ? new Date(opt.at) : new Date());
    const st = { day: z.date, hr: opt.at ? z.hr : 'all' };
    // Ohne feste Zeit gilt der Tag aus deinem Plan
    const pd = !opt.at && AP.trip?.get().iso; if (pd && days.includes(pd)) st.day = pd;
    if (!days.includes(st.day)) st.day = days[0];
    WA.day = () => st.day;
    WA.select = (day, hr, still) => { if (day) st.day = day; if (hr != null) st.hr = hr; draw(); if (!still) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };

    async function draw() {
      const dayHrs = f.hours.filter((x) => x.day === st.day);
      const dayObj = (f.days || []).find((d) => d.date === st.day);
      const isAll = st.hr === 'all';
      const h = isAll ? (dayHrs.find((x) => x.hr === 13) || dayHrs[Math.floor(dayHrs.length / 2)] || dayHrs[0]) : (dayHrs.find((x) => x.hr === st.hr) || dayHrs[0]);
      const di = days.indexOf(st.day);
      const dayLbl = (d, i) => (i === 0 ? 'Heute' : i === 1 ? 'Morgen' : new Date(d + 'T12:00').toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' }));
      const far = di >= 9, mid = di >= 5;
      const slot = (targetHr, label) => {
        const x = dayHrs.find((o) => o.hr === targetHr) || dayHrs[0];
        if (!x) return '';
        return `<div class="srf-slot"><small>${label}</small>${AP.wxIcon(x.code, 'wxi sm' + (x.day1 === 0 ? ' night' : ''))}<b class="num">${Math.round(x.temp)}°</b><span class="num hr-pp">${x.pp != null ? `${AP.ic('drop', 12)}${Math.round(x.pp)}%` : ''}</span></div>`;
      };
      const tMax = dayObj?.tmax ?? (dayHrs.length ? Math.max(...dayHrs.map((x) => x.temp)) : h?.temp);
      const tMin = dayObj?.tmin ?? (dayHrs.length ? Math.min(...dayHrs.map((x) => x.temp)) : h?.temp);
      const precSum = dayObj?.prec ?? dayHrs.reduce((a, x) => a + (x.prec || 0), 0);
      const ppMax = dayObj?.pp ?? (dayHrs.length ? Math.max(...dayHrs.map((x) => x.pp || 0)) : 0);
      const gustMax = dayObj?.gust ?? (dayHrs.length ? Math.max(...dayHrs.map((x) => x.gust || 0)) : 0);
      const sunHrs = dayObj?.sun != null ? +(dayObj.sun / 3600).toFixed(1) : +(dayHrs.reduce((a, x) => a + (x.sun || 0), 0) / 3600).toFixed(1);
      const snowSum = dayObj?.snow ?? dayHrs.reduce((a, x) => a + (x.snow || 0), 0);
      const flVals = dayHrs.filter((x) => x.hr >= 10 && x.hr <= 16 && Number.isFinite(x.fl)).map((x) => x.fl);
      const flDay = flVals.length ? Math.round(Math.max(...flVals) / 50) * 50 : (Number.isFinite(h?.fl) ? Math.round(h.fl / 50) * 50 : null);
      const dayCode = dayObj?.code ?? h?.code;
      // Heute nur noch die Stunden, die kommen
      const nowHr = st.day === AP.zrh().date ? AP.zrh().hr : -1;
      const hrPicks = [6, 8, 10, 12, 14, 16, 18, 20, 22].filter((k) => k >= nowHr - 1 || k === st.hr);
      el.innerHTML = `${/notice/.test(standTop) ? standTop : ''}
        <div class="wa-pick">
          <div class="chips scroll wa-days">${days.map((d, i) => `<button class="chip sm ${d === st.day ? 'on' : ''}" data-d="${d}">${dayLbl(d, i)}</button>`).join('')}</div>
          ${opt.short ? '' : `<div class="chips scroll wa-hours">
            <button class="chip sm ${isAll ? 'on' : ''}" data-h="all">Ganzer Tag</button>
            ${hrPicks.map((k) => `<button class="chip sm ${st.hr === k ? 'on' : ''}" data-h="${k}">${pad(k)}:00</button>`).join('')}
          </div>`}
        </div>
        ${h ? (isAll ? `<div class="card wa-card">
          <div class="row" style="gap:12px;align-items:center">
            ${AP.wxIcon(dayCode, 'wxi xl')}
            <div class="grow">
              <div class="wa-t num">${Math.round(tMax)}° <span class="muted" style="font-size:18px;font-weight:650">/ ${Math.round(tMin)}°</span></div>
              <div><b>${AP.esc(AP.wxText(dayCode))}</b></div>
              <div class="muted">${dayLbl(st.day, di)} · Ganzer Tag${Number.isFinite(ele) ? ` · auf ${AP.fmtNum(Math.round(ele))} m` : ''}</div>
            </div>
          </div>
          <div class="srf-slots" style="margin-top:10px">${slot(9, 'Vormittag')}${slot(13, 'Mittag')}${slot(18, 'Abend')}</div>
          <div class="wa-grid" style="margin-top:10px">
            ${cell('Niederschlag', (precSum >= 0.2 ? (precSum < 1 ? precSum.toFixed(1) : Math.round(precSum)) + ' mm' : 'trocken') + (ppMax != null ? ` <small>Risiko ${Math.round(ppMax)}%</small>` : ''))}
            ${cell('Sonne', sunHrs >= 0.1 ? sunHrs + ' h' : 'kaum')}
            ${cell('Wind / Böen', `bis ${Math.round(gustMax)} km/h`)}
            ${cell('Nullgradgrenze', flDay ? AP.fmtNum(flDay) + ' m' : '–')}
            ${snowSum > 0.2 ? cell('Neuschnee', snowSum.toFixed(1) + ' cm') : ''}
          </div>
          <div id="waFog"></div>
          <p class="muted" style="font-size:11.5px;margin:8px 0 0">${mid ? (far ? 'Tendenz, noch unsicher.' : 'Globales Modell, Details können sich noch ändern.') : 'MeteoSchweiz (ICON-CH) und ein zweites Modell, für den ganzen Tag auf dieser Höhe.'}</p>
        </div>` : `<div class="card wa-card">
          <div class="row" style="gap:12px;align-items:center">
            ${AP.wxIcon(h.code, 'wxi xl' + (h.day1 === 0 ? ' night' : ''))}
            <div class="grow"><div class="wa-t num">${Math.round(h.temp)}°</div><div><b>${AP.esc(AP.wxText(h.code, h.day1 === 0))}</b></div>
              <div class="muted">${dayLbl(st.day, di)}, ${pad(h.hr)}:00${Number.isFinite(ele) ? ` · auf ${AP.fmtNum(Math.round(ele))} m` : ''}</div></div>
          </div>
          <div class="wa-grid">
            ${cell('Gefühlt', h.feel != null ? Math.round(h.feel) + '°' : '–')}
            ${cell('Niederschlag', (h.prec >= 0.05 ? (h.prec < 1 ? h.prec.toFixed(1) : Math.round(h.prec)) + ' mm' : 'trocken') + (h.pp != null ? ` <small>Risiko ${Math.round(h.pp)}%</small>` : ''))}
            ${cell('Wind', `${Math.round(h.wind ?? 0)} km/h ${h.wdir != null ? DIR[Math.round(h.wdir / 45) % 8] : ''}${h.gust >= 30 ? `<br><small>Böen ${Math.round(h.gust)}</small>` : ''}`)}
            ${cell('Sonne', h.sun != null ? (h.sun >= 3300 ? 'ganze Stunde' : h.sun < 120 ? 'keine' : Math.round(h.sun / 60) + ' min') : '–')}
            ${cell('Bewölkung', h.cc != null ? Math.round(h.cc) + '%' : '–')}
            ${cell('Nullgradgrenze', Number.isFinite(h.fl) ? AP.fmtNum(Math.round(h.fl / 50) * 50) + ' m' : '–')}
            ${h.snow > 0.05 ? cell('Neuschnee', h.snow.toFixed(1) + ' cm') : ''}
            ${cell('Sicht', h.vis != null ? (h.vis < 1000 ? Math.round(h.vis / 10) * 10 + ' m' : Math.round(h.vis / 1000) + ' km') : '–')}
          </div>
          <div id="waFog"></div>
          <p class="muted" style="font-size:11.5px;margin:8px 0 0">${mid ? (far ? 'Tendenz, noch unsicher.' : 'Globales Modell, Details können sich noch ändern.') : 'MeteoSchweiz (ICON-CH) und ein zweites Modell, für die Höhe des Ortes gerechnet.'}</p>
        </div>`) : '<div class="card muted">Für diese Zeit gibt es noch keine Prognose.</div>'}`;
      AP.$$('[data-d]', el).forEach((b) => (b.onclick = () => { st.day = b.dataset.d; draw(); }));
      AP.$$('[data-h]', el).forEach((b) => (b.onclick = () => { st.hr = b.dataset.h === 'all' ? 'all' : +b.dataset.h; draw(); }));
      // nur die Chip-Reihe seitlich mitnehmen, die Seite selbst bleibt stehen
      requestAnimationFrame(() => ['.wa-days', '.wa-hours'].forEach((s) => { const c = AP.$(s, el), b = c && AP.$('.on', c); if (b) c.scrollLeft += b.getBoundingClientRect().left - c.getBoundingClientRect().left - (c.clientWidth - b.offsetWidth) / 2; }));
      // Nebel: Sichtweite am Ort und Nebelmeer-Obergrenze (nur nächste 48 h)
      if (!h) return;
      const ts = new Date(`${h.t}:00`).getTime();
      const box = AP.$('#waFog', el);
      const fogHere = h.vis != null && h.vis < 1000;
      let html = fogHere ? note('warn', 'Nebel am Ort, Sicht unter 1 km.') : '';
      if (ts - Date.now() < 48 * 3600e3 && AP.fog?.at) {
        const fg = await AP.fog.at(ts).catch(() => null);
        if (fg?.top && Number.isFinite(ele)) {
          // ehrlich bleiben: über dem Nebel ist es nachts nur klar, und bei Wolken oder Niederschlag nicht sonnig
          const code = isAll ? dayCode : h.code, grey = isAll ? dayCode === 3 || sunHrs < 2 : (h.cc ?? 0) >= 75; // «Ganzer Tag» sagt dasselbe wie das Tagessymbol
          const up = fogHere ? 'trotzdem neblig' : code >= 51 ? 'nebelfrei, aber mit Niederschlag' : grey ? 'nebelfrei, aber bewölkt' : h.day1 === 0 ? 'voraussichtlich klar' : 'voraussichtlich Sonne';
          if (ele > fg.top + 80) html = note('good', `Über dem Nebelmeer: Nebel bis ca. ${AP.fmtNum(fg.top)} m, hier oben ${up}.`);
          else if (ele > fg.top - 150) html = note('warn', `Nahe der Nebelobergrenze (ca. ${AP.fmtNum(fg.top)} m). Oft wechselnd Nebel und Sonne.`);
          else html = note('info', `Im Nebel: Nebelmeer bis ca. ${AP.fmtNum(fg.top)} m. Weiter oben ist es nebelfrei.`);
        }
      }
      if (box) box.innerHTML = html;
    }
    draw();
  };
  const IC = { Gefühlt: 'thermo', Niederschlag: 'drop', Wind: 'wind', 'Wind / Böen': 'wind', Sonne: 'sun', Bewölkung: 'cloud', Nullgradgrenze: 'snow', Neuschnee: 'snow', Sicht: 'globe' };
  const cell = (k, v) => `<div class="wa-c"><span class="wa-ic">${AP.ic(IC[k] || 'info', 18)}</span><span><small>${k}</small><b class="num">${v}</b></span></div>`;
  const note = (k, t) => `<div class="notice ${k === 'good' ? 'info' : k}" style="margin-top:10px">${AP.ic(k === 'good' ? 'sun' : 'cloud')}<span>${t}</span></div>`;
})();
