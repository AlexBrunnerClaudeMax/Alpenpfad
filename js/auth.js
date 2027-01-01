/* All in Alps: Freiwilliges Konto & Cloud-Sync über Supabase (reine REST/Auth-API, ohne fremde SDK-Abhängigkeit).
   Grundsatz: Kein Login-Zwang. Die App läuft komplett lokal ohne Konto.
   Sobald SUPABASE_URL und SUPABASE_ANON_KEY eingetragen sind, sind E-Mail-Code (OTP), Google/Apple-Login,
   Pro-Status-Sync und Merklisten-Sync sofort aktiv. */
(function () {
  'use strict';
  const AP = window.AP;
  const A = (AP.auth = {});

  // Nach dem Erstellen des kostenlosen Supabase-Projekts hier eintragen (Anon Key ist öffentlich, geschützt durch RLS):
  const DEFAULT_URL = '';
  const DEFAULT_KEY = '';

  const SESS_KEY = 'sbSession';
  const CFG_KEY = 'sbCfg';

  const cfg = () => {
    const c = AP.store.get(CFG_KEY, null) || {};
    return {
      url: String(c.url || DEFAULT_URL || '').trim().replace(/\/+$/, ''),
      key: String(c.key || DEFAULT_KEY || '').trim()
    };
  };
  A.config = cfg;
  A.configured = () => { const c = cfg(); return !!(c.url && c.key); };

  const loadSess = () => AP.store.get(SESS_KEY, null);
  const saveSess = (s) => {
    AP.store.set(SESS_KEY, s || null);
    AP.emit('auth', A.user());
  };

  A.user = () => {
    const s = loadSess();
    return s?.user?.id ? { id: s.user.id, email: s.user.email || '', exp: s.expires_at || 0 } : null;
  };

  A.token = async () => {
    const s = loadSess();
    if (!s?.access_token) return '';
    const now = Math.floor(Date.now() / 1000);
    if (!s.expires_at || s.expires_at > now + 60) return s.access_token;
    if (!s.refresh_token || !A.configured()) return '';
    const c = cfg();
    try {
      const r = await fetch(`${c.url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: c.key, 'content-type': 'application/json' },
        body: JSON.stringify({ refresh_token: s.refresh_token })
      });
      if (!r.ok) { saveSess(null); return ''; }
      const d = await r.json();
      if (d?.access_token) {
        saveSess({ ...d, expires_at: now + (d.expires_in || 3600) });
        return d.access_token;
      }
    } catch {}
    return '';
  };

  const authReq = async (path, body) => {
    const c = cfg();
    if (!c.url || !c.key) throw new Error('Supabase ist noch nicht verbunden.');
    const r = await fetch(`${c.url}${path}`, {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify(body || {})
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.msg || d.error_description || d.message || 'Anmeldung fehlgeschlagen');
    return d;
  };

  // E-Mail-Einmalcode (kein Passwort nötig)
  A.sendOtp = (email) => authReq('/auth/v1/otp', { email: String(email || '').trim(), create_user: true });
  A.verifyOtp = async (email, token) => {
    const d = await authReq('/auth/v1/verify', { email: String(email || '').trim(), token: String(token || '').trim(), type: 'email' });
    if (d?.access_token) {
      saveSess({ ...d, expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 3600) });
      await A.pullSync().catch(() => {});
    }
    return d;
  };

  A.oauthUrl = (provider) => {
    const c = cfg();
    if (!c.url) return '';
    const redir = encodeURIComponent(location.origin + location.pathname);
    return `${c.url}/auth/v1/authorize?provider=${encodeURIComponent(provider)}&redirect_to=${redir}`;
  };

  A.logout = async () => {
    const c = cfg();
    const tok = await A.token();
    if (tok && c.url && c.key) {
      fetch(`${c.url}/auth/v1/logout`, { method: 'POST', headers: { apikey: c.key, authorization: 'Bearer ' + tok } }).catch(() => {});
    }
    saveSess(null);
    AP.toast('Abgemeldet');
  };

  // Cloud-Sync für Pro-Status, Merkliste, eigene Routen & Einstellungen (Tabelle: user_sync)
  A.pushSync = async () => {
    const u = A.user();
    const c = cfg();
    const tok = await A.token();
    if (!u || !tok || !c.url || !c.key) return false;
    const payload = {
      fav: AP.store.get('fav', []),
      own: AP.store.get('own', []),
      origin: AP.store.get('origin', null),
      season: AP.store.get('season', null),
      level: AP.store.get('level', null),
      tempo: AP.store.get('tempo', null),
      abo: AP.store.get('abo', null),
      travelMode: AP.store.get('travelMode', null)
    };
    const r = await fetch(`${c.url}/rest/v1/user_sync`, {
      method: 'POST',
      headers: {
        apikey: c.key,
        authorization: 'Bearer ' + tok,
        'content-type': 'application/json',
        prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify({ user_id: u.id, data: payload, updated_at: new Date().toISOString() })
    });
    return r.ok;
  };

  A.pullSync = async () => {
    const u = A.user();
    const c = cfg();
    const tok = await A.token();
    if (!u || !tok || !c.url || !c.key) return false;
    const r = await fetch(`${c.url}/rest/v1/user_sync?user_id=eq.${encodeURIComponent(u.id)}&select=data,pro_plan,pro_until`, {
      headers: { apikey: c.key, authorization: 'Bearer ' + tok }
    });
    if (!r.ok) return false;
    const rows = await r.json().catch(() => []);
    const row = rows?.[0];
    if (!row) return false;
    // Server-bestätigten Pro-Status übernehmen
    if (row.pro_plan && (!row.pro_until || Date.parse(row.pro_until) > Date.now())) {
      const cur = AP.store.get('proState', {}) || {};
      AP.store.set('proState', { ...cur, plan: row.pro_plan, at: Date.now() });
      AP.emit('pro', AP.pro?.status?.());
    }
    if (row.data && typeof row.data === 'object' && AP.help?.merge) {
      await AP.help.merge(AP.help.check({ ...row.data, logbook: [] }), false).catch(() => {});
    }
    return true;
  };

  // OAuth-Rückkehr (#access_token=...) beim Start automatisch einlesen
  const handleHash = () => {
    if (!location.hash || !location.hash.includes('access_token=')) return;
    const p = new URLSearchParams(location.hash.slice(1));
    const at = p.get('access_token'), rt = p.get('refresh_token'), exp = +(p.get('expires_in') || 3600);
    if (!at || !A.configured()) return;
    history.replaceState(null, '', location.pathname + location.search);
    const c = cfg();
    fetch(`${c.url}/auth/v1/user`, { headers: { apikey: c.key, authorization: 'Bearer ' + at } })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (user) => {
        if (!user?.id) return;
        saveSess({ access_token: at, refresh_token: rt || '', expires_at: Math.floor(Date.now() / 1000) + exp, user });
        await A.pullSync().catch(() => {});
        AP.toast('Angemeldet und synchronisiert');
      }).catch(() => {});
  };
  handleHash();

  // Schlaues Login-Fenster (freiwillig, ohne Passwort-Stress)
  A.open = (onDone) => {
    const u = A.user();
    if (u) {
      const st = AP.pro?.status?.() || { label: 'Gratis' };
      AP.modal(`
        <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Dein Konto</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
        <div class="card">
          <b>${AP.esc(u.email || 'Angemeldet')}</b>
          <div class="muted" style="margin-top:4px">Status: ${AP.esc(st.label)} · Merkliste &amp; Routen werden synchronisiert.</div>
        </div>
        <button type="button" class="btn primary block" id="authSync" style="margin-top:10px">${AP.ic('share', 16)} Jetzt synchronisieren</button>
        <button type="button" class="btn ghost block" id="authOut" style="margin-top:8px">Abmelden</button>`, (c, close) => {
        AP.$('#authSync', c).onclick = async () => {
          const ok = await A.pushSync().catch(() => false);
          await A.pullSync().catch(() => {});
          AP.toast(ok ? 'Synchronisation abgeschlossen' : 'Synchronisation gerade nicht möglich');
        };
        AP.$('#authOut', c).onclick = async () => { await A.logout(); close(); onDone?.(); };
      });
      return;
    }

    const ready = A.configured();
    AP.modal(`
      <div class="row" style="justify-content:space-between;margin-bottom:6px"><h2 style="margin:0">Konto &amp; Cloud-Sync</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div>
      <p class="muted" style="margin:0 0 12px">Freiwillig – die App funktioniert auch komplett ohne Konto. Mit Konto bleiben dein <b>All in Alps Pro</b>-Abo und deine Merkliste auf allen Geräten synchron.</p>
      ${ready ? `
        <div class="row" style="gap:8px;margin-bottom:10px">
          <a class="btn ghost grow" href="${AP.esc(A.oauthUrl('google'))}">Mit Google</a>
          <a class="btn ghost grow" href="${AP.esc(A.oauthUrl('apple'))}">Mit Apple</a>
        </div>
        <div class="card">
          <label for="authMail" class="muted" style="display:block;margin-bottom:6px">Oder ohne Passwort per E-Mail-Code:</label>
          <div class="row" style="gap:6px">
            <input type="email" id="authMail" class="pl-name-in grow" placeholder="deine@email.ch" autocomplete="email" />
            <button type="button" class="btn sm primary" id="authSend">Code senden</button>
          </div>
          <div id="authOtpBox" class="hidden" style="margin-top:10px">
            <div class="row" style="gap:6px">
              <input type="text" id="authOtp" class="pl-name-in grow" placeholder="6-stelliger Code aus E-Mail" inputmode="numeric" autocomplete="one-time-code" />
              <button type="button" class="btn sm primary" id="authVerify">Anmelden</button>
            </div>
          </div>
        </div>
      ` : `
        <div class="card">
          <b>Cloud-Login ist vorbereitet</b>
          <p class="muted" style="margin:6px 0 0">Das Supabase-Projekt wird vor dem Store-Launch verbunden. Bis dahin bleiben alle Daten sicher lokal auf deinem Gerät (Sicherung jederzeit unter «Sichern und übertragen»).</p>
        </div>
      `}`, (c, close) => {
      if (!ready) return;
      const sendBtn = AP.$('#authSend', c);
      sendBtn.onclick = async () => {
        const mail = AP.$('#authMail', c).value.trim();
        if (!mail || !mail.includes('@')) return AP.toast('Bitte eine gültige E-Mail eingeben');
        sendBtn.disabled = true;
        try {
          await A.sendOtp(mail);
          AP.$('#authOtpBox', c).classList.remove('hidden');
          AP.toast('Code wurde per E-Mail gesendet');
          AP.$('#authOtp', c).focus();
        } catch (e) { AP.toast(e.message || 'Senden fehlgeschlagen'); }
        sendBtn.disabled = false;
      };
      AP.$('#authVerify', c).onclick = async () => {
        const mail = AP.$('#authMail', c).value.trim();
        const code = AP.$('#authOtp', c).value.trim();
        if (!code) return AP.toast('Bitte den Code aus der E-Mail eingeben');
        try {
          await A.verifyOtp(mail, code);
          AP.toast('Erfolgreich angemeldet!');
          close();
          onDone?.();
        } catch (e) { AP.toast(e.message || 'Code ungültig'); }
      };
    });
  };
})();
