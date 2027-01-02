/* Avatar, Teil 2: Aussehen und Ausrüstung wählen, drehen, speichern. Die Figur selbst zeichnet js/avatar3d.js, Fotos macht js/avatarfoto.js.
   Gespeichert wird die Auswahl (ap2_avatar3d): Aussehen, Lieblingssportarten, für jede Sportart eine Ausrüstung, dazu die eigenen Stücke mit Marke und Modell.
   Sportarten sind nur die, für die es in der App Touren oder Gebiete gibt. */
(function () {
  'use strict';
  const AP = window.AP;
  const AV = (AP.avatar = {});
  const KEY = 'avatar3d';

  const SKIN = ['#FBDCC8', '#F2C5A5', '#E3AE88', '#C98F68', '#A66E48', '#7F4F32', '#5A3622'], HAIRC = ['#1E1715', '#4A2F1E', '#7A4B2A', '#B5803F', '#E3C178', '#C65A2A', '#9A9A9C', '#EDEDED', '#3E6FB0', '#C2478A'], EYEC = ['#5B3A21', '#3E6B4F', '#3F78B5', '#7D8A94', '#8A6A2F'];
  const COL = ['#D62F2F', '#E87722', '#F2B824', '#4E9A3B', '#0F766E', '#2E7DD1', '#1F3A6E', '#7A4BB0', '#D4568F', '#8A5A33', '#4B5563', '#23282C', '#EEF1F3'];
  const NAMES = { '#D62F2F': 'Rot', '#E87722': 'Orange', '#F2B824': 'Gelb', '#4E9A3B': 'Grün', '#0F766E': 'Petrol', '#2E7DD1': 'Blau', '#1F3A6E': 'Dunkelblau', '#7A4BB0': 'Violett', '#D4568F': 'Pink', '#8A5A33': 'Braun', '#4B5563': 'Grau', '#23282C': 'Schwarz', '#EEF1F3': 'Weiss' };

  // Aussehen: gilt für alle Sportarten
  const LOOK = {
    sex: ['Figur', { mann: 'Mann', frau: 'Frau' }, { y: 0.88, h: 2.05, yaw: 0.35 }],
    body: ['Körperbau', { schmal: 'Schmal', mittel: 'Mittel', kraeftig: 'Kräftig' }, { y: 0.86, h: 2, yaw: 0.35 }],
    mouth: ['Mund', { laecheln: 'Lächeln', lachen: 'Breites Lächeln', ruhig: 'Ruhig' }, 'face'],
    hair: ['Frisur', { kurz: 'Kurz', buzz: 'Sehr kurz', scheitel: 'Scheitel', wild: 'Wild', locken: 'Locken', lang: 'Lang', schwanz: 'Rossschwanz', dutt: 'Dutt', zopf: 'Zopf', bob: 'Bob', glatze: 'Glatze' }, 'hair'],
    beard: ['Bart', { ohne: 'Ohne', stoppel: 'Stoppeln', schnauz: 'Schnauz', kinn: 'Kinnbart', voll: 'Vollbart' }, 'face']
  };
  // Ausrüstung: pro Sportart
  const GEAR = {
    top: ['Oberteil', { shirt: 'T-Shirt', fleece: 'Fleece', hardshell: 'Regenjacke', daunen: 'Daunenjacke', weste: 'Weste' }, { y: 1.1, h: 0.84, yaw: 0.35 }, 'topC'],
    bottom: ['Hose', { shorts: 'Kurz', trekking: 'Wanderhose', legging: 'Leggings', skihose: 'Skihose' }, { y: 0.52, h: 1.06, yaw: 0.4 }, 'botC'],
    shoes: ['Schuhe', { trail: 'Trailschuh', wanderschuh: 'Wanderschuh', bergschuh: 'Bergschuh', skischuh: 'Skischuh' }, { y: 0.14, h: 0.5, yaw: 0.75 }, 'shoeC'],
    gloves: ['Handschuhe', { ohne: 'Ohne', finger: 'Mit Fingern', faust: 'Fäustlinge' }, { y: 0.98, h: 0.62, x: 0.26, yaw: 0.2 }, 'gloveC'],
    head: ['Kopf', { ohne: 'Ohne', muetze: 'Mütze', stirnband: 'Stirnband', cap: 'Cap', hut: 'Sonnenhut', skihelm: 'Skihelm', kletterhelm: 'Kletterhelm' }, 'hair', 'hatC'],
    eyes: ['Brille', { ohne: 'Ohne', brille: 'Brille', sonnenbrille: 'Sonnenbrille', gletscher: 'Gletscher', skibrille: 'Skibrille' }, 'face', 'glassC'],
    pack: ['Rucksack', { ohne: 'Ohne', weste: 'Trailweste', tag: 'Rucksack klein', gross: 'Rucksack gross', lawinen: 'Mit Schaufel und Sonde' }, { y: 1.08, h: 0.92, yaw: 2.65 }, 'packC'],
    feet: ['An den Füssen', { ohne: 'Nichts', ski: 'Ski', tourenski: 'Tourenski', snowboard: 'Snowboard', schneeschuh: 'Schneeschuhe', steigeisen: 'Steigeisen' }, { y: 0.2, h: 0.95, yaw: 0.75, w: 1.3 }, 'gearC'],
    hand: ['In der Hand', { ohne: 'Nichts', winken: 'Winken', stoecke: 'Wanderstöcke', skistoecke: 'Skistöcke', pickel: 'Pickel', karte: 'Karte' }, { y: 0.84, h: 1.95, yaw: 0.35 }],
    mate: ['Mit dabei', { ohne: 'Niemand', hund: 'Hund', schlitten: 'Schlitten' }, { y: 0.7, h: 1.9, yaw: 0.45, w: 1.8 }]
  };
  const EXTRA = { gurt: 'Klettergurt', seil: 'Seil', lvs: 'LVS-Gerät', kamera: 'Kamera' };
  const COLS = ['topC', 'botC', 'shoeC', 'gloveC', 'hatC', 'glassC', 'packC', 'gearC'];

  const B = { head: 'ohne', eyes: 'ohne', top: 'shirt', bottom: 'trekking', shoes: 'wanderschuh', gloves: 'ohne', pack: 'ohne', feet: 'ohne', hand: 'ohne', mate: 'ohne', extra: [], topC: '#D62F2F', botC: '#4B5563', shoeC: '#8A5A33', gloveC: '#23282C', hatC: '#D62F2F', glassC: '#23282C', packC: '#E87722', gearC: '#2E7DD1' };
  const SPORTS = {
    wandern: ['Wandern', { head: 'cap', pack: 'tag', hand: 'stoecke' }],
    bergtour: ['Bergtour', { head: 'kletterhelm', hatC: '#F2B824', top: 'fleece', topC: '#0F766E', shoes: 'bergschuh', pack: 'gross', packC: '#2E7DD1', eyes: 'sonnenbrille', bottom: 'trekking', hand: 'pickel' }],
    winterwandern: ['Winterwandern', { head: 'muetze', top: 'daunen', gloves: 'faust', gloveC: '#D62F2F', shoes: 'bergschuh', hand: 'stoecke', pack: 'tag', packC: '#1F3A6E' }],
    schneeschuh: ['Schneeschuh', { head: 'muetze', hatC: '#E87722', top: 'hardshell', topC: '#0F766E', shoes: 'bergschuh', gloves: 'finger', pack: 'lawinen', packC: '#4B5563', feet: 'schneeschuh', hand: 'stoecke', extra: ['lvs'], gearC: '#E87722' }],
    skitour: ['Skitour', { head: 'stirnband', hatC: '#2E7DD1', eyes: 'sonnenbrille', top: 'daunen', topC: '#2E7DD1', shoes: 'skischuh', shoeC: '#F2B824', gloves: 'finger', pack: 'lawinen', packC: '#4B5563', feet: 'tourenski', hand: 'skistoecke', extra: ['lvs'], gearC: '#F2B824' }],
    ski: ['Ski', { head: 'skihelm', hatC: '#23282C', eyes: 'skibrille', glassC: '#E87722', top: 'hardshell', topC: '#D62F2F', bottom: 'skihose', botC: '#23282C', shoes: 'skischuh', shoeC: '#EEF1F3', gloves: 'finger', feet: 'ski', hand: 'skistoecke' }],
    snowboard: ['Snowboard', { head: 'muetze', hatC: '#7A4BB0', eyes: 'skibrille', glassC: '#2E7DD1', top: 'hardshell', topC: '#F2B824', bottom: 'skihose', botC: '#0F766E', gloves: 'faust', feet: 'snowboard', shoes: 'bergschuh', gearC: '#7A4BB0' }]
  };
  // Welche Teile man als eigenes Stück mit Marke und Modell anlegen kann: Name, Farbfeld, Foto auf der Figur (sonst nur Farben aus dem Foto)
  const SLOT = { top: ['Oberteil', 'topC', 1], bottom: ['Hose', 'botC', 1], shoes: ['Schuhe', 'shoeC'], gloves: ['Handschuhe', 'gloveC'], head: ['Kopfbedeckung', 'hatC'], eyes: ['Brille', 'glassC'], pack: ['Rucksack', 'packC', 1], feet: ['Ski, Board oder Schneeschuhe', 'gearC'] };
  const BRANDS = 'Arc’teryx,Atomic,Black Crows,Black Diamond,Blizzard,Buff,Burton,Columbia,Craft,Deuter,Dynafit,Fischer,Fjällräven,Gregory,Haglöfs,Hanwag,Head,Helly Hansen,Hestra,Icebreaker,Jack Wolfskin,Julbo,K2,Kjus,La Sportiva,Leki,Lowa,Mammut,Meindl,Millet,Montane,MSR,Nitro,Nordica,Norrøna,Oakley,Odlo,Ortovox,Osprey,Patagonia,Peak Performance,Petzl,Phenix,POC,Rab,Reusch,Rossignol,Salewa,Salomon,Scarpa,Schöffel,Scott,Smith,Stöckli,The North Face,TSL,Uvex,Vaude,Völkl,X-Bionic,Zag,Ziener'.split(',');
  // Haltung im Profil. Ausser bei «Mit Ausrüstung» sind die Hände frei
  const POSES = { normal: 'Mit Ausrüstung', fels: 'Fuss auf dem Fels', ausblick: 'In die Ferne schauen', freiheit: 'Arme ausbreiten', sprung: 'Luftsprung', jubel: 'Gipfeljubel', sieg: 'Faust hoch', zeigen: 'Auf den Gipfel zeigen', traeger: 'Hände an den Trägern', daumen: 'Daumen hoch', winken: 'Winken', huefte: 'Hände an der Hüfte', tanz: 'Gipfeltanz', dehnen: 'Dehnen' };
  // Diese Haltungen brauchen beide Füsse an ihrem Platz. Läuft die Figur los, nimmt sie ihre Ausrüstung in die Hand
  const FIXED = ['fels', 'sprung', 'tanz', 'dehnen'], YAW = { fels: -0.55, zeigen: 0.15, daumen: 0.1, traeger: 0.2 }, TALL = { jubel: 2.5, sprung: 2.85, tanz: 2.5, sieg: 2.45, dehnen: 2.45 };
  Object.assign(AV, { POSES, SPORTS, LOOK, GEAR, EXTRA, SLOT });

  const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k), isC = (c) => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c);
  // Masse von Frisur und Bart aus dem Foto: nur bekannte Felder in sinnvollen Grenzen
  const CUTN = { top: [0.003, 0.55], side: [0.002, 0.5], back: [0.002, 0.5], lift: [0.001, 0.07], sl: [0.0005, 0.05], part: [-0.7, 0.7], fringe: [-1, 1.5], line: [-0.1, 0.25], curl: [0, 0.015], wave: [0.015, 0.2] }, HK = [...Object.keys(CUTN), 'flow', 'c2', 'hm'], BK = ['bw', 'bd', 'bc', 'bm'];
  const within = (v, a, b) => (typeof v === 'number' && isFinite(v) ? Math.max(a, Math.min(b, v)) : null);
  AV.cut = (q) => {
    if (!q || typeof q !== 'object') return null; const r = {};
    for (const [k, [a, b]] of Object.entries(CUTN)) { const v = within(q[k], a, b); if (v !== null) r[k] = v; }
    if (['vor', 'seite', 'rueck', 'hoch', 'wirbel'].includes(q.flow)) r.flow = q.flow;
    for (const k of ['c2', 'bc']) if (isC(q[k])) r[k] = q[k]; for (const k of ['hm', 'bm']) if (q[k] === 1 || q[k] === 2) r[k] = q[k]; // 1 = Form und Farbe aus dem Foto, 2 = nur die Form
    if (Array.isArray(q.bw) && q.bw.length === 3) { const w = q.bw.map((v) => within(v, 0, 1)); if (!w.includes(null)) r.bw = w; }
    if (q.bd && typeof q.bd === 'object') { const d = {}; for (const k of ['m', 'k', 'w']) { const v = within(q.bd[k], 0, 0.05); if (v !== null) d[k] = v; } if (Object.keys(d).length === 3) r.bd = d; }
    return Object.keys(r).length ? r : null;
  };
  // Von Hand gewählt: die Masse aus dem Foto gelten dort nicht mehr
  const uncut = (a, L) => { if (!a.cut) return; a.cut = Object.fromEntries(Object.entries(a.cut).filter(([k]) => !L.includes(k))); if (!Object.keys(a.cut).length) a.cut = undefined; };
  const recol = (a) => { uncut(a, ['c2', 'bc']); if (a.cut) for (const k of ['hm', 'bm']) if (a.cut[k]) a.cut = { ...a.cut, [k]: 2 }; }; // andere Haarfarbe gewählt: Form behalten
  /* Nur bekannte Werte übernehmen. Was fehlt oder falsch ist, kommt aus der Vorlage. Gilt auch für Sicherungen von anderen Geräten */
  // Genauer Körper: [Name, von, bis, Schritt, Einheit, links, rechts]
  const BODY = { cm: ['Grösse', 140, 210, 1, 'cm'], kg: ['Gewicht', 35, 160, 1, 'kg'], mu: ['Muskeln', -1, 1.4, 0.1, '', 'wenig', 'viele'], sh: ['Schultern', -1, 1, 0.1, '', 'schmal', 'breit'], hu: ['Hüfte', -1, 1, 0.1, '', 'schmal', 'breit'], ba: ['Bauch', -0.6, 1.2, 0.1, '', 'flach', 'rund'], be: ['Beine und Arme', -1, 1, 0.1, '', 'kurz', 'lang'] };
  AV.BODY = BODY; AV.bodyClean = (x) => { if (!x || typeof x !== 'object' || !isFinite(x.cm) || !isFinite(x.kg)) return null; const o = {}; for (const [k, q] of Object.entries(BODY)) o[k] = Math.round(Math.min(q[2], Math.max(q[1], +x[k] || 0)) * 10) / 10; return o; };
  const START = (a) => (a.sex === 'frau' ? { cm: 166, kg: { schmal: 54, mittel: 61, kraeftig: 72 }[a.body] } : { cm: 178, kg: { schmal: 67, mittel: 75, kraeftig: 90 }[a.body] });
  AV.clean = (x) => {
    const o = x && typeof x === 'object' ? x : {}, r = { v: 1, sport: own(SPORTS, o.sport) ? o.sport : AP.settings?.season === 'winter' ? 'ski' : 'wandern', skin: isC(o.skin) ? o.skin : SKIN[1], hairC: isC(o.hairC) ? o.hairC : HAIRC[1], eyeC: isC(o.eyeC) ? o.eyeC : EYEC[1], fits: {}, face: o.face === true, ...(own(POSES, o.pose) && o.pose !== 'normal' ? { pose: o.pose } : {}), ...(o.fv === 2 ? { fv: 2 } : {}), fav: (Array.isArray(o.fav) ? o.fav : []).filter((s, i, L) => own(SPORTS, s) && L.indexOf(s) === i), items: [] };
    const txt = (t, n) => String(typeof t === 'string' ? t : '').replace(/[<>\u0000-\u001f]/g, '').replace(/\u00DF/g, 'ss').trim().slice(0, n);
    for (const q of Array.isArray(o.items) ? o.items.slice(0, 60) : []) if (q && /^k[a-z0-9]{3,12}$/.test(q.id) && own(SLOT, q.slot) && own(GEAR[q.slot][1], q.type) && q.type !== 'ohne' && isC(q.c1) && !r.items.some((z) => z.id === q.id)) r.items.push({ id: q.id, slot: q.slot, type: q.type, brand: txt(q.brand, 24), model: txt(q.model, 40), c1: q.c1, c2: isC(q.c2) ? q.c2 : '', ...(isC(q.c3) ? { c3: q.c3 } : {}), pic: q.pic === true && !!SLOT[q.slot][2] });
    for (const [k, d] of [['body', 'mittel'], ['mouth', 'laecheln'], ['hair', 'kurz'], ['beard', 'ohne']]) r[k] = own(LOOK[k][1], o[k]) ? o[k] : d;
    const cut = AV.cut(o.cut); if (cut) r.cut = cut; const bd = AV.bodyClean(o.bd); if (bd) r.bd = bd;
    r.sex = own(LOOK.sex[1], o.sex) ? o.sex : ['lang', 'schwanz', 'dutt', 'zopf', 'bob'].includes(r.hair) ? 'frau' : 'mann';
    for (const s of Object.keys(SPORTS)) {
      const d = { ...B, ...SPORTS[s][1] }, f = o.fits && typeof o.fits === 'object' && own(o.fits, s) && o.fits[s] && typeof o.fits[s] === 'object' ? o.fits[s] : {}, n = {};
      for (const k of Object.keys(GEAR)) n[k] = own(GEAR[k][1], f[k]) ? f[k] : d[k]; for (const k of COLS) n[k] = isC(f[k]) ? f[k] : d[k];
      n.extra = (Array.isArray(f.extra) ? f.extra : d.extra).filter((e, i, L) => own(EXTRA, e) && L.indexOf(e) === i); n.c2 = {}; for (const k of COLS) if (f.c2 && isC(f.c2[k])) n.c2[k] = f.c2[k];
      n.own = {}; for (const k of Object.keys(SLOT)) { const q = f.own && typeof f.own[k] === 'string' && r.items.find((z) => z.id === f.own[k] && z.slot === k); if (q) AV.wear(n, q); } r.fits[s] = n;
    }
    return r;
  };
  // Ein eigenes Stück anziehen, oder (drop) das Feld wieder freigeben
  AV.wear = (g, q) => { const c = SLOT[q.slot][1]; g.own[q.slot] = q.id; g[q.slot] = q.type; g[c] = q.c1; if (q.c2) g.c2[c] = q.c2; else delete g.c2[c]; if (q.slot === 'top') { if (q.pic && q.c3) g.c2.sleeveC = q.c3; else delete g.c2.sleeveC; } return g; };
  const drop = (g, k) => { if (g.own[k]) { delete g.own[k]; delete g.c2[SLOT[k][1]]; if (k === 'top') delete g.c2.sleeveC; } };
  const copy = (g, x = {}) => ({ ...g, own: { ...g.own }, c2: { ...g.c2 }, extra: [...g.extra], ...x });
  // Zieht die App etwas anderes an (Ski brauchen Skischuhe), ist das eigene Stück dort nicht mehr dabei
  const tidy = (a, g) => { for (const k of Object.keys(g.own)) { const q = a.items.find((z) => z.id === g.own[k]); if (!q || g[k] !== q.type) drop(g, k); } return g; };
  AV.exists = () => !!AP.store.get(KEY, null);
  AV.get = () => AV.clean(AP.store.get(KEY, null));
  // Gespeichert werden nur Ausrüstungen, die von der Vorlage abweichen
  AV.save = (a) => { const fits = {}; for (const s of Object.keys(SPORTS)) if (JSON.stringify(a.fits[s]) !== JSON.stringify(AV.clean({}).fits[s])) fits[s] = a.fits[s]; AP.store.set(KEY, { ...a, fits, _live: undefined }); };
  // Was nicht zusammenpasst, gleicht die App an: Skibindung braucht Skischuhe, zwei Sachen in einer Hand gehen nicht
  AV.fit = (g, k) => {
    if (k === 'feet') { if (['ski', 'tourenski'].includes(g.feet)) g.shoes = 'skischuh'; else if (g.feet !== 'ohne' && g.shoes === 'skischuh') g.shoes = 'bergschuh'; if (g.feet === 'steigeisen') g.shoes = 'bergschuh'; }
    if (k === 'shoes') { if (g.shoes !== 'skischuh' && ['ski', 'tourenski'].includes(g.feet)) g.feet = 'ohne'; if (g.shoes === 'skischuh' && ['snowboard', 'schneeschuh', 'steigeisen'].includes(g.feet)) g.feet = 'ohne'; if (g.shoes !== 'bergschuh' && g.feet === 'steigeisen') g.feet = 'ohne'; }
    if (k === 'head' && g.head === 'skihelm' && g.eyes === 'ohne') g.eyes = 'skibrille';
    return g;
  };
  const nameOf = (q, only) => [q.brand, q.model].filter(Boolean).join(' ') || (only ? '' : GEAR[q.slot][1][q.type]);
  // Was die Figur an Bildern und Schriftzügen braucht. a._live = Vorschau, solange man die Punkte setzt
  const marks = new Map(); // Punkte im Gesicht, pro Foto einmal gerechnet
  const faceOf = (a) => { // Foto vom Gesicht, gerade und unverzerrt: { cv } oder { wait }
    const L = a._live?.face; if (L) return { cv: L, sides: a._live.sides }; if (!a.face) return {}; const o = AP.avfoto.faceImg(a.fv || 1); if (!o) return {}; if (!o.v2) return { wait: o.p }; const s = AP.avfoto.sides(); return s.wait ? { wait: s.wait } : { cv: o.v2, sides: s.cvs };
  };
  const fits = new Map(); // verformter Kopf mit gemalter Haut, pro Foto und Körperbau
  const markOf = (cv) => { let m = marks.get(cv._n); if (!m) { m = AP.gesicht.find(cv); marks.set(cv._n, m); if (marks.size > 12) marks.delete(marks.keys().next().value); } return m; };
  const headOf = (a, cv, m, sides) => { const G = AP.gesicht, k = AP.figur.shapeOf(a), id = [cv._n, ...sides.map((s) => s._n), k].join('|'); let f = fits.get(id); if (!f) { f = G.fit(m.p, AP.figur.data(), k, cv); f.tone = G.colors(cv, m.p).skin; Object.assign(f, G.paint(f, [{ cv, p: m.p }, ...sides.map((s) => ({ cv: s, p: markOf(s).p }))], AP.figur.data(), k, f.tone)); f.cv._n = id; fits.set(id, f); if (fits.size > 4) fits.delete(fits.keys().next().value); } return f; };
  const dress = (a, real) => {
    const g = a.fits[a.sport], of = (k) => a.items.find((z) => z.id === g.own[k]), L = a._live || {}, pic = (k) => L[k] || (of(k)?.pic ? of(k).id : null), lab = (k) => { const q = of(k); return q?.brand ? [q.brand, q.slot === 'head' && q.type === 'muetze' ? q.c1 : q.slot === 'pack' ? q.c2 || '#23282C' : q.slot === 'feet' ? q.c2 || (q.type === 'snowboard' ? '#FFFFFF' : q.c1) : q.c1] : null; }, f = faceOf(a), W = [f.wait]; let face = null, m = null, head = null, hair = null;
    if (f.cv && real) { if (!AP.gesicht?.ready) W.push(AP.gesicht?.load().catch(() => {})); else { m = markOf(f.cv); if (m.ok > 0.5) { head = headOf(a, f.cv, m, f.sides || []); face = head.cv; if (a.cut?.hm || a.cut?.bm) { const q = L.face ? { cv: L.hair } : AP.avfoto.hairImg(); if (q.wait) W.push(q.wait); else if (q.cv && q.cv.width === AP.frisur.KM * 3) hair = AP.frisur.open(q.cv); } } } } else if (f.cv) face = AP.avfoto.face1(f.cv);
    const b = AP.avfoto.board({ big: real && !!face, face, top: pic('top'), bottom: pic('bottom'), pack: pic('pack'), texts: { ltop: lab('top'), lhead: lab('head'), lpack: lab('pack'), lgear: lab('feet') } }); W.push(b.wait); const w = W.filter(Boolean); return { ...b, head, hair, wait: w.length ? Promise.all(w) : null };
  };
  AV._dress = dress; // für Tests
  // Ein ruhiges Bild einer Haltung: die Bewegung bis zu dem Moment rechnen, der sie am besten zeigt
  const MOMENT = { sprung: 2.28, tanz: 0.35, dehnen: 2, freiheit: 2, sieg: 0.9 };
  const frameOf = (m, x, k) => { const mo = AP.figur.motion(m, x); let f = null; for (let t = 0, T = MOMENT[k] || 1; t < T; t += 0.04) f = mo.step(0.04, { yaw: 0.35, pitch: 0.06, go: false }); return f; };
  const loadTo = (v, a, me) => {
    const b = dress(a, v.fig), x = { ...a, _tx: b.tx }; if (!v.fig) { v.load(AP.av3d.build(x), b.cv ? b : null); return b.wait; }
    if (b.head) x._face = b.head; if (b.hair) x._hair = b.hair;
    const m = AP.figur.build(x), F = AP.figur, held = a.fits[a.sport].hand, act = F.rig && own(POSES, held); if ((me && F.rig && !still()) || act) F.rig(m); v.load(m, b.cv ? b : null); if (me) { me.mo = m.rigged ? F.motion(m, x, me.mo?.state) : null; me.fr = null; me.until = performance.now() + REST; } v.fr = act ? frameOf(m, x, held) : null; const w = [b.wait, m.wait].filter(Boolean); return w.length ? Promise.all(w) : null;
  };
  const newView = () => { const F = AP.figur; if (F?.ok) { const v = F.view(); if (v) { v.fig = true; return v; } F.ok = false; } return AP.av3d.view(); };
  const boot = () => AP.figur?.boot?.() || Promise.resolve(false), booted = () => !AP.figur?.boot || AP.figur.tried;
  AV.posed = (a) => (a.pose && a.pose !== 'normal' ? { ...a, fits: { ...a.fits, [a.sport]: { ...a.fits[a.sport], hand: a.pose } } } : a);
  // Fertiges Bild der Figur, zum Beispiel für die Profilkarte
  AV.figure = async (a, w, h, o = {}) => { await boot(); const q = AV.posed(a), tall = TALL[a.pose] || 0, cam = { ...low(q, { ...camOf(q), y: tall ? 1.02 + (tall + 0.1 - 2.3) / 2.6 : 1.02, h: Math.max(2.62, tall + 0.35) }), yaw: YAW[a.pose] ?? 0.35, pitch: 0.06, ...o }; for (let i = 0; i < 4; i++) { if (!shot(q, cam, 16)) return null; if (!shot.wait) break; await shot.wait; } pix.draw(cam, w, h, pix.fr); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(pix.cv, 0, 0, w, h); return c; };
  AV.describe = (a) => { const g = a.fits[a.sport], n = ['head', 'eyes', 'top', 'bottom', 'shoes', 'pack', 'feet', 'hand', 'mate'].filter((k) => g[k] !== 'ohne').map((k) => { const q = a.items.find((z) => z.id === g.own[k]); return [GEAR[k][1][g[k]], q && nameOf(q, 1)].filter(Boolean).join(' '); }); return `Dein Avatar, Ausrüstung ${SPORTS[a.sport][0]}: ${[...n, ...g.extra.map((e) => EXTRA[e])].join(', ')}`; };

  // ---------- Bühne: eine Zeichenfläche, die im Profil und im Editor steht ----------
  let view = null, pix = null, st = null; // st = { box, a, yaw, pitch, cam, raf, v }
  const FULL = { y: 0.9, h: 2.1, w: 1.24 }, dpr = () => (AP.figur?.ok ? [2, 1.4, 1, 1][slow] : slow ? 1 : Math.min(2, window.devicePixelRatio || 1)), still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const camOf = (a) => { const g = a.fits[a.sport]; return { ...FULL, w: g.mate !== 'ohne' ? 1.9 : g.feet === 'snowboard' ? 1.72 : ['ski', 'tourenski'].includes(g.feet) ? 1.6 : 1.34 }; };
  const need = () => { if (!view || view.lost() || (AP.figur?.ok && !view.fig)) { view?.cv.remove(); view = newView(); } return view; };
  /* Die Figur lebt: sie atmet, blinzelt, schaut, und auf Wunsch geht oder fährt sie (js/bewegung.js). Ruckelt es, wird gröber gezeichnet,
     zuletzt steht sie still. Nach einer Minute ohne Berührung, im Hintergrund und ausserhalb des Bildes ruht sie und braucht keinen Strom. */
  let slow = 0, tard = 0, lastT = 0, drawn = 0;
  const REST = 60000, alive = () => st?.mo && !still() && slow < 3 && !document.hidden && st.seen !== false && (st.go || performance.now() < st.until), wake = () => { if (st) { st.until = performance.now() + REST; ask(); } };
  function paint(now) {
    if (!st) return; st.raf = 0; if (!view) return; const b = st.box; if (!b.isConnected) { st = null; return; } const gap = now && lastT ? now - lastT : 0; if (gap > 0 && gap < 400) { if (gap > 48) { if (++tard > 14) { slow = Math.min(3, slow + 1); tard = 0; } } else tard = Math.max(0, tard - 0.5); } lastT = now || 0;
    const w = b.clientWidth, h = b.clientHeight; if (!w || !h) return; const c = st.cam, t = st.to, live = alive(); let go = false;
    for (const k of ['y', 'h', 'w']) { const d = (t[k] || 0) - (c[k] || 0); c[k] = Math.abs(d) < 0.004 || still() ? t[k] : c[k] + d * 0.22; if (c[k] !== t[k]) go = true; }
    if (st.turn != null) { const d = st.turn - st.yaw; st.yaw = Math.abs(d) < 0.01 || still() ? st.turn : st.yaw + d * 0.16; if (st.yaw === st.turn) st.turn = null; else go = true; }
    if (!st.drag && Math.abs(st.v) > 0.0015) { st.yaw += st.v; st.v *= 0.93; go = true; }
    // Im Stehen reichen 30 Bilder pro Sekunde
    if (live && !go && !st.drag && !(st.fr?.k > 0.02) && now && now - drawn < 27) { ask(); return; }
    if (st.mo && !still()) { const was = st.at || now || 0; if (live) st.fr = st.mo.step(Math.min(0.05, Math.max(0.004, ((now || was) - was) / 1000)), { yaw: st.yaw, pitch: st.pitch, go: st.go }); st.at = now || was; } else st.fr = null;
    drawn = now || 0; view.draw({ yaw: st.yaw, pitch: st.pitch, ...c }, Math.round(w * dpr()), Math.round(h * dpr()), st.fr || view.fr); if (go || live) ask(); else { lastT = 0; st.at = 0; }
  }
  const ask = () => { if (st && !st.raf) st.raf = requestAnimationFrame(paint); };
  AV.stage = (box, a, o = {}) => {
    if (st?.raf) cancelAnimationFrame(st.raf);
    const base = (q) => ({ ...camOf(q), ...o.frame }); st = { box, yaw: o.yaw ?? 0.4, pitch: o.pitch ?? 0.12, v: 0, drag: false, turn: null, cam: base(a), to: base(a), raf: 0, go: false, until: performance.now() + REST };
    box.tabIndex = 0; let on = false, pend = null; AP.$('.av-no', box)?.remove();
    // Beim ersten Mal muss die Figur laden, danach ist sie gleich da
    const begin = () => { if (st !== me || !box.isConnected) return; AP.$('.av-no', box)?.remove(); if (!need()) { box.insertAdjacentHTML('afterbegin', '<p class="av-no">Dieses Gerät kann die 3D-Figur nicht anzeigen.</p>'); return; } box.prepend(view.cv); on = true; if (pend) api.set(...pend); }; box.setAttribute('role', 'img');
    let last = null; const me = st, api = { set: (q, cam) => { box.setAttribute('aria-label', AV.describe(q) + '. Mit den Pfeiltasten drehen.'); last = q; if (!on) { pend = [q, cam]; return; } const w = loadTo(view, q, me); if (w) w.then(() => st === me && last === q && api.set(q, cam)); me.to = { ...low(q, cam || base(q)) }; if (st === me) ask(); }, go: (on) => { me.go = on; if (st === me) wake(); }, going: () => me.go, turn: (y) => { me.v = 0; me.turn = me.yaw + Math.atan2(Math.sin(y - me.yaw), Math.cos(y - me.yaw)); ask(); }, by: (d) => { me.v = 0; me.turn = (me.turn ?? me.yaw) + d; ask(); }, yaw: () => me.yaw };
    let id = null, x0 = 0, y0 = 0, p0 = 0, lx = 0, lt = 0;
    box.addEventListener('pointerenter', () => st === me && wake()); if (window.IntersectionObserver) { const io = new IntersectionObserver((L) => { if (st !== me) { io.disconnect(); return; } me.seen = L[L.length - 1].isIntersecting; if (me.seen) wake(); }); io.observe(box); }
    box.onpointerdown = (e) => { me.until = performance.now() + REST; if (e.target.closest('button') || id != null) return; id = e.pointerId; x0 = lx = e.clientX; y0 = e.clientY; p0 = me.pitch; lt = e.timeStamp; me.drag = true; me.turn = null; me.v = 0; try { box.setPointerCapture(id); } catch {} };
    box.onpointermove = (e) => { if (e.pointerId !== id) return; const k = (2 * Math.PI) / Math.max(260, Math.min(520, box.clientWidth)), d = e.clientX - lx; me.yaw += d * k; me.v = Math.max(-0.22, Math.min(0.22, (d * k * 16) / Math.max(8, e.timeStamp - lt))); lx = e.clientX; lt = e.timeStamp; if (o.tilt || e.pointerType === 'mouse') me.pitch = Math.max(-0.06, Math.min(0.75, p0 + (e.clientY - y0) * 0.005)); ask(); };
    box.onpointerup = box.onpointercancel = (e) => { if (e.pointerId !== id) return; id = null; me.drag = false; if (e.timeStamp - lt > 90 || still()) me.v = 0; ask(); };
    box.onkeydown = (e) => { const d = { ArrowLeft: -0.4, ArrowRight: 0.4 }[e.key]; if (d && e.target === box) { api.by(d); e.preventDefault(); e.stopPropagation(); } };
    AP.$$('[data-turn]', box).forEach((b) => (b.onclick = () => api.by(+b.dataset.turn)));
    if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (st === me) ask(); else ro.disconnect(); }); ro.observe(box); }
    api.set(a); if (booted()) begin(); else { view?.cv.remove(); box.insertAdjacentHTML('afterbegin', '<p class="av-no" role="status">Deine Figur wird geladen …</p>'); setTimeout(() => boot().then(begin), 30); } return api;
  };
  document.addEventListener?.('visibilitychange', () => { if (!document.hidden) wake(); });
  const TURN = () => `<button type="button" class="av-turn l" data-turn="-0.8" aria-label="Nach links drehen">${AP.ic('undo', 20)}</button><button type="button" class="av-turn r" data-turn="0.8" aria-label="Nach rechts drehen">${AP.ic('redo', 20)}</button>`;

  // Kleine Bilder der Auswahl, eines pro Bildschirm-Takt, damit nichts stockt
  let job = 0;
  const CAMS = { face: { y: 1.61, h: 0.36, yaw: 0.3 }, hair: { y: 1.63, h: 0.46, yaw: 0.6 } };
  // Die Frau ist etwas kleiner, der Blick geht dort tiefer
  const low = (a, c) => (a.sex === 'frau' && c ? { ...c, y: c.y * (c.y > 0.5 ? 0.93 : 1) } : c);
  const shot = (a, cam, px) => { if (!booted()) return false; if (!pix || pix.lost() || (AP.figur?.ok && !pix.fig)) pix = newView(); if (!pix) return false; const wt = loadTo(pix, a), c = low(a, CAMS[cam] || cam); shot.wait = wt; pix.draw({ pitch: 0.08, w: 0, ...c }, px, px, pix.fr); return true; };
  function thumbs(root, list) { const my = ++job; const seen = (q) => { const c = AP.$(`[data-th="${q.id}"]`, root), b = c?.getBoundingClientRect(); return !c || (b.bottom > -250 && b.top < innerHeight + 250); }; const next = () => { if (my !== job || !root.isConnected || !list.length) return; const i = list.findIndex(seen); if (i < 0) { setTimeout(next, 200); return; } const q = list.splice(i, 1)[0]; if (!q || my !== job || !root.isConnected) return; const c = AP.$(`[data-th="${q.id}"]`, root); if (c && shot(q.a, q.cam, c.width)) { if (shot.wait && !q.again) { q.again = true; list.unshift(q); shot.wait.then(next); return; } const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(pix.cv, 0, 0); } setTimeout(() => requestAnimationFrame(next), 30); }; boot().then(() => requestAnimationFrame(next)); }
  // Kopf als Profilbild
  AV.pic = (a) => { try { const q = a || AV.get(); if (!shot(q, { y: 1.6, h: 0.5, yaw: 0.3 }, 160)) return ''; const c = document.createElement('canvas'); c.width = c.height = 160; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 160); g.addColorStop(0, '#9CCDF0'); g.addColorStop(1, '#E8F3FA'); x.fillStyle = g; x.fillRect(0, 0, 160, 160); x.drawImage(pix.cv, 0, 0); return c.toDataURL('image/jpeg', 0.86); } catch { return ''; } };
  AV.photo = () => { if (!AV.exists()) return ''; const p = AP.store.get('avatarPic', ''); return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p) ? p : ''; };
  const keepPic = async (a, then) => { await boot(); for (let i = 0; i < 3; i++) { const w = dress(a, AP.figur?.ok).wait; if (!w) break; await w; } const hq = AP.figur?.ok && AP.figur.need('hair-' + a.hair); if (hq) await hq; AP.store.set('avatarPic', AV.pic(a)); then?.(); };
  AV.refreshPic = (then) => keepPic(AV.get(), then);

  // ---------- Karte im Profil ----------
  const mine = (a) => (a.fav.length ? Object.keys(SPORTS).filter((k) => a.fav.includes(k) || k === a.sport) : Object.keys(SPORTS));
  const wornHtml = (a) => { const g = a.fits[a.sport], L = Object.keys(SLOT).map((k) => a.items.find((z) => z.id === g.own[k])).filter((q) => q && (q.brand || q.model)); return L.length ? `<ul class="av-worn">${L.map((q) => `<li><i style="background:${q.c1}"></i><span>${SLOT[q.slot][0].split(',')[0]}</span><b>${AP.esc(nameOf(q))}</b></li>`).join('')}</ul>` : ''; };
  // Bühne im Profil mit Bergkulisse. over = was über dem Bild steht (Name, Zahlen)
  const rnd = (id, ic, l) => `<button type="button" class="av-rnd" id="${id}" aria-label="${l}">${AP.ic(ic, 20)}</button>`;
  AV.cardHtml = (over = '') => `<section class="av-card pr-hero" aria-label="Mein Avatar"><div class="av-stage" id="avStage">${over}${TURN()}<div class="av-side">${rnd('avGo', 'play', 'In Bewegung zeigen')}${rnd('avScene', 'image', 'Hintergrund wählen')}${rnd('avPose', 'user', 'Pose wählen')}${rnd('avShare', 'share', 'Profilkarte teilen')}</div></div><p class="av-cred" id="avCred"></p><div class="av-row"><div class="av-sports" id="avSports" role="radiogroup" aria-label="Sportart">${mine(AV.get()).map((k) => `<button type="button" role="radio" data-sp="${k}">${SPORTS[k][0]}</button>`).join('')}</div><button type="button" class="btn ${AV.exists() ? '' : 'primary'}" id="avEdit">${AP.ic('edit', 17)} ${AV.exists() ? 'Anpassen' : 'Gestalten'}</button></div><div id="avWorn"></div></section>`;
  let lastYaw = 0.4;
  AV.bindCard = (el, redraw, card) => {
    const box = AP.$('#avStage', el); if (!box || AP.$('#avEd')) return; // solange der Editor offen ist, gehört die Figur ihm
    const a = AV.get(), PR = AP.profil, s = AV.stage(box, AV.posed(a), { yaw: YAW[a.pose] ?? lastYaw, pitch: 0.06, frame: PR ? { y: 0.95, h: 2.78 } : null }), framed = () => { const t = TALL[a.pose] || 0; return PR ? { ...camOf(a), y: t ? 0.95 + (t + 0.1 - 2.3) / 2.4 : 0.95, h: Math.max(2.78, t + 0.42) } : undefined; }, show = (q = a) => s?.set(AV.posed(q), q === a ? framed() : undefined);
    // Kulisse hinter der Figur, in der Grösse der Bühne
    const back = () => { if (!PR || !box.isConnected || !box.clientWidth) return; const c = PR.paint(PR.scene(), box.clientWidth, box.clientHeight, 0.77), v = document.createElement('canvas'); v.width = c.width; v.height = c.height; v.className = 'av-back'; v.setAttribute('aria-hidden', 'true'); v.getContext('2d').drawImage(c, 0, 0); AP.$('.av-back', box)?.remove(); box.appendChild(v); const fo = PR.credit(PR.scene()), cr = AP.$('#avCred', el); if (cr) cr.innerHTML = fo ? `${AP.esc(fo.who)}. ${AP.esc(fo.ort)}, gerechnetes Bild` : ''; box.classList.toggle('dark', ['nacht', 'abend'].includes(PR.scene())); };
    back(); PR?.load().then(back); if (window.ResizeObserver && PR) { let w0 = box.clientWidth, h0 = box.clientHeight, t = 0; const ro = new ResizeObserver(() => { if (!box.isConnected) { ro.disconnect(); return; } if (Math.abs(box.clientWidth - w0) + Math.abs(box.clientHeight - h0) < 2) return; w0 = box.clientWidth; h0 = box.clientHeight; clearTimeout(t); t = setTimeout(back, 120); }); ro.observe(box); }
    const sb = AP.$('#avScene', el), pb = AP.$('#avPose', el), hb = AP.$('#avShare', el);
    const setPose = (k) => { if (k === 'normal') delete a.pose; else a.pose = k; AV.save(a); if (s?.going() && FIXED.includes(k)) { s.go(false); goMark(); } show(); if (s && YAW[k] != null) s.turn(YAW[k]); };
    // Auswahl mit Bildern: antippen zeigt die Haltung oder den Ort sofort auf der Bühne
    const pick = (title, list, cur, set, draw) => { AP.modal(`<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">${title}</h2><button class="icon-btn" data-close aria-label="Schliessen">${AP.ic('close')}</button></div><div class="pr-pick" role="radiogroup" aria-label="${title}">${list.map(([k, n]) => `<button type="button" role="radio" data-pk="${k}" aria-checked="${k === cur}" class="${k === cur ? 'on' : ''}"><canvas data-th="${k}" width="220" height="264" aria-hidden="true"></canvas><span>${n}</span></button>`).join('')}</div>`); const bx = AP.$('.pr-pick'); AP.$$('[data-pk]', bx).forEach((b) => (b.onclick = () => { AP.haptic?.(6); AP.$$('[data-pk]', bx).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); }); set(b.dataset.pk); setTimeout(() => AP.closeModal?.(), 160); })); AP.$('.on', bx)?.scrollIntoView?.({ block: 'nearest' }); draw(bx); };
    if (sb) sb.onclick = () => { AP.haptic?.(6); pick('Hintergrund wählen', Object.entries(PR.SCENES).map(([k, q]) => [k, q.n]), PR.scene(), (k) => { const p = AP.mytour.profile(); p.scene = k; AP.mytour.saveProfile(p); back(); }, (bx) => PR.load().then(() => AP.$$('canvas', bx).forEach((c) => { const im = PR.paint(c.dataset.th, 220, 264, 0.8); c.getContext('2d').drawImage(im, 0, 0, 220, 264); }))); };
    if (pb) pb.onclick = () => { AP.haptic?.(6); pick('Pose wählen', Object.entries(POSES), a.pose || 'normal', setPose, async (bx) => { for (const c of AP.$$('canvas', bx)) { if (!bx.isConnected) return; const k = c.dataset.th, im = await AV.figure({ ...a, pose: k === 'normal' ? undefined : k }, 220, 264); if (im) c.getContext('2d').drawImage(im, 0, 0); await new Promise((r) => setTimeout(r, 20)); } }); };
    const gb = AP.$('#avGo', el), goMark = () => { const on = !!s?.going(); gb.innerHTML = AP.ic(on ? 'pause' : 'play', 20); gb.setAttribute('aria-pressed', on); gb.setAttribute('aria-label', on ? 'Bewegung anhalten' : 'In Bewegung zeigen'); }; if (gb) { if (still() || !AP.figur?.motion) gb.hidden = true; gb.onclick = () => { AP.haptic?.(6); const on = !s?.going(); if (on && FIXED.includes(a.pose)) show({ ...a, pose: undefined }); else if (!on && FIXED.includes(a.pose)) show(); s?.go(on); if (on && Math.abs(Math.sin(s.yaw())) < 0.5) s.turn(0.95); goMark(); }; }
    if (hb) hb.onclick = () => PR.share({ a: AV.get(), scene: PR.scene(), ...(card?.() || {}) });
    const mark = () => AP.$$('[data-sp]', el).forEach((b) => { const on = b.dataset.sp === a.sport; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); mark(); const worn = AP.$('#avWorn', el), list = () => { worn.innerHTML = wornHtml(a); }; list();
    const row = AP.$('#avSports', el), cur = AP.$('.on', row); if (cur) row.scrollLeft = cur.offsetLeft - row.clientWidth / 2 + cur.offsetWidth / 2;
    AP.$$('[data-sp]', el).forEach((b) => (b.onclick = () => { AP.haptic?.(6); a.sport = b.dataset.sp; if (AV.exists()) { AV.save(a); keepPic(a, () => { const im = AP.$('#pfEditAv img', el); if (im && !AP.mytour.profile().avatar) im.src = AV.photo(); }); } mark(); list(); show(); if (s) lastYaw = s.yaw(); }));
    AP.$('#avEdit', el).onclick = () => { if (s) lastYaw = s.yaw(); AV.open(a, redraw); };
  };

  // ---------- Editor ----------
  const TABS = [['sport', 'Sportarten'], ['face', 'Gesicht'], ['hair', 'Haare'], ['wear', 'Kleider'], ['gear', 'Ausrüstung']];
  AV.open = (start, done) => {
    if (AP.$('#avEd')) return; const a = AV.clean(start || AP.store.get(KEY, null)), ed = document.createElement('div'), opener = document.activeElement; let tab = AV.exists() ? 'sport' : 'face', s = null, edit = null;
    ed.id = 'avEd'; ed.className = 'av-ed'; ed.setAttribute('role', 'dialog'); ed.setAttribute('aria-label', 'Avatar gestalten');
    ed.innerHTML = `<div class="av-left"><div class="av-head"><h2>Mein Avatar</h2><button type="button" class="btn sm hidden" id="avUndo" aria-label="Zufall rückgängig machen">${AP.ic('undo', 18)}</button><button type="button" class="btn sm" id="avRnd">Zufall</button><button type="button" class="btn sm primary" id="avOk">${AP.ic('check', 16)} Fertig</button></div><div class="av-stage" id="avEdStage">${TURN()}</div></div>
      <div class="av-right"><div class="av-tabs" role="tablist" aria-label="Was ändern?">${TABS.map(([k, l]) => `<button type="button" role="tab" data-at="${k}">${l}</button>`).join('')}</div><div class="av-opts" id="avOpts" role="tabpanel" tabindex="-1"></div></div>`;
    // Die Leiste mit dem Notruf bleibt immer frei, unten auf dem Handy, links am PC
    const place = () => { const t = AP.$('.tabbar'), r = t?.getBoundingClientRect(); ed.style.left = ed.style.paddingBottom = '0px'; if (!r || !r.height) return; if (r.height > r.width) ed.style.left = Math.round(r.right) + 'px'; else if (r.top > innerHeight / 2) ed.style.paddingBottom = Math.round(innerHeight - r.top) + 'px'; };
    document.body.appendChild(ed); document.body.classList.add('av-on'); place(); addEventListener('resize', place);
    const opts = AP.$('#avOpts', ed), g = () => a.fits[a.sport], camFor = () => (tab === 'face' || tab === 'hair' ? { y: 1.58, h: 0.62, w: 0.46 } : null);
    const bare = () => (tab === 'face' || tab === 'hair' ? { ...a, fits: { ...a.fits, [a.sport]: copy(g(), { head: 'ohne', eyes: 'ohne' }) } } : a), put = (cam) => { AV.save(a); s?.set(bare(), cam === undefined ? camFor() : cam); };
    // own = die genaue Farbe selber wählen
    const pick = (key, cur, lbl) => `<label class="av-pick"><input type="color" data-pick="${key}" value="${(cur || '#888888').toLowerCase()}" aria-label="${lbl}: genaue Farbe"><span>Genau</span></label>`;
    const sw = (key, list, cur, lbl) => `<div class="av-cols" role="radiogroup" aria-label="${lbl}">${list.map((c, i) => `<button type="button" role="radio" aria-checked="${c === cur}" class="${c === cur ? 'on' : ''}" data-c="${key}" data-v="${c}" aria-label="${NAMES[c] || `${lbl} ${i + 1}`}"><i style="background:${c}"></i></button>`).join('')}${pick(key, cur, lbl)}</div>`;
    const tiles = (key, map, cur, multi) => `<div class="av-tiles" ${multi ? 'role="group"' : 'role="radiogroup"'}>${Object.entries(map).map(([k, l]) => { const on = multi ? cur.includes(k) : cur === k; return `<button type="button" ${multi ? `aria-pressed="${on}"` : `role="radio" aria-checked="${on}"`} class="${on ? 'on' : ''}" data-k="${key}" data-v="${k}"><canvas width="160" height="160" data-th="${key}-${k}" aria-hidden="true"></canvas><span>${l}</span></button>`; }).join('')}</div>`;
    const sec = (t, h) => `<section><h3>${t}</h3>${h}</section>`;
    const MORE = { topC: 'Farbe Oberteil', botC: 'Farbe Hose', shoeC: 'Farbe Schuhe', gloveC: 'Farbe Handschuhe', hatC: 'Farbe Kopfbedeckung', glassC: 'Farbe Brille', packC: 'Farbe Rucksack', gearC: 'Farbe Gerät' };
    function draw(keep) {
      const top = opts.scrollTop, q = []; AP.$$('[data-at]', ed).forEach((b) => { const on = b.dataset.at === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
      const want = (key, map, cam, mk) => Object.keys(map).forEach((k) => q.push({ id: `${key}-${k}`, a: mk(k), cam }));
      const look = (k) => { want(k, LOOK[k][1], LOOK[k][2], (v) => ({ ...a, [k]: v, fits: { ...a.fits, [a.sport]: copy(g(), { head: k === 'body' ? g().head : 'ohne', eyes: 'ohne' }) } })); return sec(LOOK[k][0], tiles(k, LOOK[k][1], a[k])); };
      // Körper: schnell aus drei Formen wählen oder genau mit Grösse und Gewicht
      const bodyHtml = () => { const b = a.bd, sl = (k) => { const [l, lo, hi, st, un, x, y] = BODY[k]; return `<label class="av-sl"><span>${l}</span><output id="avO-${k}">${un ? `${b[k]} ${un}` : ''}</output><input type="range" data-bd="${k}" min="${lo}" max="${hi}" step="${st}" value="${b[k]}" aria-label="${l}"${un ? ` aria-valuetext="${b[k]} ${un}"` : ''}>${x ? `<small>${x}</small><small>${y}</small>` : ''}</label>`; }; return b ? sec('Dein Körper', `<p class="av-p">Die Figur hat genau diese Grösse, und ihr Körper hat so viel Masse wie dein Gewicht. Die Angaben liegen nur auf deinem Gerät und, falls du ein Konto hast, verschlüsselt in deiner Sicherung.</p><div class="av-sls">${Object.keys(BODY).map(sl).join('')}</div><button type="button" class="btn sm" id="avBdX">Zurück zu den drei Formen</button>`) : look('body') + `<button type="button" class="btn primary block" id="avBd">${AP.ic('user', 16)} Nach Grösse und Gewicht einstellen</button>`; };
      const bareFor = (k) => (k === 'head' ? { eyes: 'ohne' } : k === 'eyes' ? { head: 'ohne' } : ['gloves', 'bottom', 'shoes', 'top'].includes(k) ? { mate: 'ohne', feet: 'ohne', ...(k === 'gloves' ? { hand: 'ohne' } : {}) } : {});
      const gear = (k) => {
        const [n, map, cam, c] = GEAR[k], G = g(), my = a.items.filter((q) => q.slot === k), cur = G.own[k]; want(k, map, cam, (v) => { const x = copy(G, bareFor(k)); if (SLOT[k]) drop(x, k); x[k] = v; return { ...a, fits: { ...a.fits, [a.sport]: AV.fit(x, k) } }; });
        my.forEach((it) => q.push({ id: 'own-' + it.id, a: { ...a, fits: { ...a.fits, [a.sport]: AV.fit(AV.wear(copy(G, bareFor(k)), it), k) } }, cam: k === 'pack' ? { ...cam, yaw: 2.9 } : cam }));
        const it = my.find((z) => z.id === cur), mineH = SLOT[k] ? `<div class="av-tiles av-own">${my.map((z) => `<button type="button" aria-pressed="${z.id === cur}" class="${z.id === cur ? 'on' : ''}" data-own="${z.id}"><canvas width="160" height="160" data-th="own-${z.id}" aria-hidden="true"></canvas><span>${AP.esc(nameOf(z))}</span></button>`).join('')}<button type="button" class="av-add" data-add="${k}">${AP.ic('plus', 26)}<span>Mein eigenes Stück</span></button></div>${it ? `<div class="row av-itb"><button type="button" class="btn sm" data-ed="${it.id}">${AP.ic('edit', 16)} Bearbeiten</button><button type="button" class="btn sm ghost" data-del="${it.id}">${AP.ic('trash', 16)} Löschen</button></div>` : ''}` : '';
        return sec(n, mineH + (my.length ? '<p class="av-p av-sub">Oder eine Vorlage:</p>' : '') + tiles(k, map, cur ? '' : G[k]) + (c && !cur && (G[k] !== 'ohne' || k === 'hand') ? sw(c, COL, G[c], MORE[c]) : ''));
      };
      let h = '';
      if (!edit && tab === 'sport') { const map = Object.fromEntries(Object.entries(SPORTS).map(([k, v]) => [k, v[0]])); want('sport', map, { y: 0.84, h: 2.1, yaw: 0.4, w: 1.9 }, (v) => ({ ...a, sport: v })); h = sec('Was machst du am liebsten?', `<p class="av-p">Wähle deine Sportarten. Nur diese erscheinen im Profil.</p><div class="av-favs">${Object.entries(map).map(([k, l]) => `<button type="button" aria-pressed="${a.fav.includes(k)}" class="${a.fav.includes(k) ? 'on' : ''}" data-fav="${k}">${AP.ic(a.fav.includes(k) ? 'check' : 'plus', 16)} ${l}</button>`).join('')}</div>`) + sec('Diese Ausrüstung bearbeiten', tiles('sport', Object.fromEntries(Object.entries(map).filter(([k]) => mine(a).includes(k))), a.sport)) + `<button type="button" class="btn soft block" id="avBack" style="margin-top:14px">${AP.ic('reset', 16)} Ausrüstung ${SPORTS[a.sport][0]} zurücksetzen</button>`; }
      if (edit) { h = edit.html(); q.length = 0; if (edit.thumbs) edit.thumbs(q); } else if (tab === 'face') h = sec('Dein echtes Gesicht', `<p class="av-p">${a.face ? 'Dein Foto liegt auf der Figur.' : 'Mach ein Selfie, dann bekommt die Figur dein Gesicht. Die Kamera löst von selbst aus.'} Am besten ohne Brille und Mütze, bei gleichmässigem Licht. Die App liest aus dem Foto Gesicht, Haare und Bart für deinen Avatar. Die Bilder bleiben auf diesem Gerät.</p><div class="row av-itb">${AP.selfie?.can() ? `<button type="button" class="btn primary" id="avSelf">${AP.ic('camera', 17)} ${a.face ? 'Neues Selfie' : 'Selfie machen'}</button>` : ''}<button type="button" class="btn" id="avFace">${AP.ic('image', 17)} Foto wählen</button>${a.face ? `<button type="button" class="btn" id="avFaceX">${AP.ic('trash', 16)} Foto entfernen</button>` : ''}</div>`) + sec('Hautfarbe', sw('skin', SKIN, a.skin, 'Hautfarbe', 1)) + sec('Augenfarbe', sw('eyeC', EYEC, a.eyeC, 'Augenfarbe')) + (a.face ? '' : look('mouth')) + look('sex') + (a.sex === 'frau' ? '' : look('beard')) + bodyHtml() + (AP.mytour?.profile?.().avatar ? `<button type="button" class="btn soft block" id="avUse">${AP.ic('user', 16)} Avatar statt Foto als Profilbild</button>` : '');
      if (!edit && tab === 'hair') h = sec('Haarfarbe', sw('hairC', HAIRC, a.hairC, 'Haarfarbe', 1)) + look('hair') + (g().head !== 'ohne' ? '<p class="av-p">Zum Anschauen ist der Kopf hier frei. Unter Helm, Mütze und Hut sieht man nur einen Teil der Frisur.</p>' : '');
      if (!edit && tab === 'wear') h = `<p class="av-p">Kleider für <b>${SPORTS[a.sport][0]}</b></p>` + ['top', 'bottom', 'shoes', 'gloves'].map(gear).join('');
      if (!edit && tab === 'gear') { h = `<p class="av-p">Ausrüstung für <b>${SPORTS[a.sport][0]}</b></p>` + ['head', 'eyes', 'pack', 'feet', 'hand'].map(gear).join(''); Object.keys(EXTRA).forEach((k) => q.push({ id: `extra-${k}`, a: { ...a, fits: { ...a.fits, [a.sport]: copy(g(), { extra: [k] }) } }, cam: { y: 1.02, h: 0.86, yaw: 0.25 } })); h += sec('Am Körper', tiles('extra', EXTRA, g().extra, true)) + gear('mate') + (g().feet === 'ohne' ? sec('Farbe Stöcke, Seil und Gurt', sw('gearC', COL, g().gearC, 'Farbe Gerät')) : ''); }
      opts.innerHTML = h; opts.scrollTop = keep ? top : 0; ed.classList.toggle('av-sub-on', !!edit); edit?.bind?.(opts); thumbs(ed, q);
    }
    // Nach einer Wahl nur die Markierung und die kleinen Bilder auffrischen, der Fokus bleibt auf dem Knopf
    const redo = (b) => { const id = b && [b.dataset.k || b.dataset.c, b.dataset.v]; draw(true); if (id) AP.$(`[data-${b.dataset.k ? 'k' : 'c'}="${id[0]}"][data-v="${id[1]}"]`, opts)?.focus({ preventScroll: true }); };
    let bdT = 0; opts.addEventListener('input', (e) => { const i = e.target.closest('[data-bd]'); if (!i) return; const k = i.dataset.bd, un = BODY[k][4]; a.bd[k] = +i.value; if (un) { AP.$('#avO-' + k, opts).textContent = `${a.bd[k]} ${un}`; i.setAttribute('aria-valuetext', `${a.bd[k]} ${un}`); } clearTimeout(bdT); bdT = setTimeout(() => put(null), 90); });
    opts.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return; if (b.id === 'avBd' || b.id === 'avBdX') { if (b.id === 'avBd') a.bd = AV.bodyClean(START(a)); else delete a.bd; put(null); draw(true); AP.$(b.id === 'avBd' ? '#avBdX' : '#avBd', opts)?.focus({ preventScroll: true }); return; }
      if (b.id === 'avBack') { a.fits[a.sport] = AV.clean({}).fits[a.sport]; put(); draw(true); AP.toast('Ausrüstung zurückgesetzt'); return; }
      if (b.id === 'avUse') { const p = AP.mytour.profile(); p.avatar = ''; AP.mytour.saveProfile(p); b.remove(); AP.toast('Dein Avatar ist jetzt das Profilbild'); return; }
      if (edit) return;
      if (b.id === 'avSelf') return selfie();
      if (b.id === 'avFace') return choose((cv) => faceEdit(cv));
      if (b.id === 'avFaceX') { a.face = false; delete a.fv; ['face', 'face-a', 'face-b', 'hair'].forEach((k) => AP.avfoto.has(k) && AP.avfoto.put(k, '')); put(); draw(true); return; }
      if (b.dataset.fav) { const k = b.dataset.fav; a.fav = a.fav.includes(k) ? a.fav.filter((x) => x !== k) : [...a.fav, k]; if (a.fav.length && !a.fav.includes(a.sport)) a.sport = a.fav[0]; put(); draw(true); AP.$(`[data-fav="${k}"]`, opts)?.focus({ preventScroll: true }); return; }
      if (b.dataset.add) return itemEdit(null, b.dataset.add);
      if (b.dataset.ed) return itemEdit(a.items.find((z) => z.id === b.dataset.ed));
      if (b.dataset.del) { const q = a.items.find((z) => z.id === b.dataset.del); if (b.dataset.sure) { a.items = a.items.filter((z) => z !== q); for (const f of Object.values(a.fits)) if (f.own[q.slot] === q.id) drop(f, q.slot); AP.avfoto.put(q.id, ''); put(); draw(true); AP.toast('Gelöscht'); } else { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen?'; } return; }
      if (b.dataset.own) { const q = a.items.find((z) => z.id === b.dataset.own); AP.haptic?.(5); AV.fit(AV.wear(g(), q), q.slot); tidy(a, g()); put(); s?.turn(q.slot === 'pack' ? 2.9 : 0.4); draw(true); AP.$(`[data-own="${q.id}"]`, opts)?.focus({ preventScroll: true }); return; }
      const v = b.dataset.v, k = b.dataset.k, c = b.dataset.c; if (!v) return; AP.haptic?.(5);
      if (c) { if (c in a) a[c] = v; else g()[c] = v; if (c === 'hairC') recol(a); } else if (k === 'sport') a.sport = v; else if (k === 'extra') g().extra = g().extra.includes(v) ? g().extra.filter((x) => x !== v) : [...g().extra, v]; else if (k in GEAR) { if (SLOT[k]) drop(g(), k); g()[k] = v; AV.fit(g(), k); tidy(a, g()); } else if (k === 'sex') { if (a.sex !== v) { a.sex = v; if (v === 'frau') { a.beard = 'ohne'; uncut(a, BK); if (['kurz', 'buzz'].includes(a.hair)) { a.hair = 'schwanz'; uncut(a, HK); } } else if (['lang', 'schwanz', 'dutt', 'zopf', 'bob'].includes(a.hair)) { a.hair = 'kurz'; uncut(a, HK); } } } else if (k in LOOK) { if (k === 'hair') uncut(a, HK); if (k === 'beard') uncut(a, BK); a[k] = v; } else return;
      const cam = k === 'body' || k === 'sex' ? null : k === 'head' || k === 'eyes' || c === 'hatC' || c === 'glassC' ? { y: 1.5, h: 0.9, w: 0.7 } : undefined; put(cam); if (k === 'pack' || c === 'packC') s?.turn(2.6); else if (k) s?.turn(0.4); redo(b);
    };
    opts.addEventListener('change', (e) => { const c = e.target.dataset?.pick, v = e.target.value?.toUpperCase(); if (edit || !c || !isC(v)) return; if (c in a) a[c] = v; else g()[c] = v; if (c === 'hairC') recol(a); put(); draw(true); });
    // ---------- Foto wählen und Punkte setzen ----------
    const choose = (then) => { const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.id = 'avFile'; f.hidden = true; ed.appendChild(f); f.onchange = async () => { const x = f.files[0]; f.remove(); if (!x) return; try { then(await AP.avfoto.read(x)); } catch { AP.toast('Dieses Bild kann die App nicht lesen. Nimm ein JPG oder PNG.'); } }; f.oncancel = () => f.remove(); f.click(); };
    const back = () => { edit = null; delete a._live; put(); draw(); };
    const bar = (ok) => `<div class="av-save"><button type="button" class="btn" id="avNo">Abbrechen</button><button type="button" class="btn primary" id="avYes">${AP.ic('check', 16)} ${ok}</button></div>`;
    const selfie = async () => { await boot(); const r = await AP.selfie.open(ed); if (r === 'datei') return choose((cv) => faceEdit(cv)); if (r) faceEdit(r.front.cv, r); };
    // cv = Foto, sh = Ergebnis der Kamera mit Punkten und Seitenbildern
    async function faceEdit(cv, sh) {
      const FT = AP.avfoto, was = { skin: a.skin, hairC: a.hairC, eyeC: a.eyeC, face: a.face, fv: a.fv, beard: a.beard, hair: a.hair, cut: a.cut }; let found = !!sh, pts = sh?.front.pts, hands = false, out = null, n = 0, good = true, many = 0; const sides = sh?.sides || [];
      if (!sh) { edit = { html: () => '<section><h3>Dein Gesicht</h3><p class="av-p" role="status">Die App sucht dein Gesicht im Foto …</p></section>' }; tab = 'face'; draw(); await new Promise((r) => setTimeout(r, 40)); await Promise.all([boot(), AP.gesicht?.load().catch(() => {})]); } await AP.gesicht?.loadHair?.();
      const GS = AP.gesicht?.ready ? AP.gesicht : null; if (!ed.isConnected) return; if (!sh) { const q = GS && FT.locate(cv); if (q) { found = true; pts = q.pts; many = q.n; } else { pts = await FT.guessFace(cv); hands = true; } }
      const voll = cv, near = FT.near(cv, pts); let map = (p) => p; if (near) { const A = pts.map((p) => [...p]), B = near.pts, kx = (A[1][0] - A[0][0]) / (B[1][0] - B[0][0]), ky = (kx * voll.width) / voll.height; map = (p) => p.map((q) => [A[0][0] + (q[0] - B[0][0]) * kx, A[0][1] + (q[1] - B[0][1]) * ky]); } if (near) { cv = near.cv; pts = near.pts; } pts = pts.map((p) => [...p]); let hairSet = false, beardSet = false, sure = false, hmap = null;
      // Frisur und Bart aus dem Foto übernehmen, ausser sie sind hier schon von Hand gewählt
      const takeCut = (h) => {
        const keep = (L) => Object.entries(a.cut || {}).filter(([k]) => !L.includes(k)), take = (L) => Object.entries(h.cut).filter(([k]) => L.includes(k)), setC = (E) => { a.cut = AV.cut(Object.fromEntries(E)) || undefined; };
        sure = !!h.hair; if (h.hairC) a.hairC = h.hairC; if (!hairSet && h.hair) { a.hair = h.hair; setC([...keep(HK), ...take(HK)]); } if (!beardSet) { a.beard = h.beard; setC([...keep(BK), ...take(BK)]); }
      };
      const go = () => {
        const o = FT.face2(cv, pts); if (!o) return; o._n = 'l' + Date.now().toString(36) + ++n; out = o; good = !GS; let h = null; if (GS) { const m = markOf(o); good = m.ok > 0.5; if (good) { const c = GS.colors(o, m.p); a.skin = c.skin; a.eyeC = c.eye; h = AP.frisur.all(voll, map(pts), o, m.p, { sex: a.sex, hair: was.hair }); takeCut(h); hmap = h.map; if (h.m) AP.frisur.clean(o, h.m, a.skin); } } else { const w = FT.warp('face', cv, pts, a.skin), c = w && FT.faceColors(w); if (c) { a.hairC = c.hair; a.skin = c.skin; } }
        const hn = AP.$('#avHairN', ed); if (hn) hn.textContent = note();
        const nt = AP.$('#avFaceNo', ed); if (nt) nt.hidden = good; AP.$$('[data-hs]', ed).forEach((b) => b.setAttribute('aria-pressed', b.dataset.hs === a.hair)); AP.$$('[data-bs]', ed).forEach((b) => b.setAttribute('aria-pressed', b.dataset.bs === a.beard)); a._live = { face: out, sides, hair: hmap }; s?.set(bare(), { y: 1.6, h: 0.46, w: 0.38 });
      };
      const note = () => (sure ? 'Frisur, Farbe und Bart kommen aus deinem Bild. Passt etwas nicht, wähle hier selbst.' : 'Die Frisur ist auf diesem Bild nicht klar zu erkennen. Wähle die ähnlichste.');
      const chip = (at, L, now) => `<div class="av-favs">${Object.entries(L).map(([k, l]) => `<button type="button" data-${at}="${k}" aria-pressed="${k === now}">${l}</button>`).join('')}</div>`, chips = () => `<section><h3>Frisur</h3><p class="av-p" id="avHairN" role="status">${note()}</p>${chip('hs', LOOK.hair[1], a.hair)}</section><section><h3>Bart</h3>${chip('bs', LOOK.beard[1], a.beard)}</section>`;
      edit = { html: () => (hands ? `<section><h3>Gesicht ausrichten</h3>${found ? '' : '<p class="av-p">Die App hat kein Gesicht gefunden. Setz die Punkte selbst.</p>'}<p class="av-p" id="avFaceNo" role="status" hidden>Hier erkennt die App kein Gesicht. Zieh die Punkte auf Augen und Mund, oder mach ein Selfie bei gutem Licht.</p>${FT.pinsHtml('face')}</section>` : `<section><h3>Das bist du</h3><p class="av-p" id="avFaceNo" role="status" hidden>Hier erkennt die App kein Gesicht. Mach ein neues Bild bei gutem Licht.</p><div class="av-views" id="avViews"></div><p class="av-p">${sides.length ? 'Gesicht, Haut und Seiten kommen aus deinen Bildern.' : 'Form und Haut kommen aus deinem Bild. Mit dem Selfie nimmt die App auch die Seiten auf, das wirkt echter.'}${many > 1 ? ' Im Foto sind mehrere Gesichter, die App nimmt das grösste.' : ''}</p><div class="row av-itb">${AP.selfie?.can() ? `<button type="button" class="btn" id="avAgain">${AP.ic('camera', 17)} ${sh ? 'Nochmal' : 'Selfie machen'}</button>` : ''}<button type="button" class="btn" id="avHands">Punkte anpassen</button></div></section>`) + chips() + bar('Übernehmen'), bind: (r) => {
        s?.turn(0.15); if (hands) FT.pins(r, cv, pts, go); else { go(); const box = AP.$('#avViews', r); for (const c of [out, ...sides]) { if (!c) continue; const v = document.createElement('canvas'); v.width = v.height = 200; v.setAttribute('aria-hidden', 'true'); v.getContext('2d').drawImage(c, 0, 0, 200, 200); box.appendChild(v); } const nt = AP.$('#avFaceNo', r); if (nt) nt.hidden = good; }
        const no = () => { Object.assign(a, was); if (!was.fv) delete a.fv; }, ag = AP.$('#avAgain', r), hb = AP.$('#avHands', r); if (ag) ag.onclick = () => { no(); back(); selfie(); }; if (hb) hb.onclick = () => { hands = true; draw(); };
        AP.$$('[data-hs]', r).forEach((b) => (b.onclick = () => { hairSet = true; uncut(a, HK); a.hair = b.dataset.hs; AP.$$('[data-hs]', r).forEach((x) => x.setAttribute('aria-pressed', x === b)); s?.set(bare(), { y: 1.6, h: 0.5, w: 0.42 }); }));
        AP.$$('[data-bs]', r).forEach((b) => (b.onclick = () => { beardSet = true; uncut(a, BK); a.beard = b.dataset.bs; AP.$$('[data-bs]', r).forEach((x) => x.setAttribute('aria-pressed', x === b)); s?.set(bare(), { y: 1.57, h: 0.42, w: 0.36 }); }));
        AP.$('#avNo', r).onclick = () => { no(); back(); }; AP.$('#avYes', r).onclick = () => { if (!out) return; if (!good) { AP.toast('Auf diesem Foto erkennt die App kein Gesicht.'); return; } if (FT.put('face', out.toDataURL('image/jpeg', 0.9))) { a.face = true; a.fv = 2; ['face-a', 'face-b'].forEach((k, i) => FT.put(k, sides[i] ? sides[i].toDataURL('image/jpeg', 0.82) : '')); FT.put('hair', hmap && (a.cut?.hm || a.cut?.bm) ? hmap.toDataURL('image/jpeg', 0.92) : ''); } else no(); back(); AP.toast('Dein Gesicht ist auf der Figur'); }; } };
      tab = 'face'; draw();
    }
    // ---------- Eigenes Stück: Art, Marke, Modell, Farben, Foto ----------
    function itemEdit(it, slot) {
      const FT = AP.avfoto, q = it ? { ...it } : { id: 'k' + Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 5), slot, type: g()[slot] !== 'ohne' ? g()[slot] : Object.keys(GEAR[slot][1])[1], brand: '', model: '', c1: g()[SLOT[slot][1]], c2: '', pic: false }, [name, col, onFig] = SLOT[q.slot], types = Object.fromEntries(Object.entries(GEAR[q.slot][1]).filter(([k]) => k !== 'ohne')), cam = GEAR[q.slot][2], was = a.fits[a.sport], on = new Set(it ? Object.keys(SPORTS).filter((k) => a.fits[k].own[q.slot] === q.id) : [a.sport]); let cv = null, pts = null, mask = null, out = null, n = 0;
      const shots = { face: { y: 1.58, h: 0.55, w: 0.45 }, hair: { y: 1.6, h: 0.65, w: 0.5 } }, view3 = () => { a.items = [...a.items.filter((z) => z.id !== q.id), q]; a.fits[a.sport] = AV.fit(AV.wear(copy(was), q), q.slot); if (out) a._live = { [q.slot]: out }; else delete a._live; s?.set(a, shots[cam] || { y: cam.y, h: Math.max(0.8, cam.h * 1.15), w: 0.8 }); };
      const items0 = a.items, warp = () => { out = FT.warp(q.slot, cv, pts, q.c1, mask); if (out) { out._n = ++n; if (q.slot === 'top') q.c3 = FT.sleeve(out, q.c1); } view3(); };
      const field = (id, l, v, ph, list) => `<label class="av-f"><span>${l}</span><input type="text" id="${id}" value="${AP.esc(v)}" placeholder="${ph}" maxlength="${id === 'avB' ? 24 : 40}" autocomplete="off" ${list ? 'list="avBr"' : ''}></label>`;
      const PH = { top: 'z. B. Name der Jacke', bottom: 'z. B. Name der Hose', shoes: 'z. B. Name vom Schuh', feet: 'z. B. Name vom Ski' };
      edit = {
        html: () => `<section><h3>${name}: mein eigenes Stück</h3>${field('avB', 'Marke', q.brand, 'z. B. Mammut', 1)}<datalist id="avBr">${BRANDS.map((b) => `<option value="${b}">`).join('')}</datalist>${field('avM', 'Modell', q.model, PH[q.slot] || 'Name vom Modell')}</section>
          ${sec('Art', tiles('type', types, q.type))}
          ${sec('Foto von deinem Stück', `${cv && onFig ? '' : `<p class="av-p">${onFig ? 'Mit einem Foto sieht es auf der Figur aus wie dein echtes Stück. Leg es flach hin oder nimm ein Produktbild, von ' + (q.slot === 'pack' ? 'aussen' : 'vorne') + ' und auf einfarbigem Grund.' : 'Aus dem Foto nimmt die App die echten Farben.'} Marke und Modell allein reichen nicht, die App kennt das Aussehen der Modelle nicht.</p>`}${cv && onFig ? FT.pinsHtml(q.slot) : ''}<div class="row av-itb"><button type="button" class="btn" id="avPh">${AP.ic('camera', 17)} ${cv || q.pic ? 'Anderes Foto' : 'Foto wählen'}</button>${cv || q.pic ? `<button type="button" class="btn ghost" id="avPhX">Ohne Foto</button>` : ''}</div>`)}
          ${sec('Farben', `<div class="av-two"><label class="av-pick big"><input type="color" data-p="c1" value="${q.c1.toLowerCase()}"><span>Hauptfarbe</span></label><label class="av-pick big"><input type="color" data-p="c2" value="${(q.c2 || q.c1).toLowerCase()}"><span>Zweite Farbe</span></label></div>`)}
          ${sec('Anziehen für', `<div class="av-favs">${Object.entries(SPORTS).map(([k, l]) => `<button type="button" aria-pressed="${on.has(k)}" class="${on.has(k) ? 'on' : ''}" data-for="${k}">${AP.ic(on.has(k) ? 'check' : 'plus', 16)} ${l[0]}</button>`).join('')}</div>`)}${bar('Speichern')}`,
        thumbs: (L) => Object.keys(types).forEach((v) => L.push({ id: 'type-' + v, a: { ...a, _live: undefined, fits: { ...a.fits, [a.sport]: AV.fit(AV.wear(copy(was, { mate: 'ohne' }), { ...q, type: v, pic: false }), q.slot) } }, cam })),
        bind: (r) => {
          const re = () => draw(true); let t = 0; const typed = (k, n) => (e) => { q[k] = e.target.value.slice(0, n); clearTimeout(t); t = setTimeout(view3, 250); };
          AP.$('#avB', r).oninput = typed('brand', 24); AP.$('#avM', r).oninput = typed('model', 40); if (cv && onFig) FT.pins(r, cv, pts, warp);
          AP.$$('[data-k="type"]', r).forEach((b) => (b.onclick = () => { q.type = b.dataset.v; view3(); re(); AP.$(`[data-k="type"][data-v="${q.type}"]`, opts)?.focus({ preventScroll: true }); }));
          AP.$$('[data-p]', r).forEach((b) => (b.onchange = () => { q[b.dataset.p] = b.value.toUpperCase(); if (cv && onFig) warp(); else view3(); }));
          AP.$$('[data-for]', r).forEach((b) => (b.onclick = () => { const k = b.dataset.for; if (on.has(k)) on.delete(k); else on.add(k); re(); AP.$(`[data-for="${k}"]`, opts)?.focus({ preventScroll: true }); }));
          AP.$('#avPh', r).onclick = () => choose((c) => { cv = c; mask = FT.background(c); const L = FT.colors(c, mask); if (L[0]) { q.c1 = L[0]; q.c2 = L[1] || ''; } pts = FT.KIND[q.slot]?.guess.map((p) => [...p]); if (pts && mask) pts = FT.fromMask(q.slot, mask, c.width, c.height) || pts; if (onFig) { q.pic = true; warp(); } else view3(); re(); });
          const x = AP.$('#avPhX', r); if (x) x.onclick = () => { cv = out = null; q.pic = false; view3(); re(); };
          AP.$('#avNo', r).onclick = () => { a.items = items0; a.fits[a.sport] = was; back(); };
          AP.$('#avYes', r).onclick = () => {
            const old = it && a.items.find((z) => z.id === q.id); if (out && !FT.put(q.id, out.toDataURL('image/jpeg', 0.86))) return; if (!q.pic && old) FT.put(q.id, '');
            const safe = AV.clean({ items: [q] }).items[0]; a.items = [...items0.filter((z) => z.id !== q.id), safe]; a.fits[a.sport] = was;
            for (const k of Object.keys(SPORTS)) { const f = a.fits[k]; if (on.has(k)) { AV.fit(AV.wear(f, safe), q.slot); tidy(a, f); } else if (f.own[q.slot] === q.id) drop(f, q.slot); }
            back(); AP.toast(`${nameOf(safe)} gespeichert`);
          };
        }
      };
      view3(); if (q.slot === 'pack') s?.turn(2.9); else s?.turn(0.3); draw();
    }
    const tabs = AP.$$('[data-at]', ed); tabs.forEach((b, i) => { b.onclick = () => { if (edit) { AP.$('#avNo', opts)?.click(); } tab = b.dataset.at; s?.set(bare(), camFor()); draw(); const row = b.parentElement; row.scrollLeft = b.offsetLeft - row.clientWidth / 2 + b.offsetWidth / 2; }; b.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.click(); n.focus(); e.preventDefault(); } }; });
    let before = null; const undo = AP.$('#avUndo', ed); undo.onclick = () => { if (!before) return; const q = JSON.parse(before); before = null; for (const k of Object.keys(a)) a[k] = q[k]; undo.classList.add('hidden'); put(); draw(true); AP.$('#avRnd', ed).focus(); };
    AP.$('#avRnd', ed).onclick = () => { before = before || JSON.stringify(a); undo.classList.remove('hidden'); const any = (L) => L[Math.floor(Math.random() * L.length)]; if (!a.face) a.skin = any(SKIN); a.hairC = any(HAIRC.slice(0, 7)); if (!a.face) a.eyeC = any(EYEC); a.hair = any(a.sex === 'frau' ? ['lang', 'bob', 'schwanz', 'dutt', 'zopf', 'locken'] : ['kurz', 'buzz', 'scheitel', 'wild', 'locken']); a.beard = a.sex === 'frau' || Math.random() < 0.7 ? 'ohne' : any(Object.keys(LOOK.beard[1])); a.mouth = any(Object.keys(LOOK.mouth[1])); a.body = any(Object.keys(LOOK.body[1])); for (const [c, k] of [['topC', 'top'], ['botC', 'bottom'], ['hatC', 'head'], ['packC', 'pack'], ['gearC', 'feet']]) if (!g().own[k]) g()[c] = any(COL); put(); draw(true); };
    const close = (e) => { if (!ed.isConnected) return; if (edit) { AP.$('#avNo', opts)?.click(); if (e === true) return; } job++; AP.avfoto.keep(a.items.map((q) => q.id)); keepPic(a, done); AP.layerDone(close); document.removeEventListener('keydown', key); removeEventListener('resize', place); ed.remove(); document.body.classList.remove('av-on'); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
    const key = (e) => { if (e.key === 'Escape' && !AP.$('#modal:not(.hidden)')) close(true); };
    AP.$('#avOk', ed).onclick = close; AP.layerPush(close); document.addEventListener('keydown', key);
    AV.save(a); s = AV.stage(AP.$('#avEdStage', ed), a, { yaw: 0.4, tilt: true }); s?.set(bare(), camFor()); draw(); AP.$('#avOk', ed).focus({ preventScroll: true });
  };
})();
