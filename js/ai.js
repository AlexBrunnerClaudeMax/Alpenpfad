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
  // Modelle (Stand Dez. 2026, laut Anthropic-Modellliste gültig). Wählbar unter «KI-Einstellungen», auch eigene ID möglich.
  AI.MODELS = [['claude-opus-5-5', 'Claude Opus 5.5 (beste Antworten)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (schnell, günstiger)'], ['claude-haiku-5-5', 'Claude Haiku 5.5 (am günstigsten)'], ['claude-opus-4-6', 'Claude Opus 4.6 (ältere Generation)'], ['claude-sonnet-4-5', 'Claude Sonnet 4.5 (ältere Generation)'], ['claude-haiku-4-5', 'Claude Haiku 4.5 (ältere Generation)']];
  const DEFAULT_MODEL = 'claude-opus-5-5';
  AI.model = () => { const m = AP.store.get('aiModel', '') || ''; return /^claude-[a-z0-9.-]{3,60}$/.test(m) ? m : DEFAULT_MODEL; };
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
  AI.mode = () => (AI.key() ? 'claude' : AI.srv ? 'server' : 'free');

  const SYSTEM = `Du bist der Planungsassistent der App «AlpenPfad Schweiz». Du hilfst beim Planen von Wanderungen, Winterwanderungen, Schneeschuhtouren, Skitagen und Ausflügen in der Schweiz.
Sprache: Schweizer Hochdeutsch (immer «ss», nie das deutsche Eszett), Du-Form, freundlich und gesprächig wie ein erfahrener Bergführer, aber kurz: höchstens 5 Sätze oder eine kurze Liste, keine Tabellen.
So führst du das Gespräch:
1. Fehlen wichtige Angaben (Tag, wie lange, wie fit, Region, mit Kindern/Hund, ÖV oder Auto), stelle zuerst eine kurze Rückfrage, statt gleich Touren aufzuzählen. Höchstens eine Rückfrage pro Antwort.
2. Hast du genug Angaben, schlage 2 bis 3 passende Touren vor, je mit einem Satz, warum sie passen. Frag danach, welche der Nutzer genauer ansehen möchte oder ob du etwas anpassen sollst.
3. Öffne nie selbst eine Seite. Zeig Touren, Orte und Haltestellen als Karte im Chat, der Nutzer tippt selbst darauf. Schreibe dazu auf eine eigene Zeile: {{tour:SCHLÜSSEL}} für eine Tour (Schlüssel aus den Daten), {{ort:Name|Breite|Länge}} für einen Ort, {{halt:Name}} für eine Haltestelle.
4. Beende jede Antwort mit 2 bis 4 kurzen Antwortvorschlägen für den Nutzer auf einer eigenen Zeile: {{fragen:Vorschlag 1|Vorschlag 2|Vorschlag 3}} (je höchstens 5 Wörter).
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
    const o = AP.settings.origin || (AP.map.me && { ll: AP.map.me.ll, name: 'Standort' });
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
      const o = AP.settings.origin;
      const from = i.from || o?.name;
      if (!from) throw new Error('Kein Startort');
      const cs = await AP.transit.connections(from, i.to, { date: i.date, time: i.time, arrival: !!i.arrival, limit: 4 });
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
    async sights(i) {
      await AP.data.ready;
      const c = await where(i);
      return AP.data.near(c.ll, (i.radius_km || 30) * 1000, AP.data.sights).slice(0, 8).map((o) => ({ id: o.x.id, name: o.x.name, art: AP.place.CAT[o.x.cat], region: o.x.region, saison: o.x.season, beschreibung: o.x.desc, distanz_km: +(o.d / 1000).toFixed(1), lat: o.x.ll[1], lon: o.x.ll[0] }));
    }
  };

  // ---------- Gespräch ----------
  function context() {
    const o = AP.settings.origin, t = AP.tour.cur?.t, my = AP.mytour.get?.(), mt = my?.key ? AP.data.get(my.key) : null;
    return [`Heute: ${new Date().toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${AP.fmtTime(new Date())} Uhr`, `Saison: ${AP.settings.season === 'winter' ? 'Winter' : 'Sommer'}`, o ? `Startort: ${o.name}` : 'kein Startort', `Tempo-Faktor: ${AP.settings.tempo}`, t ? `Gerade offen: Tour ${t.name} (${t.key})` : '', mt ? `Gewählte Tour: ${mt.name} (${mt.key})${my.date ? ' am ' + my.date : ''}` : ''].filter(Boolean).join('. ');
  }

  // Vorab in der App suchen, damit die KI meist mit einer einzigen Anfrage antworten kann (schneller)
  const NOPLACE = /^(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Wochenende|Winter|Sommer|Herbst|Frühling|Morgen|Abend|Nachmittag|Vormittag|Mittag|Moment|Allgemeinen|Schnee|Regen|Nebel|Juli|August|Juni|September|Oktober|Mai|Kinder|Hund|ÖV|Auto|Zug)$/i;
  function placeOf(q) {
    const m = q.match(/\b(?:in|im|bei|beim|am|um|ab|von|nach|rund um|nähe von|nahe|region|gegend|richtung)\s+(?:der |dem |den |die )?([A-ZÄÖÜ][\wäöüéèà'.-]*(?:[\s-](?:[A-ZÄÖÜ][\wäöüéèà'.-]*|am|an|der|im|ob|bei))*)/g) || [];
    for (const x of m) { const n = x.replace(/^\S+\s+(?:der |dem |den |die )?/, '').replace(/\s+(am|an|der|im|ob|bei)$/i, '').trim(); if (n && !NOPLACE.test(n.split(/\s/)[0])) return n; }
    return null;
  }
  function dayOf(q) {
    const d = new Date(); const iso = (x) => AP.isoDate(x);
    if (/übermorgen/i.test(q)) { d.setDate(d.getDate() + 2); return iso(d); }
    if (/\bmorgen\b/i.test(q) && !/\bam morgen\b/i.test(q)) { d.setDate(d.getDate() + 1); return iso(d); }
    if (/\bheute\b/i.test(q)) return iso(d);
    const W = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
    let w = W.findIndex((x) => new RegExp('\\b' + x, 'i').test(q));
    if (w < 0 && /wochenende/i.test(q)) w = 6;
    if (w >= 0) { const add = (w - d.getDay() + 7) % 7; d.setDate(d.getDate() + add); return iso(d); }
    return null;
  }
  async function prefetch(q) {
    const out = {};
    const season = /winter|schnee|schneeschuh|\bski|rodel|langlauf/i.test(q) ? 'winter' : /sommer|baden|badesee/i.test(q) ? 'summer' : AP.settings.season;
    const mm = q.match(/(\d+(?:[.,]\d+)?)\s*(?:h\b|std|stunden?)/i);
    const max = mm ? Math.round(parseFloat(mm[1].replace(',', '.')) * 60) + 20 : undefined;
    const near = placeOf(q), day = dayOf(q);
    const loop = /rundtour|rundweg|rundwanderung/i.test(q) || undefined;
    const kind = /schneeschuh/i.test(q) ? 'snowshoe' : /skitour/i.test(q) ? 'skitour' : undefined;
    const job = [];
    if (/tour|wander|weg|ausflug|wohin|wo kann|vorschlag|empfiehl|route|gipfel|see|hütte|schneeschuh|winter/i.test(q) || near) job.push(TOOLS.search_tours({ near: near || undefined, season, max_minutes: max, loop_only: loop, kind, limit: 8 }).catch(() => (near ? TOOLS.search_tours({ season, max_minutes: max, loop_only: loop, kind, limit: 6 }).then((r) => ({ ...r, hinweis: `Ort «${near}» nicht gefunden, Touren ab Startort` })) : null)).then((r) => r && (out.touren = r)).catch(() => {}));
    if (day || /wetter|regen|sonne|gewitter/i.test(q)) job.push(TOOLS.weather({ place: near || undefined, date: day || undefined }).then((r) => (out.wetter = r)).catch(() => {}));
    await Promise.race([Promise.all(job), new Promise((r) => setTimeout(r, 6000))]);
    return Object.keys(out).length ? out : null;
  }
  const userText = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).filter((b) => b.type === 'text' && !/^<app_daten>/.test(b.text)).map((b) => b.text).join(''));

  // ---------- Claude (eigener Schlüssel) ----------
  let sdkP = null;
  const loadSdk = () => (sdkP ||= new Promise((res, rej) => { if (window.Anthropic) return res(window.Anthropic); const sc = document.createElement('script'); sc.src = window.__AP_SDK ? URL.createObjectURL(new Blob([window.__AP_SDK], { type: 'text/javascript' })) : 'vendor/anthropic.js'; sc.onload = () => res(window.Anthropic); sc.onerror = () => { sdkP = null; rej(new Error('Die KI konnte nicht geladen werden. Bitte Internet prüfen.')); }; document.head.appendChild(sc); }));
  async function turnClaude(onText) {
    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey: AI.key(), dangerouslyAllowBrowser: true, maxRetries: 2 });
    try {
      const model = AI.model();
      const st = client.beta.messages.stream({
        model,
        max_tokens: 16000,
        ...AI.reqOpts(model),
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'Kontext aus der App: ' + context() }],
        messages: AI.msgs.slice(-60)
      });
      st.on('text', (t) => onText(t));
      const msg = await st.finalMessage();
      return { stop: msg.stop_reason, content: msg.content };
    } catch (e) {
      const status = e?.status;
      throw new Error(status === 401 ? 'Der Claude-Schlüssel ist ungültig. Unten bei «KI-Einstellungen» prüfen.' : status === 429 ? 'Gerade zu viele Anfragen. Bitte kurz warten.' : status === 400 && /credit|balance/i.test(e?.message || '') ? 'Auf dem Claude-Konto ist kein Guthaben mehr.' : 'Claude ist gerade nicht erreichbar. ' + (e?.message ? '(' + String(e.message).slice(0, 120) + ')' : ''));
    }
  }

  // ---------- Eigener Server (/api/ai): eine Runde des Modells, als NDJSON gestreamt ----------
  async function turnServer(onText) {
    let r;
    try { r = await fetch('api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: AI.msgs.slice(-60), context: context(), model: AI.model() }) }); }
    catch { AI.srv = false; return turnFree(onText); }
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
    for (let attempt = 0; attempt < 4; attempt++) {
      let res;
      try { res = await fetch(FREE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'openai', messages: toOpenAI(), tools: FREE_TOOLS(), private: true, stream: true }) }); }
      catch { throw new Error('Keine Verbindung zur KI. Bitte Internet prüfen.'); }
      if (res.status === 402 || res.status === 429 || res.status >= 500) {
        let wait = +(res.headers.get('retry-after') || 0);
        try { const m = (await res.clone().json())?.error?.message?.match(/after (\d+)\s*s/i); if (m) wait = +m[1]; } catch {}
        wait = Math.min(46, Math.max(3, wait || 8 + attempt * 8));
        for (let w = wait; w > 0; w--) { AI._ui?.status(`Die Gratis-KI ist kurz besetzt, nächster Versuch in ${w} s …`); await new Promise((r) => setTimeout(r, 1000)); }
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
  const turn = (onText) => (AI.mode() === 'claude' ? turnClaude(onText) : AI.mode() === 'server' ? turnServer(onText) : turnFree(onText));

  AI.ask = async (q, ui) => {
    AI.busy = true;
    AI._ui = ui;
    if (!AI.key() && AI.srv === null) await AI.probe();
    const start = AI.msgs.length;
    ui.status('Schaue in der App nach …');
    const pre = await prefetch(q).catch(() => null);
    AI._pre = pre;
    ui.status('');
    AI.msgs.push({ role: 'user', content: pre ? [{ type: 'text', text: q }, { type: 'text', text: '<app_daten>' + JSON.stringify(pre).slice(0, 9000) + '</app_daten>' }] : q });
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
            return { type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(out).slice(0, 12000) };
          } catch (e) { return { type: 'tool_result', tool_use_id: c.id, is_error: true, content: String(e.message || e) }; }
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
      AI.busy = false;
      ui.status('');
      AP.store.set(KEY, AI.msgs.slice(-40));
    }
  };
  // KI nicht erreichbar (403, besetzt, offline): passende Touren direkt aus dem Katalog der App zeigen
  AI.local = async () => {
    let r = AI._pre?.touren;
    if (!r?.touren?.length) r = await TOOLS.search_tours({ season: AP.settings.season, limit: 5 }).catch(() => null);
    const ts = (r?.touren || []).slice(0, 5);
    if (!ts.length) return '';
    return `Ohne KI, direkt aus dem Tourenkatalog der App${r.bezug ? ' (nahe ' + r.bezug + ')' : ''}:\n` + ts.map((t) => `{{tour:${t.key}}}`).join('\n');
  };
  const STATUS = { search_tours: 'Suche Touren', tour_details: 'Lese Tour', find_place: 'Suche Ort', weather: 'Hole Wetter', connections: 'Suche Verbindungen', departures: 'Lese Abfahrten', snow_and_avalanche: 'Prüfe Schnee und Lawinen', sights: 'Suche Ausflugsziele' };

  // ---------- Ansicht ----------
  const mdText = (s) => AP.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*(?:[-•*]|\d+\.) (.+)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/(<br>)+(<ul>|$)/g, '$2').replace(/<\/ul>(<br>)+/g, '</ul>');
  // Karten im Chat: {{tour:KEY}}, {{ort:Name|lat|lon}}, {{halt:Name}}; Antwortknöpfe: {{fragen:A|B}}
  function cardHtml(kind, arg) {
    if (kind === 'tour') {
      const t = AP.data.get?.(arg.trim());
      if (!t) return `<button class="ai-card" data-tour="${AP.esc(arg.trim())}"><span class="aic-ic">${AP.ic('route', 20)}</span><div class="grow"><b>Tour ansehen</b></div><span class="aic-go">${AP.ic('next', 16)}</span></button>`;
      const facts = [AP.fmtMin(AP.data.time(t)), AP.fmtKm(t.km), t.up + ' m ↑', t.loop ? 'Rundtour' : ''].filter(Boolean).join(' · ');
      return `<button class="ai-card" data-tour="${AP.esc(t.key)}"><span class="aic-ic">${AP.ic(t.winter ? 'snowshoe' : 'walk', 20)}</span><div class="grow"><b>${AP.esc(t.name)}</b><small>${facts}</small></div><span class="aic-go">Ansehen ${AP.ic('next', 14)}</span></button>`;
    }
    if (kind === 'ort') {
      const [n, la, lo] = arg.split('|').map((x) => x.trim());
      return `<button class="ai-card" data-place="${AP.esc(n)}" data-ll="${+lo || ''},${+la || ''}"><span class="aic-ic">${AP.ic('pin', 20)}</span><div class="grow"><b>${AP.esc(n)}</b><small>Ort auf der Karte</small></div><span class="aic-go">Ansehen ${AP.ic('next', 14)}</span></button>`;
    }
    if (kind === 'halt') return `<button class="ai-card" data-station="${AP.esc(arg.trim())}"><span class="aic-ic">${AP.ic('train', 20)}</span><div class="grow"><b>${AP.esc(arg.trim())}</b><small>Haltestelle, Abfahrten</small></div><span class="aic-go">Ansehen ${AP.ic('next', 14)}</span></button>`;
    return '';
  }
  const md = (src, last) => {
    const parts = [], q = [];
    const txt = String(src || '').replace(/\{\{\s*(tour|ort|halt|fragen)\s*:([^}]*)\}\}/gi, (m, k, a) => { k = k.toLowerCase(); if (k === 'fragen') { q.push(...a.split('|').map((x) => x.trim()).filter(Boolean)); return ''; } parts.push(cardHtml(k, a)); return `\u0000${parts.length - 1}\u0000`; });
    let html = mdText(txt.replace(/\n{3,}/g, '\n\n').trim()).replace(/(?:<br>)*\u0000(\d+)\u0000(?:<br>)*/g, (m, n) => parts[+n]);
    if (last && q.length) html += `<div class="ai-quick">${q.slice(0, 4).map((x) => `<button class="chip" data-q="${AP.esc(x)}">${AP.esc(x)}</button>`).join('')}</div>`;
    return html;
  };
  const SUGGEST = () => AP.settings.season === 'winter'
    ? ['Ich möchte morgen in den Schnee', 'Wie viel Schnee liegt in Grindelwald?', 'Schneeschuhtour mit wenig Lawinengefahr', 'Winterwanderung mit Kindern']
    : ['Ich suche eine Wanderung fürs Wochenende', 'Rundtour im Berner Oberland mit Seeblick', 'Wo ist das Wetter am Samstag am besten?', 'Was kann man bei Regen machen?'];

  AI.open = (q) => AP.app.go('ai', q ? { q } : {});
  AI.render = (el, p = {}) => {
    if (!AI.msgs.length) AI.msgs = AP.store.get(KEY, []);
    if (AI.srv === null && !AI.key()) AI.probe().then((on) => { if (on && AP.app.view === 'ai' && !AI.busy) AI.render(el); });
    el.innerHTML = `
      <div class="row" style="justify-content:space-between"><h1 style="margin:0">${AP.ic('spark', 22)} Planungs-KI</h1>${AI.msgs.length ? `<button class="btn sm ghost" id="aiNew">${AP.ic('plus', 16)} Neu</button>` : ''}</div>
      <p class="sub" style="margin:4px 0 10px">Erzähl, worauf du Lust hast. Die KI fragt nach, sucht in den Touren, im Wetter und im Fahrplan der App und zeigt dir passende Vorschläge. Antippen zum Ansehen.</p>
      <div class="chat" id="aiChat"></div>
      <div class="ai-status muted" id="aiStatus"></div>
      <div class="chips" id="aiSug">${AI.msgs.length ? '' : SUGGEST().map((s) => `<button class="chip">${AP.esc(s)}</button>`).join('')}</div>
      <form class="ai-input" id="aiForm"><textarea id="aiQ" rows="1" placeholder="Was möchtest du unternehmen?"></textarea><button class="btn primary" type="submit" aria-label="Senden">${AP.ic('send', 18)}</button></form>
      <p class="muted" style="font-size:11.5px;margin-top:8px">${AI.mode() === 'claude' ? `Antworten von Claude (${AP.esc(AI.model())}, Anthropic) mit deinem Schlüssel. Fragen gehen direkt an Anthropic.` : AI.mode() === 'server' ? `Antworten von Claude (${AP.esc(AI.model())}, Anthropic) über den Server dieser App.` : 'Gratis-KI über Pollinations.ai, ohne Konto. Fragen werden dorthin gesendet. Für bessere Antworten eigenen Claude-Schlüssel eintragen.'} Sicherheit vor Ort immer selbst beurteilen. <button class="linkbtn" id="aiSet">${AP.ic('lock', 13)} KI-Einstellungen</button></p>`;
    const chat = AP.$('#aiChat', el), inp = AP.$('#aiQ', el);
    const add = (cls, html) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.appendChild(d); d.scrollIntoView({ block: 'end' }); return d; };
    // Bisherige Unterhaltung anzeigen
    const lastBot = AI.msgs.map((m, k) => (m.role === 'assistant' && (m.content || []).some((b) => b.type === 'text' && b.text) ? k : -1)).reduce((a, b) => Math.max(a, b), -1);
    AI.msgs.forEach((m, k) => {
      if (m.role === 'user') { const t = userText(m); if (t) add('me', AP.esc(t)); }
      if (m.role === 'assistant') { const t = (m.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''); if (t) add('bot', md(t, k === lastBot)); }
    });
    // Karten und Antwortknöpfe im Chat
    chat.addEventListener('click', (e) => {
      const c = e.target.closest('.ai-card, .ai-quick .chip'); if (!c) return;
      if (c.dataset.q) { AP.$$('.ai-quick', chat).forEach((x) => x.remove()); send(c.dataset.q); return; }
      if (c.dataset.tour) { AP.data.loadFor(c.dataset.tour).then(() => AP.tour.open(c.dataset.tour)); return; }
      if (c.dataset.station) { AP.transit.search(c.dataset.station).then((r) => { const s0 = r[0]; if (s0) AP.app.go('station', { id: s0.id, name: s0.name, ll: s0.ll }); else AP.toast('Haltestelle nicht gefunden'); }); return; }
      if (c.dataset.place) {
        const ll = c.dataset.ll.split(',').map(Number);
        if (ll.length === 2 && ll.every(Number.isFinite) && ll[0]) { AP.app.go('place', { ll, name: c.dataset.place }); return; }
        AP.search.query(c.dataset.place).then((r) => { const x = r.find((y) => y.ll); if (x) AP.app.go('place', { ll: x.ll, name: x.name }); else AP.toast('Ort nicht gefunden'); });
      }
    });
    const ui = {
      bot: () => add('bot typing', '<span class="dots"><i></i><i></i><i></i></span>'),
      update: (b, t) => { b.classList.remove('typing'); AP.$$('.ai-quick', chat).forEach((x) => x.remove()); b.innerHTML = md(t, true); AP.$('#panelScroll').scrollTop = 1e9; },
      remove: (b) => b.remove(),
      status: (s) => { AP.$('#aiStatus', el).textContent = s; }
    };
    const send = async (q) => {
      q = q.trim();
      if (!q || AI.busy) return;
      AP.$('#aiSug', el).innerHTML = '';
      add('me', AP.esc(q));
      inp.value = '';
      try { await AI.ask(q, ui); }
      catch (e) {
        AP.$$('.msg.typing', chat).forEach((x) => x.remove());
        add('bot err', AP.esc(e.message));
        const loc = await AI.local().catch(() => '');
        if (loc) add('bot', md(loc, true));
      }
    };
    AP.$('#aiForm', el).onsubmit = (e) => { e.preventDefault(); send(inp.value); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(inp.value); } });
    inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; });
    AP.$$('#aiSug .chip', el).forEach((b) => (b.onclick = () => send(b.textContent)));
    const nw = AP.$('#aiNew', el); if (nw) nw.onclick = () => { AI.msgs = []; AP.store.set(KEY, []); AI.render(el); };
    AP.$('#aiSet', el).onclick = () => AI.settings(() => AI.render(el));
    if (p.q) send(p.q);
  };

  // ---------- Einstellungen: Gratis oder eigener Claude-Schlüssel ----------
  AI.settings = (done) => {
    const k = AI.key();
    AP.modal(`<h2 style="margin:0 0 6px">KI-Einstellungen</h2>
      <p class="muted" style="margin:0 0 12px">Ohne Schlüssel läuft die <b>Gratis-KI</b> (Pollinations.ai). Mit einem eigenen <b>Claude-Schlüssel</b> antwortet Claude von Anthropic, kann im Internet nachschauen und plant genauer. Pro Frage kostet das meist wenige Rappen auf deinem Anthropic-Konto.</p>
      <label class="muted" style="font-size:13px" for="aiKeyIn">Claude-API-Schlüssel</label>
      <input id="aiKeyIn" class="search" type="password" autocomplete="off" placeholder="sk-ant-…" value="${AP.esc(k)}" style="width:100%;margin:4px 0 6px">
      <p class="muted" style="font-size:12px;margin:0 0 12px">Der Schlüssel bleibt nur auf diesem Gerät gespeichert. Einen Schlüssel bekommst du unter <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">console.anthropic.com</a>.</p>
      <label class="muted" style="font-size:13px" for="aiModelIn">Modell</label>
      <select id="aiModelIn" class="search" style="width:100%;margin:4px 0 6px">${AI.MODELS.map(([id, n]) => `<option value="${id}" ${AI.model() === id ? 'selected' : ''}>${n}</option>`).join('')}${AI.MODELS.some(([id]) => id === AI.model()) ? '' : `<option value="${AP.esc(AI.model())}" selected>${AP.esc(AI.model())}</option>`}<option value="__own">Andere Modell-ID eingeben …</option></select>
      <input id="aiModelOwn" class="search hidden" autocomplete="off" placeholder="z. B. claude-sonnet-5-5" style="width:100%;margin:0 0 6px">
      <p class="muted" style="font-size:12px;margin:0 0 12px">Gilt für deinen Schlüssel und den Server der App. Standard: Claude Opus 5.5.</p>
      <div class="row" style="gap:8px"><button class="btn primary grow" id="aiKeySave">Speichern</button>${k ? '<button class="btn ghost" id="aiKeyDel">Gratis-KI nutzen</button>' : ''}<button class="btn ghost" data-close>Abbrechen</button></div>`, (c, close) => {
      const sel = AP.$('#aiModelIn', c), own = AP.$('#aiModelOwn', c);
      sel.onchange = () => own.classList.toggle('hidden', sel.value !== '__own');
      AP.$('#aiKeySave', c).onclick = () => {
        const m = sel.value === '__own' ? own.value.trim() : sel.value;
        if (m && !/^claude-[a-z0-9.-]{3,60}$/.test(m)) { AP.toast('Eine Modell-ID beginnt mit claude-'); return; }
        AP.store.set('aiModel', m === DEFAULT_MODEL ? '' : m);
        const v = AP.$('#aiKeyIn', c).value.trim(); if (v && !/^sk-ant-/.test(v)) { AP.toast('Ein Claude-Schlüssel beginnt mit sk-ant-'); return; } AP.store.set('aiKey', v); close(); AP.toast(v ? 'Claude ist eingeschaltet' : 'Gratis-KI aktiv'); done && done(); };
      const del = AP.$('#aiKeyDel', c); if (del) del.onclick = () => { AP.store.set('aiKey', ''); close(); AP.toast('Gratis-KI aktiv'); done && done(); };
    });
  };
})();
