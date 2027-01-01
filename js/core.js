/* All in Alps – Grundbausteine */
(function () {
  'use strict';
  const AP = (window.AP = window.AP || {});
  // 3.59: Capacitor-App (https://localhost) zählt auch als App: dort gibt es keinen Service Worker
  AP.isNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  AP.isApk = AP.isNative || location.host === 'appassets.androidplatform.net';
  AP.VERSION = '4.21.0';

  /* Fehlt eine Datei der App (Update ohne Netz abgebrochen, Netz weg mitten im Laden), sagt die App das, statt halb zu laufen:
     Ohne js/judge.js zum Beispiel stünde bei keiner Tour ein Urteil. Mit Netz lädt sie zuerst einmal von allein neu. */
  window.addEventListener('error', (e) => { if (e.target?.tagName === 'SCRIPT' || e.error instanceof SyntaxError) AP.lost = e.target?.src || e.filename || '?'; }, true);
  /* Ein Update war erst halb da: Liegen alle Dateien der neuen Version schon in ihrem Speicher, holt die App sie von dort.
     So geht sie auch am Berg ohne Netz weiter. true = repariert */
  const repair = async () => {
    const need = [...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((x) => x.src || x.href), all = await Promise.all((await caches.keys()).filter((k) => k.startsWith('ap2-shell-')).map((k) => caches.open(k)));
    for (const c of all) {
      if (!(await Promise.all(need.map((u) => c.match(u)))).every(Boolean)) continue;
      for (const req of await c.keys()) { const r = await c.match(req); for (const o of all) if (o !== c) await o.put(req, r.clone()); }
      return all.length > 1;
    }
    return false;
  };
  AP.lostScreen = async () => {
    const off = navigator.onLine === false; let first = false;
    try { first = !sessionStorage.getItem('ap_lost'); if (first) sessionStorage.setItem('ap_lost', '1'); } catch { first = false; }
    if (first && (!off || await repair().catch(() => false))) return location.reload();
    document.body.classList.add('lost');
    AP.$('#view').innerHTML = `<div class="boot"><h1>All in Alps</h1><p><b>Die App ist nicht fertig geladen.</b><br>${off ? 'Öffne sie einmal mit Internet. Danach geht sie auch ohne Netz.' : 'Ein Teil fehlt noch. Versuch es nochmals.'}</p><p>Merkliste, Routen und Einstellungen bleiben gespeichert.</p><button type="button" class="btn primary block" id="lostAgain">Nochmals laden</button><p class="boot-sos"><b>Notfall?</b> <a href="tel:1414">Rega 1414</a> <a href="tel:112">Notruf 112</a></p></div>`;
    AP.$('#lostAgain').onclick = () => location.reload();
  };
  if (!window.maplibregl) AP.lost = 'maplibre-gl.js';
  document.addEventListener('DOMContentLoaded', () => { if (AP.lost || !AP.app) AP.lostScreen(); else try { sessionStorage.removeItem('ap_lost'); } catch {} });

  AP.$ = (sel, root = document) => root.querySelector(sel);
  AP.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  AP.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Nur echte Web-Adressen als Link zulassen (kein javascript:, data: usw.)
  AP.safeUrl = (u) => { const s = String(u || '').trim(); return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : ''; };
  AP.extA = (u, html, cls = '') => { const s = AP.safeUrl(u); return s ? `<a${cls ? ` class="${cls}"` : ''} href="${AP.esc(s)}" target="_blank" rel="noopener noreferrer">${html}</a>` : ''; };

  // Hütten heissen überall gleich (Reihenfolge wie in data/poi.json)
  AP.HUT = ['Berghütte', 'Biwak', 'Berggasthaus'];

  // ---------- Formatierung ----------
  AP.fmtMin = (min) => {
    if (!Number.isFinite(min)) return '–';
    min = Math.round(min);
    const h = Math.floor(min / 60), m = min % 60;
    if (!h) return `${m}\u00a0min`;
    return m ? `${h}\u00a0h\u00a0${String(m).padStart(2, '0')}` : `${h}\u00a0h`;
  };
  AP.fmtNum = (n) => (Number.isFinite(n) ? Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "'") : '–');
  AP.fmtKm = (km) => (km < 10 ? km.toFixed(1) : Math.round(km)) + '\u00a0km';
  AP.fmtM = (m) => AP.fmtNum(m) + '\u00a0m';
  AP.fmtTime = (d) => new Date(d).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
  // Tag eines Zeitpunkts in der Vergangenheit: «heute», «gestern», sonst «24. Dez.»
  // Warum etwas Gespeichertes da steht: kein Netz, oder nur diese eine Quelle antwortet nicht
  // Etwas kam nicht an: ein Satz und der Weg weiter. again lädt es nochmals.
  AP.failed = (box, what, again, head = '') => {
    if (!box) return;
    box.innerHTML = `${head}<div class="card fail-card" role="status"><span>${AP.offTxt(what)}.</span><button type="button" class="btn sm">Nochmals versuchen</button></div>`;
    const b = box.querySelector('.fail-card .btn');
    b.onclick = () => { b.disabled = true; b.textContent = 'Lädt …'; AP.netReset(); again(); };
  };
  AP.offTxt = (what = 'Datenquelle') => (navigator.onLine === false ? 'Kein Netz' : `${what} nicht erreichbar`);
  AP.agoDay = (ts) => { const n = Math.round((new Date(AP.isoDate(new Date()) + 'T12:00') - new Date(AP.isoDate(new Date(ts)) + 'T12:00')) / 864e5); return n <= 0 ? 'heute' : n === 1 ? 'gestern' : new Date(ts).toLocaleDateString('de-CH', { day: 'numeric', month: 'short' }); };
  AP.fmtDay = (d) => {
    const x = new Date(d), t = new Date();
    const diff = Math.round((new Date(x.toDateString()) - new Date(t.toDateString())) / 864e5);
    if (diff === 0) return 'Heute';
    if (diff === 1) return 'Morgen';
    return x.toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' });
  };
  AP.isoDate = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };

  // Schweizer Ortszeit, unabhängig von der Zeitzone des Geräts: { date: 'JJJJ-MM-TT', hr, iso: 'JJJJ-MM-TTTHH:MM' }
  const zrhFmt = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : null;
  AP.zrh = (d = new Date()) => {
    const x = new Date(d);
    if (!zrhFmt) return { date: AP.isoDate(x), hr: x.getHours(), iso: `${AP.isoDate(x)}T${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}` };
    const p = Object.fromEntries(zrhFmt.formatToParts(x).map((o) => [o.type, o.value]));
    const hr = +p.hour % 24;
    return { date: `${p.year}-${p.month}-${p.day}`, hr, iso: `${p.year}-${p.month}-${p.day}T${String(hr).padStart(2, '0')}:${p.minute}` };
  };

  // ---------- Geo ----------
  AP.dist = (a, b) => {
    // a, b = [lon, lat] → Meter
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  };
  AP.toLV95 = (lon, lat) => {
    const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
    const E = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3;
    const N = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3;
    return [Math.round(E), Math.round(N)];
  };
  AP.fromLV95 = (E, N) => {
    const y = (E - 2600000) / 1e6, x = (N - 1200000) / 1e6;
    const lam = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3;
    const phi = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x ** 3;
    return [(lam * 100) / 36, (phi * 100) / 36];
  };

  // ---------- Speicher ----------
  AP.store = {
    get(k, def) {
      try { const v = localStorage.getItem('ap2_' + k); return v == null ? def : JSON.parse(v); } catch { return def; }
    },
    // true = gespeichert, false = Speicher voll oder gesperrt
    // Geht etwas Persönliches verloren (Merkliste, eigene Routen, Plan …), sagt die App es sofort.
    set(k, v) { try { localStorage.setItem('ap2_' + k, JSON.stringify(v)); return true; } catch { if (OWN[k]) lost(OWN[k]); return false; } }
  };
  const OWN = { fav: 'Die Merkliste', own: 'Die eigene Route', plan: 'Dein Plan', trkDone: 'Die Aufzeichnung', origin: 'Der Startort', level: 'Dein Können' };
  let lostAt = 0;
  const lost = (what) => { if (Date.now() - lostAt < 20e3) return; lostAt = Date.now(); setTimeout(() => AP.toast(`${what} konnte nicht gespeichert werden. Der Speicher ist voll oder gesperrt. Lösche unter «Profil» offline gespeicherte Touren oder schalte den privaten Modus aus.`, 9000), 500); };

  // ---------- Netzwerk mit Cache ----------
  const mem = new Map(), pend = new Map();
  // Open-Meteo: höchstens 2 Anfragen gleichzeitig, nach HTTP 429 eine Minute Pause (statt die Fehlerflut weiter anzuheizen)
  // Wikipedia/Commons: höchstens 3 gleichzeitig (sonst drosselt Wikimedia mit 429 und keine Fotos laden), Fehler werden kurz danach wiederholt
  // 3.61: Commons und Wikipedia getrennt (je eigene Warteschlange), damit Vorschaubilder der Listen die Fotoleiste nicht blockieren
  const lanes = { meteo: { max: 2, run: 0, q: [], gap: 120, last: 0, block: 0 }, wiki: { max: 3, run: 0, q: [], gap: 80, last: 0, block: 0, retry: true }, cms: { max: 3, run: 0, q: [], gap: 80, last: 0, block: 0, retry: true } };
  const laneOf = (url) => (/^https:\/\/[a-z-]*api\.open-meteo\.com\//.test(url) ? lanes.meteo : /^https:\/\/commons\.wikimedia\.org\/w\/api\.php/.test(url) ? lanes.cms : /^https:\/\/[a-z-]+\.(wikipedia|wikimedia)\.org\/w\/api\.php/.test(url) ? lanes.wiki : null);
  // prio: Anfrage kommt vorne in die Warteschlange (Fotos der gerade geöffneten Ortsansicht vor Listen-Vorschaubildern)
  const slot = (L, prio) => new Promise((res) => { const go = () => { if (L.run < L.max) { L.run++; const w = Math.max(0, L.last + L.gap - Date.now()); L.last = Date.now() + w; setTimeout(res, w); } else if (prio) L.q.unshift(go); else L.q.push(go); }; go(); });
  const free = (L) => { L.run--; const n = L.q.shift(); if (n) n(); };
  AP.fetchStats = { meteo: 0, meteo429: 0 };
  /* Antwortet der Fahrplan-Dienst zweimal nacheinander nicht, fragt ihn die App eine halbe Minute lang nicht mehr.
     Sonst wartet man bei einer Störung mehrmals hintereinander 15 Sekunden auf nichts. «Nochmals versuchen» hebt das auf. */
  const rest = { re: /^https:\/\/transport\.opendata\.ch\//, n: 0, until: 0 };
  AP.netReset = () => { rest.n = 0; rest.until = 0; };
  window.addEventListener('online', AP.netReset);
  AP.fetchJSON = async (url, { ttl = 0, timeout = 15000, init, prio = false } = {}) => {
    const key = url + (init?.body ? '|' + init.body : '');
    if (ttl) {
      const m = mem.get(key);
      if (m && Date.now() - m.t < ttl) return m.v;
      try {
        const raw = sessionStorage.getItem('c_' + key);
        if (raw) { const o = JSON.parse(raw); if (Date.now() - o.t < ttl) { mem.set(key, o); return o.v; } }
      } catch {}
    }
    // Gleiche Anfrage läuft schon: auf deren Antwort warten statt doppelt laden
    if (pend.has(key)) return pend.get(key);
    const job = (async () => {
      const L = laneOf(url);
      if (L && L.retry) {
        // Wikimedia: bis zu 3 Versuche mit Pause (gedrosselte Antworten kommen ohne CORS und sehen wie Netzfehler aus)
        for (let a = 0; ; a++) {
          await slot(L, prio);
          const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), timeout);
          try {
            const r = await fetch(url, { ...(init || {}), signal: ctl.signal });
            if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
            const v = await r.json();
            L.gap = Math.max(80, L.gap - 40); // nach einer Drosselung wieder schneller werden
            if (ttl) { const o = { t: Date.now(), v }; mem.set(key, o); try { sessionStorage.setItem('c_' + key, JSON.stringify(o)); } catch {} }
            return v;
          } catch (e) {
            if (a >= 2 || (e.status && e.status < 429 && e.status !== 408)) throw e;
            L.gap = Math.min(600, L.gap + 120);
          } finally { clearTimeout(to); free(L); }
          await new Promise((r) => setTimeout(r, 1200 * (a + 1) + Math.random() * 600));
        }
      }
      if (L) {
        // wait = so lange antwortet der Dienst noch nicht. Wer fragt, kann es danach von selbst nochmals versuchen.
        const busy = () => Object.assign(new Error('HTTP 429'), { status: 429, wait: Math.max(0, L.block - Date.now()) });
        if (Date.now() < L.block) throw busy();
        await slot(L);
        if (Date.now() < L.block) { free(L); throw busy(); }
      }
      const tt = rest.re.test(url);
      if (tt && Date.now() < rest.until) throw Object.assign(new Error('Fahrplan-Dienst antwortet nicht'), { status: 503 });
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), timeout);
      try {
        if (L) AP.fetchStats.meteo++;
        const r = await fetch(url, { ...(init || {}), signal: ctl.signal });
        if (r.status === 429 && L) { AP.fetchStats.meteo429++; L.block = Date.now() + 60e3; }
        if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status, wait: r.status === 429 ? 60e3 : undefined });
        const v = await r.json();
        // Fahrplan-Dienst: Störung kommt als { errors } mit Code 200. Das heisst «nicht erreichbar», nicht «es fährt nichts»
        if (v?.errors?.length && !v.connections?.length && !v.stationboard?.length && !v.stations?.length) throw Object.assign(new Error('Dienst gestört: ' + (v.errors[0]?.message || '')), { status: 502 });
        if (tt) rest.n = 0;
        if (ttl) {
          const o = { t: Date.now(), v };
          mem.set(key, o);
          try { sessionStorage.setItem('c_' + key, JSON.stringify(o)); } catch {}
        }
        return v;
      } catch (e) {
        if (tt && !(e.status >= 400 && e.status < 500) && ++rest.n >= 2) { rest.n = 0; rest.until = Date.now() + 30e3; }
        throw e;
      } finally { clearTimeout(to); if (L) free(L); }
    })();
    pend.set(key, job);
    try { return await job; } finally { pend.delete(key); }
  };

  // ---------- Ereignisse ----------
  const listeners = {};
  AP.on = (ev, fn) => ((listeners[ev] = listeners[ev] || []).push(fn));
  AP.off = (ev, fn) => { const a = listeners[ev] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
  AP.once = (ev, fn) => { const w = (d) => { AP.off(ev, w); fn(d); }; AP.on(ev, w); };
  AP.emit = (ev, data) => (listeners[ev] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });

  // ---------- Toast & Modal ----------
  let toastT;
  // onTap nur für genau diesen Hinweis; jeder neue Hinweis und das Ausblenden setzen den Klick zurück
  AP.toast = (msg, ms = 2600, onTap) => {
    const t = AP.$('#toast');
    t.textContent = msg;
    t.onclick = onTap ? () => { t.onclick = null; t.classList.add('hidden'); onTap(); } : null;
    t.classList.toggle('tappable', !!onTap);
    t.classList.remove('hidden');
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.classList.add('hidden'); t.onclick = null; t.classList.remove('tappable'); }, ms);
  };
  /* Fenster-Ebenen im Browser-Verlauf: Zurück schliesst das Fenster statt die Seite zu wechseln */
  const layers = [];
  let skipPop = 0, afterPop = [], popTimer = 0;
  const pushLayerState = () => { try { history.pushState({ ...(history.state || {}), layer: layers.length }, '', location.href); } catch {} };
  AP.layerPush = (closeFn) => { layers.push(closeFn); if (skipPop) afterPop.push(pushLayerState); else pushLayerState(); };
  const flushPop = () => { clearTimeout(popTimer); const q = afterPop; afterPop = []; q.forEach((f) => f()); };
  AP.layerDone = (closeFn) => { const i = layers.indexOf(closeFn); if (i < 0) return; layers.splice(i, 1); if (history.state?.layer) { skipPop++; history.back(); clearTimeout(popTimer); popTimer = setTimeout(() => { skipPop = 0; flushPop(); }, 600); } };
  AP.layerPop = () => { if (skipPop) { skipPop--; if (!skipPop) flushPop(); return true; } const f = layers.pop(); if (!f) return false; f(true); return true; };
  // Navigation erst nach dem Zurück-Schritt eines geschlossenen Fensters ausführen
  AP.whenSettled = (fn) => (skipPop ? (afterPop.push(fn), true) : false);
  // Zurück geht immer exakt zur vorherigen Ansicht (echter App-Verlauf statt Sprung zu Entdecken)
  AP.back = () => (AP.app?.back ? AP.app.back() : history.state?.n > 0 ? history.back() : AP.app.go('discover', {}, { replace: true }));
  // Hinweis wegwischen (nach oben, unten oder zur Seite): er verschwindet, ohne dass etwas ausgelöst wird
  document.addEventListener('DOMContentLoaded', () => {
    const t = AP.$('#toast'); let s = null;
    t.addEventListener('pointerdown', (e) => { s = { x: e.clientX, y: e.clientY }; try { t.setPointerCapture(e.pointerId); } catch {} });
    t.addEventListener('pointermove', (e) => { if (!s) return; const dx = e.clientX - s.x, dy = e.clientY - s.y; if (Math.hypot(dx, dy) > 6) { t.style.translate = `${dx}px ${dy}px`; t.style.opacity = String(Math.max(0.2, 1 - Math.hypot(dx, dy) / 160)); } });
    const end = (e) => { if (!s) return; const far = Math.hypot(e.clientX - s.x, e.clientY - s.y); s = null; t.style.translate = t.style.opacity = ''; if (far > 6) { const old = t.onclick; t.onclick = null; if (far > 36) { t.classList.add('hidden'); clearTimeout(toastT); } else setTimeout(() => { t.onclick = old; }, 60); } };
    t.addEventListener('pointerup', end); t.addEventListener('pointercancel', () => { s = null; t.style.translate = t.style.opacity = ''; });
    // Fenster am Handy nach unten wegwischen: gleich wie das Kreuz
    const m = AP.$('#modal'), c = AP.$('#modalCard'); let d = null;
    c.addEventListener('touchstart', (e) => { d = null; if (AP.wide() || e.touches.length > 1 || e.target.closest('input, textarea, select, [data-noswipe], canvas')) return; let n = e.target; while (n && n !== c.parentNode) { if (n.scrollTop > 0) return; n = n.parentNode; } d = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now(), on: false }; }, { passive: true });
    c.addEventListener('touchmove', (e) => {
      if (!d) return; const dx = e.touches[0].clientX - d.x, dy = e.touches[0].clientY - d.y;
      if (!d.on) { if (dy > 10 && dy > Math.abs(dx) * 1.4) { d.on = true; c.classList.add('swiping'); } else if (Math.abs(dx) > 10 || dy < -6) { d = null; return; } else return; }
      e.preventDefault(); d.dy = Math.max(0, dy); c.style.translate = `0 ${d.dy}px`;
    }, { passive: false });
    const drop = () => { if (!d) return; const q = d; d = null; c.classList.remove('swiping'); if (!q.on) return; const gone = q.dy > 110 || q.dy / (performance.now() - q.t) > 0.6 && q.dy > 40; if (gone) { c.style.translate = '0 105%'; setTimeout(() => { AP.closeModal(); c.style.translate = ''; }, 170); } else c.style.translate = '0 0'; };
    c.addEventListener('touchend', drop); c.addEventListener('touchcancel', drop);
  });
  let modalClose = null;
  AP.closeModal = (noBack) => modalClose && modalClose(noBack);
  AP.modal = (html, onMount) => {
    const m = AP.$('#modal'), c = AP.$('#modalCard');
    if (modalClose) { const prev = modalClose; modalClose = null; prev.keep = true; prev(); }
    c.innerHTML = html;
    m.classList.remove('hidden');
    // Tastatur: der Fokus geht ins Fenster, bleibt darin und kehrt danach zum Auslöser zurück
    const opener = document.activeElement;
    const esc = (e) => {
      if (e.key === 'Escape') return close();
      if (e.key !== 'Tab') return;
      const f = AP.$$('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])', c).filter((x) => !x.disabled && x.getClientRects().length);
      if (!f.length) return e.preventDefault();
      const at = document.activeElement, inside = c.contains(at) && at !== c;
      if (!inside || at === (e.shiftKey ? f[0] : f[f.length - 1])) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    };
    const close = (fromPop) => {
      if (modalClose === close) modalClose = null;
      if (!close.keep && c.contains(document.activeElement) && opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
      m.classList.add('hidden'); c.innerHTML = ''; document.removeEventListener('keydown', esc);
      if (close.keep) { const i = layers.indexOf(close); if (i >= 0) layers.splice(i, 1, null); return; }
      if (fromPop !== true) AP.layerDone(close); else { const i = layers.indexOf(close); if (i >= 0) layers.splice(i, 1); }
    };
    modalClose = close;
    const slot = layers.indexOf(null);
    if (slot >= 0) layers[slot] = close; else AP.layerPush(close);
    document.addEventListener('keydown', esc);
    m.onclick = (e) => { if (e.target === m) close(); };
    AP.$$('[data-close]', c).forEach((b) => { b.onclick = close; if (!b.getAttribute('aria-label') && !b.textContent.trim()) b.setAttribute('aria-label', 'Schliessen'); });
    onMount && onMount(c, close);
    if (modalClose === close && !c.contains(document.activeElement)) { c.tabIndex = -1; c.focus({ preventScroll: true }); }
    return close;
  };
  // Teilen: Link auf die App (aus der Einzeldatei: auf die Online-Version)
  // Gewählter Startort als echter Ort («Ganze Schweiz» ist kein Startort für Fahrplan, Auto oder Wetter)
  AP.home = () => { const o = AP.settings.origin; return o && !o.allCh ? o : null; };
  // Strassen und Fusswege: auf Netlify über die eigene Adresse (Weiterleitung in _redirects), sonst direkt
  AP.osrm = /\.netlify\.app$/.test(location.hostname) ? location.origin + '/api/osrm' : 'https://routing.openstreetmap.de';
  AP.appUrl = () => (/^https?:$/.test(location.protocol) && !AP.isApk ? location.origin + location.pathname : 'https://alexbrunnerclaudemax.github.io/Alpenpfad/');
  // Teilen über das Gerät. Geht das nicht (nicht bloss abgebrochen), landet der Text in der Zwischenablage oder steht im Hinweis.
  AP.shareText = async (data, text) => {
    try { await navigator.share(data); return true; } catch (e) {
      if (e?.name === 'AbortError') return false;
      try { await navigator.clipboard.writeText(text); AP.toast('Teilen geht hier nicht. Der Text ist kopiert.', 5000); } catch { AP.toast(text, 9000); }
      return false;
    }
  };
  AP.share = (title, hash) => {
    const url = AP.appUrl() + hash;
    if (navigator.share) return AP.shareText({ title: title || 'All in Alps', url }, url);
    (navigator.clipboard?.writeText(url) || Promise.reject()).then(() => AP.toast('Link kopiert'), () => AP.toast(url, 6000));
  };
  AP.haptic = (ms = 8) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };
  // Chip-Leisten: dezenter Verlauf rechts, solange es seitlich weitergeht
  const chipMore = (c) => c.classList.toggle('more', c.scrollWidth > c.clientWidth + 4 && c.scrollLeft + c.clientWidth < c.scrollWidth - 4);
  AP.chipHints = () => document.querySelectorAll('.chips, .kind-chips').forEach(chipMore);
  // Bilder ohne Inline-Handler (CSP script-src 'self'): data-err="hide|rmp|hidep"
  document.addEventListener('error', (e) => {
    const im = e.target; if (!(im instanceof HTMLImageElement) || !im.dataset.err) return;
    const k = im.dataset.err;
    if (k === 'hide') im.style.visibility = 'hidden'; else if (k === 'rmp') im.parentNode?.remove(); else if (k === 'hidep' && im.parentNode) im.parentNode.style.display = 'none';
  }, true);
  // Panoramax-Bild im eigenen Betrachter öffnen (statt Inline-onclick)
  document.addEventListener('click', (e) => { const a = e.target.closest?.('[data-pmx]'); if (a && AP.street?.openId) { e.preventDefault(); AP.street.openId(a.dataset.pmx); } });
  // Am Computer: Mausrad scrollt Chip-Leisten seitlich
  document.addEventListener('wheel', (e) => {
    const c = e.target.closest?.('.chips, .kind-chips');
    if (!c || Math.abs(e.deltaX) > Math.abs(e.deltaY) || c.scrollWidth <= c.clientWidth + 4) return;
    c.scrollLeft += e.deltaY; e.preventDefault();
  }, { passive: false });
  document.addEventListener('scroll', (e) => { if (e.target?.classList?.contains('chips') || e.target?.classList?.contains('kind-chips')) chipMore(e.target); }, true);
  let chipRaf = 0, chipT = 0;
  const chipObs = () => { clearTimeout(chipT); chipT = setTimeout(() => { if (!chipRaf) chipRaf = requestAnimationFrame(() => { chipRaf = 0; AP.chipHints(); }); }, 90); };
  if (typeof MutationObserver !== 'undefined') document.addEventListener('DOMContentLoaded', () => { const ps = document.getElementById('panelScroll'); if (ps) new MutationObserver(chipObs).observe(ps, { childList: true, subtree: true }); });
  addEventListener('resize', chipObs);

  // ---------- Panel (Blatt) ----------
  // Seitenleiste statt Blatt: am Computer und am Handy im Querformat (gleiche Regel wie in app.css)
  AP.wide = () => matchMedia('(min-width: 900px), (min-width: 640px) and (max-height: 520px)').matches;
  AP.panel = {
    el: null,
    set(snap) {
      const p = AP.$('#panel');
      p.dataset.snap = snap;
      document.body.dataset.snap = snap;
      AP.emit('panel', snap);
    },
    get() { return AP.$('#panel').dataset.snap; },
    scrollTop() { AP.$('#panelScroll').scrollTop = 0; },
    init() {
      const p = AP.$('#panel'), grip = AP.$('#panelGrip'), scroll = AP.$('#panelScroll');
      let startY = 0, startT = 0, baseH = 0, dragging = false, fromScroll = false;
      // Sichtbare Höhe = Unterkante Tableiste minus Oberkante des Blatts; gezogen wird nur per GPU-transform ohne Reflow
      const PH = () => p.offsetHeight;
      let raf = 0, lastY = 0, panelH = 0;
      const begin = (y) => {
        dragging = true; startY = y; startT = performance.now();
        panelH = PH();
        baseH = panelH - (new DOMMatrix(getComputedStyle(p).transform).m42 || 0);
        p.classList.add('dragging');
        document.body.classList.add('sheet-dragging');
      };
      const move = (y) => {
        if (!dragging) return;
        lastY = y;
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const h = Math.max(90, Math.min(panelH, baseH - (lastY - startY)));
          p.style.transform = `translate3d(0, ${(panelH - h).toFixed(1)}px, 0)`;
        });
      };
      const end = (y) => {
        if (!dragging) return;
        dragging = false;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        const F = panelH || PH(), h = baseH - (y - startY), dt = performance.now() - startT, v = (y - startY) / Math.max(1, dt);
        let snap;
        // Antippen ohne Ziehen: halb <-> klein, gross -> halb
        if (Math.abs(y - startY) < 6 && dt < 400) {
          p.classList.remove('dragging'); document.body.classList.remove('sheet-dragging'); p.style.transform = '';
          const cur = p.dataset.snap; AP.panel.set(cur === 'full' ? 'half' : cur === 'half' ? 'peek' : 'half'); return;
        }
        if (v < -0.5) snap = baseH > F * 0.7 ? 'full' : baseH > 200 ? 'full' : 'half';
        else if (v > 0.5) snap = baseH > F * 0.7 ? 'half' : 'peek';
        else snap = [['full', F], ['half', F * 0.55], ['peek', /^(plan|radar)$/.test(document.body.dataset.view || '') ? 182 : 72]].reduce((a, b) => (Math.abs(b[1] - h) < Math.abs(a[1] - h) ? b : a))[0];
        p.classList.remove('dragging');
        document.body.classList.remove('sheet-dragging');
        p.style.transform = '';
        AP.panel.set(snap);
      };
      // Kleine Leiste (eingeklappt): zeigt, was offen ist; antippen oder hochziehen öffnet wieder
      const peek = AP.$('#panelPeek');
      if (peek) {
        const NAMES = { discover: 'Touren', tour: 'Tour', mytour: 'Meine', map: 'Karte', more: 'Meine', avalanche: 'Lawinen', webcams: 'Webcams', place: 'Ort', station: 'Haltestelle', weather: 'Wetter', radar: 'Regenradar', plan: 'Route planen', ai: 'Assistent' };
        const label = () => {
          const v = document.body.dataset.view || '';
          const h = AP.$('#view h1, #view h2, #view .h1');
          let t = (h && h.textContent || '').replace(/\s+/g, ' ').trim();
          if (!t || t.length > 46) t = NAMES[v] || 'Details';
          const n = v === 'discover' ? AP.$$('#tlist .tcard[data-key]').length : 0;
          AP.$('#panelPeekT').textContent = t;
          AP.$('#panelPeekS').textContent = n ? `${n} Vorschläge · antippen für Liste` : v === 'map' ? 'Kartenbild, Ebenen und Webcams' : 'antippen für Details';
        };
        AP.on('panel', (sn) => { if (sn === 'peek') label(); });
        AP.on('view', () => setTimeout(() => AP.panel.get() === 'peek' && label(), 60));
        peek.addEventListener('click', () => AP.panel.set('half'));
        peek.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; }, { passive: true });
        peek.addEventListener('touchmove', (e) => { const y = e.touches[0].clientY; if (!dragging && startY - y > 8) begin(startY); if (dragging) { e.preventDefault(); move(y); } }, { passive: false });
        peek.addEventListener('touchend', (e) => { if (dragging) { e.preventDefault(); end(e.changedTouches[0].clientY); } });
      }
      grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); begin(e.clientY); });
      grip.addEventListener('pointermove', (e) => move(e.clientY));
      grip.addEventListener('pointerup', (e) => end(e.clientY));
      grip.addEventListener('pointercancel', (e) => end(e.clientY));
      // Tastatur: Enter/Leertaste wechselt die Grösse, Pfeile hoch/runter
      grip.addEventListener('keydown', (e) => {
        const order = ['peek', 'half', 'full'], i = order.indexOf(p.dataset.snap);
        if (e.key === 'ArrowUp') { e.preventDefault(); AP.panel.set(order[Math.min(2, i + 1)]); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); AP.panel.set(order[Math.max(0, i - 1)]); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); AP.panel.set(order[(i + 1) % 3]); }
      });
      // Am Inhalt ziehen: nach oben vergrössern, ganz oben nach unten verkleinern
      scroll.addEventListener('touchstart', (e) => { fromScroll = !AP.wide(); startY = e.touches[0].clientY; }, { passive: true });
      scroll.addEventListener('touchmove', (e) => {
        if (!fromScroll) return;
        const y = e.touches[0].clientY;
        if (!dragging) {
          if (y - startY > 8 && scroll.scrollTop <= 0) begin(startY);
          // Nur aus der kleinen Leiste vergrössert das Wischen das Blatt. Im halben Blatt scrollt die Liste selbst -> die Karte bleibt oben sichtbar.
          else if (startY - y > 8 && p.dataset.snap === 'peek') begin(startY);
          else if (Math.abs(y - startY) > 8) fromScroll = false;
        }
        if (dragging) { e.preventDefault(); move(y); }
      }, { passive: false });
      scroll.addEventListener('touchend', (e) => { if (dragging) end(e.changedTouches[0].clientY); fromScroll = false; });
    }
  };

  // ---------- Einstellungen ----------
  AP.settings = {
    get season() {
      const s = AP.store.get('season');
      if (s) return s;
      const m = new Date().getMonth();
      return m >= 10 || m <= 3 ? 'winter' : 'summer';
    },
    set season(v) { AP.store.set('season', v); document.body.classList.toggle('season-winter', v === 'winter'); document.body.classList.toggle('season-summer', v !== 'winter'); AP.emit('season', v); },
    get tempo() { return AP.store.get('tempo', 1); },
    set tempo(v) { AP.store.set('tempo', v); AP.emit('tempo', v); },
    // Können: 1 Einsteiger, 2 geübt, 3 erfahren
    get level() { const l = AP.store.get('level', 2); return l === 1 || l === 3 ? l : 2; },
    get levelSet() { return AP.store.get('level', null) != null; }, // false = nie etwas angegeben, dann vorsichtig einstufen
    set level(v) { AP.store.set('level', v); AP.emit('level', v); },
    get origin() { return AP.store.get('origin', null); },
    set origin(v) { AP.store.set('origin', v); AP.emit('origin', v); }
  };
})();
