/* Hinweise mit klarer Zustimmung: Eigenverantwortung beim ersten Start, Erklärung vor der Standort-Freigabe.
   Der Notruf bleibt immer frei: Er fragt nie, und der rote Knopf ist auch unter einem Hinweis erreichbar. */
(function () {
  'use strict';
  const AP = window.AP, H = (AP.hinweis = {}), GEO = 'geoOk', DUTY = 'duty1';

  // Fenster über allem, liefert true (zugestimmt) oder false (abgelehnt, geschlossen oder Notruf geöffnet)
  const box = ({ ic, title, body, yes, no, low }) => new Promise((done) => {
    const ov = document.createElement('div'), opener = document.activeElement; let open = true;
    ov.className = 'intro hint' + (low ? ' low' : '');
    ov.innerHTML = `<div class="intro-card hint-card" role="dialog" aria-modal="true" aria-labelledby="hiT"><div class="hint-head"><span class="hint-ic">${AP.ic(ic, 24)}</span><h2 id="hiT" tabindex="-1">${title}</h2></div>
      <div class="hint-body" tabindex="0" role="group" aria-labelledby="hiT">${body}</div><div class="row hint-foot">${no ? `<button type="button" class="btn ghost" id="hiNo">${no}</button>` : ''}<button type="button" class="btn primary grow" id="hiYes">${yes}</button></div></div>`;
    const end = (ok, pop) => { if (!open) return; open = false; document.removeEventListener('keydown', key, true); ov.remove(); if (!pop) AP.layerDone(back); if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true }); done(ok); };
    const back = () => end(false, true);
    const key = (e) => {
      if (low && !AP.$('#modal').classList.contains('hidden')) return; // die AGB sind darüber offen
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } else if (e.key === 'Tab') {
        const f = [...AP.$$('button, a[href], summary, .hint-body', ov), document.getElementById('sosBtn')].filter((x) => x?.getClientRects().length), i = f.indexOf(document.activeElement);
        e.preventDefault(); e.stopPropagation(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    };
    AP.$('#hiYes', ov).onclick = () => end(true); const n = AP.$('#hiNo', ov); if (n) n.onclick = () => end(false);
    AP.$$('[data-legal]', ov).forEach((b) => (b.onclick = () => AP.more.legal(b.dataset.legal)));
    ov.addEventListener('intro:close', () => end(false)); document.addEventListener('keydown', key, true);
    document.body.appendChild(ov); AP.layerPush(back); AP.$('#hiT', ov).focus({ preventScroll: true });
  });
  const li = (a) => `<ul>${a.map((x) => `<li>${x}</li>`).join('')}</ul>`;

  // ---------- Standort ----------
  const has = () => AP.store.get(GEO, null) || {};
  const granted = () => Promise.race([Promise.resolve(navigator.permissions?.query({ name: 'geolocation' })).then((r) => r?.state === 'granted'), new Promise((r) => setTimeout(r, 400, false))]).catch(() => false);
  /* rec = Tour aufnehmen (in der Android-App auch im Hintergrund), sonst nur der Punkt auf der Karte.
     Wer den Standort schon erlaubt hat, wird für die Karte nicht nochmals gefragt. */
  H.geoOk = (rec) => !!(rec ? has().rec : has().map || has().rec);
  let asking = null;
  H.geo = (rec) => asking || (asking = (async () => {
    if (H.geoOk(rec) || (!rec && (await granted()))) return true;
    const ok = await box(rec ? {
      ic: 'locate', title: 'Standort für die Aufnahme', yes: 'Einverstanden', no: 'Nicht jetzt',
      body: `<p>${AP.isApk ? 'All in Alps erfasst deinen Standort, um deine Tour aufzuzeichnen, auch wenn die App geschlossen ist oder nicht benutzt wird.' : 'All in Alps erfasst deinen Standort, um deine Tour aufzuzeichnen, solange die App offen ist.'}</p>` + li([AP.isApk ? 'Die Aufnahme läuft auch bei ausgeschaltetem Bildschirm. Du siehst dann eine Meldung auf dem Handy.' : 'Lass den Bildschirm an, sonst kann die Spur Lücken haben.', 'Sie endet, sobald du sie beendest.', 'Deine Spur bleibt auf diesem Gerät.', 'Für die Karte und das Wetter sehen andere Dienste den Ort, um den es geht.']) + more()
    } : {
      ic: 'locate', title: 'Dein Standort', yes: 'Einverstanden', no: 'Nicht jetzt',
      body: '<p>All in Alps braucht deinen Standort, um dich auf der Karte zu zeigen und Touren, Wege und Wetter in der Nähe zu finden.</p>' + li(['Karte, Route, Fahrplan und Wetter kommen von anderen Diensten. Diese sehen den Ort, um den es geht.', 'Ohne Standort geht es auch: Tippe den Ort ein oder wähl ihn auf der Karte.']) + more()
    });
    if (ok) AP.store.set(GEO, { ...has(), [rec ? 'rec' : 'map']: Date.now() });
    return ok;
  })().finally(() => { asking = null; }));
  // Der Abschnitt «Dein Standort» aus der Datenschutzerklärung, gleich hier zum Aufklappen
  const more = () => { const t = /<h3>4\. [^<]*<\/h3>([^]*?)<h3>/.exec(AP.recht?.privacy?.[1] || '')?.[1]; return t ? `<details class="hint-d legal"><summary>Mehr zum Datenschutz</summary>${t}</details>` : ''; };

  // ---------- Eigenverantwortung, einmal beim Start ----------
  H.dutyNeeded = () => !AP.store.get(DUTY, 0);
  H.duty = async () => {
    if (!H.dutyNeeded()) return true;
    const ok = await box({
      low: true, ic: 'alert', title: 'Du entscheidest selber', yes: 'Verstanden',
      body: '<p>All in Alps hilft dir beim Planen. Die Angaben können falsch, alt oder unvollständig sein.</p>' + li(['Beurteile Weg, Wetter und dein Können selber. Im Zweifel kehrst du um.', 'Lies im Winter immer das Lawinenbulletin des SLF.', 'Beachte Sperrungen und Schilder vor Ort.', 'Im Notfall: Rega 1414 oder 112. Der rote Knopf ist immer da.']) +
        '<p class="hint-s">Mit «Verstanden» nimmst du die AGB an.</p><div class="row hint-ls"><button type="button" class="linkbtn hint-l" data-legal="agb">AGB lesen</button><button type="button" class="linkbtn hint-l" data-legal="privacy">Datenschutz lesen</button></div>'
    });
    if (ok) AP.store.set(DUTY, Date.now());
    return ok;
  };
})();
