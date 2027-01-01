/* All in Alps Mehrsprachigkeit (Deutsch CH, Français, Italiano, English)
   Die App schreibt immer Deutsch. Diese Datei übersetzt, was auf dem Bildschirm steht: Texte, Platzhalter,
   Hinweise und Vorlesetexte. Das Wörterbuch data/lang-XX.json wird erst geladen, wenn eine Sprache gewählt ist.
   Das deutsche Original bleibt zu jedem Text gespeichert, darum geht das Zurückschalten ohne Verlust.
   Nicht übersetzt wird, was in einem Element mit translate="no" steht (eigene Namen, Notizen, Chat).
   Wörterbuch ändern: tools/sprache, danach python3 tools/sprache/bauen.py */
(function () {
  'use strict';
  const AP = window.AP;
  const I = (AP.i18n = {});
  const KEY = 'lang';

  I.LANGS = [
    { id: 'de', code: 'DE', name: 'Deutsch (CH)' },
    { id: 'fr', code: 'FR', name: 'Français' },
    { id: 'it', code: 'IT', name: 'Italiano' },
    { id: 'en', code: 'EN', name: 'English' }
  ];

  /* Übersetzer: ein Text wird zuerst als Ganzes gesucht, dann über Muster mit Einsätzen ({0}, {1}),
     dann in Sätze und Satzteile zerlegt. Gewählt wird das Ergebnis mit den wenigsten offenen Wörtern.
     Was nicht im Wörterbuch steht (Namen, Orte), bleibt stehen. */
  const WORD = /[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g, UNIT = /^(km|cm|mm|kg|mb|gb|kb|chf|fr|gps|sac|cas|sbb|ga|hm|std|min|lv|wgs|ag|uv|ki|pro|gpx|max|st|px|ok|ca)$/i;
  const open = (s) => { let n = 0; for (const w of s.match(WORD) || []) if (!UNIT.test(w)) n += w.length; return n; };
  const STATION = /^(Bahnhof|Post|Dorf|Kirche|Zentrum|Talstation|Bergstation|Mittelstation|Bergbahn|Bergbahnen|Seilbahn|Luftseilbahn|Gondelbahn|Schulhaus|Passhöhe|Hotel|Platz|See|Brücke|Schiffstation|Busterminal|Bahn|Hospiz|Kulm|Abzw\.(?:(?! über | nach | ab ).)*)$/;
  // Orte, die gleich heissen wie ein Wort der App
  const PLACE = new Set(['Niederschlag', 'Stand', 'Biel', 'Gross', 'Hütten', 'Rund', 'Höhenweg', 'Schlucht', 'Jura', 'Sonne', 'Dorf']);
  const COMMON = /^(Auto|Winter|Sommer|Bus|Zug|Bahn|Schnee|Regen|Wetter|Nebel|Wind|Sonne|Eis|Karte|Foto|Fotos|Tour|Touren|Route|Hund|Kinder|Familie|Gipfel|Hütte|Seilbahn|Gondelbahn)\b/;
  const LINK = {
    nach: ['à', 'a', 'to'], über: ['par', 'via', 'via'], durch: ['par', 'per', 'through'], durchs: ['par', 'per', 'through'], bis: ['jusqu’à', 'fino a', 'to'], zum: ['à', 'a', 'to'], zur: ['à', 'a', 'to'],
    ins: ['vers', 'in', 'into'], in: ['à', 'in', 'in'], im: ['à', 'in', 'in'], von: ['de', 'da', 'from'], vom: ['de', 'da', 'from'], ab: ['depuis', 'da', 'from'], aus: ['de', 'da', 'from'], und: ['et', 'e', 'and'], oder: ['ou', 'o', 'or'], mit: ['avec', 'con', 'with'],
    auf: ['sur', 'su', 'up'], bei: ['près de', 'presso', 'near'], beim: ['près de', 'presso', 'near'], via: ['via', 'via', 'via'], am: ['à', 'a', 'at'], an: ['à', 'a', 'at'], entlang: ['le long de', 'lungo', 'along'], gegen: ['vers', 'verso', 'towards'], Richtung: ['direction', 'direzione', 'towards'], sowie: ['et', 'e', 'and']
  };
  const HEAD = { Von: ['Depuis', 'Da', 'From'], Vom: ['Depuis', 'Da', 'From'], Ab: ['Depuis', 'Da', 'From'], Aus: ['Depuis', 'Da', 'From'], Über: ['Par', 'Via', 'Via'], Durch: ['Par', 'Per', 'Through'], Nach: ['Vers', 'Verso', 'To'], Im: ['À', 'In', 'In'], In: ['À', 'In', 'In'], Bei: ['Près de', 'Presso', 'Near'], Beim: ['Près de', 'Presso', 'Near'], Zum: ['À', 'A', 'To'], Zur: ['À', 'A', 'To'] };
  const LINK_RE = new RegExp(`( )(${Object.keys(LINK).join('|')})(?: (?:der|die|das|den|dem|des))? `);
  // deutsches Alltagswort: dann ist es ein echter Satz und wird nicht Wort für Wort übersetzt
  const SENT = /(^|[\s(])(ist|sind|war|hat|haben|wird|werden|kann|können|nicht|nichts|etwa|kein|keine|dein|deine|dir|dich|sich|man|wir|es|sie|er|noch|nur|auch|schon|hier|dort|wenn|weil|dass|ohne|sehr|mehr|ein|eine|einen|einem|einer|wie|was|wo)(?=[\s,.;:!?)]|$)|\b\w+st du\b|\b[Dd]u \w+st\b/;
  const REST = /(^|[\s(])(der|die|das|dem|den|vom|von|zum|zur|zu|ins|im|am|und|oder|über|durch|auf|aus|mit|um|ab|nach|hinauf|hinunter|hinab|vorbei|entlang|unter|hoch|direkt)(?=[\s,.;:)]|$)/;
  // Datum: «Fr., 1. Januar 2027», «2. Jan.», «Samstag»
  const WDK = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'], WDL = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
  const MOL = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'], MOK = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sept', 'Okt', 'Nov', 'Dez'];
  const DT = new RegExp(`^(?:(${WDL.join('|')}|${WDK.join('|')})\\.?,? )?(\\d{1,2})\\. (${MOL.join('|')}|${MOK.join('|')}|Sep|Jun|Jul)\\.?(?: (\\d{4}))?([,.:]?)$`);
  const LOC = ['fr-CH', 'it-CH', 'en-GB'], fm = {};
  const part = (k, o, d) => (fm[k + JSON.stringify(o)] ||= new Intl.DateTimeFormat(LOC[k], { ...o, timeZone: 'UTC' })).format(d);
  const date = (s, k) => {
    const m = DT.exec(s); if (!m) return null;
    const mi = MOL.indexOf(m[3]) >= 0 ? MOL.indexOf(m[3]) : MOK.findIndex((x) => x.slice(0, 3) === m[3].slice(0, 3)), lm = MOL.includes(m[3]) && m[3].length > 4;
    const wi = m[1] ? Math.max(WDK.indexOf(m[1]), WDL.indexOf(m[1])) : -1, lw = m[1]?.length > 2;
    return `${wi >= 0 ? part(k, { weekday: lw ? 'long' : 'short' }, new Date(Date.UTC(2024, 0, 1 + wi))) + (k === 2 || !lw ? ', ' : ' ') : ''}${m[2]}${m[2] === '1' && k === 0 ? 'er' : ''} ${part(k, { month: lm ? 'long' : 'short' }, new Date(Date.UTC(2024, mi, 5)))}${m[4] ? ' ' + m[4] : ''}${m[5]}`;
  };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  I.engine = (data, k) => {
    const X = new Map(), P = [], by = new Map(), loose = [], memo = new Map();
    // «, am Weg: {0}» gilt auch ohne das Komma davor
    const has = new Set(data.map((e) => e[0]));
    const more = data.filter((e) => /^, \S/.test(e[0]) && /^, /.test(e[1]) && !has.has(e[0].slice(2))).map((e) => [e[0].slice(2), e[1].slice(2)]);
    for (const [de, tr] of data.concat(more)) {
      if (!/\{\d\d?\}/.test(de)) { X.set(de, tr); continue; }
      const p = { de, tr, n: open(de.replace(/\{\d+\}/g, ' ')), ids: [], re: null };
      // Kennwort: das längste Wort, das nicht an einem Einsatz klebt
      const words = (' ' + de + ' ').match(/(?<![}A-Za-zÀ-ÿ])[A-Za-zÀ-ÖØ-öø-ÿ]{2,}(?![{A-Za-zÀ-ÿ])/g) || [];
      const w = words.sort((a, b) => b.length - a.length)[0];
      P.push(p); if (w) { if (!by.has(w)) by.set(w, []); by.get(w).push(p); } else loose.push(p);
    }
    const comp = (p) => {
      const one = p.de[0] === '~', end = /[^.][.:…]$/.test(p.de) && !/\}[.:…]$/.test(p.de); if (end) { p.de = p.de.slice(0, -1); p.tr = p.tr.replace(/[\s\u00A0]?[.:…]$/, ''); }
      const parts = (one ? p.de.slice(1) : p.de).split(/(\{\d+\})/);
      p.re = new RegExp('^' + parts.map((x) => { const m = /^\{(\d+)\}$/.exec(x); if (m) { p.ids.push(m[1]); return one ? '(\\S*?)' : '([^]*?)'; } return esc(x); }).join('') + (/[.:!?…]$/.test(p.de) ? '$' : '([.:…]?)$'));
    };
    const low = (s) => s[0].toLowerCase() + s.slice(1), up = (s) => s[0].toUpperCase() + s.slice(1);
    const exact = (s) => {
      let h = X.get(s); if (h != null) return h;
      const m = /^(.*?)([.:!?…,;]+|\s…)$/.exec(s);
      if (m && (m[1].length > 4 || m[2] !== '.')) { h = exact(m[1]); if (h != null) return h + (k === 0 && /^[:!?;]/.test(m[2]) ? '\u00A0' : '') + m[2]; }
      else if (!m) { h = X.get(s + '.') ?? X.get(s + ':'); if (h != null) return h.replace(/\s*[.:]$/, ''); }
      const c = s[0], o = c !== c.toLowerCase() ? low(s) : up(s);
      if (o !== s && (h = X.get(o)) != null) return c !== c.toLowerCase() ? up(h) : low(h);
      return null;
    };
    const LV = [/(\n+|\|)/, /((?<=[.!?…»”])(?<!\b(?:ca|bzw|Nr|St|inkl|max|min|evtl|ggf|z|B)\.) +(?!(?<=\d\. )(?:Jan|Feb|März|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez))(?=[A-ZÄÖÜ0-9«„]))/, /( [·•→–] | - |(?<!\d)–|–(?!\d))/, /((?<=[:;]) )/, /(, | \(|^\(|\)|\[|\] ?| \/ |(?<!km)\/| \+ |«|»)/, /(\*\*?)/];
    const sum = (bits, d, way) => { let t = '', u = 0; const nm = way && !/·|•/.test(bits[1]) && bits.some((b, i) => !(i % 2) && PLACE.has(b)) && bits.some((b, i) => !(i % 2) && !PLACE.has(b) && tr(b, d).u >= 1); for (let i = 0; i < bits.length; i++) { if (i % 2 || !bits[i] || (nm && PLACE.has(bits[i]))) { t += bits[i] || ''; continue; } const r = tr(bits[i], d); t += r.t; u += r.u; } return { t, u }; };
    const sentences = (bits, d) => {
      let t = '', u = 0;
      for (let i = 0; i < bits.length;) {
        let r = null, j = bits.length - 1;
        for (; j > i; j -= 2) {
          const z = bits.slice(i, j + 1).join(''), h = exact(z); if (h != null) { r = { t: h, u: 0 }; break; }
          if (i || j < bits.length - 1) { const q = pats(z, d, { t: z, u: 1e9 }, 12); if (q.u < 1e9) { r = q; break; } }
        }
        if (!r) { j = i; r = tr(bits[i], d); }
        t += r.t + (bits[j + 1] || ''); u += r.u; i = j + 2;
      }
      return { t, u };
    };
    function tr(raw, d = 0) {
      const s = raw.replace(/\u00AD/g, '').replace(/\s+/g, (m) => (m.includes('\n') ? '\n' : ' ')).trim();
      if (!s || !/[A-Za-zÀ-ÿ]{2}|\b[hm]\b/.test(s)) return { t: raw, u: 0 };
      let r = memo.get(s);
      if (!r) { r = find(s, d); if (d < 3) { if (memo.size > 9000) memo.clear(); memo.set(s, r); } }
      if (s === raw) return r;
      const a = /^\s*/.exec(raw)[0], b = /\s*$/.exec(raw)[0];
      return { t: a + r.t + b, u: r.u };
    }
    // Muster mit Einsätzen; min = so viele feste Buchstaben braucht das Muster mindestens
    function pats(s, d, best, min) {
      if (s.length < 700) {
        const cand = new Set(loose); for (const w of s.match(WORD) || []) for (const p of by.get(w) || []) cand.add(p);
        const L = [...cand].sort((a, b) => b.n - a.n || b.de.length - a.de.length); let seen = 0;
        for (const p of L) {
          if (p.n < min) break; if (!p.re) comp(p); const m = p.re.exec(s); if (!m || (p.n < 6 && SENT.test(s)) || (/^(\{\d\})+ von \{\d\}$/.test(p.de) && !/^[\d'’., ]+$/.test(m.slice(1, p.ids.length).join('')))) continue;
          const v = {}, way = / (nach|ab|über) /.test(p.de); let u = 0, ok = true;
          for (let i = 0; i < p.ids.length; i++) { const g = m[i + 1]; if (g === s) { ok = false; break; } const q = way && PLACE.has(g) ? { t: g, u: 0 } : tr(g, d + 1); v[p.ids[i]] = q.t; u += q.u; }
          if (ok && (u < best.u || (u === best.u && !seen))) { best = { t: p.tr.replace(/\{(\d+)\}/g, (z, n) => v[n] ?? '') + (m[p.ids.length + 1] || ''), u }; seen++; }
          if (!best.u || ++seen > 12) break;
        }
      }
      return best;
    }
    function find(s, d) {
      const dt = /^\D{0,12}\d/.test(s) && date(s, k); if (dt) return { t: dt, u: 0 };
      const h = exact(s); if (h != null) return { t: h, u: 0 };
      let best = { t: s, u: open(s) }; if (!best.u) { if (!/\d/.test(s)) return best; best.u = 0.5; }
      if (d > 7) return best;
      best = pats(s, d, best, 0);
      // «1 Gering», «Morgen 11:50»: Zahl vorne oder hinten abnehmen
      const nb = /^(\d[\d.:’']*[.:]? )(\D+)$/.exec(s) || /^(\D+?)( \d[\d.:’']*)$/.exec(s);
      if (nb && best.u > 0.5) { const i = /^\d/.test(s) ? 2 : 1, e = /^m\b/.test(nb[i]) ? null : exact(nb[i]); if (e != null) return { t: i === 2 ? nb[1] + e : e + nb[2], u: 0 }; }
      if (best.u < 1) return best;
      // «**Anreise:** Satz. Satz.»: fettes Stichwort zuerst abnehmen
      const lb = /^(\*\*[^*]+:\*\*) ([^]+)$/.exec(s); if (lb) { const x = tr(lb[1], d + 1), y = tr(lb[2], d + 1); if (x.u + y.u < best.u) best = { t: `${x.t} ${y.t}`, u: x.u + y.u }; if (best.u < 1) return best; }
      for (let i = 0; i < LV.length; i++) {
        const bits = s.split(LV[i]); if (bits.length < 2) continue;
        const q = i === 1 ? sentences(bits, d + 1) : sum(bits, d + 1, i === 2);
        // «Adelboden, Post» ist der Name einer Haltestelle
        if (i === 4 && bits.length === 3 && bits[1] === ', ' && STATION.test(bits[2]) && /^[A-ZÄÖÜ]/.test(bits[0]) && !LINK_RE.test(bits[0]) && X.get(bits[0]) == null) return { t: s, u: 0 };
        if (q.u < best.u) best = q;
        if (i !== 4 || q.u < 1) break;
      }
      // Tourtexte: «Von A nach B über C»
      if (best.u >= 1 && !SENT.test(s) && s.length < 160) {
        const hd = /^(\S+)(?: (?:der|die|das|den|dem))? (.+)$/.exec(s), cap = hd && hd[1][0].toUpperCase() + hd[1].slice(1), a = hd && Object.hasOwn(HEAD, cap) ? hd : null, rest = a ? a[2] : s, m = LINK_RE.exec(rest.replace(/All in Alps/g, 'All_in_Alps'));
        if (a || m) {
          let t, u;
          if (m) { const nt = (z) => { if (PLACE.has(z)) return { t: z, u: 0 }; const q = tr(z, d + 1); return COMMON.test(z) ? { t: low(q.t), u: q.u } : q; }, x = nt(rest.slice(0, m.index)), y = nt(rest.slice(m.index + m[0].length)); t = `${x.t} ${LINK[m[2]][k]} ${y.t}`; u = x.u + y.u; } else ({ t, u } = tr(rest, d + 1));
          if (a) { const w = HEAD[cap][k]; t = `${a[1] === cap ? w : low(w)} ${t}`; }
          if (k < 2) t = t.replace(k ? /(^| )(da|a) (il|lo|la|i|gli|le) /g : /(^| )(de|à) (le|les) /g, (z, b, p, q) => (k ? z : `${b}${{ 'de le': 'du', 'de les': 'des', 'à le': 'au', 'à les': 'aux' }[p + ' ' + q]} `));
          if (u < best.u && !REST.test(t)) best = { t, u };
        }
      }
      return best;
    }
    const CAP = /^(\s*)([a-zà-ÿ])(?=[a-zà-ÿ]{2})/;
    // «de Interlaken» wird «d’Interlaken», «a Adelboden» wird «ad Adelboden»
    const elide = k === 0 ? (t) => t.replace(/(^|[\s(])([dD])e (?=[AEIOUÄÖÜÉÈÊÎ][a-zà-ÿ])/g, '$1$2’') : k === 1 ? (t) => t.replace(/(^|[\s(])a (?=A[a-z])/g, '$1ad ') : (t) => t;
    const top = (s) => { s = String(s); let t = tr(s).t; if (t === s) return s; t = elide(t); return /^\s*[A-ZÄÖÜ]/.test(s) ? t.replace(CAP, (z, a, b) => a + b.toUpperCase()) : t; };
    return { tr: top, open: (s) => tr(String(s)).u, size: X.size + P.length };
  };

  // ---------- Bildschirm übersetzen ----------
  const ATTR = ['placeholder', 'aria-label', 'title', 'alt', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'label', 'data-tip'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE']);
  const textOf = new WeakMap(), attrOf = new WeakMap(), back = new Map();
  let cur = AP.store.get(KEY, 'de'), E = null, mo = null;
  if (!I.LANGS.some((l) => l.id === cur)) cur = 'de';
  const html = document.documentElement;
  const mark = () => { html.lang = cur === 'de' || !E ? 'de-CH' : cur; };
  const engines = {};
  const load = (lang) => (engines[lang] ||= fetch(`data/lang-${lang}.json`).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then((d) => I.engine(d, { fr: 0, it: 1, en: 2 }[lang])).catch((e) => { engines[lang] = null; throw e; }));

  I.get = () => (E ? cur : 'de');
  // Für Texte ausserhalb des Bildschirms: Bilder (Canvas), Teilen, Kalender, Dateien
  I.t = (s) => (E && s ? E.tr(s) : s);
  // Steht der ganze Text im Wörterbuch? (Vorschläge der App ja, eigene Worte nein)
  I.knows = (s) => !E || E.open(s) < String(s).replace(/[^A-Za-zÀ-ÿ]/g, '').length * 0.35;
  I.ready = null;

  // Vorlage zu einem Text: was die App geschrieben hat. Liest die App einen übersetzten Text und schreibt ihn zurück, gilt das Original.
  const baseOf = (o, v) => (o && o.shown === v ? o.base : back.get(v) ?? v);
  const shownOf = (base) => {
    if (!E) return base;
    const s = E.tr(base);
    if (s !== base) { if (back.size > 6000) back.clear(); back.set(s, base); }
    return s;
  };
  const doText = (n) => {
    const v = n.nodeValue; if (!v || !/[A-Za-z]/.test(v)) return;
    const base = baseOf(textOf.get(n), v), s = shownOf(base);
    textOf.set(n, { base, shown: s });
    if (s !== v) n.nodeValue = s;
  };
  const doAttr = (el, a) => {
    const v = el.getAttribute(a); if (!v) return;
    let m = attrOf.get(el); if (!m) attrOf.set(el, (m = {}));
    const base = baseOf(m[a], v), s = shownOf(base);
    m[a] = { base, shown: s };
    if (s !== v) el.setAttribute(a, s);
  };
  const walk = (n) => {
    if (n.nodeType === 3) return doText(n);
    if (n.nodeType !== 1 || SKIP.has(n.tagName) || n.getAttribute('translate') === 'no') return;
    for (const a of ATTR) if (n.hasAttribute(a)) doAttr(n, a);
    if (n.tagName !== 'TEXTAREA') for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
  };
  const free = (n) => { const p = n.nodeType === 1 ? n : n.parentElement; return p && !p.closest('[translate="no"],script,style,code'); };
  const all = () => { const t = document.querySelector('title'); if (t) walk(t); walk(document.body); mo?.takeRecords(); };
  // Läuft vor dem Zeichnen: neue Texte erscheinen gleich in der gewählten Sprache
  const watch = () => {
    if (mo || !window.MutationObserver) return;
    mo = new MutationObserver((L) => {
      if (!E) return;
      for (const r of L) {
        if (r.type === 'childList') { for (const n of r.addedNodes) if (n.isConnected && free(n)) walk(n); }
        else if (r.type === 'characterData') { if (free(r.target)) doText(r.target); }
        else if (free(r.target)) doAttr(r.target, r.attributeName);
      }
      mo.takeRecords();
    });
    const t = document.querySelector('title');
    mo.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTR });
    if (t) mo.observe(t, { childList: true, characterData: true, subtree: true });
  };
  // Der deutsche Text eines Elements, auch wenn gerade eine andere Sprache angezeigt wird
  I.src = (el) => {
    let t = ''; const w = document.createTreeWalker(el, 4);
    while (w.nextNode()) { const n = w.currentNode, o = textOf.get(n); t += o && o.shown === n.nodeValue ? o.base : n.nodeValue; }
    return t;
  };

  let want = 0;
  I.set = async (lang) => {
    if (!I.LANGS.some((l) => l.id === lang)) return false;
    const id = ++want; let e = null;
    if (lang !== 'de') {
      try { e = await load(lang); } catch { AP.toast?.('Diese Sprache lädt beim ersten Mal aus dem Internet. Bitte mit Netz nochmals versuchen.', 6000); return false; }
      if (id !== want) return false;
    }
    cur = lang; E = e;
    AP.store.set(KEY, lang); mark(); watch(); all();
    if (!E) { mo?.disconnect(); mo = null; }
    AP.emit('lang', lang);
    AP.toast?.(`Sprache: ${I.LANGS.find((l) => l.id === lang).name}`);
    return true;
  };

  // Verbindlich bleibt die deutsche Fassung
  const LAW = '<small class="muted" style="display:block;margin-top:8px">Warnungen und rechtliche Texte sind übersetzt. Verbindlich ist die deutsche Fassung.</small>';
  I.pickerHtml = () => `<div class="lang-box"><div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px"><b>Sprache</b><small class="muted">${I.LANGS.find((l) => l.id === cur)?.name || ''}</small></div><div class="lang-grid">${I.LANGS.map((l) => `<button type="button" class="lang-btn ${cur === l.id ? 'on' : ''}" data-setlang="${l.id}"><b>${l.code}</b><small>${l.name.replace(' (CH)', '')}</small></button>`).join('')}</div>${LAW}</div>`;

  I.bindPicker = (el, cb) => {
    AP.$$('[data-setlang]', el).forEach((b) => (b.onclick = async () => {
      AP.haptic?.(5);
      b.setAttribute('aria-busy', 'true');
      const ok = await I.set(b.dataset.setlang);
      b.removeAttribute('aria-busy');
      if (ok) cb?.();
    }));
  };

  // Start mit gewählter Sprache: kurz warten, damit kein deutscher Text aufblitzt (höchstens 1.5 Sekunden)
  mark();
  if (cur !== 'de') {
    html.classList.add('lang-wait');
    const show = () => html.classList.remove('lang-wait'), t = setTimeout(show, 1500);
    I.ready = load(cur).then((e) => {
      if (want) return;
      E = e; mark(); watch(); all(); clearTimeout(t); show(); AP.emit?.('lang', cur);
    }, () => { clearTimeout(t); show(); });
  }
})();
