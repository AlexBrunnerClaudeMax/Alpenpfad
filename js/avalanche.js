/* Lawinenlage: SLF-Bulletin (WSL-Institut für Schnee- und Lawinenforschung, CC BY 4.0) */
(function () {
  'use strict';
  const AP = window.AP;
  const A = (AP.avalanche = { mapOn: false });
  const URL = () => `https://aws.slf.ch/api/bulletin/caaml/${AP.i18n.get()}/geojson`;
  const LV = {
    low: { n: 1, label: 'Gering', color: '#CCFF66', ink: '#2f4a00', tip: 'Meist günstige Verhältnisse. Einzelne sehr steile Hänge beachten.' },
    moderate: { n: 2, label: 'Mässig', color: '#FFE600', ink: '#4a4a00', tip: 'Sehr steile Hänge in den genannten Höhen und Himmelsrichtungen meiden.' },
    considerable: { n: 3, label: 'Erheblich', color: '#FF9900', ink: '#4a2a00', tip: 'Kritisch. Lawinen können schon von einer Person ausgelöst werden. Nur mit Erfahrung abseits gesicherter Wege.' },
    high: { n: 4, label: 'Gross', color: '#FF0000', ink: '#fff', tip: 'Sehr kritisch. Auf Touren abseits gesicherter Wege verzichten.' },
    very_high: { n: 5, label: 'Sehr gross', color: '#A30000', ink: '#fff', tip: 'Ausnahmesituation. Auch Verkehrswege können gefährdet sein.' }
  };
  const ORDER = ['low', 'moderate', 'considerable', 'high', 'very_high'];
  const PROB = { new_snow: 'Neuschnee', wind_slab: 'Triebschnee', persistent_weak_layers: 'Altschnee', wet_snow: 'Nassschnee', gliding_snow: 'Gleitschnee', favourable_situation: 'Günstige Situation', no_distinct_avalanche_problem: 'Kein ausgeprägtes Problem' };

  /* Das letzte Bulletin bleibt auf dem Gerät. Es gilt bis zum aufgedruckten Zeitpunkt, auch wenn unterwegs das Netz fehlt.
     Abgelaufen wird es nicht mehr benutzt. A.saved = Zeitpunkt, wenn es aus dem Speicher kommt, sonst 0 */
  const BOX = 'ap2-last', LAST = '/_last/bulletin';
  let cache = null, cacheT = 0, failT = 0, job = null;
  A.saved = 0;
  const endOf = (gj) => Date.parse((gj?.features || []).find((f) => f.properties?.validTime)?.properties.validTime.endTime || '');
  const last = async () => {
    try {
      const r = await caches.match(LAST, { cacheName: BOX }), at = +r?.headers.get('x-at'), gj = at && await r.json();
      return gj && endOf(gj) > Date.now() ? { gj, at } : null;
    } catch { return null; }
  };
  const save = async (txt) => { try { await (await caches.open(BOX)).put(LAST, new Response(txt, { headers: { 'content-type': 'application/json', 'x-at': String(Date.now()) } })); } catch {} };
  window.addEventListener('online', () => { failT = 0; });
  A.load = async () => (cache && (Date.now() - cacheT < 45 * 60e3 || Date.now() - failT < 60e3) ? cache : (job ||= get().finally(() => (job = null))));
  AP.on('lang', () => { cacheT = 0; failT = 0; });
  async function get() {
    // 3.59: höchstens 12 s warten (Funkloch), danach Fehler statt endlos «lädt»
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(URL(), { signal: ctl.signal }); if (!r.ok) throw new Error('SLF ' + r.status);
      const txt = await r.text(); cache = JSON.parse(txt); cacheT = Date.now(); A.saved = 0; save(txt);
    } catch (e) {
      const old = cache && endOf(cache) > Date.now() ? { gj: cache, at: cacheT } : await last();
      if (!old) { cache = null; throw e; }
      failT = Date.now(); cache = old.gj; cacheT = old.at; A.saved = old.at;
    } finally { clearTimeout(to); }
    return cache;
  }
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
  // Höhenstufe eines Problems/einer Stufe: passt sie zum Höhenbereich der Tour?
  // Waldgrenze: im Bulletin ohne Zahl, in der Schweiz etwa 1800 bis 2200 m. Darum vorsichtig: zählt, sobald die Tour die Spanne berührt.
  const TL_LOW = 1800, TL_HIGH = 2200;
  const bound = (v, tl) => (v === 'treeline' ? tl : Number.isFinite(+v) ? +v : null);
  const overlaps = (el, minEle, maxEle) => {
    if (!el || (!el.lowerBound && !el.upperBound)) return true;
    if (!Number.isFinite(maxEle)) return true;
    const lo = bound(el.lowerBound, TL_LOW), hi = bound(el.upperBound, TL_HIGH);
    const mn = Number.isFinite(minEle) ? minEle : maxEle;
    // 150 m Übergangspuffer: knapp unter der Grenze gilt das Problem schon
    if (lo != null && maxEle < lo - 150) return false;
    if (hi != null && mn > hi + 150) return false;
    return true;
  };
  const maxOf = (vals) => vals.filter((v) => ORDER.includes(v)).sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a))[0] || null;
  const PERIOD = { earlier: 'Vormittag', later: 'Nachmittag', all_day: 'ganzer Tag' };

  // Bulletin am Punkt, auf die Höhen der Tour bezogen: { props, r (Region), tr (für die Tour), probs, outside, period, valid }
  // Umriss-Rechteck pro Region, damit tausende Touren schnell geprüft sind
  const bbs = new WeakMap();
  const bbOf = (f) => { let b = bbs.get(f); if (!b) { const p = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flatMap((x) => x[0]); b = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of p) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } bbs.set(f, b); } return b; };
  const featAt = (gj, ll) => (gj.features || []).find((x) => { if (!x.geometry || !x.properties?.dangerRatings) return false; const b = bbOf(x); return ll[0] >= b[0] && ll[0] <= b[2] && ll[1] >= b[1] && ll[1] <= b[3] && inGeom(ll, x.geometry); });
  A.at = async (ll, opts = {}) => {
    const gj = await A.load();
    const f = featAt(gj, ll);
    return f ? atFeature(f, opts) : null;
  };
  // Ohne Netzanfrage: nur, was schon geladen ist. Für Listen und Kästen.
  // Höchste Stufe aller Bulletin-Regionen, in denen test(Punkt) irgendwo zutrifft. Ohne test: die ganze Schweiz
  A.top = async (test) => {
    const gj = await A.load(); let top = null;
    for (const f of gj.features || []) {
      const r = rating(f.properties); if (!r || (top && r.n <= top.n)) continue;
      const polys = f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry?.coordinates || [];
      if (!test || polys.some((p) => p[0].some((q) => test(q)))) top = { ...r, props: f.properties };
    }
    return top;
  };
  A.ready = () => !!cache;
  A.stamp = () => cacheT;
  A.peek = (ll, maxEle, date) => { const f = cache && featAt(cache, ll); if (!f) return null; const x = atFeature(f, { maxEle, date }), r = x.tr || x.r; return r ? { n: r.n, outside: x.outside } : null; };
  // Stufe für eine Tour an einem Tag, pro Tour nur einmal gerechnet. null = Bulletin noch nicht da
  A.tourNow = (t, date) => {
    if (!cache) return null;
    const k = cacheT + date;
    if (t._avK !== k) { const x = alongIn(cache, t, { minEle: t.mn, maxEle: t.max, date }), r = x && (x.tr || (Number.isFinite(x.maxEle) ? null : x.r)); t._av = { n: r?.n || 0, outside: !!x?.outside }; t._avK = k; }
    return t._av;
  };
  // Ganze Route: ~25 Punkte mit ihrer Höhe, alle durchquerten Regionen, die höchste Stufe zählt
  A.along = async (t, opts = {}) => alongIn(await A.load(), t, opts);
  function alongIn(gj, t, opts) {
    const g = t.g || [];
    if (g.length < 2) { const f = featAt(gj, t.s || g[0]); return f ? atFeature(f, opts) : null; }
    const cum = AP.data.cum(g), total = cum[cum.length - 1] || 1;
    const p = Array.isArray(t.p) && t.p.length > 1 ? t.p : null;
    const eleAt = (f) => { if (!p) return null; const x = f * (p.length - 1), i = Math.floor(x), k = x - i; return p[i] + ((p[Math.min(p.length - 1, i + 1)] - p[i]) * k); };
    const N = 25, groups = new Map();
    let j = 0;
    for (let n = 0; n < N; n++) {
      const d = (n / (N - 1)) * total;
      while (j < cum.length - 2 && cum[j + 1] < d) j++;
      const f0 = featAt(gj, g[j]);
      if (!f0) continue;
      const h = eleAt(d / total);
      const gr = groups.get(f0) || { f: f0, mn: Infinity, mx: -Infinity, n: 0 };
      if (Number.isFinite(h)) { gr.mn = Math.min(gr.mn, h); gr.mx = Math.max(gr.mx, h); }
      gr.n++; groups.set(f0, gr);
    }
    if (!groups.size) return null;
    const res = [...groups.values()].map((gr) => atFeature(gr.f, { ...opts, minEle: Number.isFinite(gr.mn) ? Math.round(gr.mn) : opts.minEle, maxEle: Number.isFinite(gr.mx) ? Math.round(gr.mx) : opts.maxEle }));
    res.sort((a, b) => ((b.tr || b.r)?.n || 0) - ((a.tr || a.r)?.n || 0));
    const worst = res[0];
    worst.minEle = opts.minEle ?? worst.minEle; worst.maxEle = opts.maxEle ?? worst.maxEle;
    if (res.length > 1) worst.regions = res.map((x) => ({ region: x.region, tr: x.tr, r: x.r }));
    return worst;
  }
  function atFeature(f, opts = {}) {
    const props = f.properties, r = rating(props);
    const { minEle, maxEle, date } = opts;
    const probs = (props.avalancheProblems || []).map((p) => ({ ...p, hit: overlaps(p.elevation, minEle, maxEle) }));
    const ratings = (props.dangerRatings || []).filter((x) => overlaps(x.elevation, minEle, maxEle));
    let tr = r;
    if (Number.isFinite(maxEle)) {
      const hits = probs.filter((p) => p.hit);
      // Die Stufe der Region gilt in der Kernzone. Liegt die Tour ganz darunter, zählen nur die Probleme in ihrer Höhe.
      const fromProbs = maxOf(hits.map((p) => p.dangerRatingValue));
      const fromRatings = maxOf(ratings.filter((x) => x.elevation && (x.elevation.lowerBound || x.elevation.upperBound)).map((x) => x.mainValue));
      const plain = ratings.some((x) => !x.elevation || (!x.elevation.lowerBound && !x.elevation.upperBound));
      const coreHit = probs.some((p) => p.hit && p.dangerRatingValue === r?.key);
      let k = plain && (coreHit || !probs.length) ? r?.key : maxOf([fromProbs, fromRatings]);
      // Tour ganz unter den Problem-Höhen: nie «keine Stufe», sondern eine Stufe tiefer als die Region (mindestens 1)
      if (!k && r) { k = ORDER[Math.max(0, ORDER.indexOf(r.key) - 1)]; }
      tr = k ? { key: k, ...LV[k], reduced: k !== r?.key && !fromProbs && !fromRatings } : null;
    }
    // Vormittag und Nachmittag getrennt, wenn das Bulletin das so ausweist
    const per = {};
    for (const p of probs.filter((x) => x.hit)) { const v = p.validTimePeriod || 'all_day'; per[v] = maxOf([per[v], p.dangerRatingValue]); }
    for (const x of ratings) { const v = x.validTimePeriod || 'all_day'; per[v] = maxOf([per[v], x.mainValue]); }
    // Vormittag/Nachmittag nie höher als die Stufe für die Tour (sonst Widerspruch zur grossen Zahl oben)
    const cap = (v) => (v && tr && ORDER.indexOf(v) > ORDER.indexOf(tr.key) ? tr.key : v);
    const period = per.earlier || per.later ? { earlier: cap(maxOf([per.earlier, per.all_day])), later: cap(maxOf([per.later, per.all_day])) } : null;
    const vt = props.validTime || {};
    const outside = !!date && !!vt.endTime && (date > AP.isoDate(new Date(vt.endTime)) || date < AP.isoDate(new Date(vt.startTime || vt.endTime)));
    return { props, r, tr, probs, minEle, maxEle, period, outside, date, offline: !!A.saved, region: (props.regions || []).map((x) => x.name).join(', ') };
  }
  const elevText = (el) => {
    if (!el) return 'alle Höhen';
    if (el.lowerBound && el.lowerBound !== 'treeline') return `über ${AP.fmtNum(+el.lowerBound)} m`;
    if (el.lowerBound === 'treeline') return 'über der Waldgrenze';
    if (el.upperBound && el.upperBound !== 'treeline') return `unter ${AP.fmtNum(+el.upperBound)} m`;
    if (el.upperBound === 'treeline') return 'unter der Waldgrenze';
    return 'alle Höhen';
  };
  A.badge = (r) => r ? `<span class="tag" style="background:${r.color};color:${r.ink}">Stufe ${r.n} · ${r.label}</span>` : '';

  const fmtDT = (s) => { if (!s) return '–'; const d = new Date(s); return `${d.toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' })}, ${AP.fmtTime(d)} Uhr`; };
  const aspects = (a) => (a.length >= 8 ? 'in allen Himmelsrichtungen' : 'Hänge ' + a.map((x) => x.replace(/E/g, 'O')).join(', '));
  const plain = (html) => String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const lvBox = (r, size = 52) => `<div class="ava-n" style="width:${size}px;height:${size}px;background:${r ? r.color : 'var(--chip)'};color:${r ? r.ink : 'var(--ink-2)'};font-size:${Math.round(size / 2)}px">${r ? r.n : '–'}</div>`;
  A.legendRows = () => ORDER.map((k) => [LV[k].color, `${LV[k].n} ${LV[k].label}`]);
  A.legendHtml = () => `<div class="leg-box"><b>Lawinengefahr (SLF)</b><div class="leg-row">${ORDER.map((k) => `<span><i style="background:${LV[k].color}"></i>${LV[k].n} ${LV[k].label}</span>`).join('')}</div><small>Höchste Stufe pro Region. Gilt in der Kernzone (Höhe und Hänge im Bulletin). Quelle: <a href="https://www.slf.ch/" target="_blank" rel="noopener">www.slf.ch</a></small></div>`;
  // 3.59: abgelaufenes Bulletin (alter, gespeicherter Stand) unübersehbar markieren
  A.expired = (props) => { const e = Date.parse(props?.validTime?.endTime || ''); return Number.isFinite(e) && Date.now() > e; };
  A.expiredHtml = (props) => A.expired(props) ? `<div class="notice danger ava-expired" role="alert">${AP.ic('alert')}<span><b>Bulletin abgelaufen</b> seit ${fmtDT(props.validTime.endTime)}. Die aktuelle Lawinengefahr ist nicht bekannt. Mit Netz neu laden oder auf whiterisk.ch / in der White-Risk-App prüfen.</span></div>` : '';
  A.standHtml = (props) => props ? `<p class="muted ava-stand">Stand ${fmtDT(props.publicationTime || props.validTime?.startTime)} · gültig bis ${fmtDT(props.validTime?.endTime)}${props.nextUpdate ? ` · nächste Ausgabe ${fmtDT(props.nextUpdate)}` : ''}${props.unscheduled ? ' · ausserordentliche Ausgabe' : ''}</p>` : '';

  A.cardHtml = (res) => {
    if (!res || !res.r) return `<div class="card muted">Für diesen Ort gibt es heute kein Lawinenbulletin (z. B. ausserhalb der Saison).</div>`;
    const { r, props } = res;
    const tour = Number.isFinite(res.maxEle);
    const tr = tour ? res.tr : r;
    const lower = tour && r && (!tr || tr.n < r.n);
    const probs = (res.probs || props.avalancheProblems || []).filter((p) => PROB[p.problemType]);
    const shown = tour ? probs.filter((p) => p.hit) : probs;
    const other = tour ? probs.filter((p) => !p.hit) : [];
    const pRow = (p) => `<div class="ava-prob"><b>${PROB[p.problemType]}</b>${p.dangerRatingValue && LV[p.dangerRatingValue] ? ` <span class="tag" style="background:${LV[p.dangerRatingValue].color};color:${LV[p.dangerRatingValue].ink}">Stufe ${LV[p.dangerRatingValue].n}</span>` : ''}
        <div class="muted">${elevText(p.elevation)}${p.aspects?.length ? ` · ${aspects(p.aspects)}` : ''}${p.validTimePeriod && p.validTimePeriod !== 'all_day' ? ` · ${PERIOD[p.validTimePeriod]}` : ''}</div></div>`;
    const head = tour
      ? (tr ? `Lawinengefahr für deine Höhen: ${tr.label}` : 'In den Höhen deiner Tour kein Lawinenproblem genannt')
      : `Lawinengefahr ${r.label}`;
    return `<div class="card ava-card">
      ${A.expiredHtml(props)}
      ${res.outside ? `<div class="notice warn" style="margin:0 0 12px">${AP.ic('info')}<span><b>Für ${AP.esc(AP.fmtDay(new Date(res.date + 'T12:00')))} gibt es noch kein Bulletin.</b> Das hier gilt bis ${fmtDT(props.validTime?.endTime)}. Am Vorabend nochmals prüfen.</span></div>` : ''}
      <div class="row" style="gap:12px">${lvBox(tour ? tr : r)}
      <div class="grow"><b style="font-size:17px">${head}</b><div class="muted">${AP.esc((tour ? tr : r)?.tip || 'Trotzdem auf Schnee und Wegzustand achten.')}</div></div></div>
      ${res.regions ? `<p class="muted" style="margin:10px 0 0"><b>Die Route führt durch ${res.regions.length} Bulletin-Regionen:</b> ${res.regions.map((x) => `${AP.esc(x.region)} (Stufe ${(x.tr || x.r)?.n || '–'})`).join(', ')}. Angezeigt ist die höchste.</p>` : ''}
      ${tr?.reduced ? `<p class="muted" style="margin:6px 0 0">Deine Tour liegt unter den Höhen der genannten Lawinenprobleme. Darum hier eine Stufe tiefer als in der Kernzone, mindestens Stufe 1.</p>` : ''}
      ${tour ? `<p class="muted" style="margin:10px 0 0">Region ${AP.esc(res.region || '')}.${lower ? ` In anderen Höhenlagen gilt dort Stufe ${r.n} (${r.label}).` : ''}</p>` : res.region ? `<p class="muted" style="margin:10px 0 0">Region ${AP.esc(res.region)}</p>` : ''}
      ${res.period ? `<div class="ava-per"><span>Vormittag ${lvBox(res.period.earlier ? { ...LV[res.period.earlier] } : null, 26)}</span><span>Nachmittag ${lvBox(res.period.later ? { ...LV[res.period.later] } : null, 26)}</span></div>${ORDER.indexOf(res.period.later) > ORDER.indexOf(res.period.earlier) ? '<p class="muted" style="margin:4px 0 0">Am Nachmittag steigt die Gefahr durch Erwärmung. Früh starten, früh zurück.</p>' : ''}` : ''}
      ${shown.length ? `<div class="label">${tour ? 'Lawinenprobleme in deinen Höhen' : 'Lawinenprobleme'}</div>${shown.map(pRow).join('')}` : ''}
      ${other.length ? `<details class="ava-more"><summary>${other.length} weitere${other.length > 1 ? '' : 's'} Problem${other.length > 1 ? 'e' : ''} in anderen Höhen</summary>${other.map(pRow).join('')}</details>` : ''}
      ${res.offline ? `<div class="notice warn" style="margin-top:10px">${AP.ic('info')}<span>${AP.offTxt('Lawinenbulletin')}: gespeichertes Bulletin.</span></div>` : ''}
      ${A.standHtml(props)}
      <details class="ava-more"><summary>Gefahrenstufen 1 bis 5</summary><div class="ava-leg">${ORDER.map((k) => `<div class="row" style="gap:10px;margin-top:6px">${lvBox({ ...LV[k] }, 26)}<div class="grow"><b>${LV[k].label}</b><div class="muted">${LV[k].tip}</div></div></div>`).join('')}</div></details>
      <p class="muted" style="margin:10px 0 0">Quelle: SLF-Lawinenbulletin, <a href="https://www.slf.ch/" target="_blank" rel="noopener">www.slf.ch</a>. ${res.off ? 'Diese Route ist nicht signalisiert und nicht gesichert: Beurteile Gelände und Hänge selbst.' : 'Signalisierte Winterwander- und Schneeschuhwege sind in der Regel gesichert.'} Gesperrte Wege nie begehen.</p>
      <div class="row" style="gap:8px;margin-top:10px"><button class="btn sm ghost" data-avamap>${AP.ic('map', 16)} Auf der Karte</button><a class="btn sm ghost" href="https://whiterisk.ch" target="_blank" rel="noopener noreferrer">${AP.ic('external', 16)} Ganzes Bulletin</a></div>
    </div>`;
  };
  A.bindCard = (el) => {
    const b = el && AP.$('[data-avamap]', el);
    if (b) b.onclick = () => { AP.app.go('avalanche'); };
  };
  // Klick auf eine Region der Karte: Einzelheiten
  A.detail = async (_p, ll) => {
    const close = AP.modal(`<div class="row" style="gap:8px"><h2 class="grow" style="margin:0">Lawinenbulletin</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div><div id="avaDet"><div class="skeleton" style="height:140px"></div></div>`);
    try {
      const res = await A.at(ll);
      const box = AP.$('#avaDet'); if (!box) return;
      const probs = (res?.props?.avalancheProblems || []);
      box.innerHTML = A.cardHtml(res) + (probs.some((p) => p.comment) ? `<details class="ava-more" style="margin-top:8px"><summary>Text des SLF</summary>${probs.filter((p) => p.comment).map((p) => `<p class="muted"><b>${PROB[p.problemType] || ''}:</b> ${AP.esc(plain(p.comment))}</p>`).join('')}</details>` : '');
      const b = AP.$('[data-avamap]', box); if (b) b.onclick = () => close();
    } catch { const box = AP.$('#avaDet'); if (box) box.innerHTML = `<div class="card muted">${AP.offTxt('Lawinenbulletin')}. Bitte später nochmals versuchen.</div>`; }
  };

  A.toggleMap = async (on) => {
    A.mapOn = on;
    AP.emit('avalanche', on);
    const map = AP.map.gl;
    if (!map || AP.map.noGL) return;
    if (!on) AP.map.legends?.();
    ['slf-fill', 'slf-line'].forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
    if (!on) return;
    try {
      const gj = await A.load();
      AP.map.setData('slf', { type: 'FeatureCollection', features: (gj.features || []).map((f, i) => ({ type: 'Feature', geometry: f.geometry, properties: { i, color: rating(f.properties)?.color || 'rgba(0,0,0,0)' } })) });
      if (A.expired((gj.features || []).find((f) => f.properties?.validTime)?.properties)) AP.toast('Achtung: Lawinenbulletin abgelaufen, die Farben zeigen einen alten Stand', 8000);
    } catch { if (AP.app.view !== 'avalanche') AP.toast(`${AP.offTxt('Lawinenbulletin')}: Lawinenkarte nicht verfügbar`); if (A.mapOn) { A.mapOn = false; AP.emit('avalanche', false); } }
    finally { AP.map.legends?.(); }
  };

  // Übersicht (Mehr > Lawinen)
  A.view = async (el) => {
    el.innerHTML = `<button class="back" id="avaBack">${AP.ic('back', 18)} Zurück</button><h1>Lawinenlage heute</h1><p class="sub">Tippe auf der Karte auf eine Region. Dann siehst du, in welcher Höhe und an welchen Hängen es gefährlich ist.</p><div id="avaList"><div class="skeleton sk-card"></div></div>`;
    AP.$('#avaBack', el).onclick = () => AP.back();
    if (!A.mapOn) { A.auto = true; A.toggleMap(true); }
    AP.map.showCH(700);
    try {
      const gj = await A.load();
      if (!AP.$('#avaList')) return;
      const cnt = {};
      (gj.features || []).forEach((f) => { const r = rating(f.properties); if (r) cnt[r.key] = (cnt[r.key] || 0) + 1; });
      const keys = ORDER.filter((k) => cnt[k]).reverse();
      const first = (gj.features || []).find((f) => f.properties?.validTime)?.properties;
      AP.$('#avaList').innerHTML = keys.length ? `${A.expiredHtml(first)}${A.saved ? `<div class="notice warn" style="margin-bottom:8px">${AP.ic('info')}<span>${AP.offTxt('Lawinenbulletin')}: gespeichertes Bulletin.</span></div>` : ''}${A.standHtml(first)}<button class="btn primary block" id="avaHere" style="margin:10px 0">${AP.ic('locate', 18)} Gefahr an meinem Standort</button><div id="avaHereOut" style="margin-top:10px"></div>
        <div id="avaHome"></div>
        <div class="label">So steht es in der Schweiz</div>
        <div class="card">${keys.map((k) => `<div class="list-item"><div class="li-ic" style="background:${LV[k].color};color:${LV[k].ink};font-weight:900">${LV[k].n}</div><div class="grow"><b>${LV[k].label}</b><small>${cnt[k]} ${cnt[k] === 1 ? 'Region' : 'Regionen'}. ${LV[k].tip}</small></div></div>`).join('')}</div>
        <p class="muted" style="margin-top:12px">Gezeigt ist die höchste Stufe jeder Region. Die Skala geht von 1 (gering) bis 5 (sehr gross). Quelle: WSL-Institut für Schnee- und Lawinenforschung SLF, <a href="https://www.slf.ch/" target="_blank" rel="noopener">www.slf.ch</a>.</p>` : `<div class="card muted">Heute ist kein Lawinenbulletin aktiv.</div>`;
      // Region des Startorts gleich mitzeigen, ohne dass man suchen muss
      const hm = AP.home();
      if (hm && keys.length) A.at(hm.ll).then((r) => { const o = AP.$('#avaHome'); if (!o || !r || AP.app.view !== 'avalanche') return; o.innerHTML = `<div class="label">Rund um ${AP.esc(hm.name)}</div>${A.cardHtml(r)}`; AP.$('[data-avamap]', o)?.remove(); }).catch(() => {});
      const b = AP.$('#avaHere');
      if (b) b.onclick = async () => { const me = await AP.map.locate(true); if (!me) return; const res = await A.at(me.ll).catch(() => null); const o = AP.$('#avaHereOut'); if (!o) return; o.innerHTML = res ? A.cardHtml(res) : '<div class="card muted">Für deinen Standort gibt es gerade kein Lawinenbulletin. Bitte auf whiterisk.ch prüfen.</div>'; const mb = AP.$('[data-avamap]', o); if (mb) mb.remove(); };
    } catch {
      const al = AP.$('#avaList'); if (!al) return;
      al.innerHTML = `<div class="notice danger">${AP.ic('alert')}<span><b>${AP.offTxt('Lawinenbulletin')}.</b> Die Lawinengefahr ist nicht bekannt. Bleib auf gesicherten Wegen${navigator.onLine === false ? '' : ' oder sieh auf <a href="https://whiterisk.ch" target="_blank" rel="noopener noreferrer">whiterisk.ch</a> nach'}.</span></div><button class="btn block" id="avaAgain" style="margin-top:10px">Nochmals versuchen</button>`;
      AP.$('#avaAgain', al).onclick = () => A.view(el);
    }
  };
})();
