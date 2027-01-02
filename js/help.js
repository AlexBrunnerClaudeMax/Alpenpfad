/* Hilfe zum Nachschlagen und «Sichern und übertragen» (Merkliste, eigene Routen und Einstellungen als Datei) */
(function () {
  'use strict';
  const AP = window.AP;
  const H = (AP.help = {});

  // ---------- Hilfe ----------
  // [Thema, Frage, Antwort, Knopf?, was der Knopf macht]
  const Q = () => [
    ['Touren finden', 'Wie finde ich eine Tour, die heute passt?', 'Wähle unter «Entdecken» deinen Startort, den Umkreis oder einzelne Regionen und den Tag. Die Liste zeigt zuerst, was zu Wetter, Schnee, Tageslicht und deinem Können passt.', 'Zu Entdecken', () => AP.app.go('discover')],
    ['Touren finden', 'Ich habe nur ein paar Stunden Zeit. Geht das?', 'Ja. Unter «Entdecken» bei «Mehr Wünsche» gibt es «So viel Zeit habe ich». Die App rechnet Hinfahrt, Tour mit Pausen und Rückfahrt zusammen und zeigt nur, was sich ausgeht.', 'Zu Entdecken', () => AP.app.go('discover')],
    ['Touren finden', 'Was bedeutet «Mit Vorsicht» bei einer Tour?', 'Etwas passt an diesem Tag nicht ganz, zum Beispiel Regen, zu wenig oder zu viel Schnee, Lawinengefahr oder knappes Tageslicht. Auf der Tour-Seite steht bei «Passt es?» genau, was es ist.'],
    ['Touren finden', 'Was heissen T1 bis T6 und WT1 bis WT6?', 'Das sind die Schwierigkeiten des Schweizer Alpen-Clubs. T1 ist ein gewöhnlicher Wanderweg, T2 und T3 sind Bergwege, ab T4 ist es alpines Gelände für Erfahrene. WT gilt für Schneeschuhtouren: Ab WT3 brauchst du Kenntnisse in der Beurteilung von Lawinen.'],
    ['Anreise und Preis', 'Wie genau sind Abfahrtszeiten und Preise?', 'Die Zeiten kommen aus dem Fahrplan. ÖV-Preise sind nach dem amtlichen Tarif geschätzt, ohne Sparbillette. Bergbahn-Preise stehen nur dort, wo wir einen Preis mit Quelle haben. Kauf dein Billett immer bei der Bahn.'],
    ['Anreise und Preis', 'Wo stelle ich Halbtax oder GA ein?', 'Unter «Können und Anreise» bei «Billett». Danach gelten alle Preise in der App mit deinem Abo.', 'Können und Anreise öffnen', () => AP.setup.open('me')],
    ['Anreise und Preis', 'Warum steht bei einer Tour «kein ÖV»?', 'An diesem Tag fährt laut Fahrplan nichts zum Start. Viele Bergbahnen und Berg-Busse fahren nur in der Saison. Wähle einen anderen Tag oder schau, ob es mit dem Auto geht.'],
    ['Unterwegs', 'Geht die App ohne Empfang?', 'Ja, wenn du vorher speicherst. Tippe auf der Tour-Seite auf «Offline». Dann sind Karte, Linie und Höhenprofil auf dem Gerät. Wetter und Fahrplan brauchen Netz, du siehst dann den letzten Stand.'],
    ['Unterwegs', 'Wie nutze ich die App während der Tour?', 'Wähle die Tour mit «Tour machen» und starte sie unter «Profil». Du siehst dann, wo du bist, wie weit es noch ist und wann du umkehren solltest.', 'Zu Meine', () => AP.app.go('mytour')],
    ['Unterwegs', 'Was mache ich im Notfall?', 'Tippe unten rechts auf den roten Knopf «Notruf». Er zeigt die Nummern der Rega (1414) und den Notruf 112 und deinen Standort zum Vorlesen. Anrufen geht nur mit Telefonempfang.', 'Notruf ansehen', () => AP.$('#sosBtn')?.click()],
    ['Karte und Wetter', 'Wo sehe ich Schnee, Regen, Nebel und Webcams?', 'Unter «Karte» im Blatt unten schaltest du sie ein. Die Schneehöhen zwischen den Messstationen sind geschätzt.', 'Zur Karte', () => AP.app.go('map')],
    ['Karte und Wetter', 'Woher kommt das Wetter?', 'Von MeteoSchweiz (Modell ICON-CH) und einem zweiten Modell, für die Höhe des Ortes gerechnet. Bei Wind und Niederschlag gilt der höhere Wert. Nach etwa fünf Tagen ist die Prognose nur noch eine Richtung.', 'Zum Wetter', () => AP.app.go('weather')],
    ['Karte und Wetter', 'Wie zeichne ich eine eigene Route?', 'Tippe rechts auf der Karte auf den Stift und setze Punkte. Der Weg folgt den Wanderwegen. Danach kannst du die Route speichern und als GPX weitergeben.', 'Route zeichnen', () => AP.app.go('plan')],
    ['App', 'Wie bringe ich meine Touren aufs andere Gerät?', 'Mit «Sichern und übertragen»: auf dem einen Gerät als Datei speichern, auf dem anderen einlesen. Oder mit einem freiwilligen Konto: «Profil», «Konto», dann «Jetzt sichern» und auf dem anderen Gerät mit dem Kontoschlüssel anmelden.', 'Sichern und übertragen', () => H.backup()],
    ['App', 'Die KI antwortet nicht. Was nun?', 'Die eingebaute KI hat ein Budget pro Tag und pro Monat. Ist es aufgebraucht, antwortet die App mit einfachen eigenen Regeln weiter. Ohne Netz geht die KI nicht.'],
    ['App', 'Etwas sieht komisch aus oder lädt nicht', 'Lade die App einmal neu. Deine Merkliste und Routen bleiben erhalten.', 'App neu laden', () => location.reload()]
  ];
  H.open = () => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Hilfe</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <input id="hpQ" class="search" type="search" placeholder="Wonach suchst du? z. B. Offline" autocomplete="off" aria-label="Hilfe durchsuchen">
    <div id="hpList" class="hp-list"></div>
    <button class="btn block" id="hpIntro">${AP.ic('info', 18)} Kurze Einführung ansehen</button>`, (c, close) => {
    const all = Q(), list = AP.$('#hpList', c), inp = AP.$('#hpQ', c);
    const draw = () => {
      const ws = inp.value.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
      const hit = all.map((q, i) => [q, i]).filter(([q]) => ws.every((w) => (q[0] + ' ' + q[1] + ' ' + q[2]).toLowerCase().includes(w)));
      let head = '';
      list.innerHTML = hit.map(([q, i]) => `${q[0] === head ? '' : `<div class="label">${(head = q[0])}</div>`}<details class="hp" ${ws.length && hit.length < 4 ? 'open' : ''}><summary><span class="grow">${q[1]}</span>${AP.ic('next', 16)}</summary><p>${q[2]}</p>${q[3] ? `<button class="btn sm" data-hp="${i}">${q[3]}</button>` : ''}</details>`).join('')
        || '<p class="muted" style="margin:14px 2px">Dazu gibt es keinen Eintrag. Frag am besten die KI oben rechts.</p>';
      AP.$$('[data-hp]', list).forEach((b) => (b.onclick = () => { const fn = all[+b.dataset.hp][4]; close(); setTimeout(fn, 60); }));
    };
    inp.oninput = draw;
    AP.$('#hpIntro', c).onclick = () => { close(); setTimeout(() => AP.more.intro(), 60); };
    draw();
  });

  // ---------- Sichern und übertragen ----------
  // Zugangsschlüssel und der KI-Verlauf kommen nie in die Datei
  const KEYS = ['fav', 'own', 'plan', 'trkDone', 'origin', 'season', 'level', 'tempo', 'abo', 'travelMode', 'userProfile', 'avatar3d', 'avatarPics'];
  const num = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const sum = (d) => [num((d.fav || []).length, 'gemerkte Tour', 'gemerkte Touren'), num((d.own || []).length, 'eigene Route', 'eigene Routen'), num((d.logbook || []).length, 'Tour im Logbuch', 'Touren im Logbuch')].join(', ').replace(/, ([^,]*)$/, ' und $1');
  const pack = H.pack = () => Object.fromEntries(KEYS.map((k) => [k, AP.store.get(k, null)]).filter(([, v]) => v != null));
  const okTour = (t) => t && typeof t.key === 'string' && Array.isArray(t.s) && t.s.length === 2 && t.s.every(Number.isFinite) && Number.isFinite(t.km);
  const okProfile = (p) => { const o = p && typeof p === 'object' ? p : {}; const num = (k, lo, hi) => (Number.isFinite(+o[k]) && +o[k] > 0 ? { [k]: Math.max(lo, Math.min(hi, Math.round(+o[k]))) } : {}), dr = o.dream; return { ...num('goalUp', 500, 100000), ...num('goalKm', 10, 2000), ...num('goalPk', 1, 365), ...(typeof o.motiv === 'string' && o.motiv ? { motiv: o.motiv.slice(0, 30) } : {}), ...(dr && typeof dr === 'object' && dr.t ? { dream: { t: String(dr.t).slice(0, 80), key: String(dr.key || '').slice(0, 80), d: /^\d{4}-\d\d-\d\d$/.test(dr.d || '') ? dr.d : '' } } : {}), name: String(o.name || 'Mein Alpen-Profil').slice(0, 40), bio: String(o.bio || '').slice(0, 90), goal: Math.max(1, Math.min(365, Math.round(+o.goal) || 20)), favAct: String(o.favAct || 'Alles').slice(0, 20), avatar: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(o.avatar || '') ? o.avatar : '' }; };
  H.read = (txt) => {
    let j; try { j = JSON.parse(txt); } catch { throw new Error('Das ist keine Sicherung von All in Alps.'); }
    return H.check(j?.app === 'all-in-alps' && j.data);
  };
  H.check = (d) => {
    if (!d || typeof d !== 'object') throw new Error('Das ist keine Sicherung von All in Alps.');
    const arr = (x) => (Array.isArray(x) ? x : []);
    return { ...Object.fromEntries(KEYS.filter((k) => d[k] != null).map((k) => [k, d[k]])), fav: arr(d.fav), own: arr(d.own).filter(okTour), logbook: arr(d.logbook).map(AP.logbook.clean).filter(Boolean), ...(d.userProfile ? { userProfile: okProfile(d.userProfile) } : {}), ...(d.avatar3d && AP.avatar ? { avatar3d: AP.avatar.clean(d.avatar3d), avatarPics: AP.avfoto.clean(d.avatarPics) } : {}) };
  };
  // Dazulegen, nichts überschreiben: Touren von beiden Geräten bleiben
  H.merge = async (d, withSettings) => {
    const favKey = (x) => (typeof x === 'string' ? x : x?.key), join = (a, b, k) => { const have = new Set(a.map(k)); return a.concat(b.filter((x) => k(x) && !have.has(k(x)))); };
    const fav = AP.store.get('fav', []), own = AP.store.get('own', []);
    if (!AP.store.set('own', join(own, d.own, (x) => x.key))) { AP.store.set('own', own); throw new Error('Auf diesem Gerät ist zu wenig Speicher frei.'); }
    AP.store.set('fav', join(fav, d.fav, favKey));
    for (const k of ['plan', 'trkDone']) if (d[k] && !AP.store.get(k, null)) AP.store.set(k, d[k]);
    if (withSettings) for (const k of ['origin', 'season', 'level', 'tempo', 'abo', 'travelMode', 'userProfile', 'avatar3d']) if (d[k] != null) AP.store.set(k, d[k]);
    else if (d.userProfile && !AP.store.get('userProfile', null)) AP.store.set('userProfile', d.userProfile);
    if (d.avatar3d && (withSettings || !AP.avatar?.exists())) { AP.store.set('avatar3d', d.avatar3d); AP.store.set('avatarPics', d.avatarPics || {}); AP.avfoto?.reset(); AP.avatar?.refreshPic(); }
    return AP.logbook.merge(d.logbook);
  };
  H.backup = () => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:6px"><h2 style="margin:0">Sichern und übertragen</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <p class="muted" style="margin:0 0 12px">Deine Touren liegen auf diesem Gerät. Mit einer Datei nimmst du sie aufs Handy oder auf den Laptop mit. Auf diesem Gerät: ${sum({ ...pack(), logbook: AP.logbook.all() })}.</p>
    <button class="btn primary block" id="bkOut">${AP.ic('dl', 18)} Als Datei speichern</button>
    <button class="btn block" id="bkIn" style="margin-top:8px">${AP.ic('share', 18)} Datei einlesen</button>
    <p class="muted" style="margin:12px 0 0;font-size:12.5px">In der Datei stehen das Logbuch mit Fotos und GPS-Spuren, Merkliste, eigene Routen, Profil, die gewählte Tour, dein Startort und die Einstellungen. Der Kontoschlüssel und Schlüssel für KI und Fotos sind nicht dabei. Gib die Datei nur weiter, wenn du das teilen willst.</p>`, (c, close) => {
    AP.$('#bkOut', c).onclick = async () => {
      try { await AP.logbook.start(); await AP.tour.download(`All-in-Alps-Sicherung-${AP.isoDate(new Date())}`, JSON.stringify({ app: 'all-in-alps', v: 1, version: AP.VERSION, date: AP.isoDate(new Date()), data: { ...pack(), logbook: AP.logbook.all() } }), 'json', 'application/json'); AP.toast('Sicherung gespeichert'); close(); }
      catch (e) { AP.toast('Speichern ging nicht: ' + (e.message || 'unbekannter Fehler')); }
    };
    AP.$('#bkIn', c).onclick = () => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json'; inp.style.display = 'none';
      document.body.appendChild(inp);
      inp.onchange = async () => {
        const f = inp.files?.[0]; inp.remove();
        if (!f) return;
        try { if (f.size > 150 * 1048576) throw new Error('Die Datei ist zu gross.'); H.confirm(H.read(await f.text())); }
        catch (e) { AP.toast(e.message || 'Datei nicht lesbar', 5000); }
      };
      inp.click();
    };
  });
  H.confirm = (d) => AP.modal(`<h2>Sicherung einlesen</h2>
    <p class="sub">Darin sind ${sum(d)}. Sie kommen zu deinen Touren dazu, es geht nichts verloren.</p>
    <label class="switch-row"><input type="checkbox" id="bkSet" checked><span><b>Auch Startort und Einstellungen übernehmen</b><small>ersetzt die auf diesem Gerät</small></span></label>
    <div class="row" style="gap:8px;margin-top:14px"><button class="btn ghost grow" data-close>Abbrechen</button><button class="btn primary grow" id="bkGo">Einlesen</button></div>`, (c, close) => {
    AP.$('#bkGo', c).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await H.merge(d, AP.$('#bkSet', c).checked); } catch (x) { b.disabled = false; return AP.toast(x.message, 5000); }
      close(); AP.toast('Eingelesen'); setTimeout(() => location.reload(), 700);
    };
  });
})();
