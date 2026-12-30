/* ÖV: Verbindungen über transport.opendata.ch (Fahrplan SBB und alle Transportunternehmen) */
(function () {
  'use strict';
  const AP = window.AP;
  const API = 'https://transport.opendata.ch/v1';
  const T = (AP.transit = {});

  /* Alle Haltestellen der Schweiz liegen in der App (data/stops.json, amtliche Liste des BAV): [Name, Länge, Breite, Art, Nummer].
     Damit geht die Suche sofort, auch ohne Netz und wenn der Fahrplan-Dienst nicht antwortet. Bahnhöfe stehen vor Bushaltestellen. */
  const KIND = { train: 0, funi: 1, cable: 1, boat: 2, tram: 2, chair: 3, bus: 3 };
  const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const uml = (s) => s.replace(/ue/g, 'u').replace(/ae/g, 'a').replace(/oe/g, 'o'); // «Zuerich» findet Zürich
  let names = null;
  const local = async (q) => {
    await AP.map.loadStops();
    const l = AP.map.stopList; names = names || l.map((a) => plain(a[0]));
    const find = (k, f) => {
      const hit = [];
      names.forEach((n, i) => { const p = f(n), r = p === k ? 0 : p.startsWith(k + ' ') ? 1 : p.startsWith(k) ? 2 : (' ' + p).includes(' ' + k) ? 3 : -1; if (r >= 0) hit.push([r * 10 + (KIND[l[i][3]] ?? 3), n.length, i]); });
      return hit.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    };
    const k = plain(q); if (k.length < 2) return [];
    let h = find(k, (n) => n); if (!h.length) h = find(uml(k), uml);
    return h.slice(0, 8).map(([, , i]) => ({ id: String(l[i][4]), name: l[i][0], ll: [l[i][1], l[i][2]], kind: l[i][3] }));
  };
  // Gleiche Form wie der Dienst, für die Suche, wenn er nicht antwortet
  const ICON = { train: 'train', funi: 'funicular', cable: 'cableway', chair: 'cableway', boat: 'ship', tram: 'tram' };
  T.localStations = async (q) => (await local(q)).map((s) => ({ id: s.id, name: s.name, icon: ICON[s.kind] || 'bus', coordinate: { x: s.ll[1], y: s.ll[0] } }));
  T.search = async (q) => {
    if (!q || q.length < 2) return [];
    const l = await local(q).catch(() => []); if (l.length) return l;
    const d = await AP.fetchJSON(`${API}/locations?type=station&query=${encodeURIComponent(q)}`, { ttl: 864e5, timeout: 7000 });
    return (d.stations || []).filter((s) => s.id && s.coordinate?.x).slice(0, 8).map((s) => ({ id: s.id, name: s.name, ll: [s.coordinate.y, s.coordinate.x] }));
  };
  T.nearest = async (ll) => {
    try {
      const d = await AP.fetchJSON(`${API}/locations?x=${ll[1]}&y=${ll[0]}&type=station`, { ttl: 864e5, timeout: 7000 });
      const s = (d.stations || []).find((x) => x.id && x.coordinate?.x);
      return s ? { id: s.id, name: s.name, ll: [s.coordinate.y, s.coordinate.x] } : null;
    } catch (e) {
      // Ohne Dienst: die nächste Haltestelle aus der Liste, ohne Sessellifte
      await AP.map.loadStops();
      let b = null, m = 5000;
      for (const a of AP.map.stopList) { if (a[3] === 'chair' || Math.abs(a[2] - ll[1]) > 0.05) continue; const x = AP.dist(ll, [a[1], a[2]]); if (x < m) { m = x; b = a; } }
      if (!b) throw e;
      return { id: String(b[4]), name: b[0], ll: [b[1], b[2]] };
    }
  };

  // 3.64: Haltestelle zum Startort. Nur Namen, die auch wirklich dort liegen (Bürglen UR ist nicht Bürglen TG), sonst die nächste.
  const osCache = new Map();
  T.originStop = async (o) => {
    if (!o || o.allCh || !o.ll) return null;
    if (o.id) return o;
    const k = o.name + '|' + o.ll.map((x) => x.toFixed(3)).join(',');
    if (!osCache.has(k)) {
      const p = (async () => {
        const named = o.name && o.name !== 'Mein Standort' ? (await T.search(o.name).catch(() => [])).find((s) => AP.dist(s.ll, o.ll) < 4000) : null;
        return named || (await T.nearest(o.ll));
      })();
      osCache.set(k, p); p.then((s) => { if (!s) osCache.delete(k); }, () => osCache.delete(k));
    }
    return osCache.get(k);
  };

  const durMin = (s) => {
    const m = /(\d+)d(\d+):(\d+)/.exec(s || '');
    return m ? +m[1] * 1440 + +m[2] * 60 + +m[3] : null;
  };
  function product(sec) {
    if (!sec.journey) return null;
    const j = sec.journey;
    const cat = (j.category || '').toUpperCase();
    let kind = T.kind(cat), sk = null, rack = false;
    // Viele Bergbahnen kommen ohne Kategorie: dann sagt die Art der beiden Stationen, was fährt
    const ks = [sec.departure, sec.arrival].map((x) => AP.map.stopKind(x?.station?.id));
    const up = ks[0] === ks[1] ? ks[0] : !cat ? ks.find((k) => ['cable', 'funi', 'chair'].includes(k)) : null;
    if (!cat && ['cable', 'funi', 'chair'].includes(up)) { kind = 'cab'; sk = { cable: 'Seilbahn', funi: 'Standseilbahn', chair: 'Sesselbahn' }[up]; }
    else if (!cat && ks[1] === 'boat') kind = 'boat';
    else if (!cat && ks[1] === 'bus') kind = 'bus';
    if (kind === 'train' && /^(WAB|JB|SPB|GGB|RB|BRB|PB|MG|GN|RhW)\b/i.test(j.operator || '')) rack = true;
    return { label: (j.category || '') + (j.number && !/^\d{3,}$/.test(j.number) ? j.number : ''), kind, sk, rack, op: j.operator || '', to: j.to };
  }
  const llOf = (s) => (s?.coordinate?.x ? [s.coordinate.y, s.coordinate.x] : null);
  const pathOf = (x) => { const l = (x.journey?.passList || []).map((p) => llOf(p.station)).filter(Boolean); return l.length > 1 ? l : [llOf(x.departure?.station), llOf(x.arrival?.station)].filter(Boolean); };
  T.summarize = (c) => {
    const secs = c.sections || [];
    const prods = secs.map(product).filter(Boolean);
    const walk = secs.filter((s) => s.walk).reduce((a, s) => a + (s.walk.duration || 0), 0);
    return {
      dep: c.from.departure,
      arr: c.to.arrival,
      min: durMin(c.duration) ?? Math.round((c.to.arrivalTimestamp - c.from.departureTimestamp) / 60),
      transfers: c.transfers ?? Math.max(0, prods.length - 1),
      prods,
      from: c.from.station?.name,
      to: c.to.station?.name,
      platform: c.from.platform,
      // Abschnitte für die aufklappbare Ansicht: Linie, Ab/An mit Zeit, Fusswege
      legs: secs.map((x) => x.journey ? { kind: 'ride', label: product(x)?.label || '', pk: product(x)?.kind, sk: product(x)?.sk, rack: product(x)?.rack, op: product(x)?.op, to: x.journey.to, from: x.departure?.station?.name, fromId: x.departure?.station?.id, fromLl: llOf(x.departure?.station), dep: x.departure?.departure, at: x.arrival?.station?.name, atId: x.arrival?.station?.id, arr: x.arrival?.arrival, path: pathOf(x), platform: x.departure?.platform } : x.walk ? { kind: 'walk', min: Math.round((x.walk.duration || 0) / 60), from: x.departure?.station?.name, at: x.arrival?.station?.name } : null).filter(Boolean)
    };
  };

  // 3.64: Letzte Verbindungen des Tages (Ankunft bis 02:30 in der Nacht), damit niemand oben stehen bleibt
  T.lastBack = async (from, to, date) => {
    const d = new Date(date + 'T12:00'); d.setDate(d.getDate() + 1);
    const nx = AP.isoDate(d);
    const l = await T.connections(from, to, { date: nx, time: '02:30', arrival: true, limit: 6 });
    return l.filter((c) => { const x = String(c.dep || '').slice(0, 16); return x >= date + 'T03:00' && x < nx + 'T02:30'; }).sort((a, b) => (a.dep < b.dep ? -1 : 1));
  };

  /* Wäre man mit der üblichen Abfahrt erst nach der letzten Rückfahrt zurück, gilt die späteste Hinfahrt, mit der es reicht.
     Zu Fuss nie im Dunkeln und nie vor halb fünf aus dem Haus. null = es gibt keine */
  T.sooner = async (t, fromId, date, last) => {
    const D = AP.dayplan, H = 36e5, wIn = AP.data.inn(t, false) * 6e4, day0 = +new Date(date + 'T00:00');
    const by = +new Date(last.dep) - (D.walk(t) + AP.data.out(t, false) + D.GAP + 5) * 6e4 - wIn, light = t.kind === 'skitour' ? day0 + 6.5 * H : +D.sun(date).rise - 0.5 * H;
    if (by + wIn < light || by < Date.now()) return null;
    const cs = await T.connections(fromId, t.ss.id, { date, time: AP.fmtTime(new Date(by)), arrival: true, limit: 4 });
    return cs.filter((c) => +new Date(c.dep) >= Math.max(day0 + 4.5 * H, Date.now()) && +new Date(c.arr) <= by && +new Date(c.arr) + wIn >= light).sort((a, b) => (a.dep < b.dep ? 1 : -1))[0] || null;
  };

  // Eine Anfrage an den Fahrplan. Antwortet er mit einem Fehler (zum Beispiel: Tag noch nicht geladen), ist das kein «fährt nicht»
  const ask = async (from, to, { date, time, arrival, limit }) => {
    const q = new URLSearchParams({ from, to, limit: String(Math.min(16, limit + 2)) });
    if (date) q.set('date', date);
    if (time) q.set('time', time);
    if (arrival) q.set('isArrivalTime', '1');
    const d = await AP.fetchJSON(`${API}/connections?${q}`, { ttl: 5 * 60e3, timeout: 15000 });
    if (!d.connections?.length && d.errors?.length) throw new Error('Fahrplan: ' + (d.errors[0]?.message || 'Fehler'));
    if (d.from) known.add(String(from));
    if (d.to) known.add(String(to));
    return d;
  };
  /* Kennt der Fahrplan eine Haltestelle nicht, antwortet er leer und ohne Namen: Sie ist umbenannt, aufgehoben oder nur in der anderen
     Jahreszeit bedient. Dann gilt die nächste bekannte im Umkreis von 700 m, zum Beispiel der Bahnhof statt der Bushaltestelle davor.
     Liegt sie mehr als 150 m höher oder tiefer (Talstation statt Bergstation), gilt sie nicht. */
  const known = new Set(), other = new Map(), BERN = '8507000', isId = (x) => /^\d{7}$/.test(String(x));
  const unknown = (d) => !d.connections?.length && !d.from && !d.to;
  T.ALT = 700;
  const height = async (ll) => { const [e, n] = AP.toLV95(ll[0], ll[1]), d = await AP.fetchJSON(`https://api3.geo.admin.ch/rest/services/height?easting=${e.toFixed(1)}&northing=${n.toFixed(1)}&sr=2056`, { ttl: 864e5, timeout: 7000 }); if (!(+d.height > 0)) throw new Error('Höhe nicht bekannt'); return +d.height; };
  const instead = (id, p) => {
    id = String(id); if (!isId(id) || known.has(id)) return null;
    if (!other.has(id)) {
      const job = (async () => {
        if (id === BERN || !unknown(await ask(id, BERN, { ...p, limit: 1 }))) return null;
        await AP.map.loadStops(); const L = AP.map.stopList, me = L.find((a) => String(a[4]) === id); if (!me) return null;
        const near = L.filter((a) => a !== me && Math.abs(a[2] - me[2]) < 0.008).map((a) => ({ id: String(a[4]), name: a[0], ll: [a[1], a[2]], m: AP.dist([me[1], me[2]], [a[1], a[2]]), lift: /cable|funi|chair/.test(a[3]) })).filter((a) => a.m <= T.ALT)
          // Zug und Bus vor einer Bergbahn, dann die nächste
          .sort((a, b) => a.lift - b.lift || a.m - b.m).slice(0, 5);
        let h0 = null;
        for (const a of near) {
          if (!known.has(a.id) && unknown(await ask(a.id, BERN, { ...p, limit: 1 }))) continue;
          // Ohne Höhe nur, was gleich daneben liegt
          const up = await Promise.all([h0 ??= await height([me[1], me[2]]), height(a.ll)]).then(([x, y]) => Math.abs(x - y)).catch(() => (a.m < 150 ? 0 : Infinity));
          if (up <= 150) return { ...a, walk: T.walkMin(a.m) + Math.round(up / 5) };
        }
        return null;
      })();
      // Ein Ausfall wird nicht gemerkt
      job.catch(() => other.delete(id)); other.set(id, job);
    }
    return other.get(id);
  };
  // Die Touren ab dieser Haltestelle nehmen die andere, samt dem etwas längeren Fussweg
  const useInstead = (id, a) => (AP.data.tours || []).forEach((t) => {
    for (const [k, p, w] of [['ss', 's', ['w', 'r']], ['es', 'e', ['e']]]) {
      const s = t[k]; if (!s || String(s.id) !== String(id)) continue;
      const d = Math.round(AP.dist(t[p] || t.s, a.ll)), z = { ...t.z }; t[k] = { id: a.id, name: a.name, ll: a.ll, d };
      // Feste Minuten für den Fussweg werden länger. Geht es dabei bergauf, genügt die Luftlinie nicht
      w.forEach((x) => { if (z[x] != null) z[x] += a.walk; else if (a.walk > T.walkMin(d) + 5) z[x] = a.walk; }); if (Object.keys(z).length) t.z = z;
    }
  });
  T.connections = async (from, to, { date, time, arrival = false, limit = 4 } = {}) => {
    const p = { date, time, arrival, limit };
    let d = await ask(from, to, p);
    if (unknown(d)) {
      const [b, a] = [await instead(to, p), await instead(from, p)];
      if (a) useInstead(from, a); if (b) useInstead(to, b);
      if (a || b) d = await ask(a?.id || from, b?.id || to, p);
    }
    // Bergbahnen kommen oft ohne Kategorie. Erst mit der Haltestellen-Liste ist klar, dass es eine Bahn mit eigenem Preis ist.
    if (!AP.map.stopKinds && (d.connections || []).some((c) => (c.sections || []).some((x) => x.journey && !x.journey.category))) await AP.map.loadStops?.().catch(() => {});
    const all = (d.connections || []).map(T.summarize);
    // Die API liefert auch Verbindungen kurz VOR der gewünschten Zeit: die nie vorschlagen (sonst fährt der Zug weg, bevor man da ist)
    if (!arrival && date && time) {
      const want = date + 'T' + time.slice(0, 5);
      const ok = all.filter((c) => String(c.dep || '').slice(0, 16) >= want);
      // 3.64: Fährt an dem Tag nichts mehr (Ausflugsbus nur am Wochenende), liefert die API still den nächsten Betriebstag.
      // Den nie als Verbindung für den gewählten Tag ausgeben, sondern als «later» mitgeben.
      const nx = new Date(date + 'T12:00'); nx.setDate(nx.getDate() + 1);
      const end = Math.max(new Date(AP.isoDate(nx) + 'T03:00').getTime(), new Date(want).getTime() + 5 * 3600e3);
      const day = ok.filter((c) => new Date(c.dep).getTime() < end).slice(0, limit);
      day.later = day.length ? null : ok[0] || null;
      return day;
    }
    // «Ankunft bis»: die spätesten zählen, nicht die ersten der Liste
    return arrival ? all.slice(-limit) : all.slice(0, limit);
  };
  // «Fr., 25.12., 08:36» für die nächste Fahrt an einem anderen Tag
  T.whenTxt = (c) => `${new Date(c.dep).toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' })}, ${AP.fmtTime(c.dep)}`;
  // Fussweg zwischen Haltestelle und Start oder Ziel: Luftlinie mal 1.3, gemütliche 4 km/h
  T.walkMin = (m) => (m > 150 ? Math.round((m * 1.3) / 67) : 0);

  // Verkehrsmittel aus der Kategorie (Tram: T/TRAM/NFT, Metro: M, Schiff: BAT/FAE)
  T.kind = (cat) => {
    const c = String(cat || '').toUpperCase();
    if (/^(B|BUS|NFB|EXB|KB|BN|BP|NB|EV)$/.test(c)) return 'bus';
    if (/^(T|TRAM|NFT|M|MET)$/.test(c)) return 'tram';
    if (/^(BAT|FAE|BAV|SCH)$/.test(c)) return 'boat';
    if (/^(PB|GB|SL|FUN|CC|LB|SB|ASC|GO)$/.test(c)) return 'cab';
    return 'train';
  };
  // Link in den SBB-Fahrplan (im Browser geprüft, Dez. 2026): mit Haltestellen-Nummer eindeutig, sonst per Name
  T.sbbLink = (from, to, date, time) => {
    const nm = (x) => (typeof x === 'object' && x ? x.name : x) || '';
    const id = (x) => (typeof x === 'object' && x && /^\d{7}$/.test(String(x.id || '')) ? String(x.id) : '');
    const d = date instanceof Date ? AP.isoDate(date) : /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : '';
    const tm = /^\d{1,2}:\d{2}$/.test(time || '') ? time.padStart(5, '0') : '';
    if (id(from) && id(to)) {
      const q = `stops=${encodeURIComponent(nm(from) + '_I' + id(from))}~${encodeURIComponent(nm(to) + '_I' + id(to))}`;
      return `https://www.sbb.ch/de?${q}${d ? '&day=' + d : ''}${tm ? '&time=' + tm.replace(':', '_') : ''}&moment=dep`;
    }
    const q = new URLSearchParams({ von: nm(from), nach: nm(to) });
    if (d) q.set('datum', d);
    if (tm) q.set('zeit', tm);
    return `https://www.sbb.ch/de?${q}`;
  };

  const SEG_COL = { train: '#C8102E', bus: '#2563EB', tram: '#0E7C86', boat: '#0369A1', cab: '#7C3AED', walk: '#94A3B8' };
  const timelineBar = (c) => {
    const segs = (c.legs?.length ? c.legs : c.prods.map((p) => ({ kind: 'ride', pk: p.kind, label: p.label }))).slice(0, 6);
    if (!segs.length) return '';
    return `<div class="oev-line" aria-hidden="true">${segs.map((s, i) => {
      const col = s.kind === 'walk' ? SEG_COL.walk : (SEG_COL[s.pk] || SEG_COL.train);
      const cls = s.kind === 'walk' ? 'walk' : 'ride';
      return `${i ? '<i class="oev-dot"></i>' : ''}<span class="oev-seg ${cls}" style="--c:${col}"></span>`;
    }).join('')}</div>`;
  };
  const legsHtml = (c) => (c.legs || []).map((l) => l.kind === 'walk'
    ? `<li class="leg-walk"><span class="leg-rail walk"></span><div class="leg-body"><span class="muted">Fussweg${l.min ? ` ca. ${l.min} min` : ''}${l.at ? ` bis ${AP.esc(l.at)}` : ''}</span></div></li>`
    : `<li class="leg-ride"><span class="leg-rail" style="--c:${SEG_COL[l.pk] || SEG_COL.train}"></span><div class="leg-body">
        <div class="row" style="gap:6px;flex-wrap:wrap"><b class="num">${AP.fmtTime(l.dep)}</b><span>${AP.esc(l.from || '')}</span>${l.platform ? `<span class="plat">Gl. ${AP.esc(l.platform)}</span>` : ''}</div>
        <div class="leg-mid"><span class="line-badge ${l.pk || ''}">${AP.esc(l.label || (l.pk === 'bus' ? 'Bus' : l.pk === 'cab' ? 'Bergbahn' : 'Bahn'))}</span>${l.to ? `<span class="muted">Richtung ${AP.esc(l.to)}</span>` : ''}</div>
        <div class="row" style="gap:6px"><b class="num">${AP.fmtTime(l.arr)}</b><span>${AP.esc(l.at || '')}</span></div>
      </div></li>`).join('');
  T.connHtml = (c) => c.legs?.length ? `<details class="conn-d"><summary>${connRow(c)}</summary><ol class="conn-legs vis">${legsHtml(c)}</ol></details>` : connRow(c);
  const connRow = (c) => `
    <div class="conn vis-conn">
      <div class="vc-top">
        <div class="vc-t num"><b>${AP.fmtTime(c.dep)}</b>${c.platform ? `<span class="plat">Gl. ${AP.esc(c.platform)}</span>` : ''}</div>
        <div class="vc-mid"><span class="vc-dur num">${AP.fmtMin(c.min)}</span>${timelineBar(c)}<span class="vc-tr">${c.transfers ? `${c.transfers}× umsteigen` : 'direkt'}</span></div>
        <div class="vc-t right num"><b>${AP.fmtTime(c.arr)}</b></div>
      </div>
      <div class="meta">${c.prods.slice(0, 5).map((p) => `<span class="line-badge ${p.kind}">${AP.esc(p.label || (p.kind === 'bus' ? 'Bus' : p.kind === 'cab' ? 'Bergbahn' : 'Bahn'))}</span>`).join('')}</div>
    </div>`;
})();
