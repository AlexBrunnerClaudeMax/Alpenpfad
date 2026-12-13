/* KI-Assistent. Läuft ohne eigenen Server direkt im Browser:
   - Gratis: Pollinations.ai (ohne Konto, ohne Schlüssel)
   - Claude (Anthropic): mit eigenem API-Schlüssel, der nur auf diesem Gerät gespeichert wird.
   Die Werkzeuge (Touren, Wetter, ÖV ...) laufen hier im Browser mit den Daten der App. */
(function () {
  'use strict';
  const AP = window.AP;
  const AI = (AP.ai = { msgs: [], busy: false });
  const KEY = 'aiChat';
  const MODEL = 'claude-opus-5-5';
  const FREE_URL = 'https://text.pollinations.ai/openai';
  AI.key = () => AP.store.get('aiKey', '') || '';
  AI.mode = () => (AI.key() ? 'claude' : 'free');

  const SYSTEM = `Du bist der Planungsassistent der App «AlpenPfad Schweiz». Du hilfst beim Planen von Wanderungen, Winterwanderungen, Schneeschuhtouren, Skitagen und Ausflügen in der Schweiz.
Sprache: Schweizer Hochdeutsch (kein ß), freundlich, kurz und konkret. Antworte in wenigen Sätzen oder einer kurzen Liste, ohne Tabellen.
Nutze die App-Werkzeuge für Touren, Wetter, ÖV, Schnee, Lawinen und Orte. Erfinde nie Gehzeiten, Fahrpläne, Wetter- oder Schneewerte: hole sie mit einem Werkzeug oder sage, dass du es nicht weisst. Für aktuelle Infos aus dem Netz (Öffnungszeiten, Bahnbetrieb, Hüttenöffnung, Veranstaltungen) darfst du die Websuche nutzen und nennst kurz die Quelle.
Sicherheit geht vor: Bei Gewitter, Sturm, Lawinenstufe 3 oder höher, Dunkelheit oder hochalpinem Gelände warnst du klar und schlägst eine sichere Alternative vor. Im Notfall: Rega 1414, Notruf 112.
Wenn du eine Tour, einen Ort oder eine Haltestelle empfiehlst, öffne sie mit open_in_app, damit der Nutzer sie auf der Karte sieht. Bevorzuge Rundtouren mit guter ÖV-Anbindung.`;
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
  { name: 'open_in_app', description: 'Zeigt eine Tour, einen Ort oder eine Haltestelle in der App an (Karte und Detailseite).',
    input_schema: { type: 'object', properties: { type: { type: 'string', enum: ['tour', 'place', 'station', 'weather'] }, key: { type: 'string' }, name: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } }, required: ['type'] } },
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
      const season = i.season || AP.settings.season;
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
    },
    async open_in_app(i) {
      if (i.type === 'tour' && i.key) { AP.tour.open(i.key); return 'Tour geöffnet'; }
      if (i.type === 'station') { const s = (await AP.transit.search(i.name || ''))[0]; if (s) { AP.app.go('station', { id: s.id, name: s.name, ll: s.ll }); return 'Haltestelle geöffnet'; } throw new Error('Haltestelle nicht gefunden'); }
      const sg = AP.data.sights.find((s) => s.id === i.key || s.name === i.name);
      if (sg) { AP.app.go('place', { sight: sg.id }); return 'Ausflugsziel geöffnet'; }
      const c = await where({ lat: i.lat, lon: i.lon, place: i.name });
      AP.app.go(i.type === 'weather' ? 'weather' : 'place', { ll: c.ll, name: i.name || c.name });
      return 'Ort geöffnet';
    }
  };

  // ---------- Gespräch ----------
  function context() {
    const o = AP.settings.origin, t = AP.tour.cur?.t, my = AP.mytour.get?.();
    return [`Heute: ${new Date().toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${AP.fmtTime(new Date())} Uhr`, `Saison: ${AP.settings.season === 'winter' ? 'Winter' : 'Sommer'}`, o ? `Startort: ${o.name}` : 'kein Startort', `Tempo-Faktor: ${AP.settings.tempo}`, t ? `Gerade offen: Tour ${t.name} (${t.key})` : '', my?.t ? `Gewählte Tour: ${my.t.name} am ${my.date}` : ''].filter(Boolean).join('. ');
  }

  // ---------- Claude (eigener Schlüssel) ----------
  let sdkP = null;
  const loadSdk = () => (sdkP ||= new Promise((res, rej) => { if (window.Anthropic) return res(window.Anthropic); const sc = document.createElement('script'); sc.src = 'vendor/anthropic.js'; sc.onload = () => res(window.Anthropic); sc.onerror = () => { sdkP = null; rej(new Error('Die KI konnte nicht geladen werden. Bitte Internet prüfen.')); }; document.head.appendChild(sc); }));
  async function turnClaude(onText) {
    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey: AI.key(), dangerouslyAllowBrowser: true, maxRetries: 2 });
    try {
      const st = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'Kontext aus der App: ' + context() }],
        tools: TOOL_DEFS,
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

  // ---------- Gratis-KI (Pollinations, OpenAI-Format) ----------
  const FREE_TOOLS = () => TOOL_DEFS.filter((t) => t.input_schema).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  function toOpenAI() {
    const out = [{ role: 'system', content: SYSTEM_FREE + '\nKontext aus der App: ' + context() }];
    for (const m of AI.msgs.slice(-40)) {
      if (m.role === 'user') {
        if (typeof m.content === 'string') out.push({ role: 'user', content: m.content });
        else for (const b of m.content) if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: String(b.content) });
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
      try { res = await fetch(FREE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'openai', messages: toOpenAI(), tools: FREE_TOOLS(), private: true }) }); }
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
      const d = await res.json();
      const msg = d.choices?.[0]?.message || {};
      const content = [];
      if (msg.content) { content.push({ type: 'text', text: msg.content }); onText(msg.content); }
      for (const c of msg.tool_calls || []) { let input = {}; try { input = JSON.parse(c.function?.arguments || '{}'); } catch {} content.push({ type: 'tool_use', id: String(c.id || 'call_' + Math.random().toString(36).slice(2)).replace(/[^a-zA-Z0-9_-]/g, '_'), name: c.function?.name, input }); }
      return { stop: (msg.tool_calls || []).length ? 'tool_use' : 'end_turn', content };
    }
    throw new Error('Die Gratis-KI ist gerade überlastet. Bitte in einer Minute nochmals versuchen.');
  }
  const turn = (onText) => (AI.mode() === 'claude' ? turnClaude(onText) : turnFree(onText));

  AI.ask = async (q, ui) => {
    AI.busy = true;
    AI._ui = ui;
    const start = AI.msgs.length;
    AI.msgs.push({ role: 'user', content: q });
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
  const STATUS = { search_tours: 'Suche Touren', tour_details: 'Lese Tour', find_place: 'Suche Ort', weather: 'Hole Wetter', connections: 'Suche Verbindungen', departures: 'Lese Abfahrten', snow_and_avalanche: 'Prüfe Schnee und Lawinen', sights: 'Suche Ausflugsziele', open_in_app: 'Öffne in der App' };

  // ---------- Ansicht ----------
  const md = (s) => AP.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[-•] (.+)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
  const SUGGEST = () => AP.settings.season === 'winter'
    ? ['Schöne Winterwanderung morgen, max. 3 Stunden', 'Wie viel Schnee liegt in Grindelwald?', 'Schneeschuhtour mit wenig Lawinengefahr am Wochenende']
    : ['Rundtour im Berner Oberland mit Seeblick, max. 4 Stunden', 'Wo ist das Wetter am Samstag am besten?', 'Was kann man bei Regen im Oberland machen?'];

  AI.open = (q) => AP.app.go('ai', q ? { q } : {});
  AI.render = (el, p = {}) => {
    if (!AI.msgs.length) AI.msgs = AP.store.get(KEY, []);
    el.innerHTML = `
      <div class="row" style="justify-content:space-between"><h1 style="margin:0">${AP.ic('spark', 22)} Planungs-KI</h1>${AI.msgs.length ? `<button class="btn sm ghost" id="aiNew">${AP.ic('plus', 16)} Neu</button>` : ''}</div>
      <p class="sub" style="margin:4px 0 10px">Frag nach Touren, Wetter, ÖV, Schnee oder Ausflugszielen. Die KI nutzt die Daten der App und öffnet Vorschläge direkt auf der Karte.</p>
      <div class="chat" id="aiChat"></div>
      <div class="ai-status muted" id="aiStatus"></div>
      <div class="chips" id="aiSug">${AI.msgs.length ? '' : SUGGEST().map((s) => `<button class="chip">${AP.esc(s)}</button>`).join('')}</div>
      <form class="ai-input" id="aiForm"><textarea id="aiQ" rows="1" placeholder="Was möchtest du unternehmen?"></textarea><button class="btn primary" type="submit" aria-label="Senden">${AP.ic('send', 18)}</button></form>
      <p class="muted" style="font-size:11.5px;margin-top:8px">${AI.mode() === 'claude' ? 'Antworten von Claude (Anthropic) mit deinem Schlüssel. Fragen gehen direkt an Anthropic.' : 'Gratis-KI über Pollinations.ai, ohne Konto. Fragen werden dorthin gesendet. Für bessere Antworten eigenen Claude-Schlüssel eintragen.'} Sicherheit vor Ort immer selbst beurteilen. <button class="linkbtn" id="aiSet">${AP.ic('lock', 13)} KI-Einstellungen</button></p>`;
    const chat = AP.$('#aiChat', el), inp = AP.$('#aiQ', el);
    const add = (cls, html) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.appendChild(d); d.scrollIntoView({ block: 'end' }); return d; };
    // Bisherige Unterhaltung anzeigen
    AI.msgs.forEach((m) => {
      if (m.role === 'user' && typeof m.content === 'string') add('me', AP.esc(m.content));
      if (m.role === 'assistant') { const t = (m.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''); if (t) add('bot', md(t)); }
    });
    const ui = {
      bot: () => add('bot typing', '<span class="dots"><i></i><i></i><i></i></span>'),
      update: (b, t) => { b.classList.remove('typing'); b.innerHTML = md(t); AP.$('#panelScroll').scrollTop = 1e9; },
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
      <p class="muted" style="font-size:12px;margin:0 0 12px">Der Schlüssel bleibt nur auf diesem Gerät gespeichert. Einen Schlüssel bekommst du unter <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>.</p>
      <div class="row" style="gap:8px"><button class="btn primary grow" id="aiKeySave">Speichern</button>${k ? '<button class="btn ghost" id="aiKeyDel">Gratis-KI nutzen</button>' : ''}<button class="btn ghost" data-close>Abbrechen</button></div>`, (c, close) => {
      AP.$('#aiKeySave', c).onclick = () => { const v = AP.$('#aiKeyIn', c).value.trim(); if (v && !/^sk-ant-/.test(v)) { AP.toast('Ein Claude-Schlüssel beginnt mit sk-ant-'); return; } AP.store.set('aiKey', v); close(); AP.toast(v ? 'Claude ist eingeschaltet' : 'Gratis-KI aktiv'); done && done(); };
      const del = AP.$('#aiKeyDel', c); if (del) del.onclick = () => { AP.store.set('aiKey', ''); close(); AP.toast('Gratis-KI aktiv'); done && done(); };
    });
  };
})();
