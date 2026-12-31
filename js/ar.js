/* Phase 5: AR-Gipfel-Finder (Kamera & Kompass)
   - Zeigt live alle sichtbaren Schweizer Gipfel (Name, Höhe, Distanz) über dem Kamerabild
   - Nutzt Rückkamera (getUserMedia) + Kompass/Gyroskop (inkl. iOS-Freigabe)
   - Funktioniert auch ohne Kamera/Kompass (z. B. am Laptop oder drinnen) per Ziehen über das 360°-Alpenpanorama */
(function () {
  'use strict';
  const AP = window.AP;
  const AR = (AP.ar = { on: false });
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const DIRS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];

  let overlay = null, stream = null, raf = 0;
  let heading = 180, smoothH = 180, pitchDeg = 0;
  let hasCompass = false, dragging = false, dragX = 0, dragH = 180;
  let myPos = null, peaks = [], visiblePeaks = [];

  const normDeg = (d) => ((d % 360) + 360) % 360;
  const angDiff = (a, b) => { let d = ((a - b + 540) % 360) - 180; return d; };

  function bearing(lat1, lon1, lat2, lon2) {
    const f1 = lat1 * RAD, f2 = lat2 * RAD, dl = (lon2 - lon1) * RAD;
    const y = Math.sin(dl) * Math.cos(f2);
    const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    return normDeg(Math.atan2(y, x) * DEG);
  }

  async function loadPeaks() {
    if (peaks.length) return peaks;
    try {
      const r = await fetch('./data/peaks.json');
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d)) peaks = d;
      }
    } catch {}
    // Fallback / Ergänzung über bereits geladene Summits
    if (!peaks.length && AP.summits?.peaks?.length) peaks = AP.summits.peaks;
    return peaks;
  }

  function computeVisible() {
    if (!myPos || !peaks.length) { visiblePeaks = []; return; }
    const [lon, lat, ele] = myPos;
    const myEle = Number.isFinite(ele) ? ele : 900;
    const list = [];
    for (const p of peaks) {
      const pLat = p.lat ?? p[1], pLon = p.lon ?? p[2], pEle = p.ele ?? p[3] ?? 2000;
      const pName = p.name ?? p[0], pCanton = p.canton ?? p[4] ?? '';
      if (!Number.isFinite(pLat) || !Number.isFinite(pLon)) continue;
      const distM = AP.dist([lon, lat], [pLon, pLat]);
      if (distM < 250 || distM > 85000) continue;
      const brg = bearing(lat, lon, pLat, pLon);
      // Erdkrümmung leicht berücksichtigen (~0.078 m pro km^2)
      const curveDrop = 0.000000078 * distM * distM;
      const elevAngle = Math.atan2((pEle - myEle) - curveDrop, distM) * DEG;
      list.push({
        id: p.id || pName,
        name: pName,
        canton: pCanton,
        lat: pLat,
        lon: pLon,
        ele: Math.round(pEle),
        distKm: distM / 1000,
        brg,
        elevAngle
      });
    }
    // Prominente & nahe Gipfel bevorzugen
    list.sort((a, b) => (b.ele - b.distKm * 28) - (a.ele - a.distKm * 28));
    visiblePeaks = list.slice(0, 75);
  }

  function onOrient(e) {
    let h = null;
    if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) {
      h = e.webkitCompassHeading;
    } else if (typeof e.alpha === 'number' && !isNaN(e.alpha)) {
      h = normDeg(360 - e.alpha);
    }
    if (h != null) {
      hasCompass = true;
      heading = h;
      if (typeof e.beta === 'number' && !isNaN(e.beta)) {
        pitchDeg = Math.max(-35, Math.min(45, e.beta - 90));
      }
    }
  }

  function renderFrame() {
    if (!AR.on || !overlay) return;
    // Sanfte Glättung für ruckelfreie 60 fps
    const diff = angDiff(heading, smoothH);
    smoothH = normDeg(smoothH + diff * (dragging ? 0.55 : 0.18));

    const degEl = AP.$('#arDeg', overlay);
    const dirEl = AP.$('#arDir', overlay);
    if (degEl) degEl.textContent = `${Math.round(smoothH)}°`;
    if (dirEl) dirEl.textContent = DIRS[Math.round(smoothH / 45) % 8];

    // Kompass-Band
    const strip = AP.$('#arStrip', overlay);
    if (strip) {
      const fov = 62;
      let sHtml = '';
      for (let d = 0; d < 360; d += 15) {
        const delta = angDiff(d, smoothH);
        if (Math.abs(delta) > fov * 0.65) continue;
        const x = 50 + (delta / fov) * 100;
        const major = d % 45 === 0;
        const lbl = major ? DIRS[(d / 45) % 8] : `${d}°`;
        sHtml += `<span class="ar-tick ${major ? 'maj' : ''}" style="left:${x.toFixed(1)}%">${lbl}</span>`;
      }
      strip.innerHTML = sHtml;
    }

    // Gipfel-Marker projizieren
    const stage = AP.$('#arStage', overlay);
    if (stage) {
      const fovH = 60, fovV = 46;
      const placed = [];
      let html = '';
      for (const p of visiblePeaks) {
        const dx = angDiff(p.brg, smoothH);
        if (Math.abs(dx) > fovH * 0.55) continue;
        const xPct = 50 + (dx / fovH) * 100;
        const dy = p.elevAngle - pitchDeg;
        const yPct = Math.max(16, Math.min(76, 52 - (dy / fovV) * 100));
        // Einfache Überlappungsvermeidung
        let adjY = yPct;
        for (const prev of placed) {
          if (Math.abs(prev.x - xPct) < 15 && Math.abs(prev.y - adjY) < 9) {
            adjY = Math.max(15, prev.y - 9.5);
          }
        }
        placed.push({ x: xPct, y: adjY });
        if (placed.length > 14) break;
        html += `<button type="button" class="ar-peak" data-arp="${AP.esc(p.id)}" style="left:${xPct.toFixed(1)}%;top:${adjY.toFixed(1)}%">
          <b>${AP.esc(p.name)}</b>
          <small>${AP.fmtNum(p.ele)} m · ${p.distKm < 10 ? p.distKm.toFixed(1) : Math.round(p.distKm)} km</small>
          <i></i>
        </button>`;
      }
      stage.innerHTML = html || `<div class="ar-empty">Drehe dich Richtung Alpen oder wische seitwärts, um Gipfel zu entdecken.</div>`;
    }
    raf = requestAnimationFrame(renderFrame);
  }

  async function startCamera(video) {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  AR.close = () => {
    AR.on = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    window.removeEventListener('deviceorientationabsolute', onOrient, true);
    window.removeEventListener('deviceorientation', onOrient, true);
    if (stream) {
      stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      stream = null;
    }
    if (overlay) { overlay.remove(); overlay = null; }
  };

  AR.open = async () => {
    if (AR.on) return;
    if (AP.pro && !AP.pro.isPro()) {
      AP.pro.open('ar', () => AR.open());
      return;
    }
    AR.on = true;
    hasCompass = false;

    // iOS 13+ Kompass-Erlaubnis (muss im Klick-Handler angefragt werden)
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        await DeviceOrientationEvent.requestPermission().catch(() => {});
      }
    } catch {}

    await loadPeaks();
    const me = AP.map?.me;
    const ctr = AP.map?.visCenter?.() || [8.23, 46.8];
    myPos = me?.ll ? [me.ll[0], me.ll[1], me.ele ?? 850] : [ctr[0], ctr[1], 850];
    computeVisible();

    // Start-Blickrichtung auf den nächsten grossen Gipfel ausrichten (so sieht man sofort Gipfel!)
    if (visiblePeaks.length) {
      heading = smoothH = visiblePeaks[0].brg;
    }

    overlay = document.createElement('div');
    overlay.id = 'arOverlay';
    overlay.className = 'ar-ov';
    overlay.innerHTML = `
      <video id="arVideo" class="ar-vid" playsinline muted autoplay></video>
      <div class="ar-sky" id="arSky"></div>
      <div class="ar-horizon"></div>
      <div class="ar-top">
        <div class="ar-head">
          <div class="row" style="gap:8px;align-items:center">
            ${AP.ic('peak', 18)}
            <div><b>Gipfel-Finder AR</b><small id="arLoc">${me?.ll ? 'GPS aktiv' : 'Kartenmitte'} · ${visiblePeaks.length} Gipfel im Blickfeld</small></div>
          </div>
          <button type="button" class="icon-btn" id="arClose" aria-label="Gipfel-Finder schliessen" style="background:rgba(255,255,255,.16);color:#fff">${AP.ic('close', 18)}</button>
        </div>
        <div class="ar-compass">
          <div class="ar-strip" id="arStrip"></div>
          <div class="ar-center-pill"><b id="arDir">S</b> <span id="arDeg">180°</span></div>
        </div>
      </div>
      <div class="ar-stage" id="arStage"></div>
      <div class="ar-foot">
        <span id="arHint">Handy Richtung Horizont halten oder seitwärts wischen</span>
        <button type="button" class="btn sm" id="arGps" style="background:rgba(255,255,255,.16);color:#fff;border:1px solid rgba(255,255,255,.24)">${AP.ic('locate', 14)} Mein GPS</button>
      </div>`;
    document.body.appendChild(overlay);

    const vid = AP.$('#arVideo', overlay);
    const sky = AP.$('#arSky', overlay);
    const camOk = await startCamera(vid);
    if (camOk && sky) sky.style.display = 'none';
    else if (AP.$('#arHint', overlay)) AP.$('#arHint', overlay).textContent = 'Panorama-Modus (ohne Kamera) · Seitwärts wischen zum Drehen';

    window.addEventListener('deviceorientationabsolute', onOrient, true);
    window.addEventListener('deviceorientation', onOrient, true);

    // Seitwärts ziehen (Laptop & manueller Ausgleich)
    const onDown = (x) => { dragging = true; dragX = x; dragH = heading; };
    const onMove = (x) => { if (!dragging) return; heading = normDeg(dragH - (x - dragX) * 0.28); };
    const onUp = () => { dragging = false; };
    overlay.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) onDown(e.clientX); });
    overlay.addEventListener('pointermove', (e) => onMove(e.clientX));
    overlay.addEventListener('pointerup', onUp);
    overlay.addEventListener('pointercancel', onUp);

    // Antippen eines Gipfel-Labels -> Karte fliegt hin
    AP.$('#arStage', overlay).onclick = (e) => {
      const btn = e.target.closest('[data-arp]');
      if (!btn) return;
      const pk = visiblePeaks.find((x) => x.id === btn.dataset.arp);
      if (!pk) return;
      AR.close();
      AP.map.gl?.flyTo({ center: [pk.lon, pk.lat], zoom: 13.2, pitch: 58, duration: 1100 });
      AP.toast(`${pk.name} (${AP.fmtNum(pk.ele)} m · ${pk.distKm.toFixed(1)} km)`, 3500);
    };

    AP.$('#arGps', overlay).onclick = async () => {
      const m = await AP.map.locate?.(false);
      if (m?.ll) {
        myPos = [m.ll[0], m.ll[1], m.ele ?? 850];
        computeVisible();
        const loc = AP.$('#arLoc', overlay);
        if (loc) loc.textContent = `GPS aktiv · ${visiblePeaks.length} Gipfel im Blickfeld`;
        AP.toast('Standort aktualisiert!');
      }
    };
    AP.$('#arClose', overlay).onclick = () => AR.close();

    raf = requestAnimationFrame(renderFrame);
  };
})();
