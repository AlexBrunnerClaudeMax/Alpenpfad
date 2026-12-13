/* KI-Assistent (Claude über Netlify). Die Werkzeuge laufen hier im Browser mit den Daten der App. */
(function () {
  'use strict';
  const AP = window.AP;
  const AI = (AP.ai = { msgs: [], busy: false });
  const ENDPOINT = (AP.isApk || !/netlify\.app$/.test(location.host) ? 'https://alpenpfad-schweiz.netlify.app' : '') + '/api/ai';
  const KEY = 'aiChat';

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
  const tourBrief = (t, d) => ({ key: t.key, name: t.name, route: t.fromTo, gehzeit_min: AP.data.time(t), km: +t.km.toFixed(1), aufstieg_m: t.up, abstieg_m: t.dn, hoechster_punkt_m: t.max, rundtour: !!t.loop, hin_und_zurueck: !!t.back, quelle: t.src, art: t.kind, start_haltestelle: t.ss?.name || null, ...(d != null ? { distanz_km: +(d / 1000).toFixed(1) } : {}) });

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
      let out = c ? list.map((t) => ({ t, d: AP.dist(c.ll, t.s) })).filter((o) => o.d <= R).sort((a, b) => (b.t.loop - a.t.loop) * 3000 + a.d - b.d) : list.map((t) => ({ t, d: null }));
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

  async function turn(onText) {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: AI.msgs, context: context() }) });
    if (res.status === 503) throw Object.assign(new Error('not_configured'), { code: 'nokey' });
    if (res.status === 404) throw Object.assign(new Error('not_deployed'), { code: 'nokey' });
    if (!res.ok || !res.body) { let m = 'Die KI ist gerade nicht erreichbar.'; try { m = (await res.json()).error || m; } catch {} throw new Error(m); }
    const rd = res.body.getReader(), dec = new TextDecoder();
    let buf = '', final = null;
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.t === 'd') onText(ev.v);
        else if (ev.t === 'm') final = ev;
        else if (ev.t === 'e') throw new Error(ev.error);
      }
    }
    if (!final) throw new Error('Antwort unvollständig. Bitte nochmals versuchen.');
    return final;
  }

  AI.ask = async (q, ui) => {
    AI.busy = true;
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
    } catch (e) { AI.msgs.length = start; throw e; } finally {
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
      <p class="muted" style="font-size:11.5px;margin-top:8px">Antworten von Claude (Anthropic). Fragen und Antworten werden zur Beantwortung an Anthropic gesendet, nicht gespeichert. Sicherheit vor Ort immer selbst beurteilen.</p>`;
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
        add('bot err', e.code === 'nokey' ? `Die KI ist noch nicht eingeschaltet. Sobald der Claude-Schlüssel in Netlify eingetragen ist, funktioniert sie hier direkt.` : AP.esc(e.message));
      }
    };
    AP.$('#aiForm', el).onsubmit = (e) => { e.preventDefault(); send(inp.value); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(inp.value); } });
    inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; });
    AP.$$('#aiSug .chip', el).forEach((b) => (b.onclick = () => send(b.textContent)));
    const nw = AP.$('#aiNew', el); if (nw) nw.onclick = () => { AI.msgs = []; AP.store.set(KEY, []); AI.render(el); };
    if (p.q) send(p.q);
  };
})();
