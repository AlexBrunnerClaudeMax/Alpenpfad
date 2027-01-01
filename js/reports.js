/* Wegmeldungen: eine Stelle auf der Karte wählen, sagen was dort ist und ob man durchkommt.
   Die App setzt die Stelle auf den nächsten Wanderweg, zeigt amtliche Sperrungen in der Nähe und warnt später auf Touren, die dort vorbeiführen.
   Ohne eingerichtetes Backend liegen die Meldungen nur auf diesem Gerät (localStorage), sie laufen von allein ab. */
(function () {
  'use strict';
  const AP = window.AP;
  const R = (AP.reports = { on: false });
  const STORE_KEY = 'trailReports1';
  const VOTES_KEY = 'trailReportVotes1';
  const DAY = 864e5;

  // more = genauer, db = Kategorie im Backend (dort gibt es nur fünf), pass = Vorschlag für «Kommt man durch?», m = Monate
  const CATS = {
    snow: { label: 'Schnee oder Eis', ic: 'snow', color: '#0284C7', c2: '#0369A1', days: 10, pass: 1, more: ['Einzelne Flecken', 'Durchgehend Schnee', 'Vereist', 'Steile Querung'] },
    slide: { label: 'Weg beschädigt', ic: 'alert', color: '#DC2626', c2: '#991B1B', days: 30, pass: 1, db: 'hazard', more: ['Abgerutscht', 'Steinschlag', 'Brücke fehlt', 'Ausgewaschen'] },
    detour: { label: 'Gesperrt oder umgeleitet', ic: 'close', color: '#B91C1C', c2: '#7F1D1D', days: 30, pass: 2, db: 'hazard', more: ['Tafel «Gesperrt»', 'Umleitung markiert', 'Baustelle', 'Holzschlag'] },
    tree: { label: 'Hindernis', ic: 'minus', color: '#7C5A2E', c2: '#523A1B', days: 21, pass: 1, db: 'hazard', more: ['Baum quer', 'Zaun zu', 'Zugewachsen', 'Lawinenreste'] },
    wet: { label: 'Nass oder Bach hoch', ic: 'thermo', color: '#0F766E', c2: '#115E59', days: 5, pass: 1, db: 'hazard', more: ['Sumpfig', 'Bach schwer zu queren', 'Rutschig'] },
    sign: { label: 'Markierung fehlt', ic: 'route', color: '#A16207', c2: '#713F12', days: 60, pass: 1, db: 'hazard', more: ['Wegweiser fehlt', 'Abzweigung unklar', 'Farbe verblasst'] },
    cows: { label: 'Weidetiere', ic: 'shield', color: '#B45309', c2: '#78350F', days: 7, pass: 1, m: [5, 10], more: ['Mutterkühe am Weg', 'Herdenschutzhunde', 'Stier auf der Weide'] },
    water_off: { label: 'Kein Wasser', ic: 'drop', color: '#D97706', c2: '#B45309', days: 14, pass: 0, more: ['Brunnen abgestellt', 'Quelle trocken', 'Tafel «Kein Trinkwasser»'] },
    good: { label: 'Gut begehbar', ic: 'check', color: '#15803D', c2: '#166534', days: 7, pass: 0, more: ['Trocken', 'Schneefrei', 'Gespurt'] },
    hazard: { label: 'Steinschlag / Umleitung', ic: 'alert', color: '#DC2626', c2: '#991B1B', days: 14, pass: 1, old: true, more: [] }
  };
  const PASS = ['Ja, gut', 'Mit Vorsicht', 'Nein'], PTXT = ['Man kommt gut durch', 'Nur mit Vorsicht', 'Man kommt nicht durch'], PCOL = ['g', 'y', 'r'];
  // Was jetzt am ehesten vorkommt, steht zuerst
  R.order = (ele, month) => {
    const cold = month >= 11 || month <= 4 || (ele > 2200 && month <= 7), w = { slide: 5, detour: 4.5, tree: 4, snow: cold ? 9 : ele > 2500 ? 4.2 : 1, wet: 3, sign: 2.8, cows: month >= 5 && month <= 10 ? 6 : 0.2, water_off: cold ? 2 : 3.5, good: 1.5 };
    return Object.keys(CATS).filter((k) => !CATS[k].old).sort((a, b) => w[b] - w[a]);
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
    if (mins < 60) return `vor ${mins} Minute${mins === 1 ? '' : 'n'}`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `vor ${hrs} Stunde${hrs === 1 ? '' : 'n'}`;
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
    if (sym === 'detour') {
      x.lineWidth = 6; x.beginPath(); x.moveTo(25, 33); x.lineTo(47, 33); x.stroke();
    } else if (sym === 'wet') {
      x.lineWidth = 3.4; for (const y of [26, 34, 42]) { x.beginPath(); x.moveTo(24, y); x.quadraticCurveTo(30, y - 6, 36, y); x.quadraticCurveTo(42, y + 6, 48, y); x.stroke(); }
    } else if (sym === 'tree') {
      x.lineWidth = 6; x.beginPath(); x.moveTo(25, 41); x.lineTo(47, 26); x.stroke(); x.lineWidth = 3; x.beginPath(); x.moveTo(33, 35); x.lineTo(31, 26); x.moveTo(40, 31); x.lineTo(44, 38); x.stroke();
    } else if (sym === 'hazard' || sym === 'slide') {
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
    barEl.innerHTML = `<div class="wl-row"><span class="wl-it"><b>${cnt ? `${cnt} Wegmeldung${cnt === 1 ? '' : 'en'}` : 'Keine Wegmeldung'}</b></span></div>
      <button type="button" class="wl-b" id="repAddBtn">${AP.ic('plus', 16)} Melden</button>${cnt ? '<button type="button" class="wl-b" id="repList">Liste</button>' : ''}
      <button type="button" class="wl-b" id="repClose" aria-label="Wegmeldungen ausblenden">${AP.ic('close', 16)}</button>`;
    document.body.appendChild(barEl);
    AP.$('#repAddBtn', barEl).onclick = () => R.openCreate();
    AP.$('#repClose', barEl).onclick = () => R.toggle(false);
    const l = AP.$('#repList', barEl); if (l) l.onclick = R.openList;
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
        if (picking) return;
        const hit = items.find((x) => x.id === f.properties?.id);
        if (hit) R.openDetail(hit);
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
        short: x.more || CATS[x.cat]?.label || 'Wegmeldung'
      }
    }));
    AP.map.setData('reports', AP.map.fc(feats));
    if (barEl) showBar(true);
  }

  // Gemeinsame Meldungen gibt es erst, wenn das Backend eingerichtet ist. Bis dahin sind es Notizen nur auf diesem Gerät.
  R.shared = () => !!AP.auth?.configured?.();
  async function syncRemote() {
    if (!R.shared() || navigator.onLine === false) return;
    const cfg = AP.auth.config();
    try {
      const nowIso = new Date().toISOString();
      const r = await fetch(`${cfg.url}/rest/v1/trail_reports?expires_at=gt.${encodeURIComponent(nowIso)}&clears=lt.3&order=created_at.desc&limit=200`, { headers: { apikey: cfg.key } });
      if (!r.ok) return;
      const rows = await r.json();
      if (Array.isArray(rows)) {
        remoteItems = rows.map((row) => ({
          id: String(row.id), cat: row.category || 'hazard', note: row.note || '', lat: +row.lat, lon: +row.lon, ele: row.ele ? +row.ele : null,
          by: row.author_name || 'Wanderer', at: Date.parse(row.created_at) || Date.now(), expires_at: row.expires_at, confirms: row.confirms || 0, clears: row.clears || 0, remote: true
        }));
        render();
      }
    } catch {}
  }

  async function pushReport(rep) {
    if (!R.shared() || navigator.onLine === false) return;
    const cfg = AP.auth.config();
    try {
      const tok = (await AP.auth.token().catch(() => '')) || cfg.key;
      await fetch(`${cfg.url}/rest/v1/trail_reports`, {
        method: 'POST',
        headers: { apikey: cfg.key, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          id: rep.id,
          category: CATS[rep.cat]?.db || rep.cat,
          note: [rep.more, PTXT[rep.pass], rep.note].filter(Boolean).join('. ').slice(0, 240),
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

  // ---------- Ort: Wanderweg, Höhe, Gemeinde, amtliche Sperrungen ----------
  const KIND = (t) => (/alpin/i.test(t || '') ? 'Alpinwanderweg' : /berg/i.test(t || '') ? 'Bergwanderweg' : 'Amtlicher Wanderweg');
  // Nächster Punkt auf dem amtlichen Wanderwegnetz, höchstens max Meter weg. null = keiner, undefined = nicht erreichbar
  R.trailAt = async (ll, max = 60) => {
    const k = 1 / (111320 * Math.cos((ll[1] * Math.PI) / 180)), dx = 500 * k, dy = 500 / 111320;
    try {
      const d = await AP.fetchJSON(`https://api3.geo.admin.ch/rest/services/all/MapServer/identify?geometry=${ll[0].toFixed(6)},${ll[1].toFixed(6)}&geometryType=esriGeometryPoint&sr=4326&tolerance=${max}&mapExtent=${(ll[0] - dx).toFixed(6)},${(ll[1] - dy).toFixed(6)},${(ll[0] + dx).toFixed(6)},${(ll[1] + dy).toFixed(6)}&imageDisplay=1000,1000,96&returnGeometry=true&geometryFormat=geojson&lang=de&limit=12&layers=all:ch.swisstopo.swisstlm3d-wanderwege`, { ttl: 6 * 36e5, timeout: 8000 });
      let best = null;
      for (const f of d.results || []) { const g = f.geometry; if (!g) continue; for (const c of g.type === 'MultiLineString' ? g.coordinates : [g.coordinates]) { const q = R.onLine(ll, c); if (q && q.d <= max && (!best || q.d < best.d)) best = { ...q, kind: KIND((f.properties || {}).hikingtype) }; } }
      return best;
    } catch { return undefined; }
  };
  // Lotpunkt auf eine Linie: { ll, d Meter daneben, at Meter ab Start }
  R.onLine = (ll, line) => {
    const kx = 111320 * Math.cos((ll[1] * Math.PI) / 180), ky = 111320; let best = null, at = 0;
    for (let i = 1; i < (line || []).length; i++) {
      const ax = (line[i - 1][0] - ll[0]) * kx, ay = (line[i - 1][1] - ll[1]) * ky, bx = (line[i][0] - ll[0]) * kx, by = (line[i][1] - ll[1]) * ky, L = Math.hypot(bx - ax, by - ay);
      const t = L ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / (L * L))) : 0, x = ax + t * (bx - ax), y = ay + t * (by - ay), d = Math.hypot(x, y);
      if (!best || d < best.d) best = { ll: [ll[0] + x / kx, ll[1] + y / ky], d, at: at + t * L }; at += L;
    }
    return best;
  };
  // Alle gültigen Meldungen an einer Linie, der Reihe nach
  R.along = (line, tol = 60) => mergedActive().map((x) => ({ x, ...R.onLine([x.lon, x.lat], line) })).filter((o) => o.d <= tol).sort((a, b) => a.at - b.at);
  // Unterwegs: die nächste Meldung im Umkreis, jede nur einmal pro Tag
  const told = new Set();
  R.nearMe = (ll, max = 250) => mergedActive().filter((x) => x.cat !== 'good' && !told.has(x.id) && Date.now() - x.at > 20 * 60e3).map((x) => ({ x, d: AP.dist(ll, [x.lon, x.lat]) })).filter((o) => o.d <= max).sort((a, b) => a.d - b.d)[0] || null;
  R.alertFor = (ll) => {
    const n = ll && R.nearMe(ll); if (!n) return null; const x = n.x;
    return { l: x.pass === 2 ? 'danger' : 'warn', ic: 'flag', t: `${title(x)} in etwa ${Math.max(10, Math.round(n.d / 10) * 10)} m.`, x: `${PTXT[x.pass ?? 1]}. Gemeldet ${ageText(x.at)}.`, b: [['Stimmt noch', () => { told.add(x.id); renew(x.id); AP.toast('Danke, die Meldung bleibt.'); }], ['Ist weg', () => { drop(x.id); AP.toast('Meldung gelöscht'); }], ['Verstanden', () => told.add(x.id)]] };
  };
  const title = (x) => AP.esc(x.more || CATS[x.cat]?.label || 'Wegmeldung');
  const own = (id) => getLocal().some((x) => x.id === id);
  const renew = (id) => { const L = getLocal(), x = L.find((q) => q.id === id); if (!x) return; x.seen = Date.now(); x.at = x.seen; x.expires_at = new Date(x.at + (CATS[x.cat]?.days || 10) * DAY).toISOString(); x.confirms = (x.confirms || 1) + 1; saveLocal(L); render(); AP.emit('reports'); };
  const drop = (id) => { saveLocal(getLocal().filter((x) => x.id !== id)); render(); AP.emit('reports'); };
  const bubble = (x, s = 40) => `<span class="rep-ic" style="width:${s}px;height:${s}px;background:${CATS[x.cat]?.color || '#B45309'}">${AP.ic(CATS[x.cat]?.ic || 'flag', Math.round(s * 0.5))}</span>`;
  R.row = (x, extra = '') => `<button type="button" class="list-item" data-rep="${AP.esc(x.id)}">${bubble(x)}<span class="grow"><b>${title(x)}</b><small>${extra}${PTXT[x.pass ?? 1]}, ${ageText(x.at)}</small></span>${AP.ic('next', 18)}</button>`;
  R.bindRows = (el) => AP.$$('[data-rep]', el).forEach((b) => (b.onclick = () => { const x = mergedActive().find((q) => q.id === b.dataset.rep); if (x) R.openDetail(x); }));

  const shareText = (x) => {
    const [E, N] = AP.toLV95(x.lon, x.lat), n = (v) => Math.round(v).toString().replace(/\B(?=(\d{3})+$)/g, "'");
    return [`Wegmeldung: ${CATS[x.cat]?.label || 'Hinweis'}${x.more ? ` (${x.more})` : ''}`, PTXT[x.pass ?? 1] + '.', x.note && x.note !== CATS[x.cat]?.label ? x.note : '', `Ort: ${[x.way, x.where, x.ele ? `${n(x.ele)} m` : ''].filter(Boolean).join(', ')}`.replace(/: $/, ''), `Koordinaten: ${n(E)} / ${n(N)} (LV95)`, `Gesehen am ${new Date(x.at).toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' })}`, `Karte: https://map.geo.admin.ch/?lang=${AP.i18n.get()}&swisssearch=${x.lat.toFixed(5)},${x.lon.toFixed(5)}`].filter((s) => s && s !== 'Ort').map((s) => (s === x.note ? s : AP.i18n.t(s))).join('\n');
  };
  R.shareText = shareText;
  async function pass(x) {
    const text = shareText(x);
    try { if (navigator.share) { await navigator.share({ title: AP.i18n.t('Wegmeldung'), text }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); AP.toast('Text kopiert. Füge ihn in eine Nachricht oder ein E-Mail ein.', 4500); } catch { AP.toast('Kopieren geht hier nicht.'); }
  }

  R.openDetail = (rep) => {
    const cfg = CATS[rep.cat] || CATS.hazard, exp = Date.parse(rep.expires_at) || rep.at + cfg.days * DAY, left = Math.max(1, Math.ceil((exp - Date.now()) / DAY)), mine = own(rep.id), p = rep.pass ?? 1;
    AP.modal(`
      <div class="row" style="justify-content:space-between;gap:10px;margin-bottom:10px"><div class="row" style="gap:10px;align-items:center;min-width:0">${bubble(rep)}<h2 style="margin:0">${title(rep)}</h2></div><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="card"><p style="margin:0"><span class="rep-p ${PCOL[p]}">${PTXT[p]}</span></p>
        ${rep.note && rep.note !== cfg.label ? `<p style="margin:10px 0 0" translate="no">${AP.esc(rep.note)}</p>` : ''}
        <p class="muted" style="margin:10px 0 0">${[rep.way, rep.where, rep.ele ? AP.fmtNum(rep.ele) + ' m' : ''].filter(Boolean).map(AP.esc).join(', ') || `${rep.lat.toFixed(5)}, ${rep.lon.toFixed(5)}`}<br>${mine ? 'Von dir gemeldet' : `Gemeldet von ${AP.esc(rep.by || 'Wanderer')}`} ${ageText(rep.at)}. Läuft in ${left} ${left === 1 ? 'Tag' : 'Tagen'} ab.</p></div>
      <div class="rep-two"><button type="button" class="btn soft" id="repOk">${AP.ic('check', 16)} Stimmt noch</button><button type="button" class="btn soft" id="repGone">${AP.ic('close', 16)} Ist nicht mehr so</button></div>
      <div class="rep-two"><button type="button" class="btn ghost" id="repShow">${AP.ic('map', 16)} Auf der Karte</button><button type="button" class="btn ghost" id="repPass">${AP.ic('share', 16)} Weitergeben</button></div>
      <p class="muted" style="margin:10px 2px 0;font-size:13px">${R.shared() ? 'Hinweis von anderen, ohne Gewähr.' : 'Diese Meldung siehst nur du. Schäden am Weg kannst du mit «Weitergeben» der Gemeinde oder dem kantonalen Wanderweg-Verein schicken.'}</p>`, (m, close) => {
      AP.$('#repOk', m).onclick = () => { if (mine) renew(rep.id); else vote(rep, 'confirm'); close(); AP.toast(mine ? `Gilt wieder ${cfg.days} Tage.` : 'Danke, bestätigt.'); };
      AP.$('#repGone', m).onclick = () => { if (mine) drop(rep.id); else vote(rep, 'clear'); close(); AP.toast(mine ? 'Meldung gelöscht' : 'Danke, gezählt.'); };
      AP.$('#repShow', m).onclick = () => { close(); if (!R.on) R.toggle(true); if (AP.app.view !== 'map' && !AP.wide()) AP.panel.set('peek'); AP.map.gl?.flyTo({ center: [rep.lon, rep.lat], zoom: 15, padding: AP.map.padding(), duration: 1000 }); };
      AP.$('#repPass', m).onclick = () => pass(rep);
    });
  };
  function vote(rep, kind) {
    const vs = getVotes(); if (vs[rep.id] === kind) return; vs[rep.id] = kind; saveVotes(vs);
    const x = remoteItems.find((q) => q.id === rep.id); if (x) { if (kind === 'confirm') x.confirms = (x.confirms || 1) + 1; else x.clears = (x.clears || 0) + 1; } render();
  }

  R.openList = () => {
    const c = AP.map?.me?.ll || AP.map?.visCenter?.(), L = mergedActive().map((x) => ({ x, d: c ? AP.dist(c, [x.lon, x.lat]) : 0 })).sort((a, b) => a.d - b.d), km = (d) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(d < 1e4 ? 1 : 0)} km`);
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Wegmeldungen</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      ${L.length ? L.map((o) => R.row(o.x, `${o.x.where ? AP.esc(o.x.where) + ', ' : ''}${km(o.d)} weg. `)).join('') : '<p class="muted">Noch keine Meldung.</p>'}<button type="button" class="btn primary block" id="repNew" style="margin-top:12px">${AP.ic('plus', 16)} Stelle melden</button>`, (m, close) => { R.bindRows(m); AP.$('#repNew', m).onclick = () => { close(); R.openCreate(); }; });
  };

  // ---------- Schritt 1: Stelle auf der Karte wählen ----------
  let picking = null;
  R.pickTap = (ll) => { if (!picking) return false; picking.go(ll); return true; };
  function pickPlace(start, done) {
    if (picking || !AP.map?.gl || AP.map.noGL) { if (!picking) done(start || AP.map?.visCenter?.() || [8.23, 46.8]); return; }
    const map = AP.map.gl, box = document.createElement('div'); box.id = 'repPick'; let tm = 0, seq = 0, cur = null;
    box.innerHTML = `<div class="rp-cross" aria-hidden="true"><i></i></div>
      <div class="rp-sheet" role="dialog" aria-label="Stelle wählen"><b class="rp-h">Wo ist die Stelle?</b><p class="rp-t">Schieb die Karte, bis das Kreuz auf der Stelle liegt, oder tippe die Stelle an.</p><p class="rp-w" id="rpW" aria-live="polite"></p>
      <div class="rp-b"><button type="button" class="btn primary" id="rpOk">${AP.ic('check', 18)} Hier ist es</button><button type="button" class="btn soft" id="rpMe">${AP.ic('locate', 18)} Mein Standort</button><button type="button" class="btn ghost" id="rpNo">Abbrechen</button></div></div>`;
    document.body.appendChild(box); document.body.classList.add('rep-pick');
    const px = () => { const r = AP.$('.rp-cross', box).getBoundingClientRect(), m = map.getContainer().getBoundingClientRect(); return [r.left - m.left, r.top - m.top]; };
    const at = () => { const q = map.unproject(px()); return [q.lng, q.lat]; };
    const go = (ll, z) => { const p = px(), c = map.getContainer(); map.easeTo({ center: ll, zoom: z || map.getZoom(), pitch: 0, offset: [p[0] - c.clientWidth / 2, p[1] - c.clientHeight / 2], padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 600 }); };
    const look = () => { clearTimeout(tm); const my = ++seq; tm = setTimeout(async () => {
      const w = AP.$('#rpW', box), ll = at(); if (map.getZoom() < 12) { cur = null; w.textContent = 'Zoom näher heran, damit die Stelle genau wird.'; return; }
      const [tr, h] = await Promise.all([R.trailAt(ll), AP.place.height(ll)]); if (my !== seq || !picking) return;
      cur = { ll, tr, h }; w.textContent = `${tr ? `${tr.kind}${tr.d > 8 ? `, ${Math.round(tr.d)} m neben dem Kreuz` : ''}` : tr === null ? 'Hier ist kein amtlicher Wanderweg' : 'Der Weg konnte nicht geprüft werden'}${h ? `, ${AP.fmtNum(h)} m` : ''}.`;
    }, 350); };
    const end = (ll) => { if (!picking) return; picking = null; clearTimeout(tm); map.off('moveend', look); document.removeEventListener('keydown', key); box.remove(); document.body.classList.remove('rep-pick'); AP.layerDone(cancel); if (ll) done(ll, cur && AP.dist(cur.ll, ll) < 3 ? cur : null); };
    const cancel = () => end(null), key = (e) => { if (e.key === 'Escape') cancel(); };
    picking = { go }; AP.layerPush(cancel); map.on('moveend', look); document.addEventListener('keydown', key);
    AP.$('#rpOk', box).onclick = () => { if (map.getZoom() < 12) { go(at(), 14); AP.toast('Etwas näher herangezoomt. Prüfe die Stelle nochmals.'); return; } end(at()); };
    AP.$('#rpNo', box).onclick = cancel;
    AP.$('#rpMe', box).onclick = async () => { const m = await Promise.resolve(AP.map.locate(false)).catch(() => null); if (picking && m?.ll) go(m.ll, 16); };
    AP.$('#rpOk', box).focus({ preventScroll: true });
    if (start) go(start, Math.max(map.getZoom(), 15)); else if (map.getZoom() < 12) go(AP.map.visCenter(), 13); look();
  }

  // ---------- Schritt 2: Was ist dort? ----------
  R.openCreate = (opt) => {
    const given = Array.isArray(opt) ? opt : null, me = AP.map?.me, here = me?.ll && Date.now() - (me.t || 0) < 3 * 60e3 && (me.acc || 0) <= 60 ? me.ll : null;
    if (given || here) form(given || here, null, !given); else pickPlace(null, (ll, info) => form(ll, info));
  };
  function form(ll, info, gps, keep) {
    const S = { cat: '', more: '', pass: null, note: '', ...(keep || {}) }; let spot = { ll, tr: undefined, h: null, where: '' }, live = true;
    const month = new Date().getMonth() + 1;
    const close = AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Weg melden</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <div class="rep-place">${AP.ic(gps ? 'locate' : 'pin', 20)}<span class="grow" id="repW" aria-live="polite">Die Stelle wird geprüft …</span><button type="button" class="btn sm soft" id="repCh">Ändern</button></div>
      <div id="repOff"></div>
      <h3 class="rep-q" id="repQ1">Was ist dort?</h3><div class="rep-grid" id="repCats" role="radiogroup" aria-labelledby="repQ1"></div>
      <div id="repDup"></div>
      <div id="repRest" hidden>
        <h3 class="rep-q" id="repQ2">Genauer</h3><div class="rep-ch" id="repMore" role="group" aria-labelledby="repQ2"></div>
        <h3 class="rep-q" id="repQ3">Kommt man durch?</h3><div class="rep-pass" id="repPassRow" role="radiogroup" aria-labelledby="repQ3">${PASS.map((p, i) => `<button type="button" role="radio" class="${PCOL[i]}" data-p="${i}">${p}</button>`).join('')}</div>
        <label class="rep-q" for="repNote">Noch etwas Wichtiges? <span class="muted" style="font-weight:500">freiwillig</span></label><textarea id="repNote" rows="2" maxlength="180" placeholder="Zum Beispiel: links umgehen"></textarea>
      </div>
      <button type="button" class="btn primary block" id="repSave" style="margin-top:14px" disabled>Zuerst wählen, was dort ist</button>
      <p class="muted" style="margin:8px 2px 0;font-size:13px">${R.shared() ? 'Alle sehen die Meldung auf der Karte. Sie läuft von allein ab.' : 'Die Meldung liegt auf diesem Gerät. Die App warnt dich auf Touren, die hier vorbeiführen. Sie läuft von allein ab.'}</p>`);
    const m = AP.$('#modalCard'), $ = (s) => AP.$(s, m), alive = () => live && $('#repW');
    const cats = () => {
      $('#repCats').innerHTML = R.order(spot.h || 0, month).map((k) => `<button type="button" role="radio" aria-checked="${S.cat === k}" class="rep-t ${S.cat === k ? 'on' : ''}" data-rcat="${k}">${bubble({ cat: k }, 36)}<span>${CATS[k].label}</span></button>`).join('');
      AP.$$('[data-rcat]', m).forEach((b) => (b.onclick = () => { S.cat = b.dataset.rcat; S.more = ''; S.pass = CATS[S.cat].pass; AP.$$('[data-rcat]', m).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); rest(); $('#repSave').scrollIntoView({ behavior: 'smooth', block: 'end' }); }));
    };
    const rest = () => {
      if (!S.cat) return; $('#repRest').hidden = false;
      $('#repMore').innerHTML = CATS[S.cat].more.map((x) => `<button type="button" aria-pressed="${S.more === x}" class="${S.more === x ? 'on' : ''}" data-m="${AP.esc(x)}">${AP.esc(x)}</button>`).join('');
      AP.$$('[data-m]', m).forEach((b) => (b.onclick = () => { S.more = S.more === b.dataset.m ? '' : b.dataset.m; if (/^(Tafel «Gesperrt»|Brücke fehlt)$/.test(S.more)) S.pass = 2; if (S.more === 'Umleitung markiert') S.pass = 1; rest(); }));
      AP.$$('[data-p]', m).forEach((b) => { const on = S.pass === +b.dataset.p; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); b.onclick = () => { S.pass = +b.dataset.p; rest(); }; });
      const s = $('#repSave'); s.disabled = false; s.innerHTML = `${AP.ic('flag', 18)} Meldung speichern`; dup();
    };
    // Gibt es hier schon eine gleiche Meldung? Dann lieber erneuern als doppelt speichern
    const dup = () => {
      const o = S.cat && mergedActive().map((x) => ({ x, d: AP.dist(spot.ll, [x.lon, x.lat]) })).filter((q) => q.x.cat === S.cat && q.d < 120).sort((a, b) => a.d - b.d)[0], b = $('#repDup'); if (!o) { b.innerHTML = ''; return; }
      b.innerHTML = `<div class="notice info">${AP.ic('info')}<span><b>${title(o.x)} ist hier schon gemeldet</b>, ${ageText(o.x.at)}.<br><button type="button" class="btn sm" id="repSame" style="margin-top:8px">Stimmt noch, erneuern</button></span></div>`;
      $('#repSame').onclick = () => { if (own(o.x.id)) renew(o.x.id); else vote(o.x, 'confirm'); live = false; close(); AP.toast('Danke, die Meldung bleibt.'); };
    };
    $('#repNote').value = S.note; cats(); rest();
    $('#repCh').onclick = () => { const k = { ...S, note: $('#repNote').value }; live = false; close(); setTimeout(() => pickPlace(spot.ll, (l2, i2) => form(l2, i2, false, k)), 60); };
    (async () => {
      const [tr, h, wh] = await Promise.all([info ? info.tr : R.trailAt(ll), info ? info.h : AP.place.height(ll), AP.place.commune(ll).catch(() => null)]); if (!alive()) return;
      const first = spot.h == null && !S.cat; spot = { ll: tr ? tr.ll : ll, tr, h, where: wh || '' }; if (first && h) cats();
      $('#repW').innerHTML = `<b>${tr ? tr.kind : tr === null ? 'Kein amtlicher Wanderweg' : gps ? 'Dein Standort' : 'Gewählte Stelle'}</b><small>${[wh, h ? AP.fmtNum(h) + ' m' : '', gps ? 'dein Standort' : ''].filter(Boolean).map(AP.esc).join(', ') || `${ll[1].toFixed(4)}, ${ll[0].toFixed(4)}`}</small>`; dup();
      try {
        const [E, N] = AP.toLV95(ll[0], ll[1]), today = AP.isoDate(new Date()), hits = (await AP.closed.identify([[E, N], [E + 1, N + 1]], 'ch.astra.wanderland-sperrungen_umleitungen', 300)).map((q) => q.p).filter((p) => AP.closed.active(AP.closed.span(p.duration_de), today)); if (!alive() || !hits.length) return;
        $('#repOff').innerHTML = `<div class="notice warn" style="margin-top:10px">${AP.ic('alert')}<span><b>Hier in der Nähe ist schon amtlich gemeldet:</b><br>${hits.slice(0, 2).map((p) => `${AP.esc(AP.closed.say(p, 'title') || 'Sperrung')}${p.reason_de ? `, ${AP.esc(AP.closed.say(p, 'reason'))}` : ''}${p.duration_de ? ` (${AP.esc(AP.closed.say(p, 'duration'))})` : ''}`).join('<br>')}</span></div>`;
      } catch {}
    })();
    $('#repSave').onclick = () => {
      if (!S.cat) return; const now = Date.now(), cfg = CATS[S.cat], prof = AP.store.get('userProfile', null);
      const rep = { id: 'rep_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6), cat: S.cat, more: S.more, pass: S.pass ?? cfg.pass, note: $('#repNote').value.trim(), lat: +spot.ll[1].toFixed(5), lon: +spot.ll[0].toFixed(5), ele: spot.h || null, way: spot.tr?.kind || '', where: spot.where, by: prof?.name?.trim() || 'Wanderer', at: now, expires_at: new Date(now + cfg.days * DAY).toISOString(), confirms: 1, clears: 0 };
      saveLocal([rep, ...getLocal()]); pushReport(rep); live = false; close();
      if (!R.on) R.toggle(true); else render();
      AP.map.gl?.flyTo({ center: [rep.lon, rep.lat], zoom: Math.max(AP.map.gl.getZoom(), 14), padding: AP.map.padding(), duration: 900 });
      AP.toast(`Gespeichert. Die Meldung gilt ${cfg.days} Tage.`, 4000); AP.emit('reports');
    };
  }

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
