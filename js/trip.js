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
    const kind = !b ? 'none' : b.w.kind === 'storm' ? 'rain' : b.w.gale ? 'grey' : b.w.kind;
    // Die wichtigste Warnung steht immer im Kasten: zum besten Gebiet, sonst zu einem sonnigen Gebiet mit Sturm oder Gewitter
    const al = b && W.alert(b.r.id, iso), sb = b && b.w.risk !== 'r' ? W.sunnyBad(iso, only).filter((x) => x.r.id !== b.r.id) : [];
    const warn = !b ? '' : `${al ? `<span class="s-warn ${al.l}">${AP.ic('alert', 15)}<span>${AP.esc(al.x)}</span></span>` : ''}${sb.length ? `<span class="s-warn r">${AP.ic('alert', 15)}<span>Trotz Sonne nicht: ${AP.esc(sb[0].r.n)} (${AP.esc(sb[0].w.warn[0][1])})${sb.length > 1 ? ` und ${sb.length - 1} ${sb.length === 2 ? 'weiteres Gebiet' : 'weitere Gebiete'}` : ''}</span></span>` : ''}`;
    const nx = b && W.betterDay(iso, only), next = nx ? `<button type="button" class="s-next" data-leadday="${nx.i}">${AP.ic('calendar', 16)}<span>Schöner ${TR.when(nx.iso)}${nx.of > 1 ? `, in ${nx.n} von ${nx.of} Gebieten` : ''}</span>${AP.ic('next', 14)}</button>` : '';
    return { kind, best: b || null, html: `<span class="s-fx" aria-hidden="true">${FX[kind] || ''}</span><small class="s-when">${AP.esc(TR.text())}</small>${b ? `<p>${W.lead(iso, only, area, true)}</p>${warn}${next}<span class="s-fact num">${AP.where.icon(b.w, 'wxi sm')}${Math.round(b.w.high.tmax)}° am Berg, ${b.w.wet ? b.w.txt : W.hrs(b.w.sun)}${off(iso) === 0 ? `, hell bis ${AP.fmtTime(AP.dayplan.sun(iso).set)}` : ''}</span>${W.stand()?.stale ? `<span class="s-warn">${AP.ic('info', 15)}<span>${AP.offTxt('Wetterdienst')}: Stand von ${new Date(W.stand().at).toLocaleDateString('de-CH', { weekday: 'long' })}, ${AP.fmtTime(W.stand().at)} Uhr</span></span>` : ''}` : W.failed ? `<p>${navigator.onLine === false ? 'Kein Netz, darum kein Wetter.' : 'Wetter gerade nicht erreichbar.'}</p><span class="s-warn">${AP.ic('info', 15)}<span>Touren und Karte gehen trotzdem. Prüfe das Wetter vor dem Start.</span></span><button type="button" class="btn sm s-again" data-wxagain>Nochmals versuchen</button>` : ''}` };
  };
  TR.paint = (box, iso, only, area) => {
    const s = TR.sky(iso, only, area), key = s.kind + s.html;
    if (box._sky === key) return s;
    box._sky = key; box.className = `sky sk-${s.kind}`; box.innerHTML = s.html;
    const nd = AP.$('[data-leadday]', box); if (nd) nd.onclick = () => { AP.haptic(6); AP.discover.setDay(+nd.dataset.leadday); if (AP.app.view === 'discover') AP.discover.render(AP.$('#view')); };
    const ag = AP.$('[data-wxagain]', box); if (ag) ag.onclick = async () => { ag.disabled = true; ag.textContent = 'Lädt …'; const ok = await AP.where.load().then(() => true, () => false); if (ok) { if (AP.app.view === 'discover') AP.discover.render(AP.$('#view')); else AP.emit('trip'); } else { AP.toast('Immer noch nicht erreichbar'); ag.disabled = false; ag.textContent = 'Nochmals versuchen'; } };
    return s;
  };

  // Die Karte «Dein Plan» für Wetter, Meine und Berg-KI. opts.day = Tag auch hier wählbar, opts.go = Knopf zu den Touren
  // Passt die geplante Tour an einem anderen Tag klar besser? (js/check.js)
  TR.betterHtml = (t, iso) => { const b = AP.check.better(t, iso); return b ? `<button type="button" class="trip-better" data-better="${b.iso}" data-bi="${b.i}">${AP.ic('calendar', 18)}<span class="grow"><b>${b.txt} passt es besser</b><small>${AP.esc(b.why)}</small></span><em>Verschieben</em></button>` : ''; };

  const cards = new Set();
  TR.card = (box, opts = {}) => {
    if (!box) return;
    cards.forEach((c) => { if (!c.box.isConnected) cards.delete(c); });
    const c = { box, opts, open: false }; cards.add(c);
    box.classList.add('trip'); if (opts.slim) box.classList.add('slim'); draw(c);
    Promise.all([AP.where.load().catch(() => {}), AP.data.ready, AP.settings.season === 'winter' ? AP.avalanche.load().catch(() => {}) : 0]).then(() => box.isConnected && draw(c));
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
    act.innerHTML = `${opts.go === false ? '' : `<button type="button" class="btn sm primary" data-tgo>${AP.ic('compass', 16)} Touren dazu zeigen</button>`}<button type="button" class="btn sm" data-ted aria-expanded="${c.open}" aria-label="${c.open ? 'Fertig' : `Startort${opts.day === false ? '' : ', Tag'} und Umkreis ändern`}">${AP.ic(c.open ? 'check' : 'sliders', 16)} ${c.open ? 'Fertig' : 'Ändern'}</button>`;
    const go = AP.$('[data-tgo]', act); if (go) go.onclick = () => { AP.haptic(6); AP.discover.showPlan(); };
    AP.$('[data-ted]', act).onclick = () => { AP.haptic(5); c.open = !c.open; draw(c); };
    ed.hidden = !c.open;
    if (!c.open) { ed.innerHTML = ''; return; }
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return { i, iso: AP.isoDate(d), d }; });
    ed.innerHTML = `${opts.day === false ? '' : `<div class="chips scroll trip-days">${days.map((x) => `<button type="button" class="chip sm ${x.i === p.i ? 'on' : ''}" aria-pressed="${x.i === p.i}" data-td="${x.i}">${AP.discover.dayPic(x.iso).icon || ''}<span>${x.i === 0 ? 'Heute' : x.i === 1 ? 'Morgen' : x.d.toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric' })}</span></button>`).join('')}</div>`}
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
  TR.wxFor = (t, iso = TR.get().iso) => { const w = AP.where.day(AP.where.ofTour(t), iso); return w ? `<span class="tw" title="Wetter im Gebiet ${AP.esc(TR.when(iso))}">${AP.where.icon(w, 'wxi sm')}${TR.short(w)}</span>` : ''; };
  // Ein Tag in zwei, drei Wörtern: Gefahr vor Regen vor Sonne
  TR.short = (w) => (w.risk === 'r' ? (w.gale ? `Sturm ${Math.round(w.gust)} km/h` : w.kind === 'storm' ? 'Gewitter' : w.txt) : w.wet ? w.txt : AP.where.hrs(w.sun));
  // Bester Tag der nächsten Woche für eine Tour, nach dem gleichen Urteil wie überall. Passt keiner, steht das da, mit dem Grund.
  TR.bestFor = (t) => {
    const b = AP.check.best(t); if (!b) return '';
    if (b.v.l === 'r') return `<span class="tw best no" title="In den nächsten sieben Tagen">${AP.ic('alert', 18)}<span><b>Eher nicht</b><small>${AP.esc((b.v.red[0] || '').split(', ')[0])}</small></span></span>`;
    const n = b.i === 0 ? 'Heute' : b.i === 1 ? 'Morgen' : b.d.toLocaleDateString('de-CH', { weekday: 'short' }).replace('.', '');
    return `<span class="tw best" title="Bester Tag der nächsten Woche">${AP.where.icon(b.w, 'wxi sm')}<span><b>${n}</b><small>${b.v.l === 'g' ? AP.esc(TR.short(b.w)) : 'mit Vorsicht'}</small></span></span>`;
  };
  // Geplante Tour, solange sie noch vor einem liegt
  TR.nextHtml = () => {
    const pl = AP.mytour.get(); if (!pl?.date || off(pl.date) < 0) return '';
    const t = AP.data.get(pl.key); if (!t) return '';
    return `<button type="button" class="trip-next" data-go="mytour">${AP.ic('flag', 17)}<span class="grow"><small>${AP.mytour.active ? 'Unterwegs' : `Geplant ${TR.when(pl.date)}`}</small><b>${AP.esc(t.name)}</b></span>${TR.wxFor(t, pl.date)}${AP.ic('next', 16)}</button>`;
  };
})();
