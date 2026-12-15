/* ÖV: Verbindungen über transport.opendata.ch (Fahrplan SBB und alle Transportunternehmen) */
(function () {
  'use strict';
  const AP = window.AP;
  const API = 'https://transport.opendata.ch/v1';
  const T = (AP.transit = {});

  T.search = async (q) => {
    if (!q || q.length < 2) return [];
    const d = await AP.fetchJSON(`${API}/locations?type=station&query=${encodeURIComponent(q)}`, { ttl: 864e5 });
    return (d.stations || d.stations || []).filter((s) => s.id && s.coordinate?.x).slice(0, 8).map((s) => ({ id: s.id, name: s.name, ll: [s.coordinate.y, s.coordinate.x] }));
  };
  T.nearest = async (ll) => {
    const d = await AP.fetchJSON(`${API}/locations?x=${ll[1]}&y=${ll[0]}&type=station`, { ttl: 864e5 });
    const s = (d.stations || []).find((x) => x.id && x.coordinate?.x);
    return s ? { id: s.id, name: s.name, ll: [s.coordinate.y, s.coordinate.x] } : null;
  };

  const durMin = (s) => {
    const m = /(\d+)d(\d+):(\d+)/.exec(s || '');
    return m ? +m[1] * 1440 + +m[2] * 60 + +m[3] : null;
  };
  function product(sec) {
    if (!sec.journey) return null;
    const j = sec.journey;
    const cat = (j.category || '').toUpperCase();
    const kind = T.kind(cat);
    return { label: (j.category || '') + (j.number && !/^\d{3,}$/.test(j.number) ? j.number : ''), kind, to: j.to };
  }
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
      legs: secs.map((x) => x.journey ? { kind: 'ride', label: product(x)?.label || '', pk: product(x)?.kind, to: x.journey.to, from: x.departure?.station?.name, dep: x.departure?.departure, at: x.arrival?.station?.name, arr: x.arrival?.arrival, platform: x.departure?.platform } : x.walk ? { kind: 'walk', min: Math.round((x.walk.duration || 0) / 60), from: x.departure?.station?.name, at: x.arrival?.station?.name } : null).filter(Boolean)
    };
  };

  T.connections = async (from, to, { date, time, arrival = false, limit = 4 } = {}) => {
    const q = new URLSearchParams({ from, to, limit: String(Math.min(16, limit + 2)) });
    if (date) q.set('date', date);
    if (time) q.set('time', time);
    if (arrival) q.set('isArrivalTime', '1');
    const d = await AP.fetchJSON(`${API}/connections?${q}`, { ttl: 5 * 60e3, timeout: 20000 });
    const all = (d.connections || []).map(T.summarize);
    // Die API liefert auch Verbindungen kurz VOR der gewünschten Zeit: die nie vorschlagen (sonst fährt der Zug weg, bevor man da ist)
    if (!arrival && date && time) {
      const want = date + 'T' + time.slice(0, 5);
      const ok = all.filter((c) => String(c.dep || '').slice(0, 16) >= want);
      return ok.slice(0, limit);
    }
    return all.slice(0, limit);
  };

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

  const legsHtml = (c) => (c.legs || []).map((l) => l.kind === 'walk'
    ? `<li class="muted">Fussweg${l.min ? ` ca. ${l.min} min` : ''}${l.at ? ` bis ${AP.esc(l.at)}` : ''}</li>`
    : `<li><b class="num">${AP.fmtTime(l.dep)}</b> ${AP.esc(l.from || '')}${l.platform ? ` (Gleis/Kante ${AP.esc(l.platform)})` : ''} <span class="line-badge ${l.pk || ''}">${AP.esc(l.label || (l.pk === 'bus' ? 'Bus' : 'Bahn'))}</span>${l.to ? ` Richtung ${AP.esc(l.to)}` : ''}<br><b class="num">${AP.fmtTime(l.arr)}</b> an ${AP.esc(l.at || '')}</li>`).join('');
  T.connHtml = (c) => c.legs?.length ? `<details class="conn-d"><summary>${connRow(c)}</summary><ol class="conn-legs">${legsHtml(c)}</ol></details>` : connRow(c);
  const connRow = (c) => `
    <div class="conn">
      <div class="grow">
        <div class="times num">${AP.fmtTime(c.dep)} → ${AP.fmtTime(c.arr)}</div>
        <div class="meta">${c.prods.slice(0, 5).map((p) => `<span class="line-badge ${p.kind}">${AP.esc(p.label || (p.kind === 'bus' ? 'Bus' : 'Bahn'))}</span>`).join('')} ${c.transfers ? `${c.transfers}× umsteigen` : 'direkt'}${c.platform ? ` · Gleis ${AP.esc(c.platform)}` : ''}</div>
      </div>
      <div class="dur num">${AP.fmtMin(c.min)}</div>
    </div>`;
})();
