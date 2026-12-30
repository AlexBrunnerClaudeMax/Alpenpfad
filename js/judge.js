/* Das Tagesurteil: eine einzige Stelle entscheidet, was gut, mit Vorsicht oder eher nicht passt.
   Gebiete, Kasten, Liste, Tour-Seite und Berg-KI fragen alle hier. Reine Rechnung ohne Anzeige, geprüft in tests/. */
(function () {
  'use strict';
  const AP = window.AP;
  const J = (AP.judge = {});
  const RANK = { g: 0, q: 1, y: 2, r: 3 };
  J.worst = (ls) => ls.reduce((a, l) => (RANK[l] > RANK[a] ? l : a), 'g');
  J.HEAD = { g: 'Ja, passt', y: 'Mit Vorsicht', r: 'Eher nicht', q: 'Nicht alles bekannt' };

  // ---------- Wetter eines Tages oder Zeitfensters ----------
  // Grenzen in km/h, mm und cm. Gelten überall gleich.
  J.LIMIT = { gale: 70, windy: 50, mm: 8, snow: 20 };
  const num = Number.isFinite, rnd = Math.round;
  /* d = { code, gust, pp, mm, snow, tmax, thunder }. Zurück: { l, warn: [[Stufe, Text], …] }, die wichtigste Warnung zuerst.
     Ohne Wettercode ist nichts bekannt (null), das ist nie «gut». */
  J.wx = (d) => {
    if (!d || (d.code == null && d.gust == null && d.pp == null)) return null;
    const L = J.LIMIT, out = [], snowy = d.snow >= 1 && !(d.tmax >= 3);
    if (d.code >= 95 || d.thunder) out.push(['r', 'Gewitter möglich', 100]);
    if (d.gust >= L.gale) out.push(['r', `Sturmböen bis ${rnd(d.gust)}\u00a0km/h`, d.gust]);
    else if (d.gust >= L.windy) out.push(['y', `Böen bis ${rnd(d.gust)}\u00a0km/h`, 40]);
    if (snowy) {
      if (d.snow >= L.snow) out.push(['r', `viel Neuschnee, ca.\u00a0${rnd(d.snow)}\u00a0cm`, 80]);
      else if (d.snow >= 5) out.push(['y', `Schneefall, ca.\u00a0${rnd(d.snow)}\u00a0cm`, 45]);
      else if (!(d.pp < 40)) out.push(['y', 'etwas Schneefall', 20]);
    } else if (num(d.mm)) {
      // Die Menge sagt mehr als die Wahrscheinlichkeit: Über 40 %, aber weniger als 0.5 mm: An 97 von 100 Tagen fiel weniger als 1 mm
      if (d.mm >= L.mm) out.push(['r', `viel Regen, ca.\u00a0${rnd(d.mm)}\u00a0mm`, 75]);
      else if (d.mm >= 3) out.push(['y', `Regen, ca.\u00a0${rnd(d.mm)}\u00a0mm`, 42]);
      else if (d.mm >= 0.7) out.push(['y', d.pp >= 40 ? `Schauer möglich (${rnd(d.pp)}\u00a0%)` : 'einzelne Schauer möglich', 25]);
    } else if (d.pp >= 80) out.push(['r', `Regen wahrscheinlich (${rnd(d.pp)}\u00a0%)`, 70]);
    else if (d.pp >= 40) out.push(['y', `Schauer möglich (${rnd(d.pp)}\u00a0%)`, 25]);
    if (d.tmax <= -15) out.push(['y', `sehr kalt, höchstens ${rnd(d.tmax)}°`, 30]);
    out.sort((a, b) => RANK[b[0]] - RANK[a[0]] || b[2] - a[2]);
    // pen: wie stark das Wetter stört. Ordnet innerhalb von «Mit Vorsicht»: ein kurzer Schauer stört weniger als Böen von 65 km/h
    const pen = !out.length ? 0 : (d.gust >= L.windy ? 20 + (d.gust - L.windy) * 2.5 : 0) + (snowy ? 10 + d.snow * 3 : num(d.mm) ? (d.mm >= 0.7 ? 10 + d.mm * 8 : 0) : d.pp >= 40 ? 30 : 0) + (d.tmax <= -15 ? 30 : 0) + (d.code >= 95 || d.thunder ? 80 : 0);
    return { l: out[0]?.[0] || 'g', warn: out.map((x) => [x[0], x[1]]), pen };
  };

  // ---------- Gebiet: wie schön ist es dort? ----------
  // f = Anteil Sonne 0 bis 1. Ab 45 gilt ein Gebiet als «schön». Bei Sturm, Gewitter und viel Regen nie, egal wie sonnig,
  // und solche Gebiete stehen auch hinter den grauen, aber ruhigen.
  J.NICE = 45;
  J.region = (f, d) => {
    const v = J.wx(d) || { l: 'q', warn: [] };
    let s = f * 100 - (d.wet ? 34 : d.pp >= 45 ? 9 : 0) - (d.gust >= J.LIMIT.windy ? Math.min(40, 6 + (d.gust - J.LIMIT.windy) * 1.8) : 0);
    if (d.wet) s = Math.min(s, 40);
    if (v.l === 'r') s = Math.min(s, 40) - 60 - Math.max(0, Math.min(30, (d.gust || 0) - J.LIMIT.gale)) / 2;
    return { score: s, risk: v.l, warn: v.warn };
  };

  // ---------- Gelände ----------
  // Ungesichert: Skitouren und Schneeschuhtouren des SAC. Signalisierte Winterwege und Trails zählen als Weg.
  J.off = (t) => t.kind === 'skitour' || (t.kind === 'snowshoe' && !!t.sac) || !!(t.own && t.winter);
  const AVA = ['', 'gering', 'mässig', 'erheblich', 'gross', 'sehr gross'];
  /* Lawinen: a = { n, outside, x }. x = nicht erreichbar, outside = Bulletin gilt nicht für diesen Tag.
     lvl = Können 1 bis 3, 0 = nicht angegeben */
  J.ava = (t, a, lvl = 0) => {
    if (!t.winter) return null;
    if (!a) return undefined;
    if (a.x) return { l: J.off(t) ? 'y' : 'q', x: 'nicht erreichbar', s: 'Lawinenbulletin nicht erreichbar' };
    if (!a.n) return { l: J.off(t) && !(t.own && (t.max || 9e3) < 1000) ? 'y' : 'q', x: 'keine Stufe für hier', s: 'keine Lawinenstufe für dieses Gebiet' };
    const n = a.n, off = J.off(t), old = a.outside ? ', Stand heute' : '';
    // Eigene Route ganz im Tal (unter 1000 m), zum Beispiel am See: Bei Stufe 1 und 2 kommen Lawinen kaum so weit herunter, ab 3 heisst es Vorsicht
    if (off && t.own && (t.max || 9e3) < 1000 && n <= 3) return { l: n === 3 ? 'y' : 'g', x: `Stufe ${n} in den Bergen${old}`, s: n === 3 ? `Lawinengefahr Stufe ${n}${old}` : '' };
    // pen: Bei gleichem Urteil steht die Tour mit der tieferen Stufe weiter oben
    if (off) return { pen: n >= 3 ? 80 : 30, l: n >= 4 || (n === 3 && lvl < 3) ? 'r' : n >= 2 || a.outside ? 'y' : 'g', x: `Stufe ${n}, ${AVA[n]}${old}`, s: `Lawinengefahr Stufe ${n}${old}` };
    // Auf dem signalisierten Weg: ab Stufe 4 sind Sperrungen wahrscheinlich
    return { l: n >= 5 ? 'r' : n === 4 ? 'y' : 'g', x: `Stufe ${n} neben dem Weg${old}`, s: n >= 4 ? `Lawinengefahr Stufe ${n}, Weg vielleicht gesperrt` : '' };
  };
  // Was man über das Gelände wissen muss, auch wenn alles passt. n = Lawinenstufe
  J.note = (t, n) => (t.own && t.winter ? `Eigene Route: im Winter weder signalisiert noch gesichert, und im Schnee brauchst du länger.${n >= 3 || (t.max || 9e3) >= 1000 ? ' In den Bergen nur mit Lawinenausrüstung und Lawinenkenntnissen.' : ''}` : J.off(t) ? 'Nicht signalisiert, nicht gesichert. Nur mit Lawinenausrüstung (LVS-Gerät, Schaufel, Sonde) und Lawinenkenntnissen, sonst mit Bergführer.'
    : t.winter && n >= 3 ? `Lawinenstufe ${n} gilt neben dem Weg. Auf dem Weg bleiben und Sperrungen beachten.` : '');

  // ---------- Sperrungen ----------
  /* c = { on: [Meldungen auf der Route], failed } aus js/closed.js. Ohne Umleitung geht die Wanderung so nicht.
     Im Winter gelten die Meldungen für die Sommerwege darunter: Vorsicht, vor Ort nachfragen. */
  J.closed = (t, c) => {
    if (c === undefined) return undefined;
    if (!c || c.failed) return { l: 'q', x: 'nicht geprüft', s: 'Sperrungen nicht geprüft' };
    if (!c.on.length) return { l: 'g', x: 'keine gemeldet', s: '' };
    const hard = c.on.filter((x) => !x.detour);
    if (!hard.length) return { l: 'y', x: 'Umleitung', s: 'Umleitung wegen einer Sperrung' };
    return t.winter ? { l: 'y', x: 'Teilstück gesperrt', s: 'Teil des Wegs gesperrt' } : { l: 'r', x: 'Weg gesperrt', s: 'Weg gesperrt' };
  };

  // ---------- Können ----------
  // lvl 0 = nichts angegeben: vorsichtig sein, alles Schwierige und alles Ungesicherte zählt dann als zu viel
  J.over = (t, need, lvl) => (lvl ? Math.max(0, need - lvl) : need >= 3 ? need - 1 : J.off(t) ? 1 : 0);
  J.skill = (t, need, lvl) => {
    // Gerade Linien und Spuren aus einer Datei: Wie schwierig der Weg ist, weiss die App nicht
    if (t.noEle) return { l: 'q', x: 'Aufstieg nicht bekannt', s: 'Aufstieg nicht bekannt' };
    if (t.own && t.line) return { l: 'y', x: 'teils ohne Weg', s: 'teils gerade Linie ohne Weg' };
    if (t.own && !t.tech) return { l: 'y', x: 'Schwierigkeit nicht bekannt', s: 'Schwierigkeit nicht bekannt' };
    const o = J.over(t, need, lvl), txt = need >= 3 ? 'für Erfahrene' : 'für Geübte';
    if (o) return { l: lvl && o > 1 ? 'r' : 'y', x: txt, s: J.off(t) && need < 3 ? 'ungesichertes Gelände' : txt };
    return lvl || need === 1 ? { l: 'g', x: need === 1 ? 'für alle' : 'passt zu dir', s: '' } : { l: 'g', x: txt, s: '' };
  };

  // ---------- Schnee ----------
  // s = { cls: ok | part | low, from }. Mit Ski oder Schneeschuhen geht es ohne Schnee nicht. Zu Fuss ist wenig Schnee kein Nachteil.
  J.snow = (t, s) => {
    if (!t.winter) return null;
    if (t.kind === 'winterhike') return { l: 'g', x: !s ? 'nicht bekannt' : { ok: 'verschneit', part: 'teils Schnee', low: 'kaum Schnee' }[s.cls], s: '' };
    if (!s) return { l: 'q', x: 'keine Messwerte', s: 'Schneelage nicht bekannt' };
    if (s.cls === 'ok') return { l: 'g', x: 'genug', s: '' };
    if (s.cls === 'part') return { l: 'y', x: s.from ? `genug ab ${AP.fmtNum(s.from)} m` : 'teils genug', s: s.from ? `Schnee erst ab ${AP.fmtNum(s.from)} m` : 'nur teilweise Schnee' };
    return { l: 'r', x: 'zu wenig', s: 'zu wenig Schnee' };
  };

  // ---------- Tageslicht ----------
  // spare = Minuten zwischen Ankunft am Ziel und Eindunkeln. Unter einer halben Stunde ist es zu knapp, die braucht man für Umwege.
  J.light = ({ spare, today }) => (spare >= 60 ? { l: 'g', x: `${AP.fmtMin(spare)} Reserve`, s: '' }
    : spare >= 30 ? { l: 'y', x: `nur ${AP.fmtMin(spare)} Reserve`, s: 'wenig Reserve bis zum Eindunkeln' }
      : { l: 'r', x: spare > 0 ? `zu knapp, ${AP.fmtMin(spare)} Reserve` : 'Ankunft im Dunkeln', s: today ? 'heute zu spät' : 'länger als das Tageslicht' });

  // ---------- Hinkommen ----------
  /* noOv = an diesem Tag fährt nichts, noBack = nach der Tour fährt nichts mehr zurück (true oder die Zeit der letzten Fahrt),
     lift = Name einer Bergbahn, die nicht im Fahrplan steht, car = mit dem Auto geht es, round = die Tour endet beim Start,
     only = mit dem ÖV geht es an diesem Tag nicht auf (der Grund), der Plan rechnet mit dem Auto,
     shut = gesperrte Passstrasse, inn, out = Weg zum Start und vom Ziel zurück, walk = die Tour mit Pausen (Minuten) */
  J.MAXDAY = 600; // mehr als zehn Stunden zu Fuss sind kein Tagesausflug mehr
  J.LONGIN = 180; // ab drei Stunden Fussweg bis zum Start gehört das zum Urteil
  J.night = (inn, walk, out) => inn + out >= 60 && inn + walk + out > J.MAXDAY;
  J.hut = (t) => (t.z?.h ? 'Start bei der Hütte, nur mit Übernachtung' : t.z?.eh ? 'Ziel ist die Hütte, nur mit Übernachtung' : 'mit dem Weg zum Start zu lang für einen Tag');
  J.way = (t, { noOv, noBack, lift, auto, noLift, car, round, shut, ovErr, only, inn = 0, out = 0, walk = 0 }) => {
    if (J.night(inn, walk, out)) return { l: 'r', x: 'nur mit Übernachtung', s: J.hut(t) };
    if (auto && shut) return { l: 'r', x: `${shut} gesperrt`, s: `mit dem Auto nicht erreichbar, ${shut} im Winter meist gesperrt` };
    if (auto && noLift) return { l: 'r', x: 'Bergbahn fährt nicht', s: 'Bergbahn fährt an diesem Tag nicht' };
    if (only) return { l: 'y', x: 'nur mit dem Auto', s: only };
    if (auto && noBack) return { l: 'r', x: 'kein ÖV zum Auto', s: 'nach der Tour fährt nichts mehr zurück zum Auto' };
    if (!noOv && noBack) {
      const s = noBack === true ? 'keine Rückfahrt am selben Tag' : `letzte Rückfahrt schon um ${noBack}`;
      return car && round ? { l: 'y', x: 'nur mit dem Auto', s: `mit ÖV ${s}` } : { l: 'r', x: 'keine Rückfahrt', s };
    }
    // Ob die Bahn läuft, weiss die App nicht: Das muss man selber nachsehen
    if (!noOv && lift) return { l: 'y', x: 'Bergbahn nicht im Fahrplan', s: `Betrieb der Bergbahn ${lift} selber prüfen` };
    // Abfahrten und Touren ab einer Hütte: Der Weg zum Start ist oft länger als die Tour selber
    if (!noOv && inn >= J.LONGIN) return { l: 'y', x: 'langer Weg zum Start', s: `zuerst ca. ${AP.fmtMin(inn)} zu Fuss bis zum Start` };
    // Fahrplan nicht erreichbar: Ohne Auto weiss man nicht, ob man hin und zurück kommt
    if (!noOv) return ovErr && !car ? { l: 'q', x: 'nicht geprüft', s: `${ovErr === 'back' ? 'Rückfahrt' : 'Fahrplan'} nicht geprüft` } : null;
    return car ? { l: 'y', x: 'nur mit dem Auto', s: 'kein ÖV an diesem Tag' } : { l: 'r', x: shut ? `${shut} gesperrt` : 'kein ÖV', s: shut ? `kein ÖV, ${shut} im Winter meist gesperrt` : 'kein ÖV an diesem Tag' };
  };

  // ---------- Alles zusammen ----------
  /* parts = { closed, way, wx, ava, skill, snow, light } mit je { l, x, s } oder undefined (noch nicht da) oder null (zählt hier nicht).
     Zurück: { l, wait, head, why, red }. why = Gründe in Kürze, der wichtigste zuerst. red = nur jene, wegen denen es nicht geht. */
  const ORDER = ['closed', 'way', 'ava', 'wx', 'light', 'snow', 'skill'];
  J.sum = (parts) => {
    const e = ORDER.filter((k) => parts[k] !== null), wait = e.some((k) => parts[k] === undefined), has = e.filter((k) => parts[k]);
    const l = J.worst(has.map((k) => parts[k].l)), out = wait && RANK[l] < RANK.y ? 'q' : l;
    const say = has.filter((k) => parts[k].s && parts[k].l !== 'g').sort((a, b) => RANK[parts[b].l] - RANK[parts[a].l]), txt = (k) => parts[k].s;
    return { l: out, wait, head: wait && RANK[l] < RANK.y ? 'wird geprüft' : J.HEAD[out], why: [...new Set(say.map(txt))], pen: say.reduce((a, k) => a + (parts[k].pen ?? 40), 0), red: [...new Set(say.filter((k) => parts[k].l === 'r').map(txt))] };
  };
  // Reihenfolge der Liste: erst was passt, dann Unbekanntes, dann mit Vorsicht, zuletzt was eher nicht geht.
  // Touren ausserhalb des gewählten Umkreises kommen danach, «Eher nicht» in jedem Fall ganz am Schluss.
  J.group = (v, far) => { const k = RANK[v?.l || 'q']; return k === 3 ? (far ? 9 : 8) : (far ? 4 : 0) + k; };
  // Liste in Gruppen, die beste zuerst, in jeder Gruppe nach Punkten (kleiner = besser). r = { vo, far, score }
  J.split = (list) => { const g = Array.from({ length: 10 }, () => []); list.slice().sort((a, b) => a.score - b.score).forEach((r) => g[J.group(r.vo, r.far)].push(r)); return g.filter((x) => x.length); };
  // Punkte innerhalb einer Gruppe: jeder weitere Grund kostet, das Wetter so viel, wie es stört
  J.malus = (v) => v?.pen || 0;
})();
