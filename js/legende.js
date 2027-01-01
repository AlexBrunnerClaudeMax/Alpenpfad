/* Legende oben links auf der Karte. Sie ist immer da: bei den normalen Wegen als kleiner Knopf, bei Schnee, Nebel, Sonne
   und Ähnlichem direkt offen. Sie zeigt nur, was gerade wirklich auf der Karte liegt. Antippen öffnet die grosse Fassung: dort lassen sich die Wege einzeln ein- und ausschalten. */
(function () {
  'use strict';
  const AP = window.AP;
  const L = (AP.legende = { open: false });
  // Diese Ebenen versteht man ohne Legende nicht: dann ist sie von selbst offen, sonst eingeklappt
  L.special = (s) => !!(s.snow || s.clouds || s.fog || s.sun || s.slope || s.wrz || s.ava || s.pistes || s.regions || s.water);
  let el = null, bound = false, timer = 0, last = '';

  const ln = (c, t) => [`<i class="ln" style="background:${c}"></i>`, t];
  const dash = (c, t) => [`<i class="ln dash" style="--lc:${c}"></i>`, t];
  const dots = (c, t) => [`<i class="ln dot" style="--lc:${c}"></i>`, t];
  const box = (c, t) => [`<i class="bx" style="background:${c}"></i>`, t];
  const pt = (c, t) => [`<i class="pt" style="background:${c}"></i>`, t];

  /* Zeilen der kleinen Legende: [Zeichen, Text]. vis(id) = ist diese Kartenebene eingeschaltet, z = Zoom */
  L.rows = (s) => {
    const r = [], { vis, z, winter } = s;
    if (s.route) r.push(ln('#E11D48', 'Deine Tour'));
    if (s.tours) r.push(ln('linear-gradient(90deg,#059669 0 25%,#2563EB 25% 50%,#9333EA 50% 75%,#EA580C 75%)', 'Touren'));
    if (s.circle) r.push(dash('#0B63E5', 'Dein Umkreis'));
    let far = false; const at = (on, min, x) => { if (!on) return; if (z >= min) r.push(...x); else far = true; };
    const sum = vis('vtrail') || vis('vtrail-mtn') || vis('vtrail-alp');
    if (winter) {
      at(vis('ov-wtrails'), 8.5, [ln('#E044C2', 'Winterwanderweg')]);
      at(vis('ov-snowshoe'), 8.5, [ln('#8C0A50', 'Schneeschuhroute')]);
      at(vis('ov-skitours'), 7.5, [ln('#0033FF', 'Skitour')]);
      at(sum || vis('ov-trails'), 9.5, [ln('linear-gradient(90deg,#EE8A12 0 34%,#E0362C 34% 67%,#2563EB 67%)', 'Wanderweg'), ...(s.snowDash ? [dash('#E0362C', 'mit Schnee')] : [])]);
    } else if (vis('ov-trails')) at(true, 9, [box('#F6C21C', 'Wanderweg'), box('#E0362C', 'Bergwanderweg'), box('#2563EB', 'Alpinwanderweg')]);
    else {
      at(vis('vtrail'), 9.5, [ln('#EE8A12', 'Wanderweg')]);
      at(vis('vtrail-mtn'), 9.5, [dash('#E0362C', 'Bergwanderweg')]);
      at(vis('vtrail-alp'), 9.5, [dots('#2563EB', 'Alpinwanderweg')]);
    }
    // Ausgeschaltete Wegarten bleiben in der Legende stehen, blass und mit «aus», damit klar ist, was fehlt
    const o = s.off || {};
    if (!winter && sum && z >= 9.5) for (const [k, c, t] of [['hikeT1', '#EE8A12', 'Wanderweg'], ['hikeT2', '#E0362C', 'Bergwanderweg'], ['hikeT4', '#2563EB', 'Alpinwanderweg']]) if (o[k] === false) r.push([`<i class="ln off" style="background:${c}"></i>`, `<s>${t}</s> aus`]);
    if (vis('oev') && z >= 10) r.push(pt('#C8102E', 'Bahn'), pt('#2563EB', 'Bus'), pt('#7C3AED', 'Bergbahn'));
    if (s.ski) r.push(pt('#2563EB', 'Skigebiet'));
    if (s.pistes) at(true, 9.5, [ln('#2563EB', 'Piste leicht'), ln('#DC2626', 'Piste mittel'), ln('#111827', 'Piste schwer')]);
    if (s.slope) at(true, 8, [box('linear-gradient(90deg,#F0E208 0 25%,#F16D23 25% 50%,#DC045A 50% 75%,#C688B9 75%)', 'Steil: 30° bis 50°')]);
    if (s.wrz) at(true, 7, [box('#FF9B8D', 'Ruhezone, Pflicht'), box('#FFE680', 'Ruhezone, Rat')]);
    for (const [c, t] of s.ava || []) r.push(box(c, t));
    if (s.sun === 'day') r.push(['<i class="bx wide" style="background:linear-gradient(90deg,#1B2A55,#8C5A6E 30%,#F08A3C 60%,#FFD84D)"></i>', 'wenig bis viel Sonne']);
    else if (s.sun) r.push(box('#FFD257', 'Sonne'), box('#26366B', 'Schatten der Berge'));
    if (s.water) r.push(pt('#0369A1', 'Trinkwasser'), pt('#64748B', 'nicht bestätigt'), pt('#0F766E', 'Quelle'), pt('#B45309', 'Hütte'));
    if (s.reports) r.push(pt('#EA580C', 'Wegmeldung'));
    if (s.cams) r.push(pt('#7C3AED', 'Webcam'));
    if (s.regions) r.push(['<i class="bx wide" style="background:linear-gradient(90deg,#94A6B8,#F0E0A0 45%,#FFB020 85%)"></i>', 'grau bis sonnig'], box('#6DA2EC', 'Regen'), box('#A9B6F7', 'Schnee'), box('#8B6FE8', 'Sturm'));
    if (s.snow) r.push(['<i class="bx wide" style="background:linear-gradient(90deg,#DBEAFE,#A5CDFC 15%,#60A5FA 35%,#3B82F6 55%,#6D40E6 75%,#4C1D95)"></i>', '5 bis 250 cm Schnee'], pt('#2563EB', 'gemessen'), box('#A5CDFC', 'geschätzt'));
    if (s.clouds) r.push(box('linear-gradient(135deg,#fff 40%,#B9C6D8)', 'Wolken'), ...(s.day ? [box('#FFE9B0', 'Sonne')] : [box('#EDF1F5', 'klar')]));
    if (s.fog) r.push(box(s.photo ? '#DCE4EC' : '#93A0B2', 'im Nebel'), box('#FFE2A8', 'über dem Nebel'));
    return { rows: r, far };
  };

  const state = () => {
    const M = AP.map, g = M.gl, o = M.overlays || {}, winter = AP.settings.season === 'winter';
    const vis = (id) => { try { return !!g?.getLayer(id) && g.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return false; } };
    return {
      vis, z: g?.getZoom?.() || 8, winter, off: o, route: !!M.hasRoute?.(), tours: !!M.toursShown?.length, circle: !!AP.where?.hasCircle?.(),
      snowDash: vis('vtrail-snow-dash'), ski: vis('ski-pt'), pistes: vis('ov-pistes'), slope: !!o.slope, wrz: o.wrz === true, ava: AP.avalanche?.mapOn ? AP.avalanche.legendRows() : null,
      sun: AP.sun?.on ? AP.sun.mode || 'now' : null, water: !!AP.water?.on, reports: !!AP.reports?.on, cams: !!AP.webcams?.on, regions: !!AP.where?.on, snow: !!AP.snow?.on, clouds: !!AP.clouds?.on, day: AP.clouds?.on && AP.sun.pos(new Date(AP.clouds.frames[AP.clouds.idx]?.time || Date.now()), 46.8, 8.2).alt > 0, fog: !!AP.fog?.on, photo: M.base === 'photo'
    };
  };

  /* Platz: unter allem, was oben links schon liegt (Suche, eingeschaltete Ebenen, Regler), und nie über dem Blatt */
  function place() {
    if (!el) return;
    const me = el.getBoundingClientRect(), vh = innerHeight; let top = 8, bottom = vh - 8;
    const over = (r) => r.width > 4 && r.height > 4 && r.right > me.left && r.left < me.left + Math.max(140, me.width);
    for (const q of ['#searchBar', '.active-pills', '.radar-bar', '.water-legend', '.live-track-bar', '.wx-days-bar']) for (const e of document.querySelectorAll(q)) {
      if (e.classList.contains('hidden') || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') continue;
      const kids = q === '.active-pills' ? [...e.children] : [e];
      for (const k of kids) { const r = k.getBoundingClientRect(); if (over(r) && r.top < vh * 0.45) top = Math.max(top, r.bottom + 8); }
    }
    for (const q of ['#panel', '#sunBar', '#tabbar']) { const e = document.querySelector(q), r = e?.getBoundingClientRect(); if (r && over(r) && r.top > top && getComputedStyle(e).visibility !== 'hidden') bottom = Math.min(bottom, r.top - 8); }
    el.style.top = Math.round(top) + 'px'; el.style.maxHeight = Math.max(44, Math.round(bottom - top)) + 'px';
  }
  L.place = place;

  L.draw = () => {
    if (!AP.map || AP.map.noGL) { el?.remove(); el = null; return; }
    if (!el) { el = document.createElement('div'); el.id = 'ovLeg'; el.className = 'map-leg ov-leg'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Legende der Karte'); document.body.appendChild(el); last = ''; }
    const st = state(), { rows, far } = L.rows(st), fold = !L.open && !L.special(st);
    const list = rows.map(([i, t]) => `<span>${i}${t}</span>`).join('') + (far ? `<em>${rows.length ? 'Näher zoomen für Wege' : 'Zoome näher, dann siehst du die Wege.'}</em>` : rows.length ? '' : '<em>Nur die Karte, keine Ebene ist ein.</em>');
    const html = L.open
      ? `<div class="ml-head"><b>Legende</b><button type="button" id="legX" aria-label="Legende verkleinern">${AP.ic('close', 16)}</button></div><div class="leg-mini-l">${list}</div>${AP.map.legendHtml()}`
      : `<button type="button" class="leg-mini" aria-expanded="false" title="Antippen für mehr"><b>${AP.ic('layers', 15)}Legende${AP.ic('next', 12)}</b>${fold ? '' : `<span class="leg-mini-l">${list}</span>`}</button>`;
    if (html !== last) {
      const was = el.contains(document.activeElement) ? document.activeElement.dataset.legOv : ''; // Fokus behalten, wenn neu gezeichnet wird
      last = html; el.classList.toggle('open', L.open); el.classList.toggle('fold', fold); el.innerHTML = html;
      if (L.open) { AP.map.bindLegendToggles(el); if (was) el.querySelector(`[data-leg-ov="${was}"]`)?.focus({ preventScroll: true }); el.querySelector('#legX').onclick = () => { AP.haptic?.(4); L.open = false; L.draw(); el.querySelector('button')?.focus({ preventScroll: true }); }; }
      else el.firstElementChild.onclick = () => { AP.haptic?.(4); L.open = true; L.draw(); el.querySelector('#legX')?.focus({ preventScroll: true }); };
    }
    place();
    if (!bound && AP.map.gl) { bound = true; AP.map.gl.on('zoomend', () => L.soon()); }
  };
  L.soon = (ms = 60) => { clearTimeout(timer); timer = setTimeout(() => { L.draw(); setTimeout(place, 340); }, ms); };
  ['overlays', '3d', 'snow', 'snow:off', 'fog', 'clouds', 'webcams', 'radar', 'avalanche', 'view', 'kept', 'season', 'map:style', 'mappic', 'regions'].forEach((ev) => AP.on(ev, () => L.soon()));
  window.addEventListener?.('resize', () => L.soon(120));
  // Blatt hoch oder runter: Platz neu berechnen
  if (window.MutationObserver && document.body) new MutationObserver(() => L.soon(30)).observe(document.body, { attributes: true, attributeFilter: ['data-snap', 'class'] });
})();
