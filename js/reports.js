/* Phase 4: Community-Weg-Meldungen (kurzlebige Hinweise direkt auf der Karte)
   - Kategorien: Altschneefeld/Eis, Brunnen abgestellt, Mutterkühe, Steinschlag/Umleitung, Weg gut begehbar
   - Automatisches Ablaufdatum (7–14 Tage), Bestätigen- & Entwarnen-Funktion (ab 3 Entwarnungen ausgeblendet)
   - Offline-First (localStorage) + automatische Synchronisation mit Supabase (public.trail_reports), sobald verbunden */
(function () {
  'use strict';
  const AP = window.AP;
  const R = (AP.reports = { on: false });
  const STORE_KEY = 'trailReports1';
  const VOTES_KEY = 'trailReportVotes1';
  const DAY = 864e5;

  const CATS = {
    snow: { label: 'Altschneefeld / Eis', color: '#0284C7', c2: '#0369A1', days: 10, hint: 'z. B. Altschneefeld ab 2\'200 m, Grödel empfohlen' },
    water_off: { label: 'Brunnen abgestellt', color: '#D97706', c2: '#B45309', days: 14, hint: 'z. B. Dorfbrunnen kein Wasser, Wasser mitnehmen' },
    cows: { label: 'Mutterkühe auf Weide', color: '#B45309', c2: '#78350F', days: 7, hint: 'z. B. Herde direkt am Weg, ruhig bleiben & Abstand halten' },
    hazard: { label: 'Steinschlag / Umleitung', color: '#DC2626', c2: '#991B1B', days: 14, hint: 'z. B. Weg abgerutscht, Umleitung markiert' },
    good: { label: 'Gut begehbar / schneefrei', color: '#15803D', c2: '#166534', days: 7, hint: 'z. B. Kompletter Grat heute trocken und schneefrei' }
  };
  R.CATS = CATS;

  let items = [];
  let remoteItems = [];
  let bound = false, barEl = null;

  const getLocal = () => {
    const raw = AP.store.get(STORE_KEY, []);
    return Array.isArray(raw) ? raw : [];
  };
  const saveLocal = (list) => AP.store.set(STORE_KEY, list.slice(0, 120));
  const getVotes = () => AP.store.get(VOTES_KEY, {}) || {};
  const saveVotes = (v) => AP.store.set(VOTES_KEY, v);

  function mergedActive() {
    const now = Date.now();
    const byId = new Map();
    for (const x of [...remoteItems, ...getLocal()]) {
      if (!x || !x.id || !Number.isFinite(x.lat) || !Number.isFinite(x.lon)) continue;
      const exp = x.expires_at ? Date.parse(x.expires_at) : (x.at || now) + (CATS[x.cat]?.days || 10) * DAY;
      if (exp < now) continue;
      if ((x.clears || 0) >= 3) continue;
      const prev = byId.get(x.id);
      if (!prev || (x.confirms || 0) + (x.clears || 0) >= (prev.confirms || 0) + (prev.clears || 0)) {
        byId.set(x.id, x);
      }
    }
    items = [...byId.values()].sort((a, b) => (b.at || 0) - (a.at || 0));
    return items;
  }

  function ageText(ts) {
    const mins = Math.max(1, Math.round((Date.now() - (ts || Date.now())) / 60000));
    if (mins < 60) return `vor ${mins} Min.`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `vor ${hrs} Std.`;
    const days = Math.round(hrs / 24);
    return days === 1 ? 'gestern' : `vor ${days} Tagen`;
  }

  function makePinIcon(c1, c2, sym) {
    const sz = 72, cv = document.createElement('canvas');
    cv.width = sz; cv.height = sz;
    const x = cv.getContext('2d');
    x.save();
    x.shadowColor = 'rgba(15,23,42,0.34)'; x.shadowBlur = 7; x.shadowOffsetY = 3;
    x.beginPath(); x.arc(36, 33, 25, 0, Math.PI * 2);
    x.fillStyle = '#FFFFFF'; x.fill();
    x.restore();
    const g = x.createLinearGradient(0, 8, 0, 58);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    x.beginPath(); x.arc(36, 33, 21, 0, Math.PI * 2);
    x.fillStyle = g; x.fill();
    x.fillStyle = '#FFFFFF'; x.strokeStyle = '#FFFFFF'; x.lineCap = 'round'; x.lineJoin = 'round';
    if (sym === 'hazard') {
      x.fillRect(34, 21, 4, 15);
      x.beginPath(); x.arc(36, 43, 2.7, 0, Math.PI * 2); x.fill();
    } else if (sym === 'good') {
      x.lineWidth = 4.5;
      x.beginPath(); x.moveTo(26, 34); x.lineTo(33, 41); x.lineTo(46, 26); x.stroke();
    } else if (sym === 'snow') {
      x.lineWidth = 3.2;
      x.beginPath(); x.moveTo(36, 21); x.lineTo(36, 45); x.moveTo(24, 33); x.lineTo(48, 33);
      x.moveTo(27.5, 24.5); x.lineTo(44.5, 41.5); x.moveTo(44.5, 24.5); x.lineTo(27.5, 41.5); x.stroke();
    } else if (sym === 'water_off') {
      x.beginPath(); x.moveTo(36, 20); x.bezierCurveTo(36, 20, 45, 31, 45, 37); x.arc(36, 37, 9, 0, Math.PI, false); x.closePath(); x.fill();
      x.strokeStyle = '#92400E'; x.lineWidth = 3.5;
      x.beginPath(); x.moveTo(26, 43); x.lineTo(46, 23); x.stroke();
    } else {
      // cows / allgemeiner Hinweis (Fahne)
      x.lineWidth = 3.5;
      x.beginPath(); x.moveTo(29, 45); x.lineTo(29, 21); x.stroke();
      x.beginPath(); x.moveTo(29, 21); x.lineTo(46, 26); x.lineTo(29, 32); x.closePath(); x.fill();
    }
    return { width: sz, height: sz, data: new Uint8Array(x.getImageData(0, 0, sz, sz).data) };
  }

  function registerIcons(map) {
    for (const [k, cfg] of Object.entries(CATS)) {
      const id = 'ic-rep-' + k;
      if (!map.hasImage(id)) map.addImage(id, makePinIcon(cfg.color, cfg.c2, k), { pixelRatio: 2 });
    }
  }

  function showBar(on) {
    if (barEl) { barEl.remove(); barEl = null; }
    if (!on) return;
    const cnt = mergedActive().length;
    barEl = document.createElement('div');
    barEl.id = 'repBar';
    barEl.className = 'water-legend';
    barEl.style.top = AP.water?.on ? 'calc(110px + var(--safe-t))' : 'calc(64px + var(--safe-t))';
    barEl.innerHTML = `
      <span class="wl-it"><i style="background:#EA580C"></i><b>Weg-Meldungen</b> (${cnt})</span>
      <button type="button" id="repAddBtn" style="font-size:12px;font-weight:750;color:#fff;background:var(--accent);padding:4px 10px;border-radius:999px;line-height:1.2">+ Meldung</button>
      <button type="button" id="repClose" aria-label="Weg-Meldungen ausblenden">×</button>`;
    document.body.appendChild(barEl);
    AP.$('#repAddBtn', barEl).onclick = () => R.openCreate();
    AP.$('#repClose', barEl).onclick = () => R.toggle(false);
  }

  function ensureLayer() {
    const map = AP.map?.gl;
    if (!map || AP.map.noGL) return false;
    registerIcons(map);
    if (!map.getSource('reports')) map.addSource('reports', { type: 'geojson', data: AP.map.fc([]) });
    if (!map.getLayer('report-pts')) {
      map.addLayer({
        id: 'report-pts',
        type: 'symbol',
        source: 'reports',
        minzoom: 7,
        layout: {
          visibility: R.on ? 'visible' : 'none',
          'icon-image': ['concat', 'ic-rep-', ['get', 'cat']],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 7, 0.56, 11, 0.8, 14, 1.0],
          'icon-allow-overlap': true,
          'text-field': ['step', ['zoom'], '', 11.2, ['get', 'short']],
          'text-font': ['Frutiger Neue Condensed Bold'],
          'text-size': 11.5,
          'text-anchor': 'top',
          'text-offset': [0, 1.3],
          'text-max-width': 11,
          'text-optional': true,
          'icon-pitch-alignment': 'viewport',
          'text-pitch-alignment': 'viewport'
        },
        paint: {
          'text-color': '#0F172A',
          'text-halo-color': 'rgba(255,255,255,0.96)',
          'text-halo-width': 2
        }
      });
      map.on('click', 'report-pts', (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const hit = items.find((x) => x.id === f.properties?.id);
        if (hit) openDetail(hit);
      });
    }
    return true;
  }

  function render() {
    if (!ensureLayer()) return;
    const map = AP.map.gl;
    if (!R.on) {
      map.setLayoutProperty('report-pts', 'visibility', 'none');
      return;
    }
    map.setLayoutProperty('report-pts', 'visibility', 'visible');
    const active = mergedActive();
    const feats = active.map((x) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [x.lon, x.lat] },
      properties: {
        id: x.id,
        cat: CATS[x.cat] ? x.cat : 'hazard',
        short: CATS[x.cat]?.label || 'Weg-Meldung'
      }
    }));
    AP.map.setData('reports', AP.map.fc(feats));
    if (barEl) showBar(true);
  }

  // Supabase-Sync (optional, falls Backend eingerichtet)
  async function syncRemote() {
    if (!AP.auth?.hasConfig?.() || navigator.onLine === false) return;
    const cfg = AP.auth.config?.();
    if (!cfg?.url || !cfg?.anon) return;
    try {
      const nowIso = new Date().toISOString();
      const r = await fetch(`${cfg.url}/rest/v1/trail_reports?expires_at=gt.${encodeURIComponent(nowIso)}&clears=lt.3&order=created_at.desc&limit=200`, {
        headers: { apikey: cfg.anon }
      });
      if (!r.ok) return;
      const rows = await r.json();
      if (Array.isArray(rows)) {
        remoteItems = rows.map((row) => ({
          id: String(row.id),
          cat: row.category || 'hazard',
          note: row.note || '',
          lat: +row.lat,
          lon: +row.lon,
          ele: row.ele ? +row.ele : null,
          by: row.author_name || 'Wanderer',
          at: Date.parse(row.created_at) || Date.now(),
          expires_at: row.expires_at,
          confirms: row.confirms || 0,
          clears: row.clears || 0,
          remote: true
        }));
        render();
      }
    } catch {}
  }

  async function pushReport(rep) {
    if (!AP.auth?.hasConfig?.() || navigator.onLine === false) return;
    const cfg = AP.auth.config?.();
    if (!cfg?.url || !cfg?.anon) return;
    try {
      const tok = AP.auth.session?.()?.access_token || cfg.anon;
      await fetch(`${cfg.url}/rest/v1/trail_reports`, {
        method: 'POST',
        headers: { apikey: cfg.anon, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          id: rep.id,
          category: rep.cat,
          note: rep.note,
          lat: rep.lat,
          lon: rep.lon,
          ele: rep.ele || null,
          author_name: rep.by,
          expires_at: rep.expires_at,
          confirms: rep.confirms || 1,
          clears: 0
        })
      });
    } catch {}
  }

  function openDetail(rep) {
    const cfg = CATS[rep.cat] || CATS.hazard;
    const votes = getVotes();
    const myVote = votes[rep.id] || '';
    const daysLeft = Math.max(1, Math.ceil(((Date.parse(rep.expires_at) || (rep.at + cfg.days * DAY)) - Date.now()) / DAY));
    const localOwn = getLocal().some((x) => x.id === rep.id);
    const m = AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:8px">
        <div class="row" style="gap:8px;align-items:center">
          <span style="width:12px;height:12px;border-radius:50%;background:${cfg.color};display:inline-block"></span>
          <h2 style="margin:0">${AP.esc(cfg.label)}</h2>
        </div>
        <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
      </div>
      <div class="card">
        <p style="margin:0;font-size:14.5px;line-height:1.45">${AP.esc(rep.note || cfg.label)}</p>
        <p class="muted" style="margin:8px 0 0;font-size:12.5px">
          Gemeldet ${ageText(rep.at)} von ${AP.esc(rep.by || 'Wanderer')}${rep.ele ? ` · ${AP.fmtNum(rep.ele)} m` : ''} · Läuft automatisch in ${daysLeft} ${daysLeft === 1 ? 'Tag' : 'Tagen'} ab
        </p>
        <p class="muted" style="margin:4px 0 0;font-size:12px">Koordinaten: ${rep.lat.toFixed(5)}, ${rep.lon.toFixed(5)}</p>
      </div>
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <button type="button" class="btn ${myVote === 'confirm' ? 'primary' : 'soft'} grow" id="repConf">${AP.ic('check', 16)} Bestätigen (${rep.confirms || 1})</button>
        <button type="button" class="btn ${myVote === 'clear' ? 'primary' : 'ghost'} grow" id="repClr">${AP.ic('close', 16)} Entwarnen (${rep.clears || 0}/3)</button>
      </div>
      ${localOwn ? `<button type="button" class="btn ghost block" id="repDel" style="margin-top:8px;color:var(--danger,#B91C1C)">Eigene Meldung löschen</button>` : ''}
      <p class="muted" style="margin:8px 2px 0;font-size:11.5px">Community-Hinweis ohne Gewähr. Ab 3 Entwarnungen verschwindet der Pin automatisch.</p>`);

    const applyVote = (kind) => {
      const vs = getVotes();
      if (vs[rep.id] === kind) { AP.toast('Schon abgestimmt.'); return; }
      vs[rep.id] = kind;
      saveVotes(vs);
      const loc = getLocal();
      const idx = loc.findIndex((x) => x.id === rep.id);
      const target = idx >= 0 ? loc[idx] : { ...rep };
      if (kind === 'confirm') target.confirms = (target.confirms || 1) + 1;
      if (kind === 'clear') target.clears = (target.clears || 0) + 1;
      if (idx >= 0) loc[idx] = target; else loc.unshift(target);
      saveLocal(loc);
      render();
      AP.closeModal();
      AP.toast(kind === 'confirm' ? 'Danke! Meldung bestätigt.' : target.clears >= 3 ? 'Entwarnt – Pin wurde entfernt.' : 'Entwarnung gezählt.');
    };

    AP.$('#repConf', m).onclick = () => applyVote('confirm');
    AP.$('#repClr', m).onclick = () => applyVote('clear');
    const delBtn = AP.$('#repDel', m);
    if (delBtn) delBtn.onclick = () => {
      saveLocal(getLocal().filter((x) => x.id !== rep.id));
      render();
      AP.closeModal();
      AP.toast('Meldung gelöscht.');
    };
  }

  R.openCreate = (optCoord) => {
    const c = optCoord || (AP.map?.me?.ll) || (AP.map?.visCenter?.()) || [8.23, 46.8];
    const hasGps = !!AP.map?.me?.ll;
    const center = AP.map?.visCenter?.() || c;
    const m = AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:8px">
        <h2 style="margin:0">Weg-Meldung setzen</h2>
        <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
      </div>
      <p class="muted" style="margin:0 0 10px;font-size:13px">Hilf anderen Wandernden mit einem kurzen Hinweis direkt auf der Karte. Meldungen laufen automatisch ab.</p>
      <div class="label" style="margin-top:0">Was möchtest du melden?</div>
      <div class="chips" id="repCats" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">
        ${Object.entries(CATS).map(([k, cfg], i) => `<button type="button" class="chip ${i === 0 ? 'on' : ''}" data-rcat="${k}"><span style="width:9px;height:9px;border-radius:50%;background:${cfg.color};display:inline-block"></span>${AP.esc(cfg.label)}</button>`).join('')}
      </div>
      <div class="label">Ort</div>
      <div class="chips" id="repLoc" style="gap:6px;margin-bottom:10px">
        <button type="button" class="chip ${!hasGps ? 'on' : ''}" data-rloc="map">Kartenmitte (${center[1].toFixed(4)}, ${center[0].toFixed(4)})</button>
        ${hasGps ? `<button type="button" class="chip on" data-rloc="gps">Mein GPS-Standort</button>` : ''}
      </div>
      <label class="label" for="repNote">Kurzer Hinweis</label>
      <textarea id="repNote" rows="3" maxlength="220" placeholder="${AP.esc(CATS.snow.hint)}" style="width:100%;padding:10px;border-radius:12px;border:1px solid var(--line);font:inherit"></textarea>
      <button type="button" class="btn primary block" id="repSave" style="margin-top:12px">${AP.ic('flag', 16)} Meldung auf Karte pinnen</button>`);

    let selCat = 'snow';
    let selLoc = hasGps ? 'gps' : 'map';
    const noteEl = AP.$('#repNote', m);
    AP.$$('[data-rcat]', m).forEach((b) => (b.onclick = () => {
      selCat = b.dataset.rcat;
      AP.$$('[data-rcat]', m).forEach((x) => x.classList.toggle('on', x === b));
      if (noteEl) noteEl.placeholder = CATS[selCat].hint;
    }));
    AP.$$('[data-rloc]', m).forEach((b) => (b.onclick = () => {
      selLoc = b.dataset.rloc;
      AP.$$('[data-rloc]', m).forEach((x) => x.classList.toggle('on', x === b));
    }));
    AP.$('#repSave', m).onclick = () => {
      const pt = selLoc === 'gps' && AP.map?.me?.ll ? AP.map.me.ll : center;
      const cfg = CATS[selCat] || CATS.hazard;
      const prof = AP.store.get('userProfile', null);
      const now = Date.now();
      const rep = {
        id: 'rep_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        cat: selCat,
        note: (noteEl?.value || '').trim() || cfg.label,
        lat: +pt[1].toFixed(5),
        lon: +pt[0].toFixed(5),
        ele: AP.map?.me?.ele ? Math.round(AP.map.me.ele) : null,
        by: prof?.name?.trim() || 'Wanderer',
        at: now,
        expires_at: new Date(now + cfg.days * DAY).toISOString(),
        confirms: 1,
        clears: 0
      };
      const loc = getLocal();
      loc.unshift(rep);
      saveLocal(loc);
      pushReport(rep);
      AP.closeModal();
      if (!R.on) R.toggle(true);
      else render();
      AP.toast('Weg-Meldung auf der Karte gespeichert!');
    };
  };

  R.toggle = (on) => {
    R.on = !!on;
    showBar(R.on);
    AP.map.whenReady(() => {
      ensureLayer();
      if (!bound && AP.map.gl) {
        bound = true;
        AP.on('map:style', () => { if (R.on) setTimeout(render, 250); });
      }
      render();
      if (R.on) {
        syncRemote();
        if (!AP.wide()) AP.panel.set('peek');
      }
    });
    AP.emit('overlays');
  };
})();
