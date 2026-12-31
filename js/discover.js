/* Entdecken: Wohin heute? Touren nach Gehzeit, Anreise mit ÖV und Wetter */
(function () {
  'use strict';
  const AP = window.AP;
  const X = (AP.discover = {});
  const st = (X.state = AP.store.get('discover', { dur: 'any', travel: 120, kind: 'all', day: 0, view: 'hub' }));
  if (st.round == null) st.round = true;
  if (st.climb == null) st.climb = 'any';
  if (st.kind === 'loop') st.kind = 'all';
  if (!st.v315) { st.v315 = 1; st.view = 'hub'; st.open = false; }
  if (!st.v317) { st.v317 = 1; st.view = 'tours'; st.open = false; }
  // 3.17.1: alte enge Filter (nur Rundtouren / max 1000 m) lösen, damit ALLE Sommer- & Wintertouren sichtbar sind
  if (!st.v3171) { st.v3171 = 1; st.round = false; st.climb = 'any'; st.dur = 'any'; st.travel = 999; st.kind = 'all'; }
  if (!Array.isArray(st.tr)) st.tr = [];
  if (!st.sac) st.sac = 'any';
  if (!Array.isArray(st.chars)) st.chars = [];
  if (!st.maxRide) st.maxRide = 'any';
  if (!st.budget) st.budget = 'any';
  if (st.maxChf === undefined) st.maxChf = '';
  if (st.fltOpen == null) st.fltOpen = false;
  delete st.area;
  const save = () => { const { area, ...rest } = st; rest.at = st.at = Date.now(); AP.store.set('discover', rest); };
  // 3.36 / 3.90: Ruhiger 2-Phasen-Einstieg: Zuerst in Ruhe Tour planen (step='filter'), danach entdecken & feinjustieren (step='results')
  if (!AP.store.get('setupClean336', false)) {
    AP.store.set('origin', null);
    AP.store.set('setupClean336', 1);
    st.step = 'filter'; st.seasonPicked = true; st.radius = 999; st.day = null; st.km = 'any'; st.kind = 'all';
    st.round = false; st.climb = 'any'; st.dur = 'any'; st.mode = 'any'; st.tr = []; st.sac = 'any'; st.chars = [];
    save();
  }
  if (!st.v390) {
    st.v390 = 1;
    st.step = 'filter';
    st.seasonPicked = true;
    if (!st.km) st.km = 'any';
    if (!st.kind) st.kind = 'all';
    if (!st.mode) st.mode = 'any';
    save();
  }
  // 3.64: Der gewählte Tag bleibt derselbe Kalendertag. «Samstag» darf am nächsten Morgen nicht plötzlich Sonntag heissen.
  const dayPlus = (i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; };
  const setDay = (i) => { st.day = i; st.dayIso = i == null ? null : AP.isoDate(dayPlus(i)); };
  const syncDay = () => {
    if (st.day == null) return;
    if (!st.dayIso) { st.dayIso = AP.isoDate(dayPlus(st.day)); return; }
    if (AP.isoDate(dayPlus(st.day)) === st.dayIso) return;
    let i = -1; for (let k = 0; k < 16; k++) if (AP.isoDate(dayPlus(k)) === st.dayIso) { i = k; break; }
    if (i >= 0) st.day = i; else setDay(0); // Tag ist vorbei: heute
    save();
  };
  X.setDay = (i) => { setDay(i); save(); AP.emit('trip'); };
  const RADII = [[15, '15 km'], [30, '30 km'], [50, '50 km'], [80, '80 km'], [100, '100 km'], [150, '150 km'], [200, '200 km'], [999, 'Ganze CH']];
  const inRad = (o, ll) => { const r = reg(); return r ? inReg(r, WH.of(ll)) : st.where === 'wx' || inKm(o, ll); };
  const inKm = (o, ll) => !o || !st.radius || st.radius >= 999 || AP.dist(o.ll, ll) <= st.radius * 1000;
  const radZoom = (r) => (r == null ? 10.4 : r <= 15 ? 11.4 : r <= 30 ? 10.4 : r <= 50 ? 9.6 : r <= 80 ? 8.9 : 7.4);
  // 3.6: alle Touren zeigen (auch A nach B, jede Anreise), beliebte zuerst
  if (!st.v36) { st.v36 = 1; st.round = false; st.travel = 999; if (['hut', 'lake', 'peak', 'bahn'].includes(st.kind)) st.kind = 'pop'; }
  if (['hut', 'lake', 'peak', 'bahn', 'summit', 'rund'].includes(st.kind)) st.kind = 'all';
  // 3.63: Routenart (Rundtour / hin und zurück / A nach B) und Aufstieg in Stufen bis über 2000 m
  if (!st.v363) { st.v363 = 1; st.rt = 'any'; if (!['any', 'l500', '500', '1000plus', '1000', '1500plus', '1500', '2000'].includes(st.climb)) st.climb = 'any'; }
  if (!st.rt) st.rt = 'any';
  // 3.66 / 3.90: ruhiger 2-Phasen-Einstieg (zuerst in Ruhe planen, danach Ergebnisse feinjustieren); vergangener Kalendertag springt auf heute/morgen
  if (!st.v366) { st.v366 = 1; st.where = 'wx'; st.region = null; st.snow = null; st.day = null; st.step = 'filter'; save(); }
  if (st.dayIso && st.dayIso < AP.isoDate(new Date())) { st.day = null; st.dayIso = null; save(); }
  const WH = AP.where;
  // 3.68: Startort und Umkreis stehen immer da, das Wetter ordnet, was darin liegt. Ein Gebiet ist nur noch eine Verfeinerung.
  // where folgt daraus: 'near' = alles im Umkreis, 'wx' = Regionen oder die ganze Schweiz.
  // 3.72: entweder Umkreis (by 'km') oder Regionen (by 'reg', auch mehrere in regs). Beides bleibt gemerkt, gelten tut immer nur eines.
  const initBy = () => {
    const home = AP.home();
    if (!Array.isArray(st.regs)) st.regs = st.region && st.region !== 'all' ? [st.region] : [];
    if (!st.by) st.by = st.regs.length || !home ? 'reg' : 'km';
    delete st.region;
  };
  const norm = () => {
    const home = AP.home();
    initBy();
    if (WH.list.length) st.regs = st.regs.filter((id) => WH.get(id));
    if (st.radius == null) st.radius = home ? 50 : 999;
    if (home && st.by === 'reg' && !st.regs.length && st.radius < 999) st.by = 'km';
    st.where = st.by === 'km' && home && st.radius < 999 ? 'near' : 'wx';
    if (!AP.settings.origin) AP.settings.origin = { name: 'Ganze Schweiz', ll: [8.23, 46.78], allCh: true };
  };
  if (!st.v368) { st.v368 = 1; if (st.where !== 'near' && st.region === 'all') st.radius = 999; if (st.where !== 'near' && st.region && st.region !== 'all') st.radius = 999; save(); }
  initBy();
  // Umkreis nur mit echtem Startort
  const ring = () => { const h = AP.home(); return h && st.by === 'km' && st.radius < 999 ? { ll: h.ll, km: st.radius } : null; };
  // Nach einem neuen Umkreis den ganzen Kreis zeigen, soweit er in der Schweiz liegt
  let ringFit = false;
  // Karte auf den Umkreis oder die Regionen richten, zum Beispiel nach dem Drehen des Handys
  X.refit = () => { const g = ring(), rg = !g && reg(); if (g) fitRing(g); else if (rg?.bb) AP.map.fit([[rg.bb[0], rg.bb[1]], [rg.bb[2], rg.bb[3]]], { duration: 480 }); else if (X.fitOverview) X.fitOverview(420); };
  const fitRing = ({ ll, km }) => { const a = km / 111.3, b = a / Math.cos(ll[1] * Math.PI / 180); AP.map.fit([[Math.max(5.96, ll[0] - b), Math.max(45.82, ll[1] - a)], [Math.min(10.49, ll[0] + b), Math.min(47.81, ll[1] + a)]], { maxZoom: 11.6, duration: 480 }); };
  X.ring = ring; X.RADII = RADII;
  // Gebiete, in denen im Umkreis Touren der Saison starten. null = ganze Schweiz
  let riKey = '', riSet = null;
  X.regionsIn = () => {
    const r = ring(); if (!r) return picked().length ? new Set(picked()) : null;
    const w = AP.settings.season === 'winter', k = r.ll + '|' + r.km + w + AP.data.tours.length;
    if (k !== riKey) { riKey = k; riSet = new Set([WH.of(r.ll)].filter(Boolean)); for (const t of AP.data.tours) if (!!t.winter === w && AP.dist(r.ll, t.s) <= r.km * 1000) { const id = WH.ofTour(t); if (id) riSet.add(id); } }
    return riSet;
  };
  // Umkreis oder Startort ausserhalb von Entdecken ändern: gilt danach überall
  X.radius = () => (AP.home() ? st.radius : 999);
  X.setMode = (m) => { st.mode = m; save(); AP.emit('trip'); };
  // Saison wechseln: Tourenarten der anderen Saison passen nicht mehr
  X.setSeason = (v) => { st.seasonPicked = true; if (st.kind !== 'all') st.kind = st.step === 'results' ? 'all' : null; save(); AP.settings.season = v; };
  X.setRadius = (km) => { st.radius = km; st.by = 'km'; norm(); save(); AP.emit('trip'); };
  X.placedHome = () => { if (!picked().length) st.by = AP.home() ? 'km' : 'reg'; st.radius = AP.home() ? (st.radius >= 999 ? 50 : st.radius) : 999; norm(); save(); AP.emit('trip'); };
  // Mit dem jetzigen Plan direkt zu den Touren
  X.showPlan = () => {
    if (st.day == null) setDay(defDay());
    Object.assign(st, { step: 'results', view: 'tours', area: null, areaName: null, seasonPicked: true, km: st.km ?? 'any', kind: st.kind ?? 'all', mode: st.mode ?? 'any' });
    norm(); X._saved = null; ringFit = true; save(); AP.app.go('discover');
  };
  // Zum Formular mit Umkreis und Regionen
  X.openFilter = () => { if (AP.app.view === 'discover' && st.step !== 'filter') return X.toStep('filter'); st.step = 'filter'; X._saved = null; save(); AP.app.go('discover'); };
  const wider = () => { st.radius = (RADII.find(([km]) => km > (st.radius || 0)) || [999])[0]; };
  const pickReg = (id) => { st.by = 'reg'; st.regs = id ? [id] : []; norm(); save(); };
  const toggleReg = (id) => { st.by = 'reg'; st.regs = picked().includes(id) ? picked().filter((x) => x !== id) : [...picked(), id]; norm(); save(); };
  // Gewählte Regionen, solange sie gelten
  const picked = () => (st.by === 'reg' && Array.isArray(st.regs) ? st.regs : []);
  const selSet = () => new Set(picked());
  // Eine Region ist sie selbst, mehrere werden zu einer gemeinsamen (ids = alle darin)
  let mKey = '', mReg = null;
  const reg = () => {
    const L = picked().map((id) => WH.get(id)).filter(Boolean);
    if (L.length < 2) return L[0] || null;
    const k = L.map((r) => r.id).join();
    if (k === mKey) return mReg;
    const bb = [Math.min(...L.map((r) => r.bb[0])), Math.min(...L.map((r) => r.bb[1])), Math.max(...L.map((r) => r.bb[2])), Math.max(...L.map((r) => r.bb[3]))];
    mKey = k;
    return (mReg = { id: k, ids: new Set(L.map((r) => r.id)), n: L.length === 2 ? `${L[0].n} und ${L[1].n}` : `${L.length} Regionen`, s: '', bb, c: [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2] });
  };
  const inReg = (r, id) => (r.ids ? r.ids.has(id) : r.id === id);
  const regKm = (id) => Math.min(...picked().map((x) => WH.km(x, id)));
  X.regs = () => picked().map((id) => WH.get(id)).filter(Boolean);
  // So heisst die Wahl in einem Satz
  X.areaTxt = () => (ring() ? `im Umkreis von ${st.radius} km` : picked().length > 1 ? 'in deinen Regionen' : '');
  X.region = reg;
  // Liegt die Tour im gewählten Gebiet oder im Umkreis?
  const inHere = (o, t) => { const r = reg(); return r ? inReg(r, WH.ofTour(t)) : st.where === 'wx' || inKm(o, t.s); };
  // Im Gebiet zählt das Gebiet, sonst der Umkreis
  const RAD = () => (st.where === 'wx' ? 999 : st.radius);
  // Mitte für Orte, Hütten, Webcams und Schnee: das Gebiet oder der gewählte Ort
  const hub = (o) => { const r = reg(); return r ? { name: r.n, ll: r.c, allCh: true, reg: r } : st.where === 'wx' ? { name: 'Ganze Schweiz', ll: [8.23, 46.78], allCh: true } : o; };
  // Mit Schneeschuhen und Tourenski ist «mit Schnee zuerst» der sinnvolle Anfang, sonst egal
  const snowPref = () => { const v = st.snow === 'much' ? 'some' : st.snow; return v || (['snowshoe', 'skitour'].includes(st.kind) ? 'some' : 'any'); };
  // Schneeschuhe und Tourenski brauchen Schnee, auch wenn man bei «Alle» nichts dazu gewählt hat
  const prefOf = (t) => { const v = st.snow === 'much' ? 'some' : st.snow; return v || (['snowshoe', 'skitour'].includes(t.kind) ? 'some' : snowPref()); };
  // ---------- Tagesurteil pro Tour (js/check.js): gleiche Daten und gleiche Regeln wie auf der Tour-Seite ----------
  const J = AP.judge, CK = AP.check;
  // Anreise in Minuten, so genau wie bekannt: echte Verbindung und Strasse, sonst geschätzt. Dasselbe wie im Feld «Anreise». Ohne Startort eine Stunde.
  const ride = (r, w = reach(r)) => { const o = AP.home(); if (!o) return 60; const m = Math.min(w.car ?? 1e9, w.oev ?? 1e9); return m < 1e9 ? m : X.mode() === 'auto' ? carAll(o, r.t) : oevAll(o, r.t); };
  X.rideMin = (t) => ride({ t });
  // Fussweg vom Ziel zurück, passend zum schnelleren Verkehrsmittel
  X.backMin = (t) => AP.data.out(t, !!AP.home() && (X.mode() === 'auto' || reach({ t }).byCar));
  // Mit dem Auto bis zum Start (samt Fussweg ab dem Ende der Strasse), falls das in Frage kommt, sonst null
  X.carMin = (t) => { const o = AP.home(); return o && X.mode() !== 'oev' && X.carOk(t) && backToCar(t) ? carAll(o, t) : null; };
  const highClimb = () => ['1000plus', '1000', '1500plus', '1500', '2000'].includes(st.climb);
  function rate(r) {
    const t = r.t, iso = AP.isoDate(X.date()), p = CK.parts(t, iso), way = reach(r);
    r.v = J.sum(p); r.vo = CK.guess(t, iso, p); r.wx = p.wx?.v || null; r.est = ride(r, way);
    // Ohne Netz ordnet das letzte bekannte Urteil die Liste
    const old = CK.kept(t, iso, r.v); if (old) r.vo = { ...r.vo, l: old.l };
    r.score = baseScore(r) + (st.sort === 'travel' ? 0 : J.malus(r.vo) + (AP.dayplan.lvl() < 3 && !['sport', 'alpin', 'big'].includes(st.kind) && !highClimb() ? Math.max(0, AP.data.techLevel(t) - 1) * 40 : 0)
      // Ohne Angabe des Könnens steht nichts Schwieriges oder Ungesichertes weit oben, ausser man hat genau diese Art gewählt
      + (!AP.dayplan.lvl() && st.kind !== t.kind && !['sport', 'alpin', 'big'].includes(st.kind) && !highClimb() && J.over(t, AP.dayplan.need(t), 0) ? 400 : 0)
      // Familie: die kürzeren und leichteren Wege zuerst
      + (st.kind === 'family' ? Math.max(0, t.lkm - 6) * 10 : 0)
      // Mit ÖV: ein langer Weg vom Ziel bis zur Haltestelle gehört nicht zuoberst
      + (!way.byCar && !AP.data.atStart(t) && AP.data.out(t, false) >= 20 ? 60 : 0)
      // Genug Schnee zuerst: Touren mit wenig/keinem Schnee deutlich nach hinten schieben
      + (t.winter && prefOf(t) === 'some' && r.snw ? ((r.snw.max ?? 99) < 10 ? 420 : (r.snw.max ?? 99) < 20 ? 220 : 0) : 0));
    return r;
  }
  // Eine Zeile der Liste: Tour, geschätzte Anreise, Schnee, Urteil und Punkte. far = ausserhalb des gewählten Gebiets
  X.row = (t, far = false) => rate({ t, far, reg: WH.ofTour(t), snw: t.winter && AP.snowcover?.grid ? AP.snow.tour(t) : null, bonus: attract(t) });
  // Passt an diesem Tag eher nicht, oder es fährt nichts hin. Steht nie zwischen den Vorschlägen, nur auf Wunsch ganz am Schluss.
  const isBad = (r) => r.vo?.l === 'r';
  const SNOW = [['any', 'Egal'], ['some', 'Genug Schnee zuerst']];
  const defDay = () => (new Date().getHours() < (AP.settings.season === 'winter' ? 11 : 13) ? 0 : 1);
  let results = [], renderToken = 0;

  const DUR = [['any', 'Alle'], ['short', 'bis 3 h'], ['half', '3–5 h'], ['day', '5–7 h'], ['long', 'über 7 h']];
  const KM_FLT = [['any', 'Alle'], ['s', 'bis 6 km'], ['m', '6–12 km'], ['l', '12–18 km'], ['xl', 'über 18 km']];
  const kmOk = (t) => {
    const k = t.km || 0;
    return ({ any: true, s: k <= 6.5, '0-6': k <= 6.5, m: k > 6 && k <= 12.5, '6-12': k > 6 && k <= 12.5, l: k > 12 && k <= 18.5, '12-18': k > 12 && k <= 18.5, xl: k > 18, '18+': k > 18 }[st.km || 'any'] ?? true);
  };
  const CLIMB = [['any', 'Alle'], ['l500', 'bis 500 m'], ['500', "500–1'000 m"], ['1000plus', "1'000+ m"], ['1500plus', "1'500+ m"], ['2000', "2'000+ m"]];
  const climbOk = (t) => { const u = t.up || 0; return ({ any: true, l500: u <= 520, 500: u > 480 && u <= 1020, '1000plus': u >= 980, 1000: u > 980 && u <= 1520, '1500plus': u >= 1480, 1500: u > 1480 && u <= 2020, 2000: u >= 1980 }[st.climb] ?? true); };
  const RT = [['any', 'Alle'], ['loop', 'Rundtour'], ['ab', 'Streckentour'], ['retour', 'Hin & zurück']];
  const rtOk = (t) => ({ any: true, loop: !!t.loop, retour: !t.loop && (!!t.back || !!t.retour), ab: !t.loop && !t.back && !t.retour }[st.rt] ?? true);
  const sacNum = (t) => {
    const m = String(t.sacScale || t.tech || '').match(/(\d)/);
    return m ? +m[1] : Math.max(1, Math.min(6, AP.data.techLevel(t) || 2));
  };
  const sacOk = (t) => {
    const s = st.sac || 'any';
    if (s === 'any') return true;
    const n = sacNum(t);
    if (s === 'T12') return n <= 2;
    if (s === 'T46') return n >= 4;
    if (s === 'T56') return n >= 5;
    const m = s.match(/(\d)/);
    return m ? n === +m[1] : true;
  };
  const trHas = (t, code) => {
    const tr = t.tr || '', ts = t.trans || [];
    if (code === 'oev') return X.oevOk(t);
    if (code === 'boat') return tr.includes('b') || ts.includes('boat');
    if (code === 'cable') return tr.includes('c') || ts.includes('cable') || !!AP.data.lift(t) || !!AP.data.lift(t, true);
    if (code === 'nolift') return !(tr.includes('c') || ts.includes('cable') || !!AP.data.lift(t) || !!AP.data.lift(t, true));
    if (code === 'train') return tr.includes('t') || ts.includes('train');
    if (code === 'bus') return tr.includes('u') || ts.includes('bus');
    return true;
  };
  const trOk = (t) => !Array.isArray(st.tr) || !st.tr.length || st.tr.every((k) => trHas(t, k));
  const charHas = (t, c) => {
    const tg = t.tg || '', txt = (t.name || '') + ' ' + (t.fromTo || '');
    if (c === 'pano') return /[ga]/.test(tg) || /panorama|aussicht|gipfel|grat|horn|spitz|stock|flue|kulm|piz\b|monte\b|dent\b/i.test(txt);
    if (c === 'water') return /s/.test(tg) || /see|lac|lago|lai\b|wasserfall|schlucht|fluss|ufer|bach|rhein|aare|doubs|verzasca|giessbach/i.test(txt);
    if (c === 'hut') return /h/.test(tg) || /hütte|cabane|capanna|chamanna|berghaus|bergrestaurant|alp\b|beiz/i.test(txt);
    return true;
  };
  const charOk = (t) => !Array.isArray(st.chars) || !st.chars.length || st.chars.every((c) => charHas(t, c));
  const MAX_RIDE = [['any', 'Egal'], ['30', 'bis 30 min'], ['45', 'bis 45 min'], ['60', 'bis 1 h'], ['90', 'bis 1.5 h'], ['120', 'bis 2 h'], ['180', 'bis 3 h'], ['300', 'bis 5 h']];
  const RIDE_RAD = { 30: 30, 45: 50, 60: 50, 90: 80, 120: 150, 180: 200, 300: 999 };
  const BUDGET = [['any', 'Egal'], ['cheap', '≤ CHF 20'], ['mid', '≤ CHF 40'], ['high', '≤ CHF 75'], ['max', '≤ CHF 120'], ['xl', '≤ CHF 200'], ['ga', 'Mit GA gratis']];
  const MODE_FLT = [['any', 'ÖV & Auto'], ['oev', 'Nur ÖV'], ['auto', 'Nur Auto']];
  const estCostChf = (t) => {
    const o = AP.home();
    const hasLift = !!(AP.data.lift(t) || AP.data.lift(t, true) || trHas(t, 'cable'));
    const km = o && t.s ? AP.dist(o.ll, t.s) / 1000 : 20;
    const abo = AP.cost?.abo?.() || 'halb';
    const liftChf = hasLift ? (abo === 'ga' ? 16 : abo === 'halb' ? 22 : 40) : 0;
    if (X.mode() === 'auto') return Math.round(km * 1.2 * 0.22 * 2) + liftChf;
    if (abo === 'ga') return liftChf;
    return Math.round(km * (abo === 'halb' ? 0.30 : 0.60)) + liftChf;
  };
  const rideOk = (t) => {
    const lim = +(st.maxRide || 0);
    if (!lim) return true;
    const o = AP.home();
    if (!o) return true;
    const m = X.rideMin(t);
    return m != null && m <= lim;
  };
  const budgetOk = (t) => {
    const hasLift = !!(AP.data.lift(t) || AP.data.lift(t, true) || trHas(t, 'cable'));
    if (st.maxChf !== '' && st.maxChf != null && Number.isFinite(+st.maxChf)) {
      const cap = +st.maxChf;
      if (cap <= 0) { if (!X.oevOk(t) || hasLift) return false; }
      else if (estCostChf(t) > Math.round(cap * 1.15)) return false;
    }
    const b = st.budget || 'any';
    if (b === 'any') return true;
    if (b === 'ga') return X.oevOk(t) && !hasLift;
    if (b === 'cheap') return estCostChf(t) <= 24 && !hasLift;
    if (b === 'mid') return estCostChf(t) <= 46;
    if (b === 'high') return estCostChf(t) <= 85;
    if (b === 'max') return estCostChf(t) <= 135;
    if (b === 'xl') return estCostChf(t) <= 220;
    return true;
  };
  const syncRadiusFromRide = (lim) => {
    if (!AP.home() || !lim || !Number.isFinite(+lim)) return;
    const m = +lim;
    st.radius = RIDE_RAD[m] || (m <= 35 ? 30 : m <= 65 ? 50 : m <= 95 ? 80 : m <= 130 ? 100 : 150);
    st.by = 'km';
    st.regs = [];
    norm();
    ringFit = true;
  };
  X.rtOk = rtOk; X.climbOk = climbOk; X.sacNum = sacNum; X.sacOk = sacOk; X.trHas = trHas; X.trOk = trOk; X.charHas = charHas; X.charOk = charOk; X.rideOk = rideOk; X.budgetOk = budgetOk; X.estCostChf = estCostChf;
  X.activeFilterCount = () => {
    const winter = AP.settings.season === 'winter';
    return (Array.isArray(st.tr) ? st.tr.length : 0)
      + (Array.isArray(st.chars) ? st.chars.length : 0)
      + (st.sac && st.sac !== 'any' ? 1 : 0)
      + (st.dur && st.dur !== 'any' ? 1 : 0)
      + (st.tot && st.tot !== 'any' ? 1 : 0)
      + (st.climb && st.climb !== 'any' ? 1 : 0)
      + (st.rt && st.rt !== 'any' ? 1 : 0)
      + (st.kind && st.kind !== 'all' ? 1 : 0)
      + (st.km && st.km !== 'any' ? 1 : 0)
      + (st.mode && st.mode !== 'any' ? 1 : 0)
      + (st.maxRide && st.maxRide !== 'any' ? 1 : 0)
      + (st.budget && st.budget !== 'any' ? 1 : 0)
      + (st.maxChf !== '' && st.maxChf != null ? 1 : 0)
      + (winter && st.snow && st.snow !== 'any' ? 1 : 0);
  };
  X.hasAnyFilter = () => X.activeFilterCount() > 0 || (Array.isArray(st.regs) && st.regs.length > 0) || (!!AP.home() && st.radius < 999) || !!st.area;
  X.resetFilters = () => {
    Object.assign(st, { tr: [], sac: 'any', chars: [], km: 'any', climb: 'any', dur: 'any', tot: 'any', rt: 'any', round: false, kind: 'all', mode: 'any', maxRide: 'any', budget: 'any', maxChf: '', snow: null });
    X._saved = null;
    save();
  };
  X.resetAll = () => {
    Object.assign(st, { tr: [], sac: 'any', chars: [], km: 'any', climb: 'any', dur: 'any', tot: 'any', rt: 'any', round: false, kind: 'all', mode: 'any', maxRide: 'any', budget: 'any', maxChf: '', snow: null, regs: [], radius: 999, area: null, areaName: null, by: 'km' });
    X._saved = null;
    save();
  };
  const TEMPO = [[0.8, 'Zügig'], [1, 'Normal'], [1.25, 'Gemütlich']];
  // Zeitbudget von Tür zu Tür: Hinfahrt, Tour mit Pausen, Rückfahrt – oder 2 bis 3+ Tage für Hüttentouren & Mehrtagestouren
  const TOT = [['any', 'Egal'], ['240', 'bis 4 h'], ['360', 'bis 6 h'], ['480', 'bis 8 h'], ['600', 'bis 10 h'], ['720', 'bis 12 h'], ['2d', '2 Tage (Hütte)'], ['3d', '3+ Tage (Mehrtages)']];
  X.whole = (t) => (AP.home() ? 2 * X.rideMin(t) + AP.dayplan.walk(t) : null);
  const totOk = (t) => {
    if (!st.tot || st.tot === 'any') return true;
    if (st.tot === '2d') return !!(t.l === 'ht' || t.z?.h || t.z?.eh || (t.days || 0) >= 2 || AP.data.time(t) >= 340 || (t.km || 0) >= 17 || (t.up || 0) >= 1050);
    if (st.tot === '3d') return !!(t.scope === 'National' || (t.days || 0) >= 3 || AP.data.time(t) >= 460 || (t.km || 0) >= 23 || (t.up || 0) >= 1350);
    const w = X.whole(t);
    return w == null || w <= +st.tot;
  };
  const totTxt = () => (st.tot && st.tot !== 'any' ? TOT.find((x) => x[0] === st.tot)?.[1] + (/d$/.test(st.tot) ? '' : ' insgesamt') : '');
  // Ein langer Fussweg bis zum Start oder zurück zählt zur Gehzeit
  const legsBy = (t, car) => { const m = AP.data.inn(t, car) + AP.data.out(t, car); return m >= AP.data.LONG ? m : 0; };
  // «Beides»: Fällt der Fussweg mit dem Auto weg, zählt er nicht
  const legs = (t) => { const m = X.mode(), oev = m === 'auto' ? 1e9 : legsBy(t, false); return m === 'oev' || !oev || (m !== 'auto' && !(X.carOk(t) && backToCar(t))) ? oev : Math.min(oev, legsBy(t, true)); };
  const durOk = (t) => (st.dur === 'any' || durIs(AP.data.time(t) + legs(t))) && totOk(t);
  const durIs = (m) => ({ any: true, short: m <= 180, half: m > 180 && m <= 300, day: m > 300 && m <= 420, long: m > 420 }[st.dur]);
  // Wie lohnend ist eine Tour? Berge und Aussicht zählen mehr als Stadtwege.
  function attract(t) {
    let b = Math.max(0, Math.min(70, ((t.max || 500) - 550) / 18));
    if (t.scope === 'National') b += 16; else if (t.scope === 'Regional') b += 12; else if (t.scope === 'Lokal') b += 8;
    if (t.l === 'kl') b += 45 - Math.min(20, (t.pop || 0) / 5);
    else if (t.l === 'gw') b += 22;
    if (t.l === 'gp') b += 30; else if (t.l === 'ht') b += 18;
    if (/g/.test(t.tg || '')) b += 10;
    if (t.winter) b = Math.max(0, Math.min(50, ((t.max || 900) - 900) / 15)) + 10;
    // Eine schönere Tour darf etwa eine Stunde weiter weg sein, mehr nicht
    return Math.min(60, b);
  }
  /* Was die Fahrt kostet (Minuten, kleiner ist besser): die Hinfahrt, dazu alles, was man länger fährt, als man unterwegs ist,
     und jede Stunde über einem Zehn-Stunden-Tag. Zweimal zwei Stunden Fahrt für eine Stunde zu Fuss lohnen sich nicht, für einen Tag in den Bergen schon. */
  X.rideCost = (est, walk) => est * 0.9 + Math.max(0, 2 * est - walk) * 0.5 + Math.max(0, 2 * est + walk * 1.2 - 600) * 0.5;
  function baseScore(r) {
    // Start ausserhalb der Schweizer Gebiete (Aostatal, Savoyen, Vorarlberg): bleibt drin, steht aber nicht zuoberst
    const abroad = r.reg ? 0 : 150;
    if (st.sort === 'travel') return r.est + abroad;
    const car = X.mode() === 'auto' && !r.t.loop && !r.t.back && !r.t.retour ? 60 : 0;
    const sp = prefOf(r.t), s = sp === 'much' && r.snw ? AP.snow.state(r.t, r.snw, sp).cls : '';
    // «Wo es schön wird» in der ganzen Schweiz: die Touren aus den sonnigen Gebieten zuerst
    const w = (st.where === 'near' || !reg() || reg().ids) && r.reg ? WH.day(r.reg, AP.isoDate(X.date())) : null;
    // Start bei einer Bergstation oder in einem autofreien Ort: die Bahn dorthin kostet zusätzlich Zeit und Geld
    const lift = accOf(r.t) === 'n' ? 35 : 0;
    return (AP.home() ? X.rideCost(r.est, AP.data.time(r.t)) : r.est) - r.bonus + abroad + car + lift + (w ? (100 - w.score) * (st.where === 'near' ? 1 : 1.6) : 0) + (s === 'low' ? 120 : s === 'part' ? 25 : 0);
  }
  // Sonnenaufgang und -untergang gerechnet (dayplan.js)
  X.sunsetHour = (d) => AP.dayplan.setHour(d);
  X.date = () => { syncDay(); return dayPlus(st.day || 0); };
  // Anreise: ÖV-Schätzung, Auto-Schätzung (Strasse ca. 1.3x Luftlinie, Schnitt ~60 km/h), egal = das Schnellere
  const kmTo = (o, t) => AP.dist(o.ll, t.s) / 1000;
  // die ersten 45 km brauchen mit Umsteigen und Bus viel länger als der Schnellzug danach
  // Ist die Strasse bekannt, zählt sie zur Hälfte mit: Die Luftlinie täuscht, wo Berge dazwischen liegen
  const estOev = (o, t) => { const air = AP.dist(o.ll, t.ss?.ll || t.s) / 1000, km = AP.cost?.road(o.ll, AP.data.door(t))?.km, k = km ? Math.max(air, (air + km / 1.3) / 2) : air; return Math.round(20 + 1.7 * Math.min(k, 45) + 0.8 * Math.max(0, k - 45)); };
  const estCar = (o, t) => AP.cost?.road(o.ll, AP.data.door(t))?.min ?? Math.round(8 + (AP.dist(o.ll, AP.data.door(t)) / 1000) * 1.3);
  // Bis zum Start der Tour, mit dem Fussweg ab Haltestelle oder Strassenende
  const oevAll = (o, t) => estOev(o, t) + AP.data.inn(t, false), carAll = (o, t) => estCar(o, t) + AP.data.inn(t, true);
  X.mode = () => st.mode || 'any';
  // 3.52: Anreise als echter Filter. data/access.json sagt pro Tourstart (aus den Haltestellen rundherum):
  // n = nicht mit dem Auto (Bergstation, Zahnradbahn, autofreier Ort), o = keine Haltestelle in der Nähe.
  let ACC = null;
  const accReady = fetch('data/access.json').then((r) => r.json()).then((j) => (ACC = j)).catch(() => (ACC = {}));
  X.accReady = accReady;
  const LIFTST = /bergstation|seilb|luftseil|gondel|sessel|télésiège|télécabine|téléphérique|\bkulm\b|gornergrat|jungfraujoch|trockener steg|schynige platte|eigergletscher|kleine scheidegg/i;
  const accOf = (t) => (t.z?.q && t.z.c ? '' : t.z?.n ? 'n' : ACC && t.s ? ACC[`${Math.floor(t.s[1] * 1000 + 0.5) / 1000},${Math.floor(t.s[0] * 1000 + 0.5) / 1000}`] : '') || '';
  X.carOk = (t) => {
    const a = accOf(t);
    if (a === 'n' || a === 'b' || (t.nc && !(t.z?.q && t.z.c))) return false;
    // Passstrasse mit Wintersperre, am Start oder ohne Umweg unterwegs
    if (AP.cost.shutOn(t, AP.isoDate(X.date()))) return false;
    const o = AP.home(), rd = o && t.s ? AP.cost.road(o.ll, AP.data.door(t)) : null; if (rd && rd.min == null) return false;
    if (!ACC && t.ss?.name && LIFTST.test(t.ss.name)) return false;
    return true;
  };
  // Mit ÖV: höchstens anderthalb Stunden zu Fuss ab der Haltestelle
  X.oevOk = (t) => { const a = accOf(t); return a !== 'b' && AP.data.inn(t, false) <= 90 && (a !== 'o' || t.z?.w != null); };
  // Auto: Start mit dem Auto erreichbar UND Ziel wieder beim Start (zurück zum Auto, keine ÖV-Rückfahrt)
  const backToCar = (t) => AP.data.atStart(t);
  const modeOk = (t) => (X.mode() === 'auto' ? X.carOk(t) && backToCar(t) && AP.data.inn(t, true) <= 90 : X.mode() === 'oev' ? X.oevOk(t) : true);
  X.modeOk = modeOk;
  // 3.64 / 3.81: ein einziger Treffer-Filter für Formular, Schnellfilter, Reiter-Zahl und Liste (inkl. eigenen gezeichneten Routen)
  const isTour = (t) => (t.own && ((t.coords?.length || 0) > 1 || (t.g?.length || 0) > 1)) || (t.min || AP.data.time(t) || 0) >= 45;
  const wanted = (t) => isTour(t) && kindOk(t) && modeOk(t) && durOk(t) && kmOk(t) && sacOk(t) && trOk(t) && charOk(t) && rideOk(t) && budgetOk(t);
  const allTours = () => {
    const own = (AP.data.own?.() || []).filter((t) => t && t.s && (!t.winter || t.winter === (AP.settings.season === 'winter')));
    if (!own.length) return AP.data.tours;
    const seen = new Set(own.map((t) => t.key));
    return own.concat(AP.data.tours.filter((t) => !seen.has(t.key)));
  };
  // Reihenfolge der Liste: gleiche Gipfel nicht gehäuft, bei «Alle» bunt gemischt; ausserhalb des Umkreises, schlechtes Wetter und «zu spät» jeweils nach hinten
  function arrange(list) {
    if (st.sort === 'travel') return list.slice().sort((a, b) => isBad(a) - isBad(b) || a.score - b.score);
    // Erst was passt, dann Unbekanntes, dann mit Vorsicht, zuletzt was eher nicht geht
    return J.split(list).flatMap(mix);
  }
  X.arrange = arrange; X.rate = rate;
  /* Abwechslung oben in der Liste: Wer dem Vorherigen gleicht (Art, Ort, Berg), zahlt Punkte. So rückt nichts Schlechtes nach vorn, nur weil es anders ist.
     list ist nach Punkten geordnet. */
  function mix(list) {
    const winter = AP.settings.season === 'winter', src = list.slice(0, 220), out = [], tops = new Map();
    const shape = (t) => (t.loop && !t.back ? 'rund' : t.back ? 'back' : 'ab');
    const sort = (t) => (winter ? t.kind : t.l === 'kl' || t.l === 'gw' ? t.l : (t.tech === 'T4' || t.tech === 'T5' || t.tech === 'T6') ? 'alpin' : (t.max || 0) >= 2100 ? 'hoch' : (t.tg || '').includes('h') ? 'huette' : t.effort <= 1 ? 'leicht' : 'mittel');
    const name = (t) => String(t.name || '').split(/ \(| ab /)[0], topOf = (t) => t.top?.join(',') || '';
    while (src.length && out.length < 80) {
      const last = out.slice(-3).map((r) => r.t); let best = 0, low = Infinity;
      for (let i = 0; i < src.length && src[i].score < low; i++) {
        const t = src[i].t; let s = src[i].score + (tops.get(topOf(t)) > 1 ? 80 : 0);
        const sh = shape(t), cat = sort(t);
        if (st.rt === 'any' && sh === 'back' && !winter) s += 14;
        for (const q of last) s += (winter ? (sort(q) === cat ? 12 : 0) + (shape(q) === sh ? (sh === 'back' ? 12 : 5) : 0) : (shape(q) === sh ? (sh === 'back' ? 26 : 16) : 0) + (sort(q) === cat ? 12 : 0)) + (q.s && t.s && AP.dist(q.s, t.s) < 3000 ? 45 : 0) + (name(q) === name(t) ? 60 : 0);
        if (s < low) { low = s; best = i; }
      }
      const [r] = src.splice(best, 1), k = topOf(r.t); if (k) tops.set(k, (tops.get(k) || 0) + 1);
      out.push(r);
    }
    return out.concat(src, list.slice(220));
  }
  X.estCar = estCar; X.estOev = estOev; X.oevAll = oevAll; X.kmTo = kmTo;

  function days() {
    const out = [];
    const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    for (let i = 0; i < 10; i++) {
      const d = new Date(); d.setDate(d.getDate() + i);
      out.push({ i, top: i === 0 ? 'Heute' : i === 1 ? 'Morgen' : WD[d.getDay()], num: d.getDate(), date: d.toLocaleDateString('de-CH', { day: 'numeric', month: 'short' }) });
    }
    return out;
  }
  const SPECIAL_RX = /schlucht|tobel|klamm|gletscher|hängebrücke|wasserfall|grat|furgga|joch|karst|moor|felsen|panorama|rundblick/i;
  function kinds() {
    return AP.settings.season === 'winter'
      ? [['all', 'Alle', 'route'], ['winterhike', 'Winterwandern', 'walk'], ['snowshoe', 'Schneeschuh', 'snowshoe'], ['snowfree', 'Schneefrei wandern', 'sun'], ['skitour', 'Skitouren', 'peak'], ['family', 'Familie', 'heart'], ['sport', 'Sehr sportlich', 'up'], ['speziell', 'Aussicht & Grate', 'sun'], ['big', 'Grosse Touren', 'backpack'], ['ski', 'Skigebiete', 'ski'], ['sights', 'Ausflüge', 'star']]
      : [['all', 'Alle', 'walk'], ['family', 'Familie', 'heart'], ['pop', 'Beliebt', 'fire'], ['see', 'See', 'drop'], ['huette', 'Hütte, Einkehr', 'hut'], ['gipfel', 'Gipfel', 'flag'], ['aussicht', 'Aussicht', 'sun'], ['hoehe', 'Höhenweg', 'route'], ['big', 'Grosse Touren', 'backpack'], ['sport', 'Sehr sportlich', 'up'], ['alpin', 'Alpin T4+', 'peak'], ['geo', 'Speziell & Natur', 'globe'], ['official', 'Wanderland', 'map'], ['sights', 'Ausflüge', 'star']];
  }
  X.kinds = kinds;
  const kindOk = (t) => {
    const winter = AP.settings.season === 'winter';
    // 3.91: Im Winter direkt schneefreie Wanderwege im Tal/Tessin/Jura finden – ohne auf Sommer umschalten zu müssen!
    if (winter && st.kind === 'snowfree') {
      if (t.winter) return false;
      if (!rtOk(t) || !climbOk(t)) return false;
      if ((t.max || 0) > 1350) return false;
      if (AP.snowcover?.grid) { const s = AP.snow.tour(t); if (s && s.max >= 8) return false; }
      return true;
    }
    if (winter !== t.winter) return false;
    if (!rtOk(t)) return false;
    if (!climbOk(t)) return false;
    if (st.kind === 'big') return AP.data.time(t) >= (winter ? 190 : 210) || (t.km || 0) >= 13.5 || (t.up || 0) >= 750 || (t.max || 0) >= 2000;
    // Familie im Winter: kurze, leichte, signalisierte Wege
    if (winter && st.kind === 'family') return !J.off(t) && !legs(t) && t.effort <= 1 && (t.min || 0) <= 180 && (t.up || 0) <= 300 && AP.data.techLevel(t) <= 1 && AP.dayplan.need(t) === 1;
    if (winter && st.kind === 'sport') return (t.up || 0) >= 950 || AP.data.time(t) >= 260 || /^(WT[3-6]|WS|ZS|S\b|AS)/.test(t.tech || '');
    if (winter && st.kind === 'speziell') return ((t.max || 0) >= 1750 && (!!t.loop || SPECIAL_RX.test(t.name + ' ' + (t.fromTo || '')))) || SPECIAL_RX.test(t.name);
    if (winter) return st.kind === 'all' ? true : st.kind === t.kind;
    if (st.kind === 'geo') return t.l === 'gw' || SPECIAL_RX.test(t.name + ' ' + (t.fromTo || ''));
    if (st.kind === 'rund') return !!t.loop;
    if (st.kind === 'pop') return t.l === 'kl' || (t.l === 'w' && (t.scope === 'National' || t.scope === 'Regional' || ((t.tg || '').includes('a') && !!t.loop)));
    if (st.kind === 'official') return t.l === 'w';
    if (st.kind === 'family') return (t.effort <= 1 || (t.min || 0) <= 180) && (t.max || 0) < 2100 && (t.up || 0) <= 500 && !/^(T[2-6]|WT[2-6])/.test(t.tech || '') && AP.data.techLevel(t) <= 1;
    const tg = t.tg || '';
    if (st.kind === 'gipfel') return tg.includes('g');
    if (st.kind === 'aussicht') return tg.includes('a');
    if (st.kind === 'hoehe') return tg.includes('w');
    if (st.kind === 'see') return tg.includes('s');
    if (st.kind === 'huette') return tg.includes('h');
    if (st.kind === 'sport') return (t.up || 0) >= 1150 || ((t.up || 0) >= 850 && (t.km || 0) >= 15) || AP.data.time(t) >= 390 || /^T[4-6]/.test(t.tech || '');
    if (st.kind === 'alpin') return /^T[4-6]/.test(t.tech || '') || ((t.max || 0) >= 2500 && (t.up || 0) >= 1100);
    return true;
  };

  // Eine Zeile Schnee pro Tour: am Start und oben, geschätzt, darum als Spanne
  function snowTxt(r) {
    if (!r.t.winter || !r.snw) return '';
    const s = r.snw, x = (v) => v.replace('ca. ', '').replace('kein Schnee', 'keiner');
    return `Schnee ${x(s.startT)}${s.topT === s.startT ? '' : `, oben ${x(s.topT)}`}`;
  }

  // Auto: keine Haltestellen als Start/Ziel nennen, nur den Ort
  // 3.73: Hinkommen auf einen Blick: Routenart, ÖV, Auto, Bähnli und Kosten
  const wRow = (ic, a, b, cls = '') => `<div class="tw-r ${cls}">${AP.ic(ic, 17)}<span>${a || `<i>${b}</i>`}${a && b ? `<small>${b}</small>` : ''}</span></div>`;
  // Schnellster Weg zum Start: Minuten mit Auto und ÖV, und was davon im Feld «Anreise» steht
  const reach = (r) => {
    const t = r.t, o = AP.home(), mode = X.mode(), Z = AP.data, cw = Z.inn(t, true), ow = Z.inn(t, false), car = o ? X.carMin(t) : null;
    const oev = !o || mode === 'auto' || r.noDay || !X.oevOk(t) ? null : (r.conn ? r.conn.min : estOev(o, t)) + ow, byCar = car != null && (oev == null || car < oev);
    return { car, oev, road: car != null ? AP.cost.road(o.ll, Z.door(t)) : null, byCar, foot: byCar ? cw : ow };
  };
  // Was schon im Feld «Anreise» steht (Dauer, Umsteigen), wiederholen die Zeilen darunter nicht
  function ovHtml(r, i) {
    const t = r.t, c = r.conn, mode = X.mode(), o = AP.home(), C = AP.cost, abo = C.abo(), solo = mode === 'oev' || mode === 'auto', { byCar } = reach(r);
    // Je eine Zeile für ÖV, Auto und Bergbahn
    const rows = [];
    const road = o && t.s ? C.road(o.ll, AP.data.door(t)) : null, nocar = accOf(t) === 'n', shut = C.shutOn(t, AP.isoDate(X.date())), far = AP.data.inn(t, mode === 'auto' || (byCar && mode === 'any'));
    if (o && mode !== 'auto') {
      const s = r.sum && r.sumAbo === abo ? r.sum : c ? (r.sumAbo = abo, r.sum = C.sum(c, null, r.connDate, !AP.tour.endsAtStart(t))) : null;
      if (c) {
        // War die Tour schon offen, kennt die App auch die Rückfahrt: gleicher Preis wie auf der Tour-Seite
        const both = t.paid?.date === r.connDate && t.paid.abo === abo, one = s?.one && !both, paid = both ? t.paid.chf : s?.total;
        const k = s && (abo === 'ga' && !s.items.length ? 'mit GA inbegriffen' : `${one ? 'Hinfahrt ' : ''}ca. <b class="num">${C.chf(Math.round(paid))}</b>${one ? '' : ' retour'}${abo === 'halb' ? ' (Halbtax)' : abo === 'ga' ? ' (GA)' : ''}`);
        const kk = `${k || ''}${AP.data.lift(t) || AP.data.lift(t, true) ? ', ohne Bergbahn' : s && !s.sure ? s.open.length ? ', ohne Bergbahn' : ', ohne Schiff' : ''}`, dep = AP.fmtTime(c.dep);
        rows.push(solo ? wRow('train', `Abfahrt <b class="num">${dep}</b>`, kk) : wRow('train', `ÖV <b class="num">${AP.fmtMin(c.min)}</b>`, [`ab ${dep}`, byCar ? (c.transfers ? `${c.transfers}× umsteigen` : 'direkt') : '', kk].filter(Boolean).join(', ')));
        C.lifts(c).slice(0, 2).forEach((l, n) => {
          const it = s?.items.find((x) => x.l.to === l.to), h = r.hrs?.[n], nm = AP.esc(C.nice(l.to));
          const p = it ? `${C.chf(it.v)} ${it.ret ? 'retour' : 'einfach'}${it.p?.noH || it.noH ? ', Halbtax bei der Bahn prüfen' : ''}` : 'Preis bei der Bahn prüfen';
          rows.push(wRow('cable', `Mit ${C.kindTxt(l.parts[0])} <b>${nm}</b>`, `${h ? (h.n ? (h.last ? `letzte Talfahrt <b class="num">${AP.fmtTime(h.last)}</b> · ` : '') : 'Talfahrt an diesem Tag nicht im Fahrplan · ') : ''}${p}`, 'lift full'));
        });
      } else if (r.noDay) rows.push(wRow('train', 'An diesem Tag kein ÖV', r.noDay === true ? 'im Fahrplan steht keine Verbindung' : `erst wieder ${AP.transit.whenTxt(r.noDay)}`, 'warn'));
      else if (!X.oevOk(t)) rows.push(wRow('train', 'Keine Haltestelle in der Nähe', t.ss?.name ? `nächste: ${AP.esc(t.ss.name)}` : ''));
      else rows.push(wRow('train', solo ? '' : `ÖV <b class="num">ca. ${AP.fmtMin(estOev(o, t))}</b>`, r.connErr ? 'geschätzt, Fahrplan nicht erreichbar' : 'Fahrplan wird geladen …', r.connErr ? '' : 'loading'));
    }
    if (o && mode !== 'oev') {
      const l0 = c && C.lifts(c)[0], base = l0?.fromLl ? C.road(o.ll, l0.fromLl) : null, cf = nocar && AP.tour.carFree?.(t.s);
      const km = (x) => (solo && x === road ? '' : `Auto <b class="num">${AP.fmtMin(x.min)}</b>`), fu = (x) => `${Math.round(x.km)} km${x.via ? ` (Umweg, ${x.via} gesperrt)` : ''}, Benzin ca. <b class="num">${C.chf(Math.round(C.fuel(x.km) * 2))}</b> retour`;
      if (shut || (road && road.min == null)) rows.push(wRow('car', `${AP.esc(shut || road.via)} gesperrt`, 'im Winter meist keine Zufahrt mit dem Auto'));
      else if (t.z?.n === 2) rows.push(wRow('car', 'Auto nicht bis zum Start', 'das letzte Stück nur mit dem Bus'));
      else if (nocar || (l0 && road?.off > 400)) rows.push(base ? wRow('car', km(base), `dann Bergbahn, ${fu(base)}`) : wRow('car', 'Auto bis Talstation', cf ? `Parkplatz: ${AP.esc(cf[3])}` : 'dann Bergbahn'));
      else if (road) rows.push(wRow('car', km(road), fu(road)));
      else rows.push(wRow('car', solo ? '' : `Auto <b class="num">ca. ${AP.fmtMin(estCar(o, t))}</b>`, `${Math.round(kmTo(o, t))} km Luftlinie`));
    }
    const q = AP.data.lift(t) || AP.data.lift(t, true);
    if (o && q) rows.push(wRow('cable', `Mit der Bergbahn <b>${AP.esc(C.nice(q[1]))}</b>`, 'steht nicht im Fahrplan, Betrieb und Preis selber prüfen', 'lift full'));
    else if (o && far >= AP.data.LONG) rows.push(wRow('walk', `Dann <b class="num">${AP.fmtMin(far)}</b> zu Fuss`, t.z?.h ? `bis ${AP.esc(t.z.h)}` : 'bis zum Start der Tour', 'full'));
    if (!rows.length) return '';
    return `<div class="t-ov t-way" data-conn="${i}">${rows.filter((x) => !x.includes('tw-r lift')).join('')}${rows.filter((x) => x.includes('tw-r lift')).join('')}</div>`;
  }
  // Das Urteil für einen Tag, mit den wichtigsten Gründen. Liste und «Profil» zeigen es gleich wie die Tour-Seite.
  X.verdictHtml = (t, iso) => {
    const p = CK.parts(t, iso), v0 = J.sum(p), old = CK.kept(t, iso, v0), v = old || v0, why = old ? old.why : CK.reason(v, p.wx), load = v.wait && v.head === 'wird geprüft', n = J.off(t) ? 0 : CK.avaN(t, iso);
    if (old) return `<div class="t-verdict ${old.l}">${AP.ic(old.l === 'g' ? 'check' : 'alert', 17)}<span><b>${old.head}</b>${why ? ` <i>${AP.esc(why)}</i>` : ''}<small class="tv-sec">${AP.offTxt()}. Stand ${AP.agoDay(old.at)}, ${AP.fmtTime(old.at)} Uhr.</small></span></div>`;
    return `<div class="t-verdict ${load ? 'w' : v.l}">${AP.ic(v.l === 'g' && !v.wait ? 'check' : v.l === 'q' || load ? 'info' : 'alert', 17)}<span><b>${v.head}</b>${why ? ` <i>${AP.esc(why)}</i>` : ''}${n >= 3 ? `<small class="tv-sec">${J.note(t, n)}</small>` : ''}</span></div>`;
  };
  // Die drei Kennzahlen ohne Dopplung: Gehzeit & Distanz, Höhenmeter & Gipfelhöhe, Anreise / Startort
  function factsHtml(r) {
    const t = r.t, o = AP.home();
    const f = (l, b, s) => `<span class="tf"><small>${l}</small><b>${b}</b><i>${s}</i></span>`;
    const { car, oev, road, byCar, foot } = reach(r), est = byCar ? !road : !r.conn, min = byCar ? car : oev, walk = foot >= AP.data.LONG ? `, davon ${AP.fmtMin(foot)} ${AP.data.lift(t) ? 'Bergbahn' : 'zu Fuss'}` : '';
    const way = !o ? ['Start', AP.esc((t.ss?.name || t.area || t.r || '').split(',')[0] || 'Schweiz'), AP.esc(WH.get(WH.ofTour(t))?.name || t.r || '')] : min == null ? ['Anreise', 'nicht möglich', r.noDay ? 'kein ÖV an diesem Tag' : 'keine Haltestelle'] : ['Anreise', `${est || walk ? 'ca. ' : ''}${AP.fmtMin(min)}`, walk ? (byCar ? 'Auto' : 'ÖV') + walk : byCar ? 'mit dem Auto' : r.conn ? `ÖV, ${r.conn.transfers ? `${r.conn.transfers}× umsteigen` : 'direkt'}` : 'mit ÖV'];
    const hmTop = t.noEle ? 'unbekannt' : `↑ ${AP.fmtNum(t.up || 0)} m`;
    const hmSub = t.max ? `bis ${AP.fmtNum(t.max)} m` : t.dn ? `↓ ${AP.fmtNum(t.dn)} m` : 'eben';
    return `<div class="t-facts num">${f('Gehzeit', AP.fmtMin(AP.data.time(t)), AP.fmtKm(t.km))}${f('Höhenmeter', hmTop, hmSub)}${f(...way)}</div>`;
  }
  // Fehlt das Foto (kein Netz, keines gefunden), zeigt die Karte den Verlauf der Tour statt einer leeren Fläche
  const sketch = (t) => {
    const g = t.g || []; if (g.length < 2) return '';
    const k = Math.cos((g[0][1] * Math.PI) / 180), n = Math.max(1, Math.ceil(g.length / 60)), p = g.filter((_, i) => i % n === 0 || i === g.length - 1).map(([x, y]) => [x * k, -y]);
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, z = Math.min(52 / (w || 1e-6), 40 / (h || 1e-6));
    const q = p.map(([x, y]) => [(67 + (x - x0 - w / 2) * z).toFixed(1), (32 + (y - y0 - h / 2) * z).toFixed(1)]), dot = ([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6"/>`;
    return `<svg class="tc-line" viewBox="0 0 104 92" aria-hidden="true"><polyline points="${q.map((v) => v.join(',')).join(' ')}"/>${dot(q[0])}${AP.tour.endsAtStart(t) ? '' : dot(q[q.length - 1])}</svg>`;
  };
  function cardHtml(r, i) {
    const t = r.t, g = AP.data.grade(t), TG = [['g', 'Gipfel'], ['h', 'Einkehr'], ['s', 'See'], ['w', 'Höhenweg']].filter(([c]) => (t.tg || '').includes(c)).map((x) => x[1]).slice(0, 2);
    const wx = r.wx && r.wx.code != null ? `<div class="tc-wx">${WH.icon({ code: r.wx.code, gale: r.wx.gust >= J.LIMIT.gale }, 'wxi sm')}<span class="num">${Math.round(r.wx.tmax)}°</span></div>` : '';
    const sacCode = t.sacScale || (AP.settings.season === 'winter' ? 'WT' + sacNum(t) : 'T' + sacNum(t));
    const sacLv = sacNum(t), sacCls = sacLv >= 4 ? 'alpin' : sacLv === 3 ? 'mid' : 'easy';
    const sacLbl = g.word && g.word !== 'unbekannt' ? `${sacCode} · ${g.word}` : sacCode;
    const typeLbl = t.own ? 'Eigene Route' : t.loop ? 'Rundtour' : t.back || t.retour ? 'Hin & zurück' : 'Streckentour';
    const trBadges = [
      trHas(t, 'boat') && ['boat', 'Schiff'],
      trHas(t, 'cable') && ['cable', 'Bergbahn'],
      trHas(t, 'train') && ['train', 'Bahn'],
      trHas(t, 'bus') && ['bus', 'Bus']
    ].filter(Boolean).slice(0, 3).map(([ic, lbl]) => `<span class="tc-tag tr">${AP.ic(ic, 12)}<span>${lbl}</span></span>`).join('');
    const more = [t.l === 'kl' ? 'Klassiker' : '', ...TG, snowTxt(r)].filter(Boolean).join(' · ');
    return `<button class="tcard vis-card" data-key="${t.key}">
      <div class="tc-cover ${t.winter ? 'win' : ''}" data-thumb="${t.key}">${sketch(t)}
        <span class="tc-num num" data-focus-key="${t.key}" title="Auf Karte fokussieren">${i + 1}</span>
        ${wx}
      </div>
      <div class="tc-body">
        <div class="t-title">${AP.esc(t.name)}</div>
        <div class="t-from">${AP.esc(AP.data.sub(t))}</div>
        <div class="tc-tags">${(() => { const w = AP.data.wayInfo?.(t); return w ? `<span class="tc-tag way ${w.cls}"><i class="wm-bar"></i>${AP.esc(w.short)}</span>` : ''; })()}<span class="tc-tag sac ${sacCls} num">${AP.esc(sacLbl)}</span><span class="tc-tag typ">${typeLbl}</span>${trBadges}</div>
      </div>
      ${X.verdictHtml(t, AP.isoDate(X.date()))}
      ${factsHtml(r)}
      ${ovHtml(r, i)}
      ${more ? `<p class="t-more num">${AP.esc(more)}</p>` : ''}
    </button>`;
  }

  // «Touren in diesem Gebiet»: nach dem Verschieben der Karte die Liste auf den Kartenausschnitt beschränken
  function areaChip(el) {
    let b = document.getElementById('areaChip');
    if (!b) { b = document.createElement('button'); b.id = 'areaChip'; b.className = 'area-chip'; document.body.appendChild(b); }
    if (st.area) { b.classList.add('on'); b.innerHTML = `${AP.ic('close', 15)} ${st.areaName ? `Rund um ${AP.esc(st.areaName)}` : 'Nur dieses Gebiet'}`; b.title = 'Wieder alle Touren zeigen'; b.hidden = false; }
    else { b.classList.remove('on'); b.hidden = true; }
    b.onclick = () => {
      st.area = b.classList.contains('on') ? null : AP.map.visibleBounds();
      st.areaName = null;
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

  // 3.64: von einem Ort, einer Hütte oder einer Haltestelle direkt zu allen Touren rundherum
  X.around = (ll, name, km = 5) => {
    const dy = km / 111.2, dx = dy / Math.cos(ll[1] * Math.PI / 180);
    if (!AP.settings.origin) AP.settings.origin = { name: name || 'Gewählter Ort', ll };
    if (st.radius == null) st.radius = 30;
    if (st.day == null) setDay(new Date().getHours() < 13 ? 0 : 1);
    if (st.mode == null) st.mode = 'any';
    st.by = 'km'; if (st.radius >= 999) st.radius = 30; norm();
    // Filter öffnen: gefragt sind alle Touren an diesem Ort, nicht nur die der letzten Suche
    Object.assign(st, { km: 'any', kind: 'all', climb: 'any', rt: 'any', dur: 'any', tot: 'any', round: false, tr: [], sac: 'any', chars: [], step: 'results', view: 'tours', seasonPicked: true });
    st.area = new maplibregl.LngLatBounds([ll[0] - dx, ll[1] - dy], [ll[0] + dx, ll[1] + dy]);
    st.areaName = name || null;
    X._saved = null;
    save();
    AP.app.go('discover');
    AP.map.fit([[ll[0] - dx, ll[1] - dy], [ll[0] + dx, ll[1] + dy]]);
  };

  // Von der Wetterkarte direkt zu den Touren eines Gebiets
  X.inRegion = async (id, day) => {
    await WH.ready;
    if (!WH.get(id)) return;
    if (day != null && day >= 0 && day < 10) setDay(day); else if (st.day == null) setDay(defDay());
    pickReg(id);
    Object.assign(st, { view: 'tours', area: null, areaName: null, seasonPicked: true, step: 'results', km: st.km ?? 'any', kind: st.kind ?? 'all', mode: st.mode ?? 'any' });
    if (!AP.settings.origin) AP.settings.origin = { name: 'Ganze Schweiz', ll: [8.23, 46.78], allCh: true };
    X._saved = null; ringFit = true; save();
    AP.app.go('discover');
  };

  // ---------- Startseite: Tag, Gebiet und Art wählen, dann die Touren zeigen ----------
  AP.on('trip', () => X._formDay?.());
  let wishOpen = false, wantRad = 0;
  // Entweder Umkreis oder Regionen: derselbe Umschalter im Formular und über den Treffern
  const byReg = () => st.by === 'reg';
  const bySeg = (id) => `<div class="seg by-seg" id="${id}" role="group" aria-label="Umkreis oder Regionen">${[['km', 'Umkreis', 'gps'], ['reg', 'Regionen', 'map']].map(([v, l, ic]) => `<button type="button" data-by="${v}" class="${st.by === v ? 'on' : ''}" aria-pressed="${st.by === v}">${AP.ic(ic, 16)}<span>${l}${v === 'reg' && id === 'byPick' && picked().length ? ` <i class="flt-n num">${picked().length}</i>` : ''}</span></button>`).join('')}</div>`;
  const bindBy = (box, done) => { if (box) AP.$$('[data-by]', box).forEach((b) => (b.onclick = () => { if (st.by === b.dataset.by) return; AP.haptic(6); st.by = b.dataset.by; if (st.by === 'km' && AP.home() && st.radius >= 999) st.radius = 50; norm(); st.area = null; save(); done(); })); };
  async function renderSetup(el, winter, token) {
    AP.map.showTours([]);
    AP.map.showSights([]);
    AP.map.showHuts?.([]);
    // Auf den Katalog wartet dieser Bildschirm nicht: Wählen kann man schon, die Anzahl kommt nach
    await Promise.all([WH.ready, accReady]);
    if (token !== renderToken) return;
    if (st.day == null) { setDay(defDay()); save(); }
    // Die Saison folgt dem Kalender und lässt sich oben umschalten: kein eigener Pflicht-Schritt mehr
    if (!st.seasonPicked) { st.seasonPicked = true; save(); }
    syncDay();
    norm();
    const o = AP.settings.origin;
    const isSki = () => winter && st.kind === 'ski';
    const here = (t) => inHere(AP.settings.origin, t);
    const matchCount = () => (isSki() ? 0 : AP.data.tours.filter((t) => wanted(t) && here(t)).length);
    const lbl = (txt, num) => `<div class="setup-lbl ${num === 1 ? 'first' : ''}">${num ? `<i class="st-num num">${num}</i>` : ''}<span>${txt}</span></div>`;
    // Freiwillige Wünsche in Worten: man sieht auch zugeklappt, was gilt
    const WISH_TR = [['any', 'Egal'], ['nolift', 'Ohne Bergbahn'], ['cable', 'Mit Bergbahn'], ['boat', 'Mit Schiff'], ['train', 'Mit Bahn'], ['bus', 'Mit Bus']];
    const BUDGET_WISH = [['any', 'Egal'], ['ga', 'Gratis mit GA'], ['cheap', '≤ CHF 20'], ['mid', '≤ CHF 40'], ['high', '≤ CHF 75'], ['max', '≤ CHF 120'], ['xl', '≤ CHF 200']];
    const wishes = () => {
      const L = (list, v) => list.find((x) => x[0] === v)?.[1];
      const trPicked = (st.tr || []).filter((k) => k !== 'oev').map((k) => L(WISH_TR, k)).filter(Boolean);
      const costLbl = st.budget && st.budget !== 'any' ? L(BUDGET_WISH, st.budget) : (st.maxChf !== '' && st.maxChf != null ? (+st.maxChf <= 0 ? 'GA gratis' : `≤ CHF ${st.maxChf}`) : '');
      return [...trPicked, costLbl, st.km && st.km !== 'any' && L(KM_FLT, st.km), st.climb !== 'any' && L(CLIMB, st.climb) + ' Aufstieg', st.rt !== 'any' && L(RT, st.rt), st.dur !== 'any' && L(DUR, st.dur), totTxt(), winter && st.snow && st.snow !== 'any' && L(SNOW, st.snow)].filter(Boolean);
    };
    const D = days();
    const iso = () => AP.isoDate(dayPlus(st.day || 0));
    const pill = (id, list, val) => `<div class="flt-km-row" id="${id}">${list.map(([v, l]) => `<button type="button" class="km-pill ${val === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const askHtml = (ph) => `
        <div class="ask-in-wrap">
          <div class="row" style="gap:7px">
            <div class="ask-in-box grow">
              ${AP.ic('search', 16)}
              <input id="askInput" type="search" autocomplete="off" placeholder="${ph}" value="${o && !o.allCh ? AP.esc(o.name) : ''}" />
              ${o && !o.allCh ? `<button type="button" class="ask-clr" id="askClear" aria-label="Leeren">${AP.ic('close', 14)}</button>` : ''}
            </div>
            <button type="button" class="icon-btn sm ask-gps" id="askGps" title="Mein Standort" aria-label="Mein Standort">${AP.ic('gps', 17)}</button>
          </div>
          <div class="ask-drop hidden" id="askDrop"></div>
        </div>`;
    // 3.90: 6 klare, selbsterklärende Tour-Kacheln statt 13 unruhiger Chips
    const mainKinds = winter
      ? [['all', 'Alle Touren', 'Passendes zuerst', 'route'], ['winterhike', 'Winterwandern', 'Präparierte Wege', 'walk'], ['snowshoe', 'Schneeschuh', 'Trails & Touren', 'snowshoe'], ['snowfree', 'Schneefrei wandern', 'Wege im Tal & Tessin', 'sun'], ['skitour', 'Skitouren', 'Alpin im Schnee', 'peak'], ['sport', 'Sehr sportlich', 'Viel Aufstieg', 'up']]
      : [['all', 'Alle Touren', 'Beste Mischung', 'walk'], ['family', 'Gemütlich', 'Leicht & Familie', 'heart'], ['gipfel', 'Gipfel & Aussicht', 'Panorama erleben', 'flag'], ['see', 'See & Wasser', 'Bergseen & Schlucht', 'drop'], ['huette', 'Hütte & Einkehr', 'Mit Beizli unterwegs', 'hut'], ['sport', "Sportlich 1'000+ Hm", 'Lange Bergtouren', 'up']];
    const curMin = st.maxRide && st.maxRide !== 'any' ? String(st.maxRide) : '';
    const curChf = st.maxChf !== '' && st.maxChf != null ? String(st.maxChf) : '';
    const hasGa = AP.cost?.abo?.() === 'ga';
    const setupOevHtml = X.mode() === 'oev' ? `
      <div class="oev-subbar setup-oev" id="setupOevBar" aria-label="ÖV-Optimierung">
        <div class="oev-sub-row">
          <span class="oev-sub-lbl">${AP.ic('clock', 13)}<span>Max. Zeit</span></span>
          <div class="oev-sub-pills">
            ${[['any', 'Egal'], ['45', '45m'], ['60', '1 h'], ['90', '1.5 h'], ['120', '2 h'], ['180', '3 h'], ['300', '5 h']].map(([v, l]) => `<button type="button" class="oev-sp ${(st.maxRide || 'any') === v ? 'on' : ''}" data-su-min="${v}">${l}</button>`).join('')}
            <label class="oev-in-box oev-custom"><input id="suOevMin" type="number" inputmode="numeric" min="15" max="300" step="5" placeholder="…" value="${['', 'any', '45', '60', '90', '120', '180', '300'].includes(st.maxRide || 'any') ? '' : curMin}" /><span>m</span></label>
          </div>
        </div>
        ${hasGa ? '' : `<div class="oev-sub-row">
          <span class="oev-sub-lbl">${AP.ic('star', 13)}<span>Hin &amp; zurück</span></span>
          <div class="oev-sub-pills">
            ${[['', 'Egal'], ['0', 'GA gratis'], ['15', '≤ 15.–'], ['25', '≤ 25.–'], ['40', '≤ 40.–'], ['60', '≤ 60.–']].map(([v, l]) => `<button type="button" class="oev-sp ${curChf === v && (v !== '' || st.budget === 'any') ? 'on' : ''}" data-su-chf="${v}">${l}</button>`).join('')}
            <label class="oev-in-box oev-custom" title="Geschätztes ÖV-Budget Hin- und Rückfahrt in CHF"><input id="suOevChf" type="number" inputmode="numeric" min="0" max="200" step="5" placeholder="…" value="${['', '0', '15', '25', '40', '60'].includes(curChf) ? '' : curChf}" /><span>CHF</span></label>
          </div>
        </div>`}
      </div>` : '';
    el.innerHTML = `
      <div class="plan-head">
        <div>
          <h1>Tour planen</h1>
          <p class="muted">Wähle in Ruhe Tag, Ort und Art – danach kannst du jederzeit feinjustieren.</p>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">
          ${X.hasAnyFilter() ? `<button type="button" class="plan-skip" id="planResetAll" title="Alle Filter zurücksetzen">${AP.ic('reset', 14)} Reset</button>` : ''}
          <button type="button" class="plan-skip" id="skipToList">Alle zeigen ${AP.ic('next', 14)}</button>
        </div>
      </div>
      <div id="whLead" hidden></div>
      <div id="whNext"></div>
      <section class="card setup-card wh-sec" id="whSec">
        ${lbl('Wann gehst du raus?', 1)}
        <div class="day-strip wh-days" id="dayStrip">${D.map((d) => `<button type="button" class="day-card ${st.day === d.i ? 'on' : ''} ${[0, 6].includes(dayPlus(d.i).getDay()) ? 'we' : ''}" data-day="${d.i}"><em>${d.top}</em><b>${d.num}</b><span class="dc-wx" data-dwx="${d.i}"></span></button>`).join('')}</div>

        ${lbl('Wo möchtest du los?', 2)}
        ${bySeg('byPick')}
        <div class="by-km" ${byReg() ? 'hidden' : ''}>${byReg() ? '' : askHtml('Dein Startort, z. B. Zürich oder Bern')}
        <div class="flt-km-row" id="radPills" role="group" aria-label="Umkreis">${RADII.map(([km, l]) => `<button type="button" class="km-pill ${(AP.home() ? st.radius : 999) === km ? 'on' : ''}" data-r="${km}">${l}</button>`).join('')}</div></div>
        ${byReg() ? `<div id="whPick"></div>
        <div id="whBox"><div class="wh-head"><b id="whTitle"></b></div>
          <div id="whMap" class="wh-mapbox"></div>
          <div id="whStrip" class="wh-strip"><div class="skeleton wh-sk"></div><div class="skeleton wh-sk"></div><div class="skeleton wh-sk"></div></div></div>` : ''}

        ${lbl('Wie und was möchtest du unternehmen?', 3)}
        <div class="mode-pick" id="modeChips">${[['oev', 'Mit ÖV', 'Zug, Bus & Bahn', 'train'], ['auto', 'Mit Auto', 'Start mit Parkplatz', 'car'], ['any', 'Beides', 'alle Touren', 'route']].map(([v, l, sub, ic]) => `<button type="button" class="mp-btn ${X.mode() === v ? 'on' : ''}" data-v="${v}">${AP.ic(ic, 18)}<b>${l}</b><small>${sub}</small></button>`).join('')}</div>
        ${setupOevHtml}
        <div class="kind-grid" id="kindChips">
          ${mainKinds.map(([v, l, sub, ic]) => `<button type="button" class="kg-card ${(st.kind || 'all') === v ? 'on' : ''}" data-v="${v}" aria-pressed="${(st.kind || 'all') === v}"><span class="kg-ic">${AP.ic(ic, 17)}</span><span class="kg-tx"><b>${l}</b><small>${sub}</small></span></button>`).join('')}
        </div>
      </section>

      <details class="card setup-card wish" id="wish" ${wishOpen ? 'open' : ''}>
        <summary><span class="ws-ic">${AP.ic('sliders', 17)}</span><span class="grow"><b>Weitere Wünsche <small style="font-weight:500">(freiwillig)</small></b><small id="wishSum"></small></span><i class="ws-ch">${AP.ic('next', 16)}</i></summary>
        <div class="setup-lbl sub">ÖV, Bergbahn &amp; Schiff</div>
        <div class="flt-km-row" id="wishTrPills" role="group" aria-label="ÖV, Bergbahn und Schiff">${WISH_TR.map(([v, l]) => { const cur = (st.tr || []).filter((k) => k !== 'oev'); const on = v === 'any' ? !cur.length : cur.includes(v); return `<button type="button" class="km-pill ${on ? 'on' : ''}" data-v="${v}" aria-pressed="${on}">${l}</button>`; }).join('')}</div>
        <p class="muted lvl-hint">Wähle z. B. «Ohne Bergbahn» für Touren ohne Seilbahn-Zusatzkosten, oder gezielt mit Bergbahn oder Schiff.</p>
        <div class="setup-lbl sub">Kosten (Anreise &amp; Bergbahn)</div>${pill('budgetPills', BUDGET_WISH, st.budget || 'any')}<p class="muted lvl-hint">Geschätzt für Hin- und Rückfahrt inkl. allfälliger Bergbahn gemäss deinem ÖV-Abo.</p>
        <div class="setup-lbl sub">So viel Zeit habe ich</div>${pill('totChips', TOT, st.tot || 'any')}<p class="muted lvl-hint">Von zu Hause bis wieder zu Hause (inkl. Anreise &amp; Pausen) – oder wähle 2 bis 3+ Tage für Hütten- und Mehrtagestouren.</p>
        <div class="setup-lbl sub">Dein Können</div>${pill('lvlPills', AP.dayplan.LEVEL, AP.dayplan.lvl())}<p class="muted lvl-hint">${AP.settings.levelSet ? 'Passende Touren stehen zuerst, es fällt keine weg.' : 'Einfache Touren auf gesicherten Wegen stehen zuerst.'}</p>
        <div class="setup-lbl sub">Gehzeit</div>${pill('durChips', DUR, st.dur)}
        <div class="setup-lbl sub">Länge</div>${pill('kmChips', KM_FLT, st.km || 'any')}
        <div class="setup-lbl sub">Aufstieg</div>${pill('climbPills', CLIMB, st.climb)}
        <div class="setup-lbl sub">Art der Route</div>${pill('rtPills', RT, st.rt)}
        ${winter ? `<div id="snowPref" ${isSki() ? 'hidden' : ''}><div class="setup-lbl sub">Schnee auf der Tour</div>${pill('snowPills', SNOW, snowPref())}
        <p class="muted lvl-hint">Touren mit zu wenig Schnee stehen weiter unten.</p></div>` : ''}
      </details>
      <div class="dz-ai" style="margin-top:10px">
        <div class="dz-ai-head"><span class="dz-ai-ic">${AP.ic('spark', 15)}</span><b>Unsicher? Frag einfach die Berg-KI</b></div>
        <form class="dz-ai-form" id="dzAiForm"><input id="dzAiIn" type="text" placeholder="z. B. leichte Rundtour ca. 3 h mit Sonne …" autocomplete="off" /><button type="submit" aria-label="KI fragen">${AP.ic('send', 16)}</button></form>
      </div>
      <div class="go-dock stick"><button class="btn primary block" id="goResults">${AP.ic('compass', 18)} <span></span></button></div>`;

    const updBtn = () => {
      const spEl = AP.$('#goResults span', el), c = matchCount(); if (!spEl) return;
      spEl.textContent = isSki() ? 'Skigebiete zeigen' : !AP.data.tours.length ? 'Passende Routen zeigen' : c ? `${AP.fmtNum(c)} ${c === 1 ? 'passende Route' : 'passende Routen'} zeigen` : 'Passende Routen suchen';
      const ws = AP.$('#wishSum', el), wl = wishes();
      if (ws) { ws.textContent = wl.length ? wl.join(' · ') : 'Kosten, Bergbahn & Schiff, Gehzeit, Länge, Aufstieg'; ws.classList.toggle('on', !!wl.length); }
      const pb = AP.$('#snowPref', el);
      if (pb) { pb.hidden = isSki(); AP.$$('#snowPills .km-pill', el).forEach((x) => x.classList.toggle('on', x.dataset.v === snowPref())); }
    };

    // ---- Wetter pro Gebiet: Karte, Rangliste, gewähltes Gebiet ----
    let wxOk = null; // null = lädt, true, false
    // Nur neu zählen, wenn sich ein Wunsch ändert, nicht bei jedem Tag oder Gebiet
    // Gebiete, die im Umkreis Touren haben. null = ganze Schweiz, alle Gebiete
    const inSet = () => { if (!ring()) return null; if (!AP.data.tours.length) return X.regionsIn(); const s = new Set(tourN().keys()), h = WH.of(AP.home().ll); if (h) s.add(h); return s; };
    const syncRad = () => AP.$$('#radPills .km-pill', el).forEach((x) => x.classList.toggle('on', +x.dataset.r === (AP.home() ? st.radius : 999)));
    // Neuer Startort: mit dem Umkreis beginnen, den man vorher wollte
    const placed = () => { st.by = 'km'; if (wantRad) st.radius = wantRad; else if (st.radius == null || st.radius >= 999) st.radius = 50; wantRad = 0; norm(); save(); };
    // Kartenausschnitt: der Umkreis oder die ganze Schweiz
    const frame = () => {
      const r = ring(); if (!r) return AP.map.showCH(500);
      const dy = r.km / 111.2, dx = dy / Math.cos(r.ll[1] * Math.PI / 180);
      setTimeout(() => { if (token === renderToken) AP.map.fit([[r.ll[0] - dx, r.ll[1] - dy], [r.ll[0] + dx, r.ll[1] + dy]], { duration: 550 }); }, 260);
    };
    let nKey = '', nMap = null;
    const tourN = () => {
      const key = [st.kind, st.dur, st.tot, AP.home()?.name, st.km, st.climb, st.rt, st.round, st.mode, (st.tr || []).join(','), st.budget, st.maxChf, AP.settings.tempo, AP.data.tours.length, ring() ? ring().ll + ':' + st.radius : ''].join('|');
      if (nMap && key === nKey) return nMap;
      nKey = key; return (nMap = countN());
    };
    const countN = () => {
      const n = new Map(), kOk = st.kind != null && st.kind !== 'ski';
      const rg0 = ring();
      for (const t of AP.data.tours) { if (rg0 && AP.dist(rg0.ll, t.s) > rg0.km * 1000) continue; if (!isTour(t) || (kOk ? !(kindOk(t) && durOk(t) && kmOk(t) && trOk(t) && budgetOk(t) && (st.mode == null || modeOk(t))) : t.winter !== winter)) continue; const r = WH.ofTour(t); if (r) n.set(r, (n.get(r) || 0) + 1); }
      return n;
    };
    const mapLayer = () => {
      if (AP.app.view !== 'discover' || st.step === 'results') return;
      WH.circle(ring());
      if (!wxOk) return WH.layer(null);
      WH.layer({ iso: iso(), sel: selSet(), only: inSet(), onPick: (id) => choose(id, true) });
    };
    const choose = async (id, fromMap) => {
      AP.haptic(6);
      // Eine Region antippen heisst: jetzt gelten Regionen. Die erste ersetzt den Umkreis, weitere kommen dazu.
      if (!byReg()) { const had = !!ring(); st.by = 'reg'; st.regs = [id]; norm(); save(); if (had) AP.toast('Jetzt gelten Regionen. Zurück zum Umkreis geht oben.'); const top = AP.$('#panelScroll')?.scrollTop; await X.render(el); const sc = AP.$('#panelScroll'); if (sc && top) sc.scrollTop = top; return; }
      toggleReg(id); drawWx(); updBtn();
      const c = AP.$(`#whStrip [data-reg="${id}"]`, el);
      if (c && fromMap) c.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      if (fromMap && !AP.wide() && AP.panel.get() === 'peek') AP.panel.set('half');
    };
    const drawDays = () => {
      AP.$$('[data-dwx]', el).forEach((s) => {
        const d = AP.isoDate(dayPlus(+s.dataset.dwx));
        // ohne Gebiet: das mittlere Gebiet der Schweiz, dazu als Balken, in wie viel der Schweiz es schön wird
        const pic = wxOk ? X.dayPic(d) : { html: '', title: '' };
        s.innerHTML = pic.html; s.title = pic.title;
      });
    };
    // Gewählte Regionen als Marken mit Kreuz, oder der Hinweis, wie man sie wählt
    const drawPick = () => {
      const box = AP.$('#whPick', el); if (!box) return;
      const L = picked().map((id) => WH.get(id)), h = AP.home();
      box.innerHTML = `<div class="reg-picked">${L.length ? L.map((r) => { const w = wxOk ? WH.day(r.id, iso()) : null; return `<button type="button" class="reg-tag" data-off="${r.id}" aria-label="${AP.esc(r.n)} entfernen">${w ? AP.wxIcon(w.code, 'wxi') : ''}<b>${AP.esc(r.n)}</b>${AP.ic('close', 13)}</button>`; }).join('') + (L.length > 1 ? '<button type="button" class="wh-more" id="regNone">Alle weg</button>' : '') : `<p class="reg-hint">${AP.ic('map', 16)}<span>Tippe Regionen auf der Karte oder unten an, auch mehrere. Ohne Auswahl gilt die ganze Schweiz.</span></p>`}</div>
        <button type="button" class="reg-home" id="regHome">${AP.ic('home', 15)}<span class="grow">${h ? `Anreise ab <b>${AP.esc(h.name)}</b>` : 'Startort für die Anreise (freiwillig)'}</span><em>${h ? 'Ändern' : 'Wählen'}</em></button>`;
      AP.$$('[data-off]', box).forEach((b) => (b.onclick = () => choose(b.dataset.off)));
      const no = AP.$('#regNone', box); if (no) no.onclick = () => { AP.haptic(6); st.regs = []; norm(); save(); drawWx(); updBtn(); };
      const n = AP.$('#byPick .flt-n', el), sp = AP.$('#byPick [data-by="reg"] span', el);
      if (L.length) { if (n) n.textContent = L.length; else sp?.insertAdjacentHTML('beforeend', ` <i class="flt-n num">${L.length}</i>`); } else n?.remove();
      AP.$('#regHome', box).onclick = () => X.pickOrigin(() => { save(); if (AP.app.view === 'discover') X.render(el); });
    };
    const drawWx = () => {
      drawDays(); mapLayer(); drawPick();
      const lead = AP.$('#whLead', el);
      if (lead) { const s = AP.trip.paint(lead, iso(), X.regionsIn(), X.areaTxt()); lead.hidden = !s.best && !WH.failed; const nx = AP.$('#whNext', el), h = AP.trip.nextHtml(); if (nx && nx._h !== h) { nx._h = h; nx.innerHTML = h; } const lb = AP.$('[data-lead]', lead); if (lb) lb.onclick = () => { if (!byReg() || !picked().includes(lb.dataset.lead)) choose(lb.dataset.lead, true); }; }
      const strip = AP.$('#whStrip', el), ttl = AP.$('#whTitle', el); if (!strip) return;
      const N = tourN(), home = AP.home(), i = iso(), sel = selSet();
      if (wxOk === false) {
        ttl.textContent = 'Alle Regionen';
        AP.$('#whMap', el).innerHTML = '';
        if (!AP.$('#whOff', el)) ttl.parentElement.insertAdjacentHTML('afterend', '<p class="muted" id="whOff" style="margin:-2px 2px 10px;font-size:12.5px">Die Prognose ist gerade nicht erreichbar. Ein Gebiet kannst du trotzdem wählen. <button type="button" class="wh-more" id="whAgain" style="padding:4px 0">Nochmals versuchen</button></p>');
        const ag = AP.$('#whAgain', el); ag.disabled = false; ag.textContent = 'Nochmals versuchen'; ag.onclick = () => { ag.disabled = true; ag.textContent = 'Wird geladen …'; loadWx(); };
        strip.innerHTML = WH.list.filter((r) => !inSet() || inSet().has(r.id)).map((r) => `<button type="button" class="wh-r nowx ${sel.has(r.id) ? 'on' : ''}" aria-pressed="${sel.has(r.id)}" data-reg="${r.id}"><b>${AP.esc(r.n)}</b><small>${AP.esc(r.s)}</small><em class="num">${AP.fmtNum(N.get(r.id) || 0)} Touren</em></button>`).join('');
      } else if (wxOk) {
        AP.$('#whOff', el)?.remove();
        const only = inSet(), rk = WH.rank(i).filter((x) => !only || only.has(x.r.id));
        ttl.textContent = WH.title(i, rk);
        AP.$('#whMap', el).innerHTML = only ? '' : WH.mapHtml(i, sel, only) + WH.legend(); // im Umkreis zeigt die grosse Karte den Ausschnitt besser
        AP.$$('#whMap [data-reg]', el).forEach((p) => (p.onclick = () => choose(p.dataset.reg, true)));
        const keep = strip.scrollLeft;
        strip.innerHTML = rk.map((x, k) => WH.cardHtml(x, k, sel.has(x.r.id), `${AP.fmtNum(N.get(x.r.id) || 0)} Touren${home ? ` · ${Math.round(AP.dist(home.ll, x.r.c) / 1000)} km` : ''}`)).join('');
        strip.scrollLeft = keep;
      }
      AP.$$('[data-reg]', strip).forEach((b) => (b.onclick = () => choose(b.dataset.reg)));
    };
    const showDay = () => { AP.$$('#dayStrip .day-card', el).forEach((x) => x.classList.toggle('on', +x.dataset.day === st.day)); const s = AP.$('#whStrip', el); if (s) s.scrollLeft = 0; drawWx(); updBtn(); };
    const pickDay = (d) => {
      if (d >= 2 && AP.pro && !AP.pro.isPro()) { AP.pro.open('week', () => pickDay(d)); return; }
      AP.haptic(5); setDay(d); save(); showDay();
    };
    X._formDay = () => { if (token === renderToken && el.isConnected && AP.$('#dayStrip', el)) showDay(); };
    updBtn();
    if (WH.has(iso())) wxOk = true;
    drawWx();
    const loadWx = () => WH.load().then(() => { wxOk = true; }).catch(() => { wxOk = false; }).then(() => { if (token === renderToken && el.isConnected) drawWx(); });
    loadWx();
    // Kommt das Netz zurück (Funkloch, Tunnel), lädt die Prognose von selbst nach
    const back = () => { if (token !== renderToken || !el.isConnected) return removeEventListener('online', back); if (!wxOk) loadWx(); };
    addEventListener('online', back);
    // Skitouren kommen etwas später dazu: Anzahl nachführen
    const more = () => { if (token === renderToken && el.isConnected) { updBtn(); if (wxOk != null) drawWx(); } };
    AP.data.ready.then(() => { more(); return AP.data.season(); }).then(more).catch(() => {});
    // Wetter-Übersicht heisst: die ganze Schweiz im Bild
    frame();

    // 3.89: Blatt bleibt in der vom Nutzer gewählten Höhe (kein automatisches Vollbild beim Antippen von Filtern!)
    AP.$('#wish', el).ontoggle = (e) => { wishOpen = e.target.open; };
    bindBy(AP.$('#byPick', el), () => { const top = AP.$('#panelScroll')?.scrollTop; X.render(el).then(() => { const sc = AP.$('#panelScroll'); if (sc && top) sc.scrollTop = top; }); });
    const gpsBtn = AP.$('#askGps', el);
    if (gpsBtn) gpsBtn.onclick = async () => { if (!(await X.originFromGps())) return; placed(); if (AP.app.view === 'discover') X.render(el); };
    const clrBtn = AP.$('#askClear', el);
    if (clrBtn) clrBtn.onclick = () => { AP.settings.origin = null; st.radius = 999; st.by = 'km'; save(); X.render(el); };
    // Direkte Live-Ortssuche direkt im Eingabefeld (man füllt selbst aus!)
    const inp = AP.$('#askInput', el), drop = AP.$('#askDrop', el);
    if (inp && drop) {
      let tm = 0;
      inp.oninput = () => {
        clearTimeout(tm);
        const q = inp.value.trim();
        if (q.length < 2) { drop.classList.add('hidden'); drop.innerHTML = ''; return; }
        tm = setTimeout(async () => {
          // Startorte sind Orte, Haltestellen, Skigebiete und Ausflugsziele, keine Touren
          const all = await AP.search.query(q).catch(() => []), res = all.filter((x) => x.ll && x.kind !== 'tour').slice(0, 6);
          if (!drop.isConnected || inp.value.trim() !== q) return;
          if (!res.length) { drop.innerHTML = AP.search.note(q, 0, all.off); drop.classList.remove('hidden'); return; }
          drop.innerHTML = res.map((x, i) => `<button type="button" class="list-item" data-ai="${i}"><div class="li-ic">${AP.ic(x.kind === 'station' ? 'train' : 'pin', 16)}</div><div class="grow"><b>${AP.esc(x.name)}</b>${x.sub ? `<small>${AP.esc(x.sub)}</small>` : ''}</div></button>`).join('');
          drop.classList.remove('hidden');
          AP.$$('[data-ai]', drop).forEach((b) => (b.onclick = () => {
            const x = res[+b.dataset.ai];
            AP.settings.origin = { name: x.name, ll: x.ll, ...(x.kind === 'station' && x.id ? { id: x.id } : {}) };
            placed();
            drop.classList.add('hidden');
            X.render(el);
          }));
        }, 200);
      };
      // Enter nimmt den ersten Vorschlag (auch wenn die Liste gerade erst lädt)
      inp.onkeydown = (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const t0 = Date.now(), pick = () => { const b = AP.$('[data-ai]', drop); if (b && !drop.classList.contains('hidden')) { inp.blur(); b.click(); } else if (Date.now() - t0 < 4000 && inp.isConnected && inp.value.trim().length >= 2 && !AP.$('p', drop)) setTimeout(pick, 120); };
        pick();
      };
    }
    AP.$$('#radPills .km-pill', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const km = +b.dataset.r;
      if (km < 999 && !AP.home()) { wantRad = km; AP.toast('Gib zuerst deinen Startort ein, dann gilt der Umkreis'); if (!AP.wide() && AP.panel.get() === 'peek') AP.panel.set('half'); setTimeout(() => inp?.focus(), 60); return; }
      st.radius = km; st.by = 'km'; norm(); save(); syncRad(); updBtn(); drawWx(); frame();
    }));
    AP.$$('#dayStrip .day-card', el).forEach((b) => (b.onclick = () => pickDay(+b.dataset.day)));
    const recount = () => { updBtn(); if (wxOk != null) drawWx(); };
    AP.$$('#kindChips .kg-card', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      st.kind = b.dataset.v;
      st.snow = null;
      save();
      AP.$$('#kindChips .kg-card', el).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      if (winter && st.kind === 'snowfree') AP.data.load('summer').then(recount).catch(() => {});
      recount();
    }));
    const pills = (id, key) => AP.$$(`#${id} .km-pill`, el).forEach((b) => (b.onclick = () => { AP.haptic(5); st[key] = b.dataset.v; save(); AP.$$(`#${id} .km-pill`, el).forEach((x) => x.classList.toggle('on', x === b)); recount(); }));
    AP.$$('#lvlPills [data-v]', el).forEach((b) => (b.onclick = () => { AP.haptic(5); AP.settings.level = +b.dataset.v; AP.$$('#lvlPills [data-v]', el).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); recount(); }));
    // Freiwillige Filter: ÖV, Bergbahn & Schiff (kombinierbar, «Egal» setzt zurück, Bergbahn & Ohne Bergbahn schliessen sich aus)
    const syncWishTr = () => {
      const cur = (st.tr || []).filter((k) => k !== 'oev');
      AP.$$('#wishTrPills .km-pill', el).forEach((x) => {
        const on = x.dataset.v === 'any' ? !cur.length : cur.includes(x.dataset.v);
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', String(on));
      });
    };
    AP.$$('#wishTrPills .km-pill', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const v = b.dataset.v;
      const keepOev = (st.tr || []).includes('oev') ? ['oev'] : [];
      if (v === 'any') {
        st.tr = keepOev;
      } else {
        const cur = (st.tr || []).filter((k) => k !== 'oev');
        let next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
        if (v === 'nolift' && next.includes('nolift')) next = next.filter((x) => x !== 'cable');
        if (v === 'cable' && next.includes('cable')) next = next.filter((x) => x !== 'nolift');
        st.tr = [...keepOev, ...next];
      }
      save(); syncWishTr(); recount();
    }));
    // Freiwilliger Filter: Kosten (synchron mit ÖV-CHF-Leiste oben)
    AP.$$('#budgetPills .km-pill', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      st.budget = b.dataset.v;
      if (st.budget !== 'any') {
        st.maxChf = '';
        AP.$$('[data-su-chf]', el).forEach((x) => x.classList.toggle('on', false));
        const ci = AP.$('#suOevChf', el); if (ci) ci.value = '';
      }
      save();
      AP.$$('#budgetPills .km-pill', el).forEach((x) => x.classList.toggle('on', x === b));
      recount();
    }));
    pills('kmChips', 'km'); pills('durChips', 'dur'); pills('totChips', 'tot'); pills('climbPills', 'climb'); pills('rtPills', 'rt'); pills('snowPills', 'snow');
    AP.$$('#modeChips .mp-btn', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const prev = X.mode();
      st.mode = b.dataset.v;
      save();
      if ((prev === 'oev') !== (st.mode === 'oev')) {
        const sc = AP.$('#panelScroll'), top = sc?.scrollTop || 0;
        return X.render(el).then(() => { const s2 = AP.$('#panelScroll'); if (s2 && top) s2.scrollTop = top; });
      }
      AP.$$('#modeChips .mp-btn', el).forEach((x) => x.classList.toggle('on', x === b));
      recount();
    }));
    // ÖV-Feintuning direkt in Phase 1 (Tour planen)
    AP.$$('[data-su-min]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const v = b.dataset.suMin;
      st.maxRide = st.maxRide === v ? 'any' : v;
      if (st.maxRide !== 'any') syncRadiusFromRide(+st.maxRide);
      save();
      AP.$$('[data-su-min]', el).forEach((x) => x.classList.toggle('on', x.dataset.suMin === (st.maxRide || 'any')));
      const mi = AP.$('#suOevMin', el); if (mi) mi.value = st.maxRide && st.maxRide !== 'any' ? st.maxRide : '';
      syncRad(); recount(); frame();
    }));
    AP.$$('[data-su-chf]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const v = b.dataset.suChf;
      st.maxChf = st.maxChf === v ? '' : v;
      st.budget = 'any';
      save();
      AP.$$('[data-su-chf]', el).forEach((x) => x.classList.toggle('on', x.dataset.suChf === String(st.maxChf ?? '')));
      AP.$$('#budgetPills .km-pill', el).forEach((x) => x.classList.toggle('on', x.dataset.v === 'any'));
      const ci = AP.$('#suOevChf', el); if (ci) ci.value = st.maxChf ?? '';
      recount();
    }));
    let suOevTm = 0;
    const suMinIn = AP.$('#suOevMin', el), suChfIn = AP.$('#suOevChf', el);
    if (suMinIn) {
      const apMin = () => { const raw = suMinIn.value.trim(); const n = raw === '' ? 0 : Math.max(10, Math.min(300, Math.round(+raw))); st.maxRide = n ? String(n) : 'any'; if (n) syncRadiusFromRide(n); save(); syncRad(); recount(); };
      suMinIn.oninput = () => { clearTimeout(suOevTm); suOevTm = setTimeout(apMin, 420); };
      suMinIn.onchange = () => { clearTimeout(suOevTm); apMin(); };
    }
    if (suChfIn) {
      const apChf = () => { const raw = suChfIn.value.trim(); st.maxChf = raw === '' ? '' : String(Math.max(0, Math.min(300, Math.round(+raw)))); if (st.maxChf !== '') st.budget = 'any'; save(); recount(); };
      suChfIn.oninput = () => { clearTimeout(suOevTm); suOevTm = setTimeout(apChf, 420); };
      suChfIn.onchange = () => { clearTimeout(suOevTm); apChf(); };
    }

    const goNow = () => {
      AP.haptic(8);
      Object.assign(st, { km: st.km ?? 'any', kind: st.kind ?? 'all', mode: st.mode ?? 'any', view: 'tours', area: null });
      norm(); ringFit = true;
      X.toStep('results');
    };
    AP.$('#goResults', el).onclick = goNow;
    const skBtn = AP.$('#skipToList', el); if (skBtn) skBtn.onclick = goNow;
    const prBtn = AP.$('#planResetAll', el); if (prBtn) prBtn.onclick = () => { AP.haptic(6); X.resetAll(); AP.toast('Alle Filter zurückgesetzt'); X.render(el); };
    AP.$('#dzAiForm', el).onsubmit = (e) => { e.preventDefault(); const q = AP.$('#dzAiIn', el).value.trim(); AP.ai.open(q || undefined); };
  }

  // ---------- Weitere Orte in der Nähe (Wikipedia, mit Foto und Kurztext) ----------
  const wikiCache = new Map();
  const BORING = /^(schweiz|suisse|svizzera|svizra)$|\b(bahnhof|haltestelle|gemeinde|bezirk|kanton|wahlkreis|schulhaus|schule|gymnasium|spital|krankenhaus|autobahn|hauptstrasse|liste der|friedhof|gefängnis|kaserne|kraftwerk|kläranlage|einkaufszentrum|stadion|flugplatz)\b/i;
  const COOL = /\b(burg|ruine|schloss|wasserfall|schlucht|tobel|brücke|hängebrücke|aussicht|turm|höhle|grotte|see\b|weiher|berg|gipfel|grat|pass\b|gletscher|kapelle|kloster|abtei|altstadt|park|garten|mühle|naturschutz|moor|seilbahn|standseilbahn|museum|denkmal|quelle|felsen|panorama)\b/i;
  function wikiNear(ll, radKm) {
    const rM = Math.min(10000, Math.max(4000, Math.round((radKm || 15) * 1000)));
    const key = `${ll[0].toFixed(2)},${ll[1].toFixed(2)}:${rM}`;
    if (wikiCache.has(key)) return wikiCache.get(key);
    const lang = ll[0] < 7.2 && ll[1] < 47 ? 'fr' : ll[1] < 46.45 && ll[0] > 8.4 && ll[0] < 9.3 ? 'it' : 'de';
    const u = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', origin: '*',
      generator: 'geosearch', ggscoord: `${ll[1].toFixed(4)}|${ll[0].toFixed(4)}`, ggsradius: String(rM), ggslimit: '45',
      prop: 'pageimages|extracts|coordinates', pithumbsize: '500', exintro: '1', explaintext: '1', exsentences: '2'
    });
    const p = AP.fetchJSON(u, { ttl: 36e5, timeout: 9000, prio: true }).then((d) => {
      const pgs = d?.query?.pages || [];
      return pgs.map((pg) => {
        const c = pg.coordinates?.[0];
        if (!c || !pg.title || BORING.test(pg.title)) return null;
        const txt = String(pg.extract || '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length < 25 || /^ist eine (politische )?gemeinde/i.test(txt.replace(pg.title, '').trim())) return null;
        const dist = AP.dist(ll, [c.lon, c.lat]) / 1000;
        const score = (COOL.test(pg.title + ' ' + txt) ? -40 : 0) + (pg.thumbnail?.source ? -25 : 0) + dist * 2;
        return { id: 'wp:' + pg.pageid, name: pg.title, desc: txt.length > 135 ? txt.slice(0, 132).replace(/\s+\S*$/, '') + ' …' : txt, ll: [c.lon, c.lat], img: pg.thumbnail?.source ? AP.street.cleanThumb(pg.thumbnail.source) : null, d: dist, score };
      }).filter(Boolean).sort((a, b) => a.score - b.score).slice(0, 18);
    });
    p.catch(() => wikiCache.delete(key));
    wikiCache.set(key, p);
    return p;
  }

  let lastMapArea = '';
  const flyAreaOnce = (o) => {
    const k = `${o.ll[0].toFixed(3)},${o.ll[1].toFixed(3)}:${RAD()}`;
    if (k === lastMapArea) return;
    lastMapArea = k;
    if (o.reg) AP.map.fit([[o.reg.bb[0], o.reg.bb[1]], [o.reg.bb[2], o.reg.bb[3]]], { duration: 700 }); else AP.map.flyTo(o.ll, radZoom(RAD()));
  };

  // ---------- Ausflugsziele ----------
  async function renderAreaSights(el, o, winter, counts, token) {
    const box = AP.$('#tlist', el), hdr = AP.$('#resHead', el);
    const scat = st.sightCat && st.sightCat !== 'insider' ? st.sightCat : 'all';
    const cats = [['all', 'Alle'], ['see', 'Seen'], ['wasser', 'Wasser und Schlucht'], ['aussicht', 'Aussicht'], ['dorf', 'Dörfer und Kultur'], ['speziell', 'Speziell']];
    const catOk = (s) => scat === 'all' ? true : scat === 'wasser' ? (s.cat === 'wasser' || s.cat === 'schlucht') : scat === 'dorf' ? (s.cat === 'dorf' || s.cat === 'kultur') : s.cat === scat;
    const filteredSights = counts.sights.filter(catOk);
    const shutS = (s) => !!s.p && !!AP.cost.shutOn({ z: { p: s.p } }, AP.isoDate(X.date())); // Passstrasse mit Wintersperre
    const near = !o.allCh, loc = near || !!o.reg;
    AP.map.showTours([]);
    AP.map.showHuts?.([]);
    // Schöne Orte breit verteilt auf der Karte anzeigen (Übersicht von allen)
    AP.map.showSights(filteredSights.slice(0, 250));
    flyAreaOnce(o);
    if (hdr) hdr.innerHTML = `<b>${filteredSights.length === 1 ? '1 Ausflugsziel' : filteredSights.length + ' Ausflugsziele'}</b><span class="muted">${o.reg ? AP.esc(o.name) : RAD() >= 999 ? 'ganze Schweiz' : 'Umkreis ' + st.radius + ' km'}</span>`;
    box.innerHTML = `
      <div class="chips" id="sCatChips" style="margin-bottom:10px">${cats.map(([v, l]) => `<button class="chip sm ${scat === v ? 'on' : ''}" data-sc="${v}">${l}</button>`).join('')}</div>
      <div id="areaCurated">${filteredSights.length ? filteredSights.slice(0, 30).map((s) => `<div class="tcard vis-card" data-sight="${s.id}" role="button" tabindex="0">
          <div class="tc-cover sight-cov" data-sthumb="${s.id}"><span class="tc-diff">${AP.esc(AP.place.CAT[s.cat] || 'Ort')}</span>${near ? `<span class="tc-dist num">${s.d.toFixed(0)} km</span>` : ''}<button type="button" class="tc-zoom" data-zoom-sight="${s.id}" title="Auf Karte zeigen" aria-label="Auf Karte zeigen">${AP.ic('pin', 14)}<span>Karte</span></button></div>
          <div class="tc-body"><div class="t-title" style="padding-right:0">${AP.esc(s.name)}</div><div class="t-from">${AP.esc(s.region)}</div><p class="muted" style="margin:6px 0 0;font-size:13px;line-height:1.4">${AP.esc(s.desc)}</p>${o.ll && near ? `<div class="sg-way" data-way="${s.id}"><span>${AP.ic('train', 15)} ca. ${AP.fmtMin(estOev(o, { s: s.ll }))}</span><span>${AP.ic('car', 15)} ${s.up ? 'bis Talstation' : shutS(s) ? 'Strasse gesperrt' : `ca. ${AP.fmtMin(estCar(o, { s: s.ll }))}`}</span></div>` : ''}</div>
        </div>`).join('') : `<p class="muted">Keine Orte in dieser Kategorie ${o.reg ? 'in diesem Gebiet' : 'im Umkreis'}.</p>`}</div>
      ${loc && scat === 'all' ? `<details class="fold" id="areaMore"><summary>${AP.ic('star', 19)}<span class="grow"><b>Mehr in der Nähe</b><small>Kurze Texte aus Wikipedia</small></span>${AP.ic('next', 18, 'ws-ch')}</summary><div id="areaWiki"></div></details>` : ''}`;
    AP.$$('[data-sc]', box).forEach((b) => (b.onclick = () => { st.sightCat = b.dataset.sc; save(); renderAreaSights(el, o, winter, counts, token); }));
    AP.$$('[data-zoom-sight]', box).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const s = filteredSights.find((x) => x.id === b.dataset.zoomSight);
      if (!s) return;
      AP.haptic(6);
      AP.map.hlPoint(s.ll);
      if (!AP.wide()) AP.panel.set('peek');
      AP.map.flyTo(s.ll, 13.5, { duration: 750 });
    }));
    AP.$$('[data-sight]', box).forEach((b) => (b.onclick = () => AP.app.go('place', { sight: b.dataset.sight })));
    { const sl = (c) => filteredSights.find((x) => x.id === c.dataset.sight)?.ll; placeSync(box, '[data-sight]', sl, filteredSights.slice(0, 30).map((x) => x.ll).concat(near ? [o.ll] : [])); }
    // Wegzeiten: Auto für alle in einer Anfrage, ÖV aus dem Fahrplan, sobald eine Karte sichtbar wird
    if (near && o.ll) {
      const list = filteredSights.slice(0, 30), date = AP.isoDate(X.date());
      const alive = () => token === renderToken && box.isConnected;
      const way = (s) => AP.$(`[data-way="${s.id}"]`, box);
      AP.cost.roads(o.ll, list.map((s) => s.ll)).then((rs) => {
        if (!alive()) return;
        rs.forEach((r, i) => {
          const w = way(list[i])?.children[1];
          if (w && r) w.innerHTML = AP.ic('car', 15) + (list[i].up || AP.tour.carFree?.(list[i].ll) ? ' bis Talstation' : r.min == null || shutS(list[i]) ? ' Strasse gesperrt' : r.off > 700 ? ' nur bis in die Nähe' : ` ${AP.fmtMin(r.min)}`);
        });
      }).catch(() => {});
      const ovLoad = async (s) => {
        const from = await AP.transit.originStop(o);
        if (!from || !s.st) return;
        const c = AP.dayplan.pick(AP.dayplan.byDay(await AP.transit.connections(from.id, s.st[0], { date, time: '08:30', limit: 3 }), date, '08:30'));
        const w = alive() && way(s)?.children[0];
        if (w) w.innerHTML = AP.ic('train', 15) + (c ? ` ${AP.fmtMin(c.min)}${s.q ? ', dann Bergbahn' : s.st[2] > 900 ? ', dann zu Fuss' : ''}` : ' tagsüber kein ÖV');
      };
      let queue = Promise.resolve();
      if ('IntersectionObserver' in window) {
        const wio = new IntersectionObserver((es) => es.forEach((e) => {
          if (!e.isIntersecting) return;
          wio.unobserve(e.target);
          const s = list.find((x) => x.id === e.target.dataset.way);
          if (s) queue = queue.then(() => alive() && ovLoad(s)).catch(() => {});
        }), { rootMargin: '80px' });
        AP.$$('[data-way]', box).forEach((w) => wio.observe(w));
      }
    }
    // Fotos für alle sichtbaren Orts-Karten per IntersectionObserver laden (echte 500px Wikipedia/Commons-Bilder!)
    let pfN = 0;
    const loadSightPhoto = (cov) => {
      if (!cov || cov.dataset.loaded) return;
      cov.dataset.loaded = '1';
      const s = filteredSights.find((x) => x.id === cov.dataset.sthumb);
      if (!s) return;
      // 3.61: Fotoliste der ersten 2 sichtbaren Orte im Leerlauf vorab holen (Ortsansicht zeigt die Fotos dann sofort)
      if (pfN++ < 2) AP.street?.prefetch?.(s.ll);
      AP.street?.thumbFor?.(s.ll, s.name, { region: s.region, winter, seed: s.id }).then((url) => {
        if (!url || token !== renderToken || !cov.isConnected || cov.querySelector('img')) return;
        const img = document.createElement('img');
        img.src = url; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('ok');
        cov.prepend(img);
      });
    };
    const sCovs = AP.$$('[data-sthumb]', box);
    if ('IntersectionObserver' in window) {
      const sio = new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) { sio.unobserve(e.target); loadSightPhoto(e.target); } }); }, { rootMargin: '250px' });
      sCovs.forEach((c) => sio.observe(c));
    } else sCovs.slice(0, 12).forEach(loadSightPhoto);
    // erst laden, wenn man es aufklappt
    const more = AP.$('#areaMore', box);
    if (more) more.ontoggle = async () => {
      const wb = AP.$('#areaWiki', box);
      if (!more.open || wb.dataset.ok) return;
      wb.innerHTML = '<div class="skeleton sk-card" style="height:82px"></div>';
      let ins;
      try { ins = await wikiNear(o.ll, o.reg ? 10 : st.radius); } catch { if (wb.isConnected) AP.failed(wb, 'Wikipedia', () => more.ontoggle()); return; }
      if (token !== renderToken || !wb.isConnected) return;
      wb.dataset.ok = '1';
      wb.innerHTML = ins.length ? `<div class="ins-list">${ins.slice(0, 12).map((x, i) => `<button class="ins-card" data-ins="${i}">
          ${x.img ? `<img class="ins-img" src="${AP.esc(x.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="ins-img ph-empty">${AP.ic('star', 20)}</div>`}
          <div class="ins-body"><b>${AP.esc(x.name)}</b>${near ? `<small class="muted">${x.d.toFixed(1)} km entfernt</small>` : ''}<p>${AP.esc(x.desc)}</p></div>
        </button>`).join('')}</div>` : '<p class="muted" style="margin:0">Hier gibt es keine weiteren Einträge.</p>';
      AP.$$('[data-ins]', wb).forEach((b) => (b.onclick = () => { const x = ins[+b.dataset.ins]; AP.app.go('place', { ll: x.ll, name: x.name }); }));
    };
  }

  // 3.99: Orte und Hütten wie Touren: ruhige Karte ohne automatisches Reinzoomen (nur hervorheben; Zoomen per Knopf)
  let placeIo = null, placeMoved = false;
  function placeSync(box, sel, llOf, overview, onHl) {
    if (placeIo) placeIo.disconnect();
    const cards = AP.$$(sel, box);
    if (!cards.length || !AP.map.gl || AP.map.noGL) return;
    let leaveT = 0, cur = null;
    const go = (c) => {
      const ll = llOf(c); if (!ll || c === cur) return;
      cur = c;
      cards.forEach((x) => x.classList.toggle('hl', x === c));
      AP.map.hlPoint(ll); if (onHl) onHl(c);
    };
    cards.forEach((c) => (c.onmouseenter = () => { clearTimeout(leaveT); go(c); }));
    box.onmouseleave = () => { clearTimeout(leaveT); leaveT = setTimeout(() => { cur = null; cards.forEach((x) => x.classList.remove('hl')); AP.map.hlPoint(null); if (onHl) onHl(null); }, 140); };
    const root = AP.$('#panelScroll');
    if (!AP.wide() && root && 'IntersectionObserver' in window) {
      placeMoved = false;
      if (!root._apPlace) { root._apPlace = true; root.addEventListener('scroll', () => { placeMoved = true; }, { passive: true }); }
      const seen = new Map();
      placeIo = new IntersectionObserver((es) => {
        es.forEach((e) => seen.set(e.target, e.isIntersecting));
        if (!placeMoved || AP.app.view !== 'discover' || AP.panel.get() === 'full') return;
        const first = cards.find((c) => seen.get(c));
        if (first) go(first);
      }, { root, rootMargin: '-22% 0px -55% 0px' });
      cards.forEach((c) => placeIo.observe(c));
    }
  }

  // ---------- Hütten, Webcams & Eigenes Planen (mit direkten Fotos & starken Hütten-Daten!) ----------
  async function renderAreaHuts(el, o, counts) {
    const box = AP.$('#tlist', el), hdr = AP.$('#resHead', el);
    if (hdr) hdr.innerHTML = `<b>${counts.huts.length === 1 ? '1 Hütte' : AP.fmtNum(counts.huts.length) + ' Hütten'}</b><button type="button" class="chip sm" id="hubCams">${AP.ic('camera', 16)} Webcams</button>`;
    AP.map.showTours([]);
    AP.map.showSights([]);
    const huts = counts.huts.slice(0, 60);
    AP.map.showHuts?.(counts.huts.slice(0, 250));
    if (huts.length) AP.map.fit(huts.slice(0, o.allCh ? 30 : 12).map((h) => [h[2], h[1]]).concat(o.allCh ? [] : [o.ll]));
    else flyAreaOnce(o);
    box.innerHTML = `
      ${huts.length ? `<p class="muted" style="margin:0 0 10px">${AP.settings.season === 'winter' ? 'Im Winter sind viele geschlossen. Frag vor dem Start nach.' : 'Frag vor dem Start nach, ob offen ist.'}</p>` : ''}
      <div id="hutCards">${huts.length ? huts.map((h, i) => {
        const typ = AP.HUT[h[4]] || AP.HUT[0];
        return `<div class="tcard vis-card" data-hut="${i}" role="button" tabindex="0">
          <div class="tc-cover hut-cov" data-hthumb="${i}">
            <span class="tc-num hut">${i + 1}</span>
            <span class="tc-diff">${AP.esc(typ)}</span>
            ${h[3] ? `<span class="tc-dist num">${AP.fmtNum(h[3])} m</span>` : ''}
            <button type="button" class="tc-zoom" data-zoom-hut="${i}" title="Auf Karte zeigen" aria-label="Auf Karte zeigen">${AP.ic('pin', 14)}<span>Karte</span></button>
          </div>
          <div class="tc-body">
            <div class="t-title" style="padding-right:0">${AP.esc(h[0])}</div>
            <div class="t-from">${[o.allCh ? '' : `${Math.round(h.d)} km entfernt`, h[5] ? 'mit Webseite' : ''].filter(Boolean).join(' · ')}</div>
          </div>
        </div>`;
      }).join('') : `<p class="muted" style="margin:0">Keine Hütten ${o.reg ? 'in diesem Gebiet' : 'in diesem Umkreis'}.</p>`}</div>`;
    const cb = AP.$('#hubCams', el); if (cb) cb.onclick = () => AP.app.go('webcams', o.allCh && !o.reg ? {} : { ll: o.ll, name: o.name || 'gewähltem Ort' });
    placeSync(AP.$('#hutCards', box) || box, '[data-hut]', (c) => { const h = huts[+c.dataset.hut]; return h && [h[2], h[1]]; }, huts.slice(0, 12).map((h) => [h[2], h[1]]).concat(o.allCh ? [] : [o.ll]), (c) => AP.map.hlHut?.(c ? +c.dataset.hut : -1));
    AP.$$('[data-zoom-hut]', box).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const idx = +b.dataset.zoomHut, h = huts[idx];
      if (!h) return;
      AP.haptic(6);
      AP.map.hlHut?.(idx);
      if (!AP.wide()) AP.panel.set('peek');
      AP.map.flyTo([h[2], h[1]], 13.5, { duration: 750 });
    }));
    AP.$$('[data-hut]', box).forEach((b) => {
      const idx = +b.dataset.hut, h = huts[idx];
      if (!h) return;
      b.onclick = () => {
        AP.map.hlHut?.(idx);
        AP.app.go('place', { ll: [h[2], h[1]], name: h[0], ele: h[3] || null, typ: h[4], url: h[5] || '', type: 'hut' });
      };
    });
    // Direkte Fotos für alle Hütten-Karten beim Scrollen laden
    const loadHutPhoto = (cov) => {
      if (!cov || cov.dataset.loaded) return;
      cov.dataset.loaded = '1';
      const h = huts[+cov.dataset.hthumb]; if (!h) return;
      AP.street?.thumbFor?.([h[2], h[1]], h[0], { region: 'Schweiz', seed: 'hut:' + h[0] }).then((url) => {
        if (!url || !cov.isConnected || cov.querySelector('img')) return;
        const img = document.createElement('img');
        img.src = url; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('ok');
        cov.prepend(img);
      });
    };
    const hCovs = AP.$$('[data-hthumb]', box);
    if ('IntersectionObserver' in window) {
      const hio = new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) { hio.unobserve(e.target); loadHutPhoto(e.target); } }); }, { rootMargin: '260px' });
      hCovs.forEach((c) => hio.observe(c));
    } else hCovs.slice(0, 10).forEach(loadHutPhoto);
  }

  X._saved = null;
  // Gleiche Auswahl wie damals? Nur dann stimmen Stelle in der Liste und Kartenausschnitt noch
  const sig = () => JSON.stringify([AP.settings.season, AP.home()?.name || '', st.step, st.view, st.kind, st.day, st.by, st.radius, st.regs, st.dur, st.tot, st.climb, st.rt, st.km, st.mode, st.maxRide, st.budget, st.maxChf, st.sort, st.snow, st.tr, st.sac, st.chars, st.areaName || '']);
  X.canResume = () => !!X._saved && X._saved.sig === sig();
  // Zurück im Verlauf: Formular oder Treffer, je nachdem, was damals offen war
  X.resume = (d) => { X._saved = d; if (d.step && d.step !== st.step) { st.step = d.step; save(); } if (d.view && d.view !== st.view) st.view = d.view; };
  // Formular <-> Treffer ist ein eigener Schritt, damit Zurück dorthin führt
  X.toStep = (step) => { st.step = step; save(); if (AP.app.view === 'discover') { X.saveView(step === 'filter' ? 'results' : 'filter'); } AP.app.go('discover', { step }, { step: true }); };
  X.saveView = (was) => {
    const g = AP.map?.gl;
    const sc = AP.$('#panelScroll');
    X._saved = {
      scroll: sc ? sc.scrollTop : 0,
      cam: g && !AP.map.noGL && g.getCenter ? { center: g.getCenter().toArray(), zoom: g.getZoom(), pitch: g.getPitch(), bearing: g.getBearing() } : null,
      hlKey: AP.map.hlKey || null, step: was || st.step, view: st.view, sig: null
    };
    { const now = st.step; if (was) st.step = was; X._saved.sig = sig(); st.step = now; }
  };

  // Regionen über der Trefferliste: gewählte zuerst, dann die schönsten am gewählten Tag
  let regScroll = 0;
  const regChips = () => {
    const iso = AP.isoDate(X.date()), on = picked(), rk = WH.has(iso) ? WH.rank(iso).map((x) => x.r) : WH.list;
    return [...on.map((id) => WH.get(id)), ...rk.filter((r) => !on.includes(r.id))].map((r) => { const s = on.includes(r.id), w = WH.has(iso) && WH.day(r.id, iso); return `<button type="button" class="reg-tag ${s ? 'on' : 'add'}" data-rg="${r.id}" aria-pressed="${s}">${w ? AP.wxIcon(w.code, 'wxi') : ''}<b>${AP.esc(r.n)}</b>${s ? AP.ic('close', 13) : ''}</button>`; }).join('');
  };
  let qfScroll = 0;
  const hasStrictFlt = () => !!(st.tr?.length || (st.sac && st.sac !== 'any') || st.chars?.length || (st.maxRide && st.maxRide !== 'any') || (st.budget && st.budget !== 'any') || (st.maxChf !== '' && st.maxChf != null) || (st.climb && st.climb !== 'any') || (st.km && st.km !== 'any') || (st.dur && st.dur !== 'any') || (st.rt && st.rt !== 'any') || (AP.home() && RAD() < 999));
  X.pool = (o = AP.settings.origin) => {
    norm();
    const srcTours = allTours();
    const rg = reg(), inArea = (t) => (st.area ? st.area.contains(t.s) : inHere(o, t));
    let relaxedMsg = '';
    const strict = hasStrictFlt();
    const MIN_POOL = strict ? 1 : 28;
    const exact = srcTours.filter((t) => wanted(t) && inArea(t)), exactS = new Set(exact);
    let pool = exact;
    const nTxt = (n) => (n === 1 ? 'passt eine Route' : n ? `passen ${n} Routen` : 'passt keine Route');
    if (!st.area && rg && pool.length < MIN_POOL) {
      const all = srcTours.filter(wanted), add = [], nm = [];
      for (const r of WH.list.filter((x) => !inReg(rg, x.id)).sort((a, b) => regKm(a.id) - regKm(b.id)).slice(0, 12)) {
        const p = all.filter((t) => WH.ofTour(t) === r.id); if (!p.length) continue;
        add.push(...p); nm.push(r.n);
        if (pool.length + add.length >= (strict ? 12 : MIN_POOL)) break;
      }
      if (add.length) { pool = exact.concat(add); relaxedMsg = `${rg.ids ? 'In deinen Regionen' : 'In der Region ' + rg.n} ${nTxt(exact.length)}. ${exact.length ? 'Darunter' : 'Hier'} stehen weitere passende aus der Nachbarschaft: ${nm.slice(0, 4).join(', ')}${nm.length > 4 ? ' …' : ''}.`; }
    }
    // 3.86: Gewählter Umkreis gilt strikt (keine heimlichen Treffer aus der fernen Schweiz!)
    if (!strict && !st.area && pool.length < 22) {
      const baseKind = (t) => {
        const keep = { rt: st.rt, climb: st.climb };
        st.rt = 'any'; st.climb = 'any';
        const ok = isTour(t) && kindOk(t) && modeOk(t);
        st.rt = keep.rt; st.climb = keep.climb;
        return ok;
      };
      let pKind = srcTours.filter((t) => isTour(t) && kindOk(t) && modeOk(t)), upTo = 0;
      if (pKind.length < 22) pKind = srcTours.filter(baseKind);
      if (o && RAD() < 999) for (const km of [st.radius, 30, 50, 80, 100, 150, 200, 999]) {
        if (km < st.radius) continue;
        const p = km === 999 ? pKind : pKind.filter((t) => AP.dist(o.ll, t.s) <= km * 1000);
        if (p.length >= 24 || km === 999) { pKind = p; upTo = km === 999 ? 0 : km; break; }
      }
      const inRg = rg ? pKind.filter((t) => inReg(rg, WH.ofTour(t))) : [];
      if (inRg.length >= 22) pKind = inRg;
      if (pKind.length > pool.length) {
        const prevLen = pool.length;
        const seenT = new Set(pool);
        const merged = pool.concat(pKind.filter((t) => !seenT.has(t)));
        const w = [st.tot && st.tot !== 'any' && [`In ${AP.fmtMin(+st.tot)} von Tür zu Tür`, 'Routen, die etwas mehr Zeit brauchen'],
          st.km && st.km !== 'any' && ['Mit genau dieser Länge', 'ähnliche Routen mit angrenzender Länge'],
          st.dur !== 'any' && ['Mit genau dieser Gehzeit', 'ähnliche Routen mit angrenzender Gehzeit'],
          st.climb !== 'any' && ['Mit diesem Aufstieg', 'ähnliche Routen mit anderem Aufstieg'],
          st.rt !== 'any' && ['Mit dieser Routenart', 'auch andere Routenarten']].filter(Boolean);
        const here = rg ? (rg.ids ? 'in deinen Regionen' : `in der Region ${rg.n}`) : `im Umkreis ${st.radius} km`;
        const [why, other] = w.length === 1 ? w[0] : w.length ? ['Mit allen Wünschen zugleich', 'passende Alternativen derselben Art'] : [here[0].toUpperCase() + here.slice(1), 'Routen, die weiter weg sind'];
        const at = inRg.length >= 22 ? here : rg || (o && RAD() < 999 && !upTo) ? 'in der ganzen Schweiz' : !o || RAD() >= 999 ? '' : upTo === st.radius ? 'in deinem Umkreis' : `bis ${upTo} km`;
        relaxedMsg = `${why} ${nTxt(prevLen)}. ${prevLen ? 'Darunter' : 'Hier'} stehen ${other}${at ? ' (' + at + ')' : ''}.`;
        pool = merged;
      }
    }
    return { pool, exactS, relaxedMsg };
  };

  function filterUiHtml(winter) {
    const nFlt = X.activeFilterCount();
    const trSet = new Set(st.tr || []), chSet = new Set(st.chars || []);
    const qChip = (key, lbl, ic, on) => `<button type="button" class="qf-chip ${on ? 'on' : ''}" data-qf="${key}" aria-pressed="${on}">${AP.ic(ic, 14)}<span>${lbl}</span></button>`;
    const sacPfx = winter ? 'WT' : 'T';
    const sacList = [['any', 'Alle'], ['T1', sacPfx + '1'], ['T2', sacPfx + '2'], ['T3', sacPfx + '3'], ['T4', sacPfx + '4'], ['T5', sacPfx + '5'], ['T6', sacPfx + '6']];
    const trList = [['oev', 'Mit Bahn/ÖV erreichbar', 'train'], ['nolift', 'Ohne Bergbahn', 'check'], ['cable', 'Bergbahn / Seilbahn', 'cable'], ['boat', 'Schiff', 'boat'], ['train', 'Bahn / Zug', 'train'], ['bus', 'Bus', 'bus']];
    const chList = [['pano', 'Panorama / Gipfel', 'sun'], ['water', 'See / Wasser', 'drop'], ['hut', 'Einkehrmöglichkeit', 'hut']];
    const pRow = (grp, list, cur) => `<div class="dfp-pills" data-dfp-grp="${grp}">${list.map(([v, l]) => `<button type="button" class="dfp-pill ${cur === v ? 'on' : ''}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
    const oevOn = trSet.has('oev') || st.mode === 'oev';
    const curMin = st.maxRide && st.maxRide !== 'any' ? String(st.maxRide) : '';
    const curChf = st.maxChf !== '' && st.maxChf != null ? String(st.maxChf) : '';
    const hasGa2 = AP.cost?.abo?.() === 'ga';
    const oevSubHtml = oevOn ? `
        <div class="oev-subbar" id="oevSubBar" aria-label="ÖV-Feintuning">
          <div class="oev-sub-row">
            <span class="oev-sub-lbl">${AP.ic('clock', 13)}<span>Anreise</span></span>
            <div class="oev-sub-pills">
              ${[['any', 'Egal'], ['45', '≤ 45m'], ['60', '≤ 1 h'], ['90', '≤ 1.5 h'], ['120', '≤ 2 h'], ['180', '≤ 3 h'], ['300', '≤ 5 h']].map(([v, l]) => `<button type="button" class="oev-sp ${(st.maxRide || 'any') === v ? 'on' : ''}" data-oev-min="${v}">${l}</button>`).join('')}
              <label class="oev-in-box oev-custom" title="Eigene Minuten eingeben (bis 300)">
                <input id="oevMinIn" type="number" inputmode="numeric" min="15" max="300" step="5" placeholder="…" value="${['', 'any', '45', '60', '90', '120', '180', '300'].includes(st.maxRide || 'any') ? '' : curMin}" aria-label="Eigene maximale ÖV-Reisezeit in Minuten" />
                <span>m</span>
              </label>
            </div>
          </div>
          ${hasGa2 ? '' : `<div class="oev-sub-row">
            <span class="oev-sub-lbl">${AP.ic('star', 13)}<span>Hin &amp; zurück</span></span>
            <div class="oev-sub-pills">
              ${[['', 'Egal'], ['0', 'GA gratis'], ['15', '≤ 15.–'], ['25', '≤ 25.–'], ['40', '≤ 40.–'], ['60', '≤ 60.–']].map(([v, l]) => `<button type="button" class="oev-sp ${curChf === v && (v !== '' || st.budget === 'any') ? 'on' : ''}" data-oev-chf="${v}">${l}</button>`).join('')}
              <label class="oev-in-box oev-custom" title="Geschätztes Budget für Hin- und Rückfahrt (CHF)">
                <input id="oevChfIn" type="number" inputmode="numeric" min="0" max="200" step="5" placeholder="…" value="${['', '0', '15', '25', '40', '60'].includes(curChf) ? '' : curChf}" aria-label="Eigenes Budget für Hin- und Rückfahrt in Franken" />
                <span>CHF</span>
              </label>
            </div>
          </div>`}
        </div>` : '';
    // 3.90: Ruhige Feinjustierungs-Leiste in Phase 2 (nur die 5 wichtigsten Schnell-Regler + aktive Zusatzfilter statt 18 Chips!)
    const extraAct = [
      trSet.has('nolift') && ['tr:nolift', 'Ohne Bergbahn', 'check'],
      trSet.has('boat') && ['tr:boat', 'Schiff', 'boat'],
      trSet.has('cable') && ['tr:cable', 'Bergbahn', 'cable'],
      trSet.has('train') && ['tr:train', 'Bahn', 'train'],
      trSet.has('bus') && ['tr:bus', 'Bus', 'bus'],
      st.rt === 'ab' && ['rt:ab', 'Streckentour', 'walk'],
      st.sac === 'T3' && ['sac:T3', sacPfx + '3 Bergweg', 'up'],
      st.sac === 'T46' && ['sac:T46', sacPfx + '4–6 Alpin', 'peak'],
      chSet.has('pano') && ['ch:pano', 'Panorama', 'sun'],
      chSet.has('water') && ['ch:water', 'See & Wasser', 'drop'],
      chSet.has('hut') && ['ch:hut', 'Einkehr', 'hut']
    ].filter(Boolean);
    const anyFlt = X.hasAnyFilter();
    return `
      <div class="flt-bar-wrap">
        <div class="qf-strip" id="quickFilters" role="toolbar" aria-label="Feinjustierung">
          ${anyFlt ? `<button type="button" class="qf-chip qf-reset" id="qfReset" title="Alle Filter zurücksetzen und alle Touren zeigen">${AP.ic('reset', 14)}<span>Reset</span></button>` : ''}
          <button type="button" class="qf-chip qf-toggle ${st.fltOpen ? 'open' : ''} ${nFlt ? 'has-flt' : ''}" id="btnDetailFlt" aria-expanded="${!!st.fltOpen}">
            ${AP.ic('sliders', 15)}<span>Feinfilter</span>${nFlt ? `<i class="qf-badge num">${nFlt}</i>` : ''}
          </button>
          ${qChip('tr:oev', 'Mit ÖV', 'train', oevOn)}
          ${qChip('cl:1000plus', "1'000+ Hm", 'up', st.climb === '1000plus' || st.climb === '1500plus' || st.climb === '2000')}
          ${qChip('rt:loop', 'Rundtour', 'route', st.rt === 'loop')}
          ${qChip('sac:T12', sacPfx + '1–2 Leicht', 'check', st.sac === 'T12')}
          ${extraAct.map(([k, l, ic]) => qChip(k, l, ic, true)).join('')}
        </div>
        ${oevSubHtml}
        <section class="dfp-card ${st.fltOpen ? '' : 'hidden'}" id="detailFilterPanel" aria-label="Detail-Filter">
          <div class="dfp-head">
            <b>Filter verfeinern</b>
            <div class="row" style="gap:6px">
              <button type="button" class="icon-btn sm" id="dfpCloseTop" aria-label="Filter schliessen">${AP.ic('close', 16)}</button>
            </div>
          </div>

          <div class="dfp-sec">
            <div class="dfp-lbl">Anreise-Art & Verkehrsmittel <small>kombinierbar</small></div>
            ${pRow('mode', MODE_FLT, st.mode || 'any')}
            <div class="dfp-pills" style="margin-top:7px">
              ${trList.map(([v, l, ic]) => { const on = trSet.has(v) || (v === 'oev' && st.mode === 'oev'); return `<button type="button" class="dfp-pill ${on ? 'on' : ''}" data-dfp-tr="${v}" aria-pressed="${on}">${AP.ic(ic, 14)}<span>${l}</span></button>`; }).join('')}
            </div>
          </div>

          <div class="dfp-sec">
            <div class="dfp-lbl">Max. Anreisezeit <small>passt Umkreis automatisch an</small></div>
            ${pRow('maxRide', MAX_RIDE, st.maxRide || 'any')}
          </div>

          <div class="dfp-sec">
            <div class="dfp-lbl">Preis & Budget</div>
            ${pRow('budget', BUDGET, st.budget || 'any')}
          </div>

          <div class="dfp-sec">
            <div class="dfp-lbl">Schwierigkeit (${winter ? 'SAC WT1–WT6' : 'SAC T1–T6'})</div>
            <div class="dfp-pills" data-dfp-grp="sac">
              ${sacList.map(([v, l]) => `<button type="button" class="dfp-pill ${(st.sac || 'any') === v ? 'on' : ''}" data-v="${v}" aria-pressed="${(st.sac || 'any') === v}">${l}</button>`).join('')}
              <button type="button" class="dfp-pill ${st.sac === 'T12' ? 'on' : ''}" data-v="T12" aria-pressed="${st.sac === 'T12'}">${sacPfx}1–2</button>
              <button type="button" class="dfp-pill ${st.sac === 'T46' ? 'on' : ''}" data-v="T46" aria-pressed="${st.sac === 'T46'}">${sacPfx}4–6</button>
            </div>
          </div>

          <div class="dfp-grid2">
            <div class="dfp-sec">
              <div class="dfp-lbl">Distanz</div>
              ${pRow('km', KM_FLT, st.km === '6-12' ? 'm' : st.km === '12-18' ? 'l' : st.km || 'any')}
            </div>
            <div class="dfp-sec">
              <div class="dfp-lbl">Dauer</div>
              ${pRow('dur', DUR, st.dur || 'any')}
            </div>
          </div>

          <div class="dfp-sec">
            <div class="dfp-lbl">Höhenmeter (Aufstieg)</div>
            ${pRow('climb', CLIMB, st.climb || 'any')}
          </div>

          <div class="dfp-sec">
            <div class="dfp-lbl">Charakter & Tour-Typ</div>
            ${pRow('rt', RT, st.rt || 'any')}
            <div class="dfp-pills" style="margin-top:7px">
              ${chList.map(([v, l, ic]) => { const on = chSet.has(v); return `<button type="button" class="dfp-pill ${on ? 'on' : ''}" data-dfp-ch="${v}" aria-pressed="${on}">${AP.ic(ic, 14)}<span>${l}</span></button>`; }).join('')}
            </div>
          </div>

          <div class="dfp-sec">
            <div class="dfp-lbl">Schwerpunkt</div>
            <div class="dfp-pills" data-dfp-grp="kind">
              ${kinds().filter(([v]) => v !== 'sights').map(([v, l, ic]) => `<button type="button" class="dfp-pill ${(st.kind || 'all') === v ? 'on' : ''}" data-v="${v}" aria-pressed="${(st.kind || 'all') === v}">${AP.ic(ic, 14)}<span>${l}</span></button>`).join('')}
            </div>
          </div>

          <div class="dfp-foot">
            <span class="dfp-live-count num" id="dfpLiveCount"></span>
            <div class="row" style="gap:8px">
              <button type="button" class="btn sm primary" id="dfpDone">${AP.ic('check', 15)} Fertig</button>
            </div>
          </div>
        </section>
      </div>`;
  }

  function bindFilterUi(el) {
    const qf = AP.$('#quickFilters', el);
    if (qf && qfScroll) { qf.scrollLeft = qfScroll; qfScroll = 0; }
    const triggerUpdate = () => {
      if (qf) qfScroll = qf.scrollLeft;
      X._saved = null;
      save();
      X.render(el);
    };
    const toggleArr = (key, val) => {
      const cur = Array.isArray(st[key]) ? st[key] : [];
      let next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
      if (key === 'tr' && val === 'nolift' && next.includes('nolift')) next = next.filter((x) => x !== 'cable');
      if (key === 'tr' && val === 'cable' && next.includes('cable')) next = next.filter((x) => x !== 'nolift');
      st[key] = next;
    };
    const btnFlt = AP.$('#btnDetailFlt', el);
    if (btnFlt) btnFlt.onclick = () => {
      AP.haptic(6);
      st.fltOpen = !st.fltOpen;
      save();
      const pnl = AP.$('#detailFilterPanel', el);
      if (pnl) pnl.classList.toggle('hidden', !st.fltOpen);
      btnFlt.classList.toggle('open', st.fltOpen);
      btnFlt.setAttribute('aria-expanded', String(st.fltOpen));
      if (st.fltOpen && !AP.wide() && AP.panel.get() === 'peek') AP.panel.set('half');
    };
    const closePnl = () => {
      AP.haptic(5);
      st.fltOpen = false;
      save();
      AP.$('#detailFilterPanel', el)?.classList.add('hidden');
      btnFlt?.classList.remove('open');
      btnFlt?.setAttribute('aria-expanded', 'false');
    };
    const dc1 = AP.$('#dfpCloseTop', el); if (dc1) dc1.onclick = closePnl;
    const dc2 = AP.$('#dfpDone', el); if (dc2) dc2.onclick = closePnl;
    ['#qfReset', '#dfpResetTop', '#dfpReset'].forEach((sel) => {
      const b = AP.$(sel, el);
      if (b) b.onclick = () => { AP.haptic(6); X.resetAll(); AP.toast('Alle Filter zurückgesetzt'); triggerUpdate(); };
    });
    AP.$$('[data-qf]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const [kind, val] = b.dataset.qf.split(':');
      if (kind === 'tr') {
        if (val === 'oev' && st.mode === 'oev' && !(st.tr || []).includes('oev')) st.mode = 'any';
        else toggleArr('tr', val);
      } else if (kind === 'rt') {
        st.rt = st.rt === val ? 'any' : val;
      } else if (kind === 'cl') {
        st.climb = st.climb === val ? 'any' : val;
      } else if (kind === 'ride') {
        st.maxRide = st.maxRide === val ? 'any' : val;
        if (st.maxRide !== 'any') syncRadiusFromRide(+st.maxRide);
      } else if (kind === 'bud') {
        st.budget = st.budget === val ? 'any' : val;
      } else if (kind === 'sac') {
        st.sac = st.sac === val ? 'any' : val;
      } else if (kind === 'ch') {
        toggleArr('chars', val);
      }
      triggerUpdate();
    }));
    AP.$$('[data-dfp-tr]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const val = b.dataset.dfpTr;
      if (val === 'oev' && st.mode === 'oev' && !(st.tr || []).includes('oev')) st.mode = 'any';
      else toggleArr('tr', val);
      triggerUpdate();
    }));
    AP.$$('[data-dfp-ch]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      toggleArr('chars', b.dataset.dfpCh);
      triggerUpdate();
    }));
    AP.$$('[data-dfp-grp]', el).forEach((grp) => {
      const key = grp.dataset.dfpGrp;
      AP.$$('.dfp-pill', grp).forEach((b) => (b.onclick = () => {
        AP.haptic(5);
        const val = b.dataset.v;
        st[key] = st[key] === val && key !== 'kind' ? 'any' : val;
        if (key === 'maxRide' && st.maxRide !== 'any') syncRadiusFromRide(+st.maxRide);
        if (key === 'budget' && st.budget !== 'any') st.maxChf = '';
        triggerUpdate();
      }));
    });
    // 3.89: Kontextuelle ÖV-Feintuning-Leiste (Zeit & maximale Kosten direkt eingeben, ohne Blatt-Sprung)
    AP.$$('[data-oev-min]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const v = b.dataset.oevMin;
      st.maxRide = st.maxRide === v ? 'any' : v;
      if (st.maxRide !== 'any') syncRadiusFromRide(+st.maxRide);
      triggerUpdate();
    }));
    AP.$$('[data-oev-chf]', el).forEach((b) => (b.onclick = () => {
      AP.haptic(5);
      const v = b.dataset.oevChf;
      st.maxChf = st.maxChf === v ? '' : v;
      st.budget = 'any';
      triggerUpdate();
    }));
    let oevTm = 0;
    const minIn = AP.$('#oevMinIn', el), chfIn = AP.$('#oevChfIn', el);
    if (minIn) {
      const applyMin = () => {
        const raw = minIn.value.trim();
        const n = raw === '' ? 0 : Math.max(10, Math.min(300, Math.round(+raw)));
        const next = n ? String(n) : 'any';
        if (next === st.maxRide) return;
        st.maxRide = next;
        if (n) syncRadiusFromRide(n);
        triggerUpdate();
      };
      minIn.oninput = () => { clearTimeout(oevTm); oevTm = setTimeout(applyMin, 520); };
      minIn.onchange = () => { clearTimeout(oevTm); applyMin(); };
    }
    if (chfIn) {
      const applyChf = () => {
        const raw = chfIn.value.trim();
        const next = raw === '' ? '' : String(Math.max(0, Math.min(300, Math.round(+raw))));
        if (next === String(st.maxChf ?? '')) return;
        st.maxChf = next;
        if (next !== '') st.budget = 'any';
        triggerUpdate();
      };
      chfIn.oninput = () => { clearTimeout(oevTm); oevTm = setTimeout(applyChf, 520); };
      chfIn.onchange = () => { clearTimeout(oevTm); applyChf(); };
    }
  }
  X.render = async (el, opts = {}) => {
    const isRestore = !!opts.restore && !!X._saved;
    const saved = isRestore ? X._saved : null;
    if (!isRestore) AP.map.hlTour(null);
    if (st.day == null) { setDay(defDay()); save(); }
    norm();
    const o = AP.settings.origin;
    const winter = AP.settings.season === 'winter';
    const token = ++renderToken;
    // Gebiet/Tag-Formular nur, wenn explizit geöffnet (step === 'filter')
    if (st.step === 'filter') { lastMapArea = ''; await renderSetup(el, winter, token); if (saved?.scroll && token === renderToken) { const sc = AP.$('#panelScroll'); if (sc) sc.scrollTop = saved.scroll; } return; }
    // Erster Besuch auf langsamem Netz: Der Katalog ist noch unterwegs. Das sagt die App, statt ein leeres Blatt zu zeigen.
    if (!AP.data.here()) el.innerHTML = `<div class="tl-check" role="status" style="margin-top:14px">${AP.ic('clock', 16)}<span>Touren werden geladen …</span></div><div class="skeleton sk-card"></div><div class="skeleton sk-card" style="margin-top:12px"></div>`;
    await WH.ready;
    norm();
    if (AP.app.view === 'discover') WH.circle(ring());
    const rg = reg(), h = hub(o);
    WH.layer(rg ? { sel: selSet(), outline: true } : null);

    const view = ['tours', 'sights', 'huts'].includes(st.view) ? st.view : 'tours';
    st.view = view;
    const inSights = view === 'sights', inHuts = view === 'huts';
    if (!kinds().some((k) => k[0] === st.kind) || st.kind === 'sights') st.kind = 'all';

    await AP.data.ready;
    if (winter && st.kind === 'snowfree') await AP.data.load('summer');
    if (winter && (['all', 'big', 'sport', 'speziell', 'skitour'].includes(st.kind) || highClimb())) await AP.data.load('ski');
    if (token !== renderToken) return;

    // Alle Funde in der gewählten Area sammeln (Mini-Spaziergänge unter 45 min ausfiltern!)
    await accReady;
    const inArea = (t) => (st.area ? st.area.contains(t.s) : inHere(o, t));
    const areaSights = AP.data.sights.filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter') && inRad(o, s.ll))
      .map((s) => ({ ...s, d: AP.dist(h.ll, s.ll) / 1000 })).sort((a, b) => (h.allCh ? (a.rank || 9) - (b.rank || 9) || a.d - b.d : a.d - b.d));
    const areaHuts = (AP.data.poi?.huts || []).filter((x) => inRad(o, [x[2], x[1]]))
      .map((x) => Object.assign([...x], { d: AP.dist(h.ll, [x[2], x[1]]) / 1000 })).sort((a, b) => a.d - b.d);
    const areaCams = await AP.webcams.nearby(h.ll, rg ? (rg.ids ? Math.min(250, Math.max(30, AP.dist([rg.bb[0], rg.bb[1]], [rg.bb[2], rg.bb[3]]) / 2000)) : 30) : RAD() >= 999 ? 250 : st.radius, 16).catch(() => []);
    if (token !== renderToken) return;
    const counts = { sights: areaSights, huts: areaHuts, cams: areaCams };

    syncDay();
    const dayInfo = days()[st.day] || days()[0];
    const nFlt = X.activeFilterCount();
    const home = AP.home(), dayLbl = `${dayInfo.top}, ${dayInfo.date}`;
    // Was gilt: Tag, in Regionen auch der Startort, dazu die gewählten Wünsche
    const sumTxt = [dayLbl, rg && home ? 'ab ' + home.name : '', X.mode() === 'auto' ? 'mit Auto' : X.mode() === 'oev' ? 'mit ÖV' : ''].filter(Boolean).join(' · ');
    const radAt = RADII.findIndex(([km]) => km >= st.radius), radTo = (k) => { const x = RADII[radAt + k]; return `<button type="button" data-rr="${x ? x[0] : ''}" aria-label="Umkreis ${k < 0 ? 'kleiner' : 'grösser'}" ${x ? '' : 'disabled'}>${AP.ic(k < 0 ? 'minus' : 'plus', 17)}</button>`; };
    const showFltBar = view === 'tours' && !(winter && st.kind === 'ski');
    el.innerHTML = `
      <h1 class="sr">Passende Touren</h1>
      <div class="res-bar">
        <button type="button" class="rb-main" id="editSetup" aria-label="Plan ändern: ${AP.esc(h.name)}, ${AP.esc(sumTxt)}">
          <span class="rb-ic">${AP.ic('compass', 19)}</span>
          <span class="grow"><b>${AP.esc(h.name)}</b><small class="fit">${sumTxt.split(' · ').map((x, i) => `<span>${i ? ' · ' : ''}${AP.esc(x)}</span>`).join('')}</small></span>
          <span class="rb-edit" title="Plan ändern"><span class="rb-et">Plan ändern</span>${AP.ic('edit', 16)}</span>
        </button>
        ${rg ? '' : home ? `<div class="rb-rad" role="group" aria-label="Umkreis">${radTo(-1)}<span><small>Umkreis</small><b class="num">${st.radius >= 999 ? 'ganze CH' : st.radius + ' km'}</b></span>${radTo(1)}</div>`
          : `<button type="button" class="rb-home" id="resHome" aria-label="Startort wählen">${AP.ic('home', 17)}<span>Startort</span></button>`}
      </div>
      ${byReg() && rg ? `<div class="res-regs" role="group" aria-label="Regionen">${regChips()}</div>` : ''}
      <div class="dz-nav" id="dzTabs" role="tablist">
        ${[['tours', st.kind === 'ski' && winter ? 'Skigebiete' : 'Routen'], ['sights', 'Ausflugsziele'], ['huts', 'Hütten']].map(([v, l]) => `<button type="button" role="tab" data-v="${v}" class="${view === v ? 'on' : ''}" aria-selected="${view === v}">${l}</button>`).join('')}
      </div>
      ${showFltBar ? filterUiHtml(winter) : ''}
      <div id="resWx"></div>
      <div id="dataNote"></div>
      <div id="fitNote"></div>
      <div id="resHead" class="res-head" aria-live="polite"></div>
      <div class="tlist" id="tlist"><div class="skeleton sk-card"></div></div>`;

    AP.$('#editSetup', el).onclick = () => { AP.haptic(6); X.toStep('filter'); };
    AP.$$('#dzTabs button', el).forEach((b) => (b.onclick = () => { st.view = b.dataset.v; save(); X.render(el); }));
    if (showFltBar) bindFilterUi(el);

    AP.$$('.rb-rad [data-rr]:not([disabled])', el).forEach((b) => (b.onclick = () => { AP.haptic(5); const km = +b.dataset.rr; st.radius = km; st.by = km >= 999 ? 'reg' : 'km'; st.regs = []; st.area = null; norm(); save(); ringFit = true; X.render(el); }));
    AP.$$('[data-rg]', el).forEach((b) => (b.onclick = () => { AP.haptic(5); regScroll = b.parentElement.scrollLeft; toggleReg(b.dataset.rg); st.area = null; save(); ringFit = true; X.render(el); }));
    { const rr = AP.$('.res-regs', el); if (rr) { rr.scrollLeft = regScroll; regScroll = 0; } }
    const rh = AP.$('#resHome', el); if (rh) rh.onclick = () => X.pickOrigin(() => { st.regs = []; X.placedHome(); ringFit = true; X.render(el); });
    resWx(el, o, token);
    if (inSights) return renderAreaSights(el, h, winter, counts, token);
    if (inHuts) return renderAreaHuts(el, h, counts);
    // In Touren: keine Stern-Orte oder Hütten-Pins auf der Karte, Fokus voll auf Touren!
    AP.map.showSights([]);
    AP.map.showHuts?.([]);
    if (winter && st.kind === 'ski') return renderSki(el, o, token);
    await AP.data.season().catch(() => {});
    await accReady;
    if (token !== renderToken) return;
    if (AP.data.lacks()) {
      const b = AP.$('#dataNote', el);
      if (b) { b.innerHTML = `<div class="late-bar">${AP.ic('info', 15)}<span>Ein Teil der Touren konnte nicht geladen werden. Prüfe das Netz.</span><button id="dataAgain">Nochmals</button></div>`; AP.$('#dataAgain', b).onclick = () => X.render(el); }
    }
    const { pool, exactS, relaxedMsg } = X.pool(o);
    X._relaxed = relaxedMsg;
    const date = AP.isoDate(X.date());
    // Liste nur neu ordnen, solange man noch nicht darin blättert (sonst springt sie unter dem Finger)
    const reading = () => { const sc = AP.$('#panelScroll'), hdr = AP.$('#resHead', el); return !!(sc && hdr && sc.scrollTop > hdr.offsetTop - 40); };
    const live = () => token === renderToken && el.isConnected;
    userScrolled = false;
    areaChip(el);

    // Fehlte das Wetter und ist es inzwischen wieder da, wird neu geprüft statt die unvollständige Liste gezeigt
    const late = isRestore && X._wxErr && !X._wxErr.wait && !!X._list?.all.some((r) => CK.facts(r.t, date).hours);
    if (late) X._list.all.forEach((r) => { CK.facts(r.t, date).wxErr = false; });
    // Zurück von einer Tour: dieselbe Liste an derselben Stelle, ohne neu zu suchen. Was inzwischen «Eher nicht» ist, fällt weg.
    if (isRestore && !late && X._list && X._list.sig === sig() && Date.now() - X._list.at < 30 * 60e3) {
      ({ all: X.all, bad: showBad } = X._list); results = X._list.results; X._relaxed = X._list.relaxed;
      X.all.forEach((r) => { if (CK.done(r.t, date)) rate(r); }); X.all = arrange(X.all);
      if (!showBad) results = results.filter((r) => !isBad(r));
      drawList(el, true); notes(el, date, X._wxErr);
      requestAnimationFrame(() => {
        const sc = AP.$('#panelScroll'); if (sc && saved.scroll) sc.scrollTop = saved.scroll;
        if (saved.cam && AP.map.gl && !AP.map.noGL && !(AP.app.camHandled && Date.now() - AP.app.camHandled < 4000)) AP.map.gl.jumpTo(saved.cam);
      });
      if (AP.home()) loadConnections(el, token, date);
      return;
    }

    // Sofort in Echtzeit Liste & Karte anzeigen; genaues Stundenwetter und Strassenzeiten ziehen flackerfrei nach
    const tl = AP.$('#tlist', el), waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
    const base = Promise.all([WH.load().catch(() => {}), CK.base()]);
    if (!WH.has(date) && !X._firstWxWait) { X._firstWxWait = 1; await Promise.race([base, waitMs(1200)]); }
    if (!live()) return;
    const hadSnow = !!AP.snowcover?.grid, hadAva = AP.avalanche.ready() || !winter;
    const pre = [];
    if (!(await inSlices(pool, (t) => pre.push(X.row(t, !!relaxedMsg && !exactS.has(t))), token))) return;
    X.all = arrange(pre);
    const sportyReq = highClimb() || ['sport', 'alpin', 'skitour'].includes(st.kind) || st.sac === 'T46';
    const goodPre = X.all.filter((r) => !isBad(r)).length;
    showBad = sportyReq && goodPre < 15 && X.all.length > goodPre;
    results = showBad ? X.all.slice(0, BATCH) : X.all.slice(0, BATCH).filter((r) => !isBad(r));
    drawList(el, isRestore);

    // Stundenwetter am höchsten Punkt und Sperrungen für die besten Kandidaten, gute rücken nach (js/check.js)
    let wxErr = null;
    const verify = async () => { const f = await CK.fill(X.all, date, BATCH, { rate, arrange, live }); if (live()) { X.all = f.list; wxErr = f.wxErr; } };
    const redo = () => { if (reading()) return refreshAll(el); results = X.all.slice(0, Math.max(BATCH, results.length)).filter((r) => CK.done(r.t, date) && (showBad || !isBad(r))); drawList(el, true); };
    const roads = async () => {
      const h = AP.home(); if (!h) return;
      for (let turn = 0; turn < 2; turn++) {
        const pts = new Map(); let top = 0;
        X.all.slice(0, 200).forEach((r, i) => { const p = AP.data.door(r.t); if (isBad(r) || !p || pts.size >= 50 || AP.cost.road(h.ll, p)) return; pts.set(p.join(), p); if (i < BATCH) top++; });
        if (!pts.size || (turn && top < 5)) return;
        await AP.cost.roads(h.ll, [...pts.values()]);
        if (!live() || !(await inSlices(X.all, (r) => { if (pts.has(AP.data.door(r.t)?.join())) rate(r); }, token))) return;
        X.all = arrange(X.all);
      }
    };
    let late2 = false; const way = roads().catch(() => {}).then(async () => { if (late2 && live()) { await verify(); if (live()) { redo(); keep(); } } });
    const job = Promise.race([way, waitMs(1500).then(() => { late2 = true; })]).then(verify);
    await job; if (!live()) return;
    redo(); keep(); notes(el, date, wxErr); CK.keep(results.slice(0, BATCH).map((r) => r.t), date);
    // Lawinen oder Schnee kamen erst jetzt: nachrechnen und, solange man noch nicht blättert, neu ordnen
    if (!hadSnow || !hadAva) base.then(async () => {
      if (!live() || !(await inSlices(X.all, (r) => { if (r.t.winter) r.snw = AP.snow.tour(r.t); rate(r); }, token))) return;
      X.all = arrange(X.all); await verify(); if (!live()) return;
      redo(); keep(); notes(el, date, wxErr); CK.keep(results.slice(0, BATCH).map((r) => r.t), date);
    }).catch(() => {});
    // Wetterdienst ausgelastet: Er sagt selbst, wann er wieder antwortet. Dann von allein nochmals fragen.
    if (wxErr?.wait) setTimeout(async () => { if (!live()) return; X.all.forEach((r) => { const f = CK.facts(r.t, date); if (!f.hours) f.wxErr = false; }); wxErr = null; await verify(); if (live()) { redo(); keep(); notes(el, date, wxErr); } }, wxErr.wait + 800);
    if (AP.home()) loadConnections(el, token, date);
  };
  const BATCH = 25;
  let showBad = false;
  // Liste merken, damit Zurück sofort wieder dort ist
  const keep = () => { X._list = { sig: sig(), at: Date.now(), all: X.all, results, bad: showBad, relaxed: X._relaxed }; };

  // ---------- Hinweise über der Liste: Netz, Tag, Saison ----------
  /* Der nächste Tag, an dem im gleichen Gebiet klar mehr passt. have = wie viele am gewählten Tag. ok = welches Urteil zählt.
     Gerechnet mit dem Wetter des Gebiets, darum nur als Tendenz. null, wenn kein Tag klar besser ist */
  function betterDay(ok, have = 0) {
    const ts = X.all.filter((r) => !r.far).slice(0, 160).map((r) => r.t); let best = null;
    for (let i = new Date().getHours() >= 10 ? 1 : 0; ts.length && i < 7; i++) {
      const iso = AP.isoDate(dayPlus(i)); if (i === (st.day || 0) || !WH.has(iso)) continue;
      const n = ts.filter((t) => ok(CK.guess(t, iso).l)).length;
      if (n >= Math.max(3, have * 2) && (!best || n > best.n * 1.5)) best = { i, iso, n };
    }
    return best;
  }
  const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
  // Häufigster Grund, warum es nicht passt
  const mainWhy = (rs) => { const c = {}; rs.forEach((r) => (r.vo?.red.length ? r.vo.red : r.vo?.why.slice(0, 1) || []).forEach((w) => { const k = w.replace(/[\d'’]+/g, '#'); (c[k] = c[k] || { n: 0, w }).n++; })); return Object.values(c).sort((a, b) => b.n - a.n)[0]?.w || ''; };
  // Listen ohne eigenes Urteil (Skigebiete, schöne Orte): Fehlt das Wetter, steht es darüber
  const wxOff = (el, go) => {
    AP.$('#tlist', el)?.insertAdjacentHTML('afterbegin', `<div class="late-bar soft" role="status" style="margin:0 0 10px">${AP.ic('info', 15)}<span>${AP.offTxt('Wetter')}.</span><button type="button" id="lwAgain">Nochmals</button></div>`);
    const b = AP.$('#lwAgain', el); if (b) b.onclick = () => { b.disabled = true; AP.netReset(); go(); };
  };
  const again = (el) => { const d = AP.isoDate(X.date()); X.all.forEach((r) => { CK.facts(r.t, d).wxErr = false; }); X.render(el); };
  function notes(el, date, wxErr) {
    X._wxErr = wxErr || null;
    const box = AP.$('#fitNote', el); if (!box) return;
    const bar = (ic, txt, id, btn, cls = '') => `<div class="late-bar ${cls}">${AP.ic(ic, 15)}<span>${txt}</span>${btn ? `<button type="button" id="${id}">${btn}</button>` : ''}</div>`;
    const out = [], winter = AP.settings.season === 'winter';
    // Fehlt das genaue Wetter, muss man das wissen: Das Urteil stützt sich dann auf das Wetter im Gebiet
    if (wxErr && navigator.onLine === false) out.push(bar('info', 'Kein Netz. Du siehst den letzten Stand, sobald das Netz zurück ist, geht es von allein weiter.', '', ''));
    else if (wxErr) {
      // Das Wetter im Gebiet ist nur ein Ersatz, wenn es für diesen Tag überhaupt da ist
      const area = WH.has(AP.isoDate(X.date()));
      out.push(wxErr.wait ? bar('info', area ? 'Der Wetterdienst ist gerade ausgelastet. Bis er wieder antwortet, gilt das Wetter im Gebiet.' : 'Der Wetterdienst ist gerade ausgelastet. Es geht gleich von allein weiter.', '', '') : bar('info', area ? 'Das genaue Wetter ist nicht erreichbar. Es gilt das Wetter im Gebiet.' : 'Das Wetter ist nicht erreichbar. Prüfe es vor dem Start.', 'wxAgain', 'Nochmals'));
    }
    if (winter && CK.avaFail && navigator.onLine !== false && X.all.length) out.push(bar('avalanche', 'Das Lawinenbulletin ist nicht erreichbar. Bleib auf gesicherten Wegen.', 'avAgain', 'Nochmals'));
    if (X._ovOff && navigator.onLine !== false && X.mode() !== 'auto') out.push(bar('train', 'Der Fahrplan ist nicht erreichbar. Fahrzeiten mit ÖV sind geschätzt.', 'ovAgain', 'Nochmals'));
    const good = X.all.filter((r) => !isBad(r)), fit = good.filter((r) => r.vo.l === 'g' && !r.far).length;
    if (X.all.length && !fit && good.length && good[0].v && !good[0].v.wait && good[0].v.l === 'y') {
      const b = betterDay((l) => l === 'g'), why = mainWhy(good.slice(0, 30));
      out.push(bar('info', `${cap(AP.trip.when(date))} passt hier keine Tour ohne Vorbehalt.${why ? ` Meistens: ${AP.esc(why)}.` : ''}`, 'fitDay', b ? `${cap(AP.trip.when(b.iso).replace(/^am /, ''))} zeigen` : ''));
      if (b) box._day = b.i;
    }
    // Sommertouren im Winter: einmal klar sagen, mit direktem Weg zu den Wintertouren
    if (!winter && X.all.length && X.all.slice(0, 60).filter((r) => AP.data.offSeason(r.t, X.date())).length > Math.min(60, X.all.length) / 3) out.push(bar('snow', 'Sommerwege sind jetzt oft verschneit', 'toWinter', 'Wintertouren'));
    // Höchstens zwei Hinweise, sonst liest sie niemand
    box.innerHTML = out.slice(0, 2).join('');
    const on = (id, fn) => { const b = AP.$('#' + id, box); if (b) b.onclick = () => { AP.haptic(6); fn(b); }; };
    on('wxAgain', () => again(el));
    on('avAgain', () => again(el));
    on('ovAgain', () => X._ovAgain?.());
    on('fitDay', () => { X.setDay(box._day); X.render(el); });
    on('toWinter', () => { AP.setup.season('winter'); X.render(el); });
  }
  // Arbeit in Scheiben von höchstens 9 ms. false = inzwischen eine andere Ansicht
  async function inSlices(list, fn, tok) {
    let t0 = performance.now();
    for (const x of list) {
      fn(x);
      if (performance.now() - t0 > 9) { await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); if (tok !== renderToken) return false; t0 = performance.now(); }
    }
    return tok === renderToken;
  }
  // Karte auf den neusten Stand bringen. Foto, Platz und Handgriffe bleiben, darum flackert nichts.
  function refresh(c, r, i) {
    const tmp = document.createElement('div'); tmp.innerHTML = cardHtml(r, i);
    ['.tc-num', '.tc-wx', '.t-verdict', '.t-facts', '.t-more', '.t-ov'].forEach((q) => {
      const n = AP.$(q, tmp), o = AP.$(q, c);
      if (n && o) { if (n.outerHTML !== o.outerHTML) o.replaceWith(n); } else if (o) o.remove(); else if (n) (q === '.tc-wx' ? AP.$('.tc-num', c) : AP.$('.tc-body', c).lastElementChild)?.after(n);
    });
  }
  const cardOf = (el, r) => AP.$(`.tcard[data-key="${CSS.escape(r.t.key)}"]`, el);
  const refreshAll = (el) => results.forEach((r, i) => { const c = cardOf(el, r); if (c) refresh(c, r, i); });

  // Wetterbild eines Tages für den eingestellten Plan (Region, mehrere Regionen oder Gebiet des Startorts).
  // Alle Tagesleisten nehmen dieses Bild, damit derselbe Tag überall gleich aussieht.
  X.dayPic = (d) => { const g = reg(), many = g?.ids; return WH.dayPic(d, many ? null : g?.id || (ring() ? WH.of(AP.home().ll) : null), many); };

  // ---------- Wetter der nächsten Tage im Gebiet: Tag direkt wechseln, sonnigere Gebiete daneben ----------
  async function resWx(el, o, token) {
    try { await WH.load(); } catch { return; }
    const box = AP.$('#resWx', el); if (!box || token !== renderToken) return;
    const iso = AP.isoDate(X.date()), many = reg()?.ids ? WH.rank(iso).filter((x) => reg().ids.has(x.r.id)) : null;
    const r = many ? many[0]?.r : reg() || (st.where === 'near' && AP.home() ? WH.get(WH.of(AP.home().ll)) : null);
    const go = (id) => { AP.haptic(6); pickReg(id); st.area = null; save(); const sc = AP.$('#panelScroll'); if (sc) sc.scrollTop = 0; X.render(el); };
    const chips = (list) => list.map((x) => `<button type="button" class="km-pill sm" data-go-reg="${x.r.id}">${WH.icon(x.w)}${AP.esc(x.r.n)} <b class="num">${Math.round(x.w.sun)} h</b></button>`).join('');
    if (!WH.has(iso)) return;
    if (r) {
      const alt = many ? [] : WH.better(r.id, iso, 3); // die anderen gewählten Regionen stehen mit ihrem Wetter schon in der Zeile darüber
      box.innerHTML = `<div class="res-wx"><div class="rw-h"><b>${st.where === 'near' ? 'Wetter ' : ''}${AP.esc(r.n)}${many ? ' <small>am schönsten von deinen Regionen</small>' : ''}</b><button type="button" class="wh-more" id="rwMore">Details</button></div>${WH.weekHtml(r.id, iso)}${alt.length ? `<div class="wh-alt"><span>Sonniger:</span>${chips(alt)}</div>` : ''}</div>`;
      AP.$('#rwMore', box).onclick = () => WH.detail(r.id, iso);
      AP.$$('[data-whd]', box).forEach((b) => (b.onclick = () => { AP.haptic(5); if (+b.dataset.whd === st.day) return WH.detail(r.id, iso); setDay(+b.dataset.whd); save(); X.render(el); }));
    } else {
      const top = WH.rank(iso).filter((x) => WH.nice(x.w)).slice(0, 6);
      if (!top.length) return;
      box.innerHTML = `<div class="res-wx one"><div class="wh-alt"><span>${AP.fmtDay(X.date()).split(',')[0]} am schönsten:</span>${chips(top)}</div></div>`;
    }
    AP.$$('[data-go-reg]', box).forEach((b) => (b.onclick = () => go(b.dataset.goReg)));
  }

  // ---------- Skigebiete ----------
  async function renderSki(el, o, token) {
    const ski = await AP.data.skiAreas().catch(() => null);
    if (!ski) { if (token === renderToken) AP.$('#tlist', el).innerHTML = '<div class="card muted">Die Skigebiete konnten gerade nicht geladen werden. Bitte nochmals versuchen.</div>'; return; }
    const home = AP.home(), car = X.mode() === 'auto';
    const date = AP.isoDate(X.date());
    let list = ski.map((r) => ({ name: r[0], region: AP.data.skiReg(r), ll: [r[3], r[2]], min: r[4], max: r[5], km: r[6], station: r[7], url: r[8] }))
      .map((r) => { const km = AP.dist(o.ll, r.ll) / 1000; return { ...r, d: km, est: Math.round(car ? 8 + 1.3 * km : 18 + 1.3 * km) }; });
    // Mit Ort: die im Umkreis, sonst die nächsten. Ganze Schweiz: die grössten zuerst.
    let skiHead;
    const rg = reg();
    const inTxt = rg ? (rg.ids ? 'in deinen Regionen' : 'in der Region ' + rg.n) : '';
    if (rg) {
      const inR = list.filter((r) => inReg(rg, WH.of(r.ll))).sort((a, b) => (b.km || 0) - (a.km || 0));
      list = inR.length ? inR.slice(0, 24) : list.sort((a, b) => AP.dist(rg.c, a.ll) - AP.dist(rg.c, b.ll)).slice(0, 8);
      skiHead = inR.length ? `${inR.length} ${inR.length === 1 ? 'Skigebiet' : 'Skigebiete'} ${inTxt}` : `Keines ${inTxt}, die nächsten ${list.length}`;
    } else if (!home || RAD() >= 999) { list = list.sort((a, b) => (b.km || 0) - (a.km || 0)).slice(0, 20); skiHead = `Die ${list.length} grössten von ${ski.length} Skigebieten`; }
    else {
      list.sort((a, b) => a.d - b.d);
      const inR = list.filter((r) => r.d <= st.radius);
      list = (inR.length ? inR : list).slice(0, inR.length ? 20 : 8);
      skiHead = inR.length ? `${inR.length} ${inR.length === 1 ? 'Skigebiet' : 'Skigebiete'} im Umkreis` : `Keines im Umkreis ${st.radius} km, die nächsten ${list.length}`;
    }
    let noWx = false;
    const draw = () => {
      if (token !== renderToken || !AP.$('#tlist', el) || !AP.$('#resHead', el)) return;
      AP.$('#resHead', el).innerHTML = `<b>${skiHead}</b><span class="muted">${home && !rg && RAD() < 999 ? 'nächste zuerst' : rg && /^Keines/.test(skiHead) ? 'nächste zuerst' : 'nach Pistenkilometern'}</span>`;
      AP.$('#tlist', el).innerHTML = list.length ? list.map((r, i) => `
        <div class="tcard" data-key="ski:${i}" data-ski-open="${i}">
          ${r.wx?.code != null ? `<div class="t-wx">${AP.wxIcon(r.wx.code)}<span class="num">${Math.round(r.wx.tmax)}°</span></div>` : ''}
          <div class="t-title"><span class="t-rank">${i + 1}</span>${AP.esc(r.name)}</div>
          <div class="t-from">${AP.esc(r.region)} · ${r.max ? `${AP.fmtNum(r.min)} bis ${AP.fmtNum(r.max)} m` : `auf ca. ${AP.fmtNum(r.min)} m`}${r.km ? ` · ${r.km} km Pisten` : ''}</div>
          ${r.sn ? `<div class="ski-snow">${AP.ic('snow', 15)}<span><b>${Math.round(r.sn.cm)} cm</b> Schnee gemessen in ${AP.esc(r.sn.name)}${r.sn.ele ? ` (${AP.fmtNum(r.sn.ele)} m)` : ''}</span></div>` : ''}
          ${r.wx?.snow != null ? `<div class="t-stats num"><span>${AP.ic('snow')}${r.wx.snow > 0 ? `${Math.round(r.wx.snow)} cm Neuschnee erwartet` : 'kein Neuschnee erwartet'}</span><span>${AP.ic('wind')}Böen ${Math.round(r.wx.gust ?? 0)} km/h</span></div>` : ''}
          <div class="t-ov ${r.conn || car || !home || r.connErr ? '' : 'loading'}">${AP.ic(car ? 'car' : home ? 'train' : 'pin')}<span class="grow">${!home ? `Station ${AP.esc(r.station)}` : car ? `ca. <b class="num">${AP.fmtMin(r.est)}</b> mit dem Auto` : r.conn ? `Ab ${AP.esc(o.name)} <b class="num">${AP.fmtMin(r.conn.min)}</b> · ${r.conn.transfers ? r.conn.transfers + '× umsteigen' : 'direkt'}` : `ca. ${AP.fmtMin(r.est)} Anreise`}</span><span class="muted">${!home ? '' : car ? `${Math.round(r.d)} km` : `bis ${AP.esc(r.station)}`}</span></div>
          <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
            ${AP.extA(AP.place?.skiTicketUrl ? AP.place.skiTicketUrl(r.name, r.url) : r.url, `${AP.ic('external', 16)} Ticket kaufen`, 'btn sm primary grow')}
            ${r.url ? AP.extA(r.url, `${AP.ic('ski', 16)} Pisten & Lifte`, 'btn sm grow') : ''}
            ${car && home ? `<a class="btn sm grow" href="https://www.google.com/maps/dir/?api=1&origin=${o.ll[1]},${o.ll[0]}&destination=${r.ll[1]},${r.ll[0]}&travelmode=driving" target="_blank" rel="noopener">${AP.ic('car', 16)} Navigation</a>` : `<a class="btn sm grow" href="${AP.transit.sbbLink(home ? home.name : '', r.station, date, '07:30')}" target="_blank" rel="noopener">${AP.ic('train', 16)} Fahrplan</a>`}
            <button class="btn sm" data-ski="${i}" aria-label="Auf Karte">${AP.ic('map', 16)}</button>
          </div>
        </div>`).join('') : `<div class="card"><b>Kein Skigebiet gefunden</b><p class="muted">Wähle unter Filter einen anderen Ort oder einen grösseren Umkreis.</p></div>`;
      AP.$$('[data-ski]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); AP.panel.set('peek'); AP.map.flyTo(list[+b.dataset.ski].ll, 12); }));
      AP.$$('[data-ski-open]', el).forEach((c) => (c.onclick = (e) => { if (e.target.closest('a,button')) return; X.openSki(list[+c.dataset.skiOpen]); }));
      // Nummern auf der Karte wie bei den Touren, Liste und Karte gehören zusammen
      skiItems = new Map(list.map((r, i) => [`ski:${i}`, { key: `ski:${i}`, s: r.ll, r }]));
      const key = AP.map.hlKey;
      AP.map.showTours([], { numbered: [...skiItems.values()] });
      AP.map.hlKey = null;
      syncMap(AP.$('#tlist', el), key);
      if (noWx) wxOff(el, wx);
    };
    const wx = async () => {
      try {
        const w = await AP.weather.daily(list.map((r) => ({ ll: r.ll, ele: r.max || r.min })), date);
        list.forEach((r, i) => { if (w[i]?.code != null) r.wx = w[i]; });
        noWx = false;
      } catch { noWx = true; }
      draw();
    };
    draw();
    if (!list.length) return;
    // gemessener Schnee in der Nähe jedes Skigebiets
    AP.snow.near(o.ll, 1, 1).catch(() => []).then(() => {
      if (token !== renderToken || !AP.snow.list.length) return;
      list.forEach((r) => { const s = AP.snow.list.map((x) => ({ ...x, d: AP.dist(r.ll, x.ll) })).filter((x) => x.d < 15000 && x.cm > 0).sort((a, b) => a.d - b.d)[0]; if (s) r.sn = s; });
      draw();
    });
    // Skigebiete und Pisten auf der Karte zeigen
    if (AP.map.overlays.ski === false) { AP.map.overlays.ski = true; AP.store.set('overlays6', AP.map.overlays); AP.map.applyOverlays(); }
    X.fitOverview = (dur = 420) => AP.map.fit(list.slice(0, 12).map((r) => r.ll).concat(home && !rg && RAD() < 999 ? [o.ll] : []), { maxZoom: 11.6, duration: dur });
    X.fitOverview();
    await wx();
    if (token !== renderToken) return;
    const time = st.day === 0 && new Date().getHours() >= 7 ? AP.fmtTime(new Date()) : '07:30';
    if (!home || car) return;
    const from = await AP.transit.originStop(home).catch(() => null);
    for (const r of list.slice(0, 8)) {
      if (token !== renderToken) return;
      try { const cs = from ? await AP.transit.connections(from.id, r.station, { date, time, limit: 3 }) : []; r.conn = cs.sort((a, b) => a.min - b.min)[0]; } catch {}
      if (!r.conn) r.connErr = true;
      if (token === renderToken) draw();
    }
    if (token === renderToken) { list.forEach((r) => { if (!r.conn) r.connErr = true; }); draw(); }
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

  // Welcher einzelne Filter verhindert Treffer? Für jeden zählen, was ohne ihn übrig bleibt
  function lessFilters() {
    const trNm = { oev: 'Mit ÖV', nolift: 'Ohne Bergbahn', train: 'Bahn', boat: 'Schiff', cable: 'Bergbahn', bus: 'Bus' };
    const chNm = { pano: 'Panorama / Gipfel', water: 'See / Wasser', hut: 'Einkehr' };
    const F = [
      ...(st.tr || []).map((k) => ({ label: trNm[k] || k, set: { tr: st.tr.filter((x) => x !== k) } })),
      ...(st.chars || []).map((k) => ({ label: chNm[k] || k, set: { chars: st.chars.filter((x) => x !== k) } })),
      st.sac && st.sac !== 'any' && { label: 'SAC ' + st.sac, set: { sac: 'any' } },
      st.rt !== 'any' && { label: RT.find((x) => x[0] === st.rt)?.[1], set: { rt: 'any', round: false } },
      st.climb !== 'any' && { label: CLIMB.find((x) => x[0] === st.climb)?.[1] + ' Aufstieg', set: { climb: 'any' } },
      st.maxRide !== 'any' && { label: `max. ${st.maxRide} min ÖV`, set: { maxRide: 'any' } },
      st.maxChf !== '' && st.maxChf != null && { label: +st.maxChf <= 0 ? 'GA gratis' : `max. CHF ${st.maxChf}`, set: { maxChf: '' } },
      st.budget !== 'any' && { label: BUDGET.find((x) => x[0] === st.budget)?.[1], set: { budget: 'any' } },
      st.km !== 'any' && { label: KM_FLT.find((x) => x[0] === st.km)?.[1], set: { km: 'any' } },
      st.dur !== 'any' && { label: DUR.find((x) => x[0] === st.dur)?.[1], set: { dur: 'any' } },
      totTxt() && { label: totTxt(), set: { tot: 'any' } },
      st.kind !== 'all' && { label: kinds().find((x) => x[0] === st.kind)?.[1], set: { kind: 'all' } }
    ].filter((x) => x && x.label);
    if (F.length < 2) return [];
    const o = AP.settings.origin, inA = (t) => (st.area ? st.area.contains(t.s) : inHere(o, t)), out = [], src = allTours();
    for (const f of F) {
      const keep = Object.fromEntries(Object.keys(f.set).map((k) => [k, st[k]]));
      Object.assign(st, f.set);
      let n = 0; try { n = src.filter((t) => wanted(t) && inA(t)).length; } catch {}
      Object.assign(st, keep);
      if (n) out.push({ ...f, n });
    }
    return out.sort((a, b) => b.n - a.n);
  }
  // Statt Karten: ehrlich sagen, dass nichts passt, und den besten Weg weiter zeigen
  function noneCard(el, bad, day) {
    const c = document.createElement('div'); c.className = 'card tl-none';
    if (!X.all.length) {
      const less = lessFilters();
      c.innerHTML = `<b>Keine passende Tour gefunden</b><p class="muted">${st.area ? 'In diesem Kartenausschnitt passt keine Tour. Verschiebe die Karte oder zeige wieder alle Touren.' : less.length ? 'Alles zusammen gibt es nicht. Mit einem Wunsch weniger klappt es:' : RAD() < 999 ? 'Erweitere den Umkreis oder nimm Filter weg.' : 'Nimm Filter weg, dann erscheinen wieder Touren.'}</p>${less.length ? `<div class="less-f">${less.map((x, i) => `<button type="button" class="chip sm" data-less="${i}">ohne «${AP.esc(x.label)}» <span class="num muted">${AP.fmtNum(x.n)}</span></button>`).join('')}</div>` : ''}<div class="row tl-act">${st.area ? `<button class="btn sm primary" id="areaOff">Alle Touren zeigen</button>` : st.radius < 999 && AP.home() ? `<button class="btn sm primary" id="widRad">Umkreis erweitern</button>` : ''}<button class="btn sm ghost" id="rstFlt">Filter zurücksetzen</button></div>`;
      AP.$$('[data-less]', c).forEach((b) => (b.onclick = () => { Object.assign(st, less[+b.dataset.less].set); save(); X.render(el); }));
    } else {
      // Es gibt Touren, aber an diesem Tag rät die App von allen ab
      const b = betterDay((l) => l !== 'r'), why = mainWhy(X.all.slice(0, 60)), late = (st.day || 0) === 0 && X.all.slice(0, 60).filter((r) => r.vo?.why.includes('heute zu spät')).length > 20;
      c.innerHTML = `<b>${late ? 'Für heute ist es zu spät' : `${cap(day)} passt hier keine Tour`}</b><p class="muted">${late ? 'Alle Touren hier würden im Dunkeln enden.' : `Die App rät von allen ${AP.fmtNum(bad)} Touren ab.${why ? ` Häufigster Grund: ${AP.esc(why)}.` : ''}`}${b ? ` Besser ist es ${AP.trip.when(b.iso)}.` : late ? '' : ' Auch an den nächsten Tagen wird es hier nicht klar besser. Versuche ein anderes Gebiet.'}</p>
        <div class="row tl-act">${b ? `<button class="btn sm primary" id="noneDay">${cap(AP.trip.when(b.iso).replace(/^am /, ''))} zeigen</button>` : late ? '<button class="btn sm primary" id="noneDay">Morgen zeigen</button>' : AP.home() && !reg() && st.radius < 999 ? '<button class="btn sm primary" id="widRad">Umkreis erweitern</button>' : '<button class="btn sm primary" id="noneReg">Anderes Gebiet wählen</button>'}<button class="btn sm ghost" id="noneAll">Trotzdem zeigen</button></div>`;
      const on = (id, fn) => { const x = AP.$('#' + id, c); if (x) x.onclick = () => { AP.haptic(6); fn(); }; };
      on('noneDay', () => { X.setDay(b ? b.i : 1); X.render(el); });
      on('noneReg', () => X.toStep('filter'));
      on('noneAll', () => { showBad = true; results = X.all.slice(0, BATCH); drawList(el, true); });
    }
    const wr = AP.$('#widRad', c); if (wr) wr.onclick = () => { wider(); norm(); save(); X.render(el); };
    const ao = AP.$('#areaOff', c); if (ao) ao.onclick = () => { st.area = null; st.areaName = null; X.render(el); };
    const rf = AP.$('#rstFlt', c); if (rf) rf.onclick = () => { X.resetFilters(); X.render(el); };
    return c;
  }
  function drawList(el, keepMap) {
    const list = AP.$('#tlist', el), head = AP.$('#resHead', el);
    if (!list) return;
    const good = X.all.filter((r) => !isBad(r)).length, bad = X.all.length - good, day = AP.trip.when(AP.isoDate(X.date()));
    const nShownTotal = showBad ? X.all.length : good;
    // Der Knopf zählt alle passenden Routen, die Liste zeigt die am gewählten Tag machbaren: beide Zahlen nennen
    const nTxt = () => (nShownTotal < X.all.length ? `${AP.fmtNum(nShownTotal)} von ${AP.fmtNum(X.all.length)} Routen` : nShownTotal === 1 ? '1 Route gefunden' : `${AP.fmtNum(nShownTotal)} Routen gefunden`);
    const nFlt = X.activeFilterCount();
    const dfpCnt = AP.$('#dfpLiveCount', el);
    if (dfpCnt) dfpCnt.textContent = nTxt();
    const anyFlt2 = X.hasAnyFilter();
    head.innerHTML = results.length || anyFlt2 ? `<div class="rh-count"><b>${nTxt()}${st.area ? ' hier' : ''}</b></div><div class="row" style="gap:6px"><button type="button" class="map-peek-pill" id="dzMapPeek">${AP.ic('map', 16)} Karte</button><button type="button" class="sort-btn" id="dzSort" title="Reihenfolge ändern">${st.sort === 'travel' ? 'Nächste zuerst' : 'Beste zuerst'} ${AP.ic('swap', 13)}</button></div>` : '';
    const rr = AP.$('#resReset', head); if (rr) rr.onclick = () => { AP.haptic(6); X.resetAll(); AP.toast('Alle Filter zurückgesetzt'); X.render(el); };
    const so = AP.$('#dzSort', head); if (so) so.onclick = () => {
      AP.haptic(5);
      st.sort = st.sort === 'travel' ? 'best' : 'travel'; save();
      AP.toast(st.sort === 'travel' ? 'Kürzeste Anreise zuerst' : 'Was am besten passt, zuerst');
      const sc = AP.$('#panelScroll'); if (sc) sc.scrollTop = 0;
      X.render(el);
    };
    const mp = AP.$('#dzMapPeek', head);
    if (mp) mp.onclick = () => AP.panel.set(AP.panel.get() === 'peek' ? 'half' : 'peek');
    // Schon gezeichnete Karten bleiben stehen (mit Foto), nur neue kommen dazu
    const old = new Map(AP.$$('.tcard[data-key]', list).map((c) => [c.dataset.key, c])), fresh = [];
    const make = (r, i) => { const tmp = document.createElement('div'); tmp.innerHTML = cardHtml(r, i); fresh.push(tmp.firstElementChild); return tmp.firstElementChild; };
    const nodes = results.map((r, i) => { const c = old.get(r.t.key); if (c) { refresh(c, r, i); return c; } return make(r, i); });
    const note = document.createElement('div'); note.className = 'tl-note';
    note.innerHTML = X._relaxed ? `<div class="late-bar soft"><span>${AP.esc(X._relaxed)}</span></div>`
      : results.length && !st.area && good < 8 && RAD() < 999 && AP.home() && !reg() ? `<div class="late-bar soft"><span>Nur ${good === 1 ? 'eine Tour passt' : `${good} Touren passen`} im Umkreis von ${st.radius} km</span><button id="widRad2">Umkreis erweitern</button></div>` : '';
    const foot = document.createElement('div'); foot.className = 'tl-foot';
    list.replaceChildren(note, ...(results.length ? nodes : [noneCard(el, bad, day)]), foot);
    const wr2 = AP.$('#widRad2', list); if (wr2) wr2.onclick = () => { wider(); norm(); save(); X.render(el); };
    // Ende der Liste: weitere Touren kommen beim Blättern von selbst dazu, jede vorher geprüft
    const tok = renderToken, left = () => { const seen = new Set(results); return X.all.filter((r) => !seen.has(r) && (showBad || !isBad(r))); };
    let busy = false;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more(); }, { root: AP.$('#panelScroll'), rootMargin: '900px' });
    const footer = () => {
      const n = left().length, nb = X.all.filter(isBad).length;
      foot.innerHTML = n ? `<button type="button" class="btn block" id="moreTours">${AP.ic('plus', 18)} Weitere Touren</button>`
        : !showBad && nb && results.length ? `<button type="button" class="btn block ghost" id="badTours">${nb === 1 ? 'Eine Tour passt' : `${AP.fmtNum(nb)} Touren passen`} ${day} eher nicht. Trotzdem zeigen</button>` : '';
      const m = AP.$('#moreTours', foot), b = AP.$('#badTours', foot);
      if (m) { m.onclick = more; io.observe(foot); } else io.disconnect();
      if (b) b.onclick = () => { AP.haptic(5); showBad = true; more(); };
    };
    async function more() {
      if (busy || tok !== renderToken || !list.isConnected) return;
      const add = left().slice(0, BATCH); if (!add.length) return footer();
      busy = true;
      const m = AP.$('#moreTours', foot); if (m) { m.disabled = true; m.textContent = 'Weitere Touren werden geprüft …'; }
      const iso = AP.isoDate(X.date()); await CK.load(add.map((r) => r.t), iso);
      if (tok !== renderToken) return;
      add.forEach(rate);
      const ok = add.filter((r) => showBad || !isBad(r)), i0 = results.length; results = results.concat(ok); fresh.length = 0;
      ok.forEach((r, k) => foot.before(make(r, i0 + k)));
      bindCards(fresh); watchPhotos(fresh); fresh.forEach((c) => syncIo?.observe(c));
      const hb = AP.$('b', head); if (hb) hb.textContent = nTxt();
      keep(); drawMap(); busy = false; footer();
      if (!ok.length) more();
    }
    footer();
    // 3.89: Klare Übersicht aller Routen — KEIN wildes Reinzoomen beim Scrollen oder Überfahren!
    const near = results.filter((r) => !r.far);
    const overviewPts = (near.length >= 3 ? near : results).slice(0, 24).flatMap((r) => [r.t.s, r.t.e].filter(Boolean));
    const fitOverview = (dur = 680) => {
      if (overviewPts.length && AP.map.gl && !AP.map.noGL) {
        AP.map.fit(overviewPts, { maxZoom: 11.4, duration: dur, pad: 24 });
      }
    };
    X.fitOverview = fitOverview;
    const canHover = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
    const bindCards = (cards) => cards.forEach((b) => {
      const numBtn = AP.$('[data-focus-key]', b);
      if (numBtn) numBtn.onclick = (e) => {
        e.stopPropagation();
        AP.haptic(6);
        const t = AP.data.get(b.dataset.key);
        if (!t) return;
        const idx = results.findIndex((r) => r.t.key === t.key);
        AP.$$('.tcard.hl', list).forEach((c) => c !== b && c.classList.remove('hl'));
        b.classList.add('hl');
        AP.map.hlTour(t, { pan: false, num: idx >= 0 ? idx + 1 : null });
        if (AP.map.gl && !AP.map.noGL) {
          const pts = t.g?.length ? t.g : [t.s, t.e].filter(Boolean);
          if (pts.length) AP.map.fitRoute(pts, { duration: 850 });
        }
      };
      b.onclick = () => { AP.tour.open(b.dataset.key, { fromDiscover: true }); };
      if (canHover) b.onmouseenter = () => {
        const t = AP.data.get(b.dataset.key);
        if (!t) return;
        const idx = results.findIndex((r) => r.t.key === t.key);
        AP.map.hlTour(t, { pan: false, num: idx >= 0 ? idx + 1 : null });
      };
    });
    bindCards(AP.$$('.tcard[data-key]', list));
    // Fotos für ALLE sichtbaren Tour-Karten beim Scrollen nachladen (exakte Namenssuche + 500px!)
    function watchPhotos(cards) { cards.forEach((c) => { const v = AP.$('[data-thumb]', c); if (v) { if (photoIo) photoIo.observe(v); else loadTourPhoto(v); } }); }
    const loadTourPhoto = (cov) => {
      if (!cov || cov.dataset.loaded) return;
      cov.dataset.loaded = '1';
      const t = AP.data.get(cov.dataset.thumb);
      if (!t) return;
      AP.street?.thumbFor?.(highPoint(t), t.name, { region: t.r, from: t.from, winter: t.winter, seed: t.key }).then((url) => {
        if (!url || !cov.isConnected || cov.querySelector('img')) return;
        const img = document.createElement('img');
        img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('ok');
        img.onerror = () => img.remove();
        img.src = url;
        if (img.complete && img.naturalWidth) img.classList.add('ok');
        cov.prepend(img);
      });
    };
    const tCovs = AP.$$('[data-thumb]', list);
    // Die ersten 4 Fotos sofort laden, den Rest beim Blättern
    photoIo?.disconnect();
    photoIo = new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) { photoIo.unobserve(e.target); loadTourPhoto(e.target); } }); }, { root: AP.$('#panelScroll'), rootMargin: '400px' });
    tCovs.forEach((c, i) => (i < 4 ? loadTourPhoto(c) : photoIo.observe(c)));
    // 4.10: Auf der Karte nicht nur die oberen 24 zeigen, sondern bis zu 240 räumlich verteilte passende Touren (plus die Top-24 nummeriert)
    const key = AP.map.hlKey;
    function drawMap() {
      const top = results.slice(0, 24).map((r) => r.t);
      const shown = top.slice();
      const seenK = new Set(top.map((t) => t.key));
      const cells = new Map();
      for (const r of results.slice(24)) {
        if (shown.length >= 240) break;
        const t = r.t;
        if (!t?.s || seenK.has(t.key)) continue;
        const ck = `${Math.floor(t.s[0] * 14)},${Math.floor(t.s[1] * 14)}`;
        const cnt = cells.get(ck) || 0;
        if (cnt >= 3) continue;
        cells.set(ck, cnt + 1);
        seenK.add(t.key);
        shown.push(t);
      }
      AP.map.showTours(shown, { numbered: top });
    }
    drawMap();
    AP.map.hlKey = null;
    syncMap(list, key);
    if (keepMap || st.area) return;
    if (AP.app.tab === 'discover') { const g = ringFit && ring(), rg = ringFit && !g && reg(); ringFit = false; if (g) fitRing(g); else if (rg) AP.map.fit([[rg.bb[0], rg.bb[1]], [rg.bb[2], rg.bb[3]]], { duration: 480 }); else fitOverview(420); }
  }

  // Liste und Karte gehören zusammen: die Tour oben in der Liste leuchtet auf der Übersichtskarte hell auf — OHNE wegzuzoomen!
  let photoIo = null;
  let syncIo = null, userScrolled = false, skiItems = new Map();
  const getItem = (k) => (k?.startsWith('ski:') ? skiItems.get(k) : AP.data.get(k));
  X.openSki = (r) => r && AP.app.go('place', { ll: r.ll, name: r.name, ele: r.max || r.min, type: 'ski' });
  X.skiItem = (k) => skiItems.get(k);
  function syncMap(list, keepKey) {
    syncIo?.disconnect();
    const root = AP.$('#panelScroll');
    if (!('IntersectionObserver' in window) || !root) return;
    const seen = new Map();
    const idxOfCard = (c) => { const n = AP.$('.tc-num', c); return n ? parseInt(n.textContent, 10) || null : null; };
    syncIo = new IntersectionObserver((es) => {
      es.forEach((e) => seen.set(e.target, e.isIntersecting));
      if (AP.app.view !== 'discover') return;
      const first = AP.$$('.tcard[data-key]', list).find((c) => seen.get(c));
      const t = first && getItem(first.dataset.key);
      if (t && t.key !== AP.map.hlKey) {
        AP.$$('.tcard.hl', list).forEach((c) => c !== first && c.classList.remove('hl'));
        first.classList.add('hl');
        // 3.89: Nur ruhig hervorheben (mit Name + Nummer auf der Karte), Kamera bleibt stabil auf der Übersicht!
        clearTimeout(syncMap.t);
        syncMap.t = setTimeout(() => {
          if (AP.app.view !== 'discover' || !first.isConnected) return;
          AP.map.hlTour(t, { pan: false, num: idxOfCard(first) });
        }, 110);
      }
    }, { root, rootMargin: '-22% 0px -55% 0px' });
    AP.$$('.tcard[data-key]', list).forEach((c) => syncIo.observe(c));
    if (!root._apScroll) { root._apScroll = true; root.addEventListener('scroll', () => { userScrolled = true; }, { passive: true }); }
    // gleich zu Beginn die beste Tour hervorheben (oder die vorher markierte behalten)
    const c0 = (keepKey && AP.$(`.tcard[data-key="${CSS.escape(keepKey)}"]`, list)) || AP.$('.tcard[data-key]', list), t0 = c0 && getItem(c0.dataset.key);
    if (t0) { AP.$$('.tcard.hl', list).forEach((c) => c.classList.remove('hl')); c0.classList.add('hl'); AP.map.hlTour(t0, { pan: false, num: idxOfCard(c0) }); }
  }
  // Blatt nach unten gewischt: wieder die Übersicht aller Vorschläge zeigen (nicht nur die eine Route)
  AP.on('panel', (sn) => {
    if (AP.app.view !== 'discover' || AP.wide() || !(sn === 'peek' || sn === 'hidden') || !X.fitOverview) return;
    setTimeout(() => { if (AP.app.view === 'discover' && /peek|hidden/.test(AP.panel.get())) X.fitOverview(520); }, 320);
  });
  // Nummer auf der Karte angetippt: Karte in der Liste zeigen
  AP.on('tour:focus', (key) => {
    const c = AP.$(`#tlist .tcard[data-key="${CSS.escape(key)}"]`); if (!c) return;
    if (AP.panel.get() === 'peek') AP.panel.set('half');
    c.scrollIntoView({ behavior: 'smooth', block: 'center' });
    c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1200);
  });

  let wayIo = null;
  // Netz wieder da: Was gefehlt hat, holt die Liste von allein nach
  window.addEventListener('online', () => setTimeout(() => {
    if (AP.app.view !== 'discover' || st.step !== 'results') return;
    if (X._wxErr && !X._wxErr.wait) return AP.$('#fitNote') && again(AP.$('#view'));
    X._ovAgain?.();
  }, 1200));
  AP.on('abo', () => { if (AP.app.view === 'discover' && st.step === 'results') X.render(AP.$('#view')); });
  async function loadConnections(el, token, date) {
    const o = AP.home();
    X._ovOff = false;
    if (!o) return;
    let from = await AP.transit.originStop(o).catch(() => null);
    if (token !== renderToken) return;
    // nur die Anreise austauschen: Foto, Markierung und Mausverhalten der Karte bleiben, nichts flackert
    const swap = (r) => {
      const c = cardOf(el, r); if (c) refresh(c, r, results.indexOf(r));
    };
    const mode = X.mode(), roadsFor = async (rs, pt) => {
      if (mode === 'oev') return;
      const l = rs.map((r) => [r, pt(r)]).filter((x) => x[1] && !AP.cost.road(o.ll, x[1])); if (!l.length) return;
      await AP.cost.roads(o.ll, l.map((x) => x[1])).catch(() => {});
      if (token === renderToken) l.forEach((x) => { rate(x[0]); swap(x[0]); });
    };
    // Bergbahn: Strasse bis zur Talstation und Fahrzeiten vom Tag
    const extra = async (r) => {
      const ls = r.conn ? AP.cost.lifts(r.conn) : []; if (!ls.length) return;
      if (ls[0].fromLl) roadsFor([r], () => ls[0].fromLl);
      if (r.hrs) return swap(r);
      r.hrs = await Promise.all(ls.slice(0, 2).map((l) => AP.cost.hours(l.toId, l.parts[l.parts.length - 1].from, date).catch(() => null)));
      if (token === renderToken) swap(r);
    };
    // Fahrplan antwortet nicht: Zeiten bleiben geschätzt, das Urteil weiss es, und über der Liste steht einmal, was los ist
    let got = 0, miss = 0;
    const lost = (r, way) => {
      if (way === 'out') r.connErr = true;
      CK.set(r.t, date, { ovErr: way }); rate(r); swap(r);
      if (++miss >= 2 && !got && !X._ovOff) { X._ovOff = true; notes(el, date, X._wxErr); }
    };
    const way = (r, date) => AP.dayplan.times(r.t, date, { out: { dep: r.conn.dep, arr: r.conn.arr }, wIn: AP.data.inn(r.t, false), wOut: AP.data.out(r.t, false) });
    const one = async (r) => {
      if (r.conn) return extra(r);
      if (r.connErr || r.noDay || mode === 'auto') return;
      await AP.tour.stops(r.t);
      from = from || await AP.transit.originStop(o).catch(() => null);
      if (!r.t.ss || !from) { lost(r, 'out'); return; }
      try {
        // gleiche Abfahrt wie im Tagesplan der Tour, damit Karte und Tour-Seite dasselbe zeigen
        const cs = await AP.transit.connections(from.id, r.t.ss.id, { date, time: AP.dayplan.leave(r.t, date, oevAll(o, r.t), AP.data.out(r.t, false)), limit: 3 });
        const best = AP.dayplan.pick(cs);
        if (best) { r.conn = best; r.connDate = date; } else { r.noDay = cs.later || true; CK.set(r.t, date, { noOv: true }); }
        CK.set(r.t, date, { ovErr: false }); got++;
      } catch { if (token === renderToken) lost(r, 'out'); return; }
      if (token !== renderToken) return;
      // Mit der echten Verbindung stimmen Startzeit, Tageslicht und Wetter in deiner Zeit. Die Tour-Seite rechnet gleich.
      const f = CK.facts(r.t, date);
      if (r.conn && r.t.ss && !f.plan) f.plan = way(r, date);
      rate(r); swap(r);
      if (!r.conn) return;
      return extra(r);
    };
    // Kommt man nach der Tour noch heim? Reicht es nicht, gilt wie auf der Tour-Seite eine frühere Hinfahrt. Sonst darf nicht «Ja, passt» stehen.
    const home = async (r) => {
      const t = r.t, D = AP.dayplan, f = CK.facts(t, date); if (!r.conn || !t.es || f.noBack !== undefined) return;
      const l = await AP.transit.lastBack(t.es.id, from.id, date).catch(() => null); if (!l) return lost(r, 'back');
      const last = l[l.length - 1];
      const stop = +new Date(r.conn.arr) + (AP.data.inn(t, false) + D.walk(t) + AP.data.out(t, false) + D.GAP) * 6e4;
      f.noBack = !last || (+new Date(last.dep) < stop ? AP.fmtTime(last.dep) : false); f.ovErr = false;
      const c = last && f.noBack ? await AP.transit.sooner(t, from.id, date, last).catch(() => null) : null;
      if (token !== renderToken) return;
      if (c) { r.conn = c; f.plan = way(r, date); f.noBack = false; }
      if (c || f.noBack) { rate(r); swap(r); }
    };
    // Was man sieht, wird geladen, höchstens drei Anfragen gleichzeitig: Fahrplan und Akku werden geschont. Zuerst alle Hinfahrten, dann die Rückfahrten.
    const queue = [], backs = []; let busy = 0, done = 0;
    const pump = () => {
      while (busy < 3 && done < 100 && token === renderToken) {
        const go = queue.length > 0, r = go ? queue.shift() : backs.shift(); if (!r) break;
        if (!r._vis) { r._q = 0; continue; }
        busy++; done++;
        (go ? one(r).then(() => { if (r.conn) backs.push(r); }) : home(r)).catch(() => {}).then(() => { busy--; pump(); if (!busy && !queue.length && !backs.length) sink(); });
      }
    };
    // Mit den echten Fahrzeiten neu ordnen, solange man noch nicht in der Liste blättert, höchstens zweimal:
    // Touren, zu denen nichts fährt, rutschen nach unten, und zuoberst steht nie eine, die klar schlechter ist als die nächsten
    let sunk = 0;
    const sink = () => {
      const sc = AP.$('#panelScroll'), hdr = AP.$('#resHead', el);
      // «Mit Vorsicht» über «Ja, passt», weil der Fahrplan erst jetzt da ist: auch dann neu ordnen
      const top = results.slice(0, BATCH), lead = new Map(); // pro Urteil: Punkte der ersten Tour und der besten
      top.forEach((r) => { const g = J.group(r.vo, r.far), l = lead.get(g); if (l) l.b = Math.min(l.b, r.score); else lead.set(g, { a: r.score, b: r.score }); });
      const mixed = st.sort !== 'travel' && (top.some((r, i, a) => i && r.vo?.l === 'g' && a[i - 1].vo?.l !== 'g') || [...lead.values()].some((l) => l.a > l.b + 25));
      if (sunk > 1 || showBad || token !== renderToken || (!results.some(isBad) && !mixed) || (sc && hdr && sc.scrollTop > hdr.offsetTop - 40)) return;
      sunk++; X.all = arrange(X.all); results = X.all.slice(0, Math.max(BATCH, results.length)).filter((r) => CK.done(r.t, date) && !isBad(r)); drawList(el, true); keep(); notes(el, date, X._wxErr);
    };
    // Nochmals fragen, von Hand oder sobald das Netz zurück ist. Die Liste bleibt stehen.
    X._ovAgain = () => {
      if (token !== renderToken || !el.isConnected) return;
      AP.netReset(); X._ovOff = false; miss = 0; notes(el, date, X._wxErr);
      results.forEach((r) => { const f = CK.facts(r.t, date); if (!r.connErr && f.ovErr !== 'back') return; r.connErr = false; f.ovErr = false; r._q = 0; swap(r); if (r._vis) { r._q = token; queue.push(r); } });
      pump();
    };
    wayIo?.disconnect();
    wayIo = new IntersectionObserver((es) => {
      const rs = [];
      es.forEach((e) => { const r = X.all.find((x) => x.t.key === e.target.dataset.key); if (!r) return; r._vis = e.isIntersecting; if (e.isIntersecting) { rs.push(r); if (r._q !== token) { r._q = token; queue.push(r); } } });
      if (rs.length) { roadsFor(rs, (r) => (accOf(r.t) === 'n' ? null : AP.data.door(r.t))); setTimeout(pump, 350); }
    }, { root: AP.$('#panelScroll'), rootMargin: '120px' });
    const watch = () => AP.$$('#tlist .tcard[data-key]', el).forEach((c) => { if (!c._way) { c._way = 1; wayIo.observe(c); } });
    watch();
    const list = AP.$('#tlist', el); if (list) { const mo = new MutationObserver(() => { if (token !== renderToken) return mo.disconnect(); watch(); }); mo.observe(list, { childList: true }); }
  }
  // Kompakte Zeile (Ortsansicht, Suche)
  X.rowHtml = (t, wx = '') => `<button class="list-item" data-tour="${t.key}"><div class="li-ic" style="background:color-mix(in srgb, var(--accent) 14%, #fff);color:var(--accent)">${AP.ic(t.loop ? 'route' : 'walk')}</div><div class="grow"><b>${AP.esc(t.name)}</b><small>${AP.fmtMin(AP.data.time(t))} · ${AP.fmtKm(t.km)} · ${t.noEle ? 'Aufstieg nicht bekannt' : `${AP.fmtNum(t.up)} m auf`}${t.loop ? ' · Rundtour' : ''}</small></div>${wx}${AP.ic('next', 18)}</button>`;

  X.noCar = (t) => accOf(t) === 'n';

  // ---------- Startort ----------
  X.originFromGps = async () => {
    const me = await AP.map.locate(false);
    if (!me) return false;
    try {
      const s = await AP.transit.nearest(me.ll);
      if (s) { AP.settings.origin = s; AP.toast('Start ab ' + s.name); return true; }
    } catch {}
    // ohne Netz oder ohne Haltestelle in der Nähe: der Standort selbst ist der Start
    AP.settings.origin = { name: 'Mein Standort', ll: me.ll }; AP.toast('Start ab deinem Standort');
    return true;
  };
  X.pickOrigin = (done) => {
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Startort</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <input class="search" id="oq" placeholder="Ort oder Bahnhof" autocomplete="off" />
      <div class="spacer"></div>
      <button class="btn block" id="oGps">${AP.ic('gps', 18)} Nächste Haltestelle bei mir</button>
      ${AP.home() ? `<button class="btn ghost block" id="oClear" style="margin-top:8px">${AP.ic('close', 17)} Startort entfernen (ganze Schweiz)</button>` : ''}
      <div class="card" id="oRes" style="margin-top:12px;display:none"></div>`, (c, close) => {
      const oc = AP.$('#oClear', c); if (oc) oc.onclick = () => { AP.settings.origin = null; close(); done && done(); };
      const inp = AP.$('#oq', c), out = AP.$('#oRes', c);
      let tm;
      inp.focus();
      inp.oninput = () => {
        clearTimeout(tm);
        tm = setTimeout(async () => {
          const q = inp.value.trim();
          const seen = new Set();
          const my = (c._oq = (c._oq || 0) + 1);
          const res = q.length < 2 ? [] : (await AP.transit.search(q).catch(() => [])).filter((s) => { const k = s.id || s.name; if (!k || seen.has(k)) return false; seen.add(k); return true; });
          if (my !== c._oq || !out.isConnected) return;
          out.style.display = q.length >= 2 ? '' : 'none';
          out.innerHTML = res.length ? '' : '<p class="muted" style="padding:12px;margin:0">Keine Treffer gefunden.</p>';
          out.innerHTML += res.map((s, i) => `<button class="list-item" data-i="${i}"><div class="li-ic">${AP.ic('train')}</div><div class="grow"><b>${AP.esc(s.name)}</b></div></button>`).join('');
          AP.$$('[data-i]', out).forEach((b) => (b.onclick = () => { AP.settings.origin = res[+b.dataset.i]; close(); done && done(); }));
        }, 250);
      };
      AP.$('#oGps', c).onclick = async () => { if (!(await X.originFromGps())) return; close(); done && done(); };
    });
  };
})();
