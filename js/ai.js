/* KI-Assistent: ein echtes Sprachmodell mit den Werkzeugen der App.
   - Standard: Claude über die Netlify-Funktion (/api/ai), ohne Konto und ohne Schlüssel
   - Claude (Anthropic): mit eigenem API-Schlüssel, der nur auf diesem Gerät gespeichert wird
   - Ohne Internet oder wenn das Monatsbudget aufgebraucht ist: einfache Antworten aus der App (AI.local)
   Die Werkzeuge (Touren, Wetter, ÖV ...) laufen hier im Browser mit den Daten der App. */
(function () {
  'use strict';
  const AP = window.AP;
  const AI = (AP.ai = { msgs: [], busy: false });
  const KEY = 'aiChat';
  // 3.64: Das Modell passt immer zum Schlüssel (Google-Schlüssel -> Gemini, Claude-Schlüssel -> Claude).
  // gemini-flash-latest zeigt immer auf das aktuelle Flash-Modell; gemini-2.5-flash gibt es für neue Schlüssel nicht mehr.
  AI.MODELS = [
    ['gemini-flash-latest', 'Gemini Flash (schnell)'],
    ['gemini-3.5-flash-lite', 'Gemini Flash Lite (am sparsamsten)'],
    ['claude-opus-5-6', 'Claude Opus 5.6 (am gründlichsten)'],
    ['claude-sonnet-5-6', 'Claude Sonnet 5.6 (schneller, günstiger)'],
    ['claude-haiku-5-5', 'Claude Haiku 5.5 (am günstigsten)']
  ];
  AI.modelsFor = (key) => AI.MODELS.filter(([id]) => id.startsWith(/^sk-ant-/.test(key || '') ? 'claude' : 'gemini'));
  AI.model = () => {
    const m = AP.store.get('aiModel', '') || '', list = AI.modelsFor(AI.key() || (AI.srv ? 'sk-ant-' : ''));
    return list.some(([id]) => id === m) ? m : list[0][0];
  };
  const { system: SYSTEM, systemNoWeb: SYSTEM_FREE, tools: TOOL_DEFS, reqOpts } = window.AP_PROMPT || globalThis.AP_PROMPT;
  AI.reqOpts = (m) => reqOpts(m, true);
  AI.key = () => AP.store.get('aiKey', '') || '';
  // Server der App: auf Netlify und am eigenen Server gleich daneben, von überall sonst (GitHub, PC-Datei, Handy-App) über die Netlify-Adresse
  const CLOUD = 'https://alpenpfad-schweiz.netlify.app/api/ai';
  AI.srv = null; AI.url = CLOUD;
  const askSrv = async (u) => {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await fetch(u, { method: 'GET', signal: ctl.signal, cache: 'no-store' });
      const d = r.ok && /json/.test(r.headers.get('content-type') || '') ? await r.json() : null;
      return d?.ok && d.configured ? d : null;
    } catch { return null; } finally { clearTimeout(to); }
  };
  AI.probe = () => (AI._probe ||= (async () => {
    const own = location.hostname.endsWith('.netlify.app') ? 'api/ai' : null;
    for (const u of [own, CLOUD].filter(Boolean)) { const d = await askSrv(u); if (d) { AI.url = u; AI.info = d; return (AI.srv = true); } }
    AI._probe = null; // ohne Netz oder gerade gestört: bei der nächsten Frage nochmals nachsehen
    return (AI.srv = false);
  })());
  AI.mode = () => {
    const k = AI.key();
    if (/^AIza/.test(k)) return 'gemini';
    if (/^sk-ant-/.test(k)) return 'claude';
    return AI.srv ? 'server' : 'free';
  };
  // Text für die Einstellungen: solange noch niemand gefragt hat, ist der Stand offen
  AI.stateTxt = () => {
    const m = AI.mode();
    if (m === 'claude') return 'Claude mit eigenem Schlüssel';
    if (m === 'gemini') return 'Gemini mit eigenem Schlüssel';
    if (m === 'server') return 'Claude, eingebaut';
    return navigator.onLine === false ? 'braucht Internet' : AI.srv === false ? 'gerade nicht erreichbar' : 'Claude, eingebaut';
  };

  // ---------- Werkzeuge ----------
  async function where(input) {
    if (Number.isFinite(input.lat) && Number.isFinite(input.lon)) return { ll: [input.lon, input.lat], name: input.place || `${input.lat.toFixed(3)}, ${input.lon.toFixed(3)}` };
    const q = input.place || input.near;
    if (q) {
      const g = REGNAME.test(q.trim()) && regOf(q); // «Berner Oberland» ist ein Gebiet, keine Haltestelle
      if (g) return { ll: g.ll, name: g.name };
      const r = (await AP.search.query(q)).find((x) => x.ll);
      if (r) return { ll: r.ll, name: r.name };
      throw new Error(`Ort «${q}» nicht gefunden`);
    }
    const o = AP.home() || (AP.map.me && { ll: AP.map.me.ll, name: 'Standort' });
    if (o) return { ll: o.ll, name: o.name };
    throw new Error('Kein Ort angegeben und kein Startort gesetzt');
  }
  const tourBrief = (t, d) => ({
    key: t.key,
    name: t.name,
    region: t.r || '',
    route: t.fromTo,
    gehzeit_min: AP.data.time(t),
    km: +t.km.toFixed(1),
    aufstieg_m: t.up,
    abstieg_m: t.dn,
    hoechster_punkt_m: t.max,
    sac_skala: t.sacScale || ('T' + (AP.discover?.sacNum ? AP.discover.sacNum(t) : AP.data.techLevel(t) || 2)),
    verkehrsmittel: t.transLabels || [],
    rundtour: !!t.loop,
    hin_und_zurueck: !!t.back,
    quelle: t.src,
    beliebt: t.l === 'kl',
    ...(t.desc && t.l === 'kl' ? { beschreibung: t.desc } : {}),
    art: t.kind,
    start_haltestelle: t.ss?.name || null,
    ...(d != null ? { distanz_km: +(d / 1000).toFixed(1) } : {})
  });

  /* Die Berg-KI urteilt wie Liste und Tour-Seite (js/check.js). Lädt, was für den Tag noch fehlt, und ordnet: erst was passt, «Eher nicht» am Schluss.
     Zurück: [{ t, v, why, wx }], in jeder Gruppe in der Reihenfolge von tours */
  async function judged(tours, iso) {
    const CK = AP.check;
    await Promise.all([CK.load(tours, iso), CK.base(tours.some((t) => t.winter)), AP.where.load().catch(() => {})]).catch(() => {});
    return tours.map((t, n) => { const p = CK.parts(t, iso), v = AP.judge.sum(p); return { t, n, v, why: CK.reason(v, p.wx), wx: p.wx?.v || null }; })
      .sort((a, b) => AP.judge.group(a.v) - AP.judge.group(b.v) || a.n - b.n);
  }
  const verdictBrief = (x, iso) => ({ urteil_der_app: x.v.head, gruende: x.v.why.length ? x.v.why : [x.why || 'nichts spricht dagegen'], ...(AP.judge.note(x.t, AP.check.avaN(x.t, iso)) ? { sicherheit: AP.judge.note(x.t, AP.check.avaN(x.t, iso)) } : {}) });
  const tourDay = (i) => (/^\d{4}-\d\d-\d\d$/.test(i.date || '') ? i.date : AP.trip.get().iso);

  const TOOLS = {
    async search_tours(i) {
      await AP.data.ready;
      // alle Kataloge: Sommer, Winter und Skitouren (lädt nach, was noch fehlt)
      await AP.data.all.catch(() => {});
      const season = i.snowfree ? 'summer' : (i.season || (i.kind === 'skitour' || i.kind === 'snowshoe' || i.kind === 'winterhike' ? 'winter' : i.kind === 'hike' ? 'summer' : AP.settings.season));
      const c = await where(i).catch(() => null);
      const baseKm = i.radius_km || 40;
      const o = AP.home(), whole = (t) => Math.round((2 * AP.discover.estOev(o, t) + AP.dayplan.walk(t)) / 5) * 5;
      const allSrc = () => {
        const own = (AP.data.own?.() || []).filter((t) => t && t.s);
        if (!own.length) return AP.data.tours;
        const seen = new Set(own.map((t) => t.key));
        return own.concat(AP.data.tours.filter((t) => !seen.has(t.key)));
      };
      const snowKnown = !!i.snowfree && !!(await AP.snowcover?.prepare?.().catch(() => null));
      const filterBy = (kind, relaxText = false) => {
        let list = allSrc().filter((t) => (season === 'winter') === !!t.winter && (t.own || (t.min || AP.data.time(t) || 0) >= 45));
        if (kind && kind !== 'any') list = list.filter((t) => t.kind === kind);
        if (i.loop_only) list = list.filter((t) => t.loop);
        if (i.transport && i.transport !== 'any' && AP.discover?.trHas) list = list.filter((t) => AP.discover.trHas(t, i.transport));
        if (i.characteristic && i.characteristic !== 'any' && AP.discover?.charHas) list = list.filter((t) => AP.discover.charHas(t, i.characteristic));
        if (i.sac_scale && i.sac_scale !== 'any') {
          const wantN = +(String(i.sac_scale).match(/(\d)/)?.[1] || 0);
          if (wantN) list = list.filter((t) => (AP.discover?.sacNum ? AP.discover.sacNum(t) : AP.data.techLevel(t) || 2) === wantN);
        }
        if (i.max_sac) {
          const maxN = +(String(i.max_sac).match(/(\d)/)?.[1] || 0);
          if (maxN) list = list.filter((t) => (AP.discover?.sacNum ? AP.discover.sacNum(t) : AP.data.techLevel(t) || 2) <= maxN);
        }
        if (i.max_minutes) list = list.filter((t) => AP.data.time(t) <= i.max_minutes);
        if (i.min_minutes) list = list.filter((t) => AP.data.time(t) >= i.min_minutes);
        if (i.max_km) list = list.filter((t) => t.km <= i.max_km);
        if (i.min_km) list = list.filter((t) => t.km >= i.min_km);
        if (i.max_total_minutes && o) list = list.filter((t) => t.ss !== null && whole(t) <= i.max_total_minutes);
        if (i.max_ascent_m) list = list.filter((t) => t.up <= i.max_ascent_m);
        if (i.min_ascent_m) list = list.filter((t) => t.up >= i.min_ascent_m);
        if (i.min_top_m) list = list.filter((t) => (t.max || 0) >= i.min_top_m);
        // «Schneefrei» sagt die App nur, wenn die Schneemessungen das für die ganze Tour stützen (unter 5 cm)
        if (i.snowfree) list = list.filter((t) => (snowKnown ? (AP.snow.tour(t)?.max ?? 99) < 5 : (t.max || 0) <= 1000));
        if (i.text && !relaxText) {
          const ws = String(i.text).toLowerCase().split(/\s+/).filter((w) => w.length > 1);
          if (ws.length) {
            list = list.filter((t) => {
              const hay = (t.name + ' ' + (t.fromTo || '') + ' ' + (t.r || '') + ' ' + (t.desc || '')).toLowerCase();
              return ws.every((w) => hay.includes(w)
                || (/^(see|wasser|fluss|schlucht)/.test(w) && AP.discover?.charHas?.(t, 'water'))
                || (/^(hütte|beiz|einkehr|restaurant)/.test(w) && AP.discover?.charHas?.(t, 'hut'))
                || (/^(panorama|aussicht|gipfel)/.test(w) && AP.discover?.charHas?.(t, 'pano')));
            });
          }
        }
        return list;
      };
      const inRad = (list, km) => (c ? list.map((t) => ({ t, d: AP.dist(c.ll, t.s) })).filter((x) => x.d <= km * 1000).sort((a, b) => (b.t.loop - a.t.loop) * 3000 + ((b.t.l === 'kl') - (a.t.l === 'kl')) * 6000 + a.d - b.d) : list.map((t) => ({ t, d: null })));
      let usedKm = baseKm, usedKind = i.kind || 'any';
      let out = inRad(filterBy(usedKind), usedKm);
      // 0 Treffer: zuerst Radius verdoppeln, sonst Text-Filter lockern, sonst Art wechseln
      if (!out.length && c) { usedKm = baseKm * 2; out = inRad(filterBy(usedKind), usedKm); }
      if (!out.length && i.text) { out = inRad(filterBy(usedKind, true), usedKm); }
      if (!out.length && usedKind !== 'any' && season === 'winter') {
        const altKind = usedKind === 'snowshoe' ? 'winterhike' : 'snowshoe';
        const altOut = inRad(filterBy(altKind), usedKm);
        if (altOut.length) { usedKind = altKind; out = altOut; }
      }
      const iso = tourDay(i), far = new Map(out.map((x) => [x.t, x.d]));
      let jd = await judged(out.slice(0, 32).map((x) => x.t), iso);
      let safe = jd.filter((x) => x.v.l !== 'r');
      if (safe.length < 3 && out.length > 32) {
        const more = await judged(out.slice(32, 64).map((x) => x.t), iso);
        jd = jd.concat(more);
        safe = jd.filter((x) => x.v.l !== 'r');
      }
      if (!safe.length && c && usedKm < baseKm * 2) {
        usedKm = baseKm * 2;
        out = inRad(filterBy(usedKind), usedKm);
        out.forEach((x) => far.set(x.t, x.d));
        jd = await judged(out.slice(0, 32).map((x) => x.t), iso);
        safe = jd.filter((x) => x.v.l !== 'r');
      }
      const l = safe.slice(0, Math.min(i.limit || 8, 15));
      return {
        bezug: c?.name || null, datum: iso, suchradius_km: usedKm, art: usedKind, anzahl_gefunden: out.length, anzahl_empfehlbar: safe.length,
        ...(jd.length && !safe.length ? { alle_abgeraten: true, haeufigster_grund: jd[0]?.v?.why?.[0] || 'ungünstige Bedingungen' } : {}),
        ...(i.snowfree ? { schneefrei: snowKnown ? 'nach Messungen und Höhenmodell geschätzt, unter 5 cm Schnee' : 'NICHT geprüft: Die Schneedaten fehlen. Sag «Schnee nicht geprüft» und nenne die Touren nur «tief gelegen», nie «schneefrei».' } : {}),
        hinweis: 'Empfiehl nie eine Tour mit dem Urteil «Eher nicht». Zeige 2 bis 3 passende Touren und nenne bei «Mit Vorsicht» den Grund.',
        touren: l.map((x) => ({ ...tourBrief(x.t, far.get(x.t)), ...verdictBrief(x, iso), ...(o ? { tuer_zu_tuer_min_geschaetzt: whole(x.t) } : {}) }))
      };
    },
    async tour_details(i) {
      await AP.data.ready;
      await AP.data.loadFor(i.key).catch(() => {});
      const t = AP.data.get(i.key);
      if (!t) throw new Error('Tour nicht gefunden');
      await AP.tour.stops(t);
      const iso = tourDay(i), g = AP.data.grade(t), [x] = await judged([t], iso);
      return { ...tourBrief(t), datum: iso, ...verdictBrief(x, iso), tiefster_punkt_m: t.mn, ziel_haltestelle: t.es?.name || null, start_zu_fuss_m: t.ss?.d ?? null, kondition: t.effortText, schwierigkeit: `${g.word}, ${g.code}`, info: AP.tour.url(t), start_koordinaten: t.s };
    },
    async find_place(i) {
      const r = await AP.search.query(i.query);
      return r.slice(0, 8).map((x) => ({ name: x.name, art: x.sub, lat: +x.ll[1].toFixed(5), lon: +x.ll[0].toFixed(5), ...(x.key ? { tour_key: x.key } : {}), ...(x.kind === 'station' ? { haltestelle: true } : {}) }));
    },
    async weather(i) {
      const c = await where(i);
      const date = i.date || AP.isoDate(new Date());
      const ele = Number.isFinite(i.elevation_m) ? i.elevation_m : await AP.place.height(c.ll);
      const f = await AP.weather.forecast(c.ll, ele);
      const d = f.days.find((x) => x.date === date);
      if (!d) return { fehler: 'Datum ausserhalb der Prognose (max. 16 Tage)' };
      const hrs = f.hours.filter((h) => h.day === date && h.hr >= 6 && h.hr <= 21);
      return { ort: c.name, hoehe_m: ele, datum: date, modell: f.model, wetter: AP.wxText(d.code), tmin: d.tmin, tmax: d.tmax, regen_mm: d.prec, regenwahrscheinlichkeit: d.pp, boeen_kmh: d.gust, neuschnee_cm: d.snow, sonnenstunden: d.sun != null ? +(d.sun / 3600).toFixed(1) : null, sonnenuntergang: d.sunset?.slice(11), nullgradgrenze_m: Math.max(...hrs.map((h) => h.fl || 0)) || null, stuendlich: hrs.filter((h) => h.hr % 2 === 0).map((h) => ({ h: h.hr, wetter: AP.wxText(h.code), t: h.temp, regen_mm: h.prec, wahrsch: h.pp, boeen: h.gust })) };
    },
    async connections(i) {
      const o = AP.home();
      const from = i.from || o?.name;
      if (!from) throw new Error('Kein Startort');
      const cs = await AP.transit.connections(from, i.to, { date: i.date, time: i.time, arrival: !!i.arrival, limit: 4 });
      if (!cs.length && cs.later) return { hinweis: 'An diesem Tag fährt nichts mehr', naechste_verbindung: AP.transit.whenTxt(cs.later) };
      return cs.map((c) => ({ ab: c.dep?.slice(11, 16), an: c.arr?.slice(11, 16), datum: c.dep?.slice(0, 10), dauer_min: c.min, umsteigen: c.transfers, linien: c.prods.map((p) => p.label).join(' → '), von: c.from, nach: c.to, gleis: c.platform || null }));
    },
    async departures(i) {
      const s = (await AP.transit.search(i.station))[0];
      if (!s) throw new Error('Haltestelle nicht gefunden');
      const d = await AP.fetchJSON(`https://transport.opendata.ch/v1/stationboard?id=${encodeURIComponent(s.id)}&limit=10`, { ttl: 60e3 });
      return { haltestelle: s.name, abfahrten: (d.stationboard || []).map((j) => ({ zeit: j.stop?.departure?.slice(11, 16), linie: `${j.category || ''} ${j.number || ''}`.trim(), nach: j.to, verspaetung: j.stop?.delay || 0 })) };
    },
    async snow_and_avalanche(i) {
      const c = await where(i);
      const [st, ava] = await Promise.all([AP.snow.near(c.ll, 3, 45).catch(() => []), AP.avalanche.at(c.ll).catch(() => null)]);
      const n = ava?.r?.n || null;
      const hang = n >= 3 ? `Stufe ${n} (${ava?.r?.label || 'erheblich'}): nur als «Mit Vorsicht» empfehlen; abseits gesicherter, offener Winterwege meiden, Hänge ab 30 Grad und Triebschnee beachten.`
        : n === 2 ? 'Stufe 2 (mässig): steile Schatten- und Triebschneehänge ab 35 Grad oberhalb der Waldgrenze vorsichtig beurteilen.'
        : n === 1 ? 'Stufe 1 (gering): allgemein günstige Lawinenlage, extrem steiles Gelände einzeln beurteilen.' : null;
      return {
        ort: c.name,
        schneehoehe_messstationen: st.map((s) => ({ station: s.name, hoehe_m: s.ele, schnee_cm: s.cm, neuschnee_24h_cm: s.fresh ?? null, distanz_km: +s.d.toFixed(1) })),
        lawinengefahr: ava ? { stufe: n, text: ava.r?.label, hang_und_schnee: hang } : 'kein Bulletin oder nicht erreichbar'
      };
    },
    async app_action(i) { return AI.act(i); },
    async best_weather(i) {
      await AP.where.load();
      if (!AP.where.has(i.date)) return { fehler: 'Für diesen Tag gibt es noch keine Prognose (höchstens etwa 9 Tage voraus)' };
      const o = AP.home(), km = (r) => (o ? Math.round(AP.dist(o.ll, r.c) / 1000) : null);
      const l = AP.where.rank(i.date).filter((x) => !i.max_km || !o || km(x.r) <= i.max_km), v = (p) => ({ sonne_h: p.sun != null ? +p.sun.toFixed(1) : null, tmax: p.tmax != null ? Math.round(p.tmax) : null });
      return { datum: i.date, gebiete: l.slice(0, i.limit || 8).map(({ r, w }) => ({ gebiet: r.n, lat: +r.c[1].toFixed(3), lon: +r.c[0].toFixed(3), km_vom_startort: km(r), wetter: w.txt, urteil: w.risk === 'r' ? 'nicht empfehlen' : AP.where.nice(w) ? 'schön' : 'mässig', warnungen: w.warn.map((x) => x[1]), tal: v(w.low), berg: v(w.high), regen_mm: +w.mm.toFixed(1), neuschnee_cm: Math.round(w.snow), boeen_kmh: Math.round(w.gust), ...(w.split === 'up' ? { hinweis: 'oben Sonne, im Tal Nebel oder Hochnebel' } : {}) })), am_schlechtesten: l.slice(-3).map((x) => x.r.n) };
    },
    async trip(i) {
      await AP.data.ready; await AP.data.loadFor(i.tour_key).catch(() => {});
      const t = AP.data.get(i.tour_key), o = AP.home(), C = AP.cost;
      if (!t) throw new Error('Tour nicht gefunden');
      if (!o) throw new Error('Kein Startort gesetzt. Frag den Nutzer, wo er startet, und nimm dann connections.');
      const date = i.date || AP.trip.get().iso, one = !AP.tour.endsAtStart(t), hm = (x) => (x ? String(x).slice(11, 16) : null);
      await AP.tour.stops(t);
      const [tr, rd] = await Promise.all([t.ss && t.es ? AP.tour.trip(t, o, date, i.time || null) : null, C.roads(o.ll, [AP.data.door(t)]).then((x) => x[0]).catch(() => null)]);
      const [vj] = await judged([t], date), out = { tour: t.name, datum: date, ...verdictBrief(vj, date), routenart: C.shape(t).k, startort: o.name }, ft = AP.dayplan.foot(t, AP.discover.mode() === 'auto', date);
      if (ft.over) out.kein_tagesausflug = `Mit Pausen und dem Weg zum Start ca. ${AP.fmtMin(ft.min)} zu Fuss, nur mit Übernachtung. Uhrzeiten für einen einzigen Tag nicht nennen.`;
      if (tr?.first) {
        const b = tr.back[0] || null, s = C.sum(tr.first, b, date, one, i.ticket), con = (c) => ({ ab: hm(c.dep), an: hm(c.arr), dauer_min: c.min, umsteigen: c.transfers, linien: c.prods.map((p) => p.label).join(' → '), von: c.from, nach: c.to });
        out.oev = { hin: con(tr.first), zu_fuss_zum_start_min: AP.data.inn(t, false), ...(t.z?.h ? { start_bei_huette: t.z.h } : {}), ...(AP.data.lift(t) || AP.data.lift(t, true) ? { bergbahn_nicht_im_fahrplan: { von_nach: (AP.data.lift(t) || AP.data.lift(t, true)).map(C.nice).join(' bis '), hinweis: 'Betrieb, letzte Talfahrt und Preis selber beim Betreiber prüfen, Fahrzeit steckt in den Minuten zu Fuss' } } : {}), tour_beginnt_um: AP.fmtTime(new Date(+new Date(tr.first.arr) + AP.data.inn(t, false) * 6e4)), zu_fuss_vom_ziel_zur_haltestelle_min: AP.data.out(t, false), tour_fertig_um_mit_pausen: AP.fmtTime(tr.endT), zurueck: b ? con(b) : 'An diesem Tag keine passende Rückfahrt gefunden', letzte_rueckfahrt: hm(tr.last?.dep),
          tuer_zu_tuer_min: b ? Math.round((new Date(b.arr) - new Date(tr.first.dep)) / 6e4) : null, ...(b ? { tuer_zu_tuer_heisst: `Der ganze Ausflug dauert ${AP.fmtMin(Math.round((new Date(b.arr) - new Date(tr.first.dep)) / 6e4))}: Hinfahrt, Tour mit Pausen und Rückfahrt zusammen, nicht nur die Fahrt` } : {}),
          kosten_pro_erwachsene_person_chf_ca: Math.round(s.total), kinder: 'unter 6 Jahren gratis, 6 bis 16 Jahre zum halben Preis, mit Junior-Karte gratis in Begleitung eines Elternteils', kosten_gelten_fuer: s.one ? 'nur Hinfahrt' : 'hin und zurück', billett: { voll: 'ohne Abo', halb: 'Halbtax', ga: 'GA' }[s.abo], nicht_in_den_kosten: [...s.open.map((x) => 'Bergbahn ' + C.nice(x.l.to)), ...(s.boat ? ['Schiff'] : [])] };
        out.bergbahnen = await Promise.all(s.items.concat(s.open).slice(0, 4).map(async ({ l, ret, v, p }) => {
          const a = l.parts[0], z = l.parts[l.parts.length - 1], [up, dn] = await Promise.all([C.hours(l.fromId, a.at, date).catch(() => null), ret ? C.hours(l.toId, z.from, date).catch(() => null) : null]);
          return { art: C.kindTxt(a), von: l.from, nach: l.to, erste_fahrt: up?.n ? hm(up.first) : up ? 'fährt an diesem Tag nicht laut Fahrplan' : null, letzte_fahrt_zurueck: dn?.last ? hm(dn.last) : null, preis_chf: v ?? 'unbekannt', ...(v != null ? { preis_gilt: ret ? 'retour' : 'einfach', preisstand: p?.as, quelle: p?.src } : {}) };
        }));
      } else out.oev = tr?.outC?.later ? { hinweis: 'An diesem Tag fährt nichts dorthin', naechste_verbindung: AP.transit.whenTxt(tr.outC.later) } : 'keine Verbindung gefunden';
      const cf = AP.tour.carFree(t.s);
      out.auto = AP.discover.noCar(t) || cf ? { hinweis: `Start mit dem Auto nicht erreichbar${cf ? `, Parkplatz: ${cf[3]}` : ', nur bis zur Talstation'}` } : C.shutOn(t, date) || (rd && rd.min == null) ? { hinweis: `${C.shutOn(t, date) || rd.via} im Winter meist gesperrt, mit dem Auto nicht erreichbar` } : rd ? { km: Math.round(rd.km), dauer_min: rd.min, ...(rd.via ? { umweg: `${rd.via} ist im Winter meist gesperrt` } : {}), ...(AP.data.inn(t, true) ? { danach_zu_fuss_min: AP.data.inn(t, true) } : {}), benzin_hin_und_zurueck_chf_ca: Math.round(C.fuel(rd.km) * 2), parkgebuehr: 'unbekannt', ...(one ? { hinweis: 'Tour endet nicht beim Auto' } : {}) } : 'nicht erreichbar';
      return out;
    },
    async plan_route(i) {
      const r = await AI.planRoute({ via: Array.isArray(i.via) ? i.via : String(i.via || '').split(/\s*(?:→|->|;|\|)\s*/), roundtrip: !!i.roundtrip, back: !!i.back, name: i.name });
      return routeBrief(r);
    },
    async sights(i) {
      await AP.data.ready;
      const c = await where(i);
      return AP.data.near(c.ll, (i.radius_km || 30) * 1000, AP.data.sights).slice(0, 8).map((o) => ({ id: o.x.id, name: o.x.name, art: AP.place.CAT[o.x.cat], region: o.x.region, saison: o.x.season, beschreibung: o.x.desc, distanz_km: +(o.d / 1000).toFixed(1), lat: o.x.ll[1], lon: o.x.ll[0] }));
    }
  };

  // ---------- Eigene Routen planen: echte Wanderwege (BRouter), mit ÖV an Start und Ziel ----------
  AI.routes = AP.store.get('aiRoutes', {}) || {};
  const SACR = { hiking: 1, mountain_hiking: 2, demanding_mountain_hiking: 3, alpine_hiking: 4, demanding_alpine_hiking: 5, difficult_alpine_hiking: 6 };
  const parseLl = (s) => { const m = String(s).match(/^\s*(-?\d{1,2}\.\d+)\s*[,;]\s*(-?\d{1,2}\.\d+)\s*$/); if (!m) return null; const a = +m[1], b = +m[2]; return a > b ? [b, a] : [a, b]; };
  async function resolvePt(s) {
    if (s && typeof s === 'object' && Array.isArray(s.ll)) return s;
    const ll = parseLl(s); if (ll) return { ll, name: String(s) };
    const q = String(s || '').trim();
    if (!q) throw new Error('Ort fehlt');
    const r = (await AP.search.query(q)).filter((y) => y.ll);
    const nq = q.toLowerCase(), base = (y) => y.name.toLowerCase().split(/,| \(| · /)[0].trim();
    const ex = r.filter((y) => y.kind !== 'tour' && y.kind !== 'ski' && base(y) === nq);
    const rank = (y) => (y.kind === 'sight' ? 6 : y.kind === 'station' && y.name.toLowerCase() === nq ? 5 : y.kind === 'place' && /gipfel|see|hütte|pass|alp|aussicht/i.test(y.sub || '') ? 4 : y.kind === 'station' ? 3.5 : y.kind === 'place' && /^ort/i.test(y.sub || '') ? 2 : 1);
    let x = ex.sort((a, b) => rank(b) - rank(a))[0];
    // Dörfer und Gemeinden: lieber der Bahnhof / die Haltestelle als die Mitte der Gemeindefläche
    if (!x || rank(x) < 4) { const st = (await AP.transit.search(q).catch(() => [])).find((s) => s.name.toLowerCase() === nq || s.name.toLowerCase().startsWith(nq + ',')) || (!x || /gemeinde|ort/i.test(x.sub || '') ? (await AP.transit.search(q).catch(() => [])).filter((s) => s.name.toLowerCase().startsWith(nq + ' ') && (!x || AP.dist(s.ll, x.ll) < 12000)).sort((a, b) => /platz|dorf|bahnhof|hb|zentrum|post/i.test(b.name) - /platz|dorf|bahnhof|hb|zentrum|post/i.test(a.name))[0] : null); if (st?.ll) x = { ll: st.ll, name: st.name, kind: 'station', id: st.id }; }
    x ||= r.find((y) => y.kind !== 'tour' && y.kind !== 'ski') || r[0];
    if (!x) throw new Error(`Ort «${q}» nicht gefunden`);
    return { ll: x.ll, name: x.name.split(/,| · | \(/)[0], kind: x.kind, id: x.id };
  }
  const brOne = async (lls) => {
    const u = `https://brouter.de/brouter?lonlats=${lls.map((p) => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join('|')}&profile=hiking-mountain&alternativeidx=0&format=geojson`;
    for (let a = 0; ; a++) {
      try {
        const d = await AP.fetchJSON(u, { ttl: 7 * 864e5, timeout: 25000 });
        const f = d.features?.[0];
        if (f?.geometry?.coordinates?.length) return f;
        throw new Error('leer');
      } catch (e) { if (a >= 2) throw e; await new Promise((r) => setTimeout(r, 1200 + a * 1500)); }
    }
  };
  // Antwortet der Wegdienst nicht rechtzeitig: Fusswege aus OpenStreetMap mit Höhen von swisstopo, dafür ohne Schwierigkeit
  async function viaAlt(lls) {
    const segs = await Promise.all(lls.slice(1).map((b, k) => AP.plan.route2(lls[k], b)));
    if (segs.some((s) => !s)) return null;
    const c = segs.flatMap((s, k) => (k ? s.coords.slice(1) : s.coords)), p = await AP.tour.profile(c).catch(() => null);
    return { c: c.map((x) => [+x[0].toFixed(6), +x[1].toFixed(6)]), ele: p?.length > 2 ? AP.tour.elevations(c, p) : c.map(() => null), T: null, marked: null, hard: null };
  }
  async function brouterVia(lls) {
    const main = brouterMain(lls);
    main.catch(() => {});
    const r = await Promise.race([main.catch(() => null), new Promise((res) => setTimeout(res, 8000, null))]);
    return r || await viaAlt(lls).catch(() => null) || main;
  }
  const techTxt = (r) => (r.T ? 'T' + r.T : 'Schwierigkeit nicht bekannt');
  async function brouterMain(lls) {
    // ganze Route in einem Stück, sonst Teilstück für Teilstück (der Server bricht lange Rechnungen ab)
    let fs;
    try { fs = [await brOne(lls)]; } catch {
      fs = [];
      for (let k = 1; k < lls.length; k++) { try { fs.push(await brOne([lls[k - 1], lls[k]])); } catch { throw new Error(`Zwischen Punkt ${k} und ${k + 1} habe ich keinen Wanderweg gefunden`); } }
    }
    const c = fs.flatMap((f, k) => (k ? f.geometry.coordinates.slice(1) : f.geometry.coordinates));
    const m = fs.flatMap((f, k) => { const x = f.properties?.messages || []; return k ? x.slice(1) : x; }), h = m[0] || [], iD = h.indexOf('Distance'), iT = h.indexOf('WayTags');
    let T = 1, tot = 0, mk = 0, hard = 0;
    for (const r of m.slice(1)) {
      const dd = +r[iD] || 0, tags = r[iT] || ''; tot += dd;
      if (/route_hiking/.test(tags)) mk += dd;
      if (/surface=(asphalt|paved|concrete)|highway=(primary|secondary|tertiary|residential)/.test(tags)) hard += dd;
      T = Math.max(T, SACR[(tags.match(/sac_scale=(\w+)/) || [])[1]] || 1);
    }
    return { c: c.map((x) => [+x[0].toFixed(6), +x[1].toFixed(6)]), ele: c.map((x) => (Number.isFinite(x[2]) ? x[2] : null)), T, marked: tot ? mk / tot : 0, hard: tot ? hard / tot : 0 };
  }
  const stationsAt = (ll) => AP.fetchJSON(`https://transport.opendata.ch/v1/locations?x=${ll[1]}&y=${ll[0]}&type=station`, { ttl: 864e5 }).then((d) => (d?.stations || []).filter((x) => x.id && x.coordinate?.x).map((x) => { const p = [x.coordinate.y, x.coordinate.x]; return { ll: p, name: x.name, id: x.id, icon: x.icon || null, d: Math.round(AP.dist(ll, p)) }; }).sort((a, b) => a.d - b.d)).catch(() => []);
  const nearStop = (ll) => stationsAt(ll).then((a) => a[0] || null);
  // via: Liste von Ortsnamen oder "Breite,Länge"; roundtrip = zurück zum Start; back = auf gleichem Weg zurück
  AI.planRoute = async ({ via = [], name, roundtrip, back } = {}) => {
    const pts = [];
    for (const v of via.slice(0, 8)) pts.push(await resolvePt(v));
    if (pts.length === 1) { const o = AP.home() || (AP.map.me && { ll: AP.map.me.ll, name: 'Standort' }); if (!o) throw new Error('Bitte mindestens Start und Ziel nennen'); pts.unshift({ ll: o.ll, name: o.name }); }
    if (pts.length < 2) throw new Error('Bitte mindestens Start und Ziel nennen');
    let lls = pts.map((p) => p.ll);
    if (roundtrip && AP.dist(lls[0], lls[lls.length - 1]) > 150) lls = [...lls, lls[0]];
    const span = lls.reduce((a, p, i) => (i ? a + AP.dist(lls[i - 1], p) : 0), 0);
    if (span > 60000) throw new Error('Die Punkte liegen zu weit auseinander für eine Wanderung (über 60 km Luftlinie). Bitte näher beieinander wählen.');
    const r = await brouterVia(lls);
    let c = r.c, ele = r.ele;
    if (back) { c = c.concat(c.slice(0, -1).reverse()); ele = ele.concat(ele.slice(0, -1).reverse()); }
    const cum = AP.data.cum(c), km = cum[cum.length - 1] / 1000;
    const ok = ele.filter(Number.isFinite).length > ele.length * 0.8;
    const cl = ok ? AP.plan.climb(AP.plan.smoothEle(ele.map((e) => (Number.isFinite(e) ? e : null)), cum), 5) : { up: 0, dn: 0 };
    const hs = ele.filter(Number.isFinite);
    const [ss, es] = await Promise.all([nearStop(c[0]), roundtrip || back ? null : nearStop(c[c.length - 1])]);
    const id = 'r' + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 4);
    const nm = name || (roundtrip ? `Rundtour ab ${pts[0].name}` : back ? `${pts[0].name} – ${pts[pts.length - 1].name} und zurück` : `${pts[0].name} – ${pts[pts.length - 1].name}`) + (!roundtrip && pts.length > 2 ? ` über ${pts.slice(1, -1).map((p) => p.name).join(', ')}` : roundtrip && pts.length > 1 ? ` über ${pts.slice(1).map((p) => p.name).join(', ')}` : '');
    const rt = { id, name: nm.slice(0, 90), c, ele: ok ? ele : null, km: +km.toFixed(2), up: Math.round(cl.up), dn: Math.round(cl.dn), min: AP.plan.din(km, cl.up, cl.dn), max: hs.length ? Math.round(Math.max(...hs)) : null, mn: hs.length ? Math.round(Math.min(...hs)) : null, T: r.T, marked: r.marked == null ? null : Math.round(r.marked * 100), hard: r.hard == null ? null : Math.round(r.hard * 100), loop: !!roundtrip, back: !!back, ss: ss || null, es: roundtrip || back ? ss || null : es || null, via: pts.map((p) => p.name), vpts: pts.map((p) => ({ ll: p.ll, name: p.name })) };
    AI.routes[id] = rt;
    // nur die letzten 12 merken (für den Chat-Verlauf)
    const keep = Object.values(AI.routes).slice(-12); AI.routes = Object.fromEntries(keep.map((x) => [x.id, x]));
    try { AP.store.set('aiRoutes', AI.routes); } catch {}
    return rt;
  };
  const routeBrief = (r) => ({ route_id: r.id, name: r.name, km: +r.km.toFixed(1), gehzeit_min: r.min, aufstieg_m: r.up, abstieg_m: r.dn, hoechster_punkt_m: r.max, schwierigkeit: r.T ? 'T' + r.T : 'nicht bekannt, sag das dazu: der Weg stammt aus einem Ersatzdienst, vor dem Losgehen auf der Karte prüfen', anteil_markierte_wanderwege_prozent: r.marked, anteil_hartbelag_prozent: r.hard, rundtour: r.loop, start_haltestelle: r.ss?.name || null, start_haltestelle_zu_fuss_m: r.ss?.d ?? null, ziel_haltestelle: r.es?.name || null, ziel_haltestelle_zu_fuss_m: r.es?.d ?? null, anzeigen_mit: `{{route:${r.id}}}` });
  // Route auf der Karte zeigen (Linie, A/B, Haltestellen) und hinzoomen
  AI.showRoute = (r, focus = true) => {
    if (!r?.c) return;
    try {
      AP.map.showTours?.([], {});
      const k = (st) => ({ train: 'train', bus: 'bus', tram: 'tram', ship: 'boat', cableway: 'cable' }[st?.icon] || null);
      AP.map.showRoute(r.c, { loop: r.loop, ss: r.ss, es: r.es, flow: { upKind: k(r.ss), downKind: k(r.es) } });
      if (focus && !AP.wide()) AP.panel.set('peek');
      setTimeout(() => AP.map.fitRoute(r.c, { duration: 960 }), 40);
    } catch {}
  };
  // Route als eigene Tour speichern und öffnen (Höhenprofil, Wetter, ÖV, Packliste …)
  AI.saveRoute = async (r) => {
    const t = await AP.plan.fromGpx({ name: r.name, pts: r.c.map((c, i) => ({ c, ele: r.ele ? r.ele[i] : null })), parts: 1 }, r.name);
    const own = AP.store.get('own', []), x = own.find((o) => o.key === t.key);
    if (x) { x.fromTo = `Von der KI geplant · ${r.loop ? 'Rundtour' : r.back ? 'Hin und zurück' : r.via[0] + ' → ' + r.via[r.via.length - 1]}`; x.gpx = false; x.ai = true; x.tech = r.T ? 'T' + r.T : ''; AP.store.set('own', own); }
    return x || t;
  };
  // kleine Karte der Route als Bild (SVG) für den Chat
  function routeSvg(r) {
    const W = 300, H = 150, P = 14;
    const pr = r.c.map((p) => [p[0] * Math.cos((46.8 * Math.PI) / 180), -Math.log(Math.tan(Math.PI / 4 + (p[1] * Math.PI) / 360)) * (180 / Math.PI)]);
    const xs = pr.map((p) => p[0]), ys = pr.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const s = Math.min((W - 2 * P) / (x1 - x0 || 1e-9), (H - 2 * P) / (y1 - y0 || 1e-9));
    const ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
    const step = Math.max(1, Math.floor(pr.length / 300));
    const q = pr.filter((_, i) => i % step === 0 || i === pr.length - 1).map((p) => [(ox + (p[0] - x0) * s).toFixed(1), (oy + (p[1] - y0) * s).toFixed(1)]);
    const d = 'M' + q.map((p) => p.join(',')).join('L');
    const a = q[0], b = q[q.length - 1];
    // Höhenprofil als zarte Fläche unten
    let prof = '';
    if (r.ele) {
      const hs = r.ele.filter(Number.isFinite), lo = Math.min(...hs), hi = Math.max(...hs), n = 60;
      const pts = Array.from({ length: n }, (_, i) => { const e = r.ele[Math.round((i / (n - 1)) * (r.ele.length - 1))]; const v = Number.isFinite(e) ? (e - lo) / (hi - lo || 1) : 0; return [((i / (n - 1)) * W).toFixed(1), (H - 4 - v * 34).toFixed(1)]; });
      prof = `<path d="M0,${H}L${pts.map((p) => p.join(',')).join('L')}L${W},${H}Z" fill="rgba(37,99,235,.12)"/>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${prof}<path d="${d}" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#e8590c" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${a[0]}" cy="${a[1]}" r="6" fill="#16a34a" stroke="#fff" stroke-width="2"/>${r.loop || r.back ? '' : `<circle cx="${b[0]}" cy="${b[1]}" r="6" fill="#dc2626" stroke="#fff" stroke-width="2"/>`}</svg>`;
  }

  // ---------- KI steuert die App: Ebenen, Karte, 3D, Orte, Touren, Wetter, Saison, Ansichten ----------
  const LAYER_VIEW = { radar: 'radar', webcams: 'webcams', avalanche: 'avalanche' };
  const MORE_LAYERS = {
    trails: 'Wege', skitours: 'Skitouren', summerTrails: 'Sommer-Wanderwege',
    slope: 'Steile Hänge', wrz: 'Wildruhezonen', pistes: 'Pistenplan', ski: 'Skigebiete', oev: 'Bahn und Bus'
  };
  AI.act = async (a = {}) => {
    // Während AI.ask noch streamt, Navigation erst nach Abschluss ausführen, damit die KI-Antwort nicht abgebrochen wird
    const nav = (fn, ms = 420) => {
      if (AI.busy) { AI._postNav = fn; return; }
      setTimeout(() => { try { fn(); } catch (e) { console.warn('KI-Aktion', e); } }, ms)?.unref?.();
    };
    const done = [];
    if (a.season === 'summer' || a.season === 'winter') { if (AP.settings.season !== a.season) { AP.settings.season = a.season; done.push(a.season === 'winter' ? 'auf Winter gestellt' : 'auf Sommer gestellt'); } }
    if (a.base && ['photo', 'map', 'modern'].includes(a.base)) { AP.map.setBase?.(a.base); done.push({ photo: 'Luftbild', map: 'Landeskarte', modern: 'moderne Karte' }[a.base] + ' gewählt'); }
    if (typeof a.three_d === 'boolean') { AP.map.set3d?.(a.three_d); done.push(a.three_d ? '3D an' : '3D aus'); }
    let where_ = null;
    if (a.place) { where_ = await resolvePt(a.place).catch(() => null); if (!where_) throw new Error(`Ort «${a.place}» nicht gefunden`); }
    const L = a.layer;
    if (L === 'none') {
      ['radar', 'clouds', 'fog', 'snow'].forEach((k) => AP[k]?.on && AP[k].toggle(false));
      if (AP.avalanche?.mapOn) AP.avalanche.toggleMap(false);
      if (AP.webcams?.on) AP.webcams.toggle(false);
      if (AP.street?.on) AP.street.toggle(false);
      done.push('Wetter-Ebenen aus');
    } else if (L === 'street') {
      const want = !a.off;
      AP.street?.toggle?.(want);
      if (want) nav(() => { AP.app?.go?.('map'); if (where_) AP.map.flyTo?.(where_.ll, 12); });
      done.push(want ? 'Fotos & Street View eingeschaltet' : 'Fotos & Street View aus');
    } else if (L && MORE_LAYERS[L]) {
      const want = !a.off;
      await AP.more?.setLayer?.(L, want);
      if (want && !a.open) nav(() => { AP.app?.go?.('map'); if (where_) AP.map.flyTo?.(where_.ll, 11); });
      done.push(`${MORE_LAYERS[L]} ${want ? 'eingeblendet' : 'ausgeblendet'}`);
    } else if (L && a.off) {
      const NM = { radar: 'Regenradar', clouds: 'Wolken', fog: 'Nebel', snow: 'Schneehöhe', avalanche: 'Lawinenkarte', webcams: 'Webcams' };
      if (L === 'avalanche') { if (AP.avalanche?.mapOn) AP.avalanche.toggleMap(false); } else if (AP[L]?.on) AP[L].toggle(false);
      nav(() => { if (LAYER_VIEW[L] === AP.app?.view) AP.back?.(); });
      done.push(`${NM[L] || L} aus`);
    } else if (L === 'clouds' || L === 'fog' || L === 'snow') {
      AP[L]?.toggle?.(true);
      nav(() => { AP.app?.go?.('map'); if (where_) AP.map.flyTo?.(where_.ll, 10); });
      done.push({ clouds: 'Wolken', fog: 'Nebel', snow: 'Schneehöhe' }[L] + ' auf der Karte');
    } else if (LAYER_VIEW[L]) {
      nav(() => AP.app?.go?.(LAYER_VIEW[L], where_ ? { ll: where_.ll, name: where_.name } : {}));
      done.push({ radar: 'Regenradar', webcams: 'Webcams', avalanche: 'Lawinenkarte' }[L] + ' geöffnet');
    }

    if (a.open === 'weather') { const w = where_ || (AP.home() && { ll: AP.home().ll, name: AP.home().name }); nav(() => AP.app?.go?.('weather', w ? { ll: w.ll, name: w.name } : {})); done.push(`Wetter${w ? ' für ' + w.name : ''} geöffnet`); }
    else if (a.open === 'discover') { nav(() => AP.app?.go?.('discover')); done.push('Entdecken & Filter geöffnet'); }
    else if (a.open === 'map') { nav(() => { AP.app?.go?.('map'); if (where_) AP.map.flyTo?.(where_.ll, 11); }); done.push(`Karte${where_ ? ' bei ' + where_.name : ''} geöffnet`); }
    else if (a.open === 'mytour') { nav(() => AP.app?.go?.('mytour')); done.push('Profil & Touren geöffnet'); }
    else if (a.open === 'plan') { nav(() => AP.plan?.start ? AP.plan.start() : AP.app?.go?.('plan')); done.push('Routenplaner geöffnet'); }
    else if (a.open === 'sos') { nav(() => AP.sos?.open?.()); done.push('Notruf-Fenster geöffnet'); }
    else if (a.open === 'help') { nav(() => AP.help?.open?.()); done.push('Hilfe geöffnet'); }
    else if (a.open === 'radar' || a.open === 'webcams' || a.open === 'avalanche') {
      nav(() => AP.app?.go?.(a.open, where_ ? { ll: where_.ll, name: where_.name } : {}));
      done.push({ radar: 'Regenradar', webcams: 'Webcams', avalanche: 'Lawinenkarte' }[a.open] + ' geöffnet');
    } else if (a.open === 'tour' && (a.tour_key || a.tour_name)) {
      let key = a.tour_key;
      if (!key) { const r = (await AP.search.query(a.tour_name)).find((x) => x.kind === 'tour'); key = r?.key; }
      if (!key) throw new Error('Tour nicht gefunden');
      await AP.data.loadFor(key).catch(() => {});
      nav(() => AP.tour?.open?.(key)); done.push(`Tour «${AP.data.get(key)?.name || a.tour_name}» geöffnet`);
    } else if (where_ && !L && !a.open) { nav(() => AP.app?.go?.('place', { ll: where_.ll, name: where_.name })); done.push(`${where_.name} auf der Karte`); }
    else if (a.open === 'place' && where_) { nav(() => AP.app?.go?.('place', { ll: where_.ll, name: where_.name })); done.push(`${where_.name} geöffnet`); }
    if (a.tour_key && (typeof a.save_tour === 'boolean' || a.plan_date)) {
      await AP.data.loadFor(a.tour_key).catch(() => {});
      const t = AP.data.get(a.tour_key); if (!t) throw new Error('Tour nicht gefunden');
      if (typeof a.save_tour === 'boolean') { if (AP.mytour.isFav(t.key) !== a.save_tour) AP.mytour.toggleFav(t.key); done.push(`«${t.name}» ${a.save_tour ? 'in der Merkliste' : 'aus der Merkliste genommen'}`); }
      if (/^\d{4}-\d\d-\d\d$/.test(a.plan_date || '')) { nav(() => AP.mytour.choose(t, a.plan_date), 900); done.push(`«${t.name}» für ${a.plan_date} unter «Profil» geplant`); }
    }
    return { erledigt: done.length ? done : ['nichts geändert'] };
  };
  // Steuer-Wünsche im Text erkennen (Berg-KI ohne Schlüssel)
  function actWish(t) {
    const s = t.toLowerCase().trim();
    if (/^(lawinen?(karte|lage|bulletin)?|lvs)[?!.\s]*$/i.test(s)) return { layer: 'avalanche' };
    if (!/zeig|öffne|schalte|mach|wechsel|stell|aktivier|einblenden|an\b|aus\b|wo ist|wo liegt|^(regen)?radar|wo regnet|^wolken|^nebel|^webcams?|^3d|^luftbild|^landeskarte|^karte$|^entdecken$|^profil$|^hilfe$|^notruf$/.test(s)) return null;
    const a = {};
    const pm = t.match(/\b(?:in|bei|von|für|um|am|im)\s+([A-ZÄÖÜ][\wäöüéè'.-]+(?:\s+[A-ZÄÖÜ][\wäöüéè'.-]+)?)/);
    if (/regenradar|\bradar\b|wo regnet/.test(s)) a.layer = 'radar';
    else if (/webcam/.test(s)) a.layer = 'webcams';
    else if (/lawinen(karte|lage|gefahr)?\b.*(karte|zeig|öffne)|(zeig|öffne).*(lawinen|lvs)|\blvs\b.*(karte|zeig|öffne)/.test(s)) a.layer = 'avalanche';
    else if (/(zeig|öffne|schalte|einblenden).*wolken|^wolken/.test(s)) a.layer = 'clouds';
    else if (/(zeig|öffne|schalte|einblenden).*nebel|^nebel(karte)?/.test(s)) a.layer = 'fog';
    else if (/(zeig|öffne|schalte|einblenden).*schnee(höhe|karte|lage)?|schneehöhe auf/.test(s)) a.layer = 'snow';
    else if (/steile\s*hänge|hangneigung/.test(s)) a.layer = 'slope';
    else if (/wildruhe/.test(s)) a.layer = 'wrz';
    else if (/pistenplan|\bpisten\b/.test(s)) a.layer = 'pistes';
    else if (/skigebiet/.test(s)) a.layer = 'ski';
    else if (/sommer-?wanderweg|schneefreie\s*(sommer)?weg/.test(s)) a.layer = 'summerTrails';
    else if (/skitouren-?(routen|weg)/.test(s)) a.layer = 'skitours';
    else if (/winterweg|wanderweg/.test(s) && /(zeig|öffne|schalte|einblenden|ausblenden|an\b|aus\b)/.test(s)) a.layer = 'trails';
    else if (/street\s*view|strassenbild|360°?\s*foto/.test(s)) a.layer = 'street';
    else if (/(alle\s+)?ebenen\s+(wieder\s+)?aus|wetter\s+(ebenen\s+)?aus|karte\s+sauber/.test(s)) a.layer = 'none';
    // «Regenradar aus», «Webcams ausblenden»: ausschalten statt öffnen
    if (!a.layer && /\b(aus|weg|ausschalten|ausblenden|abschalten|abstellen)\b/.test(s)) a.layer = /wolken/.test(s) ? 'clouds' : /nebel/.test(s) ? 'fog' : /schnee/.test(s) ? 'snow' : /lawinen/.test(s) ? 'avalanche' : undefined;
    if (a.layer && a.layer !== 'none' && /\b(ausschalten|ausblenden|abschalten|abstellen|aus|weg)[\s.!]*$/.test(s)) a.off = true;
    if (!a.layer) delete a.layer;
    if (/\b3d\b/.test(s)) a.three_d = !/(3d\s+aus|ohne\s+3d|2d)/.test(s);
    if (/luftbild|satellit|orthofoto/.test(s)) a.base = 'photo'; else if (/landeskarte|wanderkarte|topo/.test(s)) a.base = 'map'; else if (/moderne\s+karte/.test(s)) a.base = 'modern';
    if (/winter(-|\s)?modus|auf\s+winter|winter\s+an/.test(s)) a.season = 'winter'; else if (/sommer(-|\s)?modus|auf\s+sommer|sommer\s+an/.test(s)) a.season = 'summer';
    const wo = t.match(/wo\s+(?:ist|liegt)\s+(?:der|die|das)?\s*(.+?)[?.!]*$/i) || t.match(/zeig\w*\s+(?:mir\s+)?(.+?)\s+auf\s+der\s+karte/i);
    if (wo && !/wetter|sonne|schön|best|regen|schnee|nebel|heute|morgen|lawin/i.test(wo[1])) { a.place = cleanNm(wo[1]); }
    else if (pm && ((a.layer && !a.off) || /(öffne|zeig).*(wetter|karte)/.test(s))) a.place = pm[1];
    if (/(öffne|zeig).*wetter/.test(s) && !a.layer) a.open = 'weather';
    else if (/(öffne|zeig).*(entdecken|filter|tourenliste)|^entdecken$/.test(s)) a.open = 'discover';
    else if (/(öffne|zeig).*(profil|merkliste|meine\s*tour)|^profil$/.test(s)) a.open = 'mytour';
    else if (/(öffne|zeig).*(routenplaner|route\s*(planen|zeichnen))/.test(s)) a.open = 'plan';
    else if (/(öffne|zeig).*hilfe|^hilfe$/.test(s)) a.open = 'help';
    else if (/(öffne|zeig).*notruf|^notruf$/.test(s)) a.open = 'sos';
    else if (/(öffne|zeig).*\bkarte\b|^karte$/.test(s) && !a.layer && !a.place) a.open = 'map';
    const tm = t.match(/(?:öffne|zeig\w*)\s+(?:mir\s+)?(?:die\s+)?tour\s+(.+?)[?.!]*$/i);
    if (tm) { a.open = 'tour'; a.tour_name = cleanNm(tm[1]); }
    return Object.keys(a).length ? a : null;
  }
  // ---------- Verlauf: frühere Gespräche aufheben und wieder öffnen ----------
  const HIST = 'aiHist';
  AI.chatId = AP.store.get('aiChatId', null);
  AI.archive = () => {
    const ms = AI.msgs || [];
    const first = ms.map(userText).find(Boolean);
    if (!first) return;
    const h = AP.store.get(HIST, []).filter((x) => x.id !== AI.chatId);
    h.unshift({ id: AI.chatId || 'c' + Date.now().toString(36), t: Date.now(), title: first.slice(0, 70), msgs: ms.slice(-40) });
    try { AP.store.set(HIST, h.slice(0, 25)); } catch { AP.store.set(HIST, h.slice(0, 8)); }
  };
  AI.history = () => AP.store.get(HIST, []);

  // ---------- Gespräch ----------
  function context() {
    const o = AP.home(), t = AP.app.view === 'ai' && AI.ctx.activeTour ? AI.ctx.activeTour : AP.tour.cur?.t, my = AP.mytour.get?.(), mt = my?.key ? AP.data.get(my.key) : null, p = AP.trip.get(), me = AP.map.me?.ll;
    const favs = AP.mytour.favs().slice(0, 6).map((k) => AP.data.get(k)).filter(Boolean).map((x) => `${x.name} (${x.key})`);
    const days = Array.from({ length: 8 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return `${d.toLocaleDateString('de-CH', { weekday: 'short' })} ${AP.isoDate(d)}`; }).join(', ');
    const lg = { fr: 'Französisch', it: 'Italienisch', en: 'Englisch' }[AP.i18n?.get()];
    return [lg ? `Sprache der App: ${lg}. Antworte immer auf ${lg}, auch bei {{fragen}}. Tournamen und Ortsnamen bleiben, wie sie sind.` : '', `Heute: ${new Date().toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${AP.fmtTime(new Date())} Uhr. Nächste Tage: ${days}`,
      `Saison in der App: ${AP.settings.season === 'winter' ? 'Winter' : 'Sommer'}`, `Können: ${AP.dayplan.LEVEL.find((x) => x[0] === AP.dayplan.lvl())?.[1] || 'nicht angegeben, vorsichtig einstufen'} (schlag nichts vor, was klar darüber liegt, ausser es wird verlangt)`, o ? `Startort: ${o.name}` : 'Kein Startort gesetzt', `Plan in «Entdecken»: ${AP.trip.text(p)} (${p.iso})`,
      me ? `GPS-Standort bekannt: ${me[1].toFixed(2)}, ${me[0].toFixed(2)}` : '', `Billett: ${{ voll: 'ohne Abo', halb: 'Halbtax', ga: 'GA' }[AP.cost.abo()]}`, AP.settings.tempo !== 1 ? `Gehtempo: Faktor ${AP.settings.tempo} zur Normzeit` : '',
      t ? `Gerade offen, mit «diese Tour» ist sie gemeint: ${t.name} (${t.key})` : '', mt ? `Gewählte Tour unter «Profil»: ${mt.name} (${mt.key})${my.date ? ' am ' + my.date : ''}` : '', favs.length ? `Merkliste: ${favs.join('; ')}` : ''].filter(Boolean).join('\n');
  }

  const NOPLACE = /^(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Wochenende|Winter|Sommer|Herbst|Frühling|Morgen|Abend|Nachmittag|Vormittag|Mittag|Moment|Allgemeinen|Schnee|Regen|Nebel|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Kinder|Hund|ÖV|Auto|Zug|Bahn|Bus|Postauto|Nähe|Umgebung|Gegend|Region|Kanton|Raum|Gebiet|Bergen?|Alpen|Schweiz|Sonne|Sonnenschein|Wetter|Natur|See|Tal|Ferien|Woche|Tag|Tage|Tagen|Nacht|Stunden?|Minuten|Familie|Freunden|Anfang|Ende|Mitte|Anfänger|Einsteiger|Hause|Startort|Rundtour|Tour|Wanderung|Gipfel|Hütte|Nebelmeer|Hochwinter|Hochsommer|Kinderwagen|Höhe|Süden|Norden|Osten|Westen)$/i;
  function placeOf(q) {
    const m = q.match(/\b(?:in|im|bei|beim|am|um|ab|von|nach|rund um|nähe von|nahe|region|gegend|richtung)\s+(?:der |dem |den |die )?([A-ZÄÖÜ][\wäöüéèà'.-]*(?:[\s-](?:[A-ZÄÖÜ][\wäöüéèà'.-]*|am|an|der|im|ob|bei))*)/g) || [];
    for (const x of m) {
      // «in der Region Wallis», «in der Nähe von Luzern»: gemeint ist der Name dahinter
      const n = x.replace(/^\S+\s+(?:von |um )?(?:der |dem |den |die )?/, '').replace(/^(Region|Gegend|Umgebung|Nähe|Kanton|Raum|Gebiet)\s+/, '').replace(/\s+(am|an|der|im|ob|bei)$/i, '').trim();
      if (n && !NOPLACE.test(n.split(/\s/)[0]) && !(/^(im|am)\s/i.test(x) && n === 'Wald')) return n;
    }
    return null;
  }
  function dayOf(q) {
    const d = new Date(); const iso = (x) => AP.isoDate(x);
    if (/übermorgen/i.test(q)) { d.setDate(d.getDate() + 2); return iso(d); }
    if (/\bmorgen\b/i.test(q) && !/\bam morgen\b/i.test(q)) { d.setDate(d.getDate() + 1); return iso(d); }
    if (/\bheute\b/i.test(q)) return iso(d);
    const W = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
    let w = W.findIndex((x) => new RegExp('\\b' + x, 'i').test(q));
    if (w < 0 && /wochenende/i.test(q)) w = d.getDay() === 0 ? 0 : 6;
    if (w >= 0) { const add = (w - d.getDay() + 7) % 7; d.setDate(d.getDate() + add); return iso(d); }
    return null;
  }
  const wayTxt = (t) => { const s = String(t.fromTo || ''); return /^Von /.test(s) ? 'von ' + s.slice(4) : /→/.test(s) ? 'von ' + s.split(' · ').pop().replace(/\s*→\s*/, ' nach ') : s || 'Streckentour'; };
  const noLoop = (q) => /\b(ohne|keine?|nicht|statt)\s+(?:(?:eine?|einer|als|nur|unbedingt)\s+)*rund(tour|weg|wander)/i.test(q);
  const userText = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).filter((b) => b.type === 'text' && !/^<app_daten>/.test(b.text)).map((b) => b.text).join(''));

  // ---------- 3.59: Zeitlimit und Abbrechen für jede KI-Runde ----------
  // 30 s bis zum ersten Zeichen, 120 s für die ganze Runde. AI.stop() bricht die laufende Anfrage ab.
  AI.stop = () => { try { AI._ctl?.abort(); } catch {} };
  function guard() {
    const ctl = new AbortController(), outer = AI._ctl;
    const onAbort = () => ctl.abort();
    outer?.signal.addEventListener('abort', onAbort);
    let first = setTimeout(() => ctl.abort(), 30000);
    const total = setTimeout(() => ctl.abort(), 120000);
    return {
      signal: ctl.signal,
      got() { if (first) { clearTimeout(first); first = null; } },
      done() { clearTimeout(first); clearTimeout(total); outer?.signal.removeEventListener('abort', onAbort); },
      err() { return AI._ctl?.signal.aborted ? Object.assign(new Error('Abgebrochen.'), { user: true }) : new Error('Die KI antwortet gerade nicht (Zeitlimit). Bitte nochmals versuchen.'); }
    };
  }

  // Verlauf für die KI: beginnt immer mit einer echten Frage, frühere Denk-Blöcke und App-interne Felder bleiben weg
  // (Claude lehnt sonst die ganze Anfrage ab). Während einer Antwort bleiben Anfang und Kontext unverändert.
  function history_() {
    const start = AI._start ?? AI.msgs.length;
    return AI.msgs.slice(AI._from || 0).map((m, i) => {
      if (typeof m.content === 'string') return { role: m.role, content: m.content };
      const old = i + (AI._from || 0) < start;
      const c = (m.content || []).filter((b) => !(old && /thinking/.test(b.type)) && !(b.type === 'text' && !b.text)).map((b) => { const { name, raw, ...rest } = b; return b.type === 'tool_result' ? (old && String(rest.content).length > 1500 ? { ...rest, content: String(rest.content).slice(0, 1500) + ' … (gekürzt)' } : rest) : name === undefined ? rest : { ...rest, name }; });
      return { role: m.role, content: c };
    }).filter((m) => m.content.length);
  }
  const firstQuestion = (max) => { let i = Math.max(0, AI.msgs.length - max); while (i < AI.msgs.length && !(AI.msgs[i].role === 'user' && userText(AI.msgs[i]))) i++; return i; };

  // ---------- Claude (eigener Schlüssel) ----------
  let sdkP = null;
  const loadSdk = () => (sdkP ||= new Promise((res, rej) => { if (window.Anthropic) return res(window.Anthropic); const sc = document.createElement('script'); sc.src = window.__AP_SDK ? URL.createObjectURL(new Blob([window.__AP_SDK], { type: 'text/javascript' })) : 'vendor/anthropic.js'; sc.onload = () => res(window.Anthropic); sc.onerror = () => { sdkP = null; rej(new Error('Die KI konnte nicht geladen werden. Bitte Internet prüfen.')); }; document.head.appendChild(sc); }));
  async function turnClaude(onText) {
    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey: AI.key(), dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 120000 });
    const g = guard();
    try {
      const model = AI.model();
      const st = client.beta.messages.stream({
        model,
        max_tokens: 16000,
        ...AI.reqOpts(model),
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'Kontext aus der App: ' + (AI._ctxTxt || context()) }],
        messages: history_()
      }, { signal: g.signal });
      st.on('text', (t) => { g.got(); onText(t); });
      st.on('streamEvent', () => g.got());
      const msg = await st.finalMessage();
      return { stop: msg.stop_reason, content: msg.content };
    } catch (e) {
      if (g.signal.aborted) throw g.err();
      const status = e?.status;
      throw new Error(status === 401 ? 'Der Claude-Schlüssel ist ungültig. Unten bei «KI-Einstellungen» prüfen.' : status === 429 ? 'Gerade zu viele Anfragen. Bitte kurz warten.' : status === 400 && /credit|balance/i.test(e?.message || '') ? 'Auf dem Claude-Konto ist kein Guthaben mehr.' : 'Claude ist gerade nicht erreichbar. ' + (e?.message ? '(' + String(e.message).slice(0, 120) + ')' : ''));
    } finally { g.done(); }
  }

  // ---------- Eigener Server (/api/ai): eine Runde des Modells, als NDJSON gestreamt ----------
  async function turnServer(onText) {
    const g = guard();
    try { return await turnServer1(onText, g); }
    catch (e) { if (g.signal.aborted) throw g.err(); throw e; }
    finally { g.done(); }
  }
  async function turnServer1(onText, g) {
    let r;
    const hdrs = { 'content-type': 'application/json' };
    const tok = await AP.auth?.token?.().catch(() => '');
    if (tok) hdrs.authorization = 'Bearer ' + tok;
    try { r = await fetch(AI.url, { method: 'POST', signal: g.signal, headers: hdrs, body: JSON.stringify({ messages: history_(), context: AI._ctxTxt || context() }) }); }
    catch (e) { if (g.signal.aborted) throw e; AI.srv = null; AI._probe = null; throw new Error('Keine Verbindung zur KI. Bitte Internet prüfen.'); }
    g.got();
    if (!r.ok || !r.body) { const d = await r.json().catch(() => null); if (r.status === 503 || r.status === 404) AI.srv = false; throw new Error(r.status === 413 ? 'Unterhaltung zu lang. Bitte neu beginnen.' : d?.text || 'Die KI ist gerade nicht erreichbar.'); }
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '', res = null;
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.t === 'd') onText(o.v);
        else if (o.t === 'm') res = { stop: o.stop, content: o.content };
        else if (o.t === 'e') throw new Error(o.error || 'Die KI ist gerade nicht erreichbar.');
      }
    }
    if (!res) throw new Error('Die KI hat nicht geantwortet. Bitte nochmals versuchen.');
    return res;
  }

  // ---------- Google Gemini / Hydrogen (echte Live-KI mit kostenlosem Google AI Studio Key AIza…) ----------
  const GEMINI_TOOLS = () => [{
    functionDeclarations: TOOL_DEFS.filter((t) => t.input_schema).map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.input_schema
    }))
  }];
  function toGeminiContents() {
    const out = [];
    for (const m of AI.msgs.slice(firstQuestion(36))) {
      if (m.role === 'user') {
        if (typeof m.content === 'string') out.push({ role: 'user', parts: [{ text: m.content }] });
        else {
          const parts = [];
          for (const b of m.content) {
            if (b.type === 'text') parts.push({ text: b.text });
            else if (b.type === 'tool_result') {
              let resp = { result: b.content };
              try { resp = JSON.parse(b.content); } catch {}
              parts.push({ functionResponse: { name: b.name || 'tool', response: typeof resp === 'object' && resp ? resp : { result: resp } } });
            }
          }
          if (parts.length) out.push({ role: 'user', parts });
        }
      } else {
        const parts = [];
        for (const b of m.content || []) {
          if (b.type === 'text' && b.text) parts.push({ text: b.text });
          // Aufruf genau so zurückgeben, wie er kam (Gemini 3 prüft die mitgeschickte Signatur)
          else if (b.type === 'tool_use') parts.push(b.raw || { functionCall: { name: b.name, args: b.input || {} } });
        }
        if (parts.length) out.push({ role: 'model', parts });
      }
    }
    return out;
  }
  async function turnGemini(onText) {
    // 3.59: Schlüssel im Header statt in der Adresse (taucht so nicht in Protokollen auf)
    // 3.64: Gibt es das Modell für diesen Schlüssel nicht (404), das nächste nehmen statt aufgeben
    const order = [...new Set([AI._gm || AI.model(), 'gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'])];
    const g = guard();
    let res;
    try {
    for (const m of order) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
      method: 'POST',
      signal: g.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': AI.key() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_FREE + '\nKontext aus der App: ' + (AI._ctxTxt || context()) }] },
        contents: toGeminiContents(),
        tools: GEMINI_TOOLS(),
        generationConfig: { maxOutputTokens: 8192 }
      })
    });
    if (res.status === 404) continue;
    if (res.ok) AI._gm = m;
    break;
    }
    } catch (e) { g.done(); if (g.signal.aborted) throw g.err(); throw new Error('Keine Verbindung zur KI. Bitte Internet prüfen.'); }
    if (!res.ok) {
      g.done();
      const err = await res.json().catch(() => ({}));
      const why = String(err?.error?.message || '');
      throw new Error(res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(why)) ? 'Der Google-Schlüssel ist ungültig oder abgelaufen. Unten bei «KI-Schlüssel» prüfen.' : res.status === 429 ? 'Das Gratis-Kontingent deines Google-Schlüssels ist gerade aufgebraucht. Bitte später nochmals versuchen.' : `Die KI ist gerade nicht erreichbar (${res.status}).`);
    }
    let d;
    try { d = await res.json(); } catch (e) { if (g.signal.aborted) throw g.err(); throw e; } finally { g.done(); }
    const parts = d?.candidates?.[0]?.content?.parts || [];
    const content = [];
    let hasCalls = false;
    for (const p of parts) {
      if (p.text && !p.thought) { onText(p.text); content.push({ type: 'text', text: p.text }); }
      if (p.functionCall) {
        hasCalls = true;
        content.push({ type: 'tool_use', id: 'g_' + Math.random().toString(36).slice(2, 10), name: p.functionCall.name, input: p.functionCall.args || {}, raw: p });
      }
    }
    if (!content.length) throw new Error('Die KI hat keine Antwort geschickt. Bitte nochmals versuchen.');
    return { stop: hasCalls ? 'tool_use' : 'end_turn', content };
  }
  const turn = (onText) => (AI.mode() === 'gemini' ? turnGemini(onText) : AI.mode() === 'claude' ? turnClaude(onText) : turnServer(onText));

  AI.tools = TOOLS;
  AI.ask = async (q, ui) => {
    AI.busy = true;
    AI._ui = ui;
    AI._ctl = new AbortController();
    document.getElementById('aiStop')?.classList.remove('hidden');
    if (!AI.key() && AI.srv === null) await AI.probe();
    const start = AI.msgs.length;
    AI._ctxTxt = context(); AI._start = start; AI._from = 0;
    AI.msgs.push({ role: 'user', content: q });
    AI._from = firstQuestion(50);
    try {
      for (let step = 0; step < 10; step++) {
        let text = '';
        const bubble = ui.bot();
        ui.status(step ? 'Schreibe die Antwort …' : 'Denke nach …');
        const fin = await turn((d) => { if (!text) ui.status(''); text += d; ui.update(bubble, text); });
        AI.msgs.push({ role: 'assistant', content: fin.content });
        if (fin.stop === 'refusal') { ui.update(bubble, text || 'Dazu kann ich leider nicht helfen.'); break; }
        if (fin.stop === 'pause_turn') continue;
        const calls = fin.content.filter((b) => b.type === 'tool_use');
        if (!text) ui.remove(bubble);
        if (fin.stop !== 'tool_use' || !calls.length) break;
        ui.status(calls.map((c) => STATUS[c.name] || 'Arbeite…').join(' · '));
        const results = await Promise.all(calls.map(async (c) => {
          try {
            const fn = TOOLS[c.name];
            if (!fn || typeof c.input !== 'object') throw new Error('Unbekanntes Werkzeug');
            const out = await fn(c.input || {});
            return { type: 'tool_result', tool_use_id: c.id, name: c.name, content: JSON.stringify(out).slice(0, 12000) };
          } catch (e) { return { type: 'tool_result', tool_use_id: c.id, name: c.name, is_error: true, content: String(e.message || e) }; }
        }));
        AI.msgs.push({ role: 'user', content: results });
      }
    } catch (e) {
      // Bereits beantwortete Teile behalten, nur den unfertigen Rest entfernen
      const ok = (m) => m.role === 'assistant' && !(m.content || []).some((b) => b.type === 'tool_use');
      let cut = start;
      for (let k = AI.msgs.length - 1; k > start; k--) if (ok(AI.msgs[k])) { cut = k + 1; break; }
      AI.msgs.length = cut;
      throw e;
    } finally {
      const postNav = AI._postNav; AI._postNav = null;
      AI.busy = false; AI.ctx.day = null; AI._ctxTxt = null; AI._start = null; AI._from = 0;
      document.getElementById('aiStop')?.classList.add('hidden');
      ui.status('');
      AP.store.set(KEY, AI.msgs.slice(-40));
      AI.chatId ||= 'c' + Date.now().toString(36); AP.store.set('aiChatId', AI.chatId); try { AI.archive(); } catch {}
      if (postNav) setTimeout(() => { try { postNav(); } catch (e) { console.warn('KI-Navigation', e); } }, 450);
    }
  };
  // ---------- Routen-Wünsche im Text erkennen (für die Berg-KI ohne Schlüssel) ----------
  const FILL = /\s+(?:wandern|laufen|gehen|spazieren|planen|machen|zeigen|bitte|morgen|heute|übermorgen|am\s+\w+|mit\s+.+|ohne\s+.+|und\s+zurück|zu\s+fuss|als\s+.+)$/i;
  const cleanNm = (x) => { let s = String(x || '').replace(/[?!.]+$/, '').trim(); for (let k = 0; k < 4; k++) s = s.replace(FILL, '').trim(); return s.replace(/^(?:der|die|das|den|dem)\s+/i, '').trim(); };
  const hereRx = /^(hier|mir|meinem standort|meinem ort|zuhause|daheim)$/i;
  const viaSplit = (x) => String(x).split(/\s*(?:,|\bund\b|\büber\b|\bvia\b)\s*/i).map(cleanNm).filter((v) => v && !/^\d|nebel|baumgrenze|schneegrenze|meer\b/i.test(v) && !NOPLACE.test(v));
  const GENHUT = /^(?:eine?n?\s+)?(?:hütte|beizli|restaurant|einkehr|berggasthaus)/i;
  // Hütte oder Berggasthaus nahe der Route: zuerst OpenStreetMap (Overpass), sonst Hütten-Liste der App
  async function hutNear(c) {
    if (!c?.length) return null;
    const smp = c.filter((_, k) => k % Math.max(1, Math.floor(c.length / 80)) === 0);
    const dTo = (ll) => { let d = 1e9; for (const p of smp) { const x = AP.dist(p, ll); if (x < d) d = x; } return d; };
    const ends = [c[0], c[c.length - 1]];
    const cand = [];
    const lo = c.map((p) => p[0]), la = c.map((p) => p[1]), pad = 0.012;
    const bb = [Math.min(...la) - pad, Math.min(...lo) - pad, Math.max(...la) + pad, Math.max(...lo) + pad].map((v) => v.toFixed(4)).join(',');
    const q = `[out:json][timeout:12];(node["tourism"~"alpine_hut|wilderness_hut"]["name"](${bb});node["amenity"="restaurant"]["name"~"Berg|Alp|Hütte|Gasthaus|Beizli|Stübli",i](${bb});node["tourism"~"hotel|guest_house"]["name"~"Berghaus|Berggasthaus|Berghotel",i](${bb}););out 80;`;
    const d = await AP.fetchJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q), { ttl: 7 * 864e5, timeout: 14000 }).catch(() => null);
    for (const e of d?.elements || []) if (e.lat && e.tags?.name) cand.push({ ll: [e.lon, e.lat], name: e.tags.name, hut: /hut/.test(e.tags.tourism || '') });
    for (const h of AP.data.poi?.huts || []) cand.push({ ll: [h[2], h[1]], name: h[0], hut: true });
    let best = null;
    for (const x of cand) {
      if (ends.some((e) => AP.dist(e, x.ll) < 600)) continue;
      const dd = dTo(x.ll), sc = dd - (x.hut ? 300 : 0);
      if (dd < 2000 && (!best || sc < best.sc)) best = { sc, x };
    }
    return best ? { ll: best.x.ll, name: best.x.name } : null;
  }
  // Zwischenziele in der richtigen Reihenfolge entlang der bisherigen Route einfügen
  async function insertVia(lr, add) {
    const pts = [];
    for (const a of add) pts.push(await resolvePt(a));
    const rr = AI.routes[lr.id], v = lr.via.slice();
    const head = v[0], tail = lr.roundtrip ? null : v[v.length - 1];
    let mids = v.slice(1, lr.roundtrip ? v.length : -1).concat(pts);
    if (rr?.c?.length) {
      const idx = (ll) => { let bi = 0, bd = 1e12; for (let i = 0; i < rr.c.length; i += 2) { const d = AP.dist(rr.c[i], ll); if (d < bd) { bd = d; bi = i; } } return bi; };
      mids = mids.map((m) => ({ m, i: idx(m.ll) })).sort((a, b) => a.i - b.i).map((x) => x.m);
    }
    return [head, ...mids, ...(tail ? [tail] : [])];
  }
  async function routeWish(text, ctx) {
    const t = text.replace(/\s+/g, ' ').trim();
    if (/verbindung|fahrplan|abfahrt|sbb|\bzug\b|\bbus\b/i.test(t) && !/wander|zu fuss|route|tour|laufen|weg\b/i.test(t)) return null;
    const here = () => { const o = AP.map.me?.ll ? { ll: AP.map.me.ll, name: 'deinem Standort' } : AP.home(); return o ? { ll: o.ll, name: o.name } : null; };
    const pt = (n) => (hereRx.test(n) ? here() : n);
    const back = /hin\s+und\s+zurück|gleichen\s+weg\s+zurück|und\s+zurück\b/i.test(t);
    // Änderungen an der zuletzt geplanten Route
    const lr = ctx.lastRoute;
    if (lr && /\b(diese|die|sie|route|tour)\b/i.test(t) || lr && /^(als\s+rundtour|hin\s+und\s+zurück|über\s+\S|ohne\s+\S|lieber\s+über|nur\s|kürzer|noch\s+kürzer|max|höchstens|halbe|etwa\s+\d|ca\.?\s*\d|\d+(?:[.,]\d+)?\s*(h|std|stunden?|km)\b)/i.test(t)) {
      if (/als\s+rundtour|rundtour\s+daraus|zurück\s+zum\s+start/i.test(t)) return { ...lr, roundtrip: true, back: false };
      // genau kürzen: «kürzer», «nur 3 h», «höchstens 10 km»
      const hm = t.match(/(?:nur|max\.?|maximal|höchstens|unter|etwa|ca\.?)\s*(\d+(?:[.,]\d+)?)\s*(h\b|std|stunden?|km)/i);
      const rr = AI.routes[lr.id];
      if (rr && (hm || /kürzer|weniger\s+weit|nicht\s+so\s+lang|halbe\s+strecke/i.test(t))) {
        const val = hm ? parseFloat(hm[1].replace(',', '.')) : 0;
        let f = hm ? (/km/i.test(hm[2]) ? val / rr.km : (val * 60) / rr.min) : /halbe/i.test(t) ? 0.5 : 0.7;
        if (f >= 0.97) return null;
        f = Math.max(0.15, f);
        const n = rr.c.length, out = rr.back || rr.loop ? Math.ceil(n / 2) : n;
        const fo = rr.back || rr.loop ? f : f; // bei hin und zurück / rund: Hälfte gehen, gleich zurück
        const cut = Math.max(2, Math.round((rr.back || rr.loop ? out * fo : n * fo)));
        const p = rr.c[Math.min(n - 1, cut)], e = rr.ele?.[Math.min(n - 1, cut)];
        const idx = (ll) => { let bi = 0, bd = 1e12; for (let i = 0; i < n; i += 2) { const d = AP.dist(rr.c[i], ll); if (d < bd) { bd = d; bi = i; } } return bi; };
        const mids = lr.via.slice(1, lr.roundtrip ? lr.via.length : -1).filter((m) => m.ll && idx(m.ll) < cut);
        const turn = { ll: p, name: Number.isFinite(e) ? `Umkehrpunkt ${AP.fmtNum(Math.round(e / 10) * 10)} m` : 'Umkehrpunkt' };
        const target = hm && !/km/i.test(hm[2]) ? val * 60 : null;
        return rr.back || rr.loop ? { via: [lr.via[0], ...mids, turn], back: true, roundtrip: false, target } : { via: [lr.via[0], ...mids, { ...turn, name: Number.isFinite(e) ? `Ziel ${AP.fmtNum(Math.round(e / 10) * 10)} m` : 'neues Ziel' }], back: false, roundtrip: false, target };
      }
      if (back) return { ...lr, back: true, roundtrip: false };
      const ov = t.match(/(?:über|via)\s+(.+?)(?:\s+(?:gehen|führen|laufen|planen))?[?.!]*$/i);
      if (ov && GENHUT.test(ov[1].trim())) {
        const hp = await hutNear(AI.routes[lr.id]?.c);
        if (hp) return { ...lr, via: await insertVia(lr, [hp]) };
        return null;
      }
      if (ov && viaSplit(ov[1]).length) return { ...lr, via: await insertVia(lr, viaSplit(ov[1])) };
      const om = t.match(/ohne\s+(.+?)[?.!]*$/i);
      if (om && lr.via.length > 2) { const n = cleanNm(om[1]).toLowerCase(); const v = lr.via.filter((x, k) => k === 0 || k === lr.via.length - 1 || !String(x?.name || x).toLowerCase().includes(n)); if (v.length < lr.via.length) return { ...lr, via: v }; }
    }
    // «von A (über B) nach C»
    let m = t.match(/\b(?:von|ab)\s+(.+?)\s+(?:(?:über|via)\s+(.+?)\s+)?(?:nach|zum|zur|bis\s+(?:zum|zur|nach)?|auf\s+(?:den|die|das))\s+(.+)$/i);
    if (m && /wander|route|tour|weg|laufen|zu fuss|gehen|plan|hike|spazier/i.test(t) || m && /^(von|ab)\s/i.test(t)) {
      let end = m[3], mid = m[2] ? viaSplit(m[2]) : [];
      const ue = end.match(/^(.+?)\s+(?:über|via)\s+(.+)$/i); if (ue) { end = ue[1]; mid = mid.concat(viaSplit(ue[2])); }
      const a = cleanNm(m[1]), b = cleanNm(end);
      if (a && b && a.length < 40 && b.length < 40) return { via: [pt(a), ...mid, pt(b)], back, roundtrip: false };
    }
    // «Rundtour ab A über/zum B»
    m = t.match(/rund(?:tour|weg|wanderung|gang)\s+(?:ab|von|in|bei|um)\s+(.+?)\s+(?:über|zum|zur|via|bis\s+zum|bis\s+zur|bis|mit)\s+(.+)$/i);
    if (m) { const a = cleanNm(m[1]); const v = viaSplit(m[2]).filter((x) => !/hütte$|^see$|^aussicht$/i.test(x) || x.length > 6); if (a && v.length) return { via: [pt(a), ...v], roundtrip: true, back: false }; }
    // «(Wanderung) auf den X / zum X (ab Y)»
    m = t.match(/(?:wanderung|wandern|route|tour|weg|hinauf|hoch|aufstieg|laufen|gehen)\s+(?:auf\s+(?:den|die|das)|zum|zur|nach|an\s+den|an\s+die)\s+(.+?)(?:\s+(?:ab|von)\s+(.+?))?[?.!]*$/i)
      || t.match(/^(?:auf\s+(?:den|die|das)|zum|zur)\s+(.+?)(?:\s+(?:ab|von)\s+(.+?))?(?:\s+(?:wandern|laufen|gehen))?[?.!]*$/i);
    if (m) {
      const goal = cleanNm(m[1]);
      if (!goal || goal.length > 40 || NOPLACE.test(goal.split(' ')[0])) return null;
      if (m[2]) return { via: [pt(cleanNm(m[2])), goal], back, roundtrip: false };
      // ohne Start: nächste Haltestelle in sinnvoller Distanz, auf dem gleichen Weg zurück
      const g = await resolvePt(goal).catch(() => null);
      if (!g) return null;
      const sts = await stationsAt(g.ll);
      const top = sts.find((x) => x.d < 700);
      const low = sts.find((x) => x.d > 1500 && x.d < 9000 && (x.icon === 'train' || x.icon === 'bus')) || sts.find((x) => x.d > 1500 && x.d < 9000 && !/cable|funi|chair/.test(AP.map.guessStop?.(x.name) || ''));
      // Gipfel mit Bahn oben: zu Fuss hinauf, mit der Bahn hinunter; sonst hin und zurück ab der nächsten Haltestelle
      if (low && top) return { via: [{ ll: low.ll, name: low.name }, g], back: false, roundtrip: false };
      if (low) return { via: [{ ll: low.ll, name: low.name }, g], back: true, roundtrip: false };
      if (sts[0] && sts[0].d > 700) return { via: [{ ll: sts[0].ll, name: sts[0].name }, g], back: true, roundtrip: false };
      const o = here();
      if (o && AP.dist(o.ll, g.ll) < 25000) return { via: [o, g], back: true, roundtrip: false };
      return null;
    }
    // «diese Tour über X» -> offene Tour mit Zwischenziel neu planen
    const at = AP.tour.cur?.t || ctx.activeTour;
    const ov = at && t.match(/(?:über|via)\s+(.+?)(?:\s+(?:gehen|führen|laufen|planen))?[?.!]*$/i);
    if (ov && /\b(diese|sie|tour|route)\b/i.test(t) && (GENHUT.test(ov[1].trim()) || viaSplit(ov[1]).length)) {
      let add = viaSplit(ov[1]);
      if (GENHUT.test(ov[1].trim())) { const hp = await hutNear(at.coords || await AP.tour.geometry?.(at).catch(() => null) || at.g); if (!hp) return null; add = [hp]; }
      const nm = add.map((x) => x.name || x).join(', ');
      const [fa, fb] = String(at.fromTo || '').split(/\s*(?:→|–)\s*/);
      at.from ||= at.ss?.name || fa; at.to ||= at.es?.name || fb;
      return at.loop ? { via: [{ ll: at.s, name: at.from || 'Start' }, ...add], roundtrip: true, name: `${at.name.split(/ – | - /)[0]} über ${nm}` } : { via: [{ ll: at.s, name: at.from || 'Start' }, ...add, { ll: at.e, name: at.to || 'Ziel' }], name: `${at.name} über ${nm}` };
    }
    return null;
  }
  const modeOf = (st) => { const ic = { train: 'Zug', bus: 'Bus', tram: 'Tram', ship: 'Schiff', cableway: 'Bergbahn' }[st?.icon]; if (ic) return ic; const k = AP.map.guessStop?.(st?.name || '') || 'bus'; return { cable: 'Bergbahn', funi: 'Standseilbahn', chair: 'Sesselbahn', train: 'Zug', boat: 'Schiff', bus: 'Bus' }[k] || 'ÖV'; };
  async function routeAnswer(r, wish, dayLbl, day) {
    const hrs = AP.fmtMin(r.min);
    const lvl = !r.T ? 'Die **Schwierigkeit kenne ich hier nicht**, der genaue Wegdienst antwortet gerade nicht. Schau den Weg vorher auf der Karte an.' : r.T >= 4 ? `**T${r.T}, alpin**: nur mit Erfahrung, Trittsicherheit und guter Ausrüstung.` : r.T === 3 ? '**T3, anspruchsvoller Bergweg**: trittsicher und schwindelfrei sein.' : r.T === 2 ? '**T2, Bergweg** (weiss-rot-weiss): gute Schuhe genügen.' : '**T1, Wanderweg** (gelb): auch für Familien.';
    const lines = [];
    const o = AP.home();
    let anr = '';
    if (r.ss && o?.name && AP.dist(o.ll, r.ss.ll) > 2000) {
      const cn = await Promise.race([AP.transit.originStop(o).then((f) => f && AP.transit.connections(f.id, r.ss.id || r.ss.name, { date: day, limit: 1 })).then((x) => x || []).catch(() => []), new Promise((res) => setTimeout(() => res([]), 5000))]);
      const c = cn[0];
      if (c) anr = ` (ab ${o.name} ${AP.fmtMin(c.min)}, ${c.transfers ? c.transfers + '× umsteigen' : 'direkt'}${c.prods?.length ? ': ' + c.prods.map((p) => p.label).join(' → ') : ''})`;
    }
    if (r.ss) lines.push(`- **Hin:** mit ${modeOf(r.ss)} bis **${r.ss.name}**${anr}${r.ss.d > 150 ? `, dann ${AP.fmtNum(r.ss.d)} m zu Fuss zum Start` : ''}.`);
    lines.push(`- **Wandern:** ${AP.fmtKm(r.km)}, ${hrs}, ${AP.fmtNum(r.up)} m ↑ / ${AP.fmtNum(r.dn)} m ↓${r.max ? `, höchster Punkt ${AP.fmtNum(r.max)} m` : ''}.${r.marked == null ? '' : ` ${r.marked}% auf markierten Wanderwegen${r.hard >= 25 ? `, ${r.hard}% Hartbelag` : ''}.`}`);
    if (r.loop || r.back) lines.push(`- **Zurück:** ${r.loop ? 'Rundtour, du kommst wieder am Start an' : 'auf dem gleichen Weg'}${r.ss ? ` und fährst ab **${r.ss.name}** heim` : ''}.`);
    else if (r.es) lines.push(`- **Zurück:** ab **${r.es.name}** mit ${modeOf(r.es)}${r.es.d > 150 ? ` (${AP.fmtNum(r.es.d)} m vom Ziel)` : ''}.`);
    const bahn = [r.ss, r.es].some((s) => s && /Bergbahn|Standseilbahn|Sesselbahn/.test(modeOf(s)));
    // Gleiches Urteil wie für jede andere Tour: Wetter, Tageslicht, Lawinen, Können
    const winter = AP.settings.season === 'winter', T = { key: 'ai-' + r.id, l: 'own', own: true, name: r.name, g: r.c, s: r.c[0], e: r.c[r.c.length - 1], km: r.km, up: r.up, dn: r.dn, min: r.min, max: r.max, loop: r.loop, back: r.back, tech: r.T ? 'T' + r.T : '', winter, kind: winter ? 'winterhike' : 'hike', ss: r.ss, es: r.es };
    const [j] = await Promise.race([judged([T], day), new Promise((ok) => setTimeout(() => ok([]), 8000))]).catch(() => []);
    const day_ = dayLbl[0].toUpperCase() + dayLbl.slice(1), note = AP.judge.note(T, AP.check.avaN(T, day));
    if (j) lines.unshift(`- **${day_}:** ${j.v.head}${j.v.why.length || j.why ? `, ${j.v.why.slice(0, 2).join(', ') || j.why}` : ''}.`);
    return `Deine Route auf den Wanderwegen${bahn ? ', mit Bergbahn' : ''}: **${r.name}**\n${lines.join('\n')}\n${lvl}${note ? `\n**Sicherheit:** ${note}` : ''}\n{{route:${r.id}}}\nTippe auf **Als Tour öffnen** für Höhenprofil, Wetter ${dayLbl} und Packliste.\n{{fragen:${[r.loop ? 'Hin und zurück' : 'Als Rundtour', 'Über eine Hütte', 'Wetter dort', 'Was mitnehmen?'].join('|')}}}`;
  }
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  // ---------- Intelligenter Berg-Berater (Gesprächs-Gedächtnis, Tagesplan, Ausrüstung, Schnee/Lawinen, ÖV, Hütten, 122 Orte & 5'640 Touren) ----------
  AI.ctx = {};
  const REG_PRESET = [
    { rx: /zentralschweiz|luzern|rigi|pilatus|stoos|engelberg|uri|schwyz|nidwalden|obwalden/i, name: 'Zentralschweiz', ll: [8.31, 47.05] },
    { rx: /berner oberland|interlaken|grindelwald|lauterbrunnen|thun|brienz|haslital|adelboden|kandersteg/i, name: 'Berner Oberland', ll: [7.96, 46.66] },
    { rx: /wallis|zermatt|saas|aletsch|brig|sitten|sion|verbier|crans|anniviers|matterhorn/i, name: 'Wallis', ll: [7.75, 46.15] },
    { rx: /graubünden|engadin|davos|st\.?\s*moritz|flims|laax|arosa|lenzerheide|bergell|scuol|chur/i, name: 'Graubünden', ll: [9.68, 46.72] },
    { rx: /ostschweiz|alpstein|säntis|appenzell|toggenburg|glarus|walensee|bodensee|st\.?\s*gallen/i, name: 'Ostschweiz', ll: [9.34, 47.25] },
    { rx: /tessin|ticino|lugano|locarno|ascona|verzasca|bellinzona|maggia|bavona/i, name: 'Tessin', ll: [8.80, 46.17] },
    { rx: /jura|neuenburg|biel|solothurn|basel|creux du van|doubs/i, name: 'Jura', ll: [7.10, 47.15] },
    { rx: /genfersee|waadt|vaud|montreux|lausanne|lavaux|gruyères|freiburg|genf/i, name: 'Genfersee & Westschweiz', ll: [6.88, 46.46] }
  ];
  // Region nur als ganzes Wort (sonst steckt «Uri» in «kurios»); genaue Orte wie Zermatt gehen vor der Region
  // Genauere Gebiete vor den grossen Regionen: «Engadin» meint nicht Arosa, «Uri» nicht die Rigi
  const SUB_REG = [
    { rx: /unterengadin|val müstair|münstertal/i, name: 'Unterengadin', ll: [10.27, 46.77] },
    { rx: /oberengadin|engadin/i, name: 'Engadin', ll: [9.88, 46.52] },
    { rx: /bergell|bregaglia/i, name: 'Bergell', ll: [9.60, 46.34] },
    { rx: /surselva/i, name: 'Surselva', ll: [9.05, 46.76] },
    { rx: /prättigau/i, name: 'Prättigau', ll: [9.75, 46.94] },
    { rx: /urnerland|uri/i, name: 'Uri', ll: [8.64, 46.80] },
    { rx: /nidwalden/i, name: 'Nidwalden', ll: [8.40, 46.92] },
    { rx: /obwalden/i, name: 'Obwalden', ll: [8.25, 46.86] },
    { rx: /schwyz/i, name: 'Schwyz', ll: [8.72, 47.04] },
    { rx: /entlebuch/i, name: 'Entlebuch', ll: [8.03, 46.93] },
    { rx: /emmental/i, name: 'Emmental', ll: [7.80, 46.95] },
    { rx: /haslital/i, name: 'Haslital', ll: [8.20, 46.72] },
    { rx: /simmental/i, name: 'Simmental', ll: [7.43, 46.56] },
    { rx: /saanenland/i, name: 'Saanenland', ll: [7.29, 46.47] },
    { rx: /goms/i, name: 'Goms', ll: [8.28, 46.48] },
    { rx: /lötschental/i, name: 'Lötschental', ll: [7.82, 46.42] },
    { rx: /saastal/i, name: 'Saastal', ll: [7.93, 46.13] },
    { rx: /val d.anniviers/i, name: 'Val d’Anniviers', ll: [7.60, 46.18] },
    { rx: /glarnerland|glarus/i, name: 'Glarnerland', ll: [9.06, 46.98] },
    { rx: /toggenburg/i, name: 'Toggenburg', ll: [9.27, 47.19] },
    { rx: /alpstein|appenzellerland/i, name: 'Alpstein', ll: [9.40, 47.28] },
    { rx: /verzasca(?:tal)?/i, name: 'Verzascatal', ll: [8.84, 46.24] },
    { rx: /maggiatal|vallemaggia/i, name: 'Maggiatal', ll: [8.62, 46.30] },
    { rx: /freiburgerland|gruyère/i, name: 'Freiburgerland', ll: [7.12, 46.58] }
  ];
  const regOf = (t) => { for (const r of [...SUB_REG, ...REG_PRESET]) { const m = t.match(new RegExp('(?:^|[^a-zäöüéè])(' + r.rx.source + ')(?![a-zäöüéè])', 'i')); if (m) return { ...r, word: m[1] }; } return null; };
  const REGNAME = /^(zentralschweiz|uri|schwyz|nidwalden|obwalden|berner\s+oberland|haslital|wallis|graubünden|engadin|bergell|ostschweiz|alpstein|toggenburg|glarus|tessin|ticino|jura|genfersee|waadt|vaud|lavaux|unterengadin|oberengadin|val müstair|münstertal|bregaglia|surselva|prättigau|urnerland|entlebuch|emmental|simmental|saanenland|goms|lötschental|saastal|val d.anniviers|glarnerland|appenzellerland|verzasca(?:tal)?|maggiatal|vallemaggia|freiburgerland|gruyère)$/i;
  const inReg = (n) => /^(Wallis|Tessin|Jura|Berner Oberland|(Unter)?[Ee]ngadin|Bergell|Prättigau|Entlebuch|Emmental|Haslital|Simmental|Saanenland|Goms|Lötschental|Saastal|Glarnerland|Toggenburg|Alpstein|Verzascatal|Maggiatal|Freiburgerland)$/.test(n) ? 'im ' + n : n === 'Surselva' ? 'in der Surselva' : /schweiz$/.test(n) && !/Genfer/.test(n) ? 'in der ' + n : /^Genfersee/.test(n) ? 'am Genfersee' : 'in ' + n;
  // Verbindung ab dem Startort (auch wenn er eine Adresse oder der Standort ist)
  const homeConn = async (to, o) => { const h = AP.home(); if (!h) return []; const f = await AP.transit.originStop(h).catch(() => null); return f || h.name ? AP.transit.connections(f?.id || h.name, to, o).catch(() => []) : []; };
  // Ohne Tag in der Frage: der in Entdecken gewählte Tag, am Abend morgen
  const defaultDay = () => {
    const now = new Date(), today = AP.isoDate(now), sel = AP.store.get('discover', {})?.dayIso;
    if (sel && sel > today) return sel;
    if (now.getHours() < 16) return today;
    now.setDate(now.getDate() + 1); return AP.isoDate(now);
  };
  const dayName = (iso) => { const x = AP.fmtDay(new Date(iso + 'T12:00')); return x === 'Heute' ? 'heute' : x === 'Morgen' ? 'morgen' : x; };
  const activeFilters = (c) => [c.maxMin && `höchstens ${AP.fmtMin(c.maxMin)}`, c.minMin && `mindestens ${AP.fmtMin(c.minMin)}`, c.maxKm && `bis ${Math.round(c.maxKm)} km`, c.minKm && `ab ${Math.round(c.minKm)} km`, c.maxUp && `höchstens ${AP.fmtNum(c.maxUp)} m Aufstieg`, c.minTop && `höher als ${AP.fmtNum(c.minTop)} m`, c.loop && 'nur Rundtouren', c.kids && 'mit Kindern', c.level === 'easy' && !c.kids && 'leicht', c.noExpose && 'nicht ausgesetzt', c.oevOnly && 'mit ÖV', c.transport && { boat: 'mit Schiff', cable: 'mit Bergbahn', train: 'mit Bahn', bus: 'mit Bus' }[c.transport], c.sacNum && `SAC T${c.sacNum}`, c.minSac && `ab T${c.minSac}`, c.aboveFog && 'über dem Nebel', { snowshoe: 'Schneeschuh', skitour: 'Skitour', winterhike: 'Winterwandern' }[c.kind], c.maxDistKm && `im Umkreis von ${c.maxDistKm} km`].filter(Boolean);
  // Passt an diesem Tag nichts: ehrlich sagen, woran es liegt, und den besseren Tag nennen
  const noneTxt = (jd, day, dayLbl, ctx) => {
    const why = [...new Set(jd.flatMap((x) => x.v.why.slice(0, 1)))].slice(0, 2).join(', '), b = jd.map((x) => AP.check.better(x.t, day)).filter(Boolean).sort((x, y) => AP.judge.group(x.v) - AP.judge.group(y.v) || x.i - y.i)[0];
    return `**${dayLbl[0].toUpperCase() + dayLbl.slice(1)}** passt${ctx.region ? ' rund um **' + ctx.region + '**' : ''} keine Tour wirklich${why ? `: ${why}` : ''}. Ich empfehle dir darum keine.${b ? `\n**${b.txt}** sieht es besser aus${b.why ? ` (${b.why})` : ''}.` : ''}\n{{fragen:${b ? `Touren ${b.txt.toLowerCase()}|` : ''}Wo ist heute das schönste Wetter?|Andere Region}}`;
  };
  const whyTour = (t, ctx) => {
    const pts = [];
    if (t.sacScale) pts.push(t.sacScale);
    if (t.l === 'kl') pts.push('beliebter Klassiker');
    if (t.loop) pts.push('Rundtour');
    if (AP.discover?.trHas?.(t, 'boat')) pts.push('mit Schiff kombinierbar');
    else if (AP.discover?.trHas?.(t, 'cable')) pts.push('mit Bergbahn');
    if ((t.max || 0) >= 2100) pts.push(`bis auf ${AP.fmtNum(t.max)} m`);
    if (t.ss?.name) pts.push(`Start bei ${t.ss.name.replace(/,(\S)/g, ', $1')}`);
    return pts.length ? pts.slice(0, 3).join(', ').replace(/^./, (c) => c.toUpperCase()) + '.' : '';
  };
  const hello = (more = '') => `${new Date().getHours() < 10 ? 'Guten Morgen' : new Date().getHours() < 18 ? 'Hoi' : 'Guten Abend'}! Ich suche dir eine Tour, die am gewählten Tag passt. Dafür schaue ich Wetter, Schnee, Lawinenstufe und Fahrplan an.\n${more || 'Sag mir, **wo** und **wie lange** du unterwegs sein möchtest.'}\n{{fragen:Wo ist heute das schönste Wetter?|Gemütliche Rundtour (2–3 h)|Tagesplan fürs Wochenende|Hütten in der Nähe}}`;
  /* Ortsnamen, in denen ein Stichwort steckt: «Winterthur» heisst nicht Winter, «in Baden» nicht baden gehen, «bei Zug» nicht die Bahn.
     townOf findet einen solchen Namen, für die Stichwörter wird er dann ausgeblendet. */
  const TRICKY = /^(Winterthur|Winterberg|Baden|Zug|Zugerberg|Hund[a-zäöü]+|Regens[a-zäöü]+|Weggis|Wegenstetten|Kandersteg|Morgenberghorn|Schnee[a-zäöü]+|Sonnen[a-zäöü]+|Kurz[a-zäöü]+|Fla+ch[a-zäöü]*|Nebel[a-zäöü]+|Strengelbach|Buss[a-zäöü]+|Buseno|Buswil|Steil[a-zäöü]+|Knie[a-zäöü]*|Rodels)$/;
  const LEAD = /\b(?:in|bei|beim|um|ab|von|nach|für|richtung|wetter|touren?|rundtour(?:en)?|wanderung(?:en)?|skitour(?:en)?|schneeschuhtour(?:en)?)/i;
  const isPlace = (n, pt) => !!pt?.ll && (pt.name || '').toLowerCase().split(/[\s,(]+/).join(' ').startsWith(n.toLowerCase()) && (pt.name.length === n.length || !/[a-zäöü]/i.test(pt.name[n.length]));
  const townOf = async (q) => {
    const w = q.split(/\s+/).map((x) => x.replace(/^[«"(]+|[»"),.?!:;]+$/g, ''));
    for (let i = 0; i < w.length; i++) {
      const n = w[i]; if (!TRICKY.test(n)) continue;
      const lead = w.length === 1 || new RegExp(LEAD.source + '$', 'i').test(w[i - 1] || '');
      if (/^(Baden|Zug)$/.test(n)) { if (lead) return n; continue; }
      if (/^(Winterthur|Kandersteg|Weggis)$/.test(n) || isPlace(n, await resolvePt(n).catch(() => null))) return n;
    }
    return null;
  };
  AI.local = async (q = '') => {
    await AP.data.ready;
    const raw = String(q || '').trim(), town = await townOf(raw), text = !town ? raw : raw.length === town.length || !LEAD.test(raw) ? raw.split(town).join('§') : raw.replace(new RegExp(`(${LEAD.source}\\s+)${town}`, 'gi'), '$1§');
    const ctx = AI.ctx;
    if (/^(neu|reset|von vorn|neustart)\b|filter\s+(zurück|weg|lösch|aus)|ohne\s+filter|zurücksetzen/i.test(text)) {
      Object.keys(ctx).forEach((k) => delete ctx[k]);
      if (text.length < 30) return `Alles zurückgesetzt. Sag mir einfach, **wo** und **wie lange** du unterwegs sein möchtest.\n{{fragen:Wo ist heute das schönste Wetter?|Gemütliche Rundtour (2–3 h)|Tagesplan fürs Wochenende}}`;
    }
    if (ctx.day && ctx.day < AP.isoDate(new Date())) delete ctx.day;
    const lastIntent = ctx.intent; delete ctx.intent;

    // 1. Gesprächs-Gedächtnis laufend aus der Nachricht aktualisieren & Änderungen merken, um natürlich darauf zu antworten
    const changes = [], hadTours = !!ctx.lastTours?.length;
    if (/winter|schnee|schneeschuh|\bski|rodel/i.test(text) && ctx.season !== 'winter') { ctx.season = 'winter'; delete ctx.kind; changes.push('auf Winter umgestellt'); }
    else if (/sommer|baden|badesee/i.test(text) && ctx.season !== 'summer') { ctx.season = 'summer'; delete ctx.kind; changes.push('auf Sommer umgestellt'); }
    const season = ctx.season || AP.settings.season;
    const winter = season === 'winter';

    const reg0 = regOf(raw);
    const nearTxt = town || placeOf(raw) || (reg0 && !REGNAME.test(reg0.word) ? reg0.word : null);
    const spot = nearTxt && !REGNAME.test(nearTxt) ? await resolvePt(nearTxt).catch(() => null) : null;
    const regHit = spot ? null : reg0;
    if (regHit || spot) { delete ctx.all; delete ctx.activeTour; }
    if (regHit) {
      if (ctx.region && ctx.region !== regHit.name) changes.push(`Region auf **${regHit.name}** gewechselt`);
      ctx.region = regHit.name; ctx.ll = regHit.ll; delete ctx.named;
    } else if (nearTxt) {
      const found = spot;
      if (found) {
        if (ctx.region && ctx.region !== found.name) changes.push(`auf **${found.name}** gewechselt`);
        ctx.region = found.name; ctx.ll = found.ll; ctx.named = true;
      }
    }
    if (/andere region|ganze schweiz|überall/i.test(text)) { delete ctx.region; delete ctx.ll; delete ctx.maxDistKm; delete ctx.named; ctx.all = true; changes.push('Suche auf die ganze Schweiz geöffnet'); }
    else if (!ctx.ll && !ctx.all && AP.home()?.ll) { ctx.region = AP.home().name; ctx.ll = AP.home().ll; }

    const parsedDay = dayOf(text);
    if (parsedDay && parsedDay !== ctx.day) { ctx.day = parsedDay; changes.push(`auf **${dayName(parsedDay)}** umgestellt`); }
    const day = ctx.day || defaultDay();
    const dayLbl = dayName(day), isToday = day === AP.isoDate(new Date());

    const mm = text.match(/(\d+(?:[.,]\d+)?)\s*(?:h\b|std|stunden?)/i);
    if (mm) { const hrs = mm[1].replace(',', '.'); ctx.maxMin = Math.round(parseFloat(hrs) * 60) + 15; delete ctx.minMin; changes.push(`Gehzeit auf max. **${hrs} h** begrenzt`); }
    else if (/noch\s+kürzer|kürzer|kurz|gemütlich|leichter|leicht|einfach|spazier/i.test(text)) { ctx.maxMin = /noch\s+kürzer/.test(text) ? 105 : 150; ctx.level = 'easy'; delete ctx.minMin; changes.push('kürzer und gemütlicher'); }
    else if (/anfänger|einsteiger|ungeübt|noch\s+nie/i.test(text)) { ctx.level = 'easy'; delete ctx.minMin; changes.push('für den Anfang'); }
    else if (/länger|tagestour|sportlich|anspruchsvoll|knackig|gipfel|streng/i.test(text)) { delete ctx.maxMin; ctx.minMin = 180; ctx.level = 'hard'; changes.push('sportlicher / länger gewählt'); }
    // Streckenlänge in km verstehen ("ca. 10 km", "unter 8 km", "max 12 km", "mindestens 15 km")
    const kmM = text.match(/(?:unter|bis|max\.?|höchstens|ca\.?|etwa|rund|mind\.?|mindestens|über)?\s*(\d+(?:[.,]\d+)?)\s*km\b/i);
    if (kmM) {
      const val = parseFloat(kmM[1].replace(',', '.'));
      if (/mind|über|ab\b/i.test(kmM[0])) { ctx.minKm = val; delete ctx.maxKm; changes.push(`mindestens **${val} km**`); }
      else if (/ca\.?|etwa|rund/i.test(kmM[0])) { ctx.minKm = Math.max(3, val - 3); ctx.maxKm = val + 3; changes.push(`rund **${val} km**`); }
      else { ctx.maxKm = val + 1; delete ctx.minKm; changes.push(`max. **${val} km**`); }
    }
    if (/wenig\w*\s+(höhenmeter|aufstieg|steil|abstieg)|flach|knie/i.test(text)) { ctx.maxUp = 400; delete ctx.minTop; changes.push('weniger Höhenmeter (max. 400 m ↑)'); }
    else if (/viel\w*\s+höhenmeter|steil|training/i.test(text)) { delete ctx.maxUp; changes.push('mehr Höhenmeter erlaubt'); }
    // "näher" / "näher bei mir" / "weniger weit weg"
    if (/\bnäher\b|weniger\s+weit|direkt\s+in\s+der\s+nähe|ganz\s+in\s+der\s+nähe/i.test(text)) {
      const baseLl = AP.home()?.ll || AP.map.me?.ll || ctx.ll;
      if (baseLl) { ctx.ll = baseLl; ctx.region = AP.home()?.name || ctx.region || 'deinem Standort'; }
      ctx.maxDistKm = ctx.maxDistKm ? Math.max(10, Math.round(ctx.maxDistKm * 0.6)) : 22;
      ctx.sortNear = true;
      changes.push(`näher bei dir (max. **${ctx.maxDistKm} km**)`);
    }
    // "höher" / "noch höher" / "über 2000 m"
    const eleM = text.match(/(?:über|ab|mind\.?|mindestens)\s*(\d{3,4})\s*m\b/i);
    if (eleM) {
      ctx.minTop = Math.min(3400, Math.max(800, +eleM[1]));
      changes.push(`höher hinauf (ab **${AP.fmtNum(ctx.minTop)} m**)`);
    } else if (/\bhöher\b|noch\s+höher|höher\s+hinauf|mehr\s+aussicht/i.test(text)) {
      const curTop = Math.max(...(ctx.lastTours || []).map((t) => t.max || 0), 1300);
      ctx.minTop = Math.min(2800, Math.max(1650, Math.round((curTop + 350) / 100) * 100));
      changes.push(`höher hinauf (ab **${AP.fmtNum(ctx.minTop)} m**)`);
    }
    if (/höhenangst|nicht\s+ausgesetzt|sicherer?\s+weg|schwindel/i.test(text)) { ctx.noExpose = true; ctx.level = 'easy'; changes.push('keine ausgesetzten Stellen (max. T1/T2)'); }
    if (/familie|kinder|kinderwagen/i.test(text)) { ctx.kids = true; ctx.level = 'easy'; ctx.maxUp = 400; changes.push('mit Kindern'); }
    if (/hund/i.test(text)) { ctx.dog = true; changes.push('mit Hund, ohne schwierige Stellen'); }
    if (/mit\s+hütte|beizli|einkehr|restaurant/i.test(text)) { ctx.wantHut = true; changes.push('mit Hütte / Einkehr unterwegs'); }
    if (/über\s+(dem\s+|der\s+)?nebel/i.test(text)) { ctx.aboveFog = true; changes.push('oberhalb der Nebelgrenze'); }
    if (/\b(schiff\w*|dampfer|boot\w*)\b/i.test(text)) { ctx.transport = 'boat'; ctx.oevOnly = true; changes.push('mit Schiff kombinierbar'); }
    else if (/\b(bergbahn\w*|seilbahn\w*|gondel\w*|sesselbahn\w*|standseilbahn\w*)\b/i.test(text)) { ctx.transport = 'cable'; changes.push('mit Bergbahn / Seilbahn'); }
    else if (/\b(postauto)\b|mit\s+(dem\s+)?bus\b/i.test(text)) { ctx.transport = 'bus'; ctx.oevOnly = true; changes.push('mit Bus / PostAuto'); }
    else if (/mit\s+(dem\s+|der\s+)?(zug|bahn)\b|per\s+(zug|bahn)\b/i.test(text)) { ctx.transport = 'train'; ctx.oevOnly = true; changes.push('mit Bahn erreichbar'); }
    if (/mit\s+(dem\s+)?öv|nur\s+öv|ohne\s+auto|guter?\s+öv|per\s+zug|mit\s+(dem\s+)?zug|mit\s+(dem\s+)?bus/i.test(text)) { ctx.oevOnly = true; changes.push('mit gutem ÖV-Anschluss'); }
    if (/mit\s+(dem\s+)?auto/i.test(text)) { ctx.oevOnly = false; delete ctx.transport; changes.push('auch gut mit dem Auto erreichbar'); }
    const sacM = text.match(/\bW?T([1-6])\b/i);
    if (sacM) { ctx.sacNum = +sacM[1]; delete ctx.minSac; changes.push(`Schwierigkeit **${winter ? 'WT' : 'T'}${ctx.sacNum}**`); }
    else if (/\b(alpin\w*|hochtour\w*|kraxel\w*)\b/i.test(text)) { ctx.minSac = 4; delete ctx.sacNum; ctx.level = 'hard'; changes.push('alpin (ab T4)'); }
    if (!noLoop(text) && /rundtour|rundweg|rundwanderung/i.test(text) && !/egal ob rund/i.test(text)) { ctx.loop = true; changes.push('nur Rundtouren'); }
    else if (noLoop(text) || /a nach b|egal ob rund/i.test(text)) { ctx.loop = false; changes.push('auch Streckentouren (A → B)'); }
    if (/schneeschuh/i.test(text)) { ctx.kind = 'snowshoe'; changes.push('Schneeschuhtouren'); }
    else if (/skitour/i.test(text)) { ctx.kind = 'skitour'; changes.push('Skitouren'); }
    else if (/winterwander/i.test(text)) { ctx.kind = 'winterhike'; changes.push('Winterwanderwege'); }
    else if (/wander/i.test(text)) ctx.kind = winter ? 'winterhike' : 'hike'; // «Tour» allein kann auch mit Schneeschuhen sein
    if (/andere\s+vorschläge|noch\s+mehr|weitere/i.test(text)) changes.push('frische Alternativen herausgesucht');

    // Kurze Anschlussfrage («Und am Samstag?») zur letzten Wetter- oder Fahrplan-Frage
    const shortNext = /^und\b.{0,36}$/i.test(text) && !/tour|wander|route|zug|bus|öv|hütte|schnee|lawin|zurück/i.test(text) && (parsedDay || nearTxt || regHit) || /^(heute|morgen|übermorgen|(am\s+)?(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|wochenende))[?!.\s]*$/i.test(text);

    // Wenn «Lawine» oder «LVS» erwähnt wird: Lawinenkarte automatisch auf der Karte einblenden
    let avaLayerNote = '';
    if (/\b(lawine\w*|lvs)\b/i.test(raw) && !/\b(aus|weg|ausschalten|ausblenden)\b/i.test(raw)) {
      await AI.act({ layer: 'avalanche' }).catch(() => {});
      avaLayerNote = '\nIch habe dir die **Lawinenkarte** direkt auf der Karte geöffnet.';
    }

    // 0. App direkt steuern («zeig mir das Regenradar», «Wolken über dem Wallis», «3D an», «öffne die Tour …», «wo ist der Säntis?»)
    const act = actWish(raw);
    if (act) {
      if (act.season) { ctx.season = act.season; delete ctx.kind; }
      try {
        const r = await AI.act(act);
        const did = r.erledigt.join(', ');
        return `${pick(['Erledigt', 'Gemacht', 'Alles klar'])}: **${did}**.${act.off ? '' : act.layer === 'radar' ? ' Unten kannst du die Zeit vor- und zurückschieben.' : act.layer === 'clouds' || act.layer === 'fog' ? ' Mit dem Regler siehst du die nächsten Stunden.' : ''}\n{{fragen:Wo ist heute das schönste Wetter?|${act.layer && act.layer !== 'none' && !act.off ? 'Ebenen wieder aus' : 'Regenradar zeigen'}|Touren in der Nähe}}`;
      } catch (err) { return `Das konnte ich nicht einstellen: ${AP.esc(err.message || '')}\n{{fragen:Regenradar zeigen|Wolken zeigen|3D an}}`; }
    }

    // 1a. Eigene Route nach Wunsch genau auf den Wanderwegen planen
    //     «von A über B nach C», «Rundtour ab A über B», «auf den X ab Y», «diese Tour über X», «als Rundtour / hin und zurück»
    const wish = await routeWish(raw, ctx).catch(() => null);
    if (wish) {
      try {
        let r = await AI.planRoute(wish);
        // gewünschte Gehzeit genau treffen (Aufstieg zählt mehr als Strecke): bis zu 2x nachschärfen
        for (let k = 0; k < 2 && wish.target && Math.abs(r.min - wish.target) > wish.target * 0.08; k++) {
          const n = r.c.length, out = r.back ? Math.ceil(n / 2) : n, cut = Math.max(2, Math.min(out - 1, Math.round(out * Math.min(1, wish.target / r.min))));
          if (r.min < wish.target) break;
          const e = r.ele?.[cut];
          wish.via = [...wish.via.slice(0, -1), { ll: r.c[cut], name: (r.back ? 'Umkehrpunkt' : 'Ziel') + (Number.isFinite(e) ? ` ${AP.fmtNum(Math.round(e / 10) * 10)} m` : '') }];
          r = await AI.planRoute(wish);
        }
        ctx.lastRoute = { ...wish, name: undefined, target: undefined, via: r.vpts, id: r.id };
        const hi = r.ele ? r.c[r.ele.indexOf(Math.max(...r.ele.filter(Number.isFinite)))] : r.c[Math.floor(r.c.length / 2)];
        if (hi) { ctx.ll = hi; ctx.region = r.via[r.via.length - 1] || ctx.region; }
        delete ctx.activeTour; delete ctx.lastTours; ctx.refEle = r.max;
        AI.showRoute(r, false);
        return await routeAnswer(r, wish, dayLbl, day);
      } catch (err) {
        return `Diese Route konnte ich nicht planen: ${AP.esc(err.message || 'kein Weg gefunden')}.\nVersuch es mit bekannten Orten, Gipfeln, Hütten oder Haltestellen, z. B. *von Wengen über Männlichen nach Grindelwald*.\n{{fragen:Rundtour ab Kandersteg über Oeschinensee|Von Engelberg nach Trübsee|Touren in der Nähe}}`;
      }
    }

    // 1b. Direkte Routen-Anpassung ("Mach diese Route kürzer / leichter / als Rundtour / mit Hütte / über Nebelgrenze")
    const refTour = ctx.activeTour || AP.tour.cur?.t || ctx.lastTours?.[0];
    const wantsAdapt = refTour && /mach\s+(diese|sie|die)\s*(route|tour)?|pass\s+(diese|sie|die)\s*(route|tour)?\s*an|ähnliche\s+(route|gegend|tour)|lieber\s+(kürzer|leichter|länger|flacher|als\s+rundtour|mit\s+hütte|über\s+dem\s+nebel)|alternative\s+(dazu|zu\s+dieser)|über\s+eine\s+hütte/i.test(text);
    if (wantsAdapt) {
      await AP.data.all.catch(() => {});
      const realTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
      const hutsAll = AP.data.poi?.huts || [];
      const nearHut = (t) => hutsAll.find((h) => AP.dist(t.s, [h[2], h[1]]) < 4000 || AP.dist(AP.discover.highPoint(t), [h[2], h[1]]) < 3000);
      const fogInfo = ctx.aboveFog ? await AP.fog?.at?.(Date.now()).catch(() => null) : null;
      const fogMin = fogInfo?.top ? fogInfo.top + 150 : 1500;
      // Gleiche Art wie die bisherige Tour: aus einer Winterwanderung wird nie eine Skitour
      const inKm = (km) => AP.data.tours.filter((t) => t.key !== refTour.key && t.winter === refTour.winter && t.kind === refTour.kind && realTour(t) && AP.dist(refTour.s, t.s) <= km * 1000);
      let pool = inKm(35);
      if (pool.length < 4) pool = inKm(65);
      const wantShorter = /kürzer/i.test(text);
      const wantLonger = /länger|sportlich/i.test(text);
      const wantEasier = /leichter|flacher|weniger\s+höhenmeter|knie|höhenangst/i.test(text);
      const wantLoop = !noLoop(text) && /rundtour|rundweg/i.test(text);
      const wantHut = /hütte|beizli|einkehr/i.test(text);
      const wantAboveFog = /nebel/i.test(text);
      if (wantShorter) { const m = pool.filter((t) => t.km < refTour.km * 0.85 || AP.data.time(t) < AP.data.time(refTour) * 0.85); if (m.length) pool = m; }
      if (wantLonger) { const m = pool.filter((t) => t.km > refTour.km * 1.1 || AP.data.time(t) > AP.data.time(refTour) * 1.1); if (m.length) pool = m; }
      if (wantEasier) { const m = pool.filter((t) => (t.up || 0) < Math.max(350, (refTour.up || 500) * 0.78) && AP.data.techLevel(t) <= Math.max(1, AP.data.techLevel(refTour))); if (m.length) pool = m; }
      if (wantLoop) { const m = pool.filter((t) => t.loop); if (m.length) pool = m; }
      if (wantHut) { const m = pool.filter((t) => !!nearHut(t)); if (m.length) pool = m; }
      if (wantAboveFog) { const m = pool.filter((t) => (t.max || 0) >= fogMin); if (m.length) pool = m; }
      pool.sort((a, b) => (AP.dist(refTour.s, a.s) - AP.dist(refTour.s, b.s)) / 1000 - ((b.l === 'kl') - (a.l === 'kl')) * 12);
      const jd = pool.length ? await judged(pool.slice(0, 16), day) : [], good = jd.filter((x) => x.v.l !== 'r').slice(0, 3), top = good.map((x) => x.t);
      if (jd.length && !top.length) return noneTxt(jd, day, dayLbl, ctx);
      if (top.length) {
        ctx.lastTours = top;
        ctx.activeTour = top[0];
        try { AP.map.showTours(top, { numbered: top }); AP.map.fit(top.flatMap((t) => [t.s, t.e])); } catch {}
        const goalTxt = [wantShorter && 'kürzer', wantLonger && 'länger', wantEasier && 'leichter', wantLoop && 'als Rundtour', wantHut && 'mit Hütte unterwegs', wantAboveFog && `über dem Nebel, ab ${AP.fmtNum(fogMin)} m`].filter(Boolean).join(', ') || 'ähnliche Tour';
        const cards = good.map(({ t, v, why }) => {
          const h = wantHut ? nearHut(t) : null;
          return `- **${t.name}**: ${AP.fmtKm(t.km)} statt ${AP.fmtKm(refTour.km)}, ${AP.fmtNum(t.up)} statt ${AP.fmtNum(refTour.up)} m hoch${h ? `, mit **${h[0]}** in der Nähe` : ''}. **${v.head}**${why ? `, ${why}` : ''}.\n{{tour:${t.key}}}`;
        }).join('\n');
        return `Statt **${refTour.name}** (**${goalTxt}**), in derselben Gegend und für **${dayLbl}** geprüft:\n${cards}\nSoll ich noch etwas ändern, zum Beispiel *noch kürzer* oder *als Rundtour*?\n{{fragen:Noch kürzer|Noch leichter|ÖV-Verbindung prüfen|Was soll ich mitnehmen?}}`;
      }
    }

    // 2. Offene Begrüssung / Unentschlossenheit / Stimmung -> warm, empathisch & persönlich auf den Nutzer eingehen
    if (/^(hallo|hoi|grüezi|salü|hey|hi|servus|guten\s+(morgen|tag|abend))\b[!.?]*$/i.test(text) || /weiss\s+(noch\s+)?nicht|hilf\s+mir|was\s+soll\s+ich\s+(machen|tun)|berate\s+mich|irgendwas\s+cooles|was\s+kann\s+man\s+machen|mir\s+ist\s+langweilig|habe\s+lust\s+auf/i.test(text)) {
      return hello(ctx.activeTour ? `Du schaust dir gerade **${ctx.activeTour.name}** an. Soll ich eine leichtere oder kürzere Tour in der Nähe suchen?` : '');
    }

    // 2a. Persönliche Nachfragen zu Fitness, Stimmung, Wolken, Kälte, Überfüllung, Baden
    if (/schaffe\s+ich\s+das|bin\s+anfänger|nicht\s+so\s+fit|bin\s+müde|wie\s+kalt|hat\s+es\s+(?:\w+\s+){0,2}wolken|bewölk|überfüllt|viel\s+los|geheimtipp|wenig\w*\s+leute|\bruhige/i.test(text)) {
      const refT = ctx.activeTour || AP.tour.cur?.t || ctx.lastTours?.[0];
      if (/hat\s+es\s+(?:\w+\s+){0,2}wolken|bewölk/i.test(text)) {
        const ll = refT ? (AP.discover?.highPoint ? AP.discover.highPoint(refT) : refT.s) : ctx.ll || [8.31, 47.05];
        const f = await AP.weather.forecast(ll, refT?.max || null).catch(() => null);
        const hrs = (f?.hours || []).filter((h) => h.day === day && h.hr >= 8 && h.hr <= 18);
        const ccs = hrs.map((h) => h.cc).filter(Number.isFinite);
        const avgC = ccs.length ? Math.round(ccs.reduce((a, c) => a + c, 0) / ccs.length) : null;
        if (avgC == null) return `Die Prognose für **${refT ? refT.name : ctx.region || 'dein Gebiet'}** ist gerade nicht abrufbar. Versuch es gleich nochmals.\n{{fragen:Hat es dort Wolken?|Wolken zeigen}}`;
        const d = f?.days?.find((x) => x.date === day);
        const sunH = d?.sun != null ? +(d.sun / 3600).toFixed(1) : null;
        return `Für **${refT ? refT.name : ctx.region || 'dein Gebiet'}** (${dayLbl}) liegt die Bewölkung tagsüber bei ca. **${avgC}%**${sunH != null ? ` mit rund **${sunH} h Sonne**` : ''}.\nUnter *Wetter* zeigt dir **Wolken** die ganze Schweiz, Stunde für Stunde.\n{{fragen:Wo ist heute am meisten Sonne?|Nebelgrenze prüfen|Passende Tour vorschlagen}}`;
      }
      if (/schaffe\s+ich|anfänger|nicht\s+so\s+fit|müde/i.test(text) && refT) {
        const need = AP.dayplan.need(refT), up = refT.up || 0;
        const g = AP.data.grade(refT), wild = refT.kind === 'skitour' || (refT.kind === 'snowshoe' && refT.sac), facts = `${AP.fmtMin(AP.data.time(refT))} Gehzeit, ${AP.fmtNum(up)} m hoch, ${g.word}`;
        const [x] = await judged([refT], day);
        const verdict = wild ? `**Nur mit Erfahrung.** ${refT.name} ist nicht markiert und nicht gesichert (${facts}). Ohne Lawinenwissen und Ausrüstung geh mit einer Bergführerin oder einem Bergführer.`
          : need === 1 ? `**Vom Weg her ja.** ${refT.name} ist auch ohne Bergerfahrung machbar (${facts}).`
          : need === 2 ? `**Wenn du geübt bist, ja.** ${refT.name}: ${facts}.${g.note ? ' ' + g.note : ''}`
          : `**Nur mit Erfahrung und Ausdauer.** ${refT.name}: ${facts}.${g.note ? ' ' + g.note : ''}`;
        return `${verdict}\n**${dayLbl[0].toUpperCase() + dayLbl.slice(1)}:** ${x.v.head}${x.why ? `, ${x.why}` : ''}.\n{{tour:${refT.key}}}\nSoll ich eine leichtere oder kürzere Tour in der Nähe suchen?\n{{fragen:Mach diese Route leichter|Mach diese Route kürzer|Was soll ich mitnehmen?}}`;
      }
      if (/überfüllt|viel\s+los|ruhig|geheimtipp|wenig\s+leute/i.test(text)) {
        await AP.data.all.catch(() => {});
        const realTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
        let quiet = AP.data.tours.filter((t) => winter === t.winter && realTour(t) && t.l !== 'kl' && t.kind !== 'skitour');
        if (ctx.ll) { const n = quiet.filter((t) => AP.dist(ctx.ll, t.s) <= 45000); if (n.length >= 3) quiet = n; }
        if (ctx.maxMin) { const m = quiet.filter((t) => AP.data.time(t) <= ctx.maxMin); if (m.length >= 3) quiet = m; }
        const tMax = ctx.level === 'hard' ? 3 : 2, ok = quiet.filter((t) => AP.data.techLevel(t) <= tMax); if (ok.length >= 3) quiet = ok;
        const known = (ctx.seen ||= new Set()), fresh = quiet.filter((t) => !known.has(t.key)); if (fresh.length >= 3) quiet = fresh;
        if (ctx.ll) quiet.sort((a, b) => AP.dist(ctx.ll, a.s) - AP.dist(ctx.ll, b.s));
        const jd = await judged(quiet.slice(0, 16), day), good = jd.filter((x) => x.v.l !== 'r').slice(0, 3), top = good.map((x) => x.t);
        if (!top.length) return noneTxt(jd, day, dayLbl, ctx);
        top.forEach((t) => known.add(t.key)); delete ctx.lastRoute;
        ctx.lastTours = top;
        return `${top.length === 1 ? 'Diese Tour gehört' : `Diese ${top.length} gehören`} **nicht zu den bekannten Klassikern**, dort ist meist weniger los (Besucherzahlen habe ich keine):\n${good.map((x) => `- **${x.t.name}:** ${x.v.head}${x.why ? `, ${x.why}` : ''}.\n{{tour:${x.t.key}}}`).join('\n')}\nTipp: Früh am Morgen und unter der Woche ist es auch auf beliebten Wegen ruhiger.\n{{fragen:Erzähl mehr zu Nr. 1|Noch ruhiger / kürzer|ÖV-Verbindung prüfen}}`;
      }
    }

    // 2b. Konkrete Orts-/Gipfel-/See-Frage ("Erzähl mir von ...", "Was kann man in/am ... machen?", "Wie ist es am ...") -> Live Wikipedia + Wetter + Fotos + Touren!
    const askPlaceInfo = /(?:erzähl|infos?|was\s+kann\s+man|wie\s+ist\s+es|lohnt\s+sich|tipps?\s+(?:für|in|am|rund\s+um)|kenn?st\s+du)\b/i.test(text) && (nearTxt || regHit);
    if (askPlaceInfo && ctx.ll && ctx.region) {
      await AP.data.all.catch(() => {});
      const [wp, f] = await Promise.all([
        AP.fetchJSON(`https://${AP.i18n.get()}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ctx.region.replace(/ /g, '_'))}`, { ttl: 864e5, timeout: 4000 }).catch(() => null),
        AP.weather.forecast(ctx.ll, null).catch(() => null)
      ]);
      const d = f?.days?.find((x) => x.date === day);
      const realTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
      const nearTours = AP.data.tours
        .filter((t) => winter === t.winter && realTour(t) && AP.dist(ctx.ll, t.s) <= 25000)
        .sort((a, b) => AP.dist(ctx.ll, a.s) - AP.dist(ctx.ll, b.s) - ((b.l === 'kl') - (a.l === 'kl')) * 8000)
        .slice(0, 10);
      const okNear = nearTours.length ? (await judged(nearTours, day)).filter((x) => x.v.l !== 'r').slice(0, 2) : [];
      nearTours.splice(0, nearTours.length, ...okNear.map((x) => x.t));
      if (nearTours.length) ctx.lastTours = nearTours;
      const wpTxt = wp?.extract ? wp.extract.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ') : '';
      const wxLine = d ? `\n- **Wetter (${dayLbl}):** ${AP.wxText(d.code)}, **${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°**${(d.pp || 0) >= 30 ? `, Regenrisiko ${Math.round(d.pp)}%` : ', meist trocken'}.` : '';
      const tCards = okNear.map((x) => `- **${x.t.name}:** ${x.v.head}${x.why ? `, ${x.why}` : ''}.\n{{tour:${x.t.key}}}`).join('\n');
      return `**${ctx.region}**\n${wpTxt}${wxLine}\n{{fotos:${ctx.region}|${ctx.ll[1].toFixed(5)}|${ctx.ll[0].toFixed(5)}}}\n${tCards ? `**Touren in der Nähe, für ${dayLbl} geprüft:**\n` + tCards : `{{ort:${ctx.region}|${ctx.ll[1].toFixed(5)}|${ctx.ll[0].toFixed(5)}}}`}\nSoll ich dir eine Route dort anpassen (z. B. *kürzer*, *leichter*, *mit Hütte*) oder die ÖV-Anreise prüfen?\n{{fragen:ÖV nach ${ctx.region}|Hütten in der Nähe|Schnee & Nebel prüfen|Tagesplan in ${ctx.region}}}`;
    }

    // 2c. Einfache Wetter-Frage: «Wie wird das Wetter morgen in Zermatt?», «Wetter dort», «Und am Samstag?»
    if ((/wetter|temperatur|regnet|\bregen\b|gewitter|\bwind|\bsturm|stürmisch|böen|sonnig|wie\s+(kalt|warm)/i.test(text) && !/schönst|beste\w*\s+wetter|wo\s+(ist|scheint|hat|gibt|bleibt)|bei\s+regen|regenwetter|schlechtwetter|tour|wander|route|ausflug|radar/i.test(text)) || (lastIntent === 'wx' && shortNext)) {
      const rt = nearTxt || regHit ? null : ctx.activeTour || (/dort|diese|unterwegs/i.test(text) ? ctx.lastTours?.[0] : null);
      const wll = rt ? AP.discover.highPoint(rt) : ctx.ll;
      if (!wll) return `Für welchen Ort? Schreib zum Beispiel *Wetter in Davos am Samstag*.\n{{fragen:Wo ist heute das schönste Wetter?|Regenradar zeigen}}`;
      ctx.intent = 'wx';
      const wEle = rt?.max || (await AP.place.height(wll).catch(() => null));
      const f = await AP.weather.forecast(wll, wEle).catch(() => null);
      const d = f?.days?.find((x) => x.date === day), wName = rt ? rt.name : ctx.region || 'deinem Startort';
      if (!d) return `Die Prognose für **${wName}** (${dayLbl}) ist gerade nicht abrufbar${f ? ', sie reicht höchstens 16 Tage voraus' : ''}.\n{{fragen:Wetter morgen|Regenradar zeigen}}`;
      const nowHr = isToday ? new Date().getHours() : -1;
      const part = (lbl, a, b) => {
        const hs = f.hours.filter((h) => h.day === day && h.hr >= Math.max(a, nowHr) && h.hr <= b && Number.isFinite(h.temp));
        if (!hs.length) return '';
        // Regen gilt immer für die Stunde davor
        const mm = f.hours.filter((h) => h.day === day && h.hr > Math.max(a, nowHr) && h.hr <= b + 1).reduce((x, h) => x + (h.prec || 0), 0);
        const lo = Math.round(Math.min(...hs.map((h) => h.temp))), hi = Math.round(Math.max(...hs.map((h) => h.temp))), code = hs[Math.floor(hs.length / 2)].code;
        return `- **${lbl}:** ${AP.wxText(code)}, ${lo === hi ? lo + '°' : `${lo}° bis ${hi}°`}, ${mm >= 0.2 ? `${mm.toFixed(1)} mm Niederschlag` : 'trocken'}`;
      };
      const rows = [part('Vormittag', 7, 11), part('Nachmittag', 12, 17), part('Abend', 18, 21)].filter(Boolean);
      const extra = [d.gust >= 40 ? `Böen bis **${Math.round(d.gust)} km/h**${d.gust >= 70 ? ', auf Graten und Gipfeln gefährlich' : ''}` : '', d.sun != null ? `rund ${(d.sun / 3600).toFixed(1).replace('.0', '')} h Sonne` : '', d.sunset ? `Sonnenuntergang ${d.sunset.slice(11, 16)} Uhr` : ''].filter(Boolean).join(', ');
      return `Wetter **${dayLbl}** für **${wName}**${wEle ? ` (${AP.fmtNum(wEle)} m)` : ''}: **${AP.wxText(d.code)}, ${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°**.\n${rows.join('\n')}${extra ? `\n${extra[0].toUpperCase() + extra.slice(1)}.` : ''}\n${rt ? `{{tour:${rt.key}}}` : `{{ort:${wName}|${wll[1].toFixed(5)}|${wll[0].toFixed(5)}}}`}\n{{fragen:${[isToday ? 'Und morgen?' : 'Und heute?', 'Und am Samstag?', 'Wo ist das schönste Wetter?', 'Was soll ich mitnehmen?'].join('|')}}}`;
    }

    // 3. Eigene Route zeichnen
    if (/selbst\s+planen|eigene\s+route|route\s+zeichnen/i.test(text)) {
      return `Zeichne deine Route selber: Tippe rechts auf der Karte auf den **Stift**.\nDie Linie folgt den Wanderwegen. Du siehst Höhenprofil, Gehzeit, Schwierigkeit und Wetter.\n{{fragen:Tagesplan vorschlagen|Wo ist heute das schönste Wetter?|Rundtour bis 3 h}}`;
    }

    // 4a. Direkte Rückfragen zu Dauer, Distanz, Höhe, ÖV-Zeit der aktuellen Vorschläge ("wie lange?", "wie weit?", "wie hoch?", "wie lange mit öv?")
    const askMetrics = ctx.lastTours?.length && !changes.length && /wie\s+lang|wie\s+weit|wie\s+hoch|wie\s+viel\w*\s+(höhenmeter|aufstieg|km|zeit)|dauer|gehzeit|wo\s+startet/i.test(text);
    if (askMetrics) {
      const from = AP.home()?.name;
      const wantOevTime = /öv|zug|bus|anreise|fahrt/i.test(text);
      const rows = await Promise.all(ctx.lastTours.slice(0, 3).map(async (t, i) => {
        let oevTxt = '';
        if (from && t.ss?.name && (wantOevTime || ctx.oevOnly)) {
          const c = (await homeConn(t.ss.id || t.ss.name, { date: day, time: isToday ? undefined : '08:00', limit: 1 }))[0];
          if (c) oevTxt = ` · **ÖV ab ${from}: ${AP.fmtMin(c.min)}** (${c.transfers ? c.transfers + '× umst.' : 'direkt'})`;
        } else if (t.ss?.name) {
          oevTxt = ` · Start-ÖV: ${t.ss.name}`;
        }
        const distTxt = ctx.ll ? ` · ${Math.round(AP.dist(ctx.ll, t.s) / 1000)} km entfernt` : '';
        return `- **${i + 1}. ${t.name}:** **${AP.fmtMin(AP.data.time(t))}** Gehzeit · **${AP.fmtKm(t.km)}** · **${AP.fmtNum(t.up)} m ↑** · höchster Punkt **${AP.fmtNum(t.max)} m**${distTxt}${oevTxt}`;
      }));
      return `Meine Vorschläge im Vergleich:\n${rows.join('\n')}\n${ctx.lastTours.slice(0, 3).map((t) => `{{tour:${t.key}}}`).join('\n')}\nSoll ich etwas ändern, zum Beispiel **näher**, **höher**, **kürzer** oder **mit ÖV**?\n{{fragen:Näher bei mir|Höher hinauf|Lieber kürzer|Mit ÖV prüfen}}`;
    }

    // 4a2. Konkrete Nachfrage zu einer vorgeschlagenen Tour ("erzähl mehr zu Nr. 1", "wie schwer ist die zweite?", "wann los?")
    const refIdx = /nr\.?\s*1|erste[rn]?|1\./i.test(text) ? 0 : /nr\.?\s*2|zweite[rn]?|2\./i.test(text) ? 1 : /nr\.?\s*3|dritte[rn]?|3\./i.test(text) ? 2 : -1;
    if (ctx.lastTours?.length && (refIdx >= 0 || /erzähl\s+mehr|details|wie\s+schwer|ist\s+das\s+steil|wann\s+(muss|soll)\s+ich\s+los/i.test(text))) {
      const t = ctx.lastTours[refIdx >= 0 ? refIdx : 0] || ctx.lastTours[0];
      const g = AP.data.grade(t), techNote = `${g.word}, ${g.code}${g.note ? '. ' + g.note.replace(/\.$/, '') : ''}`;
      const durMin = AP.data.time(t);
      const f = await AP.weather.forecast(AP.discover?.highPoint ? AP.discover.highPoint(t) : t.s, t.max).catch(() => null);
      const d = f?.days?.find((x) => x.date === day);
      const sunset = d?.sunset?.slice(11, 16) || '';
      const [sh, sm] = sunset.split(':').map(Number);
      const rise = d?.sunrise?.slice(11, 16), riseMin = rise ? +rise.slice(0, 2) * 60 + +rise.slice(3) : null;
      const latestMin = sunset ? sh * 60 + sm - durMin - 60 : null;
      const latestStr = latestMin == null ? '' : latestMin < (riseMin ?? 6 * 60) - 30 ? 'long' : `${String(Math.floor(latestMin / 60)).padStart(2, '0')}:${String(latestMin % 60).padStart(2, '0')}`;
      const [x] = await judged([t], day);
      return `**${t.name}** im Überblick:\n- **${dayLbl[0].toUpperCase() + dayLbl.slice(1)}:** ${x.v.head}${x.why ? `, ${x.why}` : ''}.\n- **Strecke:** ${AP.fmtMin(durMin)}, ${AP.fmtKm(t.km)}, ${AP.fmtNum(t.up)} m hoch, ${AP.fmtNum(t.dn)} m runter, höchster Punkt ${AP.fmtNum(t.max)} m, ${t.loop ? 'Rundtour' : wayTxt(t)}.\n- **Schwierigkeit:** ${techNote}.\n- **Wetter und Zeit:** ${d ? `${AP.wxText(d.code)}, ${Math.round(d.tmin)}°–${Math.round(d.tmax)}° · ` : ''}${!sunset ? 'Prognose gerade nicht abrufbar.' : `Sonnenuntergang um **${sunset} Uhr**. ${latestStr === 'long' ? 'Bei Tageslicht ist die Tour an diesem Tag nicht zu schaffen, mit Stirnlampe starten oder kürzen.' : `Spätestens um **${latestStr} Uhr** starten, dann bleibt eine Stunde Reserve.`}`}\n{{tour:${t.key}}}\nSoll ich etwas Kürzeres suchen oder die Anreise zeigen?\n{{fragen:ÖV-Verbindung prüfen|Was soll ich mitnehmen?|Lieber kürzer / leichter|Andere Vorschläge}}`;
    }

    // 4b. Vergleich der zuletzt vorgeschlagenen Touren ("Welche ist die beste?", "Vergleich", "Unterschied")
    if (/welche\s+ist\s+(die\s+)?beste|vergleich|unterschied|empfiehlst\s+du\s+davon/i.test(text) && ctx.lastTours?.length >= 2) {
      const easy = [...ctx.lastTours].sort((x, y) => (x.up || 0) - (y.up || 0))[0];
      const top = [...ctx.lastTours].sort((x, y) => (y.max || 0) - (x.max || 0))[0];
      const first = (await judged(ctx.lastTours, day))[0];
      return `So unterscheiden sich meine letzten Vorschläge:\n- **Passt am besten zum Tag (${dayLbl}):** **${first.t.name}**. ${first.v.head}${first.why ? `, ${first.why}` : ''}.\n- **Am leichtesten:** **${easy.name}** (${AP.fmtMin(AP.data.time(easy))}, ${AP.fmtNum(easy.up)} m Aufstieg)\n- **Am höchsten hinauf:** **${top.name}** (bis ${AP.fmtNum(top.max)} m)\n${ctx.lastTours.slice(0, 3).map((t) => `{{tour:${t.key}}}`).join('\n')}\nSoll ich zu einer davon die Verbindung oder die Packliste zeigen?\n{{fragen:ÖV für ${first.t.name.split('–')[0].trim()}|Was soll ich mitnehmen?|Tagesplan daraus machen|Andere Vorschläge}}`;
    }

    // 5. Packliste, Kleidung & Ausrüstung (angepasst an Live-Wetter & Höhe!)
    if (/packliste|mitnehmen|ausrüstung|anziehen|kleidung|grödel|schuhe|stöcke|regenjacke|was\s+brauch/i.test(text)) {
      const refTour = ctx.lastTours?.[0] || AP.tour.cur?.t;
      const refLl = refTour ? (AP.discover?.highPoint ? AP.discover.highPoint(refTour) : refTour.s) : ctx.ll || [8.31, 47.05];
      const refEle = refTour?.max || (ctx.lastRoute && ctx.refEle) || (await AP.place.height(refLl).catch(() => null)) || 1000;
      const f = await AP.weather.forecast(refLl, refEle).catch(() => null);
      const d = f?.days?.find((x) => x.date === day);
      // Die gleiche Packliste wie unter «Profil» (js/pack.js). Ohne Tour gilt sie für eine leichte Tour von drei Stunden
      const plan = refTour || { winter, kind: winter ? 'winterhike' : 'hike', up: 300, dn: 300, max: refEle }, groups = {};
      AP.pack.build({ ...plan, min: refTour ? AP.data.time(refTour) : 180, date: new Date(day + 'T12:00') }).forEach((it) => (groups[it.group] ||= []).push(it.name));
      const wxHead = d ? `\nWetter ${dayLbl} auf ${AP.fmtNum(Math.round(refEle / 50) * 50)} m: **${AP.wxText(d.code)}, ${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°**${(d.gust || 0) >= 45 ? `, Böen bis ${Math.round(d.gust)} km/h` : ''}.` : '';
      return `Das gehört in den Rucksack${refTour ? ' für **' + refTour.name + '**' : ' für eine leichte Tour'}:${wxHead}\n${Object.entries(groups).map(([g, l]) => `- **${g}:** ${l.join(' · ')}`).join('\n')}\nZum Abhaken: Öffne die Tour und tippe unten auf *Tour machen*. Die Liste steht dann unter *Meine*.\n{{fragen:ÖV-Verbindung prüfen|Wie ist die Schneelage?|Andere Tour suchen}}`;
    }

    // 6. Live Schnee-, Lawinen- & Bedingungs-Check (reine Lage-Frage ohne Tourenwunsch)
    if (/wie\s+(viel|ist\s+der)\s+schnee|schneelage|schneehöhe|lawine|\blvs\b|sicher|bedingungen|nebelgrenze|nebelmeer/i.test(text) && !/\b(tour\w*|route\w*|wander\w*|schneeschuh\w*|ausflug|vorschl\w*|empfehl\w*)\b/i.test(text)) {
      const targetLl = ctx.ll || [8.31, 47.05];
      const targetName = ctx.region || 'Zentralschweiz';
      const homeO = AP.home();
      const [st, ava, avaHome, fg, f] = await Promise.all([
        AP.snow.near(targetLl, 3, 45).catch(() => []),
        AP.avalanche.at(targetLl).catch(() => null),
        homeO?.ll && AP.dist(homeO.ll, targetLl) > 8000 ? AP.avalanche.at(homeO.ll).catch(() => null) : Promise.resolve(null),
        AP.fog?.at?.(Date.now()).catch(() => null),
        AP.weather.forecast(targetLl, null).catch(() => null)
      ]);
      const d = f?.days?.find((x) => x.date === day);
      const lines = [];
      if (st.length) lines.push(`- **Gemessener Schnee:** ${st.map((s) => `**${Math.round(s.cm)} cm** ${s.name} (${AP.fmtNum(s.ele)} m${s.fresh > 0 ? `, +${Math.round(s.fresh)} cm neu` : ''})`).join(' · ')}`);
      else lines.push('- **Schneemessung:** In der Nähe gibt es gerade keine Messung.');
      if (ava?.r?.n) {
        const n = ava.r.n;
        const slopeTxt = n >= 3 ? 'Mit Vorsicht: Abseits gesicherter, offener Winterwanderwege und Pisten ist es heikel (Hänge ab 30 Grad und Triebschnee meiden).' : n === 2 ? 'Steile Schatten- und Triebschneehänge ab 35 Grad oberhalb der Waldgrenze aufmerksam beurteilen; abseits gesicherter Wege LVS-Gerät, Schaufel und Sonde mitnehmen.' : 'Allgemein günstige Verhältnisse, extrem steile Hänge einzeln beurteilen.';
        lines.push(`- **Lawinen (${targetName}):** Stufe **${n}, ${ava.r.label.toLowerCase()}**, Stand heute. ${slopeTxt}`);
      }
      if (avaHome?.r?.n) lines.push(`- **Lawinen am Startort (${homeO.name}):** Stufe **${avaHome.r.n}, ${avaHome.r.label.toLowerCase()}**.`);
      if (fg?.top) lines.push(`- **Nebel:** Darüber bist du jetzt ab ungefähr **${AP.fmtNum(fg.top)} m**.`);
      if (d) lines.push(`- **Wetter ${dayLbl}:** ${AP.wxText(d.code)}, ${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°${d.gust >= 40 ? `, Böen bis ${Math.round(d.gust)} km/h` : ''}.`);
      return `${/sicher/i.test(text) ? 'Ob es sicher ist, hängt von der konkreten Route ab. ' : ''}So sieht es **${inReg(targetName)}** aus:${avaLayerNote}\n${lines.join('\n')}\nSoll ich dir 2 bis 3 passende Touren in der Nähe heraussuchen?\n{{fragen:Passende Touren rund um ${targetName}|Wo ist heute das schönste Wetter?|Was soll ich mitnehmen?}}`;
    }

    // 7. Live ÖV-Verbindung direkt im Chat (nur wenn nicht nach Touren gesucht wird)
    if (((/bahnverbindung|fahrplan|abfahrt|wie\s+komme\s+ich|verbindung|anreise/i.test(text) || (/(?:^|[^a-zäöü])öv(?![a-zäöü])|\bzug\b|\bbus\b/i.test(text) && !/\b(tour\w*|route\w*|wander\w*|rundtour\w*|schneeschuh\w*|skitour\w*|schiff\w*|bergbahn\w*|seilbahn\w*|vorschl\w*|empfehl\w*|zeig\w*|such\w*)\b/i.test(text))) || (lastIntent === 'oev' && shortNext)) && !/ohne\s+öv|mit\s+(dem\s+)?auto/i.test(text)) {
      ctx.intent = 'oev';
      const again = lastIntent === 'oev' && shortNext && !nearTxt && ctx.oev;
      const ab = again?.ab || raw.match(/(?:von|ab)\s+([A-ZÄÖÜ][^,?!]*?)\s+nach\s+([A-ZÄÖÜ][^,?!]*?)(?=\s+(?:um|am|ab|heute|morgen|übermorgen)\b|[?.!]*$)/);
      const from = ab ? ab[1] : AP.home()?.name;
      const at_ = ctx.activeTour?.ss || ctx.lastTours?.[0]?.ss || (ctx.lastRoute && AI.routes[ctx.lastRoute.id]?.ss);
      const to = ab ? ab[2] : again ? again.to : nearTxt || at_?.name || ctx.region;
      const tm = text.match(/(?:um|ab|bis)\s+(\d{1,2})(?:[:.](\d{2}))?(?:\s*uhr)?\b|\b(\d{1,2})(?:[:.](\d{2}))?\s*uhr/i);
      const hh = tm ? +(tm[1] || tm[3]) : null, time = hh != null && hh < 24 ? `${String(hh).padStart(2, '0')}:${tm[2] || tm[4] || '00'}` : isToday ? undefined : '08:00';
      if (!from) {
        return `Um dir genaue SBB-Verbindungen zu zeigen, brauche ich kurz deinen **Startort** (z. B. «ab Zürich HB» oder in *Entdecken* oben links deinen Wohnort wählen).\n{{fragen:Wo ist heute das schönste Wetter?|Touren mit gutem ÖV-Anschluss}}`;
      }
      if (to) {
        const target = again ? again.target : !ab && !nearTxt && at_?.id ? at_.id : to;
        ctx.oev = { ab, to, target };
        const cs = ab ? await AP.transit.connections(from, to, { date: day, time, limit: 3 }).catch(() => []) : await homeConn(target, { date: day, time, limit: 3 });
        if (!cs.length && cs.later) return `Von **${from}** nach **${to}** fährt ${dayLbl}${time ? ' ab ' + time + ' Uhr' : ''} nichts mehr. Die nächste Verbindung ist am **${AP.transit.whenTxt(cs.later)}** (${AP.fmtMin(cs.later.min)}).\n{{halt:${to}}}\n{{fragen:Touren in der Nähe|Wo ist heute das schönste Wetter?}}`;
        if (!cs.length) return `Von **${from}** nach **${to}** habe ich (${dayLbl}) keine Verbindung gefunden${navigator.onLine === false ? ', du bist gerade offline' : '. Vielleicht heisst die Haltestelle anders oder der Fahrplan antwortet gerade nicht'}.\n{{halt:${to}}}\n{{fragen:Touren in der Nähe|Wo ist heute das schönste Wetter?}}`;
        if (cs.length) {
          const rows = cs.map((c) => `- **${AP.fmtTime(c.dep)} → ${AP.fmtTime(c.arr)}** (${AP.fmtMin(c.min)}, ${c.transfers ? c.transfers + '× umsteigen' : 'direkt'} · ${c.prods.map((p) => p.label).join(' → ')})`).join('\n');
          return `ÖV-Verbindungen von **${from}** nach **${to}** (${dayLbl}${time ? ' ab ' + time + ' Uhr' : ''}):\n${rows}\n{{halt:${to}}}\nSoll ich dir ab dort direkt eine passende Tour oder das Wetter zeigen?\n{{fragen:Touren ab ${to}|Was soll ich mitnehmen?|Tagesplan erstellen}}`;
        }
      }
    }

    // 8. Hütten & Beizli-Beratung (wenn explizit nach Hütten und nicht nach einer Wanderroute gefragt wird)
    if (/hütte|beizli|berggasthaus|übernacht|biwak|\bsac\b/i.test(text) && !/\b(skitour|schneeschuh|tour\w*|route\w*|wander\w*|rundtour\w*|t[1-6]\b|wt[1-6]\b)\b/i.test(text)) {
      const huts = (AP.data.poi?.huts || [])
        .map((h) => ({ h, d: ctx.ll ? AP.dist(ctx.ll, [h[2], h[1]]) / 1000 : 0 }))
        .filter((x) => !ctx.ll || x.d <= 35)
        .sort((a, b) => (ctx.ll ? a.d - b.d : (b.h[3] || 0) - (a.h[3] || 0)))
        .slice(0, 3);
      if (huts.length) {
        const lines = huts.map(({ h, d }) => `- **${h[0]}** (${AP.HUT[h[4]] || AP.HUT[0]}${h[3] ? ', ' + AP.fmtNum(h[3]) + ' m' : ''}${ctx.ll ? `, ${d.toFixed(1)} km` : ''})\n{{ort:${h[0]}|${h[1].toFixed(5)}|${h[2].toFixed(5)}}}`).join('\n');
        return `${huts.length === 1 ? 'Diese Hütte liegt' : `Diese ${huts.length} Hütten liegen`} ${ctx.region ? 'bei **' + ctx.region + '**' : 'hoch oben'}. Tippe eine an, dann siehst du Wetter, Anreise und Touren.\n${lines}\n${winter ? 'Im Winter sind viele Hütten geschlossen. Frag vor dem Start nach.' : 'Frag vor dem Start nach, ob offen ist und ob es Platz hat.'}\n{{fragen:Passende Tour dazu|Was soll ich mitnehmen?|Wo ist das schönste Wetter?}}`;
      }
    }

    // 9. Kompletter Tagesplan ("Tagesplan", "Plan mir einen Tag") -> Haupttour mit Tür-zu-Tür-Zeit & Kosten + 1–2 Alternativen (2–3 Karten)
    if (/tagesplan|plan\s+mir\s+einen\s+tag|ausflug\s+planen|komplett\w*\s+tag/i.test(text)) {
      await AP.data.all.catch(() => {});
      const realTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
      const assumedCond = !AP.settings.levelSet && !ctx.level && !ctx.maxMin;
      const maxDur = ctx.maxMin || (assumedCond ? (winter ? 210 : 240) : (winter ? 270 : 360));
      let pool = AP.data.tours.filter((t) => winter === t.winter && realTour(t) && (!winter || t.kind !== 'skitour'));
      if (ctx.ll) for (const km of [35, 60, 120]) { const near = pool.filter((t) => AP.dist(ctx.ll, t.s) <= km * 1000); if (near.length >= 8 || (km === 120 && near.length)) { pool = near; break; } }
      const keep = (fn) => { const m = pool.filter(fn); if (m.length >= 3) pool = m; };
      keep((t) => AP.data.time(t) <= maxDur);
      keep((t) => AP.data.techLevel(t) <= (ctx.level === 'hard' ? 3 : ctx.kids || ctx.level === 'easy' ? 1 : 2));
      if (ctx.maxUp) keep((t) => (t.up || 0) <= ctx.maxUp);
      if (ctx.loop) keep((t) => t.loop);
      const known = (ctx.seen ||= new Set()); keep((t) => !known.has(t.key));
      pool.sort((a, b) => ((b.l === 'kl') - (a.l === 'kl')) * 40 + (b.loop - a.loop) * 15 + (ctx.ll ? (AP.dist(ctx.ll, a.s) - AP.dist(ctx.ll, b.s)) / 2000 : 0));
      // Im Winter zwei Arten mischen (Winterwandern + Schneeschuh)
      if (winter && !ctx.kind) {
        const wh = pool.filter((t) => t.kind === 'winterhike').slice(0, 10), sn = pool.filter((t) => t.kind === 'snowshoe').slice(0, 10);
        const mixP = []; for (let k = 0; k < 10; k++) { if (wh[k]) mixP.push(wh[k]); if (sn[k]) mixP.push(sn[k]); }
        if (mixP.length >= 3) pool = mixP;
      }
      const jd = await judged(pool.slice(0, 18), day), okT = jd.filter((x) => x.v.l !== 'r');
      if (jd.length && !okT.length) return noneTxt(jd, day, dayLbl, ctx);
      pool = okT.map((x) => x.t);
      const byCar = ctx.oevOnly === false, home = !byCar && AP.home(), okDay = (a) => !!a?.length;
      let pick = pool[0], hcL = null, bk = null, bkL = null;
      if (pick && home) {
        const hs = await AP.transit.originStop(home).catch(() => null);
        for (const cand of pool.slice(0, 4)) {
          await AP.tour.stops(cand).catch(() => {});
          if (!cand.ss?.id) continue;
          const go = await homeConn(cand.ss.id, { date: day, time: isToday ? AP.fmtTime(new Date()) : '07:45', limit: 1 });
          if (cand === pool[0]) hcL = go;
          if (!okDay(go)) { if (!go.later) break; continue; }
          const end = Date.parse(go[0].arr) + (10 + AP.data.inn(cand, false) + AP.data.time(cand) + 45 + AP.data.out(cand, false)) * 60e3;
          const ret = hs && cand.es?.id ? await AP.transit.connections(cand.es.id, hs.id, { date: AP.isoDate(new Date(end)), time: AP.fmtTime(end), limit: 1 }).catch(() => null) : null;
          if (ret && !okDay(ret) && ret.later) { if (cand === pool[0]) bkL = ret.later; continue; }
          pick = cand; hcL = go; bk = ret?.[0] || null; bkL = null; break;
        }
      }
      if (pick) {
        const alts = okT.filter((x) => x.t.key !== pick.key).slice(0, 2);
        const top3 = [okT.find((x) => x.t.key === pick.key), ...alts].filter(Boolean);
        ctx.lastTours = top3.map((x) => x.t); top3.forEach((x) => known.add(x.t.key)); delete ctx.lastRoute;
        if (!pick.ss) await AP.tour.stops(pick).catch(() => {});
        const hp = AP.discover?.highPoint ? AP.discover.highPoint(pick) : pick.s;
        const [f, huts, avaTour, avaStart, snNear] = await Promise.all([
          AP.weather.forecast(hp, pick.max).catch(() => null),
          Promise.resolve((AP.data.poi?.huts || []).map((h) => ({ h, d: AP.dist(hp, [h[2], h[1]]) / 1000 })).sort((a, b) => a.d - b.d)[0]),
          winter ? AP.avalanche.at(hp).catch(() => null) : Promise.resolve(null),
          winter && AP.home()?.ll ? AP.avalanche.at(AP.home().ll).catch(() => null) : Promise.resolve(null),
          winter ? AP.snow.near(hp, 2, 40).catch(() => []) : Promise.resolve([])
        ]);
        const d = f?.days?.find((x) => x.date === day);
        const sunset = d?.sunset?.slice(11, 16) || '';
        const durMin = AP.data.time(pick);
        const hc = hcL?.[0] || null;
        const hm = (ms) => AP.fmtTime(new Date(ms)), t0 = hc ? Date.parse(hc.arr) + 10 * 60e3 : null, t1 = t0 ? t0 + (durMin + 45) * 60e3 : null;
        const late = t1 && d?.sunset && t1 > Date.parse(d.sunset) - 30 * 60e3;
        const sumC = hc && AP.cost?.sum ? AP.cost.sum(hc, bk, day, !AP.tour.endsAtStart(pick)) : null;
        const aboLbl = { voll: 'ohne Abo', halb: 'mit Halbtax', ga: 'mit GA' }[AP.cost?.abo?.() || 'halb'];
        const costTxt = sumC ? ` · Kosten **ca. CHF ${Math.round(sumC.total)} pro Person** (${aboLbl}${sumC.one ? ', einfach' : ', retour'})` : home ? ` · Kosten **ca. CHF ${Math.round(Math.max(12, AP.discover.estOev(home, pick) * 0.42))} pro Person** (geschätzt)` : '';
        const doorMin = hc && bk ? Math.round((Date.parse(bk.arr) - Date.parse(hc.dep)) / 60e3) : home ? 2 * AP.discover.estOev(home, pick) + durMin + 45 : null;
        const doorTxt = doorMin ? ` (Tür zu Tür ca. **${AP.fmtMin(doorMin)}**)` : '';
        const anr = hc ? `- **${AP.fmtTime(hc.dep)} Abfahrt** ab ${AP.home().name}, an **${AP.fmtTime(hc.arr)}** in **${pick.ss.name}** (${AP.fmtMin(hc.min)}, ${hc.transfers ? hc.transfers + '× umsteigen' : 'direkt'})${doorTxt}${costTxt}.` : byCar ? `- **Anreise:** mit dem Auto zum Start${AP.home() ? ` (ca. ${AP.fmtMin(AP.discover.estCar(AP.home(), pick))} pro Weg)` : ''}.` : `- **Anreise:** ${pick.ss?.name ? 'mit dem ÖV bis **' + pick.ss.name + '**' : 'zum Startpunkt'}${doorTxt}${costTxt}.`;
        const avaN = Math.max(avaTour?.r?.n || 0, AP.check.avaN(pick, day) || 0);
        const mainV = top3[0];
        const headLbl = winter && avaN >= 3 && mainV.v.l === 'g' ? 'Mit Vorsicht' : mainV.v.head;
        const avaLine = !winter ? '' : avaN >= 3 ? `\n- **Lawinen:** **Mit Vorsicht** – Stufe **${avaN}** am Tourort${avaStart?.r?.n ? ` (Startort ${AP.home().name}: Stufe ${avaStart.r.n})` : ''}; auf signalisierten, offenen Winterwegen bleiben und Hänge ab 30 Grad meiden.` : avaN === 2 ? `\n- **Lawinen & Schnee:** Stufe **2 (mässig)**${avaStart?.r?.n ? ` (Startort: Stufe ${avaStart.r.n})` : ''} – steile Schatten- und Triebschneehänge ab 35 Grad beachten${snNear[0] ? `, gemessen ca. ${Math.round(snNear[0].cm)} cm Schnee (${snNear[0].name})` : ''}.` : avaN === 1 ? `\n- **Lawinen & Schnee:** Stufe **1 (gering)**${snNear[0] ? `, gemessen ca. ${Math.round(snNear[0].cm)} cm Schnee (${snNear[0].name})` : ''}.` : '';
        const condLine = assumedCond ? 'Ich gehe vorsichtig von mittlerer Kondition (bis ca. 3,5 Stunden Gehzeit) aus.\n' : '';
        const hutLine = huts && huts.d < 1.5 && huts.h[4] !== 1 && (!huts.h[3] || !pick.max || huts.h[3] <= pick.max + 150) ? `\n- **Einkehr in der Nähe:** **${huts.h[0]}** (${huts.h[3] ? AP.fmtNum(huts.h[3]) + ' m, ' : ''}Öffnungszeiten vorher prüfen).` : '';
        const altTxt = alts.length ? `\n**Weitere passende Alternativen für ${dayLbl}:**\n` + alts.map((a) => `- **${a.t.name}** (${a.t.kind === 'snowshoe' ? 'Schneeschuh' : a.t.kind === 'winterhike' ? 'Winterwandern' : 'Wanderung'}): **${winter && Math.max(avaN, AP.check.avaN(a.t, day)) >= 3 && a.v.l === 'g' ? 'Mit Vorsicht' : a.v.head}**${a.why ? `, ${a.why}` : ''}. ${whyTour(a.t, ctx)}\n{{tour:${a.t.key}}}`).join('\n') : '';
        return `${condLine}Meine Empfehlung als **Tagesplan für ${dayLbl}**${ctx.region ? ' (' + ctx.region + ')' : ''}:${avaLayerNote}\n${anr}\n- **${t0 ? hm(t0) + ' Haupttour' : 'Haupttour'}:** **${pick.name}** – **${headLbl}**${mainV.why ? `, ${mainV.why}` : ''}. ${whyTour(pick, ctx)}${hutLine}${t1 ? `\n- **ca. ${hm(t1)} am Ziel** (inkl. Pause).${bk ? ` **${AP.fmtTime(bk.dep)} Rückfahrt** ab ${bk.from || pick.es?.name || ''}, an **${AP.fmtTime(bk.arr)}** in ${home.name}.` : bkL ? ` Danach erst wieder Rückfahrt am ${AP.transit.whenTxt(bkL)}.` : ''}` : ''}\n- **Wetter:** ${d ? `${AP.wxText(d.code)}, ${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°` : 'gerade nicht abrufbar'}${sunset ? ` · Sonnenuntergang **${sunset} Uhr**` : ''}.${avaLine}${late ? '\n**Hinweis:** Mit dem Tageslicht wird es knapp – besser früher starten.' : ''}\n{{tour:${pick.key}}}${altTxt}\nSoll ich dir dazu die Packliste oder eine kürzere Variante zeigen?\n{{fragen:ÖV-Verbindung prüfen|Was soll ich mitnehmen?|Lieber kürzerer Plan|Andere Region}}`;
      }
    }

    // 10. "Wo ist das schönste Wetter?" / "Über dem Nebel" -> Live-Wetter-Vergleich aller Regionen!
    if (/wo\s+(ist|scheint|hat|gibt|bleibt).*(schön|sonn|beste\w*\s+wetter|trocken)|schönst\w*\s+wetter|über\s+dem\s+nebel/i.test(text)) {
      const regs = REG_PRESET;
      const wx = await AP.weather.daily(regs.map((r) => ({ ll: r.ll })), day).catch(() => []);
      const scoreWx = (w) => (!w || w.code == null ? 200 : (w.pp || 0) * 2 + (w.code <= 1 ? -70 : w.code <= 2 ? -35 : w.code >= 51 ? 90 : 0) - (w.tmax || 0) * 0.5);
      // 3.66: gleiche Rangliste wie die Karte in «Entdecken», damit KI und Karte nie etwas anderes sagen
      await AP.where.load().catch(() => {});
      const rg = (r) => (AP.where.has(day) ? AP.where.day(AP.where.of(r.ll), day) : null);
      const ranked = regs.map((r, i) => ({ r, w: wx[i], g: rg(r) })).sort((a, b) => (a.g && b.g ? b.g.score - a.g.score : 0) || scoreWx(a.w) - scoreWx(b.w));
      const best = ranked[0];
      if (best.w?.code == null) return `Der Wetter-Vergleich ist gerade nicht abrufbar. Bitte gleich nochmals versuchen.\n{{fragen:Wo ist heute das schönste Wetter?|Touren in der Nähe}}`;
      ctx.region = best.r.name; ctx.ll = best.r.ll;
      const topSights = AP.data.sights
        .filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter'))
        .map((s) => ({ s, d: AP.dist(best.r.ll, s.ll) / 1000 }))
        .sort((a, b) => a.d - b.d).slice(0, 3);
      const regLine = ranked.slice(0, 3).map((x) => `**${x.r.name}** (${x.g ? `${AP.where.hrs(x.g.sun)}, ${Math.round(x.g.high.tmax)}° am Berg${x.g.warn.length ? ', Achtung: ' + x.g.warn[0][1] : ''}` : x.w?.code != null ? `${AP.wxText(x.w.code)}, ${Math.round(x.w.tmax)}°` : '–'})`).join(' · ');
      const cards = topSights.map((x) => `- **${x.s.name}:** ${x.s.desc}\n{{ort:${x.s.name}|${x.s.ll[1].toFixed(5)}|${x.s.ll[0].toFixed(5)}}}`).join('\n');
      return `${best.g?.risk === 'r' ? `**${dayLbl[0].toUpperCase() + dayLbl.slice(1)} ist das Wetter überall ungünstig.** Am ehesten geht es hier` : `Für **${dayLbl}** sieht das Wetter hier am freundlichsten aus`}: ${regLine}.\nAm besten steht es **${inReg(best.r.name)}**. Die Karte in *Entdecken* zeigt dir alle Gebiete auf einen Blick. 3 Ziele dort:\n${cards}\nSoll ich dir dort gleich passende Routen oder einen Tagesplan zusammenstellen?\n{{fragen:Touren ${inReg(best.r.name)}|Tagesplan ${inReg(best.r.name)}|Schnee & Nebel prüfen|Andere Region}}`;
    }

    // 11. Regenprogramm
    if (/bei\s+regen|regenwetter|schlechtwetter|drinnen|höhle|schloss/i.test(text)) {
      const picks = AP.data.sights.filter((s) => /höhle|grotte|schloss|kloster|museum|schlucht|altstadt|dorf/i.test(s.name + ' ' + s.desc + ' ' + s.cat)).slice(0, 3);
      const cards = picks.map((s) => `- **${s.name}** (${s.region}): ${s.desc}\n{{ort:${s.name}|${s.ll[1].toFixed(5)}|${s.ll[0].toFixed(5)}}}`).join('\n');
      return `Bei Regen oder unsicherem Wetter sind Höhlen, Schluchten, Schlösser und schöne Altstädte ideal:\n${cards}\nMöchtest du lieber eine Region eingrenzen oder prüfen, wo es heute trocken bleibt?\n{{fragen:Wo ist heute das schönste Wetter?|Im Tessin suchen|In der Zentralschweiz}}`;
    }

    // 12. Schöne / spezielle Orte, Seen, Wasserfälle, Brücken, Bahnen, Dörfer (nicht abfangen, wenn Routen/Touren gefragt sind!)
    const wantSights = /schön\w*\s+ort|speziell|ausflug|sehens|brücke|hängebrücke|pass\b|wasserfall|schlucht|see\b|dorf|altstadt|gletscher|aussicht/i.test(text) && !/\b(rundtour\w*|wander\w*|skitour\w*|schneeschuh\w*|route\w*|tour\w*|schiff\w*|bergbahn\w*|seilbahn\w*|w?t[1-6])\b/i.test(text);
    if (wantSights) {
      let sights = AP.data.sights.filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter'));
      if (/brücke|hängebrücke|bahn|speziell|pass|staumauer|cliff|thrill/i.test(text)) sights = sights.filter((s) => s.cat === 'speziell' || /brücke|bahn|cliff|thrill|pass/i.test(s.name + ' ' + s.desc));
      else if (/seen?\b/i.test(text)) sights = sights.filter((s) => s.cat === 'see' || /see(\b|n\b|\s)/i.test(s.name));
      else if (/wasserfall|schlucht/i.test(text)) sights = sights.filter((s) => s.cat === 'wasser' || s.cat === 'schlucht');
      else if (/dorf|altstadt|schloss|kultur/i.test(text)) sights = sights.filter((s) => s.cat === 'dorf' || s.cat === 'kultur');
      else if (/aussicht|gipfel|nebel/i.test(text)) sights = sights.filter((s) => s.cat === 'aussicht' || s.cat === 'speziell');
      if (!sights.length) sights = AP.data.sights.filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter'));
      const pool = sights.map((s) => ({ s, d: ctx.ll ? AP.dist(ctx.ll, s.ll) / 1000 : s.rank * 15 }))
        .sort((a, b) => (ctx.ll ? a.d - b.d : a.s.rank * 10 - b.s.rank * 10)).slice(0, 12);
      const wx = await AP.weather.daily(pool.map((x) => ({ ll: x.s.ll })), day).catch(() => []);
      pool.forEach((x, i) => { x.wx = wx[i]; });
      const sw = (w) => (!w || w.code == null ? 100 : (w.pp || 0) * 1.8 + (w.code <= 2 ? -40 : w.code >= 51 ? 75 : 0));
      pool.sort((a, b) => sw(a.wx) - sw(b.wx) || a.d - b.d);
      const top = pool.slice(0, 3);
      const lines = top.map((x) => {
        const w = x.wx?.code != null ? ` · ${AP.wxText(x.wx.code)}, ${Math.round(x.wx.tmax)}°` : '';
        return `- **${x.s.name}** (${x.s.region}${w}): ${x.s.desc}\n{{ort:${x.s.name}|${x.s.ll[1].toFixed(5)}|${x.s.ll[0].toFixed(5)}}}`;
      }).join('\n');
      return `Diese ${top.length} Ziele passen am besten zum Wetter für **${dayLbl}**${ctx.region ? ', rund um **' + ctx.region + '**' : ''}:\n${lines}\nSoll ich Touren dort suchen oder einen Tagesplan machen?\n{{fragen:Passende Rundtour (2–3 h)|Tagesplan erstellen|Spezielle Hängebrücken & Bahnen|Andere Region}}`;
    }

    if (/^(vielen\s+)?(dank|merci)/i.test(text) && text.length < 40) return `Gern geschehen. Schau am Morgen vor dem Start nochmals aufs Wetter.\n{{fragen:Was soll ich mitnehmen?|Was passt morgen?}}`;
    // Nichts davon erkannt: Ist es ein Ort oder Berg («Niesen»)? Sonst lieber nachfragen, als so zu tun, als wäre es verstanden
    if (text && !changes.length && !nearTxt && !regHit && !parsedDay && !/tour|route|weg|wander|ausflug|geh|lauf|spazier|vorschl|empfehl|zeig|such|find|idee|pass|gut|besser|schön|berg|aussicht|natur|ruhig|einsam|sonn|wetter|zeit|tag|nah|weit|mehr|noch|ander|weiter|überrasch|irgend|egal|gern|\b(was|wo|wie|wer|wann|welche\w*|mach\w*|soll\w*|kann\w*|will|möcht\w*|ja|ok|los|bitte)\b/i.test(text)) {
      const pt = text.length >= 3 && text.split(/\s+/).length <= 3 ? await resolvePt(text).catch(() => null) : null;
      if (isPlace(text, pt)) { ctx.region = pt.name; ctx.ll = pt.ll; ctx.named = true; delete ctx.all; }
      else return `Das habe ich nicht verstanden. Ich helfe dir bei Touren, Wetter, Schnee, Lawinen, Hütten und Fahrplan. Sag mir zum Beispiel, **wo** und **wie lange** du unterwegs sein möchtest.\n{{fragen:Was passt morgen?|Gemütliche Rundtour (2–3 h)|Wo ist das schönste Wetter?}}`;
    }

    // 13. Standard: Persönliche Tourenberatung (2 bis 3 Touren, zwei Suchläufe im Winter, Lawinen-Check Start+Tour, Tür-zu-Tür & Kosten ca. pro Person)
    await AP.data.all.catch(() => {});
    const seen = (ctx.seen ||= new Set());
    const realTour = (t) => (t.own && ((t.coords?.length || 0) > 1 || (t.g?.length || 0) > 1)) || (t.min || AP.data.time(t) || 0) >= 45;
    const assumedCond = !AP.settings.levelSet && !ctx.level && !ctx.maxMin && !ctx.minMin && !ctx.sacNum && !ctx.minSac;
    const allSrc = (() => {
      const own = (AP.data.own?.() || []).filter((t) => t && t.s);
      if (!own.length) return AP.data.tours;
      const sn = new Set(own.map((t) => t.key));
      return own.concat(AP.data.tours.filter((t) => !sn.has(t.key)));
    })();
    let list = allSrc.filter((t) => winter === !!t.winter && realTour(t));
    if (ctx.kind) list = list.filter((t) => t.kind === ctx.kind);
    else if (winter) list = list.filter((t) => t.kind !== 'skitour');
    if (ctx.loop) list = list.filter((t) => t.loop);
    if (ctx.maxMin) list = list.filter((t) => AP.data.time(t) <= ctx.maxMin);
    else if (assumedCond) { const m = list.filter((t) => AP.data.time(t) <= (winter ? 210 : 240) && (t.up || 0) <= 700); if (m.length >= 6) list = m; }
    if (ctx.minMin) list = list.filter((t) => AP.data.time(t) >= ctx.minMin);
    const missed = [];
    const want = (on, fn, lbl) => { if (!on) return; const m = list.filter(fn); if (m.length >= 2) list = m; else if (m.length === 1 && (ctx.transport || ctx.sacNum)) list = m; else missed.push(lbl); };
    // Transport- & SAC-Filter zuerst anwenden, damit der Radius passend gewählt wird
    if (ctx.transport && AP.discover?.trHas) {
      const trLbl = { boat: 'mit Schiff', cable: 'mit Bergbahn', train: 'mit Bahn', bus: 'mit Bus' }[ctx.transport];
      want(true, (t) => AP.discover.trHas(t, ctx.transport), trLbl);
    }
    if (ctx.sacNum) {
      const sacFn = (t) => (AP.discover?.sacNum ? AP.discover.sacNum(t) : AP.data.techLevel(t) || 2) === ctx.sacNum;
      want(true, sacFn, `SAC T${ctx.sacNum}`);
    } else if (ctx.minSac) {
      const sacFn = (t) => (AP.discover?.sacNum ? AP.discover.sacNum(t) : AP.data.techLevel(t) || 2) >= ctx.minSac;
      want(true, sacFn, `ab T${ctx.minSac}`);
    }
    // Radius 30 bis 60 km, bei 0/1 Treffer automatisch verdoppeln
    if (ctx.ll) for (const km of [ctx.maxDistKm || 40, 60, 120, 220].filter((k, i) => !i || k > (ctx.maxDistKm || 40))) { const n = list.filter((t) => AP.dist(ctx.ll, t.s) <= km * 1000); if (n.length >= (km <= 60 ? (ctx.transport || ctx.sacNum ? 3 : 6) : 2)) { list = n; break; } }
    want(ctx.maxKm, (t) => (t.km || 0) <= ctx.maxKm, `höchstens ${Math.round(ctx.maxKm)} km`);
    want(ctx.minKm, (t) => (t.km || 0) >= ctx.minKm, `mindestens ${Math.round(ctx.minKm)} km`);
    if (ctx.maxUp) list = list.filter((t) => (t.up || 0) <= ctx.maxUp);
    want(ctx.minTop, (t) => (t.max || 0) >= ctx.minTop, `höher als ${AP.fmtNum(ctx.minTop)} m`);
    want(ctx.noExpose, (t) => AP.data.techLevel(t) <= 1, 'ohne ausgesetzte Stellen');
    want(ctx.oevOnly, (t) => !!t.ss?.name, 'mit Haltestelle am Start');
    want(ctx.wantHut, (t) => AP.discover?.charHas ? AP.discover.charHas(t, 'hut') : /h/.test(t.tg || ''), 'mit Einkehr');
    if (ctx.aboveFog) { const fg = await AP.fog?.at?.(Date.now()).catch(() => null); const minE = fg?.top ? fg.top + 150 : 1400; want(true, (t) => (t.max || 0) >= minE, 'über dem Nebel'); }
    want((ctx.kids || ctx.level === 'easy') && !ctx.sacNum && !ctx.minSac, (t) => t.effort <= 1 && (t.up || 0) <= 450 && AP.data.techLevel(t) <= 1, 'leicht');
    want(ctx.dog, (t) => AP.data.techLevel(t) <= 2, 'mit Hund');
    want(/see\b/i.test(text), (t) => (AP.discover?.charHas ? AP.discover.charHas(t, 'water') : /see/i.test(t.name + ' ' + t.fromTo)), 'mit einem See');
    { const fresh = list.filter((t) => !seen.has(t.key)); if (fresh.length >= 3) list = fresh; }

    const scoreOne = (t) => ({
      t,
      d: ctx.ll ? AP.dist(ctx.ll, t.s) / 1000 : 0,
      sc: (ctx.ll ? (AP.dist(ctx.ll, t.s) / 1000) * (ctx.sortNear || ctx.named ? 2.4 : 1) : 0)
        - (t.l === 'kl' ? (ctx.named ? 12 : 28) : 0)
        - (t.loop ? 10 : 0)
        - (ctx.minTop ? ((t.max || 0) - ctx.minTop) / 40 : 0)
        - (ctx.level === 'hard' && (t.up || 0) >= 700 ? 20 : 0)
    });
    let ranked = list.map(scoreOne);
    if (ctx.ll) {
      const lim = ctx.maxDistKm || 45;
      const near = ranked.filter((x) => x.d <= lim);
      if (near.length >= 4) ranked = near;
      else {
        const near2 = ranked.filter((x) => x.d <= lim * 2);
        if (near2.length >= 3) ranked = near2;
      }
    }
    ranked.sort((a, b) => a.sc - b.sc);
    // Mindestens zwei Suchen unterschiedlicher Art / Höhe variieren, damit 2 bis 3 abwechslungsreiche Touren kommen
    let cand;
    if (winter && !ctx.kind) {
      const s1 = ranked.filter((x) => x.t.kind === 'winterhike').slice(0, 10).map((x) => x.t);
      const s2 = ranked.filter((x) => x.t.kind === 'snowshoe' && (AP.data.time(x.t) >= 90 || (x.t.max || 0) >= 1300)).slice(0, 10).map((x) => x.t);
      const mixC = []; for (let k = 0; k < 10; k++) { if (s1[k]) mixC.push(s1[k]); if (s2[k]) mixC.push(s2[k]); }
      cand = (mixC.length >= 3 ? mixC : ranked.map((x) => x.t)).slice(0, 18);
    } else {
      const hi = ranked.filter((x) => (x.t.max || 0) >= 1500 || AP.data.time(x.t) >= 135).slice(0, 9).map((x) => x.t);
      const lo = ranked.filter((x) => !hi.includes(x.t)).slice(0, 9).map((x) => x.t);
      const mixC = []; for (let k = 0; k < 9; k++) { if (hi[k]) mixC.push(hi[k]); if (lo[k]) mixC.push(lo[k]); }
      cand = mixC.slice(0, 18);
    }
    if (!cand.length) {
      const act_ = activeFilters(ctx);
      return `Dazu habe ich auch im erweiterten Umkreis keine passende Tour gefunden${ctx.region ? ' rund um **' + ctx.region + '**' : ''}.${act_.length ? ` Aktive Wünsche: **${act_.join(', ')}**.` : ''} Soll ich den Umkreis auf die ganze Schweiz öffnen?\n{{fragen:${act_.length ? 'Filter zurücksetzen|' : ''}Ganze Schweiz durchsuchen|Wo ist heute das schönste Wetter?}}`;
    }
    let jd = await judged(cand, day), best = jd.filter((x) => x.v.l !== 'r').slice(0, 3);
    // Falls nur 1 Treffer übrig blieb: Radius verdoppeln / schweizweit nachlegen, damit immer 2 bis 3 Touren kommen
    if (best.length === 1) {
      const extra = AP.data.tours.filter((t) => winter === t.winter && realTour(t) && (!winter || t.kind !== 'skitour') && !cand.includes(t))
        .sort((a, b) => (ctx.ll ? AP.dist(ctx.ll, a.s) - AP.dist(ctx.ll, b.s) : 0)).slice(0, 12);
      if (extra.length) {
        const jd2 = (await judged(extra, day)).filter((x) => x.v.l !== 'r');
        best = best.concat(jd2).slice(0, 3);
      }
    }
    if (!best.length) return noneTxt(jd, day, dayLbl, ctx);
    best.forEach(({ t }) => seen.add(t.key));
    ctx.lastTours = best.map((x) => x.t); delete ctx.lastRoute; delete ctx.activeTour;
    const hasWx = best.some((x) => x.wx?.code != null);
    try {
      AP.map.showTours(ctx.lastTours, { numbered: ctx.lastTours });
      const ovPts = ctx.lastTours.flatMap((t) => [t.s, t.e].filter(Boolean));
      if (ovPts.length) AP.map.fit(ovPts, { maxZoom: 11.8, duration: 880, pad: 24 });
    } catch {}

    // Im Winter Pflicht: Lawinen & Schnee für Startort UND Tourort prüfen + Tür-zu-Tür-Zeit & Kosten (ca. pro Person)
    const homeO = AP.home();
    const firstHp = AP.discover?.highPoint ? AP.discover.highPoint(best[0].t) : best[0].t.s;
    const [avaStart, avaTour, snTour] = winter ? await Promise.all([
      homeO?.ll ? AP.avalanche.at(homeO.ll).catch(() => null) : Promise.resolve(null),
      AP.avalanche.at(firstHp).catch(() => null),
      AP.snow.near(firstHp, 2, 40).catch(() => [])
    ]) : [null, null, []];

    const tripMap = new Map();
    if (homeO?.name) {
      const hs = await AP.transit.originStop(homeO).catch(() => null);
      await Promise.all(best.map(async ({ t }) => {
        await AP.tour.stops(t).catch(() => {});
        const durM = AP.data.time(t);
        if (t.ss?.name && ctx.oevOnly !== false) {
          const go = (await homeConn(t.ss.id || t.ss.name, { date: day, time: isToday ? undefined : '07:45', limit: 1 }))[0];
          if (go) {
            const endMs = Date.parse(go.arr) + (10 + AP.data.inn(t, false) + durM + 35 + AP.data.out(t, false)) * 60e3;
            const bk = hs && t.es?.id ? (await AP.transit.connections(t.es.id, hs.id, { date: AP.isoDate(new Date(endMs)), time: AP.fmtTime(endMs), limit: 1 }).catch(() => []))[0] : null;
            const sumC = AP.cost?.sum ? AP.cost.sum(go, bk, day, !AP.tour.endsAtStart(t)) : null;
            const doorM = bk ? Math.round((Date.parse(bk.arr) - Date.parse(go.dep)) / 60e3) : 2 * go.min + durM + 40;
            const chf = sumC ? Math.round(sumC.total) : Math.round(Math.max(12, go.min * 0.42));
            tripMap.set(t.key, `Abfahrt ${AP.fmtTime(go.dep)}${bk ? `, Rückfahrt ${AP.fmtTime(bk.dep)}` : ''}, Tür zu Tür ca. ${AP.fmtMin(doorM)}, ca. CHF ${chf} pro Person`);
            return;
          }
        }
        const estM = ctx.oevOnly === false ? AP.discover.estCar(homeO, t) : AP.discover.estOev(homeO, t);
        const doorM = 2 * estM + durM + 35;
        const chf = ctx.oevOnly === false ? Math.round((AP.dist(homeO.ll, t.s) / 1000) * 1.3 * 0.28 * 2) : Math.round(Math.max(12, estM * 0.42));
        tripMap.set(t.key, `Tür zu Tür ab ${homeO.name} ca. ${AP.fmtMin(doorM)}, Kosten ca. CHF ${Math.max(8, chf)} pro Person`);
      }));
    }

    const maxAva = winter ? Math.max(avaTour?.r?.n || 0, ...best.map((x) => AP.check.avaN(x.t, day) || 0)) : 0;
    let avaSummary = '';
    if (winter && (maxAva || avaStart?.r?.n || snTour.length)) {
      const startPart = avaStart?.r?.n && homeO ? `Startort ${homeO.name}: Stufe ${avaStart.r.n}; ` : '';
      const snPart = snTour[0] ? ` (gemessen ca. ${Math.round(snTour[0].cm)} cm Schnee bei ${snTour[0].name})` : '';
      if (maxAva >= 3) avaSummary = `\n**Lawinen:** ${startPart}am Tourort gilt **Stufe ${maxAva} (erheblich oder höher)**${snPart} – alle Empfehlungen gelten darum **Mit Vorsicht** (auf offenen, signalisierten Wegen bleiben, Steilhänge ab 30 Grad meiden).`;
      else if (maxAva === 2) avaSummary = `\n**Lawinen & Hangbedingungen:** ${startPart}am Tourort **Stufe 2 (mässig)**${snPart} – steile Schatten- und Triebschneehänge ab 35 Grad oberhalb der Waldgrenze vorsichtig beurteilen.`;
      else if (maxAva === 1) avaSummary = `\n**Lawinen & Schnee:** ${startPart}am Tourort **Stufe 1 (gering)**${snPart}.`;
    }

    const body = best.map(({ t, v, why }) => {
      const tAva = winter ? Math.max(avaTour?.r?.n || 0, AP.check.avaN(t, day) || 0) : 0;
      const head = winter && tAva >= 3 && v.l === 'g' ? 'Mit Vorsicht' : v.head;
      const headWhy = winter && tAva >= 3 && v.l === 'g' ? `Lawinenstufe ${tAva} neben dem Weg${why ? ', ' + why : ''}` : why;
      const kindLbl = t.kind === 'snowshoe' ? 'Schneeschuh' : t.kind === 'winterhike' ? 'Winterwandern' : AP.data.grade(t).word;
      const tr = tripMap.get(t.key);
      return `- **${t.name}** (${kindLbl}): **${head}**${headWhy ? `, ${headWhy}` : ''}. ${whyTour(t, ctx)}${tr ? ` ${tr}.` : ''}`;
    }).join('\n');
    const cardsOnly = best.map(({ t }) => `{{tour:${t.key}}}`).join('\n');
    const chips = [
      'Näher bei mir',
      'Höher hinauf',
      'Tagesplan zu Nr. 1',
      ctx.oevOnly ? 'Lieber kürzer / leichter' : 'Mit ÖV prüfen'
    ];
    const where_ = ctx.region ? ' rund um **' + ctx.region + '**' : '';
    const hrNow = new Date().getHours();
    const lateNote = isToday && hrNow >= (winter ? 14 : 17) ? '\n**Zeit:** Heute reicht das Tageslicht kaum noch – für morgen passt es entspannter.' : '';
    if (lateNote) chips.unshift('Lieber morgen');
    const allCaution = (winter && maxAva >= 3) || !best.some((x) => x.v.l === 'g');
    const one = best.length === 1 ? (allCaution ? 'empfehle ich dir mit Vorsicht diese Tour' : 'passt diese Tour am besten') : allCaution ? `empfehle ich dir mit Vorsicht diese ${best.length} Touren` : `passen diese ${best.length} Touren am besten`;
    const condTxt = assumedCond ? 'Ich gehe vorsichtig von mittlerer Kondition (bis ca. 3,5 Stunden Gehzeit) aus. ' : '';
    const intro = changes.length
      ? `${condTxt}Angepasst (${changes.join(', ')}): Für **${dayLbl}**${where_} ${one}:${avaLayerNote}`
      : `${condTxt}Für **${dayLbl}**${where_} ${one}:${avaLayerNote}`;
    const outro = 'Soll ich zu einer dieser Touren den genauen Fahrplan holen oder die Auswahl anpassen?';
    const noWx = hasWx ? '' : `\n${navigator.onLine === false ? 'Offline-Modus: ohne aktuelles Live-Wetter und Fahrplan.' : 'Das Live-Wetter ist gerade nicht abrufbar.'}`;
    const missTxt = missed.length ? `\n**Hinweis:** Für *${missed.join(', ')}* gab es vor Ort zu wenig Treffer, darum zeige ich dir die nächstbesten.` : '';
    return `${intro}\n${body}${avaSummary}${missTxt}${lateNote}${noWx}\n${cardsOnly}\n${outro}\n{{fragen:${chips.join('|')}}}`;
  };
  const STATUS = { search_tours: 'Suche Touren', tour_details: 'Lese Tour', find_place: 'Suche Ort', weather: 'Hole Wetter', connections: 'Suche Verbindungen', departures: 'Lese Abfahrten', snow_and_avalanche: 'Prüfe Schnee und Lawinen', sights: 'Suche Ausflugsziele', plan_route: 'Plane Route auf den Wanderwegen', app_action: 'Stelle die App ein', trip: 'Rechne Anreise und Kosten', best_weather: 'Vergleiche das Wetter in der ganzen Schweiz' };

  // ---------- Ansicht ----------
  const mdText = (s) => AP.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*(?:[-•*]|\d+\.) (.+)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/(<br>)+(<ul>|$)/g, '$2').replace(/<\/ul>(<br>)+/g, '</ul>');

  const aiSketch = (t) => {
    const g = t.g || [];
    if (g.length < 2) return '';
    const k = Math.cos((g[0][1] * Math.PI) / 180), n = Math.max(1, Math.ceil(g.length / 50));
    const p = g.filter((_, i) => i % n === 0 || i === g.length - 1).map(([x, y]) => [x * k, -y]);
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
    const w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, z = Math.min(64 / (w || 1e-6), 50 / (h || 1e-6));
    const q = p.map(([x, y]) => [(48 + (x - x0 - w / 2) * z).toFixed(1), (42 + (y - y0 - h / 2) * z).toFixed(1)]);
    const dot = ([x, y]) => `<circle cx="${x}" cy="${y}" r="2.8"/>`;
    return `<svg class="aic-line" viewBox="0 0 96 84" aria-hidden="true"><polyline points="${q.map((v) => v.join(',')).join(' ')}"/>${dot(q[0])}${AP.tour?.endsAtStart?.(t) ? '' : dot(q[q.length - 1])}</svg>`;
  };

  // Falls eine Live-KI Routennamen aus der Datenbank nennt, aber {{tour:KEY}} vergisst, automatisch als interaktive Routen-Karten anhängen
  function ensureTourCards(src) {
    const text = String(src || '');
    if (/\{\{\s*(tour|route)\s*:/i.test(text) || !AP.data?.tours?.length) return text;
    const bolds = [...text.matchAll(/\*\*([^*]{6,80})\*\*/g)].map((m) => m[1].trim());
    if (!bolds.length) return text;
    const pool = (AP.data.own?.() || []).concat(AP.data.tours);
    const found = [];
    for (const b of bolds) {
      const low = b.toLowerCase();
      const hit = pool.find((t) => t.name && (t.name.toLowerCase() === low || (low.length >= 10 && t.name.toLowerCase().startsWith(low))));
      if (hit && !found.some((x) => x.key === hit.key)) found.push(hit);
      if (found.length >= 3) break;
    }
    if (!found.length) return text;
    const qMatch = text.match(/\{\{\s*fragen\s*:[^}]*\}\}/i);
    const cards = '\n' + found.map((t) => `{{tour:${t.key}}}`).join('\n');
    return qMatch ? text.replace(qMatch[0], `${cards}\n${qMatch[0]}`) : text + cards;
  }

  // Karten im Chat: {{tour:KEY}}, {{ort:Name|lat|lon}}, {{fotos:Name|lat|lon}}, {{halt:Name}}; Antwortknöpfe: {{fragen:A|B}}
  function cardHtml(kind, arg) {
    if (kind === 'tour') {
      const t = AP.data.get?.(arg.trim());
      if (!t) return `<button class="ai-card" data-tour="${AP.esc(arg.trim())}"><span class="aic-ic">${AP.ic('route', 20)}</span><div class="grow"><b>Tour ansehen</b></div><span class="aic-go">${AP.ic('next', 16)}</span></button>`;
      const hp = AP.discover?.highPoint ? AP.discover.highPoint(t) : t.s;
      const sacCode = t.sacScale || (t.winter ? 'WT' : 'T') + (AP.discover?.sacNum ? AP.discover.sacNum(t) : AP.data.techLevel(t) || 2);
      const typeLbl = t.loop ? 'Rundtour' : t.back ? 'Hin & zurück' : 'Streckentour';
      const facts = [AP.fmtKm(t.km), '↑ ' + AP.fmtNum(t.up) + ' m', AP.fmtMin(AP.data.time(t)), typeLbl].filter(Boolean).join(' · ');
      const trIcons = [
        AP.discover?.trHas?.(t, 'boat') && ['boat', 'Schiff'],
        AP.discover?.trHas?.(t, 'cable') && ['cable', 'Bergbahn'],
        AP.discover?.trHas?.(t, 'train') && ['train', 'Bahn'],
        AP.discover?.trHas?.(t, 'bus') && ['bus', 'Bus']
      ].filter(Boolean).slice(0, 3).map(([ic, l]) => `<span class="aic-tr">${AP.ic(ic, 11)}<span>${l}</span></span>`).join('');
      const sub = AP.data.sub ? AP.data.sub(t) : (t.r || t.fromTo || '');
      return `<button class="ai-card ai-vis" data-tour="${AP.esc(t.key)}">
        ${tourNo ? `<span class="aic-num num">${tourNo++}</span>` : ''}<div class="aic-photo ${t.winter ? 'win' : ''}" data-aill="${hp[0].toFixed(4)},${hp[1].toFixed(4)}" data-ainame="${AP.esc(t.name)}" data-aifrom="${AP.esc(t.from || '')}">
          ${aiSketch(t)}
          <span class="aic-badge num">${AP.esc(sacCode)}</span>
        </div>
        <div class="aic-body">
          <div class="grow">
            <b>${AP.esc(t.name)}</b>
            ${sub ? `<span class="aic-sub">${AP.esc(sub)}</span>` : ''}
            <small class="num">${facts}</small>
            ${trIcons ? `<div class="aic-trs">${trIcons}</div>` : ''}
          </div>
          <span class="aic-go">Route ${AP.ic('next', 14)}</span>
        </div>
      </button>`;
    }
    if (kind === 'ort') {
      const [n, la, lo] = arg.split('|').map((x) => x.trim());
      const hasLl = Number.isFinite(+la) && Number.isFinite(+lo) && +lo;
      return `<button class="ai-card ai-vis" data-place="${AP.esc(n)}" data-ll="${+lo || ''},${+la || ''}">
        <div class="aic-photo sight" ${hasLl ? `data-aill="${(+lo).toFixed(4)},${(+la).toFixed(4)}"` : ''} data-ainame="${AP.esc(n)}">
          <span class="aic-badge">Ort & Ausflug</span>
        </div>
        <div class="aic-body"><div class="grow"><b>${AP.esc(n)}</b><small>Auf der Karte & Wetter ansehen</small></div><span class="aic-go">Ansehen ${AP.ic('next', 14)}</span></div>
      </button>`;
    }
    if (kind === 'fotos') {
      const [n, la, lo] = arg.split('|').map((x) => x.trim());
      return `<div class="ai-fotos" data-afll="${(+lo || 0).toFixed(4)},${(+la || 0).toFixed(4)}" data-afname="${AP.esc(n)}"><div class="skeleton" style="height:88px;border-radius:14px"></div></div>`;
    }
    if (kind === 'route') {
      const r = AI.routes[arg.trim()];
      if (!r) return `<div class="ai-card"><span class="aic-ic">${AP.ic('route', 20)}</span><div class="grow"><b>Route</b><small>nicht mehr gespeichert</small></div></div>`;
      const facts = [AP.fmtMin(r.min), AP.fmtKm(r.km), AP.fmtNum(r.up) + ' m ↑', AP.fmtNum(r.dn) + ' m ↓', techTxt(r)].join(' · ');
      const oev = r.ss ? `${AP.ic('train', 13)} Start ${AP.esc(r.ss.name)}${r.ss.d > 150 ? ` (${AP.fmtNum(r.ss.d)} m zu Fuss)` : ''}${r.es && r.es.id !== r.ss.id ? ` · Ziel ${AP.esc(r.es.name)}${r.es.d > 150 ? ` (${AP.fmtNum(r.es.d)} m)` : ''}` : r.loop || r.back ? ' · zurück zum Start' : ''}` : '';
      return `<div class="ai-route" data-rid="${AP.esc(r.id)}">
        <button class="air-map" data-rshow="${AP.esc(r.id)}" aria-label="Auf der Karte zeigen">${routeSvg(r)}<span class="air-tag">${r.loop ? 'Rundtour' : r.back ? 'Hin und zurück' : 'A → B'}${r.marked == null ? '' : ` · ${r.marked}% Wanderweg`}</span></button>
        <div class="air-body"><b>${AP.esc(r.name)}</b><small>${facts}</small>${oev ? `<small class="air-oev">${oev}</small>` : ''}</div>
        <div class="air-btns"><button class="btn sm" data-rshow="${AP.esc(r.id)}">${AP.ic('map', 15)} Auf der Karte</button><button class="btn sm primary" data-rsave="${AP.esc(r.id)}">${AP.ic('route', 15)} Als Tour öffnen</button></div>
      </div>`;
    }
    if (kind === 'notruf') return `<button class="ai-card ai-sos" data-sos="1"><span class="aic-ic">${AP.ic('sos', 20)}</span><div class="grow"><b>Notruf öffnen</b><small>1414, 112 und deine Koordinaten</small></div><span class="aic-go">Öffnen ${AP.ic('next', 14)}</span></button>`;
    if (kind === 'halt') return `<button class="ai-card" data-station="${AP.esc(arg.trim())}"><span class="aic-ic">${AP.ic('train', 20)}</span><div class="grow"><b>${AP.esc(arg.trim())}</b><small>Haltestelle, Abfahrten</small></div><span class="aic-go">Ansehen ${AP.ic('next', 14)}</span></button>`;
    return '';
  }
  function hydrateAiMedia(root, live) {
    if (!root) return;
    // Neue Route aus der Antwort gleich auf der Karte zeigen (am Computer, wo Karte und Chat nebeneinander sind)
    if (live) { const rc = AP.$('.ai-route[data-rid]', root); const r = rc && AI.routes[rc.dataset.rid]; if (r && AI._shown !== r.id) { AI._shown = r.id; AI.showRoute(r, false); } }
    // 1. Echte 500px-Fotos in jede Tour- & Orts-Karte im Chat laden
    AP.$$('.aic-photo[data-ainame]', root).forEach((box) => {
      if (box.dataset.loaded) return;
      box.dataset.loaded = '1';
      const ll = box.dataset.aill ? box.dataset.aill.split(',').map(Number) : null;
      AP.street?.thumbFor?.(ll, box.dataset.ainame, { from: box.dataset.aifrom || '' }).then((url) => {
        if (!url || !box.isConnected || box.querySelector('img')) return;
        const img = document.createElement('img');
        img.src = url; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('ok');
        box.prepend(img);
      });
    });
    // 2. Foto-Galerie-Streifen ({{fotos:...}}) direkt mit echten Bildern aus der Gegend füllen
    AP.$$('.ai-fotos[data-afll]', root).forEach((box) => {
      if (box.dataset.loaded) return;
      box.dataset.loaded = '1';
      const ll = box.dataset.afll.split(',').map(Number);
      if (ll.length === 2 && ll.every(Number.isFinite) && ll[0]) {
        AP.street?.fillStrip?.(box, [ll], `Impressionen · ${box.dataset.afname || 'Gegend'}`);
      }
    });
  }
  // Übersichtskarte für mehrere Touren einer Antwort (nummeriert wie in Entdecken)
  const TCOL = ['#e8590c', '#2563eb', '#16a34a', '#9333ea', '#db2777'];
  function toursMapHtml(keys) {
    const ts = keys.map((k) => AP.data.get?.(k)).filter((t) => t?.g?.length);
    if (ts.length < 2) return '';
    const W = 320, H = 170, P = 18, T = 40, kx = Math.cos((46.8 * Math.PI) / 180);
    const pr = (p) => [p[0] * kx, -Math.log(Math.tan(Math.PI / 4 + (p[1] * Math.PI) / 360)) * (180 / Math.PI)];
    const all = ts.flatMap((t) => t.g.map(pr));
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sc = Math.min((W - 2 * P) / (x1 - x0 || 1e-9), (H - T - P) / (y1 - y0 || 1e-9));
    const ox = (W - (x1 - x0) * sc) / 2, oy = T + (H - T - P - (y1 - y0) * sc) / 2; // oben Platz für die Beschriftung
    const xy = (p) => { const q = pr(p); return [(ox + (q[0] - x0) * sc).toFixed(1), (oy + (q[1] - y0) * sc).toFixed(1)]; };
    const lines = ts.map((t, i) => { const d = 'M' + t.g.map((p) => xy(p).join(',')).join('L'); return `<path d="${d}" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${TCOL[i % 5]}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>`; }).join('');
    const pins = ts.map((t, i) => { const [x, y] = xy(t.g[0]); return `<g transform="translate(${x},${y})"><circle r="10" fill="var(--accent, #1F8A55)" stroke="#fff" stroke-width="2.5"/><text y="4" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">${i + 1}</text></g>`; }).join('');
    return `<button class="ai-ovmap" data-tmap="${AP.esc(ts.map((t) => t.key).join(','))}" aria-label="Alle Touren auf der Karte"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${lines}${pins}</svg><span class="air-tag">${ts.length} Touren · auf der Karte zeigen</span></button>`;
  }
  // SAC-Touren haben Klammern im Schlüssel (sx:{…}), darum darf ein Klammerpaar im Inhalt vorkommen
  let tourNo = 0;
  const md = (rawSrc, last) => {
    const src = ensureTourCards(rawSrc);
    const parts = [], q = [];
    const keys = [...String(src || '').matchAll(/\{\{\s*tour\s*:((?:\{[^{}]*\}|[^{}])*)\}\}/gi)].map((m) => m[1].trim());
    tourNo = keys.length > 1 ? 1 : 0;
    const txt = String(src || '').replace(/\{\{\s*(tour|ort|fotos|halt|route|notruf|fragen)\s*:((?:\{[^{}]*\}|[^{}])*)\}\}/gi, (m, k, a) => { k = k.toLowerCase(); if (k === 'fragen') { q.push(...a.split('|').map((x) => x.trim()).filter(Boolean)); return ''; } parts.push(cardHtml(k, a)); return `\u0000${parts.length - 1}\u0000`; });
    // Antworten aus der App sind deutsch: als ganze Zeile übersetzen, bevor Fettschrift den Satz zerteilt
    const say = (l) => { const m = /^(\s*(?:[-•]|\d+\.)\s+|#+\s+)?([^]*)$/.exec(l); return (m[1] || '') + AP.i18n.t(m[2]); };
    let html = mdText((AP.i18n.get() === 'de' ? txt : txt.split('\n').map((l) => (l.includes('\u0000') ? l : say(l))).join('\n')).replace(/\n{3,}/g, '\n\n').trim()).replace(/(?:<br>)*\u0000(\d+)\u0000(?:<br>)*/g, (m, n) => parts[+n]);
    if (keys.length >= 1) {
      const mp = toursMapHtml(keys);
      if (mp) { const at = html.indexOf('<button class="ai-card'); html = at > 0 ? html.slice(0, at) + mp + html.slice(at) : mp + html; }
      if (last) {
        const ts = keys.map((k) => AP.data.get?.(k)).filter(Boolean);
        if (ts.length) {
          AI.ctx.lastTours = ts;
          try { AP.map.showTours(ts, { numbered: ts }); } catch {}
        }
      }
    }
    tourNo = 0;
    if (last && q.length) html += `<div class="ai-quick">${q.slice(0, 4).map((x) => `<button class="chip" data-q="${AP.esc(x)}">${AP.esc(x)}</button>`).join('')}</div>`;
    return html;
  };
  // Vorschläge passend zum Plan aus Entdecken: gleicher Tag, gleicher Startort
  const planDay = (am) => { const w = AP.trip.when(AP.trip.get().iso); return am ? w : w.replace(/^am /, ''); };
  const planAb = () => { const h = AP.home(); return h ? ` ab ${h.name}` : ''; };
  const SUGGEST = () => AI.ctx.activeTour ? ['Schaffe ich das?', 'Wie wird das Wetter dort?', 'Was soll ich mitnehmen?', 'Mach diese Route kürzer']
    : AP.settings.season === 'winter'
    ? [`Tagesplan für ${planDay()}${planAb()}`, `Wo ist ${planDay(1)} das schönste Wetter?`, 'Wie ist die Schneelage & Lawinengefahr?', 'Was soll ich mitnehmen?']
    : [`Tagesplan für ${planDay()}${planAb()}`, `Wo ist ${planDay(1)} das schönste Wetter?`, 'Gemütliche Rundtour (2–3 h)', 'Schöne Berghütten & spezielle Orte'];

  AI.open = (q, opts = {}) => {
    if (opts.tour) {
      AI.ctx.activeTour = opts.tour;
      AI.ctx.ll = opts.tour.s;
      AI.ctx.region = opts.tour.r || opts.tour.name;
    } else if (opts.place) {
      AI.ctx.activeTour = null;
      AI.ctx.ll = opts.place.ll;
      AI.ctx.region = opts.place.name;
    }
    AP.app.go('ai', q ? { q } : opts.tour ? { tourNew: 1 } : {});
  };
  const SOS = /(?:^|[^a-zäöü])(notfall|notruf|unfall|verletzt|abgestürzt|verschüttet|verirrt|bergrettung|rega|bewusstlos|gebrochen)(?![a-zäöü])|^(hilfe|sos|help)[\s!.]*$/i;
  const modeTxt = () => modeWho() + (AI.mode() === 'local' ? '' : ' Hier antwortet eine KI. Sie kann sich irren, prüfe Wichtiges selber.');
  const modeWho = () => AI.mode() === 'gemini' ? 'Aktive KI: <b>Live-KI</b> mit deinem Google-Schlüssel.' : AI.mode() === 'claude' ? `Aktive KI: <b>${AP.esc((AI.MODELS.find(([id]) => id === AI.model()) || [])[1]?.replace(/ \(.*/, '') || 'Claude')}</b> mit deinem Schlüssel.` : AI.mode() === 'server' ? 'Aktive KI: <b>Claude</b>. Deine Fragen gehen dafür über Netlify an Anthropic (USA).' : AI.srv === null ? 'KI wird verbunden …' : 'Die KI ist gerade nicht erreichbar. Bis dahin bekommst du einfache Antworten aus der App.';
  AI.render = (el, p = {}) => {
    if (!AI.msgs.length) AI.msgs = AP.store.get(KEY, []);
    const showMode = () => { const m = AP.$('#aiMode', el); if (m) m.innerHTML = modeTxt(); AP.$('#aiSet', el)?.classList.toggle('hidden', AI.mode() !== 'local' || AI.srv === null); };
    if (!AI.srv && !AI.key()) AI.probe().then(showMode);
    el.innerHTML = `
      <div class="ai-hero"><div class="row" style="justify-content:space-between;align-items:flex-start"><h1>${AP.ic('spark', 22)} Berg-KI</h1><div class="row" style="gap:6px">${AI.history().length ? `<button class="btn sm ghost" id="aiHist">${AP.ic('clock', 16)} Verlauf</button>` : ''}${AI.msgs.length ? `<button class="btn sm ghost" id="aiNew">${AP.ic('plus', 16)} Neu</button>` : ''}</div></div>
      ${AI.msgs.length ? '' : '<p>Frag einfach so, wie du redest, zum Beispiel <b>«Sonntag mit den Kindern an die Sonne, höchstens 3 Stunden»</b>.</p>'}</div>
      ${AI.msgs.length || AI.ctx.activeTour ? '' : '<div id="aiPlan"></div>'}
      <div class="chat" id="aiChat"></div>
      <div class="ai-status muted" id="aiStatus"></div>
      <button type="button" class="btn sm ghost hidden" id="aiStop" style="margin:4px 0">Abbrechen</button>
      ${AI.ctx.activeTour ? `<div class="ai-about">${AP.ic('route', 15)}<span>Es geht um <b>${AP.esc(AI.ctx.activeTour.name)}</b></span><button type="button" id="aiOff" aria-label="Nicht mehr auf diese Tour beziehen">${AP.ic('close', 14)}</button></div>` : ''}
      <div class="chips" id="aiSug">${AI.msgs.length && !(AI.ctx.activeTour && p.tourNew) ? '' : SUGGEST().map((s) => `<button class="chip">${AP.esc(s)}</button>`).join('')}</div>
      <p class="muted ai-mode"><span id="aiMode">${modeTxt()}</span> <button class="linkbtn" id="aiSet">${AP.ic('lock', 13)} Eigenen KI-Schlüssel eintragen</button></p>
      <form class="ai-input" id="aiForm"><textarea id="aiQ" rows="1" placeholder="${AI.ctx.activeTour ? 'Frag etwas zu dieser Tour' : 'Was hast du vor?'}"></textarea><button class="btn primary" type="submit" aria-label="Senden">${AP.ic('send', 18)}</button></form>`;
    AP.trip.card(AP.$('#aiPlan', el), { go: false, slim: true }); showMode();
    const chat = AP.$('#aiChat', el), inp = AP.$('#aiQ', el);
    const add = (cls, html) => { const d = document.createElement('div'); d.className = 'msg ' + cls; if (/^me/.test(cls) && !AP.i18n.knows(html)) d.setAttribute('translate', 'no'); d.innerHTML = html; chat.appendChild(d); hydrateAiMedia(d); toEnd(); return d; };
    const sc = AP.$('#panelScroll'), toEnd = () => { if (chat.isConnected) sc.scrollTop = 1e9; };
    // Während die Antwort kommt: die eigene Frage bleibt oben, bis man selber blättert
    let follow = true;
    ['wheel', 'touchstart', 'pointerdown'].forEach((ev) => chat.addEventListener(ev, () => { follow = false; }, { passive: true }));
    const toQuestion = () => {
      if (!follow || !chat.isConnected) return;
      const mine = AP.$$('.msg.me', chat).pop(); if (!mine) return toEnd();
      sc.scrollTop = Math.max(0, sc.scrollTop + mine.getBoundingClientRect().top - sc.getBoundingClientRect().top - 14);
    };
    // Bisherige Unterhaltung anzeigen
    const lastBot = AI.msgs.map((m, k) => (m.role === 'assistant' && (m.content || []).some((b) => b.type === 'text' && b.text) ? k : -1)).reduce((a, b) => Math.max(a, b), -1);
    AI.msgs.forEach((m, k) => {
      if (m.role === 'user') { const t = userText(m); if (t) add('me', AP.esc(t)); }
      if (m.role === 'assistant') { const t = (m.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''); if (t) add('bot', md(t, k === lastBot)); }
    });
    // Antwort läuft noch (man war kurz auf einer anderen Seite): Frage und Punkte wieder zeigen
    if (AI.busy && AI._pend) { if (userText(AI.msgs[AI.msgs.length - 1] || {}) !== AI._pend) add('me', AP.esc(AI._pend)); add('bot typing', '<span class="dots"><i></i><i></i><i></i></span>'); AP.$('#aiSug', el).innerHTML = ''; }
    // Beim Öffnen: die letzte Frage mit ihrer Antwort von oben, nicht nur deren Ende
    if (AI.msgs.length && !p.q) requestAnimationFrame(() => { if (follow) toQuestion(); });
    const off = AP.$('#aiOff', el); if (off) off.onclick = () => { delete AI.ctx.activeTour; AI.render(el); };
    // Karten und Antwortknöpfe im Chat (inkl. Hover-Vorschau auf der Karte & sanftes Zurückkehren zur Übersicht!)
    let aiHoverKey = null, aiHoverT = 0, aiBaseCam = null;
    const aiRestoreCam = () => {
      aiHoverKey = null;
      AP.map.hlTour(null);
      if (AI.ctx.lastTours?.length && AP.map.gl && !AP.map.noGL) {
        const pts = AI.ctx.lastTours.flatMap((t) => [t.s, t.e].filter(Boolean));
        if (pts.length) { AP.map.fit(pts, { maxZoom: 11.8, duration: 850, pad: 24 }); aiBaseCam = null; return; }
      }
      if (aiBaseCam && AP.map.gl && !AP.map.noGL) {
        const c = aiBaseCam; aiBaseCam = null;
        AP.map.gl.easeTo({ ...c, duration: 850 });
      }
    };
    chat.addEventListener('mouseover', (e) => {
      const card = e.target.closest('.ai-card[data-tour]');
      if (!card) {
        if (aiHoverKey) { clearTimeout(aiHoverT); aiHoverT = setTimeout(aiRestoreCam, 150); }
        return;
      }
      const key = card.dataset.tour;
      if (key === aiHoverKey) { clearTimeout(aiHoverT); return; }
      clearTimeout(aiHoverT);
      const t = AP.data.get?.(key);
      if (!t || !AP.map.gl || AP.map.noGL) return;
      if (!aiHoverKey && !aiBaseCam) {
        aiBaseCam = { center: AP.map.gl.getCenter(), zoom: AP.map.gl.getZoom(), pitch: AP.map.gl.getPitch(), bearing: AP.map.gl.getBearing() };
      }
      aiHoverKey = key;
      AP.map.hlTour(t);
      const pts = t.g?.length ? t.g : [t.s, t.e].filter(Boolean);
      AP.map.fitRoute(pts, { duration: 920 });
    });
    chat.addEventListener('mouseleave', () => {
      if (aiHoverKey) { clearTimeout(aiHoverT); aiHoverT = setTimeout(aiRestoreCam, 150); }
    });
    chat.addEventListener('click', (e) => {
      const tm = e.target.closest('[data-tmap]');
      if (tm) {
        const ts = tm.dataset.tmap.split(',').map((k) => AP.data.get(k)).filter(Boolean);
        AI.ctx.lastTours = ts;
        AP.map.clearRoute?.(); AP.map.showTours(ts, { numbered: ts });
        if (!AP.wide()) AP.panel.set('peek');
        setTimeout(() => AP.map.fit(ts.flatMap((t) => t.g), { maxZoom: 12.2, duration: 920, pad: 24 }), 40);
        return;
      }
      const rb = e.target.closest('[data-rshow],[data-rsave]');
      if (rb) {
        const r = AI.routes[rb.dataset.rshow || rb.dataset.rsave];
        if (!r) return AP.toast('Route nicht mehr gespeichert');
        if (rb.dataset.rshow) { AI.showRoute(r, true); return; }
        rb.disabled = true;
        AI.saveRoute(r).then((t) => { AP.toast(`«${t.name}» bei «Profil» gespeichert`); AP.tour.open(t.key); }).catch((er) => { rb.disabled = false; AP.toast(er.message || 'Speichern ging nicht'); });
        return;
      }
      const c = e.target.closest('.ai-card, .ai-quick .chip'); if (!c) return;
      if (c.dataset.sos) { AP.sos.open(); return; }
      if (c.dataset.q) { AP.$$('.ai-quick', chat).forEach((x) => x.remove()); send(c.dataset.q); return; }
      if (c.dataset.tour) { clearTimeout(aiHoverT); aiHoverKey = null; aiBaseCam = null; AP.data.loadFor(c.dataset.tour).then(() => AP.tour.open(c.dataset.tour)); return; }
      if (c.dataset.station) { AP.transit.search(c.dataset.station).then((r) => { const s0 = r[0]; if (s0) AP.app.go('station', { id: s0.id, name: s0.name, ll: s0.ll }); else AP.toast('Haltestelle nicht gefunden'); }); return; }
      if (c.dataset.place) {
        const ll = c.dataset.ll.split(',').map(Number);
        if (ll.length === 2 && ll.every(Number.isFinite) && ll[0]) { AP.app.go('place', { ll, name: c.dataset.place }); return; }
        AP.search.query(c.dataset.place).then((r) => { const x = r.find((y) => y.ll); if (x) AP.app.go('place', { ll: x.ll, name: x.name }); else AP.toast('Ort nicht gefunden'); });
      }
    });
    const ui = {
      bot: () => add('bot typing', '<span class="dots"><i></i><i></i><i></i></span>'),
      update: (b, t) => { b.classList.remove('typing'); AP.$$('.ai-quick', chat).forEach((x) => x.remove()); b.innerHTML = md(t, true); hydrateAiMedia(b, true); toQuestion(); },
      remove: (b) => b.remove(),
      // Die KI kann die Ansicht selber wechseln (z. B. Radar öffnen): dann gibt es das Feld nicht mehr
      status: (s) => { const x = AP.$('#aiStatus', el); if (x) x.textContent = s; }
    };
    const stopB = AP.$('#aiStop', el); if (stopB) { stopB.onclick = () => AI.stop(); stopB.classList.toggle('hidden', !AI.busy); }
    const send = async (q) => {
      q = q.trim();
      if (AI.busy && SOS.test(q)) { AI.stop(); AP.sos.open(); return; } // Notfall wartet nie auf eine laufende Antwort
      if (!q || AI.busy) return;
      if (!SOS.test(q) && AP.pro && !AP.pro.isPro() && !AP.pro.useAi()) {
        AP.pro.open('ai', () => send(q));
        return;
      }
      AI.busy = true; AI._pend = q; follow = true;
      try { await answer(q); }
      finally {
        AI.busy = false; AI._pend = null;
        showMode();
        if (!chat.isConnected && AP.app.view === 'ai') AI.render(AP.$('#view'));
      }
    };
    const noRepeat = (q, a) => a.replace(/\{\{fragen:([^}]*)\}\}/, (m, l) => { const n = (x) => x.toLowerCase().replace(/[^a-zäöü0-9]/g, ''); const k = l.split('|').filter((x) => n(x) !== n(q)); return k.length ? `{{fragen:${k.join('|')}}}` : ''; });
    const keepMsg = (q, a) => {
      AI.msgs.push({ role: 'user', content: q }, { role: 'assistant', content: [{ type: 'text', text: a }] });
      AP.store.set(KEY, AI.msgs.slice(-40));
      AI.chatId ||= 'c' + Date.now().toString(36); AP.store.set('aiChatId', AI.chatId); AI.archive();
    };
    const answer = async (q) => {
      AP.$('#aiSug', el).innerHTML = '';
      add('me', AP.esc(q));
      inp.value = ''; inp.style.height = '';
      // Notfall geht immer vor, mit jeder KI und ohne Netz
      if (SOS.test(q)) {
        const a = `**Bei einem Notfall sofort anrufen: Rega 1414 oder 112.**\n{{notruf:1}}\nDort stehen auch deine Koordinaten zum Vorlesen. Bleibt zusammen, schützt euch vor Kälte und Wind und lasst das Telefon frei.${/^(hilfe|help)/i.test(q) ? '\nSuchst du Hilfe zur App? Dann frag mich einfach, was du unternehmen möchtest.\n{{fragen:Was kannst du?|Wo ist heute das schönste Wetter?}}' : ''}`;
        keepMsg(q, a); ui.update(ui.bot(), a);
        return;
      }
      // Nur ohne Internet oder ohne KI-Server: einfache Antworten aus der App, und das auch sagen
      if (!AI.key() && !AI.srv && navigator.onLine !== false) { ui.status('Verbinde mit der KI …'); await AI.probe(); ui.status(''); }
      if (AI.mode() === 'free' || navigator.onLine === false) {
        const b = ui.bot();
        ui.status('Prüfe Wetter, Orte und Touren …');
        let loc = '';
        try {
          if (/^(hallo|hoi|hi|hey|sali|grüezi|servus|moin|guten\s+(morgen|tag|abend)|wie\s+geht|was\s+kannst\s+du)[\s!?.]*$/i.test(q)) {
            loc = hello();
          } else {
            loc = await AI.local(q);
          }
        } catch (err) {
          console.warn('AI.local:', err);
          loc = `${navigator.onLine === false ? 'Du bist gerade offline, darum konnte ich das nicht nachsehen.' : 'Das konnte ich gerade nicht nachsehen.'} Sag mir, **wo** (zum Beispiel Zentralschweiz oder Wallis) und **wie lange** du unterwegs sein möchtest.\n{{fragen:Wo ist heute das schönste Wetter?|Tagesplan fürs Wochenende|Gemütliche Rundtour (2–3 h)|Schnee & Nebel prüfen}}`;
        }
        ui.status('');
        if (!loc) loc = `Sag mir eine Region oder ein Ziel und wie lange du unterwegs sein möchtest. Dann suche ich passende Touren.\n{{fragen:Wo ist heute das schönste Wetter?|Tagesplan fürs Wochenende|Schöne Orte & Seen}}`;
        loc = noRepeat(q, loc);
        loc = `*${navigator.onLine === false ? 'Ohne Internet' : 'Die KI ist gerade nicht erreichbar'}: einfache Antwort aus der App.*${AP.i18n.get() === 'de' ? '' : ' Ohne KI versteht die App nur Fragen auf Deutsch. Am besten tippst du auf einen Vorschlag.'}\n\n${loc}`;
        keepMsg(q, loc);
        ui.update(b, loc);
        return;
      }
      try { await AI.ask(q, ui); }
      catch (e) {
        AP.$$('.msg.typing', chat).forEach((x) => x.remove());
        if (e?.user) { add('bot err', 'Abgebrochen.'); return; }
        // Live-KI ging nicht: sagen warum, und die Berg-KI antwortet trotzdem
        console.warn('KI:', e.message);
        const eb = add('bot err', AP.esc(e.message)); ui.status('Suche in der App nach …');
        const loc = await AI.local(q).catch(() => ''); ui.status('');
        if (loc) eb.append(' Hier eine einfache Antwort aus der App:');
        if (loc) { keepMsg(q, loc); add('bot', md(loc, true)); }
        toQuestion();
      }
    };
    AP.$('#aiForm', el).onsubmit = (e) => { e.preventDefault(); send(inp.value); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(inp.value); } });
    inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; });
    AP.$$('#aiSug .chip', el).forEach((b) => (b.onclick = () => send(AP.i18n.src(b))));
    const nw = AP.$('#aiNew', el); if (nw) nw.onclick = () => { AI.archive(); AI.msgs = []; AI.chatId = null; AP.store.set('aiChatId', null); AI.ctx = {}; AP.store.set(KEY, []); AI.render(el); };
    const hb = AP.$('#aiHist', el);
    if (hb) hb.onclick = () => {
      const h = AI.history();
      const day = (t) => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? 'heute ' + AP.fmtTime(d) : d.toLocaleDateString('de-CH', { day: 'numeric', month: 'short' }) + ' ' + AP.fmtTime(d); };
      AP.modal(`<h2 style="margin:0 0 8px">Verlauf</h2><p class="muted" style="margin:0 0 10px">Frühere Gespräche mit der KI. Antippen zum Weiterreden.</p>
        <div class="ai-hist">${h.map((x) => `<div class="aih-row"><button class="aih" data-h="${AP.esc(x.id)}"><b>${AP.esc(x.title)}</b><small>${day(x.t)} · ${x.msgs.filter((m) => m.role === 'user' && userText(m)).length} Fragen</small></button><button class="aih-del" data-del="${AP.esc(x.id)}" aria-label="Gespräch löschen">${AP.ic('close', 16)}</button></div>`).join('')}</div>
        <div class="row" style="gap:8px;margin-top:12px"><button class="btn ghost grow" data-close>Schliessen</button></div>`, (c, close) => {
        c.addEventListener('click', (e) => {
          const d = e.target.closest('[data-del]');
          if (d) {
            const all = AI.history(), at = all.findIndex((y) => y.id === d.dataset.del), gone = all[at], row = d.closest('.aih-row'), next = row.nextSibling, par = row.parentNode;
            AP.store.set(HIST, all.filter((y) => y.id !== d.dataset.del)); row.remove();
            AP.toast('Gespräch gelöscht. Antippen holt es zurück.', 6000, () => { const l = AI.history(); if (!gone || l.some((y) => y.id === gone.id)) return; l.splice(Math.max(0, at), 0, gone); AP.store.set(HIST, l); if (par.isConnected) par.insertBefore(row, next?.isConnected ? next : null); });
            return;
          }
          const b = e.target.closest('[data-h]'); if (!b) return;
          const x = AI.history().find((y) => y.id === b.dataset.h); if (!x) return;
          AI.archive();
          AI.msgs = x.msgs.slice(); AI.chatId = x.id; AP.store.set('aiChatId', x.id); AI.ctx = {}; AP.store.set(KEY, AI.msgs);
          close(); AI.render(el);
        });
      });
    };
    AP.$('#aiSet', el).onclick = () => AI.settings(() => AI.render(el));
    // Frage aus der Suche oder einer Tour nur einmal stellen, nicht nochmals beim Zurückkommen
    if (p.q) {
      const q = p.q;
      if (AP.app.view === 'ai') { AP.app.params = {}; try { history.replaceState({ ...(history.state || {}), params: {} }, '', '#ai'); } catch {} }
      send(q);
    }
  };

  // ---------- Einstellungen: KI (optional kostenloser Google AI Studio Schlüssel AIza…) ----------
  AI.settings = (done) => {
    const k = AI.key();
    AP.modal(`<h2 style="margin:0 0 6px">KI-Einstellungen</h2>
      <p class="muted" style="margin:0 0 12px">Die KI geht ohne Schlüssel, sie hat aber ein Budget pro Tag und Monat. Mit einem eigenen Schlüssel gibt es diese Grenze nicht, und du kannst ein grösseres Modell wählen.</p>
      <label class="muted" style="font-size:13px" for="aiKeyIn">Schlüssel von Google AI Studio (AIza…) oder Claude (sk-ant-…)</label>
      <input id="aiKeyIn" class="search" type="password" autocomplete="off" placeholder="AIza…" value="${AP.esc(k)}" style="width:100%;margin:4px 0 6px">
      <p class="muted" style="font-size:12px;margin:0 0 12px">Einen Google-Schlüssel mit Gratis-Kontingent gibt es auf <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a>. Claude kostet pro Anfrage. Der Schlüssel bleibt nur auf diesem Gerät gespeichert. Mit Schlüssel gehen deine Fragen an den Anbieter.</p>
      <div id="aiModelBox"></div>
      <div class="row" style="gap:8px"><button class="btn primary grow" id="aiKeySave">Speichern</button>${k ? '<button class="btn ghost" id="aiKeyDel">Entfernen</button>' : ''}<button class="btn ghost" data-close>Abbrechen</button></div>`, (c, close) => {
      const box = AP.$('#aiModelBox', c), kin = AP.$('#aiKeyIn', c), sv = AP.$('#aiKeySave', c);
      const models = () => {
        const v = kin.value.trim();
        if (!/^(AIza|sk-ant-)/.test(v)) { box.innerHTML = ''; return; }
        const kind = v.slice(0, 4); if (box.dataset.kind === kind && box.innerHTML) return; box.dataset.kind = kind;
        const list = AI.modelsFor(v), cur = AP.store.get('aiModel', '');
        box.innerHTML = `<label class="muted" style="font-size:13px" for="aiModelIn">Modell</label><select id="aiModelIn" class="search" style="width:100%;margin:4px 0 12px">${list.map(([id, n]) => `<option value="${id}"${id === cur ? ' selected' : ''}>${AP.esc(n)}</option>`).join('')}</select>`;
      };
      models(); kin.addEventListener('input', models);
      // Schlüssel kurz prüfen (kostet nichts), damit man es gleich merkt und nicht erst bei der ersten Frage
      const check = async (v) => {
        try {
          const r = /^AIza/.test(v) ? await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': v } })
            : await fetch('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': v, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
          return [400, 401, 403].includes(r.status) ? 'nein' : r.ok ? 'ja' : 'offen';
        } catch { return 'offen'; }
      };
      sv.onclick = async () => {
        const v = kin.value.trim();
        if (v && !/^(AIza|sk-ant-)/.test(v)) { AP.toast('Schlüssel beginnt mit AIza (Google) oder sk-ant- (Claude)'); return; }
        let ok = '';
        if (v) {
          sv.disabled = true; sv.textContent = 'Wird geprüft …';
          ok = await check(v);
          sv.disabled = false; sv.textContent = 'Speichern';
          if (ok === 'nein') { AP.toast('Dieser Schlüssel wird nicht angenommen. Bitte nochmals kopieren.', 4500); return; }
        }
        AP.store.set('aiModel', AP.$('#aiModelIn', c)?.value || '');
        AP.store.set('aiKey', v); AI._gm = null;
        close();
        AP.toast(!v ? 'Eingebaute KI aktiv' : ok === 'ja' ? 'Schlüssel geprüft, die KI ist an' : 'Gespeichert. Prüfen ging gerade nicht (kein Netz)');
        done && done();
      };
      const del = AP.$('#aiKeyDel', c); if (del) del.onclick = () => { AP.store.set('aiKey', ''); AP.store.set('aiModel', ''); close(); AP.toast('Schlüssel entfernt'); done && done(); };
    });
  };
})();
