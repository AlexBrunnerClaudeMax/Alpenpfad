/* Suche wie bei Maps: Orte, Gipfel, Adressen (swisstopo), Haltestellen, Touren, Ausflugsziele */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.search = {});
  const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const ORIGIN = { gg25: 'Gemeinde', zipcode: 'PLZ', address: 'Adresse', parcel: 'Parzelle', district: 'Bezirk', kantone: 'Kanton', gazetteer: 'Ort', haltestellen: 'Haltestelle' };
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // Ähnlichkeit 0..1: exakt, Wortanfang, alle Wörter vorhanden, Buchstaben-Trigramme (verträgt Tippfehler)
  // Zwischenspeicher: Tour- und Ortsnamen werden bei jedem Tastendruck tausendfach verglichen
  const memo = (fn, max = 40000) => { const c = new Map(); return (s) => { let v = c.get(s); if (v === undefined) { if (c.size > max) c.clear(); v = fn(s); c.set(s, v); } return v; }; };
  const words = memo((s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim());
  const tri = memo((s) => { const t = new Set(), x = `  ${s} `; for (let i = 0; i < x.length - 2; i++) t.add(x.slice(i, i + 3)); return t; });
  // Buchstabendreher oder ein fehlender/falscher Buchstabe bei Wörtern ab 4 Zeichen («Matterhron», «Eigr», «Zürch»)
  const near1 = (a, b) => {
    if (a.length < 4 || b.length < 4 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return 0;
    if (a.length === b.length) {
      const d = [];
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { d.push(i); if (d.length > 2) return 0; }
      if (d.length === 1) return 1 - 1 / a.length;
      return d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]] ? 1 - 1 / a.length : 0;
    }
    const [s, l] = a.length < b.length ? [a, b] : [b, a];
    let i = 0, j = 0, miss = 0;
    while (i < s.length && j < l.length) {
      if (s[i] === l[j]) { i++; j++; } else { if (++miss > 1) return 0; j++; }
    }
    return 1 - 1 / l.length;
  };
  S.score = (q, name) => {
    const a = words(q), b = words(name);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (b.startsWith(a)) return 0.92;
    const qa = a.split(' '), bw = b.split(' ');
    if (qa.every((w) => bw.some((x) => x.startsWith(w)))) return 0.85;
    if (b.includes(a)) return 0.7;
    const typo = qa.length <= 3 ? qa.reduce((acc, w) => acc + Math.max(0, ...bw.map((x) => (x.startsWith(w) ? 0.9 : near1(w, x)))), 0) / qa.length : 0;
    const hit = qa.filter((w) => w.length > 1 && bw.some((x) => x.startsWith(w) || (w.length > 3 && x.includes(w)))).length / qa.length;
    const A = tri(a), B = tri(b); let n = 0; A.forEach((g) => B.has(g) && n++);
    const dice = (2 * n) / (A.size + B.size);
    return Math.max(hit * 0.6, dice, typo >= 0.78 ? typo : 0);
  };
  const MIN = 0.45;
  // Kategorien von swisstopo lesbar machen
  const TYP = [[/Gebaeude( Einzelhaus)?/g, 'Gebäude'], [/Huegel/g, 'Hügel'], [/Uebrige/g, 'Übrige'], [/Oeffentlich/g, 'Öffentlich'], [/Gewaesser/g, 'Gewässer'], [/gewaesser/g, 'gewässer'], [/Huette/g, 'Hütte'], [/Flurname swisstopo/g, 'Flurname'], [/_/g, ' ']];
  const typText = (t) => TYP.reduce((s, [r, v]) => s.replace(r, v), String(t || '')).trim();
  const STATION_WORDS = /\b(bahnhof|bhf|hb|hauptbahnhof|station|haltestelle|bushaltestelle|bus|tram|gare|stazione)\b/i;
  const tourSub = (t) => `${t.own ? 'Eigene Route' : t.kind === 'skitour' ? 'Skitour' : t.kind === 'snowshoe' ? 'Schneeschuh' : t.kind === 'winterhike' ? 'Winterwandern' : 'Wanderung'} · ${AP.fmtMin(AP.data.time(t))}${t.loop ? ' · Rundtour' : ''}${t.fromTo && !t.own && t.fromTo.length < 60 ? ' · ' + t.fromTo : ''}`;

  S.query = async (q, { stationsOnly = false } = {}) => {
    q = q.trim();
    if (q.length < 2) return [];
    await AP.data.ready;
    // Andere Saison und Skitouren im Hintergrund nachladen (höchstens kurz darauf warten)
    let off = false; // Ortssuche von swisstopo antwortet nicht: das steht dann auch da
    const allP = stationsOnly ? null : Promise.race([AP.data.all.catch(() => null), new Promise((r) => setTimeout(r, 2500))]);
    const [geo, st] = await Promise.all([
      stationsOnly ? [] : AP.fetchJSON(`https://api3.geo.admin.ch/rest/services/api/SearchServer?type=locations&sr=4326&limit=25&lang=${AP.i18n.get()}&searchText=${encodeURIComponent(q)}`, { ttl: 36e5, timeout: 8000 }).then((d) => d.results || []).catch(() => { off = true; return []; }),
      AP.fetchJSON(`https://transport.opendata.ch/v1/locations?type=station&query=${encodeURIComponent(q)}`, { ttl: 36e5, timeout: 8000 }).then((d) => d.stations || []).catch(() => AP.transit.localStations(STATION_WORDS.test(q) ? q.replace(STATION_WORDS, ' ') : q).catch(() => [])),
      allP, stationsOnly ? null : AP.data.skiAreas().catch(() => null)
    ]);
    const local = [];
    if (!stationsOnly) {
      (AP.data.ski || []).forEach((r) => { const sc = Math.max(S.score(q, r[0]), S.score(q, r[0].split(/ \(| – | - /)[0]), S.score(q, String(r[7] || '')) * 0.8); if (sc >= 0.6) local.push({ kind: 'ski', name: r[0], sub: `Skigebiet · ${r[5] ? AP.fmtNum(r[4]) + '–' + AP.fmtNum(r[5]) + ' m' : 'bei ' + AP.fmtNum(r[4]) + ' m'} · ${AP.data.skiReg(r)}`, ll: [r[3], r[2]], r, sc }); });
      AP.data.sights.forEach((s) => { const sc = S.score(q, s.name); if (sc >= MIN) local.push({ kind: 'sight', name: s.name, sub: (AP.place.CAT[s.cat] || '') + ' · ' + s.region, ll: s.ll, id: s.id, sc }); });
      // 3.64: Hütten der App (mit Höhe, Art und Webseite) statt des nackten Gebäude-Treffers
      (AP.data.poi?.huts || []).forEach((h) => { const sc = S.score(q, h[0]); if (sc >= 0.6) local.push({ kind: 'hut', name: h[0], sub: `${AP.HUT[h[4]] || AP.HUT[0]}${h[3] ? ' · ' + AP.fmtNum(h[3]) + ' m' : ''}`, ll: [h[2], h[1]], ele: h[3] || null, typ: h[4], url: h[5] || '', sc: sc + 0.03 }); });
      const seen = new Map();
      // Katalog plus eigene Routen; gleiche Touren nur einmal, verschiedene Etappen (gleicher Name, andere Strecke) alle
      for (const t of AP.data.tours.concat(AP.data.own())) {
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
      const settle = a.origin === 'gazetteer' && (!typ || /^(Ort|Ortschaft|Stadt|Dorf)$/i.test(typText(typ)));
      return { kind: 'place', main: !gem || norm(gem) === norm(name), name, sub: [cat, gem && norm(gem) !== norm(name) ? `${/,/.test(gem) ? '' : gem + ' '}${kt.split(',')[0]}` : kt].filter(Boolean).join(' · '), ll: [a.lon, a.lat], origin: a.origin, settle, cat, kt, sc: Math.max(S.score(q, name), a.origin === 'address' ? S.score(q, lab) : 0) };
    }).filter((p) => p.sc >= MIN && Number.isFinite(p.ll[0]));
    // Gemeinde-Schwerpunkt (gg25) liegt oft am Berghang: echten Ortskern (gazetteer) bevorzugen
    // Kein eigener Ortskern (Davos, Scuol …): die wichtigste Haltestelle im Dorf nehmen, sonst gelten Wetter und Umkreis für einen Berghang
    places.forEach((p) => {
      if (p.origin !== 'gg25') return;
      const k = norm(p.name), rk = (n) => (n === k ? 3 : /platz|bahnhof|zentrum|centro|centre|gare|stazione|staziun/.test(n) ? 2 : /dorf|post/.test(n) ? 1 : 0);
      const c = st.filter((s) => s.id && s.coordinate?.x).map((s) => ({ n: norm(s.name), ll: [s.coordinate.y, s.coordinate.x], ic: s.icon === 'train' ? 0.5 : 0 }))
        .filter((s) => (s.n === k || s.n.startsWith(k + ' ') || s.n.startsWith(k + ',') || s.n.startsWith(k + '-')) && AP.dist(s.ll, p.ll) < 15000).sort((a, b) => rk(b.n) + b.ic - rk(a.n) - a.ic)[0];
      if (c && rk(c.n)) { p.ll = c.ll; p.core = true; }
    });
    // «Basel (BL)» ist eine Siedlung am Stadtrand: heisst eine Gemeinde daneben gleich, zählt die Gemeinde
    for (let i = places.length - 1; i >= 0; i--) { const p = places[i]; if (p.settle && places.some((g) => g.origin === 'gg25' && g.kt !== p.kt && norm(g.name) === norm(p.name) && AP.dist(g.ll, p.ll) < 9000)) places.splice(i, 1); }
    const settled = new Set(places.filter((p) => p.settle).map((p) => norm(p.name) + '|' + p.kt));
    const seenP = new Set(local.filter((x) => x.kind === 'sight').map((x) => norm(x.name)));
    let flur = 0, haus = 0, adr = 0;
    const huts = local.filter((x) => x.kind === 'hut').sort((a, b) => b.sc - a.sc).slice(0, 4);
    // Anlagen, die niemand für einen Ausflug sucht
    const TECH = /ausfahrt|bezirk|abwasser|heliport|deponie|kehricht|umspann|unterwerk|kraftwerk|areal|gefängnis|friedhof|staudamm|staumauer|schiessanlage/i;
    const hasNum = /\d/.test(q);
    const placesF = places.filter((p) => {
      const k = norm(p.name);
      if (TECH.test(p.cat) && !TECH.test(q)) return false;
      if (huts.some((h) => AP.dist(h.ll, p.ll) < 250)) return false;
      if (p.origin === 'gg25' && settled.has(k + '|' + p.kt)) return false;
      if (p.cat === 'Flurname' && (flur++ >= 1 || seenP.has(k))) return false;
      if (p.cat === 'Gebäude') { if (haus++ >= 1 && !stationQ) return false; if (stationQ && haus > 1) return false; }
      // Hausadressen nur, wenn eine Nummer oder Strasse gesucht wird
      if (p.origin === 'address' && (adr++ >= (stationQ ? 1 : 3) || (!hasNum && !/stra(ss|\u00df)e|weg|gasse|platz|rue|via/i.test(q) && places.length > 3))) return false;
      const id = k + '|' + p.cat + '|' + p.ll.map((x) => x.toFixed(3)).join(',');
      if (seenP.has(k + '|' + p.cat + '|' + p.kt) || seenP.has(id)) return false;
      seenP.add(k + '|' + p.cat + '|' + p.kt); seenP.add(id);
      return true;
    // Bekannte Ausflugsziele erkennt man daran, dass dort viele Touren starten: «Grindel» soll auch Grindelwald zeigen
    }).map((p) => { const n = p.sc >= 0.8 && (p.settle || p.origin === 'gg25') && q.length > 3 ? AP.data.tours.reduce((k, t) => k + (t.s && Math.abs(t.s[1] - p.ll[1]) < 0.04 && Math.abs(t.s[0] - p.ll[0]) < 0.055 ? 1 : 0), 0) : 0; return { ...p, sc: p.sc + 0.09 * Math.min(1, n / 12) }; }).map((p) => ({ ...p, sc: p.sc + (p.settle ? (p.main ? 0.08 : 0.04) : p.origin === 'gg25' ? 0.03 : p.origin === 'address' || p.cat === 'Gebäude' ? -0.08 : /^(Flurname|Hügel)/.test(p.cat) ? -0.16 : /gipfel/i.test(p.cat) && (p.sc >= 1 || /Alpiner|Haupt/.test(p.cat)) ? 0.1 : 0) }))
      .sort((a, b) => b.sc - a.sc);
    const sights = local.filter((x) => x.kind === 'sight').sort((a, b) => b.sc - a.sc).slice(0, 3);
    const skis = local.filter((x) => x.kind === 'ski').sort((a, b) => b.sc - a.sc).slice(0, 2);
    const tours = local.filter((x) => x.kind === 'tour').slice(0, 6);
    // Haltestellen zuerst, wenn danach gefragt wird oder der Name genau passt
    const stFirst = stationQ || (stations[0] && stations[0].sc >= 0.92 && stations[0].sc >= (placesF[0]?.sc || 0));
    // Skigebiete gleich nach dem besten Ort (Ort «Zermatt» zuerst, dann Skigebiet «Zermatt – Matterhorn Ski Paradise»)
    // Sehenswürdigkeiten nur vor den Ort, wenn ihr Name mindestens so gut passt («Grindelwald» = Dorf, nicht Gletscherschlucht)
    // Bekannte Orte mit Bahnhof, die swisstopo beim Tippen noch nicht liefert («Wil» = Wil SG, «Grindel» = Grindelwald)
const bare = (n) => n.replace(/ (SBB|HB|[A-Z]{2})$/, ''), rails = q.length < 3 ? [] : st.filter((x) => /^85/.test(x.id || '') && x.icon === 'train' && x.coordinate?.x && !/,/.test(x.name) && S.score(q, bare(x.name)) >= 0.9).map((x) => ({ kind: 'station', name: x.name, sub: 'Bahnhof', id: x.id, icon: x.icon, ll: [x.coordinate.y, x.coordinate.x], sc: S.score(q, bare(x.name)) }))
      .sort((a, b) => b.sc - a.sc || a.name.length - b.name.length);
    const r0 = rails[0], town = r0 && placesF.find((p) => (p.settle || p.origin === 'gg25') && AP.dist(p.ll, r0.ll) < 6000 && norm(p.name) === norm(bare(r0.name)));
    if (town) { town.sc = Math.max(town.sc, r0.sc + 0.14); placesF.sort((a, b) => b.sc - a.sc); }
    const rail = r0 && !town ? r0 : null;
    // Heisst ein bekanntes Ausflugsziel genau so, steht es zuoberst («Stockhorn» im Berner Oberland, nicht ein Gipfel bei Binn).
    // Gibt es den Namen mehrmals, zählt der Ort, der näher beim Startort liegt.
    const home = AP.home()?.ll, close = (x) => (home && x.ll ? 0.03 * Math.max(0, 1 - AP.dist(home, x.ll) / 2e5) : 0);
    let sp = [...(rail ? [{ ...rail, sc: rail.sc + 0.14 }] : []), ...sights.map((x) => ({ ...x, sc: x.sc + (x.sc >= 1 ? 0.12 : 0.05) })), ...huts, ...placesF.map((x) => ({ ...x, sc: x.sc + close(x) })).sort((a, b) => b.sc - a.sc).slice(0, 5)].sort((a, b) => b.sc - a.sc);
    // Passt etwas sehr gut, fällt weg, was nur entfernt ähnlich klingt («Winterthur» ohne «Winteregg», «Jungfraujoch» ohne «Lyss, Jungfrauweg»)
    const bestSc = Math.max(0, ...stations.map((s) => s.sc), ...sp.map((s) => s.sc));
    if (bestSc >= 0.9) sp = sp.filter((s) => s.sc >= 0.7);
    const stF = bestSc >= 0.9 ? stations.filter((s) => s.sc >= 0.7) : stations;
    const rest = stF.filter((s) => s.id !== rail?.id).slice(0, 4), head = stFirst ? [...stF.slice(0, 4), ...sp.filter((s) => s.id !== rail?.id || s.kind !== 'station')] : [...sp, ...rest];
    // Der grosse Ort zum angefangenen Namen steht immer unter den ersten zwei
    const hi = r0 ? head.findIndex((x) => /^(place|station)$/.test(x.kind) && norm(bare(x.name)) === norm(bare(r0.name)) && AP.dist(x.ll, r0.ll) < 6000) : -1;
    if (hi > 1) head.splice(1, 0, head.splice(hi, 1)[0]);
    const lead = hi > 0 ? 2 : 1;
    // Touren, deren Name genau passt, gleich nach dem besten Treffer (nicht ganz unten)
    const strongT = tours.filter((t) => t.sc >= 0.9), weakT = tours.filter((t) => t.sc < 0.9 && (bestSc < 0.9 || t.sc >= 0.7));
    // höchstens drei davon, sonst verdrängen sie Orte und Haltestellen
    return Object.assign([...head.slice(0, lead), ...skis, ...strongT.slice(0, 3), ...head.slice(lead), ...strongT.slice(3), ...weakT], { off });
  };
  // Satz unter der Trefferliste: nichts gefunden, oder Orte und Gipfel fehlen, weil die Ortssuche nicht antwortet
  S.note = (q, n, off) => {
    const t = [off ? `${AP.offTxt('Ortssuche')}, darum fehlen Orte und Gipfel.` : '', n ? '' : `Keine Treffer für «${AP.esc(q.trim())}».`, off || n ? '' : 'Prüfe die Schreibweise oder versuche es kürzer.'].filter(Boolean).join(' ');
    return t ? `<p class="muted" style="padding:10px 12px;margin:0">${t}</p>` : '';
  };

  const ICON = { hut: 'home', sight: 'star', tour: 'route', place: 'pin', station: 'train', ski: 'ski' };
  S.rowHtml = (r, i) => `<button class="list-item" data-i="${i}">
    <div class="li-ic ${r.kind}">${r.kind === 'station' ? AP.map.oevSvg({ train: 'train', bus: 'bus', tram: 'tram', ship: 'boat', cableway: 'cable', funicular: 'funi' }[r.icon] || 'bus', 26) : AP.ic(ICON[r.kind])}</div>
    <div class="grow"><b>${AP.esc(r.name)}</b><small>${AP.esc(r.sub)}</small></div></button>`;

  // 3.64: zuletzt geöffnete Treffer (nur auf diesem Gerät), erscheinen beim Antippen der leeren Suche
  const REC = 'recent';
  S.recent = () => (AP.store.get(REC, []) || []).filter((r) => r && r.name && r.kind);
  const remember = (r) => { const k = (x) => x.kind + '|' + (x.key || x.id || x.name); try { AP.store.set(REC, [{ kind: r.kind, name: r.name, sub: r.sub || '', ll: r.ll, id: r.id, key: r.key, icon: r.icon, cat: r.cat, origin: r.origin, settle: r.settle, r: r.r, ele: r.ele, typ: r.typ, url: r.url }, ...S.recent().filter((x) => k(x) !== k(r))].slice(0, 6)); } catch {} };

  S.open = (r) => {
    remember(r);
    S.close();
    if (r.kind === 'tour') return AP.data.loadFor(r.key).catch(() => {}).then(() => AP.data.get(r.key) ? AP.tour.open(r.key) : AP.toast('Diese Tour gibt es nicht mehr'));
    if (r.kind === 'sight') return AP.app.go('place', { sight: r.id });
    if (r.kind === 'station') return AP.app.go('station', { id: r.id, name: r.name, ll: r.ll, kind: r.icon ? AP.place.iconKind(r.icon) : undefined });
    if (r.kind === 'ski') return AP.app.go('place', { ll: r.ll, name: r.name, ele: r.r[5] || r.r[4], type: 'ski' });
    if (r.kind === 'hut') return AP.app.go('place', { ll: r.ll, name: r.name, ele: r.ele || null, typ: r.typ, url: r.url || '', type: 'hut' });
    const typ = /Gipfel/i.test(r.cat || '') ? 'mountain_peak' : /Hütte/i.test(r.cat || '') || (/Gebäude/.test(r.cat || '') && /hütte|cabane|capanna|chamanna|rifugio|refuge|biwak|bivouac/i.test(r.name)) ? 'hut' : r.origin === 'gg25' || r.settle ? 'place' : 'poi';
    AP.app.go('place', { ll: r.ll, name: r.name, type: typ });
  };

  // Offene Trefferliste ist eine eigene Ebene: Zurück schliesst zuerst die Liste, nicht die Seite dahinter
  let open = false;
  const layer = () => { open = false; AP.$('#sbResults').classList.add('hidden'); AP.$('#searchBar').classList.remove('focus'); AP.$('#sbInput').blur(); };
  const show = () => { AP.$('#sbResults').classList.remove('hidden'); if (!open) { open = true; AP.layerPush(layer); } };
  const hide = () => { AP.$('#sbResults').classList.add('hidden'); if (open) { open = false; AP.layerDone(layer); } };
  S.init = () => {
    const bar = AP.$('#searchBar'), inp = AP.$('#sbInput'), out = AP.$('#sbResults');
    AP.$('#sbIcon').innerHTML = AP.ic('search', 20);
    AP.$('#sbClear').innerHTML = AP.ic('close', 18);
    let tm, res = [], tok = 0, resFor = null;
    const run = async () => {
      const q = inp.value;
      const my = ++tok;
      if (q.trim().length < 2) { showRecent(); return; }
      // bei langsamem Netz zeigen, dass etwas passiert
      const wait = setTimeout(() => { if (my === tok) { out.innerHTML = '<p class="muted" style="padding:12px;margin:0">Suche läuft…</p>'; show(); } }, 500);
      res = await S.query(q).catch(() => []);
      clearTimeout(wait);
      if (my !== tok) return;
      resFor = q;
      out.innerHTML = res.length ? res.map(S.rowHtml).join('') + (AP.ai ? `<button class="list-item ai-row" data-ai>${AP.ic('spark')}<div class="grow"><b>KI fragen</b><small>«${AP.esc(q)}»</small></div></button>` : '') : '';
      out.insertAdjacentHTML('beforeend', S.note(q, res.length, res.off));
      if (document.activeElement !== inp) return;
      show();
      AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => S.open(res[+b.dataset.i])));
      const ai = AP.$('[data-ai]', out); if (ai) ai.onclick = () => { S.close(); AP.ai.open(q); };
    };
    const showRecent = () => {
      const rec = S.recent();
      if (!rec.length || document.activeElement !== inp) { hide(); return; }
      res = rec;
      out.innerHTML = `<div class="sr-head"><span>Zuletzt gesucht</span><button type="button" class="linkbtn" id="srClr">Leeren</button></div>` + rec.map(S.rowHtml).join('');
      show();
      AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => S.open(rec[+b.dataset.i])));
      AP.$('#srClr', out).onclick = () => { AP.store.set(REC, []); hide(); inp.focus(); };
    };
    inp.addEventListener('input', () => { bar.classList.toggle('has-text', !!inp.value); clearTimeout(tm); tm = setTimeout(run, 220); });
    inp.addEventListener('focus', () => { bar.classList.add('focus'); if (inp.value) setTimeout(() => inp.select(), 0); if (inp.value.trim().length >= 2) show(); else showRecent(); });
    inp.addEventListener('keydown', async (e) => {
      // Enter öffnet den ersten Treffer zum getippten Text, nie einen Treffer der vorherigen Suche
      if (e.key === 'Enter' && inp.value.trim().length >= 2) { if (resFor !== inp.value) { clearTimeout(tm); await run(); } if (resFor === inp.value && res[0]) S.open(res[0]); } if (e.key === 'Escape') S.close(); });
    AP.$('#sbClear').onclick = () => { inp.value = ''; bar.classList.remove('has-text'); hide(); inp.focus(); showRecent(); };
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#searchBar, #sbResults')) { hide(); bar.classList.remove('focus'); } });
  };
  S.close = () => { hide(); AP.$('#searchBar').classList.remove('focus'); AP.$('#sbInput').blur(); };

  // Auswahl-Dialog (z. B. Ziel für Verbindung)
  S.pick = (title, done, opts = {}) => {
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">${AP.esc(title)}</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <input class="search" id="pkq" placeholder="${opts.stationsOnly ? 'Haltestelle oder Ort' : 'Ort, Gipfel, Haltestelle'}" autocomplete="off" />
      <div class="card" id="pkRes" style="margin-top:12px;display:none"></div>`, (c, close) => {
      const inp = AP.$('#pkq', c), out = AP.$('#pkRes', c);
      let tm, res = [], my = 0;
      inp.focus();
      inp.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => {
        const n = ++my, all = await S.query(inp.value, opts).catch(() => []);
        if (n !== my) return;
        res = all.filter((r) => !opts.noTours || r.kind !== 'tour');
        // gleiche Haltestelle/gleicher Ort nur einmal
        const seen = new Set(); res = res.filter((r) => { const k = (r.id || r.key || r.name) + '|' + r.kind; if (seen.has(k)) return false; seen.add(k); return true; });
        out.style.display = inp.value.trim().length >= 2 ? '' : 'none';
        out.innerHTML = res.map(S.rowHtml).join('') + S.note(inp.value, res.length, all.off);
        AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => { close(); done(res[+b.dataset.i]); }));
      }, 220); };
    });
  };
})();
