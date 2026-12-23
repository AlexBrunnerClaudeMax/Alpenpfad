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
  function enrich(r) {
    if (r.gc) { r.g = dec(r.gc, 4); delete r.gc; } else if (!r.g) r.g = [];
    if (r.es === 1) r.es = r.ss;
    // «Stichroute» und Hin-und-zurück sind keine Rundwege
    if (/Stichroute/i.test(String(r.t) + ' ' + String(r.desc || ''))) { r.loop = false; r.back = true; }
    if (r.loop && r.back) r.loop = false;
    // SAC hin und zurück: Linie endet am Gipfel -> Rückweg auf derselben Route anhängen, Rückreise ab Start-Haltestelle
    if ((r.l === 'sk' || r.l === 'sx') && r.back && r.g?.length > 1 && AP.dist(r.g[0], r.g[r.g.length - 1]) > 300) {
      r.g = r.g.concat(r.g.slice(0, -1).reverse());
      if (Array.isArray(r.p) && r.p.length > 1) r.p = r.p.concat(r.p.slice(0, -1).reverse());
      r.e = r.s; r.es = r.ss; r.retour = true;
    }
    const sac = r.l === 'sk' || r.l === 'sx';
    const gen = r.l === 'kl' || r.l === 'gp' || r.l === 'ht';
    const tt = sac || r.l === 'gw' || gen ? { name: r.t, from: '', to: '' } : parseTitle(r.t);
    const kind = r.l === 'w' || r.l === 'gw' || gen ? 'hike' : r.l === 'ww' ? 'winterhike' : r.l === 'sk' ? 'skitour' : 'snowshoe';
    let scope = '';
    if (r.l === 'w') scope = r.nr <= 7 ? 'National' : r.nr < 100 ? 'Regional' : 'Lokal';
    const src = r.l === 'gp' ? 'Gipfeltour, Weg nach OpenStreetMap' : r.l === 'ht' ? 'Hüttenwanderung, Weg nach OpenStreetMap' : r.l === 'gw' ? 'Geoweg' : sac ? 'SAC' : gen ? (r.src === 'off' ? 'Beliebter Klassiker, Weg nach SchweizMobil' : 'Beliebter Klassiker, Weg OpenStreetMap') : 'SchweizMobil';
    // Anstrengung als Leistungskilometer (km + 1 km je 100 Hm Aufstieg + 1 km je 150 Hm Abstieg)
    const lkm = r.km + r.up / 100 + r.dn / 150;
    const effort = lkm < 10 ? 1 : lkm < 18 ? 2 : lkm < 26 ? 3 : 4;
    return {
      ...r,
      key: r.l + ':' + r.id,
      kind,
      scope,
      name: tt.name,
      from: r.desc || sac ? '' : tt.from,
      to: r.desc || sac ? '' : tt.to,
      src, sac,
      fromTo: gen ? [r.area, r.loop ? 'Rundweg' : r.back ? '' : r.ss && r.es && r.ss.name !== r.es.name ? `${r.ss.name.replace(/\s*\(.*\)$/, '')} → ${r.es.name.replace(/\s*\(.*\)$/, '')}` : ''].filter(Boolean).join(' · ') : sac ? (r.desc || '') : r.l === 'gw' ? (r.area ? 'Start bei ' + r.area : '') :
        r.desc || (tt.to && tt.to !== tt.from ? `${tt.from} → ${tt.to}` : tt.from + (r.loop ? ' (Rundweg)' : '')),
      lkm,
      effort,
      effortText: ['', 'leicht', 'mittel', 'anstrengend', 'sehr anstrengend'][effort],
      winter: kind !== 'hike'
    };
  }

  // Touren in drei Dateien: Sommer, Winter, Skitouren (nur laden, was gebraucht wird)
  const FILES = { summer: 'data/tours.json', winter: 'data/tours-winter.json', ski: 'data/tours-ski.json' };
  const loaded = {};
  // 3.64: Klappt das Laden nicht (kurz kein Netz), wird es beim nächsten Öffnen nochmals versucht
  const getJ = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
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
  D.load = (name) => (baseP || !loaded[name] ? null : base(), loaded[name] ||= (async () => {
    const cat = await getJ(FILES[name]).catch(() => null);
    await base();
    if (!cat) { delete loaded[name]; return D; }
    const add = cat.map(enrich).filter((t) => t.min > 0 && t.km > 0.3);
    D.tours = D.tours.concat(add);
    add.forEach((t) => D.byKey.set(t.key, t));
    AP.emit('data', D);
    return D;
  })());
  // Aktuelle Saison zuerst; der Rest folgt im Hintergrund
  Object.defineProperty(D, 'ready', { get: () => D.load(AP.settings.season === 'winter' ? 'winter' : 'summer') });
  Object.defineProperty(D, 'all', { get: () => Promise.all(Object.keys(FILES).map(D.load)).then(() => D) });
  // Datei zu einer Tour (nur diese laden, nicht alle)
  const fileOf = (l) => (l === 'sk' ? 'ski' : ['ww', 'sn', 'sx'].includes(l) ? 'winter' : 'summer');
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
  // Weg/Technik getrennt von der Kondition beschreiben
  D.techText = (t) => {
    const x = String(t?.tech || '');
    if (!x) return '';
    if (/^T1/.test(x)) return 'Wanderweg T1';
    if (/^T2/.test(x)) return 'Bergweg T2';
    if (/^T3/.test(x)) return 'anspruchsvoller Bergweg T3';
    if (/^T[4-6]/.test(x)) return 'Alpinwanderweg ' + x;
    if (/^WT/.test(x)) return 'Schneeschuh ' + x + ({ 1: ' (leicht)', 2: ' (mittel)', 3: ' (anspruchsvoll)', 4: ' (alpin)', 5: ' (alpin, schwierig)', 6: ' (anspruchsvoll alpin)' }[x[2]] || '');
    if (x === 'blau') return 'Trail blau (einfach)';
    if (x === 'rot') return 'Trail rot (mittel)';
    if (x === 'schwarz') return 'Trail schwarz (schwierig)';
    const SK = { L: 'leicht', WS: 'wenig schwierig', ZS: 'ziemlich schwierig', S: 'schwierig', SS: 'sehr schwierig', AS: 'äusserst schwierig', EX: 'extrem schwierig' };
    const m = /^(L|WS|ZS|S|SS|AS|EX)[+-]?$/.exec(x);
    if (m) return `Skitour ${x} (${SK[m[1]]})`;
    return x;
  };
  // 1 einfach, 2 mittel, 3 schwierig
  D.techLevel = (t) => {
    const x = String(t?.tech || '');
    if (/^(T3|WT3|ZS|rot)/.test(x)) return 2;
    if (/^(T[4-6]|WT[4-6]|S|SS|AS|EX|schwarz)/.test(x)) return 3;
    return x ? 1 : 0;
  };

  D.get = (key) => D.byKey.get(key) || AP.store.get('own', []).find((t) => t.key === key) || null;
  // Gehzeit mit persönlichem Tempo (zügig 0.8, normal 1, gemütlich 1.25)
  D.time = (t) => Math.round((t?.min || 0) * AP.settings.tempo);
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
    return out.slice(0, 6);
  };

  // Sommerweg in der Winterzeit (Nov. bis Apr., hoch gelegen auch Mai/Okt.): Schnee, Eis, gesperrte Wege, Bahnen zu
  AP.data.offSeason = (t, date) => {
    if (!t || t.winter || t.own) return false;
    const m = (date instanceof Date ? date : new Date(date || Date.now())).getMonth() + 1;
    const hi = t.max || 0;
    return ([11, 12, 1, 2, 3, 4].includes(m) && hi >= 1000) || ([5, 10].includes(m) && hi >= 2000);
  };
})();
