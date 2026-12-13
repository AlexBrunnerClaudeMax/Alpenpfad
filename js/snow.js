/* Schnee live: gemessene Schneehöhe und Neuschnee der MeteoSchweiz-Stationen (alle 10 Minuten) */
(function () {
  'use strict';
  const AP = window.AP;
  const SN = (AP.snow = { on: false, list: [] });
  const URL10 = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min_de.json';
  const URLNEW = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-neuschnee-1d/ch.meteoschweiz.messwerte-neuschnee-1d_de.json';

  const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
  function parse(gj) {
    return (gj?.features || []).map((f) => {
      const p = f.properties || {};
      let c = f.geometry?.coordinates;
      if (!c) return null;
      if (Math.abs(c[0]) > 1000) c = c[0] > 2e6 ? AP.fromLV95(c[0], c[1]) : AP.fromLV95(c[0] + 2e6, c[1] + 1e6);
      return {
        id: f.id || p.station_id || p.id,
        name: p.station_name || p.name || p.station || f.id,
        ll: c,
        ele: num(p.altitude ?? p.station_altitude ?? p.elevation),
        cm: num(p.value ?? p.snow_depth ?? p.wert),
        time: p.measure_date || p.reference_ts || p.date || null
      };
    }).filter((s) => s && s.cm != null && s.cm >= 0 && s.cm < 2000);
  }
  SN.load = async () => {
    const [now, fresh] = await Promise.all([
      AP.fetchJSON(URL10, { ttl: 10 * 60e3, timeout: 15000 }),
      AP.fetchJSON(URLNEW, { ttl: 30 * 60e3, timeout: 15000 }).catch(() => null)
    ]);
    const list = parse(now);
    const nmap = new Map(parse(fresh).map((s) => [s.name, s.cm]));
    list.forEach((s) => { if (nmap.has(s.name)) s.fresh = nmap.get(s.name); });
    SN.list = list;
    return list;
  };
  const color = (cm) => (cm <= 0 ? '#CBD5E1' : cm < 20 ? '#BFDBFE' : cm < 50 ? '#60A5FA' : cm < 100 ? '#2563EB' : cm < 200 ? '#7C3AED' : '#4C1D95');
  SN.color = color;

  SN.toggle = async (on) => {
    SN.on = on;
    if (!on) { AP.snowcover?.toggle(false); return AP.map.setData('snow', AP.map.fc([])); }
    try {
      const list = await SN.load();
      if (!SN.on) return;
      AP.map.setData('snow', AP.map.fc(list.map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.ll }, properties: { id: s.id, name: s.name, cm: s.cm, label: Math.round(s.cm) + '', color: color(s.cm), ele: s.ele, fresh: s.fresh ?? null, time: s.time } }))));
      if (!list.length) AP.toast('Gerade keine Schneemessungen verfügbar');
      else AP.snowcover?.toggle(true);
    } catch { AP.toast('Schneemessungen gerade nicht erreichbar'); SN.on = false; }
  };
  SN.tap = (p) => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(p.name)}</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <div class="card"><div class="row" style="gap:14px"><div class="snow-big" style="background:${AP.esc(p.color)}">${Math.round(p.cm)}<small>cm</small></div>
    <div><b>Schneehöhe gemessen</b><div class="muted">${p.ele ? AP.fmtNum(p.ele) + ' m ü. M. · ' : ''}${p.time ? 'Stand ' + AP.esc(String(p.time).slice(0, 16).replace('T', ' ')) : 'aktuell'}</div>${p.fresh != null && p.fresh !== 'null' ? `<div style="margin-top:4px"><b>${Math.round(p.fresh)} cm</b> Neuschnee (24 h)</div>` : ''}</div></div></div>
    <p class="muted">Messstation von MeteoSchweiz, Werte alle 10 Minuten. Am Hang und im Wald kann die Schneehöhe stark abweichen.</p>`);

  // Nächste Messstationen zu einem Ort (für Wetter- und Tourseite)
  SN.near = async (ll, n = 3, maxKm = 35) => {
    if (!SN.list.length) await SN.load().catch(() => []);
    return SN.list.map((s) => ({ ...s, d: AP.dist(ll, s.ll) / 1000 })).filter((s) => s.d <= maxKm).sort((a, b) => a.d - b.d).slice(0, n);
  };
  SN.nearHtml = (arr) => arr.length ? `<div class="card">${arr.map((s) => `<div class="list-item"><div class="li-ic" style="background:${color(s.cm)};color:#fff;font-weight:800;font-size:13px">${Math.round(s.cm)}</div><div class="grow"><b>${AP.esc(s.name)}</b><small>${s.ele ? AP.fmtNum(s.ele) + ' m · ' : ''}${s.d.toFixed(0)} km entfernt${s.fresh ? ` · ${Math.round(s.fresh)} cm neu` : ''}</small></div><span class="muted">cm</span></div>`).join('')}<p class="muted" style="margin:6px 0 0">Live gemessen von MeteoSchweiz</p></div>` : '';
})();
