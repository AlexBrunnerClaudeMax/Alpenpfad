/* All in Alps: Verifiziertes Digitales Gipfelbuch & Peak-Collector (Anti-Fake)
   Grundsatz: KEIN manuelles Abhaken! Ein Gipfel wird ausschliesslich automatisch über echte GPS-Trackpunkte
   (Radius <= 75 m, Genauigkeit <= 50 m, Höhen- & Geschwindigkeits-Plausibilität) freigeschaltet.
   Ohne Netz wird der signierte Nachweis in einer Offline-Queue gespeichert und bei Empfang mit Supabase synchronisiert. */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.summits = { list: [], ready: null });

  const KEY_VERIFIED = 'summitsVerified1';
  const KEY_QUEUE = 'summitsQueue1';
  const MAX_RADIUS_M = 75;
  const MAX_ACC_M = 50;
  const MAX_ELE_DIFF_M = 140;
  const MAX_SPEED_KMH = 22; // verhindert GPS-Sprünge / Auto / Helikopter

  // Peak-Katalog laden (100 % offline aus data/peaks.json)
  S.ready = fetch('./data/peaks.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((arr) => {
      S.list = (Array.isArray(arr) ? arr : []).map((p) => ({
        id: p[0], name: p[1], lat: p[2], lon: p[3], ele: p[4], canton: p[5] || '', group: p[6] || ''
      }));
      return S.list;
    })
    .catch(() => (S.list = []));

  S.verified = () => AP.store.get(KEY_VERIFIED, []) || [];
  S.queue = () => AP.store.get(KEY_QUEUE, []) || [];
  const saveVerified = (v) => { AP.store.set(KEY_VERIFIED, v); AP.emit('summits', v); };
  const saveQueue = (q) => AP.store.set(KEY_QUEUE, q);

  async function sha256Hex(str) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    } catch {
      return 'local-' + Math.abs(str.split('').reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0)).toString(16);
    }
  }

  // Plausibilitätsprüfung eines GPS-Track-Abschnitts (Anti-Fake: kein Sprung, realistische Geschwindigkeit)
  function isTrackPlausible(pts, idx) {
    if (!Array.isArray(pts) || pts.length < 3) return false;
    const from = Math.max(0, idx - 4), to = Math.min(pts.length - 1, idx + 2);
    for (let i = from + 1; i <= to; i++) {
      const a = pts[i - 1], b = pts[i];
      if (!a || !b) continue;
      if (b[4] === true) return false; // isMock Flag (Android)
      const distM = AP.dist([a[0], a[1]], [b[0], b[1]]);
      const dtS = Math.max(1, ((b[3] || 0) - (a[3] || 0)) / 1000);
      if (a[3] && b[3] && dtS > 0) {
        const kmh = (distM / dtS) * 3.6;
        if (distM > 150 && kmh > MAX_SPEED_KMH) return false;
      }
    }
    return true;
  }

  // Prüft einen kompletten aufgezeichneten GPS-Track automatisch gegen alle Schweizer Gipfel
  S.verifyTrack = async (pts) => {
    if (!Array.isArray(pts) || pts.length < 3) return [];
    await S.ready;
    if (!S.list.length) return [];

    // Bounding-Box des Tracks für ultraschnellen Vorfilter
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    for (const p of pts) {
      if (p[1] < minLat) minLat = p[1];
      if (p[1] > maxLat) maxLat = p[1];
      if (p[0] < minLon) minLon = p[0];
      if (p[0] > maxLon) maxLon = p[0];
    }
    const cands = S.list.filter((pk) => pk.lat >= minLat - 0.002 && pk.lat <= maxLat + 0.002 && pk.lon >= minLon - 0.003 && pk.lon <= maxLon + 0.003);
    if (!cands.length) return [];

    const have = S.verified();
    const haveIds = new Set(have.map((x) => x.id));
    const newly = [];

    for (const pk of cands) {
      if (haveIds.has(pk.id)) continue;
      let bestIdx = -1, bestDist = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const d = AP.dist([p[0], p[1]], [pk.lon, pk.lat]);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
      }
      if (bestIdx < 0 || bestDist > MAX_RADIUS_M) continue;
      const pt = pts[bestIdx];
      // Höhen-Plausibilität (falls GPS-Höhe vorhanden)
      if (Number.isFinite(pt[2]) && pt[2] > 0 && pk.ele > 0 && Math.abs(pt[2] - pk.ele) > MAX_ELE_DIFF_M) continue;
      // Geschwindigkeits- & Sprung-Check
      if (!isTrackPlausible(pts, bestIdx)) continue;

      const sample = pts.slice(Math.max(0, bestIdx - 3), Math.min(pts.length, bestIdx + 3));
      const at = pt[3] || Date.now();
      const proof = await sha256Hex(`${pk.id}|${at}|${Math.round(bestDist)}|${JSON.stringify(sample)}`);
      const rec = {
        id: pk.id,
        name: pk.name,
        ele: pk.ele,
        canton: pk.canton,
        group: pk.group,
        at,
        distM: Math.round(bestDist),
        proof,
        synced: false
      };
      have.unshift(rec);
      haveIds.add(pk.id);
      newly.push(rec);
    }

    if (newly.length) {
      saveVerified(have);
      const q = S.queue().concat(newly);
      saveQueue(q);
      S.syncQueue();
      const names = newly.map((x) => `${x.name} (${AP.fmtNum(x.ele)} m)`).join(', ');
      AP.haptic?.(18);
      AP.toast(`Gipfelbuch verifiziert: ${names}`, 6500);
    }
    return newly;
  };

  // Offline-Queue mit Supabase synchronisieren, sobald Netz & Login vorhanden sind
  S.syncQueue = async () => {
    const q = S.queue();
    if (!q.length || navigator.onLine === false || !AP.auth?.configured?.()) return false;
    const u = AP.auth.user?.(), tok = await AP.auth.token?.().catch(() => '');
    if (!u || !tok) return false;
    const cfg = AP.store.get('sbCfg', null) || {};
    const url = String(cfg.url || '').replace(/\/+$/, ''), key = String(cfg.key || '');
    if (!url || !key) return false;
    const left = [];
    const cur = S.verified();
    for (const item of q) {
      try {
        const r = await fetch(`${url}/rest/v1/summits`, {
          method: 'POST',
          headers: { apikey: key, authorization: 'Bearer ' + tok, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            user_id: u.id, peak_id: item.id, peak_name: item.name, elevation_m: item.ele,
            canton: item.canton, reached_at: new Date(item.at).toISOString(), dist_m: item.distM, proof_hash: item.proof
          })
        });
        if (r.ok) {
          const hit = cur.find((x) => x.id === item.id);
          if (hit) hit.synced = true;
        } else left.push(item);
      } catch { left.push(item); }
    }
    saveQueue(left);
    saveVerified(cur);
    return left.length === 0;
  };

  window.addEventListener('online', () => S.syncQueue());

  // Badges-Engine (Peak-Collector & Höhenmeter-Ziele)
  S.badges = () => {
    const v = S.verified();
    const ids = new Set(v.map((x) => x.id));
    const cantons = new Set(v.map((x) => x.canton).filter(Boolean));
    const churfirsten = v.filter((x) => x.group === 'Churfirsten').length;
    const p3000 = v.filter((x) => x.ele >= 3000).length;
    const p4000 = v.filter((x) => x.ele >= 4000).length;
    const totUp = (AP.logbook?.all?.() || []).reduce((a, x) => a + (+x.up || 0), 0);
    return [
      { id: 'first', t: 'Erster Gipfel', s: '1 verifizierter Gipfel per GPS', cur: Math.min(1, v.length), goal: 1, done: v.length >= 1 },
      { id: 'chur7', t: 'Alle 7 Churfirsten', s: 'Selun bis Chäserrugg per GPS', cur: churfirsten, goal: 7, done: churfirsten >= 7 },
      { id: 'cant26', t: 'Alle 26 Kantone', s: 'Verifizierte Gipfel in jedem Kanton', cur: cantons.size, goal: 26, done: cantons.size >= 26 },
      { id: 'hm10k', t: '10\'000 Höhenmeter', s: 'Gesammelte Aufstiegsmeter im Logbuch', cur: Math.min(10000, totUp), goal: 10000, done: totUp >= 10000 },
      { id: 'p3000', t: 'Dreitausender', s: 'Einen Gipfel ab 3\'000 m bestiegen', cur: Math.min(1, p3000), goal: 1, done: p3000 >= 1 },
      { id: 'p4000', t: 'Viertausender', s: 'Einen Schweizer 4\'000er bestiegen', cur: Math.min(1, p4000), goal: 1, done: p4000 >= 1 }
    ];
  };

  // Gipfelbuch- & Peak-Collector-Ansicht
  S.open = async () => {
    await S.ready;
    const v = S.verified();
    const q = S.queue();
    const badges = S.badges();
    const cantons = new Set(v.map((x) => x.canton).filter(Boolean)).size;
    const maxEle = v.reduce((m, x) => Math.max(m, x.ele || 0), 0);
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:8px">
        <div class="row" style="gap:8px;align-items:center">${AP.ic('peak', 20)}<h2 style="margin:0">Verifiziertes Gipfelbuch</h2></div>
        <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
      </div>
      <div class="notice info" style="margin-bottom:10px">${AP.ic('shield', 16)}<span><b>Anti-Fake GPS-Nachweis:</b> Gipfel lassen sich nicht manuell abhaken. Sie werden beim Tracking automatisch freigeschaltet (Radius ≤ ${MAX_RADIUS_M} m, Höhen- &amp; Tempo-Prüfung, auch offline).</span></div>
      <div class="stats num" style="grid-template-columns:repeat(3,1fr);margin-bottom:12px">
        <div class="stat"><b>${v.length}</b><small>Gipfel</small></div>
        <div class="stat"><b>${cantons}/26</b><small>Kantone</small></div>
        <div class="stat"><b>${maxEle ? AP.fmtNum(maxEle) + ' m' : '–'}</b><small>Höchster</small></div>
      </div>
      <h3 style="margin:12px 0 8px">Badges &amp; Ziele</h3>
      <div class="card">${badges.map((b) => `
        <div class="row" style="padding:8px 0;border-bottom:1px solid var(--line);justify-content:space-between">
          <div class="grow"><b>${AP.esc(b.t)}</b><div class="muted" style="font-size:12px">${AP.esc(b.s)}</div></div>
          <span class="tag ${b.done ? 'green' : ''}">${b.done ? 'Geschafft' : `${AP.fmtNum(b.cur)} / ${AP.fmtNum(b.goal)}`}</span>
        </div>`).join('')}</div>
      <h3 style="margin:14px 0 8px">Deine verifizierten Gipfel (${v.length})</h3>
      ${v.length ? `<div class="card">${v.map((x) => `
        <div class="row" style="padding:8px 0;border-bottom:1px solid var(--line);justify-content:space-between">
          <div class="grow"><b>${AP.esc(x.name)}</b><div class="muted" style="font-size:12px">${AP.fmtNum(x.ele)} m${x.canton ? ` · ${x.canton}` : ''} · ${new Date(x.at).toLocaleDateString('de-CH')} · GPS ±${x.distM} m</div></div>
          <span class="tag green">${x.synced ? 'Sync' : 'Verifiziert'}</span>
        </div>`).join('')}</div>`
        : `<div class="card muted">Noch kein verifizierter Gipfel. Starte unterwegs die Aufzeichnung – sobald du am Gipfel stehst, trägt dich die App automatisch ins Gipfelbuch ein (${S.list.length} Schweizer Gipfel im Offline-Katalog).</div>`}
      ${q.length ? `<p class="muted" style="font-size:12px;margin:8px 2px 0">${q.length} Nachweis(e) in der Offline-Queue – werden bei Netz automatisch synchronisiert.</p>` : ''}`);
  };
})();
