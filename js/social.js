/* Konto, Freunde, geteilte Touren und verschlüsselte Sicherung. Alles freiwillig, die App läuft ganz ohne.
   Kein Name, keine E-Mail, kein Passwort nötig ausser dem, was man selbst eingibt. Das Gerät erzeugt einen Kontoschlüssel:
   Damit meldet man sich auf einem anderen Gerät an, und damit wird die Sicherung verschlüsselt. Der Server kennt ihn nicht.
   Server: netlify/functions/profil.mjs. Ist er nicht erreichbar, sagt die Seite das und zeigt den letzten Stand. */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.social = {});
  const ACC = 'konto', DATA = 'kontoStand', CLOUD = 'https://alpenpfad-schweiz.netlify.app/api/profil';
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', CODE = /^ALPS-[A-HJ-NP-Z2-9]{6}$/;
  const FAKE = ['f_lukas', 'f_nina', 'f_marco', 'f_sarah']; // erfundene Beispiel-Freunde aus 4.5
  const esc = (x) => AP.esc(x);

  // ---------- Umzug aus 4.5: erfundene Freunde weg, selbst eingetragene Namen bleiben als Notiz ----------
  (() => {
    const old = AP.store.get('userFriends', null);
    if (Array.isArray(old)) {
      const mine = old.filter((f) => f && !FAKE.includes(f.id) && f.name).map((f) => ({ id: String(f.id), name: String(f.name).slice(0, 40), handle: String(f.handle || '').slice(0, 30) }));
      if (mine.length !== old.length || old.some((f) => f && 'tours' in f)) AP.store.set('userFriends', mine);
    }
    if (AP.store.get('userKudos', null)) AP.store.set('userKudos', null);
  })();
  S.notes = () => AP.store.get('userFriends', []) || [];

  S.account = () => { const a = AP.store.get(ACC, null); return a?.code && a.secret ? a : null; };
  const save = (a) => AP.store.set(ACC, a);
  const stand = () => AP.store.get(DATA, null) || { friends: [], in: [], out: [], feed: [], blocked: 0, backup: null, at: 0 };
  S.friends = () => (S.account() ? stand().friends : []);
  S.open = () => (S.account() ? stand().in.length : 0);
  S.shared = (id) => !!S.account() && stand().feed.some((p) => p.by === S.account().code && p.id === id);

  // ---------- Schlüssel ----------
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
  const un64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const newSecret = () => [...crypto.getRandomValues(new Uint8Array(26))].map((b) => ABC[b & 31]).join(''); // 130 Bit
  const base = (secret) => crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('all-in-alps/1'), info: new TextEncoder().encode(info) });
  let authMem = {};
  const auth = async (secret) => (authMem[secret] ||= b64(new Uint8Array(await crypto.subtle.deriveBits(hkdf('anmelden'), await base(secret), 256))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''));
  const boxKey = async (secret) => crypto.subtle.deriveKey(hkdf('sicherung'), await base(secret), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const pipe = async (u8, st) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(st)).arrayBuffer());
  S.seal = async (secret, obj) => {
    let d = new TextEncoder().encode(JSON.stringify(obj)), z = 0;
    if (window.CompressionStream) { d = await pipe(d, new CompressionStream('gzip')); z = 1; }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { z, iv: b64(iv), ct: b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await boxKey(secret), d))) };
  };
  S.unseal = async (secret, x) => {
    let d = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(x.iv) }, await boxKey(secret), un64(x.ct)));
    if (x.z) { if (!window.DecompressionStream) throw new Error('Dieser Browser ist zu alt für die Sicherung.'); d = await pipe(d, new DecompressionStream('gzip')); }
    return JSON.parse(new TextDecoder().decode(d));
  };
  // Der ganze Schlüssel zum Aufschreiben: Code und Geheimnis in Vierergruppen
  S.keyText = (a) => a.code + '-' + a.secret.replace(/(.{4})(?=.)/g, '$1-');
  S.readKey = (raw) => { const t = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), m = /^ALPS([A-HJ-NP-Z2-9]{6})([A-HJ-NP-Z2-9]{26})$/.exec(t); return m ? { code: 'ALPS-' + m[1], secret: m[2] } : null; };

  // ---------- Verbindung ----------
  S.url = () => (/^(localhost|127\.0\.0\.1)$|\.netlify\.app$/.test(location.hostname) && /^https?:$/.test(location.protocol) && !AP.isNative ? 'api/profil' : CLOUD);
  const call = async (op, data = {}, a = S.account()) => {
    if (!window.crypto?.subtle) throw Object.assign(new Error('Das Konto braucht eine sichere Verbindung (https).'), { off: true });
    const c = new AbortController(), to = setTimeout(() => c.abort(), op.startsWith('backup') ? 60e3 : 15e3);
    let r;
    try { r = await fetch(S.url(), { method: 'POST', signal: c.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...(a ? { code: a.code, key: await auth(a.secret) } : {}), ...data }) }); }
    catch { throw Object.assign(new Error(navigator.onLine === false ? 'Kein Netz. Versuch es später nochmals.' : 'Der Freunde-Dienst ist gerade nicht erreichbar.'), { off: true }); }
    finally { clearTimeout(to); }
    const d = /json/.test(r.headers.get('content-type') || '') ? await r.json().catch(() => null) : null;
    if (r.ok && d) return d;
    if (d?.text) throw Object.assign(new Error(d.text), { code: d.error });
    throw Object.assign(new Error('Der Freunde-Dienst ist noch nicht eingeschaltet. Alles andere funktioniert.'), { off: true });
  };
  let state = { busy: false, err: '' };
  const online = async () => {
    const a = S.account(); if (!a) return null;
    try {
      const d = await call('sync'); if (S.account()?.code !== a.code) return null;
      AP.store.set(DATA, { ...d, at: Date.now() }); state.err = '';
      if (d.me.name !== a.name || d.me.handle !== a.handle) save({ ...S.account(), name: d.me.name, handle: d.me.handle });
      return d;
    } catch (e) { state.err = e.code === 'login' ? 'Dieses Konto gibt es auf dem Server nicht mehr.' : e.message; return null; }
  };
  // Neu laden und den Reiter auffrischen, ohne eine Eingabe zu stören
  S.refresh = async () => {
    if (!S.account() || state.busy) return;
    state.busy = true; draw();
    const n = S.open(); await online(); state.busy = false;
    draw(); if (n !== S.open()) tabMark();
  };
  const tabMark = () => { const b = AP.$('[data-ptab="friends"] span'); if (b) b.textContent = 'Freunde' + (S.open() ? ` (${S.open()} neu)` : S.friends().length ? ` (${S.friends().length})` : ''); };
  const act = async (btn, op, data, ok) => {
    if (btn) btn.disabled = true;
    try { const r = await call(op, data); if (ok) AP.toast(typeof ok === 'function' ? ok(r) : ok, 4000); await online(); draw(); tabMark(); return r; }
    catch (e) { if (btn?.isConnected) btn.disabled = false; AP.toast(e.message, 5000); return null; }
  };

  // ---------- Konto anlegen, anmelden, verwalten ----------
  const head = (t) => `<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px"><h2 style="margin:0">${t}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>`;
  const field = (id, l, v, ph, extra = '') => `<div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl" for="${id}">${l}</label><input id="${id}" class="pl-name-in" value="${esc(v)}" placeholder="${ph}" autocomplete="off" ${extra} /></div>`;
  const oops = (c) => (t) => { const e = AP.$('#kErr', c); e.textContent = t; e.hidden = false; };
  const err = '<p class="lb-err" id="kErr" role="alert" hidden></p>';
  const mkHandle = (n) => { const h = String(n || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20); return h.length > 2 ? h : ''; };
  const myName = () => { const n = AP.mytour?.profile?.().name || ''; return n === 'Mein Alpen-Profil' ? '' : n; };

  S.openLogin = (cb) => (S.account() ? S.manage(cb) : S.create(cb));
  S.create = (cb) => AP.modal(`${head('Konto erstellen')}
    <p class="muted" style="margin:0 0 6px;font-size:13px">Freiwillig und gratis. Damit kannst du dich mit Freunden verbinden, ihnen einzelne Touren zeigen und dein Logbuch verschlüsselt sichern. E-Mail und Passwort braucht es nicht.</p>
    ${field('kName', 'Name, den Freunde sehen', myName(), 'z. B. Vorname', 'maxlength="40"')}
    ${field('kHandle', 'Benutzername zum Finden', mkHandle(myName()), 'z. B. bergfuchs_12', 'maxlength="21" autocapitalize="none" spellcheck="false"')}
    <p class="muted" style="margin:10px 0 0;font-size:12.5px">Auf dem Server (Netlify) liegen Name, Benutzername, deine Freundesliste, die Touren, die du ihnen zeigst, und die verschlüsselte Sicherung, wenn du sie einschaltest. Löschen kannst du alles jederzeit.</p>
    ${err}<button type="button" class="btn primary block" id="kGo" style="margin-top:12px">${AP.ic('check', 17)} Konto erstellen</button>
    <button type="button" class="btn ghost block" id="kHave" style="margin-top:8px">Ich habe schon ein Konto</button>`, (c, close) => {
    const bad = oops(c), nm = AP.$('#kName', c), hd = AP.$('#kHandle', c); let own = !!hd.value;
    hd.oninput = () => { own = !!hd.value; }; nm.oninput = () => { if (!own) hd.value = mkHandle(nm.value); };
    AP.$('#kHave', c).onclick = () => S.login(cb);
    AP.$('#kGo', c).onclick = async (e) => {
      const name = nm.value.trim(), h = hd.value.trim().toLowerCase().replace(/^@/, '');
      if (!name) return bad('Gib bitte einen Namen ein.');
      if (!/^[a-z0-9_]{3,20}$/.test(h)) return bad('Der Benutzername braucht 3 bis 20 Zeichen: Buchstaben a bis z, Zahlen und _.');
      const b = e.currentTarget; b.disabled = true;
      try {
        const secret = newSecret(), { me } = await call('create', { key: await auth(secret), name, handle: h }, null);
        const a = { v: 2, code: me.code, secret, name: me.name, handle: me.handle, seen: false };
        if (!save(a)) throw new Error('Auf dem Gerät ist zu wenig Speicher frei.');
        const p = AP.mytour.profile(); if (!myName()) { p.name = me.name; AP.mytour.saveProfile(p); }
        AP.store.set(DATA, null); close(); S.showKey(() => { cb?.(); invite(); }); S.refresh();
      } catch (x) { b.disabled = false; bad(x.message); }
    };
  });
  S.login = (cb) => AP.modal(`${head('Mit Kontoschlüssel anmelden')}
    <p class="muted" style="margin:0 0 6px;font-size:13px">Den Schlüssel findest du auf dem anderen Gerät unter «Profil», «Konto und Sicherung». Er beginnt mit ALPS.</p>
    <div class="pl-name-box"><label class="pl-name-lbl" for="kKey">Kontoschlüssel</label><textarea id="kKey" class="pl-name-in" rows="3" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ALPS-……"></textarea></div>
    ${err}<button type="button" class="btn primary block" id="kGo" style="margin-top:12px">Anmelden</button>`, (c, close) => {
    const bad = oops(c);
    AP.$('#kGo', c).onclick = async (e) => {
      const k = S.readKey(AP.$('#kKey', c).value); if (!k) return bad('Der Schlüssel ist nicht vollständig. Prüfe, ob alle Zeichen da sind.');
      const b = e.currentTarget; b.disabled = true;
      try {
        const d = await call('sync', {}, k);
        if (!save({ v: 2, ...k, name: d.me.name, handle: d.me.handle, seen: true })) throw new Error('Auf dem Gerät ist zu wenig Speicher frei.');
        const p = AP.mytour.profile(); if (!myName()) { p.name = d.me.name; AP.mytour.saveProfile(p); }
        AP.store.set(DATA, { ...d, at: Date.now() }); close(); AP.toast(`Angemeldet als ${d.me.name}`); cb?.();
        if (d.backup) S.restore(cb);
      } catch (x) { b.disabled = false; bad(x.message); }
    };
  });
  S.showKey = (cb) => {
    const a = S.account(); if (!a) return;
    AP.modal(`${head('Dein Kontoschlüssel')}
      <p class="muted" style="margin:0 0 10px;font-size:13px">Bewahre ihn sicher auf, zum Beispiel in deinem Passwort-Manager. Mit ihm meldest du dich auf einem neuen Handy an und öffnest die Sicherung. <b>Geht er verloren, kann ihn niemand wiederherstellen.</b> Gib ihn nie weiter. Für Freunde gibt es deinen kurzen Code.</p>
      <div class="k-key num" id="kTxt">${esc(S.keyText(a))}</div>
      <div class="row" style="gap:8px;margin-top:12px"><button type="button" class="btn grow" id="kCopy">${AP.ic('copy', 16)} Kopieren</button><button type="button" class="btn grow" id="kFile">${AP.ic('dl', 16)} Als Datei</button></div>
      <button type="button" class="btn primary block" id="kOk" style="margin-top:8px">Ich habe ihn gesichert</button>`, (c, close) => {
      AP.$('#kCopy', c).onclick = async () => { try { await navigator.clipboard.writeText(S.keyText(a)); AP.toast('Kontoschlüssel kopiert'); } catch { getSelection().selectAllChildren(AP.$('#kTxt', c)); AP.toast('Bitte von Hand kopieren'); } };
      AP.$('#kFile', c).onclick = () => AP.tour.download('All-in-Alps-Kontoschluessel', `Kontoschlüssel für All in Alps\n\n${S.keyText(a)}\n\nBenutzername: ${a.handle}\nNicht weitergeben. Mit diesem Schlüssel hat man vollen Zugriff auf das Konto und die Sicherung.\n`, 'txt', 'text/plain').catch(() => AP.toast('Speichern ging nicht'));
      AP.$('#kOk', c).onclick = () => { save({ ...S.account(), seen: true }); close(); cb?.(); };
    });
  };
  const when = (t) => (t ? new Date(t).toLocaleString('de-CH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  S.manage = (cb) => {
    const a = S.account(), bk = stand().backup;
    AP.modal(`${head('Konto und Sicherung')}
      <p class="muted num" style="margin:0 0 4px">${esc(a.handle)} · Code ${esc(a.code)}</p>
      ${field('kName', 'Name, den Freunde sehen', a.name, '', 'maxlength="40"')}
      ${field('kHandle', 'Benutzername zum Finden', a.handle.replace('@', ''), '', 'maxlength="21" autocapitalize="none" spellcheck="false"')}
      ${err}<button type="button" class="btn block" id="kSave" style="margin-top:10px">Namen speichern</button>
      <h3 class="k-h">Verschlüsselte Sicherung</h3>
      <p class="muted" style="margin:0 0 8px;font-size:12.5px"><span id="kBk">${bk ? `Letzte Sicherung: ${when(bk.at)}.` : 'Noch keine Sicherung.'}</span> Gesichert werden Logbuch, Merkliste, eigene Routen und Profil, ohne Fotos. Lesen kann sie nur, wer deinen Kontoschlüssel hat.</p>
      <div class="row" style="gap:8px"><button type="button" class="btn primary grow" id="kPut">Jetzt sichern</button><button type="button" class="btn grow" id="kGet" ${bk ? '' : 'disabled'}>Zurückholen</button></div>
      <label class="switch-row" style="margin-top:6px"><input type="checkbox" id="kAuto" ${a.auto ? 'checked' : ''}><span><b>Automatisch sichern</b><small>Beim Öffnen der App, höchstens einmal am Tag</small></span></label>
      <h3 class="k-h">Zugang</h3>
      <button type="button" class="btn block" id="kKeyB">${AP.ic('shield', 16)} Kontoschlüssel anzeigen</button>
      ${stand().blocked ? `<button type="button" class="btn block" id="kUnbl" style="margin-top:8px">${stand().blocked} ${stand().blocked === 1 ? 'blockierte Person' : 'blockierte Personen'} freigeben</button>` : ''}
      <div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn ghost grow" id="kOut">Auf diesem Gerät abmelden</button><button type="button" class="btn ghost grow k-del" id="kDel">Konto löschen</button></div>`, (c, close) => {
      const bad = oops(c), on = (id, f) => { const b = AP.$('#' + id, c); if (b) b.onclick = () => f(b); };
      on('kSave', async (b) => {
        const name = AP.$('#kName', c).value.trim(), handle = AP.$('#kHandle', c).value.trim(); if (!name) return bad('Gib bitte einen Namen ein.');
        b.disabled = true;
        try { const { me } = await call('update', { name, handle }); save({ ...S.account(), name: me.name, handle: me.handle }); AP.toast('Gespeichert'); close(); cb?.(); } catch (e) { b.disabled = false; bad(e.message); }
      });
      on('kPut', async (b) => { b.disabled = true; b.textContent = 'Wird gesichert …'; try { const at = await S.backup(); if (c.contains(b)) { AP.$('#kBk', c).textContent = `Letzte Sicherung: ${when(at)}.`; AP.$('#kGet', c).disabled = false; } AP.toast('Sicherung gespeichert'); } catch (e) { bad(e.message); } b.disabled = false; b.textContent = 'Jetzt sichern'; });
      on('kGet', () => S.restore(cb));
      on('kKeyB', () => S.showKey(cb));
      on('kUnbl', async (b) => { if (await act(b, 'unblock', {}, 'Freigegeben')) b.remove(); });
      AP.$('#kAuto', c).onchange = (e) => { save({ ...S.account(), auto: e.target.checked }); if (e.target.checked) S.autoBackup(true); };
      on('kOut', () => ask('Auf diesem Gerät abmelden?', 'Dein Logbuch bleibt auf dem Gerät. Zum erneuten Anmelden brauchst du den Kontoschlüssel. Hast du ihn gesichert?', 'Abmelden', () => { save(null); AP.store.set(DATA, null); authMem = {}; AP.toast('Abgemeldet'); cb?.(); }));
      on('kDel', () => ask('Konto löschen?', 'Name, Freundesliste, geteilte Touren und die Sicherung auf dem Server werden gelöscht. Das lässt sich nicht rückgängig machen. Dein Logbuch auf diesem Gerät bleibt.', 'Endgültig löschen', async () => {
        try { await call('delete'); save(null); AP.store.set(DATA, null); authMem = {}; AP.toast('Konto gelöscht'); cb?.(); } catch (e) { AP.toast(e.message, 5000); }
      }));
    });
  };
  const ask = (t, s, yes, fn) => AP.modal(`<h2 style="margin:0 0 8px">${t}</h2><p class="muted">${s}</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Abbrechen</button><button class="btn primary grow" id="kYes">${yes}</button></div>`, (c, close) => { AP.$('#kYes', c).onclick = () => { close(); fn(); }; });

  // ---------- Sicherung ----------
  const thin = (it) => { const p = it.pts || [], n = Math.max(1, Math.ceil(p.length / 800)); return { ...it, photos: [], pts: p.filter((_, i) => i % n === 0 || i === p.length - 1).map((q) => [+q[0].toFixed(5), +q[1].toFixed(5), q[2] == null ? null : Math.round(q[2]), q[3] ?? null]) }; };
  const union = (a = [], b = [], k) => { const h = new Set(a.map(k)); return a.concat(b.filter((x) => !h.has(k(x)))); };
  const payload = async () => { await AP.logbook.start(); const d = AP.help.pack(); return { ...d, userProfile: { ...(d.userProfile || {}), avatar: '' }, logbook: AP.logbook.all().map(thin) }; };
  const print = async (d) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(d)))));
  S.backup = async () => {
    const a = S.account(); let d = await payload(); const mark = await print(d);
    const box = async (prev) => { const data = await S.seal(a.secret, { v: 1, date: Date.now(), data: d }); if (data.ct.length > 4_400_000) throw new Error('Die Sicherung ist zu gross. Nimm dafür «Sichern und übertragen» mit einer Datei.'); return call('backup_put', { data, prev }); };
    let r;
    try { r = await box(a.bkAt || 0); }
    catch (e) {
      if (e.code !== 'other') throw e;
      // Ein anderes Gerät hat gesichert: zusammenlegen, damit nichts verloren geht
      const far = (await call('backup_get').catch((x) => { if (x.code === 'none') return null; throw x; }))?.data;
      if (far) { const o = (await S.unseal(a.secret, far)).data || {}; d = { ...o, ...d, logbook: union(d.logbook, o.logbook, (x) => x.id), own: union(d.own, o.own, (x) => x.key), fav: union(d.fav, o.fav, (x) => x?.key || x) }; }
      r = await box(far?.at || 0);
    }
    save({ ...S.account(), bkAt: r.at, bkMark: mark }); AP.store.set(DATA, { ...stand(), backup: { at: r.at } });
    return r.at;
  };
  S.restore = (cb) => AP.modal(`${head('Sicherung zurückholen')}<p class="muted">Logbuch, Merkliste und eigene Routen aus der Sicherung kommen zu denen auf diesem Gerät dazu. Es geht nichts verloren.</p>
    <label class="switch-row"><input type="checkbox" id="kSet"><span><b>Auch Startort, Profil und Einstellungen</b><small>ersetzt die auf diesem Gerät</small></span></label>${err}
    <button type="button" class="btn primary block" id="kGo" style="margin-top:12px">Zurückholen</button>`, (c, close) => {
    AP.$('#kGo', c).onclick = async (e) => {
      const b = e.currentTarget, a = S.account(); b.disabled = true;
      try {
        const { data } = await call('backup_get'); let o;
        try { o = await S.unseal(a.secret, data); } catch (x) { throw new Error(/zu alt/.test(x.message) ? x.message : 'Die Sicherung liess sich nicht öffnen.'); }
        const n = await AP.help.merge(AP.help.check(o.data), AP.$('#kSet', c).checked);
        save({ ...S.account(), bkAt: data.at });
        close(); AP.toast(n === 1 ? 'Zurückgeholt, 1 Tour neu im Logbuch' : `Zurückgeholt, ${n} Touren neu im Logbuch`, 4000); setTimeout(() => location.reload(), 1200);
      } catch (x) { b.disabled = false; oops(c)(x.message); }
    };
  });
  S.autoBackup = async (now) => {
    const a = S.account(); if (!a?.auto || navigator.onLine === false || (!now && Date.now() - (a.bkAt || 0) < 864e5)) return;
    try { if ((await print(await payload())) !== a.bkMark) await S.backup(); } catch (e) { console.warn('Sicherung', e.message); }
  };

  // ---------- Tour mit Freunden teilen ----------
  const regionOf = (it) => { const p = it.pts?.[0] || it.s, id = p && AP.where?.of?.([p[0], p[1]]); return (id && AP.where.get(id)?.n) || ''; };
  S.shareTour = async (it, cb) => {
    await Promise.race([AP.where?.load?.().catch(() => {}), new Promise((r) => setTimeout(r, 800))]);
    if (!S.account()) return S.create(() => { cb?.(); if (S.account()) S.shareTour(it, cb); });
    if (it.noTime) return AP.toast('Trag zuerst Datum und Dauer ein.', 4000);
    const on = S.shared(it.id), reg = regionOf(it), day = AP.isoDate(new Date(it.start));
    AP.modal(`${head(on ? 'Geteilte Tour' : 'Freunden zeigen')}
      <div class="card"><b>${esc(it.name)}</b><p class="muted num" style="margin:4px 0 0">${esc([AP.logbook.kindName(it.kind), reg, fDay(day)].filter(Boolean).join(' · '))}<br>${it.km.toFixed(1)} km${it.up ? ` · ↑ ${AP.fmtNum(it.up)} m` : ''} · ${AP.logbook.dur(it.min)}</p></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl" for="kTxt2">Kurzer Text (freiwillig)</label><input id="kTxt2" class="pl-name-in" maxlength="200" value="${esc(stand().feed.find((p) => p.by === S.account().code && p.id === it.id)?.text || '')}" /></div>
      <p class="muted" style="font-size:12.5px">Das sehen nur deine bestätigten Freunde. GPS-Spur, Startpunkt, Fotos und Notiz bleiben auf deinem Gerät.</p>
      <button type="button" class="btn primary block" id="kGo">${on ? 'Aktualisieren' : 'Teilen'}</button>${on ? '<button type="button" class="btn ghost block" id="kOff" style="margin-top:8px">Nicht mehr teilen</button>' : ''}`, (c, close) => {
      AP.$('#kGo', c).onclick = async (e) => { if (await act(e.currentTarget, 'post', { tour: { id: it.id, title: it.name, region: reg, km: it.km, up: it.up, min: it.min, date: day, kind: it.kind || 'other', key: it.key, text: AP.$('#kTxt2', c).value } }, S.friends().length ? 'Deine Freunde sehen die Tour jetzt' : 'Geteilt. Sobald du Freunde hast, sehen sie die Tour.')) { close(); cb?.(); } };
      const o = AP.$('#kOff', c); if (o) o.onclick = async () => { if (await act(o, 'unpost', { id: it.id }, 'Nicht mehr geteilt')) { close(); cb?.(); } };
    });
  };
  const fDay = (iso) => new Date(iso + 'T12:00').toLocaleDateString('de-CH', { day: 'numeric', month: 'short', year: 'numeric' });

  // ---------- Reiter «Freunde» ----------
  const av = (n) => `<span class="soc-av" aria-hidden="true">${esc((n || '?').trim()[0]?.toUpperCase() || '?')}</span>`;
  const person = (p, btns, sub = '') => `<div class="soc-row">${av(p.name)}<div class="grow" style="min-width:0"><b translate="no">${esc(p.name)}</b><small class="muted">${esc(p.handle)}${sub}</small></div>${btns}</div>`;
  const sec = (t, n, body) => `<div class="prof-sec-head" style="margin-top:14px"><b>${t}</b>${n ? `<small class="muted">${n}</small>` : ''}</div>${body}`;
  const body = () => {
    const a = S.account(), notes = S.notes();
    const noteHtml = notes.length ? sec('Früher eingetragen', '', `<p class="muted" style="margin:0 0 8px;font-size:12.5px">Diese Namen waren nur auf deinem Gerät gespeichert und nicht verbunden. Schick ihnen deinen Einladungslink.</p><div class="soc-list">${notes.map((f) => person(f, `<button type="button" class="btn sm ghost" data-note="${esc(f.id)}">Entfernen</button>`)).join('')}</div>`) : '';
    if (!a) return `<div class="card soc-box"><b style="font-size:15px">Touren mit Freunden teilen</b>
      <p class="muted" style="margin:6px 0 10px;font-size:13px">Mit einem freiwilligen Konto verbindest du dich mit Leuten, die du kennst, siehst ihre geteilten Touren und kannst dein Logbuch verschlüsselt sichern. Ohne E-Mail und ohne Passwort. Die App funktioniert auch ohne Konto ganz.</p>
      <button type="button" class="btn primary block" data-soc="create">${AP.ic('user', 16)} Konto erstellen</button><button type="button" class="btn ghost block" data-soc="login" style="margin-top:8px">Ich habe schon ein Konto</button></div>${noteHtml}`;
    const d = stand();
    return `<div class="card soc-box">
        <div class="row" style="justify-content:space-between;align-items:center;gap:8px"><div style="min-width:0"><b>${esc(a.name)}</b><div class="muted num" style="font-size:12.5px">${esc(a.handle)} · ${esc(a.code)}</div></div><button type="button" class="btn sm" data-soc="manage">${AP.ic('sliders', 14)} Konto</button></div>
        <div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn grow" data-soc="invite">${AP.ic('share', 16)} Einladen</button><button type="button" class="btn grow" data-soc="copy" aria-label="Meinen Code kopieren">${AP.ic('copy', 16)} Code</button></div>
        <form class="row" id="socForm" style="gap:8px;margin-top:8px"><label class="sr" for="socFindIn">Freund suchen</label><input type="text" id="socFindIn" class="pl-name-in grow" maxlength="30" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="Code oder @Name" /><button type="submit" class="btn">Suchen</button></form>
        <div id="socHit" aria-live="polite"></div>
      </div>
      ${a.seen === false ? `<div class="notice" style="margin-top:10px">${AP.ic('alert', 18)}<span>Sichere deinen Kontoschlüssel. Ohne ihn kommst du auf einem neuen Handy nicht mehr ins Konto. <button type="button" class="lnk" data-soc="key">Schlüssel anzeigen</button></span></div>` : ''}
      ${state.err ? `<div class="late-bar soft" role="status" style="margin-top:10px"><span>${esc(state.err)}${d.at ? ` Stand: ${when(d.at)}.` : ''}</span><button type="button" data-soc="again">Nochmals</button></div>` : ''}
      ${d.in.length ? sec('Anfragen an dich', '', `<div class="soc-list">${d.in.map((p) => person(p, `<button type="button" class="btn sm primary" data-yes="${p.code}">Annehmen</button><button type="button" class="icon-btn" data-no="${p.code}" aria-label="Anfrage von ${esc(p.name)} ablehnen">${AP.ic('close', 16)}</button>`)).join('')}</div>`) : ''}
      ${sec('Touren', state.busy ? 'Wird geladen …' : '', d.feed.length ? d.feed.map((p) => post(p, a, d)).join('') : `<p class="muted" style="margin:0;font-size:13px">${d.friends.length ? 'Noch hat niemand eine Tour geteilt.' : 'Hier siehst du die Touren, die deine Freunde teilen.'} Eigene Touren teilst du im Logbuch mit «Freunden zeigen».</p>`)}
      ${sec(`Freunde (${d.friends.length})`, '', d.friends.length ? `<div class="soc-list">${d.friends.map((p) => person(p, `<button type="button" class="btn sm ghost" data-fr="${p.code}">Verwalten</button>`, ` · ${p.posts} geteilte ${p.posts === 1 ? 'Tour' : 'Touren'}`)).join('')}</div>` : '<p class="muted" style="margin:0;font-size:13px">Noch keine Freunde. Schick jemandem deinen Einladungslink oder such nach einem Benutzernamen.</p>')}
      ${d.out.length ? sec('Von dir angefragt', '', `<div class="soc-list">${d.out.map((p) => person(p, `<button type="button" class="btn sm ghost" data-no="${p.code}">Zurückziehen</button>`, ' · wartet auf Antwort')).join('')}</div>`) : ''}${noteHtml}`;
  };
  const post = (p, a, d) => {
    const mine = p.by === a.code, w = mine ? a : d.friends.find((f) => f.code === p.by) || { name: 'Freund', handle: '' };
    return `<div class="card soc-feed-card"><div class="row" style="gap:8px;align-items:center">${av(w.name)}<div class="grow" style="min-width:0"><b style="font-size:13.5px;display:block">${mine ? 'Du' : esc(w.name)}</b><small class="muted">${fDay(p.date)}</small></div><span class="tag">${esc(AP.logbook.kindName(p.kind) || 'Tour')}</span></div>
      <div class="soc-tour-t">${esc(p.title)}</div><div class="muted num" style="font-size:12.5px">${esc([p.region, `${(+p.km || 0).toFixed(1)} km`, p.up ? `↑ ${AP.fmtNum(p.up)} m` : '', p.min ? AP.logbook.dur(p.min) : ''].filter(Boolean).join(' · '))}</div>
      ${p.text ? `<p style="margin:6px 0 0;font-size:13.5px;overflow-wrap:anywhere">${esc(p.text)}</p>` : ''}
      <div class="row" style="gap:8px;margin-top:9px;flex-wrap:wrap">${mine ? `<span class="muted" style="font-size:12.5px">${p.n ? `Applaus von ${esc(p.who?.length ? p.who.join(', ') : p.n + ' Freunden')}` : 'Noch kein Applaus'}</span>` : `<button type="button" class="btn sm ${p.on ? 'primary' : ''}" data-like="${esc(p.id)}" data-by="${p.by}" aria-pressed="${!!p.on}">${AP.ic('heart', 14)} Applaus${p.n ? ` (${+p.n})` : ''}</button>`}${p.key ? `<button type="button" class="btn sm" data-tour="${esc(p.key)}">${AP.ic('compass', 14)} Tour ansehen</button>` : ''}</div></div>`;
  };
  S.tabHtml = () => `<div id="socTab">${body()}</div>`;
  let again = null;
  const draw = () => { const b = AP.$('#socTab'); if (!b) return; const i = AP.$('#socFindIn', b), t = i?.value || '', f = i && document.activeElement === i, hit = AP.$('#socHit', b)?.innerHTML; b.innerHTML = body(); bind(b); const j = AP.$('#socFindIn', b); if (j && t) j.value = t; if (j && f) j.focus({ preventScroll: true }); if (hit && AP.$('#socHit', b) && lastHit) showHit(lastHit); };
  let lastHit = null;
  const showHit = (r) => {
    lastHit = r; const h = AP.$('#socHit'); if (!h) return; if (!r) return (h.innerHTML = '');
    const p = r.found, st = stand(), s = r.self ? 'self' : st.friends.some((x) => x.code === p.code) ? 'friend' : st.out.some((x) => x.code === p.code) ? 'out' : st.in.some((x) => x.code === p.code) ? 'in' : '';
    h.innerHTML = `<div style="margin-top:8px">${person(p, s === 'self' ? '<small class="muted">Das bist du</small>' : s === 'friend' ? '<small class="muted">Schon befreundet</small>' : s === 'out' ? '<small class="muted">Angefragt</small>' : `<button type="button" class="btn sm primary" id="socReq">${s === 'in' ? 'Annehmen' : 'Anfragen'}</button>`)}</div>`;
    const b = AP.$('#socReq', h); if (b) b.onclick = () => S.request(p, b);
  };
  S.request = (p, btn) => act(btn, 'request', { to: p.code }, (r) => (r.state === 'friend' ? `Du bist jetzt mit ${p.name} befreundet` : `Anfrage an ${p.name} gesendet`));
  S.shareLink = () => `${AP.appUrl()}#friend=${S.account().code}`;
  const bind = (el) => {
    const on = (k, f) => AP.$$(`[data-soc="${k}"]`, el).forEach((b) => (b.onclick = () => f(b)));
    on('create', () => S.create(again)); on('login', () => S.login(again)); on('manage', () => S.manage(again)); on('key', () => S.showKey(draw)); on('again', () => { AP.netReset?.(); S.refresh(); });
    on('invite', () => { const url = S.shareLink(), t = `Verbinde dich mit mir in All in Alps. Mein Code: ${S.account().code}`; AP.shareText({ title: 'All in Alps', text: t, url }, `${t}\n${url}`); });
    on('copy', async () => { const c = S.account().code; try { await navigator.clipboard.writeText(c); AP.toast(`Code ${c} kopiert`); } catch { AP.toast(`Dein Code: ${c}`, 5000); } });
    const f = AP.$('#socForm', el);
    if (f) f.onsubmit = async (e) => { e.preventDefault(); const q = AP.$('#socFindIn', f).value.trim(); if (!q) return; const b = AP.$('button', f); b.disabled = true; try { showHit(await call('find', { q })); } catch (x) { lastHit = null; const h = AP.$('#socHit'); if (h) h.innerHTML = `<p class="muted" style="margin:8px 0 0;font-size:13px">${esc(x.message)}</p>`; } b.disabled = false; };
    const each = (k, fn) => AP.$$(`[data-${k}]`, el).forEach((b) => (b.onclick = () => fn(b.dataset[k], b)));
    each('yes', (c, b) => act(b, 'accept', { to: c }, 'Ihr seid jetzt befreundet'));
    each('no', (c, b) => act(b, 'remove', { to: c }, 'Anfrage entfernt'));
    each('like', (id, b) => act(b, 'like', { to: b.dataset.by, id, on: b.getAttribute('aria-pressed') !== 'true' }));
    each('note', (id) => { AP.store.set('userFriends', S.notes().filter((x) => x.id !== id)); draw(); });
    each('tour', (k) => AP.data.loadFor(k).then(() => (AP.data.get(k) ? AP.tour.open(k) : AP.toast('Diese Tour gibt es in deiner Version nicht'))).catch(() => AP.toast('Die Tour ist gerade nicht erreichbar')));
    each('fr', (c) => { const p = stand().friends.find((x) => x.code === c); if (!p) return; AP.modal(`${head(esc(p.name))}<p class="muted">${esc(p.handle)}. Ihr seht gegenseitig die Touren, die ihr teilt.</p><button type="button" class="btn block" id="kRem">Aus der Freundesliste entfernen</button><button type="button" class="btn ghost block k-del" id="kBlk" style="margin-top:8px">Blockieren</button><p class="muted" style="font-size:12.5px">Blockierte Personen finden dich nicht mehr und können keine Anfrage senden.</p>`, (m, close) => {
      AP.$('#kRem', m).onclick = async (e) => { if (await act(e.currentTarget, 'remove', { to: c }, `${p.name} entfernt`)) close(); };
      AP.$('#kBlk', m).onclick = async (e) => { if (await act(e.currentTarget, 'remove', { to: c, block: true }, `${p.name} blockiert`)) close(); };
    }); });
  };
  S.bindTab = (el, rerender) => {
    const b = AP.$('#socTab', el); if (!b) return;
    again = rerender; lastHit = null; bind(b);
    if (S.account() && Date.now() - stand().at > 60e3 && !state.busy) S.refresh();
  };

  // ---------- Einladungslink #friend=ALPS-XXXXXX ----------
  let wait = null;
  const invite = async () => {
    const c = wait; if (!c) return; wait = null;
    if (!S.account()) { wait = c; return AP.modal(`${head('Einladung')}<p class="muted">Jemand möchte sich mit dir in All in Alps verbinden (Code ${esc(c)}). Dafür brauchst du ein freiwilliges Konto, ohne E-Mail und ohne Passwort.</p><button type="button" class="btn primary block" id="kGo">Konto erstellen</button><button type="button" class="btn ghost block" id="kLog" style="margin-top:8px">Ich habe schon ein Konto</button>`, (m) => { const done = () => { friendsTab(); invite(); }; AP.$('#kGo', m).onclick = () => S.create(friendsTab); AP.$('#kLog', m).onclick = () => S.login(done); }); }
    try {
      const r = await call('find', { q: c }); if (r.self) return AP.toast('Das ist dein eigener Einladungslink');
      if (r.state === 'friend') return AP.toast(`Du bist schon mit ${r.found.name} befreundet`);
      AP.modal(`${head('Freund anfragen?')}<p class="muted"><b>${esc(r.found.name)}</b> (${esc(r.found.handle)}) hat dir den Einladungslink geschickt. Nimmt die Person deine Anfrage an, seht ihr gegenseitig die Touren, die ihr teilt.</p><div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Abbrechen</button><button class="btn primary grow" id="kGo">Anfragen</button></div>`, (m, close) => { AP.$('#kGo', m).onclick = async (e) => { if (await S.request(r.found, e.currentTarget)) { close(); friendsTab(); } }; });
    } catch (e) { AP.toast(e.message, 5000); }
  };
  const friendsTab = () => { AP.mytour.profTab = 'friends'; AP.app.view === 'mytour' ? AP.mytour.render(AP.$('#view')) : AP.app.go('mytour'); };
  const checkHash = () => {
    const m = /#friend=([^&]+)/.exec(location.hash || ''); if (!m) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    let c = ''; try { c = decodeURIComponent(m[1]).trim().toUpperCase(); } catch {}
    if (!CODE.test(c)) return AP.toast('Dieser Einladungslink ist aus einer alten Version. Bitte um einen neuen.', 6000);
    wait = c; invite();
  };
  window.addEventListener('hashchange', checkHash);
  const boot = () => setTimeout(() => { checkHash(); if (S.account()) setTimeout(() => { online().then(() => { tabMark(); draw(); }); S.autoBackup(); }, 6000); }, 1200);
  if (document.readyState === 'complete') boot(); else window.addEventListener('load', boot);
})();
