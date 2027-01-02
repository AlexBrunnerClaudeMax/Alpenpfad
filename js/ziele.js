/* Ziele, die Lust machen: Jahresziele mit Schiebern und Vergleichen, drei Aufgaben pro Monat, ein Traumziel mit Countdown
   und ein kleines Fest, wenn etwas geschafft ist. Gezählt wird nur, was im Logbuch steht. */
(function () {
  'use strict';
  const AP = window.AP, Z = (AP.ziele = {}), esc = (s) => AP.esc(s), nf = (n) => AP.fmtNum(Math.round(n));
  const LB = () => AP.logbook, MT = () => AP.mytour, sum = (L, k) => L.reduce((a, x) => a + (+x[k] || 0), 0), ic = (n, s) => AP.ic(n, s), many = (n, a, b) => `${nf(n)} ${n === 1 ? a : b}`;
  const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

  // ---------- Jahresziele ----------
  // [Feld, Name, Symbol, Farbe, von, bis, Schritt, Einheit, Vorgabe]
  Z.G = [['goal', 'Touren', 'flag', '#0E8A5F', 2, 120, 1, '', 20], ['goalUp', 'Aufstieg', 'peak', '#E0662B', 1000, 100000, 1000, 'm', 15000], ['goalKm', 'Distanz', 'route', '#2A78D0', 20, 2000, 20, 'km', 200], ['goalPk', 'Gipfel', 'star', '#8A56C9', 1, 60, 1, '', 10]];
  Z.goals = (p = MT().profile()) => Object.fromEntries(Z.G.map(([k, , , , a, , , , d]) => [k, Math.max(k === 'goal' || k === 'goalPk' ? 1 : a / 2, +p[k] || d)]));
  const one = (v, a, b) => { const q = v / a; return q >= 1 ? `${q.toFixed(q >= 10 ? 0 : 1)}-mal ${b}` : `${Math.round(q * 100)} % von ${b}`; };
  // Zahlen greifbar machen. Höhen: Matterhorn 4'478 m, Säntis 2'502 m, Everest 8'849 m. Strecke: Schweizer Via Alpina 390 km
  Z.say = (k, v) => k === 'goal' ? (v >= 52 ? `${(v / 52).toFixed(1).replace('.0', '')} pro Woche` : `eine alle ${Math.max(1, Math.round(365 / v))} Tage`) : k === 'goalUp' ? (v >= 8849 ? one(v, 8849, 'Everest') : one(v, 4478, 'Matterhorn')) : k === 'goalKm' ? one(v, 390, 'Via Alpina') : v >= 12 ? `${(v / 12).toFixed(1).replace('.0', '')} pro Monat` : `einer alle ${Math.round(12 / v)} ${Math.round(12 / v) === 1 ? 'Monat' : 'Monate'}`;
  Z.LEVELS = [['Gemütlich', 10, 5000, 80, 3], ['Aktiv', 20, 15000, 200, 10], ['Sportlich', 40, 40000, 500, 20], ['Extrem', 80, 90000, 1000, 40]];
  // Wo man am heutigen Tag stehen müsste, und wie viel man voraus ist
  Z.pace = (cur, goal, now = new Date()) => { const y0 = new Date(now.getFullYear(), 0, 1), f = (now - y0) / (new Date(now.getFullYear() + 1, 0, 1) - y0), soll = goal * f; return { soll, diff: cur - soll, f }; };

  // ---------- Drei Aufgaben pro Monat ----------
  const day = (x) => new Date(x.start), timed = (x) => !x.noTime && x.src !== 'hand' ? true : !!x.timeHand;
  const regs = (L) => MT().visitedRegions(L).length;
  const POOL = [
    { id: 'n', ic: 'flag', t: (g) => { const n = Math.max(1, Math.round(g.goal / 12)); return [n, many(n, 'Tour', 'Touren') + ' machen']; }, v: (L) => L.length },
    { id: 'up', ic: 'peak', t: (g) => { const n = Math.max(300, Math.round(g.goalUp / 12 / 100) * 100); return [n, `${nf(n)} m Aufstieg sammeln`]; }, v: (L) => sum(L, 'up') },
    { id: 'km', ic: 'route', t: (g) => { const n = Math.max(5, Math.round(g.goalKm / 12)); return [n, `${n} km unterwegs sein`]; }, v: (L) => sum(L, 'km') },
    { id: 'lang', ic: 'compass', t: (g) => { const n = Math.max(6, Math.round((g.goalKm / g.goal) * 1.2)); return [n, `Eine Tour mit ${n} km`]; }, v: (L) => L.reduce((a, x) => Math.max(a, +x.km || 0), 0) },
    { id: 'hoch', ic: 'up', t: (g) => { const n = Math.max(300, Math.round((g.goalUp / g.goal) * 1.15 / 50) * 50); return [n, `Eine Tour mit ${nf(n)} m Aufstieg`]; }, v: (L) => L.reduce((a, x) => Math.max(a, +x.up || 0), 0) },
    { id: 'frueh', ic: 'sun', t: () => [1, 'Vor 8 Uhr losgehen'], v: (L) => L.filter((x) => timed(x) && day(x).getHours() < 8 && day(x).getHours() > 2).length },
    { id: 'foto', ic: 'camera', t: () => [1, 'Ein Foto zu einer Tour speichern'], v: (L) => L.filter((x) => x.photos?.length).length },
    { id: 'neu', ic: 'map', t: () => [1, 'Ein neues Gebiet besuchen'], v: (L, all, t0) => { const old = all.filter((x) => x.start < t0); return Math.max(0, regs([...old, ...L]) - regs(old)); } },
    { id: 'werk', ic: 'calendar', t: () => [1, 'Eine Tour unter der Woche'], v: (L) => L.filter((x) => ![0, 6].includes(day(x).getDay())).length },
    { id: 'zwei', ic: 'fire', t: () => [2, 'In zwei verschiedenen Wochen losgehen'], v: (L) => new Set(L.map((x) => Math.floor((day(x).getTime() / 864e5 + 3) / 7))).size }
  ];
  Z.month = (h = MT().history(), now = new Date()) => {
    const g = Z.goals(), y = now.getFullYear(), m = now.getMonth(), t0 = +new Date(y, m, 1), t1 = +new Date(y, m + 1, 1), L = h.filter((x) => x.start >= t0 && x.start < t1), s = y * 12 + m, pick = [POOL[s % 3], POOL[3 + (s * 7 + 1) % 3], POOL[6 + (s * 5 + 2) % 4]];
    return { name: MON[m], id: `${y}-${m + 1}`, left: Math.ceil((t1 - now) / 864e5), list: pick.map((p) => { const [n, t] = p.t(g), v = p.v(L, h, t0); return { id: p.id, ic: p.ic, t, n, v, ok: v >= n, pct: Math.min(100, Math.round((v / n) * 100)) }; }) };
  };

  // ---------- Traumziel ----------
  Z.dream = (p = MT().profile()) => { const d = p.dream; if (!d || typeof d !== 'object' || !d.t) return null; const t = /^\d{4}-\d\d-\d\d$/.test(d.d || '') ? new Date(d.d + 'T12:00:00') : null, now = new Date(); now.setHours(12, 0, 0, 0); return { t: String(d.t).slice(0, 60), key: typeof d.key === 'string' ? d.key : '', date: t, days: t ? Math.round((t - now) / 864e5) : null }; };
  const dreamHtml = () => { const d = Z.dream(); if (!d) return `<button type="button" class="zi-dream none" data-zdream>${ic('star', 22)}<span><b>Dein Traumziel</b><small>Welche Tour willst du unbedingt machen? Wähle sie und zähle die Tage.</small></span>${ic('next', 16)}</button>`;
    return `<div class="zi-dream"><span class="zi-days num">${d.days == null ? ic('star', 26) : d.days >= 0 ? `<b>${d.days}</b><small>${d.days === 1 ? 'Tag' : 'Tage'}</small>` : ic('flag', 26)}</span><span class="grow"><small>Traumziel</small><b translate="no">${esc(d.t)}</b><small>${d.date ? d.days > 0 ? 'am ' + d.date.toLocaleDateString(AP.i18n?.locale?.() || 'de-CH', { day: 'numeric', month: 'long', year: 'numeric' }) : d.days === 0 ? 'Heute ist der Tag' : 'Das Datum ist vorbei. Warst du oben?' : 'noch ohne Datum'}</small></span><span class="zi-dbtn">${d.key && AP.data?.get?.(d.key) ? `<button type="button" class="btn sm" data-ztour="${esc(d.key)}">Ansehen</button>` : ''}<button type="button" class="btn sm ghost" data-zdream aria-label="Traumziel ändern">${ic('edit', 16)}</button></span></div>`; };

  // ---------- Das Blatt «Ziele» ----------
  Z.html = (ring) => {
    const p = MT().profile(), g = Z.goals(p), h = MT().history(), T = LB().sum(LB().of(LB().thisYear())), nY = LB().of(LB().thisYear()).length, pk = AP.summits?.verified?.()?.length || 0, cur = { goal: nY, goalUp: T.up || 0, goalKm: T.km || 0, goalPk: pk }, a = Z.pace(nY, g.goal), M = Z.month(h);
    const msg = nY >= g.goal ? 'Jahresziel erreicht. Stark!' : a.f < 0.03 && nY === 0 ? 'Das Jahr ist noch jung. Die erste Tour zählt.' : a.diff >= 1 ? `Du bist ${many(Math.floor(a.diff), 'Tour', 'Touren')} voraus.` : a.diff > -1 ? 'Du bist genau im Plan.' : `${many(Math.ceil(-a.diff), 'Tour', 'Touren')} bis zum Plan. Das holst du auf.`;
    return `${dreamHtml()}
      <div class="card pr-sec"><div class="pr-h"><h2>Aufgaben im ${M.name}</h2><small class="muted num">noch ${many(M.left, 'Tag', 'Tage')}</small></div>
        <div class="zi-tasks">${M.list.map((q) => `<div class="${q.ok ? 'ok' : ''}"><span class="zi-ic">${ic(q.ok ? 'check' : q.ic, 20)}</span><div><b>${q.t}</b><div class="progress"><i style="width:${q.pct}%"></i></div><small class="num">${q.ok ? 'Geschafft' : `${nf(q.v)} von ${nf(q.n)}`}</small></div></div>`).join('')}</div></div>
      <div class="card pr-sec"><div class="pr-h"><h2>Meine Ziele ${LB().thisYear()}</h2><button type="button" class="btn sm" id="stGoal">${ic('edit', 15)} Anpassen</button></div>
        <p class="zi-msg">${ic(a.diff >= 0 || nY >= g.goal ? 'fire' : 'walk', 18)}<span>${msg}</span></p>
        <div class="pr-rings">${Z.G.map(([k, n, , col, , , , u]) => ring(n, cur[k], g[k], u, col)).join('')}</div>
        ${p.bio || p.motiv || (p.favAct && p.favAct !== 'Alles') ? `<p class="pr-bio">${p.bio ? `<span${p.bio === 'Unterwegs in den Schweizer Bergen' ? '' : ' translate="no"'}>${esc(p.bio)}</span>` : ''}${p.favAct && p.favAct !== 'Alles' ? ` <span class="tag green">${esc(p.favAct)}</span>` : ''}${p.motiv ? ` <span class="tag">${esc(p.motiv)}</span>` : ''}</p>` : ''}
        <p class="muted zi-safe">Kein Ziel ist es wert, bei schlechtem Wetter oder Lawinengefahr loszugehen.</p></div>`;
  };
  Z.bind = (b, again) => { const d = b.querySelectorAll('[data-zdream]'); d.forEach((x) => (x.onclick = () => Z.pickDream(again))); const t = b.querySelector('[data-ztour]'); if (t) t.onclick = () => { AP.closeModal?.(); setTimeout(() => { location.hash = '#tour=' + encodeURIComponent(t.dataset.ztour); }, 120); }; };

  Z.pickDream = (again) => {
    const p = MT().profile(), d = Z.dream(p), today = AP.isoDate(new Date()); let key = d?.key || '';
    AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Dein Traumziel</h2><button class="icon-btn" data-close aria-label="Schliessen">${ic('close')}</button></div>
      <div class="pl-name-box"><label class="pl-name-lbl" for="zdT">Welche Tour oder welcher Gipfel?</label><input id="zdT" class="pl-name-in" maxlength="60" autocomplete="off" value="${esc(d?.t || '')}" placeholder="z. B. Säntis, Aletschgletscher" /></div><div id="zdL" class="zi-hits" aria-live="polite"></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl" for="zdD">Wann? (freiwillig)</label><input id="zdD" class="pl-name-in" type="date" min="${today}" value="${esc(p.dream?.d || '')}" /></div>
      <div class="row" style="gap:8px;margin-top:12px">${d ? `<button type="button" class="btn" id="zdDel">Entfernen</button>` : ''}<button type="button" class="btn primary grow" id="zdOk">${ic('check', 17)} Speichern</button></div>`, (c, close) => {
      const inp = c.querySelector('#zdT'), hits = c.querySelector('#zdL'), done = (x) => { const q = MT().profile(); if (x) q.dream = x; else delete q.dream; MT().saveProfile(q); close(); again?.(); };
      inp.oninput = () => { key = ''; const q = inp.value.trim().toLowerCase(); hits.textContent = ''; if (q.length < 3 || !AP.data?.byKey) return; const L = []; for (const t of AP.data.byKey.values()) { const n = (t.name || '').toLowerCase(), i = n.indexOf(q); if (i < 0) continue; L.push([i ? 1 : 0, n.length, t]); if (L.length > 400) break; } L.sort((a, b) => a[0] - b[0] || a[1] - b[1]); L.slice(0, 5).forEach(([, , t]) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('translate', 'no'); b.textContent = `${t.name}${t.km ? ` (${(+t.km).toFixed(1)} km${t.up ? `, ↑ ${nf(t.up)} m` : ''})` : ''}`; b.onclick = () => { inp.value = t.name.slice(0, 60); key = t.key; hits.textContent = ''; }; hits.appendChild(b); }); };
      const del = c.querySelector('#zdDel'); if (del) del.onclick = () => done(null);
      c.querySelector('#zdOk').onclick = () => { const t = inp.value.trim().slice(0, 60); if (!t) { inp.focus(); return AP.toast('Schreibe zuerst, wohin du willst'); } done({ t, key, d: c.querySelector('#zdD').value || '' }); AP.haptic?.(8); AP.toast('Traumziel gespeichert'); };
    });
  };

  // ---------- Profil und Ziele bearbeiten ----------
  const MOTTO = ['Am liebsten früh morgens auf dem Gipfel', 'Der Weg ist das Ziel', 'Bergauf ist mein Lieblingsweg', 'Kein schlechtes Wetter, nur falsche Kleider', 'Erst die Aussicht, dann die Rösti', 'Langsam, aber oben'];
  const WHY = [['Gipfelglück & Aussicht', 'peak'], ['Fitness & Höhenmeter', 'fire'], ['Ruhe & Natur', 'cloud'], ['Fotografie & Sonnenaufgänge', 'camera'], ['Genuss & Hütten', 'hut']], ACT = [['Alles', 'compass'], ['Wandern', 'walk'], ['Bergwandern', 'peak'], ['Schneeschuh', 'snowshoe'], ['Skitour', 'ski']];
  Z.edit = (cb) => {
    const p = MT().profile(), g = Z.goals(p), last = LB().of(LB().thisYear() - 1), lS = LB().sum(last), mine = { goal: last.length, goalUp: lS.up || 0, goalKm: lS.km || 0 }, pic = () => MT().profile().avatar || AP.avatar?.photo?.(), chips = (L, k, cur) => `<div class="zi-chips" role="radiogroup">${L.map(([t, i]) => `<button type="button" role="radio" data-${k}="${esc(t)}" aria-checked="${cur === t}" class="${cur === t ? 'on' : ''}">${ic(i, 20)}<span>${esc(t)}</span></button>`).join('')}</div>`;
    const nm = p.name === 'Mein Alpen-Profil' ? '' : p.name || '', stock = p.bio === 'Unterwegs in den Schweizer Bergen';
    AP.modal(`<div class="zi-ed"><div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Profil und Ziele</h2><button class="icon-btn" data-close aria-label="Schliessen">${ic('close')}</button></div>
      <div class="zi-hero"><button type="button" class="zi-pic" id="pfPhoto" aria-label="Profilbild wählen">${pic() ? `<img src="${pic()}" alt="" />` : ic('user', 34)}<i>${ic('camera', 15)}</i></button><div><b id="zhN" translate="no"></b><small id="zhB" translate="no"></small></div>${p.avatar ? `<button type="button" class="icon-btn" id="pfPhotoDel" aria-label="Profilbild entfernen">${ic('trash', 17)}</button>` : ''}</div>
      <div class="pl-name-box"><label class="pl-name-lbl" for="pfName">Dein Name</label><input id="pfName" class="pl-name-in" maxlength="40" value="${esc(nm)}" placeholder="Name oder Spitzname" /></div>
      <div class="pl-name-box" style="margin-top:8px"><label class="pl-name-lbl" for="pfBio">Dein Motto</label><div class="row" style="gap:6px"><input id="pfBio" class="pl-name-in grow" maxlength="90" value="${esc(stock ? '' : p.bio || '')}" placeholder="Unterwegs in den Schweizer Bergen" /><button type="button" class="btn sm" id="pfDice">Idee</button></div></div>
      <h3>Was zieht dich in die Berge?</h3>${chips(WHY, 'mot', p.motiv)}
      <h3>Am liebsten mache ich</h3>${chips(ACT, 'act', p.favAct || 'Alles')}
      <h3>Meine Ziele ${LB().thisYear()}</h3>
      <div class="zi-lv" role="group" aria-label="Vorschläge">${Z.LEVELS.map(([n], i) => `<button type="button" data-lv="${i}">${n}</button>`).join('')}</div>
      ${last.length > 1 ? `<p class="zi-last"><span>Letztes Jahr: ${many(last.length, 'Tour', 'Touren')}, ${nf(mine.goalUp)} m Aufstieg, ${nf(mine.goalKm)} km.</span> <button type="button" class="btn sm" id="ziPlus">10 % mehr</button></p>` : ''}
      <div class="zi-sl">${Z.G.map(([k, n, i, col, a, b, st, u]) => `<div style="--c:${col}"><label for="zs-${k}">${ic(i, 18)} ${n}</label><output id="zo-${k}" class="num"></output><input type="range" id="zs-${k}" data-g="${k}" min="${a}" max="${Math.max(b, g[k])}" step="${st}" value="${g[k]}" /><small id="zt-${k}"></small></div>`).join('')}</div>
      <p class="muted" style="margin:10px 2px 0;font-size:13.5px">Dein Profil liegt nur auf diesem Gerät. Freunde sehen nur, was du im Konto selbst freigibst.</p>
      <div class="zi-save"><button type="button" class="btn primary block" id="pfSave">${ic('check', 17)} Speichern</button></div></div>`, (c, close) => {
      const q = (s) => c.querySelector(s), N = q('#pfName'), B = q('#pfBio'); let act = p.favAct || 'Alles', mot = p.motiv || '', di = 0;
      const head = () => { q('#zhN').textContent = N.value.trim() || AP.i18n.t('Mein Alpen-Profil'); q('#zhB').textContent = B.value.trim() || AP.i18n.t('Unterwegs in den Schweizer Bergen'); }; N.oninput = B.oninput = head; head();
      q('#pfDice').onclick = () => { AP.haptic?.(5); B.value = AP.i18n.t(MOTTO[di++ % MOTTO.length]); head(); };
      const pick = (k, set) => c.querySelectorAll(`[data-${k}]`).forEach((b) => (b.onclick = () => { AP.haptic?.(5); const v = set(b.dataset[k]); c.querySelectorAll(`[data-${k}]`).forEach((x) => { const on = x.dataset[k] === v; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); }); })); pick('act', (v) => (act = v)); pick('mot', (v) => (mot = mot === v ? '' : v));
      const show = (k) => { const [, , , , , , , u] = Z.G.find((x) => x[0] === k), e = q('#zs-' + k), v = +e.value, t = Z.say(k, v); q('#zo-' + k).textContent = nf(v) + (u ? ' ' + u : ''); q('#zt-' + k).textContent = t; e.setAttribute('aria-valuetext', `${nf(v)} ${u}, ${t}`); e.style.setProperty('--p', `${((v - e.min) / (e.max - e.min)) * 100}%`); }, lv = () => { const v = Z.G.map(([k]) => +q('#zs-' + k).value); c.querySelectorAll('[data-lv]').forEach((b) => { const on = Z.LEVELS[+b.dataset.lv].slice(1).every((x, i) => x === v[i]); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }, set = (k, v) => { const e = q('#zs-' + k); e.value = v; show(k); };
      c.querySelectorAll('[data-g]').forEach((e) => { show(e.dataset.g); e.oninput = () => { show(e.dataset.g); lv(); }; }); lv();
      c.querySelectorAll('[data-lv]').forEach((b) => (b.onclick = () => { AP.haptic?.(6); Z.G.forEach(([k], i) => set(k, Z.LEVELS[+b.dataset.lv][i + 1])); lv(); }));
      const plus = q('#ziPlus'); if (plus) plus.onclick = () => { AP.haptic?.(6); for (const k of ['goal', 'goalUp', 'goalKm']) { const e = q('#zs-' + k); set(k, Math.ceil((mine[k] * 1.1) / e.step) * e.step); } lv(); };
      q('#pfPhoto').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.style.display = 'none'; document.body.appendChild(i); i.onchange = async () => { const f = i.files?.[0]; i.remove(); if (!f) return; try { p.avatar = await MT().compressPhoto(f); const o = MT().profile(); o.avatar = p.avatar; MT().saveProfile(o); q('#pfPhoto').innerHTML = `<img src="${p.avatar}" alt="" /><i>${ic('camera', 15)}</i>`; AP.toast('Profilbild aktualisiert'); cb?.(); } catch { AP.toast('Bild konnte nicht geladen werden'); } }; i.click(); };
      const del = q('#pfPhotoDel'); if (del) del.onclick = () => { const o = MT().profile(); o.avatar = ''; p.avatar = ''; MT().saveProfile(o); q('#pfPhoto').innerHTML = `${pic() ? `<img src="${pic()}" alt="" />` : ic('user', 34)}<i>${ic('camera', 15)}</i>`; del.remove(); cb?.(); };
      q('#pfSave').onclick = () => { const o = MT().profile(); o.name = N.value.trim().slice(0, 40) || 'Mein Alpen-Profil'; o.bio = B.value.trim().slice(0, 90) || 'Unterwegs in den Schweizer Bergen'; o.motiv = mot; o.favAct = act; Z.G.forEach(([k]) => (o[k] = +q('#zs-' + k).value)); MT().saveProfile(o); AP.haptic?.(10); AP.toast('Profil und Ziele gespeichert'); close(); cb?.(); };
    });
  };

  // ---------- Fest: einmal pro geschafftem Ziel ----------
  Z.news = (badges) => {
    const M = Z.month(), g = Z.goals(), nY = LB().of(LB().thisYear()).length, now = [...badges.filter((b) => b.ok).map((b) => ['b:' + b.n, `Abzeichen «${b.n}»`]), ...M.list.filter((q) => q.ok).map((q) => [`m:${M.id}:${q.id}`, q.t]), ...(nY >= g.goal ? [[`y:${LB().thisYear()}`, 'Jahresziel erreicht']] : [])], seen = AP.store.get('zielFest', null), ids = now.map((x) => x[0]);
    if (!Array.isArray(seen)) { AP.store.set('zielFest', ids); return []; } const neu = now.filter((x) => !seen.includes(x[0])); if (neu.length) AP.store.set('zielFest', [...new Set([...seen, ...ids])].slice(-300)); return neu.map((x) => x[1]);
  };
  Z.party = (L) => {
    if (!L.length) return; const el = document.createElement('div'); el.className = 'zi-party'; el.setAttribute('role', 'status'); el.innerHTML = `<canvas aria-hidden="true"></canvas><div>${ic('star', 26)}<span><b>Geschafft</b>${L.slice(0, 3).map((t) => `<small>${esc(t)}</small>`).join('')}</span></div>`; document.body.appendChild(el); AP.haptic?.(20); const end = () => el.remove(); el.onclick = end; setTimeout(end, 5200);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const c = el.firstChild, W = (c.width = innerWidth), H = (c.height = innerHeight), x = c.getContext('2d'), C = ['#0E8A5F', '#E0662B', '#2A78D0', '#F2B824', '#8A56C9', '#fff'], P = Array.from({ length: 110 }, (_, i) => ({ x: W / 2 + (Math.random() - 0.5) * 80, y: H * 0.24, a: (Math.random() - 0.5) * 13, b: -Math.random() * 11 - 2, r: Math.random() * 6, s: 4 + Math.random() * 6, c: C[i % C.length] })); let n = 0;
    (function f() { if (!el.isConnected || n++ > 260) return; x.clearRect(0, 0, W, H); for (const p of P) { p.b += 0.26; p.a *= 0.985; p.b *= 0.985; p.x += p.a; p.y += p.b; p.r += 0.12; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.scale(1, Math.cos(p.r * 2)); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66); x.restore(); } requestAnimationFrame(f); })();
  };
})();
