/* Sonnenstands- & Schatten-Slider für ALLE Kartenarten (Luftbild, Landeskarte, Modern & 3D):
   Legt eine eigene kontrastreiche 3D-Schatten-Ebene (Mapterhorn DEM) über die Karte – genau so klar sichtbar
   wie Nebel & Wolken – und dreht Licht & Schatten flüssig bei 60 fps mit dem Uhrzeit-Regler. */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.sun = { on: false, mins: 12 * 60 });
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  let bar = null, playId = null, bound = false;

  // Kompakte astronomische Sonnenposition (Genauigkeit ~0.5°, 100 % offline)
  S.pos = (date, lat, lon) => {
    const d = (date.getTime() / 864e5) - 10957.5;
    const g = (357.529 + 0.98560028 * d) * RAD;
    const q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    const e = (23.439 - 0.00000036 * d) * RAD;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    const ha = ((gmst * 15 + lon) * RAD) - ra;
    const phi = lat * RAD;
    const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * DEG;
    const cosAz = (Math.sin(dec) - Math.sin(phi) * sinAlt) / (Math.cos(phi) * Math.cos(alt * RAD) || 1e-9);
    let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) * DEG;
    if (Math.sin(ha) > 0) az = 360 - az;
    return { az: (az + 360) % 360, alt };
  };

  const DIRS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  const dir8 = (az) => DIRS[Math.round(az / 45) % 8];
  const opp8 = (az) => DIRS[Math.round(((az + 180) % 360) / 45) % 8];
  const fmtHm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  function currentDate() {
    const base = AP.discover?.date ? new Date(AP.discover.date()) : new Date();
    base.setHours(Math.floor(S.mins / 60), S.mins % 60, 0, 0);
    return base;
  }

  // Eigene Schatten-Ebene über der Grundkarte anlegen (funktioniert auf Luftbild, Landeskarte UND Modern!)
  function ensureLayer() {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return false;
    if (!map.getSource('sun-dem')) {
      map.addSource('sun-dem', {
        type: 'raster-dem',
        tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
        encoding: 'terrarium',
        tileSize: 512,
        maxzoom: 11
      });
    }
    const beforeId = map.getLayer('tours-casing') ? 'tours-casing' : undefined;
    if (!map.getLayer('sun-night')) {
      map.addLayer({
        id: 'sun-night',
        type: 'background',
        layout: { visibility: 'none' },
        paint: { 'background-color': '#07142A', 'background-opacity': 0 }
      }, beforeId);
    }
    if (!map.getLayer('sun-shade')) {
      map.addLayer({
        id: 'sun-shade',
        type: 'hillshade',
        source: 'sun-dem',
        layout: { visibility: S.on ? 'visible' : 'none' },
        paint: {
          'hillshade-illumination-anchor': 'map',
          'hillshade-illumination-direction': 180,
          'hillshade-exaggeration': 0.94,
          'hillshade-shadow-color': '#061533',
          'hillshade-highlight-color': '#FFE28A',
          'hillshade-accent-color': '#0C254A'
        }
      }, beforeId);
    }
    return true;
  }

  function apply() {
    const map = AP.map?.gl;
    if (!S.on || !map || AP.map.noGL) return;
    ensureLayer();
    const c = AP.map.visCenter?.() || [8.23, 46.8];
    const dt = currentDate();
    const { az, alt } = S.pos(dt, c[1], c[0]);
    const daySun = AP.dayplan?.sun ? AP.dayplan.sun(dt, c[1], c[0]) : null;
    const daylight = alt > -4;

    try {
      map.setLayoutProperty('sun-shade', 'visibility', 'visible');
      map.setPaintProperty('sun-shade', 'hillshade-illumination-direction', Math.round(az));
      // Bei tiefem Sonnenstand extrem starker Schattenkontrast, mittags ausgewogen
      const exag = alt <= 0 ? 1.0 : Math.max(0.68, Math.min(0.98, 1.0 - (alt / 90) * 0.32));
      map.setPaintProperty('sun-shade', 'hillshade-exaggeration', exag);
      map.setPaintProperty('sun-shade', 'hillshade-shadow-color', alt < 4 ? '#040D24' : '#081B3E');
      map.setPaintProperty('sun-shade', 'hillshade-highlight-color', alt <= 0 ? '#1E3A5F' : alt < 14 ? '#FFCC66' : '#FFF3B0');
      map.setPaintProperty('sun-shade', 'hillshade-accent-color', alt <= 0 ? '#07142A' : '#0E2D56');
    } catch {}

    // Zusätzliche 3D-Lichtquelle ausrichten
    try {
      const polar = Math.max(12, Math.min(86, 90 - Math.max(2, alt)));
      map.setLight({
        anchor: 'map',
        color: alt < 10 && daylight ? '#FFDCA8' : alt <= 0 ? '#475569' : '#FFFFFF',
        intensity: alt <= -2 ? 0.12 : alt < 10 ? 0.42 : 0.65,
        position: [1.5, Math.round(az), Math.round(polar)]
      });
    } catch {}

    if (bar) {
      const tEl = AP.$('#sunTime', bar), infoEl = AP.$('#sunInfo', bar), rng = AP.$('#sunRange', bar), dirEl = AP.$('#sunFlank', bar);
      if (tEl) tEl.textContent = `${fmtHm(S.mins)} Uhr`;
      if (rng && +rng.value !== S.mins) rng.value = String(S.mins);
      const sunState = alt > 0 ? `Sonne ${Math.round(alt)}° aus ${dir8(az)}` : alt > -6 ? 'Dämmerung' : 'Nacht (ganzes Tal im Schatten)';
      const sr = daySun?.rise ? AP.fmtTime(daySun.rise) : '';
      const ss = daySun?.set ? AP.fmtTime(daySun.set) : '';
      if (infoEl) infoEl.textContent = `${sunState}${sr && ss ? ` · Aufgang ${sr} · Untergang ${ss}` : ''}`;
      if (dirEl) dirEl.innerHTML = alt > 0
        ? `<span class="sun-chip light">Sonnig: ${dir8(az)}-Hänge</span><span class="sun-chip dark">Schatten: ${opp8(az)}-Hänge</span>`
        : `<span class="sun-chip dark">Keine direkte Sonne</span>`;
    }
  }

  function hideLayer() {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return;
    try { if (map.getLayer('sun-shade')) map.setLayoutProperty('sun-shade', 'visibility', 'none'); } catch {}
    try { map.setLight({ anchor: 'viewport', color: '#FFFFFF', intensity: 0.4, position: [1.15, 210, 30] }); } catch {}
  }

  function stopPlay() {
    if (playId) { clearInterval(playId); playId = null; }
    const b = bar && AP.$('#sunPlay', bar);
    if (b) b.textContent = 'Film';
  }

  function renderBar() {
    if (bar) bar.remove();
    if (!S.on) return;
    bar = document.createElement('div');
    bar.id = 'sunBar';
    bar.className = 'sun-bar';
    bar.innerHTML = `
      <div class="row" style="justify-content:space-between;gap:8px;margin-bottom:6px">
        <div class="row" style="gap:6px;align-items:center">${AP.ic('sun', 16)}<b id="sunTime" class="num">${fmtHm(S.mins)} Uhr</b></div>
        <div class="row" style="gap:6px">
          <button type="button" class="btn sm ghost" id="sunPlay" style="min-height:30px;padding:0 10px;font-size:12px">Film</button>
          <button type="button" class="icon-btn sm" id="sunClose" aria-label="Sonnen-Slider schliessen">${AP.ic('close', 16)}</button>
        </div>
      </div>
      <input type="range" id="sunRange" min="300" max="1320" step="5" value="${S.mins}" aria-label="Uhrzeit für Sonnenstand und Schatten" style="width:100%" />
      <div id="sunFlank" class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"></div>
      <div id="sunInfo" class="muted" style="font-size:12px;margin-top:5px"></div>`;
    document.body.appendChild(bar);
    AP.$('#sunRange', bar).oninput = (e) => { stopPlay(); S.mins = +e.target.value; apply(); };
    AP.$('#sunPlay', bar).onclick = () => {
      if (playId) return stopPlay();
      AP.$('#sunPlay', bar).textContent = 'Stopp';
      if (S.mins >= 1300) S.mins = 360;
      playId = setInterval(() => {
        S.mins += 10;
        if (S.mins > 1320) { S.mins = 1320; stopPlay(); }
        apply();
      }, 90);
    };
    AP.$('#sunClose', bar).onclick = () => S.toggle(false);
    apply();
  }

  S.toggle = (on) => {
    if (on && AP.pro && !AP.pro.isPro()) {
      AP.pro.open('sun', () => S.toggle(true));
      return;
    }
    S.on = !!on;
    stopPlay();
    if (S.on) {
      const now = new Date();
      S.mins = Math.max(300, Math.min(1320, now.getHours() * 60 + Math.round(now.getMinutes() / 5) * 5));
      AP.map.whenReady(() => {
        if (!bound && AP.map.gl) {
          bound = true;
          AP.map.gl.on('moveend', () => { if (S.on) apply(); });
          AP.on('map:style', () => { if (S.on) setTimeout(apply, 260); });
        }
        renderBar();
        if (!AP.wide()) AP.panel.set('peek');
      });
    } else {
      if (bar) { bar.remove(); bar = null; }
      hideLayer();
    }
    AP.emit('overlays');
  };
})();
