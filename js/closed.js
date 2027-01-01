/* Sperrungen: offizielle Meldungen von SchweizMobil und den Wanderweg-Organisationen (ASTRA über geo.admin.ch).
   Es zählt nur, was wirklich auf der Route liegt. Ein gesperrter Weg, der die Route bloss kreuzt oder neben ihr abzweigt, macht sie nicht unbegehbar. */
(function () {
  'use strict';
  const AP = window.AP;
  const CL = (AP.closed = {});
  const API = 'https://api3.geo.admin.ch/rest/services/api/MapServer', LAYER = 'ch.astra.wanderland-sperrungen_umleitungen';
  const TTL = 6 * 36e5;

  // ---------- Linien ----------
  // Vereinfachen (Douglas-Peucker in LV95, Toleranz in m)
  CL.simplify = (lv, tol) => {
    if (lv.length < 3) return lv;
    const keep = new Uint8Array(lv.length); keep[0] = keep[lv.length - 1] = 1;
    const st = [[0, lv.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = 0, mi = -1;
      const [x1, y1] = lv[a], [x2, y2] = lv[b], dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
      for (let i = a + 1; i < b; i++) { const t = Math.max(0, Math.min(1, ((lv[i][0] - x1) * dx + (lv[i][1] - y1) * dy) / L2)); const d = Math.hypot(lv[i][0] - x1 - t * dx, lv[i][1] - y1 - t * dy); if (d > md) { md = d; mi = i; } }
      if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return lv.filter((_, i) => keep[i]);
  };
  const lvOf = (g) => g.map((c) => AP.toLV95(c[0], c[1]));
  // Punkte alle 10 m
  const dense = (l) => { const o = [l[0]]; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10)); for (let k = 1; k <= n; k++) o.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); } return o; };
  const far = (p, l) => { let m = Infinity; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q)), d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); if (d < m) m = d; } return m; };
  /* Wie viele Meter der gesperrten Strecke liegen auf der Route? line und cl in LV95.
     tol = wie genau die Route gezeichnet ist: amtliche Wege 15 m, Touren von Hand gezeichnet 25 m. */
  CL.overlap = (line, cl, tol = 15) => {
    if (!(line?.length > 1) || !(cl?.length > 1)) return { m: 0, len: 0, on: false };
    const pts = dense(cl), len = (pts.length - 1) * 10, xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
    const x0 = Math.min(...xs) - tol, x1 = Math.max(...xs) + tol, y0 = Math.min(...ys) - tol, y1 = Math.max(...ys) + tol;
    const m = pts.filter((p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && far(p, line) <= tol).length * 10;
    // Eine Kreuzung ergibt höchstens etwa 4 mal die Toleranz. Kurze Sperrungen (Brücke) zählen, wenn mehr als die Hälfte auf der Route liegt.
    return { m, len, on: m >= Math.max(100, tol * 6) || (len > 0 && len < 200 && m >= len * 0.55 && m >= 20) };
  };

  // ---------- Dauer ----------
  const MON = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
  const iso = (d, m, y) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  // «14.07.2026 – 30.04.2027», «bis Ende Juni 2027», «bis auf Weiteres». Was sich nicht sicher lesen lässt, gilt als offen.
  CL.span = (txt) => {
    const s = String(txt || '').toLowerCase(), D = [...s.matchAll(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g)].map((x) => iso(x[1], x[2], x[3]));
    if (D.length >= 2) return { from: D[0], to: /weiteres|unbestimmt/.test(s) ? null : D[1], sure: true };
    if (D.length === 1) return /\bbis\b(?!.*weiteres)/.test(s) && !/^\s*\d/.test(s) ? { from: null, to: D[0], sure: true } : { from: /^\s*(ab|seit|\d)/.test(s) ? D[0] : null, to: null };
    const y = /(20\d\d)/.exec(s), mi = MON.findIndex((m) => s.includes(m));
    if (/\bbis\b/.test(s) && y) { const m = mi >= 0 ? mi + 1 : /frühsommer/.test(s) ? 6 : /frühling|frühjahr/.test(s) ? 5 : /sommer/.test(s) ? 8 : /herbst/.test(s) ? 11 : /mitte/.test(s) ? 7 : 12; return { from: null, to: iso(new Date(+y[1], m, 0).getDate(), m, y[1]) }; }
    return { from: null, to: null };
  };
  CL.active = (c, date) => (!c.from || c.from <= date) && (!c.to || c.to >= date);

  // ---------- Laden ----------
  const known = new Map(); // Meldung -> { id, type, title, reason, dur, info, detour, from, to, line }
  CL.say = (p, k) => p[`${k}_${AP.i18n.get()}`] || p[`${k}_de`] || '';
  const fromProps = (id, p) => ({ id, type: p.sperrungen_type, get title() { return CL.say(p, 'title') || 'Sperrung'; }, get reason() { return CL.say(p, 'reason'); }, get dur() { return CL.say(p, 'duration'); }, get info() { return CL.say(p, 'abstract'); }, detour: /umleitung/i.test(p.sperrungen_type_de || ''), ...CL.span(p.duration_de) });
  /* Welche Meldungen liegen an dieser Linie? mapExtent und imageDisplay sind so gewählt, dass 1 Pixel 1 Meter ist.
     Vorher hing die Suchweite vom Ausschnitt ab und reichte bei langen Routen bis 100 m. */
  CL.identify = async (path, layer, tol) => {
    const q = new URLSearchParams({ geometryType: 'esriGeometryPolyline', geometry: JSON.stringify({ paths: [path], spatialReference: { wkid: 2056 } }), imageDisplay: '1000,1000,96', mapExtent: '0,0,1000,1000', tolerance: String(tol), sr: '2056', returnGeometry: 'false', lang: 'de', limit: '100', layers: 'all:' + layer });
    const d = await AP.fetchJSON(`${API}/identify?${q}`, { ttl: TTL, timeout: 12000 });
    return (d.results || []).map((r) => ({ id: r.featureId ?? r.id, p: r.attributes || r.properties || {} }));
  };
  const geometry = async (ids) => {
    for (let i = 0; i < ids.length; i += 15) {
      const d = await AP.fetchJSON(`${API}/${LAYER}/${ids.slice(i, i + 15).join(',')}?geometryFormat=geojson&sr=2056&lang=de`, { timeout: 12000 });
      (d.features || (d.feature ? [d.feature] : [])).forEach((f) => {
        const c = known.get(f.featureId ?? f.id), g = f.geometry; if (!c || !g) return;
        c.line = CL.simplify((g.type === 'MultiLineString' ? g.coordinates.flat() : g.coordinates).map((x) => [x[0], x[1]]), 3);
      });
    }
  };
  // Eine Tour gegen die Meldungen prüfen
  const judge = (t, line, hits) => {
    const tol = t.l === 'w' || t.l === 'ww' || t.l === 'sn' || t.l === 'gw' ? 15 : 25, on = [], near = [];
    hits.filter((c) => c.type !== 'detour').forEach((c) => { const o = c.line ? CL.overlap(line, c.line, tol) : { on: true, m: null }; (o.on ? on : near).push(Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(c), line: { value: undefined, enumerable: true }, m: { value: o.m, enumerable: true } })); });
    return { at: Date.now(), on, near };
  };
  const fresh = (t) => t._cl && !t._cl.failed && Date.now() - t._cl.at < TTL;
  /* Meldungen für mehrere Touren. Mehrere Linien teilen sich eine Anfrage: Sie hängen aneinander,
     und erst der genaue Vergleich entscheidet, zu welcher Tour eine Meldung gehört. */
  CL.load = async (tours, lineOf) => {
    const need = tours.filter((t) => t && !fresh(t)); if (!need.length) return;
    if (!lineOf) await AP.data.fineLoad(need).catch(() => {});
    const jobs = []; let cur = null;
    need.forEach((t) => {
      const g = lineOf ? lineOf(t) : AP.data.fineNow(t); if (!(g?.length > 1)) { t._cl = { at: Date.now(), on: [], near: [], failed: true }; return; }
      const lv = lvOf(g), rough = CL.simplify(lv, 15), item = { t, line: CL.simplify(lv, 4) };
      for (let i = 0; i < rough.length - 1; i += 139) {
        const part = rough.slice(i, i + 140);
        if (!cur || cur.path.length + part.length > 140) jobs.push((cur = { path: [], items: new Set() }));
        cur.path.push(...part); cur.items.add(item);
      }
    });
    const hits = new Map(), failed = new Set();
    const run = async (j) => {
      try {
        const rs = await CL.identify(j.path, LAYER, 30);
        rs.forEach((r) => { if (!known.has(r.id)) known.set(r.id, fromProps(r.id, r.p)); });
        const miss = rs.map((r) => r.id).filter((id) => !known.get(id).line && known.get(id).type !== 'detour');
        if (miss.length) await geometry(miss);
        j.items.forEach((it) => hits.set(it, (hits.get(it) || []).concat(rs.map((r) => known.get(r.id)))));
      } catch { j.items.forEach((it) => failed.add(it)); }
    };
    let k = 0; const next = async () => { while (k < jobs.length) await run(jobs[k++]); };
    await Promise.all([next(), next(), next()]);
    const all = new Set(jobs.flatMap((j) => [...j.items]));
    all.forEach((it) => { if (failed.has(it)) { if (!it.t._cl) it.t._cl = { at: Date.now(), on: [], near: [], failed: true }; } else it.t._cl = judge(it.t, it.line, [...new Set(hits.get(it) || [])]); });
  };
  // Stand für eine Tour an einem Tag: undefined = noch nicht geprüft
  CL.of = (t, date) => { const c = t._cl; return !c ? undefined : c.failed ? { failed: true, on: [], near: [] } : { on: c.on.filter((x) => CL.active(x, date)), near: c.near.filter((x) => CL.active(x, date)) }; };
})();
