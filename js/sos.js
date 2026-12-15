/* Notruf: immer mit einem Tipp erreichbar, auch ohne GPS */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.sos = {});

  // Letzten bekannten Standort laufend merken (höchstens alle 20 Sekunden schreiben)
  let lastSave = 0;
  AP.on('me', (me) => {
    if (!me?.ll || Date.now() - lastSave < 20000) return;
    lastSave = Date.now();
    AP.store.set('lastPos', { ll: me.ll, acc: me.acc, alt: me.alt, t: me.t || Date.now() });
  });

  // SMS-Link: iOS braucht «sms:&body=», Android «sms:?body=»
  const smsHref = (body) => (/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document ? 'sms:&body=' : 'sms:?body=') + encodeURIComponent(body);
  const fmtLV = (n) => AP.fmtNum(Math.round(n));
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} Min.` : m < 1440 ? `vor ${Math.round(m / 60)} Std.` : `am ${new Date(t).toLocaleDateString('de-CH')}`; };

  // pos: { ll, acc, alt, src: 'gps' | 'old' | 'ctr', t }
  function text(pos, ele) {
    const [lon, lat] = pos.ll, [E, N] = AP.toLV95(lon, lat);
    const src = pos.src === 'gps' ? `GPS ±${Math.round(pos.acc || 0)} m` : pos.src === 'old' ? `letzter bekannter Standort ${ago(pos.t)}, KEIN aktuelles GPS` : 'Kartenmitte, KEIN GPS-Signal';
    const warn = pos.src === 'gps' ? '' : pos.src === 'old' ? `ACHTUNG: nicht gemessen, letzter bekannter Standort ${ago(pos.t)}. ` : 'ACHTUNG: KEIN GPS, Punkt von Hand auf der Karte gewählt. ';
    return `NOTFALL. ${warn}Standort: ${lat.toFixed(5)}, ${lon.toFixed(5)} (WGS84). LV95: ${fmtLV(E)} / ${fmtLV(N)}.${Number.isFinite(ele) ? ` Höhe ca. ${fmtLV(ele)} m.` : ''} Quelle: ${src}. Karte: https://map.geo.admin.ch/?swisssearch=${lat.toFixed(5)},${lon.toFixed(5)}`;
  }
  function show(c, pos, ele) {
    const box = AP.$('#sosPos', c); if (!box) return;
    const [lon, lat] = pos.ll, [E, N] = AP.toLV95(lon, lat);
    const acc = Math.round(pos.acc || 0);
    const label = pos.src === 'gps' ? (acc > 100 ? `<span class="sos-src old">${AP.ic('alert', 14)} GPS ungenau · ±${AP.fmtNum(acc)} m. Wenn möglich kurz ins Freie gehen und warten.</span>` : `<span class="sos-src gps">${AP.ic('gps', 14)} GPS aktiv · ±${acc} m</span>`)
      : pos.src === 'old' ? `<span class="sos-src old">${AP.ic('alert', 14)} NICHT gemessen: letzter bekannter Standort (${ago(pos.t)}). Kein aktives GPS-Signal!</span>`
        : `<span class="sos-src ctr">${AP.ic('alert', 14)} NICHT dein gemessener Standort: Mitte der Karte. Nur verwenden, wenn du die Karte genau auf deinen Ort geschoben hast.</span>`;
    box.innerHTML = `${label}
      <div class="sos-pos" style="margin-top:8px">
        <div class="muted">WGS84</div><div class="coords num">${lat.toFixed(5)}, ${lon.toFixed(5)}</div>
        <div class="muted" style="margin-top:6px">LV95 (Schweizer Koordinaten)</div><div class="num"><b>${fmtLV(E)} / ${fmtLV(N)}</b></div>
        <div class="muted" style="margin-top:6px">Höhe</div><div class="num"><b>${Number.isFinite(ele) ? 'ca. ' + fmtLV(ele) + ' m ü. M.' : 'unbekannt'}</b></div>
      </div>
      <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">
        <button class="btn sm grow" id="sosCopy">${AP.ic('check', 16)} Koordinaten kopieren</button>
        <a class="btn sm primary grow" id="sosSms" href="${smsHref(text(pos, ele))}">${AP.ic('send', 16)} Notfall-SMS vorbereiten</a>
      </div>
      <p class="muted" style="margin:8px 0 0;font-size:13px"><b>Wichtig: Rega 1414 und 112 empfangen keine regulären SMS!</b> SMS an eine Kontaktperson oder Hütte senden, damit diese 1414 anruft.</p>
      ${pos.src !== 'gps' ? `<button class="btn sm block" id="sosRetry" style="margin-top:8px">${AP.ic('gps', 16)} GPS nochmals suchen</button>` : ''}
      ${navigator.share ? `<button class="btn sm ghost block" id="sosShare" style="margin-top:8px">${AP.ic('share', 16)} Standort teilen</button>` : ''}`;
    AP.$('#sosCopy', c).onclick = async () => { const t = text(pos, ele); try { await navigator.clipboard.writeText(t); AP.toast('Koordinaten kopiert'); } catch { AP.toast(t, 9000); } };
    const rt = AP.$('#sosRetry', c); if (rt) rt.onclick = () => S.open();
    const sh = AP.$('#sosShare', c); if (sh) sh.onclick = async () => { try { await navigator.share({ text: text(pos, ele) }); } catch {} };
  }

  S.open = () => {
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Notruf</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <p class="muted" style="margin:0 0 8px;font-size:14px">Antippen ruft sofort an.</p>
      <a class="sos-big" href="tel:1414">${AP.ic('sos', 30)}<div><b>1414</b><small>Rega · Rettung in den Bergen (Unfall, verletzt, blockiert)</small></div></a>
      <a class="sos-big" href="tel:112">${AP.ic('sos', 30)}<div><b>112</b><small>Europäischer Notruf, geht auch über fremde Handynetze. Ganz ohne Empfang geht kein Anruf.</small></div></a>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <a class="chip" href="tel:144">144 Sanität</a><a class="chip" href="tel:117">117 Polizei</a><a class="chip" href="tel:118">118 Feuerwehr</a><a class="chip" href="tel:145">145 Vergiftung</a>
      </div>
      <p class="muted" style="margin:8px 0 0;font-size:13px">Im Wallis alarmiert 144 die Bergrettung (Air Zermatt, Air-Glaciers). Mit ausländischer SIM-Karte: Rega <a href="tel:+41333333333">+41 333 333 333</a>.</p>
      <div class="label">Standort für die Rettung</div>
      <div class="card" id="sosPos" aria-live="polite"><span class="muted">GPS wird gesucht …</span></div>
      <details class="card" style="margin-top:10px"><summary><b>Was sage ich am Telefon?</b></summary>
        <ol class="muted" style="padding-left:18px;line-height:1.7;margin:8px 0 0"><li>Wer ruft an, Rückrufnummer</li><li>Was ist passiert, wie viele Verletzte</li><li>Wo genau (Koordinaten oben vorlesen)</li><li>Wetter und Sicht vor Ort</li><li>Hindernisse für den Helikopter (Kabel, Seilbahnen)</li></ol></details>`, (c) => {
      let have = 'none';
      // Höhe: swisstopo-Gelände am Punkt (m ü. M.); GPS-Höhe nur als Ersatz (ungenauer, bezieht sich aufs Ellipsoid)
      const gpsAlt = (pos) => (Number.isFinite(pos.alt) && pos.alt ? pos.alt : null);
      const height = (pos) => AP.place?.height ? Promise.race([AP.place.height(pos.ll).catch(() => null), new Promise((r) => setTimeout(() => r(null), 4000))]) : Promise.resolve(null);
      const put = (pos) => { show(c, pos, gpsAlt(pos)); height(pos).then((h) => { if (AP.$('#sosPos', c) && have === pos.src) show(c, pos, Number.isFinite(h) ? h : gpsAlt(pos)); }); };
      const fallback = () => {
        if (have === 'gps') return;
        const me = AP.map.me, last = AP.store.get('lastPos', null);
        if (me?.ll && Date.now() - (me.t || 0) < 120000) { have = 'gps'; return put({ ...me, src: 'gps' }); }
        const old = me?.ll ? { ...me } : last?.ll ? last : null;
        if (old) { have = 'old'; return put({ ...old, src: 'old' }); }
        const ctr = AP.map.gl?.getZoom?.() >= 13 ? AP.map.gl.getCenter() : null;
        if (ctr) { have = 'ctr'; return put({ ll: [ctr.lng, ctr.lat], src: 'ctr' }); }
        const box = AP.$('#sosPos', c); if (box) box.innerHTML = '<span class="muted">Kein Standort bekannt (GPS aus oder nicht erlaubt). Beschreibe den Ort am Telefon so genau wie möglich: Gipfel, Hütte, Weg, Seen in der Nähe.</span><button class="btn sm block" id="sosRetry2" style="margin-top:8px">GPS nochmals suchen</button>'; const r2 = AP.$('#sosRetry2', c); if (r2) r2.onclick = () => S.open();
      };
      // sofort etwas zeigen: frischer Standort der Karte, sonst nach 5 Sekunden ohne GPS den Ersatz
      if (AP.map.me?.ll && Date.now() - (AP.map.me.t || 0) < 120000) fallback();
      const t = setTimeout(fallback, 5000);
      if (!navigator.geolocation) { clearTimeout(t); fallback(); return; }
      navigator.geolocation.getCurrentPosition((p) => {
        clearTimeout(t);
        const pos = { ll: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, alt: p.coords.altitude, t: Date.now(), src: 'gps' };
        AP.store.set('lastPos', pos);
        have = 'gps';
        put(pos);
      }, () => { clearTimeout(t); fallback(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
  };
})();
