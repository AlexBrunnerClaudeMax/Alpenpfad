/* All in Alps Pro: Abo-Modell, 7-Tage-Test, Tester-Codes, Berg-KI-Kontingent & Play-Store/RevenueCat-Anbindung.
   Grundsatz: Alles, was zur Sicherheit am Berg dient (Offline-Karten & -Routen, SLF-Lawinenbulletin,
   Steile Hänge, Wildruhezonen, Tageswetter, Umkehrzeit & Rega-Notfall-Teilen), bleibt IMMER gratis. */
(function () {
  'use strict';
  const AP = window.AP;
  const P = (AP.pro = {});
  const KEY = 'proState';
  const AI_KEY = 'proAiWeek';
  const FREE_AI_WEEK = 3;
  const FREE_COL_MAX = 3;
  const TRIAL_MS = 7 * 864e5;
  const PROMO_CODES = new Set(['ALPEN-TEST', 'ALLINALPS', 'BERGFREUND', 'SCHWEIZ2026', 'PRO-TEST']);

  P.FREE_AI_WEEK = FREE_AI_WEEK;
  P.FREE_COL_MAX = FREE_COL_MAX;

  P.FEATURES = {
    offline: { t: 'Offline-Karten & Offline-Touren', s: 'Speichere ganze Gebiete & Touren für unterwegs ohne Empfang (Funkloch)' },
    week: { t: '7-Tage- & Wochenend-Planer', s: 'Plane Touren & Schönwetter für die ganze Woche (Gratis: Heute & Morgen)' },
    oevplan: { t: 'Komfort-ÖV-Tagesplan & Preise', s: 'Automatischer Tür-zu-Tür-Zeitplan mit Rückfahrts-Alarm & GA/Halbtax-Rechner' },
    flyover: { t: '3D-Routenflug & 3D-Berge', s: 'Fliege jede Tour vorab filmreif in 3D über die Schweizer Alpen ab' },
    '3d': { t: '3D-Alpenkarte', s: 'Dreh- und neigbare 3D-Berge & 3D-Gebäude' },
    radar: { t: 'Regenradar 48 h', s: 'Live-Niederschlag und 48-Stunden-Film' },
    clouds: { t: 'Wolken-Prognose', s: 'Stündliche Bewölkung für die ganze Schweiz' },
    fog: { t: 'Nebelmeer-Karte', s: 'Live-Nebelobergrenze – finde die Sonne über dem Nebel' },
    snow: { t: 'Schneehöhen-Fläche', s: 'Gemessene & berechnete Schneedecke in der ganzen Schweiz' },
    slope: { t: 'Steile Hänge (> 30°)', s: 'Hangneigungskarte von swisstopo für Winter- und Skitouren' },
    wrz: { t: 'Wildruhezonen', s: 'Offizielle Schutz- und Wildruhezonen (BAFU & Kantone)' },
    snowline: { t: 'Live-Schneegrenze auf Sommerwegen', s: 'Zeigt durchgezogen vs. gestrichelt, wo Sommerwege schneefrei sind' },
    ai: { t: 'Berg-KI unbegrenzt', s: `Unbegrenzte Touren- & Wetterberatung (Gratis: ${FREE_AI_WEEK} Fragen/Woche)` },
    story: { t: '9:16 Story-Bild', s: 'Teile deine aufgezeichnete Tour mit Route, Stats & Foto' },
    gpx: { t: 'Sportuhr & Strava GPX', s: 'GPX-Export und -Import für Garmin, Apple Watch, Polar, Suunto & Strava' },
    collection: { t: 'Unbegrenzte Sammlung', s: `Unbegrenzt viele Touren & Fotos im Logbuch (Gratis: bis ${FREE_COL_MAX})` }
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
    if (s.dev) return { active: true, plan: 'dev', label: 'Pro (Test-Modus)', trialDaysLeft: 0, dev: true };
    if (s.plan === 'lifetime') return { active: true, plan: 'lifetime', label: 'Pro Lifetime', trialDaysLeft: 0, dev: false };
    if (s.plan === 'promo') return { active: true, plan: 'promo', label: `Pro Tester (${s.code || 'Code'})`, trialDaysLeft: 0, dev: false };
    if (s.plan === 'yearly' || s.plan === 'monthly') return { active: true, plan: s.plan, label: s.plan === 'yearly' ? 'Pro Jahr' : 'Pro Monat', trialDaysLeft: 0, dev: false };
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

  P.redeem = (raw) => {
    const code = String(raw || '').trim().toUpperCase();
    if (!code) return false;
    if (!PROMO_CODES.has(code)) return false;
    const s = load();
    save({ ...s, plan: 'promo', code, at: Date.now() });
    AP.haptic?.(12);
    AP.toast(`Tester-Code ${code} eingelöst – Pro ist aktiv!`);
    return true;
  };

  // Play-Store / RevenueCat Schnittstelle (in Phase 1 lokaler Test-Kauf ohne Abbuchung)
  P.purchase = async (planId) => {
    const rc = window.Capacitor?.Plugins?.Purchases || window.Purchases;
    if (rc?.purchasePackage) {
      // Sobald Google Play Billing / RevenueCat verbunden ist, läuft der echte Kauf hier durch
      try {
        await rc.purchasePackage({ identifier: planId });
        const s = load();
        save({ ...s, plan: planId, at: Date.now() });
        AP.toast('All in Alps Pro aktiviert – danke!');
        return true;
      } catch (e) {
        if (!e?.userCancelled) AP.toast('Kauf konnte nicht abgeschlossen werden');
        return false;
      }
    }
    const s = load();
    if (planId === 'yearly' && !s.trialUsed) {
      save({ ...s, plan: 'trial', trialEnd: Date.now() + TRIAL_MS, trialUsed: true, at: Date.now() });
      AP.toast('7-Tage-Test aktiviert (Test-Modus, keine Abbuchung)');
      return true;
    }
    save({ ...s, plan: planId, at: Date.now() });
    AP.haptic?.(12);
    AP.toast('Pro aktiviert (Test-Modus – noch keine echte Abbuchung)');
    return true;
  };

  P.setDev = (on) => {
    const s = load();
    save({ ...s, dev: !!on, at: Date.now() });
    AP.haptic?.(8);
    AP.toast(on ? 'Admin-Modus: Pro EIN' : 'Admin-Modus: Pro AUS (Free-Ansicht)');
  };

  P.reset = () => {
    save({ plan: null, trialEnd: 0, code: '', at: 0, dev: false, trialUsed: false });
    AP.store.set(AI_KEY, []);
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
          <button type="button" class="btn ghost grow" id="proResetFree">Auf Gratis wechseln (Test)</button>
          <button type="button" class="btn primary grow" data-close>Weiter</button>
        </div>`, (c, close) => {
        AP.$('#proResetFree', c).onclick = () => { P.reset(); close(); };
      });
      return;
    }

    let sel = 'yearly';
    const freeTrust = 'SLF-Lawinenbulletin, Tageswetter & Rega-Notfall-Teilen (1414) bleiben immer gratis.';
    const listKeys = ['offline', 'week', 'oevplan', 'flyover', 'radar', 'slope', 'ai'];
    if (feat && !listKeys.includes(feat) && P.FEATURES[feat]) listKeys.unshift(feat);

    AP.modal(`<div class="pro-modal">
        <div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px">
          <div>
            <span class="pro-pill">${AP.ic('spark', 13)} ALL IN ALPS PRO</span>
            <h2 style="margin:6px 0 2px;font-size:21px">${hl ? AP.esc(hl.t) : 'Das volle Alpen-Erlebnis'}</h2>
            <p class="muted" style="margin:0;font-size:13px">${hl ? AP.esc(hl.s) : '3D-Berge, Profi-Wetterkarten, Live-Schneegrenze, Berg-KI & Sportuhr-Export.'}</p>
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
        <p class="muted" style="text-align:center;font-size:11.5px;margin:6px 0 0">Vor dem Play-Store-Start im Test-Modus – es wird nichts abgebucht.</p>
        <details class="pro-code-fold">
          <summary>Tester- oder Promo-Code einlösen</summary>
          <div class="row" style="gap:6px;margin-top:8px">
            <input type="text" id="proCodeIn" class="pl-name-in grow" placeholder="z. B. ALPEN-TEST" autocomplete="off" />
            <button type="button" class="btn sm primary" id="proCodeGo">Einlösen</button>
          </div>
        </details>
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
      AP.$('#proCodeGo', c).onclick = () => {
        const val = AP.$('#proCodeIn', c).value;
        if (P.redeem(val)) { close(); onUnlock?.(); }
        else AP.toast('Code nicht erkannt – versuch z. B. ALPEN-TEST');
      };
      syncBtn();
    });
  };
})();
