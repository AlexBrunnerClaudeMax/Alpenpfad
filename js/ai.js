/* KI-Assistent. Läuft ohne eigenen Server direkt im Browser:
   - Gratis: Pollinations.ai (ohne Konto, ohne Schlüssel)
   - Claude (Anthropic): mit eigenem API-Schlüssel, der nur auf diesem Gerät gespeichert wird
   - Claude über den eigenen Server (/api/ai, Netlify-Funktion), wenn er eingerichtet ist.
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
  // Anfrage-Einstellungen passend zum Modell: Rückfall-Modell auf dem Server nur bei Opus/Sonnet/Fable 5.x, Denken und Aufwand nur bei 5.x
  AI.reqOpts = (model) => {
    const five = /^claude-(opus|sonnet|fable|haiku)-5/.test(model);
    const fb = /^claude-(opus|sonnet|fable)-5/.test(model);
    return {
      ...(fb ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
      ...(five ? { thinking: { type: 'adaptive' }, output_config: { effort: 'low' } } : {}),
      tools: five ? TOOL_DEFS : TOOL_DEFS.map((t) => (t.name === 'web_search' ? { ...t, type: 'web_search_20250305' } : t))
    };
  };
  const FREE_URL = 'https://text.pollinations.ai/openai';
  AI.key = () => AP.store.get('aiKey', '') || '';
  // Eigener Server: einmal pro Sitzung nachsehen, ob /api/ai läuft und eingerichtet ist
  AI.srv = null;
  AI.probe = () => (AI._probe ||= (async () => {
    if (!/^https?:$/.test(location.protocol)) return (AI.srv = false);
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch('api/ai', { method: 'GET', signal: ctl.signal, cache: 'no-store' }); clearTimeout(to);
      const d = r.ok && /json/.test(r.headers.get('content-type') || '') ? await r.json() : null;
      return (AI.srv = !!(d?.ok && d.configured));
    } catch { return (AI.srv = false); }
  })());
  AI.mode = () => {
    const k = AI.key();
    if (/^AIza/.test(k)) return 'gemini';
    if (/^sk-ant-/.test(k)) return 'claude';
    return AI.srv ? 'server' : 'free';
  };

  const SYSTEM = `Du bist die persönliche Berg-KI der App «All in Alps». Du hilfst beim Planen von Wanderungen, Winterwanderungen, Schneeschuhtouren, Skitagen und Ausflügen in der Schweiz.
Sprache: Schweizer Hochdeutsch (immer «ss», nie das deutsche Eszett), Du-Form, freundlich und gesprächig wie ein erfahrener Bergführer, aber kurz: höchstens 5 Sätze oder eine kurze Liste, keine Tabellen.
So führst du das Gespräch:
1. Fehlen wichtige Angaben (Tag, wie lange, wie fit, Region, mit Kindern/Hund, ÖV oder Auto), stelle zuerst eine kurze Rückfrage, statt gleich Touren aufzuzählen. Höchstens eine Rückfrage pro Antwort.
2. Hast du genug Angaben, schlage 2 bis 3 passende Touren vor, je mit einem Satz, warum sie passen. Frag danach, welche der Nutzer genauer ansehen möchte oder ob du etwas anpassen sollst.
3. Öffne nie selbst eine Seite. Zeig Touren, Orte, Haltestellen und Fotos visuell als Karten im Chat – lieber zu viele als zu wenige Bilder! Schreibe dazu auf eine eigene Zeile: {{tour:SCHLÜSSEL}} für eine visuelle Tour-Fotokarte, {{ort:Name|Breite|Länge}} für eine visuelle Orts-Fotokarte, {{fotos:Name|Breite|Länge}} für eine Foto-Galerie aus der Gegend, {{halt:Name}} für eine Haltestelle, {{route:ID}} für eine selbst geplante Route mit Karte.
4. Eigene Routen: Wünscht der Nutzer eine bestimmte Strecke, ein Zwischenziel, eine Hütte unterwegs, eine Rundtour ab einem Ort oder eine Änderung an einer Tour (kürzer, über X, ohne Y), plane sie mit plan_route genau auf den Wanderwegen und zeige sie mit {{route:ID}} auf eigener Zeile. Sag danach klar, wie die Tour abläuft: Anreise (Zug, Bus, Bergbahn oder Auto) zur Start-Haltestelle, die Wanderung selbst, und die Rückreise ab der Ziel-Haltestelle. Prüfe bei Bedarf die Verbindung mit connections.
5. Du kannst die ganze App bedienen (app_action): Wetter-Ebenen, Kartenart, 3D, Saison, Orte zeigen, Wetter oder Touren öffnen. Mach es direkt, wenn der Nutzer etwas sehen will.
7. Abwechslung: Schlage nie zweimal dieselbe Tour vor, ausser der Nutzer fragt danach. Nenne bei neuen Wünschen andere Touren als vorher und begründe kurz den Unterschied.
8. Beende jede Antwort mit 2 bis 4 kurzen Antwortvorschlägen für den Nutzer auf einer eigenen Zeile: {{fragen:Vorschlag 1|Vorschlag 2|Vorschlag 3}} (je höchstens 5 Wörter).
Daten: In <app_daten> stehen bereits Touren und Wetter, die die App zur Frage gefunden hat. Nutze sie zuerst. Brauchst du mehr, nimm die Werkzeuge. Erfinde nie Gehzeiten, Fahrpläne, Wetter- oder Schneewerte: hole sie oder sage, dass du es nicht weisst. Beliebte Klassiker (beliebt=true) zuerst empfehlen. Für aktuelle Infos aus dem Netz (Öffnungszeiten, Bahnbetrieb, Hüttenöffnung) darfst du die Websuche nutzen und nennst kurz die Quelle.
Sicherheit geht vor: Bei Gewitter, Sturm, Lawinenstufe 3 oder höher, Dunkelheit oder hochalpinem Gelände warnst du klar und schlägst eine sichere Alternative vor. Im Notfall: Rega 1414, Notruf 112.`;
  const SYSTEM_FREE = SYSTEM.replace(/ Für aktuelle Infos aus dem Netz[^\n]*?Quelle\./, ' Für aktuelle Infos aus dem Netz (Öffnungszeiten, Bahnbetrieb) verweise auf die offizielle Website.');

  const TOOL_DEFS = [
  { name: 'search_tours', description: 'Sucht Touren im Katalog der App: beliebte Klassiker (beliebt=true, zuerst empfehlen), offizielle SchweizMobil-Routen, Geowege, Winter- und SAC-Touren. Gibt Schlüssel, Name, Gehzeit, Länge, Auf-/Abstieg, höchsten Punkt, Rundtour ja/nein und Start-Haltestelle zurück.',
    input_schema: { type: 'object', properties: {
      near: { type: 'string', description: 'Ort oder Region, in deren Nähe die Tour starten soll, z. B. "Grindelwald" oder "Berner Oberland". Leer = ab Startort des Nutzers.' },
      radius_km: { type: 'number', description: 'Suchradius um near in km (Standard 25)' },
      season: { type: 'string', enum: ['summer', 'winter'], description: 'summer = Wandern, winter = Winterwandern und Schneeschuh' },
      kind: { type: 'string', enum: ['any', 'hike', 'winterhike', 'snowshoe', 'skitour'], description: 'skitour = SAC-Skitouren (nur für Erfahrene mit Lawinenausrüstung)' },
      loop_only: { type: 'boolean' }, max_minutes: { type: 'number' }, min_minutes: { type: 'number' }, max_ascent_m: { type: 'number' }, min_top_m: { type: 'number' },
      text: { type: 'string', description: 'Text im Namen, z. B. "See" oder "Panorama"' }, limit: { type: 'number' } }, required: [] } },
  { name: 'tour_details', description: 'Details zu einer Tour aus search_tours: Höhenprofil-Kennzahlen, Start/Ziel-Haltestellen, Rundtour, Link.',
    input_schema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'find_place', description: 'Findet Orte, Gipfel, Seen, Adressen, Haltestellen und Ausflugsziele in der Schweiz und gibt Koordinaten zurück.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'weather', description: 'Wetterprognose (MeteoSchweiz-Modell) für einen Ort und Tag: Symbol, Temperaturen, Regen, Wind, Nullgradgrenze, Sonne, stündlich 6–21 Uhr. Bis 16 Tage voraus.',
    input_schema: { type: 'object', properties: { place: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' }, elevation_m: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD, Standard heute' } }, required: [] } },
  { name: 'connections', description: 'ÖV-Verbindungen (SBB-Fahrplan, alle Transportunternehmen) zwischen zwei Haltestellen oder Orten.',
    input_schema: { type: 'object', properties: { from: { type: 'string', description: 'Leer = Startort des Nutzers' }, to: { type: 'string' }, date: { type: 'string' }, time: { type: 'string', description: 'HH:MM' }, arrival: { type: 'boolean' } }, required: ['to'] } },
  { name: 'departures', description: 'Nächste Abfahrten an einer Haltestelle.', input_schema: { type: 'object', properties: { station: { type: 'string' } }, required: ['station'] } },
  { name: 'snow_and_avalanche', description: 'Gemessene Schneehöhe der nächsten MeteoSchweiz-Stationen (live) und Lawinengefahrenstufe des SLF für einen Ort.',
    input_schema: { type: 'object', properties: { place: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } }, required: [] } },
  { name: 'plan_route', description: 'Plant eine eigene Wanderroute genau auf echten Wanderwegen (wie selber planen): über beliebige Orte, Gipfel, Hütten, Seen oder Haltestellen. Gibt Länge, Gehzeit, Auf-/Abstieg, Schwierigkeit (T1–T6), Anteil markierter Wanderwege und die ÖV-Haltestellen an Start und Ziel zurück. Nutze es, wenn der Nutzer eine Route nach eigenem Wunsch will (z. B. "von Wengen über die Kleine Scheidegg nach Grindelwald", "Rundtour ab Kandersteg zum Oeschinensee", "diese Tour, aber über die Hütte X"). Zeig das Ergebnis mit {{route:ID}}.',
    input_schema: { type: 'object', properties: {
      via: { type: 'array', items: { type: 'string' }, description: 'Punkte der Reihe nach: Start, Zwischenziele, Ziel. Namen (z. B. "Wengen", "Männlichen", "Kleine Scheidegg") oder "Breite,Länge". Bei nur einem Punkt startet die Route am Startort des Nutzers.' },
      roundtrip: { type: 'boolean', description: 'true = am Ende zurück zum Start (Rundtour)' },
      back: { type: 'boolean', description: 'true = auf dem gleichen Weg zurück (hin und zurück)' },
      name: { type: 'string', description: 'kurzer Name der Route (optional)' } }, required: ['via'] } },
  { name: 'app_action', description: 'Steuert die App direkt: Wetter-Ebenen auf der Karte (Regenradar, Wolken, Nebel, Schneehöhe, Lawinen, Webcams) ein/aus, Kartenart (Luftbild/Landeskarte/modern), 3D, Sommer/Winter, einen Ort auf der Karte zeigen, Wetter-Seite oder eine Tour öffnen. Nutze es, wenn der Nutzer etwas sehen will («zeig mir das Radar», «Wolken über dem Wallis», «3D an», «öffne die Tour …»). Sag danach in einem Satz, was du gemacht hast.',
    input_schema: { type: 'object', properties: {
      layer: { type: 'string', enum: ['radar', 'clouds', 'fog', 'snow', 'avalanche', 'webcams', 'none'] },
      base: { type: 'string', enum: ['photo', 'map', 'modern'] }, three_d: { type: 'boolean' }, season: { type: 'string', enum: ['summer', 'winter'] },
      place: { type: 'string', description: 'Ort, der gezeigt werden soll (oder für Ebene/Wetter)' },
      open: { type: 'string', enum: ['weather', 'tour', 'place'] }, tour_key: { type: 'string' }, tour_name: { type: 'string' } }, required: [] } },
  { name: 'sights', description: 'Sehenswürdigkeiten und Ausflugsziele (Wasserfälle, Schluchten, Seen, Aussicht, Kultur) in der Nähe eines Ortes oder einer Region.',
    input_schema: { type: 'object', properties: { near: { type: 'string' }, radius_km: { type: 'number' } }, required: ['near'] } },
  { type: 'web_search_20260318', name: 'web_search', max_uses: 3, user_location: { type: 'approximate', country: 'CH', timezone: 'Europe/Zurich' } }
];

  // ---------- Werkzeuge ----------
  async function where(input) {
    if (Number.isFinite(input.lat) && Number.isFinite(input.lon)) return { ll: [input.lon, input.lat], name: input.place || `${input.lat.toFixed(3)}, ${input.lon.toFixed(3)}` };
    const q = input.place || input.near;
    if (q) {
      const r = (await AP.search.query(q)).find((x) => x.ll);
      if (r) return { ll: r.ll, name: r.name };
      throw new Error(`Ort «${q}» nicht gefunden`);
    }
    const o = AP.home() || (AP.map.me && { ll: AP.map.me.ll, name: 'Standort' });
    if (o) return { ll: o.ll, name: o.name };
    throw new Error('Kein Ort angegeben und kein Startort gesetzt');
  }
  const tourBrief = (t, d) => ({ key: t.key, name: t.name, route: t.fromTo, gehzeit_min: AP.data.time(t), km: +t.km.toFixed(1), aufstieg_m: t.up, abstieg_m: t.dn, hoechster_punkt_m: t.max, rundtour: !!t.loop, hin_und_zurueck: !!t.back, quelle: t.src, beliebt: t.l === 'kl', ...(t.desc && t.l === 'kl' ? { beschreibung: t.desc } : {}), art: t.kind, start_haltestelle: t.ss?.name || null, ...(d != null ? { distanz_km: +(d / 1000).toFixed(1) } : {}) });

  const TOOLS = {
    async search_tours(i) {
      await AP.data.ready;
      // alle Kataloge: Sommer, Winter und Skitouren (lädt nach, was noch fehlt)
      await AP.data.all.catch(() => {});
      const season = i.season || (i.kind === 'skitour' || i.kind === 'snowshoe' || i.kind === 'winterhike' ? 'winter' : AP.settings.season);
      const c = await where(i).catch(() => null);
      const R = (i.radius_km || 25) * 1000;
      let list = AP.data.tours.filter((t) => (season === 'winter') === t.winter);
      if (i.kind && i.kind !== 'any') list = list.filter((t) => t.kind === i.kind);
      if (i.loop_only) list = list.filter((t) => t.loop);
      if (i.max_minutes) list = list.filter((t) => AP.data.time(t) <= i.max_minutes);
      if (i.min_minutes) list = list.filter((t) => AP.data.time(t) >= i.min_minutes);
      if (i.max_ascent_m) list = list.filter((t) => t.up <= i.max_ascent_m);
      if (i.min_top_m) list = list.filter((t) => (t.max || 0) >= i.min_top_m);
      if (i.text) { const q = i.text.toLowerCase(); list = list.filter((t) => (t.name + ' ' + t.fromTo).toLowerCase().includes(q)); }
      let out = c ? list.map((t) => ({ t, d: AP.dist(c.ll, t.s) })).filter((o) => o.d <= R).sort((a, b) => (b.t.loop - a.t.loop) * 3000 + ((b.t.l === 'kl') - (a.t.l === 'kl')) * 6000 + a.d - b.d) : list.map((t) => ({ t, d: null }));
      out = out.slice(0, Math.min(i.limit || 8, 15));
      return { bezug: c?.name || null, anzahl_gefunden: out.length, touren: out.map((o) => tourBrief(o.t, o.d)) };
    },
    async tour_details(i) {
      await AP.data.ready;
      await AP.data.loadFor(i.key).catch(() => {});
      const t = AP.data.get(i.key);
      if (!t) throw new Error('Tour nicht gefunden');
      await AP.tour.stops(t);
      return { ...tourBrief(t), tiefster_punkt_m: t.mn, ziel_haltestelle: t.es?.name || null, start_zu_fuss_m: t.ss?.d ?? null, kondition: t.effortText, schwierigkeit: t.tech || null, info: AP.tour.url(t), start_koordinaten: t.s };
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
      const [st, ava] = await Promise.all([AP.snow.near(c.ll, 3, 40).catch(() => []), AP.avalanche.at(c.ll).catch(() => null)]);
      return { ort: c.name, schneehoehe_messstationen: st.map((s) => ({ station: s.name, hoehe_m: s.ele, schnee_cm: s.cm, neuschnee_24h_cm: s.fresh ?? null, distanz_km: +s.d.toFixed(1) })), lawinengefahr: ava ? { stufe: ava.r?.n, text: ava.r?.label } : 'kein Bulletin oder nicht erreichbar' };
    },
    async app_action(i) { return AI.act(i); },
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
  async function brouterVia(lls) {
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
    const rt = { id, name: nm.slice(0, 90), c, ele: ok ? ele : null, km: +km.toFixed(2), up: Math.round(cl.up), dn: Math.round(cl.dn), min: AP.plan.din(km, cl.up, cl.dn), max: hs.length ? Math.round(Math.max(...hs)) : null, mn: hs.length ? Math.round(Math.min(...hs)) : null, T: r.T, marked: Math.round(r.marked * 100), hard: Math.round(r.hard * 100), loop: !!roundtrip, back: !!back, ss: ss || null, es: roundtrip || back ? ss || null : es || null, via: pts.map((p) => p.name), vpts: pts.map((p) => ({ ll: p.ll, name: p.name })) };
    AI.routes[id] = rt;
    // nur die letzten 12 merken (für den Chat-Verlauf)
    const keep = Object.values(AI.routes).slice(-12); AI.routes = Object.fromEntries(keep.map((x) => [x.id, x]));
    try { AP.store.set('aiRoutes', AI.routes); } catch {}
    return rt;
  };
  const routeBrief = (r) => ({ route_id: r.id, name: r.name, km: +r.km.toFixed(1), gehzeit_min: r.min, aufstieg_m: r.up, abstieg_m: r.dn, hoechster_punkt_m: r.max, schwierigkeit: 'T' + r.T, anteil_markierte_wanderwege_prozent: r.marked, anteil_hartbelag_prozent: r.hard, rundtour: r.loop, start_haltestelle: r.ss?.name || null, start_haltestelle_zu_fuss_m: r.ss?.d ?? null, ziel_haltestelle: r.es?.name || null, ziel_haltestelle_zu_fuss_m: r.es?.d ?? null, anzeigen_mit: `{{route:${r.id}}}` });
  // Route auf der Karte zeigen (Linie, A/B, Haltestellen) und hinzoomen
  AI.showRoute = (r, focus = true) => {
    if (!r?.c) return;
    try {
      AP.map.showTours?.([], {});
      const k = (st) => ({ train: 'train', bus: 'bus', tram: 'tram', ship: 'boat', cableway: 'cable' }[st?.icon] || null);
      AP.map.showRoute(r.c, { loop: r.loop, ss: r.ss, es: r.es, flow: { upKind: k(r.ss), downKind: k(r.es) } });
      AP.map.fit(r.c, { maxZoom: 14.2, duration: 600 });
      if (focus && !AP.wide()) AP.panel.set('peek');
    } catch {}
  };
  // Route als eigene Tour speichern und öffnen (Höhenprofil, Wetter, ÖV, Packliste …)
  AI.saveRoute = async (r) => {
    const t = await AP.plan.fromGpx({ name: r.name, pts: r.c.map((c, i) => ({ c, ele: r.ele ? r.ele[i] : null })), parts: 1 }, r.name);
    const own = AP.store.get('own', []), x = own.find((o) => o.key === t.key);
    if (x) { x.fromTo = `Von der KI geplant · ${r.loop ? 'Rundtour' : r.back ? 'Hin und zurück' : r.via[0] + ' → ' + r.via[r.via.length - 1]}`; x.gpx = false; x.ai = true; x.tech = 'T' + r.T; AP.store.set('own', own); }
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

  // ---------- KI steuert die App: Ebenen, Karte, 3D, Orte, Touren, Wetter, Saison ----------
  const LAYER_VIEW = { radar: 'radar', webcams: 'webcams', avalanche: 'avalanche' };
  AI.act = async (a = {}) => {
    const later = (fn, ms = 500) => setTimeout(() => { try { fn(); } catch (e) { console.warn('KI-Aktion', e); } }, ms);
    const done = [];
    if (a.season === 'summer' || a.season === 'winter') { if (AP.settings.season !== a.season) { AP.settings.season = a.season; done.push(a.season === 'winter' ? 'Winter-Modus an' : 'Sommer-Modus an'); } }
    if (a.base && ['photo', 'map', 'modern'].includes(a.base)) { AP.map.setBase(a.base); done.push({ photo: 'Luftbild', map: 'Landeskarte', modern: 'moderne Karte' }[a.base] + ' gewählt'); }
    if (typeof a.three_d === 'boolean') { AP.map.set3d(a.three_d); done.push(a.three_d ? '3D an' : '3D aus'); }
    let where_ = null;
    if (a.place) { where_ = await resolvePt(a.place).catch(() => null); if (!where_) throw new Error(`Ort «${a.place}» nicht gefunden`); }
    const L = a.layer;
    if (L === 'none') { ['radar', 'clouds', 'fog', 'snow'].forEach((k) => AP[k]?.on && AP[k].toggle(false)); if (AP.avalanche.mapOn) AP.avalanche.toggleMap(false); if (AP.webcams.on) AP.webcams.toggle(false); done.push('Wetter-Ebenen aus'); }
    else if (L && a.off) {
      const NM = { radar: 'Regenradar', clouds: 'Wolken', fog: 'Nebel', snow: 'Schneehöhe', avalanche: 'Lawinenkarte', webcams: 'Webcams' };
      later(() => {
        if (LAYER_VIEW[L] === AP.app.view) AP.back();
        if (L === 'avalanche') { if (AP.avalanche.mapOn) AP.avalanche.toggleMap(false); } else if (AP[L]?.on) AP[L].toggle(false);
      });
      done.push(`${NM[L]} aus`);
    }
    else if (L === 'clouds' || L === 'fog' || L === 'snow') { later(() => { AP.app.go('map'); AP[L].toggle(true); if (where_) AP.map.flyTo(where_.ll, 10); }); done.push({ clouds: 'Wolken', fog: 'Nebel', snow: 'Schneehöhe' }[L] + ' auf der Karte'); }
    else if (LAYER_VIEW[L]) { later(() => AP.app.go(LAYER_VIEW[L], where_ ? { ll: where_.ll, name: where_.name } : {})); done.push({ radar: 'Regenradar', webcams: 'Webcams', avalanche: 'Lawinenkarte' }[L] + ' geöffnet'); }
    if (a.open === 'weather') { const w = where_ || (AP.home() && { ll: AP.home().ll, name: AP.home().name }); later(() => AP.app.go('weather', w ? { ll: w.ll, name: w.name } : {})); done.push(`Wetter${w ? ' für ' + w.name : ''} geöffnet`); }
    else if (a.open === 'tour' && (a.tour_key || a.tour_name)) {
      let key = a.tour_key;
      if (!key) { const r = (await AP.search.query(a.tour_name)).find((x) => x.kind === 'tour'); key = r?.key; }
      if (!key) throw new Error('Tour nicht gefunden');
      await AP.data.loadFor(key).catch(() => {});
      later(() => AP.tour.open(key)); done.push(`Tour «${AP.data.get(key)?.name || a.tour_name}» geöffnet`);
    } else if (where_ && !L && !a.open) { later(() => AP.app.go('place', { ll: where_.ll, name: where_.name })); done.push(`${where_.name} auf der Karte`); }
    else if (a.open === 'place' && where_) { later(() => AP.app.go('place', { ll: where_.ll, name: where_.name })); done.push(`${where_.name} geöffnet`); }
    return { erledigt: done.length ? done : ['nichts geändert'] };
  };
  // Steuer-Wünsche im Text erkennen (Berg-KI ohne Schlüssel)
  function actWish(t) {
    const s = t.toLowerCase();
    if (!/zeig|öffne|schalte|mach|wechsel|stell|aktivier|einblenden|an\b|aus\b|wo ist|wo liegt|^(regen)?radar|wo regnet|^wolken|^nebel|^webcams?|^3d|^luftbild|^landeskarte/.test(s)) return null;
    const a = {};
    const pm = t.match(/\b(?:in|bei|von|für|um|am|im)\s+([A-ZÄÖÜ][\wäöüéè'.-]+(?:\s+[A-ZÄÖÜ][\wäöüéè'.-]+)?)/);
    if (/regenradar|\bradar\b|wo regnet/.test(s)) a.layer = 'radar';
    else if (/webcam/.test(s)) a.layer = 'webcams';
    else if (/lawinen(karte|lage|gefahr)?\b.*(karte|zeig|öffne)|(zeig|öffne).*lawinen/.test(s)) a.layer = 'avalanche';
    else if (/(zeig|öffne|schalte|einblenden).*wolken|^wolken/.test(s)) a.layer = 'clouds';
    else if (/(zeig|öffne|schalte|einblenden).*nebel|^nebel(karte)?/.test(s)) a.layer = 'fog';
    else if (/(zeig|öffne|schalte|einblenden).*schnee(höhe|karte|lage)?|schneehöhe auf/.test(s)) a.layer = 'snow';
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
    else if (pm && ((a.layer && !a.off) || /(öffne|zeig).*wetter/.test(s))) a.place = pm[1];
    if (/(öffne|zeig).*wetter/.test(s) && !a.layer) a.open = 'weather';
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
    const o = AP.home(), t = AP.tour.cur?.t, my = AP.mytour.get?.(), mt = my?.key ? AP.data.get(my.key) : null;
    return [`Heute: ${new Date().toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${AP.fmtTime(new Date())} Uhr`, `Saison: ${AP.settings.season === 'winter' ? 'Winter' : 'Sommer'}`, o ? `Startort: ${o.name}` : 'kein Startort', `Tempo-Faktor: ${AP.settings.tempo}`, t ? `Gerade offen: Tour ${t.name} (${t.key})` : '', mt ? `Gewählte Tour: ${mt.name} (${mt.key})${my.date ? ' am ' + my.date : ''}` : ''].filter(Boolean).join('. ');
  }

  // Vorab in der App suchen, damit die KI meist mit einer einzigen Anfrage antworten kann (schneller)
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
  async function prefetch(q) {
    const out = {};
    const season = /winter|schnee|schneeschuh|\bski|rodel|langlauf/i.test(q) ? 'winter' : /sommer|baden|badesee/i.test(q) ? 'summer' : AP.settings.season;
    const mm = q.match(/(\d+(?:[.,]\d+)?)\s*(?:h\b|std|stunden?)/i);
    const max = mm ? Math.round(parseFloat(mm[1].replace(',', '.')) * 60) + 20 : undefined;
    const near = placeOf(q), day = dayOf(q);
    const loop = (!noLoop(q) && /rundtour|rundweg|rundwanderung/i.test(q)) || undefined;
    const kind = /schneeschuh/i.test(q) ? 'snowshoe' : /skitour/i.test(q) ? 'skitour' : undefined;
    const job = [];
    if (/tour|wander|weg|ausflug|wohin|wo kann|vorschlag|empfiehl|route|gipfel|see|hütte|schneeschuh|winter/i.test(q) || near) job.push(TOOLS.search_tours({ near: near || undefined, season, max_minutes: max, loop_only: loop, kind, limit: 8 }).catch(() => (near ? TOOLS.search_tours({ season, max_minutes: max, loop_only: loop, kind, limit: 6 }).then((r) => ({ ...r, hinweis: `Ort «${near}» nicht gefunden, Touren ab Startort` })) : null)).then((r) => r && (out.touren = r)).catch(() => {}));
    if (day || /wetter|regen|sonne|gewitter/i.test(q)) job.push(TOOLS.weather({ place: near || undefined, date: day || undefined }).then((r) => (out.wetter = r)).catch(() => {}));
    await Promise.race([Promise.all(job), new Promise((r) => setTimeout(r, 6000))]);
    return Object.keys(out).length ? out : null;
  }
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
      const c = (m.content || []).filter((b) => !(old && /thinking/.test(b.type)) && !(b.type === 'text' && !b.text)).map((b) => { const { name, raw, ...rest } = b; return b.type === 'tool_result' ? rest : name === undefined ? rest : { ...rest, name }; });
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
    try { r = await fetch('api/ai', { method: 'POST', signal: g.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: history_(), context: AI._ctxTxt || context(), model: AI.model() }) }); }
    catch (e) { if (g.signal.aborted) throw e; AI.srv = false; return turnFree(onText); }
    g.got();
    if (!r.ok || !r.body) { if (r.status === 503 || r.status === 404) { AI.srv = false; return turnFree(onText); } throw new Error(r.status === 413 ? 'Unterhaltung zu lang. Bitte neu beginnen.' : 'Die KI ist gerade nicht erreichbar.'); }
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

  // ---------- Gratis-KI (Pollinations, OpenAI-Format) ----------
  const FREE_TOOLS = () => TOOL_DEFS.filter((t) => t.input_schema).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  function toOpenAI() {
    const out = [{ role: 'system', content: SYSTEM_FREE + '\nKontext aus der App: ' + context() }];
    for (const m of AI.msgs.slice(-40)) {
      if (m.role === 'user') {
        if (typeof m.content === 'string') out.push({ role: 'user', content: m.content });
        else {
          const tx = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n');
          if (tx) out.push({ role: 'user', content: tx });
          for (const b of m.content) if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: String(b.content) });
        }
      } else {
        const text = (m.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
        const calls = (m.content || []).filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) } }));
        if (!text && !calls.length) continue;
        out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      }
    }
    // Ein Werkzeug-Aufruf ohne Antwort (abgebrochen) würde die Anfrage ungültig machen
    for (let k = 0; k < out.length; k++) {
      const m = out[k];
      if (m.tool_calls) { const ids = new Set(); for (let n = k + 1; n < out.length && out[n].role === 'tool'; n++) ids.add(out[n].tool_call_id); m.tool_calls = m.tool_calls.filter((c) => ids.has(c.id)); if (!m.tool_calls.length) { delete m.tool_calls; if (!m.content) m.content = '…'; } }
    }
    return out.filter((m, k) => m.role !== 'tool' || out.slice(0, k).some((x) => x.tool_calls?.some((c) => c.id === m.tool_call_id)));
  }
  async function turnFree(onText) {
    const g = guard();
    try { return await turnFree1(onText, g); }
    catch (e) { if (g.signal.aborted) throw g.err(); throw e; }
    finally { g.done(); }
  }
  async function turnFree1(onText, g) {
    for (let attempt = 0; attempt < 4; attempt++) {
      let res;
      try { res = await fetch(FREE_URL, { method: 'POST', signal: g.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'openai', messages: toOpenAI(), tools: FREE_TOOLS(), private: true, stream: true }) }); }
      catch (e) { if (g.signal.aborted) throw e; throw new Error('Keine Verbindung zur KI. Bitte Internet prüfen.'); }
      g.got();
      if (res.status === 402 || res.status === 429 || res.status >= 500) {
        let wait = +(res.headers.get('retry-after') || 0);
        try { const m = (await res.clone().json())?.error?.message?.match(/after (\d+)\s*s/i); if (m) wait = +m[1]; } catch {}
        wait = Math.min(46, Math.max(3, wait || 8 + attempt * 8));
        for (let w = wait; w > 0; w--) { if (AI._ctl?.signal.aborted) throw Object.assign(new Error('Abgebrochen.'), { user: true }); AI._ui?.status(`Die Gratis-KI ist kurz besetzt, nächster Versuch in ${w} s …`); await new Promise((r) => setTimeout(r, 1000)); }
        AI._ui?.status('');
        continue;
      }
      if (!res.ok) throw new Error('Die Gratis-KI ist gerade nicht erreichbar (' + res.status + '). Mit eigenem Claude-Schlüssel geht es immer.');
      const msg = { content: '', tool_calls: [] };
      if (/event-stream/.test(res.headers.get('content-type') || '') && res.body?.getReader) {
        // Antwort Wort für Wort anzeigen (wie bei ChatGPT)
        const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { value, done } = await rd.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          let k;
          while ((k = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim(); if (data === '[DONE]') continue;
            let j; try { j = JSON.parse(data); } catch { continue; }
            const dl = j.choices?.[0]?.delta || {};
            if (dl.content) { msg.content += dl.content; onText(dl.content); }
            for (const tc of dl.tool_calls || []) {
              const c = (msg.tool_calls[tc.index ?? msg.tool_calls.length] ||= { id: '', function: { name: '', arguments: '' } });
              if (tc.id) c.id = tc.id; if (tc.function?.name) c.function.name += tc.function.name; if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
            }
          }
        }
      } else {
        const d = await res.json();
        const m = d.choices?.[0]?.message || {};
        msg.content = m.content || ''; msg.tool_calls = m.tool_calls || [];
        if (msg.content) onText(msg.content);
      }
      msg.tool_calls = msg.tool_calls.filter((c) => c?.function?.name);
      const content = [];
      if (msg.content) content.push({ type: 'text', text: msg.content });
      for (const c of msg.tool_calls) { let input = {}; try { input = JSON.parse(c.function?.arguments || '{}'); } catch {} content.push({ type: 'tool_use', id: String(c.id || 'call_' + Math.random().toString(36).slice(2)).replace(/[^a-zA-Z0-9_-]/g, '_'), name: c.function?.name, input }); }
      return { stop: (msg.tool_calls || []).length ? 'tool_use' : 'end_turn', content };
    }
    throw new Error('Die Gratis-KI ist gerade überlastet. Bitte in einer Minute nochmals versuchen.');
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
      throw new Error(res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(why)) ? 'Der Google-Schlüssel ist ungültig oder abgelaufen. Unten bei «KI-Schlüssel» prüfen.' : res.status === 429 ? 'Das Gratis-Kontingent deines Google-Schlüssels ist gerade aufgebraucht. Bitte später nochmals versuchen.' : `Die Live-KI ist gerade nicht erreichbar (${res.status}).`);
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
    if (!content.length) throw new Error('Die Live-KI hat keine Antwort geschickt. Bitte nochmals versuchen.');
    return { stop: hasCalls ? 'tool_use' : 'end_turn', content };
  }
  const turn = (onText) => (AI.mode() === 'gemini' ? turnGemini(onText) : AI.mode() === 'claude' ? turnClaude(onText) : AI.mode() === 'server' ? turnServer(onText) : turnFree(onText));

  AI.ask = async (q, ui) => {
    AI.busy = true;
    AI._ui = ui;
    AI._ctl = new AbortController();
    document.getElementById('aiStop')?.classList.remove('hidden');
    if (!AI.key() && AI.srv === null) await AI.probe();
    const start = AI.msgs.length;
    AI._ctxTxt = context(); AI._start = start; AI._from = 0;
    ui.status('Schaue in der App nach …');
    const pre = await prefetch(q).catch(() => null);
    AI._pre = pre;
    ui.status('');
    AI.msgs.push({ role: 'user', content: pre ? [{ type: 'text', text: q }, { type: 'text', text: '<app_daten>' + JSON.stringify(pre).slice(0, 9000) + '</app_daten>' }] : q });
    AI._from = firstQuestion(50);
    try {
      for (let step = 0; step < 10; step++) {
        let text = '';
        const bubble = ui.bot();
        const fin = await turn((d) => { text += d; ui.update(bubble, text); });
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
      AI.busy = false; AI._ctxTxt = null; AI._start = null; AI._from = 0;
      document.getElementById('aiStop')?.classList.add('hidden');
      ui.status('');
      AP.store.set(KEY, AI.msgs.slice(-40));
      AI.chatId ||= 'c' + Date.now().toString(36); AP.store.set('aiChatId', AI.chatId); try { AI.archive(); } catch {}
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
  AI._wish = (t) => routeWish(t, AI.ctx);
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
    const lvl = r.T >= 4 ? `**T${r.T}, alpin**: nur mit Erfahrung, Trittsicherheit und guter Ausrüstung.` : r.T === 3 ? '**T3, anspruchsvoller Bergweg**: trittsicher und schwindelfrei sein.' : r.T === 2 ? '**T2, Bergweg** (weiss-rot-weiss): gute Schuhe genügen.' : '**T1, Wanderweg** (gelb): auch für Familien.';
    const lines = [];
    const o = AP.home();
    let anr = '';
    if (r.ss && o?.name && AP.dist(o.ll, r.ss.ll) > 2000) {
      const cn = await Promise.race([AP.transit.originStop(o).then((f) => f && AP.transit.connections(f.id, r.ss.id || r.ss.name, { date: day, limit: 1 })).then((x) => x || []).catch(() => []), new Promise((res) => setTimeout(() => res([]), 5000))]);
      const c = cn[0];
      if (c) anr = ` (ab ${o.name} ${AP.fmtMin(c.min)}, ${c.transfers ? c.transfers + '× umsteigen' : 'direkt'}${c.prods?.length ? ': ' + c.prods.map((p) => p.label).join(' → ') : ''})`;
    }
    if (r.ss) lines.push(`- **Hin:** mit ${modeOf(r.ss)} bis **${r.ss.name}**${anr}${r.ss.d > 150 ? `, dann ${AP.fmtNum(r.ss.d)} m zu Fuss zum Start` : ''}.`);
    lines.push(`- **Wandern:** ${AP.fmtKm(r.km)}, ${hrs}, ${AP.fmtNum(r.up)} m ↑ / ${AP.fmtNum(r.dn)} m ↓${r.max ? `, höchster Punkt ${AP.fmtNum(r.max)} m` : ''}. ${r.marked}% auf markierten Wanderwegen${r.hard >= 25 ? `, ${r.hard}% Hartbelag` : ''}.`);
    if (r.loop || r.back) lines.push(`- **Zurück:** ${r.loop ? 'Rundtour, du kommst wieder am Start an' : 'auf dem gleichen Weg'}${r.ss ? ` und fährst ab **${r.ss.name}** heim` : ''}.`);
    else if (r.es) lines.push(`- **Zurück:** ab **${r.es.name}** mit ${modeOf(r.es)}${r.es.d > 150 ? ` (${AP.fmtNum(r.es.d)} m vom Ziel)` : ''}.`);
    const bahn = [r.ss, r.es].some((s) => s && /Bergbahn|Standseilbahn|Sesselbahn/.test(modeOf(s)));
    const intro = pick([`Ich habe dir die Route genau auf den Wanderwegen geplant${bahn ? ', mit Bergbahn' : ''}:`, `So würde ich gehen${bahn ? ' (mit Bergbahn)' : ''}, Schritt für Schritt auf echten Wegen:`, `Hier ist deine eigene Route, so wie du sie selber planen würdest:`]);
    return `${intro} **${r.name}**\n${lines.join('\n')}\n${lvl}\n{{route:${r.id}}}\nTippe auf **Als Tour öffnen** für Höhenprofil, Wetter ${dayLbl} und Packliste.\n{{fragen:${[r.loop ? 'Hin und zurück' : 'Als Rundtour', 'Über eine Hütte', 'Wetter dort', 'Was mitnehmen?'].join('|')}}}`;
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
  const activeFilters = (c) => [c.maxMin && `höchstens ${AP.fmtMin(c.maxMin)}`, c.minMin && `mindestens ${AP.fmtMin(c.minMin)}`, c.maxKm && `bis ${Math.round(c.maxKm)} km`, c.minKm && `ab ${Math.round(c.minKm)} km`, c.maxUp && `höchstens ${AP.fmtNum(c.maxUp)} m Aufstieg`, c.minTop && `höher als ${AP.fmtNum(c.minTop)} m`, c.loop && 'nur Rundtouren', c.kids && 'mit Kindern', c.level === 'easy' && !c.kids && 'leicht', c.noExpose && 'nicht ausgesetzt', c.oevOnly && 'mit ÖV', c.aboveFog && 'über dem Nebel', { snowshoe: 'Schneeschuh', skitour: 'Skitour', winterhike: 'Winterwandern' }[c.kind], c.maxDistKm && `im Umkreis von ${c.maxDistKm} km`].filter(Boolean);
  const whyTour = (t, w, ctx) => {
    const pts = [];
    if (ctx.kids) pts.push('kinderfreundliches Profil');
    else if (ctx.dog) pts.push('gut machbar mit Hund');
    else if (t.l === 'kl') pts.push('beliebter Schweizer Klassiker');
    if (t.loop) pts.push('bequeme Rundtour');
    if ((t.max || 0) >= 2100) pts.push(`starke Aussicht auf ${AP.fmtNum(t.max)} m`);
    else if (/see/i.test(t.name)) pts.push('schöne See-Etappe');
    if (t.ss?.name) pts.push(`ÖV ab ${t.ss.name}`);
    if (w?.code != null && w.code <= 2) pts.push('freundliches Wetter');
    return pts.slice(0, 2).join(', ') || 'passt sehr gut zu deinen Angaben';
  };
  AI.local = async (q = '') => {
    await AP.data.ready;
    const text = String(q || '').trim();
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

    const reg0 = regOf(text);
    const nearTxt = placeOf(text) || (reg0 && !REGNAME.test(reg0.word) ? reg0.word : null);
    const spot = nearTxt && !REGNAME.test(nearTxt) ? await resolvePt(nearTxt).catch(() => null) : null;
    const regHit = spot ? null : reg0;
    if (regHit || spot) { delete ctx.all; delete ctx.activeTour; }
    if (regHit) {
      if (ctx.region && ctx.region !== regHit.name) changes.push(`Region auf **${regHit.name}** gewechselt`);
      ctx.region = regHit.name; ctx.ll = regHit.ll;
    } else if (nearTxt) {
      const found = spot;
      if (found) {
        if (ctx.region && ctx.region !== found.name) changes.push(`auf **${found.name}** gewechselt`);
        ctx.region = found.name; ctx.ll = found.ll;
      }
    }
    if (/andere region|ganze schweiz|überall/i.test(text)) { delete ctx.region; delete ctx.ll; delete ctx.maxDistKm; ctx.all = true; changes.push('Suche auf die ganze Schweiz geöffnet'); }
    else if (!ctx.ll && !ctx.all && AP.home()?.ll) { ctx.region = AP.home().name; ctx.ll = AP.home().ll; }

    const parsedDay = dayOf(text);
    if (parsedDay && parsedDay !== ctx.day) { ctx.day = parsedDay; changes.push(`auf **${dayName(parsedDay)}** umgestellt`); }
    const day = ctx.day || defaultDay();
    const dayLbl = dayName(day), isToday = day === AP.isoDate(new Date());

    const mm = text.match(/(\d+(?:[.,]\d+)?)\s*(?:h\b|std|stunden?)/i);
    if (mm) { const hrs = mm[1].replace(',', '.'); ctx.maxMin = Math.round(parseFloat(hrs) * 60) + 15; delete ctx.minMin; changes.push(`Gehzeit auf max. **${hrs} h** begrenzt`); }
    else if (/noch\s+kürzer|kürzer|kurz|gemütlich|leichter|leicht|einfach|spazier/i.test(text)) { ctx.maxMin = /noch\s+kürzer/.test(text) ? 105 : 150; ctx.level = 'easy'; delete ctx.minMin; changes.push('kürzer und gemütlicher'); }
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
    if (/mit\s+(dem\s+)?öv|nur\s+öv|ohne\s+auto|guter?\s+öv|per\s+zug|mit\s+(dem\s+)?zug|mit\s+(dem\s+)?bus/i.test(text)) { ctx.oevOnly = true; changes.push('mit gutem ÖV-Anschluss'); }
    if (/mit\s+(dem\s+)?auto/i.test(text)) { ctx.oevOnly = false; changes.push('auch gut mit dem Auto erreichbar'); }
    if (!noLoop(text) && /rundtour|rundweg|rundwanderung/i.test(text) && !/egal ob rund/i.test(text)) { ctx.loop = true; changes.push('nur Rundtouren'); }
    else if (noLoop(text) || /a nach b|egal ob rund/i.test(text)) { ctx.loop = false; changes.push('auch Streckentouren (A → B)'); }
    if (/schneeschuh/i.test(text)) { ctx.kind = 'snowshoe'; changes.push('Schneeschuhtouren'); }
    else if (/skitour/i.test(text)) { ctx.kind = 'skitour'; changes.push('Skitouren'); }
    else if (/winterwander/i.test(text)) { ctx.kind = 'winterhike'; changes.push('Winterwanderwege'); }
    else if (/wander|tour/i.test(text) && !/schneeschuh|skitour/i.test(text)) ctx.kind = winter ? 'winterhike' : 'hike';
    if (/andere\s+vorschläge|noch\s+mehr|weitere/i.test(text)) changes.push('frische Alternativen herausgesucht');

    // Kurze Anschlussfrage («Und am Samstag?») zur letzten Wetter- oder Fahrplan-Frage
    const shortNext = /^und\b.{0,36}$/i.test(text) && !/tour|wander|route|zug|bus|öv|hütte|schnee|lawin|zurück/i.test(text) && (parsedDay || nearTxt || regHit) || /^(heute|morgen|übermorgen|(am\s+)?(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|wochenende))[?!.\s]*$/i.test(text);

    // 0. App direkt steuern («zeig mir das Regenradar», «Wolken über dem Wallis», «3D an», «öffne die Tour …», «wo ist der Säntis?»)
    const act = actWish(text);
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
    const wish = await routeWish(text, ctx).catch(() => null);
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
      let pool = AP.data.tours.filter((t) => t.key !== refTour.key && t.winter === refTour.winter && realTour(t) && AP.dist(refTour.s, t.s) <= 35000);
      if (pool.length < 4) pool = AP.data.tours.filter((t) => t.key !== refTour.key && t.winter === refTour.winter && realTour(t) && AP.dist(refTour.s, t.s) <= 65000);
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
      const top = pool.slice(0, 3);
      if (top.length) {
        ctx.lastTours = top;
        ctx.activeTour = top[0];
        try { AP.map.showTours(top, { numbered: top }); AP.map.fit(top.flatMap((t) => [t.s, t.e])); } catch {}
        const wx = await AP.weather.daily(top.map((t) => ({ ll: AP.discover.highPoint(t), ele: t.max })), day).catch(() => []);
        const goalTxt = [wantShorter && 'kürzer', wantLonger && 'länger', wantEasier && 'leichter / weniger Aufstieg', wantLoop && 'als Rundtour', wantHut && 'mit Hütte unterwegs', wantAboveFog && `über der Nebelgrenze (ab ${AP.fmtNum(fogMin)} m)`].filter(Boolean).join(', ') || 'passend angepasst';
        const cards = top.map((t, i) => {
          const w = wx[i];
          const wt = w?.code != null ? ` · ${AP.wxText(w.code)}, ${Math.round(w.tmax)}°` : '';
          const h = wantHut ? nearHut(t) : null;
          const diff = `${AP.fmtKm(t.km)} (statt ${AP.fmtKm(refTour.km)}) · ${AP.fmtNum(t.up)} m ↑ (statt ${AP.fmtNum(refTour.up)} m)`;
          return `- **${t.name}** – ${diff}${wt}${h ? ` · Einkehr: **${h[0]}**` : ''}\n{{tour:${t.key}}}`;
        }).join('\n');
        return `Ich habe **${refTour.name}** direkt für dich angepasst (**${goalTxt}**) und die Alternativen in derselben Gegend auf der Karte markiert:\n${cards}\nMöchtest du noch etwas feinjustieren (z. B. *noch kürzer*, *als Rundtour*, *ÖV-Verbindung prüfen*)?\n{{fragen:Noch kürzer|Noch leichter|ÖV-Verbindung prüfen|Was soll ich mitnehmen?}}`;
      }
    }

    // 2. Offene Begrüssung / Unentschlossenheit / Stimmung -> warm, empathisch & persönlich auf den Nutzer eingehen
    if (/^(hallo|hoi|grüezi|salü|hey|hi|servus|guten\s+(morgen|tag|abend))\b[!.?]*$/i.test(text) || /weiss\s+(noch\s+)?nicht|hilf\s+mir|was\s+soll\s+ich\s+(machen|tun)|berate\s+mich|irgendwas\s+cooles|was\s+kann\s+man\s+machen|mir\s+ist\s+langweilig|habe\s+lust\s+auf/i.test(text)) {
      const hr = new Date().getHours();
      const greet = hr < 11 ? 'Guten Morgen' : hr < 17 ? 'Hoi' : 'Guten Abend';
      const curNote = ctx.activeTour ? `\nDu schaust dir gerade **${ctx.activeTour.name}** (${AP.fmtKm(ctx.activeTour.km)}, ${AP.fmtNum(ctx.activeTour.up)} m ↑) an – soll ich sie für dich anpassen oder bewerten?` : '';
      return `${greet}! Schön, dass du fragst – ich plane genau nach deiner Lust & Laune.${curNote}\nSag mir einfach kurz, wie du heute drauf bist:\n- **Gemütlich & aussichtsreich** (ca. 6–10 km, evtl. mit See oder Beizli)?\n- **Sportlich & hoch hinaus** (12–18 km, Gipfelgefühl)?\n- Oder soll ich direkt schauen, **wo heute am wenigsten Wolken & am meisten Sonne** sind?\n{{fragen:Wo scheint heute die Sonne?|Gemütliche Rundtour ca. 8 km|Sportliche Gipfeltour|Schöne Seen & Geheimtipps}}`;
    }

    // 2a. Persönliche Nachfragen zu Fitness, Stimmung, Wolken, Kälte, Überfüllung, Baden
    if (/schaffe\s+ich\s+das|bin\s+anfänger|nicht\s+so\s+fit|bin\s+müde|wie\s+kalt|hat\s+es\s+wolken|bewölk|überfüllt|viel\s+los|geheimtipp|wenig\w*\s+leute|\bruhige/i.test(text)) {
      const refT = ctx.activeTour || AP.tour.cur?.t || ctx.lastTours?.[0];
      if (/hat\s+es\s+wolken|bewölk/i.test(text)) {
        const ll = refT ? (AP.discover?.highPoint ? AP.discover.highPoint(refT) : refT.s) : ctx.ll || [8.31, 47.05];
        const f = await AP.weather.forecast(ll, refT?.max || null).catch(() => null);
        const hrs = (f?.hours || []).filter((h) => h.day === day && h.hr >= 8 && h.hr <= 18);
        const ccs = hrs.map((h) => h.cc).filter(Number.isFinite);
        const avgC = ccs.length ? Math.round(ccs.reduce((a, c) => a + c, 0) / ccs.length) : null;
        if (avgC == null) return `Die Prognose für **${refT ? refT.name : ctx.region || 'dein Gebiet'}** ist gerade nicht abrufbar. Versuch es bitte gleich nochmals.\n{{fragen:Hat es dort Wolken?|Wolken zeigen}}`;
        const d = f?.days?.find((x) => x.date === day);
        const sunH = d?.sun != null ? +(d.sun / 3600).toFixed(1) : null;
        return `Für **${refT ? refT.name : ctx.region || 'dein Gebiet'}** (${dayLbl}) liegt die Bewölkung tagsüber bei ca. **${avgC}%**${sunH != null ? ` mit rund **${sunH} h Sonne**` : ''}.\nTipp: Unter **Karte → Wolken** oder **Wetter → Wolken** siehst du die genaue Wolkenkarte Stunde für Stunde für die ganze Schweiz.\n{{fragen:Wo ist heute am meisten Sonne?|Nebelgrenze prüfen|Passende Tour vorschlagen}}`;
      }
      if (/schaffe\s+ich|anfänger|nicht\s+so\s+fit|müde/i.test(text) && refT) {
        const tl = AP.data.techLevel(refT), up = refT.up || 0;
        const verdict = tl <= 1 && up <= 450 ? `**Ja, absolut!** ${refT.name} ist ein gut machbarer Weg (${AP.fmtKm(refT.km)}, ${AP.fmtNum(up)} m ↑) – ideal auch ohne viel Bergerfahrung.` : tl === 2 && up <= 800 ? `**Gut machbar mit etwas Ausdauer:** ${AP.fmtNum(up)} m Aufstieg merkst du in den Beinen, aber mit gemütlichem Tempo und Pausen klappt das super.` : `**Eher knackig für den Einstieg** (${AP.fmtNum(up)} m ↑, ${refT.tech || 'sportlich'}). Wenn du es heute entspannter möchtest, suche ich dir sofort eine leichtere Alternative in derselben Gegend!`;
        return `${verdict}\n{{tour:${refT.key}}}\nSoll ich dir direkt eine **leichtere oder kürzere Alternative** raussuchen?\n{{fragen:Mach diese Route leichter|Mach diese Route kürzer|Was soll ich mitnehmen?}}`;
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
        const top = quiet.slice(0, 3);
        top.forEach((t) => known.add(t.key)); delete ctx.lastRoute;
        ctx.lastTours = top;
        return `Diese 3 gehören **nicht zu den bekannten Klassikern**, dort ist meist weniger los (Besucherzahlen habe ich keine):\n${top.map((t) => `{{tour:${t.key}}}`).join('\n')}\nTipp: Früh am Morgen und unter der Woche ist es auch auf beliebten Wegen ruhiger.\n{{fragen:Erzähl mehr zu Nr. 1|Noch ruhiger / kürzer|ÖV-Verbindung prüfen}}`;
      }
    }

    // 2b. Konkrete Orts-/Gipfel-/See-Frage ("Erzähl mir von ...", "Was kann man in/am ... machen?", "Wie ist es am ...") -> Live Wikipedia + Wetter + Fotos + Touren!
    const askPlaceInfo = /(?:erzähl|infos?|was\s+kann\s+man|wie\s+ist\s+es|lohnt\s+sich|tipps?\s+(?:für|in|am|rund\s+um)|kenn?st\s+du)\b/i.test(text) && (nearTxt || regHit);
    if (askPlaceInfo && ctx.ll && ctx.region) {
      await AP.data.all.catch(() => {});
      const [wp, f] = await Promise.all([
        AP.fetchJSON(`https://de.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ctx.region.replace(/ /g, '_'))}`, { ttl: 864e5, timeout: 4000 }).catch(() => null),
        AP.weather.forecast(ctx.ll, null).catch(() => null)
      ]);
      const d = f?.days?.find((x) => x.date === day);
      const realTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
      const nearTours = AP.data.tours
        .filter((t) => winter === t.winter && realTour(t) && AP.dist(ctx.ll, t.s) <= 25000)
        .sort((a, b) => AP.dist(ctx.ll, a.s) - AP.dist(ctx.ll, b.s) - ((b.l === 'kl') - (a.l === 'kl')) * 8000)
        .slice(0, 2);
      if (nearTours.length) ctx.lastTours = nearTours;
      const wpTxt = wp?.extract ? wp.extract.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ') : '';
      const wxLine = d ? `\n- **Wetter (${dayLbl}):** ${AP.wxText(d.code)}, **${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°**${(d.pp || 0) >= 30 ? `, Regenrisiko ${Math.round(d.pp)}%` : ', meist trocken'}.` : '';
      const tCards = nearTours.map((t) => `{{tour:${t.key}}}`).join('\n');
      return `**${ctx.region}**\n${wpTxt}${wxLine}\n{{fotos:${ctx.region}|${ctx.ll[1].toFixed(5)}|${ctx.ll[0].toFixed(5)}}}\n${tCards ? '**Passende Touren direkt dort:**\n' + tCards : `{{ort:${ctx.region}|${ctx.ll[1].toFixed(5)}|${ctx.ll[0].toFixed(5)}}}`}\nSoll ich dir eine Route dort anpassen (z. B. *kürzer*, *leichter*, *mit Hütte*) oder die ÖV-Anreise prüfen?\n{{fragen:ÖV nach ${ctx.region}|Hütten in der Nähe|Schnee & Nebel prüfen|Tagesplan in ${ctx.region}}}`;
    }

    // 2c. Einfache Wetter-Frage: «Wie wird das Wetter morgen in Zermatt?», «Wetter dort», «Und am Samstag?»
    if ((/wetter|temperatur|regnet|\bregen\b|gewitter|\bwind|sonnig|wie\s+(kalt|warm)/i.test(text) && !/schönst|beste\w*\s+wetter|wo\s+(ist|scheint|hat|gibt|bleibt)|bei\s+regen|regenwetter|schlechtwetter|tour|wander|route|ausflug|radar/i.test(text)) || (lastIntent === 'wx' && shortNext)) {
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
      return `Du kannst deine Route direkt frei auf der Karte zeichnen – tippe oben rechts auf das **Stift-Symbol** auf der Karte.\nDie Linie schnappt automatisch auf offizielle Schweizer Wanderwege und berechnet dir Höhenprofil, Gehzeit, Schwierigkeit und Wetter.\n{{fragen:Tagesplan vorschlagen|Wo ist heute das schönste Wetter?|Rundtour bis 3 h}}`;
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
      return `Hier sind die genauen Zeiten & Kennzahlen deiner aktuellen Vorschläge:\n${rows.join('\n')}\nSoll ich sie noch anpassen – z. B. **näher**, **höher**, **kürzer** oder **mit ÖV**?\n{{fragen:Näher bei mir|Höher hinauf|Lieber kürzer|Mit ÖV prüfen}}`;
    }

    // 4a2. Konkrete Nachfrage zu einer vorgeschlagenen Tour ("erzähl mehr zu Nr. 1", "wie schwer ist die zweite?", "wann los?")
    const refIdx = /nr\.?\s*1|erste[rn]?|1\./i.test(text) ? 0 : /nr\.?\s*2|zweite[rn]?|2\./i.test(text) ? 1 : /nr\.?\s*3|dritte[rn]?|3\./i.test(text) ? 2 : -1;
    if (ctx.lastTours?.length && (refIdx >= 0 || /erzähl\s+mehr|details|wie\s+schwer|ist\s+das\s+steil|wann\s+(muss|soll)\s+ich\s+los/i.test(text))) {
      const t = ctx.lastTours[refIdx >= 0 ? refIdx : 0] || ctx.lastTours[0];
      const tl = AP.data.techLevel(t);
      const techNote = tl <= 1 ? 'gut begehbarer Wanderweg (T1), problemlos auch für Einsteiger' : tl === 2 ? 'klassischer Bergwanderweg (T2), teilweise schmal – gute Profilschuhe empfohlen' : 'anspruchsvoller Berg-/Alpinweg (T3+), Trittsicherheit und Schwindelfreiheit nötig';
      const durMin = AP.data.time(t);
      const f = await AP.weather.forecast(AP.discover?.highPoint ? AP.discover.highPoint(t) : t.s, t.max).catch(() => null);
      const d = f?.days?.find((x) => x.date === day);
      const sunset = d?.sunset?.slice(11, 16) || '';
      const [sh, sm] = sunset.split(':').map(Number);
      const rise = d?.sunrise?.slice(11, 16), riseMin = rise ? +rise.slice(0, 2) * 60 + +rise.slice(3) : null;
      const latestMin = sunset ? sh * 60 + sm - durMin - 60 : null;
      const latestStr = latestMin == null ? '' : latestMin < (riseMin ?? 6 * 60) - 30 ? 'long' : `${String(Math.floor(latestMin / 60)).padStart(2, '0')}:${String(latestMin % 60).padStart(2, '0')}`;
      return `Gerne – hier die wichtigsten Details zu **${t.name}**:\n- **Strecke & Charakter:** ${AP.fmtMin(durMin)}, ${AP.fmtKm(t.km)}, **${AP.fmtNum(t.up)} m ↑** / ${AP.fmtNum(t.dn)} m ↓ (höchster Punkt **${AP.fmtNum(t.max)} m**), ${t.loop ? 'Rundtour' : wayTxt(t)}.\n- **Schwierigkeit:** ${techNote}.\n- **Timing & Wetter (${dayLbl}):** ${d ? `${AP.wxText(d.code)}, ${Math.round(d.tmin)}°–${Math.round(d.tmax)}° · ` : ''}${!sunset ? 'Prognose gerade nicht abrufbar.' : `Sonnenuntergang um **${sunset} Uhr**. ${latestStr === 'long' ? 'Bei Tageslicht ist die Tour an diesem Tag nicht zu schaffen, mit Stirnlampe starten oder kürzen.' : `Spätestens um **${latestStr} Uhr** starten, dann bleibt eine Stunde Reserve.`}`}\n{{tour:${t.key}}}\nSoll ich dir noch etwas daran anpassen (z. B. kürzer, flacher, andere Region) oder die ÖV-Anreise prüfen?\n{{fragen:ÖV-Verbindung prüfen|Was soll ich mitnehmen?|Lieber kürzer / leichter|Andere Vorschläge}}`;
    }

    // 4b. Vergleich der zuletzt vorgeschlagenen Touren ("Welche ist die beste?", "Vergleich", "Unterschied")
    if (/welche\s+ist\s+(die\s+)?beste|vergleich|unterschied|empfiehlst\s+du\s+davon/i.test(text) && ctx.lastTours?.length >= 2) {
      const [a, b, c] = ctx.lastTours;
      const easy = [...ctx.lastTours].sort((x, y) => (x.up || 0) - (y.up || 0))[0];
      const top = [...ctx.lastTours].sort((x, y) => (y.max || 0) - (x.max || 0))[0];
      return `Kurz-Vergleich deiner letzten Vorschläge:\n- **Am entspanntesten:** **${easy.name}** (${AP.fmtMin(AP.data.time(easy))}, nur ${AP.fmtNum(easy.up)} m Aufstieg) – ideal, wenn du es locker nehmen willst.\n- **Am spektakulärsten:** **${top.name}** (bis ${AP.fmtNum(top.max)} m) – beste Bergkulisse.\n- **Zuoberst in meiner Liste:** **${a.name}**, dort sah das Wetter unter den Vorschlägen am besten aus.\nSoll ich dir für deinen Favoriten gleich **ÖV-Verbindungen** oder die **Packliste** prüfen?\n{{fragen:ÖV für ${a.name.split('–')[0].trim()}|Was soll ich mitnehmen?|Tagesplan daraus machen|Andere Vorschläge}}`;
    }

    // 5. Packliste, Kleidung & Ausrüstung (angepasst an Live-Wetter & Höhe!)
    if (/packliste|mitnehmen|ausrüstung|anziehen|kleidung|grödel|schuhe|stöcke|regenjacke|was\s+brauch/i.test(text)) {
      const refTour = ctx.lastTours?.[0] || AP.tour.cur?.t;
      const refLl = refTour ? (AP.discover?.highPoint ? AP.discover.highPoint(refTour) : refTour.s) : ctx.ll || [8.31, 47.05];
      const refEle = refTour?.max || (ctx.lastRoute && ctx.refEle) || (await AP.place.height(refLl).catch(() => null)) || 1000;
      const f = await AP.weather.forecast(refLl, refEle).catch(() => null);
      const d = f?.days?.find((x) => x.date === day);
      const cold = winter || (d && d.tmax <= 6) || refEle >= 2000;
      const wet = d && ((d.pp || 0) >= 35 || (d.prec || 0) >= 1);
      const windy = d && (d.gust || 0) >= 40;
      const tips = [
        `**Schuhe:** ${winter ? 'Wasserdichte, knöchelhohe Berg-/Winterschuhe mit gutem Profil' : refEle >= 1800 ? 'Feste Bergschuhe (Profilsohle, knöchelhoch für T2/T3)' : 'Wanderschuhe mit gutem Grip'}.`,
        `**Schichtenprinzip:** Atmungsaktive Basis + Fleece/Midlayer + ${wet ? '**wasserdichte Regenjacke (Regen wahrscheinlich!)**' : windy ? '**winddichte Shell (Böen bis ' + Math.round(d.gust) + ' km/h!)**' : 'leichte Wind-/Regenjacke'}.`,
        cold ? '**Wärme & Eis:** Mütze, Handschuhe, warme Isolationsjacke für Pausen' + (winter || refEle >= 1900 ? ' – und **Grödel/Spikes** für vereiste Schattenstellen!' : '.') : '**Sonnenschutz:** Sonnenbrille, Sonnencreme (in der Höhe deutlich stärkere UV-Strahlung) & Kappe.',
        `**Verpflegung & Sicherheit:** Mind. 1.5 l Wasser/Tee, Energieriegel, geladenes Handy + Powerbank, kleines Erste-Hilfe-Set${new Date().getMonth() >= 9 || new Date().getMonth() <= 2 ? ' und **Stirnlampe** (frühe Dämmerung!)' : ''}.`
      ];
      const wxHead = d ? ` (Prognose ${dayLbl} auf ca. ${AP.fmtNum(refEle)} m: **${AP.wxText(d.code)}, ${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°**)` : '';
      return `Hier ist deine passende Ausrüstungs-Empfehlung${refTour ? ' für **' + refTour.name + '**' : ctx.region ? ' für **' + ctx.region + '**' : ''}${wxHead}:\n${tips.map((x) => '- ' + x).join('\n')}\nFür die komplette abhakbare Checkliste kannst du die Tour öffnen und auf **Packliste** tippen.\n{{fragen:ÖV-Verbindung prüfen|Wie ist die Schneelage?|Andere Tour suchen}}`;
    }

    // 6. Live Schnee-, Lawinen- & Bedingungs-Check
    if (/wie\s+(viel|ist\s+der)\s+schnee|schneelage|schneehöhe|lawine|sicher|bedingungen|nebelgrenze|nebelmeer/i.test(text) && !/schneeschuhtour|winterwanderung/i.test(text)) {
      const targetLl = ctx.ll || [8.31, 47.05];
      const targetName = ctx.region || 'Zentralschweiz';
      const [st, ava, fg, f] = await Promise.all([
        AP.snow.near(targetLl, 3, 45).catch(() => []),
        AP.avalanche.at(targetLl).catch(() => null),
        AP.fog?.at?.(Date.now()).catch(() => null),
        AP.weather.forecast(targetLl, null).catch(() => null)
      ]);
      const d = f?.days?.find((x) => x.date === day);
      const lines = [];
      if (st.length) lines.push(`- **Gemessener Schnee:** ${st.map((s) => `**${Math.round(s.cm)} cm** ${s.name} (${AP.fmtNum(s.ele)} m${s.fresh > 0 ? `, +${Math.round(s.fresh)} cm neu` : ''})`).join(' · ')}`);
      else lines.push('- **Schneemessung:** In der Nähe gibt es gerade keine Messung.');
      if (ava?.r?.n) lines.push(`- **SLF-Lawinengefahr:** Stufe **${ava.r.n} (${ava.r.label})**${ava.r.n >= 3 ? ' – im freien Gelände heikel, lieber auf gesicherten Wegen/Pisten bleiben!' : ' – abseits von Wegen und Pisten trotzdem Steilhänge über 30° meiden und das Bulletin lesen.'}`);
      if (fg?.top) lines.push(`- **Nebelmeer:** Obergrenze liegt bei ca. **${AP.fmtNum(fg.top)} m** – für Sonne also ein Ziel oberhalb dieser Höhe wählen.`);
      if (d) lines.push(`- **Wetter ${dayLbl}:** ${AP.wxText(d.code)}, ${Math.round(d.tmin)}° bis ${Math.round(d.tmax)}°${d.gust >= 40 ? `, Böen bis ${Math.round(d.gust)} km/h` : ''}.`);
      return `Aktueller Bedingungs-Check für **${targetName}**:\n${lines.join('\n')}\nSoll ich dir dazu gleich **passende Routen** in der Nähe heraussuchen?\n{{fragen:Passende Touren rund um ${targetName}|Wo ist heute das schönste Wetter?|Was soll ich mitnehmen?}}`;
    }

    // 7. Live ÖV-Verbindung direkt im Chat
    if ((/(?:^|[^a-zäöü])öv(?![a-zäöü])|\bzug\b|\bbus\b|bahnverbindung|fahrplan|abfahrt|wie\s+komme\s+ich|verbindung|anreise/i.test(text) || (lastIntent === 'oev' && shortNext)) && !/ohne\s+öv|mit\s+(dem\s+)?auto/i.test(text)) {
      ctx.intent = 'oev';
      const again = lastIntent === 'oev' && shortNext && !nearTxt && ctx.oev;
      const ab = again?.ab || text.match(/(?:von|ab)\s+([A-ZÄÖÜ][^,?!]*?)\s+nach\s+([A-ZÄÖÜ][^,?!]*?)(?=\s+(?:um|am|ab|heute|morgen|übermorgen)\b|[?.!]*$)/);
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

    // 8. Hütten & Beizli-Beratung
    if (/hütte|beizli|berggasthaus|übernacht|biwak|\bsac\b/i.test(text) && !/skitour|schneeschuh/i.test(text)) {
      const huts = (AP.data.poi?.huts || [])
        .map((h) => ({ h, d: ctx.ll ? AP.dist(ctx.ll, [h[2], h[1]]) / 1000 : 0 }))
        .filter((x) => !ctx.ll || x.d <= 35)
        .sort((a, b) => (ctx.ll ? a.d - b.d : (b.h[3] || 0) - (a.h[3] || 0)))
        .slice(0, 3);
      if (huts.length) {
        const HUT_TYP = ['Bewartete Berghütte', 'Biwak / Unterstand', 'Berggasthaus / Beizli'];
        const lines = huts.map(({ h, d }) => `- **${h[0]}** (${HUT_TYP[h[4]] || 'Hütte'}${h[3] ? ', ' + AP.fmtNum(h[3]) + ' m' : ''}${ctx.ll ? `, ${d.toFixed(1)} km` : ''})\n{{ort:${h[0]}|${h[1].toFixed(5)}|${h[2].toFixed(5)}}}`).join('\n');
        return `Hier sind 3 starke Hütten${ctx.region ? ' in/um **' + ctx.region + '**' : ''} – beim Antippen siehst du Höhe, Wikipedia-Infos, Webseite/Reservation und Tageswetter:\n${lines}\nTipp: Bei bewarteten SAC-Hütten im Sommer/Wochenende frühzeitig reservieren!\n{{fragen:Passende Tour dazu|Was soll ich mitnehmen?|Wo ist das schönste Wetter?}}`;
      }
    }

    // 9. Kompletter Tagesplan ("Tagesplan", "Plan mir einen Tag")
    if (/tagesplan|plan\s+mir\s+einen\s+tag|ausflug\s+planen|komplett\w*\s+tag/i.test(text)) {
      await AP.data.all.catch(() => {});
      const realTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
      let pool = AP.data.tours.filter((t) => winter === t.winter && realTour(t) && (!winter || t.kind !== 'skitour'));
      if (ctx.ll) for (const km of [15, 25, 40]) { const near = pool.filter((t) => AP.dist(ctx.ll, t.s) <= km * 1000); if (near.length >= 6 || (km === 40 && near.length)) { pool = near; break; } }
      const keep = (fn) => { const m = pool.filter(fn); if (m.length) pool = m; };
      keep((t) => AP.data.time(t) <= (ctx.maxMin || (winter ? 270 : 360)));
      keep((t) => AP.data.techLevel(t) <= (ctx.level === 'hard' ? 3 : ctx.kids || ctx.level === 'easy' ? 1 : 2));
      if (ctx.maxUp) keep((t) => (t.up || 0) <= ctx.maxUp);
      if (ctx.loop) keep((t) => t.loop);
      const known = (ctx.seen ||= new Set()); keep((t) => !known.has(t.key));
      pool.sort((a, b) => ((b.l === 'kl') - (a.l === 'kl')) * 40 + (b.loop - a.loop) * 15 + (ctx.ll ? (AP.dist(ctx.ll, a.s) - AP.dist(ctx.ll, b.s)) / 2000 : 0));
      // 3.64: Mit ÖV nur eine Tour vorschlagen, zu der an diesem Tag wirklich etwas hin- und zurückfährt (höchstens drei prüfen)
      const byCar = ctx.oevOnly === false, home = !byCar && AP.home(), okDay = (a) => !!a?.length;
      let pick = pool[0], hcL = null, bk = null, bkL = null;
      if (pick && home) {
        const hs = await AP.transit.originStop(home).catch(() => null);
        for (const cand of pool.slice(0, 3)) {
          await AP.tour.stops(cand).catch(() => {});
          if (!cand.ss?.id) continue;
          const go = await homeConn(cand.ss.id, { date: day, time: isToday ? AP.fmtTime(new Date()) : '07:45', limit: 1 });
          if (cand === pool[0]) hcL = go;
          if (!okDay(go)) { if (!go.later) break; continue; } // Fahrplan nicht erreichbar: nicht weiter probieren
          const end = Date.parse(go[0].arr) + (10 + AP.data.time(cand) + 45 + AP.transit.walkMin(cand.es?.d || 0)) * 60e3;
          const ret = hs && cand.es?.id ? await AP.transit.connections(cand.es.id, hs.id, { date: AP.isoDate(new Date(end)), time: AP.fmtTime(end), limit: 1 }).catch(() => null) : null;
          if (ret && !okDay(ret) && ret.later) { if (cand === pool[0]) bkL = ret.later; continue; }
          pick = cand; hcL = go; bk = ret?.[0] || null; bkL = null; break;
        }
      }
      if (pick) {
        ctx.lastTours = [pick]; known.add(pick.key); delete ctx.lastRoute;
        if (!pick.ss) await AP.tour.stops(pick).catch(() => {});
        const hp = AP.discover?.highPoint ? AP.discover.highPoint(pick) : pick.s;
        const [f, huts] = await Promise.all([
          AP.weather.forecast(hp, pick.max).catch(() => null),
          Promise.resolve((AP.data.poi?.huts || []).map((h) => ({ h, d: AP.dist(hp, [h[2], h[1]]) / 1000 })).sort((a, b) => a.d - b.d)[0])
        ]);
        const d = f?.days?.find((x) => x.date === day);
        const sunset = d?.sunset?.slice(11, 16) || '';
        const durMin = AP.data.time(pick);
        // Echte Verbindung zum Start, daraus Los- und Rückkehrzeit (mit 45 Minuten Pause)
        const hc = hcL?.[0] || null;
        const hm = (ms) => AP.fmtTime(new Date(ms)), t0 = hc ? Date.parse(hc.arr) + 10 * 60e3 : null, t1 = t0 ? t0 + (durMin + 45) * 60e3 : null;
        const late = t1 && d?.sunset && t1 > Date.parse(d.sunset) - 30 * 60e3;
        const anr = hc ? `- **${AP.fmtTime(hc.dep)} – Abfahrt** ab ${AP.home().name}, an **${AP.fmtTime(hc.arr)}** in **${pick.ss.name}** (${AP.fmtMin(hc.min)}, ${hc.transfers ? hc.transfers + '× umsteigen' : 'direkt'}).` : byCar ? '- **Anreise:** mit dem Auto zum Start.' : `- **Anreise:** ${pick.ss?.name ? 'mit dem ÖV bis **' + pick.ss.name + '**' : 'zum Startpunkt'}${AP.home() ? (hcL?.later ? ` fährt an diesem Tag nichts, erst wieder am ${AP.transit.whenTxt(hcL.later)}` : ' (Fahrplan gerade nicht abrufbar)') : '. Mit einem Startort in Entdecken rechne ich dir auch die Abfahrt aus'}.`;
        const hutLine = huts && huts.d < 1.5 && huts.h[4] !== 1 && (!huts.h[3] || !pick.max || huts.h[3] <= pick.max + 150) ? `\n- **Einkehr in der Nähe:** **${huts.h[0]}** (${huts.h[3] ? AP.fmtNum(huts.h[3]) + ' m, ' : ''}Öffnungszeiten vorher prüfen)` : '';
        return `Dein persönlicher **Tagesplan für ${dayLbl}**${ctx.region ? ' (' + ctx.region + ')' : ''}:\n${anr}\n- **${t0 ? hm(t0) + ' – Loslaufen' : 'Tour'} (${AP.fmtMin(durMin)} · ${AP.fmtNum(pick.up)} m ↑):** **${pick.name}** – ${whyTour(pick, d, ctx)}.\n{{tour:${pick.key}}}${hutLine}${t1 ? `\n- **ca. ${hm(t1)} – Am Ziel**, mit 45 Minuten Pause gerechnet.${bk ? `\n- **${AP.fmtTime(bk.dep)} – Rückfahrt** ab ${bk.from || pick.es?.name || ''}, an **${AP.fmtTime(bk.arr)}** in ${home.name}.` : bkL ? `\n- **Rückfahrt:** danach fährt an diesem Tag nichts mehr, erst am ${AP.transit.whenTxt(bkL)}.` : ''}` : ''}\n- **Wetter:** ${d ? `${AP.wxText(d.code)}, ${Math.round(d.tmin)}°–${Math.round(d.tmax)}°` : 'gerade nicht abrufbar'}${sunset ? ` · Sonnenuntergang **${sunset} Uhr**` : ''}.${late ? '\n**Achtung:** So wird es knapp mit dem Tageslicht. Nimm eine kürzere Tour oder fahr früher los.' : ''}\nSoll ich die **Packliste** oder **genaue ÖV-Zeiten** für diesen Plan holen?\n{{fragen:ÖV-Verbindung prüfen|Was soll ich mitnehmen?|Lieber kürzerer Plan|Andere Region}}`;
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
      const regLine = ranked.slice(0, 3).map((x) => `**${x.r.name}** (${x.g ? `${AP.where.hrs(x.g.sun)}, ${Math.round(x.g.high.tmax)}° am Berg` : x.w?.code != null ? `${AP.wxText(x.w.code)}, ${Math.round(x.w.tmax)}°` : '–'})`).join(' · ');
      const cards = topSights.map((x) => `- **${x.s.name}** – ${x.s.desc}\n{{ort:${x.s.name}|${x.s.ll[1].toFixed(5)}|${x.s.ll[0].toFixed(5)}}}`).join('\n');
      return `Für **${dayLbl}** sieht das Wetter hier am freundlichsten aus: ${regLine}.\nAm besten steht es **${inReg(best.r.name)}**. Die Karte in *Entdecken* zeigt dir alle Gebiete auf einen Blick. 3 Ziele dort:\n${cards}\nSoll ich dir dort gleich passende Routen oder einen Tagesplan zusammenstellen?\n{{fragen:Touren ${inReg(best.r.name)}|Tagesplan ${inReg(best.r.name)}|Schnee & Nebel prüfen|Andere Region}}`;
    }

    // 11. Regenprogramm
    if (/bei\s+regen|regenwetter|schlechtwetter|drinnen|höhle|schloss/i.test(text)) {
      const picks = AP.data.sights.filter((s) => /höhle|grotte|schloss|kloster|museum|schlucht|altstadt|dorf/i.test(s.name + ' ' + s.desc + ' ' + s.cat)).slice(0, 3);
      const cards = picks.map((s) => `- **${s.name}** (${s.region}): ${s.desc}\n{{ort:${s.name}|${s.ll[1].toFixed(5)}|${s.ll[0].toFixed(5)}}}`).join('\n');
      return `Bei Regen oder unsicherem Wetter sind Höhlen, Schluchten, Schlösser und schöne Altstädte ideal:\n${cards}\nMöchtest du lieber eine Region eingrenzen oder prüfen, wo es heute trocken bleibt?\n{{fragen:Wo ist heute das schönste Wetter?|Im Tessin suchen|In der Zentralschweiz}}`;
    }

    // 12. Schöne / spezielle Orte, Seen, Wasserfälle, Brücken, Bahnen, Dörfer
    const wantSights = /schön\w*\s+ort|speziell|ausflug|sehens|brücke|hängebrücke|bahn|pass\b|wasserfall|schlucht|see\b|dorf|altstadt|gletscher|aussicht/i.test(text) && !/rundtour|wanderung|skitour|schneeschuh|route/i.test(text);
    if (wantSights) {
      let sights = AP.data.sights.filter((s) => (winter ? s.season !== 'sommer' : s.season !== 'winter'));
      if (/brücke|hängebrücke|bahn|speziell|pass|staumauer|cliff|thrill/i.test(text)) sights = sights.filter((s) => s.cat === 'speziell' || /brücke|bahn|cliff|thrill|pass/i.test(s.name + ' ' + s.desc));
      else if (/see\b/i.test(text)) sights = sights.filter((s) => s.cat === 'see' || /see/i.test(s.name + ' ' + s.desc));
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
      return `Hier sind 3 richtig gute Orte für **${dayLbl}**${ctx.region ? ' in/um **' + ctx.region + '**' : ''} – nach bestem Wetter geordnet:\n${lines}\nSoll ich dir dazu passende Routen heraussuchen oder einen Tagesplan bauen?\n{{fragen:Passende Rundtour (2–3 h)|Tagesplan erstellen|Spezielle Hängebrücken & Bahnen|Andere Region}}`;
    }

    // 13. Standard: Persönliche Tourenberatung (nur echte Touren >= 45 min) mit Live-Wetter, Begründung & Sicherheitshinweis
    await AP.data.all.catch(() => {});
    const seen = (ctx.seen ||= new Set());
    const realTour = (t) => (t.min || AP.data.time(t) || 0) >= 45;
    let list = AP.data.tours.filter((t) => winter === t.winter && realTour(t));
    if (ctx.kind) list = list.filter((t) => t.kind === ctx.kind);
    else if (winter) list = list.filter((t) => t.kind !== 'skitour');
    if (ctx.loop) list = list.filter((t) => t.loop);
    if (ctx.maxMin) list = list.filter((t) => AP.data.time(t) <= ctx.maxMin);
    if (ctx.minMin) list = list.filter((t) => AP.data.time(t) >= ctx.minMin);
    // Weiche Wünsche: gibt es dafür zu wenig Touren, wird es unten gesagt statt still ignoriert
    const missed = [];
    const want = (on, fn, lbl) => { if (!on) return; const m = list.filter(fn); if (m.length >= 2) list = m; else missed.push(lbl); };
    // Zuerst die Gegend: ein Wunsch soll dort erfüllt sein, nicht irgendwo in der Schweiz
    if (ctx.ll) for (const km of [ctx.maxDistKm || 15, 25, 35, 55].filter((k, i) => !i || k > (ctx.maxDistKm || 15))) { const n = list.filter((t) => AP.dist(ctx.ll, t.s) <= km * 1000); if (n.length >= (km < 35 ? 4 : 2)) { list = n; break; } }
    want(ctx.maxKm, (t) => (t.km || 0) <= ctx.maxKm, `höchstens ${Math.round(ctx.maxKm)} km`);
    want(ctx.minKm, (t) => (t.km || 0) >= ctx.minKm, `mindestens ${Math.round(ctx.minKm)} km`);
    if (ctx.maxUp) list = list.filter((t) => (t.up || 0) <= ctx.maxUp);
    want(ctx.minTop, (t) => (t.max || 0) >= ctx.minTop, `höher als ${AP.fmtNum(ctx.minTop)} m`);
    want(ctx.noExpose, (t) => AP.data.techLevel(t) <= 1, 'ohne ausgesetzte Stellen');
    want(ctx.oevOnly, (t) => !!t.ss?.name, 'mit Haltestelle am Start');
    if (ctx.aboveFog) { const fg = await AP.fog?.at?.(Date.now()).catch(() => null); const minE = fg?.top ? fg.top + 150 : 1400; want(true, (t) => (t.max || 0) >= minE, 'über dem Nebel'); }
    want(ctx.kids || ctx.level === 'easy', (t) => t.effort <= 1 && (t.up || 0) <= 450 && AP.data.techLevel(t) <= 1, 'leicht');
    want(ctx.dog, (t) => AP.data.techLevel(t) <= 2, 'mit Hund');
    want(/see\b/i.test(text), (t) => /see/i.test(t.name + ' ' + t.fromTo), 'mit einem See');
    { const fresh = list.filter((t) => !seen.has(t.key)); if (fresh.length >= 3) list = fresh; }

    let ranked = list.map((t) => ({
      t,
      d: ctx.ll ? AP.dist(ctx.ll, t.s) / 1000 : 0,
      sc: (ctx.ll ? (AP.dist(ctx.ll, t.s) / 1000) * (ctx.sortNear ? 2.4 : 1) : 0)
        - (t.l === 'kl' ? 28 : 0)
        - (t.loop ? 10 : 0)
        - (ctx.minTop ? ((t.max || 0) - ctx.minTop) / 40 : 0)
        - (ctx.level === 'hard' && (t.up || 0) >= 700 ? 20 : 0)
        + Math.random() * 6
    }));
    if (ctx.ll) {
      const lim = ctx.maxDistKm || 35;
      const near = ranked.filter((x) => x.d <= lim);
      if (near.length >= 2) ranked = near;
      else {
        const near2 = ranked.filter((x) => x.d <= Math.max(lim * 1.8, 55));
        if (near2.length >= 2) ranked = near2;
      }
    }
    ranked.sort((a, b) => a.sc - b.sc);
    const cand = ranked.slice(0, 8).map((x) => x.t);
    if (!cand.length) {
      const act_ = activeFilters(ctx);
      return `Dazu passt keine Tour${ctx.region ? ' rund um **' + ctx.region + '**' : ''}.${act_.length ? ` Ich suche gerade mit: **${act_.join(', ')}**.` : ''} Was soll ich lockern?\n{{fragen:${act_.length ? 'Filter zurücksetzen|' : ''}Ganze Schweiz durchsuchen|Wo ist heute das schönste Wetter?}}`;
    }
    const wx = await AP.weather.daily(cand.map((t) => ({ ll: AP.discover?.highPoint ? AP.discover.highPoint(t) : t.s, ele: t.max })), day).catch(() => []);
    const best = cand.map((t, i) => ({ t, w: wx[i] })).sort((a, b) => {
      const sw = (w) => (!w || w.code == null ? 50 : (w.pp || 0) * 1.5 + (w.code <= 2 ? -35 : w.code >= 51 ? 75 : 0));
      return sw(a.w) - sw(b.w);
    }).slice(0, 3);
    best.forEach(({ t }) => seen.add(t.key));
    ctx.lastTours = best.map((x) => x.t); delete ctx.lastRoute; delete ctx.activeTour;
    const hasWx = best.some((x) => x.w?.code != null);
    // Vorgeschlagene Routen gleich visuell als Übersicht auf der Karte zeigen
    try {
      AP.map.showTours(ctx.lastTours, { numbered: ctx.lastTours });
      const ovPts = ctx.lastTours.flatMap((t) => [t.s, t.e].filter(Boolean));
      if (ovPts.length) AP.map.fit(ovPts, { maxZoom: 11.8, duration: 420 });
    } catch {}

    // Bei ÖV-Wunsch direkt echte SBB-Fahrzeiten für die 3 Vorschläge holen
    const oevMap = new Map();
    if (ctx.oevOnly && AP.home()?.name) {
      await Promise.all(best.map(async ({ t }) => {
        if (!t.ss?.name) return;
        const c = (await homeConn(t.ss.id || t.ss.name, { date: day, time: isToday ? undefined : '08:00', limit: 1 }))[0];
        if (c) oevMap.set(t.key, ` · ÖV ${AP.fmtMin(c.min)}`);
      }));
    }

    let safety = '';
    if (winter && best[0]) {
      const ava = await AP.avalanche.at(AP.discover?.highPoint ? AP.discover.highPoint(best[0].t) : best[0].t.s, best[0].t.max, best[0].t.mn).catch(() => null);
      if (ava?.tr?.n >= 3) safety = `\n**Sicherheit:** Im Gebiet gilt aktuell Lawinenstufe **${ava.tr.n} (${ava.tr.label})** – bleibe auf gesicherten Wegen und prüfe das SLF-Bulletin vor dem Start.`;
    }
    const body = best.map(({ t, w }) => {
      const wt = w?.code != null ? `${AP.wxText(w.code)}, ${Math.round(w.tmax)}°` : '';
      const tech = t.tech ? ` · ${AP.data.techText(t)}` : '';
      const oev = oevMap.get(t.key) || (t.ss?.name ? ` · ÖV ${t.ss.name}` : '');
      return `- **${t.name}** (${AP.fmtMin(AP.data.time(t))}, ${AP.fmtNum(t.up)} m ↑${tech}${wt ? ' · ' + wt : ''}${oev}) – *${whyTour(t, w, ctx)}*\n{{tour:${t.key}}}`;
    }).join('\n');
    const chips = [
      'Näher bei mir',
      'Höher hinauf',
      'Wie lange dauert das?',
      ctx.oevOnly ? 'Lieber kürzer / leichter' : 'Mit ÖV prüfen'
    ];
    const where_ = ctx.region ? ' rund um **' + ctx.region + '**' : '';
    const hrNow = new Date().getHours();
    const lateNote = isToday && hrNow >= (winter ? 14 : 17) ? '\n**Zeit:** Heute reicht das Tageslicht dafür kaum noch. Sag einfach *morgen*, dann suche ich mit dem Wetter von morgen.' : '';
    if (lateNote) chips.unshift('Lieber morgen');
    const one = best.length === 1 ? 'passt diese Tour' : `passen diese ${best.length}`;
    const intro = changes.length && !hadTours
      ? `Für **${dayLbl}**${where_} ${one}${changes.filter((c) => !/umgestellt|gewechselt/.test(c)).length ? ` (${changes.filter((c) => !/umgestellt|gewechselt/.test(c)).join(', ')})` : ''}:`
      : changes.length
      ? pick([`Alles klar: ${changes.join(', ')}. Für **${dayLbl}**${where_} ${one}:`, `Gut, ${changes.join(', ')}. Für **${dayLbl}**${where_} ${one}:`])
      : pick([`Für **${dayLbl}**${where_} passen diese ${best.length === 1 ? 'Route' : best.length + ' Routen'}${hasWx ? ' mit dem aktuellen Wetter' : ''} am besten:`, `Meine Tipps für **${dayLbl}**${where_}${hasWx ? ', nach Wetter sortiert' : ''}:`, `Das würde ich **${dayLbl}**${where_} machen:`]);
    const outro = pick(['Sag mir, was ich ändern soll (z. B. *näher*, *höher*, *mit ÖV*, *flacher*), oder plane eine eigene Strecke: *von A über B nach C*.', 'Soll ich eine davon anpassen, z. B. *über eine Hütte* oder *als Rundtour*? Oder nenn mir einfach Start und Ziel, dann plane ich dir die Route genau.', `Gefällt dir keine? Sag *andere Vorschläge*, oder schreib z. B. *Rundtour ab ${ctx.region || 'Kandersteg'} über …*.`]);
    const noWx = hasWx ? '' : `\n${navigator.onLine === false ? 'Du bist gerade offline, darum ohne Wetter und Fahrplan.' : 'Das Wetter ist gerade nicht abrufbar.'}`;
    const missTxt = missed.length ? `\n**Nicht erfüllt:** ${missed.join(', ')}. Dafür gibt es hier zu wenig Touren, darum zeige ich dir die nächstbesten.` : '';
    return `${intro}\n${body}${missTxt}${safety}${lateNote}${noWx}\n${outro}\n{{fragen:${chips.join('|')}}}`;
  };
  const STATUS = { search_tours: 'Suche Touren', tour_details: 'Lese Tour', find_place: 'Suche Ort', weather: 'Hole Wetter', connections: 'Suche Verbindungen', departures: 'Lese Abfahrten', snow_and_avalanche: 'Prüfe Schnee und Lawinen', sights: 'Suche Ausflugsziele', plan_route: 'Plane Route auf den Wanderwegen', app_action: 'Stelle die App ein' };

  // ---------- Ansicht ----------
  const mdText = (s) => AP.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*(?:[-•*]|\d+\.) (.+)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/(<br>)+(<ul>|$)/g, '$2').replace(/<\/ul>(<br>)+/g, '</ul>');
  // Karten im Chat: {{tour:KEY}}, {{ort:Name|lat|lon}}, {{fotos:Name|lat|lon}}, {{halt:Name}}; Antwortknöpfe: {{fragen:A|B}}
  function cardHtml(kind, arg) {
    if (kind === 'tour') {
      const t = AP.data.get?.(arg.trim());
      if (!t) return `<button class="ai-card" data-tour="${AP.esc(arg.trim())}"><span class="aic-ic">${AP.ic('route', 20)}</span><div class="grow"><b>Tour ansehen</b></div><span class="aic-go">${AP.ic('next', 16)}</span></button>`;
      const hp = AP.discover?.highPoint ? AP.discover.highPoint(t) : t.s;
      const facts = [AP.fmtMin(AP.data.time(t)), AP.fmtKm(t.km), AP.fmtNum(t.up) + ' m ↑', t.loop ? 'Rundtour' : ''].filter(Boolean).join(' · ');
      return `<button class="ai-card ai-vis" data-tour="${AP.esc(t.key)}">
        ${tourNo ? `<span class="aic-num">${tourNo++}</span>` : ''}<div class="aic-photo ${t.winter ? 'win' : ''}" data-aill="${hp[0].toFixed(4)},${hp[1].toFixed(4)}" data-ainame="${AP.esc(t.name)}" data-aifrom="${AP.esc(t.from || '')}">
          <span class="aic-badge">${AP.esc(t.tech ? AP.data.techText(t) : t.effortText)}</span>
        </div>
        <div class="aic-body"><div class="grow"><b>${AP.esc(t.name)}</b><small>${facts}</small></div><span class="aic-go">Ansehen ${AP.ic('next', 14)}</span></div>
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
      const facts = [AP.fmtMin(r.min), AP.fmtKm(r.km), AP.fmtNum(r.up) + ' m ↑', AP.fmtNum(r.dn) + ' m ↓', 'T' + r.T].join(' · ');
      const oev = r.ss ? `${AP.ic('train', 13)} Start ${AP.esc(r.ss.name)}${r.ss.d > 150 ? ` (${AP.fmtNum(r.ss.d)} m zu Fuss)` : ''}${r.es && r.es.id !== r.ss.id ? ` · Ziel ${AP.esc(r.es.name)}${r.es.d > 150 ? ` (${AP.fmtNum(r.es.d)} m)` : ''}` : r.loop || r.back ? ' · zurück zum Start' : ''}` : '';
      return `<div class="ai-route" data-rid="${AP.esc(r.id)}">
        <button class="air-map" data-rshow="${AP.esc(r.id)}" aria-label="Auf der Karte zeigen">${routeSvg(r)}<span class="air-tag">${r.loop ? 'Rundtour' : r.back ? 'Hin und zurück' : 'A → B'} · ${r.marked}% Wanderweg</span></button>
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
  const md = (src, last) => {
    const parts = [], q = [];
    const keys = [...String(src || '').matchAll(/\{\{\s*tour\s*:((?:\{[^{}]*\}|[^{}])*)\}\}/gi)].map((m) => m[1].trim());
    tourNo = keys.length > 1 ? 1 : 0;
    const txt = String(src || '').replace(/\{\{\s*(tour|ort|fotos|halt|route|notruf|fragen)\s*:((?:\{[^{}]*\}|[^{}])*)\}\}/gi, (m, k, a) => { k = k.toLowerCase(); if (k === 'fragen') { q.push(...a.split('|').map((x) => x.trim()).filter(Boolean)); return ''; } parts.push(cardHtml(k, a)); return `\u0000${parts.length - 1}\u0000`; });
    let html = mdText(txt.replace(/\n{3,}/g, '\n\n').trim()).replace(/(?:<br>)*\u0000(\d+)\u0000(?:<br>)*/g, (m, n) => parts[+n]);
    if (keys.length > 1) { const mp = toursMapHtml(keys); if (mp) { const at = html.indexOf('<button class="ai-card'); html = at > 0 ? html.slice(0, at) + mp + html.slice(at) : mp + html; } }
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
    }
    AP.app.go('ai', q ? { q } : opts.tour ? { tourNew: 1 } : {});
  };
  AI.render = (el, p = {}) => {
    if (!AI.msgs.length) AI.msgs = AP.store.get(KEY, []);
    if (AI.srv === null && !AI.key()) AI.probe().then((on) => { if (on && AP.app.view === 'ai' && !AI.busy) AI.render(el); });
    el.innerHTML = `
      <div class="ai-hero"><div class="row" style="justify-content:space-between;align-items:flex-start"><h1>${AP.ic('spark', 22)} Berg-KI</h1><div class="row" style="gap:6px">${AI.history().length ? `<button class="btn sm ghost" id="aiHist">${AP.ic('clock', 16)} Verlauf</button>` : ''}${AI.msgs.length ? `<button class="btn sm ghost" id="aiNew">${AP.ic('plus', 16)} Neu</button>` : ''}</div></div>
      <p>Plant Routen genau auf den Wanderwegen, kennt Wetter, Fahrplan und alle Touren und bedient die Karte für dich. Schreib z. B. <b>«von Wengen über Männlichen nach Grindelwald»</b> oder <b>«zeig mir das Regenradar»</b>.</p></div>
      ${AI.msgs.length || AI.ctx.activeTour ? '' : '<div id="aiPlan"></div>'}
      <div class="chat" id="aiChat"></div>
      <div class="ai-status muted" id="aiStatus"></div>
      <button type="button" class="btn sm ghost hidden" id="aiStop" style="margin:4px 0">Abbrechen</button>
      ${AI.ctx.activeTour ? `<div class="ai-about">${AP.ic('route', 15)}<span>Es geht um <b>${AP.esc(AI.ctx.activeTour.name)}</b></span><button type="button" id="aiOff" aria-label="Nicht mehr auf diese Tour beziehen">${AP.ic('close', 14)}</button></div>` : ''}
      <div class="chips" id="aiSug">${AI.msgs.length && !(AI.ctx.activeTour && p.tourNew) ? '' : SUGGEST().map((s) => `<button class="chip">${AP.esc(s)}</button>`).join('')}</div>
      <p class="muted ai-mode">${AI.mode() === 'gemini' ? 'Aktive KI: <b>Live-KI</b> mit deinem Google-Schlüssel.' : AI.mode() === 'claude' ? `Aktive KI: <b>${AP.esc((AI.MODELS.find(([id]) => id === AI.model()) || [])[1]?.replace(/ \(.*/, '') || 'Claude')}</b> mit deinem Schlüssel.` : AI.mode() === 'server' ? 'Aktive KI: <b>Cloud-KI</b>.' : 'Aktive KI: <b>Berg-KI</b>, gratis und ohne Konto. Für freiere Gespräche kannst du einen eigenen Schlüssel eintragen.'} <button class="linkbtn" id="aiSet">${AP.ic('lock', 13)} KI-Schlüssel</button></p>
      <form class="ai-input" id="aiForm"><textarea id="aiQ" rows="1" placeholder="${AI.ctx.activeTour ? 'Frag etwas zu dieser Tour' : 'Was möchtest du unternehmen?'}"></textarea><button class="btn primary" type="submit" aria-label="Senden">${AP.ic('send', 18)}</button></form>`;
    AP.trip.card(AP.$('#aiPlan', el), { go: false, slim: true });
    const chat = AP.$('#aiChat', el), inp = AP.$('#aiQ', el);
    const add = (cls, html) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.appendChild(d); hydrateAiMedia(d); toEnd(); return d; };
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
        if (pts.length) { AP.map.fit(pts, { maxZoom: 11.8, duration: 380 }); aiBaseCam = null; return; }
      }
      if (aiBaseCam && AP.map.gl && !AP.map.noGL) {
        const c = aiBaseCam; aiBaseCam = null;
        AP.map.gl.easeTo({ ...c, duration: 380 });
      }
    };
    chat.addEventListener('mouseover', (e) => {
      const card = e.target.closest('.ai-card[data-tour]');
      if (!card) {
        if (aiHoverKey) { clearTimeout(aiHoverT); aiHoverT = setTimeout(aiRestoreCam, 120); }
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
      AP.map.fit(pts, { maxZoom: 13.6, duration: 400 });
    });
    chat.addEventListener('mouseleave', () => {
      if (aiHoverKey) { clearTimeout(aiHoverT); aiHoverT = setTimeout(aiRestoreCam, 120); }
    });
    chat.addEventListener('click', (e) => {
      const tm = e.target.closest('[data-tmap]');
      if (tm) {
        const ts = tm.dataset.tmap.split(',').map((k) => AP.data.get(k)).filter(Boolean);
        AI.ctx.lastTours = ts;
        AP.map.clearRoute?.(); AP.map.showTours(ts, { numbered: ts });
        AP.map.fit(ts.flatMap((t) => t.g), { maxZoom: 12.5 });
        if (!AP.wide()) AP.panel.set('peek');
        return;
      }
      const rb = e.target.closest('[data-rshow],[data-rsave]');
      if (rb) {
        const r = AI.routes[rb.dataset.rshow || rb.dataset.rsave];
        if (!r) return AP.toast('Route nicht mehr gespeichert');
        if (rb.dataset.rshow) { AI.showRoute(r, true); return; }
        rb.disabled = true;
        AI.saveRoute(r).then((t) => { AP.toast(`«${t.name}» bei «Meine» gespeichert`); AP.tour.open(t.key); }).catch((er) => { rb.disabled = false; AP.toast(er.message || 'Speichern ging nicht'); });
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
      status: (s) => { AP.$('#aiStatus', el).textContent = s; }
    };
    const stopB = AP.$('#aiStop', el); if (stopB) { stopB.onclick = () => AI.stop(); stopB.classList.toggle('hidden', !AI.busy); }
    const send = async (q) => {
      q = q.trim();
      if (!q || AI.busy) return;
      AI.busy = true; AI._pend = q; follow = true;
      try { await answer(q); }
      finally {
        AI.busy = false; AI._pend = null;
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
      if (/(?:^|[^a-zäöü])(notfall|notruf|unfall|verletzt|abgestürzt|verschüttet|verirrt|bergrettung|rega|bewusstlos|gebrochen)(?![a-zäöü])|^(hilfe|sos|help)[\s!.]*$/i.test(q)) {
        const a = `**Bei einem Notfall sofort anrufen: Rega 1414 oder 112.**\n{{notruf:1}}\nDort stehen auch deine Koordinaten zum Vorlesen. Bleibt zusammen, schützt euch vor Kälte und Wind und lasst das Telefon frei.${/^(hilfe|help)/i.test(q) ? '\nSuchst du Hilfe zur App? Dann frag mich einfach, was du unternehmen möchtest.\n{{fragen:Was kannst du?|Wo ist heute das schönste Wetter?}}' : ''}`;
        keepMsg(q, a); ui.update(ui.bot(), a);
        return;
      }
      // Ohne eigenen API-Schlüssel und ohne App-Server IMMER sofort die schnelle Berg-KI nutzen (kein kaputtes Pollinations!)
      if (!AI.key() && AI.srv === null) await AI.probe();
      if (AI.mode() === 'free' || navigator.onLine === false) {
        const b = ui.bot();
        ui.status('Prüfe Live-Wetter, Orte und Touren …');
        let loc = '';
        try {
          if (/^(hallo|hoi|hi|hey|sali|grüezi|servus|moin|guten\s+(morgen|tag|abend)|wie\s+geht|was\s+kannst\s+du)[\s!?.]*$/i.test(q)) {
            loc = `Hoi! Ich bin deine **All in Alps KI** für die ganze Schweiz.\nIch plane dir **Tagesausflüge & Routen** mit Live-Wetter, prüfe **Schnee, Nebel, Wolken & Lawinen**, finde **Hütten, Seen & Geheimtipps** und passe jede Tour sofort an (z. B. *kürzer*, *leichter*, *andere Region*).\nWorauf hast du Lust?\n{{fragen:Wo ist heute das schönste Wetter?|Tagesplan fürs Wochenende|Gemütliche Rundtour (2–3 h)|Schöne Berghütten & Orte}}`;
          } else {
            loc = await AI.local(q);
          }
        } catch (err) {
          console.warn('AI.local:', err);
          loc = `${navigator.onLine === false ? 'Du bist gerade offline, darum konnte ich das nicht nachsehen.' : 'Das konnte ich gerade nicht nachsehen.'} Sag mir kurz **wo** (z. B. Zentralschweiz, Berner Oberland, Wallis, Tessin) und **wie lange** du unterwegs sein möchtest – oder wähle direkt unten:\n{{fragen:Wo ist heute das schönste Wetter?|Tagesplan fürs Wochenende|Gemütliche Rundtour (2–3 h)|Schnee & Nebel prüfen}}`;
        }
        ui.status('');
        if (!loc) loc = `Sag mir einfach eine Region, ein Ziel oder worauf du Lust hast – ich suche dir sofort passende Touren, Fotos und Live-Wetter heraus!\n{{fragen:Wo ist heute das schönste Wetter?|Tagesplan fürs Wochenende|Schöne Orte & Seen}}`;
        loc = noRepeat(q, loc);
        keepMsg(q, loc);
        ui.update(b, loc);
        return;
      }
      try { await AI.ask(q, ui); }
      catch (e) {
        AP.$$('.msg.typing', chat).forEach((x) => x.remove());
        if (e?.user) { add('bot err', 'Abgebrochen.'); return; }
        // Live-KI ging nicht: sagen warum, und die Berg-KI antwortet trotzdem
        const loc = await AI.local(q).catch(() => '');
        add('bot err', AP.esc(e.message) + (loc ? ' Die Berg-KI antwortet dir stattdessen:' : ''));
        if (loc) { keepMsg(q, loc); add('bot', md(loc, true)); }
        toQuestion();
      }
    };
    AP.$('#aiForm', el).onsubmit = (e) => { e.preventDefault(); send(inp.value); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(inp.value); } });
    inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; });
    AP.$$('#aiSug .chip', el).forEach((b) => (b.onclick = () => send(b.textContent)));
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
      <p class="muted" style="margin:0 0 12px">Die <b>Berg-KI</b> geht ohne Schlüssel. Mit einem eigenen Schlüssel antwortet eine grosse Live-KI, die frei formulierte Fragen besser versteht. Sie nutzt die gleichen Touren, das Wetter, Schnee, Lawinen und den Fahrplan der App.</p>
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
        AP.toast(!v ? 'Berg-KI aktiv' : ok === 'ja' ? 'Schlüssel geprüft, Live-KI ist an' : 'Gespeichert. Prüfen ging gerade nicht (kein Netz)');
        done && done();
      };
      const del = AP.$('#aiKeyDel', c); if (del) del.onclick = () => { AP.store.set('aiKey', ''); AP.store.set('aiModel', ''); close(); AP.toast('Schlüssel entfernt'); done && done(); };
    });
  };
})();
