/* All in Alps Pro: Abo-Modell, 7-Tage-Test, Berg-KI-Kontingent & Play-Store-Anbindung.
   Grundsatz: Alles, was zur Sicherheit am Berg dient (Offline-Karten & -Routen, SLF-Lawinenbulletin,
   Steile Hänge, Wildruhezonen, Tageswetter, Umkehrzeit & Rega-Notfall-Teilen), bleibt IMMER gratis. */
(function () {
  'use strict';
  const AP = window.AP;
  const P = (AP.pro = {});
  const KEY = 'proState';
  const AI_KEY = 'proAiWeek';
  const FREE_AI_WEEK = 3;
  const TRIAL_MS = 7 * 864e5;
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !window.Capacitor?.isNativePlatform?.();

  // Prüfsumme des Besitzer-Codes (PBKDF2). Der Code selbst steht nirgends in der App
  const OWN = 'f9HOLtVSfOjg0oGig5q5t8nUr4+n3iaA5uaLetHi2d8=';

  P.FREE_AI_WEEK = FREE_AI_WEEK;

  P.FEATURES = {
    offline: { t: 'Offline-Karten und Offline-Touren', s: 'Speichere ganze Gebiete und Touren für unterwegs ohne Empfang' },
    week: { t: '7-Tage- & Wochenend-Planer', s: 'Plane Touren & Schönwetter für die ganze Woche (Gratis: Heute & Morgen)' },
    flyover: { t: '3D-Routenflug & 3D-Berge', s: 'Fliege jede Tour vorab filmreif in 3D über die Schweizer Alpen ab' },
    '3d': { t: '3D-Alpenkarte', s: 'Dreh- und neigbare 3D-Berge & 3D-Gebäude' },
    radar: { t: 'Regenradar 48 h', s: 'Live-Niederschlag und 48-Stunden-Film' },
    clouds: { t: 'Wolken-Prognose', s: 'Stündliche Bewölkung für die ganze Schweiz' },
    fog: { t: 'Nebelmeer-Karte', s: 'Live-Nebelobergrenze – finde die Sonne über dem Nebel' },
    snow: { t: 'Schneehöhen-Fläche', s: 'Gemessene & berechnete Schneedecke in der ganzen Schweiz' },
    ai: { t: 'Berg-KI Pro (Fair-Use)', s: `Bis 150 Touren- & Wetterberatungen/Monat (Gratis: ${FREE_AI_WEEK} Fragen/Woche)` },
    pace: { t: 'Persönliche Gehzeit', s: 'Lernt automatisch dein echtes Tempo aus dem Logbuch' },
    sun: { t: 'Sonne und Schatten auf der Karte', s: 'Berechnet den Schatten der Berge für jede Tageszeit. Auf der Tour-Seite ist er gratis' },
    ar: { t: 'Gipfel-Finder', s: 'Rundblick mit Name, Höhe und Distanz der Gipfel, die man von einem Ort aus sieht. Auf dem Handy auch über dem Kamerabild' },
    story: { t: 'Bilder zum Teilen', s: 'Deine Tour als Bild in 14 Stilen: Karte, Luftbild, Foto, Plakat und mehr' },
    gpx: { t: 'Sportuhr & Strava GPX', s: 'GPX-Export und -Import für Garmin, Apple Watch, Polar, Suunto & Strava' }
  };

  P.PLANS = [
    { id: 'yearly', name: 'Pro Jahr', price: 'CHF 29.90', sub: 'CHF 2.49 / Mt. · 7 Tage gratis testen', tag: 'Empfohlen · −49 %', trial: true },
    { id: 'monthly', name: 'Pro Monat', price: 'CHF 4.90', sub: 'pro Monat · jederzeit kündbar', tag: '' },
    { id: 'lifetime', name: 'Pro Lifetime', price: 'CHF 79.–', sub: 'einmalig · für immer freigeschaltet', tag: 'Einmalig' }
  ];

  const load = () => AP.store.get(KEY, { plan: null, trialEnd: 0, code: '', at: 0, dev: false }) || {};
  const save = (s) => { AP.store.set(KEY, s); AP.emit('pro', P.status()); };

  P.status = () => {
    const s = load();
    const now = Date.now();
    if (s.own === OWN) return { active: true, plan: 'owner', label: 'Pro (Besitzer)', trialDaysLeft: 0, dev: false };
    if (s.dev && LOCAL) return { active: true, plan: 'dev', label: 'Pro (Test-Modus)', trialDaysLeft: 0, dev: true };
    // Nur ein Kauf, den der Play Store bestätigt hat, zählt. Testkäufe und Codes aus 4.5 gelten nicht mehr.
    const paid = s.src === 'store' && (!s.until || s.until > now);
    if (paid && s.plan === 'lifetime') return { active: true, plan: 'lifetime', label: 'Pro Lifetime', trialDaysLeft: 0, dev: false };
    if (paid && (s.plan === 'yearly' || s.plan === 'monthly')) return { active: true, plan: s.plan, label: s.plan === 'yearly' ? 'Pro Jahr' : 'Pro Monat', trialDaysLeft: 0, dev: false };
    if (s.trialEnd && s.trialEnd > now) {
      const days = Math.max(1, Math.ceil((s.trialEnd - now) / 864e5));
      return { active: true, plan: 'trial', label: `Pro Test (${days} ${days === 1 ? 'Tag' : 'Tage'})`, trialDaysLeft: days, dev: false };
    }
    return { active: false, plan: 'free', label: 'Gratis', trialDaysLeft: 0, dev: false };
  };

  P.isPro = () => P.status().active;

  // Berg-KI Gratis-Kontingent (3 Fragen pro Woche)
  const aiLog = () => {
    const cut = Date.now() - 7 * 864e5;
    const arr = (AP.store.get(AI_KEY, []) || []).filter((t) => Number.isFinite(t) && t > cut);
    return arr;
  };
  P.aiLeft = () => (P.isPro() ? Infinity : Math.max(0, FREE_AI_WEEK - aiLog().length));
  P.useAi = () => {
    if (P.isPro()) return true;
    const arr = aiLog();
    if (arr.length >= FREE_AI_WEEK) return false;
    arr.push(Date.now());
    AP.store.set(AI_KEY, arr);
    return true;
  };

  P.has = (feat) => {
    if (P.isPro()) return true;
    if (feat === 'ai') return P.aiLeft() > 0;
    return false;
  };

  P.badge = (feat) => (P.isPro() ? '' : `<span class="pro-tag" data-pro-f="${AP.esc(feat || '')}">PRO</span>`);

  P.require = (feat, fn) => {
    if (P.has(feat)) return fn ? fn() : true;
    P.open(feat, fn);
    return false;
  };

  P.startTrial = () => {
    const s = load();
    if (s.trialUsed && !s.dev) { AP.toast('Der 7-Tage-Test wurde auf diesem Gerät bereits genutzt'); return false; }
    save({ ...s, plan: 'trial', trialEnd: Date.now() + TRIAL_MS, trialUsed: true, at: Date.now() });
    AP.haptic?.(12);
    AP.toast('All in Alps Pro ist 7 Tage gratis aktiv!');
    return true;
  };

  // Play Store: Ohne echte Kauf-Anbindung wird nie etwas freigeschaltet (ausser dem Gratis-Test)
  const shop = () => window.Capacitor?.Plugins?.Purchases || null;
  P.canBuy = () => !!(shop()?.purchasePackage && shop()?.getCustomerInfo);
  // Was der Play Store zurückmeldet, gilt: aktives Abo mit Enddatum, sonst nichts
  const fromStore = (info, planId) => {
    const e = (info?.customerInfo || info)?.entitlements?.active?.pro;
    if (!e) return false;
    save({ ...load(), src: 'store', plan: planId || load().plan || 'monthly', until: e.expirationDate ? Date.parse(e.expirationDate) : 0, at: Date.now() });
    return true;
  };
  P.purchase = async (planId) => {
    const s = load();
    if (P.canBuy()) {
      try {
        const of = await shop().getOfferings(), pk = (of?.current?.availablePackages || []).find((x) => ({ yearly: 'ANNUAL', monthly: 'MONTHLY', lifetime: 'LIFETIME' })[planId] === x.packageType);
        if (!pk) throw new Error('Angebot fehlt');
        if (!fromStore(await shop().purchasePackage({ aPackage: pk }), planId)) throw new Error('nicht bestätigt');
        AP.toast('All in Alps Pro ist aktiv. Danke!');
        return true;
      } catch (e) {
        if (!e?.userCancelled) AP.toast('Der Kauf hat nicht geklappt. Es wurde nichts freigeschaltet.', 4500);
        return false;
      }
    }
    if (planId === 'yearly' && !s.trialUsed) return P.startTrial();
    AP.toast(s.trialUsed && planId === 'yearly' ? 'Der Gratis-Test wurde auf diesem Gerät schon genutzt. Kaufen geht erst mit dem Play Store.' : 'Kaufen geht erst, wenn die App im Play Store ist.', 5000);
    return false;
  };
  if (P.canBuy()) setTimeout(() => shop().getCustomerInfo().then((i) => { if (!fromStore(i) && load().src === 'store') save({ ...load(), src: '', plan: null }); }).catch(() => {}), 2500);

  // Nur auf dem eigenen PC (localhost) zum Ausprobieren
  P.setDev = (on) => {
    if (!LOCAL) return;
    const s = load();
    save({ ...s, dev: !!on, at: Date.now() });
    AP.haptic?.(8);
    AP.toast(on ? 'Admin-Modus: Pro EIN' : 'Admin-Modus: Pro AUS (Free-Ansicht)');
  };

  /* Besitzer-Zugang: fünfmal auf die Versionsnummer tippen und den Code eingeben. Gilt auf diesem Gerät, bis man ihn ausschaltet */
  P.owner = async (code) => {
    const t = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (t.length !== 12 || !window.crypto?.subtle) return false;
    const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(t), 'PBKDF2', false, ['deriveBits']), b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('all-in-alps-besitzer'), iterations: 200000 }, k, 256);
    if (btoa(String.fromCharCode(...new Uint8Array(b))) !== OWN) return false;
    save({ ...load(), own: OWN, at: Date.now() }); return true;
  };
  P.openOwner = (again) => {
    if (load().own === OWN) return P.open(null, again);
    AP.modal(`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px"><h2 style="margin:0">Besitzer-Zugang</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <form id="owForm"><label class="pl-name-lbl" for="owCode">Dein Code</label><input id="owCode" class="pl-name-in" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" aria-describedby="owMsg" />
      <p class="muted" id="owMsg" role="status" style="min-height:20px;margin:8px 0">Schaltet Pro auf diesem Gerät frei.</p><button type="submit" class="btn primary block">Freischalten</button></form>`, (c, close) => {
      AP.$('#owCode', c).focus();
      AP.$('#owForm', c).onsubmit = async (e) => { e.preventDefault(); const ok = await P.owner(AP.$('#owCode', c).value).catch(() => false); if (!ok) { AP.$('#owMsg', c).textContent = 'Der Code stimmt nicht. Schau bitte nochmals nach.'; return; } close(); again?.(); AP.haptic?.(12); AP.toast('Pro ist auf diesem Gerät freigeschaltet'); };
    });
  };

  P.reset = () => {
    save({ ...load(), plan: null, trialEnd: 0, dev: false, own: '' });
    AP.toast('Auf Gratis-Version zurückgesetzt');
  };

  // Paywall / Pro-Übersicht
  P.open = (feat, onUnlock) => {
    const st = P.status();
    const hl = feat && P.FEATURES[feat] ? P.FEATURES[feat] : null;
    if (st.active) {
      AP.modal(`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
          <div class="row" style="gap:8px;align-items:center"><span class="pro-crown">${AP.ic('spark', 18)}</span><h2 style="margin:0">All in Alps Pro</h2></div>
          <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
        </div>
        <div class="card pro-active-card">
          <div class="row" style="justify-content:space-between;align-items:center">
            <div><b>Status: ${AP.esc(st.label)}</b><div class="muted" style="font-size:12.5px;margin-top:2px">Alle Pro-Funktionen sind freigeschaltet.</div></div>
            <span class="tag green">Aktiv</span>
          </div>
        </div>
        <div class="pro-feat-list">${Object.values(P.FEATURES).slice(0, 7).map((f) => `<div class="pro-feat-row">${AP.ic('check', 15)}<span><b>${AP.esc(f.t)}</b><small>${AP.esc(f.s)}</small></span></div>`).join('')}</div>
        <div class="row" style="gap:8px;margin-top:14px">
          ${st.plan === 'trial' || st.plan === 'owner' || st.dev ? `<button type="button" class="btn ghost grow" id="proResetFree">${st.plan === 'owner' ? 'Pro ausschalten' : 'Test beenden'}</button>` : ''}
          <button type="button" class="btn primary grow" data-close>Weiter</button>
        </div>`, (c, close) => {
        const rf = AP.$('#proResetFree', c); if (rf) rf.onclick = () => { P.reset(); close(); };
      });
      return;
    }

    let sel = 'yearly';
    const freeTrust = 'Notruf, Lawinenbulletin, Steile Hänge, Wildruhezonen, Schneegrenze, Rückfahrt und letzte Talfahrt bleiben immer gratis.';
    const listKeys = ['offline', 'week', 'flyover', 'radar', 'fog', 'ai', 'gpx'];
    if (feat && !listKeys.includes(feat) && P.FEATURES[feat]) listKeys.unshift(feat);

    AP.modal(`<div class="pro-modal">
        <div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px">
          <div>
            <span class="pro-pill">${AP.ic('spark', 13)} ALL IN ALPS PRO</span>
            <h2 style="margin:6px 0 2px;font-size:21px">${hl ? AP.esc(hl.t) : 'Das volle Alpen-Erlebnis'}</h2>
            <p class="muted" style="margin:0;font-size:13px">${hl ? AP.esc(hl.s) : '3D-Berge, Profi-Wetterkarten, Berg-KI & Sportuhr-Export.'}</p>
          </div>
          <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
        </div>
        <div class="pro-trust">${AP.ic('shield', 15)}<span><b>Sicherheit bleibt gratis:</b> ${freeTrust}</span></div>
        <div class="pro-feat-list">${listKeys.slice(0, 6).map((k) => {
          const f = P.FEATURES[k];
          return `<div class="pro-feat-row ${k === feat ? 'hl' : ''}">${AP.ic('check', 15)}<span><b>${AP.esc(f.t)}</b><small>${AP.esc(f.s)}</small></span></div>`;
        }).join('')}</div>
        <div class="pro-plans" id="proPlans">${P.PLANS.map((pl) => `
          <button type="button" class="pro-plan ${pl.id === sel ? 'on' : ''}" data-plan="${pl.id}">
            ${pl.tag ? `<em class="pro-ptag">${AP.esc(pl.tag)}</em>` : ''}
            <div class="row" style="justify-content:space-between;align-items:center;width:100%">
              <div style="text-align:left"><b>${AP.esc(pl.name)}</b><small>${AP.esc(pl.sub)}</small></div>
              <strong class="num">${AP.esc(pl.price)}</strong>
            </div>
          </button>`).join('')}</div>
        <button type="button" class="btn primary block pro-cta" id="proBuy">${AP.ic('spark', 17)} 7 Tage gratis testen</button>
        <p class="muted" style="text-align:center;font-size:11.5px;margin:6px 0 0">${P.canBuy() ? 'Bezahlt wird über den Google Play Store.' : 'Der Test ist gratis und endet von allein. Kaufen kannst du Pro erst, wenn die App im Play Store ist.'} <a href="./agb.html" target="_blank" rel="noopener">AGB &amp; Fair-Use</a></p>
      </div>`, (c, close) => {
      const buyBtn = AP.$('#proBuy', c);
      const syncBtn = () => {
        const pl = P.PLANS.find((x) => x.id === sel);
        buyBtn.innerHTML = `${AP.ic('spark', 17)} ${pl?.trial ? '7 Tage gratis testen' : `${pl?.name} wählen (${pl?.price})`}`;
      };
      AP.$$('[data-plan]', c).forEach((b) => (b.onclick = () => {
        AP.haptic?.(5);
        sel = b.dataset.plan;
        AP.$$('[data-plan]', c).forEach((x) => x.classList.toggle('on', x.dataset.plan === sel));
        syncBtn();
      }));
      buyBtn.onclick = async () => {
        const ok = await P.purchase(sel);
        if (ok) { close(); onUnlock?.(); }
      };
      syncBtn();
    });
  };
})();
