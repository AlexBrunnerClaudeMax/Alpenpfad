/* Daten: offizielle SchweizMobil-Routen (vorberechnet) und Orte */
(function () {
  'use strict';
  const AP = window.AP;
  const D = (AP.data = { tours: [], byKey: new Map(), poi: null, ready: null });

  function parseTitle(t) {
    t = String(t || '').trim();
    const i = t.indexOf(' (');
    if (i > 0 && t.endsWith(')')) {
      const name = t.slice(0, i);
      const inner = t.slice(i + 2, -1);
      const parts = inner.split(' - ');
      if (parts.length === 2) return { name, from: parts[0].trim(), to: parts[1].trim() };
      return { name, from: inner, to: '' };
    }
    const p = t.split(/\s*[–-]\s*/);
    return { name: t, from: p[0] || '', to: p[p.length - 1] || '' };
  }

  // kodierte Linie (Google-Polyline) entpacken
  function dec(s, prec) {
    const f = Math.pow(10, prec), out = []; let i = 0, la = 0, lo = 0;
    while (i < s.length) {
      for (let k = 0; k < 2; k++) {
        let b, sh = 0, r = 0;
        do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
        const d = r & 1 ? ~(r >> 1) : r >> 1;
        if (k === 0) la += d; else lo += d;
      }
      out.push([lo / f, la / f]);
    }
    return out;
  }
  D.dec = dec;
  // Eine Zeile zum Weg, überall gleich: «Rundtour ab Kandersteg», «Hin und zurück ab Arosa», «Aigle → St-Maurice»
  function wayLine(r, tt, gen) {
    const nice = (s) => String(s || '').replace(/\s*\([^)]*\)\s*$/, '').trim(), eq = (a, b) => { const [x, y] = [a, b].map((s) => s.toLowerCase().split(',')[0].trim()); return !!x && (x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')); };
    const near = r.s && r.e && AP.dist(r.s, r.e) <= 1000 && Math.abs(r.up - r.dn) < 200, shape = (a, via = '') => (!a ? '' : r.loop ? `Rundtour ab ${a}${via}` : r.back ? `Hin und zurück ab ${a}` : near ? `Start und Ziel in ${a}${via}` : a);
    if (gen || r.l === 'gw') {
      const a = nice(r.ss?.name), b = nice(r.es?.name);
      return r.loop || r.back || near || !a || !b || a === b ? shape(r.l === 'kl' ? a || r.area : r.area || a) : `${a} → ${b}`;
    }
    // «Sunnegga - Weg», «Furggu-Trail»: Das letzte Wort ist kein Ort
    const place = (x) => x && !/^(winter|wander|winterwander|rund|höhen|panorama|schneeschuh)?(weg|trail|tour|route|pfad)$/i.test(x);
    const cut = (s) => String(s || '').replace(/^\s*Stichroute:\s*/i, '').replace(/^\S*Rund(?:tour|weg|wanderung) ab (.+?)(?: auf zwei verschiedenen .*| \([\d.]+ km.*|\.)?$/, '$1').split(/\s*–\s*|\s+-\s+/).map((x) => x.trim()).filter(place), ft = [tt.from, tt.to].filter(place);
    let p = r.desc ? cut(r.desc) : ft; if (p.length === 1 && (p[0].match(/-/g) || []).length > 3) p = p[0].split(/\s*-\s*/);
    // «Les Rousses-Les Rousses», «Ovronnaz (télésiège)-Jorasse»: hier trennt ein einzelner Bindestrich zwei Orte
    if (p.length === 1) { const q = p[0].match(/^(.+)-(.+)$/), k = p[0].match(/^([^-]*\))\s*-\s*(.+)$/); if (k) p = [k[1], k[2]]; else if (q && q[1].trim() === q[2].trim()) p = [q[1].trim(), q[2].trim()]; else { const h = p[0].length >> 1; if (p[0][h] === '-' && p[0].slice(0, h) === p[0].slice(h + 1)) p = [p[0].slice(0, h), p[0].slice(h + 1)]; } }
    // «Saas-Almagell, Sportplatz-Saas-Almagell, Furggstalden»: zwei Haltestellen im gleichen Ort
    const two = p.length === 1 && p[0].match(/^(([^,]+),[^-]*)-(\2,.+)$/); if (two) p = [two[1], two[3]];
    if (p.length < 2 && ft.length > 1 && !r.loop && !r.back) p = ft;
    // Von A nach B, auch im gleichen Ort: sagen, wo die Tour endet («Zermatt → Sunnegga»), sonst mit den Haltestellen
    const ab = !r.loop && !r.back && !near, [s1, s2] = [nice(r.ss?.name), nice(r.es?.name)], stops = ab && s1 && s2 && s1 !== s2 ? `${s1} → ${s2}` : '';
    if (p.length < 2) return stops || shape(p[0]);
    if (ab && eq(p[0], p[p.length - 1])) return p[0] === p[p.length - 1] ? stops || shape(p[0]) : `${p[0]} → ${p[p.length - 1].replace(/^[^,]*,\s*/, '')}`;
    const a = p[0], z = p[p.length - 1], mid = p.slice(1, -1).filter((x) => !eq(x, a) && !eq(x, z)).slice(0, 2), via = mid.length ? ` über ${mid.join(' und ')}` : '';
    if (eq(a, z)) return r.back && mid.length ? `${a} → ${mid[mid.length - 1]} und zurück` : shape(a, via);
    return r.loop ? `Rundtour ab ${a} über ${[...mid, z].slice(0, 2).join(' und ')}` : `${a} → ${z}${r.back ? ' und zurück' : via}`;
  }
  // Unsichtbare Zeichen und doppelte Leerschläge aus den Quellen
  const clean = (s) => String(s || '').replace(/[\u200b-\u200f\ufeff\u00ad]/g, '').replace(/\s{2,}/g, ' ').trim();
  function enrich(r) {
    if (r.gc) { r.g = dec(r.gc, 4); delete r.gc; } else if (!r.g) r.g = [];
    if (r.es === 1) r.es = r.ss;
    r.t = clean(r.t); if (r.desc) r.desc = clean(r.desc);
    // «Stichroute» und Hin-und-zurück sind keine Rundwege
    if (/Stichroute/i.test(String(r.t) + ' ' + String(r.desc || ''))) { r.loop = false; r.back = true; }
    if (r.loop && r.back) r.loop = false;
    const sk = r.l === 'sk' || r.l === 'sx', open = r.g?.length > 1 && AP.dist(r.g[0], r.g[r.g.length - 1]) > 300;
    // Drei «Stichrouten» sind nur in einer Richtung gerechnet und haben an beiden Enden eine Haltestelle: von A nach B
    if (r.l === 'ww' && r.back && open) r.back = false;
    // An der groben Linie von zwei Skirunden hängt noch ein Stück einer Variante: beim Start aufhören
    if (sk && r.loop && open) { let i = r.g.length - 1; while (i > 2 && AP.dist(r.g[i], r.g[0]) > 300) i--; if (i > 2) { r.g = r.g.slice(0, i + 1); r.e = r.s; } }
    // «Leiterli - Haslerbar - Leiterli», gerechnet ist nur der Hinweg und am Ende gibt es keine Haltestelle: auch der Rückweg zählt
    const half = (r.l === 'ww' || r.l === 'sn') && !r.loop && open && r.es?.d > 1000 && /^(.+?)\s+-\s+.+\s+-\s+\1$/.test(r.desc || '');
    if (half) {
      const f = (up) => r.km / 4.2 + up / 400;
      r.min += Math.round(r.min * f(r.dn) / f(r.up)); r.km = Math.round(r.km * 20) / 10; r.up = r.dn = r.up + r.dn; r.back = true; if (r.z) { r.z = { ...r.z }; delete r.z.e; delete r.z.qe; }
    }
    // SAC-Skitouren enden in den Rohdaten oft direkt oben am Gipfel ohne markiertes back=true:
    // Wenn Start im Tal liegt, Ende oben am Gipfel (obere 15 %) und dort keine Haltestelle ist, handelt es sich um eine klassische Aufstieg-&-Abfahrt-Tour (Hin und zurück)
    if (sk && !r.loop && !r.back && open && Array.isArray(r.p) && r.p.length > 1) {
      const pTop = Math.max(...r.p), pMin = Math.min(...r.p), pSpan = Math.max(1, pTop - pMin);
      const startH = r.p[0], endH = r.p[r.p.length - 1];
      const endsAtSummit = endH >= pTop - pSpan * 0.15 && startH < pTop - 200;
      const noEndStop = !r.es || (r.es.d || 0) > 800;
      // Zu einer Hütte ist es ein Weg in einer Richtung. Gipfel und Pässe: Die Rohdaten zählen nur den Hinweg, also den Rückweg dazurechnen
      const toHut = !!r.z?.eh || /\b(CAS|SAC|CAF|CAI)\b|h[üu]tte|cabane|refuge|rifugio|capanna|biva?k|bivouac|chalet|chamonna|camona/i.test(String(r.t));
      if (endsAtSummit && noEndStop && !toHut) {
        r.back = true;
        const all = (r.up || 0) + (r.dn || 0);
        r.min += Math.round((all / 1000) * 60); r.km = Math.round(r.km * 20) / 10; r.up = r.dn = all;
        if (r.z) { r.z = { ...r.z }; delete r.z.e; delete r.z.qe; }
      }
    }
    // Hin und zurück, die Linie endet am Gipfel: Rückweg auf derselben Route anhängen, Rückreise ab Start-Haltestelle
    if ((sk || half) && r.back && open) {
      r.g = r.g.concat(r.g.slice(0, -1).reverse());
      if (Array.isArray(r.p) && r.p.length > 1) r.p = r.p.concat(r.p.slice(0, -1).reverse());
      r.e = r.s; r.es = r.ss; r.retour = true;
    }
    // Gleicher Weg zurück heisst gleich viel hinunter wie hinauf (der SAC nennt teils eine Abfahrt an einen anderen Ort)
    if (r.back && AP.dist(r.s, r.e) < 100) r.dn = r.up;
    // Reine Abfahrt, als Zeit steht aber jene für den Aufstieg auf diesem Weg (5 h 43 für 1'680 m hinunter): schätzen wie bei den andern Abfahrten
    r.down = r.l === 'sk' && !r.loop && !r.back && r.dn > 300 && r.up < r.dn * 0.2;
    if (r.down && r.min > (r.up ? 45 : 36) * (r.dn / 400 + r.km / 4.2)) r.min = Math.round(60 * (r.dn / 1800 + r.up / 400));
    // Der Aufstieg ist nie kleiner als der Höhenunterschied vom Start bis zum höchsten Punkt, der Abstieg gleich
    const top = r.p?.length > 1 ? Math.max(...r.p) : 0, least = (v, m) => (top - m > v + 80 ? Math.round((top - m) / 10) * 10 : v);
    if (top) { r.up = least(r.up, r.p[0]); r.dn = least(r.dn, r.p[r.p.length - 1]); }
    const sac = r.l === 'sk' || r.l === 'sx';
    const gen = r.l === 'kl' || r.l === 'gp' || r.l === 'ht' || r.l === 'o2' || r.l === 'r2';
    const tt = sac || r.l === 'gw' || gen ? { name: r.t, from: '', to: '' } : parseTitle(r.t);
    const kind = r.l === 'w' || r.l === 'gw' || gen ? 'hike' : r.l === 'ww' ? 'winterhike' : r.l === 'sk' ? 'skitour' : 'snowshoe';
    let scope = '';
    if (r.l === 'w') scope = r.nr <= 7 ? 'National' : r.nr < 100 ? 'Regional' : 'Lokal';
    const src = r.l === 'gp' ? 'Gipfeltour, Weg nach OpenStreetMap' : r.l === 'ht' ? 'Hüttenwanderung, Weg nach OpenStreetMap' : r.l === 'o2' || r.l === 'r2' ? 'Wanderweg, Weg nach OpenStreetMap' : r.l === 'gw' ? 'Geoweg' : sac ? 'SAC' : gen ? (r.src === 'off' ? 'Beliebter Klassiker, Weg nach SchweizMobil' : 'Beliebter Klassiker, Weg OpenStreetMap') : 'SchweizMobil';
    // Anstrengung als Leistungskilometer (km + 1 km je 100 Hm Aufstieg + 1 km je 150 Hm Abstieg)
    const lkm = r.km + r.up / 100 + r.dn / 150;
    const effort = lkm < 10 ? 1 : lkm < 18 ? 2 : lkm < 26 ? 3 : 4;
    const winter = kind !== 'hike';
    // Konsistente SAC-Skala (T1–T6 im Sommer, WT1–WT6 im Winter) auch dort ableiten, wo die Quelle keinen Wert nannte
    const rawTech = String(r.tech || '');
    const sacScale = /^(T[1-6])/.exec(rawTech)?.[1]
      || (!winter ? ((r.max || 0) >= 2400 && (r.up || 0) >= 950 ? 'T3' : (r.max || 0) >= 1750 || (r.up || 0) > 500 || (r.up || 0) / Math.max(1, r.km || 1) >= 85 ? 'T2' : 'T1')
        : /^(WT[1-6])/.exec(rawTech)?.[1] || (rawTech === 'blau' || kind === 'winterhike' ? 'WT1' : rawTech === 'rot' ? 'WT2' : rawTech === 'schwarz' ? 'WT3' : /^(S|SS|AS|EX)/.test(rawTech) ? 'WT5' : /^ZS/.test(rawTech) ? 'WT4' : 'WT2'));
    // ÖV- und Transport-Tags: t = Bahn, b = Schiff, c = Bergbahn/Seilbahn, u = Bus
    const trStr = String(r.tr || '');
    const guessTr = (nm) => (!nm ? '' : /schiff|see\s*\(|\(see\)|\(lac\)|\(lago\)|schifflände|autoquai|debarcadere/i.test(nm) ? 'b' : /bergstation|talstation|seilbahn|luftseil|gondel|sessel|funi|standseil|\bkulm\b|first \(|männlichen|gornergrat|schynige platte/i.test(nm) ? 'c' : /bahnhof|\bbhf\b|\bgare\b|\bstazione\b|\bhb\b/i.test(nm) ? 't' : 'u');
    const trSet = new Set(trStr.split('').filter(Boolean));
    if (r.ship) trSet.add('b');
    if (r.z?.q || r.z?.qe) trSet.add('c');
    if (r.ss?.name) trSet.add(guessTr(r.ss.name));
    if (r.es?.name && r.es !== r.ss) trSet.add(guessTr(r.es.name));
    const trans = [['t', 'train'], ['b', 'boat'], ['c', 'cable'], ['u', 'bus']].filter(([c]) => trSet.has(c)).map(([, v]) => v);
    const TR_LBL = { train: 'Bahn', boat: 'Schiff', cable: 'Bergbahn', bus: 'Bus' };
    const transLabels = trans.map((k) => TR_LBL[k]);
    const tg = String(r.tg || '');
    const highlights = [
      trans.includes('boat') ? 'Schiff-Kombi' : '',
      trans.includes('cable') ? 'Bergbahn' : '',
      tg.includes('g') ? 'Gipfel' : tg.includes('a') ? 'Panorama' : '',
      tg.includes('s') ? 'See & Wasser' : '',
      tg.includes('h') ? 'Einkehr' : '',
      tg.includes('w') ? 'Höhenweg' : ''
    ].filter(Boolean);
    return {
      ...r,
      key: r.l + ':' + r.id,
      kind,
      scope,
      name: tt.name,
      from: r.desc || sac ? '' : tt.from,
      to: r.desc || sac ? '' : tt.to,
      src, sac,
      fromTo: sac ? r.desc || '' : wayLine(r, tt, gen),
      lkm,
      effort,
      effortText: ['', 'leicht', 'mittel', 'anstrengend', 'sehr anstrengend'][effort],
      winter,
      tech: !winter && !r.tech ? sacScale : r.tech,
      sacScale,
      trans,
      transLabels,
      highlights
    };
  }

  // Touren in drei Dateien: Sommer, Winter, Skitouren (nur laden, was gebraucht wird)
  const FILES = { summer: 'data/tours.json', winter: 'data/tours-winter.json', ski: 'data/tours-ski.json' };
  const loaded = {};
  // 3.64: Klappt das Laden nicht (kurz kein Netz), wird es beim nächsten Öffnen nochmals versucht
  const get1 = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  // Der Katalog der Saison ist schon unterwegs, während die Karte noch lädt: Auf langsamem Netz steht die Liste so früher da
  const early = {}, soon = FILES[AP.settings.season === 'winter' ? 'winter' : 'summer'];
  early[soon] = get1(soon); early[soon].catch(() => {});
  const getJ = (u) => { const p = early[u]; delete early[u]; return p ? p.catch(() => get1(u)) : get1(u); };
  let baseP = null;
  const base = () => (baseP ||= (async () => {
    const [poi, sights] = await Promise.all([
      D.poi ? D.poi : getJ('data/poi.json').catch(() => null),
      D.sights?.length ? D.sights : getJ('data/sights.json').catch(() => null)
    ]);
    if (!poi || !sights) baseP = null;
    const S = sights || [];
    if (S !== D.sights) {
      D.sights = S;
      D.sightById = new Map(S.map((s) => [s.id, s]));
      AP.map.whenReady(() => AP.map.setData('sights', AP.map.fc(S.map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.ll }, properties: { id: s.id, name: s.name, rank: s.rank } })))));
    }
    D.poi = poi;
  })());
  // Skigebiete: [Name, Landesteil, lat, lon, unten, oben, km Pisten, Haltestelle, Webseite]. Einmal geladen für Karte, Liste, Suche und Seite
  let skiP = null;
  D.skiAreas = () => (skiP ||= get1('data/ski.json').then((l) => (D.ski = l)).catch((e) => { skiP = null; throw e; }));
  D.skiReg = (r) => AP.where.get(AP.where.of([r[3], r[2]]))?.n || r[1];
  const got = new Set();
  D.missing = new Set(); // Tourdateien, die nicht geladen werden konnten
  D.load = (name) => (baseP || !loaded[name] ? null : base(), loaded[name] ||= (async () => {
    const cat = await getJ(FILES[name]).catch(() => null);
    await base();
    if (!cat) { delete loaded[name]; D.missing.add(name); return D; }
    D.missing.delete(name); got.add(name);
    const add = cat.map(enrich).filter((t) => t.min > 0 && t.km > 0.3);
    D.tours = D.tours.concat(add);
    add.forEach((t) => D.byKey.set(t.key, t));
    AP.emit('data', D);
    return D;
  })());
  /* Beim ersten Besuch lädt die App die Kataloge, bevor der Offline-Speicher bereit ist. Sobald er es ist, holt er sie nach,
     sonst fehlte beim ersten Mal ohne Netz ein Teil der Touren. */
  D.recache = () => Object.keys(loaded).map((n) => FILES[n]).concat(Object.keys(geoDone).map((n) => FILES[n].replace('.json', '-geo.json'))).forEach((u) => fetch(u).catch(() => {}));
  // Aktuelle Saison zuerst; der Rest folgt im Hintergrund
  Object.defineProperty(D, 'ready', { get: () => D.load(AP.settings.season === 'winter' ? 'winter' : 'summer') });
  Object.defineProperty(D, 'all', { get: () => Promise.all(Object.keys(FILES).map(D.load)).then(() => D) });
  // Alles, was die Liste in dieser Saison zeigen kann, dazu die Datei der gewählten Tour. Den Rest braucht sie nicht.
  const NEED = () => {
    const l = AP.settings.season === 'winter' ? ['winter', 'ski'] : ['summer'], k = String(AP.mytour?.get?.()?.key || '');
    return k && !k.startsWith('own') ? [...new Set([...l, fileOf(k.split(':')[0])])] : l;
  };
  D.season = () => Promise.all(NEED().map(D.load)).then(() => D);
  D.here = () => NEED().every((n) => got.has(n));
  D.lacks = () => NEED().some((n) => D.missing.has(n));
  // Datei zu einer Tour (nur diese laden, nicht alle)
  const fileOf = (l) => (l === 'sk' ? 'ski' : ['ww', 'sn', 'sx'].includes(l) ? 'winter' : 'summer');
  // Warum eine Tour fehlt: true = ihre Datei liess sich nicht laden, false = es gibt sie nicht (mehr)
  D.unloaded = (key) => !String(key).startsWith('own') && D.missing.has(fileOf(String(key).split(':')[0]));
  D.loadFor = (key) => (key && !String(key).startsWith('own') ? D.load(fileOf(String(key).split(':')[0])) : D.ready);
  // genaue Linie erst bei Bedarf (eigene Datei je Saison)
  const geo = {}, geoDone = {};
  const geoFile = (f) => (geo[f] ||= fetch(FILES[f].replace('.json', '-geo.json')).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => (geoDone[f] = d)).catch(() => { delete geo[f]; return {}; }));
  D.fine = async (t) => {
    if (!t || t.own) return t?.coords || t?.g;
    const s = (await geoFile(fileOf(t.l)))[t.l + ':' + t.id];
    return s ? (t.fg ||= dec(s, 5)) : t.g;
  };
  // 3.59: genaue Linie sofort, wenn die Datei schon geladen ist (sonst grobe Linie)
  D.fineNow = (t) => {
    if (!t || t.own) return t?.coords || t?.g;
    if (t.fg) return t.fg;
    const d = geoDone[fileOf(t.l)], s = d && d[t.l + ':' + t.id];
    return s ? (t.fg = dec(s, 5)) : t.g;
  };
  // genaue Linien für viele Touren laden (Karte «Alle Touren»)
  D.fineLoad = (tours) => Promise.all([...new Set((tours || []).filter((t) => !t.own).map((t) => fileOf(t.l)))].map(geoFile));

  // Punkt auf einer Linie bei Anteil f (0..1) der echten Länge
  D.cum = (g) => { const c = [0]; for (let i = 1; i < g.length; i++) c.push(c[i - 1] + AP.dist(g[i - 1], g[i])); return c; };
  D.along = (g, f, cum) => {
    if (!g?.length) return null;
    const c = cum || D.cum(g), L = c[c.length - 1], d = Math.max(0, Math.min(1, f)) * L;
    let k = 1; while (k < c.length - 1 && c[k] < d) k++;
    const seg = c[k] - c[k - 1] || 1, u = Math.max(0, Math.min(1, (d - c[k - 1]) / seg));
    return [g[k - 1][0] + (g[k][0] - g[k - 1][0]) * u, g[k - 1][1] + (g[k][1] - g[k - 1][1]) * u];
  };
  /* Schwierigkeit in einem Wort: Gelände oder Anstrengung, das Strengere zählt. Dazu die amtliche Abkürzung
     und ein Satz, was sie bedeutet (gekürzt aus den Skalen des SAC). */
  const GRADE = {
    T1: [1, 'leicht', 'Wanderweg', 'Gut ausgebauter, markierter Weg ohne heikle Stellen.'],
    T2: [2, 'mittel', 'Bergweg', 'Durchgehend sichtbarer Bergweg, stellenweise steil. Etwas Trittsicherheit nötig.'],
    T3: [3, 'anspruchsvoll', 'Bergweg', 'Ausgesetzte Stellen, teils mit Seilen oder Ketten gesichert. Gute Trittsicherheit nötig.'],
    T4: [4, 'schwierig', 'Alpinwanderweg', 'An manchen Stellen braucht es die Hände, der Weg ist nicht überall sichtbar. Nur mit Bergerfahrung.'],
    T5: [5, 'sehr schwierig', 'Alpinroute', 'Oft ohne Weg, einzelne Kletterstellen. Nur mit viel Bergerfahrung.'],
    T6: [5, 'äusserst schwierig', 'Alpinroute', 'Meist ohne Weg, sehr ausgesetzt, Kletterstellen. Nur mit viel Bergerfahrung.'],
    WT1: [1, 'leicht', 'Schneeschuhe', 'Flach bis wenig steil, keine Steilhänge in der Nähe.'],
    WT2: [2, 'mittel', 'Schneeschuhe', 'Flach bis wenig steil, aber mit Steilhängen in der Nähe. Lawinen sind möglich.'],
    WT3: [3, 'anspruchsvoll', 'Schneeschuhe', 'Kurze steile Stellen. Lawinen sind möglich, du musst die Gefahr beurteilen können.'],
    WT4: [4, 'schwierig', 'Schneeschuhe', 'Mässig steil, mit Querungen am Hang. Lawinen- und Rutschgefahr, nur mit Bergerfahrung.'],
    WT5: [5, 'sehr schwierig', 'Schneeschuhe', 'Steil, teils mit Fels oder Gletscher. Nur mit viel Bergerfahrung.'],
    WT6: [5, 'äusserst schwierig', 'Schneeschuhe', 'Sehr steil und ausgesetzt. Nur mit viel Bergerfahrung.'],
    blau: [1, 'leicht', 'Schneeschuh-Trail', 'Leichter, signalisierter Weg.'],
    rot: [2, 'mittel', 'Schneeschuh-Trail', 'Mittlerer, signalisierter Weg mit steileren Stellen.'],
    schwarz: [3, 'anspruchsvoll', 'Schneeschuh-Trail', 'Schwieriger, signalisierter Weg mit steilen Stellen.'],
    L: [1, 'leicht', 'Skitour', 'Leichte Skitour, Hänge bis 30 Grad.'],
    WS: [2, 'wenig schwierig', 'Skitour', 'Wenig schwierige Skitour, Hänge ab 30 Grad.'],
    ZS: [3, 'ziemlich schwierig', 'Skitour', 'Ziemlich schwierige Skitour, Hänge ab 35 Grad.'],
    S: [4, 'schwierig', 'Skitour', 'Schwierige Skitour, Hänge ab 40 Grad.'],
    SS: [5, 'sehr schwierig', 'Skitour', 'Sehr schwierige Skitour, Hänge ab 45 Grad.'],
    AS: [5, 'äusserst schwierig', 'Skitour', 'Äusserst schwierige Skitour, Hänge ab 50 Grad.'],
    EX: [5, 'extrem schwierig', 'Skitour', 'Extrem schwierige Skitour, Hänge ab 55 Grad.']
  };
  D.grade = (t) => {
    const x = String(t?.tech || ''), g = GRADE[/^(WT[1-6]|T[1-6]|SS|AS|EX|WS|ZS|S|L|blau|rot|schwarz)/.exec(x)?.[1]], e = t?.effort || 1;
    const way = t?.own ? 'nicht bekannt' : t?.winter ? (t.kind === 'snowshoe' ? 'Schneeschuh-Trail' : 'Winterwanderweg') : (t?.max || 0) >= 2000 ? 'markiert, teils Bergweg' : 'markierter Weg';
    const scale = !g ? '' : /^WT/.test(x) ? 'WT1 (leicht) bis WT6 (äusserst schwierig)' : /^T/.test(x) ? 'T1 (leicht) bis T6 (äusserst schwierig)' : /^(blau|rot|schwarz)/.test(x) ? 'blau (leicht), rot (mittel), schwarz (anspruchsvoll)' : 'L (leicht), WS, ZS, S, SS, AS bis EX (extrem schwierig)';
    return { word: g && g[0] >= e ? g[1] : t?.own && !g ? 'unbekannt' : t?.effortText || 'unbekannt', code: g ? `${g[2]} ${x}` : x || way, note: g ? g[3] : '', scale, effort: ['', 'wenig anstrengend', 'mässig anstrengend', 'anstrengend', 'sehr anstrengend'][t?.effort] || '' };
  };
  // 3.87: Klarer Wegtyp & Schweizer Markierung (Winter: pinker Winterweg, violetter Schneeschuh-Trail, freies Gelände; Sommer: gelb / weiss-rot-weiss / weiss-blau-weiss)
  D.wayInfo = (t) => {
    if (!t) return { cls: 't1', short: 'Wanderweg', title: 'Wanderweg', desc: '' };
    if (t.own) return { cls: 'own', short: 'Eigene Route', title: 'Eigene geplante Route', desc: 'Selbst gezeichnet oder per GPX geladen – Wegzustand und Markierung vor Ort prüfen.' };
    if (t.winter) {
      if (t.kind === 'winterhike') return { cls: 'ww', short: 'Winterweg · pink', title: 'Präparierter Winterwanderweg (pink)', desc: 'Gewalzter, markierter Schneeweg – normale Winterschuhe genügen, keine Schneeschuhe nötig.' };
      if (t.kind === 'snowshoe' && t.l === 'ss') return { cls: 'ss', short: 'Schneeschuh-Trail · violett', title: 'Markierter Schneeschuh-Trail (violett)', desc: 'Offiziell ausgesteckte Schneeschuhroute – Schneeschuhe und Stöcke nötig.' };
      if (t.kind === 'snowshoe') return { cls: 'sx', short: 'Schneeschuh · freies Gelände', title: 'Schneeschuhroute im freien Gelände', desc: 'Nicht präpariert und nicht gesichert – Lawinenbulletin, LVS und Orientierung nötig.' };
      return { cls: 'sk', short: 'Skitour · freies Gelände', title: 'Alpine Skitour (freies Gelände)', desc: 'Unpräparierte Skitour ausserhalb von Skipisten – LVS, Schaufel und Sonde sind Pflicht.' };
    }
    const n = +String(t.sacScale || t.tech || '').replace(/\D/g, '') || 2;
    if (n <= 1) return { cls: 't1', short: 'Wanderweg · gelb', title: 'Wanderweg (gelb markiert)', desc: 'Breiter, gut begehbarer Weg (teils Natur- oder Fahrweg), ohne besondere Gefahren.' };
    if (n <= 3) return { cls: 't23', short: 'Bergweg · weiss-rot', title: 'Bergwanderweg (weiss-rot-weiss)', desc: 'Schmaler, teils steiler Bergweg – gutes Profil und Trittsicherheit nötig.' };
    return { cls: 't46', short: 'Alpinweg · weiss-blau', title: 'Alpinwanderweg (weiss-blau-weiss)', desc: 'Anspruchsvolle, teils ausgesetzte oder weglose alpine Route – Erfahrung nötig.' };
  };
  // Untertitel: der Weg in einer Zeile, leer, wenn der Name ihn schon nennt
  const flat = (x) => String(x || '').toLowerCase().replace(/[^a-zà-ÿ0-9]+/g, ' ').trim();
  D.sub = (t) => (flat(t.name).includes(flat(t.fromTo)) ? '' : t.fromTo || '');
  // 1 einfach, 2 mittel, 3 schwierig
  D.techLevel = (t) => {
    const x = String(t?.tech || '');
    if (/^(T3|WT3|ZS|rot)/.test(x)) return 2;
    if (/^(T[4-6]|WT[4-6]|S|SS|AS|EX|schwarz)/.test(x)) return 3;
    return x ? 1 : 0;
  };

  D.get = (key) => D.byKey.get(key) || D.own().find((t) => t.key === key) || null;
  // Eigene Routen gelten für die gewählte Jahreszeit: Im Winter liegt derselbe Weg im Schnee
  D.own = () => {
    const w = AP.settings.season === 'winter';
    return AP.store.get('own', []).map((t) => {
      const x = w === !!t.winter ? { ...t } : { ...t, winter: w, kind: w ? 'winterhike' : 'hike' };
      x.sacScale ||= /^(T[1-6]|WT[1-6])/.exec(x.tech || '')?.[1] || (w ? 'WT1' : 'T2');
      x.trans ||= [];
      x.transLabels ||= [];
      x.highlights ||= [x.loop ? 'Rundtour' : 'Streckentour'];
      return x;
    });
  };
  // Gehzeit mit persönlichem Tempo (zügig 0.8, normal 1, gemütlich 1.25)
  D.time = (t) => Math.round((t?.min || 0) * AP.settings.tempo);
  /* Zugang: was zwischen Haltestelle oder Strasse und der Tour zu Fuss dazukommt (vorgerechnet, siehe UEBERARBEITUNG.md, Block 3).
     t.z = { w, r: Minuten von der Haltestelle zum Start und vom Start zurück, e: vom Ziel zur Haltestelle,
             b: 1 = vom Ziel geht es auf dem gleichen Weg zum Anfang zurück (Wege zu Hütten),
             c: [lon, lat, hin, zurück] = wo die Strasse aufhört, wenn keine bis zum Start führt,
             h, eh: Hütte am Start und am Ziel, k: Tour mit dem Zustieg, p: Passstrasse mit Wintersperre,
             q, qe: [Tal, Berg] = Bergbahn zum Start oder ab dem Ziel, die nicht im Fahrplan steht. Ihre Fahrzeit steckt in w, r, e und c } */
  const foot = (m) => AP.transit.walkMin(m || 0), pace = (m) => Math.round((m || 0) * AP.settings.tempo);
  D.atStart = (t) => !!(t.loop || t.back || t.retour || t.z?.b || (t.e && t.s && AP.dist(t.s, t.e) <= 1000 && Math.abs(t.up - t.dn) < 200));
  // Führt nur eine Bergbahn hinauf, beginnt der Fussweg auch mit dem Auto bei ihrer Bergstation
  const byLift = (t) => !t.z?.c && (t.z?.n === 1 || !!AP.discover?.noCar?.(t));
  D.inn = (t, car) => (car && !byLift(t) ? pace(t.z?.c?.[2]) : t.z?.w != null ? pace(t.z.w) : foot(t.ss?.d));
  // Endet die Tour nur in der Nähe des Starts, kommt mit dem Auto der Weg vom Ziel zum Start dazu
  const apart = (t) => { const d = t.loop || t.back || t.retour || !t.e || !t.s ? 0 : AP.dist(t.s, t.e); return d > 300 ? foot(d) : 0; };
  D.out = (t, car) => { const z = t.z || {}, at = D.atStart(t); car = car && !byLift(t); return z.b || (!car && z.e != null) ? pace(z.e) : car ? (at ? pace(z.c?.[3]) + apart(t) : 0) : at ? (z.r != null ? pace(z.r) : foot(t.ss?.d)) : foot(t.es?.d); };
  // Bergbahn ohne Fahrplan [Tal, Berg] vor der Tour oder danach, sonst null
  D.lift = (t, end) => (!end ? t.z?.q : t.z?.qe || (D.atStart(t) && t.z?.q)) || null;
  // Wohin man mit dem Auto fährt: zum Start oder bis dorthin, wo die Strasse aufhört
  D.door = (t) => (t.z?.c ? t.z.c.slice(0, 2) : t.s);
  // Kommt zur Tour ein langer Fussweg dazu? Dann steht er überall dabei.
  D.LONG = 30;
  D.near = (ll, maxM, list) => list.map((x) => ({ x, d: AP.dist(ll, x.ll || x.s) })).filter((o) => o.d <= maxM).sort((a, b) => a.d - b.d);

  // Hütten in der Nähe einer Linie (für Tourdetails)
  D.hutsNear = (coords, maxM = 400) => {
    if (!D.poi) return [];
    const out = [];
    for (const h of D.poi.huts) {
      const p = [h[2], h[1]];
      let best = Infinity;
      for (const c of coords) { const d = AP.dist(p, c); if (d < best) best = d; if (best < 60) break; }
      if (best <= maxM) out.push({ name: h[0], lat: h[1], lon: h[2], ele: h[3], type: h[4], web: h[5], d: best });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, 6);
  };

  // Sommerweg in der Winterzeit (Nov. bis Apr., hoch gelegen auch Mai/Okt.): Schnee, Eis, gesperrte Wege, Bahnen zu
  AP.data.offSeason = (t, date) => {
    if (!t || t.winter || t.own) return false;
    const m = (date instanceof Date ? date : new Date(date || Date.now())).getMonth() + 1;
    const hi = t.max || 0;
    return ([11, 12, 1, 2, 3, 4].includes(m) && hi >= 1000) || ([5, 10].includes(m) && hi >= 2000);
  };
})();
