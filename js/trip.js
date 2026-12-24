/* Dein Plan: Tag, Startort und Umkreis gelten in der ganzen App. Die Himmelskarte zeigt sie überall gleich. */
(function () {
  'use strict';
  const AP = window.AP;
  const TR = (AP.trip = {});
  const off = (iso) => Math.round((new Date(iso + 'T12:00') - new Date(AP.isoDate(new Date()) + 'T12:00')) / 864e5);

  // Alles aus einer Hand: Entdecken ist die einzige Stelle, an der diese Wahl gespeichert ist
  TR.get = () => {
    const d = AP.discover.date(), ring = AP.discover.ring();
    return { iso: AP.isoDate(d), i: off(AP.isoDate(d)), home: AP.home(), km: ring ? ring.km : null, ring, regs: AP.discover.regs() };
  };
  // «heute», «morgen», «am Freitag»
  TR.when = (iso) => { const i = off(iso); return i === 0 ? 'heute' : i === 1 ? 'morgen' : 'am ' + new Date(iso + 'T12:00').toLocaleDateString('de-CH', { weekday: 'long' }); };
  const longDay = (iso) => { const i = off(iso), d = new Date(iso + 'T12:00'); return (i === 0 ? 'Heute' : i === 1 ? 'Morgen' : d.toLocaleDateString('de-CH', { weekday: 'long' })) + ', ' + d.toLocaleDateString('de-CH', { day: 'numeric', month: 'short' }); };
  TR.text = (p = TR.get()) => `${longDay(p.iso)} · ${p.regs.length ? (p.regs.length > 2 ? `${p.regs.length} Regionen` : p.regs.map((r) => r.n).join(' und ')) : p.home ? `ab ${p.home.name}${p.km ? `, ${p.km} km` : ', ganze Schweiz'}` : 'ganze Schweiz'}`;

  // Himmel zum Wetter: Sonne, Wolken, Regen oder Schnee. Bewegt sich kurz und wird dann ruhig (spart Akku).
  const FX = {
    sun: '<i class="s-sun"></i>',
    fair: '<i class="s-sun"></i><i class="s-cl a"></i>',
    mix: '<i class="s-sun"></i><i class="s-cl a"></i><i class="s-cl b"></i>',
    grey: '<i class="s-cl a"></i><i class="s-cl b"></i>',
    rain: '<i class="s-cl a"></i>' + Array.from({ length: 9 }, (_, k) => `<i class="s-dr" style="left:${58 + k * 4.6}%;animation-delay:${(k * 0.37) % 1.1}s"></i>`).join(''),
    snow: '<i class="s-cl a"></i>' + Array.from({ length: 10 }, (_, k) => `<i class="s-fl" style="left:${54 + k * 4.5}%;animation-delay:-${(k * 1.3) % 5}s"></i>`).join('')
  };
  // Kopf der Himmelskarte: Tag und Ort klein, darunter der Satz, der zählt
  TR.sky = (iso, only, area) => {
    const W = AP.where, rk = W.has(iso) ? W.rank(iso).filter((x) => !only || only.has(x.r.id)) : [], b = rk[0];
    const kind = !b ? 'none' : b.w.kind === 'storm' ? 'rain' : b.w.kind;
    return { kind, best: b || null, html: `<span class="s-fx" aria-hidden="true">${FX[kind] || ''}</span><small class="s-when">${AP.esc(TR.text())}</small>${b ? `<p>${W.lead(iso, only, area, true)}</p><span class="s-fact num">${AP.wxIcon(b.w.code, 'wxi sm')}${Math.round(b.w.high.tmax)}° am Berg, ${b.w.wet ? b.w.txt : W.hrs(b.w.sun)}</span>` : ''}` };
  };
  TR.paint = (box, iso, only, area) => {
    const s = TR.sky(iso, only, area), key = s.kind + s.html;
    if (box._sky === key) return s;
    box._sky = key; box.className = `sky sk-${s.kind}`; box.innerHTML = s.html;
    return s;
  };

  // Die Karte «Dein Plan» für Wetter, Meine und Berg-KI. opts.day = Tag auch hier wählbar, opts.go = Knopf zu den Touren
  // Wird es dort an einem anderen Tag klar schöner? Nur melden, wenn der gewählte Tag schlecht ist und der andere wirklich gut.
  TR.better = (t, iso) => {
    const W = AP.where, id = W.ofTour(t), cur = W.day(id, iso); if (!cur || cur.score >= 45) return null;
    let best = null;
    for (let i = new Date().getHours() < 9 ? 0 : 1; i < 7; i++) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); const x = AP.isoDate(d), w = x !== iso && W.day(id, x); if (w && w.score >= Math.max(50, cur.score + 25) && (!best || w.score > best.w.score + 6)) best = { iso: x, i, w }; }
    return best;
  };
  TR.betterHtml = (t, iso) => { const b = TR.better(t, iso); return b ? `<button type="button" class="trip-better" data-better="${b.iso}" data-bi="${b.i}">${AP.wxIcon(b.w.code, 'wxi sm')}<span class="grow"><b>${TR.when(b.iso).replace(/^./, (c) => c.toUpperCase())} ist es dort schöner</b><small>${AP.where.hrs(b.w.sun)} statt ${AP.where.hrs(AP.where.day(AP.where.ofTour(t), iso).sun)}</small></span><em>Verschieben</em></button>` : ''; };

  const cards = new Set();
  TR.card = (box, opts = {}) => {
    if (!box) return;
    cards.forEach((c) => { if (!c.box.isConnected) cards.delete(c); });
    const c = { box, opts, open: false }; cards.add(c);
    box.classList.add('trip'); if (opts.slim) box.classList.add('slim'); draw(c);
    Promise.all([AP.where.load().catch(() => {}), AP.data.ready]).then(() => box.isConnected && draw(c));
  };
  function draw(c) {
    const { box, opts } = c, p = TR.get(), only = AP.discover.regionsIn();
    if (!box._head) {
      box.innerHTML = '<div data-head></div><div class="trip-act"></div><div class="trip-edit" hidden></div>';
      box._head = box.firstElementChild;
    }
    TR.paint(box._head, p.iso, only, AP.discover.areaTxt());
    const lead = AP.$('[data-lead]', box._head); if (lead) lead.onclick = () => { AP.haptic(5); AP.where.detail(lead.dataset.lead, p.iso); };
    const act = box.children[1], ed = box.children[2];
    act.innerHTML = `${opts.go === false ? '' : `<button type="button" class="btn sm primary" data-tgo>${AP.ic('compass', 16)} Touren dazu zeigen</button>`}<button type="button" class="btn sm" data-ted aria-expanded="${c.open}">${AP.ic(c.open ? 'check' : 'sliders', 16)} ${c.open ? 'Fertig' : opts.slim ? 'Ändern' : opts.day === false ? 'Ort und Umkreis' : 'Plan ändern'}</button>`;
    const go = AP.$('[data-tgo]', act); if (go) go.onclick = () => { AP.haptic(6); AP.discover.showPlan(); };
    AP.$('[data-ted]', act).onclick = () => { AP.haptic(5); c.open = !c.open; draw(c); };
    ed.hidden = !c.open;
    if (!c.open) { ed.innerHTML = ''; return; }
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return { i, iso: AP.isoDate(d), d }; });
    ed.innerHTML = `${opts.day === false ? '' : `<div class="chips scroll trip-days">${days.map((x) => `<button type="button" class="chip sm ${x.i === p.i ? 'on' : ''}" aria-pressed="${x.i === p.i}" data-td="${x.i}">${AP.where.dayPic(x.iso).icon || ''}<span>${x.i === 0 ? 'Heute' : x.i === 1 ? 'Morgen' : x.d.toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric' })}</span></button>`).join('')}</div>`}
      <button type="button" class="trip-home" data-th>${AP.ic('home', 17)}<span class="grow">${p.home ? AP.esc(p.home.name) : 'Startort wählen'}</span><em>${p.home ? 'Ändern' : ''}</em></button>
      ${p.regs.length ? `<button type="button" class="trip-home" data-treg>${AP.ic('map', 17)}<span class="grow">${p.regs.length > 2 ? `${p.regs.length} Regionen` : AP.esc(p.regs.map((r) => r.n).join(' und '))}</span><em>Ändern</em></button>` : ''}
      ${p.home ? `<div class="res-rad" role="group" aria-label="Umkreis"><span>Umkreis</span>${AP.discover.RADII.map(([km, l]) => `<button type="button" data-tr="${km}" class="${!p.regs.length && (p.km || 999) === km ? 'on' : ''}" aria-pressed="${!p.regs.length && (p.km || 999) === km}">${l.replace(' km', '')}</button>`).join('')}</div>` : ''}`;
    AP.$$('[data-td]', ed).forEach((b) => (b.onclick = () => { AP.haptic(5); AP.discover.setDay(+b.dataset.td); }));
    const dr = AP.$('.trip-days', ed), don = dr && AP.$('.on', dr); if (don) dr.scrollLeft = Math.max(0, don.offsetLeft - dr.offsetLeft - 60);
    AP.$$('[data-tr]', ed).forEach((b) => (b.onclick = () => { AP.haptic(5); AP.discover.setRadius(+b.dataset.tr); }));
    const tg = AP.$('[data-treg]', ed); if (tg) tg.onclick = () => { AP.haptic(5); AP.discover.openFilter(); };
    AP.$('[data-th]', ed).onclick = () => AP.discover.pickOrigin(() => AP.discover.placedHome());
  }
  AP.on('trip', () => cards.forEach((c) => (c.box.isConnected ? draw(c) : cards.delete(c))));

  // Wetter am gewählten Tag für eine Tour, kurz. Leer, wenn die Prognose fehlt.
  TR.wxFor = (t, iso = TR.get().iso) => { const w = AP.where.day(AP.where.ofTour(t), iso); return w ? `<span class="tw" title="Wetter im Gebiet ${AP.esc(TR.when(iso))}">${AP.wxIcon(w.code, 'wxi sm')}${w.wet ? w.txt : AP.where.hrs(w.sun)}</span>` : ''; };
  // Schönster Tag der nächsten Woche für eine Tour, mit Sonne oder Regen. Kein guter Tag: das ehrlich sagen.
  TR.bestFor = (t) => {
    const W = AP.where, id = W.ofTour(t); let b = null;
    for (let i = new Date().getHours() < 10 ? 0 : 1; i < 7; i++) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); const w = W.day(id, AP.isoDate(d)); if (w && (!b || w.score > b.w.score + 4)) b = { i, d, w }; }
    if (!b) return '';
    const n = b.i === 0 ? 'Heute' : b.i === 1 ? 'Morgen' : b.d.toLocaleDateString('de-CH', { weekday: 'short' }).replace('.', '');
    return `<span class="tw best" title="Schönster Tag der nächsten Woche">${AP.wxIcon(b.w.code, 'wxi sm')}<span><b>${n}</b><small>${b.w.wet ? AP.esc(b.w.txt) : W.hrs(b.w.sun)}</small></span></span>`;
  };
  // Geplante Tour, solange sie noch vor einem liegt
  TR.nextHtml = () => {
    const pl = AP.mytour.get(); if (!pl?.date || off(pl.date) < 0) return '';
    const t = AP.data.get(pl.key); if (!t) return '';
    return `<button type="button" class="trip-next" data-go="mytour">${AP.ic('flag', 17)}<span class="grow"><small>${AP.mytour.active ? 'Unterwegs' : `Geplant ${TR.when(pl.date)}`}</small><b>${AP.esc(t.name)}</b></span>${TR.wxFor(t, pl.date)}${AP.ic('next', 16)}</button>`;
  };
})();
