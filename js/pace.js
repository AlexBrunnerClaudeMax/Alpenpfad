/* Persönliche Gehzeit-Anpassung: lernt automatisch aus den aufgezeichneten Touren im Logbuch
   und rechnet offizielle Schweizer Wegweiser-Zeiten auf dein echtes Tempo um. */
(function () {
  'use strict';
  const AP = window.AP;
  const P = (AP.pace = {});

  // Offizielle Schweizer Wegweiser-Referenz (Minuten): ~4.2 km/h flach, 400 Hm/h hoch, 800 Hm/h runter
  P.refMinutes = (km, up, dn) => {
    const hFlat = (km || 0) / 4.2;
    const hVert = (up || 0) / 400 + (dn || 0) / 800;
    return Math.max(15, Math.round((Math.max(hFlat, hVert) + 0.5 * Math.min(hFlat, hVert)) * 60));
  };

  const median = (arr) => {
    if (!arr.length) return null;
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  let cache = null, cacheLen = -1;

  P.stats = () => {
    const list = AP.logbook?.all?.() || [];
    if (cache && cacheLen === list.length) return cache;
    cacheLen = list.length;
    const ratios = [], upRates = [];
    for (const it of list) {
      if (!it || it.noTime) continue;
      const km = +it.km || 0, min = +it.min || 0, up = +it.up || 0, dn = +it.dn || up;
      if (km < 1.5 || min < 20 || min > 900) continue;
      const ref = P.refMinutes(km, up, dn);
      const r = min / ref;
      if (r >= 0.55 && r <= 1.7) ratios.push(r);
      if (up >= 250 && min >= 30) {
        const upH = Math.round(up / (min / 60));
        if (upH >= 150 && upH <= 1400) upRates.push(upH);
      }
    }
    const med = median(ratios);
    const factor = med ? Math.max(0.65, Math.min(1.5, +med.toFixed(2))) : null;
    const upPerH = median(upRates) ? Math.round(median(upRates)) : null;
    cache = { n: ratios.length, factor, upPerH, ready: ratios.length >= 2 && factor != null };
    return cache;
  };

  P.invalidate = () => { cache = null; cacheLen = -1; };

  P.forTour = (t) => {
    if (!t) return null;
    const st = P.stats();
    const officialMin = t.min || P.refMinutes(t.km, t.up, t.dn);
    if (!st.ready) return { officialMin, myMin: null, diffMin: 0, n: st.n, ready: false };
    const myMin = Math.max(15, Math.round((officialMin * st.factor) / 5) * 5);
    const diffMin = myMin - officialMin;
    return { officialMin, myMin, diffMin, n: st.n, factor: st.factor, upPerH: st.upPerH, ready: true };
  };

  // Kompakte Anzeigezeile für Tour-Seite: «Wegweiser: 4 h 30 · Dein Tempo: ca. 3 h 40»
  P.badgeHtml = (t) => {
    const r = P.forTour(t);
    if (!r || !r.ready || Math.abs(r.diffMin) < 10) return '';
    if (AP.pro && !AP.pro.isPro()) {
      return `<div class="muted" style="font-size:12.5px;margin-top:4px">${AP.ic('walk', 13)} Persönliche Gehzeit aus ${r.n} Touren verfügbar ${AP.pro.badge('pace')}</div>`;
    }
    const pct = Math.round((1 - r.factor) * 100);
    const dir = pct > 0 ? `${pct} % schneller` : `${Math.abs(pct)} % gemütlicher`;
    return `<div class="muted" style="font-size:12.5px;margin-top:4px;color:var(--accent)"><b>Dein Tempo: ca. ${AP.fmtMin(r.myMin)}</b> <span class="muted">(Wegweiser: ${AP.fmtMin(r.officialMin)} · ${dir} aus ${r.n} Touren)</span></div>`;
  };
})();
