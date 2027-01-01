/* Tagesplan: eine einzige Rechnung für alle Uhrzeiten einer Tour (Licht, Abfahrt, Gipfel, Umkehren, Ziel, zu Hause).
   Entdecken, Tour-Seite, «Profil» und Unterwegs-Modus benutzen alle diese Werte, damit sie sich nie widersprechen. */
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

  // Gehzeit mit einem Fünftel Pausen dazu
  D.walk = (t) => AP.data.time(t) * 1.2;
  /* Alles zu Fuss, mit dem Weg zum Start und zurück. over = kein Tagesausflug: Dann gibt es keine Uhrzeiten, der Plan ginge sonst durch die Nacht.
     night = wegen dem langen Weg zum Start nur mit Übernachtung, long = auch bei früher Abfahrt erst weit nach dem Eindunkeln am Ziel */
  D.foot = (t, car, date) => {
    const a = AP.data.inn(t, car), w = D.walk(t), b = AP.data.out(t, car), min = a + w + b, night = AP.judge.night(a, w, b), o = AP.home();
    const go = (o ? AP.discover[car ? 'estCar' : 'estOev'](o, t) : 60) + a;
    const long = !night && min > AP.judge.MAXDAY && !!date && +bestLeave(t, date, go, b) + (go + 10 + w + b) * MIN > +D.sun(date).set + 60 * MIN;
    return { min, night, long, over: night || long };
  };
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

  D.GAP = 5; // so viele Minuten Luft bleiben mindestens bis zur Rückfahrt
  // Von mehreren Verbindungen die, mit der man zuerst da ist (bei gleicher Ankunft die spätere Abfahrt)
  D.pick = (cs) => cs.slice().sort((a, b) => (a.arr < b.arr ? -1 : a.arr > b.arr ? 1 : a.dep < b.dep ? 1 : -1))[0] || null;
  // Fährt tagsüber nichts, liefert der Fahrplan die erste Fahrt am Abend. Für einen Ausflug zählt sie nicht
  D.byDay = (cs, date, time) => cs.filter((x) => new Date(x.dep) - new Date(`${date}T${time}`) <= 300 * MIN);

  /* Wann von zu Hause weg? Kurze Touren gemütlich um 10 Uhr am Start, lange so früh, dass man am späten Nachmittag zurück ist
     (Gewitter, letzte Fahrt), zu Fuss nie im Dunkeln. travelMin = bis zum Start, off = Fussweg vom Ziel zurück. */
  D.leave = (t, date, travelMin, off) => AP.fmtTime(D.leaveAt(t, date, travelMin, off));
  D.leaveAt = (t, date, travelMin, off) => { const x = bestLeave(t, date, travelMin, off), now = new Date(); return date === AP.isoDate(now) && x < now ? now : x; };
  const HOME = 17.5; // Uhrzeit, zu der eine lange Tour am Ziel sein soll
  const bestLeave = (t, date, travelMin = 60, off = 0) => {
    const s = D.sun(date), day0 = new Date(date + 'T00:00').getTime(), early = t.kind === 'skitour' ? day0 + 6.5 * 36e5 : s.rise.getTime() + 15 * MIN;
    // Auf Skitouren früh los: der Schnee ist noch hart und es bleibt Reserve, im Frühling erst recht
    const m = +date.slice(5, 7), calm = t.kind === 'skitour' ? (m >= 3 && m <= 6 ? 6.5 : 8) : 10;
    const on = D.walk(t) + (off >= 20 ? off : 0), ideal = Math.min(day0 + calm * 36e5, day0 + HOME * 36e5 - on * MIN, s.set.getTime() - (on + 75) * MIN);
    const start = Math.max(ideal, early), go = Math.max(start - (travelMin + 10) * MIN, day0 + 5 * 36e5);
    return new Date(Math.floor(go / (5 * MIN)) * 5 * MIN);
  };

  /* Alle Zeiten eines Ausflugs. a = { out: {dep, arr}, back?: {dep, arr}, last?: {dep}, wIn, wOut } (ÖV)
     oder { leave: Date, drive: Minuten, ab } (Auto). */
  D.times = (t, date, a) => {
    if (!a) return null;
    const plus = (d, m) => new Date(new Date(d).getTime() + m * MIN);
    // Fussweg zum Start und vom Ziel zurück zur Haltestelle oder zum Auto
    const inn = a.at ? 0 : a.out ? a.wIn || 0 : AP.data.inn(t, true), out = a.out || a.wOut != null ? a.wOut || 0 : AP.data.out(t, true), after = out >= 20 ? out : 0;
    const leave = a.at || (a.out ? new Date(a.out.dep) : a.leave), start = a.at ? a.at : a.out ? plus(a.out.arr, inn) : plus(a.leave, (a.drive || 0) + 10 + inn);
    const share = D.topShare(t), end = plus(start, D.walk(t)), top = share ? plus(start, D.walk(t) * share) : null;
    const s = D.sun(date), last = a.last ? new Date(a.last.dep) : null;
    const home = a.back ? new Date(a.back.arr) : a.out ? null : a.noHome ? null : plus(end, out + (a.drive || 0) + 10);
    // So spät darf man am Ziel sein: eine halbe Stunde vor dem Eindunkeln und rechtzeitig für die letzte Fahrt
    const due = Math.min(s.set.getTime() - (30 + after) * MIN, last ? last.getTime() - (out + 10) * MIN : Infinity);
    const turn = share && AP.tour.endsAtStart(t) ? new Date(due - D.walk(t) * (1 - share) * MIN) : null;
    return { date, oev: !!a.out, here: !!a.at, leave, start, top, end, home, backDep: a.back ? new Date(a.back.dep) : null, set: s.set, rise: s.rise, last, turn, due: new Date(due), spare: Math.round((s.set - end) / MIN) - after, share, inn, off: out };
  };
  // Aus der gespeicherten Verbindung (t.trip / plan.trip) oder der Autofahrt
  D.fromTrip = (t, tr) => {
    if (!tr?.out) return null;
    const x = D.times(t, tr.date, { out: tr.out, wIn: tr.wIn, wOut: tr.wOut, last: tr.last });
    const at = new Date(x.end.getTime() + ((tr.wOut || 0) + D.GAP) * MIN), b = (tr.back || []).find((c) => new Date(c.dep) >= at);
    return D.times(t, tr.date, { out: tr.out, wIn: tr.wIn, wOut: tr.wOut, last: tr.last, back: b });
  };
  // Schon am Start: ab der Uhrzeit at, mit der Rückfahrt aus der gespeicherten Verbindung tr
  D.fromHere = (t, date, at, tr) => {
    const a = { at, noHome: true, wOut: tr?.wOut, last: tr?.last }, stop = D.times(t, date, a).end.getTime() + ((tr?.wOut || 0) + D.GAP) * MIN;
    return D.times(t, date, { ...a, back: (tr?.back || []).find((c) => +new Date(c.dep) >= stop) });
  };
  D.byCar = (t, o, date, time, driveMin) => D.times(t, date, { leave: new Date(date + 'T' + (time || D.leave(t, date, driveMin + AP.data.inn(t, true), AP.data.out(t, true)))), drive: driveMin, noHome: !AP.tour.endsAtStart(t) });

  // Reserve bis zum Eindunkeln in Worten, gleich überall
  D.light = (x) => AP.judge.light({ spare: x.spare, today: x.date === AP.isoDate(new Date()) });
  D.dark = (x) => (x.spare > 0 ? `<b>Nur ${AP.fmtMin(x.spare)} bis zum Eindunkeln.</b> Das ist zu knapp.` : '<b>Du kämst erst im Dunkeln an.</b>');
  // Heute jetzt losfahren: Minuten bis zum Eindunkeln, wenn man am Ziel ist (travel = Anreise in Minuten)
  // out = langer Fussweg vom Ziel zurück, auch der soll bei Licht sein
  D.spareNow = (t, travel, out = 0, now = new Date()) => Math.round((D.sun(AP.isoDate(now)).set - now) / MIN - (travel || 0) - 10 - D.walk(t) - (out >= 20 ? out : 0));
  // Dasselbe für einen beliebigen Tag: heute ab jetzt, sonst mit der üblichen Abfahrt
  D.spareOn = (t, date, travel, out = 0) => (date === AP.isoDate(new Date()) ? D.spareNow(t, travel, out) : Math.round((D.sun(date).set - D.leaveAt(t, date, travel, out)) / MIN - travel - 10 - D.walk(t) - (out >= 20 ? out : 0)));

  // Der Tag als Balken: Anreise, unterwegs, Rückreise, dahinter das Tageslicht
  D.bar = (x) => {
    const T = AP.fmtTime, h0 = new Date(x.date + 'T00:00').getTime(), a = Math.min(x.leave, x.rise) - 20 * MIN, b = Math.max(x.home || x.end, x.set) + 20 * MIN;
    const p = (d) => (((Math.min(Math.max(+d, a), b) - a) / (b - a)) * 100).toFixed(1), seg = (c, u, v) => (v > u ? `<i class="${c}" style="left:${p(u)}%;width:${(p(v) - p(u)).toFixed(1)}%"></i>` : '');
    const pts = [!x.here && ['Abfahrt', x.leave], ['Start', x.start], x.top && ['Oben', x.top], ['Ziel', x.end], x.home && ['Zu Hause', x.home]].filter(Boolean);
    return h0 ? `<div class="dp-bar"><div class="dp-line" role="img" aria-label="Tagesverlauf">${seg('lt', x.rise, x.set)}${seg('tr', x.leave, x.start)}${seg('wk', x.start, x.end)}${x.home ? seg('tr', x.backDep || x.end, x.home) : ''}${x.top ? `<u style="left:${p(x.top)}%"></u>` : ''}</div>
      <div class="dp-pts num">${pts.map(([l, d]) => `<span><b>${T(d)}</b><small>${l}</small></span>`).join('')}</div></div>` : '';
  };

  // ---------- Termin für den Kalender ----------
  D.ics = (t, x, date) => {
    const z = (d) => new Date(d).toISOString().replace(/[-:]|\.\d+/g, ''), day = date.replace(/-/g, ''), esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
    const nx = new Date(date + 'T12:00'); nx.setDate(nx.getDate() + 1);
    const T = AP.fmtTime, info = [`${AP.fmtKm(t.km)}, ${AP.fmtMin(AP.data.time(t))} Gehzeit${t.noEle ? '' : `, ${AP.fmtNum(t.up)} m Aufstieg`}`, x ? `Abfahrt ${T(x.leave)}, Start ${T(x.start)}${x.top ? `, oben ${T(x.top)}` : ''}, Ziel ${T(x.end)}` : '', x?.turn ? `Spätestens umkehren: ${T(x.turn)}` : '', /^own/.test(t.key) ? '' : AP.appUrl() + '#tour=' + encodeURIComponent(t.key) + '&d=' + date, 'Notfall: Rega 1414 oder 112'].filter(Boolean).join('\n');
    // Zeilen höchstens 75 Byte lang, sonst lehnen manche Kalender die Datei ab
    const fold = (l) => { const out = []; let cur = '', n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { out.push(cur); cur = ' '; n = 1; } cur += c; n += b; } out.push(cur); return out.join('\r\n'); };
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//All in Alps//DE', 'BEGIN:VEVENT', `UID:${day}-${String(t.key).replace(/\W/g, '')}@all-in-alps`, `DTSTAMP:${z(Date.now())}`,
      ...(x ? [`DTSTART:${z(x.leave)}`, `DTEND:${z(x.home || x.end)}`] : [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${AP.isoDate(nx).replace(/-/g, '')}`]),
      `SUMMARY:${esc(AP.i18n.t(t.name))}`, `LOCATION:${esc(t.ss?.name || t.area || t.name)}`, `DESCRIPTION:${esc(AP.i18n.t(info))}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Tour', `TRIGGER:-PT${x ? 60 : 720}M`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
  };

  // ---------- Dein Können ----------
  D.LEVEL = [[1, 'Einsteiger'], [2, 'Geübt'], [3, 'Erfahren']];
  // Was die Tour verlangt: 1 für alle, 2 geübt, 3 erfahren (Gelände und Anstrengung, das Strengere zählt)
  D.need = (t) => {
    const x = String(t.tech || ''), l = t.lkm ?? (t.km || 0) + (t.up || 0) / 100 + (t.dn || 0) / 150;
    if (t.kind === 'skitour' || /^(T[4-6]|WT[3-6]|schwarz)/.test(x)) return 3;
    const tech = /^(T[23]|WT2|rot)/.test(x) || t.sac ? 2 : 1;
    return Math.max(tech, l < 14 && (t.up || 0) <= 600 ? 1 : l < 26 ? 2 : 3);
  };
  D.lvl = () => (AP.settings.levelSet ? AP.settings.level : 0); // 0 = nicht angegeben
  D.over = (t) => AP.judge.over(t, D.need(t), D.lvl());
  D.needTxt = (t) => ['', '', 'für Geübte', 'für Erfahrene'][D.need(t)];
})();
