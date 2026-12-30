/* 3.73: Anreise verständlich: Strasse in echten Kilometern, Bähnli mit Fahrzeiten vom Tag, Kosten für Bahn, Bus und Bergbahn */
(function () {
  'use strict';
  const AP = window.AP;
  const C = (AP.cost = {});

  // Billett: 'voll', 'halb' (Halbtax) oder 'ga'. Gilt überall in der App.
  C.abo = () => { const a = AP.store.get('abo', 'voll'); return ['voll', 'halb', 'ga'].includes(a) ? a : 'voll'; };
  C.setAbo = (v) => { AP.store.set('abo', v); AP.emit('abo', v); };
  C.ABO = [['voll', 'Ohne Abo'], ['halb', 'Halbtax'], ['ga', 'GA']];
  // Schweizer Schreibweise: ganze Franken ohne Rappen, sonst auf 10 Rappen
  C.chf = (v) => 'CHF\u00a0' + (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(2));

  // ---------- Bahn und Bus: amtlicher Tarif nach Kilometern ----------
  // Tarif T601 von Alliance SwissPass, gültig ab 13.12.2026: Rappen je Tarifkilometer, 2. Klasse, und Preisstufen
  const RATE = [[4, 49.33], [14, 45.86], [48, 40.37], [150, 28.76], [200, 27.87], [250, 24.77], [300, 22.36], [480, 21.79], [1500, 21.52]];
  const STEP = [[8, 4], [30, 2], [60, 3], [100, 4], [150, 5], [300, 10], [1500, 20]];
  C.fare = (km, half) => {
    let k = Math.max(1, Math.ceil(km)), lo = 0;
    for (const [to, st] of STEP) { if (k <= to) { k = lo + Math.ceil((k - lo) / st) * st; break; } lo = to; }
    let rp = 0, a = 0;
    for (const [to, r] of RATE) { rp += Math.max(0, Math.min(k, to) - a) * r; a = to; if (k <= to) break; }
    const v = rp / 100, full = Math.max(3.3, k >= 69 ? Math.ceil(v - 1e-9) : Math.ceil(v * 5 - 1e-9) / 5);
    return half ? Math.max(2.4, full / 2) : full;
  };
  // Schienen- und Strassenkilometer sind länger als die Luftlinie von Halt zu Halt
  // Faktoren an bekannten Billettpreisen 2027 abgeglichen (Zürich–Luzern 28, Basel–Interlaken 67, Genf–Zürich 96, Chur–Tirano 69).
  const air = (p) => { let m = 0; for (let i = 1; i < p.length; i++) m += AP.dist(p[i - 1], p[i]); return m / 1000; };
  const tarKm = (l) => { if (!(l.path?.length > 1)) return 0; const k = air(l.path), gap = k / (l.path.length - 1); return k * (/^(RhB|BOB|MOB|AB)/i.test(l.op || '') ? 2.1 : 1.3 + 0.2 * Math.min(1, Math.max(0, (gap - 5) / 10))); };
  // Zahnradbahnen und die Bahn nach Zermatt haben eigene Preise
  const own = (l) => l.pk === 'cab' || !!l.rack, zerm = (l) => /^MGB-bvz/i.test(l.op || '');
  const plain = (c) => (c?.legs || []).filter((l) => l.kind === 'ride' && !own(l) && l.pk !== 'boat');
  C.rideKm = (c) => plain(c).filter((l) => !zerm(l)).reduce((a, l) => a + tarKm(l), 0);
  const zermFare = (c) => plain(c).filter(zerm).reduce((a, l) => a + (l.path?.length > 1 ? air(l.path) * 1.6 : 0), 0);

  // ---------- Bergbahnen: Preise der Betreiber ----------
  // [eine Station, andere Station, einfach, retour, einfach Halbtax, retour Halbtax, Stand, Quelle]; null = vom Betreiber nicht genannt
  const P = [
    [/^Stoos SZ$/, /^Schwyz Stoosbahn/, 12, 24, 6, 12, 'Winter 2026/27', 'stoos.ch'],
    [/^Stoos Bergstat/, /^Morschach Talstat/, 12, 24, 6, 12, 'Winter 2026/27', 'stoos.ch'],
    [/^Ebenalp$/, /^Wasserauen/, 24, 36, 12, 18, '2026/27', 'ebenalp.ch'],
    [/^Kronberg$/, /^Jakobsbad/, 32, 42, 16, 21, 'Dez. 2026', 'kronberg.ch'],
    [/^Ristis/, /^Engelberg .*Brunni/, 20, 34, 10, 17, '2026', 'engelberg.ch'],
    [/^Fürenalp$/, /^Engelberg \(Fürenalp/, 14, 21, null, null, '2026', 'engelberg.ch'],
    [/^Gerschnialp$/, /^Engelberg .*Titlis/, 10, 14, 5, 7, '2026', 'titlis.ch'],
    [/^Trübsee/, /^Engelberg .*Titlis/, 27, 38, 13.5, 19, '2026', 'titlis.ch'],
    [/^Stand$/, /^Engelberg .*Titlis/, 42, 59, 21, 29.5, '2026', 'titlis.ch'],
    [/^Titlis$/, /^Engelberg .*Titlis/, 73, 102, 36.5, 51, '2026', 'titlis.ch'],
    [/^Jochpass/, /^Engelberg .*Titlis/, 36, 50, 18, 25, '2026', 'titlis.ch'],
    [/^Jochpass/, /^Trübsee/, 15, 21, 7.5, 10.5, '2026', 'titlis.ch'],
    [/^Titlis$/, /^Trübsee/, 55, 77, 27.5, 38.5, '2026', 'titlis.ch'],
    [/^Jochpass/, /^Engstlen/, 13, 18, 6.5, 9, '2026', 'titlis.ch'],
    [/^Riederalp Mitte|^Riederalp West/, /^Mörel/, 10.2, 20.4, 5.1, 10.2, '2026', 'aletscharena.ch'],
    [/^Riederalp Mitte|^Riederalp West/, /^Greich|^Ried-Mörel/, 5.4, 10.8, 2.7, 5.4, '2026', 'aletscharena.ch'],
    [/^Greich|^Ried-Mörel/, /^Mörel/, 5.4, 10.8, 2.7, 5.4, '2026', 'aletscharena.ch'],
    [/^Moosfluh|^Hohfluh \(R/, /^Riederalp/, 21.4, 32, 10.7, 16, '2026', 'aletscharena.ch'],
    [/^Moosfluh|^Hohfluh \(R/, /^Mörel/, 31.6, 49, 15.8, 24.5, '2026', 'aletscharena.ch'],
    [/^Bettmeralp$/, /^Bettmeralp Talstation/, 10.2, 20.4, 5.1, 10.2, '2026', 'aletscharena.ch'],
    [/^Bettmeralp$/, /^Betten Dorf/, 7.2, 14.4, 3.6, 7.2, '2026', 'aletscharena.ch'],
    [/^Betten Dorf/, /^Bettmeralp Talstation/, 3.8, 7.6, 2.2, 3.8, '2026', 'aletscharena.ch'],
    [/^Bettmergrat/, /^Bettmeralp \(Bettmerhorn/, 21.4, 32, 10.7, 16, '2026', 'aletscharena.ch'],
    [/^Fiescheralp$/, /^Fiesch( \(Talstation\))?$/, 20, 27, 10, 13.5, '2026', 'aletscharena.ch'],
    [/^Eggishorn/, /^Fiescheralp$/, 21.4, 32, 10.7, 16, '2026', 'aletscharena.ch'],
    [/^Eggishorn/, /^Fiesch( \(Talstation\))?$/, 41.4, 49, 20.7, 24.5, '2026', 'aletscharena.ch'],
    [/^Männlichen \(Gondel/, /^Grindelwald Terminal/, 36, 72, 18, 36, 'Winter 2026/27', 'maennlichen.ch'],
    [/^Holenstein/, /^Grindelwald Terminal/, 20, 40, 10, 20, 'Winter 2026/27', 'maennlichen.ch'],
    [/^Männlichen \(Luftseil/, /^Wengen/, 31, 62, 15.5, 31, '2026', 'maennlichen.ch'],
    [/^Melchsee-Frutt/, /^Melchtal Stöckalp/, 29, 46, 14.5, 23, 'Winter 2026/27', 'frutt.ch', 'w'],
    [/^Melchsee-Frutt/, /^Melchtal Stöckalp/, 25, 39, 12.5, 19.5, 'Sommer 2026', 'frutt.ch', 's'],
    [/^Bonistock \(Dist/, /^Distelboden/, 10, 20, null, null, 'Winter 2026/27', 'frutt.ch'],
    [/^Klewenalp$/, /^Beckenried/, 27, 45, 13.5, 22.5, '2026', 'klewenalp.ch'],
    [/^Stockhütte/, /^Emmetten \(Tal/, 27, 45, 13.5, 22.5, '2026', 'klewenalp.ch'],
    [/^Chrüzhütte|^Bannalpsee/, /^Fell$/, 13, 23, null, null, 'Nov. 2026', 'bannalp.ch'],
    [/^Iltios/, /^Unterwasser/, 22, 29, 11, 14.5, 'Winter 2026/27', 'chaeserrugg.ch'],
    [/^Alp Sellamatt/, /^Alt St\. Johann/, 22, 29, 11, 14.5, 'Winter 2026/27', 'chaeserrugg.ch'],
    [/^Chäserrugg$/, /^Iltios/, 33, 50, 16.5, 25, 'Winter 2026/27', 'chaeserrugg.ch'],
    [/^Chäserrugg$/, /^Unterwasser/, 48, 62, 24, 31, 'Winter 2026/27', 'chaeserrugg.ch'],
    [/^Hasliberg Reuti/, /^Meiringen/, 9.4, 18.8, 4.7, 9.4, 'Dez. 2026', 'meiringen-hasliberg.ch'],
    [/^Gemmipass/, /^Leukerbad/, 33, 42, 15, 21, '2026', 'gemmi.ch'],
    [/^Oeschinen/, /^Kandersteg/, 27.2, 36, 14.1, 18.5, 'Sommer 2026', 'oeschinensee.ch'],
    [/^Engstligenalp$/, /^Adelboden|^Unter dem Birg/, 28, 39, 14, 20, 'Winter 2026/27', 'engstligenalp.ch'],
    [/^Stockhorn$/, /^Erlenbach/, 40, 62, 20, 31, '2026', 'stockhorn.ch'],
    [/^Chrindi/, /^Erlenbach/, 28, 44, 14, 22, '2026', 'stockhorn.ch'],
    [/^Niesen Kulm/, /^Mülenen/, 40, 64, 20, 32, '2026', 'niesen.ch'],
    [/^Schwandegg/, /^Mülenen/, 25, 40, 12.5, 20, '2026', 'niesen.ch'],
    [/^Beatenberg Vorsass/, /^Beatenberg$/, 20.6, 29, 10.3, 14.5, '2026', 'niederhorn.ch'],
    [/^Niederhorn$/, /^Beatenberg$/, 38, null, 19, null, '2026', 'niederhorn.ch'],
    [/^Schilthorn$/, /^Stechelberg/, null, 115, null, 57.5, '2026', 'schilthorn.ch'],
    [/^Schilthorn$/, /^Mürren/, null, 91.4, null, 45.7, '2026', 'schilthorn.ch'],
    [/^Mürren \(Schilt/, /^Stechelberg/, 11.8, 23.6, 5.9, 11.8, '2026', 'schilthorn.ch'],
    [/^Stanserhorn/, /^Stans/, 41, 82, 20.5, 41, '2026', 'stanserhorn.ch'],
    [/^Cardada/, /^Orselina/, 28, 32, 14, 16, '2026', 'cardada.ch'],
    [/^Cimetta/, /^Orselina/, 34, 39, 17, 19.5, '2026', 'cardada.ch'],
    [/^Cimetta/, /^Cardada/, null, 12, null, 6, '2026', 'cardada.ch'],
    [/^Pardiel/, /^Bad Ragaz/, 31, 43, null, null, 'Sommer 2026', 'pizol.com'],
    [/^Laufböden/, /^Pardiel/, 22, 25, null, null, 'Sommer 2026', 'pizol.com'],
    [/^Maienberg/, /^Wangs/, 21, 26, null, null, 'Sommer 2026', 'pizol.com'],
    [/^Furt \(/, /^Wangs/, 31, 43, null, null, 'Sommer 2026', 'pizol.com'],
    [/^Gaffia/, /^Wangs/, 33, 50, null, null, 'Sommer 2026', 'pizol.com'],
    [/^Pizolhütte/, /^Wangs/, 36, 54, null, null, 'Sommer 2026', 'pizol.com'],
    [/^Muottas Muragl/, /^Punt Muragl/, null, 42.5, null, null, 'Winter 2025/26', 'engadin.ch'],
    [/^Diavolezza$/, /^Bernina Diavolezza/, null, 44, null, null, 'Winter 2025/26', 'engadin.ch'],
    [/^Piz Lagalb/, /Lagalb/, null, 36, null, null, 'Winter 2025/26', 'engadin.ch'],
    [/^Murtèl/, /^Silvaplana Surlej/, null, 46, null, 23, 'Winter 2025/26', 'engadin.ch'],
    [/^Corvatsch/, /^Silvaplana Surlej/, null, 64, null, 32, 'Winter 2025/26', 'engadin.ch'],
    [/^Furtschellas/, /^Sils Maria/, null, 39, null, 19.5, 'Winter 2025/26', 'engadin.ch'],
    [/^Furi$/, /^Zermatt/, 12, 18, 6, 9, 'November bis April', 'matterhornparadise.ch', 'n'],
    [/^Furi$/, /^Zermatt/, 14, 21, 7, 10.5, 'Mai, Juni, Sept., Okt.', 'matterhornparadise.ch', 'g'],
    [/^Furi$/, /^Zermatt/, 15, 23, 7.5, 11.5, 'Juli und August', 'matterhornparadise.ch', 'h'],
    [/^Zermatt Schwarzsee/, /^Zermatt \(Matter/, 33, 53, 16.5, 26.5, 'November bis April', 'matterhornparadise.ch', 'n'],
    [/^Zermatt Schwarzsee/, /^Zermatt \(Matter/, 38, 61, 19, 30.5, 'Mai, Juni, Sept., Okt.', 'matterhornparadise.ch', 'g'],
    [/^Zermatt Schwarzsee/, /^Zermatt \(Matter/, 42, 67, 21, 33.5, 'Juli und August', 'matterhornparadise.ch', 'h'],
    [/^Trockener Steg/, /^Zermatt \(Matter/, 43, 69, 21.5, 34.5, 'November bis April', 'matterhornparadise.ch', 'n'],
    [/^Trockener Steg/, /^Zermatt \(Matter/, 49, 79, 24.5, 39.5, 'Mai, Juni, Sept., Okt.', 'matterhornparadise.ch', 'g'],
    [/^Trockener Steg/, /^Zermatt \(Matter/, 54, 87, 27, 43.5, 'Juli und August', 'matterhornparadise.ch', 'h'],
    [/^Klein Matterhorn/, /^Zermatt \(Matter/, 64, 104, 32, 52, 'November bis April', 'matterhornparadise.ch', 'n'],
    [/^Klein Matterhorn/, /^Zermatt \(Matter/, 74, 120, 37, 60, 'Mai, Juni, Sept., Okt.', 'matterhornparadise.ch', 'g'],
    [/^Klein Matterhorn/, /^Zermatt \(Matter/, 81, 132, 40.5, 66, 'Juli und August', 'matterhornparadise.ch', 'h'],
    [/^Krienseregg/, /^Kriens \(Pil|^Kriens$/, 12, 24, 6, 12, '2026', 'pilatus.ch'],
    [/^Fräkmüntegg/, /^Kriens \(Pil|^Kriens$/, 23, 46, 11.5, 23, '2026', 'pilatus.ch'],
    [/^Fräkmüntegg/, /^Krienseregg/, null, 22, null, 11, '2026', 'pilatus.ch'],
    [/^Pilatus Kulm/, /^Kriens \(Pil|^Kriens$/, 42, null, 21, null, '2026', 'pilatus.ch'],
    [/^Pilatus Kulm/, /^Fräkmüntegg/, null, 38, null, 19, '2026', 'pilatus.ch'],
    [/^Pilatus Kulm/, /^Alpnachstad/, 42, null, 21, null, '2026', 'pilatus.ch'],
    [/^Rigi (Kulm|Staffel$)/, /^Arth-Goldau|^Goldau|^Vitznau|^Weggis/, 52, 84, 26, 42, 'ab Juni 2026', 'rigi.ch'],
    [/^Rigi Kaltbad/, /^Vitznau|^Weggis/, 36, 58, 18, 29, 'ab Juni 2026', 'rigi.ch'],
    [/^Sunnegga$/, /^Zermatt/, 17, 26, 8.5, 13, 'November bis April', 'matterhornparadise.ch', 'n'],
    [/^Sunnegga$/, /^Zermatt/, 19, 30, 9.5, 15, 'Mai, Juni, Sept., Okt.', 'matterhornparadise.ch', 'g'],
    [/^Sunnegga$/, /^Zermatt/, 21, 33, 10.5, 16.5, 'Juli und August', 'matterhornparadise.ch', 'h'],
    [/^Blauherd/, /^Zermatt/, 30, 51, 15, 25.5, 'November bis April', 'matterhornparadise.ch', 'n'],
    [/^Blauherd/, /^Zermatt/, 35, 59, 17.5, 29.5, 'Mai, Juni, Sept., Okt.', 'matterhornparadise.ch', 'g'],
    [/^Blauherd/, /^Zermatt/, 39, 65, 19.5, 32.5, 'Juli und August', 'matterhornparadise.ch', 'h'],
    [/^Rothorn VS/, /^Zermatt/, 44, 70, 22, 35, 'November bis April', 'matterhornparadise.ch', 'n'],
    [/^Rothorn VS/, /^Zermatt/, 50, 81, 25, 40.5, 'Mai, Juni, Sept., Okt.', 'matterhornparadise.ch', 'g'],
    [/^Rothorn VS/, /^Zermatt/, 55, 89, 27.5, 44.5, 'Juli und August', 'matterhornparadise.ch', 'h']
  ];
  const inSeason = (s, m) => !s || (s === 'w' ? m >= 11 || m <= 4 : s === 's' ? m > 4 && m < 11 : s === 'n' ? m >= 11 || m <= 4 : s === 'h' ? m === 7 || m === 8 : [5, 6, 9, 10].includes(m));
  C.liftPrice = (a, b, date) => {
    const m = +String(date || AP.isoDate(new Date())).slice(5, 7);
    const x = P.find((p) => inSeason(p[8], m) && ((p[0].test(a) && p[1].test(b)) || (p[0].test(b) && p[1].test(a))));
    return x ? { one: x[2], ret: x[3], oneH: x[4], retH: x[5], as: x[6], src: x[7] } : null;
  };
  C.liftLink = (name) => 'https://www.google.com/search?q=' + encodeURIComponent(name.replace(/[()]/g, ' ') + ' Bergbahn Preise Betriebszeiten');

  // Bergbahnen einer Verbindung: aufeinanderfolgende Sektionen gehören zusammen
  C.lifts = (c) => {
    const out = []; let cur = null;
    (c?.legs || []).forEach((l) => {
      if (l.kind === 'ride' && own(l)) { if (cur && !!cur.parts[0].rack === !!l.rack) cur.parts.push(l); else out.push((cur = { parts: [l] })); } else if (l.kind === 'ride' || l.min > 15) cur = null;
    });
    return out.map((x) => { const a = x.parts[0], b = x.parts[x.parts.length - 1]; return { from: a.from, fromId: a.fromId, fromLl: a.fromLl, to: b.at, toId: b.atId, dep: a.dep, arr: b.arr, parts: x.parts }; });
  };
  const NICE = (n) => String(n || '').replace(/\s*\((Talst|Bergst|Talstation|Bergstation|Seilbahn|Standseilbahn|Luftseilbahn)[^)]*\)/g, '').trim();
  C.nice = NICE;
  const KIND = { PB: 'Luftseilbahn', LB: 'Luftseilbahn', GB: 'Gondelbahn', SL: 'Sesselbahn', SB: 'Sesselbahn', FUN: 'Standseilbahn', CC: 'Zahnradbahn', ASC: 'Lift', GO: 'Gondelbahn' };
  C.kindTxt = (l) => (l?.rack ? 'Zahnradbahn' : l?.sk) || KIND[String(l?.label || '').toUpperCase().replace(/\d+$/, '')] || 'Bergbahn';

  // ---------- Fahrzeiten der Bergbahn an einem Tag, laut Fahrplan ----------
  const hrs = new Map();
  C.hours = (id, other, date) => {
    const k = id + '|' + other + '|' + date;
    if (!hrs.has(k)) {
      const p = AP.fetchJSON(`https://transport.opendata.ch/v1/stationboard?id=${encodeURIComponent(id)}&limit=300&datetime=${encodeURIComponent(date + ' 03:00')}`, { ttl: 6 * 3600e3, timeout: 15000 }).then((d) => {
        const l = (d.stationboard || []).filter((x) => (other || AP.transit.kind(x.category) === 'cab') && String(x.stop?.departure || '').slice(0, 10) === date && (!other || x.to === other || (x.passList || []).some((q) => q.station?.name === other)));
        const tm = l.map((x) => x.stop.departure).sort();
        // Der Aushang endet nach 300 Fahrten: dann ist die letzte Fahrt nicht sicher bekannt
        return tm.length ? { first: tm[0], last: (d.stationboard || []).length >= 300 ? null : tm[tm.length - 1], n: tm.length } : { n: 0 };
      });
      hrs.set(k, p); p.catch(() => hrs.delete(k));
    }
    return hrs.get(k);
  };

  // ---------- Kosten eines Ausflugs ----------
  // out/back: Verbindungen. Fehlt back: gleicher Weg zurück, ausser bei A nach B (one), dann zählt nur die Hinfahrt
  C.sum = (out, back, date, one, ticket) => {
    if (!out) return null;
    const abo = ['voll', 'halb', 'ga'].includes(ticket) ? ticket : C.abo(), half = abo !== 'voll', b = back || (one ? { legs: [] } : out);
    const kmO = C.rideKm(out), kmB = C.rideKm(b);
    const fare = (km) => (km < 0.3 || abo === 'ga' ? 0 : C.fare(km, half));
    const ride = fare(kmO) + fare(kmB) + (abo === 'ga' ? 0 : (zermFare(out) + zermFare(b)) * (half ? 0.5 : 1));
    const boat = [out, b].some((c) => (c.legs || []).some((l) => l.pk === 'boat'));
    const lo = C.lifts(out), lb = back ? C.lifts(back) : [], items = [], open = [];
    const val = (p, r) => { const h = r ? p.retH : p.oneH, f = r ? p.ret : p.one; return half ? (h ?? f) : f; };
    const priceOf = (l, ret) => {
      const p = C.liftPrice(l.from, l.to, date);
      if (p) { const v = val(p, ret); if (v != null) return { v, p, noH: half && (ret ? p.retH : p.oneH) == null }; if (ret && val(p, false) != null) return { v: 2 * val(p, false), p }; return null; }
      if (l.parts.length < 2) return null;
      let v = 0, last = null; for (const q of l.parts) { const x = C.liftPrice(q.from, q.at, date), y = x && val(x, ret); if (y == null) return null; v += y; last = x; }
      return { v, p: last };
    };
    const push = (l, ret) => { const x = priceOf(l, ret); if (x) items.push({ l, ret, ...x }); else open.push({ l, ret }); };
    lo.forEach((l) => { if (!back) return push(l, !one); const i = lb.findIndex((q) => q.from === l.to || q.to === l.from); if (i >= 0) { lb.splice(i, 1); push(l, true); } else push(l, false); });
    lb.forEach((l) => push(l, false));
    const lift = items.reduce((a, x) => a + x.v, 0);
    return { abo, one: !back && !!one, ride, kmO, kmB, items, open, boat, lift, total: ride + lift, sure: !open.length && !boat };
  };

  // ---------- Auto: echte Strassenkilometer ----------
  const FUEL = { l: 6.5, chf: 1.79, as: '14.12.2026' };
  C.fuel = (km) => (km * FUEL.l / 100) * FUEL.chf;
  C.fuelTxt = `Benzin gerechnet mit ${String(FUEL.l).replace('.', ',')} l auf 100 km und CHF ${FUEL.chf} pro Liter (Durchschnitt TCS, ${FUEL.as}). Parkgebühr kommt dazu.`;
  /* Passstrassen mit Wintersperre: Name, Monate, in denen sie meist zu sind (TCS, Stand 25.12.2026), Punkt auf der Passhöhe.
     Der Strassendienst kennt die Sperren nicht. Darum prüft die App, ob ein Weg darüber führt, und rechnet dann den Umweg. */
  // Albula mit zwei Punkten: Von Bergün bis Preda ist die Strasse im Winter Schlittelbahn (graubuenden.ch)
  const PASS = [['Albulapass', 12, 5, 9.8355, 46.5828], ['Albulapass', 12, 5, 9.7555, 46.6056], ['Chasseral', 12, 4, 7.0457, 47.1271], ['Col de la Croix', 11, 5, 7.1217, 46.3263], ['Flüelapass', 12, 5, 9.9472, 46.7502],
    ['Forcola di Livigno', 11, 6, 10.0583, 46.4431], ['Furkapass', 11, 6, 8.4151, 46.5727], ['Glaubenbergpass', 11, 4, 8.1078, 46.8928], ['Glaubenbielenpass', 11, 5, 8.0859, 46.8184],
    ['Gotthardpass', 11, 5, 8.5667, 46.5554], ['Grimselpass', 11, 6, 8.3381, 46.5618], ['Grosser St. Bernhard', 10, 6, 7.1708, 45.8689], ['Klausenpass', 11, 5, 8.8549, 46.8681],
    ['Nufenenpass', 11, 6, 8.3867, 46.4777], ['Oberalppass', 12, 4, 8.6705, 46.6602], ['Pragelpass', 11, 6, 8.8812, 46.9943], ['San-Bernardino-Pass', 11, 5, 9.1707, 46.4961],
    ['Sanetschpass', 10, 6, 7.2863, 46.3317], ['Splügenpass', 11, 3, 9.3303, 46.505], ['Sustenpass', 11, 6, 8.4468, 46.7297], ['Umbrailpass', 11, 4, 10.4333, 46.5428]];
  // Orte an Strassen, die im Winter offen sind: darüber führen die Umwege (Julier, Martigny, Luzern, Altdorf, Chur, Näfels, Aigle, Lukmanier, Schwyz, Thusis)
  const GATE = [[9.7282, 46.4722], [7.0735, 46.1028], [8.302, 47.052], [8.6391, 46.8804], [9.5293, 46.8532], [9.0637, 47.1003], [6.9667, 46.3179], [8.8004, 46.5633], [8.6536, 47.0208], [9.4396, 46.6975]];
  const inMonths = ([, a, b], iso) => { const m = +iso.slice(5, 7); return a > b ? m >= a || m <= b : m >= a && m <= b; };
  const day = () => AP.trip.get().iso || AP.isoDate(new Date());
  // Ist die Strasse zum Start an diesem Tag wegen der Wintersperre meist zu? Dann der Name des Passes
  C.shutOn = (t, iso) => { const p = t.z?.p && PASS.find((x) => x[0] === t.z.p); return p && inMonths(p, iso) ? p[0] : ''; };
  C.passLink = 'https://www.tcs.ch/de/tools/verkehrsinfo-verkehrslage/paesse-in-der-schweiz.php';
  const roads = new Map();
  // Im Winter andere Wege als im Sommer: der Monat gehört dazu
  const rk = (o, p) => o.map((x) => x.toFixed(3)) + '>' + p.map((x) => x.toFixed(4)) + '|' + day().slice(5, 7);
  C.road = (o, p) => roads.get(rk(o, p)) || null;
  // viele Ziele in einer Anfrage; Ergebnis: { km, min, off } (off = Meter vom Ziel bis zur nächsten Strasse)
  // Der Strassendienst ist frei und klein: eine Anfrage nach der andern. Was inzwischen dazukommt, geht gesammelt mit der nächsten
  let wait = [], busy = false;
  const fetchRoads = async (o, pts) => {
    // Gesperrte Pässe, die ungefähr auf dem Weg liegen. Ohne solche genügt die einfache Anfrage.
    const iso = day(), near = PASS.filter((p) => inMonths(p, iso) && pts.some((t) => AP.dist(o, p.slice(3)) + AP.dist(p.slice(3), t) < 1.3 * AP.dist(o, t) + 20e3));
    const mid = near.length ? [...near.map((p) => p.slice(3)), ...GATE] : [], all = [o, ...mid, ...pts], n = mid.length, idx = (a, k) => Array.from({ length: k }, (_, i) => a + i).join(';');
    const u = `${AP.osrm}/routed-car/table/v1/driving/${all.map((p) => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(';')}?sources=${idx(0, n + 1)}${n ? `&destinations=${idx(1, n + pts.length)}` : ''}&annotations=duration,distance`;
    const get = () => AP.fetchJSON(u, { ttl: 7 * 864e5, timeout: 12000 });
    const d = await get().catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(get));
    if (d.code !== 'Ok') throw new Error('Strasse');
    const at = n ? (j) => j - 1 : (j) => j, M = (i, j) => d.distances?.[i]?.[at(j)] ?? Infinity, S = (i, j) => d.durations?.[i]?.[at(j)] ?? Infinity;
    // Führt der Weg von i nach j über einen gesperrten Pass? Dann ist er gleich lang wie der Weg bis zum Pass und von dort weiter.
    const over = (i, j) => near.findIndex((_, k) => k + 1 !== i && k + 1 !== j && Math.abs(M(i, k + 1) + M(k + 1, j) - M(i, j)) < 900 && Math.abs(S(i, k + 1) + S(k + 1, j) - S(i, j)) < 180);
    const free = (i, j) => over(i, j) < 0, G = GATE.map((_, k) => near.length + 1 + k), best = new Map([[0, { s: 0, m: 0 }]]);
    if (n) for (let turn = 0; turn < 3; turn++) for (const g of G) for (const [i, b] of [...best]) if (i !== g && free(i, g) && b.s + S(i, g) < (best.get(g)?.s ?? Infinity)) best.set(g, { s: b.s + S(i, g), m: b.m + M(i, g) });
    pts.forEach((p, i) => {
      const j = n + 1 + i; let m = M(0, j), s = S(0, j), via = ''; if (!Number.isFinite(m) || !Number.isFinite(s)) return;
      const k = n ? over(0, j) : -1;
      if (k >= 0) {
        via = near[k][0]; m = s = Infinity;
        for (const g of G) { const b = best.get(g); if (b && free(g, j) && b.s + S(g, j) < s) { s = b.s + S(g, j); m = b.m + M(g, j); } }
      }
      roads.set(rk(o, p), { km: Number.isFinite(m) ? m / 1000 : null, min: Number.isFinite(s) ? Math.round(s / 60) : null, off: Math.round(d.destinations?.[at(j)]?.distance || 0), via });
    });
  };
  const flush = async () => {
    if (busy) return; busy = true;
    while (wait.length) {
      const o = wait[0].o, k = o.join(), now = [], pts = new Map();
      wait = wait.filter((w) => { const need = w.pts.filter((p) => !roads.has(rk(o, p)) && !pts.has(rk(o, p))); if (w.o.join() !== k || (pts.size && pts.size + need.length > 60)) return true; need.forEach((p) => pts.set(rk(o, p), p)); now.push(w); return false; });
      try { if (pts.size) { await fetchRoads(o, [...pts.values()]); } now.forEach((w) => w.ok()); } catch (e) { now.forEach((w) => w.no(e)); }
      if (wait.length) await new Promise((ok) => setTimeout(ok, 500));
    }
    busy = false;
  };
  C.roads = async (o, pts) => {
    const need = pts.filter((p) => p && !roads.has(rk(o, p))).slice(0, 60);
    if (need.length) await new Promise((ok, no) => { wait.push({ o, pts: need, ok, no }); setTimeout(flush, 60); });
    return pts.map((p) => (p ? C.road(o, p) : null));
  };

  // ---------- Routenart in einem Satz ----------
  C.shape = (t, short) => {
    const a = t.ss?.name || t.from, b = t.es?.name;
    if (t.loop) return { ic: 'route', k: 'Rundtour', x: 'Start und Ziel am gleichen Ort' };
    if (t.back || t.retour) return { ic: 'swap', k: 'Hin und zurück', x: 'gleicher Weg zurück zum Start' };
    if (t.e && t.s && AP.dist(t.s, t.e) <= 1000) return { ic: 'route', k: 'Zurück zum Start', x: 'Ziel ist nahe beim Start' };
    return { ic: 'next', k: 'Von A nach B', x: a && b && a !== b ? (short ? `Ziel: ${b}` : `von ${a} nach ${b}`) : 'Ziel ist an einem anderen Ort' };
  };
})();
