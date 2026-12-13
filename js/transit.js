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
    const kind = /^(B|BUS|NFB|EXB|KB|BN|BP)$/.test(cat) ? 'bus' : /^(PB|GB|SL|FUN|CC|LB|SB|ASC)$/.test(cat) ? 'cab' : cat === 'BAT' ? 'cab' : 'train';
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
      platform: c.from.platform
    };
  };

  T.connections = async (from, to, { date, time, arrival = false, limit = 4 } = {}) => {
    const q = new URLSearchParams({ from, to, limit: String(limit) });
    if (date) q.set('date', date);
    if (time) q.set('time', time);
    if (arrival) q.set('isArrivalTime', '1');
    const d = await AP.fetchJSON(`${API}/connections?${q}`, { ttl: 5 * 60e3, timeout: 20000 });
    return (d.connections || []).map(T.summarize);
  };

  T.sbbLink = (from, to, date, time) => {
    const q = new URLSearchParams({ von: from, nach: to });
    if (date) q.set('datum', date);
    if (time) q.set('zeit', time);
    return `https://www.sbb.ch/de?${q}`;
  };

  T.connHtml = (c) => `
    <div class="conn">
      <div class="grow">
        <div class="times num">${AP.fmtTime(c.dep)} → ${AP.fmtTime(c.arr)}</div>
        <div class="meta">${c.prods.slice(0, 5).map((p) => `<span class="line-badge ${p.kind}">${AP.esc(p.label || '?')}</span>`).join('')} ${c.transfers ? `${c.transfers}× umsteigen` : 'direkt'}${c.platform ? ` · Gleis ${AP.esc(c.platform)}` : ''}</div>
      </div>
      <div class="dur num">${AP.fmtMin(c.min)}</div>
    </div>`;
})();
