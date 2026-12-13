/* Genaue Prognose für einen Ort zu einer gewählten Zeit (Tag + Stunde), mit Nebelmeer-Hinweis */
(function () {
  'use strict';
  const AP = window.AP;
  const WA = (AP.wxat = {});
  const DIR = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  const pad = (n) => String(n).padStart(2, '0');

  // el: Container, f: Ergebnis von AP.weather.forecast, ele: Höhe des Ortes, opt.at: gewünschte Zeit (Date)
  WA.mount = (el, f, ele, opt = {}) => {
    if (!f?.hours?.length) { el.innerHTML = ''; return; }
    const days = [...new Set(f.hours.map((h) => h.day))];
    const now = opt.at ? new Date(opt.at) : new Date(Date.now() + 3600e3);
    const st = { day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, hr: now.getHours() };
    if (!days.includes(st.day)) st.day = days[0];
    WA.select = (day, hr) => { if (day) st.day = day; if (hr != null) st.hr = hr; draw(); el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };

    async function draw() {
      const h = f.hours.find((x) => x.day === st.day && x.hr === st.hr) || f.hours.find((x) => x.day === st.day);
      const di = days.indexOf(st.day);
      const dayLbl = (d, i) => (i === 0 ? 'Heute' : i === 1 ? 'Morgen' : new Date(d + 'T12:00').toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' }));
      const far = di >= 9, mid = di >= 5;
      el.innerHTML = `
        <div class="wa-pick">
          <div class="chips scroll wa-days">${days.map((d, i) => `<button class="chip ${d === st.day ? 'on' : ''}" data-d="${d}">${dayLbl(d, i)}</button>`).join('')}</div>
          <div class="chips scroll wa-hours">${Array.from({ length: 24 }, (_, k) => `<button class="chip sm ${k === st.hr ? 'on' : ''}" data-h="${k}">${pad(k)}:00</button>`).join('')}</div>
        </div>
        ${h ? `<div class="card wa-card">
          <div class="row" style="gap:12px;align-items:center">
            ${AP.wxIcon(h.code, 'wxi xl' + (h.day1 === 0 ? ' night' : ''))}
            <div class="grow"><div class="wa-t num">${Math.round(h.temp)}°</div><div><b>${AP.esc(AP.wxText(h.code))}</b></div>
              <div class="muted">${dayLbl(st.day, di)}, ${pad(h.hr)}:00${Number.isFinite(ele) ? ` · auf ${AP.fmtNum(Math.round(ele))} m` : ''}</div></div>
          </div>
          <div class="wa-grid">
            ${cell('Gefühlt', h.feel != null ? Math.round(h.feel) + '°' : '–')}
            ${cell('Niederschlag', (h.prec >= 0.05 ? (h.prec < 1 ? h.prec.toFixed(1) : Math.round(h.prec)) + ' mm' : 'trocken') + (h.pp != null ? ` <small>${Math.round(h.pp)}%</small>` : ''))}
            ${cell('Wind', `${Math.round(h.wind ?? 0)} km/h ${h.wdir != null ? DIR[Math.round(h.wdir / 45) % 8] : ''}${h.gust >= 30 ? `<br><small>Böen ${Math.round(h.gust)}</small>` : ''}`)}
            ${cell('Sonne', h.sun != null ? (h.sun >= 3300 ? 'ganze Stunde' : h.sun < 120 ? 'keine' : Math.round(h.sun / 60) + ' min') : '–')}
            ${cell('Bewölkung', h.cc != null ? Math.round(h.cc) + '%' : '–')}
            ${cell('Nullgradgrenze', Number.isFinite(h.fl) ? AP.fmtNum(Math.round(h.fl / 50) * 50) + ' m' : '–')}
            ${h.snow > 0.05 ? cell('Neuschnee', h.snow.toFixed(1) + ' cm') : ''}
            ${cell('Sicht', h.vis != null ? (h.vis < 1000 ? Math.round(h.vis / 10) * 10 + ' m' : Math.round(h.vis / 1000) + ' km') : '–')}
          </div>
          <div id="waFog"></div>
          <p class="muted" style="font-size:11.5px;margin:8px 0 0">${mid ? (far ? 'Tendenz, noch unsicher.' : 'Globales Modell, Details können sich noch ändern.') : 'MeteoSchweiz-Modell ICON-CH, für die Höhe des Ortes gerechnet.'}</p>
        </div>` : '<div class="card muted">Für diese Zeit gibt es noch keine Prognose.</div>'}`;
      AP.$$('[data-d]', el).forEach((b) => (b.onclick = () => { st.day = b.dataset.d; draw(); }));
      AP.$$('[data-h]', el).forEach((b) => (b.onclick = () => { st.hr = +b.dataset.h; draw(); }));
      requestAnimationFrame(() => { AP.$('.wa-days .on', el)?.scrollIntoView({ inline: 'center', block: 'nearest' }); AP.$('.wa-hours .on', el)?.scrollIntoView({ inline: 'center', block: 'nearest' }); });
      // Nebel: Sichtweite am Ort und Nebelmeer-Obergrenze (nur nächste 48 h)
      if (!h) return;
      const ts = new Date(`${h.t}:00`).getTime();
      const box = AP.$('#waFog', el);
      const fogHere = h.vis != null && h.vis < 1000;
      let html = fogHere ? note('warn', 'Nebel am Ort, Sicht unter 1 km.') : '';
      if (ts - Date.now() < 48 * 3600e3 && AP.fog?.at) {
        const fg = await AP.fog.at(ts).catch(() => null);
        if (fg?.top && Number.isFinite(ele)) {
          if (ele > fg.top + 80) html = note('good', `Über dem Nebelmeer: Nebel bis ca. ${AP.fmtNum(fg.top)} m, hier oben ${fogHere ? 'trotzdem neblig' : 'voraussichtlich Sonne'}.`);
          else if (ele > fg.top - 150) html = note('warn', `Nahe der Nebelobergrenze (ca. ${AP.fmtNum(fg.top)} m). Oft wechselnd Nebel und Sonne.`);
          else html = note('info', `Im Nebel: Nebelmeer bis ca. ${AP.fmtNum(fg.top)} m. Sonne gibt es weiter oben.`);
        }
      }
      if (box) box.innerHTML = html;
    }
    draw();
  };
  const IC = { Gefühlt: 'thermo', Niederschlag: 'drop', Wind: 'wind', Sonne: 'sun', Bewölkung: 'cloud', Nullgradgrenze: 'snow', Neuschnee: 'snow', Sicht: 'globe' };
  const cell = (k, v) => `<div class="wa-c"><span class="wa-ic">${AP.ic(IC[k] || 'info', 18)}</span><span><small>${k}</small><b class="num">${v}</b></span></div>`;
  const note = (k, t) => `<div class="notice ${k === 'good' ? 'info' : k}" style="margin-top:10px">${AP.ic(k === 'good' ? 'sun' : 'cloud')}<span>${t}</span></div>`;
})();
