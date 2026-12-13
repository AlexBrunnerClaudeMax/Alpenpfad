/* Notruf: immer mit einem Tipp erreichbar */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.sos = {});
  S.open = () => {
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Notruf</h2><button data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <a class="sos-big" href="tel:1414">${AP.ic('sos', 30)}<div><b>1414</b><small>Rega · Rettung in den Bergen</small></div></a>
      <a class="sos-big" href="tel:112">${AP.ic('sos', 30)}<div><b>112</b><small>Europäischer Notruf, auch ohne eigenes Netz</small></div></a>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <a class="chip" href="tel:144">144 Sanität</a><a class="chip" href="tel:117">117 Polizei</a><a class="chip" href="tel:118">118 Feuerwehr</a><a class="chip" href="tel:145">145 Vergiftung</a>
      </div>
      <div class="label">Mein Standort</div>
      <div class="card" id="sosPos"><span class="muted">GPS wird gesucht…</span></div>
      <details class="card" style="margin-top:10px"><summary><b>Was sage ich am Telefon?</b></summary>
        <ol class="muted" style="padding-left:18px;line-height:1.7;margin:8px 0 0"><li>Wer ruft an, Rückrufnummer</li><li>Was ist passiert, wie viele Verletzte</li><li>Wo genau (Koordinaten oben vorlesen)</li><li>Wetter und Sicht vor Ort</li><li>Hindernisse für den Helikopter (Kabel, Seilbahnen)</li></ol></details>`, (c) => {
      const box = AP.$('#sosPos', c);
      if (!navigator.geolocation) { box.innerHTML = '<span class="muted">GPS nicht verfügbar.</span>'; return; }
      navigator.geolocation.getCurrentPosition((p) => {
        const lon = p.coords.longitude, lat = p.coords.latitude;
        const [E, N] = AP.toLV95(lon, lat);
        const txt = `Mein Standort: ${lat.toFixed(5)}, ${lon.toFixed(5)} (LV95 ${E} / ${N}), Genauigkeit ±${Math.round(p.coords.accuracy)} m. https://map.geo.admin.ch/?swisssearch=${lat.toFixed(5)},${lon.toFixed(5)}`;
        box.innerHTML = `<div class="coords">${lat.toFixed(5)}, ${lon.toFixed(5)}</div><div class="muted">LV95: ${AP.fmtNum(E)} / ${AP.fmtNum(N)} · ±${Math.round(p.coords.accuracy)} m${p.coords.altitude ? ` · ${AP.fmtNum(p.coords.altitude)} m` : ''}</div>
          <div class="row" style="gap:8px;margin-top:10px"><button class="btn sm primary grow" id="sosShare">${AP.ic('share', 16)} Standort senden</button><button class="btn sm grow" id="sosCopy">Kopieren</button></div>`;
        AP.$('#sosShare', c).onclick = async () => {
          if (navigator.share) { try { await navigator.share({ text: txt }); } catch {} }
          else location.href = 'sms:?&body=' + encodeURIComponent(txt);
        };
        AP.$('#sosCopy', c).onclick = async () => { try { await navigator.clipboard.writeText(txt); AP.toast('Kopiert'); } catch { AP.toast(txt, 6000); } };
      }, () => { box.innerHTML = '<span class="muted">Kein GPS. Beschreibe den Ort am Telefon so genau wie möglich.</span>'; }, { enableHighAccuracy: true, timeout: 20000 });
    });
  };
})();
