/* Schnee live: gemessene Schneehöhe und Neuschnee der MeteoSchweiz-Stationen (alle 10 Minuten) */
(function () {
  'use strict';
  const AP = window.AP;
  const SN = (AP.snow = { on: false, list: [] });
  const URL10 = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min_de.json';
  const URL1D = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-gesamtschnee-1d/ch.meteoschweiz.messwerte-gesamtschnee-1d_de.json';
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
    const [now, day, fresh] = await Promise.all([
      AP.fetchJSON(URL10, { ttl: 10 * 60e3, timeout: 15000 }).catch(() => null),
      AP.fetchJSON(URL1D, { ttl: 30 * 60e3, timeout: 15000 }).catch(() => null),
      AP.fetchJSON(URLNEW, { ttl: 30 * 60e3, timeout: 15000 }).catch(() => null)
    ]);
    if (!now && !day) throw new Error('keine Schneedaten');
    // automatische Stationen (alle 10 Min.) plus die täglichen Beobachter-Stationen (viele davon in den Bergen)
    const list = parse(now);
    const have = new Set(list.map((s) => s.name));
    const old = Date.now() - 36 * 3600e3;
    parse(day).forEach((s) => { if (!have.has(s.name) && (!s.time || !Date.parse(s.time) || Date.parse(s.time) > old)) { s.daily = true; list.push(s); } });
    const nmap = new Map(parse(fresh).map((s) => [s.name, s.cm]));
    list.forEach((s) => { if (nmap.has(s.name)) s.fresh = nmap.get(s.name); });
    SN.list = list; SN.at = Date.now();
    return list;
  };
  const color = (cm) => (cm <= 0 ? '#CBD5E1' : cm < 20 ? '#BFDBFE' : cm < 50 ? '#60A5FA' : cm < 100 ? '#2563EB' : cm < 200 ? '#7C3AED' : '#4C1D95');
  SN.color = color;

  // kleine Legende oben auf der Karte, solange Schnee an ist
  function legend(on, n) {
    let el = document.getElementById('snowLeg');
    if (!on) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'snowLeg'; el.className = 'map-leg'; document.body.appendChild(el); }
    el.innerHTML = `<div class="ml-head"><b>${AP.ic('snow', 15)} Schneehöhe</b><button aria-label="Schnee ausblenden" id="snowLegX">${AP.ic('close', 14)}</button></div>
      <div class="ml-bar" style="background:linear-gradient(90deg,#DBEAFE,#A5CDFC 15%,#60A5FA 35%,#3B82F6 55%,#6D40E6 75%,#4C1D95)"></div>
      <div class="ml-scale num"><span>5</span><span>30</span><span>60</span><span>100</span><span>160</span><span>250 cm</span></div>
      <small>Punkte gemessen (${n} Stationen), Fläche geschätzt</small>`;
    el.querySelector('#snowLegX').onclick = () => { SN.toggle(false); AP.emit('snow:off'); };
  }
  SN.toggle = async (on) => {
    SN.on = on;
    setTimeout(() => AP.emit('snow', on), 0);
    if (!on) { legend(false); AP.snowcover?.toggle(false); return AP.map.setData('snow', AP.map.fc([])); }
    try {
      const list = await SN.load();
      if (!SN.on) return;
      AP.map.setData('snow', AP.map.fc(list.map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.ll }, properties: { id: s.id, daily: !!s.daily, name: s.name, cm: s.cm, label: Math.round(s.cm) + '', color: color(s.cm), ele: s.ele, fresh: s.fresh ?? null, time: s.time } }))));
      if (!list.length) AP.toast('Gerade keine Schneemessungen verfügbar');
      else {
        AP.snowcover?.toggle(true);
        // keine Messstation im Bild: etwas herauszoomen, damit man die Schneehöhen sieht
        // (nie, wenn gerade eine Route auf der Karte liegt: die soll im Bild bleiben)
        const g = AP.map.gl, b = g?.getBounds?.();
        if (b && !AP.map.noGL && !AP.map.hasRoute?.() && list.filter((s) => b.contains(s.ll)).length < 3) g.easeTo({ zoom: Math.min(g.getZoom(), 8.6), duration: 800 });
        legend(true, list.length);
        AP.toast(`Schneehöhe an ${list.length} Messstationen`);
      }
    } catch { AP.toast('Schneemessungen gerade nicht erreichbar'); SN.on = false; legend(false); AP.emit('snow', false); }
  };
  SN.tap = (p) => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${AP.esc(p.name)}</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <div class="card"><div class="row" style="gap:14px"><div class="snow-big" style="background:${AP.esc(p.color)}">${Math.round(p.cm)}<small>cm</small></div>
    <div><b>Schneehöhe gemessen${p.daily ? ' (täglich)' : ''}</b><div class="muted">${p.ele ? AP.fmtNum(p.ele) + ' m ü. M. · ' : ''}${p.time && Date.parse(p.time) ? 'Stand ' + new Date(p.time).toLocaleString('de-CH', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'aktuell'}</div>${p.fresh != null && p.fresh !== 'null' ? `<div style="margin-top:4px"><b>${Math.round(p.fresh)} cm</b> Neuschnee (24 h)</div>` : ''}</div></div></div>
    <p class="muted">Messstation von MeteoSchweiz, ${p.daily ? 'einmal täglich am Morgen gemessen' : 'Werte alle 10 Minuten'}. Am Hang und im Wald kann die Schneehöhe stark abweichen.</p>`);

  // Messwerte, höchstens 30 Minuten alt
  SN.fresh = async () => {
    if (!SN.list.length || Date.now() - (SN.at || 0) > 30 * 60e3) await (SN._ld = SN._ld || SN.load().finally(() => { SN._ld = null; })).catch(() => []);
    return SN.list;
  };

  // ---------- Schnee auf einer Tour ----------
  // Aus den Messstationen rundherum und der Höhe geschätzt, an 13 Stellen vom Start bis zum Ziel.
  const NEED = { snowshoe: 20, skitour: 30, winterhike: 5 };
  SN.need = (t, pref) => (pref === 'much' ? 50 : NEED[t.kind] || 20);
  SN.tour = (t, coords, prof) => {
    const SC = AP.snowcover;
    if (!SC?.grid) return null;
    // Für die Liste einmal pro Tour rechnen, bis neue Messwerte da sind
    const lite = !coords && !prof;
    if (lite && t._snG === SC.grid) return t._sn;
    let pts;
    if (prof?.length > 4) { const N = 40; pts = Array.from({ length: N }, (_, i) => prof[Math.round((i / (N - 1)) * (prof.length - 1))]).map((p) => ({ ll: p.ll, h: p.h, d: p.d })); }
    else {
      const p = t.p?.length > 1 ? t.p : null, g = coords?.length > 1 ? coords : t.g;
      if (!p || !g?.length) return null;
      const cum = AP.data.cum(g), N = coords ? 40 : 13, L = (t.km || 0) * 1000;
      const el = (f) => { const x = f * (p.length - 1), i = Math.min(p.length - 2, Math.floor(x)); return p[i] + (p[i + 1] - p[i]) * (x - i); };
      pts = Array.from({ length: N }, (_, i) => { const f = i / (N - 1); return { ll: g.length > 1 ? AP.data.along(g, f, cum) : g[0], h: el(f), d: f * L }; });
    }
    const a = pts.map((x) => { const p = SC.at(x.ll, x.h) || { cm: 0, u: 0 }; return { ...x, cm: p.cm, u: p.u, safe: AP.snowgrid.safe(p.cm, p.u) }; });
    if (!a.length) return null;
    const hi = a.reduce((x, y) => (y.h > x.h ? y : x), a[0]), lo = a.reduce((x, y) => (y.h < x.h ? y : x), a[0]);
    const out = { pts: a, start: a[0].cm, startT: SN.range(a[0]), topT: SN.range(hi), end: a[a.length - 1].cm, top: hi.cm, topH: hi.h, low: lo.cm, max: Math.max(...a.map((x) => x.cm)), min: Math.min(...a.map((x) => x.cm)) };
    if (lite) { t._snG = SC.grid; t._sn = out; }
    return out;
  };
  // Schätzung als Spanne, auf 5 cm gerundet: «10–25 cm». Eine einzelne Zahl wäre genauer, als wir es wissen.
  SN.range = ({ cm, u }) => { const r = (v) => Math.round(v / 5) * 5, lo = r(Math.max(0, cm - u)), hi = r(cm + Math.max(u, 2.5)); return hi < 5 ? 'kein Schnee' : lo === hi ? `ca. ${hi}\u00a0cm` : `${lo}–${hi}\u00a0cm`; };
  // Reicht der Schnee? ok = fast überall, part = erst weiter oben, low = kaum. Gerechnet mit dem vorsichtigen Wert.
  SN.state = (t, s, pref) => {
    if (!s) return null;
    const need = SN.need(t, pref), n = s.pts.length, share = s.pts.filter((p) => p.safe >= need).length / n;
    const from = s.pts.filter((p) => p.safe >= need).reduce((m, p) => Math.min(m, p.h), 1e9);
    return { cls: share >= 0.75 ? 'ok' : share >= 0.25 ? 'part' : 'low', share, need, from: from < 1e9 ? Math.round(from / 50) * 50 : null };
  };
  const cmT = (v) => (v < 1 ? '0' : v < 10 ? Math.round(v) : v < 100 ? Math.round(v / 5) * 5 : Math.round(v / 10) * 10) + '\u00a0cm';
  SN.cmText = cmT;

  // Nächste Messstationen zu einem Ort (für Wetter- und Tourseite)
  SN.near = async (ll, n = 3, maxKm = 35) => {
    await SN.fresh();
    return SN.list.map((s) => ({ ...s, d: AP.dist(ll, s.ll) / 1000 })).filter((s) => s.d <= maxKm).sort((a, b) => a.d - b.d).slice(0, n);
  };
  SN.nearHtml = (arr) => arr.length ? `<div class="card">${arr.map((s) => `<div class="list-item"><div class="li-ic" style="background:${color(s.cm)};color:${s.cm >= 20 ? '#fff' : '#334155'}">${AP.ic('snow', 18)}</div><div class="grow"><b>${AP.esc(s.name)}</b><small>${s.ele ? AP.fmtNum(s.ele) + ' m · ' : ''}${s.d.toFixed(0)} km entfernt${s.fresh ? ` · ${Math.round(s.fresh)} cm neu` : ''}</small></div><b class="num" style="white-space:nowrap">${Math.round(s.cm)} cm</b></div>`).join('')}<p class="muted" style="margin:6px 0 0">Live gemessen von MeteoSchweiz</p></div>` : '';
})();
