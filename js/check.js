/* Tages-Check: sammelt, was über eine Tour an einem Tag bekannt ist, und macht daraus das Urteil.
   Trefferliste, Tour-Seite, «Profil» und Berg-KI fragen hier: gleiche Daten, gleiche Regeln (js/judge.js), gleiche Antwort. */
(function () {
  'use strict';
  const AP = window.AP, J = AP.judge;
  const CK = (AP.check = {});
  const TTL = 30 * 60e3, MIN = 60e3, mem = new Map();

  /* Bekanntes zu einer Tour an einem Tag:
     hours, at = Stundenwetter am höchsten Punkt und wann geholt, stale = aus dem Offline-Paket, wxErr = nicht erreichbar,
     day = Tageswerte am höchsten Punkt, plan = Zeiten aus dem Fahrplan oder der Autofahrt (js/dayplan.js),
     noOv = an diesem Tag fährt kein ÖV, noBack = nach der Tour fährt nichts mehr zurück, noToCar = kein ÖV vom Ziel zurück zum Auto, ava = Lawinenstufe aus dem Offline-Paket */
  CK.facts = (t, iso) => { const k = t.key + '|' + iso; let f = mem.get(k); if (!f) mem.set(k, (f = {})); return f; };
  CK.set = (t, iso, part) => Object.assign(CK.facts(t, iso), part);
  const noon = (iso) => new Date(iso + 'T12:00');
  // Ein Plan für heute, dessen Abfahrt schon vorbei ist, gilt nicht mehr, ausser man ist mit dieser Tour schon unterwegs
  const planOf = (t, iso) => { const p = CK.facts(t, iso).plan; return p && !(iso === AP.isoDate(new Date()) && p.leave < Date.now() - 10 * MIN && !AP.mytour?.onWay?.(t, AP.mytour.get())) ? p : null; };

  // Wann ist man unterwegs? Aus dem Tagesplan, sonst mit der üblichen Abfahrt und der geschätzten Anreise.
  CK.time = (t, iso) => {
    const p = planOf(t, iso), D = AP.dayplan; if (p) return { beg: p.start, fin: p.end };
    const ride = AP.discover.rideMin(t), beg = new Date(D.leaveAt(t, iso, ride, AP.discover.backMin(t)).getTime() + (ride + 10) * MIN);
    return { beg, fin: new Date(beg.getTime() + D.walk(t) * MIN) };
  };
  // Dazu eine Stunde Spielraum vorher und nachher: Wer etwas früher oder später dran ist, bekommt kein anderes Urteil.
  CK.window = (t, iso) => {
    const { beg, fin } = CK.time(t, iso), from = Math.max(5, Math.min(20, beg.getHours() - 1));
    return { from, to: Math.max(from, AP.isoDate(fin) !== AP.isoDate(beg) ? 21 : Math.min(21, fin.getHours() + 1)) };
  };

  // ---------- Die einzelnen Teile, je { l, x, s } ----------
  // Sommerwege im Winter sind nie einfach «gut», auch bei Sonne
  const season = (t, iso, l, why, pen, frost) => {
    const w = why.slice();
    if (AP.data.offSeason(t, noon(iso))) w.push('Sommerweg im Winter, oft verschneit');
    if (frost) w.push('oben Frost, Eis möglich');
    return { l: l === 'g' && w.length ? 'y' : l, x: w[0] || 'gut', s: w[0] || '', why: w, pen: (pen || 0) + (w.length - why.length) * 40 };
  };
  // Wetter in den Stunden, in denen man unterwegs ist. v = Werte für die Anzeige
  CK.wx = (t, iso) => {
    const f = CK.facts(t, iso);
    if (!f.hours) return f.wxErr ? { l: 'q', x: 'nicht erreichbar', s: 'Wetter nicht erreichbar' } : undefined;
    const w = CK.window(t, iso), v = AP.weather.verdict(f.hours, w.from, w.to);
    if (!v) return { l: 'q', x: 'nicht bekannt', s: 'Wetter nicht bekannt' };
    return { ...season(t, iso, v.level, v.warn, v.pen, !t.winter && v.fl < (t.max || 0) - 200), v };
  };
  // Tageswerte für genau diesen Punkt (Tour-Seite): genug für das vorläufige Urteil der anderen Tage
  CK.day = (t, iso) => { const d = CK.facts(t, iso).day, v = d && J.wx(d); return v ? { ...season(t, iso, v.l, v.warn.map((x) => x[1]), v.pen), v: { code: d.code, tmax: d.tmax, gust: d.gust, mm: d.mm } } : null; };
  // Gröber: das Wetter des Gebiets, am Berg oder im Tal, je nachdem, was näher bei der Höhe der Tour liegt. null = nicht bekannt
  CK.area = (t, iso) => {
    const W = AP.where, id = W.ofTour(t), w = id && W.day(id, iso); if (!w) return null;
    const r = W.get(id), m = t.max || 0, p = Math.abs(m - r.hi.ele) < Math.abs(m - r.lo.ele) ? w.high : w.low, v = J.wx(p); if (!v) return null;
    const o = season(t, iso, v.l, v.warn.map((x) => x[1]), v.pen);
    return { ...o, x: o.x + ', nur Gebiet', area: true, v: { code: p.code, tmax: p.tmax, gust: p.gust, mm: p.mm } };
  };
  /* Feiner als das Gebiet: Stundenwetter einer schon geprüften Tour in der Nähe und auf ähnlicher Höhe. Nur zum Ordnen.
     So fallen bei Sturm in der Höhe gleich alle hohen Touren der Gegend zurück, ohne dass jede einzeln gefragt wird. */
  const spots = new Map(); // Tag -> [{ x, y, ele, hours }], in km
  const spot = (t) => { const p = AP.discover.highPoint(t); return { x: p[0] * 76, y: p[1] * 111.2, ele: t.max || 0 }; };
  CK.near = (t, iso) => {
    const L = spots.get(iso); if (!L?.length) return null;
    const a = spot(t); let b = null, low = 12;
    for (const s of L) { const c = Math.hypot(s.x - a.x, s.y - a.y) + Math.abs(s.ele - a.ele) / 50; if (c < low) { low = c; b = s; } }
    if (!b) return null;
    const w = CK.window(t, iso), v = AP.weather.verdict(b.hours, w.from, w.to);
    return v && { ...season(t, iso, v.level, v.warn, v.pen), v };
  };
  CK.snow = (t) => {
    if (!AP.snowcover?.grid) return !t.winter ? null : CK.snowFail ? J.snow(t, null) : undefined;
    const s = AP.snow.tour(t);
    if (t.winter) return J.snow(t, AP.snow.state(t, s));
    // Sommerweg: Schnee auf dem Weg ist immer ein Grund zur Vorsicht
    if (!s || s.max < 5) return null;
    const part = Math.round((s.pts.filter((p) => p.cm >= 5).length / s.pts.length) * 20) * 5;
    return { l: 'y', x: part >= 95 ? 'Weg verschneit' : `auf ${Math.max(5, part)} % des Wegs`, s: 'Schnee auf dem Weg' };
  };
  CK.ava = (t, iso) => (t.winter ? J.ava(t, CK.facts(t, iso).ava || (AP.avalanche.ready() ? AP.avalanche.tourNow(t, iso) : CK.avaFail ? { x: 1 } : null), AP.dayplan.lvl()) : null);
  CK.avaN = (t, iso) => (t.winter && (CK.facts(t, iso).ava || (AP.avalanche.ready() ? AP.avalanche.tourNow(t, iso) : null))?.n) || 0;
  CK.closed = (t, iso) => J.closed(t, AP.closed.of(t, iso));
  // Hinkommen: fährt etwas, ist die Strasse offen, und wie weit ist es zu Fuss bis zum Start?
  CK.way = (t, iso) => {
    const X = AP.discover, noOv = X.mode() !== 'auto' && !!CK.facts(t, iso).noOv, car = X.mode() !== 'oev' && X.carMin(t) != null, byCar = X.mode() === 'auto' || noOv || (car && !X.oevOk(t));
    const lf = AP.data.lift(t) || AP.data.lift(t, true);
    return J.way(t, { noOv, noBack: X.mode() === 'auto' ? CK.facts(t, iso).noToCar : CK.facts(t, iso).noBack, lift: lf && AP.cost.nice(lf[1]), round: AP.data.atStart(t), auto: X.mode() === 'auto', noLift: !!CK.facts(t, iso).noLift, ovErr: CK.facts(t, iso).ovErr, only: X.mode() === 'any' && CK.facts(t, iso).only, car, shut: AP.cost.shutOn(t, iso), inn: AP.data.inn(t, byCar), out: AP.data.out(t, byCar), walk: AP.dayplan.walk(t) });
  };
  CK.light = (t, iso) => {
    const D = AP.dayplan, X = AP.discover, p = planOf(t, iso), today = iso === AP.isoDate(new Date());
    const say = (v) => (v.l === 'r' && (t.z?.h || t.z?.eh) && AP.data.inn(t, !X.oevOk(t)) + AP.data.out(t, !X.oevOk(t)) >= 60 ? { ...v, s: J.hut(t) } : v);
    const winterBrowseSummer = (v) => {
      if (v.l !== 'r' || t.winter || ![11, 12, 1, 2].includes(+String(iso).slice(5, 7))) return v;
      const sumSp = D.spareOn(t, String(iso).slice(0, 4) + '-06-21', X.rideMin(t), X.backMin(t));
      return sumSp >= 30 ? { l: 'y', x: 'im Winter zu wenig Tageslicht', s: 'für den Sommer gedacht (im Winter zu kurz hell)' } : v;
    };
    if (!p) return winterBrowseSummer(say(J.light({ spare: D.spareOn(t, iso, X.rideMin(t), X.backMin(t)), today })));
    // Mit dem ÖV wird es knapp, mit dem Auto nicht: Dann steht das so da, sonst passt der Grund nicht zur Anreise auf der Karte
    const v = J.light({ spare: p.spare, today }), car = v.l !== 'g' && p.oev && X.mode() !== 'oev' ? X.carMin(t) : null, sp = car == null ? -1 : D.spareOn(t, iso, car, AP.data.out(t, true));
    if (v.l === 'r' && sp >= 30) return { l: 'y', x: 'nur mit dem Auto', s: 'mit ÖV zu spät, nur mit dem Auto' };
    return winterBrowseSummer(v.l === 'y' && sp >= 60 ? { ...v, x: `mit ÖV ${v.x}`, s: 'mit ÖV wenig Reserve bis zum Eindunkeln' } : say(v));
  };
  // «Beides»: der Grund, warum an diesem Tag nur das Auto passt. Leer, wenn es auch mit dem ÖV geht
  CK.carOnly = (t, iso) => (AP.discover.mode() === 'any' && [CK.way(t, iso), CK.light(t, iso)].find((v) => v?.x === 'nur mit dem Auto')?.s) || '';
  CK.skill = (t) => J.skill(t, AP.dayplan.need(t), AP.dayplan.lvl());

  // Ohne das genaue Wetter hilft das Wetter des Gebiets. Es kann warnen, aber nie «passt» sagen.
  const rough = (t, iso, wx) => { const a = CK.area(t, iso); return !a ? wx : a.l === 'g' ? { ...a, l: 'q', x: 'nur fürs Gebiet', s: 'Wetter nur fürs Gebiet bekannt' } : a; };
  // undefined = lädt noch, null = zählt für diese Tour nicht
  CK.parts = (t, iso) => {
    const wx = CK.wx(t, iso);
    return { closed: CK.closed(t, iso), way: CK.way(t, iso), ava: CK.ava(t, iso), wx: wx?.l === 'q' ? rough(t, iso, wx) : wx, light: CK.light(t, iso), snow: CK.snow(t), skill: CK.skill(t) };
  };
  CK.sum = (t, iso) => J.sum(CK.parts(t, iso));
  // Vorläufiges Urteil zum Ordnen vieler Touren: Was noch nicht geprüft ist, kommt vom Gebiet oder zählt noch nicht.
  CK.guess = (t, iso, p = CK.parts(t, iso)) => J.sum({ ...p, closed: p.closed ?? null, snow: p.snow ?? null, wx: p.wx || CK.day(t, iso) || CK.near(t, iso) || CK.area(t, iso) || { l: 'q', x: '', s: '' } });

  // Der Grund in wenigen Wörtern, überall gleich: was dagegen spricht, sonst wie das Wetter in deiner Zeit ist
  CK.reason = (v, wx) => {
    if (v.why.length) return v.why.slice(0, 2).join(', ');
    const w = wx?.v; if (v.l !== 'g' || !w) return '';
    const sky = w.code == null ? '' : w.code <= 1 ? 'sonnig' : w.code === 2 ? 'teils sonnig' : w.code === 3 ? 'bewölkt' : w.code <= 48 ? 'Nebel möglich' : '';
    return [sky, w.mm == null ? '' : w.mm < 0.3 ? 'trocken' : 'meist trocken', w.gust == null ? '' : w.gust >= 35 ? `Böen bis ${Math.round(w.gust)}\u00a0km/h` : 'wenig Wind'].filter(Boolean).join(', ');
  };
  /* Der Tag der nächsten Woche, an dem diese Tour klar besser passt. Es braucht ein anderes Urteil, etwas mehr Sonne genügt nicht.
     Für die anderen Tage reicht das Wetter des Gebiets. null = kein solcher Tag, oder die Prognose fehlt */
  const STEP = { g: 0, y: 1, q: 1, r: 2 };
  // Den Fahrplan kennt die App nur für geprüfte Tage. Kommt man dort nicht hin oder nicht zurück, gilt das vorsichtshalber auch für die ungeprüften.
  const noRide = (t, iso) => { const f = CK.facts(t, iso); return f.noOv || f.noBack || f.noLift ? CK.way(t, iso) : null; };
  const partsOn = (t, iso, no) => { const p = CK.parts(t, iso); return no && CK.facts(t, iso).noOv === undefined ? { ...p, way: no } : p; };
  CK.better = (t, iso) => {
    const now = STEP[CK.guess(t, iso).l], no = noRide(t, iso); let b = null;
    for (let i = 0; now && i < 7; i++) {
      const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); const x = AP.isoDate(d);
      if (x === iso || !AP.where.has(x)) continue;
      const p = partsOn(t, x, no), v = CK.guess(t, x, p), wx = p.wx?.l === 'q' ? null : p.wx || CK.day(t, x) || CK.area(t, x);
      if (wx && v.l !== 'q' && STEP[v.l] < now && (!b || STEP[v.l] < STEP[b.v.l])) b = { i, iso: x, v, wx };
    }
    return b && { ...b, txt: AP.trip.when(b.iso).replace(/^./, (c) => c.toUpperCase()), why: (b.v.l === 'g' ? '' : 'Mit Vorsicht: ') + CK.reason(b.v, b.wx) };
  };

  // Der beste Tag der nächsten Woche für diese Tour, mit dem gleichen Urteil. Bei gleichem Urteil zählt das Wetter im Gebiet.
  CK.best = (t) => {
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return d; }), no = days.map((d) => noRide(t, AP.isoDate(d))).find(Boolean);
    let b = null;
    for (let i = new Date().getHours() < 10 ? 0 : 1; i < 7; i++) {
      const d = days[i], iso = AP.isoDate(d), w = AP.where.day(AP.where.ofTour(t), iso); if (!w) continue;
      const v = CK.guess(t, iso, partsOn(t, iso, no)), s = w.score - 200 * STEP[v.l];
      if (!b || s > b.s + 4) b = { i, d, iso, v, w, s };
    }
    return b;
  };

  // ---------- Nachladen ----------
  // Was für alle Touren gleich gilt: Lawinenbulletin und gemessener Schnee
  CK.base = (winter = AP.settings.season === 'winter') => Promise.all([
    winter ? AP.avalanche.load().then(() => (CK.avaFail = false), () => (CK.avaFail = true)) : 0,
    AP.snowcover.prepare().then((grid) => (CK.snowFail = !grid), () => (CK.snowFail = true))
  ]);
  /* Stundenwetter und Sperrungen für mehrere Touren in wenigen Anfragen.
     Zurück: { wxErr }. wxErr.wait = Millisekunden, bis der Wetterdienst nach zu vielen Anfragen wieder antwortet */
  CK.load = async (tours, iso, { noWx = false } = {}) => {
    const need = noWx ? [] : tours.filter((t) => { const f = CK.facts(t, iso); return !f.hours || Date.now() - f.at > TTL; });
    let wxErr = null;
    const wx = need.length ? AP.weather.many(need.map((t) => ({ ll: AP.discover.highPoint(t), ele: t.max })), iso)
      .then((hs) => need.forEach((t, i) => {
        CK.set(t, iso, hs[i] ? { hours: hs[i], at: Date.now(), wxErr: false, stale: null } : { wxErr: true });
        if (hs[i]) { if (!spots.has(iso)) spots.set(iso, []); spots.get(iso).push({ ...spot(t), hours: hs[i] }); }
      }))
      .catch((e) => { wxErr = e; need.forEach((t) => { const f = CK.facts(t, iso); if (!f.hours) f.wxErr = true; }); }) : null;
    await Promise.all([wx, AP.closed.load(tours).catch(() => {})]);
    if (wxErr || navigator.onLine === false) await Promise.all(tours.slice(0, 40).map((t) => CK.fromPack(t, iso)));
    return { wxErr };
  };
  // Ohne Netz: Wetter, Lawinen und Sperrungen aus dem Offline-Paket der Tour, mit dem Stand von damals
  CK.fromPack = async (t, iso) => {
    const pk = await AP.offline?.tourPack(t.key).catch(() => null), f = CK.facts(t, iso); if (!pk) return;
    if (!f.hours && pk.wx?.hours?.length && pk.wx.date === iso) CK.set(t, iso, { hours: pk.wx.hours, at: pk.wx.at, stale: pk.wx.at });
    if (!f.ava && pk.ava && !AP.avalanche.ready()) { const end = pk.ava.props?.validTime?.endTime; CK.set(t, iso, { ava: { n: (pk.ava.tr || pk.ava.r)?.n || 0, outside: !!end && iso > AP.isoDate(new Date(end)) } }); }
    if (t._cl?.failed && pk.cl) t._cl = pk.cl;
  };
  /* Das letzte vollständige Urteil zu den Touren, die man angesehen hat (höchstens 40, höchstens drei Tage alt).
     Ohne Netz steht es da, mit seinem Stand, statt «nicht erreichbar». Ein neues, strengeres Urteil (zum Beispiel zu spät) geht vor. */
  const lastSeen = () => {
    const l = AP.store.get('seen', []), now = Date.now(), today = AP.isoDate(new Date());
    return (Array.isArray(l) ? l : []).filter((s) => { const age = now - s.at; return age >= 0 && age < 3 * 864e5 && s.iso >= today; });
  };
  CK.keep = (ts, iso) => {
    if (navigator.onLine === false) return;
    const add = [].concat(ts).flatMap((t) => {
      const p = CK.parts(t, iso), v = J.sum(p);
      return v.wait || Object.values(p).some((x) => x?.l === 'q') ? [] : [{ key: t.key, iso, l: v.l, head: v.head, why: CK.reason(v, p.wx), at: Date.now() }];
    });
    if (add.length) AP.store.set('seen', add.concat(lastSeen().filter((s) => !add.some((x) => x.key === s.key && x.iso === s.iso))).slice(0, 40));
  };
  CK.kept = (t, iso, v) => ((v.wait || v.l === 'q') && (navigator.onLine === false || !v.wait) && lastSeen().find((s) => s.key === t.key && s.iso === iso)) || null;
  /* Genau prüfen, bis die ersten n der Liste geprüft sind: zuerst die besten Kandidaten. Fallen dabei Touren zurück,
     rücken die nächsten nach und werden auch geprüft. So reichen meist 24 bis 60 Wetterpunkte statt 120, max ist die Grenze pro Liste.
     list = [{ t, … }], rate(r) rechnet neu, arrange(list) ordnet neu, live() = false bricht ab. Zurück: { list, wxErr } */
  CK.fill = async (list, iso, n, { rate, arrange, live = () => true, max = 120 }) => {
    let wxErr = null;
    for (let i = 0, asked = 0; i < 12 && asked < max; i++) {
      const cand = list.slice(0, n).filter((r) => !CK.done(r.t, iso)); if (!cand.length) break;
      asked += cand.length;
      const e = (await CK.load(cand.map((r) => r.t), iso, { noWx: !!wxErr })).wxErr; if (!live()) break;
      // Antwortet der Wetterdienst nicht, gilt das für alle. Sonst stünden ungeprüfte Touren vor geprüften.
      if (e) { wxErr = e; list.forEach((r) => { const f = CK.facts(r.t, iso); if (!f.hours) f.wxErr = true; }); }
      list.forEach((r, k) => { if (e || k < n * 10 || CK.done(r.t, iso)) rate(r); }); list = arrange(list);
    }
    return { list, wxErr };
  };
  CK.done = (t, iso) => { const f = CK.facts(t, iso); return !!(f.hours || f.wxErr) && !!t._cl; };
})();
