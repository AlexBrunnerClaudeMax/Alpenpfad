/* Logbuch: alle gemachten Touren (GPS, GPX, von Hand). Liegt in der IndexedDB des Geräts, ein Eintrag pro Tour,
   damit auch viele Touren und Fotos Platz haben. Im Speicher bleibt eine Liste, darum ist LB.all() sofort da.
   Geht die IndexedDB nicht, schreibt das Logbuch wie früher in den kleinen Speicher (ap2_trkHistory). */
(function () {
  'use strict';
  const AP = window.AP;
  const LB = (AP.logbook = {});
  const OLD = 'trkHistory', DB = 'ap2-logbuch', ST = 'touren';
  let mem = [], db = null;
  LB.year = null; // gewähltes Jahr in Sammlung und Erfolgen, 0 = alle Jahre

  LB.KINDS = [['hike', 'Wandern'], ['alpin', 'Bergtour'], ['winterhike', 'Winterwandern'], ['snowshoe', 'Schneeschuh'], ['skitour', 'Skitour'], ['run', 'Laufen'], ['bike', 'Velo'], ['other', 'Anderes']];
  LB.kindName = (k) => LB.KINDS.find((x) => x[0] === k)?.[1] || '';
  LB.kindOf = (t) => (!t ? '' : LB.kindName(t.kind) ? t.kind : t.winter ? 'winterhike' : 'hike');
  LB.srcName = (it) => (it.src === 'GPX' ? 'GPX' : it.src === 'hand' ? 'Von Hand' : 'GPS');

  // ---------- Prüfen und Ordnen ----------
  const n0 = (x, max) => (Number.isFinite(+x) ? Math.min(max, Math.max(0, +x)) : 0);
  const okLL = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  // Einträge aus Dateien und Sicherungen nie ungeprüft übernehmen (Bilder nur als eingebettetes Bild)
  LB.clean = (x) => {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !/^[\w-]{1,60}$/.test(x.id) || !Number.isFinite(+x.start)) return null;
    const pts = Array.isArray(x.pts) ? x.pts.filter(okLL).map((p) => [p[0], p[1], Number.isFinite(p[2]) ? p[2] : null, Number.isFinite(p[3]) ? p[3] : null, ...(p[4] === 'g' ? ['g'] : [])]) : [];
    return {
      id: x.id, key: typeof x.key === 'string' ? x.key.slice(0, 80) : null, name: String(x.name || 'Tour').slice(0, 80), kind: LB.kindName(x.kind) ? x.kind : '',
      start: +x.start, end: Number.isFinite(+x.end) ? +x.end : +x.start, km: +n0(x.km, 1000).toFixed(2), up: Math.round(n0(x.up, 20000)), min: Math.round(n0(x.min, 60 * 24 * 30)),
      pts: pts.length > 1 ? pts : [], photoLocs: (Array.isArray(x.photoLocs) ? x.photoLocs : []).slice(0, 6).map((q) => (okLL(q) ? [q[0], q[1]] : null)), s: okLL(x.s) ? [x.s[0], x.s[1]] : null, note: String(x.note || '').slice(0, 500),
      photos: (Array.isArray(x.photos) ? x.photos : []).filter((p) => typeof p === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p)).slice(0, 6),
      src: ['GPX', 'hand'].includes(x.src) ? x.src : '', noTime: !!x.noTime, timeHand: !!x.timeHand
    };
  };
  const sort = () => mem.sort((a, b) => (b.start || 0) - (a.start || 0));

  // ---------- Speicher ----------
  const open = () => new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('keine IndexedDB'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(ST)) r.result.createObjectStore(ST, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blockiert'));
    setTimeout(() => rej(new Error('keine Antwort')), 6000);
  });
  const tx = (mode, fn) => new Promise((res, rej) => {
    const t = db.transaction(ST, mode), q = fn(t.objectStore(ST));
    t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error || new Error('Speicher voll'));
  });
  const small = () => AP.store.set(OLD, mem);

  LB.ready = async () => {
    const old = AP.store.get(OLD, null), had = Array.isArray(old);
    mem = (had ? old : []).map(LB.clean).filter(Boolean);
    // Ganz alte Version: nur die letzte Spur war gespeichert
    if (!had && !AP.store.get('lbInit', false)) {
      const d = AP.store.get('trkDone', null);
      if (d?.pts?.length > 1) { const it = LB.fromTrack(d); if (it) mem.push(it); }
    }
    sort();
    try {
      db = await open();
      db.onversionchange = () => { db.close(); db = null; };
      const have = (await tx('readonly', (s) => s.getAll())) || [], ids = new Set(have.map((x) => x.id));
      const move = mem.filter((x) => !ids.has(x.id));
      if (move.length) {
        await tx('readwrite', (s) => { move.forEach((x) => s.put(x)); });
        // Erst löschen, wenn wirklich alles angekommen ist
        const now = new Set((await tx('readonly', (s) => s.getAllKeys())) || []);
        if (!move.every((x) => now.has(x.id))) throw new Error('Umzug unvollständig');
      }
      if (had) AP.store.set(OLD, []);
      const known = new Set(ids); // in der Zwischenzeit neu Dazugekommenes behalten
      mem = have.concat(mem.filter((x) => !known.has(x.id)));
    } catch (e) { console.warn('Logbuch ohne Datenbank:', e?.message); db = null; }
    AP.store.set('lbInit', true);
    sort();
    AP.emit('logbook');
    return true;
  };

  LB.all = () => mem;
  LB.get = (id) => mem.find((x) => x.id === id) || null;
  LB.newId = () => 'h_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // Liefert true nur, wenn der Eintrag wirklich gespeichert ist. Sonst bleibt der alte Stand
  LB.put = async (raw) => {
    const it = LB.clean(raw); if (!it) return false;
    await LB.started;
    const at = mem.findIndex((x) => x.id === it.id), before = at >= 0 ? mem[at] : null;
    if (at >= 0) mem[at] = it; else mem.push(it);
    sort();
    let ok = false;
    try { if (db) { await tx('readwrite', (s) => s.put(it)); ok = true; } } catch (e) { console.warn('Logbuch', e?.message); }
    if (!ok && !db) ok = small();
    if (!ok) { const i = mem.indexOf(it); if (before) mem[i] = before; else mem.splice(i, 1); }
    else { AP.store.set('lbAt', Date.now()); navigator.storage?.persist?.().catch(() => {}); }
    return ok;
  };
  LB.del = async (id) => {
    await LB.started;
    const at = mem.findIndex((x) => x.id === id); if (at < 0) return null;
    const [it] = mem.splice(at, 1);
    try { if (db) await tx('readwrite', (s) => s.delete(id)); else if (!small()) throw new Error('Speicher'); }
    catch { mem.push(it); sort(); return null; }
    AP.store.set('lbAt', Date.now());
    return it;
  };
  // Aus einer Datei oder Sicherung dazulegen, nichts überschreiben
  LB.merge = async (list) => {
    await LB.started;
    let n = 0, fail = 0;
    for (const x of Array.isArray(list) ? list : []) { const c = LB.clean(x); if (!c || LB.get(c.id) || LB.twin(c)) continue; (await LB.put(c)) ? n++ : fail++; }
    if (fail) throw new Error(`${fail} ${fail === 1 ? 'Tour hatte' : 'Touren hatten'} auf diesem Gerät keinen Platz mehr.`);
    return n;
  };
  // Gleiche Tour schon da? Startzeit auf zwei Minuten und Länge auf 3 % gleich
  LB.twin = (x) => mem.find((y) => y.id !== x.id && Math.abs(y.start - x.start) < 120e3 && Math.abs(y.km - x.km) <= Math.max(0.1, x.km * 0.03) && (y.src === x.src || (y.pts?.length > 1 && x.pts?.length > 1))) || null;

  LB.fromTrack = (rec, extra = {}) => {
    const MT = AP.mytour, p = rec?.pts; if (!p || p.length < 2) return null;
    const t0 = p[0][3] || rec.start || Date.now(), t1 = p[p.length - 1][3] || Date.now();
    return LB.clean({ id: 'h_' + t0.toString(36), key: rec.key || null, name: rec.name || 'Freie Tour', kind: LB.kindOf(rec.key && AP.data?.get?.(rec.key)), start: t0, end: t1, km: MT.trackKm(p), up: MT.trackClimb(p), min: Math.max(1, Math.round((t1 - t0 - AP.rec.pauseMs(p)) / 60e3)), pts: p, photos: [], src: '', ...extra });
  };
  // Aufzeichnung beendet. Wurde die gleiche Spur weitergeschrieben, wird der Eintrag ergänzt statt doppelt angelegt
  LB.addTrack = async (rec) => {
    const it = LB.fromTrack(rec); if (!it) return null;
    const old = LB.get(it.id) || mem.find((x) => !x.src && x.start === it.start && x.key === it.key);
    if (old) Object.assign(it, { id: old.id, name: old.name, kind: old.kind || it.kind, note: old.note, photos: old.photos, photoLocs: old.photoLocs });
    return (await LB.put(it)) ? it : null;
  };

  // ---------- Jahre und Zahlen ----------
  const yr = (x) => new Date(x.start).getFullYear();
  LB.thisYear = () => new Date().getFullYear();
  LB.years = () => [...new Set([LB.thisYear(), ...mem.map(yr)])].sort((a, b) => b - a);
  LB.sel = () => (LB.year == null ? LB.thisYear() : LB.year);
  LB.of = (y) => (y ? mem.filter((x) => yr(x) === y) : mem.slice());
  LB.sum = (l) => l.reduce((a, x) => ({ n: a.n + 1, km: a.km + (x.km || 0), up: a.up + (x.up || 0), min: a.min + (x.min || 0) }), { n: 0, km: 0, up: 0, min: 0 });
  LB.months = (y) => Array.from({ length: 12 }, (_, m) => ({ lbl: new Date(y, m, 1).toLocaleDateString('de-CH', { month: 'short' }).replace('.', ''), full: new Date(y, m, 1).toLocaleDateString('de-CH', { month: 'long' }), ...LB.sum(mem.filter((x) => { const d = new Date(x.start); return d.getFullYear() === y && d.getMonth() === m; })) }));
  LB.byKind = (l) => LB.KINDS.map(([k, n]) => ({ k, n, ...LB.sum(l.filter((x) => (x.kind || 'other') === k)) })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  LB.dur = (min) => (!min ? 'Dauer offen' : min < 60 ? `${min} min` : AP.fmtMin(min));

  // ---------- Von Hand eintragen und bearbeiten ----------
  // it = bestehender Eintrag, pre = Vorschlag (z. B. aus einer Tour im Katalog)
  LB.edit = (it, pre, cb) => {
    const x = it || { name: '', kind: 'hike', start: Date.now(), km: '', up: '', min: 0, note: '', ...(pre || {}) };
    const gps = !!it && it.src !== 'hand' && !it.noTime && !it.timeHand, meas = !!it && it.src !== 'hand'; // Gemessenes bleibt, wie es gemessen ist
    const box = (id, lbl, html) => `<div class="pl-name-box"><label class="pl-name-lbl" for="${id}">${lbl}</label>${html}</div>`;
    let kind = x.kind || '';
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">${it ? 'Tour bearbeiten' : 'Tour eintragen'}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      ${pre?.key && !it ? '<p class="muted lb-hint">Länge und Aufstieg kommen aus der App. Die Dauer ist die gerechnete Gehzeit. Passe alles an, was bei dir anders war.</p>' : it?.noTime ? '<p class="muted lb-hint">In der GPX-Datei stehen keine Zeiten. Trag bitte Datum und Dauer ein.</p>' : ''}
      <div class="lb-form">
        ${box('lbName', 'Name der Tour', `<input id="lbName" class="pl-name-in" maxlength="80" value="${AP.esc(x.name)}" placeholder="z. B. Hüenerchopf" />`)}
        <div class="pl-name-box"><span class="pl-name-lbl" id="lbKindL">Art</span><div class="chips" role="group" aria-labelledby="lbKindL" style="margin-top:4px">${LB.KINDS.map(([k, n]) => `<button type="button" class="chip sm ${k === kind ? 'on' : ''}" aria-pressed="${k === kind}" data-k="${k}">${n}</button>`).join('')}</div></div>
        ${gps ? '' : `<div class="lb-two">${box('lbDate', 'Datum', `<input id="lbDate" class="pl-name-in" type="date" max="${AP.isoDate(new Date())}" value="${AP.isoDate(new Date(x.start))}" />`)}
        <div class="pl-name-box"><span class="pl-name-lbl">Dauer</span><div class="row lb-dur"><input id="lbH" class="pl-name-in" type="number" inputmode="numeric" min="0" max="700" value="${x.min ? Math.floor(x.min / 60) : ''}" aria-label="Stunden" /><span>h</span><input id="lbM" class="pl-name-in" type="number" inputmode="numeric" min="0" max="59" value="${x.min ? x.min % 60 : ''}" aria-label="Minuten" /><span>min</span></div></div></div>`}
        ${meas ? '' : `<div class="lb-two">${box('lbKm', 'Länge in km', `<input id="lbKm" class="pl-name-in" inputmode="decimal" maxlength="6" value="${x.km === '' ? '' : +(+x.km).toFixed(1)}" placeholder="z. B. 9.5" />`)}
        ${box('lbUp', 'Aufstieg in m', `<input id="lbUp" class="pl-name-in" inputmode="numeric" maxlength="5" value="${x.up === '' ? '' : Math.round(x.up)}" placeholder="z. B. 750" />`)}</div>`}
        ${box('lbNote', 'Notiz (nur für dich)', `<textarea id="lbNote" class="pl-name-in" rows="3" maxlength="500" placeholder="Verhältnisse, Begleitung, Tipps">${AP.esc(x.note || '')}</textarea>`)}
      </div>
      <p class="lb-err" id="lbErr" role="alert" hidden></p>
      <button type="button" class="btn primary block" id="lbSave" style="margin-top:12px">${AP.ic('check', 17)} Speichern</button>`, (c, close) => {
      const v = (id) => (AP.$('#' + id, c)?.value ?? '').trim(), err = (t, id) => { const e = AP.$('#lbErr', c); e.textContent = t; e.hidden = false; AP.$('#' + id, c)?.focus(); };
      AP.$$('[data-k]', c).forEach((b) => (b.onclick = () => { kind = b.dataset.k; AP.$$('[data-k]', c).forEach((q) => { const on = q === b; q.classList.toggle('on', on); q.setAttribute('aria-pressed', String(on)); }); }));
      c.oninput = () => { const e = AP.$('#lbErr', c); if (e) e.hidden = true; };
      AP.$('#lbSave', c).onclick = async (e) => {
        const btn = e.currentTarget, r = { id: LB.newId(), src: 'hand', pts: [], photos: [], key: null, ...(it || {}), ...(it ? {} : { key: pre?.key || null, s: pre?.s || null }) };
        r.name = v('lbName'); r.kind = kind; r.note = v('lbNote');
        if (!r.name) return err('Gib der Tour bitte einen Namen.', 'lbName');
        if (!meas) {
          const km = parseFloat(v('lbKm').replace(',', '.')), up = v('lbUp') === '' ? 0 : parseFloat(v('lbUp').replace(/['’\s]/g, ''));
          if (!(km > 0 && km <= 300)) return err('Die Länge muss zwischen 0.1 und 300 km liegen.', 'lbKm');
          if (!(up >= 0 && up <= 10000)) return err('Der Aufstieg muss zwischen 0 und 10’000 m liegen.', 'lbUp');
          r.km = km; r.up = up;
        }
        if (!gps) {
          const d = v('lbDate'), at = new Date(d + 'T12:00'), min = (parseInt(v('lbH'), 10) || 0) * 60 + (parseInt(v('lbM'), 10) || 0);
          if (!d || isNaN(at) || d > AP.isoDate(new Date()) || at.getFullYear() < 1950) return err('Wähle ein Datum, das nicht in der Zukunft liegt.', 'lbDate');
          if (!(min > 0)) return err('Trag bitte ein, wie lange du unterwegs warst.', 'lbH');
          if (!it || AP.isoDate(new Date(it.start)) !== d) r.start = +at;
          r.min = min; r.end = r.start + min * 60e3; r.noTime = false; r.timeHand = meas;
        }
        btn.disabled = true;
        if (!(await LB.put(r))) { btn.disabled = false; return err('Speichern ging nicht. Auf dem Gerät ist zu wenig Platz frei.', ''); }
        close(); AP.toast(it ? 'Änderung gespeichert' : `«${r.name}» steht jetzt im Logbuch`); AP.emit('logbook'); cb?.(r);
      };
    });
  };
  // «Als gemacht eintragen» auf der Tour-Seite
  LB.addTour = (t, cb) => LB.edit(null, { key: t.key, name: t.name, kind: LB.kindOf(t), km: t.km, up: t.up || 0, min: Math.round(AP.data.time(t) || 0), s: t.s || null }, cb);

  LB.start = () => (LB.started = LB.started || LB.ready());
})();
