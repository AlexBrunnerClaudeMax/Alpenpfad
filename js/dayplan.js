/* Tagesplan: eine einzige Rechnung für alle Uhrzeiten einer Tour (Licht, Abfahrt, Gipfel, Umkehren, Ziel, zu Hause).
   Entdecken, Tour-Seite, «Meine» und Unterwegs-Modus benutzen alle diese Werte, damit sie sich nie widersprechen. */
(function () {
  'use strict';
  const AP = window.AP;
  const D = (AP.dayplan = {});
  const MIN = 60e3;

  // ---------- Tageslicht: gerechnet, geht auch ohne Netz (Mitte der Schweiz, auf wenige Minuten genau) ----------
  const LAT = 46.8, LON = 8.2, sunMem = new Map();
  D.sun = (date) => {
    const iso = typeof date === 'string' ? date : AP.isoDate(new Date(date));
    if (sunMem.has(iso)) return sunMem.get(iso);
    const rad = Math.PI / 180, noon = new Date(iso + 'T12:00'), y0 = Date.UTC(noon.getFullYear(), 0, 1);
    const n = Math.round((Date.UTC(noon.getFullYear(), noon.getMonth(), noon.getDate()) - y0) / 864e5) + 1;
    const g = (2 * Math.PI / 365) * (n - 0.5);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(LAT * rad) * Math.cos(dec)) - Math.tan(LAT * rad) * Math.tan(dec)) / rad;
    const base = Date.UTC(noon.getFullYear(), noon.getMonth(), noon.getDate()), at = (m) => new Date(base + m * MIN);
    const r = { rise: at(720 - 4 * (LON + ha) - eq), set: at(720 - 4 * (LON - ha) - eq) };
    sunMem.set(iso, r);
    return r;
  };
  const hr = (d) => d.getHours() + d.getMinutes() / 60;
  D.setHour = (date) => hr(D.sun(date).set);
  D.riseHour = (date) => hr(D.sun(date).rise);

  // Gehzeit mit einem Fünftel Pausen dazu
  D.walk = (t) => AP.data.time(t) * 1.2;
  // Anteil der Gehzeit bis zum höchsten Punkt (aus dem Profil, bergauf zählt mehr). null = kein eigentlicher Gipfel unterwegs
  D.topShare = (t) => {
    const p = t.p; if (!Array.isArray(p) || p.length < 5 || !(t.km > 0)) return null;
    const step = t.km / (p.length - 1), k = p.indexOf(Math.max(...p));
    if (p[k] - Math.min(p[0], p[p.length - 1]) < 120) return null;
    let all = 0, up = 0;
    for (let i = 1; i < p.length; i++) { const d = p[i] - p[i - 1]; all += step + (d > 0 ? d / 100 : -d / 150); if (i === k) up = all; }
    const s = up / all;
    return s > 0.12 && s < 0.92 ? s : null;
  };
  // Spätestens loslaufen, damit man eine halbe Stunde vor dem Eindunkeln am Ziel ist
  D.latest = (t, date, set) => new Date((set || D.sun(date).set).getTime() - (D.walk(t) + 30) * MIN);

  // Von mehreren Verbindungen die, mit der man zuerst da ist (bei gleicher Ankunft die spätere Abfahrt)
  D.pick = (cs) => cs.slice().sort((a, b) => (a.arr < b.arr ? -1 : a.arr > b.arr ? 1 : a.dep < b.dep ? 1 : -1))[0] || null;

  // Wann von zu Hause weg? Kurze Touren gemütlich um 10 Uhr am Start, lange so früh wie nötig, zu Fuss nie im Dunkeln.
  D.leave = (t, date, travelMin = 60) => {
    const s = D.sun(date), day0 = new Date(date + 'T00:00').getTime(), early = t.kind === 'skitour' ? day0 + 6.5 * 36e5 : s.rise.getTime() + 15 * MIN;
    const ideal = Math.min(day0 + 10 * 36e5, s.set.getTime() - (D.walk(t) + 75) * MIN);
    const start = Math.max(ideal, early), go = Math.max(start - (travelMin + 10) * MIN, day0 + 5 * 36e5);
    const x = new Date(Math.floor(go / (5 * MIN)) * 5 * MIN), now = new Date();
    return AP.fmtTime(date === AP.isoDate(now) && x < now ? now : x);
  };

  /* Alle Zeiten eines Ausflugs. a = { out: {dep, arr}, back?: {dep, arr}, last?: {dep}, wIn, wOut } (ÖV)
     oder { leave: Date, drive: Minuten, ab } (Auto). */
  D.times = (t, date, a) => {
    if (!a) return null;
    const plus = (d, m) => new Date(new Date(d).getTime() + m * MIN);
    const leave = a.out ? new Date(a.out.dep) : a.leave, start = a.out ? plus(a.out.arr, a.wIn || 0) : plus(a.leave, (a.drive || 0) + 10);
    const share = D.topShare(t), end = plus(start, D.walk(t)), top = share ? plus(start, D.walk(t) * share) : null;
    const s = D.sun(date), last = a.last ? new Date(a.last.dep) : null;
    const home = a.back ? new Date(a.back.arr) : a.out ? null : a.noHome ? null : plus(end, (a.drive || 0) + 10);
    // So spät darf man am Ziel sein: eine halbe Stunde vor dem Eindunkeln und rechtzeitig für die letzte Fahrt
    const due = Math.min(s.set.getTime() - 30 * MIN, last ? last.getTime() - ((a.wOut || 0) + 10) * MIN : Infinity);
    const turn = share && AP.tour.endsAtStart(t) ? new Date(due - D.walk(t) * (1 - share) * MIN) : null;
    return { date, leave, start, top, end, home, backDep: a.back ? new Date(a.back.dep) : null, set: s.set, rise: s.rise, last, turn, due: new Date(due), spare: Math.round((s.set - end) / MIN), share };
  };
  // Aus der gespeicherten Verbindung (t.trip / plan.trip) oder der Autofahrt
  D.fromTrip = (t, tr) => {
    if (!tr?.out) return null;
    const x = D.times(t, tr.date, { out: tr.out, wIn: tr.wIn, wOut: tr.wOut, last: tr.last });
    const at = new Date(x.end.getTime() + (tr.wOut || 0) * MIN), b = (tr.back || []).find((c) => new Date(c.dep) >= at);
    return D.times(t, tr.date, { out: tr.out, wIn: tr.wIn, wOut: tr.wOut, last: tr.last, back: b });
  };
  D.byCar = (t, o, date, time, driveMin) => D.times(t, date, { leave: new Date(date + 'T' + (time || D.leave(t, date, driveMin))), drive: driveMin, noHome: !AP.tour.endsAtStart(t) });

  // Reserve bis zum Eindunkeln in Worten, gleich überall
  D.light = (x) => (x.spare >= 60 ? { l: 'g', x: `${AP.fmtMin(x.spare)} Reserve` } : x.spare >= 0 ? { l: 'y', x: `nur ${AP.fmtMin(Math.max(1, x.spare))} Reserve` } : { l: 'r', x: 'Ankunft im Dunkeln' });

  // Der Tag als Balken: Anreise, unterwegs, Rückreise, dahinter das Tageslicht
  D.bar = (x) => {
    const T = AP.fmtTime, h0 = new Date(x.date + 'T00:00').getTime(), a = Math.min(x.leave, x.rise) - 20 * MIN, b = Math.max(x.home || x.end, x.set) + 20 * MIN;
    const p = (d) => (((Math.min(Math.max(+d, a), b) - a) / (b - a)) * 100).toFixed(1), seg = (c, u, v) => (v > u ? `<i class="${c}" style="left:${p(u)}%;width:${(p(v) - p(u)).toFixed(1)}%"></i>` : '');
    const pts = [['Abfahrt', x.leave], ['Start', x.start], x.top && ['Oben', x.top], ['Ziel', x.end], x.home && ['Zu Hause', x.home]].filter(Boolean);
    return h0 ? `<div class="dp-bar"><div class="dp-line" role="img" aria-label="Tagesverlauf">${seg('lt', x.rise, x.set)}${seg('tr', x.leave, x.start)}${seg('wk', x.start, x.end)}${x.home ? seg('tr', x.backDep || x.end, x.home) : ''}${x.top ? `<u style="left:${p(x.top)}%"></u>` : ''}</div>
      <div class="dp-pts num">${pts.map(([l, d]) => `<span><b>${T(d)}</b><small>${l}</small></span>`).join('')}</div></div>` : '';
  };

  // ---------- Termin für den Kalender ----------
  D.ics = (t, x, date) => {
    const z = (d) => new Date(d).toISOString().replace(/[-:]|\.\d+/g, ''), day = date.replace(/-/g, ''), esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
    const nx = new Date(date + 'T12:00'); nx.setDate(nx.getDate() + 1);
    const T = AP.fmtTime, info = [`${AP.fmtKm(t.km)}, ${AP.fmtMin(AP.data.time(t))} Gehzeit, ${AP.fmtNum(t.up)} m Aufstieg`, x ? `Abfahrt ${T(x.leave)}, Start ${T(x.start)}${x.top ? `, oben ${T(x.top)}` : ''}, Ziel ${T(x.end)}` : '', x?.turn ? `Spätestens umkehren: ${T(x.turn)}` : '', /^own/.test(t.key) ? '' : AP.appUrl() + '#tour=' + encodeURIComponent(t.key) + '&d=' + date, 'Notfall: Rega 1414 oder 112'].filter(Boolean).join('\n');
    // Zeilen höchstens 75 Byte lang, sonst lehnen manche Kalender die Datei ab
    const fold = (l) => { const out = []; let cur = '', n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { out.push(cur); cur = ' '; n = 1; } cur += c; n += b; } out.push(cur); return out.join('\r\n'); };
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//All in Alps//DE', 'BEGIN:VEVENT', `UID:${day}-${String(t.key).replace(/\W/g, '')}@all-in-alps`, `DTSTAMP:${z(Date.now())}`,
      ...(x ? [`DTSTART:${z(x.leave)}`, `DTEND:${z(x.home || x.end)}`] : [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${AP.isoDate(nx).replace(/-/g, '')}`]),
      `SUMMARY:${esc(t.name)}`, `LOCATION:${esc(t.ss?.name || t.area || t.name)}`, `DESCRIPTION:${esc(info)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Tour', `TRIGGER:-PT${x ? 60 : 720}M`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
  };

  // ---------- Dein Können ----------
  D.LEVEL = [[1, 'Einsteiger'], [2, 'Geübt'], [3, 'Erfahren']];
  // Was die Tour verlangt: 1 für alle, 2 geübt, 3 erfahren (Gelände und Anstrengung, das Strengere zählt)
  D.need = (t) => {
    const x = String(t.tech || ''), l = t.lkm ?? (t.km || 0) + (t.up || 0) / 100 + (t.dn || 0) / 150;
    if (t.kind === 'skitour' || /^(T[4-6]|WT[3-6]|schwarz)/.test(x)) return 3;
    const tech = /^(T[23]|WT2|rot)/.test(x) || t.sac ? 2 : 1;
    return Math.max(tech, l < 14 ? 1 : l < 26 ? 2 : 3);
  };
  D.over = (t) => Math.max(0, D.need(t) - AP.settings.level);
  D.needTxt = (t) => ['', '', 'für Geübte', 'für Erfahrene'][D.need(t)];
})();
