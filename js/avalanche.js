/* Lawinenlage: SLF-Bulletin (WSL-Institut für Schnee- und Lawinenforschung, CC BY 4.0) */
(function () {
  'use strict';
  const AP = window.AP;
  const A = (AP.avalanche = { mapOn: false });
  const URL = 'https://aws.slf.ch/api/bulletin/caaml/de/geojson';
  const LV = {
    low: { n: 1, label: 'Gering', color: '#CCFF66', ink: '#2f4a00', tip: 'Meist günstige Verhältnisse. Einzelne sehr steile Hänge beachten.' },
    moderate: { n: 2, label: 'Mässig', color: '#FFE600', ink: '#4a4a00', tip: 'Sehr steile Hänge der genannten Expositionen und Höhen meiden.' },
    considerable: { n: 3, label: 'Erheblich', color: '#FF9900', ink: '#4a2a00', tip: 'Kritisch. Lawinen können schon von einer Person ausgelöst werden. Nur mit Erfahrung abseits gesicherter Wege.' },
    high: { n: 4, label: 'Gross', color: '#FF0000', ink: '#fff', tip: 'Sehr kritisch. Auf Touren abseits gesicherter Wege verzichten.' },
    very_high: { n: 5, label: 'Sehr gross', color: '#A30000', ink: '#fff', tip: 'Ausnahmesituation. Auch Verkehrswege können gefährdet sein.' }
  };
  const ORDER = ['low', 'moderate', 'considerable', 'high', 'very_high'];
  const PROB = { new_snow: 'Neuschnee', wind_slab: 'Triebschnee', persistent_weak_layers: 'Altschnee', wet_snow: 'Nassschnee', gliding_snow: 'Gleitschnee', favourable_situation: 'Günstige Situation', no_distinct_avalanche_problem: 'Kein ausgeprägtes Problem' };

  let cache = null, cacheT = 0;
  A.load = async () => {
    if (cache && Date.now() - cacheT < 45 * 60e3) return cache;
    const r = await fetch(URL);
    if (!r.ok) throw new Error('SLF ' + r.status);
    cache = await r.json(); cacheT = Date.now();
    return cache;
  };
  const rating = (props) => {
    const vals = (props?.dangerRatings || []).map((r) => r.mainValue).filter((v) => ORDER.includes(v));
    if (!vals.length) return null;
    vals.sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a));
    return { key: vals[0], ...LV[vals[0]] };
  };
  function inRing(pt, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const inGeom = (pt, g) => {
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    return polys.some((p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h)));
  };
  A.at = async (ll) => {
    const gj = await A.load();
    const f = (gj.features || []).find((x) => x.geometry && inGeom(ll, x.geometry));
    return f ? { props: f.properties, r: rating(f.properties) } : null;
  };
  const elevText = (el) => {
    if (!el) return 'alle Höhen';
    if (el.lowerBound && el.lowerBound !== 'treeline') return `über ${AP.fmtNum(+el.lowerBound)} m`;
    if (el.lowerBound === 'treeline') return 'über der Waldgrenze';
    if (el.upperBound && el.upperBound !== 'treeline') return `unter ${AP.fmtNum(+el.upperBound)} m`;
    if (el.upperBound === 'treeline') return 'unter der Waldgrenze';
    return 'alle Höhen';
  };
  A.badge = (r) => r ? `<span class="tag" style="background:${r.color};color:${r.ink}">Stufe ${r.n} · ${r.label}</span>` : '';

  A.cardHtml = (res, maxEle) => {
    if (!res || !res.r) return `<div class="card muted">Für diesen Ort gibt es heute kein Lawinenbulletin (z. B. ausserhalb der Saison).</div>`;
    const { r, props } = res;
    const probs = (props.avalancheProblems || []).filter((p) => PROB[p.problemType]);
    return `<div class="card">
      <div class="row"><div style="width:52px;height:52px;border-radius:14px;background:${r.color};color:${r.ink};display:grid;place-items:center;font-size:26px;font-weight:900">${r.n}</div>
      <div class="grow"><b style="font-size:17px">Lawinengefahr ${r.label}</b><div class="muted">${AP.esc(r.tip)}</div></div></div>
      ${probs.length ? `<div class="label">Lawinenprobleme</div>${probs.map((p) => `<div class="muted" style="margin-bottom:4px"><b style="color:var(--ink)">${PROB[p.problemType]}</b> · ${elevText(p.elevation)}${p.aspects?.length ? ` · Hänge ${p.aspects.join(', ').replace(/E/g, 'O')}` : ''}</div>`).join('')}` : ''}
      <p class="muted" style="margin:10px 0 0">Quelle: SLF-Lawinenbulletin. Signalisierte Winterwander- und Schneeschuhwege sind in der Regel gesichert. Gesperrte Wege nie begehen.</p>
      <a class="btn sm ghost" style="margin-top:10px" href="https://whiterisk.ch" target="_blank" rel="noopener">${AP.ic('external', 16)} Ganzes Bulletin (White Risk)</a>
    </div>`;
  };

  A.toggleMap = async (on) => {
    A.mapOn = on;
    const map = AP.map.gl;
    ['slf-fill', 'slf-line'].forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
    if (!on) return;
    try {
      const gj = await A.load();
      AP.map.setData('slf', { type: 'FeatureCollection', features: (gj.features || []).map((f) => ({ type: 'Feature', geometry: f.geometry, properties: { color: rating(f.properties)?.color || 'rgba(0,0,0,0)' } })) });
    } catch { AP.toast('Lawinenbulletin gerade nicht erreichbar'); }
  };

  // Übersicht (Mehr > Lawinen)
  A.view = async (el) => {
    el.innerHTML = `<button class="back" data-go="weather">${AP.ic('back', 18)} Wetter</button><h1>Lawinenlage heute</h1><p class="sub">Höchste Gefahrenstufe pro Region. Die Karte zeigt die Stufen farbig.</p><div id="avaList"><div class="skeleton sk-card"></div></div>`;
    A.toggleMap(true);
    if (AP.map.gl?.getZoom?.() > 8.6 || AP.map.gl?.getZoom?.() < 6.8) AP.map.gl.easeTo({ center: [8.23, 46.75], zoom: 7.1, pitch: 0, bearing: 0, padding: AP.map.padding() });
    try {
      const gj = await A.load();
      const cnt = {};
      (gj.features || []).forEach((f) => { const r = rating(f.properties); if (r) cnt[r.key] = (cnt[r.key] || 0) + 1; });
      const keys = ORDER.filter((k) => cnt[k]).reverse();
      AP.$('#avaList').innerHTML = keys.length ? `<div class="card">${keys.map((k) => `<div class="list-item"><div class="li-ic" style="background:${LV[k].color};color:${LV[k].ink};font-weight:900">${LV[k].n}</div><div class="grow"><b>${LV[k].label}</b><small>${cnt[k]} Regionen</small></div></div>`).join('')}</div>
        <div class="spacer"></div><button class="btn block" id="avaHere">${AP.ic('locate', 18)} Gefahr an meinem Standort</button><div id="avaHereOut" style="margin-top:10px"></div>
        <p class="muted" style="margin-top:12px">Quelle: WSL-Institut für Schnee- und Lawinenforschung SLF.</p>` : `<div class="card muted">Heute ist kein Lawinenbulletin aktiv.</div>`;
      const b = AP.$('#avaHere');
      if (b) b.onclick = async () => { const me = await AP.map.locate(true); if (me) AP.$('#avaHereOut').innerHTML = A.cardHtml(await A.at(me.ll)); };
    } catch {
      AP.$('#avaList').innerHTML = `<div class="card muted">Das Lawinenbulletin ist gerade nicht erreichbar. Bitte direkt auf whiterisk.ch nachsehen.</div>`;
    }
  };
})();
