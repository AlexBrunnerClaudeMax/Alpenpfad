/* AlpenPfad 2.0 – Grundbausteine */
(function () {
  'use strict';
  const AP = (window.AP = window.AP || {});
  AP.isApk = location.host === 'appassets.androidplatform.net';
  AP.VERSION = '3.8.0';

  AP.$ = (sel, root = document) => root.querySelector(sel);
  AP.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  AP.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Formatierung ----------
  AP.fmtMin = (min) => {
    if (!Number.isFinite(min)) return '–';
    min = Math.round(min);
    const h = Math.floor(min / 60), m = min % 60;
    if (!h) return `${m} min`;
    return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
  };
  AP.fmtNum = (n) => (Number.isFinite(n) ? Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "'") : '–');
  AP.fmtKm = (km) => (km < 10 ? km.toFixed(1) : Math.round(km)) + ' km';
  AP.fmtTime = (d) => new Date(d).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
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
    set(k, v) { try { localStorage.setItem('ap2_' + k, JSON.stringify(v)); } catch {} }
  };

  // ---------- Netzwerk mit Cache ----------
  const mem = new Map();
  AP.fetchJSON = async (url, { ttl = 0, timeout = 15000, init } = {}) => {
    const key = url + (init?.body ? '|' + init.body : '');
    if (ttl) {
      const m = mem.get(key);
      if (m && Date.now() - m.t < ttl) return m.v;
      try {
        const raw = sessionStorage.getItem('c_' + key);
        if (raw) { const o = JSON.parse(raw); if (Date.now() - o.t < ttl) { mem.set(key, o); return o.v; } }
      } catch {}
    }
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(url, { ...(init || {}), signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const v = await r.json();
      if (ttl) {
        const o = { t: Date.now(), v };
        mem.set(key, o);
        try { sessionStorage.setItem('c_' + key, JSON.stringify(o)); } catch {}
      }
      return v;
    } finally { clearTimeout(to); }
  };

  // ---------- Ereignisse ----------
  const listeners = {};
  AP.on = (ev, fn) => ((listeners[ev] = listeners[ev] || []).push(fn));
  AP.off = (ev, fn) => { const a = listeners[ev] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
  AP.once = (ev, fn) => { const w = (d) => { AP.off(ev, w); fn(d); }; AP.on(ev, w); };
  AP.emit = (ev, data) => (listeners[ev] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });

  // ---------- Toast & Modal ----------
  let toastT;
  AP.toast = (msg, ms = 2600) => {
    const t = AP.$('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.add('hidden'), ms);
  };
  AP.modal = (html, onMount) => {
    const m = AP.$('#modal'), c = AP.$('#modalCard');
    c.innerHTML = html;
    m.classList.remove('hidden');
    const esc = (e) => { if (e.key === 'Escape') close(); };
    const close = () => { m.classList.add('hidden'); c.innerHTML = ''; document.removeEventListener('keydown', esc); };
    document.addEventListener('keydown', esc);
    m.onclick = (e) => { if (e.target === m) close(); };
    AP.$$('[data-close]', c).forEach((b) => (b.onclick = close));
    onMount && onMount(c, close);
    return close;
  };
  AP.haptic = (ms = 8) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };

  // ---------- Panel (Blatt) ----------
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
      // Sichtbare Höhe = Unterkante Tableiste minus Oberkante des Blatts; gezogen wird nur per transform
      const PH = () => p.offsetHeight;
      let raf = 0, lastY = 0;
      const begin = (y) => { dragging = true; startY = y; startT = performance.now(); baseH = PH() - (new DOMMatrix(getComputedStyle(p).transform).m42 || 0); p.classList.add('dragging'); };
      const move = (y) => {
        if (!dragging) return;
        lastY = y;
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; const h = Math.max(90, Math.min(PH(), baseH - (lastY - startY))); p.style.transform = `translate3d(0, ${PH() - h}px, 0)`; });
      };
      const end = (y) => {
        if (!dragging) return;
        dragging = false;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        const F = PH(), h = baseH - (y - startY), v = (y - startY) / Math.max(1, performance.now() - startT);
        let snap;
        if (v < -0.5) snap = baseH > F * 0.7 ? 'full' : baseH > 200 ? 'full' : 'half';
        else if (v > 0.5) snap = baseH > F * 0.7 ? 'half' : 'peek';
        else snap = [['full', F], ['half', F * 0.55], ['peek', 128]].reduce((a, b) => (Math.abs(b[1] - h) < Math.abs(a[1] - h) ? b : a))[0];
        p.classList.remove('dragging');
        p.style.transform = '';
        AP.panel.set(snap);
      };
      grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); begin(e.clientY); });
      grip.addEventListener('pointermove', (e) => move(e.clientY));
      grip.addEventListener('pointerup', (e) => end(e.clientY));
      grip.addEventListener('pointercancel', (e) => end(e.clientY));
      // Am Inhalt ziehen: nach oben vergrössern, ganz oben nach unten verkleinern
      scroll.addEventListener('touchstart', (e) => { fromScroll = window.innerWidth < 900; startY = e.touches[0].clientY; }, { passive: true });
      scroll.addEventListener('touchmove', (e) => {
        if (!fromScroll) return;
        const y = e.touches[0].clientY;
        if (!dragging) {
          if (y - startY > 8 && scroll.scrollTop <= 0) begin(startY);
          else if (startY - y > 8 && p.dataset.snap !== 'full') begin(startY);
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
    get origin() { return AP.store.get('origin', null); },
    set origin(v) { AP.store.set('origin', v); AP.emit('origin', v); }
  };
})();
