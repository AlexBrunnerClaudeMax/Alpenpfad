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

  // 3.59: Notruf-Knopf selbst binden (früh und unabhängig vom App-Start). Tippen öffnet, nochmals tippen schliesst.
  // Klappt das Fenster nicht (z. B. Fehler im App-Start), erscheint ein einfaches Ersatzfenster mit den Nummern.
  function bareSos() {
    if (document.getElementById('sosBare')) return;
    const d = document.createElement('div');
    d.id = 'sosBare';
    d.setAttribute('role', 'dialog');
    d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:20px';
    d.innerHTML = '<div style="background:#fff;color:#111;border-radius:16px;padding:20px;max-width:360px;width:100%;font:16px/1.4 system-ui,sans-serif">'
      + '<b style="font-size:20px">Notruf</b>'
      + '<a href="tel:1414" style="display:block;margin:12px 0;padding:14px;border-radius:12px;background:#DC2626;color:#fff;text-decoration:none;font-weight:800;font-size:22px">1414 Rega</a>'
      + '<a href="tel:112" style="display:block;margin:12px 0;padding:14px;border-radius:12px;background:#DC2626;color:#fff;text-decoration:none;font-weight:800;font-size:22px">112 Notruf</a>'
      + '<a href="tel:144" style="color:#111">144 Sanität</a> · <a href="tel:117" style="color:#111">117 Polizei</a>'
      + '<button type="button" style="display:block;width:100%;margin-top:14px;padding:12px;border:0;border-radius:10px;background:#eee;font-size:16px">Schliessen</button></div>';
    d.querySelector('button').onclick = () => d.remove();
    document.body.appendChild(d);
  }
  S.toggle = () => {
    try { AP.haptic?.(12); } catch {}
    try { document.querySelector('.intro')?.dispatchEvent(new Event('intro:close')); } catch {}
    if (document.getElementById('sosPos')) { try { AP.closeModal?.(); } catch {} return; }
    try { S.open(); if (!document.getElementById('sosPos')) bareSos(); } catch (e) { console.error(e); bareSos(); }
  };
  const bindBtn = () => { const b = document.getElementById('sosBtn'); if (b && !b._sos) { b._sos = true; b.addEventListener('click', S.toggle); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindBtn); else bindBtn();

  // SMS-Link: iOS braucht «sms:&body=», Android «sms:?body=»
  const smsHref = (body) => (/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document ? 'sms:&body=' : 'sms:?body=') + encodeURIComponent(body);
  const fmtLV = (n) => AP.fmtNum(Math.round(n));
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} Min.` : m < 1440 ? `vor ${Math.round(m / 60)} Std.` : `am ${new Date(t).toLocaleDateString('de-CH')}`; };

  /* Nächste Hütte oder Haltestelle aus den Daten in der App, auch ohne Netz: «rund 600 m nordöstlich von Grosse Scheidegg».
     Das versteht am Telefon jeder, die Koordinaten kommen dazu. */
  const DIR = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];
  S.near = (ll) => {
    let b = null;
    const test = (name, x, y) => { if (Math.abs(y - ll[1]) > 0.045) return; const d = AP.dist(ll, [x, y]); if (d < 4000 && (!b || d < b.d)) b = { name, d, x, y }; };
    try { (AP.map?.stopList || []).forEach((a) => test(a[0], a[1], a[2])); (AP.data?.poi?.huts || []).forEach((h) => test(h[0], h[2], h[1])); } catch {}
    if (!b) return '';
    if (b.d < 120) return `bei ${b.name}`;
    const w = (Math.atan2((ll[0] - b.x) * Math.cos((ll[1] * Math.PI) / 180), ll[1] - b.y) * 180) / Math.PI;
    return `rund ${b.d < 950 ? `${Math.round(b.d / 50) * 50} m` : `${(b.d / 1000).toFixed(1)} km`} ${DIR[Math.round(((w + 360) % 360) / 45) % 8]} von ${b.name}`;
  };

  // pos: { ll, acc, alt, src: 'gps' | 'old' | 'ctr', t }
  function text(pos, ele) {
    const [lon, lat] = pos.ll, [E, N] = AP.toLV95(lon, lat);
    const src = pos.src === 'gps' ? `GPS ±${Math.round(pos.acc || 0)} m` : pos.src === 'old' ? `letzter bekannter Standort ${ago(pos.t)}, KEIN aktuelles GPS` : 'Kartenmitte, KEIN GPS-Signal';
    const warn = pos.src === 'gps' ? '' : pos.src === 'old' ? `ACHTUNG: nicht gemessen, letzter bekannter Standort ${ago(pos.t)}. ` : 'ACHTUNG: KEIN GPS, Punkt von Hand auf der Karte gewählt. ';
    const own = AP.mytour?.active && AP.mytour.t?.name ? ` Unterwegs auf «${AP.mytour.t.name}».` : '';
    return AP.i18n.t(`NOTFALL. ${warn}Standort: ${lat.toFixed(5)}, ${lon.toFixed(5)} (WGS84). LV95: ${fmtLV(E)} / ${fmtLV(N)}.${Number.isFinite(ele) ? ` Höhe ca. ${fmtLV(ele)} m.` : ''}${S.near(pos.ll) ? ` Lage: ${S.near(pos.ll)}.` : ''} Quelle: ${src}.${own} Karte: https://map.geo.admin.ch/?swisssearch=${lat.toFixed(5)},${lon.toFixed(5)}`);
  }
  function show(c, pos, ele) {
    const box = AP.$('#sosPos', c); if (!box) return;
    const [lon, lat] = pos.ll, [E, N] = AP.toLV95(lon, lat);
    const acc = Math.round(pos.acc || 0);
    const label = pos.src === 'gps' ? (acc > 100 ? `<span class="sos-src old">${AP.ic('alert', 14)} GPS noch ungenau, auf ${AP.fmtNum(acc)} m. Geh wenn möglich kurz ins Freie und warte.</span>` : `<span class="sos-src gps">${AP.ic('gps', 14)} Mit GPS gemessen, auf ${Math.max(1, acc)} m genau</span>`)
      : pos.src === 'old' ? `<span class="sos-src old">${AP.ic('alert', 14)} NICHT gemessen: letzter bekannter Standort (${ago(pos.t)}). Kein aktives GPS-Signal!</span>`
        : `<span class="sos-src ctr">${AP.ic('alert', 14)} NICHT dein gemessener Standort: Mitte der Karte. Nur verwenden, wenn du die Karte genau auf deinen Ort geschoben hast.</span>`;
    box.innerHTML = `${label}
      <div class="sos-pos" style="margin-top:8px">
        ${S.near(pos.ll) ? `<div class="muted">Lage</div><div class="num"><b>${AP.esc(S.near(pos.ll).replace(/^./, (x) => x.toUpperCase()))}</b></div>` : ''}
        <div class="muted" style="margin-top:6px">Schweizer Koordinaten</div><div class="num"><b>${fmtLV(E)} / ${fmtLV(N)}</b></div>
        <div class="muted" style="margin-top:6px">GPS-Koordinaten (Breite, Länge)</div><div class="num"><b>${lat.toFixed(5)}, ${lon.toFixed(5)}</b></div>
        <div class="muted" style="margin-top:6px">Höhe</div><div class="num"><b>${Number.isFinite(ele) ? 'ca. ' + fmtLV(ele) + ' m ü. M.' : 'unbekannt'}</b>${Number.isFinite(ele) && pos.eleSrc === 'gps' ? ' <span class="muted">(GPS-Höhe, ±30 m)</span>' : ''}</div>
      </div>
      <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">
        <button class="btn sm grow" id="sosCopy">${AP.ic('copy', 16)} Kopieren</button>
        <a class="btn sm primary grow" id="sosSms" href="${smsHref(text(pos, ele))}">SMS vorbereiten</a>
      </div>
      <p class="muted" style="margin:8px 0 0;font-size:13px"><b>1414 und 112 empfangen keine SMS.</b> Schick sie jemandem, der für dich 1414 anruft.</p>
      ${pos.src !== 'gps' ? `<button class="btn sm block" id="sosRetry" style="margin-top:8px">${AP.ic('gps', 16)} GPS nochmals suchen</button>` : ''}
      ${navigator.share ? `<button class="btn sm ghost block" id="sosShare" style="margin-top:8px">${AP.ic('share', 16)} Standort teilen</button>` : ''}`;
    AP.$('#sosCopy', c).onclick = async () => { const t = text(pos, ele); try { await navigator.clipboard.writeText(t); AP.toast('Koordinaten kopiert'); } catch { AP.toast(t, 9000); } };
    const rt = AP.$('#sosRetry', c); if (rt) rt.onclick = () => S.open();
    const sh = AP.$('#sosShare', c); if (sh) sh.onclick = () => AP.shareText({ text: text(pos, ele) }, text(pos, ele));
  }

  S.open = () => {
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><div class="row" style="gap:8px;align-items:center"><h2 style="margin:0">Notruf</h2></div><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <p class="muted" style="margin:0 0 8px;font-size:14px">Antippen ruft sofort an. Dafür brauchst du Handyempfang, aber kein Internet.</p>
      <a class="sos-big" href="tel:1414">${AP.ic('sos', 30)}<div><b>1414</b><small>Rega · Rettung in den Bergen (Unfall, verletzt, blockiert)</small></div></a>
      <a class="sos-big" href="tel:112">${AP.ic('sos', 30)}<div><b>112</b><small>Europäischer Notruf, geht auch über fremde Handynetze. Ganz ohne Empfang geht kein Anruf.</small></div></a>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <a class="chip" href="tel:144">144 Sanität</a><a class="chip" href="tel:117">117 Polizei</a><a class="chip" href="tel:118">118 Feuerwehr</a><a class="chip" href="tel:145">145 Vergiftung</a>
      </div>
      <p class="muted" style="margin:8px 0 0;font-size:13px">Im Wallis alarmiert 144 die Bergrettung (Air Zermatt, Air-Glaciers). Mit ausländischer SIM-Karte: Rega <a class="tap" href="tel:+41333333333" style="display:inline-block;white-space:nowrap">+41 333 333 333</a>.</p>
      <div class="label">Dein Standort, lies ihn am Telefon vor</div>
      <div class="card" id="sosPos" aria-live="polite"><span class="muted">GPS wird gesucht …</span></div>
      <details class="card" style="margin-top:10px"><summary><b>Was sage ich am Telefon?</b></summary>
        <ol class="muted" style="padding-left:18px;line-height:1.7;margin:8px 0 0"><li>Wer ruft an, Rückrufnummer</li><li>Was ist passiert, wie viele Verletzte</li><li>Wo genau (Lage und Koordinaten oben vorlesen)</li><li>Wetter und Sicht vor Ort</li><li>Hindernisse für den Helikopter (Kabel, Seilbahnen)</li></ol></details>`, (c) => {
      let have = 'none';
      // Höhe: swisstopo-Gelände am Punkt (m ü. M.); GPS-Höhe nur als Ersatz (ungenauer, bezieht sich aufs Ellipsoid)
      // GPS-Höhe ist über dem Ellipsoid gemessen, in der Schweiz rund 50 m über der Meereshöhe -> abziehen
      // iPhone und Mac liefern schon Meter über Meer, dort nichts abziehen
      const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
      const gpsAlt = (pos) => (Number.isFinite(pos.alt) && pos.alt ? pos.alt - (apple ? 0 : 50) : null);
      const height = (pos) => AP.place?.height ? Promise.race([AP.place.height(pos.ll).catch(() => null), new Promise((r) => setTimeout(() => r(null), 4000))]) : Promise.resolve(null);
      let shown = null;
      const put = (pos) => {
        shown = pos;
        pos.eleSrc = 'gps'; show(c, pos, gpsAlt(pos));
        if (!AP.map?.stopList) AP.map?.loadStops?.().then(() => { if (AP.$('#sosPos', c) && shown === pos) show(c, pos, pos.eleV ?? gpsAlt(pos)); }).catch(() => {});
        height(pos).then((h) => { if (AP.$('#sosPos', c) && shown === pos) { if (Number.isFinite(h)) { pos.eleSrc = 'dem'; pos.eleV = h; } show(c, pos, Number.isFinite(h) ? h : gpsAlt(pos)); } });
      };
      const fallback = () => {
        if (have === 'gps') return;
        const me = AP.map?.me, last = AP.store.get('lastPos', null);
        if (me?.ll && Date.now() - (me.t || 0) < 120000) { have = 'gps'; return put({ ...me, src: 'gps' }); }
        const old = me?.ll ? { ...me } : last?.ll ? last : null;
        if (old) { have = 'old'; return put({ ...old, src: 'old' }); }
        const ctr = AP.map?.gl?.getZoom?.() >= 13 ? AP.map.visCenter() : null;
        if (ctr) { have = 'ctr'; return put({ ll: ctr, src: 'ctr' }); }
        const box = AP.$('#sosPos', c); if (box) box.innerHTML = '<span class="muted">Kein Standort bekannt (GPS aus oder nicht erlaubt). Beschreibe den Ort am Telefon so genau wie möglich: Gipfel, Hütte, Weg, Seen in der Nähe.</span><button class="btn sm block" id="sosRetry2" style="margin-top:8px">GPS nochmals suchen</button>'; const r2 = AP.$('#sosRetry2', c); if (r2) r2.onclick = () => S.open();
      };
      // sofort etwas zeigen: frischer Standort der Karte, sonst nach 5 Sekunden ohne GPS den Ersatz
      if (AP.map?.me?.ll && Date.now() - (AP.map.me.t || 0) < 120000) fallback();
      const t = setTimeout(fallback, 5000);
      if (!navigator.geolocation) { clearTimeout(t); fallback(); return; }
      // 3.59: GPS weiter suchen, solange der Notruf offen ist (im Gebirge ohne Netz dauert der erste Fix oft 30–90 s)
      // und die Anzeige laufend verbessern, bis ±20 m erreicht sind. Höchstens 5 Minuten.
      let best = null, wid = null;
      const t0 = Date.now();
      const stop = () => { if (wid != null) { try { navigator.geolocation.clearWatch(wid); } catch {} wid = null; } clearInterval(chk); };
      try { S._stop?.(); } catch {}
      S._stop = stop;
      const chk = setInterval(() => { if (!document.getElementById('sosPos') || Date.now() - t0 > 300000) stop(); }, 1500);
      wid = navigator.geolocation.watchPosition((p) => {
        if (!document.getElementById('sosPos')) return stop();
        clearTimeout(t);
        const pos = { ll: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, alt: p.coords.altitude, t: Date.now(), src: 'gps' };
        AP.store.set('lastPos', pos);
        // nur neu zeichnen, wenn genauer (oder der bisherige Wert älter als 30 s ist)
        if (best && have === 'gps' && pos.acc >= best.acc && pos.t - best.t < 30000) return;
        best = pos; have = 'gps';
        put(pos);
        if (pos.acc <= 20) stop();
      }, () => { clearTimeout(t); fallback(); }, { enableHighAccuracy: true, timeout: 90000, maximumAge: 30000 });
    });
  };
})();
