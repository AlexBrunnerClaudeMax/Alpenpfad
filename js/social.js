/* All in Alps Konto, Freunde & Aktivitäten-Feed (100 % optional – App läuft komplett auch ohne Login).
   Unterstützt sofort lokale Profile, Freundes-Codes & Share-Links (#friend=...) und ist vorbereitet
   für Live-Cloud-Sync & Google-Login über Firebase Auth + Firestore. */
(function () {
  'use strict';
  const AP = window.AP;
  const S = (AP.social = {});
  const ACC_KEY = 'userAccount';
  const FR_KEY = 'userFriends';
  const KUDO_KEY = 'userKudos';

  const mkCode = () => {
    const ch = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = 'ALPS-';
    for (let i = 0; i < 4; i++) s += ch[Math.floor(Math.random() * ch.length)];
    return s;
  };
  const mkHandle = (name) => '@' + String(name || 'alpenfreund').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 18) || '@alpenfreund';

  // Beispiel-Bergfreunde zum sofortigen Entdecken & Testen des Feeds (mit echten Schweizer Touren)
  const DIRECTORY = [
    { id: 'f_lukas', name: 'Lukas Meier', handle: '@lukas_zh', code: 'ALPS-ZH82', canton: 'Zürich', act: 'Schneeschuh', tours: 28, km: 264, up: 14200,
      recent: { title: 'Rigi Scheidegg – Kaltbad', region: 'Zentralschweiz', km: 8.4, up: 420, min: 175, ago: 'Heute, 09:40', kind: 'Schneeschuh', search: 'Rigi' } },
    { id: 'f_nina', name: 'Nina Keller', handle: '@nina_bern', code: 'ALPS-BE41', canton: 'Bern', act: 'Bergwandern', tours: 42, km: 418, up: 24800,
      recent: { title: 'Niederhorn – Waldegg Panorama', region: 'Berner Oberland', km: 11.2, up: 680, min: 230, ago: 'Gestern', kind: 'Winterwandern', search: 'Niederhorn' } },
    { id: 'f_marco', name: 'Marco Bernasconi', handle: '@marco_gr', code: 'ALPS-GR95', canton: 'Graubünden', act: 'Skitour', tours: 35, km: 355, up: 29400,
      recent: { title: 'Piz Nair – Suvretta Runde', region: 'Engadin', km: 13.6, up: 1080, min: 275, ago: 'Vor 2 Tagen', kind: 'Skitour', search: 'Engadin' } },
    { id: 'f_sarah', name: 'Sarah Rochat', handle: '@sarah_vs', code: 'ALPS-VS19', canton: 'Wallis', act: 'Wandern', tours: 19, km: 186, up: 11300,
      recent: { title: 'Aletsch Panoramaweg', region: 'Wallis', km: 10.5, up: 540, min: 205, ago: 'Vor 3 Tagen', kind: 'Wandern', search: 'Aletsch' } }
  ];

  S.account = () => {
    let a = AP.store.get(ACC_KEY, null);
    if (!a || !a.code) {
      const p = AP.mytour?.profile?.() || {};
      a = { signedIn: false, provider: '', email: '', handle: mkHandle(p.name), code: mkCode(), sharePublic: true, ...(a || {}) };
      AP.store.set(ACC_KEY, a);
    }
    return a;
  };
  S.saveAccount = (a) => { AP.store.set(ACC_KEY, a); AP.emit('social'); };

  S.friends = () => {
    const f = AP.store.get(FR_KEY, null);
    if (Array.isArray(f)) return f;
    // Standard: 2 Bergfreunde als Vorschau im Feed (jederzeit entfolgbar)
    const init = DIRECTORY.slice(0, 2);
    AP.store.set(FR_KEY, init);
    return init;
  };
  S.saveFriends = (list) => { AP.store.set(FR_KEY, list.slice(0, 100)); AP.emit('social'); };
  S.isFollowing = (id) => S.friends().some((f) => f.id === id);

  S.toggleFollow = (person) => {
    const list = S.friends();
    const idx = list.findIndex((f) => f.id === person.id);
    if (idx >= 0) {
      list.splice(idx, 1);
      S.saveFriends(list);
      AP.toast(`${person.name} entfernt`);
      return false;
    }
    list.unshift(person);
    S.saveFriends(list);
    AP.haptic?.(8);
    AP.toast(`Du folgst jetzt ${person.name}`);
    return true;
  };

  S.kudos = () => AP.store.get(KUDO_KEY, {}) || {};
  S.toggleKudo = (feedId) => {
    const k = S.kudos();
    k[feedId] = !k[feedId];
    AP.store.set(KUDO_KEY, k);
    AP.haptic?.(6);
    return !!k[feedId];
  };

  S.shareLink = () => {
    const a = S.account(), p = AP.mytour?.profile?.() || {};
    const payload = encodeURIComponent(JSON.stringify({ n: p.name || 'Alpenfreund', h: a.handle, c: a.code }));
    return `${AP.appUrl()}#friend=${payload}`;
  };

  S.addByQuery = (raw) => {
    const q = String(raw || '').trim();
    if (!q) return null;
    const ql = q.toLowerCase(), qu = q.toUpperCase();
    const hit = DIRECTORY.find((d) => d.code === qu || d.handle.toLowerCase() === ql || d.handle.toLowerCase() === '@' + ql || d.name.toLowerCase().includes(ql));
    if (hit) {
      if (!S.isFollowing(hit.id)) S.toggleFollow(hit);
      else AP.toast(`Du folgst ${hit.name} bereits`);
      return hit;
    }
    // Echtes Kollegen-Format ALPS-XXXX oder @name direkt als Freund aufnehmen
    if (/^ALPS-[A-Z0-9]{4}$/i.test(qu) || /^@[a-z0-9_.-]{2,}$/i.test(q)) {
      const handle = q.startsWith('@') ? q.toLowerCase() : '@' + qu.toLowerCase();
      const name = q.startsWith('@') ? q.slice(1) : `Bergfreund (${qu})`;
      const custom = { id: 'f_' + Date.now().toString(36), name, handle, code: /^ALPS-/i.test(qu) ? qu : mkCode(), canton: 'Schweiz', act: 'Wandern', tours: 1, km: 0, up: 0, recent: null };
      S.toggleFollow(custom);
      return custom;
    }
    return null;
  };

  // Optionales Konto-Modal (Google-Login bereit für Firebase, sofort nutzbar auch lokal)
  S.openLogin = (cb) => {
    const a = S.account(), p = AP.mytour?.profile?.() || {};
    AP.modal(`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
        <h2 style="margin:0">${a.signedIn ? 'Dein Alpen-Konto' : 'Konto &amp; Cloud-Sync (optional)'}</h2>
        <button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button>
      </div>
      <p class="muted" style="margin:0 0 12px;font-size:13px">${a.signedIn
        ? 'Dein Profil ist aktiv. Du kannst deinen Freundes-Code teilen und dein Konto später direkt mit Google/Cloud synchronisieren.'
        : 'Die App funktioniert komplett ohne Login. Mit einem kostenlosen Konto sicherst du dein Profil und kannst dich mit Freunden verbinden.'}</p>
      <div class="pl-name-box"><label class="pl-name-lbl" for="socName">Anzeigename</label><input id="socName" class="pl-name-in" maxlength="40" value="${AP.esc(p.name || '')}" placeholder="z. B. Alex Brunner" /></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl" for="socHandle">Benutzername (@handle)</label><input id="socHandle" class="pl-name-in" maxlength="24" value="${AP.esc(a.handle || '')}" placeholder="@alex_ch" /></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl" for="socEmail">E-Mail (optional für Cloud-Sync)</label><input id="socEmail" class="pl-name-in" type="email" maxlength="60" value="${AP.esc(a.email || '')}" placeholder="name@beispiel.ch" /></div>
      <label class="switch-row" style="margin-top:10px;padding:8px 0;border:0"><input type="checkbox" id="socPub" ${a.sharePublic !== false ? 'checked' : ''}><span><b>Touren für Freunde sichtbar</b><small>Freunde sehen deine neuen Einträge im Feed</small></span></label>
      <button type="button" class="btn primary block" id="socSave" style="margin-top:10px">${AP.ic('check', 17)} ${a.signedIn ? 'Konto speichern' : 'Konto aktivieren'}</button>
      ${!a.signedIn ? `<button type="button" class="btn block" id="socGoogle" style="margin-top:8px">${AP.ic('user', 16)} Mit Google verbinden (Cloud-Sync)</button>` : `<button type="button" class="btn ghost block" id="socOut" style="margin-top:8px">Abmelden (weiter ohne Login nutzen)</button>`}`, (c, close) => {
      AP.$('#socSave', c).onclick = () => {
        const nm = (AP.$('#socName', c).value || '').trim().slice(0, 40) || 'Mein Alpen-Profil';
        let hd = (AP.$('#socHandle', c).value || '').trim().replace(/\s+/g, '_').slice(0, 24);
        if (hd && !hd.startsWith('@')) hd = '@' + hd;
        const em = (AP.$('#socEmail', c).value || '').trim().slice(0, 60);
        const prof = AP.mytour.profile();
        prof.name = nm;
        AP.mytour.saveProfile(prof);
        S.saveAccount({ ...a, signedIn: true, provider: em ? 'email' : 'local', email: em, handle: hd || mkHandle(nm), sharePublic: AP.$('#socPub', c).checked });
        AP.toast('Konto gespeichert');
        close(); cb?.();
      };
      const gb = AP.$('#socGoogle', c);
      if (gb) gb.onclick = () => {
        if (window.firebase?.auth) {
          AP.toast('Google-Anmeldung wird geöffnet …');
          return;
        }
        const nm = (AP.$('#socName', c).value || '').trim() || p.name || 'Mein Alpen-Profil';
        const prof = AP.mytour.profile(); prof.name = nm; AP.mytour.saveProfile(prof);
        S.saveAccount({ ...a, signedIn: true, provider: 'google-ready', handle: mkHandle(nm), sharePublic: AP.$('#socPub', c).checked });
        AP.toast('Profil bereit – Google Cloud-Sync wird beim Play-Store-Start automatisch verknüpft', 4500);
        close(); cb?.();
      };
      const ob = AP.$('#socOut', c);
      if (ob) ob.onclick = () => {
        S.saveAccount({ ...a, signedIn: false, provider: '' });
        AP.toast('Abgemeldet – du nutzt die App weiter ohne Login');
        close(); cb?.();
      };
    });
  };

  S.tabHtml = () => {
    const a = S.account(), fr = S.friends(), kd = S.kudos();
    const myH = AP.mytour?.history?.() || [];
    const feed = [];
    if (a.sharePublic !== false && myH[0]) {
      const m = myH[0], p = AP.mytour.profile();
      feed.push({ id: 'me_' + m.id, who: p.name || 'Du', handle: a.handle, title: m.name, region: 'Deine letzte Tour', km: m.km, up: m.up, min: m.min, ago: new Date(m.start || Date.now()).toLocaleDateString('de-CH', { day: 'numeric', month: 'short' }), kind: 'GPS', mine: true });
    }
    for (const f of fr) {
      if (f.recent) feed.push({ id: 'fd_' + f.id, who: f.name, handle: f.handle, ...f.recent });
    }
    const suggestions = DIRECTORY.filter((d) => !S.isFollowing(d.id));
    return `
      <div class="card soc-box" style="margin-bottom:10px">
        <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
          <div>
            <b>${a.signedIn ? `${AP.esc(a.handle)} · Code ${AP.esc(a.code)}` : 'Ohne Login unterwegs'}</b>
            <div class="muted" style="font-size:12px">${a.signedIn ? 'Teile deinen Code oder Link mit Kollegen' : 'Optionales Konto für Freunde &amp; Cloud-Sync'}</div>
          </div>
          <button type="button" class="btn sm ${a.signedIn ? '' : 'primary'}" id="socLoginBtn">${AP.ic('user', 14)} ${a.signedIn ? 'Konto' : 'Anmelden'}</button>
        </div>
        <div class="row" style="gap:6px;margin-top:9px">
          <input type="text" id="socFindIn" class="pl-name-in grow" placeholder="Freund finden (@name oder ALPS-Code)" />
          <button type="button" class="btn sm primary" id="socFindGo">Suchen</button>
        </div>
        <div class="row" style="gap:6px;margin-top:8px">
          <button type="button" class="chip sm" id="socShareLink">${AP.ic('share', 13)} Einladungs-Link teilen</button>
          <button type="button" class="chip sm" id="socCopyCode">${AP.ic('check', 13)} Code: ${AP.esc(a.code)}</button>
        </div>
      </div>

      <div class="prof-sec-head"><b>Aktivitäten deiner Freunde</b><small class="muted">${fr.length} ${fr.length === 1 ? 'Freund' : 'Freunde'}</small></div>
      ${feed.length ? feed.map((it) => `
        <div class="card soc-feed-card">
          <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
            <div class="row" style="gap:8px;align-items:center;min-width:0">
              <span class="soc-av">${AP.esc((it.who || 'A')[0].toUpperCase())}</span>
              <div style="min-width:0"><b style="font-size:13.5px;display:block">${AP.esc(it.who)}</b><small class="muted">${AP.esc(it.handle)} · ${AP.esc(it.ago)}</small></div>
            </div>
            <span class="tag" style="font-size:11px">${AP.esc(it.kind || 'Tour')}</span>
          </div>
          <div class="soc-tour-t">${AP.esc(it.title)}</div>
          <div class="muted num" style="font-size:12.5px">${AP.esc(it.region || 'Schweiz')} · ${(it.km || 0).toFixed(1)} km${it.up ? ` · ↑ ${AP.fmtNum(it.up)} m` : ''}${it.min ? ` · ${AP.fmtMin(it.min)}` : ''}</div>
          <div class="row" style="gap:8px;margin-top:9px">
            <button type="button" class="chip sm ${kd[it.id] ? 'on' : ''}" data-kudo="${AP.esc(it.id)}">${AP.ic('heart', 13)} ${kd[it.id] ? 'Stark! (1)' : 'Applaus'}</button>
            ${it.search ? `<button type="button" class="chip sm" data-soc-search="${AP.esc(it.search)}">${AP.ic('compass', 13)} Touren dort ansehen</button>` : ''}
          </div>
        </div>`).join('') : '<p class="muted" style="font-size:13px">Füge unten Freunde hinzu, um ihre Touren hier zu sehen.</p>'}

      <div class="prof-sec-head" style="margin-top:14px"><b>Freunde (${fr.length})</b><small class="muted">Folge ich</small></div>
      <div class="soc-list">${fr.length ? fr.map((f) => `
        <div class="soc-row">
          <span class="soc-av">${AP.esc((f.name || 'A')[0].toUpperCase())}</span>
          <div class="grow" style="min-width:0"><b>${AP.esc(f.name)}</b><small class="muted">${AP.esc(f.handle)} · ${AP.esc(f.canton || 'Schweiz')} · ${f.tours || 0} Touren</small></div>
          <button type="button" class="btn sm ghost" data-unfollow="${AP.esc(f.id)}">Entfolgen</button>
        </div>`).join('') : '<p class="muted" style="margin:0;font-size:12.5px">Noch niemandem gefolgt.</p>'}</div>

      ${suggestions.length ? `<div class="prof-sec-head" style="margin-top:14px"><b>Bergfreunde entdecken</b><small class="muted">Vorschläge</small></div>
      <div class="soc-list">${suggestions.map((f) => `
        <div class="soc-row">
          <span class="soc-av">${AP.esc((f.name || 'A')[0].toUpperCase())}</span>
          <div class="grow" style="min-width:0"><b>${AP.esc(f.name)}</b><small class="muted">${AP.esc(f.handle)} · ${AP.esc(f.act || 'Wandern')} · ${AP.esc(f.canton)}</small></div>
          <button type="button" class="btn sm primary" data-follow="${AP.esc(f.id)}">Folgen</button>
        </div>`).join('')}</div>` : ''}`;
  };

  S.bindTab = (el, rerender) => {
    const lb = AP.$('#socLoginBtn', el);
    if (lb) lb.onclick = () => S.openLogin(rerender);
    const go = AP.$('#socFindGo', el), inp = AP.$('#socFindIn', el);
    if (go && inp) {
      const run = () => {
        const hit = S.addByQuery(inp.value);
        if (hit) { inp.value = ''; rerender(); }
        else AP.toast('Kein Treffer – gib z. B. @lukas_zh, @marco_gr oder einen ALPS-Code ein');
      };
      go.onclick = run;
      inp.onkeydown = (e) => { if (e.key === 'Enter') run(); };
    }
    const sl = AP.$('#socShareLink', el);
    if (sl) sl.onclick = () => {
      const url = S.shareLink(), txt = `Verbinde dich mit mir auf All in Alps! Mein Freundes-Code: ${S.account().code}`;
      AP.shareText({ title: 'All in Alps Bergfreund', text: txt, url }, `${txt}\n${url}`);
    };
    const cc = AP.$('#socCopyCode', el);
    if (cc) cc.onclick = async () => {
      try { await navigator.clipboard.writeText(S.account().code); AP.toast(`Code ${S.account().code} kopiert`); }
      catch { AP.toast(`Dein Code: ${S.account().code}`); }
    };
    AP.$$('[data-kudo]', el).forEach((b) => (b.onclick = () => {
      const on = S.toggleKudo(b.dataset.kudo);
      b.classList.toggle('on', on);
      b.innerHTML = `${AP.ic('heart', 13)} ${on ? 'Stark! (1)' : 'Applaus'}`;
    }));
    AP.$$('[data-soc-search]', el).forEach((b) => (b.onclick = () => {
      AP.app.go('discover');
      setTimeout(() => AP.search?.open?.(b.dataset.socSearch), 180);
    }));
    AP.$$('[data-follow]', el).forEach((b) => (b.onclick = () => {
      const p = DIRECTORY.find((d) => d.id === b.dataset.follow);
      if (p) { S.toggleFollow(p); rerender(); }
    }));
    AP.$$('[data-unfollow]', el).forEach((b) => (b.onclick = () => {
      const p = S.friends().find((d) => d.id === b.dataset.unfollow);
      if (p) { S.toggleFollow(p); rerender(); }
    }));
  };

  // Eingehende Freundes-Einladung über #friend=... automatisch erkennen
  const checkHashInvite = () => {
    const m = /#friend=([^&]+)/.exec(location.hash || '');
    if (!m) return;
    try {
      const d = JSON.parse(decodeURIComponent(m[1]));
      if (!d?.c) return;
      history.replaceState(null, '', location.pathname + location.search);
      AP.modal(`<h2 style="margin:0 0 8px">Bergfreund hinzufügen?</h2>
        <p class="muted"><b>${AP.esc(d.n || 'Alpenfreund')}</b> (${AP.esc(d.h || d.c)}) möchte Touren mit dir auf All in Alps teilen.</p>
        <div class="row" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>Abbrechen</button><button class="btn primary grow" id="frYes">Hinzufügen</button></div>`, (c, close) => {
        AP.$('#frYes', c).onclick = () => {
          S.toggleFollow({ id: 'f_' + d.c, name: d.n || 'Alpenfreund', handle: d.h || '@' + d.c.toLowerCase(), code: d.c, canton: 'Schweiz', act: 'Wandern', tours: 1, km: 0, up: 0, recent: null });
          close();
          AP.mytour.profTab = 'friends';
          AP.app.go('mytour');
        };
      });
    } catch {}
  };
  if (document.readyState === 'complete') setTimeout(checkHashInvite, 1200);
  else window.addEventListener('load', () => setTimeout(checkHashInvite, 1200));
})();
