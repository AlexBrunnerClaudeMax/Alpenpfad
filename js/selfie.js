/* Selfie für den Avatar: Kamera vorne, Gesicht wird laufend verfolgt, löst von selbst aus. Erst von vorne, dann beide Seiten.
   Alles bleibt auf dem Gerät. Die Kamera geht beim Schliessen sofort aus. */
(function () {
  'use strict';
  const AP = window.AP, S = (AP.selfie = {});
  S.can = () => !!navigator.mediaDevices?.getUserMedia;
  const STEPS = ['Von vorne', 'Erste Seite', 'Andere Seite'], RAT = 0.75;
  // Dünnes Netz über dem Gesicht: jeder vierte Punkt und die Ränder von Augen, Mund und Gesicht
  const LINES = [[10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10], [33, 160, 158, 133, 153, 144, 33], [263, 387, 385, 362, 380, 373, 263], [61, 40, 0, 270, 291, 321, 17, 91, 61], [168, 6, 195, 4], [70, 105, 107], [300, 334, 336]];

  /* Was stimmt noch nicht? f = { yaw, pitch, cx, cy, h (Gesicht im Rahmen, 0 bis 1), lum, side (Licht links gegen rechts), mouth, move }
     long: schon eine Weile am Warten, dann nicht mehr so streng. Zurück: [Hinweis, bereit] */
  S.judge = (f, step, first, long) => {
    if (!f) return ['Halte dein Gesicht in den Rahmen', false];
    if (f.h < 0.34) return ['Etwas näher', false]; if (f.h > 0.78) return ['Etwas weiter weg', false];
    if (Math.abs(f.cx - 0.5) > (step ? 0.42 : 0.14) || Math.abs(f.cy - 0.5) > (step ? 0.26 : 0.17)) return ['Gesicht in die Mitte vom Rahmen', false];
    if (f.lum < 55) return ['Zu dunkel. Geh ans Licht', false]; if (f.lum > 236) return ['Zu hell. Geh aus der Sonne', false];
    if (!step) {
      if (Math.abs(f.yaw) > 13) return ['Schau gerade in die Kamera', false]; if (Math.abs(f.roll) > 12) return ['Halte den Kopf gerade', false];
      if (f.pitch > 14) return ['Kinn etwas tiefer', false]; if (f.pitch < -32) return ['Kinn etwas höher', false];
      if (f.mouth > (long ? 0.14 : 0.045)) return ['Mund zu, ganz entspannt', false]; if (f.side > 1.75 && !long) return ['Licht kommt stark von der Seite. Dreh dich zum Licht', false];
      return f.move > 0.02 ? ['Kurz stillhalten', false] : ['Gut so, kurz stillhalten', true];
    }
    const y = Math.abs(f.yaw); if (step === 2 && first * f.yaw > 0 && y > 8) return ['Jetzt zur anderen Seite', false];
    if (y < 22) return [step === 1 ? 'Dreh den Kopf langsam zur Seite' : 'Dreh den Kopf langsam zur anderen Seite', false]; if (y > 50) return ['Etwas weniger drehen', false];
    return f.move > 0.035 ? ['Kurz stillhalten', false] : ['Gut so, kurz stillhalten', true];
  };
  const lumAt = (d, W, H, x, y) => { let s = 0, n = 0; for (let j = -3; j < 4; j++) for (let i = -3; i < 4; i++) { const X = Math.round(x * W) + i, Y = Math.round(y * H) + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const k = (Y * W + X) * 4; s += 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]; n++; } return n ? s / n : 0; };
  // Messwerte aus einem Bild: P = alle Punkte im Bild, m = Punkte im Ausschnitt
  S.measure = (cv, P, m, last) => {
    const G = AP.gesicht, W = cv.width, H = cv.height, d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, vw = Math.min(1, (H * RAT) / W), vh = Math.min(1, W / RAT / H), fit = ([x, y]) => [(x - 0.5) / vw + 0.5, (y - 0.5) / vh + 0.5];
    const top = fit(P[10]), chin = fit(P[152]), L = [50, 101, 118].reduce((s, i) => s + lumAt(d, W, H, ...P[i]), 0) / 3, R = [280, 330, 347].reduce((s, i) => s + lumAt(d, W, H, ...P[i]), 0) / 3, h = Math.hypot((chin[0] - top[0]) * RAT, chin[1] - top[1]), e = [33, 263].map((i) => P[i]), yaw = G.yaw(m);
    const c = [(top[0] + chin[0]) / 2, (top[1] + chin[1]) / 2], raw = Math.hypot((P[10][0] - P[152][0]) * W, (P[10][1] - P[152][1]) * H) || 1;
    return { yaw, pitch: G.pitch(m), roll: (Math.atan2((e[1][1] - e[0][1]) * H, (e[1][0] - e[0][0]) * W) * 180) / Math.PI, cx: c[0], cy: c[1], h, lum: (L + R) / 2, side: Math.max(L, R) / Math.max(8, Math.min(L, R)), mouth: Math.hypot((P[13][0] - P[14][0]) * W, (P[13][1] - P[14][1]) * H) / raw, move: last ? Math.hypot(c[0] - last.cx, c[1] - last.cy) + Math.abs(yaw - last.yaw) / 200 : 1 };
  };

  /* Öffnet die Kamera in host. Zurück: { front: { cv, pts }, sides: [Bild] }, 'datei' (lieber ein Foto wählen) oder null */
  S.open = (host) => new Promise((done) => {
    const FT = AP.avfoto, G = AP.gesicht, el = document.createElement('div'), opener = document.activeElement, rest = [...host.children]; let stream = null, on = true, pts = null, step = 0, hold = 0, last = null, lastT = 0, t0 = 0, front = null, first = 0, say = '', same = 0, lost = 0; const sides = [];
    el.className = 'sf'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Selfie für deinen Avatar');
    el.innerHTML = `<div class="sf-head"><button type="button" class="sf-x" id="sfNo" aria-label="Kamera schliessen">${AP.ic('close', 22)}</button><ol class="sf-steps">${STEPS.map((t, i) => `<li data-i="${i}"><i></i>${t}</li>`).join('')}</ol></div>
      <div class="sf-view"><video id="sfV" playsinline muted autoplay></video><canvas id="sfC"></canvas><svg viewBox="0 0 75 100" aria-hidden="true"><path class="sf-dim" fill-rule="evenodd" d="M0 0H75V100H0Z M37.5 14 C55 14 63 30 63 47 C63 68 51 84 37.5 84 C24 84 12 68 12 47 C12 30 20 14 37.5 14Z"/><path class="sf-o" d="M37.5 14 C55 14 63 30 63 47 C63 68 51 84 37.5 84 C24 84 12 68 12 47 C12 30 20 14 37.5 14Z"/><path class="sf-p" pathLength="100" d="M37.5 14 C55 14 63 30 63 47 C63 68 51 84 37.5 84 C24 84 12 68 12 47 C12 30 20 14 37.5 14Z"/></svg><div class="sf-flash"></div><p class="sf-say" id="sfSay" role="status">Kamera wird gestartet …</p></div>
      <div class="sf-foot"><button type="button" class="btn" id="sfFile">${AP.ic('image', 17)} Foto wählen</button><button type="button" class="btn primary" id="sfShot" disabled>Auslösen</button><button type="button" class="btn hidden" id="sfSkip">Ohne Seiten weiter</button></div><p class="sf-note">Die App liest daraus Gesicht, Haare und Bart für deinen Avatar. Die Bilder bleiben auf diesem Gerät.</p>`;
    const place = () => { el.style.bottom = host.style.paddingBottom || '0px'; }; place(); addEventListener('resize', place); rest.forEach((x) => (x.inert = true)); host.appendChild(el);
    const V = AP.$('#sfV', el), C = AP.$('#sfC', el), ring = AP.$('.sf-p', el), btn = AP.$('#sfShot', el), work = document.createElement('canvas'), tell = (t) => { if (t !== say) { say = t; AP.$('#sfSay', el).textContent = t; } };
    const mark = () => { AP.$$('.sf-steps li', el).forEach((l, i) => { l.className = i < step ? 'ok' : i === step ? 'on' : ''; l.toggleAttribute('aria-current', i === step); }); AP.$('#sfSkip', el).classList.toggle('hidden', !step); AP.$('#sfFile', el).classList.toggle('hidden', !!step); };
    const end = (r) => { if (!on) return; on = false; stream?.getTracks().forEach((t) => t.stop()); V.srcObject = null; removeEventListener('resize', place); document.removeEventListener('keydown', onKey, true); document.removeEventListener('visibilitychange', hid); rest.forEach((x) => (x.inert = false)); el.remove(); AP.layerDone?.(esc); if (opener?.isConnected) opener.focus({ preventScroll: true }); done(r); };
    const esc = () => end(null), onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); esc(); } }, hid = () => { if (document.hidden) end(front ? { front, sides } : null); }; AP.layerPush?.(esc); document.addEventListener('keydown', onKey, true); document.addEventListener('visibilitychange', hid);
    AP.$('#sfNo', el).onclick = () => end(null); AP.$('#sfFile', el).onclick = () => end('datei'); AP.$('#sfSkip', el).onclick = () => end({ front, sides }); mark(); AP.$('#sfNo', el).focus({ preventScroll: true });
    const grab = (w) => { const c = document.createElement('canvas'), W = V.videoWidth, H = V.videoHeight, k = w ? Math.min(1, w / Math.max(W, H)) : 1; c.width = Math.round(W * k); c.height = Math.round(H * k); c.getContext('2d', { willReadFrequently: true }).drawImage(V, 0, 0, c.width, c.height); return c; };
    const snap = (f) => {
      if (!on || !pts) return; const full = grab(1280), t = FT.track(full, pts, 2); if (!t) { tell('Das Gesicht war nicht klar. Nochmal'); hold = 0; return; }
      el.classList.remove('sf-snap'); void el.offsetWidth; el.classList.add('sf-snap'); AP.haptic?.(18); hold = 0; last = null;
      if (!step) front = { cv: full, pts: t.pts }; else { const o = FT.face2(full, t.at); o._n = 'c' + Date.now().toString(36) + step; sides.push(o); first = Math.sign(f?.yaw || G.yaw(t.m.p)); }
      if (++step > 2) { setTimeout(() => end({ front, sides }), 350); return; } mark();
    };
    btn.onclick = () => snap(last);
    const paint = (P, ok) => { const W = (C.width = work.width), H = (C.height = work.height), x = C.getContext('2d'); if (!P) return; x.lineWidth = Math.max(1, W / 420); x.strokeStyle = ok ? 'rgba(120,255,190,.95)' : 'rgba(255,255,255,.75)'; x.fillStyle = x.strokeStyle; x.beginPath(); for (const L of LINES) L.forEach((i, k) => x[k ? 'lineTo' : 'moveTo'](P[i][0] * W, P[i][1] * H)); x.stroke(); const r = W / 480; for (let i = 0; i < 468; i += 4) x.fillRect(P[i][0] * W - r, P[i][1] * H - r, 2 * r, 2 * r); };
    const tick = () => {
      if (!on || step > 2) return; if (!el.isConnected) { end(null); return; } const now = performance.now(); let f = null, P = null;
      if (V.videoWidth && V.readyState > 1) {
        const k = Math.min(1, 480 / Math.max(V.videoWidth, V.videoHeight)); work.width = Math.round(V.videoWidth * k); work.height = Math.round(V.videoHeight * k); work.getContext('2d', { willReadFrequently: true }).drawImage(V, 0, 0, work.width, work.height);
        if (!pts) pts = G.seek(work, true)?.pins || null; const t = pts && FT.track(work, pts, 1);
        if (t) { lost = 0; const q = []; for (let i = 0; i < 468; i++) q.push([t.m.p[i * 3], t.m.p[i * 3 + 1]]); P = FT.back2(work, t.at, q); pts = t.pts; f = S.measure(work, P, t.m.p, last); } else if (++lost > 1 || !pts) pts = null;
        const [h, ok] = S.judge(f, step, first, t0 && now - t0 > 5000); if (f && !t0) t0 = now; same = h === say ? 0 : same + 1; if (same > 1 || ok || !f) { tell(h); same = 0; }
        hold = ok ? hold + Math.min(400, now - lastT) : Math.max(0, hold - 250); const need = step ? 350 : 800; ring.style.strokeDashoffset = 100 - Math.min(100, (hold / need) * 100); el.classList.toggle('sf-ok', ok); btn.disabled = !f || (step > 0 && Math.abs(f.yaw) < 14); paint(P, ok); last = f; lastT = now; if (ok && hold >= need) snap(f);
      }
      setTimeout(tick, Math.max(16, Math.min(120, (performance.now() - now) * 0.35)));
    };
    const fail = (e) => { el.classList.add('sf-bad'); btn.classList.add('hidden'); tell(e?.name === 'NotAllowedError' ? 'Die Kamera ist für die App gesperrt. Erlaube sie in den Einstellungen vom Browser oder Handy, oder wähle ein Foto.' : e?.name === 'NotFoundError' ? 'Hier gibt es keine Kamera. Wähle ein Foto.' : 'Die Kamera startet nicht. Wähle ein Foto.'); AP.$('#sfFile', el).classList.add('primary'); AP.$('#sfFile', el).focus(); };
    if (!S.can()) { fail(); return; }
    Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false }), G.load()]).then(async ([s]) => { stream = s; if (!on) { s.getTracks().forEach((t) => t.stop()); return; } V.srcObject = s; await V.play().catch(() => {}); tell('Halte dein Gesicht in den Rahmen'); lastT = performance.now(); setTimeout(tick, 120); }, (e) => on && fail(e));
  });
})();
