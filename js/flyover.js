/* 3D-Flug entlang einer gelaufenen oder geplanten Tour, mit Höhenprofil.
   Das Profil zeigt nur gemessene Höhen. Fehlen sie, gibt es kein Profil und keine Meterangabe. */
(function () {
  'use strict';
  const AP = window.AP;
  const F = (AP.flyover = { active: false });

  let hud = null, raf = 0, paused = false, speed = 1;
  let progress = 0, lastTs = 0, curBrg = null;
  let pts = [], cumKm = [], totalKm = 0, eles = [], minE = 0, maxE = 1000, meta = {}, before = null;

  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpAngle = (a, b, t) => {
    let d = ((b - a + 540) % 360) - 180;
    return (a + d * t + 360) % 360;
  };

  F.heights = (v) => {
    const miss = v.filter((x) => x == null).length; if (!v.length || miss > v.length / 4) return [];
    const o = v.slice(); let k = o.findIndex((x) => x != null);
    for (let i = 0; i < k; i++) o[i] = o[k];
    for (let i = k + 1; i < o.length; i++) if (o[i] == null) { let j = i; while (j < o.length && o[j] == null) j++; const a = o[i - 1], b = j < o.length ? o[j] : a; for (let q = i; q < j; q++) o[q] = a + ((b - a) * (q - i + 1)) / (j - i + 1); i = j; }
    return o;
  };
  function buildProfileSvg() {
    if (!eles.length) return '';
    const w = 320, h = 54, pad = 4;
    const span = Math.max(40, maxE - minE);
    const coords = eles.map((e, i) => {
      const x = (i / Math.max(1, eles.length - 1)) * w;
      const y = h - pad - ((e - minE) / span) * (h - pad * 2);
      return [x, y];
    });
    const line = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const area = `${line} L${w},${h} L0,${h} Z`;
    return `<svg class="fly-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="flyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#E11D48" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#E11D48" stop-opacity="0.03"/>
        </linearGradient>
      </defs>
      <path d="${area}" fill="url(#flyGrad)"/>
      <path d="${line}" fill="none" stroke="#E11D48" stroke-width="2.2" stroke-linecap="round"/>
      <line id="flyCursorLine" x1="0" y1="0" x2="0" y2="${h}" stroke="#0F172A" stroke-width="1.2" stroke-dasharray="3,2" opacity="0.45"/>
      <circle id="flyDot" cx="0" cy="${coords[0][1].toFixed(1)}" r="4.5" fill="#E11D48" stroke="#FFFFFF" stroke-width="2"/>
    </svg>`;
  }

  function sampleAt(u) {
    const pos = Math.max(0, Math.min(1, u)) * (pts.length - 1);
    const idx = Math.min(pts.length - 2, Math.floor(pos));
    const f = pos - idx;
    const a = pts[idx], b = pts[idx + 1];
    const lng = lerp(a[0], b[0], f);
    const lat = lerp(a[1], b[1], f);
    const ele = eles.length ? lerp(eles[idx], eles[idx + 1], f) : null;
    const km = lerp(cumKm[idx] ?? 0, cumKm[idx + 1] ?? totalKm, f);
    const look = pts[Math.min(pts.length - 1, idx + 3)];
    const targetBrg = (Math.atan2((look[0] - lng) * Math.cos((lat * Math.PI) / 180), look[1] - lat) * 180) / Math.PI;
    return { lng, lat, ele, km, targetBrg };
  }

  function updateCameraAndHud(u) {
    const map = AP.map?.gl;
    if (!map || !pts.length) return;
    const s = sampleAt(u);
    curBrg = curBrg == null ? s.targetBrg : lerpAngle(curBrg, s.targetBrg, 0.12);
    map.jumpTo({
      center: [s.lng, s.lat],
      zoom: 13.6,
      pitch: 64,
      bearing: curBrg,
      padding: AP.map.padding()
    });
    if (hud) {
      const kmEl = AP.$('#flyKm', hud), eleEl = AP.$('#flyEle', hud), rng = AP.$('#flyRng', hud);
      if (kmEl) kmEl.textContent = `${s.km.toFixed(1)} / ${totalKm.toFixed(1)} km`;
      if (eleEl) eleEl.textContent = s.ele == null ? 'Höhe nicht aufgezeichnet' : `${AP.fmtNum(Math.round(s.ele))} m`;
      if (rng && !rng._dragging) rng.value = String(Math.round(u * 1000));
      const dot = AP.$('#flyDot', hud), ln = AP.$('#flyCursorLine', hud);
      if (dot && ln && s.ele != null) {
        const x = u * 320;
        const span = Math.max(40, maxE - minE);
        const y = 50 - ((s.ele - minE) / span) * 46;
        dot.setAttribute('cx', x.toFixed(1));
        dot.setAttribute('cy', y.toFixed(1));
        ln.setAttribute('x1', x.toFixed(1));
        ln.setAttribute('x2', x.toFixed(1));
      }
    }
  }

  function tick(now) {
    if (!F.active) return;
    if (!paused) {
      const dt = lastTs ? Math.min(100, now - lastTs) : 16;
      const durMs = Math.max(8500, Math.min(18000, totalKm * 950)) / speed;
      progress = Math.min(1, progress + dt / durMs);
      updateCameraAndHud(progress);
      if (progress >= 1) {
        paused = true;
        const pb = hud && AP.$('#flyPlay', hud);
        if (pb) pb.innerHTML = `${AP.ic('play', 14)} Nochmal`;
      }
    }
    lastTs = now;
    raf = requestAnimationFrame(tick);
  }

  F.stop = () => {
    F.active = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (hud) {
      hud.remove(); hud = null;
      // Die Linie, die vorher auf der Karte lag (zum Beispiel die laufende Aufnahme), wieder herstellen
      if (AP.mytour?.redrawTrack) AP.mytour.redrawTrack(); else AP.map.setData('track', AP.map.fc([]));
      AP.mytour?.clearPhotoPins?.();
      if (before) { const b = before; before = null; if (!b.is3d) { AP.map.set3d(false); AP.$('#btn3d')?.classList.remove('on'); } AP.map.gl?.easeTo({ pitch: b.is3d ? 45 : 0, bearing: 0, duration: 500 }); }
    }
  };

  F.play = (opts) => {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return;
    if (AP.pro && !AP.pro.isPro()) {
      AP.pro.open('flyover', () => F.play(opts));
      return;
    }
    const raw = opts?.coords || (Array.isArray(opts) ? opts : null);
    if (!raw || raw.length < 2) {
      AP.toast('Für den 3D-Flug braucht es eine Route mit GPS-Punkten.');
      return;
    }
    if (AP.mytour?.active) { AP.toast('Zuerst die Aufnahme beenden, dann den 3D-Flug ansehen.', 4000); return; }
    F.stop();
    AP.map.stopFlyover?.();
    before = { is3d: !!AP.map.is3d };
    if (!AP.map.is3d) { AP.map.set3d(true); AP.$('#btn3d')?.classList.add('on'); }
    if (!AP.wide()) AP.panel.set('peek');

    // Route zeichnen & optional Foto-Pins anzeigen
    AP.map.setData('track', AP.map.fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: raw.map((c) => [c[0], c[1]]) }, properties: {} }]));
    if (opts?.trackItem && AP.mytour?.showPhotoPins) AP.mytour.showPhotoPins(opts.trackItem);

    // Gleichmässig abtasten (~80 Punkte)
    const step = Math.max(1, Math.floor(raw.length / 80));
    pts = raw.filter((_, i) => i === 0 || i === raw.length - 1 || i % step === 0);
    cumKm = [0];
    for (let i = 1; i < pts.length; i++) {
      cumKm.push(cumKm[i - 1] + AP.dist([pts[i - 1][0], pts[i - 1][1]], [pts[i][0], pts[i][1]]) / 1000);
    }
    totalKm = cumKm[cumKm.length - 1] || opts?.km || 0.1;

    // Höhen: aus der Aufnahme oder dem übergebenen Profil. Einzelne Lücken werden überbrückt, fehlt mehr als ein Viertel, gibt es kein Profil
    const given = Array.isArray(opts?.eles) && opts.eles.length === raw.length ? opts.eles : null;
    const val = raw.map((p, i) => { const v = given ? given[i] : p[2]; return Number.isFinite(v) ? v : null; }), at = raw.map((_, i) => i).filter((i) => i === 0 || i === raw.length - 1 || i % step === 0);
    eles = F.heights(at.map((i) => val[i]));
    minE = eles.length ? Math.min(...eles) : 0;
    maxE = eles.length ? Math.max(...eles) : 0;
    meta = { name: opts?.name || 'Meine Tour', up: opts?.up || 0, km: totalKm };

    progress = 0; paused = false; speed = 1; curBrg = null; lastTs = 0; F.active = true;

    hud = document.createElement('div');
    hud.id = 'flyHud';
    hud.className = 'fly-hud';
    hud.innerHTML = `
      <div class="row" style="justify-content:space-between;gap:8px;margin-bottom:6px">
        <div class="grow" style="min-width:0">
          <b style="display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${AP.esc(meta.name)}</b>
          <div class="muted num" style="font-size:12px"><span id="flyKm">0.0 / ${totalKm.toFixed(1)} km</span> · <span id="flyEle">${eles.length ? AP.fmtNum(Math.round(eles[0])) + ' m' : ''}</span></div>
        </div>
        <button type="button" class="icon-btn sm" id="flyClose" aria-label="3D-Flug schliessen">${AP.ic('close', 16)}</button>
      </div>
      ${buildProfileSvg()}
      <input type="range" id="flyRng" min="0" max="1000" value="0" aria-label="Position im 3D-Routenflug" style="width:100%;margin:4px 0 8px" />
      <div class="row" style="gap:6px;justify-content:space-between">
        <div class="row" style="gap:6px">
          <button type="button" class="btn sm primary" id="flyPlay" style="min-height:44px;padding:0 12px">${AP.ic('pause', 14)} Pause</button>
          <button type="button" class="btn sm ghost" id="flySpd" style="min-height:44px;min-width:46px;padding:0 10px">1×</button>
        </div>
        <button type="button" class="btn sm soft" id="flyShare" style="min-height:44px;padding:0 12px">${AP.ic('share', 14)} Teilen</button>
      </div>`;
    document.body.appendChild(hud);

    const rng = AP.$('#flyRng', hud);
    rng.onpointerdown = () => { rng._dragging = true; paused = true; };
    rng.oninput = () => { progress = +rng.value / 1000; updateCameraAndHud(progress); };
    rng.onpointerup = () => { rng._dragging = false; };

    AP.$('#flyPlay', hud).onclick = () => {
      if (progress >= 1) progress = 0;
      paused = !paused;
      AP.$('#flyPlay', hud).innerHTML = paused ? `${AP.ic('play', 14)} Weiter` : `${AP.ic('pause', 14)} Pause`;
    };
    AP.$('#flySpd', hud).onclick = () => {
      speed = speed === 1 ? 2 : 1;
      AP.$('#flySpd', hud).textContent = `${speed}×`;
    };
    AP.$('#flyShare', hud).onclick = async () => {
      const txt = AP.i18n.t(`${meta.name}: ${meta.km.toFixed(1)} km${meta.up ? `, ${AP.fmtNum(meta.up)} m Aufstieg` : ''}`);
      const url = AP.appUrl();
      if (navigator.share) {
        try { await navigator.share({ title: meta.name, text: txt, url }); return; } catch {}
      }
      try { await navigator.clipboard.writeText(`${txt} ${url}`); AP.toast('Text kopiert'); }
      catch { AP.toast(txt, 4000); }
    };
    AP.$('#flyClose', hud).onclick = () => F.stop();

    updateCameraAndHud(0);
    raf = requestAnimationFrame(tick);
  };
})();
