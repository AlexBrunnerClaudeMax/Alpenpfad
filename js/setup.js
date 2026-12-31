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
  const WEB = 'https://alpenpfad-schweiz.netlify.app/', DL = 'https://alexbrunnerclaudemax.github.io/Alpenpfad/';
  const isLan = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(location.origin);
  S.APK = isLan ? `${location.origin}/All-in-Alps.apk` : DL + 'All-in-Alps.apk';
  const QR = { web: '37|M4 4h7v1h-7zM19 4h1v1h-1zM22 4h2v1h-2zM26 4h7v1h-7zM4 5h1v1h-1zM10 5h1v1h-1zM16 5h1v1h-1zM19 5h4v1h-4zM24 5h1v1h-1zM26 5h1v1h-1zM32 5h1v1h-1zM4 6h1v1h-1zM6 6h3v1h-3zM10 6h1v1h-1zM13 6h4v1h-4zM20 6h2v1h-2zM23 6h2v1h-2zM26 6h1v1h-1zM28 6h3v1h-3zM32 6h1v1h-1zM4 7h1v1h-1zM6 7h3v1h-3zM10 7h1v1h-1zM19 7h2v1h-2zM22 7h3v1h-3zM26 7h1v1h-1zM28 7h3v1h-3zM32 7h1v1h-1zM4 8h1v1h-1zM6 8h3v1h-3zM10 8h1v1h-1zM15 8h2v1h-2zM18 8h5v1h-5zM26 8h1v1h-1zM28 8h3v1h-3zM32 8h1v1h-1zM4 9h1v1h-1zM10 9h1v1h-1zM12 9h1v1h-1zM14 9h1v1h-1zM16 9h1v1h-1zM19 9h2v1h-2zM23 9h2v1h-2zM26 9h1v1h-1zM32 9h1v1h-1zM4 10h7v1h-7zM12 10h1v1h-1zM14 10h1v1h-1zM16 10h1v1h-1zM18 10h1v1h-1zM20 10h1v1h-1zM22 10h1v1h-1zM24 10h1v1h-1zM26 10h7v1h-7zM14 11h2v1h-2zM18 11h5v1h-5zM4 12h1v1h-1zM7 12h1v1h-1zM9 12h2v1h-2zM12 12h4v1h-4zM20 12h1v1h-1zM23 12h1v1h-1zM25 12h1v1h-1zM27 12h1v1h-1zM4 13h1v1h-1zM8 13h2v1h-2zM11 13h1v1h-1zM13 13h1v1h-1zM15 13h2v1h-2zM20 13h1v1h-1zM22 13h1v1h-1zM24 13h3v1h-3zM29 13h1v1h-1zM32 13h1v1h-1zM7 14h1v1h-1zM10 14h1v1h-1zM21 14h3v1h-3zM25 14h7v1h-7zM6 15h1v1h-1zM8 15h2v1h-2zM15 15h1v1h-1zM18 15h1v1h-1zM20 15h1v1h-1zM24 15h4v1h-4zM30 15h2v1h-2zM6 16h2v1h-2zM10 16h5v1h-5zM19 16h4v1h-4zM24 16h3v1h-3zM29 16h1v1h-1zM31 16h2v1h-2zM4 17h2v1h-2zM7 17h1v1h-1zM9 17h1v1h-1zM11 17h1v1h-1zM16 17h1v1h-1zM20 17h1v1h-1zM23 17h2v1h-2zM8 18h1v1h-1zM10 18h2v1h-2zM13 18h3v1h-3zM24 18h1v1h-1zM26 18h7v1h-7zM6 19h1v1h-1zM12 19h8v1h-8zM21 19h1v1h-1zM25 19h1v1h-1zM27 19h1v1h-1zM29 19h1v1h-1zM31 19h1v1h-1zM4 20h1v1h-1zM7 20h2v1h-2zM10 20h3v1h-3zM15 20h1v1h-1zM17 20h5v1h-5zM23 20h1v1h-1zM25 20h1v1h-1zM27 20h1v1h-1zM31 20h1v1h-1zM6 21h4v1h-4zM11 21h1v1h-1zM20 21h2v1h-2zM25 21h3v1h-3zM29 21h1v1h-1zM32 21h1v1h-1zM4 22h1v1h-1zM6 22h1v1h-1zM8 22h7v1h-7zM16 22h2v1h-2zM20 22h2v1h-2zM25 22h2v1h-2zM28 22h1v1h-1zM31 22h2v1h-2zM7 23h1v1h-1zM9 23h1v1h-1zM13 23h1v1h-1zM15 23h1v1h-1zM17 23h1v1h-1zM21 23h1v1h-1zM24 23h2v1h-2zM28 23h1v1h-1zM31 23h2v1h-2zM4 24h1v1h-1zM6 24h2v1h-2zM9 24h4v1h-4zM14 24h1v1h-1zM18 24h1v1h-1zM20 24h1v1h-1zM23 24h6v1h-6zM30 24h1v1h-1zM12 25h2v1h-2zM17 25h1v1h-1zM20 25h2v1h-2zM23 25h2v1h-2zM28 25h1v1h-1zM30 25h3v1h-3zM4 26h7v1h-7zM13 26h2v1h-2zM16 26h3v1h-3zM20 26h1v1h-1zM24 26h1v1h-1zM26 26h1v1h-1zM28 26h1v1h-1zM31 26h1v1h-1zM4 27h1v1h-1zM10 27h1v1h-1zM12 27h2v1h-2zM17 27h1v1h-1zM19 27h1v1h-1zM22 27h3v1h-3zM28 27h5v1h-5zM4 28h1v1h-1zM6 28h3v1h-3zM10 28h1v1h-1zM13 28h2v1h-2zM16 28h1v1h-1zM18 28h4v1h-4zM24 28h5v1h-5zM31 28h2v1h-2zM4 29h1v1h-1zM6 29h3v1h-3zM10 29h1v1h-1zM12 29h1v1h-1zM17 29h2v1h-2zM21 29h2v1h-2zM26 29h6v1h-6zM4 30h1v1h-1zM6 30h3v1h-3zM10 30h1v1h-1zM13 30h1v1h-1zM16 30h2v1h-2zM20 30h2v1h-2zM23 30h1v1h-1zM28 30h3v1h-3zM32 30h1v1h-1zM4 31h1v1h-1zM10 31h1v1h-1zM17 31h5v1h-5zM23 31h3v1h-3zM31 31h1v1h-1zM4 32h7v1h-7zM12 32h2v1h-2zM15 32h1v1h-1zM19 32h1v1h-1zM21 32h1v1h-1zM24 32h2v1h-2zM28 32h2v1h-2zM31 32h1v1h-1z', apk: '45|M4 4h7v1h-7zM12 4h2v1h-2zM16 4h1v1h-1zM18 4h1v1h-1zM21 4h1v1h-1zM23 4h3v1h-3zM28 4h1v1h-1zM30 4h1v1h-1zM34 4h7v1h-7zM4 5h1v1h-1zM10 5h1v1h-1zM12 5h1v1h-1zM15 5h1v1h-1zM17 5h1v1h-1zM20 5h1v1h-1zM23 5h1v1h-1zM26 5h1v1h-1zM34 5h1v1h-1zM40 5h1v1h-1zM4 6h1v1h-1zM6 6h3v1h-3zM10 6h1v1h-1zM12 6h4v1h-4zM17 6h1v1h-1zM20 6h1v1h-1zM23 6h1v1h-1zM25 6h1v1h-1zM29 6h1v1h-1zM34 6h1v1h-1zM36 6h3v1h-3zM40 6h1v1h-1zM4 7h1v1h-1zM6 7h3v1h-3zM10 7h1v1h-1zM15 7h1v1h-1zM17 7h1v1h-1zM21 7h1v1h-1zM25 7h1v1h-1zM27 7h3v1h-3zM31 7h2v1h-2zM34 7h1v1h-1zM36 7h3v1h-3zM40 7h1v1h-1zM4 8h1v1h-1zM6 8h3v1h-3zM10 8h1v1h-1zM12 8h1v1h-1zM14 8h1v1h-1zM16 8h1v1h-1zM20 8h1v1h-1zM22 8h2v1h-2zM25 8h1v1h-1zM29 8h2v1h-2zM32 8h1v1h-1zM34 8h1v1h-1zM36 8h3v1h-3zM40 8h1v1h-1zM4 9h1v1h-1zM10 9h1v1h-1zM15 9h1v1h-1zM18 9h3v1h-3zM26 9h3v1h-3zM34 9h1v1h-1zM40 9h1v1h-1zM4 10h7v1h-7zM12 10h1v1h-1zM14 10h1v1h-1zM16 10h1v1h-1zM18 10h1v1h-1zM20 10h1v1h-1zM22 10h1v1h-1zM24 10h1v1h-1zM26 10h1v1h-1zM28 10h1v1h-1zM30 10h1v1h-1zM32 10h1v1h-1zM34 10h7v1h-7zM13 11h1v1h-1zM16 11h1v1h-1zM18 11h1v1h-1zM21 11h4v1h-4zM26 11h1v1h-1zM29 11h2v1h-2zM32 11h1v1h-1zM4 12h1v1h-1zM7 12h7v1h-7zM18 12h2v1h-2zM25 12h2v1h-2zM30 12h4v1h-4zM36 12h1v1h-1zM38 12h3v1h-3zM5 13h1v1h-1zM7 13h1v1h-1zM9 13h1v1h-1zM12 13h1v1h-1zM16 13h3v1h-3zM20 13h1v1h-1zM22 13h1v1h-1zM25 13h5v1h-5zM31 13h3v1h-3zM35 13h2v1h-2zM38 13h2v1h-2zM4 14h7v1h-7zM12 14h2v1h-2zM15 14h1v1h-1zM17 14h1v1h-1zM19 14h2v1h-2zM22 14h6v1h-6zM29 14h1v1h-1zM31 14h1v1h-1zM33 14h3v1h-3zM37 14h1v1h-1zM40 14h1v1h-1zM9 15h1v1h-1zM11 15h1v1h-1zM15 15h3v1h-3zM20 15h5v1h-5zM28 15h1v1h-1zM34 15h7v1h-7zM6 16h3v1h-3zM10 16h3v1h-3zM14 16h1v1h-1zM18 16h2v1h-2zM22 16h1v1h-1zM24 16h1v1h-1zM28 16h1v1h-1zM31 16h1v1h-1zM34 16h2v1h-2zM37 16h1v1h-1zM40 16h1v1h-1zM12 17h1v1h-1zM14 17h3v1h-3zM19 17h2v1h-2zM22 17h1v1h-1zM25 17h1v1h-1zM27 17h1v1h-1zM29 17h4v1h-4zM36 17h2v1h-2zM39 17h1v1h-1zM4 18h1v1h-1zM6 18h2v1h-2zM10 18h1v1h-1zM13 18h3v1h-3zM17 18h4v1h-4zM22 18h2v1h-2zM29 18h6v1h-6zM36 18h5v1h-5zM4 19h3v1h-3zM11 19h3v1h-3zM15 19h1v1h-1zM25 19h2v1h-2zM30 19h4v1h-4zM35 19h1v1h-1zM37 19h2v1h-2zM4 20h1v1h-1zM8 20h3v1h-3zM12 20h1v1h-1zM14 20h3v1h-3zM18 20h1v1h-1zM21 20h2v1h-2zM25 20h5v1h-5zM31 20h1v1h-1zM34 20h1v1h-1zM38 20h1v1h-1zM4 21h3v1h-3zM15 21h2v1h-2zM26 21h1v1h-1zM31 21h1v1h-1zM33 21h1v1h-1zM35 21h1v1h-1zM37 21h2v1h-2zM4 22h2v1h-2zM7 22h1v1h-1zM10 22h2v1h-2zM13 22h1v1h-1zM20 22h1v1h-1zM23 22h1v1h-1zM25 22h5v1h-5zM31 22h1v1h-1zM35 22h3v1h-3zM40 22h1v1h-1zM4 23h1v1h-1zM8 23h2v1h-2zM12 23h3v1h-3zM16 23h1v1h-1zM19 23h2v1h-2zM22 23h3v1h-3zM26 23h1v1h-1zM28 23h2v1h-2zM34 23h1v1h-1zM36 23h2v1h-2zM40 23h1v1h-1zM4 24h3v1h-3zM10 24h6v1h-6zM18 24h1v1h-1zM20 24h2v1h-2zM23 24h2v1h-2zM30 24h2v1h-2zM33 24h5v1h-5zM4 25h3v1h-3zM9 25h1v1h-1zM14 25h1v1h-1zM18 25h2v1h-2zM21 25h3v1h-3zM27 25h1v1h-1zM29 25h1v1h-1zM31 25h1v1h-1zM36 25h1v1h-1zM38 25h1v1h-1zM5 26h3v1h-3zM10 26h1v1h-1zM12 26h1v1h-1zM15 26h1v1h-1zM18 26h3v1h-3zM25 26h1v1h-1zM27 26h1v1h-1zM31 26h1v1h-1zM35 26h1v1h-1zM37 26h1v1h-1zM40 26h1v1h-1zM4 27h3v1h-3zM8 27h1v1h-1zM11 27h3v1h-3zM15 27h2v1h-2zM20 27h1v1h-1zM22 27h1v1h-1zM27 27h2v1h-2zM30 27h4v1h-4zM35 27h4v1h-4zM40 27h1v1h-1zM6 28h1v1h-1zM9 28h4v1h-4zM18 28h2v1h-2zM21 28h1v1h-1zM24 28h4v1h-4zM31 28h2v1h-2zM34 28h2v1h-2zM40 28h1v1h-1zM4 29h1v1h-1zM6 29h1v1h-1zM8 29h1v1h-1zM11 29h2v1h-2zM14 29h1v1h-1zM16 29h2v1h-2zM21 29h3v1h-3zM25 29h3v1h-3zM29 29h4v1h-4zM36 29h1v1h-1zM4 30h2v1h-2zM7 30h1v1h-1zM10 30h3v1h-3zM14 30h1v1h-1zM18 30h2v1h-2zM22 30h1v1h-1zM25 30h2v1h-2zM31 30h1v1h-1zM33 30h2v1h-2zM36 30h1v1h-1zM38 30h3v1h-3zM4 31h1v1h-1zM9 31h1v1h-1zM12 31h2v1h-2zM20 31h1v1h-1zM23 31h1v1h-1zM26 31h1v1h-1zM28 31h1v1h-1zM30 31h2v1h-2zM33 31h3v1h-3zM37 31h2v1h-2zM40 31h1v1h-1zM4 32h1v1h-1zM7 32h4v1h-4zM12 32h3v1h-3zM17 32h1v1h-1zM19 32h1v1h-1zM23 32h2v1h-2zM27 32h3v1h-3zM32 32h7v1h-7zM40 32h1v1h-1zM12 33h6v1h-6zM21 33h6v1h-6zM29 33h1v1h-1zM32 33h1v1h-1zM36 33h1v1h-1zM38 33h2v1h-2zM4 34h7v1h-7zM12 34h1v1h-1zM14 34h2v1h-2zM19 34h1v1h-1zM21 34h3v1h-3zM27 34h3v1h-3zM32 34h1v1h-1zM34 34h1v1h-1zM36 34h1v1h-1zM40 34h1v1h-1zM4 35h1v1h-1zM10 35h1v1h-1zM12 35h2v1h-2zM15 35h2v1h-2zM18 35h3v1h-3zM25 35h1v1h-1zM29 35h4v1h-4zM36 35h1v1h-1zM40 35h1v1h-1zM4 36h1v1h-1zM6 36h3v1h-3zM10 36h1v1h-1zM12 36h4v1h-4zM18 36h1v1h-1zM20 36h1v1h-1zM22 36h4v1h-4zM27 36h2v1h-2zM31 36h6v1h-6zM40 36h1v1h-1zM4 37h1v1h-1zM6 37h3v1h-3zM10 37h1v1h-1zM12 37h1v1h-1zM14 37h1v1h-1zM18 37h1v1h-1zM21 37h1v1h-1zM24 37h4v1h-4zM32 37h3v1h-3zM37 37h2v1h-2zM40 37h1v1h-1zM4 38h1v1h-1zM6 38h3v1h-3zM10 38h1v1h-1zM15 38h4v1h-4zM26 38h2v1h-2zM29 38h4v1h-4zM36 38h2v1h-2zM40 38h1v1h-1zM4 39h1v1h-1zM10 39h1v1h-1zM18 39h2v1h-2zM21 39h1v1h-1zM26 39h1v1h-1zM30 39h1v1h-1zM36 39h1v1h-1zM38 39h3v1h-3zM4 40h7v1h-7zM12 40h1v1h-1zM14 40h1v1h-1zM16 40h1v1h-1zM20 40h1v1h-1zM22 40h3v1h-3zM28 40h1v1h-1zM32 40h4v1h-4zM37 40h1v1h-1zM40 40h1v1h-1z' };
  const qr = (k, l) => { const [n, d] = QR[k].split('|'); return `<svg class="su-qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="${l}"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`; };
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
