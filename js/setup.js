/* Einrichtung beim ersten Start, Saison-Umschalter und «App aufs Handy» (QR-Codes, Android-APK) */
(function () {
  'use strict';
  const S = (AP.setup = {}), KEY = 'setup375';
  const isW = () => AP.settings.season === 'winter';
  const calW = () => { const m = new Date().getMonth(); return m >= 10 || m <= 3; };

  // ---------- Saison ----------
  const SCENE = {
    summer: '<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><rect width="160" height="90" fill="#BFE6F7"/><circle cx="128" cy="20" r="11" fill="#FFC83D"/><path d="M0 62 34 26l18 20 22-30 34 40 20-16 32 26v24H0z" fill="#7FB493"/><path d="M0 70c30-18 58-14 84-4s52 6 76-6v30H0z" fill="#3E9B63"/><path d="M0 82c40-14 90-10 160-4v12H0z" fill="#1F7A4D"/><path d="M92 90c-4-10 14-12 6-20" stroke="#F4E3B2" stroke-width="4" fill="none" stroke-linecap="round"/></svg>',
    winter: '<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><rect width="160" height="90" fill="#7FA9E6"/><path d="M0 66 34 24l18 20 24-34 34 42 20-16 30 24v30H0z" fill="#B9CEEE"/><path d="m76 10 14 17-8 3-6-5-7 7-6-4zM34 24l11 12-7 1-5-3-8 5z" fill="#fff"/><path d="M0 70c30-16 58-12 84-4s52 6 76-6v30H0z" fill="#E9F1FC"/><path d="M0 82c40-12 90-8 160-4v12H0z" fill="#fff"/><path d="m24 58 7 14H17zm0 8 9 14H15zM136 52l7 14h-14zm0 8 9 16h-18z" fill="#2A5B8F"/><g fill="#fff"><circle cx="18" cy="16" r="1.8"/><circle cx="52" cy="12" r="1.5"/><circle cx="112" cy="22" r="1.9"/><circle cx="142" cy="14" r="1.6"/><circle cx="100" cy="8" r="1.4"/></g></svg>'
  };
  const TXT = { summer: ['Sommer', 'Wandern, Gipfel, Seen', 'sun'], winter: ['Winter', 'Schneeschuh und Ski', 'snow'] };
  // Zwei Bilder zum Antippen: das gewählte ist farbig und hat ein Häkchen
  S.cards = (id, cls = '') => `<div class="sea-cards ${cls}" id="${id}" role="group" aria-label="Saison">${['summer', 'winter'].map((k) => { const on = (k === 'winter') === isW(); return `<button type="button" data-s="${k}" class="sea-card ${k} ${on ? 'on' : ''}" aria-pressed="${on}">${SCENE[k]}<span class="sea-t"><b>${AP.ic(TXT[k][2], 16)}${TXT[k][0]}</b><small>${TXT[k][1]}</small></span><i class="sea-ok">${AP.ic('check', 13)}</i></button>`; }).join('')}</div>`;
  S.season = (v) => {
    if ((v === 'winter') === isW()) return;
    AP.haptic(8);
    if (AP.discover.setSeason) AP.discover.setSeason(v); else AP.settings.season = v;
  };
  // Marke in der Suchleiste: man sieht auf jeder Seite, ob Sommer oder Winter gilt
  const badge = () => {
    const b = document.getElementById('sbSeason'); if (!b) return;
    const [l, , ic] = TXT[isW() ? 'winter' : 'summer'];
    b.innerHTML = AP.ic(ic, 17) + `<span>${l}</span>`;
    b.setAttribute('aria-label', `Saison: ${l}. Antippen zum Wechseln`); b.title = `Saison: ${l}`;
  };
  S.pick = () => AP.modal(`
    <div class="row" style="justify-content:space-between;margin-bottom:6px"><h2 style="margin:0">Sommer oder Winter?</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
    <p class="muted" style="margin:0 0 12px">Die Saison bestimmt, welche Touren, Wege und Warnungen du siehst.</p>
    ${S.cards('seaPick')}
    ${isW() !== calW() ? `<p class="sea-note">${AP.ic('info', 15)}<span>${calW() ? 'Jetzt ist Winter. Sommerwege sind oben oft verschneit und nicht gesichert.' : 'Jetzt ist Sommer. Winterwege sind nicht präpariert und Skilifte meist zu.'}</span></p>` : ''}`, (c, close) => {
    AP.$$('#seaPick [data-s]', c).forEach((b) => (b.onclick = () => { const v = b.dataset.s; close(); setTimeout(() => S.apply(v), 30); }));
  });
  // Umschalten und die offene Seite gleich nachziehen
  S.apply = (v) => {
    if ((v === 'winter') === isW()) return;
    S.season(v);
    const w = AP.app.view, el = AP.$('#view');
    if (w === 'discover') AP.discover.render(el); else if (w === 'mytour') AP.mytour.render(el);
    AP.toast(v === 'winter' ? 'Winter: Winterwandern, Schneeschuh und Ski' : 'Sommer: Wandern, Gipfel und Seen');
  };
  S.reset = (openNow = true) => {
    ['setup375', 'intro38', 'origin', 'season', 'level', 'tempo', 'mode', 'abo', 'rad', 'wxPlace', 'day', 'discFlt'].forEach((k) => {
      try { localStorage.removeItem('ap2_' + k); } catch {}
    });
    if (AP.discover) {
      AP.discover._saved = null;
      AP.discover.placedHome?.();
      AP.discover.resetFilters?.();
    }
    AP.settings.season = AP.settings.season;
    badge();
    if (openNow) {
      AP.map?.showCH?.(400);
      AP.app?.go?.('discover');
      setTimeout(() => S.open(), 120);
    }
  };
  S.init = () => {
    try {
      const q = new URLSearchParams(location.search);
      if (q.has('neu') || q.has('setup') || q.has('reset')) S.reset(false);
    } catch {}
    badge();
    const b = document.getElementById('sbSeason');
    if (b) b.onclick = () => { AP.haptic(6); S.pick(); };
    AP.on('season', badge);
  };

  // ---------- Einrichtung ----------
  const TEMPO = [[1.25, 'Gemütlich'], [1, 'Normal'], [0.8, 'Zügig']];
  const ABO = [['voll', 'Ohne Abo'], ['halb', 'Halbtax'], ['ga', 'GA']];
  const LVL = { 0: 'Ohne Angabe stehen einfache Touren auf gesicherten Wegen zuerst.', 1: 'Einfache Wege, höchstens etwa 4 Stunden', 2: 'Bergwege und ganze Tage sind kein Problem', 3: 'Alpine Wege, lange Tage, Schneeschuh- und Skitouren' };
  const MODE = [['oev', 'ÖV', 'train'], ['auto', 'Auto', 'car'], ['any', 'Beides', 'route']];
  const RAD = [[15, '15 km'], [30, '30 km'], [50, '50 km'], [100, '100 km'], [999, 'Ganze CH']];
  // Was gerade eingestellt ist, in einer Zeile
  S.brief = () => { const f = (l, v) => l.find((x) => String(x[0]) === String(v))?.[1]; return [f(AP.dayplan.LEVEL, AP.dayplan.lvl()) || 'Können offen', { oev: 'mit ÖV', auto: 'mit Auto' }[AP.discover.mode?.()] || 'ÖV oder Auto', f(ABO, AP.cost.abo()), 'Tempo ' + (f(TEMPO, AP.settings.tempo) || 'Normal').toLowerCase()].filter(Boolean).join(', '); };
  S.needed = () => !AP.store.get(KEY);
  /* Zwei Fragen beim ersten Start: Wo startest du? Wie bist du unterwegs? Danach stehen direkt die Touren da.
     only = 'me': nur die zweite Seite, aus den Einstellungen */
  S.open = (only) => {
    if (document.querySelector('.intro')) return;
    const solo = only === 'me';
    let i = solo ? 1 : 0, more = solo, noGps = false;
    const ov = document.createElement('div');
    ov.className = 'intro setup';
    const D = AP.discover, home = () => AP.home();
    const seg = (id, list, val) => `<div class="su-seg" id="${id}" role="group">${list.map(([v, l, ic]) => `<button type="button" data-v="${v}" class="${String(val) === String(v) ? 'on' : ''}" aria-pressed="${String(val) === String(v)}">${ic ? AP.ic(ic, 18) : ''}<span>${l}</span></button>`).join('')}</div>`;
    const bindSeg = (id, fn) => AP.$$(`#${id} button`, ov).forEach((b) => (b.onclick = () => { AP.haptic(5); fn(b.dataset.v); draw(); }));
    const steps = [
      { hi: 'Willkommen bei All in Alps', t: 'Wo startest du?', x: 'Dann findet die App Touren in deiner Nähe und rechnet Anreise und Preis aus.', html: () => `
          ${home() ? `<div class="su-home">${AP.ic('home', 18)}<b>${AP.esc(home().name)}</b><button type="button" id="suClr" aria-label="Startort entfernen">${AP.ic('close', 15)}</button></div>
          <div class="su-lbl">Umkreis</div>${seg('suRad', RAD, D.radius?.())}`
            : `<div class="su-in">${AP.ic('search', 17)}<input id="suQ" type="search" placeholder="Ort oder Bahnhof eingeben …" autocomplete="off" aria-label="Startort suchen"></div><div id="suRes" class="su-res"></div>
          ${noGps ? '<p class="su-note" role="status">Dein Standort ist nicht verfügbar. Tippe deinen Ort oben ein.</p>' : `<button type="button" class="btn block su-gps" id="suGps">${AP.ic('gps', 18)} Meinen Standort nehmen</button>`}`}
          <div class="su-lbl">Welche Saison?</div>${S.cards('suSea', 'slim')}`,
        bind: () => {
          AP.$$('#suSea [data-s]', ov).forEach((b) => (b.onclick = () => { S.season(b.dataset.s); draw(); }));
          bindSeg('suRad', (v) => { const km = +v; D.setRadius(km); });
          const clr = AP.$('#suClr', ov); if (clr) clr.onclick = () => { AP.settings.origin = null; D.placedHome(); draw(); AP.$('#suQ', ov)?.focus(); };
          const take = (s) => { AP.settings.origin = s; D.placedHome(); draw(); };
          const gps = AP.$('#suGps', ov); if (gps) gps.onclick = async () => { gps.disabled = true; const ok = await D.originFromGps(); if (!ov.isConnected) return; if (ok) D.placedHome(); noGps = !ok; draw(); if (!ok) AP.$('#suQ', ov)?.focus(); };
          const q = AP.$('#suQ', ov), out = AP.$('#suRes', ov); if (!q) return;
          let tm, n = 0;
          q.oninput = () => {
            clearTimeout(tm);
            tm = setTimeout(async () => {
              const v = q.value.trim(), my = ++n;
              if (v.length < 2) { out.innerHTML = ''; return; }
              const seen = new Set(), l = (await AP.transit.search(v).catch(() => null))?.filter((s) => s.ll && !seen.has(s.name) && seen.add(s.name)).slice(0, 4);
              if (my !== n || !out.isConnected) return;
              out.innerHTML = l?.length ? l.map((s, k) => `<button type="button" class="list-item" data-k="${k}">${AP.ic('train', 17)}<b>${AP.esc(s.name)}</b></button>`).join('') : `<p class="muted su-p">${l ? 'Nichts gefunden.' : 'Die Suche geht gerade nicht. Du kannst den Startort später setzen.'}</p>`;
              AP.$$('[data-k]', out).forEach((b) => (b.onclick = () => take(l[+b.dataset.k])));
            }, 250);
          };
          // Enter nimmt den ersten Vorschlag
          q.onkeydown = (e) => { if (e.key === 'Enter') AP.$('[data-k]', out)?.click(); };
        } },
      { t: solo ? 'Können, Tempo und Anreise' : 'Wie bist du unterwegs?', x: 'So stimmen Vorschläge, Preise und Gehzeiten genau für dich.', html: () => `
          <div class="su-lbl">Dein Können</div>${seg('suLvl', AP.dayplan.LEVEL, AP.dayplan.lvl())}<p class="muted su-p">${LVL[AP.dayplan.lvl()]}</p>
          <div class="su-lbl">Dein Gehtempo <small>für genaue Gehzeiten</small></div>${seg('suTempo', TEMPO, AP.settings.tempo)}
          <div class="su-lbl">Anreise</div>${seg('suMode', MODE, D.mode())}
          ${D.mode() === 'auto' ? '' : `<div class="su-lbl">ÖV-Abo <small>für genaue Preise</small></div>${seg('suAbo', ABO, AP.cost.abo())}`}
          ${solo ? '' : `<p class="su-sos">${AP.ic('sos', 15)}<span>Im Notfall hilft unten rechts der rote Knopf «Notruf» (Rega 1414 / 112).</span></p>`}`,
        bind: () => { bindSeg('suLvl', (v) => { AP.settings.level = +v; }); bindSeg('suTempo', (v) => { AP.settings.tempo = +v; }); bindSeg('suMode', (v) => D.setMode(v)); bindSeg('suAbo', (v) => AP.cost.setAbo(v)); } }
    ];
    const last = steps.length - 1;
    let first = true;
    const draw = () => {
      const s = steps[i], next = solo ? 'Fertig' : i === last ? 'Weiter zur Tourenplanung' : home() ? 'Weiter' : 'Weiter ohne Startort';
      ov.innerHTML = `<div class="intro-card su-card" role="dialog" aria-modal="true" aria-label="${s.t}">
        <div class="su-top">${solo ? '<span></span>' : `<div class="su-steps" aria-label="Schritt ${i + 1} von ${steps.length}">${steps.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}<span>${s.hi || `Schritt ${i + 1} von ${steps.length}`}</span></div>`}<button type="button" class="su-skip" id="suSkip">${solo ? 'Schliessen' : 'Überspringen'}</button></div>
        <h2>${s.t}</h2><p>${s.x}</p><div class="su-body">${s.html()}</div>
        <div class="row su-foot">${i && !solo ? '<button type="button" class="btn ghost" id="suBack">Zurück</button>' : ''}<button type="button" class="btn ${i || home() ? 'primary' : ''} grow" id="suNext">${next}</button></div>
      </div>`;
      if (!first) ov.classList.add('still'); first = false; // nur beim Öffnen hereinfahren, nicht bei jedem Antippen
      s.bind();
      const on = (id, fn) => { const b = AP.$('#' + id, ov); if (b) b.onclick = fn; };
      on('suNext', () => { if (i < last) { i++; draw(); } else done(solo ? undefined : 'go'); });
      on('suBack', () => { i--; draw(); });
      on('suSkip', () => done());
    };
    const prevFocus = document.activeElement;
    const key = (e) => {
      if (e.key === 'Escape') done();
      else if (e.key === 'Tab') {
        const fs = AP.$$('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', ov);
        if (fs.length) {
          if (e.shiftKey && document.activeElement === fs[0]) { e.preventDefault(); fs[fs.length - 1].focus(); }
          else if (!e.shiftKey && document.activeElement === fs[fs.length - 1]) { e.preventDefault(); fs[0].focus(); }
        }
      }
    };
    let closed = false;
    // how: true = über die Zurück-Taste geschlossen, 'go' = direkt zu den Touren
    const done = (how) => {
      if (closed) return; closed = true;
      AP.store.set(KEY, 1); AP.store.set('intro38', 1);
      ov.remove(); document.removeEventListener('keydown', key);
      if (how !== true) AP.layerDone(done);
      prevFocus?.focus?.();
      if (how === 'go') return setTimeout(() => AP.discover.openFilter(), 30);
      const v = AP.app.view, el = AP.$('#view');
      if (v === 'discover') AP.discover.render(el); else if (v === 'mytour') AP.mytour.render(el);
    };
    ov.addEventListener('intro:close', () => done());
    document.addEventListener('keydown', key);
    document.body.appendChild(ov);
    AP.layerPush(done);
    draw();
  };

  // ---------- App aufs Handy ----------
  const DL = 'https://alexbrunnerclaudemax.github.io/Alpenpfad/';
  const isLan = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(location.origin);
  S.APK = isLan ? `${location.origin}/All-in-Alps.apk` : DL + 'All-in-Alps.apk?v=' + AP.VERSION;
  const QR = AP.qrCodes || {}; // js/qr-codes.js, pro Version neu erzeugt
  const qr = (k, l) => { const [n, d] = QR[k].split('|'); return `<svg class="su-qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="${l}"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`; };
  /* Die installierte Android-App erneuert sich nicht von selbst. Sie fragt höchstens alle 6 Stunden nach der neusten Nummer (version.json)
     und sagt es, wenn es etwas Neues gibt. Gesendet wird dabei nichts. */
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
  S.newer = newer; S.update = null;
  S.checkUpdate = async (force) => {
    if (!AP.isApk && !force) return null; const last = AP.store.get('updAt', 0); if (!force && Date.now() - last < 216e5 && !AP.store.get('updV', null)) return null;
    try { const r = await fetch(DL + 'version.json?t=' + Math.floor(Date.now() / 6e5), { cache: 'no-store' }); if (!r.ok) return null; const d = await r.json(); AP.store.set('updAt', Date.now()); if (!/^\d+\.\d+\.\d+$/.test(d?.v || '')) return null; S.update = newer(d.v, AP.VERSION) ? d.v : null; AP.store.set('updV', S.update); return S.update; } catch { return null; }
  };
  S.openUpdate = () => { const v = S.update; if (!v) return; AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Neue Version ${v}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div><p class="su-p">Auf deinem Handy läuft ${AP.VERSION}. Lade die neue Datei und tippe danach auf «Installieren». Deine Merkliste, Routen und Einstellungen bleiben erhalten.</p><a class="btn primary block" target="_blank" rel="noopener" href="${DL}download.html?apk=1&v=${v}">${AP.ic('dl', 18)} Version ${v} laden</a>`); };
  S.phone = () => {
    const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), droid = /Android/i.test(ua);
    const note = '<p class="muted su-p">Android fragt beim ersten Mal, ob dein Browser Apps installieren darf. Das ist normal, weil die App nicht aus dem Play Store kommt. Hast du noch die alte Version 3.63 oder älter drauf? Dann lösche sie zuerst, gespeicherte Touren darin gehen verloren. Ab Android 7.</p>';
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">App aufs Handy</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      ${droid ? `<div class="card"><b>Android-App ${AP.VERSION} (APK)</b><p class="muted su-p">Mit GPS-Aufzeichnung auch bei ausgeschaltetem Bildschirm.</p><a class="btn primary block" href="${S.APK}" download="All-in-Alps-${AP.VERSION}.apk">${AP.ic('dl', 18)} APK ${AP.VERSION} herunterladen</a>${note}</div>` : ''}
      ${ios ? '<div class="card"><b>iPhone und iPad</b><p class="muted su-p">Öffne die App in Safari, tippe unten auf «Teilen» und dann auf «Zum Home-Bildschirm».</p></div>' : ''}
      ${droid || ios ? '' : `<div class="su-qrs"><div class="card"><b>Android-App (APK)</b>${qr('apk', 'QR-Code zum Herunterladen der Android-App')}<small>Scannen, der Download startet von selbst</small></div>
      <div class="card"><b>iPhone und Browser</b>${qr('web', 'QR-Code zur App im Browser')}<small>Scannen, die App öffnet sich sofort</small></div></div>${note}
      <div class="card"><b>Auf diesem Computer</b><p class="muted su-p">In Chrome oder Edge rechts in der Adresszeile auf das Installieren-Symbol klicken.</p></div>`}`);
  };
})();
