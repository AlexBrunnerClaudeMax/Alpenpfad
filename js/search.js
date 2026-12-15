/* Suche wie bei Maps: Orte, Gipfel, Adressen (swisstopo), Haltestellen, Touren, Ausflugsziele */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.search = {});
  const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const ORIGIN = { gg25: 'Gemeinde', zipcode: 'PLZ', address: 'Adresse', parcel: 'Parzelle', district: 'Bezirk', kantone: 'Kanton', gazetteer: 'Ort', haltestellen: 'Haltestelle' };
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // Ähnlichkeit 0..1: exakt, Wortanfang, alle Wörter vorhanden, Buchstaben-Trigramme (verträgt Tippfehler)
  const words = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
  const tri = (s) => { const t = new Set(), x = `  ${s} `; for (let i = 0; i < x.length - 2; i++) t.add(x.slice(i, i + 3)); return t; };
  S.score = (q, name) => {
    const a = words(q), b = words(name);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (b.startsWith(a)) return 0.92;
    const qa = a.split(' '), bw = b.split(' ');
    if (qa.every((w) => bw.some((x) => x.startsWith(w)))) return 0.85;
    if (b.includes(a)) return 0.7;
    const hit = qa.filter((w) => w.length > 1 && bw.some((x) => x.startsWith(w) || (w.length > 3 && x.includes(w)))).length / qa.length;
    const A = tri(a), B = tri(b); let n = 0; A.forEach((g) => B.has(g) && n++);
    const dice = (2 * n) / (A.size + B.size);
    return Math.max(hit * 0.6, dice);
  };
  const MIN = 0.45;
  // Kategorien von swisstopo lesbar machen
  const TYP = [[/Gebaeude( Einzelhaus)?/g, 'Gebäude'], [/Huegel/g, 'Hügel'], [/Uebrige/g, 'Übrige'], [/Oeffentlich/g, 'Öffentlich'], [/Gewaesser/g, 'Gewässer'], [/Huette/g, 'Hütte'], [/Flurname swisstopo/g, 'Flurname'], [/_/g, ' ']];
  const typText = (t) => TYP.reduce((s, [r, v]) => s.replace(r, v), String(t || '')).trim();
  const STATION_WORDS = /\b(bahnhof|bhf|hb|hauptbahnhof|station|haltestelle|bushaltestelle|bus|tram|gare|stazione)\b/i;
  const tourSub = (t) => `${t.own ? 'Eigene Route' : t.kind === 'skitour' ? 'Skitour' : t.kind === 'snowshoe' ? 'Schneeschuh' : t.kind === 'winterhike' ? 'Winterwandern' : 'Wanderung'} · ${AP.fmtMin(AP.data.time(t))}${t.loop ? ' · Rundtour' : ''}${t.fromTo && !t.own && t.fromTo.length < 60 ? ' · ' + t.fromTo : ''}`;

  S.query = async (q, { stationsOnly = false } = {}) => {
    q = q.trim();
    if (q.length < 2) return [];
    await AP.data.ready;
    // Andere Saison und Skitouren im Hintergrund nachladen (höchstens kurz darauf warten)
    const allP = stationsOnly ? null : Promise.race([AP.data.all.catch(() => null), new Promise((r) => setTimeout(r, 2500))]);
    const [geo, st] = await Promise.all([
      stationsOnly ? [] : AP.fetchJSON(`https://api3.geo.admin.ch/rest/services/api/SearchServer?type=locations&sr=4326&limit=12&lang=de&searchText=${encodeURIComponent(q)}`, { ttl: 36e5, timeout: 8000 }).then((d) => d.results || []).catch(() => []),
      AP.fetchJSON(`https://transport.opendata.ch/v1/locations?type=station&query=${encodeURIComponent(q)}`, { ttl: 36e5, timeout: 8000 }).then((d) => d.stations || []).catch(() => []),
      allP
    ]);
    const local = [];
    if (!stationsOnly) {
      (AP.map.skiList || []).forEach((r) => { const sc = Math.max(S.score(q, r[0]), S.score(q, r[0].split(/ \(| – | - /)[0]), S.score(q, String(r[7] || '')) * 0.8); if (sc >= 0.6) local.push({ kind: 'ski', name: r[0], sub: `Skigebiet · ${r[5] ? AP.fmtNum(r[4]) + '–' + AP.fmtNum(r[5]) + ' m' : 'bei ' + AP.fmtNum(r[4]) + ' m'} · ${r[1]}`, ll: [r[3], r[2]], r, sc }); });
      AP.data.sights.forEach((s) => { const sc = S.score(q, s.name); if (sc >= MIN) local.push({ kind: 'sight', name: s.name, sub: (AP.place.CAT[s.cat] || '') + ' · ' + s.region, ll: s.ll, id: s.id, sc }); });
      const seen = new Map();
      // Katalog plus eigene Routen; gleiche Touren nur einmal, verschiedene Etappen (gleicher Name, andere Strecke) alle
      for (const t of AP.data.tours.concat(AP.store.get('own', []))) {
        const sc = Math.max(S.score(q, t.name), S.score(q, t.fromTo || '') * 0.9, S.score(q, `${t.name} ${t.fromTo || ''}`) * 0.95);
        if (sc < MIN) continue;
        const k = norm(t.name + '|' + (t.fromTo || '')), o = seen.get(k);
        if (o && o.sc >= sc) continue;
        const row = { kind: 'tour', name: t.name, sub: tourSub(t), key: t.key, ll: t.s, sc: sc + (t.winter === (AP.settings.season === 'winter') ? 0.03 : 0) + (t.l === 'kl' ? 0.02 : 0) };
        seen.set(k, row);
      }
      local.push(...[...seen.values()].sort((a, b) => b.sc - a.sc).slice(0, 8));
    }
    const stationQ = STATION_WORDS.test(q);
    const qs = q.replace(STATION_WORDS, ' ');
    const stations = st.filter((s) => s.id && s.coordinate?.x).map((s, i) => {
      const sc = Math.max(S.score(q, s.name), stationQ ? S.score(qs, s.name) : 0);
      return { kind: 'station', name: s.name, sub: 'Haltestelle', id: s.id, icon: s.icon, ll: [s.coordinate.y, s.coordinate.x], sc: sc - i * 0.005 };
    }).filter((s) => s.sc >= MIN || stationQ).slice(0, stationsOnly ? 8 : 5);
    // swisstopo-Treffer: «<i>Typ</i> <b>Name</b> (KT) - Gemeinde», Gemeinden: «<b>Name (KT)</b>»
    const places = geo.filter((r) => r.attrs.origin !== 'haltestellen').map((r) => {
      const a = r.attrs, typ = (/<i>([^<]+)<\/i>/.exec(a.label) || [])[1] || '';
      // mehrsprachige Namen «Matterhorn Mont Cervin|Monte Cervino»: nur den ersten zeigen
      const lab = strip(String(a.label).replace(/<i>[^<]*<\/i>/g, '')).replace(/\|[^(|]*(?=\s*\()/g, '').replace(/\|[^(|]*$/g, '').replace(/\(\)\s*-?\s*$/, '').trim();
      const m = /^(.*?)\s*\(([A-Z]{2}(?:,[A-Z]{2})*)\)\s*(?:-\s*(.*))?$/.exec(lab);
      const name = (m ? m[1] : lab).trim(), kt = m ? m[2] : '', gem = m?.[3]?.trim() || '';
      const cat = typ ? typText(typ) : a.origin === 'gazetteer' ? 'Ort' : ORIGIN[a.origin] || 'Ort';
      const settle = a.origin === 'gazetteer' && !typ;
      return { kind: 'place', name, sub: [cat, gem && norm(gem) !== norm(name) ? `${gem} ${kt}` : kt].filter(Boolean).join(' · '), ll: [a.lon, a.lat], origin: a.origin, settle, cat, kt, sc: Math.max(S.score(q, name), a.origin === 'address' ? S.score(q, lab) : 0) };
    }).filter((p) => p.sc >= MIN && Number.isFinite(p.ll[0]));
    // Gemeinde-Schwerpunkt (gg25) liegt oft am Berghang: echten Ortskern (gazetteer) bevorzugen
    const settled = new Set(places.filter((p) => p.settle).map((p) => norm(p.name) + '|' + p.kt));
    const seenP = new Set(local.filter((x) => x.kind === 'sight').map((x) => norm(x.name)));
    let flur = 0, haus = 0, adr = 0;
    const placesF = places.filter((p) => {
      const k = norm(p.name);
      if (p.origin === 'gg25' && settled.has(k + '|' + p.kt)) return false;
      if (p.cat === 'Flurname' && (flur++ >= 1 || seenP.has(k))) return false;
      if (p.cat === 'Gebäude') { if (haus++ >= 1 && !stationQ) return false; if (stationQ && haus > 1) return false; }
      if (p.origin === 'address' && adr++ >= (stationQ ? 1 : 3)) return false;
      const id = k + '|' + p.cat + '|' + p.ll.map((x) => x.toFixed(3)).join(',');
      if (seenP.has(k + '|' + p.cat) || seenP.has(id)) return false;
      seenP.add(k + '|' + p.cat); seenP.add(id);
      return true;
    }).map((p) => ({ ...p, sc: p.sc + (p.settle ? 0.06 : p.origin === 'gg25' ? 0.03 : p.origin === 'address' || p.cat === 'Gebäude' ? -0.08 : 0) }))
      .sort((a, b) => b.sc - a.sc);
    const sights = local.filter((x) => x.kind === 'sight').sort((a, b) => b.sc - a.sc).slice(0, 3);
    const skis = local.filter((x) => x.kind === 'ski').sort((a, b) => b.sc - a.sc).slice(0, 2);
    const tours = local.filter((x) => x.kind === 'tour').slice(0, 6);
    // Haltestellen zuerst, wenn danach gefragt wird oder der Name genau passt
    const stFirst = stationQ || (stations[0] && stations[0].sc >= 0.92 && stations[0].sc >= (placesF[0]?.sc || 0));
    // Skigebiete gleich nach dem besten Ort (Ort «Zermatt» zuerst, dann Skigebiet «Zermatt – Matterhorn Ski Paradise»)
    const head = stFirst ? [...stations.slice(0, 4), ...sights, ...placesF.slice(0, 5)] : [...sights, ...placesF.slice(0, 5), ...stations.slice(0, 4)];
    // Touren, deren Name genau passt, gleich nach dem besten Treffer (nicht ganz unten)
    const strongT = tours.filter((t) => t.sc >= 0.9), weakT = tours.filter((t) => t.sc < 0.9);
    return [...head.slice(0, 1), ...skis, ...strongT, ...head.slice(1), ...weakT];
  };

  const ICON = { sight: 'star', tour: 'route', place: 'pin', station: 'train', ski: 'ski' };
  S.rowHtml = (r, i) => `<button class="list-item" data-i="${i}">
    <div class="li-ic ${r.kind}">${r.kind === 'station' ? AP.map.oevSvg({ train: 'train', bus: 'bus', tram: 'tram', ship: 'boat', cableway: 'cable', funicular: 'funi' }[r.icon] || 'bus', 26) : AP.ic(ICON[r.kind])}</div>
    <div class="grow"><b>${AP.esc(r.name)}</b><small>${AP.esc(r.sub)}</small></div></button>`;

  S.open = (r) => {
    S.close();
    if (r.kind === 'tour') return AP.tour.open(r.key);
    if (r.kind === 'sight') return AP.app.go('place', { sight: r.id });
    if (r.kind === 'station') return AP.app.go('station', { id: r.id, name: r.name, ll: r.ll });
    if (r.kind === 'ski') return AP.app.go('place', { ll: r.ll, name: r.name, ele: r.r[5] || r.r[4], type: 'ski' });
    const typ = /Gipfel/i.test(r.cat || '') ? 'mountain_peak' : /Hütte/i.test(r.cat || '') ? 'hut' : r.origin === 'gg25' || r.settle ? 'place' : 'poi';
    AP.app.go('place', { ll: r.ll, name: r.name, type: typ });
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
      out.innerHTML = res.length ? res.map(S.rowHtml).join('') + (AP.ai ? `<button class="list-item ai-row" data-ai>${AP.ic('spark')}<div class="grow"><b>KI fragen</b><small>«${AP.esc(q)}»</small></div></button>` : '') : `<p class="muted" style="padding:12px">Keine Treffer gefunden.</p>`;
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
        // gleiche Haltestelle/gleicher Ort nur einmal
        const seen = new Set(); res = res.filter((r) => { const k = (r.id || r.key || r.name) + '|' + r.kind; if (seen.has(k)) return false; seen.add(k); return true; });
        out.style.display = inp.value.trim().length >= 2 ? '' : 'none';
        out.innerHTML = res.length ? res.map(S.rowHtml).join('') : '<p class="muted" style="padding:12px;margin:0">Keine Treffer gefunden.</p>';
        AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => { close(); done(res[+b.dataset.i]); }));
      }, 220); };
    });
  };
})();
