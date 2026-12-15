/* Entdecken: Wohin heute? Touren nach Gehzeit, Anreise mit ÖV und Wetter */
(function () {
  'use strict';
  const AP = window.AP;
  const X = (AP.discover = {});
  const st = (X.state = AP.store.get('discover', { dur: 'any', travel: 120, kind: 'all', day: 0 }));
  if (st.round == null) st.round = true;
  if (st.climb == null) st.climb = 'any';
  if (st.dep == null) st.dep = 'early';
  if (st.kind === 'loop') st.kind = 'all';
  // 3.6: alle Touren zeigen (auch A nach B, jede Anreise), beliebte zuerst
  if (!st.v36) { st.v36 = 1; st.round = false; st.travel = 999; if (['hut', 'lake', 'peak', 'bahn'].includes(st.kind)) st.kind = 'pop'; }
  if (['hut', 'lake', 'peak', 'bahn'].includes(st.kind)) st.kind = 'all';
  delete st.area;
  const save = () => { const { area, ...rest } = st; AP.store.set('discover', rest); };
  let results = [], wxDone = false, renderToken = 0;

  const DUR = [['any', 'Alle'], ['short', 'bis 2½ h'], ['half', '2½–4½ h'], ['day', '4½–7 h'], ['long', 'über 7 h']];
  const TRAVEL = [[60, 'bis 1 h'], [90, 'bis 1½ h'], [120, 'bis 2 h'], [180, 'bis 3 h'], [999, 'egal']];
  const CLIMB = [['any', 'egal'], ['300', 'bis 300 m'], ['600', 'bis 600 m'], ['1000', 'bis 1000 m'], ['more', 'über 1000 m']];
  const climbOk = (t) => st.climb === 'any' || (st.climb === 'more' ? t.up > 1000 : t.up <= +st.climb);
  const TEMPO = [[0.8, 'Zügig'], [1, 'Normal'], [1.25, 'Gemütlich']];
  const DEP = [['early', 'früh (7 Uhr)'], ['mid', 'gemütlich (9 Uhr)'], ['late', 'später (11 Uhr)'], ['now', 'jetzt']];
  X.depTime = () => ({ early: '07:00', mid: '09:00', late: '11:00' }[st.dep] || null);
  const durOk = (m) => ({ any: true, short: m <= 150, half: m > 150 && m <= 270, day: m > 270 && m <= 420, long: m > 420 }[st.dur]);
  // Wie lohnend ist eine Tour? Berge und Aussicht zählen mehr als Stadtwege.
  function attract(t) {
    let b = Math.max(0, Math.min(70, ((t.max || 500) - 550) / 18));
    if (t.scope === 'Lokal') b += 8;
    if (t.l === 'kl') b += 45 - Math.min(20, (t.pop || 0) / 5);
    if (t.winter) b = Math.max(0, Math.min(50, ((t.max || 900) - 900) / 15)) + 10;
    return b;
  }
  function baseScore(r) {
    const late = r.late ? 600 : 0;
    if (st.sort === 'travel') return r.est + late;
    return r.est - r.bonus + late;
  }
  function filterSummary() {
    const d = DUR.find((x) => x[0] === st.dur)?.[1], tr = TRAVEL.find((x) => x[0] === st.travel)?.[1], k = kinds().find((x) => x[0] === st.kind)?.[1];
    const tp = TEMPO.find((x) => x[0] === AP.settings.tempo)?.[1];
    return [st.round ? 'Rundtouren' : '', st.dur === 'any' ? '' : d, st.climb === 'any' ? '' : CLIMB.find((x) => x[0] === st.climb)[1] + ' Aufstieg', 'Anreise ' + tr, tp !== 'Normal' ? tp : ''].filter(Boolean).join(' · ');
  }
  // Ungefährer Sonnenuntergang in der Schweiz (Stunden, Monatsmitte)
  const SUNSET = [17.1, 17.9, 18.6, 20.3, 21.0, 21.4, 21.3, 20.7, 19.8, 18.8, 17.0, 16.7];
  X.sunsetHour = (d) => SUNSET[d.getMonth()];
  X.tooLate = (t, est) => {
    if ((st.day || 0) !== 0) return false;
    const now = new Date(), h = now.getHours() + now.getMinutes() / 60;
    return h + est / 60 + (AP.data.time(t) * 1.15) / 60 > X.sunsetHour(now) + 0.25;
  };
  X.date = () => { const d = new Date(); d.setDate(d.getDate() + (st.day || 0)); return d; };
  // Anreise: ÖV-Schätzung, Auto-Schätzung (Strasse ca. 1.3x Luftlinie, Schnitt ~60 km/h), egal = das Schnellere
  const kmTo = (o, t) => AP.dist(o.ll, t.s) / 1000;
  const estOev = (o, t) => Math.round(18 + 1.3 * (AP.dist(o.ll, t.ss?.ll || t.s) / 1000));
  const estCar = (o, t) => Math.round(8 + kmTo(o, t) * 1.3);
  X.mode = () => st.mode || 'any';
  X.estCar = estCar; X.kmTo = kmTo;
  const estTravel = (o, t) => (X.mode() === 'oev' ? estOev(o, t) : X.mode() === 'auto' ? estCar(o, t) : Math.min(estOev(o, t), estCar(o, t)));

  function days() {
    const out = [];
    for (let i = 0; i < 16; i++) { const d = new Date(); d.setDate(d.getDate() + i); out.push([i, i < 2 ? AP.fmtDay(d) : d.toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' })]); }
    return out;
  }
  function kinds() {
    return AP.settings.season === 'winter'
      ? [['all', 'Alle', 'route'], ['winterhike', 'Wandern', 'walk'], ['snowshoe', 'Schneeschuh', 'snowshoe'], ['skitour', 'Skitouren', 'peak'], ['ski', 'Skigebiete', 'ski'], ['sights', 'Ausflüge', 'star']]
      : [['pop', 'Beliebt', 'fire'], ['all', 'Alle', 'walk'], ['family', 'Familie', 'heart'], ['summit', 'Aussicht', 'flag'], ['rund', 'Rundtouren', 'route'], ['official', 'Wanderland', 'map'], ['geo', 'Geologie', 'globe'], ['sights', 'Ausflüge', 'star']];
  }
  const kindOk = (t) => {
    const winter = AP.settings.season === 'winter';
    if (winter !== t.winter) return false;
    if (st.round && !t.loop && !t.back && st.kind !== 'pop') return false;
    if (!climbOk(t)) return false;
    if (winter) return st.kind === 'all' ? t.kind !== 'skitour' : st.kind === t.kind;
    if (st.kind === 'geo') return t.l === 'gw';
    if (st.kind === 'rund') return !!t.loop;
    if (st.kind === 'pop') return t.l === 'kl';
    if (st.kind === 'official') return t.l === 'w';
    if (st.kind === 'family') return t.effort <= 1 && (t.max || 0) < 2000 && (t.up || 0) <= 400 && !/^(T[2-6]|WT[2-6])/.test(t.tech || '') && AP.data.techLevel(t) <= 1;
    if (st.kind === 'summit') return (t.max || 0) >= 2000;
    return true;
  };

  const spark = (p) => {
    if (!p || p.length < 2) return '';
    const mn = Math.min(...p), mx = Math.max(...p), r = Math.max(60, mx - mn);
    const pts = p.map((v, i) => `${(i / (p.length - 1)) * 300},${32 - ((v - mn) / r) * 28}`).join(' ');
    return `<svg class="t-spark" viewBox="0 0 300 34" preserveAspectRatio="none"><polygon points="0,34 ${pts} 300,34" fill="color-mix(in srgb, var(--accent) 16%, transparent)"/><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  };
  X.spark = spark;

  const KIND_IC = { hike: 'walk', winterhike: 'walk', snowshoe: 'snowshoe', skitour: 'peak' };
  function cardHtml(r, i) {
    const t = r.t;
    const c = r.conn;
    const mode = X.mode(), o = AP.settings.origin;
    const ov = mode === 'any'
      ? `<div class="t-ov">${AP.ic('pin', 18)}<span class="grow">ca. <b class="num">${Math.round(kmTo(o, t))} km</b> von ${AP.esc(o.name)}</span></div>`
      : mode === 'auto'
      ? `<div class="t-ov">${AP.ic('car', 18)}<span class="grow">ca. <b class="num">${AP.fmtMin(estCar(o, t))}</b> mit dem Auto</span><span class="muted">${Math.round(kmTo(o, t))} km</span></div>`
      : c
      ? `<div class="t-ov">${AP.ic('train', 18)}<span class="grow"><b class="num">${AP.fmtTime(c.dep)}</b> ab · <b class="num">${AP.fmtMin(c.min)}</b>${c.transfers ? ` · ${c.transfers}× umst.` : ' · direkt'}</span><span class="muted ell">${AP.esc(t.ss?.name || '')}</span></div>`
      : r.connErr
      ? `<div class="t-ov">${AP.ic('train', 18)}<span class="grow">ca. ${AP.fmtMin(r.est)} Anreise</span></div>`
      : `<div class="t-ov loading" data-conn="${i}">${AP.ic('train', 18)}<span class="grow">ca. ${AP.fmtMin(r.est)} Anreise …</span></div>`;
    const wx = r.wx && r.wx.code != null ? `<div class="t-wx">${AP.wxIcon(r.wx.code)}<span class="num">${Math.round(r.wx.tmax)}°</span></div>` : '';
    const ic = t.l === 'kl' ? 'fire' : KIND_IC[t.kind] || 'walk';
    const tags = [
      t.l === 'kl' ? `<span class="tag pop">${AP.ic('fire', 14)} Beliebt</span>` : '',
      `<span class="tag ${t.effort <= 1 ? 'green' : t.effort === 2 ? '' : 'orange'}" title="Kondition: Länge und Höhenmeter">Kondition ${t.effortText}</span>`,
      t.tech ? `<span class="tag ${AP.data.techLevel(t) >= 3 ? 'red' : AP.data.techLevel(t) === 2 ? 'orange' : ''}" title="Weg und Technik">${AP.esc(AP.data.techText(t))}</span>` : '',
      t.loop ? `<span class="tag">${AP.ic('route', 14)} Rundweg</span>` : t.back ? `<span class="tag">${AP.ic('swap', 14)} hin und zurück</span>` : '',
      r.late ? '<span class="tag orange">heute zu spät</span>' : '',
      r.wxv === 'r' ? '<span class="tag red">Wetter ungünstig</span>' : ''
    ].filter(Boolean).join('');
    return `<button class="tcard" data-key="${t.key}">
      ${wx}
      <div class="t-title"><span class="t-num num">${i + 1}</span>${AP.ic(ic, 18)}<span>${AP.esc(t.name)}</span></div>
      <div class="t-from">${AP.esc(t.fromTo)}</div>
      <div class="t-stats num">
        <span>${AP.ic('clock')}${AP.fmtMin(AP.data.time(t))}</span><span>${AP.ic('ruler')}${AP.fmtKm(t.km)}</span>
        <span>${AP.ic('up')}${AP.fmtNum(t.up)} m</span>${t.max ? `<span class="muted">${AP.ic('peak')}${AP.fmtNum(t.max)} m</span>` : ''}
      </div>
      ${spark(t.p)}
      <div class="row t-tags">${tags}</div>
      ${ov}
    </button>`;
  }

  // «Touren in diesem Gebiet»: nach dem Verschieben der Karte die Liste auf den Kartenausschnitt beschränken
  function areaChip(el) {
    let b = document.getElementById('areaChip');
    if (!b) { b = document.createElement('button'); b.id = 'areaChip'; b.className = 'area-chip'; document.body.appendChild(b); }
    if (st.area) { b.classList.add('on'); b.innerHTML = `${AP.ic('close', 15)} Alle Touren zeigen`; b.hidden = false; }
    else { b.classList.remove('on'); b.hidden = true; }
    b.onclick = () => {
      st.area = b.classList.contains('on') ? null : AP.map.visibleBounds();
      X.render(el);
      if (st.area && AP.panel.get() === 'peek') AP.panel.set('half');
    };
    if (!X._areaBound && AP.map.gl) {
      X._areaBound = true;
      AP.map.gl.on('moveend', (e) => {
        if (!e.originalEvent || AP.app.view !== 'discover' || st.kind === 'ski' || st.kind === 'sights') return;
        const c = document.getElementById('areaChip'); if (!c) return;
        c.classList.remove('on'); c.innerHTML = `${AP.ic('search', 15)} Touren in diesem Gebiet`; c.hidden = false;
      });
      AP.on('view', (v) => { const c = document.getElementById('areaChip'); if (c && v !== 'discover') c.hidden = true; });
    }
  }

  X.render = async (el) => {
    AP.map.hlTour(null);
    const o = AP.settings.origin;
    const winter = AP.settings.season === 'winter';
    if (!kinds().some((k) => k[0] === st.kind)) st.kind = 'all';
    el.innerHTML = `
      <div class="dz-top">
        <h1>Wohin ${st.day === 0 ? 'heute' : st.day === 1 ? 'morgen' : 'am ' + AP.fmtDay(X.date())}?</h1>
        <div class="seg season-seg" id="seasonSeg" role="group" aria-label="Saison">
          <button data-s="summer" class="${!winter ? 'on' : ''}" aria-label="Sommer">${AP.ic('sun', 18)}<span>Sommer</span></button>
          <button data-s="winter" class="${winter ? 'on' : ''}" aria-label="Winter">${AP.ic('snow', 18)}<span>Winter</span></button>
        </div>
      </div>
      <button class="origin slim" id="originBtn">${AP.ic('home', 18)}<span class="grow">ab <b>${o ? AP.esc(o.name) : 'Startort wählen'}</b></span>${AP.ic('edit', 16)}</button>
      <div class="kind-chips" id="kindChips">${kinds().map(([v, l, ic]) => `<button class="kchip ${st.kind === v ? 'on' : ''}" data-v="${v}">${AP.ic(ic, 22)}<span>${l}</span></button>`).join('')}</div>
      <div class="chips" id="dayChips">${days().map(([v, l]) => `<button class="chip ${st.day === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>
      <details class="filters" ${st.open ? 'open' : ''} id="filters"><summary><span class="grow">${AP.ic('filter', 16)} <b>Filter</b> <span class="muted">${AP.esc(filterSummary())}</span></span>${AP.ic('next', 16)}</summary>
      <div class="label">Gehzeit</div>
      <div class="chips" id="durChips">${DUR.map(([v, l]) => `<button class="chip ${st.dur === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="label">Rundtour</div>
      <div class="chips" id="roundChips"><button class="chip ${st.round ? 'on' : ''}" data-v="1">${AP.ic('route', 16)} Nur Rundtouren</button><button class="chip ${!st.round ? 'on' : ''}" data-v="0">Auch von A nach B</button></div>
      <div class="label">Aufstieg</div>
      <div class="chips" id="climbChips">${CLIMB.map(([v, l]) => `<button class="chip ${st.climb === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="label">Mein Tempo <span class="muted" style="text-transform:none;font-weight:500">(alle Gehzeiten passen sich an)</span></div>
      <div class="seg" id="tempoSeg">${TEMPO.map(([v, l]) => `<button data-v="${v}" class="${AP.settings.tempo === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="label">Anreise</div>
      <div class="chips" id="modeChips">${[['any', 'Egal'], ['oev', 'ÖV'], ['auto', 'Auto']].map(([v, l]) => `<button class="chip ${(st.mode || 'any') === v ? 'on' : ''}" data-v="${v}">${AP.ic(v === 'oev' ? 'train' : v === 'auto' ? 'car' : 'pin', 16)} ${l}</button>`).join('')}</div>
      <div class="label">Anreise höchstens</div>
      <div class="chips" id="travelChips">${TRAVEL.map(([v, l]) => `<button class="chip ${st.travel === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="label">Losfahren</div>
      <div class="chips" id="depChips">${DEP.filter(([v]) => v !== 'now' || st.day === 0).map(([v, l]) => `<button class="chip ${st.dep === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="label">Sortieren</div>
      <div class="chips" id="sortChips">${[['best', 'Lohnt sich am meisten'], ['travel', 'Kürzeste Anreise']].map(([v, l]) => `<button class="chip ${(st.sort || 'best') === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>
      </details>
      ${winter ? '<div id="snowNow"></div>' : ''}
      <div id="lateNote"></div>
      <div id="resHead" class="row" style="justify-content:space-between;margin-top:18px"></div>
      <div class="tlist" id="tlist">${o ? '<div class="skeleton sk-card"></div><div class="skeleton sk-card"></div>' : ''}</div>
      <details class="src-note"><summary class="muted">Woher kommen die Touren?</summary><p class="muted">Routen: beliebte Klassiker (Auswahl nach den meistgewanderten Touren auf komoot, SRF, Tourismus-Ranglisten; Weg auf markierten Wanderwegen, OpenStreetMap/BRouter oder SchweizMobil), SchweizMobil / ASTRA, SAC-Ski- und Schneeschuhtouren (swisstopo), Geowege (Erlebnis Geologie). Höhen: swisstopo. Gehzeit für Sommerrouten berechnet aus Länge und Höhenmetern (DIN 33466), Winterrouten mit offizieller Zeit, SAC-Touren mit SAC-Aufstiegszeit. Wegzustand vor Ort prüfen.</p></details>`;

    AP.$('#filters', el).ontoggle = (e) => { st.open = e.target.open; save(); };
    AP.$$('#seasonSeg button', el).forEach((b) => (b.onclick = () => { AP.settings.season = b.dataset.s; X.render(el); }));
    AP.$('#originBtn', el).onclick = () => X.pickOrigin(() => X.render(el));
    const bind = (id, key, num) => AP.$$(`#${id} .chip`, el).forEach((b) => (b.onclick = () => { st[key] = num ? Number(b.dataset.v) : b.dataset.v; save(); X.render(el); }));
    bind('depChips', 'dep'); bind('climbChips', 'climb');
    AP.$$('#roundChips .chip', el).forEach((b) => (b.onclick = () => { st.round = b.dataset.v === '1'; save(); X.render(el); }));
    AP.$$('#tempoSeg button', el).forEach((b) => (b.onclick = () => { AP.settings.tempo = Number(b.dataset.v); X.render(el); }));
    const dc = AP.$('#dayChips .chip.on', el); if (dc && st.day > 2) dc.scrollIntoView({ inline: 'center', block: 'nearest' });
    const kc = AP.$('#kindChips .kchip.on', el); if (kc && kc.offsetLeft > 200) kc.parentElement.scrollLeft = kc.offsetLeft - 60;
    bind('dayChips', 'day', true); bind('durChips', 'dur'); bind('travelChips', 'travel', true); AP.$$('#kindChips .kchip', el).forEach((b) => (b.onclick = () => { st.kind = b.dataset.v; save(); X.render(el); })); bind('sortChips', 'sort'); bind('modeChips', 'mode');

    if (!o) {
      AP.$('#tlist', el).innerHTML = `<div class="card"><b>Von wo fährst du los?</b><p class="muted">Damit ich dir Touren mit kurzer Anreise zeigen kann.</p>
        <div class="row" style="gap:8px"><button class="btn primary grow" id="gpsOrigin">${AP.ic('gps', 18)} Mein Standort</button><button class="btn grow" id="typeOrigin">${AP.ic('search', 18)} Ort eingeben</button></div></div>`;
      AP.$('#gpsOrigin', el).onclick = async () => { await X.originFromGps(); X.render(el); };
      AP.$('#typeOrigin', el).onclick = () => X.pickOrigin(() => X.render(el));
      AP.map.showTours([]);
      return;
    }

    if (winter) snowNow(el, o);
    await AP.data.ready;
    if (st.kind === 'skitour') await AP.data.load('ski');
    const token = ++renderToken;
    if (winter && st.kind === 'ski') return renderSki(el, o, token);
    if (st.kind === 'sights') return renderSights(el, o, token);
    const pool = AP.data.tours.filter((t) => kindOk(t) && durOk(AP.data.time(t)));
    results = pool
      .map((t) => ({ t, est: estTravel(o, t) }))
      .filter((r) => r.est <= st.travel * 1.1)
      .map((r) => ({ ...r, late: X.tooLate(r.t, r.est), bonus: attract(r.t) }))
      .map((r) => ({ ...r, score: baseScore(r) }))
      .sort((a, b) => a.score - b.score);
    if (st.area) results = results.filter((r) => st.area.contains(r.t.s));
    X.all = results; X.shown = 30;
    results = results.slice(0, 30);
    userScrolled = false;
    areaChip(el);
    const lateN = results.filter((r) => r.late).length;
    AP.$('#lateNote', el).innerHTML = lateN && lateN === results.length
      ? `<div class="notice warn" style="margin-top:12px">${AP.ic('clock')}<span>Für heute ist es zu spät, um noch vor dem Eindunkeln zurück zu sein. <button class="chip" id="toTomorrow" style="margin-top:6px">Touren für morgen zeigen</button></span></div>`
      : lateN ? `<div class="notice info" style="margin-top:12px">${AP.ic('clock')}<span>${lateN} Touren sind heute zu lang bis zum Eindunkeln und stehen weiter unten.</span></div>` : '';
    const tt = AP.$('#toTomorrow', el); if (tt) tt.onclick = () => { st.day = 1; save(); X.render(el); };
    wxDone = false;
    drawList(el);
    if (!results.length) return;
    // Wetter am höchsten Punkt für alle Kandidaten in einer Anfrage
    const date = AP.isoDate(X.date());
    try {
      const pts = results.map((r) => ({ ll: highPoint(r.t), ele: r.t.max }));
      const wx = await AP.weather.daily(pts, date);
      if (token !== renderToken) return;
      results.forEach((r, i) => {
        r.wx = wx[i];
        const w = wx[i];
        r.wxv = !w || w.code == null ? null : w.code >= 95 || (w.pp >= 70) || w.gust >= 70 ? 'r' : w.pp >= 40 || w.gust >= 50 ? 'y' : 'g';
        r.score = baseScore(r) + (st.sort === 'travel' ? 0 : r.wxv === 'r' ? 150 : r.wxv === 'y' ? 45 : 0);
      });
      // Liste nur neu ordnen, solange man noch nicht darin blättert (sonst springt sie unter dem Finger)
      const sc = AP.$('#panelScroll'), hdr = AP.$('#resHead', el);
      const scrolledIn = sc && hdr && sc.scrollTop > hdr.offsetTop - 40;
      if (!scrolledIn) results.sort((a, b) => a.score - b.score);
      wxDone = true;
      drawList(el, true);
    } catch { /* ohne Wetter weiter */ }
    if (X.mode() === 'oev') loadConnections(el, token, date);
  };

  // ---------- Schnee jetzt (Winter): gemessen, mit Knopf zur Karte ----------
  async function snowNow(el, o) {
    const list = await AP.snow.near(o.ll, 40, 90).catch(() => []);
    const box = AP.$('#snowNow', el); if (!box || !list.length) return;
    const top = list.filter((s) => s.cm > 0).sort((a, b) => b.cm - a.cm).slice(0, 3);
    box.innerHTML = `<button class="snow-now" id="snowNowBtn"><span class="sn-ic">${AP.ic('snow', 22)}</span><span class="grow"><b>Schnee jetzt</b><small>${top.length ? top.map((s) => `${AP.esc(s.name)} <b>${Math.round(s.cm)} cm</b>`).join(' · ') : 'In deiner Nähe liegt gerade kaum Schnee'}</small></span><span class="sn-go">${AP.ic('map', 16)} Karte</span></button>`;
    AP.$('#snowNowBtn', box).onclick = () => { AP.panel.set('peek'); AP.snow.toggle(true); };
  }

  // ---------- Skigebiete ----------
  let ski = null;
  async function renderSki(el, o, token) {
    ski = ski || (await fetch('data/ski.json').then((r) => r.json()).catch(() => []));
    const date = AP.isoDate(X.date());
    let list = ski.map((r) => ({ name: r[0], region: r[1], ll: [r[3], r[2]], min: r[4], max: r[5], km: r[6], station: r[7], url: r[8] }))
      .map((r) => ({ ...r, est: Math.round(18 + 1.3 * (AP.dist(o.ll, r.ll) / 1000)) }))
      .filter((r) => r.est <= st.travel * 1.1).sort((a, b) => a.est - b.est).slice(0, 16);
    const draw = () => {
      if (token !== renderToken || !AP.$('#tlist', el) || !AP.$('#resHead', el)) return;
      AP.$('#resHead', el).innerHTML = `<b>${list.length < ski.length ? `${list.length} nächste von ${ski.length} Skigebieten` : `${list.length} Skigebiete`}</b><span class="muted">nach Anreise${list[0]?.wx ? ' und Wetter' : ''} · alle über die Suche</span>`;
      AP.$('#tlist', el).innerHTML = list.length ? list.map((r, i) => `
        <div class="tcard" data-key="ski:${i}" data-ski-open="${i}">
          ${r.wx?.code != null ? `<div class="t-wx">${AP.wxIcon(r.wx.code)}<span class="num">${Math.round(r.wx.tmax)}°</span></div>` : ''}
          <div class="t-title"><span class="t-rank">${i + 1}</span>${AP.esc(r.name)}</div>
          <div class="t-from">${AP.esc(r.region)} · ${r.max ? `${AP.fmtNum(r.min)} bis ${AP.fmtNum(r.max)} m` : `auf ca. ${AP.fmtNum(r.min)} m`}${r.km ? ` · ${r.km} km Pisten` : ''}</div>
          ${r.sn ? `<div class="ski-snow">${AP.ic('snow', 15)}<span><b>${Math.round(r.sn.cm)} cm</b> Schnee gemessen in ${AP.esc(r.sn.name)}${r.sn.ele ? ` (${AP.fmtNum(r.sn.ele)} m)` : ''}</span></div>` : ''}
          ${r.wx?.snow != null ? `<div class="t-stats num"><span>${AP.ic('snow')}${r.wx.snow > 0 ? `${Math.round(r.wx.snow)} cm Neuschnee erwartet` : 'kein Neuschnee erwartet'}</span><span>${AP.ic('wind')}Böen ${Math.round(r.wx.gust ?? 0)} km/h</span></div>` : ''}
          <div class="t-ov ${r.conn ? '' : 'loading'}">${AP.ic('train')}<span class="grow">${r.conn ? `Ab ${AP.esc(o.name)} <b class="num">${AP.fmtMin(r.conn.min)}</b> · ${r.conn.transfers ? r.conn.transfers + '× umsteigen' : 'direkt'}` : `ca. ${AP.fmtMin(r.est)} Anreise`}</span><span class="muted">bis ${AP.esc(r.station)}</span></div>
          <div class="row" style="gap:8px;margin-top:10px">
            ${AP.extA(r.url, `${AP.ic('external', 16)} Pisten`, 'btn sm grow')}
            <a class="btn sm grow" href="${AP.transit.sbbLink(o.name, r.station, date, '07:30')}" target="_blank" rel="noopener">${AP.ic('train', 16)} Fahrplan</a>
            <button class="btn sm" data-ski="${i}" aria-label="Auf Karte">${AP.ic('map', 16)}</button>
          </div>
        </div>`).join('') : `<div class="card"><b>Kein Skigebiet in dieser Anreisezeit</b><p class="muted">Erlaube unter Filter eine längere Anreise.</p></div>`;
      AP.$$('[data-ski]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); AP.panel.set('peek'); AP.map.flyTo(list[+b.dataset.ski].ll, 12); }));
      AP.$$('[data-ski-open]', el).forEach((c) => (c.onclick = (e) => { if (e.target.closest('a,button')) return; X.openSki(list[+c.dataset.skiOpen]); }));
      // Nummern auf der Karte wie bei den Touren, Liste und Karte gehören zusammen
      skiItems = new Map(list.map((r, i) => [`ski:${i}`, { key: `ski:${i}`, s: r.ll, r }]));
      const key = AP.map.hlKey;
      AP.map.showTours([], { numbered: [...skiItems.values()] });
      AP.map.hlKey = null;
      syncMap(AP.$('#tlist', el), key);
    };
    draw();
    // gemessener Schnee in der Nähe jedes Skigebiets
    AP.snow.near(o.ll, 1, 1).catch(() => []).then(() => {
      if (token !== renderToken || !AP.snow.list.length) return;
      list.forEach((r) => { const s = AP.snow.list.map((x) => ({ ...x, d: AP.dist(r.ll, x.ll) })).filter((x) => x.d < 15000 && x.cm > 0).sort((a, b) => a.d - b.d)[0]; if (s) r.sn = s; });
      draw();
    });
    // Skigebiete und Pisten auf der Karte zeigen
    if (AP.map.overlays.ski === false) { AP.map.overlays.ski = true; AP.store.set('overlays4', AP.map.overlays); AP.map.applyOverlays(); }
    AP.map.fit(list.slice(0, 10).map((r) => r.ll).concat([o.ll]));
    try {
      const q = new URLSearchParams({ latitude: list.map((r) => r.ll[1]).join(','), longitude: list.map((r) => r.ll[0]).join(','), elevation: list.map((r) => r.max || r.min).join(','),
        daily: 'weather_code,temperature_2m_max,snowfall_sum,wind_gusts_10m_max', timezone: 'Europe/Zurich', start_date: date, end_date: date });
      const d = await AP.fetchJSON('https://api.open-meteo.com/v1/forecast?' + q, { ttl: 30 * 60e3 });
      const arr = Array.isArray(d) ? d : [d];
      if (token !== renderToken) return;
      list.forEach((r, i) => { const dd = arr[i]?.daily; if (dd) r.wx = { code: dd.weather_code?.[0], tmax: dd.temperature_2m_max?.[0], snow: dd.snowfall_sum?.[0], gust: dd.wind_gusts_10m_max?.[0] }; });
      draw();
    } catch {}
    const time = st.day === 0 && new Date().getHours() >= 7 ? AP.fmtTime(new Date()) : '07:30';
    for (const r of list.slice(0, 8)) {
      if (token !== renderToken) return;
      try { const cs = await AP.transit.connections(o.id || o.name, r.station, { date, time, limit: 3 }); r.conn = cs.sort((a, b) => a.min - b.min)[0]; } catch {}
      if (token === renderToken) draw();
    }
  }

  // Höchster Punkt: Profilpunkte sind gleichmässig über die Strecke verteilt, also die Stelle
  // mit demselben Anteil an der echten (kumulierten) Länge entlang der Linie suchen
  function highPoint(t) {
    if (t.hpFine) return t.hpFine; // genaues Höhenprofil schon geladen
    if (!t.p?.length || !t.g?.length) return t.s;
    if (t.g.length === 1 || t.p.length === 1) return t.g[0];
    const i = t.p.indexOf(Math.max(...t.p));
    return AP.data.along(t.g, i / (t.p.length - 1));
  }
  X.highPoint = highPoint;

  function drawList(el, keepMap) {
    const list = AP.$('#tlist', el), head = AP.$('#resHead', el);
    if (!list) return;
    if (!results.length) {
      head.innerHTML = '';
      list.innerHTML = `<div class="card"><b>Keine passende Tour gefunden</b><p class="muted">${st.area ? 'In diesem Kartenausschnitt passt keine Tour. Verschiebe die Karte oder zeige die ganze Schweiz.' : 'Erlaube eine längere Anreise oder eine andere Gehzeit.'}</p></div>`;
      AP.map.showTours([]);
      return;
    }
    const total = X.all?.length || results.length;
    head.innerHTML = `<b>${total > results.length ? `${results.length} von ${total} Touren` : `${results.length} Vorschläge`}${st.area ? ' hier' : ''}</b><span class="muted">${st.sort === 'travel' ? 'kürzeste Anreise zuerst' : wxDone ? 'Aussicht, Anreise und Wetter' : 'Aussicht und Anreise'}</span>`;
    list.innerHTML = results.map(cardHtml).join('') + (total > results.length ? `<button class="btn block" id="moreTours" style="margin-top:4px">${AP.ic('plus', 18)} Weitere Touren (noch ${total - results.length})</button>` : '');
    const mb = AP.$('#moreTours', list);
    if (mb) {
      const more = () => { if (!mb.isConnected) return; io?.disconnect(); const seen = new Set(results); results = results.concat(X.all.filter((r) => !seen.has(r)).slice(0, 30)); drawList(el, true); };
      mb.onclick = more;
      // beim Herunterscrollen automatisch weiterladen: man kann alle Touren durchblättern
      const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more(); }, { rootMargin: '400px' }) : null;
      io?.observe(mb);
    }
    AP.$$('.tcard', list).forEach((b) => (b.onclick = () => AP.tour.open(b.dataset.key, { fromDiscover: true })));
    // alle Touren der Liste mit ihrer Nummer auf der Karte (überdeckte Nummern blendet die Karte aus)
    const top = results.map((r) => r.t);
    const key = AP.map.hlKey;
    AP.map.showTours(top.slice(0, 90), { numbered: top.slice(0, 90) });
    AP.map.hlKey = null;
    syncMap(list, key);
    if (keepMap || st.area) return;
    if (AP.app.tab === 'discover') AP.map.fit(top.slice(0, 8).flatMap((t) => [t.s, t.e]).concat([AP.settings.origin.ll]));
  }

  // Liste und Karte gehören zusammen: die Tour oben in der Liste ist auf der Karte hervorgehoben
  let syncIo = null, userScrolled = false, skiItems = new Map();
  const getItem = (k) => (k?.startsWith('ski:') ? skiItems.get(k) : AP.data.get(k));
  X.openSki = (r) => r && AP.app.go('place', { ll: r.ll, name: r.name, ele: r.max || r.min, type: 'ski' });
  X.skiItem = (k) => skiItems.get(k);
  function syncMap(list, keepKey) {
    syncIo?.disconnect();
    const root = AP.$('#panelScroll');
    if (!('IntersectionObserver' in window) || !root) return;
    const seen = new Map();
    syncIo = new IntersectionObserver((es) => {
      es.forEach((e) => seen.set(e.target, e.isIntersecting));
      if (AP.app.view !== 'discover') return;
      const first = AP.$$('.tcard[data-key]', list).find((c) => seen.get(c));
      const t = first && getItem(first.dataset.key);
      if (t && t.key !== AP.map.hlKey) { AP.$$('.tcard.hl', list).forEach((c) => c !== first && c.classList.remove('hl')); first.classList.add('hl'); AP.map.hlTour(t, { pan: userScrolled }); }
    }, { root, rootMargin: '-28% 0px -50% 0px' });
    AP.$$('.tcard[data-key]', list).forEach((c) => syncIo.observe(c));
    if (!root._apScroll) { root._apScroll = true; root.addEventListener('scroll', () => { userScrolled = true; }, { passive: true }); }
    // gleich zu Beginn die beste Tour hervorheben (oder die vorher markierte behalten)
    const c0 = (keepKey && AP.$(`.tcard[data-key="${CSS.escape(keepKey)}"]`, list)) || AP.$('.tcard[data-key]', list), t0 = c0 && getItem(c0.dataset.key);
    if (t0) { AP.$$('.tcard.hl', list).forEach((c) => c.classList.remove('hl')); c0.classList.add('hl'); AP.map.hlTour(t0); }
  }
  // Nummer auf der Karte angetippt: Karte in der Liste zeigen
  AP.on('tour:focus', (key) => {
    const c = AP.$(`#tlist .tcard[data-key="${CSS.escape(key)}"]`); if (!c) return;
    if (AP.panel.get() === 'peek') AP.panel.set('half');
    c.scrollIntoView({ behavior: 'smooth', block: 'center' });
    c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1200);
  });

  async function loadConnections(el, token, date) {
    const o = AP.settings.origin;
    const now = new Date();
    let time = X.depTime() || (st.day === 0 && now.getHours() >= 7 ? AP.fmtTime(now) : '07:30');
    if (st.day === 0 && X.depTime() && +X.depTime().slice(0, 2) < now.getHours()) time = AP.fmtTime(now);
    // Abends: typische Verbindung am nächsten Morgen zeigen statt Nachtverbindungen
    if (st.day === 0 && now.getHours() >= 15) { const tm = new Date(); tm.setDate(tm.getDate() + 1); date = AP.isoDate(tm); time = '07:30'; }
    // drei Abfragen gleichzeitig statt nacheinander (lädt viel schneller)
    let next = 0;
    const one = async () => {
      while (next < Math.min(results.length, 10)) {
        const i = next++;
        if (token !== renderToken) return;
        const r = results[i];
        if (r.conn) continue;
        await AP.tour.stops(r.t);
        if (!r.t.ss) { r.connErr = true; continue; }
        try {
          const cs = await AP.transit.connections(o.id || o.name, r.t.ss.id, { date, time, limit: 3 });
          const best = cs.sort((a, b) => a.min - b.min)[0];
          if (best) { r.conn = best; r.est = best.min; } else r.connErr = true;
        } catch { r.connErr = true; }
        if (token !== renderToken) return;
        const slot = AP.$(`[data-key="${r.t.key}"]`, el);
        if (slot) { const tmp = document.createElement('div'); tmp.innerHTML = cardHtml(r, i); const n = tmp.firstElementChild; n.onclick = () => AP.tour.open(r.t.key, { fromDiscover: true }); slot.replaceWith(n); }
      }
    };
    await Promise.all([one(), one(), one()]);
  }
  // Kompakte Zeile (Ortsansicht, Suche)
  X.rowHtml = (t) => `<button class="list-item" data-tour="${t.key}"><div class="li-ic" style="background:color-mix(in srgb, var(--accent) 14%, #fff);color:var(--accent)">${AP.ic(t.loop ? 'route' : 'walk')}</div><div class="grow"><b>${AP.esc(t.name)}</b><small>${AP.fmtMin(AP.data.time(t))} · ${AP.fmtKm(t.km)} · ${AP.fmtNum(t.up)} m auf${t.loop ? ' · Rundtour' : ''}</small></div>${AP.ic('next', 18)}</button>`;

  // ---------- Ausflugsziele ----------
  async function renderSights(el, o, token) {
    const winter = AP.settings.season === 'winter';
    const list = AP.data.sights.filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter'))
      .map((s) => ({ s, est: Math.round(18 + 1.3 * (AP.dist(o.ll, s.ll) / 1000)) }))
      .filter((r) => r.est <= st.travel * 1.1)
      .sort((a, b) => (a.s.rank - b.s.rank) * 25 + a.est - b.est).slice(0, 30);
    const draw = () => {
      AP.$('#resHead', el).innerHTML = `<b>${list.length} Ausflugsziele</b><span class="muted">${winter ? 'im Winter offen' : 'Sommer und ganzjährig'}</span>`;
      AP.$('#tlist', el).innerHTML = list.length ? list.map((r) => `<button class="tcard" data-sight="${r.s.id}">
        ${r.wx?.code != null ? `<div class="t-wx">${AP.wxIcon(r.wx.code)}<span class="num">${Math.round(r.wx.tmax)}°</span></div>` : ''}
        <div class="t-title">${AP.esc(r.s.name)}</div>
        <div class="t-from">${AP.esc(AP.place.CAT[r.s.cat] || '')} · ${AP.esc(r.s.region)}</div>
        <p class="muted" style="margin:6px 0 0;line-height:1.45;font-size:13.5px">${AP.esc(r.s.desc)}</p>
        <div class="t-ov">${AP.ic('train')}<span class="grow">grob geschätzt ca. ${AP.fmtMin(r.est)} Anreise</span></div></button>`).join('') : `<div class="card"><b>Nichts in dieser Anreisezeit</b><p class="muted">Erlaube unter Filter eine längere Anreise.</p></div>`;
      AP.$$('[data-sight]', el).forEach((b) => (b.onclick = () => AP.app.go('place', { sight: b.dataset.sight })));
    };
    draw();
    AP.map.showTours([]);
    AP.map.fit(list.slice(0, 12).map((r) => r.s.ll).concat([o.ll]));
    try {
      const wx = await AP.weather.daily(list.map((r) => ({ ll: r.s.ll })), AP.isoDate(X.date()));
      if (token !== renderToken) return;
      list.forEach((r, i) => (r.wx = wx[i]));
      draw();
    } catch {}
  }

  X.connFor = (key) => results.find((r) => r.t.key === key)?.conn || null;

  // ---------- Startort ----------
  X.originFromGps = async () => {
    const me = await AP.map.locate(false);
    if (!me) return;
    try {
      const s = await AP.transit.nearest(me.ll);
      if (s) { AP.settings.origin = s; AP.toast('Start ab ' + s.name); }
    } catch { AP.toast('Haltestelle nicht gefunden'); }
  };
  X.pickOrigin = (done) => {
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Startort</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <input class="search" id="oq" placeholder="Ort oder Bahnhof, z. B. Winterthur" autocomplete="off" />
      <div class="spacer"></div>
      <button class="btn block" id="oGps">${AP.ic('gps', 18)} Nächste Haltestelle bei mir</button>
      <div class="card" id="oRes" style="margin-top:12px;display:none"></div>`, (c, close) => {
      const inp = AP.$('#oq', c), out = AP.$('#oRes', c);
      let tm;
      inp.focus();
      inp.oninput = () => {
        clearTimeout(tm);
        tm = setTimeout(async () => {
          const q = inp.value.trim();
          const seen = new Set();
          const res = q.length < 2 ? [] : (await AP.transit.search(q).catch(() => [])).filter((s) => { const k = s.id || s.name; if (!k || seen.has(k)) return false; seen.add(k); return true; });
          out.style.display = q.length >= 2 ? '' : 'none';
          out.innerHTML = res.length ? '' : '<p class="muted" style="padding:12px;margin:0">Keine Treffer gefunden.</p>';
          out.innerHTML += res.map((s, i) => `<button class="list-item" data-i="${i}"><div class="li-ic">${AP.ic('train')}</div><div class="grow"><b>${AP.esc(s.name)}</b></div></button>`).join('');
          AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => { AP.settings.origin = res[+b.dataset.i]; close(); done && done(); }));
        }, 250);
      };
      AP.$('#oGps', c).onclick = async () => { await X.originFromGps(); close(); done && done(); };
    });
  };
})();
