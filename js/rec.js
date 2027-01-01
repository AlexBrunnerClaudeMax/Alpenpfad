/* Aufnahme: Rechnen ohne Bildschirm und ohne Karte (geprüft in tests/logik.test.mjs).
   - Wann geht es los? Nicht zu Hause und nicht im Zug, sondern wenn jemand beim Start der Tour zu Fuss losgeht.
   - Fährt gerade jemand? Dann soll die Strecke nicht als gelaufen zählen.
   - Spur mit Pausen: Ein Punkt mit dem Zeichen 'g' beginnt nach einer Lücke, die Strecke dazwischen zählt nicht. */
(function () {
  'use strict';
  const AP = window.AP;
  const R = (AP.rec = {});
  R.BAD = 80;          // ungenauer als ±80 m: nicht aufzeichnen
  R.START = 150;       // so nah beim Start gilt man als dort
  const WALK = 4.2;    // schneller als 4.2 m/s (15 km/h) über längere Zeit geht niemand zu Fuss
  const MOVE = 30;     // so viele Meter muss man gegangen sein

  // Abstand eines Punkts von einer Linie in Metern
  R.off = (ll, line) => {
    const k = 111320, cos = Math.cos((ll[1] * Math.PI) / 180); let m = Infinity;
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - ll[0]) * k * cos, ay = (line[i - 1][1] - ll[1]) * k, dx = (line[i][0] - line[i - 1][0]) * k * cos, dy = (line[i][1] - line[i - 1][1]) * k;
      const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-9))), d = Math.hypot(ax + u * dx, ay + u * dy); if (d < m) m = d;
    }
    return m;
  };
  /* Bereit und warten. st merkt sich den Verlauf ({}), q = { ll, acc, at }, line = Route oder null (freie Aufnahme).
     Zurück: { go, toStart, near, moved, pts }. go = jetzt beginnen, pts = die ersten Schritte, damit nichts verloren geht. */
  R.arm = (st, q, line) => {
    const toStart = line?.length ? AP.dist(q.ll, line[0]) : 0, res = { go: false, toStart, near: true, moved: 0, pts: [] };
    if (!(q.acc <= R.BAD)) { res.near = st.near ?? !line; return res; }
    res.near = st.near = !line?.length || toStart <= R.START || (line.length > 1 && R.off(q.ll, line) <= 60 + Math.min(q.acc, 40));
    if (!res.near) { st.buf = []; st.ok = 0; return res; }
    const buf = (st.buf = st.buf || []), prev = buf[buf.length - 1];
    if (prev && q.at <= prev.at) return res;
    // Lange nichts gehört (Bildschirm war aus) oder zu schnell: neu anfangen
    if (prev && (q.at - prev.at > 180e3 || AP.dist(prev.ll, q.ll) / Math.max(1, (q.at - prev.at) / 1000) > WALK + 40 / Math.max(5, (q.at - prev.at) / 1000))) buf.length = 0;
    buf.push(q);
    // Wer herumsteht, zittert im GPS ein wenig: alte Punkte vergessen, nur die letzten 4 Minuten zählen
    while (buf.length > 2 && q.at - buf[0].at > 240e3) buf.shift();
    res.moved = AP.dist(buf[0].ll, q.ll);
    // Von hinten her suchen: Gab es ein Stück von mindestens 30 m, das vorwärts geht und nicht nur hin und her springt?
    let hit = -1, way = 0;
    for (let i = buf.length - 2; i >= 0 && hit < 0; i--) {
      const a = buf[i], d = AP.dist(a.ll, q.ll), s = (q.at - a.at) / 1000; way += AP.dist(a.ll, buf[i + 1].ll);
      if (buf.length - i >= 3 && s >= 15 && d >= Math.max(MOVE, 0.9 * Math.min(60, Math.max(a.acc, q.acc))) && d / s <= WALK && d >= way * 0.5) hit = i;
    }
    // Zweimal hintereinander, damit ein einzelner Sprung nicht genügt
    st.ok = hit < 0 ? 0 : (st.ok || 0) + 1;
    if (st.ok >= 2) {
      // die ersten Schritte ab dort, wo die Bewegung beginnt
      while (hit > 0 && AP.dist(buf[hit - 1].ll, q.ll) > AP.dist(buf[hit].ll, q.ll) + 3) hit--;
      res.go = true; res.pts = buf.slice(hit); st.buf = []; st.ok = 0;
    }
    return res;
  };
  /* Fährt jemand? win = die letzten Punkte [{ ll, at, alt }]. Zurück: ab welcher Zeit gefahren wurde, oder 0.
     Verlangt mindestens eine Minute mit im Schnitt über 25 km/h und keine kurzen Stopps dazwischen. */
  R.drive = (win) => {
    const z = win[win.length - 1]; if (!z) return 0;
    let i = win.length - 1; while (i > 0 && z.at - win[i].at < 60e3) i--;
    const a = win[i], s = (z.at - a.at) / 1000; if (s < 60 || s > 240) return 0;
    let way = 0; for (let k = i + 1; k < win.length; k++) way += AP.dist(win[k - 1].ll, win[k].ll);
    return AP.dist(a.ll, z.ll) / s > 5 && way / s > 7 ? a.at : 0;
  };
  // Darf bei dieser Art schnell gefahren werden (Abfahrt auf Ski, Velo, Schlitten)?
  R.fast = (t) => !!t && (t.free || /ski|bike|velo|loipe|schlitt|skate|sled/i.test(`${t.kind || ''} ${t.act || ''}`) || /^(sk|sx|gp|mb|vl|sl|lo)/.test(String(t.l || '')));

  /* Neuer Punkt an die Spur: p = [lon, lat, Höhe, Zeit]. Wer steht, bekommt keine Meter: dann läuft nur die Zeit des letzten Punkts weiter.
     gap = nach einer Pause. Zurück: ob sich die Spur verändert hat. */
  R.add = (track, p, acc, gap) => {
    const prev = track[track.length - 1];
    if (!prev || gap) { track.push(gap && prev ? [p[0], p[1], p[2], p[3], 'g'] : p); return true; }
    if (prev[3] && p[3] <= prev[3]) return false;
    if (AP.dist(prev, p) >= Math.max(5, Math.min(25, (acc || 0) * 0.6))) { track.push(p); return true; }
    if (p[3] - prev[3] < 30e3) return false;
    const pp = track[track.length - 2];
    if (pp && pp[0] === prev[0] && pp[1] === prev[1] && prev[4] !== 'g') prev[3] = p[3]; else track.push([prev[0], prev[1], prev[2], p[3]]);
    return true;
  };
  R.km = (pts) => { let s = 0; for (let i = 1; i < (pts || []).length; i++) if (pts[i][4] !== 'g') s += AP.dist(pts[i - 1], pts[i]); return s / 1000; };
  R.segs = (pts) => { const out = []; for (const p of pts || []) { if (!out.length || p[4] === 'g') out.push([]); out[out.length - 1].push([p[0], p[1]]); } return out.filter((s) => s.length > 1); };
  // Zeit ohne Pausen in Millisekunden
  R.pauseMs = (pts) => { let s = 0; for (let i = 1; i < (pts || []).length; i++) if (pts[i][4] === 'g' && pts[i][3] && pts[i - 1][3]) s += Math.max(0, pts[i][3] - pts[i - 1][3]); return s; };
  R.clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(s % 60).padStart(2, '0')}`; };
  R.m = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km` : `${AP.fmtNum(Math.round(m / 10) * 10)} m`);
})();
