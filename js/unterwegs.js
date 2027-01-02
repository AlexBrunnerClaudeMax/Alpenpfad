/* Unterwegs: Höhenprofil mit dem eigenen Standort, nächste Steigung und die Meldung oben am Handy.
   Die Höhen kommen aus dem Höhenmodell der Route, nicht aus dem ungenauen GPS. */
(function () {
  'use strict';
  const AP = window.AP, U = (AP.unterwegs = {}), W = 340, H = 92, T0 = 20, B0 = 76, nf = (n) => AP.fmtNum(Math.round(n)), dist = (m) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
  // Steigungen und Abstiege ab 40 m, kleine Gegenwellen bis 15 m zählen nicht als Ende
  U.climbs = (cum, el) => {
    const o = []; let i = 0; const n = el.length; if (n < 3) return o;
    while (i < n - 1) { let dir = 0, top = i, j = i + 1; for (; j < n; j++) { const d = el[j] - el[i]; if (!dir) { if (Math.abs(d) < 15) { continue; } dir = Math.sign(d); top = j; continue; } if ((el[j] - el[top]) * dir > 0) top = j; else if ((el[top] - el[j]) * dir > 15) break; } if (!dir) break; let a = i; for (let k = i; k < top; k++) if ((el[k] - el[a]) * dir < 0 || (Math.abs(el[k] - el[a]) < 3 && k > a)) a = k; if (Math.abs(el[top] - el[a]) >= 40) o.push({ a: cum[a], b: cum[top], up: el[top] - el[a] }); i = Math.max(top, i + 1); }
    return o;
  };
  const at = (cum, el, m) => { let a = 0, b = cum.length - 1; while (b - a > 1) { const k = (a + b) >> 1; if (cum[k] <= m) a = k; else b = k; } const f = Math.max(0, Math.min(1, (m - cum[a]) / Math.max(1e-6, cum[b] - cum[a]))); return el[a] + (el[b] - el[a]) * f; };
  // Einmal pro Tour rechnen: 120 gleich lange Stücke mit Höhe und Steilheit
  const prep = (S) => {
    if (S._u && S._u.el === S.el) return S._u; const { cum, el } = S, tot = cum[cum.length - 1], n = 120, h = []; for (let i = 0; i <= n; i++) h.push(at(cum, el, (tot * i) / n)); const lo = Math.min(...el), hi = Math.max(...el), sp = Math.max(60, hi - lo), X = (m) => (m / tot) * W, Y = (v) => B0 - ((v - lo) / sp) * (B0 - T0), st = tot / n, w = Math.max(1, Math.round(75 / st));
    const grade = h.map((_, i) => { const a = Math.max(0, i - w), b = Math.min(n, i + 1 + w); return Math.abs((h[b] - h[a]) / ((b - a) * st)); }), k = h.indexOf(Math.max(...h)); return (S._u = { el, tot, n, h, lo, hi, X, Y, grade, top: (tot * k) / n, cl: U.climbs(cum, el) });
  };
  // Was kommt als Nächstes? Ein kurzer Satz
  U.next = (S, done) => {
    const u = prep(S), c = u.cl.find((q) => q.b > done + 30); if (!c) return ''; const wo = (q) => (q.up > 0 ? 'hinauf' : 'hinab');
    if (c.a <= done + 30) { const r = Math.abs(at(S.cum, S.el, c.b) - at(S.cum, S.el, done)); return r >= 15 ? `Jetzt noch ${nf(Math.max(10, Math.round(r / 10) * 10))} m ${wo(c)} auf ${dist(c.b - done)}` : ''; }
    return `In ${dist(c.a - done)}: ${nf(Math.round(Math.abs(c.up) / 10) * 10)} m ${wo(c)} auf ${dist(c.b - c.a)}`;
  };
  const poly = (u, a, b) => { const p = [[u.X(a), B0 + 0.5], [u.X(a), u.Y(iH(u, a))]], st = u.tot / u.n; for (let i = Math.ceil(a / st + 1e-6); i * st < b; i++) p.push([u.X(i * st), u.Y(u.h[i])]); p.push([u.X(b), u.Y(iH(u, b))], [u.X(b), B0 + 0.5]); return p.map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' '); };
  const iH = (u, m) => { const q = (m / u.tot) * u.n, i = Math.min(u.n - 1, Math.max(0, Math.floor(q))); return u.h[i] + (u.h[i + 1] - u.h[i]) * Math.min(1, q - i); };
  const col = (g) => (g > 0.35 ? 's3' : g > 0.2 ? 's2' : 's1');
  // S = { cum, el, water }, done in Metern (null = noch nicht auf der Route)
  U.profile = (S, done) => {
    if (!S?.el || !S.cum || S.el.length !== S.cum.length || S.el.some((v) => !Number.isFinite(v))) return ''; const u = prep(S), d = Math.max(0, Math.min(u.tot, done || 0)), st = u.tot / u.n; let s = '';
    for (let i = Math.floor(d / st); i < u.n; ) { const k = col(u.grade[i]); let j = i + 1; while (j < u.n && col(u.grade[j]) === k) j++; const a = Math.max(d, i * st), b = j * st; if (b > a) s += `<polygon class="${k}" points="${poly(u, a, b)}"/>`; i = j; }
    if (d > 1) s += `<polygon class="s0" points="${poly(u, 0, d)}"/>`; let l = ''; for (let i = 0; i <= u.n; i++) l += `${i ? 'L' : 'M'}${u.X(i * st).toFixed(1)} ${u.Y(u.h[i]).toFixed(1)}`; s += `<path class="ln" d="${l}"/>`;
    for (const w of S.water || []) if (w.at > d) s += `<circle class="wa" cx="${u.X(w.at).toFixed(1)}" cy="${(u.Y(iH(u, w.at)) + 7).toFixed(1)}" r="2.6"/>`;
    const tx = (x, y, t, c = '') => `<text class="${c}" x="${Math.max(2, Math.min(W - 2, x)).toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${x < 34 ? 'start' : x > W - 34 ? 'end' : 'middle'}">${t}</text>`, hx = u.X(u.top), X = u.X(d), Yd = u.Y(iH(u, d)), hh = iH(u, d), near = Math.abs(hx - X) < 62;
    s += `<path class="tick" d="M${hx.toFixed(1)} ${(T0 - 5).toFixed(1)}V${(u.Y(u.hi) - 1).toFixed(1)}"/>`; if (!near || done == null) s += tx(hx, 11, `${nf(u.hi)} m`); if (done != null) s += `<path class="me-l" d="M${X.toFixed(1)} 14V${B0}"/><circle class="me-h" cx="${X.toFixed(1)}" cy="${Yd.toFixed(1)}" r="8"/><circle class="me" cx="${X.toFixed(1)}" cy="${Yd.toFixed(1)}" r="5"/>${tx(X, 11, `${nf(hh)} m`, 'me-t')}`;
    s += tx(0, H - 3, '0 km', 'k') + tx(W, H - 3, `${(u.tot / 1000).toFixed(1)} km`, 'k'); const nx = done == null ? '' : U.next(S, d), pct = Math.round((d / u.tot) * 100);
    return `<div class="up-p" role="img" aria-label="Höhenprofil: ${done == null ? '' : `${pct} % geschafft, du bist auf ${nf(hh)} m. `}Höchster Punkt ${nf(u.hi)} m."><svg viewBox="0 0 ${W} ${H}">${s}</svg></div><div class="up-i"><b class="num">${done == null ? dist(u.tot) : `${pct} % geschafft`}</b><span>${nx}</span></div>`;
  };
  // Finger auf dem Profil: zeigt Kilometer und Höhe und die Stelle auf der Karte
  U.touch = (box, get, cs) => {
    if (box._ut) return; box._ut = 1; let on = false, t = 0;
    const mv = (e) => { const p = box.querySelector('.up-p'), S = get(); if (!p || !S?._u) return; const r = p.getBoundingClientRect(), u = S._u, m = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * u.tot, c = cs(); let q = p.querySelector('.up-c'); if (!q) { q = document.createElement('i'); q.className = 'up-c'; p.appendChild(q); } q.style.left = `${(m / u.tot) * 100}%`; const sp = box.querySelector('.up-i span'); if (sp) sp.textContent = `km ${(m / 1000).toFixed(1)}: ${nf(iH(u, m))} m`; if (c?.length > 1) AP.map.setData('recpt', AP.map.fc([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: AP.data.along(c, m / u.tot, S.cum) } }])); };
    const end = () => { if (!on) return; on = false; clearTimeout(t); t = setTimeout(() => { box._h = ''; box.querySelector('.up-c')?.remove(); AP.map.setData('recpt', AP.map.fc([])); }, 2500); };
    box.addEventListener('pointerdown', (e) => { if (!e.target.closest('.up-p')) return; on = true; clearTimeout(t); mv(e); try { box.setPointerCapture(e.pointerId); } catch {} }); box.addEventListener('pointermove', (e) => on && mv(e)); box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end); U.held = () => on;
  };
  // Geschafftes Stück der Route auf der Karte grau zeichnen
  let doneK = '';
  U.onMap = (c, cum, done) => { const k = c && done > 5 ? `${c.length}:${Math.round(done / 15)}` : ''; if (k === doneK) return; doneK = k; if (!k) return AP.map.setData('rdone', AP.map.fc([])); const o = []; for (let i = 0; i < c.length && cum[i] < done; i++) o.push([c[i][0], c[i][1]]); const e = AP.data.along(c, done / cum[cum.length - 1], cum); if (e) o.push([e[0], e[1]]); AP.map.setData('rdone', AP.map.fc(o.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: o } }] : [])); };
  U.clear = () => { doneK = ''; AP.map.setData('rdone', AP.map.fc([])); AP.map.setData('recpt', AP.map.fc([])); U.web(null); };

  // ---------- Meldung des Browsers, wenn die App nicht im Vordergrund ist (in der Android-App macht das der Aufnahme-Dienst) ----------
  let shown = '';
  const can = () => !AP.isNative && 'Notification' in window && 'serviceWorker' in navigator;
  U.askWeb = () => { if (can() && Notification.permission === 'default' && !AP.store.get('meldFrag', false)) { AP.store.set('meldFrag', true); try { Notification.requestPermission()?.catch?.(() => {}); } catch {} } };
  U.web = async (m) => {
    if (!can() || Notification.permission !== 'granted') return; const k = m && document.hidden ? `${m.title}|${m.body}` : ''; if (k === shown) return; shown = k;
    try { const r = await navigator.serviceWorker.getRegistration(); if (!r) return; if (!k) { for (const n of await r.getNotifications({ tag: 'aufnahme' })) n.close(); return; } await r.showNotification(AP.i18n.t(m.title), { body: AP.i18n.t(m.body), tag: 'aufnahme', silent: true, requireInteraction: true, icon: './icons/icon-192.png', data: { rec: 1 } }); } catch (e) { console.warn('Meldung', e?.message); }
  };
})();
