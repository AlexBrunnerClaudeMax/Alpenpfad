/* Suche wie bei Maps: Orte, Gipfel, Adressen (swisstopo), Haltestellen, Touren, Ausflugsziele */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.search = {});
  const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const ORIGIN = { gg25: 'Gemeinde', zipcode: 'PLZ', address: 'Adresse', parcel: 'Parzelle', district: 'Bezirk', kantone: 'Kanton', gazetteer: 'Ort', haltestellen: 'Haltestelle' };
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  S.query = async (q, { stationsOnly = false } = {}) => {
    q = q.trim();
    if (q.length < 2) return [];
    const nq = norm(q);
    await AP.data.ready;
    const local = [];
    if (!stationsOnly) {
      AP.data.sights.forEach((s) => { if (norm(s.name).includes(nq)) local.push({ kind: 'sight', name: s.name, sub: (AP.place.CAT[s.cat] || '') + ' · ' + s.region, ll: s.ll, id: s.id }); });
      const seen = new Set();
      for (const t of AP.data.tours) {
        if (local.length > 9) break;
        if (seen.has(t.name) || !norm(t.name + ' ' + t.fromTo).includes(nq)) continue;
        seen.add(t.name);
        local.push({ kind: 'tour', name: t.name, sub: `${t.winter ? (t.kind === 'snowshoe' ? 'Schneeschuh' : 'Winterwandern') : 'Wanderung'} · ${AP.fmtMin(AP.data.time(t))}${t.loop ? ' · Rundtour' : ''}`, key: t.key, ll: t.s });
      }
    }
    const [geo, st] = await Promise.all([
      stationsOnly ? [] : AP.fetchJSON(`https://api3.geo.admin.ch/rest/services/api/SearchServer?type=locations&sr=4326&limit=8&lang=de&searchText=${encodeURIComponent(q)}`, { ttl: 36e5, timeout: 8000 }).then((d) => d.results || []).catch(() => []),
      AP.fetchJSON(`https://transport.opendata.ch/v1/locations?type=station&query=${encodeURIComponent(q)}`, { ttl: 36e5, timeout: 8000 }).then((d) => d.stations || []).catch(() => [])
    ]);
    const stations = st.filter((s) => s.id && s.coordinate?.x).slice(0, stationsOnly ? 8 : 4).map((s) => ({ kind: 'station', name: s.name, sub: 'Haltestelle', id: s.id, icon: s.icon, ll: [s.coordinate.y, s.coordinate.x] }));
    const places = geo.filter((r) => r.attrs.origin !== 'haltestellen').map((r) => {
      const a = r.attrs, lab = strip(a.label);
      const m = /^(.*?)\s*\(([A-Z]{2})\)\s*-\s*(.*)$/.exec(lab);
      const typ = (/<i>([^<]+)<\/i>/.exec(a.label) || [])[1];
      return { kind: 'place', name: m ? m[1].replace(typ || '', '').trim() : lab.replace(typ || '', '').trim(), sub: [typ ? typ.replace(/_/g, ' ') : ORIGIN[a.origin] || 'Ort', m ? `${m[3]} ${m[2]}` : ''].filter(Boolean).join(' · '), ll: [a.lon, a.lat], origin: a.origin };
    });
    const seenP = new Set(local.filter((x) => x.kind === 'sight').map((x) => x.name.toLowerCase()));
    let flur = 0;
    const placesF = places.filter((p) => {
      const k = p.name.toLowerCase();
      if (/^Flurname/.test(p.sub)) { if (flur++ >= 1 || seenP.has(k)) return false; }
      if (seenP.has(k + '|' + p.sub.split(' · ')[0])) return false;
      seenP.add(k + '|' + p.sub.split(' · ')[0]);
      return true;
    }).map((p) => ({ ...p, sub: p.sub.replace('Flurname swisstopo', 'Flurname') }));
    return [...local.filter((x) => x.kind === 'sight').slice(0, 3), ...placesF.slice(0, 5), ...stations, ...local.filter((x) => x.kind === 'tour').slice(0, 4)];
  };

  const ICON = { sight: 'star', tour: 'route', place: 'pin', station: 'train' };
  S.rowHtml = (r, i) => `<button class="list-item" data-i="${i}">
    <div class="li-ic ${r.kind}">${r.kind === 'station' ? AP.map.oevSvg({ train: 'train', bus: 'bus', tram: 'tram', ship: 'boat', cableway: 'cable', funicular: 'funi' }[r.icon] || 'bus', 26) : AP.ic(ICON[r.kind])}</div>
    <div class="grow"><b>${AP.esc(r.name)}</b><small>${AP.esc(r.sub)}</small></div></button>`;

  S.open = (r) => {
    S.close();
    if (r.kind === 'tour') return AP.tour.open(r.key);
    if (r.kind === 'sight') return AP.app.go('place', { sight: r.id });
    if (r.kind === 'station') return AP.app.go('station', { id: r.id, name: r.name, ll: r.ll });
    AP.app.go('place', { ll: r.ll, name: r.name, type: r.origin === 'gg25' ? 'place' : 'poi' });
  };

  S.init = () => {
    const bar = AP.$('#searchBar'), inp = AP.$('#sbInput'), out = AP.$('#sbResults');
    AP.$('#sbIcon').innerHTML = AP.ic('search', 20);
    AP.$('#sbClear').innerHTML = AP.ic('close', 18);
    let tm, res = [], tok = 0;
    const run = async () => {
      const q = inp.value;
      const my = ++tok;
      if (q.trim().length < 2) { out.classList.add('hidden'); return; }
      res = await S.query(q);
      if (my !== tok) return;
      out.innerHTML = res.length ? res.map(S.rowHtml).join('') + (AP.ai ? `<button class="list-item ai-row" data-ai>${AP.ic('spark')}<div class="grow"><b>KI fragen</b><small>«${AP.esc(q)}»</small></div></button>` : '') : `<p class="muted" style="padding:12px">Nichts gefunden.</p>`;
      out.classList.remove('hidden');
      AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => S.open(res[+b.dataset.i])));
      const ai = AP.$('[data-ai]', out); if (ai) ai.onclick = () => { S.close(); AP.ai.open(q); };
    };
    inp.addEventListener('input', () => { bar.classList.toggle('has-text', !!inp.value); clearTimeout(tm); tm = setTimeout(run, 220); });
    inp.addEventListener('focus', () => { bar.classList.add('focus'); if (inp.value.trim().length >= 2) out.classList.remove('hidden'); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && res[0]) S.open(res[0]); if (e.key === 'Escape') S.close(); });
    AP.$('#sbClear').onclick = () => { inp.value = ''; bar.classList.remove('has-text'); out.classList.add('hidden'); inp.focus(); };
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#searchBar, #sbResults')) { out.classList.add('hidden'); bar.classList.remove('focus'); } });
  };
  S.close = () => { AP.$('#sbResults').classList.add('hidden'); AP.$('#searchBar').classList.remove('focus'); AP.$('#sbInput').blur(); };

  // Auswahl-Dialog (z. B. Ziel für Verbindung)
  S.pick = (title, done, opts = {}) => {
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">${AP.esc(title)}</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <input class="search" id="pkq" placeholder="${opts.stationsOnly ? 'Haltestelle oder Ort' : 'Ort, Gipfel, Haltestelle'}" autocomplete="off" />
      <div class="card" id="pkRes" style="margin-top:12px;display:none"></div>`, (c, close) => {
      const inp = AP.$('#pkq', c), out = AP.$('#pkRes', c);
      let tm, res = [];
      inp.focus();
      inp.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => {
        res = await S.query(inp.value, opts);
        out.style.display = res.length ? '' : 'none';
        out.innerHTML = res.map(S.rowHtml).join('');
        AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => { close(); done(res[+b.dataset.i]); }));
      }, 220); };
    });
  };
})();
