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
  // 3.17.1: alte enge Filter (nur Rundtouren / max 1000 m) lösen, damit ALLE 1'080+ Sommer- & 4'500+ Wintertouren sichtbar sind
  if (!st.v3171) { st.v3171 = 1; st.round = false; st.climb = 'any'; st.dur = 'any'; st.travel = 999; st.kind = 'all'; }
  delete st.area;
  const save = () => { const { area, ...rest } = st; rest.at = st.at = Date.now(); AP.store.set('discover', rest); };
  // 3.36: Alles komplett leer starten (inkl. Saison Sommer/Winter), damit der Nutzer 1–5 selbst wählt
  if (!AP.store.get('setupClean336', false)) {
    AP.store.set('origin', null);
    AP.store.set('setupClean336', 1);
    st.step = 'filter'; st.seasonPicked = false; st.radius = null; st.day = null; st.km = null; st.kind = null;
    st.round = false; st.climb = 'any'; st.dur = 'any'; st.mode = null;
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
  if (!st.v363) { st.v363 = 1; st.rt = 'any'; if (!['any', 'l500', '500', '1000', '1500', '2000'].includes(st.climb)) st.climb = 'any'; }
  if (!st.rt) st.rt = 'any';
  // 3.66: zuerst sehen, wo es schön wird, dann ein Gebiet wählen. where: 'wx' (Gebiet nach Wetter) oder 'near' (Umkreis um einen Ort)
  if (!st.v366) { st.v366 = 1; st.where = 'wx'; st.region = null; st.snow = null; st.day = null; st.step = 'filter'; save(); }
  // Neuer Start nach einer Pause: mit der Wetter-Übersicht beginnen, die gewählten Filter bleiben
  if (st.step === 'results' && Date.now() - (st.at || 0) > 2 * 3600e3) { st.step = 'filter'; if (st.dayIso === AP.isoDate(new Date())) st.day = null; save(); }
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
    st.where = st.by === 'km' && home && st.radius < 999 ? 'near' : 'wx';
    if (!AP.settings.origin) AP.settings.origin = { name: 'Ganze Schweiz', ll: [8.23, 46.78], allCh: true };
  };
  if (!st.v368) { st.v368 = 1; if (st.where !== 'near' && st.region === 'all') st.radius = 999; if (st.where !== 'near' && st.region && st.region !== 'all') st.radius = 999; save(); }
  initBy();
  // Umkreis nur mit echtem Startort
  const ring = () => { const h = AP.home(); return h && st.by === 'km' && st.radius < 999 ? { ll: h.ll, km: st.radius } : null; };
  // Nach einem neuen Umkreis den ganzen Kreis zeigen, soweit er in der Schweiz liegt
  let ringFit = false;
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
  const snowPref = () => st.snow || (['snowshoe', 'skitour'].includes(st.kind) ? 'some' : 'any');
  // Schneeschuhe und Tourenski brauchen Schnee, auch wenn man bei «Alle» nichts dazu gewählt hat
  const prefOf = (t) => st.snow || (['snowshoe', 'skitour'].includes(t.kind) ? 'some' : snowPref());
  // Wie weit die Tour über dem eigenen Können liegt. Wer Skitouren gewählt hat, will Skitouren sehen.
  const over = (t) => (t.kind === 'skitour' && st.kind === 'skitour' ? 0 : AP.dayplan.over(t));
  const SNOW = [['any', 'Egal'], ['some', 'Genug Schnee zuerst'], ['much', 'Viel Schnee zuerst']];
  const defDay = () => (new Date().getHours() < (AP.settings.season === 'winter' ? 11 : 13) ? 0 : 1);
  let results = [], wxDone = false, renderToken = 0;

  const DUR = [['any', 'Alle'], ['short', 'bis 2½ h'], ['half', '2½–4½ h'], ['day', '4½–7 h'], ['long', 'über 7 h']];
  const KM_FLT = [['any', 'Alle km'], ['s', 'bis 6 km'], ['m', '6–12 km'], ['l', '12–18 km'], ['xl', '18+ km']];
  const kmOk = (t) => {
    const k = t.km || 0;
    return ({ any: true, s: k <= 6.5, m: k > 6 && k <= 12.5, l: k > 12 && k <= 18.5, xl: k > 18 }[st.km || 'any'] ?? true);
  };
  const TRAVEL = [[60, 'bis 1 h'], [90, 'bis 1½ h'], [120, 'bis 2 h'], [180, 'bis 3 h'], [999, 'egal']];
  const CLIMB = [['any', 'Alle Hm'], ['l500', 'bis 500 m'], ['500', '500–1000 m'], ['1000', '1000–1500 m'], ['1500', '1500–2000 m'], ['2000', 'über 2000 m']];
  const climbOk = (t) => { const u = t.up || 0; return ({ any: true, l500: u <= 520, 500: u > 480 && u <= 1020, 1000: u > 980 && u <= 1520, 1500: u > 1480 && u <= 2020, 2000: u > 1980 }[st.climb] ?? true); };
  const RT = [['any', 'Alle Arten'], ['loop', 'Rundtour'], ['ab', 'A nach B'], ['retour', 'Hin & zurück']];
  const rtOk = (t) => ({ any: true, loop: !!t.loop, retour: !t.loop && (!!t.back || !!t.retour), ab: !t.loop && !t.back && !t.retour }[st.rt] ?? true);
  X.rtOk = rtOk; X.climbOk = climbOk;
  const TEMPO = [[0.8, 'Zügig'], [1, 'Normal'], [1.25, 'Gemütlich']];
  // Zeitbudget von Tür zu Tür: Hinfahrt, Tour mit Pausen, Rückfahrt (geschätzt, ab Startort)
  const TOT = [['any', 'Egal'], ['240', 'bis 4 h'], ['360', 'bis 6 h'], ['480', 'bis 8 h'], ['600', 'bis 10 h']];
  X.whole = (t, o = AP.home()) => (o ? 2 * estTravel(o, t) + AP.dayplan.walk(t) : null);
  const totOk = (t) => { if (!st.tot || st.tot === 'any') return true; const w = X.whole(t); return w == null || w <= +st.tot; };
  const totTxt = () => (st.tot && st.tot !== 'any' ? TOT.find((x) => x[0] === st.tot)?.[1] + ' insgesamt' : '');
  const durOk = (t) => { const m = AP.data.time(t); return durIs(m) && totOk(t); };
  const durIs = (m) => ({ any: true, short: m <= 150, half: m > 150 && m <= 270, day: m > 270 && m <= 420, long: m > 420 }[st.dur]);
  // Wie lohnend ist eine Tour? Berge und Aussicht zählen mehr als Stadtwege.
  function attract(t) {
    let b = Math.max(0, Math.min(70, ((t.max || 500) - 550) / 18));
    if (t.scope === 'Lokal') b += 8;
    if (t.l === 'kl') b += 45 - Math.min(20, (t.pop || 0) / 5);
    if (t.l === 'gp') b += 30; else if (t.l === 'ht') b += 18;
    if (/g/.test(t.tg || '')) b += 10;
    if (t.winter) b = Math.max(0, Math.min(50, ((t.max || 900) - 900) / 15)) + 10;
    return b;
  }
  function baseScore(r) {
    // Start ausserhalb der Schweizer Gebiete (Aostatal, Savoyen, Vorarlberg): bleibt drin, steht aber nicht zuoberst
    const late = (r.late ? 600 : r.dark ? 400 : 0) + (r.reg ? 0 : 150);
    if (st.sort === 'travel') return r.est + late;
    const car = X.mode() === 'auto' && !r.t.loop && !r.t.back && !r.t.retour ? 60 : 0;
    const sp = prefOf(r.t), s = sp !== 'any' && r.snw ? AP.snow.state(r.t, r.snw, sp).cls : '';
    // «Wo es schön wird» in der ganzen Schweiz: die Touren aus den sonnigen Gebieten zuerst
    const w = (st.where === 'near' || !reg() || reg().ids) && r.reg ? WH.day(r.reg, AP.isoDate(X.date())) : null;
    return r.est - r.bonus + late + car + (w ? (100 - w.score) * (st.where === 'near' ? 1 : 1.6) : 0) + (s === 'low' ? 120 : s === 'part' ? 25 : 0) + over(r.t) * 90;
  }
  function filterSummary() {
    const d = DUR.find((x) => x[0] === st.dur)?.[1], tr = TRAVEL.find((x) => x[0] === st.travel)?.[1], k = kinds().find((x) => x[0] === st.kind)?.[1];
    const tp = TEMPO.find((x) => x[0] === AP.settings.tempo)?.[1];
    return [st.rt !== 'any' ? RT.find((x) => x[0] === st.rt)?.[1] : '', st.dur === 'any' ? '' : d, st.climb === 'any' ? '' : CLIMB.find((x) => x[0] === st.climb)[1] + ' Aufstieg', 'Anreise ' + tr, tp !== 'Normal' ? tp : ''].filter(Boolean).join(' · ');
  }
  // Sonnenaufgang und -untergang gerechnet (dayplan.js)
  X.sunsetHour = (d) => AP.dayplan.setHour(d);
  X.tooLate = (t, est, day) => {
    syncDay();
    if ((day ?? st.day ?? 0) !== 0) return false;
    const now = new Date(), h = now.getHours() + now.getMinutes() / 60;
    return h + est / 60 + (AP.data.time(t) * 1.15) / 60 > X.sunsetHour(now) + 0.25;
  };
  // 3.64: An einem anderen Tag länger als das Tageslicht (im Dezember sind 11 Stunden zu Fuss kein guter erster Vorschlag)
  X.tooLong = (t, est) => {
    syncDay();
    if (!(st.day > 0)) return false;
    const d = dayPlus(st.day), dep = 7; // so früh ist man fast überall schon unterwegs
    // Skitouren starten auch im Dunkeln, zu Fuss erst mit dem Tageslicht
    const go = Math.max(dep + (est || 0) / 60, t.kind === 'skitour' ? 6 : AP.dayplan.riseHour(d) - 0.1);
    return go + (AP.data.time(t) * 1.15) / 60 > X.sunsetHour(d) + 0.4;
  };
  X.date = () => { syncDay(); return dayPlus(st.day || 0); };
  // Anreise: ÖV-Schätzung, Auto-Schätzung (Strasse ca. 1.3x Luftlinie, Schnitt ~60 km/h), egal = das Schnellere
  const kmTo = (o, t) => AP.dist(o.ll, t.s) / 1000;
  // die ersten 45 km brauchen mit Umsteigen und Bus viel länger als der Schnellzug danach
  const estOev = (o, t) => { const k = AP.dist(o.ll, t.ss?.ll || t.s) / 1000; return Math.round(20 + 1.7 * Math.min(k, 45) + 0.8 * Math.max(0, k - 45)); };
  const estCar = (o, t) => Math.round(8 + kmTo(o, t) * 1.3);
  X.mode = () => st.mode || 'any';
  // 3.52: Anreise als echter Filter. data/access.json sagt pro Tourstart (aus den Haltestellen rundherum):
  // n = nicht mit dem Auto (Bergstation, Zahnradbahn, autofreier Ort), o = keine Haltestelle in der Nähe.
  let ACC = null;
  const accReady = fetch('data/access.json').then((r) => r.json()).then((j) => (ACC = j)).catch(() => (ACC = {}));
  X.accReady = accReady;
  const LIFTST = /bergstation|seilb|luftseil|gondel|sessel|télésiège|télécabine|téléphérique|\bkulm\b|gornergrat|jungfraujoch|trockener steg|schynige platte|eigergletscher|kleine scheidegg/i;
  const accOf = (t) => (ACC && t.s ? ACC[`${Math.floor(t.s[1] * 1000 + 0.5) / 1000},${Math.floor(t.s[0] * 1000 + 0.5) / 1000}`] : '') || '';
  X.carOk = (t) => {
    const a = accOf(t);
    if (a === 'n' || a === 'b' || t.nc) return false;
    if (!ACC && t.ss?.name && LIFTST.test(t.ss.name)) return false;
    return true;
  };
  X.oevOk = (t) => { const a = accOf(t); return a !== 'o' && a !== 'b'; };
  // Auto: Start mit dem Auto erreichbar UND Ziel wieder beim Start (zurück zum Auto, keine ÖV-Rückfahrt)
  const backToCar = (t) => !!(t.loop || t.back || t.retour || (t.e && t.s && AP.dist(t.s, t.e) <= 1000));
  const modeOk = (t) => (X.mode() === 'auto' ? X.carOk(t) && backToCar(t) : X.mode() === 'oev' ? X.oevOk(t) : true);
  X.modeOk = modeOk;
  // 3.64: ein einziger Treffer-Filter für Formular, Reiter-Zahl und Liste (überall die gleiche Anzahl)
  const isTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
  const wanted = (t) => isTour(t) && kindOk(t) && modeOk(t) && durOk(t) && kmOk(t);
  // Reihenfolge der Liste: gleiche Gipfel nicht gehäuft, bei «Alle» bunt gemischt; ausserhalb des Umkreises, schlechtes Wetter und «zu spät» jeweils nach hinten
  function arrange(list) {
    list = list.slice().sort((a, b) => a.score - b.score);
    if (st.sort === 'travel') return list;
    // Zu wenig Schnee: die Tour bleibt in der Liste, sie steht nur weiter unten
    const low = (r) => { const sp = prefOf(r.t); return sp !== 'any' && r.snw && AP.snow.state(r.t, r.snw, sp).cls === 'low'; };
    const grp = (r) => (r.far ? 8 : 0) + (r.late || r.dark || r.noDay ? 4 : 0) + (low(r) || over(r.t) ? 2 : 0) + (r.wxv === 'r' ? 1 : 0), out = [];
    for (let g = 0; g < 16; g++) { const part = list.filter((r) => grp(r) === g); if (part.length) out.push(...mix(part)); }
    return out;
  }
  // Gleichnamige Touren (Schneeschuh und Ski auf denselben Berg) nicht direkt untereinander
  function apart(list) {
    const nm = (r) => String(r.t.name || '').split(/ \(| ab /)[0], a = list.slice();
    for (let i = 1; i < Math.min(a.length, 60); i++) {
      if (nm(a[i]) !== nm(a[i - 1])) continue;
      const j = a.findIndex((r, k) => k > i && nm(r) !== nm(a[i - 1]) && nm(r) !== nm(a[i]));
      if (j > 0 && j < i + 12) { const [x] = a.splice(j, 1); a.splice(i, 0, x); }
    }
    return a;
  }
  // Oben in der Liste Abwechslung: Touren vom gleichen Ausgangsort (unter 3 km) höchstens jede vierte Karte
  function spread(list) {
    const src = list.slice(0, 80), out = [];
    while (src.length) {
      const last = out.slice(-3), k = src.findIndex((r, i) => i < 24 && last.every((q) => !r.t.s || !q.t.s || AP.dist(r.t.s, q.t.s) > 3000));
      out.push(src.splice(k < 0 ? 0 : k, 1)[0]);
    }
    return out.concat(list.slice(80));
  }
  function mix(list) {
    // 3.63: derselbe Gipfel / dieselbe Hütte höchstens 2x hintereinander oben (Rest weiter hinten)
    const cnt = new Map(), top = [], rest = [];
    for (const r of list) { const k = r.t.top ? r.t.top.join(',') : null; const n = k ? (cnt.get(k) || 0) : 0; if (k) cnt.set(k, n + 1); (n < 2 ? top : rest).push(r); }
    list = top.concat(rest);
    if (st.kind !== 'all' || list.length <= 12) return list;
    // Bei «Alle»: von allem etwas (Klassiker, Rundtouren, Gipfel, Familie, Winter-Arten) nach vorne mischen
    const winter = AP.settings.season === 'winter', buckets = new Map();
    for (const r of list) {
      const t = r.t;
      const bk = winter ? (t.kind || 'w') : (t.l === 'kl' ? 'kl' : t.l === 'gw' ? 'gw' : t.l === 'gp' ? 'gp' : t.l === 'ht' ? 'ht' : (t.max || 0) >= 2100 ? 'hi' : t.loop ? 'loop' : t.effort <= 1 ? 'easy' : 'std');
      if (!buckets.has(bk)) buckets.set(bk, []);
      buckets.get(bk).push(r);
    }
    const mixed = [], arrs = [...buckets.values()];
    for (let i = 0; i < 40; i++) for (const a of arrs) if (a[i]) mixed.push(a[i]);
    const seen = new Set(mixed);
    return spread(apart(mixed.concat(list.filter((r) => !seen.has(r)))));
  }
  X.estCar = estCar; X.estOev = estOev; X.kmTo = kmTo;
  const estTravel = (o, t) => (o.allCh ? 60 : X.mode() === 'oev' ? estOev(o, t) : X.mode() === 'auto' ? estCar(o, t) : Math.min(estOev(o, t), estCar(o, t)));

  function days() {
    const out = [];
    const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    for (let i = 0; i < 10; i++) {
      const d = new Date(); d.setDate(d.getDate() + i);
      out.push({ i, top: i === 0 ? 'Heute' : i === 1 ? 'Morgen' : WD[d.getDay()], num: d.getDate(), mon: d.toLocaleDateString('de-CH', { month: 'short' }).replace('.', '') });
    }
    return out;
  }
  function kinds() {
    return AP.settings.season === 'winter'
      ? [['all', 'Alle', 'route'], ['big', 'Grosse Touren', 'peak'], ['winterhike', 'Wandern', 'walk'], ['snowshoe', 'Schneeschuh', 'snowshoe'], ['skitour', 'Skitouren', 'peak'], ['ski', 'Skigebiete', 'ski'], ['sights', 'Ausflüge', 'star']]
      : [['all', 'Alle', 'walk'], ['pop', 'Beliebt', 'fire'], ['gipfel', 'Gipfel', 'flag'], ['aussicht', 'Aussicht', 'sun'], ['hoehe', 'Höhenweg', 'route'], ['see', 'See', 'drop'], ['huette', 'Hütte', 'hut'], ['sport', 'Sehr sportlich', 'peak'], ['big', 'Grosse Touren', 'backpack'], ['family', 'Familie', 'heart'], ['official', 'Wanderland', 'map'], ['geo', 'Geologie', 'globe'], ['sights', 'Ausflüge', 'star']];
  }
  const kindOk = (t) => {
    const winter = AP.settings.season === 'winter';
    if (winter !== t.winter) return false;
    if (!rtOk(t)) return false;
    if (!climbOk(t)) return false;
    if (st.kind === 'big') return AP.data.time(t) >= (winter ? 190 : 210) || (t.km || 0) >= 13.5 || (t.up || 0) >= 750 || (t.max || 0) >= 2000;
    if (winter) return st.kind === 'all' ? true : st.kind === t.kind;
    if (st.kind === 'geo') return t.l === 'gw';
    if (st.kind === 'rund') return !!t.loop;
    if (st.kind === 'pop') return t.l === 'kl';
    if (st.kind === 'official') return t.l === 'w';
    if (st.kind === 'family') return t.effort <= 1 && (t.max || 0) < 2100 && (t.up || 0) <= 500 && !/^(T[2-6]|WT[2-6])/.test(t.tech || '') && AP.data.techLevel(t) <= 1;
    const tg = t.tg || '';
    if (st.kind === 'gipfel') return tg.includes('g');
    if (st.kind === 'aussicht') return tg.includes('a');
    if (st.kind === 'hoehe') return tg.includes('w');
    if (st.kind === 'see') return tg.includes('s');
    if (st.kind === 'huette') return tg.includes('h');
    if (st.kind === 'sport') return (t.up || 0) >= 1400 || ((t.up || 0) >= 1000 && (t.km || 0) >= 18) || AP.data.time(t) >= 480 || /^T[4-6]/.test(t.tech || '');
    return true;
  };

  let spN = 0;
  const spark = (p, snw) => {
    if (!p || p.length < 2) return '';
    const mn = Math.min(...p), mx = Math.max(...p), r = Math.max(60, mx - mn);
    const pts = p.map((v, i) => `${(i / (p.length - 1)) * 300},${32 - ((v - mn) / r) * 28}`).join(' ');
    // Winter: die Fläche unter dem Profil zeigt, wo wie viel Schnee liegt (blau = Schnee, weiss = keiner)
    const id = 'spk' + ++spN, S = snw?.pts, sn = S && S.some((x) => x.cm >= 1);
    const grad = sn ? `<defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">${S.map((x, i) => `<stop offset="${(i / (S.length - 1)).toFixed(2)}" stop-color="${x.cm < 1 ? '#EEF2F6' : AP.snow.color(x.cm)}" stop-opacity="${x.cm < 1 ? 0.5 : 0.85}"/>`).join('')}</linearGradient></defs>` : '';
    return `<svg class="t-spark" viewBox="0 0 300 34" preserveAspectRatio="none">${grad}<polygon points="0,34 ${pts} 300,34" fill="${sn ? `url(#${id})` : 'color-mix(in srgb, var(--accent) 16%, transparent)'}"/><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  };
  X.spark = spark;
  // Eine Zeile Schnee pro Tour: Start und oben, ob es reicht, und was bis zum Tag noch dazukommt
  function snowRow(r) {
    if (!r.t.winter || !r.snw) return '';
    const s = r.snw, w = AP.snow.state(r.t, s, prefOf(r.t)), judge = prefOf(r.t) !== 'any';
    const add = r.wx?.snowSum >= 3 && st.day > 0 ? ` · +${Math.round(r.wx.snowSum)}\u00a0cm bis ${AP.fmtDay(X.date()).split(',')[0]}` : '';
    const lbl = !judge ? '' : w.cls === 'ok' ? 'genug Schnee' : w.cls === 'part' ? (w.from ? `genug ab ${AP.fmtNum(w.from)} m` : 'teils genug') : 'wenig Schnee';
    return `<div class="t-snow ${judge ? w.cls : 'nt'}" title="Aus den Messstationen und der Höhe geschätzt">${AP.ic('snow', 15)}<span class="grow num">Start <b>${AP.snow.cmText(s.start)}</b> · oben <b>${AP.snow.cmText(s.top)}</b>${add}</span>${lbl ? `<em>${lbl}</em>` : ''}</div>`;
  }

  // Auto: keine Haltestellen als Start/Ziel nennen, nur den Ort
  const carFrom = (t) => {
    const f = String(t.fromTo || '').split('→')[0].replace(/\s*\((Rundweg|Bergstation)\)/gi, '').replace(/,?\s*(Bahnhof|Bhf|Post|Dorf|Station|Talstation)\b.*$/i, '').trim();
    return (f || t.area || t.r || '') + (t.loop ? ' · Rundweg' : ' · Start = Ziel');
  };
  const KIND_IC = { hike: 'walk', winterhike: 'walk', snowshoe: 'snowshoe', skitour: 'peak' };
  // 3.73: Hinkommen auf einen Blick: Routenart, ÖV, Auto, Bähnli und Kosten
  const wRow = (ic, a, b, cls = '') => `<div class="tw-r ${cls}">${AP.ic(ic, 17)}<span>${a}${b ? `<small>${b}</small>` : ''}</span></div>`;
  function ovHtml(r, i) {
    const t = r.t, c = r.conn, mode = X.mode(), o = AP.home(), C = AP.cost, sh = C.shape(t, true), abo = C.abo();
    // Kacheln: ÖV und Auto nebeneinander, Bergbahn und Hinweise über die ganze Breite
    const rows = [];
    if (mode === 'any' && !t.loop && !AP.tour.endsAtStart(t)) rows.push(wRow(sh.ic, `<b>${sh.k}</b>`, AP.esc(sh.x), 'full'));
    const road = o && t.s ? C.road(o.ll, t.s) : null, nocar = accOf(t) === 'n';
    if (!o) rows.push(wRow('pin', t.ss?.name ? `Start: <b>${AP.esc(t.ss.name)}</b>` : `Start in ${AP.esc(t.area || t.r || t.region || 'der Schweiz')}`, 'Mit einem Startort siehst du Fahrzeit und Kosten', 'full'));
    if (o && mode !== 'auto') {
      const s = r.sum && r.sumAbo === abo ? r.sum : c ? (r.sumAbo = abo, r.sum = C.sum(c, null, r.connDate, !AP.tour.endsAtStart(t))) : null;
      if (c) {
        const k = s && (abo === 'ga' && !s.items.length ? 'mit GA inbegriffen' : `${s.one ? 'Hinfahrt ' : ''}ca. <b class="num">${C.chf(Math.round(s.total))}</b>${s.one ? '' : ' retour'}${abo === 'halb' ? ' (Halbtax)' : abo === 'ga' ? ' (GA)' : ''}`);
        rows.push(wRow('train', `<b class="num">${AP.fmtMin(c.min)}</b> ÖV, ${c.transfers ? `${c.transfers}× um` : 'direkt'}`, `ab ${AP.fmtTime(c.dep)}${k ? '<br>' + k : ''}${s && !s.sure ? s.open.length ? ', ohne Bergbahn' : ', ohne Schiff' : ''}`));
        C.lifts(c).slice(0, 2).forEach((l, n) => {
          const it = s?.items.find((x) => x.l.to === l.to), h = r.hrs?.[n], nm = AP.esc(C.nice(l.to));
          const p = it ? `${C.chf(it.v)} ${it.ret ? 'retour' : 'einfach'}${it.p?.noH || it.noH ? ', Halbtax bei der Bahn prüfen' : ''}` : 'Preis bei der Bahn prüfen';
          rows.push(wRow('cable', `Mit ${C.kindTxt(l.parts[0])} <b>${nm}</b>`, `${h ? (h.n ? (h.last ? `letzte Talfahrt <b class="num">${AP.fmtTime(h.last)}</b> · ` : '') : 'Talfahrt an diesem Tag nicht im Fahrplan · ') : ''}${p}`, 'lift full'));
        });
      } else if (r.noDay) rows.push(wRow('train', 'An diesem Tag kein ÖV', `erst wieder ${AP.transit.whenTxt(r.noDay)}`, 'warn'));
      else if (accOf(t) === 'o') rows.push(wRow('train', 'Keine Haltestelle', 'besser mit dem Auto'));
      else rows.push(wRow('train', `ca. <b class="num">${AP.fmtMin(estOev(o, t))}</b> ÖV`, r.connErr ? 'geschätzt, Fahrplan nicht erreichbar' : 'Fahrplan wird geladen …', r.connErr ? '' : 'loading'));
    }
    if (o && mode !== 'oev') {
      const l0 = c && C.lifts(c)[0], base = l0?.fromLl ? C.road(o.ll, l0.fromLl) : null, cf = nocar && AP.tour.carFree?.(t.s);
      const km = (x) => `<b class="num">${AP.fmtMin(x.min)}</b> Auto`, fu = (x) => `${Math.round(x.km)} km · Benzin <b class="num">${C.chf(Math.round(C.fuel(x.km) * 2))}</b> retour`;
      if (nocar || (l0 && road?.off > 400)) rows.push(base ? wRow('car', km(base), `dann Bergbahn · ${fu(base)}`) : wRow('car', 'Auto bis Talstation', cf ? `Parkplatz: ${AP.esc(cf[3])}` : 'dann Bergbahn'));
      else if (road) rows.push(wRow('car', km(road), fu(road)));
      else rows.push(wRow('car', `ca. <b class="num">${AP.fmtMin(estCar(o, t))}</b> Auto`, `${Math.round(kmTo(o, t))} km Luftlinie`));
    }
    return `<div class="t-ov t-way" data-conn="${i}">${rows.filter((x) => !x.includes('tw-r lift')).join('')}${rows.filter((x) => x.includes('tw-r lift')).join('')}</div>`;
  }
  function cardHtml(r, i) {
    const t = r.t, ov = ovHtml(r, i);
    const wx = r.wx && r.wx.code != null ? `<div class="tc-wx">${AP.wxIcon(r.wx.code, 'wxi sm')}<span class="num">${Math.round(r.wx.tmax)}°</span></div>` : '';
    const diffPill = t.tech ? `<span class="tc-diff ${AP.data.techLevel(t) >= 3 ? 'red' : AP.data.techLevel(t) === 2 ? 'orange' : ''}">${AP.esc(AP.data.techText(t).replace(/ \(.*/, ''))}</span>` : `<span class="tc-diff">${AP.esc(t.effortText[0].toUpperCase() + t.effortText.slice(1))}</span>`;
    const tags = [
      r.late ? '<span class="tag orange">heute zu spät</span>' : r.dark ? '<span class="tag orange">länger als das Tageslicht</span>' : '',
      r.wxv === 'r' ? '<span class="tag red">Wetter ungünstig</span>' : '',
      t.l === 'kl' ? `<span class="tag pop">${AP.ic('fire', 13)} Beliebt</span>` : '',
      over(t) ? `<span class="tag orange">${AP.dayplan.needTxt(t)}</span>` : '',
      `<span class="tag">${AP.cost.shape(t, true).k}</span>`,
      t.tech ? `<span class="tag ${t.effort <= 1 ? 'green' : t.effort === 2 ? '' : 'orange'}">${t.effortText}</span>` : '',
      ...[['g', 'flag', 'Gipfel'], ['h', 'hut', 'Hütte'], ['s', 'drop', 'See'], ['w', 'route', 'Höhenweg']].filter(([c]) => (t.tg || '').includes(c)).slice(0, 2).map(([, ic, l]) => `<span class="tag">${AP.ic(ic, 13)} ${l}</span>`),
    ].filter(Boolean).join('');
    return `<button class="tcard vis-card" data-key="${t.key}">
      <div class="tc-cover ${t.winter ? 'win' : ''}" data-thumb="${t.key}">
        <span class="tc-num num">${i + 1}</span>
        ${wx}
        ${diffPill}
      </div>
      <div class="tc-body">
        <div class="t-title" style="padding-right:0">${AP.esc(t.name)}</div>
        <div class="t-from">${AP.esc(X.mode() === 'auto' ? carFrom(t) : t.fromTo)}</div>
        <div class="t-stats num">
          <span>${AP.ic('clock')}${AP.fmtMin(AP.data.time(t))}</span><span>${AP.ic('ruler')}${AP.fmtKm(t.km)}</span>
          <span>${AP.ic('up')}${AP.fmtNum(t.up)} m</span>${t.max ? `<span class="st-max">${AP.ic('peak')}${AP.fmtNum(t.max)} m</span>` : ''}
        </div>
        ${spark(t.p, r.snw)}
        ${snowRow(r)}
        <div class="row t-tags">${tags}</div>
      </div>
      ${ov}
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
    Object.assign(st, { km: 'any', kind: 'all', climb: 'any', rt: 'any', dur: 'any', tot: 'any', round: false, step: 'results', view: 'tours', seasonPicked: true });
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

  // ---------- Schritt 1: Zuerst sauber nach Gebiet, Reichweite & Filter fragen – bevor die Touren kommen ----------
  let wishOpen = false, wantRad = 0;
  // Entweder Umkreis oder Regionen: derselbe Umschalter im Formular und über den Treffern
  const byReg = () => st.by === 'reg';
  const bySeg = (id) => `<div class="seg by-seg" id="${id}" role="group" aria-label="Umkreis oder Regionen">${[['km', 'Umkreis', 'gps'], ['reg', 'Regionen', 'map']].map(([v, l, ic]) => `<button type="button" data-by="${v}" class="${st.by === v ? 'on' : ''}" aria-pressed="${st.by === v}">${AP.ic(ic, 16)}<span>${l}${v === 'reg' && id === 'byPick' && picked().length ? ` <i class="flt-n num">${picked().length}</i>` : ''}</span></button>`).join('')}</div>`;
  const bindBy = (box, done) => { if (box) AP.$$('[data-by]', box).forEach((b) => (b.onclick = () => { if (st.by === b.dataset.by) return; AP.haptic(6); st.by = b.dataset.by; if (st.by === 'km' && AP.home() && st.radius >= 999) st.radius = 50; norm(); st.area = null; save(); done(); })); };
  async function renderSetup(el, winter, token) {
    AP.map.showTours([]);
    AP.map.showSights([]);
    AP.map.showHuts?.([]);
    await Promise.all([AP.data.ready, WH.ready]);
    AP.data.all.catch(() => {});
    await accReady;
    if (token !== renderToken) return;
    if (st.day == null) { setDay(defDay()); save(); }
    // Die Saison folgt dem Kalender und lässt sich oben umschalten: kein eigener Pflicht-Schritt mehr
    if (!st.seasonPicked) { st.seasonPicked = true; save(); }
    syncDay();
    norm();
    const o = AP.settings.origin;
    // Was fehlt noch? (Name fürs Knopf-Etikett, Feld zum Hinspringen)
    const STEPS = [
      ['day', 'Tag', () => st.day != null],
      // «Ganze Schweiz» ist kein Startort: mit einem Umkreis braucht es einen echten Ort
      ['place', 'Ort', () => true],
      ['kind', winter ? 'Tourenart' : 'Thema', () => st.kind != null],
      ['km', 'Länge', () => st.km != null],
      ['mode', 'Anreise', () => st.mode != null]
    ];
    const missing = () => STEPS.filter(([, , ok]) => !ok());
    const stepOk = (k) => STEPS.find((s) => s[0] === k)[2]();
    // Tag und Gebiet genügen, um Touren zu sehen. Was offen bleibt, gilt als «egal».
    const isReady = () => stepOk('day') && stepOk('place');
    const isSki = () => winter && st.kind === 'ski';
    const here = (t) => inHere(AP.settings.origin, t);
    const matchCount = () => (!isReady() || isSki() ? 0 : AP.data.tours.filter((t) => isTour(t) && (st.kind == null ? t.winter === winter : kindOk(t)) && durOk(t) && (st.km == null || kmOk(t)) && (st.mode == null || modeOk(t)) && here(t)).length);
    const lbl = (n, k, txt, first) => `<div class="setup-lbl ${stepOk(k) ? 'ok' : ''} ${first ? 'first' : ''}" data-step="${k}"><i class="st-n">${n}</i><span>${txt}</span><i class="st-ok">${AP.ic('check', 12)}</i></div>`;
    // Freiwillige Wünsche in Worten: man sieht auch zugeklappt, was gilt
    const wishes = () => { const L = (list, v) => list.find((x) => x[0] === v)?.[1]; return [st.km && st.km !== 'any' && L(KM_FLT, st.km), st.climb !== 'any' && L(CLIMB, st.climb) + ' Aufstieg', st.rt !== 'any' && L(RT, st.rt), st.dur !== 'any' && L(DUR, st.dur), totTxt(), st.mode === 'oev' ? 'mit ÖV' : st.mode === 'auto' ? 'mit Auto' : ''].filter(Boolean); };
    const D = days(), dayTxt = () => { const d = D[st.day] || D[0]; return d.i === 0 ? 'heute' : d.i === 1 ? 'morgen' : `am ${dayPlus(d.i).toLocaleDateString('de-CH', { weekday: 'long' })}`; };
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
    el.innerHTML = `
      <div class="dz-top">
        <h1>Entdecken</h1>
      </div>
      ${AP.setup.cards('seasonSeg', 'slim')}
      <div id="whLead" hidden></div>
      <div id="whNext"></div>
      <section class="card setup-card wh-sec" id="whSec">
        ${lbl(1, 'day', 'Wann hast du Zeit?', true)}
        <div class="day-strip wh-days" id="dayStrip">${D.map((d) => `<button type="button" class="day-card ${st.day === d.i ? 'on' : ''} ${[0, 6].includes(dayPlus(d.i).getDay()) ? 'we' : ''}" data-day="${d.i}"><em>${d.top}</em><b>${d.num}</b><span class="dc-wx" data-dwx="${d.i}"></span></button>`).join('')}</div>

        ${lbl(2, 'place', 'Wo möchtest du hin?')}
        ${bySeg('byPick')}
        <div class="by-km" ${byReg() ? 'hidden' : ''}>${byReg() ? '' : askHtml('Dein Startort, z. B. Bern')}
        <div class="flt-km-row" id="radPills" role="group" aria-label="Umkreis">${RADII.map(([km, l]) => `<button type="button" class="km-pill ${(AP.home() ? st.radius : 999) === km ? 'on' : ''}" data-r="${km}">${l}</button>`).join('')}</div></div>
        <div id="whPick" ${byReg() ? '' : 'hidden'}></div>
        <div id="whBox"><div class="wh-head"><b id="whTitle"></b></div>
          <div id="whMap" class="wh-mapbox"></div>
          <div id="whStrip" class="wh-strip"><div class="skeleton wh-sk"></div><div class="skeleton wh-sk"></div><div class="skeleton wh-sk"></div></div>
          <div id="whSel"></div></div>
      </section>

      <section class="card setup-card">
        ${lbl(3, 'kind', winter ? 'Was möchtest du machen?' : 'Was soll dabei sein?', true)}
        <div class="flt-strip" id="kindChips">
          ${kinds().filter(([v]) => v !== 'sights').map(([v, l, ic]) => `<button class="f-pill kchip ${st.kind === v ? 'on' : ''}" data-v="${v}">${AP.ic(ic, 15)}<span>${l}</span></button>`).join('')}
        </div>
        ${winter ? `<div id="snowPref" ${isSki() ? 'hidden' : ''}><div class="setup-lbl sub">${AP.ic('snow', 13)} Schnee auf der Tour</div>
        ${pill('snowPills', SNOW, snowPref())}
        <p class="muted snow-hint">Es fällt keine Tour weg. Touren mit zu wenig Schnee stehen weiter unten und sind angeschrieben.</p></div>` : ''}

      </section>

      <details class="card setup-card wish" id="wish" ${wishOpen || wishes().length ? 'open' : ''}>
        <summary><span class="ws-ic">${AP.ic('filter', 17)}</span><span class="grow"><b>Mehr Wünsche</b><small id="wishSum"></small></span><i class="ws-ch">${AP.ic('next', 16)}</i></summary>
        <div class="setup-lbl sub">So viel Zeit habe ich</div>${pill('totChips', TOT, st.tot || 'any')}<p class="muted lvl-hint">Von zu Hause bis wieder zu Hause, mit Hin- und Rückfahrt und Pausen. Geschätzt.</p>
        <div class="setup-lbl sub">Dein Können</div>${pill('lvlPills', AP.dayplan.LEVEL, AP.settings.level)}<p class="muted lvl-hint">Passende Touren stehen zuerst, es fällt keine weg.</p>
        <div class="setup-lbl sub">Länge</div>
        ${pill('kmChips', KM_FLT, st.km)}
        <div class="setup-lbl sub">Aufstieg</div>${pill('climbPills', CLIMB, st.climb)}
        <div class="setup-lbl sub">Art der Route</div>${pill('rtPills', RT, st.rt)}
        <div class="setup-lbl sub">Gehzeit</div>${pill('durChips', DUR, st.dur)}
        <div class="setup-lbl sub">Anreise</div>
        <div class="mode-pick" id="modeChips">${[['oev', 'ÖV', 'Zug, Bus & Bahn', 'train'], ['auto', 'Auto', 'Start mit Parkplatz', 'car'], ['any', 'Beides', 'alle Touren', 'route']].map(([v, l, sub, ic]) => `<button type="button" class="mp-btn ${st.mode === v ? 'on' : ''}" data-v="${v}">${AP.ic(ic, 19)}<b>${l}</b><small>${sub}</small></button>`).join('')}</div>
      </details>
      <div class="go-dock"><button class="btn primary block" id="goResults">${AP.ic('compass', 18)} <span></span></button></div>
      <div class="dz-ai" style="margin-top:12px">
        <div class="dz-ai-head"><span class="dz-ai-ic">${AP.ic('spark', 15)}</span><b>Oder frag die KI direkt</b></div>
        <form class="dz-ai-form" id="dzAiForm"><input id="dzAiIn" type="text" placeholder="z. B. Rundtour ca. 10 km mit Sonne …" autocomplete="off" /><button type="submit" aria-label="KI fragen">${AP.ic('send', 16)}</button></form>
      </div>`;

    const updBtn = () => {
      const btn = AP.$('#goResults', el), spEl = AP.$('#goResults span', el);
      if (!btn) return;
      const ready = isReady(), c = ready ? matchCount() : 0;
      btn.classList.toggle('todo', !ready);
      btn.parentElement.classList.toggle('stick', ready);
      spEl.textContent = !ready ? 'Zuerst einen Tag wählen'
        : isSki() ? 'Skigebiete anzeigen' : c ? `${AP.fmtNum(c)} ${c === 1 ? 'Tour' : 'Touren'} anzeigen` : 'Nächste passende Touren anzeigen';
      const ws = AP.$('#wishSum', el), wl = wishes();
      if (ws) { ws.textContent = wl.length ? wl.join(' · ') : 'Zeit, Länge, Aufstieg, Anreise (freiwillig)'; ws.classList.toggle('on', !!wl.length); }
      AP.$$('[data-step]', el).forEach((x) => x.classList.toggle('ok', stepOk(x.dataset.step)));
      const pb = AP.$('#snowPref', el);
      if (pb) { pb.hidden = isSki(); AP.$$('#snowPills .km-pill', el).forEach((x) => x.classList.toggle('on', x.dataset.v === snowPref())); }
    };

    // ---- Wetter pro Gebiet: Karte, Rangliste, gewähltes Gebiet ----
    let wxOk = null; // null = lädt, true, false
    // Nur neu zählen, wenn sich ein Wunsch ändert, nicht bei jedem Tag oder Gebiet
    // Gebiete, die im Umkreis Touren haben. null = ganze Schweiz, alle Gebiete
    const inSet = () => { if (!ring()) return null; const s = new Set(tourN().keys()), h = WH.of(AP.home().ll); if (h) s.add(h); return s; };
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
      const key = [st.kind, st.dur, st.tot, AP.home()?.name, st.km, st.climb, st.rt, st.round, st.mode, AP.settings.tempo, AP.data.tours.length, ring() ? ring().ll + ':' + st.radius : ''].join('|');
      if (nMap && key === nKey) return nMap;
      nKey = key; return (nMap = countN());
    };
    const countN = () => {
      const n = new Map(), kOk = st.kind != null && st.kind !== 'ski';
      const rg0 = ring();
      for (const t of AP.data.tours) { if (rg0 && AP.dist(rg0.ll, t.s) > rg0.km * 1000) continue; if (!isTour(t) || (kOk ? !(kindOk(t) && durOk(t) && kmOk(t) && (st.mode == null || modeOk(t))) : t.winter !== winter)) continue; const r = WH.ofTour(t); if (r) n.set(r, (n.get(r) || 0) + 1); }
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
      const r = reg()?.id || (ring() ? WH.of(AP.home().ll) : null), many = reg()?.ids;
      AP.$$('[data-dwx]', el).forEach((s) => {
        const d = AP.isoDate(dayPlus(+s.dataset.dwx));
        // ohne Gebiet: das mittlere Gebiet der Schweiz, dazu als Balken, in wie viel der Schweiz es schön wird
        const pic = wxOk ? WH.dayPic(d, many ? null : r, many) : { html: '', title: '' };
        s.innerHTML = pic.html; s.title = pic.title;
      });
    };
    // Gewählte Regionen als Marken mit Kreuz, oder der Hinweis, wie man sie wählt
    const drawPick = () => {
      const box = AP.$('#whPick', el); if (!box || box.hidden) return;
      const L = picked().map((id) => WH.get(id)), h = AP.home();
      box.innerHTML = `<div class="reg-picked">${L.length ? L.map((r) => { const w = wxOk ? WH.day(r.id, iso()) : null; return `<button type="button" class="reg-tag" data-off="${r.id}" aria-label="${AP.esc(r.n)} entfernen">${w ? AP.wxIcon(w.code, 'wxi') : ''}<b>${AP.esc(r.n)}</b>${AP.ic('close', 13)}</button>`; }).join('') + (L.length > 1 ? '<button type="button" class="wh-more" id="regNone">Alle weg</button>' : '') : `<p class="reg-hint">${AP.ic('map', 16)}<span>Tippe Regionen auf der Karte oder unten an, auch mehrere. Ohne Auswahl gilt die ganze Schweiz.</span></p>`}</div>
        <button type="button" class="reg-home" id="regHome">${AP.ic('home', 15)}<span class="grow">${h ? `Anreise ab <b>${AP.esc(h.name)}</b>` : 'Startort für die Anreise (freiwillig)'}</span><em>${h ? 'Ändern' : 'Wählen'}</em></button>`;
      AP.$$('[data-off]', box).forEach((b) => (b.onclick = () => choose(b.dataset.off)));
      const no = AP.$('#regNone', box); if (no) no.onclick = () => { AP.haptic(6); st.regs = []; norm(); save(); drawWx(); updBtn(); };
      const n = AP.$('#byPick .flt-n', el), sp = AP.$('#byPick [data-by="reg"] span', el);
      if (L.length) { if (n) n.textContent = L.length; else sp?.insertAdjacentHTML('beforeend', ` <i class="flt-n num">${L.length}</i>`); } else n?.remove();
      AP.$('#regHome', box).onclick = () => X.pickOrigin(() => { save(); if (AP.app.view === 'discover') X.render(el); });
    };
    const drawSel = () => {
      const box = AP.$('#whSel', el); if (!box) return;
      const r = reg();
      drawPick();
      if (!r || !wxOk || r.ids) { box.innerHTML = ''; return; }
      const w = WH.day(r.id, iso()), alt = WH.better(r.id, iso(), 2);
      box.innerHTML = `<div class="wh-sel"><div class="wh-sel-h"><span class="wh-ic" style="--c:${WH.color(w)}">${w ? AP.wxIcon(w.code, 'wxi') : ''}</span><div class="grow"><b>${AP.esc(r.n)}</b><small>${w ? AP.esc([dayTxt().replace(/^./, (x) => x.toUpperCase()) + ' ' + WH.hrs(w.sun), WH.why(w)].filter(Boolean).join(', ')) : AP.esc(r.s)}</small></div><button type="button" class="wh-more" id="whMore">Details</button></div>
        ${WH.weekHtml(r.id, iso())}
        ${alt.length ? `<div class="wh-alt"><span>Sonniger in der Nähe:</span>${alt.map((x) => `<button type="button" class="km-pill sm" data-alt="${x.r.id}">${AP.esc(x.r.n)} · ${Math.round(x.w.sun)} h</button>`).join('')}</div>` : ''}</div>`;
      AP.$('#whMore', box).onclick = () => WH.detail(r.id, iso());
      AP.$$('[data-whd]', box).forEach((b) => (b.onclick = () => pickDay(+b.dataset.whd)));
      AP.$$('[data-alt]', box).forEach((b) => (b.onclick = () => choose(b.dataset.alt, true)));
    };
    const drawWx = () => {
      drawDays(); mapLayer(); drawSel();
      const lead = AP.$('#whLead', el);
      if (lead) { const s = AP.trip.paint(lead, iso(), X.regionsIn(), X.areaTxt()); lead.hidden = !s.best; const nx = AP.$('#whNext', el), h = AP.trip.nextHtml(); if (nx && nx._h !== h) { nx._h = h; nx.innerHTML = h; } const lb = AP.$('[data-lead]', lead); if (lb) lb.onclick = () => { if (!byReg() || !picked().includes(lb.dataset.lead)) choose(lb.dataset.lead, true); }; }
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
    const pickDay = (d) => { AP.haptic(5); setDay(d); save(); AP.$$('#dayStrip .day-card', el).forEach((x) => x.classList.toggle('on', +x.dataset.day === st.day)); const s = AP.$('#whStrip', el); if (s) s.scrollLeft = 0; drawWx(); updBtn(); };
    updBtn();
    if (WH.has(iso())) wxOk = true;
    drawWx();
    const loadWx = () => WH.load().then(() => { wxOk = true; }).catch(() => { wxOk = false; }).then(() => { if (token === renderToken && el.isConnected) drawWx(); });
    loadWx();
    // Kommt das Netz zurück (Funkloch, Tunnel), lädt die Prognose von selbst nach
    const back = () => { if (token !== renderToken || !el.isConnected) return removeEventListener('online', back); if (!wxOk) loadWx(); };
    addEventListener('online', back);
    // Skitouren und die andere Saison kommen etwas später dazu: Anzahl nachführen
    AP.data.all.then(() => { if (token === renderToken && el.isConnected) { updBtn(); if (wxOk) drawWx(); } }).catch(() => {});
    // Wetter-Übersicht heisst: die ganze Schweiz im Bild
    frame();

    // Handy: sobald man die Tour beschreibt, bekommt das Formular den ganzen Platz. Beim Wetter bleibt die Karte sichtbar.
    AP.$$('.setup-card', el).forEach((c) => c.addEventListener('click', (e) => { if (!AP.wide() && AP.panel.get() === 'half' && e.target.closest('button, input, summary') && !e.target.closest('#dayStrip, #whBox, #whSel, #byPick, #whPick')) AP.panel.set('full'); }));
    AP.$('#wish', el).ontoggle = (e) => { wishOpen = e.target.open; };
    AP.$$('#seasonSeg button', el).forEach((b) => (b.onclick = () => {
      if ((b.dataset.s === 'winter') === winter) return;
      AP.setup.season(b.dataset.s);
      X.render(el);
    }));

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
          const res = (await AP.search.query(q).catch(() => [])).filter((x) => x.ll && x.kind !== 'tour').slice(0, 6);
          if (!drop.isConnected || inp.value.trim() !== q) return;
          if (!res.length) { drop.innerHTML = `<p class="muted" style="margin:0;padding:10px 12px">${navigator.onLine === false ? 'Ohne Internet geht die Ortssuche nicht. Wähle «Ganze CH» oder deinen Standort.' : `Kein Ort «${AP.esc(q)}» gefunden.`}</p>`; drop.classList.remove('hidden'); return; }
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
      if (km < 999 && !AP.home()) { wantRad = km; AP.toast('Gib zuerst deinen Startort ein, dann gilt der Umkreis'); AP.panel.set(AP.wide() ? AP.panel.get() : 'full'); setTimeout(() => inp?.focus(), 60); return; }
      st.radius = km; st.by = 'km'; norm(); save(); syncRad(); updBtn(); drawWx(); frame();
    }));
    AP.$$('#dayStrip .day-card', el).forEach((b) => (b.onclick = () => pickDay(+b.dataset.day)));
    const recount = () => { updBtn(); if (wxOk != null) drawWx(); };
    AP.$$('#kindChips .kchip', el).forEach((b) => (b.onclick = () => { AP.haptic(5); st.kind = b.dataset.v; st.snow = null; save(); AP.$$('#kindChips .kchip', el).forEach((x) => x.classList.toggle('on', x === b)); recount(); }));
    const pills = (id, key) => AP.$$(`#${id} .km-pill`, el).forEach((b) => (b.onclick = () => { AP.haptic(5); st[key] = b.dataset.v; save(); AP.$$(`#${id} .km-pill`, el).forEach((x) => x.classList.toggle('on', x === b)); recount(); }));
    AP.$$('#lvlPills [data-v]', el).forEach((b) => (b.onclick = () => { AP.haptic(5); AP.settings.level = +b.dataset.v; AP.$$('#lvlPills [data-v]', el).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); recount(); }));
    pills('kmChips', 'km'); pills('durChips', 'dur'); pills('totChips', 'tot'); pills('climbPills', 'climb'); pills('rtPills', 'rt'); pills('snowPills', 'snow');
    AP.$$('#modeChips .mp-btn', el).forEach((b) => (b.onclick = () => { AP.haptic(5); st.mode = b.dataset.v; save(); AP.$$('#modeChips .mp-btn', el).forEach((x) => x.classList.toggle('on', x === b)); recount(); }));

    AP.$('#goResults', el).onclick = () => {
      const ms = missing();
      if (isReady()) {
        if (st.km == null) st.km = 'any';
        if (st.kind == null) st.kind = 'all';
        if (st.mode == null) st.mode = 'any';
        save();
        return showResults();
      }
      // zum ersten fehlenden Schritt springen und ihn kurz hervorheben
      AP.haptic(6);
      if (!AP.wide() && ms[0][0] !== 'place') AP.panel.set('full');
      const l = AP.$(`[data-step="${ms[0][0]}"]`, el); if (!l) return;
      const sc = AP.$('#panelScroll');
      sc.scrollTo({ top: Math.max(0, l.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 18), behavior: 'smooth' });
      l.classList.remove('ask'); void l.offsetWidth; l.classList.add('ask');
    };
    const showResults = () => {
      AP.haptic(8);
      norm();
      st.view = 'tours'; st.area = null; ringFit = true;
      X.toStep('results');
    };
    AP.$('#dzAiForm', el).onsubmit = (e) => { e.preventDefault(); const q = AP.$('#dzAiIn', el).value.trim(); AP.ai.open(q || undefined); };
  }

  // ---------- Lokales Insider-Wissen im kleinen Umkreis (Wikipedia Geosearch mit Foto & Kurztext) ----------
  const insiderCache = new Map();
  const BORING = /^(schweiz|suisse|svizzera|svizra)$|\b(bahnhof|haltestelle|gemeinde|bezirk|kanton|wahlkreis|schulhaus|schule|gymnasium|spital|krankenhaus|autobahn|hauptstrasse|liste der|friedhof|gefängnis|kaserne|kraftwerk|kläranlage|einkaufszentrum|stadion|flugplatz)\b/i;
  const COOL = /\b(burg|ruine|schloss|wasserfall|schlucht|tobel|brücke|hängebrücke|aussicht|turm|höhle|grotte|see\b|weiher|berg|gipfel|grat|pass\b|gletscher|kapelle|kloster|abtei|altstadt|park|garten|mühle|naturschutz|moor|seilbahn|standseilbahn|museum|denkmal|quelle|felsen|panorama)\b/i;
  async function insiderNear(ll, radKm) {
    const rM = Math.min(10000, Math.max(4000, Math.round((radKm || 15) * 1000)));
    const key = `${ll[0].toFixed(2)},${ll[1].toFixed(2)}:${rM}`;
    if (insiderCache.has(key)) return insiderCache.get(key);
    const lang = ll[0] < 7.2 && ll[1] < 47 ? 'fr' : ll[1] < 46.45 && ll[0] > 8.4 && ll[0] < 9.3 ? 'it' : 'de';
    const u = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', origin: '*',
      generator: 'geosearch', ggscoord: `${ll[1].toFixed(4)}|${ll[0].toFixed(4)}`, ggsradius: String(rM), ggslimit: '45',
      prop: 'pageimages|extracts|coordinates', pithumbsize: '500', exintro: '1', explaintext: '1', exsentences: '2'
    });
    const p = AP.fetchJSON(u, { ttl: 36e5, timeout: 9000 }).then((d) => {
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
    }).catch(() => []);
    insiderCache.set(key, p);
    return p;
  }

  let lastMapArea = '';
  const flyAreaOnce = (o) => {
    const k = `${o.ll[0].toFixed(3)},${o.ll[1].toFixed(3)}:${RAD()}`;
    if (k === lastMapArea) return;
    lastMapArea = k;
    if (o.reg) AP.map.fit([[o.reg.bb[0], o.reg.bb[1]], [o.reg.bb[2], o.reg.bb[3]]], { duration: 700 }); else AP.map.flyTo(o.ll, radZoom(RAD()));
  };

  // ---------- Orte & Geheimtipps (einziger Ort für Schöne Orte & Insider — keine Doppelungen!) ----------
  async function renderAreaSights(el, o, winter, counts, token) {
    const box = AP.$('#tlist', el), hdr = AP.$('#resHead', el);
    const scat = st.sightCat || 'all';
    const cats = [['all', 'Alle'], ['insider', 'Geheimtipps'], ['speziell', 'Speziell'], ['see', 'Seen'], ['wasser', 'Wasser & Schlucht'], ['aussicht', 'Aussicht'], ['dorf', 'Dörfer & Kultur']];
    const catOk = (s) => scat === 'all' ? true : scat === 'wasser' ? (s.cat === 'wasser' || s.cat === 'schlucht') : scat === 'dorf' ? (s.cat === 'dorf' || s.cat === 'kultur') : s.cat === scat;
    const filteredSights = scat === 'insider' ? [] : counts.sights.filter(catOk);
    const near = !o.allCh, loc = near || !!o.reg;
    AP.map.showTours([]);
    AP.map.showHuts?.([]);
    // Schöne Orte NUR hier auf der Karte anzeigen
    AP.map.showSights(filteredSights.slice(0, 40));
    flyAreaOnce(o);
    if (hdr) hdr.innerHTML = `<b>Orte & Geheimtipps</b><span class="muted">${o.reg ? AP.esc(o.name) : RAD() >= 999 ? 'ganze Schweiz' : 'Umkreis ' + st.radius + ' km'}</span>`;
    box.innerHTML = `
      <div class="chips" id="sCatChips" style="margin-bottom:10px">${cats.map(([v, l]) => `<button class="chip sm ${scat === v ? 'on' : ''}" data-sc="${v}">${l}</button>`).join('')}</div>
      ${!loc && scat === 'insider' ? '<p class="muted">Lokale Geheimtipps gibt es rund um einen Ort. Wähle unter «Filter» einen Ort, dann zeige ich sie dir.</p>' : ''}
      ${loc && (scat === 'all' || scat === 'insider') ? `<div class="label" style="margin-top:4px">Lokale Geheimtipps in der Nähe</div><div id="areaInsider"><div class="skeleton sk-card" style="height:82px"></div></div>` : ''}
      ${scat !== 'insider' ? `<div class="label" style="margin-top:14px">Bekannte & spezielle Orte (${filteredSights.length})</div>
        <div id="areaCurated">${filteredSights.length ? filteredSights.slice(0, 30).map((s) => `<button class="tcard vis-card" data-sight="${s.id}">
          <div class="tc-cover sight-cov" data-sthumb="${s.id}"><span class="tc-diff">${AP.esc(AP.place.CAT[s.cat] || 'Ort')}</span>${near ? `<span class="tc-dist num">${s.d.toFixed(0)} km</span>` : ''}</div>
          <div class="tc-body"><div class="t-title" style="padding-right:0">${AP.esc(s.name)}</div><div class="t-from">${AP.esc(s.region)}</div><p class="muted" style="margin:6px 0 0;font-size:13px;line-height:1.4">${AP.esc(s.desc)}</p>${o.ll && near ? `<div class="sg-way" data-way="${s.id}"><span>${AP.ic('train', 15)} ca. ${AP.fmtMin(estOev(o, { s: s.ll }))}</span><span>${AP.ic('car', 15)} ${s.up ? 'bis Talstation' : `ca. ${AP.fmtMin(estCar(o, { s: s.ll }))}`}</span></div>` : ''}</div>
        </button>`).join('') : `<p class="muted">Keine Orte in dieser Kategorie ${o.reg ? 'in diesem Gebiet' : 'im Umkreis'}.</p>`}</div>` : ''}`;
    AP.$$('[data-sc]', box).forEach((b) => (b.onclick = () => { st.sightCat = b.dataset.sc; save(); renderAreaSights(el, o, winter, counts, token); }));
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
          if (w && r) w.innerHTML = AP.ic('car', 15) + (list[i].up || AP.tour.carFree?.(list[i].ll) ? ' bis Talstation' : r.off > 700 ? ' nur bis in die Nähe' : ` ${AP.fmtMin(r.min)}`);
        });
      }).catch(() => {});
      const ovLoad = async (s) => {
        const from = await AP.transit.originStop(o);
        if (!from || !s.st) return;
        const c = AP.dayplan.pick(await AP.transit.connections(from.id, s.st[0], { date, time: '08:30', limit: 3 }));
        const w = alive() && way(s)?.children[0];
        if (w) w.innerHTML = AP.ic('train', 15) + (c ? ` ${AP.fmtMin(c.min)}${s.st[2] > 900 ? ', dann zu Fuss' : ''}` : ' an diesem Tag kein ÖV');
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
    if (loc && (scat === 'all' || scat === 'insider')) {
      const ins = await insiderNear(o.ll, o.reg ? 10 : st.radius);
      if (token !== renderToken || !box.isConnected) return;
      const ib = AP.$('#areaInsider', box);
      if (ib) {
        ib.innerHTML = ins.length ? `<div class="ins-list">${ins.slice(0, scat === 'insider' ? 18 : 6).map((x, i) => `<button class="ins-card" data-ins="${i}">
          ${x.img ? `<img class="ins-img" src="${AP.esc(x.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="ins-img ph-empty">${AP.ic('star', 20)}</div>`}
          <div class="ins-body"><b>${AP.esc(x.name)}</b>${near ? `<small class="muted">${x.d.toFixed(1)} km entfernt</small>` : ''}<p>${AP.esc(x.desc)}</p></div>
        </button>`).join('')}</div>` : '<p class="muted" style="margin:0">Keine zusätzlichen lokalen Einträge gefunden.</p>';
        AP.$$('[data-ins]', ib).forEach((b) => (b.onclick = () => { const x = ins[+b.dataset.ins]; AP.app.go('place', { ll: x.ll, name: x.name }); }));
      }
    }
  }

  // 3.55: Orte und Hütten wie Touren: Maus drauf (PC) oder hinscrollen (Handy) = Karte fliegt sanft hin
  let placeIo = null, placeMoved = false;
  function placeSync(box, sel, llOf, overview, onHl) {
    if (placeIo) placeIo.disconnect();
    const cards = AP.$$(sel, box);
    if (!cards.length || !AP.map.gl || AP.map.noGL) return;
    let leaveT = 0, cur = null;
    const go = (c, ms) => {
      const ll = llOf(c); if (!ll || c === cur) return;
      cur = c;
      cards.forEach((x) => x.classList.toggle('hl', x === c));
      AP.map.hlPoint(ll); if (onHl) onHl(c);
      AP.map.flyTo(ll, Math.max(12.6, Math.min(14, AP.map.gl.getZoom() + 1.2)), { duration: ms });
    };
    cards.forEach((c) => (c.onmouseenter = () => { clearTimeout(leaveT); go(c, 650); }));
    box.onmouseleave = () => { clearTimeout(leaveT); leaveT = setTimeout(() => { cur = null; cards.forEach((x) => x.classList.remove('hl')); AP.map.hlPoint(null); if (onHl) onHl(null); if (overview && overview.length) AP.map.fit(overview, { maxZoom: 12.5, duration: 700 }); }, 140); };
    const root = AP.$('#panelScroll');
    if (!AP.wide() && root && 'IntersectionObserver' in window) {
      placeMoved = false;
      if (!root._apPlace) { root._apPlace = true; root.addEventListener('scroll', () => { placeMoved = true; }, { passive: true }); }
      const seen = new Map();
      placeIo = new IntersectionObserver((es) => {
        es.forEach((e) => seen.set(e.target, e.isIntersecting));
        if (!placeMoved || AP.app.view !== 'discover' || AP.panel.get() === 'full') return;
        const first = cards.find((c) => seen.get(c));
        if (first) go(first, 700);
      }, { root, rootMargin: '-22% 0px -55% 0px' });
      cards.forEach((c) => placeIo.observe(c));
    }
  }

  // ---------- Hütten, Webcams & Eigenes Planen (mit direkten Fotos & starken Hütten-Daten!) ----------
  async function renderAreaHuts(el, o, counts) {
    const box = AP.$('#tlist', el), hdr = AP.$('#resHead', el);
    const HUT_TYP = ['Bewartete Hütte', 'Biwak / Unterstand', 'Berggasthaus'];
    if (hdr) hdr.innerHTML = `<b>Hütten & Webcams</b><span class="muted">${counts.huts.length} Hütten · ${counts.cams.length} Webcams</span>`;
    AP.map.showTours([]);
    AP.map.showSights([]);
    const huts = counts.huts.slice(0, 30);
    AP.map.showHuts?.(huts);
    if (huts.length) AP.map.fit(huts.slice(0, o.allCh ? 30 : 12).map((h) => [h[2], h[1]]).concat(o.allCh ? [] : [o.ll]));
    else flyAreaOnce(o);
    box.innerHTML = `
      <button class="plan-cta" id="hubCams" style="margin-top:0;margin-bottom:14px"><span class="pc-ic">${AP.ic('camera', 20)}</span><div class="grow"><b>Webcams hier ansehen${counts.cams.length ? ` (${counts.cams.length})` : ''}</b><small>${o.allCh ? 'Live-Bilder aus der ganzen Schweiz' : `Live-Bilder rund um ${AP.esc(o.name || 'diesen Ort')}`}, auch auf der Karte</small></div>${AP.ic('next', 18)}</button>
      <div class="label" style="margin-top:4px">Berghütten & Beizli (${counts.huts.length})</div>
      <div id="hutCards">${huts.length ? huts.map((h, i) => {
        const typ = HUT_TYP[h[4]] || 'Berghütte';
        const zone = h[3] >= 2500 ? 'Hochalpin' : h[3] >= 1800 ? 'Alpin' : 'Bergstufe';
        return `<button class="tcard vis-card" data-hut="${i}">
          <div class="tc-cover hut-cov" data-hthumb="${i}">
            <span class="tc-num hut">${i + 1}</span>
            <span class="tc-diff">${AP.esc(typ)}</span>
            ${h[3] ? `<span class="tc-dist num">${AP.fmtNum(h[3])} m</span>` : ''}
          </div>
          <div class="tc-body">
            <div class="t-title" style="padding-right:0">${AP.esc(h[0])}</div>
            <div class="t-from">${[h[3] ? zone : '', o.allCh ? '' : `${Math.round(h.d)} km entfernt`, h[5] ? 'mit Webseite' : ''].filter(Boolean).join(' · ')}</div>
            ${AP.settings.season === 'winter' && h[4] === 0 && h[3] >= 1500 ? '<div class="tags" style="margin-top:6px"><span class="tag orange">im Winter oft nicht bewartet, vorher anfragen</span></div>' : ''}
          </div>
        </button>`;
      }).join('') : `<p class="muted" style="margin:0">Keine Hütten ${o.reg ? 'in diesem Gebiet' : 'in diesem Umkreis'}.</p>`}</div>`;
    AP.$('#hubCams', box).onclick = () => AP.app.go('webcams', o.allCh && !o.reg ? {} : { ll: o.ll, name: o.name || 'gewähltem Ort' });
    placeSync(AP.$('#hutCards', box) || box, '[data-hut]', (c) => { const h = huts[+c.dataset.hut]; return h && [h[2], h[1]]; }, huts.slice(0, 12).map((h) => [h[2], h[1]]).concat(o.allCh ? [] : [o.ll]), (c) => AP.map.hlHut?.(c ? +c.dataset.hut : -1));
    AP.$$('[data-hut]', box).forEach((b) => {
      const idx = +b.dataset.hut, h = huts[idx];
      if (!h) return;
      b.onclick = () => {
        AP.map.hlHut?.(idx);
        AP.app.go('place', { ll: [h[2], h[1]], name: h[0], ele: h[3] || null, typ: h[4], url: h[5] || '', type: 'hut' });
      };
    });
    // Direkte Fotos für alle Hütten-Karten beim Scrollen laden
    const curTok = renderToken;
    const loadHutPhoto = (cov) => {
      if (!cov || cov.dataset.loaded) return;
      cov.dataset.loaded = '1';
      const h = huts[+cov.dataset.hthumb]; if (!h) return;
      AP.street?.thumbFor?.([h[2], h[1]], h[0], { region: 'Schweiz', seed: 'hut:' + h[0] }).then((url) => {
        if (!url || curTok !== renderToken || !cov.isConnected || cov.querySelector('img')) return;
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
  const sig = () => JSON.stringify([AP.settings.season, AP.home()?.name || '', st.step, st.view, st.kind, st.day, st.by, st.radius, st.regs, st.dur, st.tot, st.climb, st.rt, st.km, st.mode, st.sort, st.snow, st.areaName || '']);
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
  X.render = async (el, opts = {}) => {
    const isRestore = !!opts.restore && !!X._saved;
    const saved = isRestore ? X._saved : null;
    if (!isRestore) AP.map.hlTour(null);
    const o = AP.settings.origin;
    const winter = AP.settings.season === 'winter';
    const token = ++renderToken;
    // Schritt 1: Zuerst Filter & Reichweite wählen – erst nach Bestätigung kommen die Ergebnisse!
    if (!o || st.step !== 'results') { lastMapArea = ''; await renderSetup(el, winter, token); if (saved?.scroll && token === renderToken) { const sc = AP.$('#panelScroll'); if (sc) sc.scrollTop = saved.scroll; } return; }
    await WH.ready;
    norm();
    if (AP.app.view === 'discover') WH.circle(ring());
    const rg = reg(), h = hub(o);
    WH.layer(rg ? { sel: selSet(), outline: true } : null);

    const view = ['tours', 'sights', 'huts'].includes(st.view) ? st.view : 'tours';
    st.view = view;
    const inTours = view === 'tours', inSights = view === 'sights', inHuts = view === 'huts';
    if (!kinds().some((k) => k[0] === st.kind) || st.kind === 'sights') st.kind = RAD() >= 999 && !rg && !winter ? 'pop' : 'all';

    await AP.data.ready;
    if (winter && ['all', 'big', 'skitour'].includes(st.kind)) await AP.data.load('ski');
    if (token !== renderToken) return;

    // Alle Funde in der gewählten Area sammeln (Mini-Spaziergänge unter 45 min ausfiltern!)
    await accReady;
    const inArea = (t) => (st.area ? st.area.contains(t.s) : inHere(o, t));
    const areaN = st.kind === 'ski' && winter ? null : AP.data.tours.filter((t) => wanted(t) && inArea(t)).length;
    const areaSights = AP.data.sights.filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter') && inRad(o, s.ll))
      .map((s) => ({ ...s, d: AP.dist(h.ll, s.ll) / 1000 })).sort((a, b) => (h.allCh ? (a.rank || 9) - (b.rank || 9) || a.d - b.d : a.d - b.d));
    const areaHuts = (AP.data.poi?.huts || []).filter((x) => inRad(o, [x[2], x[1]]))
      .map((x) => Object.assign([...x], { d: AP.dist(h.ll, [x[2], x[1]]) / 1000 })).sort((a, b) => a.d - b.d);
    const areaCams = await AP.webcams.nearby(h.ll, rg ? (rg.ids ? Math.min(250, Math.max(30, AP.dist([rg.bb[0], rg.bb[1]], [rg.bb[2], rg.bb[3]]) / 2000)) : 30) : RAD() >= 999 ? 250 : st.radius, 16).catch(() => []);
    if (token !== renderToken) return;
    const counts = { sights: areaSights, huts: areaHuts, cams: areaCams };

    syncDay();
    const dayInfo = days()[st.day] || days()[0];
    const nFlt = [st.dur !== 'any', !!totTxt(), st.climb !== 'any', st.rt !== 'any', st.kind !== 'all', st.km && st.km !== 'any', winter && !!st.snow].filter(Boolean).length;
    const kmLbl = KM_FLT.find((x) => x[0] === (st.km || 'any'))?.[1];
    const home = AP.home();
    const sumTxt = [rg ? (home ? 'ab ' + home.name : '') : '', ring() ? `${st.radius} km` : '', dayInfo.i > 1 ? `${dayInfo.top} ${dayInfo.num}.` : dayInfo.top, (st.km && st.km !== 'any') ? kmLbl : '', X.mode() === 'auto' ? 'Auto' : X.mode() === 'oev' ? 'ÖV' : ''].filter(Boolean).join(' · ');
    el.innerHTML = `
      <div class="area-head">
        <button class="f-pill on" id="editSetup" style="height:36px;padding:0 12px">${AP.ic('filter', 14)}<span>Filter${nFlt ? ` <i class="flt-n num">${nFlt}</i>` : ''}</span></button>
        <button class="area-pill" id="originBtn" title="Filter & Gebiet anpassen"><b>${AP.esc(h.name)}</b><small class="muted" style="margin-left:4px;font-size:11px;white-space:nowrap">${AP.esc(sumTxt)}</small></button>
        <div class="seg season-seg compact" id="seasonSeg" role="group" aria-label="Saison">
          <button data-s="summer" class="${!winter ? 'on' : ''}" aria-label="Sommer">${AP.ic('sun', 15)}</button>
          <button data-s="winter" class="${winter ? 'on' : ''}" aria-label="Winter">${AP.ic('snow', 15)}</button>
        </div>
      </div>
      <div class="dz-nav" id="dzTabs" role="tablist">
        <button data-v="tours" class="${inTours ? 'on' : ''}">${st.kind === 'ski' && winter ? 'Skigebiete' : `Touren <span id="tabN">${AP.fmtNum(areaN)}</span>`}</button>
        <button data-v="sights" class="${inSights ? 'on' : ''}">Orte & Tipps</button>
        <button data-v="huts" class="${inHuts ? 'on' : ''}">Hütten <span>${areaHuts.length}</span></button>
      </div>
      <div class="res-by">${bySeg('byRes')}${byReg() ? `<div class="res-regs" role="group" aria-label="Regionen">${regChips()}</div>`
        : home ? `<div class="res-rad" role="group" aria-label="Umkreis in Kilometern">${RADII.map(([km, l]) => `<button type="button" data-rr="${km}" class="${st.radius === km ? 'on' : ''}" aria-pressed="${st.radius === km}">${l.replace(' km', '')}</button>`).join('')}</div>`
          : `<button type="button" class="reg-home" id="resHome">${AP.ic('home', 15)}<span class="grow">Startort für den Umkreis</span><em>Wählen</em></button>`}</div>
      <div id="resWx"></div>
      ${winter && inTours ? '<div id="snowNow"></div>' : ''}
      <div id="lateNote"></div>
      <div id="resHead" class="res-head"></div>
      <div class="tlist" id="tlist"><div class="skeleton sk-card"></div></div>`;

    AP.$('#editSetup', el).onclick = () => { AP.haptic(6); X.toStep('filter'); };
    AP.$('#originBtn', el).onclick = () => { AP.haptic(6); X.toStep('filter'); };
    AP.$$('#seasonSeg button', el).forEach((b) => (b.onclick = () => { if ((b.dataset.s === 'winter') === winter) return; AP.setup.season(b.dataset.s); X.render(el); }));
    AP.$$('#dzTabs button', el).forEach((b) => (b.onclick = () => { st.view = b.dataset.v; save(); X.render(el); }));

    AP.$$('[data-rr]', el).forEach((b) => (b.onclick = () => { if (st.radius === +b.dataset.rr) return; AP.haptic(5); st.radius = +b.dataset.rr; st.area = null; norm(); save(); ringFit = true; X.render(el); }));
    bindBy(AP.$('#byRes', el), () => { ringFit = true; X.render(el); });
    AP.$$('[data-rg]', el).forEach((b) => (b.onclick = () => { AP.haptic(5); regScroll = b.parentElement.scrollLeft; toggleReg(b.dataset.rg); st.area = null; save(); ringFit = true; X.render(el); }));
    { const rr = AP.$('.res-regs', el); if (rr) { rr.scrollLeft = regScroll; regScroll = 0; } }
    const rh = AP.$('#resHome', el); if (rh) rh.onclick = () => X.pickOrigin(() => { if (AP.home() && st.radius >= 999) st.radius = 50; norm(); save(); ringFit = true; X.render(el); });
    const rOn = AP.$('.res-rad button.on', el); if (rOn) rOn.parentElement.scrollLeft = Math.max(0, rOn.offsetLeft - rOn.parentElement.offsetLeft - rOn.parentElement.clientWidth / 2 + rOn.offsetWidth / 2);
    resWx(el, o, token);
    if (inSights) return renderAreaSights(el, h, winter, counts, token);
    if (inHuts) return renderAreaHuts(el, h, counts);
    // In Touren: keine Stern-Orte oder Hütten-Pins auf der Karte, Fokus voll auf Touren!
    AP.map.showSights([]);
    AP.map.showHuts?.([]);
    if (winter) snowNow(el, h);
    if (winter && st.kind === 'ski') return renderSki(el, o, token);
    await AP.data.all.catch(() => {});
    await accReady;
    if (token !== renderToken) return;
    let relaxedMsg = '';
    const exact = AP.data.tours.filter((t) => wanted(t) && inArea(t)), exactS = new Set(exact);
    let pool = exact;
    { const tn = AP.$('#tabN', el); if (tn) tn.textContent = AP.fmtNum(exact.length); }
    const nTxt = (n) => (n === 1 ? 'passt nur eine Tour' : n ? `passen nur ${n} Touren` : 'passt keine Tour');
    // Gebiet mit wenig Treffern: Touren aus den Nachbargebieten dazu, das gewählte Gebiet bleibt zuoberst
    if (!st.area && rg && pool.length < 10) {
      const all = AP.data.tours.filter(wanted), add = [], nm = [];
      for (const r of WH.list.filter((x) => !inReg(rg, x.id)).sort((a, b) => regKm(a.id) - regKm(b.id)).slice(0, 6)) {
        const p = all.filter((t) => WH.ofTour(t) === r.id); if (!p.length) continue;
        add.push(...p); nm.push(r.n);
        if (pool.length + add.length >= 10) break;
      }
      if (add.length) { pool = exact.concat(add); relaxedMsg = `${rg.ids ? 'In deinen Regionen' : 'In der Region ' + rg.n} ${nTxt(exact.length)}. ${exact.length ? 'Weiter unten' : 'Hier'} stehen Touren aus der Nachbarschaft: ${nm.join(', ')}.`; }
    }
    // Immer ZUERST Radius erweitern und gewählte Art + km-Bereich EXAKT behalten (keine falschen Routen!)
    if (!st.area && pool.length < 10 && o && RAD() < 999) {
      // 3.64: Umkreis nur so weit öffnen wie nötig (nicht gleich die ganze Schweiz), eigene Treffer zuerst
      const all = AP.data.tours.filter(wanted);
      for (const km of [50, 80, 100, 150, 200, 999]) {
        if (km <= st.radius) continue;
        const p = km === 999 ? all : all.filter((t) => AP.dist(o.ll, t.s) <= km * 1000);
        if (p.length < 10 && km !== 999) continue;
        if (p.length > pool.length) { pool = p; relaxedMsg = `Im Umkreis ${st.radius} km ${nTxt(exact.length)}. ${exact.length ? 'Weiter unten' : 'Hier'} stehen die nächsten ${km === 999 ? 'in der ganzen Schweiz' : `bis ${km} km`}.`; }
        break;
      }
    }
    // Nur wenn es schweizweit fast keine Treffer für diese exakte km-Spanne gibt: km leicht öffnen, Art bleibt strikt!
    if (!st.area && pool.length < 5) {
      const pKind = AP.data.tours.filter((t) => isTour(t) && kindOk(t) && modeOk(t));
      if (pKind.length > pool.length) {
        relaxedMsg = `Mit dieser Länge ${nTxt(pool.length)}. ${pool.length ? 'Weiter unten' : 'Hier'} stehen ähnliche Touren mit anderer Länge.`;
        pool = pKind;
      }
    }
    X._relaxed = relaxedMsg;
    if (!reg() && !WH.has(AP.isoDate(X.date()))) await Promise.race([WH.load().catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
    if (token !== renderToken) return;
    // Schnee pro Tour: sofort, wenn die Messwerte schon da sind, sonst gleich nachgereicht
    const snowReady = winter && AP.snowcover?.grid;
    // Bei tausenden Touren zwischendurch Luft holen, damit Karte und Finger flüssig bleiben
    const pre = [];
    if (!(await inSlices(pool, (t) => {
      const r = { t, reg: WH.ofTour(t), est: estTravel(o, t), snw: snowReady && t.winter ? AP.snow.tour(t) : null };
      r.late = X.tooLate(t, r.est); r.dark = X.tooLong(t, r.est); r.bonus = attract(t); r.far = !!relaxedMsg && !exactS.has(t); r.score = baseScore(r);
      pre.push(r);
    }, token))) return;
    results = pre;
    results = arrange(results);
    // Grosszügige Auswahl für jeden Filterfall: sehr viele abwechslungsreiche Touren sofort sichtbar
    const radBatch = 120;
    X.all = results; X.shown = radBatch;
    results = results.slice(0, radBatch);
    userScrolled = false;
    areaChip(el);
    const lateN = results.filter((r) => r.late).length;
    AP.$('#lateNote', el).innerHTML = lateN && lateN === results.length
      ? `<div class="late-bar">${AP.ic('clock', 15)}<span>Heute spät zum Starten</span><button id="toTomorrow">Morgen zeigen</button></div>`
      : lateN ? `<div class="late-bar soft">${AP.ic('clock', 15)}<span>${lateN} Touren heute zu lang – stehen weiter unten</span></div>` : '';
    // Sommertouren im Winter: einmal klar sagen, mit direktem Weg zu den Wintertouren
    const offN = winter ? 0 : results.filter((r) => AP.data.offSeason(r.t, X.date())).length;
    if (offN > results.length / 3) {
      AP.$('#lateNote', el).insertAdjacentHTML('afterbegin', `<div class="late-bar">${AP.ic('snow', 15)}<span>Sommerwege oft verschneit</span><button id="toWinter">Wintertouren</button></div>`);
      AP.$('#toWinter', el).onclick = () => { AP.setup.season('winter'); X.render(el); };
    }
    const tt = AP.$('#toTomorrow', el); if (tt) tt.onclick = () => { X.setDay(1); X.render(el); };
    wxDone = false;
    X._all = isRestore || !!saved?.scroll;
    drawList(el, isRestore);
    if (saved) {
      // Exakte Scroll-Position & Kartenkamera beim Zurückkommen wiederherstellen (kein Rücksprung zur Standard-Ansicht!)
      requestAnimationFrame(() => {
        const sc = AP.$('#panelScroll');
        if (sc && saved.scroll) sc.scrollTop = saved.scroll;
        if (saved.cam && AP.map.gl && !AP.map.noGL && !(AP.app.camHandled && Date.now() - AP.app.camHandled < 4000)) AP.map.gl.jumpTo(saved.cam);
      });
    }
    if (!results.length) return;
    // Liste nur neu ordnen, solange man noch nicht darin blättert (sonst springt sie unter dem Finger)
    const reading = () => { const sc = AP.$('#panelScroll'), hdr = AP.$('#resHead', el); return !!(sc && hdr && sc.scrollTop > hdr.offsetTop - 40); };
    if (winter && !snowReady) AP.snowcover?.prepare().then(async (g) => {
      if (!g || token !== renderToken || !(await inSlices(X.all, (r) => { if (r.t.winter) AP.snow.tour(r.t); }, token))) return;
      X.all.forEach((r) => { if (r.t.winter) { r.snw = AP.snow.tour(r.t); r.score = baseScore(r) + (r.wxv && st.sort !== 'travel' ? (r.wxv === 'r' ? 150 : r.wxv === 'y' ? 45 : 0) : 0); } });
      if (!reading()) { X.all = arrange(X.all); results = X.all.slice(0, results.length); drawList(el, true); } else swapAll(el, results);
    }).catch(() => {});
    // Wetter am höchsten Punkt für alle Kandidaten in einer Anfrage
    const date = AP.isoDate(X.date());
    try {
      if (!(await addWx(results, date)) || token !== renderToken) return;
      const scrolledIn = reading();
      if (!scrolledIn) results = arrange(results);
      wxDone = true;
      if (scrolledIn) swapAll(el, results); else drawList(el, true);
    } catch { /* ohne Wetter weiter */ }
    if (AP.home()) loadConnections(el, token, date);
  };

  // Wetter am höchsten Punkt für mehrere Touren in einer Anfrage
  async function addWx(rs, date) {
    const wx = await AP.weather.daily(rs.map((r) => ({ ll: highPoint(r.t), ele: r.t.max })), date, rs.some((r) => r.t.winter));
    rs.forEach((r, i) => {
      const w = (r.wx = wx[i]);
      r.wxv = !w || w.code == null ? null : w.code >= 95 || (w.pp >= 70) || w.gust >= 70 ? 'r' : w.pp >= 40 || w.gust >= 50 ? 'y' : 'g';
      r.score = baseScore(r) + (st.sort === 'travel' ? 0 : r.wxv === 'r' ? 150 : r.wxv === 'y' ? 45 : 0);
    });
    return true;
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
  // In kleinen Portionen, damit das Scrollen dabei nicht stockt
  function swapAll(el, rs, i0 = 0) {
    const tok = renderToken; let i = 0;
    const step = () => { if (tok !== renderToken || !el.isConnected) return; const t0 = performance.now(); while (i < rs.length && performance.now() - t0 < 5) { swapWx(el, rs[i], i0 + i); i++; } if (i < rs.length) requestAnimationFrame(step); };
    step();
  }
  // Wetter auf einer schon gezeichneten Karte nachtragen (Foto und Platz bleiben)
  function swapWx(el, r, i) {
    const c = AP.$(`.tcard[data-key="${CSS.escape(r.t.key)}"]`, el); if (!c) return;
    const tmp = document.createElement('div'); tmp.innerHTML = cardHtml(r, i);
    const w = AP.$('.tc-wx', tmp), ow = AP.$('.tc-wx', c); if (w) { if (ow) ow.replaceWith(w); else AP.$('.tc-num', c)?.after(w); }
    ['.t-spark', '.t-tags'].forEach((q) => { const n = AP.$(q, tmp), old = AP.$(q, c); if (n && old) old.replaceWith(n); });
    const s = AP.$('.t-snow', tmp), os = AP.$('.t-snow', c); if (s) { if (os) os.replaceWith(s); else AP.$('.t-tags', c)?.before(s); }
  }

  // ---------- Wetter der nächsten Tage im Gebiet: Tag direkt wechseln, sonnigere Gebiete daneben ----------
  async function resWx(el, o, token) {
    try { await WH.load(); } catch { return; }
    const box = AP.$('#resWx', el); if (!box || token !== renderToken) return;
    const iso = AP.isoDate(X.date()), many = reg()?.ids ? WH.rank(iso).filter((x) => reg().ids.has(x.r.id)) : null;
    const r = many ? many[0]?.r : reg() || (st.where === 'near' && AP.home() ? WH.get(WH.of(AP.home().ll)) : null);
    const go = (id) => { AP.haptic(6); pickReg(id); st.area = null; save(); const sc = AP.$('#panelScroll'); if (sc) sc.scrollTop = 0; X.render(el); };
    const chips = (list) => list.map((x) => `<button type="button" class="km-pill sm" data-go-reg="${x.r.id}">${AP.wxIcon(x.w.code, 'wxi')}${AP.esc(x.r.n)} <b class="num">${Math.round(x.w.sun)} h</b></button>`).join('');
    if (!WH.has(iso)) return;
    if (r) {
      const alt = many ? [] : WH.better(r.id, iso, 3); // die anderen gewählten Regionen stehen mit ihrem Wetter schon in der Zeile darüber
      box.innerHTML = `<div class="res-wx"><div class="rw-h"><b>${st.where === 'near' ? 'Wetter ' : ''}${AP.esc(r.n)}${many ? ' <small>am schönsten von deinen Regionen</small>' : ''}</b><button type="button" class="wh-more" id="rwMore">Details</button></div>${WH.weekHtml(r.id, iso)}${alt.length ? `<div class="wh-alt"><span>Sonniger:</span>${chips(alt)}</div>` : ''}</div>`;
      AP.$('#rwMore', box).onclick = () => WH.detail(r.id, iso);
      AP.$$('[data-whd]', box).forEach((b) => (b.onclick = () => { AP.haptic(5); if (+b.dataset.whd === st.day) return WH.detail(r.id, iso); setDay(+b.dataset.whd); save(); X.render(el); }));
    } else {
      const top = WH.rank(iso).filter((x) => x.w.score >= 45).slice(0, 6);
      if (!top.length) return;
      box.innerHTML = `<div class="res-wx one"><div class="wh-alt"><span>${AP.fmtDay(X.date()).split(',')[0]} am schönsten:</span>${chips(top)}</div></div>`;
    }
    AP.$$('[data-go-reg]', box).forEach((b) => (b.onclick = () => go(b.dataset.goReg)));
  }

  // ---------- Schnee jetzt (Winter): gemessen, mit Knopf zur Karte ----------
  let snowOpen = false;
  async function snowNow(el, o) {
    const far = o.allCh && (!o.reg || !!o.reg.ids), near = await AP.snow.near(o.ll, far ? 400 : 60, far ? 250 : 90).catch(() => []);
    const inR = !o.reg && RAD() < 999 ? near.filter((s) => s.d <= RAD()) : [];
    const list = o.reg ? near.filter((s) => inReg(o.reg, WH.of(s.ll))) : inR.length ? inR : near;
    const box = AP.$('#snowNow', el); if (!box || !near.length) return;
    const top = list.filter((s) => s.cm > 0).sort((a, b) => b.cm - a.cm).slice(0, 3);
    box.innerHTML = `<details class="sn-card sn-fold" ${snowOpen ? 'open' : ''}><summary class="snow-now"><span class="sn-ic">${AP.ic('snow', 22)}</span><span class="grow"><b>Schnee${st.kind !== 'ski' && snowPref() !== 'any' ? ': ' + SNOW.find((x) => x[0] === snowPref())[1] : ' jetzt'}</b><small>${top.length ? top.map((s) => `${AP.esc(s.name)} <b>${Math.round(s.cm)}\u00a0cm</b>`).join(' · ') : o.reg ? 'In diesem Gebiet meldet keine Station Schnee' : o.allCh ? 'Gerade liegt kaum Schnee' : 'In deiner Nähe liegt gerade kaum Schnee'}</small></span><span class="ws-ch">${AP.ic('next', 16)}</span></summary><div class="sn-body">
      ${st.kind === 'ski' ? '' : `<div class="snow-seg" role="group" aria-label="Schnee auf der Tour">${SNOW.map(([v, l]) => `<button type="button" data-sp="${v}" class="${snowPref() === v ? 'on' : ''}" aria-pressed="${snowPref() === v}">${l.replace(' zuerst', '')}</button>`).join('')}</div><p class="muted snow-hint">Sortiert nur um, es fällt keine Tour weg.</p>`}
      <button type="button" class="btn sm" id="snowNowBtn">${AP.ic('map', 16)} Schnee auf der Karte</button></div></details>`;
    AP.$('.sn-fold', box).ontoggle = (e) => { snowOpen = e.target.open; };
    AP.$('#snowNowBtn', box).onclick = () => { AP.panel.set('peek'); AP.snow.toggle(true); };
    AP.$$('[data-sp]', box).forEach((b) => (b.onclick = () => {
      if (snowPref() === b.dataset.sp) return;
      AP.haptic(5); st.snow = b.dataset.sp; save();
      AP.toast(st.snow === 'any' ? 'Schnee zählt nicht für die Reihenfolge' : st.snow === 'much' ? 'Touren mit viel Schnee zuerst, die anderen bleiben weiter unten' : 'Touren mit genug Schnee zuerst, die anderen bleiben weiter unten');
      X.render(el);
    }));
  }

  // ---------- Skigebiete ----------
  let ski = null;
  async function renderSki(el, o, token) {
    ski = ski || (await fetch('data/ski.json').then((r) => r.json()).catch(() => null));
    if (!ski) { if (token === renderToken) AP.$('#tlist', el).innerHTML = '<div class="card muted">Die Skigebiete konnten gerade nicht geladen werden. Bitte nochmals versuchen.</div>'; return; }
    const home = AP.home(), car = X.mode() === 'auto';
    const date = AP.isoDate(X.date());
    let list = ski.map((r) => ({ name: r[0], region: r[1], ll: [r[3], r[2]], min: r[4], max: r[5], km: r[6], station: r[7], url: r[8] }))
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
    const F = [
      st.rt !== 'any' && { label: RT.find((x) => x[0] === st.rt)?.[1], set: { rt: 'any', round: false } },
      st.climb !== 'any' && { label: CLIMB.find((x) => x[0] === st.climb)?.[1] + ' Aufstieg', set: { climb: 'any' } },
      st.km !== 'any' && { label: KM_FLT.find((x) => x[0] === st.km)?.[1], set: { km: 'any' } },
      st.dur !== 'any' && { label: DUR.find((x) => x[0] === st.dur)?.[1], set: { dur: 'any' } },
      totTxt() && { label: totTxt(), set: { tot: 'any' } },
      st.kind !== 'all' && { label: kinds().find((x) => x[0] === st.kind)?.[1], set: { kind: 'all' } }
    ].filter((x) => x && x.label);
    if (F.length < 2) return [];
    const o = AP.settings.origin, inA = (t) => (st.area ? st.area.contains(t.s) : inHere(o, t)), out = [];
    for (const f of F) {
      const keep = Object.fromEntries(Object.keys(f.set).map((k) => [k, st[k]]));
      Object.assign(st, f.set);
      let n = 0; try { n = AP.data.tours.filter((t) => wanted(t) && inA(t)).length; } catch {}
      Object.assign(st, keep);
      if (n) out.push({ ...f, n });
    }
    return out.sort((a, b) => b.n - a.n);
  }
  function drawList(el, keepMap) {
    const list = AP.$('#tlist', el), head = AP.$('#resHead', el);
    if (!list) return;
    if (!results.length) {
      head.innerHTML = '';
      const less = lessFilters();
      list.innerHTML = `<div class="card"><b>Keine passende Tour gefunden</b><p class="muted">${st.area ? 'In diesem Kartenausschnitt passt keine Tour. Verschiebe die Karte oder zeige wieder alle Touren.' : less.length ? 'Alles zusammen gibt es nicht. Mit einem Wunsch weniger klappt es:' : RAD() < 999 ? 'Erweitere den Umkreis oder nimm Filter weg.' : 'Nimm Filter weg, dann erscheinen wieder Touren.'}</p>${less.length ? `<div class="less-f">${less.map((x, i) => `<button type="button" class="chip sm" data-less="${i}">ohne «${AP.esc(x.label)}» <span class="num muted">${AP.fmtNum(x.n)}</span></button>`).join('')}</div>` : ''}<div class="row" style="gap:8px;margin-top:10px">${st.area ? `<button class="btn sm primary" id="areaOff">Alle Touren zeigen</button>` : st.radius < 999 ? `<button class="btn sm primary" id="widRad">Umkreis erweitern</button>` : ''}<button class="btn sm ghost" id="rstFlt">Filter zurücksetzen</button></div></div>`;
      AP.$$('[data-less]', list).forEach((b) => (b.onclick = () => { Object.assign(st, less[+b.dataset.less].set); save(); X.render(el); }));
      const wr = AP.$('#widRad', list); if (wr) wr.onclick = () => { wider(); norm(); save(); X.render(el); };
      const ao = AP.$('#areaOff', list); if (ao) ao.onclick = () => { st.area = null; st.areaName = null; X.render(el); };
      const rf = AP.$('#rstFlt', list); if (rf) rf.onclick = () => { st.km = 'any'; st.dur = 'any'; st.tot = 'any'; st.climb = 'any'; st.round = false; st.rt = 'any'; st.kind = 'all'; save(); X.render(el); };
      AP.map.showTours([]);
      return;
    }
    const total = X.all?.length || results.length;
    head.innerHTML = `<b>${total > results.length ? `${results.length} von ${AP.fmtNum(total)} Touren` : `${results.length} Vorschläge`}${st.area ? ' hier' : ''}</b><div class="row" style="gap:6px"><button type="button" class="map-peek-pill" id="dzMapPeek">${AP.ic('map', 13)} Karte</button><button type="button" class="sort-btn" id="dzSort" title="Reihenfolge ändern">${st.sort === 'travel' ? 'Nächste zuerst' : 'Beste zuerst'} ${AP.ic('swap', 13)}</button></div>`;
    AP.$('#dzSort', head).onclick = () => {
      AP.haptic(5);
      st.sort = st.sort === 'travel' ? 'best' : 'travel'; save();
      AP.toast(st.sort === 'travel' ? 'Kürzeste Anreise zuerst' : 'Aussicht, Wetter und Nähe zusammen');
      const sc = AP.$('#panelScroll'); if (sc) sc.scrollTop = 0;
      X.render(el);
    };
    const mp = AP.$('#dzMapPeek', head);
    if (mp) mp.onclick = () => AP.panel.set(AP.panel.get() === 'peek' ? 'half' : 'peek');
    const fewBanner = X._relaxed
      ? `<div class="late-bar soft" style="margin-top:0;margin-bottom:6px"><span>${AP.esc(X._relaxed)}</span></div>`
      : !st.area && total < 8 && RAD() < 999
      ? `<div class="late-bar soft" style="margin-top:0;margin-bottom:4px"><span>Nur ${total} Touren im Umkreis ${st.radius} km</span><button id="widRad2">Umkreis erweitern</button></div>`
      : '';
    // Zuerst nur, was man sieht. Der Rest folgt gleich danach, ohne dass die Seite stockt.
    const sc0 = AP.$('#panelScroll'), FIRST = sc0 && sc0.scrollTop > 200 || X._all ? results.length : 16, shown0 = results, dTok = (X._dTok = (X._dTok || 0) + 1);
    list.innerHTML = fewBanner + results.slice(0, FIRST).map(cardHtml).join('') + (total > results.length ? `<button class="btn block" id="moreTours" style="margin-top:4px">${AP.ic('plus', 18)} Weitere Touren (noch ${total - results.length})</button>` : '');
    const wr2 = AP.$('#widRad2', list); if (wr2) wr2.onclick = () => { wider(); norm(); save(); X.render(el); };
    const mb = AP.$('#moreTours', list);
    if (mb) {
      // 3.64: nur die neuen Karten anhängen (Fotos und Stelle in der Liste bleiben), Wetter dafür nachholen
      const more = () => {
        if (!mb.isConnected) return;
        io?.unobserve(mb);
        // die ersten Karten werden noch eingefüllt: kurz warten, sonst stimmt die Reihenfolge nicht
        if (AP.$$('.tcard', list).length < results.length) return void setTimeout(() => mb.isConnected && (io ? io.observe(mb) : more()), 250);
        const seen = new Set(results), add = X.all.filter((r) => !seen.has(r)).slice(0, 30), i0 = results.length, tok = renderToken;
        results = results.concat(add);
        const tmp = document.createElement('div'); tmp.innerHTML = add.map((r, k) => cardHtml(r, i0 + k)).join('');
        const cards = [...tmp.children];
        mb.before(...cards);
        bindCards(cards); watchPhotos(cards); cards.forEach((c) => syncIo?.observe(c));
        const left = total - results.length, hb = AP.$('b', head);
        if (hb) hb.textContent = left > 0 ? `${results.length} von ${AP.fmtNum(total)} Touren` : `${AP.fmtNum(total)} Touren`;
        if (left > 0) { mb.lastChild.textContent = ` Weitere Touren (noch ${left})`; setTimeout(() => mb.isConnected && io?.observe(mb), 300); } else mb.remove();
        addWx(add, AP.isoDate(X.date())).then(() => { if (tok === renderToken) swapAll(el, add, i0); }).catch(() => {});
      };
      mb.onclick = more;
      // beim Herunterscrollen automatisch weiterladen: man kann alle Touren durchblättern
      const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more(); }, { rootMargin: '400px' }) : null;
      io?.observe(mb);
    }
    // Zuerst IMMER Übersicht aller angezeigten Touren von oben – beim Darüberfahren zur Route zoomen, beim Weggehen sauber zurück zur Übersicht!
    const near = results.filter((r) => !r.far);
    const overviewPts = (near.length >= 3 ? near : results).slice(0, 28).flatMap((r) => [r.t.s, r.t.e].filter(Boolean));
    let hoverRestoreT = 0, hoveringCard = false;
    const fitOverview = (dur = 400) => {
      if (overviewPts.length && AP.map.gl && !AP.map.noGL) {
        AP.map.fit(overviewPts, { maxZoom: 11.6, duration: dur });
      }
    };
    X.fitOverview = fitOverview;
    list.onmouseleave = () => {
      clearTimeout(hoverRestoreT);
      hoverRestoreT = setTimeout(() => {
        AP.map.hlTour(null);
        if (hoveringCard) {
          hoveringCard = false;
          fitOverview(380);
        }
      }, 110);
    };
    const bindCards = (cards) => cards.forEach((b) => {
      b.onclick = () => { clearTimeout(hoverRestoreT); hoveringCard = false; AP.tour.open(b.dataset.key, { fromDiscover: true }); };
      b.onmouseenter = () => {
        clearTimeout(hoverRestoreT);
        const t = AP.data.get(b.dataset.key);
        if (!t) return;
        hoveringCard = true;
        AP.map.hlTour(t);
        if (AP.map.gl && !AP.map.noGL) {
          const pts = t.g?.length ? t.g : [t.s, t.e].filter(Boolean);
          AP.map.fit(pts, { maxZoom: 13.6, duration: 400 });
        }
      };
    });
    bindCards(AP.$$('.tcard', list));
    // Fotos für ALLE sichtbaren Tour-Karten beim Scrollen nachladen (exakte Namenssuche + 500px!)
    const curTok = renderToken;
    function watchPhotos(cards) { cards.forEach((c) => { const v = AP.$('[data-thumb]', c); if (v) { if (photoIo) photoIo.observe(v); else loadTourPhoto(v); } }); }
    const loadTourPhoto = (cov) => {
      if (!cov || cov.dataset.loaded) return;
      cov.dataset.loaded = '1';
      const t = AP.data.get(cov.dataset.thumb);
      if (!t) return;
      AP.street?.thumbFor?.(highPoint(t), t.name, { region: t.r, from: t.from, winter: t.winter, seed: t.key }).then((url) => {
        if (!url || curTok !== renderToken || !cov.isConnected || cov.querySelector('img')) return;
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
    // Erste 8 Karten SOFORT laden (kein Warten auf IntersectionObserver!), Rest beim Scrollen im Panel
    tCovs.slice(0, 8).forEach(loadTourPhoto);
    if ('IntersectionObserver' in window) {
      const scRoot = AP.$('#panelScroll');
      photoIo?.disconnect();
      photoIo = new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) { photoIo.unobserve(e.target); loadTourPhoto(e.target); } }); }, { root: scRoot || null, rootMargin: '400px' });
      tCovs.slice(8).forEach((c) => photoIo.observe(c));
    } else tCovs.slice(8, 24).forEach(loadTourPhoto);
    // alle Touren der Liste mit ihrer Nummer auf der Karte (bei ganzer Schweiz sauber kuratiert, bei kleinem Radius viel Auswahl)
    const top = results.map((r) => r.t);
    const mapCap = reg() ? 60 : RAD() <= 15 ? 80 : RAD() <= 30 ? 60 : RAD() <= 50 ? 45 : 35;
    const key = AP.map.hlKey;
    AP.map.showTours(top.slice(0, mapCap), { numbered: top.slice(0, mapCap) });
    AP.map.hlKey = null;
    syncMap(list, key);
    if (shown0.length > FIRST) {
      let k = FIRST;
      const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 120 }) : (f) => setTimeout(f, 40);
      const rest = () => {
        if (dTok !== X._dTok || !list.isConnected || curTok !== renderToken) return;
        const tmp = document.createElement('div'); tmp.innerHTML = shown0.slice(k, k + 16).map((r, i) => cardHtml(r, k + i)).join('');
        const cards = [...tmp.children], after = AP.$$('.tcard', list)[k - 1];
        if (!after) return;
        after.after(...cards); bindCards(cards); watchPhotos(cards); cards.forEach((c) => syncIo?.observe(c));
        k += 16; if (k < shown0.length) idle(rest);
      };
      idle(rest);
    }
    if (keepMap || st.area) return;
    if (AP.app.tab === 'discover') { const g = ringFit && ring(), rg = ringFit && !g && reg(); ringFit = false; if (g) fitRing(g); else if (rg) AP.map.fit([[rg.bb[0], rg.bb[1]], [rg.bb[2], rg.bb[3]]], { duration: 480 }); else fitOverview(420); }
  }

  // Liste und Karte gehören zusammen: die Tour oben in der Liste ist auf der Karte hervorgehoben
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
    syncIo = new IntersectionObserver((es) => {
      es.forEach((e) => seen.set(e.target, e.isIntersecting));
      if (AP.app.view !== 'discover') return;
      const first = AP.$$('.tcard[data-key]', list).find((c) => seen.get(c));
      const t = first && getItem(first.dataset.key);
      if (t && t.key !== AP.map.hlKey) {
        AP.$$('.tcard.hl', list).forEach((c) => c !== first && c.classList.remove('hl'));
        first.classList.add('hl');
        // Während des Blätterns nicht für jede Karte die Landkarte neu zeichnen, erst wenn man kurz anhält
        clearTimeout(syncMap.t); syncMap.t = setTimeout(() => { if (AP.app.view !== 'discover' || !first.isConnected) return;
        AP.map.hlTour(t, { pan: false });
        if (userScrolled && !AP.wide() && AP.map.gl && !AP.map.noGL && AP.panel.get() !== 'full') {
          const pts = t.g?.length ? t.g : [t.s, t.e].filter(Boolean);
          if (pts.length) AP.map.fit(pts, { maxZoom: 13.2, duration: 380 });
        } else if (userScrolled) {
          AP.map.hlTour(t, { pan: true });
        }
        }, 130);
      }
    }, { root, rootMargin: '-22% 0px -55% 0px' });
    AP.$$('.tcard[data-key]', list).forEach((c) => syncIo.observe(c));
    if (!root._apScroll) { root._apScroll = true; root.addEventListener('scroll', () => { userScrolled = true; }, { passive: true }); }
    // gleich zu Beginn die beste Tour hervorheben (oder die vorher markierte behalten)
    const c0 = (keepKey && AP.$(`.tcard[data-key="${CSS.escape(keepKey)}"]`, list)) || AP.$('.tcard[data-key]', list), t0 = c0 && getItem(c0.dataset.key);
    if (t0) { AP.$$('.tcard.hl', list).forEach((c) => c.classList.remove('hl')); c0.classList.add('hl'); AP.map.hlTour(t0); }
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
  AP.on('abo', () => { if (AP.app.view === 'discover' && st.step === 'results') X.render(AP.$('#view')); });
  async function loadConnections(el, token, date) {
    const o = AP.home();
    if (!o) return;
    const from = await AP.transit.originStop(o).catch(() => null);
    if (token !== renderToken) return;
    const now = new Date();
    // Abends: typische Verbindung am nächsten Morgen zeigen statt Nachtverbindungen
    if (st.day === 0 && now.getHours() >= 15) { const tm = new Date(); tm.setDate(tm.getDate() + 1); date = AP.isoDate(tm); }
    // nur die Anreise austauschen: Foto, Markierung und Mausverhalten der Karte bleiben, nichts flackert
    const swap = (r) => {
      const slot = AP.$(`.tcard[data-key="${CSS.escape(r.t.key)}"] .t-ov`, el); if (!slot) return;
      const tmp = document.createElement('div'); tmp.innerHTML = ovHtml(r, results.indexOf(r)); slot.replaceWith(tmp.firstElementChild);
    };
    const mode = X.mode(), roadsFor = async (rs, pt) => {
      if (mode === 'oev') return;
      const l = rs.map((r) => [r, pt(r)]).filter((x) => x[1] && !AP.cost.road(o.ll, x[1])); if (!l.length) return;
      await AP.cost.roads(o.ll, l.map((x) => x[1])).catch(() => {});
      if (token === renderToken) l.forEach((x) => swap(x[0]));
    };
    // Bergbahn: Strasse bis zur Talstation und Fahrzeiten vom Tag
    const extra = async (r) => {
      const ls = r.conn ? AP.cost.lifts(r.conn) : []; if (!ls.length) return;
      if (ls[0].fromLl) roadsFor([r], () => ls[0].fromLl);
      if (r.hrs) return swap(r);
      r.hrs = await Promise.all(ls.slice(0, 2).map((l) => AP.cost.hours(l.toId, l.parts[l.parts.length - 1].from, date).catch(() => null)));
      if (token === renderToken) swap(r);
    };
    const one = async (r) => {
      if (r.conn) return extra(r);
      if (r.connErr || r.noDay || mode === 'auto') return;
      await AP.tour.stops(r.t);
      if (!r.t.ss || !from) { r.connErr = true; return swap(r); }
      try {
        // gleiche Abfahrt wie im Tagesplan der Tour, damit Karte und Tour-Seite dasselbe zeigen
        const cs = await AP.transit.connections(from.id, r.t.ss.id, { date, time: AP.dayplan.leave(r.t, date, estOev(o, r.t)), limit: 3 });
        const best = AP.dayplan.pick(cs);
        if (best) { r.conn = best; r.est = best.min; r.connDate = date; } else if (cs.later) r.noDay = cs.later; else r.connErr = true;
      } catch { r.connErr = true; }
      if (token !== renderToken) return;
      swap(r);
      if (!r.conn) return;
      return extra(r);
    };
    // Was man sieht, wird geladen, höchstens drei Anfragen gleichzeitig: Fahrplan und Akku werden geschont
    const queue = []; let busy = 0, done = 0;
    const pump = () => { while (busy < 3 && queue.length && token === renderToken && done < 60) { const r = queue.shift(); if (!r._vis) { r._q = 0; continue; } busy++; done++; one(r).catch(() => {}).then(() => { busy--; pump(); if (!busy && !queue.length) sink(); }); } };
    // Mit ÖV: Touren, zu denen an dem Tag nichts fährt, rutschen nach unten, solange man noch nicht in der Liste blättert
    let sunk = false;
    const sink = () => {
      const sc = AP.$('#panelScroll'), hdr = AP.$('#resHead', el);
      if (sunk || mode !== 'oev' || token !== renderToken || !results.some((r) => r.noDay) || (sc && hdr && sc.scrollTop > hdr.offsetTop - 40)) return;
      sunk = true; results = arrange(results); drawList(el, true);
    };
    wayIo?.disconnect();
    wayIo = new IntersectionObserver((es) => {
      const rs = [];
      es.forEach((e) => { const r = X.all.find((x) => x.t.key === e.target.dataset.key); if (!r) return; r._vis = e.isIntersecting; if (e.isIntersecting) { rs.push(r); if (r._q !== token) { r._q = token; queue.push(r); } } });
      if (rs.length) { roadsFor(rs, (r) => (accOf(r.t) === 'n' ? null : r.t.s)); setTimeout(pump, 350); }
    }, { root: AP.$('#panelScroll'), rootMargin: '120px' });
    const watch = () => AP.$$('#tlist .tcard[data-key]', el).forEach((c) => { if (!c._way) { c._way = 1; wayIo.observe(c); } });
    watch();
    const list = AP.$('#tlist', el); if (list) { const mo = new MutationObserver(() => { if (token !== renderToken) return mo.disconnect(); watch(); }); mo.observe(list, { childList: true }); }
  }
  // Kompakte Zeile (Ortsansicht, Suche)
  X.rowHtml = (t, wx = '') => `<button class="list-item" data-tour="${t.key}"><div class="li-ic" style="background:color-mix(in srgb, var(--accent) 14%, #fff);color:var(--accent)">${AP.ic(t.loop ? 'route' : 'walk')}</div><div class="grow"><b>${AP.esc(t.name)}</b><small>${AP.fmtMin(AP.data.time(t))} · ${AP.fmtKm(t.km)} · ${AP.fmtNum(t.up)} m auf${t.loop ? ' · Rundtour' : ''}</small></div>${wx}${AP.ic('next', 18)}</button>`;

  // ---------- Schöne & spezielle Orte (nach schönstem Wetter & Kategorie filterbar, kein Startort-Zwang) ----------
  const SIGHT_CATS = [['all', 'Alle'], ['speziell', 'Speziell'], ['see', 'Seen'], ['wasser', 'Wasser & Schlucht'], ['aussicht', 'Aussicht'], ['dorf', 'Dörfer & Kultur'], ['natur', 'Natur']];
  async function renderSights(el, o, token) {
    const winter = AP.settings.season === 'winter';
    const sortByWx = st.sightSort !== 'travel' || !o;
    const scat = st.sightCat || 'all';
    const catOk = (s) => scat === 'all' ? true : scat === 'wasser' ? (s.cat === 'wasser' || s.cat === 'schlucht') : scat === 'dorf' ? (s.cat === 'dorf' || s.cat === 'kultur') : s.cat === scat;
    const list = AP.data.sights.filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter') && catOk(s) && inRad(o, s.ll))
      .map((s) => ({ s, d: o ? AP.dist(o.ll, s.ll) / 1000 : null, est: o ? Math.round(18 + 1.3 * (AP.dist(o.ll, s.ll) / 1000)) : null }))
      .sort((a, b) => (a.d ?? a.s.rank * 20) - (b.d ?? b.s.rank * 20));
    const wxRank = (w) => {
      if (!w || w.code == null) return 999;
      const rain = (w.pp || 0) * 1.8 + (w.code >= 51 ? 80 : w.code >= 45 ? 35 : 0);
      const sun = w.code <= 1 ? -55 : w.code <= 2 ? -30 : 0;
      return rain + sun;
    };
    const draw = (haveWx) => {
      if (haveWx && sortByWx) list.sort((a, b) => wxRank(a.wx) - wxRank(b.wx) || a.s.rank - b.s.rank);
      AP.$('#resHead', el).innerHTML = `<b>${list.length} schöne Orte</b>
        ${o ? `<button type="button" class="chip sm" id="sightSortBtn">${sortByWx ? 'Sonnigste zuerst' : 'Kürzeste Anreise'}</button>` : '<span class="muted">Sonnigste zuerst</span>'}`;
      const sb = AP.$('#sightSortBtn', el);
      if (sb) sb.onclick = () => { st.sightSort = sortByWx ? 'travel' : 'wx'; save(); renderSights(el, o, token); };
      AP.$('#tlist', el).innerHTML = `<div class="chips" id="sCatChips" style="margin-bottom:8px">${SIGHT_CATS.map(([v, l]) => `<button class="chip sm ${scat === v ? 'on' : ''}" data-sc="${v}">${l}</button>`).join('')}</div>`
        + (list.length ? list.map((r) => `<button class="tcard" data-sight="${r.s.id}">
        ${r.wx?.code != null ? `<div class="t-wx">${AP.wxIcon(r.wx.code)}<span class="num">${Math.round(r.wx.tmax)}°</span></div>` : ''}
        <div class="t-title">${AP.esc(r.s.name)}</div>
        <div class="t-from">${AP.esc(AP.place.CAT[r.s.cat] || '')} · ${AP.esc(r.s.region)}${r.wx?.code != null ? ` · <b>${AP.esc(AP.wxText(r.wx.code))}</b>` : ''}</div>
        <p class="muted" style="margin:6px 0 0;line-height:1.45;font-size:13.5px">${AP.esc(r.s.desc)}</p>
        ${r.est != null ? `<div class="t-ov">${AP.ic('train')}<span class="grow">ca. ${AP.fmtMin(r.est)} Anreise</span></div>` : ''}</button>`).join('') : `<div class="card"><b>Keine Orte in dieser Auswahl</b><p class="muted">Wähle eine andere Kategorie oder erweitere die Anreise.</p></div>`);
      AP.$$('[data-sc]', el).forEach((b) => (b.onclick = () => { st.sightCat = b.dataset.sc; save(); renderSights(el, o, token); }));
      AP.$$('[data-sight]', el).forEach((b) => (b.onclick = () => AP.app.go('place', { sight: b.dataset.sight })));
    };
    draw(false);
    AP.map.showTours([]);
    // Alle gefilterten schönen Orte sofort visuell als Sterne auf der Karte zeigen
    AP.map.showSights(list.map((r) => r.s));
    if (list.length) AP.map.fit(list.slice(0, 18).map((r) => r.s.ll).concat(o ? [o.ll] : []));
    try {
      const wx = await AP.weather.daily(list.slice(0, 30).map((r) => ({ ll: r.s.ll })), AP.isoDate(X.date()));
      if (token !== renderToken) return;
      list.slice(0, 30).forEach((r, i) => (r.wx = wx[i]));
      draw(true);
    } catch {}
  }

  X.noCar = (t) => accOf(t) === 'n';
  X.connFor = (key) => results.find((r) => r.t.key === key)?.conn || null;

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
      <input class="search" id="oq" placeholder="Ort oder Bahnhof, z. B. Winterthur" autocomplete="off" />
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
