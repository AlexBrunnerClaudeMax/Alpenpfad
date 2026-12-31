/* Packliste: entsteht aus der gewählten Tour (Dauer, Höhe, Wetter, Saison) */
(function () {
  'use strict';
  const AP = window.AP;
  const P = (AP.pack = {});

  P.build = (t, wx, planOpt) => {
    const h = t.min / 60;
    const items = [];
    const add = (group, name, why) => {
      if (items.some((x) => x.name === name)) return;
      items.push({ group, name, why: why || '' });
    };
    const winter = t.winter;
    const tmin = wx?.verdict?.tmin;
    const sac = String(t.sacScale || t.tech || '');
    const water = Math.max(0.5, Math.round((h * 0.45 + (winter ? 0 : 0.3)) * 2) / 2);

    add('Basis', `Wasser, ${String(water).replace('.', ',')} Liter`, `für ${AP.fmtMin(t.min)} Gehzeit`);
    add('Basis', h > 3 ? 'Proviant für unterwegs' : 'Snack / Riegel');
    if (AP.tour?.travelMode?.() === 'auto') add('Basis', 'Kleingeld oder App für den Parkplatz');
    else add('Basis', 'ÖV-Billett (Fahrkarte), Halbtax oder GA');
    add('Basis', 'Handy geladen' + (h > 4 ? ' und Powerbank' : ''), h > 4 ? 'lange Tour, GPS braucht Strom' : '');
    add('Basis', 'Kleine Erste-Hilfe-Apotheke und Blasenpflaster');
    add('Basis', 'Ausweis und etwas Bargeld', 'Hütten und Bergbahnen oft ohne Karte');

    if (winter) {
      if (t.kind !== 'skitour') add('Kleidung', 'Warme, wasserdichte Winterschuhe');
      add('Kleidung', 'Zwiebelprinzip: Funktionsshirt, Fleece, Daunen- oder Isojacke');
      add('Kleidung', 'Wasserdichte Jacke und Hose');
      add('Kleidung', 'Mütze, warme Handschuhe und Ersatzhandschuhe');
      if (t.kind === 'snowshoe') add('Kleidung', 'Gamaschen', 'gegen Schnee im Schuh');
      add('Ausrüstung', 'Sonnenbrille und Sonnencreme', 'Schnee reflektiert stark');
      add('Ausrüstung', 'Thermoskanne mit warmem Tee');
      if (t.kind === 'winterhike') add('Ausrüstung', 'Gleitschutz für die Schuhe (Grödel)', 'gegen Ausrutschen auf Eis');
      if (t.kind !== 'winterhike' || t.up >= 300) add('Ausrüstung', 'Stöcke mit Schneetellern');
      if (t.kind === 'skitour') {
        add('Notfall', 'LVS-Gerät, eingeschaltet und Batterie geprüft', 'Sender, mit dem man Verschüttete findet. ' + 'Pflicht abseits gesicherter Pisten.');
        add('Notfall', 'Lawinenschaufel und Sonde');
        add('Notfall', 'Erste Hilfe und Rettungsdecke, wenn vorhanden Lawinenairbag');
        add('Ausrüstung', 'Tourenski mit Bindung, Skischuhe, Felle und Harscheisen');
        add('Ausrüstung', 'Skibrille und Skihelm');
        add('Notfall', 'Biwaksack', 'Schutz bei Unfall oder Wettersturz');
      }
      if (t.kind === 'snowshoe' && t.sac) {
        add('Notfall', 'LVS-Gerät, eingeschaltet und Batterie geprüft', 'Sender, mit dem man Verschüttete findet. ' + 'Die Route ist nicht gesichert.');
        add('Notfall', 'Lawinenschaufel und Sonde');
        add('Notfall', 'Biwaksack');
      }
      if (h >= 4) add('Ausrüstung', 'Stirnlampe', 'im Winter wird es früh dunkel');
      if (t.kind === 'snowshoe') {
        add('Ausrüstung', 'Schneeschuhe (oft im Sportgeschäft vor Ort zu mieten)');
        if (!t.sac) add('Sicherheit', 'Nur auf dem signalisierten Trail bleiben', 'abseits davon braucht es LVS-Gerät, Schaufel, Sonde und Lawinenwissen');
        else add('Sicherheit', 'Route und Hänge selbst beurteilen', 'nicht markiert und nicht gesichert');
      }
      add('Sicherheit', 'Lawinenbulletin am Vorabend und am Morgen prüfen');
    } else {
      const alpine = (t.max || 0) >= 2000 || t.up >= 700;
      add('Kleidung', alpine ? 'Wanderschuhe mit gutem Profil, knöchelhoch' : 'Bequeme Wanderschuhe', alpine ? `bis ${AP.fmtNum(t.max)} m und ${AP.fmtNum(t.up)} m Aufstieg` : '');
      add('Kleidung', 'Regenjacke', 'Wetter in den Bergen ändert schnell');
      if ((t.max || 0) >= 1600 || (tmin != null && tmin < 10)) add('Kleidung', 'Warme Zwischenschicht (Fleece)', tmin != null ? `oben ${Math.round(tmin)}° am kältesten` : `bis ${AP.fmtNum(t.max)} m`);
      if ((t.max || 0) >= 2400 || (tmin != null && tmin < 5)) add('Kleidung', 'Mütze und dünne Handschuhe');
      add('Kleidung', 'Ersatz-T-Shirt');
      if (AP.data.offSeason?.(t, t.date || Date.now())) {
        add('Kleidung', 'Warme Jacke, Mütze und Handschuhe', 'Sommerweg in der Winterzeit');
        add('Ausrüstung', 'Grödel / Spikes für vereiste Stellen', 'Sommerweg in der Winterzeit');
        add('Ausrüstung', 'Stirnlampe', 'im Winter wird es früh dunkel');
      }
      if ((t.max || 0) >= 1500 || (wx?.uv ?? 0) >= 5) add('Ausrüstung', 'Sonnencreme, Sonnenbrille und Hut', wx?.uv ? `UV-Index ${Math.round(wx.uv)}` : 'Sonne ist in der Höhe stärker');
      if (t.dn >= 700 || t.up >= 900) add('Ausrüstung', 'Wanderstöcke', `${AP.fmtNum(t.dn)} m Abstieg schonen die Knie`);
      // T-Skala-spezifische Sicherheitsausrüstung (T3 bis T6)
      if (/^T3\b/.test(sac)) add('Sicherheit', 'Feste Bergschuhe mit griffiger Profilsohle', 'T3-Bergwanderweg mit ausgesetzten oder steilen Stellen');
      if (/^T[4-6]\b/.test(sac)) {
        add('Sicherheit', 'Steinschlaghelm', `${sac}-Alpinwanderung mit Steinschlag- oder Kletterstellen`);
        add('Notfall', 'Rettungsdecke und Biwaksack', `${sac}-Gelände – Schutz bei Wettersturz oder Wartezeit`);
        add('Kleidung', 'Robuste Handschuhe', 'Schutz an Felsen, Ketten oder Drahtseilen');
      }
      if (h >= 6 && !AP.data.offSeason?.(t, t.date || Date.now())) add('Ausrüstung', 'Stirnlampe', 'lange Tour, Reserve bei Verspätung');
      if (wx?.verdict?.level !== 'g') add('Ausrüstung', 'Rucksack-Regenhülle');
    }
    // Automatische Dämmerungs- & Sonnenuntergangs-Prüfung (exakte Sonnenzeit via dayplan.js)
    const setH = AP.dayplan?.setHour ? AP.dayplan.setHour(planOpt?.date || t.date || Date.now()) : null;
    const estEnd = planOpt?.end instanceof Date ? planOpt.end.getHours() + planOpt.end.getMinutes() / 60 : null;
    if (setH != null && ((estEnd != null && estEnd >= setH - 0.75) || (!estEnd && h >= Math.max(4, setH - 12)))) {
      const sh = Math.floor(setH), sm = String(Math.round((setH - sh) * 60)).padStart(2, '0');
      add('Ausrüstung', 'Stirnlampe (mit geladenem Akku)', `Sonnenuntergang ca. ${sh}:${sm} Uhr – Ankunft nahe an der Dämmerung`);
    }
    add('Sicherheit', 'Jemandem sagen, welche Tour du machst');
    return items;
  };

  P.render = (box, plan) => {
    const done = new Set(plan.packed || []);
    const groups = {};
    plan.items.forEach((it, i) => (groups[it.group] = groups[it.group] || []).push({ ...it, i }));
    // offen bleibt, was man gerade offen hat; beim ersten Mal die erste Gruppe, in der noch etwas fehlt
    const was = AP.$$('.pack-grp', box), open = new Set(was.length ? was.filter((d) => d.open).map((d) => d.dataset.g) : [(Object.entries(groups).find(([, l]) => l.some((it) => !done.has(it.i))) || [])[0]]);
    if (AP.$('#packAdd', box) && groups.Eigene) open.add('Eigene');
    const pct = plan.items.length ? Math.round((done.size / plan.items.length) * 100) : 0;
    const sum = box.closest('.fold')?.querySelector('summary small'); if (sum) sum.textContent = `${done.size} von ${plan.items.length} eingepackt`;
    box.innerHTML = `
      <div class="progress"><i style="width:${pct}%"></i></div>
      ${Object.entries(groups).map(([g, list]) => { const n = list.filter((it) => done.has(it.i)).length, full = n === list.length; return `<details class="pack-grp ${full ? 'full' : ''}" data-g="${AP.esc(g)}" ${open.has(g) ? 'open' : ''}><summary><b class="grow">${AP.esc(g)}</b><span class="num">${full ? AP.ic('check', 16) : ''}${n} von ${list.length}</span>${AP.ic('next', 15)}</summary>${list.map((it) => `
        <div class="pack-row"><label class="pack-item ${done.has(it.i) ? 'done' : ''}"><input type="checkbox" data-i="${it.i}" ${done.has(it.i) ? 'checked' : ''}><span>${AP.esc(it.name)}${it.why ? `<br><em>${AP.esc(it.why)}</em>` : ''}</span></label>${it.own ? `<button class="pack-del" type="button" data-del="${it.i}" aria-label="${AP.esc(it.name)} entfernen">${AP.ic('close', 16)}</button>` : ''}</div>`).join('')}</details>`; }).join('')}
      <div class="row pack-add" style="gap:8px;margin-top:12px"><input class="search grow" id="packAdd" placeholder="Eigener Gegenstand" aria-label="Eigenen Gegenstand hinzufügen"><button class="btn" id="packAddBtn" aria-label="Hinzufügen">${AP.ic('plus', 18)}</button></div>`;
    AP.$$('input[type=checkbox]', box).forEach((c) => (c.onchange = () => {
      const i = +c.dataset.i;
      c.checked ? done.add(i) : done.delete(i);
      plan.packed = [...done];
      AP.mytour.save(plan);
      AP.haptic(6);
      P.render(box, plan);
    }));
    // Löschen: Häkchen der folgenden Einträge rücken mit
    AP.$$('[data-del]', box).forEach((b) => (b.onclick = () => {
      const i = +b.dataset.del;
      plan.items.splice(i, 1);
      plan.packed = [...done].filter((j) => j !== i).map((j) => (j > i ? j - 1 : j));
      AP.mytour.save(plan);
      AP.haptic(6);
      P.render(box, plan);
    }));
    const addIt = () => { const v = AP.$('#packAdd', box).value.trim(); if (!v) return; plan.items.push({ group: 'Eigene', name: v.slice(0, 120), own: true }); AP.mytour.save(plan); P.render(box, plan); AP.$('#packAdd', box)?.focus(); };
    AP.$('#packAddBtn', box).onclick = addIt;
    AP.$('#packAdd', box).onkeydown = (e) => { if (e.key === 'Enter') addIt(); };
  };
})();
